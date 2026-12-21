# ==============================================================================
# MOTEUR DE SYNCHRONISATION AUTOMATIQUE ANTI-CONFLITS (SUPABASE -> DOSSIER)
# Communauté de Communes Marches du Velay Rochebaron (CCMVR)
# ==============================================================================

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import html
import io
import json
import os
import re
import socket
import time
import uuid
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

SUPABASE_URL = "https://fnudhgwtgqznstnmzdfp.supabase.co"
SUPABASE_ANON_KEY = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
    "eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZudWRoZ3d0Z3F6bnN0bm16ZGZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODY4NjUsImV4cCI6MjA5MjI2Mjg2NX0."
    "KfZ0U0sM62bEoCLZVgETorMuHrlODXVjIyXg_ro1nAY"
)

LOCK_FILENAME = ".ccmvr-sync.lock"
MANIFEST_FILENAME = ".ccmvr-sync-manifest.json"
LOCK_TTL_SECONDS = 180


def get_default_config_path() -> Path:
    appdata = os.environ.get("APPDATA") or str(Path.home())
    cfg_dir = Path(appdata) / "CCMVR_Portail"
    cfg_dir.mkdir(parents=True, exist_ok=True)
    return cfg_dir / "sync_config.json"


def load_sync_config(config_path: Optional[Path] = None) -> Dict[str, Any]:
    path = config_path or get_default_config_path()
    default_cfg: Dict[str, Any] = {
        "target_dir": "",
        "layout_mode": "ANNEE_POLE",  # "ANNEE_POLE" (defaut) | "POLE_ANNEE"
        "auto_sync_enabled": True,
        "purge_storage_after_sync": False,
        "interval_minutes": 5,
        "years": "ALL",
        "last_sync_at": None,
        "last_sync_summary": None,
    }
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                default_cfg.update(data)
        except Exception:
            pass
    return default_cfg


def save_sync_config(cfg: Dict[str, Any], config_path: Optional[Path] = None) -> Dict[str, Any]:
    path = config_path or get_default_config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    merged = load_sync_config(path)
    merged.update(cfg or {})
    if merged.get("layout_mode") not in ("ANNEE_POLE", "POLE_ANNEE"):
        merged["layout_mode"] = "ANNEE_POLE"
    merged["purge_storage_after_sync"] = bool(merged.get("purge_storage_after_sync", False))
    merged["interval_minutes"] = max(1, min(120, int(merged.get("interval_minutes") or 5)))
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(merged, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)
    return merged


_WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def _win_long_path(path: Path) -> str:
    """Retourne un chemin compatible chemins longs Windows (> 260 caractères)."""
    raw = os.path.abspath(os.fspath(path))
    if os.name != "nt":
        return raw
    if raw.startswith("\\\\?\\"):
        return raw
    if raw.startswith("\\\\"):
        return "\\\\?\\UNC\\" + raw.lstrip("\\")
    return "\\\\?\\" + raw


def sanitize_name(raw: str, max_len: int = 55) -> str:
    txt = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", str(raw or "").strip())
    txt = re.sub(r"\s+", " ", txt).strip(" .")
    if not txt:
        txt = "Element"
    txt = txt[:max_len].strip(" .") or "Element"
    stem = txt.split(".", 1)[0].upper()
    if stem in _WINDOWS_RESERVED_NAMES:
        txt = f"_{txt}"[:max_len].strip(" .") or "_Element"
    return txt


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(_win_long_path(path), "rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def normalize_storage_path(file_path: str, bucket: str = "justificatifs-subventions") -> str:
    raw = str(file_path or "").strip()
    if not raw:
        return ""
    for alt in (
        f"/object/public/{bucket}/",
        f"/object/authenticated/{bucket}/",
        f"/object/sign/{bucket}/",
    ):
        idx = raw.find(alt)
        if idx >= 0:
            raw = raw[idx + len(alt):].split("?", 1)[0]
            raw = urllib.parse.unquote(raw)
            break
    return raw.lstrip("/")


def atomic_write_bytes(dest: Path, data: bytes) -> None:
    os.makedirs(_win_long_path(dest.parent), exist_ok=True)
    host_tag = sanitize_name(socket.gethostname(), 16).replace(" ", "_")
    tmp = dest.with_name(f".{dest.name}.{host_tag}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp")
    tmp_l = _win_long_path(tmp)
    dest_l = _win_long_path(dest)
    with open(tmp_l, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp_l, dest_l)


def safe_resolve_under(base_dir: Path, *parts: str) -> Path:
    """Résout un chemin relatif sous base_dir en bloquant toute traversée de répertoire."""
    root = base_dir.resolve()
    clean_parts: List[str] = []
    for raw_part in parts:
        if not raw_part or raw_part == ".":
            continue
        if raw_part == ".." or "/" in raw_part or "\\" in raw_part or ":" in raw_part:
            raise ValueError(f"Segment de chemin non autorisé : {raw_part!r}")
        clean_parts.append(raw_part)
    if not clean_parts:
        raise ValueError("Chemin cible invalide (racine).")
    candidate = root.joinpath(*clean_parts).resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise ValueError(f"Chemin hors périmètre autorisé : {candidate}") from exc
    if candidate == root:
        raise ValueError("Chemin cible invalide (racine).")
    return candidate


class SyncLockError(RuntimeError):
    """Levée lorsqu'une autre instance synchronise déjà ce dossier partagé."""


class DistributedFolderLock:
    """Verrou atomique sur fichier partagé (.ccmvr-sync.lock) avec owner_id et heartbeat."""

    def __init__(self, target_dir: Path, ttl_seconds: int = LOCK_TTL_SECONDS):
        self.lock_path = target_dir / LOCK_FILENAME
        self.ttl_seconds = ttl_seconds
        self.owner_id = str(uuid.uuid4())
        self.acquired = False

    def acquire(self) -> None:
        os.makedirs(_win_long_path(self.lock_path.parent), exist_ok=True)
        lock_l = _win_long_path(self.lock_path)
        for attempt in range(2):
            try:
                fd = os.open(lock_l, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                meta = {
                    "owner_id": self.owner_id,
                    "host": socket.gethostname(),
                    "user": os.environ.get("USERNAME") or os.environ.get("USER") or "agent",
                    "pid": os.getpid(),
                    "created_at": time.time(),
                    "updated_at": time.time(),
                    "created_iso": dt.datetime.now().isoformat(timespec="seconds"),
                }
                os.write(fd, json.dumps(meta, ensure_ascii=False).encode("utf-8"))
                os.close(fd)
                self.acquired = True
                return
            except FileExistsError:
                if attempt == 0 and self._is_stale():
                    try:
                        if os.path.exists(lock_l):
                            os.unlink(lock_l)
                        continue
                    except OSError:
                        pass
                info = self._read_lock_info()
                holder = f"{info.get('user', '?')}@{info.get('host', '?')}" if info else "un autre poste"
                raise SyncLockError(
                    f"Synchronisation déjà en cours par {holder} (verrou {LOCK_FILENAME} actif)."
                )

    def heartbeat(self) -> None:
        if not self.acquired:
            return
        info = self._read_lock_info()
        if info.get("owner_id") != self.owner_id:
            return
        info["updated_at"] = time.time()
        try:
            atomic_write_bytes(self.lock_path, json.dumps(info, ensure_ascii=False).encode("utf-8"))
        except OSError:
            pass

    def _read_lock_info(self) -> Dict[str, Any]:
        try:
            with open(_win_long_path(self.lock_path), "r", encoding="utf-8") as fh:
                return json.loads(fh.read())
        except Exception:
            return {}

    def _is_stale(self) -> bool:
        lock_l = _win_long_path(self.lock_path)
        info = self._read_lock_info()
        ts = float(info.get("updated_at") or info.get("created_at") or 0)
        if ts <= 0:
            try:
                st = os.stat(lock_l)
                ts = st.st_mtime
                # Laisser 15s minimum si le fichier vient d'être créé par un autre poste
                if (time.time() - ts) < 15:
                    return False
            except OSError:
                return False
        return (time.time() - ts) > self.ttl_seconds

    def release(self) -> None:
        if self.acquired:
            try:
                info = self._read_lock_info()
                if not info or info.get("owner_id") == self.owner_id:
                    lock_l = _win_long_path(self.lock_path)
                    if os.path.exists(lock_l):
                        os.unlink(lock_l)
            except OSError:
                pass
            self.acquired = False

    def __enter__(self) -> "DistributedFolderLock":
        self.acquire()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.release()


class SupabaseSyncClient:
    """Client REST léger pour lire les tables Supabase sans dépendance SDK lourde."""

    def __init__(
        self,
        url: str = SUPABASE_URL,
        anon_key: str = SUPABASE_ANON_KEY,
        access_token: Optional[str] = None,
        timeout: int = 20,
    ):
        self.url = url.rstrip("/")
        self.anon_key = anon_key
        self.access_token = (access_token or "").strip()
        self.timeout = timeout
        bearer = self.access_token or anon_key
        self.headers = {
            "apikey": anon_key,
            "Authorization": f"Bearer {bearer}",
            "Content-Type": "application/json",
        }

    def fetch_table(self, table: str, select: str = "*", optional: bool = False) -> List[Dict[str, Any]]:
        all_rows: List[Dict[str, Any]] = []
        page_size = 1000
        start = 0
        while True:
            endpoint = f"{self.url}/rest/v1/{table}?select={urllib.parse.quote(select)}"
            req_headers = {
                **self.headers,
                "Range-Unit": "items",
                "Range": f"{start}-{start + page_size - 1}",
            }
            resp = requests.get(endpoint, headers=req_headers, timeout=self.timeout)
            if resp.status_code in (404, 400) and optional and start == 0:
                return []
            if resp.status_code == 416 and start > 0:
                break
            resp.raise_for_status()
            chunk = resp.json()
            if not isinstance(chunk, list) or len(chunk) == 0:
                break
            all_rows.extend(chunk)
            if len(chunk) < page_size:
                break
            start += page_size
        return all_rows

    def list_storage_files(
        self,
        bucket: str = "justificatifs-subventions",
        prefix: str = "",
        _depth: int = 0,
    ) -> List[Dict[str, Any]]:
        if _depth > 4:
            return []
        endpoint = f"{self.url}/storage/v1/object/list/{bucket}"
        results: List[Dict[str, Any]] = []
        offset = 0
        page_limit = 1000
        try:
            while True:
                resp = requests.post(
                    endpoint,
                    headers=self.headers,
                    json={"prefix": prefix, "limit": page_limit, "offset": offset},
                    timeout=self.timeout,
                )
                if resp.status_code != 200:
                    break
                data = resp.json()
                if not isinstance(data, list) or len(data) == 0:
                    break
                for item in data:
                    if not isinstance(item, dict):
                        continue
                    name = str(item.get("name") or "").strip("/")
                    if not name or name == ".emptyFolderPlaceholder":
                        continue
                    full_name = f"{prefix}{name}" if prefix else name
                    # Dans Supabase Storage API, un dossier virtuel a id == None
                    if item.get("id") is None:
                        results.extend(self.list_storage_files(bucket, prefix=f"{full_name}/", _depth=_depth + 1))
                    else:
                        row = dict(item)
                        row["name"] = full_name
                        results.append(row)
                if len(data) < page_limit:
                    break
                offset += page_limit
            return results
        except Exception:
            return results

    def download_storage_file(self, bucket: str, file_path: str) -> Optional[bytes]:
        clean_path = normalize_storage_path(file_path, bucket=bucket)
        if not clean_path:
            return None
        encoded = "/".join(urllib.parse.quote(part) for part in clean_path.split("/") if part)
        endpoint = f"{self.url}/storage/v1/object/authenticated/{bucket}/{encoded}"
        try:
            resp = requests.get(endpoint, headers=self.headers, timeout=self.timeout)
            if resp.status_code == 200:
                return resp.content
        except Exception:
            pass
        return None

    def delete_storage_file(self, bucket: str, file_path: str) -> bool:
        clean_path = normalize_storage_path(file_path, bucket=bucket)
        if not clean_path:
            return False
        endpoint = f"{self.url}/storage/v1/object/{bucket}"
        try:
            resp = requests.delete(
                endpoint,
                headers=self.headers,
                json={"prefixes": [clean_path]},
                timeout=self.timeout,
            )
            return resp.status_code in (200, 204)
        except Exception:
            return False


def build_dossier_html(dossier: Dict[str, Any], struct: Dict[str, Any], pole: Dict[str, Any]) -> bytes:
    code_hex = html.escape(str(dossier.get("code_hex") or ""))
    annee = html.escape(str(dossier.get("annee") or ""))
    pole_code = html.escape(str(pole.get("code") or "AUTRE"))
    pole_lib = html.escape(str(pole.get("libelle") or pole_code))
    nom_asso = html.escape(str(struct.get("nom_officiel") or "Association"))
    siret = html.escape(str(struct.get("siret") or ""))
    rna = html.escape(str(struct.get("rna") or ""))
    adresse = html.escape(
        f"{struct.get('adresse_siege') or ''}, {struct.get('code_postal') or ''} {struct.get('ville') or ''}".strip(" ,")
    )
    intitule = html.escape(str(dossier.get("intitule_projet") or ""))
    statut = html.escape(str(dossier.get("statut_workflow") or ""))
    m_dem = float(dossier.get("montant_demande") or 0)
    m_prop = float(dossier.get("montant_propose_pole") or 0)
    m_vote = float(dossier.get("montant_vote") or 0)
    desc = html.escape(str(dossier.get("description_projet") or ""))

    doc = f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<title>Fiche Dossier #{code_hex} — {nom_asso}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; margin: 28px; color: #0f172a; font-size: 13px; }}
  .head {{ border-bottom: 3px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; }}
  .badge {{ display:inline-block; padding:3px 9px; border-radius:6px; background:#dbeafe; color:#1e3a8a; font-weight:800; font-size:11px; }}
  .grid {{ display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:18px; }}
  .card {{ background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:14px; }}
  table {{ width:100%; border-collapse:collapse; margin-top:8px; }}
  td {{ padding:6px 4px; border-bottom:1px solid #e2e8f0; }}
  .amt {{ text-align:right; font-family:monospace; font-weight:700; }}
</style>
</head>
<body>
  <div class="head">
    <div>
      <span class="badge">{pole_lib} • EXERCICE {annee}</span>
      <h1 style="margin:6px 0 2px;font-size:18px;">Dossier de Subvention #{code_hex}</h1>
      <div style="color:#64748b;font-size:12px;">Communauté de Communes Marches du Velay Rochebaron (CCMVR)</div>
    </div>
    <div style="text-align:right;font-size:12px;">
      <div>Statut : <strong>{statut}</strong></div>
      <div style="color:#64748b;">Généré par CCMVR Sync</div>
    </div>
  </div>
  <div class="grid">
    <div class="card">
      <h3 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;color:#475569;">Structure</h3>
      <strong>{nom_asso}</strong><br/>
      SIRET : {siret} • RNA : {rna}<br/>
      Siège : {adresse}<br/>
      Contact : {html.escape(str(struct.get('email_contact') or ''))}
    </div>
    <div class="card">
      <h3 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;color:#475569;">Synthèse Financière</h3>
      <div><strong>{intitule}</strong></div>
      <table>
        <tr><td>Demandé</td><td class="amt">{m_dem:,.2f} €</td></tr>
        <tr><td>Proposé Pôle</td><td class="amt">{m_prop:,.2f} €</td></tr>
        <tr style="background:#ecfdf5;"><td><strong>Voté Conseil</strong></td><td class="amt" style="color:#065f46;">{m_vote:,.2f} €</td></tr>
      </table>
    </div>
  </div>
  <div class="card">
    <h3 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;color:#475569;">Objet / Description</h3>
    <div style="white-space:pre-line;">{desc or '—'}</div>
  </div>
</body>
</html>"""
    return doc.encode("utf-8")


def build_convention_html(conv: Dict[str, Any], struct: Dict[str, Any], pole: Dict[str, Any]) -> bytes:
    code_hex = html.escape(str(conv.get("code_hex") or ""))
    nom_asso = html.escape(str(struct.get("nom_officiel") or "Association"))
    type_c = html.escape(str(conv.get("type_convention") or "CONVENTION"))
    statut = html.escape(str(conv.get("statut_signature") or ""))
    pole_lib = html.escape(str(pole.get("libelle") or "CCMVR"))
    doc = f"""<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"/><title>Acte #{code_hex} — {nom_asso}</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;margin:28px;color:#0f172a;">
  <h1 style="font-size:18px;border-bottom:2px solid #0f172a;padding-bottom:8px;">Acte Conventionnel #{code_hex} ({type_c})</h1>
  <p><strong>Association :</strong> {nom_asso} (SIRET : {html.escape(str(struct.get('siret') or ''))})</p>
  <p><strong>Pôle instructeur :</strong> {pole_lib}</p>
  <p><strong>Période :</strong> du {html.escape(str(conv.get('date_debut') or ''))} au {html.escape(str(conv.get('date_fin') or ''))}</p>
  <p><strong>Statut de signature :</strong> {statut}</p>
  <p><strong>Signature Association :</strong> {html.escape(str(conv.get('date_signature_asso') or 'En attente'))}</p>
  <p><strong>Signature CCMVR :</strong> {html.escape(str(conv.get('date_signature_ccmvr') or 'En attente'))}</p>
</body>
</html>"""
    return doc.encode("utf-8")


def build_attestation_nature_html(struct: Dict[str, Any], annee: int, lines: List[Dict[str, Any]]) -> bytes:
    nom_asso = html.escape(str(struct.get("nom_officiel") or "Association"))
    total = sum(float(l.get("montant") or 0) for l in lines)
    rows = "".join(
        f"<tr><td style='padding:6px;border:1px solid #cbd5e1;'>{html.escape(str(l['date']))}</td>"
        f"<td style='padding:6px;border:1px solid #cbd5e1;'>{html.escape(str(l['libelle']))}</td>"
        f"<td style='padding:6px;border:1px solid #cbd5e1;text-align:right;'>{html.escape(str(l['qte']))}</td>"
        f"<td style='padding:6px;border:1px solid #cbd5e1;text-align:right;font-weight:700;'>{float(l['montant']):,.2f} €</td></tr>"
        for l in lines
    )
    doc = f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"/><title>Attestation L.2313-1 — {nom_asso} ({annee})</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;margin:28px;color:#0f172a;">
  <h1 style="font-size:18px;">Attestation Valorisée des Concours en Nature — Exercice {annee}</h1>
  <p><strong>Structure :</strong> {nom_asso} (SIRET : {html.escape(str(struct.get('siret') or ''))})</p>
  <table style="width:100%;border-collapse:collapse;margin-top:14px;">
    <thead><tr style="background:#0f172a;color:#fff;">
      <th style="padding:8px;text-align:left;">Date</th><th style="padding:8px;text-align:left;">Prestation / Intervention</th>
      <th style="padding:8px;text-align:right;">Volume</th><th style="padding:8px;text-align:right;">Valorisation</th>
    </tr></thead>
    <tbody>{rows}</tbody>
    <tfoot><tr style="background:#ecfdf5;"><td colspan="3" style="padding:8px;text-align:right;font-weight:800;">TOTAL {annee}</td>
      <td style="padding:8px;text-align:right;font-weight:900;color:#065f46;">{total:,.2f} €</td></tr></tfoot>
  </table>
</body></html>"""
    return doc.encode("utf-8")


def build_csv_bytes(headers: List[str], rows: List[List[Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    writer.writerow(headers)
    for r in rows:
        safe_row = []
        for v in r:
            s_val = "" if v is None else str(v).replace("\r", " ").replace("\n", " ")
            if s_val and s_val[0] in ("=", "+", "-", "@"):
                s_val = "'" + s_val
            safe_row.append(s_val)
        writer.writerow(safe_row)
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def _build_storage_routing_context(
    dataset: Dict[str, List[Dict[str, Any]]],
    layout_mode: str = "ANNEE_POLE",
    allowed_pole_code: Optional[str] = None,
) -> Dict[str, Any]:
    """Construit les tables de correspondance pour classer et nommer les pièces Storage par association/dossier."""
    poles_by_id = {p["id"]: p for p in dataset.get("poles", []) if p.get("id")}
    structs_by_id = {s["id"]: s for s in dataset.get("structures", []) if s.get("id")}
    closed_dossier_statuses = {"VOTE_CONSEIL", "REJETE", "REFUSE", "ARCHIVE"}

    def folder_prefix(annee_str: str, pole_code: str) -> str:
        if layout_mode == "POLE_ANNEE":
            return f"{pole_code}/{annee_str}"
        return f"{annee_str}/{pole_code}"

    dossier_dirs: Dict[str, str] = {}
    dossier_statuts: Dict[str, str] = {}
    sport_dir_by_struct_year: Dict[Tuple[str, str], Tuple[str, bool]] = {}
    sport_dir_by_struct: Dict[str, Tuple[str, bool]] = {}

    for d in dataset.get("dossiers_subventions", []):
        did = str(d.get("id") or "")
        if not did:
            continue
        annee_str = str(d.get("annee") or "2027")
        pole = poles_by_id.get(d.get("pole_id") or "", {})
        pole_code = sanitize_name(pole.get("code") or "AUTRE", 30)
        if allowed_pole_code and pole_code != allowed_pole_code:
            continue
        struct = structs_by_id.get(d.get("structure_id") or "", {})
        nom_asso = sanitize_name(struct.get("nom_officiel") or "Association", 45)
        code_hex = sanitize_name(d.get("code_hex") or did[:8], 24)
        base_dir = f"{folder_prefix(annee_str, pole_code)}/{nom_asso}_{code_hex}"
        dossier_dirs[did] = base_dir
        statut_up = str(d.get("statut_workflow") or "").upper()
        dossier_statuts[did] = statut_up
        is_closed = statut_up in closed_dossier_statuses
        if pole_code == "SPORT" and d.get("structure_id"):
            sid = str(d["structure_id"])
            sport_dir_by_struct_year[(sid, annee_str)] = (base_dir, is_closed)
            sport_dir_by_struct[sid] = (base_dir, is_closed)

    conv_scan_dirs: Dict[str, Tuple[str, bool]] = {}
    for c in dataset.get("conventions", []):
        scan_p = normalize_storage_path(str(c.get("scan_storage_path") or ""))
        if not scan_p:
            continue
        did = str(c.get("dossier_id") or "")
        sig_closed = str(c.get("statut_signature") or "").upper() == "VALIDE"
        if did and did in dossier_dirs:
            conv_scan_dirs[scan_p] = (dossier_dirs[did], sig_closed or (dossier_statuts.get(did, "") in closed_dossier_statuses))
        elif not did:
            pole = poles_by_id.get(c.get("pole_id") or "", {})
            p_code = sanitize_name(pole.get("code") or "CONVENTIONS", 30)
            if allowed_pole_code and p_code != allowed_pole_code:
                continue
            yr_c = str((c.get("date_debut") or "2027")[:4])
            st = structs_by_id.get(c.get("structure_id") or "", {})
            n_asso = sanitize_name(st.get("nom_officiel") or "Association", 45)
            c_hex = sanitize_name(c.get("code_hex") or "ACT", 28)
            conv_scan_dirs[scan_p] = (f"{folder_prefix(yr_c, p_code)}/{n_asso}_{c_hex}", sig_closed)

    sport_dossiers_by_id = {
        str(sd["id"]): sd for sd in dataset.get("sport_dossiers_2027", []) if sd.get("id")
    }
    sport_doc_meta_by_path: Dict[str, Tuple[str, str, bool]] = {}
    for sdoc in dataset.get("sport_documents_2027", []):
        sp = normalize_storage_path(str(sdoc.get("storage_path") or ""))
        if not sp:
            continue
        sd = sport_dossiers_by_id.get(str(sdoc.get("dossier_id") or ""), {})
        sid = str(sd.get("structure_id") or "")
        yr_s = str(sd.get("annee") or "2027")
        portail_id = str(sd.get("portail_dossier_id") or "")

        target_dir = ""
        is_closed = False
        if portail_id and portail_id in dossier_dirs:
            target_dir = dossier_dirs[portail_id]
            is_closed = dossier_statuts.get(portail_id, "") in closed_dossier_statuses
        elif sid and (sid, yr_s) in sport_dir_by_struct_year:
            target_dir, is_closed = sport_dir_by_struct_year[(sid, yr_s)]
        elif sid and sid in sport_dir_by_struct:
            target_dir, is_closed = sport_dir_by_struct[sid]
        elif not allowed_pole_code or allowed_pole_code == "SPORT":
            st = structs_by_id.get(sid, {})
            n_asso = sanitize_name(st.get("nom_officiel") or sd.get("nom_club") or "Association", 45)
            sd_hex = sanitize_name(str(sd.get("id") or "SPORT")[:8], 24)
            target_dir = f"{folder_prefix(yr_s, 'SPORT')}/{n_asso}_{sd_hex}"
            is_closed = str(sd.get("statut") or "").lower() in ("valide", "rejete", "refuse", "archive")

        if target_dir:
            doc_type = sanitize_name(sdoc.get("doc_type") or "SPORT", 20).upper()
            doc_uid = sanitize_name(str(sdoc.get("id") or "")[:8], 8)
            uid_prefix = f"{doc_uid}_" if doc_uid else ""
            raw_fname = sanitize_name(sdoc.get("file_name") or Path(sp).name or "document.pdf", 80)
            sport_doc_meta_by_path[sp] = (target_dir, f"{doc_type}_{uid_prefix}{raw_fname}", is_closed)

    justif_meta_by_path: Dict[str, Tuple[str, str, bool]] = {}
    for j in dataset.get("justificatifs_dossiers", []):
        sp = normalize_storage_path(str(j.get("storage_path") or ""))
        did = str(j.get("dossier_id") or "")
        if not sp or not did or did not in dossier_dirs:
            continue
        j_type = sanitize_name(j.get("type_piece") or "PJ", 20).upper()
        j_uid = sanitize_name(str(j.get("id") or "")[:8], 8)
        uid_prefix = f"{j_uid}_" if j_uid else ""
        raw_fname = sanitize_name(j.get("nom_fichier") or Path(sp).name or "document.pdf", 80)
        justif_meta_by_path[sp] = (
            dossier_dirs[did],
            f"{j_type}_{uid_prefix}{raw_fname}",
            dossier_statuts.get(did, "") in closed_dossier_statuses,
        )

    return {
        "dossier_dirs": dossier_dirs,
        "dossier_statuts": dossier_statuts,
        "closed_dossier_statuses": closed_dossier_statuses,
        "conv_scan_dirs": conv_scan_dirs,
        "sport_doc_meta_by_path": sport_doc_meta_by_path,
        "sport_dir_by_struct": sport_dir_by_struct,
        "justif_meta_by_path": justif_meta_by_path,
        "structs_by_id": structs_by_id,
    }


def _resolve_storage_destination(clean_rel: str, routing: Dict[str, Any]) -> Tuple[str, bool]:
    """Résout le chemin local cible et si la pièce est éligible à la purge cloud (dossier clôturé)."""
    parts = [p for p in clean_rel.split("/") if p]
    dossier_dirs = routing["dossier_dirs"]
    dossier_statuts = routing["dossier_statuts"]
    closed_statuses = routing["closed_dossier_statuses"]
    conv_scan_dirs = routing["conv_scan_dirs"]
    sport_doc_meta_by_path = routing["sport_doc_meta_by_path"]
    sport_dir_by_struct = routing["sport_dir_by_struct"]
    justif_meta_by_path = routing["justif_meta_by_path"]
    structs_by_id = routing["structs_by_id"]

    if clean_rel in conv_scan_dirs:
        conv_dir, is_closed = conv_scan_dirs[clean_rel]
        fname = sanitize_name(parts[-1] if parts else "convention_signee.pdf", 80)
        return f"{conv_dir}/Conventions_Signees/{fname}", is_closed

    if clean_rel in sport_doc_meta_by_path:
        target_dir, dest_fname, is_closed = sport_doc_meta_by_path[clean_rel]
        return f"{target_dir}/Justificatifs/{dest_fname}", is_closed

    if clean_rel in justif_meta_by_path:
        target_dir, dest_fname, is_closed = justif_meta_by_path[clean_rel]
        return f"{target_dir}/Justificatifs/{dest_fname}", is_closed

    dossier_key = None
    sub_parts: List[str] = []
    if len(parts) > 1 and parts[0] in dossier_dirs:
        dossier_key = parts[0]
        sub_parts = parts[1:]
    elif len(parts) > 2 and parts[1] in dossier_dirs:
        dossier_key = parts[1]
        sub_parts = parts[2:]
    if dossier_key:
        safe_sub = [sanitize_name(p, 80) for p in sub_parts if p] or ["document.pdf"]
        return (
            f"{dossier_dirs[dossier_key]}/Justificatifs/{'/'.join(safe_sub)}",
            dossier_statuts.get(dossier_key, "") in closed_statuses,
        )

    if len(parts) >= 3 and parts[1].lower() == "sport2027" and parts[0] in sport_dir_by_struct:
        target_dir, is_closed = sport_dir_by_struct[parts[0]]
        fname = sanitize_name(parts[-1] if parts else "document.pdf", 80)
        return f"{target_dir}/Justificatifs/SPORT_{fname}", is_closed

    if len(parts) >= 2 and parts[0] in structs_by_id:
        n_asso = sanitize_name(structs_by_id[parts[0]].get("nom_officiel") or "Association", 45)
        safe_sub = [sanitize_name(p, 80) for p in parts[1:] if p] or ["document.pdf"]
        return f"Associations/{n_asso}/Justificatifs/{'/'.join(safe_sub)}", False

    safe_rel = "/".join(sanitize_name(part, 80) for part in parts)
    return f"Justificatifs_Storage/{safe_rel}", False


def compute_sync_plan(
    dataset: Dict[str, List[Dict[str, Any]]],
    layout_mode: str = "ANNEE_POLE",
    storage_blobs: Optional[Dict[str, bytes]] = None,
    out_storage_rel_map: Optional[Dict[str, str]] = None,
    enfance_docs_blobs: Optional[List[Tuple[Dict[str, Any], bytes]]] = None,
    out_enfance_rel_paths: Optional[set] = None,
    allowed_pole_code: Optional[str] = None,
    out_purgeable_rels: Optional[set] = None,
    out_enfance_source_map: Optional[Dict[str, str]] = None,
) -> Dict[str, bytes]:
    """Construit la carte complète {chemin_relatif_posix: contenu_octets} à synchroniser."""
    files: Dict[str, bytes] = {}
    poles_by_id = {p["id"]: p for p in dataset.get("poles", []) if p.get("id")}
    structs_by_id = {s["id"]: s for s in dataset.get("structures", []) if s.get("id")}
    convs_by_dossier = {}
    for c in dataset.get("conventions", []):
        if c.get("dossier_id"):
            convs_by_dossier.setdefault(c["dossier_id"], []).append(c)

    def folder_prefix(annee_str: str, pole_code: str) -> str:
        if layout_mode == "POLE_ANNEE":
            return f"{pole_code}/{annee_str}"
        return f"{annee_str}/{pole_code}"

    # 1. Dossiers de subventions + conventions associées + synthèses CSV (par pôle + globale)
    dossiers_by_year: Dict[str, List[List[Any]]] = {}
    dossiers_by_year_pole: Dict[Tuple[str, str], List[List[Any]]] = {}
    dossier_dirs: Dict[str, str] = {}
    for d in dataset.get("dossiers_subventions", []):
        annee_str = str(d.get("annee") or "2027")
        pole = poles_by_id.get(d.get("pole_id") or "", {})
        pole_code = sanitize_name(pole.get("code") or "AUTRE", 30)
        if allowed_pole_code and pole_code != allowed_pole_code:
            continue
        struct = structs_by_id.get(d.get("structure_id") or "", {})
        nom_asso = sanitize_name(struct.get("nom_officiel") or "Association", 45)
        code_hex = sanitize_name(d.get("code_hex") or d.get("id", "DOS")[:8], 24)

        base_dir = f"{folder_prefix(annee_str, pole_code)}/{nom_asso}_{code_hex}"
        if d.get("id"):
            dossier_dirs[str(d["id"])] = base_dir
        files[f"{base_dir}/01_Fiche_Dossier_{code_hex}.html"] = build_dossier_html(d, struct, pole)

        for conv in convs_by_dossier.get(d.get("id"), []):
            c_hex = sanitize_name(conv.get("code_hex") or code_hex, 28)
            files[f"{base_dir}/02_Convention_{c_hex}.html"] = build_convention_html(conv, struct, pole)

        csv_row = [
            code_hex,
            pole_code,
            struct.get("nom_officiel") or "",
            struct.get("siret") or "",
            d.get("intitule_projet") or "",
            d.get("statut_workflow") or "",
            d.get("montant_demande") or 0,
            d.get("montant_propose_pole") or "",
            d.get("montant_vote") or "",
            d.get("date_depot") or "",
        ]
        dossiers_by_year.setdefault(annee_str, []).append(csv_row)
        dossiers_by_year_pole.setdefault((annee_str, pole_code), []).append(csv_row)

    # Conventions autonomes sans dossier (ex. Minibus / Locaux attribués d'office)
    for conv in dataset.get("conventions", []):
        if conv.get("dossier_id"):
            continue
        annee_str = str((conv.get("date_debut") or "2027")[:4])
        pole = poles_by_id.get(conv.get("pole_id") or "", {})
        pole_code = sanitize_name(pole.get("code") or "CONVENTIONS", 30)
        if allowed_pole_code and pole_code != allowed_pole_code:
            continue
        struct = structs_by_id.get(conv.get("structure_id") or "", {})
        nom_asso = sanitize_name(struct.get("nom_officiel") or "Association", 45)
        c_hex = sanitize_name(conv.get("code_hex") or "ACT", 28)
        base_dir = f"{folder_prefix(annee_str, pole_code)}/{nom_asso}_{c_hex}"
        files[f"{base_dir}/02_Convention_{c_hex}.html"] = build_convention_html(conv, struct, pole)

    headers = [
        "Code_Hex", "Pole", "Association", "SIRET", "Intitule_Projet",
        "Statut", "Montant_Demande", "Montant_Propose", "Montant_Vote", "Date_Depot"
    ]
    for (annee_str, pole_code), pole_rows in dossiers_by_year_pole.items():
        files[f"{folder_prefix(annee_str, pole_code)}/00_Synthese_Subventions_{pole_code}_{annee_str}.csv"] = build_csv_bytes(headers, pole_rows)
    if not allowed_pole_code:
        for annee_str, rows in dossiers_by_year.items():
            files[f"{annee_str}/00_Synthese_Subventions_{annee_str}.csv"] = build_csv_bytes(headers, rows)

    # 2. Suivi Services Techniques (CSV annuel + attestations par structure)
    interventions_by_year: Dict[str, List[List[Any]]] = {}
    nature_by_struct_year: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}
    types_nature_by_id = {t["id"]: t for t in dataset.get("types_prestations_nature", []) if t.get("id")}

    for it in dataset.get("interventions_techniques", []):
        it_pole = sanitize_name(it.get("pole_code") or "TECHNIQUE", 30)
        if allowed_pole_code and allowed_pole_code not in ("TECHNIQUE", "BATIMENTS") and it_pole != allowed_pole_code:
            continue
        yr = str(it.get("annee") or (it.get("date_intervention") or "2027")[:4])
        ag_list = it.get("agents_presents") or []
        ag_str = ", ".join(str(a.get("nom") if isinstance(a, dict) else a) for a in ag_list) or str(it.get("agent_declarant_nom") or "")
        interventions_by_year.setdefault(yr, []).append([
            it.get("statut") or "",
            it.get("date_intervention") or "",
            it.get("structure_nom") or "",
            it.get("commune") or "",
            it.get("pole_code") or "",
            it.get("heure_arrivee") or "",
            it.get("heure_depart") or "",
            it.get("duree_heures") or 0,
            it.get("nb_agents") or 1,
            it.get("heures_agents_total") or 0,
            ag_str,
            it.get("detail_intervention") or "",
            it.get("tarif_horaire_applique") or 0,
            it.get("cout_main_oeuvre") or 0,
            it.get("achat_materiel_montant") or 0,
            it.get("achat_materiel_detail") or "",
            it.get("cout_total") or 0,
        ])
        if it.get("statut") == "REALISE" and it.get("structure_id"):
            nature_by_struct_year.setdefault((it["structure_id"], int(yr)), []).append({
                "date": it.get("date_intervention") or "",
                "libelle": f"Intervention Services Techniques : {it.get('detail_intervention') or ''}",
                "qte": f"{it.get('heures_agents_total') or 0} h-agent",
                "montant": float(it.get("cout_total") or 0),
            })

    for p in dataset.get("prestations_nature_consommees", []):
        if allowed_pole_code:
            t_obj = types_nature_by_id.get(p.get("type_prestation_id") or "", {})
            p_pole = sanitize_name(t_obj.get("pole_gestionnaire") or "", 30)
            p_dossier_id = str(p.get("dossier_id") or "")
            if p_dossier_id not in dossier_dirs and p_pole != allowed_pole_code:
                continue
        if p.get("structure_id") and p.get("annee"):
            nature_by_struct_year.setdefault((p["structure_id"], int(p["annee"])), []).append({
                "date": str(p.get("date_debut") or "")[:10],
                "libelle": p.get("observations") or "Prestation en nature CCMVR",
                "qte": p.get("quantite") or 0,
                "montant": float(p.get("montant_total_valorise") or (float(p.get("quantite") or 0) * float(p.get("tarif_unitaire_applique") or 0))),
            })

    for yr, rows in interventions_by_year.items():
        st_headers = [
            "Statut", "Date", "Structure_Site", "Commune", "Pole",
            "Heure_Arrivee", "Heure_Depart", "Duree_h", "Nb_Agents", "Heures_Agents_Total",
            "Agents_Presents", "Detail_Intervention", "Tarif_Horaire_EUR",
            "Cout_Main_Oeuvre_EUR", "Achat_Materiel_EUR", "Detail_Materiel", "Cout_Total_EUR"
        ]
        if allowed_pole_code:
            st_prefix = f"{folder_prefix(yr, allowed_pole_code)}/Services_Techniques"
        else:
            st_prefix = f"TECHNIQUE/{yr}" if layout_mode == "POLE_ANNEE" else f"{yr}/Services_Techniques"
        files[f"{st_prefix}/Suivi_Interventions_Techniques_{yr}.csv"] = build_csv_bytes(st_headers, rows)

    for (sid, yr_int), lines in nature_by_struct_year.items():
        struct = structs_by_id.get(sid)
        if not struct:
            continue
        nom_asso = sanitize_name(struct.get("nom_officiel") or "Association", 45)
        if allowed_pole_code:
            nat_prefix = f"{folder_prefix(str(yr_int), allowed_pole_code)}/Aides_En_Nature"
        else:
            nat_prefix = f"AIDES_NATURE/{yr_int}" if layout_mode == "POLE_ANNEE" else f"{yr_int}/Aides_En_Nature"
        files[f"{nat_prefix}/{nom_asso}/Attestation_Aides_Nature_{yr_int}.html"] = build_attestation_nature_html(struct, yr_int, lines)

    # 3. Pièces justificatives & scans conventions (Supabase Storage — relais avec classement par dossier)
    routing = _build_storage_routing_context(dataset, layout_mode=layout_mode, allowed_pole_code=allowed_pole_code)

    if storage_blobs:
        for rel_name, content in storage_blobs.items():
            clean_rel = normalize_storage_path(rel_name)
            if not clean_rel:
                continue
            dest_rel, is_purgeable = _resolve_storage_destination(clean_rel, routing)
            files[dest_rel] = content
            if out_storage_rel_map is not None:
                out_storage_rel_map[dest_rel] = clean_rel
            if out_purgeable_rels is not None and is_purgeable:
                out_purgeable_rels.add(dest_rel)

    # 4. Pièces Enfance-Jeunesse 2027 (demandesub2027_docs — copie seule, jamais purgées du cloud)
    if enfance_docs_blobs:
        enf_portail_map = {
            str(ed.get("id")): str(ed.get("portail_dossier_id"))
            for ed in dataset.get("demandesub2027_dossiers", [])
            if ed.get("id") and ed.get("portail_dossier_id")
        }
        for doc_meta, content in enfance_docs_blobs:
            ed_id = str(doc_meta.get("dossier_id") or "")
            doc_uid = sanitize_name(str(doc_meta.get("id") or "")[:8], 8)
            uid_prefix = f"{doc_uid}_" if doc_uid else ""
            portail_id = enf_portail_map.get(ed_id, "")
            doc_type = sanitize_name(doc_meta.get("doc_type") or "pj", 20).upper()
            raw_fname = sanitize_name(doc_meta.get("file_name") or Path(str(doc_meta.get("storage_path") or "document.pdf")).name, 80)
            if portail_id and portail_id in dossier_dirs:
                dest_rel = f"{dossier_dirs[portail_id]}/Justificatifs_Enfance_2027/{doc_type}_{uid_prefix}{raw_fname}"
            else:
                safe_ed = sanitize_name(ed_id or "SansDossier", 36)
                dest_rel = f"{folder_prefix('2027', 'ENFANCE')}/Justificatifs_Enfance_2027/{safe_ed}/{doc_type}_{uid_prefix}{raw_fname}"
            files[dest_rel] = content
            if out_enfance_rel_paths is not None:
                out_enfance_rel_paths.add(dest_rel)
            if out_enfance_source_map is not None and doc_meta.get("storage_path"):
                out_enfance_source_map[dest_rel] = normalize_storage_path(str(doc_meta.get("storage_path")), bucket="demandesub2027_docs")

    return files


def sync_folder(
    target_dir: str | Path,
    layout_mode: str = "ANNEE_POLE",
    client: Optional[SupabaseSyncClient] = None,
    dataset: Optional[Dict[str, List[Dict[str, Any]]]] = None,
    download_storage: bool = True,
    access_token: Optional[str] = None,
    purge_storage: bool = False,
    allowed_pole_code: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Synchronise le dossier local/réseau de manière atomique et non destructive.
    - Ne touche JAMAIS aux fichiers ou dossiers ajoutés manuellement par les fonctionnaires.
    - Supprime uniquement les anciens fichiers gérés qui ne figurent plus dans le nouveau plan
      (ex. lors d'une bascule ANNEE_POLE <-> POLE_ANNEE).
    - Relais cloud économe : si purge_storage=True (désactivé par défaut), un justificatif
      téléchargé depuis Supabase Storage n'est supprimé du cloud qu'après vérification SHA-256
      sur disque, et conservé dans `archived_storage`.
    """
    root = Path(target_dir).expanduser().resolve()
    if not str(target_dir).strip():
        raise ValueError("Aucun dossier cible configuré.")
    root.mkdir(parents=True, exist_ok=True)

    with DistributedFolderLock(root) as folder_lock:
        manifest_path = root / MANIFEST_FILENAME
        old_manifest: Dict[str, Any] = {
            "layout_mode": layout_mode,
            "managed_files": {},
            "archived_storage": {},
        }
        if manifest_path.exists():
            try:
                loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    old_manifest = loaded
            except Exception:
                pass

        scope_key = f"POLE:{allowed_pole_code}" if allowed_pole_code else "ALL"
        raw_scopes = old_manifest.get("managed_by_scope")
        managed_by_scope: Dict[str, Dict[str, str]] = {}
        if isinstance(raw_scopes, dict):
            for sk, smap in raw_scopes.items():
                if isinstance(smap, dict):
                    managed_by_scope[str(sk)] = dict(smap)
        elif isinstance(old_manifest.get("managed_files"), dict) and old_manifest.get("managed_files"):
            managed_by_scope["ALL"] = dict(old_manifest["managed_files"])

        old_scope_managed: Dict[str, str] = dict(managed_by_scope.get(scope_key) or {})
        archived_storage: Dict[str, str] = dict(old_manifest.get("archived_storage") or {})
        storage_path_map: Dict[str, str] = dict(old_manifest.get("storage_path_map") or {})

        api = client
        storage_blobs: Dict[str, bytes] = {}
        enfance_docs_blobs: List[Tuple[Dict[str, Any], bytes]] = []
        storage_errors: List[Dict[str, str]] = []
        if dataset is None:
            api = api or SupabaseSyncClient(access_token=access_token)
            dataset = {
                "poles": api.fetch_table("poles"),
                "structures": api.fetch_table("structures"),
                "dossiers_subventions": api.fetch_table("dossiers_subventions"),
                "conventions": api.fetch_table("conventions"),
                "justificatifs_dossiers": api.fetch_table("justificatifs_dossiers", select="id,dossier_id,type_piece,nom_fichier,storage_path", optional=True),
                "types_prestations_nature": api.fetch_table("types_prestations_nature", optional=True),
                "prestations_nature_consommees": api.fetch_table("prestations_nature_consommees"),
                "interventions_techniques": api.fetch_table("interventions_techniques", optional=True),
            }
            if allowed_pole_code in (None, "ENFANCE"):
                dataset["demandesub2027_dossiers"] = api.fetch_table("demandesub2027_dossiers", select="id,portail_dossier_id", optional=True)
                dataset["demandesub2027_documents"] = api.fetch_table("demandesub2027_documents", optional=True)
            if allowed_pole_code in (None, "SPORT"):
                dataset["sport_dossiers_2027"] = api.fetch_table("sport_dossiers_2027", select="id,structure_id,portail_dossier_id,annee,nom_club,statut", optional=True)
                dataset["sport_documents_2027"] = api.fetch_table("sport_documents_2027", select="id,dossier_id,doc_type,file_name,storage_path", optional=True)
            if download_storage:
                poles_map = {p["id"]: p for p in dataset.get("poles", []) if p.get("id")}
                allowed_dossier_ids = set()
                allowed_sport_struct_ids = set()
                for d in dataset.get("dossiers_subventions", []):
                    if not d.get("id"):
                        continue
                    d_pole = sanitize_name(poles_map.get(d.get("pole_id") or "", {}).get("code") or "AUTRE", 30)
                    if not allowed_pole_code or d_pole == allowed_pole_code:
                        allowed_dossier_ids.add(str(d["id"]))
                        if d_pole == "SPORT" and d.get("structure_id"):
                            allowed_sport_struct_ids.add(str(d["structure_id"]))
                allowed_conv_scans = set()
                for c in dataset.get("conventions", []):
                    sp = normalize_storage_path(str(c.get("scan_storage_path") or ""))
                    if not sp:
                        continue
                    c_pole = sanitize_name(poles_map.get(c.get("pole_id") or "", {}).get("code") or "AUTRE", 30)
                    if not allowed_pole_code or c_pole == allowed_pole_code:
                        allowed_conv_scans.add(sp)
                allowed_justif_paths = {
                    normalize_storage_path(str(j.get("storage_path") or ""))
                    for j in dataset.get("justificatifs_dossiers", [])
                    if j.get("storage_path") and str(j.get("dossier_id") or "") in allowed_dossier_ids
                }
                allowed_sport_doc_paths = {
                    normalize_storage_path(str(sd.get("storage_path") or ""))
                    for sd in dataset.get("sport_documents_2027", [])
                    if sd.get("storage_path")
                }

                for obj in api.list_storage_files():
                    name = obj.get("name")
                    if not name:
                        continue
                    clean_name = normalize_storage_path(name)
                    # Un Pôle métier ne télécharge et ne purge que les justificatifs et scans de ses propres dossiers/conventions
                    if allowed_pole_code:
                        segs = [s for s in clean_name.split("/") if s]
                        matches_dossier = (segs and segs[0] in allowed_dossier_ids) or (len(segs) > 1 and segs[1] in allowed_dossier_ids)
                        matches_conv_scan = clean_name in allowed_conv_scans
                        matches_justif = clean_name in allowed_justif_paths
                        matches_sport = allowed_pole_code == "SPORT" and (
                            clean_name in allowed_sport_doc_paths
                            or (len(segs) >= 3 and segs[1].lower() == "sport2027" and (not allowed_sport_struct_ids or segs[0] in allowed_sport_struct_ids))
                        )
                        if not matches_dossier and not matches_conv_scan and not matches_justif and not matches_sport:
                            continue
                    blob = api.download_storage_file("justificatifs-subventions", clean_name)
                    if blob is not None:
                        storage_blobs[clean_name] = blob
                    else:
                        storage_errors.append({"bucket": "justificatifs-subventions", "path": clean_name, "reason": "download_failed"})
                    folder_lock.heartbeat()

                # Copie locale des pièces Enfance 2027 (jamais purgées de demandesub2027_docs)
                if allowed_pole_code in (None, "ENFANCE"):
                    for doc_meta in dataset.get("demandesub2027_documents", []):
                        spath = doc_meta.get("storage_path")
                        if not spath:
                            continue
                        blob = api.download_storage_file("demandesub2027_docs", spath)
                        if blob is not None:
                            enfance_docs_blobs.append((doc_meta, blob))
                        else:
                            storage_errors.append({"bucket": "demandesub2027_docs", "path": str(spath), "reason": "download_failed"})
                        folder_lock.heartbeat()

        storage_rel_map: Dict[str, str] = {}
        enfance_rel_paths: set = set()
        purgeable_rels: set = set()
        enfance_source_map: Dict[str, str] = {}
        desired_files = compute_sync_plan(
            dataset,
            layout_mode=layout_mode,
            storage_blobs=storage_blobs,
            out_storage_rel_map=storage_rel_map,
            enfance_docs_blobs=enfance_docs_blobs,
            out_enfance_rel_paths=enfance_rel_paths,
            allowed_pole_code=allowed_pole_code,
            out_purgeable_rels=purgeable_rels,
            out_enfance_source_map=enfance_source_map,
        )

        written = 0
        skipped = 0
        removed = 0
        purged_from_cloud = 0
        new_managed: Dict[str, str] = {}

        # Écriture atomique uniquement si le hash SHA-256 diffère
        for idx_file, (rel_posix, content) in enumerate(desired_files.items()):
            if idx_file % 25 == 0:
                folder_lock.heartbeat()
            dest = safe_resolve_under(root, *rel_posix.split("/"))
            dest_l = _win_long_path(dest)
            digest = sha256_bytes(content)

            if rel_posix in enfance_rel_paths:
                # Pièce Enfance 2027 : copie atomique + conservation en archived_storage sans purge cloud
                already_ok = os.path.exists(dest_l) and sha256_file(dest) == digest
                if already_ok:
                    skipped += 1
                else:
                    atomic_write_bytes(dest, content)
                    written += 1
                if os.path.isfile(dest_l) and sha256_file(dest) == digest:
                    archived_storage[rel_posix] = digest
                    old_scope_managed.pop(rel_posix, None)
                    src_spath = enfance_source_map.get(rel_posix)
                    if src_spath:
                        storage_path_map[f"demandesub2027_docs:{src_spath}"] = rel_posix
                        storage_path_map[src_spath] = rel_posix
                continue

            if rel_posix in storage_rel_map:
                # Fichier issu du relais Supabase Storage
                already_ok = os.path.exists(dest_l) and sha256_file(dest) == digest
                if already_ok:
                    skipped += 1
                else:
                    atomic_write_bytes(dest, content)
                    written += 1

                # Vérification d'intégrité disque avant toute purge du stockage cloud
                disk_verified = os.path.isfile(dest_l) and sha256_file(dest) == digest
                if disk_verified:
                    archived_storage[rel_posix] = digest
                    old_scope_managed.pop(rel_posix, None)
                    remote_name = storage_rel_map[rel_posix]
                    storage_path_map[remote_name] = rel_posix
                    storage_path_map[f"justificatifs-subventions:{remote_name}"] = rel_posix
                    # Garde-fou : ne purger du cloud que les pièces appartenant à un dossier clôturé
                    if purge_storage and api is not None and rel_posix in purgeable_rels:
                        if api.delete_storage_file("justificatifs-subventions", remote_name):
                            purged_from_cloud += 1
                continue

            new_managed[rel_posix] = digest
            if os.path.exists(dest_l) and (old_scope_managed.get(rel_posix) == digest or sha256_file(dest) == digest):
                skipped += 1
                continue
            atomic_write_bytes(dest, content)
            written += 1

        # Auto-reclassement local des anciens fichiers déjà purgés du cloud placés sous Justificatifs_Storage/
        routing = _build_storage_routing_context(dataset, layout_mode=layout_mode, allowed_pole_code=allowed_pole_code)
        for old_arch_rel in sorted(list(archived_storage.keys())):
            if not old_arch_rel.startswith("Justificatifs_Storage/"):
                continue
            remote_guess = old_arch_rel[len("Justificatifs_Storage/"):]
            new_rel, _ = _resolve_storage_destination(remote_guess, routing)
            if not new_rel or new_rel == old_arch_rel or new_rel.startswith("Justificatifs_Storage/"):
                continue
            try:
                src_path = safe_resolve_under(root, *old_arch_rel.split("/"))
                dst_path = safe_resolve_under(root, *new_rel.split("/"))
            except ValueError:
                continue
            src_l = _win_long_path(src_path)
            if not os.path.isfile(src_l):
                continue
            try:
                data_bytes = Path(src_l).read_bytes()
                atomic_write_bytes(dst_path, data_bytes)
                digest_reclass = sha256_bytes(data_bytes)
                if os.path.isfile(_win_long_path(dst_path)) and sha256_file(dst_path) == digest_reclass:
                    os.unlink(src_l)
                    archived_storage.pop(old_arch_rel, None)
                    archived_storage[new_rel] = digest_reclass
                    storage_path_map[remote_guess] = new_rel
                    storage_path_map[f"justificatifs-subventions:{remote_guess}"] = new_rel
                    written += 1
                    parent = src_path.parent
                    while parent != root and os.path.exists(_win_long_path(parent)):
                        if os.listdir(_win_long_path(parent)):
                            break
                        os.rmdir(_win_long_path(parent))
                        parent = parent.parent
            except OSError:
                pass

        # Mise à jour du manifeste cloisonné par périmètre (aucune suppression inter-pôles sur dossier partagé)
        managed_by_scope[scope_key] = dict(new_managed)
        other_scopes_files: set = set()
        for sk, smap in managed_by_scope.items():
            if sk != scope_key:
                other_scopes_files.update(smap.keys())

        # Suppression des seuls anciens fichiers gérés du même périmètre (HTML/CSV) devenus obsolètes
        for old_rel in sorted(old_scope_managed.keys(), reverse=True):
            if old_rel not in new_managed and old_rel not in archived_storage and old_rel not in other_scopes_files:
                try:
                    old_path = safe_resolve_under(root, *old_rel.split("/"))
                except ValueError:
                    continue
                old_l = _win_long_path(old_path)
                if os.path.isfile(old_l):
                    try:
                        os.unlink(old_l)
                        removed += 1
                    except OSError:
                        pass
                parent = old_path.parent
                while parent != root and os.path.exists(_win_long_path(parent)):
                    try:
                        if os.listdir(_win_long_path(parent)):
                            break
                        os.rmdir(_win_long_path(parent))
                        parent = parent.parent
                    except OSError:
                        break

        flat_managed: Dict[str, str] = {}
        for smap in managed_by_scope.values():
            flat_managed.update(smap)

        new_manifest = {
            "layout_mode": layout_mode,
            "updated_at": dt.datetime.now().isoformat(timespec="seconds"),
            "host": socket.gethostname(),
            "managed_files": flat_managed,
            "managed_by_scope": managed_by_scope,
            "archived_storage": archived_storage,
            "storage_path_map": storage_path_map,
        }
        atomic_write_bytes(manifest_path, json.dumps(new_manifest, ensure_ascii=False, indent=2).encode("utf-8"))

        status_val = "partial" if storage_errors else "ok"
        res_summary = {
            "status": status_val,
            "target_dir": str(root),
            "layout_mode": layout_mode,
            "total_managed": len(new_managed),
            "total_archived_storage": len(archived_storage),
            "written": written,
            "skipped": skipped,
            "removed": removed,
            "purged_from_cloud": purged_from_cloud,
            "storage_errors": storage_errors,
            "synced_at": new_manifest["updated_at"],
        }
        if storage_errors:
            res_summary["message"] = f"Synchronisation partielle : {len(storage_errors)} téléchargement(s) Storage en échec."
        return res_summary
