"""
Audit statique & anti-régression du Portail CCMVR v6.6.2.
Vérifie :
- Références HTML / SW / ES6 (Enfance & Sport) et synchronisation exhaustive index.html <-> sw.js
- Splits modulaires (app-core/auth, app-cdg/cdg-admin, app-technique/technique-admin, app-asso*, app-pole*, store*) et async/await critiques
- Lexer JS complet : délimiteurs + détection redéclarations const/let dans un même bloc
- Collisions de méthodes et propriétés dans Object.assign(CCMVR.App, ...)
- Références d'appels CCMVR.App.*(), Store.*(), FinanceEngine.*(), DocGenerator.*(), NotificationService.*()
- SQL (00 à 18), sécurité Git, et cohérence documentaire (.md)
- Exécution moteur V8 réel optionnelle via --browser
"""

import argparse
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
    sw_js_refs = set()
    for ref in re.findall(r"['\"]([^'\"]+)['\"]", m.group(1)):
        if ref == "./":
            continue
        clean = ref.lstrip("./")
        target = (ROOT / clean).resolve()
        if not target.exists():
            errors.append(f"[sw.js] Asset absent du disque : {ref}")
        if clean.startswith("js/") and clean.endswith(".js"):
            sw_js_refs.add(clean)

    # Synchronisation exhaustive index.html <-> sw.js pour les scripts js/*.js
    idx_txt = (ROOT / "index.html").read_text(encoding="utf-8")
    idx_js_refs = set(re.findall(r'<script\s+src=["\'](js/[^"\']+\.js)["\']', idx_txt))
    for missing_in_sw in sorted(idx_js_refs - sw_js_refs):
        errors.append(f"[Sync SW] Script présent dans index.html mais absent de sw.js : {missing_in_sw}")
    for extra_in_sw in sorted(sw_js_refs - idx_js_refs):
        errors.append(f"[Sync SW] Script présent dans sw.js mais absent de index.html : {extra_in_sw}")


def check_es6_imports():
    for js_dir in (ROOT / "modules" / "enfance" / "js", ROOT / "modules" / "sport" / "js"):
        if not js_dir.exists():
            continue
        for js_file in js_dir.rglob("*.js"):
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
        (
            "js/store.js",
            "js/store-dossiers.js",
            [
                "getEnrichedDossiers",
                "isDossierSoumisCdg",
                "getCumulAnnuelStructure",
                "submitGrantApplication",
                "updateDossierInstruction",
                "deleteDossierAndRelatedData",
            ],
        ),
        (
            "js/store.js",
            "js/store-conventions.js",
            [
                "getEnrichedConventions",
                "saveConventionCustomMeta",
                "createAvenant",
                "signConvention",
                "transmettreConventionAsso",
                "saveSocleCommunArticles",
            ],
        ),
        (
            "js/app-core.js",
            "js/app-auth.js",
            [
                "renderAuthScreen",
                "handleLoginSubmit",
                "handleSignupSubmit",
                "handleConfirmSignupOtp",
                "renderRestrictedAccessScreen",
                "handleLogout",
            ],
        ),
        (
            "js/app-cdg.js",
            "js/app-cdg-admin.js",
            [
                "downloadNetworkBackupScript",
                "renderCdgRolesAdmin",
                "handleSaveUserProfile",
                "renderCdgAvances",
                "handleSaveAvanceCampagneConfig",
                "exportDemandesAvancesCsv",
            ],
        ),
        (
            "js/app-technique.js",
            "js/app-technique-admin.js",
            [
                "renderTechDashboardJournal",
                "exportTechInterventionsCsv",
                "renderTechAdministration",
                "handleSaveAgentTechnique",
                "handleSaveEquipementModal",
            ],
        ),
        (
            "js/store.js",
            "js/store-config-files.js",
            [
                "getPoleCategories",
                "savePoleCategories",
                "uploadJustificatifFile",
                "getJustificatifSignedUrl",
                "uploadConventionScanPdf",
                "deleteJustificatifFile",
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
        "sql/07_audit_hardening_v6_2_0.sql",
        "sql/08_cleanup_and_hardening.sql",
        "sql/09_rename_structure_usage.sql",
        "sql/10_module_sport_2027.sql",
        "sql/11_sport_2027_hotfix.sql",
        "sql/12_sport_rls_consolidation_v6_4_2.sql",
        "sql/13_fixes_uploads_checklist_and_incomplete_v6_4_3.sql",
        "sql/14_prelaunch_hardening_v6_4_4.sql",
        "sql/15_v6_5_0_field_fixes.sql",
        "sql/16_v6_6_0_sport_workflow_avances.sql",
        "sql/17_v6_6_1_cleanup_and_indexes.sql",
        "sql/18_v6_6_2_security_and_cleanup.sql",
        "sql/19_v6_6_3_cleanup_and_hardening.sql",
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

    sport_path = ROOT / "sql/10_module_sport_2027.sql"
    if sport_path.exists():
        stxt = sport_path.read_text(encoding="utf-8")
        sport_fns = [
            "sport2027_get_my_dossier_auth",
            "sport2027_save_my_dossier_auth",
            "sport2027_submit_my_dossier_auth",
            "sport2027_apply_proposition_to_portail",
            "sport2027_save_campagne_config",
            "sport2027_set_statut_staff",
        ]
        for fn in sport_fns:
            if f"FUNCTION public.{fn}(" not in stxt:
                errors.append(f"[SQL:Sport] Fonction manquante : public.{fn}")


def check_security_and_git():
    secret_patterns = [
        re.compile(r"sb_secret_[A-Za-z0-9_-]{8,}"),
        re.compile(r"SERVICE_ROLE_KEY\s*=\s*['\"]eyJ"),
    ]
    scan_dirs = [ROOT / "js", ROOT / "modules" / "enfance", ROOT / "modules" / "sport", ROOT / "scripts", ROOT / "sql"]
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


def _tokenize_js_code_spans(txt: str, stop_after_first_brace: bool = False):
    """
    Itère sur les caractères de code pur JS (hors commentaires, strings, regex et contenu textuel de template literals).
    Retourne (tokens, delimiter_error) où chaque token est (kind, value, pos, brace_depth_before).
    """
    regex_kw = {
        "return", "case", "throw", "typeof", "instanceof", "in", "of",
        "delete", "void", "else", "do", "yield", "await",
    }
    stack, i, n, state, tmpl_stack, last_tok = [], 0, len(txt), "CODE", [], ""
    tokens = []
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
                tokens.append(("LIT", "STR", i))
        elif state == "DQ":
            if c == "\\":
                i += 1
            elif c == '"':
                state, last_tok = "CODE", "LIT"
                tokens.append(("LIT", "STR", i))
        elif state == "REGEX":
            if c == "\\":
                i += 1
            elif c == "[":
                state = "REGEX_CLASS"
            elif c == "/":
                state, last_tok = "CODE", "LIT"
                tokens.append(("LIT", "REG", i))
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
                tokens.append(("LIT", "TMPL", i))
            elif c == "$" and nxt == "{":
                tmpl_stack.append(len(stack))
                stack.append("{")
                state, last_tok = "CODE", "{"
                tokens.append(("PUNCT", "{", i))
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
                word = txt[i:j]
                last_tok = word
                tokens.append(("IDENT", word, i))
                i = j - 1
            elif c.isdigit():
                j = i + 1
                while j < n and (txt[j].isalnum() or txt[j] == "."):
                    j += 1
                last_tok = "NUM"
                tokens.append(("NUM", txt[i:j], i))
                i = j - 1
            elif c == "=" and nxt == ">":
                last_tok = "=>"
                tokens.append(("PUNCT", "=>", i))
                i += 1
            elif c in "({[":
                stack.append(c)
                last_tok = c
                tokens.append(("PUNCT", c, i))
            elif c in ")}]":
                expected = {"}": "{", ")": "(", "]": "["}[c]
                if not stack or stack[-1] != expected:
                    line_no = txt[:i].count("\n") + 1
                    err_msg = f"Délimiteur {c} inattendu ligne {line_no}"
                    break
                stack.pop()
                last_tok = c
                tokens.append(("PUNCT", c, i))
                if tmpl_stack and len(stack) == tmpl_stack[-1]:
                    tmpl_stack.pop()
                    state = "TMPL"
                if stop_after_first_brace and c == "}" and not stack and state == "CODE":
                    return tokens, None
            elif not c.isspace():
                last_tok = c
                tokens.append(("PUNCT", c, i))
        i += 1
    if not err_msg and (stack or state != "CODE"):
        err_msg = f"Fin de fichier non fermée (stack={stack[-3:]}, state={state})"
    return tokens, err_msg


def _check_block_redeclarations(txt: str, tokens: list, rel_path: str):
    """Détecte les redéclarations const/let dans un même bloc lexical { ... } (ex. const esc en doublon)."""
    scope_stack = [{}]  # dict var_name -> line_no
    switch_depth = 0
    in_for_paren = False
    paren_depth = 0
    for_paren_start = -1
    idx = 0
    ntok = len(tokens)

    while idx < ntok:
        kind, val, pos = tokens[idx]
        if kind == "PUNCT":
            if val == "(":
                paren_depth += 1
                if idx > 0 and tokens[idx - 1] == ("IDENT", "for", tokens[idx - 1][2]):
                    in_for_paren = True
                    for_paren_start = paren_depth
            elif val == ")":
                if in_for_paren and paren_depth == for_paren_start:
                    in_for_paren = False
                paren_depth = max(0, paren_depth - 1)
            elif val == "{":
                scope_stack.append({})
            elif val == "}":
                if len(scope_stack) > 1:
                    scope_stack.pop()
            idx += 1
            continue

        # Ignorer les propriétés d'objet/membre (`obj.let`, `{ const: 1 }`)
        prev = tokens[idx - 1] if idx > 0 else None
        nxt = tokens[idx + 1] if idx + 1 < ntok else None
        is_member_or_key = (prev and prev[1] == ".") or (nxt and nxt[1] == ":")

        if kind == "IDENT" and val == "switch":
            switch_depth += 1
        elif kind == "IDENT" and val in ("case", "default") and switch_depth > 0:
            # Chaque clause case de switch peut avoir ses propres blocs; réinitialiser seulement après un '{' ou traiter les blocs
            pass

        if kind == "IDENT" and val in ("const", "let") and not is_member_or_key and not in_for_paren:
            line_no = txt[:pos].count("\n") + 1
            # Lire la liste des variables déclarées jusqu'à ';' ou fin d'instruction au même niveau
            j = idx + 1
            b_depth = 0
            p_depth = 0
            sq_depth = 0
            in_init = False
            expect_ident = True
            declared = []
            asi_keywords = {
                "const", "let", "var", "return", "if", "for", "while",
                "switch", "try", "throw", "break", "continue", "function",
                "await", "export", "import", "case", "default",
            }
            prev_pos = pos
            while j < ntok:
                tk, tv, tp = tokens[j]
                if (
                    b_depth == 0
                    and sq_depth == 0
                    and p_depth == 0
                    and "\n" in txt[prev_pos:tp]
                    and tk == "IDENT"
                    and tv in asi_keywords
                    and (in_init or not expect_ident)
                ):
                    break
                prev_pos = tp
                if tk == "PUNCT":
                    if tv == "{":
                        b_depth += 1
                        if not in_init:
                            expect_ident = True
                    elif tv == "[":
                        sq_depth += 1
                        if not in_init:
                            expect_ident = True
                    elif tv == "}":
                        if b_depth == 0 and sq_depth == 0 and p_depth == 0:
                            break
                        if b_depth > 0:
                            b_depth -= 1
                        if not in_init:
                            expect_ident = False
                    elif tv == "]":
                        if sq_depth == 0 and b_depth == 0 and p_depth == 0:
                            break
                        if sq_depth > 0:
                            sq_depth -= 1
                        if not in_init:
                            expect_ident = False
                    elif tv == "(":
                        p_depth += 1
                    elif tv == ")":
                        if p_depth == 0:
                            break
                        p_depth -= 1
                    elif tv == "=" and b_depth == 0 and sq_depth == 0 and p_depth == 0:
                        in_init = True
                        expect_ident = False
                    elif tv == ":" and not in_init and b_depth > 0 and p_depth == 0:
                        # `{ oldName: newAlias }` -> le prochain identifiant est l'alias déclaré
                        if declared:
                            declared.pop()
                        expect_ident = True
                    elif tv == "," and b_depth == 0 and sq_depth == 0 and p_depth == 0:
                        in_init = False
                        expect_ident = True
                    elif tv == ";" and p_depth == 0 and b_depth == 0 and sq_depth == 0:
                        break
                elif tk == "IDENT":
                    if not in_init and expect_ident and p_depth == 0 and tv not in ("of", "in"):
                        declared.append(tv)
                        expect_ident = False
                j += 1

            cur_scope = scope_stack[-1]
            for vname in declared:
                if vname in cur_scope:
                    errors.append(
                        f"[Redeclaration:{rel_path}] '{val} {vname}' ligne {line_no} déjà déclaré ligne {cur_scope[vname]} dans le même bloc"
                    )
                else:
                    cur_scope[vname] = line_no
        idx += 1


def check_js_delimiters():
    for d in (ROOT / "js", ROOT / "modules" / "enfance" / "js", ROOT / "modules" / "sport" / "js"):
        if not d.exists():
            continue
        for f in sorted(d.rglob("*.js")):
            if f.name.endswith(".min.js"):
                continue
            txt = f.read_text(encoding="utf-8")
            tokens, err_msg = _tokenize_js_code_spans(txt)
            rel_path = str(f.relative_to(ROOT))
            if err_msg:
                errors.append(f"[JS:{rel_path}] {err_msg}")
            else:
                _check_block_redeclarations(txt, tokens, rel_path)


def _extract_object_top_keys(txt: str, start_brace_idx: int) -> dict:
    """Extrait les clés de premier niveau d'un littéral d'objet JS { ... } sans eval."""
    tokens, err_msg = _tokenize_js_code_spans(txt[start_brace_idx:], stop_after_first_brace=True)
    if err_msg or not tokens or tokens[0][1] != "{":
        return {}
    keys = {}
    depth = 0
    paren_depth = 0
    bracket_depth = 0
    i = 0
    n = len(tokens)
    while i < n:
        kind, val, pos = tokens[i]
        if kind == "PUNCT":
            if val == "{":
                depth += 1
            elif val == "}":
                depth -= 1
                if depth == 0:
                    break
            elif val == "(":
                paren_depth += 1
            elif val == ")":
                paren_depth = max(0, paren_depth - 1)
            elif val == "[":
                bracket_depth += 1
            elif val == "]":
                bracket_depth = max(0, bracket_depth - 1)
        elif kind == "IDENT" and depth == 1 and paren_depth == 0 and bracket_depth == 0:
            nxt = tokens[i + 1] if i + 1 < n else None
            if val == "async" and nxt and nxt[0] == "IDENT":
                nxt2 = tokens[i + 2] if i + 2 < n else None
                if nxt2 and nxt2[1] == "(":
                    keys[nxt[1]] = "method"
                    i += 2
                    continue
            if nxt and nxt[1] == "(":
                keys[val] = "method"
            elif nxt and nxt[1] == ":":
                keys[val] = "prop"
        i += 1
    return keys


def check_object_assign_and_api_calls():
    app_js = (ROOT / "js" / "app.js").read_text(encoding="utf-8")
    merged_modules = re.findall(r"window\.CCMVR\.Modules\.(\w+)", app_js)

    module_keys = {}
    all_app_keys = set()
    js_files = sorted((ROOT / "js").glob("*.js"))
    raw_by_file = {f.name: f.read_text(encoding="utf-8") for f in js_files if not f.name.endswith(".min.js")}

    for fname, txt in raw_by_file.items():
        for m in re.finditer(r"window\.CCMVR\.Modules\.(\w+)\s*=\s*\{", txt):
            mod_name = m.group(1)
            brace_idx = m.end() - 1
            keys = _extract_object_top_keys(txt, brace_idx)
            module_keys.setdefault(mod_name, (fname, {}))
            module_keys[mod_name][1].update(keys)

    # Détection des collisions de propriétés et méthodes dans Object.assign(CCMVR.App, ...)
    seen_owners = {}
    for mod_name in merged_modules:
        if mod_name not in module_keys:
            continue
        fname, keys = module_keys[mod_name]
        for k, ktype in keys.items():
            all_app_keys.add(k)
            if k in seen_owners and seen_owners[k][0] != mod_name:
                prev_mod, prev_file, prev_type = seen_owners[k]
                errors.append(
                    f"[Collision Object.assign] Clé '{k}' ({ktype}) dans {fname} ({mod_name}) écrase {prev_file} ({prev_mod})"
                )
            else:
                seen_owners[k] = (mod_name, fname, ktype)

    # Extraire les clés des objets cœur (Store, FinanceEngine, DocGenerator, NotificationService)
    namespace_keys = {
        "Store": set(),
        "FinanceEngine": set(),
        "DocGenerator": set(),
        "NotificationService": set(),
    }
    for fname, txt in raw_by_file.items():
        for ns in list(namespace_keys.keys()):
            for m in re.finditer(rf"window\.CCMVR\.{ns}\s*=\s*\{{", txt):
                namespace_keys[ns].update(_extract_object_top_keys(txt, m.end() - 1).keys())
        # store-tech.js étend window.CCMVR.Store via Object.assign(window.CCMVR.Store || {}, { ... })
        for m in re.finditer(r"Object\.assign\(\s*window\.CCMVR\.Store(?:\s*\|\|\s*\{\})?\s*,\s*\{", txt):
            namespace_keys["Store"].update(_extract_object_top_keys(txt, m.end() - 1).keys())

    # Vérifier les appels CCMVR.App.<method>() dans index.html et js/*.js (hors chaînes/commentaires)
    targets_to_scan = [("index.html", (ROOT / "index.html").read_text(encoding="utf-8"))]
    for fname, txt in raw_by_file.items():
        if fname != "doc-generator.js":  # doc-generator produit des chaînes HTML imprimables
            targets_to_scan.append((f"js/{fname}", txt))

    for rel, txt in targets_to_scan:
        # Nettoyer commentaires JS si fichier .js
        scan_txt = txt
        if rel.endswith(".js"):
            scan_txt = re.sub(r"//[^\n]*", "", scan_txt)
            scan_txt = re.sub(r"/\*.*?\*/", "", scan_txt, flags=re.S)

        for m in re.finditer(r"\bCCMVR\.App\.([A-Za-z_$][\w$]*)\s*\(", scan_txt):
            meth = m.group(1)
            if meth not in all_app_keys:
                errors.append(f"[Appel cassé:{rel}] CCMVR.App.{meth}() introuvable dans les modules de App")

        for ns, defined in namespace_keys.items():
            for m in re.finditer(rf"\bCCMVR\.{ns}\.([A-Za-z_$][\w$]*)\s*\(", scan_txt):
                meth = m.group(1)
                if meth not in defined:
                    errors.append(f"[Appel cassé:{rel}] CCMVR.{ns}.{meth}() introuvable")


def check_docs_coherence():
    doc_checks = [
        ("README.md", ["6.6.3", "19_v6_6_3_cleanup_and_hardening.sql", "app-sport-bridge.js", "app-auth.js", "app-cdg-admin.js", "app-technique-admin.js"]),
        ("ARCHITECTURE_TECHNIQUE_ET_ETAT_DU_PROJET.md", ["6.6.3", "19_v6_6_3_cleanup_and_hardening.sql", "app-sport-bridge.js", "app-auth.js", "app-cdg-admin.js", "app-technique-admin.js"]),
    ]
    for rel, markers in doc_checks:
        p = ROOT / rel
        if not p.exists():
            errors.append(f"[Doc] Fichier manquant : {rel}")
            continue
        txt = p.read_text(encoding="utf-8")
        for mk in markers:
            if mk not in txt:
                errors.append(f"[Doc:{rel}] Marqueur v6.4.4 manquant : {mk}")


def main():
    parser = argparse.ArgumentParser(description="Vérification statique et browser V8 du Portail CCMVR")
    parser.add_argument("--browser", action="store_true", help="Exécute aussi les tests unitaires/smoke dans Edge/Chrome headless")
    args = parser.parse_args()

    check_html_assets("index.html", ROOT)
    check_html_assets("modules/enfance/index.html", ROOT / "modules" / "enfance")
    check_html_assets("modules/sport/index.html", ROOT / "modules" / "sport")
    check_sw_assets()
    check_es6_imports()
    check_module_splits()
    check_js_delimiters()
    check_object_assign_and_api_calls()
    check_sql_sanity()
    check_security_and_git()
    check_docs_coherence()

    if errors:
        print("ECHEC AUDIT :", file=sys.stderr)
        for e in errors:
            print(" -", e, file=sys.stderr)
        return 1

    print("OK : Audit statique, ES6, SQL, splits modulaires, collisions et sécurité Git 100% conformes (0 erreur).")

    if args.browser:
        res = subprocess.run([sys.executable, str(ROOT / "scripts" / "run_browser_checks.py")], cwd=str(ROOT))
        if res.returncode != 0:
            return res.returncode

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
