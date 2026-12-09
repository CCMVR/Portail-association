"""
Nettoyage pré-test du Portail CCMVR :
1. Retire le service CLAS ('autre_caf_clas') de la pré-sélection ACIJA (SIREN 484111950).
2. Supprime les comptes Auth + profiles de rôle 'association' pré-créés (préserve 100% des comptes staff/admin/élus/tech).
3. Vide email_contact sur demandesub2027_associations tout en conservant 100% des données historiques Enfance liées au SIREN.
4. Supprime les lignes public.structures sans dossiers/conventions/prestations/justificatifs (sinon vide email_contact = '').

Usage :
  python scripts/cleanup_pretest_2027.py --dry-run
  python scripts/cleanup_pretest_2027.py --apply
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent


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


def rest(base_url: str, key: str, method: str, path: str, body=None, prefer=None):
    return api_request(base_url, key, method, f"rest/v1/{path.lstrip('/')}", body=body, prefer=prefer)


def main():
    parser = argparse.ArgumentParser(description="Nettoyage pré-test Portail CCMVR")
    parser.add_argument("--dry-run", action="store_true", help="Affiche les actions sans modifier la base")
    parser.add_argument("--apply", action="store_true", help="Applique le nettoyage sur Supabase")
    args = parser.parse_args()

    load_env_file()
    base_url = os.environ.get("SUPABASE_URL", "").strip()
    secret_key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    )
    if not base_url or not secret_key:
        print("ERREUR : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis dans scripts/.env", file=sys.stderr)
        return 1

    apply_mode = args.apply and not args.dry_run
    print(f"=== Nettoyage pré-test Supabase ({'APPLY' if apply_mode else 'DRY-RUN'}) ===")

    # 1. Retrait CLAS d'ACIJA (484111950)
    acija_assos = rest(base_url, secret_key, "GET", "demandesub2027_associations?siren=eq.484111950&select=id,nom,siren") or []
    clas_services = []
    if acija_assos:
        asso_id = acija_assos[0]["id"]
        dossiers = rest(base_url, secret_key, "GET", f"demandesub2027_dossiers?association_id=eq.{asso_id}&select=id,statut") or []
        for d in dossiers:
            srvs = rest(
                base_url,
                secret_key,
                "GET",
                f"demandesub2027_services?dossier_id=eq.{d['id']}&client_key=eq.autre_caf_clas&select=id,client_key,libelle",
            ) or []
            clas_services.extend(srvs)

    print(f"1. Services CLAS ACIJA à retirer : {len(clas_services)} {[s['libelle'] for s in clas_services]}")
    if apply_mode:
        for s in clas_services:
            rest(base_url, secret_key, "DELETE", f"demandesub2027_services?id=eq.{s['id']}")

    # 2. Comptes association pré-créés (uniquement ceux rattachés à une structure pré-importée, hors @ccmvr.fr)
    all_profiles = rest(base_url, secret_key, "GET", "profiles?select=id,email,role,structure_id") or []
    asso_profiles = [
        p for p in all_profiles
        if p.get("role") == "association"
        and p.get("structure_id") is not None
        and not (p.get("email") or "").lower().endswith("@ccmvr.fr")
    ]
    staff_profiles = [p for p in all_profiles if p not in asso_profiles]
    print(f"2. Comptes profiles 'association' pré-créés à purger : {len(asso_profiles)} (autres comptes préservés : {len(staff_profiles)})")
    for p in asso_profiles:
        print(f"   - {p.get('email')} ({p.get('id')})")

    if apply_mode:
        for p in asso_profiles:
            uid = p["id"]
            rest(base_url, secret_key, "DELETE", f"profiles?id=eq.{uid}")
            try:
                api_request(base_url, secret_key, "DELETE", f"auth/v1/admin/users/{uid}")
            except Exception as e:
                print(f"   [WARN] auth.users delete {uid}: {e}")

    # 3. Vider email_contact sur demandesub2027_associations (en gardant toutes les données Enfance)
    enf_assos = rest(base_url, secret_key, "GET", "demandesub2027_associations?select=id,siren,nom,email_contact,structure_id") or []
    with_email = [a for a in enf_assos if a.get("email_contact")]
    print(f"3. Fiches demandesub2027_associations conservées : {len(enf_assos)} (dont {len(with_email)} avec email_contact à vider)")
    if apply_mode and enf_assos:
        rest(
            base_url,
            secret_key,
            "PATCH",
            "demandesub2027_associations?id=not.is.null",
            body={"email_contact": None},
            prefer="return=minimal",
        )

    # 4. Structures : supprimer uniquement celles sans dossiers/conventions/prestations/justificatifs
    structs = rest(base_url, secret_key, "GET", "structures?select=id,siret,nom_officiel,email_contact") or []
    dossiers_portail = rest(base_url, secret_key, "GET", "dossiers_subventions?select=structure_id") or []
    convs = rest(base_url, secret_key, "GET", "conventions?select=structure_id") or []
    prest = rest(base_url, secret_key, "GET", "prestations_nature_consommees?select=structure_id") or []
    justifs = rest(base_url, secret_key, "GET", "justificatifs_dossiers?select=structure_id") or []

    protected_ids = set(
        x["structure_id"]
        for arr in (dossiers_portail, convs, prest, justifs)
        for x in arr
        if x.get("structure_id")
    )
    to_delete_structs = [s for s in structs if s["id"] not in protected_ids]
    to_clear_structs = [s for s in structs if s["id"] in protected_ids]
    print(f"4. Structures : {len(to_delete_structs)} sans activité portail à supprimer, {len(to_clear_structs)} avec activité portail à conserver (email vidé)")

    if apply_mode:
        for s in to_delete_structs:
            rest(base_url, secret_key, "DELETE", f"structures?id=eq.{s['id']}")
        for s in to_clear_structs:
            rest(base_url, secret_key, "PATCH", f"structures?id=eq.{s['id']}", body={"email_contact": ""})

    print("=== Terminé ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
