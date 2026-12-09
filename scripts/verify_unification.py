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


def check_module_splits():
    splits = [
        (
            "js/app-asso.js",
            "js/app-asso-suivi.js",
            [
                "startMinibusOrNatureDemand",
                "renderAssoMinibusAndNature",
                "handleAssoReserveMinibus",
                "renderAssoConventions",
                "openCompleteIncompleteDossier",
                "submitIncompleteComplements",
            ],
        ),
        (
            "js/app-asso.js",
            "js/app-asso-demande.js",
            [
                "renderAssoDemandeForm",
                "handleSubmitGrantApplication",
                "selectBudgetType",
                "handleSaveDraftDemande",
                "resumeDraftDemande",
                "deleteDraftDemande",
            ],
        ),
        (
            "js/app-pole.js",
            "js/app-pole-config.js",
            [
                "renderPoleCriteresConfig",
                "openEditCategoryModal",
                "handleSaveCategory",
                "handleSaveCritere",
                "handleSaveVolet",
                "handleDeleteVolet",
            ],
        ),
        (
            "js/store.js",
            "js/store-tech.js",
            [
                "addPrestationNature",
                "saveEtatDesLieuxPrestation",
                "fetchTechDataFromSupabase",
                "saveInterventionTechnique",
                "deleteInterventionTechnique",
            ],
        ),
    ]
    for src_rel, dst_rel, fns in splits:
        src_path = ROOT / src_rel
        dst_path = ROOT / dst_rel
        if not src_path.exists():
            errors.append(f"[Split] Fichier manquant : {src_rel}")
            continue
        if not dst_path.exists():
            errors.append(f"[Split] Fichier manquant : {dst_rel}")
            continue
        src_txt = src_path.read_text(encoding="utf-8")
        dst_txt = dst_path.read_text(encoding="utf-8")
        for fn in fns:
            if re.search(rf"^\s*(?:async\s+)?{fn}\s*\(", src_txt, re.M):
                errors.append(f"[Split] Méthode {fn} encore définie en doublon dans {src_rel}")
            if not re.search(rf"^\s*(?:async\s+)?{fn}\s*\(", dst_txt, re.M):
                errors.append(f"[Split] Méthode {fn} manquante dans {dst_rel}")

    pole_cfg = (ROOT / "js" / "app-pole-config.js").read_text(encoding="utf-8")
    for fn in ("handleSaveCategory", "handleSaveCritere", "handleSaveVolet", "handleDeleteVolet"):
        if not re.search(rf"^\s*async\s+{fn}\s*\(", pole_cfg, re.M):
            errors.append(f"[Async] {fn} doit être déclaré async dans js/app-pole-config.js")


def check_sql_sanity():
    expected_sql = (
        "sql/00_schema_supabase.sql",
        "sql/01_services_techniques.sql",
        "sql/02_production_hardening.sql",
        "sql/03_unification_enfance_2027.sql",
        "sql/04_correctifs_v6_0_1.sql",
        "sql/05_hardening_v6_0_2.sql",
        "sql/06_multi_comptes_et_recettes_caf.sql",
    )
    for sql_name in expected_sql:
        sql_path = ROOT / sql_name
        if not sql_path.exists():
            errors.append(f"[SQL] Fichier manquant : {sql_name}")
            continue
        txt = sql_path.read_text(encoding="utf-8")
        dollar_count = txt.count("$$")
        if dollar_count % 2 != 0:
            errors.append(f"[SQL:{sql_name}] Délimiteurs $$ non équilibrés ({dollar_count})")

    root_sqls = list(ROOT.glob("*.sql"))
    if root_sqls:
        errors.append(f"[Structure] Fichiers .sql résiduels à la racine : {[p.name for p in root_sqls]}")

    unif_path = ROOT / "sql/03_unification_enfance_2027.sql"
    if unif_path.exists():
        txt = unif_path.read_text(encoding="utf-8")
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
    scan_dirs = [ROOT / "js", ROOT / "modules" / "enfance", ROOT / "scripts", ROOT / "sql"]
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


def check_js_delimiters():
    regex_kw = {
        "return", "case", "throw", "typeof", "instanceof", "in", "of",
        "delete", "void", "else", "do", "yield", "await",
    }
    for d in (ROOT / "js", ROOT / "modules" / "enfance" / "js"):
        if not d.exists():
            continue
        for f in sorted(d.rglob("*.js")):
            if f.name.endswith(".min.js"):
                continue
            txt = f.read_text(encoding="utf-8")
            stack, i, n, state, tmpl_stack, last_tok = [], 0, len(txt), "CODE", [], ""
            err_msg = None
            while i < n:
                c = txt[i]
                nxt = txt[i + 1] if i + 1 < n else ""
                if state == "LINE_COMMENT":
                    if c == "\n":
                        state = "CODE"
                elif state == "BLOCK_COMMENT":
                    if c == "*" and nxt == "/":
                        state = "CODE"
                        i += 1
                elif state == "SQ":
                    if c == "\\":
                        i += 1
                    elif c == "'":
                        state, last_tok = "CODE", "LIT"
                elif state == "DQ":
                    if c == "\\":
                        i += 1
                    elif c == '"':
                        state, last_tok = "CODE", "LIT"
                elif state == "REGEX":
                    if c == "\\":
                        i += 1
                    elif c == "[":
                        state = "REGEX_CLASS"
                    elif c == "/":
                        state, last_tok = "CODE", "LIT"
                elif state == "REGEX_CLASS":
                    if c == "\\":
                        i += 1
                    elif c == "]":
                        state = "REGEX"
                elif state == "TMPL":
                    if c == "\\":
                        i += 1
                    elif c == "`":
                        state, last_tok = "CODE", "LIT"
                    elif c == "$" and nxt == "{":
                        tmpl_stack.append(len(stack))
                        stack.append("{")
                        state, last_tok = "CODE", "{"
                        i += 1
                else:
                    if c == "/" and nxt == "/":
                        state = "LINE_COMMENT"
                        i += 1
                    elif c == "/" and nxt == "*":
                        state = "BLOCK_COMMENT"
                        i += 1
                    elif c == "/" and (last_tok in ("", "(", "=", ":", ",", "[", "!", "&", "|", "?", ";", "{", "}", "=>") or last_tok in regex_kw):
                        state = "REGEX"
                    elif c == "'":
                        state = "SQ"
                    elif c == '"':
                        state = "DQ"
                    elif c == "`":
                        state = "TMPL"
                    elif c.isalpha() or c in ("_", "$"):
                        j = i + 1
                        while j < n and (txt[j].isalnum() or txt[j] in ("_", "$")):
                            j += 1
                        last_tok = txt[i:j]
                        i = j - 1
                    elif c.isdigit():
                        j = i + 1
                        while j < n and (txt[j].isalnum() or txt[j] == "."):
                            j += 1
                        last_tok = "NUM"
                        i = j - 1
                    elif c == "=" and nxt == ">":
                        last_tok = "=>"
                        i += 1
                    elif c in "({[":
                        stack.append(c)
                        last_tok = c
                    elif c in ")}]":
                        expected = {"}": "{", ")": "(", "]": "["}[c]
                        if not stack or stack[-1] != expected:
                            line_no = txt[:i].count("\n") + 1
                            err_msg = f"Délimiteur {c} inattendu ligne {line_no}"
                            break
                        stack.pop()
                        last_tok = c
                        if tmpl_stack and len(stack) == tmpl_stack[-1]:
                            tmpl_stack.pop()
                            state = "TMPL"
                    elif not c.isspace():
                        last_tok = c
                i += 1
            if err_msg:
                errors.append(f"[JS:{f.relative_to(ROOT)}] {err_msg}")
            elif stack or state != "CODE":
                errors.append(f"[JS:{f.relative_to(ROOT)}] Fin de fichier non fermée (stack={stack[-3:]}, state={state})")


def main():
    check_html_assets("index.html", ROOT)
    check_html_assets("modules/enfance/index.html", ROOT / "modules" / "enfance")
    check_sw_assets()
    check_es6_imports()
    check_module_splits()
    check_js_delimiters()
    check_sql_sanity()
    check_security_and_git()

    if errors:
        print("ECHEC AUDIT :", file=sys.stderr)
        for e in errors:
            print(" -", e, file=sys.stderr)
        return 1

    print("OK : Audit statique, ES6, SQL, splits modulaires et sécurité Git 100% conformes (0 erreur).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
