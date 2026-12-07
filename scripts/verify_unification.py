"""
Audit statique & sécurité de l'unification Portail CCMVR v6.0.
Vérifie les références HTML/SW/ES6, la séparation app-asso.js / app-asso-suivi.js,
l'absence de clés secrètes dans les fichiers versionnés et l'équilibre SQL.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
errors = []


def check_file_exists(rel: str, source: str):
    target = (ROOT / rel).resolve()
    if not target.exists():
        errors.append(f"[{source}] Fichier introuvable : {rel}")


def check_html_assets(html_rel: str, base_dir: Path):
    html_path = ROOT / html_rel
    if not html_path.exists():
        errors.append(f"HTML manquant : {html_rel}")
        return
    txt = html_path.read_text(encoding="utf-8")
    for m in re.finditer(r'(?:src|href)=["\']([^"\']+)["\']', txt):
        ref = m.group(1)
        if ref.startswith(("http://", "https://", "mailto:", "#", "data:")):
            continue
        target = (base_dir / ref).resolve()
        if not target.exists():
            errors.append(f"[{html_rel}] Ressource introuvable : {ref}")


def check_sw_assets():
    sw_path = ROOT / "sw.js"
    txt = sw_path.read_text(encoding="utf-8")
    m = re.search(r"APP_SHELL_ASSETS\s*=\s*\[(.*?)\];", txt, re.S)
    if not m:
        errors.append("[sw.js] APP_SHELL_ASSETS introuvable")
        return
    for ref in re.findall(r"['\"]([^'\"]+)['\"]", m.group(1)):
        if ref == "./":
            continue
        target = (ROOT / ref.lstrip("./")).resolve()
        if not target.exists():
            errors.append(f"[sw.js] Asset absent du disque : {ref}")


def check_es6_imports():
    enf_js_dir = ROOT / "modules" / "enfance" / "js"
    for js_file in enf_js_dir.rglob("*.js"):
        txt = js_file.read_text(encoding="utf-8")
        for m in re.finditer(r"""from\s+['"](\.[^'"]+)['"]""", txt):
            rel = m.group(1)
            target = (js_file.parent / rel).resolve()
            if not target.exists():
                errors.append(f"[{js_file.relative_to(ROOT)}] Import ES6 cassé : {rel}")


def check_asso_split():
    moved = [
        "startMinibusOrNatureDemand",
        "renderAssoMinibusAndNature",
        "handleAssoReserveMinibus",
        "renderAssoConventions",
        "openCompleteIncompleteDossier",
        "submitIncompleteComplements",
    ]
    asso_txt = (ROOT / "js" / "app-asso.js").read_text(encoding="utf-8")
    suivi_txt = (ROOT / "js" / "app-asso-suivi.js").read_text(encoding="utf-8")
    for fn in moved:
        if re.search(rf"\b{fn}\s*\(", asso_txt):
            errors.append(f"[Split] Méthode {fn} encore définie en doublon dans js/app-asso.js")
        if not re.search(rf"\b{fn}\s*\(", suivi_txt):
            errors.append(f"[Split] Méthode {fn} manquante dans js/app-asso-suivi.js")


def check_sql_sanity():
    sql_path = ROOT / "supabase_migration_unification_enfance_2027.sql"
    txt = sql_path.read_text(encoding="utf-8")
    dollar_count = txt.count("$$")
    if dollar_count % 2 != 0:
        errors.append(f"[SQL] Délimiteurs $$ non équilibrés ({dollar_count})")
    required_fns = [
        "ccmvr_is_elu",
        "ccmvr_can_read_enfance_2027",
        "ccmvr_can_write_enfance_2027",
        "demandesub2027_resolve_auth_association",
        "demandesub2027_sync_to_portail_dossier",
        "demandesub2027_get_my_dossier_auth",
        "demandesub2027_save_my_dossier_auth",
        "demandesub2027_submit_my_dossier_auth",
        "demandesub2027_register_my_document_auth",
        "demandesub2027_apply_proposition_to_portail",
        "demandesub2027_set_statut_staff",
    ]
    for fn in required_fns:
        if f"FUNCTION public.{fn}(" not in txt:
            errors.append(f"[SQL] Fonction manquante : public.{fn}")


def check_security_and_git():
    secret_patterns = [
        re.compile(r"sb_secret_[A-Za-z0-9_-]{8,}"),
        re.compile(r"SERVICE_ROLE_KEY\s*=\s*['\"]eyJ"),
    ]
    scan_dirs = [ROOT / "js", ROOT / "modules" / "enfance", ROOT / "scripts"]
    for d in scan_dirs:
        if not d.exists():
            continue
        for f in d.rglob("*"):
            if not f.is_file() or f.suffix not in (".js", ".html", ".py", ".sql", ".md"):
                continue
            txt = f.read_text(encoding="utf-8", errors="ignore")
            for pat in secret_patterns:
                if pat.search(txt):
                    errors.append(f"[Sécurité] Motif secret détecté dans {f.relative_to(ROOT)}")

    res = subprocess.run(
        ["git", "status", "--porcelain"],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
    )
    for line in res.stdout.splitlines():
        path_part = line[3:].strip()
        if (
            "ANNEXES/" in path_part
            or "publipostage_" in path_part
            or path_part == "scripts/.env"
            or path_part.endswith("/.env")
        ):
            errors.append(f"[Git] Fichier sensible/exclu visible dans git status : {line}")


def main():
    check_html_assets("index.html", ROOT)
    check_html_assets("modules/enfance/index.html", ROOT / "modules" / "enfance")
    check_sw_assets()
    check_es6_imports()
    check_asso_split()
    check_sql_sanity()
    check_security_and_git()

    if errors:
        print("ECHEC AUDIT :", file=sys.stderr)
        for e in errors:
            print(" -", e, file=sys.stderr)
        return 1

    print("OK : Audit statique, ES6, SQL, split AssoSuivi et sécurité Git 100% conformes (0 erreur).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
