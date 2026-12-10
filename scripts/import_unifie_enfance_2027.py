"""
Script unifié d'extraction 2026, d'import vers le Portail CCMVR (fnudhgwtgqznstnmzdfp)
et de pré-création sécurisée des comptes Associations & Élus pour la campagne 2027.

Ne modifie rien dans ANNEXES/.

Usage :
  python scripts/import_unifie_enfance_2027.py --dry-run
  python scripts/import_unifie_enfance_2027.py --apply
  python scripts/import_unifie_enfance_2027.py --apply --provision-accounts
"""

import argparse
import csv
import datetime
import importlib.util
import json
import os
import re
import secrets
import string
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent
LEGACY_IMPORT_PATH = SCRIPTS_DIR / "import_2026_legacy.py"


def load_legacy_extractor():
    if not LEGACY_IMPORT_PATH.exists():
        raise FileNotFoundError(
            f"Extracteur source introuvable : {LEGACY_IMPORT_PATH}"
        )
    spec = importlib.util.spec_from_file_location("legacy_import_2026", str(LEGACY_IMPORT_PATH))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_env_file():
    for env_path in (SCRIPTS_DIR / ".env", ROOT_DIR / ".env"):
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def api_request(base_url: str, secret_key: str, method: str, endpoint: str, body=None, prefer=None):
    url = f"{base_url.rstrip('/')}/{endpoint.lstrip('/')}"
    headers = {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer

    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code} sur {method} {endpoint} : {err_body}") from e


def rest_request(base_url: str, secret_key: str, method: str, path: str, body=None, prefer=None):
    return api_request(base_url, secret_key, method, f"rest/v1/{path.lstrip('/')}", body=body, prefer=prefer)


def lookup_siret_api_gouv(siren: str) -> str:
    try:
        url = f"https://recherche-entreprises.api.gouv.fr/search?q={urllib.parse.quote(siren)}&per_page=3"
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for item in data.get("results", []):
            if item.get("siren") == siren:
                siret = (item.get("siege") or {}).get("siret") or ""
                if len(siret) == 14 and siret.startswith(siren):
                    return siret
    except Exception:
        pass
    return f"{siren}00000"


def generate_temp_password(length: int = 12) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%"
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if (
            any(c.islower() for c in pwd)
            and any(c.isupper() for c in pwd)
            and any(c.isdigit() for c in pwd)
        ):
            return pwd


def is_valid_email(email: str) -> bool:
    if not email:
        return False
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email.strip().lower()))


def ensure_auth_user(base_url: str, secret_key: str, existing_users_by_email: dict, email: str, nom_complet: str, role: str, structure_id=None, pole_code=None):
    clean_email = email.strip().lower()
    user_id = existing_users_by_email.get(clean_email)
    temp_password = ""
    status = "EXISTAIT_DEJA"

    if not user_id:
        temp_password = generate_temp_password(12)
        created = api_request(
            base_url,
            secret_key,
            "POST",
            "auth/v1/admin/users",
            body={
                "email": clean_email,
                "password": temp_password,
                "email_confirm": True,
                "user_metadata": {
                    "nom_complet": nom_complet,
                    "role": role,
                },
            },
        )
        user_id = created["id"]
        existing_users_by_email[clean_email] = user_id
        status = "CREE"

    profile_payload = {
        "id": user_id,
        "email": clean_email,
        "nom_complet": nom_complet,
        "role": role,
        "pole_code": pole_code,
        "structure_id": structure_id,
    }
    rest_request(
        base_url,
        secret_key,
        "POST",
        "profiles?on_conflict=id",
        body=profile_payload,
        prefer="resolution=merge-duplicates,return=minimal",
    )
    return status, temp_password


def fetch_all_auth_users(base_url: str, secret_key: str) -> dict:
    users_by_email = {}
    page = 1
    while True:
        res = api_request(base_url, secret_key, "GET", f"auth/v1/admin/users?page={page}&per_page=200")
        batch = res.get("users", []) if isinstance(res, dict) else []
        if not batch:
            break
        for u in batch:
            em = (u.get("email") or "").strip().lower()
            if em:
                users_by_email[em] = u["id"]
        if len(batch) < 200:
            break
        page += 1
    return users_by_email


def write_unified_report(consolidated, anomalies, legacy_mod):
    report_path = SCRIPTS_DIR / "rapport_import_unifie_2027.md"
    lines = [
        "# Rapport d'Analyse & Import Unifié Enfance-Jeunesse 2027 (Portail CCMVR)",
        "",
        f"Généré le : `{datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}`",
        "",
        f"## 1. Synthèse : **{len(consolidated)} associations (SIREN uniques)** consolidées",
        "",
        "| SIREN | SIRET retenu | Association | Commune | Email | Services 2026 | Bilans |",
        "|---|---|---|---|---|---|---|",
    ]
    for item in consolidated:
        a = item["association"]
        srvs = ", ".join(s["libelle"] for s in item["services"])
        bil_yrs = ", ".join(str(b["annee"]) for b in item["bilan"]) or "Aucun"
        siret_disp = a.get("siret_siege") or f"{a['siren']}00000 (à confirmer)"
        lines.append(
            f"| `{a['siren']}` | `{siret_disp}` | {a['nom']} | {a.get('commune') or '—'} | {a.get('email_contact') or '—'} | {srvs} | {bil_yrs} |"
        )

    lines.extend([
        "",
        "## 2. Anomalies détectées lors de l'extraction 2026",
        "",
    ])
    for an in anomalies:
        lines.append(f"- {an}")

    lines.extend([
        "",
        "## 3. Associations Solidarités 2026 sans classeur Excel (Parcours CERFA disponible)",
        "",
        "| Association | Commune | Objet | Subv. 2025 | Demandé 2026 |",
        "|---|---|---|---:|---:|",
    ])
    for sol in getattr(legacy_mod, "SOLIDARITES_SANS_EXCEL", []):
        lines.append(f"| {sol['nom']} | {sol['commune']} | {sol['objet']} | {sol['subv_2025']} € | {sol['subv_2026_dem']} € |")

    report_path.write_text("\n".join(lines), encoding="utf-8")
    return report_path


def collect_emails_for_item(item: dict, legacy_mod, anomalies: list[str]) -> list[str]:
    """Collecte l'email principal et tous les emails secondaires d'un SIREN fusionné (sans modifier ANNEXES/)."""
    multi_fallback = {
        "392397469": ["clsh.bas@netcourrier.com", "contact@rpefarandole.fr"],
    }
    emails: list[str] = []
    seen: set[str] = set()

    def add_email(raw_val) -> None:
        cleaned = legacy_mod.clean_email(raw_val) if hasattr(legacy_mod, "clean_email") else str(raw_val or "").strip().lower()
        if cleaned and is_valid_email(cleaned) and cleaned not in seen:
            seen.add(cleaned)
            emails.append(cleaned)

    asso_raw = item.get("association") or {}
    siren = asso_raw.get("siren") or ""
    add_email(asso_raw.get("email_contact"))

    # Extraction depuis les classeurs sources fusionnés
    subv_dir = getattr(legacy_mod, "SUBV_2026_DIR", None)
    if subv_dir is not None:
        try:
            import openpyxl
            for rel in item.get("source_files") or []:
                xlsx_path = subv_dir / rel
                if not xlsx_path.exists():
                    continue
                wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
                try:
                    if "Fiche identité" in wb.sheetnames:
                        add_email(wb["Fiche identité"]["B4"].value)
                finally:
                    wb.close()
        except Exception:
            pass

    # Complément via anomalies d'extraction citant ce SIREN + filet de sécurité multi-établissements
    for an in anomalies or []:
        if siren and siren in an:
            for found in re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", an):
                add_email(found)

    for fb_mail in multi_fallback.get(siren, []):
        add_email(fb_mail)

    return emails


def apply_unified_import(consolidated, anomalies, legacy_mod, base_url: str, secret_key: str, portal_base_url: str, provision_accounts: bool):
    existing_structs = rest_request(base_url, secret_key, "GET", "structures?select=id,siret,nom_officiel,email_contact") or []
    struct_by_siren = {}
    for st in existing_structs:
        digits = re.sub(r"\D", "", st.get("siret") or "")
        if len(digits) >= 9:
            struct_by_siren[digits[:9]] = st

    auth_users_by_email = fetch_all_auth_users(base_url, secret_key) if provision_accounts else {}
    publipostage_rows = []

    if provision_accounts:
        elu_status, elu_pwd = ensure_auth_user(
            base_url, secret_key, auth_users_by_email,
            email="elus@ccmvr.fr",
            nom_complet="Élus & Commission CCMVR",
            role="elu",
            structure_id=None,
            pole_code=None,
        )
        print(f"  [ELU] elus@ccmvr.fr -> {elu_status}" + (f" (mdp temporaire: {elu_pwd})" if elu_pwd else ""))
        publipostage_rows.append({
            "Nom": "Élus & Commission CCMVR (Compte Lecture Seule)",
            "Commune": "Intercommunal",
            "SIREN": "CCMVR-ELU",
            "SIRET": "",
            "Email": "elus@ccmvr.fr",
            "Statut_Compte": elu_status,
            "Mot_De_Passe_Temporaire": elu_pwd,
            "Lien_Portail": portal_base_url,
            "Services": "Consultation Commission & Synthèse",
        })

    for item in consolidated:
        asso_raw = dict(item["association"])
        siren = asso_raw["siren"]
        siret = re.sub(r"\D", "", asso_raw.get("siret_siege") or "")
        if len(siret) != 14:
            siret = lookup_siret_api_gouv(siren)
            asso_raw["siret_siege"] = siret

        email = ""  # Ne pas pré-enregistrer d'e-mail avant la création du compte par l'association
        existing_st = struct_by_siren.get(siren)
        structure_id = existing_st["id"] if existing_st else None

        asso_raw["email_contact"] = None
        asso_raw["structure_id"] = structure_id

        res_asso = rest_request(
            base_url, secret_key, "POST",
            "demandesub2027_associations?on_conflict=siren",
            body=asso_raw,
            prefer="resolution=merge-duplicates,return=representation",
        )
        asso_row = res_asso[0]
        asso_id = asso_row["id"]

        filtered_services = [
            s for s in (item.get("services") or [])
            if not (siren == "484111950" and s.get("client_key") == "autre_caf_clas")
        ]

        existing_dos = rest_request(
            base_url, secret_key, "GET",
            f"demandesub2027_dossiers?association_id=eq.{asso_id}&annee_campagne=eq.2027&select=id,statut",
        )
        if existing_dos and existing_dos[0]["statut"] != "non_commence":
            print(f"  [SKIP DOSSIER] {asso_row['nom']} ({siren}) : déjà en statut '{existing_dos[0]['statut']}'")
        else:
            dos_payload = dict(item["dossier"])
            dos_payload["association_id"] = asso_id
            res_dos = rest_request(
                base_url, secret_key, "POST",
                "demandesub2027_dossiers?on_conflict=association_id,annee_campagne",
                body=dos_payload,
                prefer="resolution=merge-duplicates,return=representation",
            )
            dossier_id = res_dos[0]["id"]

            key_to_id = {}
            if filtered_services:
                srv_payloads = legacy_mod.normalize_rows([dict(s, dossier_id=dossier_id) for s in filtered_services])
                res_srvs = rest_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_services?on_conflict=dossier_id,client_key",
                    body=srv_payloads,
                    prefer="resolution=merge-duplicates,return=representation",
                )
                for sr in res_srvs:
                    key_to_id[sr["client_key"]] = sr["id"]

            rest_request(
                base_url, secret_key, "DELETE",
                f"demandesub2027_charges?dossier_id=eq.{dossier_id}&annee=in.(2024,2025)",
            )
            filtered_charges = [
                c for c in (item["charges"] or [])
                if not (siren == "484111950" and c.get("service_client_key") == "autre_caf_clas")
            ]
            if filtered_charges:
                chg_payloads = []
                for c in filtered_charges:
                    c_copy = {k: v for k, v in c.items() if k != "service_client_key"}
                    c_copy["dossier_id"] = dossier_id
                    ck = c.get("service_client_key")
                    c_copy["service_id"] = key_to_id.get(ck) if ck else None
                    chg_payloads.append(c_copy)
                rest_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_charges",
                    body=legacy_mod.normalize_rows(chg_payloads),
                    prefer="return=minimal",
                )

            rest_request(
                base_url, secret_key, "DELETE",
                f"demandesub2027_recettes?dossier_id=eq.{dossier_id}&annee=in.(2024,2025)",
            )
            filtered_recettes = [
                r_row for r_row in (item["recettes"] or [])
                if not (siren == "484111950" and r_row.get("service_client_key") == "autre_caf_clas")
            ]
            if filtered_recettes:
                rec_payloads = []
                for r_row in filtered_recettes:
                    r_copy = {k: v for k, v in r_row.items() if k != "service_client_key"}
                    r_copy["dossier_id"] = dossier_id
                    ck = r_row.get("service_client_key")
                    r_copy["service_id"] = key_to_id.get(ck) if ck else None
                    rec_payloads.append(r_copy)
                rest_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_recettes",
                    body=legacy_mod.normalize_rows(rec_payloads),
                    prefer="return=minimal",
                )

            if item["bilan"]:
                bil_payloads = legacy_mod.normalize_rows([dict(b, dossier_id=dossier_id) for b in item["bilan"]])
                rest_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_bilan?on_conflict=dossier_id,annee",
                    body=bil_payloads,
                    prefer="resolution=merge-duplicates,return=minimal",
                )

            print(
                f"  [OK] {asso_row['nom']} ({siren}) -> structure_id={structure_id} | "
                f"{len(item['services'])} srv | {len(item['charges'])} chg | {len(item['recettes'])} rec | {len(item['bilan'])} bil"
            )

        emails_list = collect_emails_for_item(item, legacy_mod, anomalies) if provision_accounts else []
        if provision_accounts and not emails_list and is_valid_email(email):
            emails_list = [email]

        if not provision_accounts or not emails_list:
            publipostage_rows.append({
                "Nom": asso_row["nom"],
                "Commune": asso_row.get("commune") or "",
                "SIREN": siren,
                "SIRET": siret,
                "Email": "",
                "Statut_Compte": "CREATION_AUTONOME_PAR_SIREN" if not provision_accounts else "EMAIL_MANQUANT_OU_INVALIDE",
                "Mot_De_Passe_Temporaire": "",
                "Lien_Portail": portal_base_url,
                "Services": " | ".join(s["libelle"] for s in filtered_services),
            })
        else:
            for idx_mail, target_email in enumerate(emails_list):
                acct_status = "NON_PROVISIONNE"
                temp_pwd = ""
                if provision_accounts:
                    if structure_id is None:
                        acct_status = "STRUCTURE_INCONNUE_SKIP_AUTH"
                        print(f"  [SKIP AUTH] {asso_row['nom']} ({siren}) : structure_id est None — aucun compte Auth provisionné.")
                    else:
                        acct_status, temp_pwd = ensure_auth_user(
                            base_url, secret_key, auth_users_by_email,
                            email=target_email,
                            nom_complet=asso_row["nom"],
                            role="association",
                            structure_id=structure_id,
                            pole_code=None,
                        )
                publipostage_rows.append({
                    "Nom": asso_row["nom"] if idx_mail == 0 else f"{asso_row['nom']} (Interlocuteur {idx_mail + 1})",
                    "Commune": asso_row.get("commune") or "",
                    "SIREN": siren,
                    "SIRET": siret,
                    "Email": target_email,
                    "Statut_Compte": acct_status,
                    "Mot_De_Passe_Temporaire": temp_pwd,
                    "Lien_Portail": portal_base_url,
                    "Services": " | ".join(s["libelle"] for s in filtered_services),
                })

    if provision_accounts or publipostage_rows:
        csv_path = SCRIPTS_DIR / "publipostage_portail_2027.csv"
        with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(
                f,
                fieldnames=[
                    "Nom", "Commune", "SIREN", "SIRET", "Email",
                    "Statut_Compte", "Mot_De_Passe_Temporaire", "Lien_Portail", "Services",
                ],
                delimiter=";",
            )
            writer.writeheader()
            writer.writerows(publipostage_rows)
        print(f"\nFichier de publipostage généré (local uniquement, ignoré par Git) : {csv_path}")


def main():
    parser = argparse.ArgumentParser(
        description="Import unifié 2026 & pré-création des comptes Portail CCMVR 2027"
    )
    parser.add_argument("--dry-run", action="store_true", help="Analyse uniquement (par défaut)")
    parser.add_argument("--apply", action="store_true", help="Exécute l'import vers Supabase")
    parser.add_argument("--provision-accounts", action="store_true", help="Pré-crée les comptes Supabase Auth (Associations + Élus) et génère le CSV de publipostage")
    args = parser.parse_args()

    legacy_mod = load_legacy_extractor()
    consolidated, anomalies, _ = legacy_mod.extract_all()

    report_path = write_unified_report(consolidated, anomalies, legacy_mod)
    preview_path = SCRIPTS_DIR / "preview_unifie_2027.json"
    preview_path.write_text(json.dumps(consolidated, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Extraction terminée : {len(consolidated)} SIREN uniques, {len(anomalies)} anomalies tracées.")
    print(f"Rapport écrit : {report_path}")

    if not args.apply:
        print("Mode --dry-run : aucune écriture dans Supabase effectuée.")
        return 0

    load_env_file()
    base_url = os.environ.get("SUPABASE_URL", "").strip()
    secret_key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    )
    portal_base_url = os.environ.get(
        "PORTAL_BASE_URL",
        "https://mjacquiot.github.io/Conventions-mutualisation-2026/",
    ).strip()

    if not base_url or not secret_key or secret_key.startswith("<"):
        print("ERREUR : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être définis dans scripts/.env.", file=sys.stderr)
        return 1

    print("\nDémarrage de l'import unifié vers le Supabase du Portail Général...")
    apply_unified_import(
        consolidated,
        anomalies,
        legacy_mod,
        base_url,
        secret_key,
        portal_base_url,
        provision_accounts=args.provision_accounts,
    )
    print("Import unifié terminé avec succès.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
