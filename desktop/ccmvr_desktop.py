# ==============================================================================
# APPLICATION DESKTOP WINDOWS — PORTAIL CCMVR & DOSSIER AUTOMATIQUE
# Encapsule l'interface Web dans une fenêtre native Windows (Edge WebView2)
# avec synchronisation automatique en arrière-plan vers un dossier local/réseau.
# ==============================================================================

from __future__ import annotations

import functools
import json
import os
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict

import webview

from sync_engine import (
    MANIFEST_FILENAME,
    SyncLockError,
    _win_long_path,
    load_sync_config,
    normalize_storage_path,
    save_sync_config,
    safe_resolve_under,
    sync_folder,
)


def resolve_web_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        candidate = Path(sys._MEIPASS) / "web_root"
        if candidate.exists():
            return candidate
    return Path(__file__).resolve().parent.parent


class QuietStaticHandler(SimpleHTTPRequestHandler):
    # Garantit les types MIME corrects sur Windows même si le registre associe .js à text/plain
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
    }

    def log_message(self, format: str, *args: Any) -> None:
        pass


class DesktopBridge:
    """API exposée à l'interface JavaScript via window.pywebview.api."""

    def __init__(self) -> None:
        self._window: Any = None
        self._sync_lock = threading.Lock()
        self._auth_lock = threading.Lock()
        self._is_syncing = False
        self._last_error: str | None = None
        # Jeton d'authentification conservé uniquement en mémoire vive (jamais sur disque)
        self._access_token: str = ""
        self._user_email: str = ""
        self._user_role: str = ""
        self._user_pole_code: str = ""

    def attach_window(self, window: Any) -> None:
        self._window = window

    def set_auth_context(
        self,
        access_token: str = "",
        email: str = "",
        role: str = "",
        pole_code: str = "",
    ) -> Dict[str, Any]:
        with self._auth_lock:
            self._access_token = str(access_token or "").strip()
            self._user_email = str(email or "").strip()
            self._user_role = str(role or "").strip()
            self._user_pole_code = str(pole_code or "").strip()
            if not self._access_token:
                self._last_error = None
            authenticated = bool(self._access_token)
        return {"ok": True, "authenticated": authenticated}

    def get_sync_config(self) -> Dict[str, Any]:
        return load_sync_config()

    def save_sync_config(self, cfg: Dict[str, Any]) -> Dict[str, Any]:
        return save_sync_config(cfg)

    def choose_target_folder(self) -> Dict[str, Any]:
        if not self._window:
            return {"cancelled": True}
        result = self._window.create_file_dialog(webview.FOLDER_DIALOG)
        if result and len(result) > 0:
            folder = str(result[0])
            cfg = save_sync_config({"target_dir": folder})
            return {"cancelled": False, "target_dir": folder, "config": cfg}
        return {"cancelled": True}

    def run_sync_now(self) -> Dict[str, Any]:
        with self._auth_lock:
            access_token = self._access_token
            user_role = self._user_role
            user_pole_code = self._user_pole_code

        if not access_token:
            return {
                "status": "unauthenticated",
                "message": "Session expirée ou non connectée : veuillez vous authentifier sur le portail.",
            }
        if user_role not in ("admin", "pole_metier"):
            return {
                "status": "forbidden",
                "message": "La synchronisation automatique de dossier est réservée au Contrôle de Gestion et aux Pôles métiers.",
            }
        if not self._sync_lock.acquire(blocking=False):
            return {"status": "busy", "message": "Une synchronisation est déjà en cours."}
        with self._auth_lock:
            self._is_syncing = True
        try:
            cfg = load_sync_config()
            if not cfg.get("target_dir"):
                return {"status": "no_folder", "message": "Veuillez d'abord choisir un dossier de destination."}
            allowed_pole = user_pole_code if user_role == "pole_metier" else None
            summary = sync_folder(
                target_dir=cfg["target_dir"],
                layout_mode=cfg.get("layout_mode", "ANNEE_POLE"),
                access_token=access_token,
                purge_storage=bool(cfg.get("purge_storage_after_sync", False)),
                allowed_pole_code=allowed_pole,
            )
            with self._auth_lock:
                self._last_error = None
            save_sync_config({
                "last_sync_at": summary["synced_at"],
                "last_sync_summary": summary,
            })
            return summary
        except SyncLockError as exc:
            with self._auth_lock:
                self._last_error = str(exc)
            return {"status": "locked", "message": str(exc)}
        except Exception as exc:
            with self._auth_lock:
                self._last_error = str(exc)
            return {"status": "error", "message": str(exc)}
        finally:
            with self._auth_lock:
                self._is_syncing = False
            self._sync_lock.release()

    def get_sync_status(self) -> Dict[str, Any]:
        cfg = load_sync_config()
        with self._auth_lock:
            return {
                "is_desktop": True,
                "is_syncing": self._is_syncing,
                "authenticated": bool(self._access_token),
                "user_email": self._user_email,
                "user_role": self._user_role,
                "user_pole_code": self._user_pole_code,
                "last_error": self._last_error,
                "config": cfg,
            }

    def open_target_folder(self) -> Dict[str, Any]:
        cfg = load_sync_config()
        target = cfg.get("target_dir")
        if not target or not os.path.isdir(target):
            return {"ok": False, "message": "Dossier introuvable."}
        if sys.platform.startswith("win"):
            os.startfile(target)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", target])
        else:
            subprocess.Popen(["xdg-open", target])
        return {"ok": True}

    def open_local_storage_file(
        self, storage_path: str, bucket: str = "justificatifs-subventions"
    ) -> Dict[str, Any]:
        cfg = load_sync_config()
        target = cfg.get("target_dir")
        if not target or not os.path.isdir(target):
            return {"found": False, "opened": False}
        clean = normalize_storage_path(str(storage_path or ""), bucket or "justificatifs-subventions")
        if not clean:
            return {"found": False, "opened": False}

        root = Path(target).expanduser().resolve()
        manifest_path = root / MANIFEST_FILENAME
        manifest: Dict[str, Any] = {}
        if manifest_path.exists():
            try:
                loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    manifest = loaded
            except Exception:
                manifest = {}

        path_map = manifest.get("storage_path_map") or {}
        archived = manifest.get("archived_storage") or {}
        candidates: list[str] = []
        bucket_key = f"{bucket or 'justificatifs-subventions'}:{clean}"
        if isinstance(path_map, dict):
            if bucket_key in path_map:
                candidates.append(str(path_map[bucket_key]))
            if clean in path_map:
                candidates.append(str(path_map[clean]))
        candidates.append(f"Justificatifs_Storage/{clean}")

        base_name = clean.split("/")[-1]
        if base_name and isinstance(archived, dict):
            matches = [
                rel for rel in archived.keys()
                if rel.endswith(f"/{base_name}") or rel.endswith(f"_{base_name}")
            ]
            if len(matches) == 1:
                candidates.append(matches[0])

        for rel_posix in candidates:
            if not rel_posix:
                continue
            try:
                local_path = safe_resolve_under(root, *rel_posix.split("/"))
            except ValueError:
                continue
            if os.path.isfile(_win_long_path(local_path)):
                try:
                    if sys.platform.startswith("win"):
                        os.startfile(str(local_path))  # type: ignore[attr-defined]
                    elif sys.platform == "darwin":
                        subprocess.Popen(["open", str(local_path)])
                    else:
                        subprocess.Popen(["xdg-open", str(local_path)])
                    return {"found": True, "opened": True, "local_path": str(local_path)}
                except Exception as exc:
                    return {"found": True, "opened": False, "message": str(exc)}
        return {"found": False, "opened": False}


def start_background_sync_loop(bridge: DesktopBridge, stop_event: threading.Event) -> None:
    # Petite pause au démarrage pour laisser l'UI charger
    if stop_event.wait(3.0):
        return
    while not stop_event.is_set():
        cfg = load_sync_config()
        with bridge._auth_lock:
            can_sync = bool(bridge._access_token and bridge._user_role in ("admin", "pole_metier"))
        if cfg.get("auto_sync_enabled") and cfg.get("target_dir") and can_sync:
            bridge.run_sync_now()
        interval_sec = max(60, int(cfg.get("interval_minutes") or 5) * 60)
        if stop_event.wait(interval_sec):
            break


def main() -> None:
    web_root = resolve_web_root()
    handler = functools.partial(QuietStaticHandler, directory=str(web_root))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 47831), handler)
    except OSError:
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
    srv_thread.start()

    bridge = DesktopBridge()
    stop_event = threading.Event()
    bg_thread = threading.Thread(target=start_background_sync_loop, args=(bridge, stop_event), daemon=True)
    bg_thread.start()

    url = f"http://127.0.0.1:{port}/index.html"
    window = webview.create_window(
        title="Portail CCMVR — Conventions & Dossier Automatique",
        url=url,
        js_api=bridge,
        width=1360,
        height=880,
        min_size=(960, 640),
    )
    bridge.attach_window(window)

    try:
        webview.start(gui="edgechromium")
    except Exception:
        webview.start()
    finally:
        stop_event.set()
        server.shutdown()


if __name__ == "__main__":
    main()
