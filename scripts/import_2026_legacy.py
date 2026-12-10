"""
Script d'extraction, de nettoyage et d'import idempotent des demandes de
subvention 2026 vers la base Supabase 2027 (tables demandesub2027_*).

Usage :
  python scripts/import_2026.py --dry-run   # Analyse + rapport d'anomalies uniquement
  python scripts/import_2026.py --apply     # Import réel dans Supabase + CSV publipostage
"""

import argparse
import csv
import datetime
import glob
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

ROOT_DIR = Path(__file__).resolve().parent.parent
SUBV_2026_DIR = (ROOT_DIR / "ANNEXES" / "Support subvention 2027" / "Subventions 2026") if (ROOT_DIR / "ANNEXES" / "Support subvention 2027" / "Subventions 2026").exists() else (ROOT_DIR / "Subventions 2026")
SCRIPTS_DIR = Path(__file__).resolve().parent

# Fichiers explicitement ignorés (anciennes versions remplacées par V2 / corrigé)
IGNORED_FILES = {
    os.path.normpath(r"Enfance jeunesse\Cap Evasion\Demande de sub CCMVR 2026 - ADOS.xlsx"),
    os.path.normpath(r"Solidarités\ACIJA\Demande de subvention - version 2026 ACIJA .xlsx"),
}

# Corrections explicites de SIRET / SIREN (ex. inversion de chiffres dans Les 6 Loupiots RPE)
SIRET_CORRECTIONS = {
    "45168932800015": "45169832800015",
}

# Corrections explicites d'emails mal orthographiés
EMAIL_CORRECTIONS = {
    "direction@mjcmonistrol,fr": "direction@mjcmonistrol.fr",
    "centredeloisirs-stpaldemons@ornge,fr": "centredeloisirs-stpaldemons@orange.fr",
    "contatc@creche-toboggan.fr": "contact@creche-toboggan.fr",
}

# Métadonnées consolidées de référence par SIREN (nom propre, commune normalisée)
SIREN_METADATA = {
    "435319215": {"nom": "Association Au Royaume des Lutins", "commune": "Beauzac"},
    "392397469": {
        "nom": "Familles Rurales Bas-en-Basset (Arc en Jeux & RPE La Farandole)",
        "commune": "Bas-en-Basset",
        "email_principal": "clsh.bas@netcourrier.com",
    },
    "413859786": {"nom": "Cap Évasion", "commune": "Beauzac"},
    "779135722": {"nom": "Familles Rurales Monistrol (Club Jeunesse)", "commune": "Monistrol-sur-Loire"},
    "477660054": {"nom": "Association L'Échap'Toi", "commune": "La Chapelle-d'Aurec"},
    "400190633": {"nom": "La Magie du Jeu", "commune": "Sainte-Sigolène"},
    "395048184": {"nom": "Accueil de Loisirs Beauvoir", "commune": "Monistrol-sur-Loire"},
    "451698328": {"nom": "Les 6 Loupiots (Micro-crèche & RPE)", "commune": "Monistrol-sur-Loire"},
    "839628641": {"nom": "Les Têtes en l'Air", "commune": "Saint-Pal-de-Chalencon"},
    "487682155": {"nom": "Ludothèque Ricochet", "commune": "Sainte-Sigolène"},
    "402979249": {"nom": "MJC Le Monteil", "commune": "Monistrol-sur-Loire"},
    "383213261": {"nom": "Crèche Les Marmousets", "commune": "Monistrol-sur-Loire"},
    "483087177": {"nom": "Oxygène", "commune": "Les Villettes"},
    "483534608": {"nom": "Multi-accueil Pirouette", "commune": "Saint-Pal-de-Mons"},
    "779157064": {"nom": "AFR Sainte-Sigolène (Planet'Air)", "commune": "Sainte-Sigolène"},
    "779154798": {"nom": "Familles Rurales Saint-Pal-de-Mons (Les Sympas Loups)", "commune": "Saint-Pal-de-Mons"},
    "345006008": {"nom": "Association Toboggan", "commune": "Sainte-Sigolène"},
    "484111950": {"nom": "ACIJA", "commune": "Monistrol-sur-Loire"},
    "402934913": {"nom": "Mission Locale de la Jeune Loire", "commune": "Monistrol-sur-Loire"},
    "435318928": {"nom": "Mouvement Français du Planning Familial AD43", "commune": "Monistrol-sur-Loire"},
}

# Associations Solidarités 2026 sans classeur Excel (dépôt PDF/CERFA uniquement)
SOLIDARITES_SANS_EXCEL = [
    {"nom": "ADAAFAM 43", "commune": "Intercommunal", "objet": "Information et soutien aux assistants maternels", "subv_2025": 500, "subv_2026_dem": 500},
    {"nom": "CIDFF 43", "commune": "Monistrol-sur-Loire", "objet": "Prévention et accès aux droits des femmes / victimes", "subv_2025": 500, "subv_2026_dem": 1500},
    {"nom": "Des Sourirs à l'Hirondelle", "commune": "Monistrol-sur-Loire", "objet": "Activités enfants hospitalisés", "subv_2025": 2025, "subv_2026_dem": 2600},
    {"nom": "Justice et Partage", "commune": "Monistrol-sur-Loire", "objet": "Accès au droit / aide aux victimes", "subv_2025": 800, "subv_2026_dem": 1000},
    {"nom": "La Clé 43", "commune": "Monistrol-sur-Loire", "objet": "Accompagnement logement", "subv_2025": 0, "subv_2026_dem": 0},
    {"nom": "ADIL 43", "commune": "Monistrol-sur-Loire", "objet": "Information logement", "subv_2025": 3500, "subv_2026_dem": 3454.44},
    {"nom": "Le Relais", "commune": "Monistrol-sur-Loire", "objet": "Accompagnement décrochage scolaire", "subv_2025": 1000, "subv_2026_dem": 1000},
]


def is_valid_luhn(digits: str) -> bool:
    if not digits or not digits.isdigit():
        return False
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch)
        if i % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def clean_num(val):
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return round(float(val), 2)
    s = str(val).strip()
    if not s or s in ("-", "- €", "-   €", "€", "#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A"):
        return None
    s = s.replace("\u202f", "").replace("\xa0", "").replace(" ", "").replace("€", "").replace(",", ".")
    # Cas particulier type "223 heures le vendredi", "1390 (790 accueil + 600 séjour été)" ou "mercredi 3-13:  8631 h "
    if ":" in s:
        s = s.split(":", 1)[1].strip()
    m = re.match(r"^-?\d+(?:\.\d+)?", s)
    if not m:
        return None
    try:
        return round(float(m.group(0)), 2)
    except ValueError:
        return None


def clean_str(val):
    if val is None:
        return None
    s = re.sub(r"\s+", " ", str(val)).strip()
    return s or None


def clean_siret(val):
    if val is None:
        return "", ""
    if isinstance(val, float):
        s = f"{int(val)}"
    else:
        s = re.sub(r"\D", "", str(val))
    if s in SIRET_CORRECTIONS:
        s = SIRET_CORRECTIONS[s]
    siren = s[:9] if len(s) >= 9 else ""
    return siren, s


def clean_email(val):
    s = clean_str(val)
    if not s:
        return None
    s_low = s.lower()
    if s_low in EMAIL_CORRECTIONS:
        return EMAIL_CORRECTIONS[s_low]
    return s_low.replace(",", ".")


def load_recap_subventions():
    """Lit les montants actés 2024/2025 et demandés 2026 depuis récap subventions 2017-2026.xlsx."""
    recap_path = SUBV_2026_DIR / "récap subventions 2017-2026.xlsx"
    if not recap_path.exists():
        return {}
    wb = openpyxl.load_workbook(recap_path, data_only=True)
    ws = wb["Subvention 2026"]
    rows = []
    for r in range(3, (ws.max_row or 100) + 1):
        comm = clean_str(ws.cell(r, 1).value)
        asso = clean_str(ws.cell(r, 2).value)
        if not comm or not asso or "SOUS-TOTAL" in comm or "TOTAL" in comm:
            continue
        rows.append({
            "commune": comm,
            "asso": asso,
            "y2023": clean_num(ws.cell(r, 3).value),
            "y2024": clean_num(ws.cell(r, 4).value),
            "y2025": clean_num(ws.cell(r, 5).value),
            "y2026_dem_tot": clean_num(ws.cell(r, 6).value),
            "y2025_act_srv": clean_num(ws.cell(r, 7).value),
            "y2026_dem_srv": clean_num(ws.cell(r, 8).value),
            "commentaire": clean_str(ws.cell(r, 9).value),
        })
    wb.close()
    return rows


def parse_charges_sheet(ws):
    """Extrait les colonnes E (2025) et F (2024) + part service éventuelle."""
    global_2025 = {"annee": 2025}
    global_2024 = {"annee": 2024}
    srv_2025 = {"annee": 2025}
    srv_2024 = {"annee": 2024}
    sous_tot_srv_2025 = None
    sous_tot_srv_2024 = None
    loyer_seen = False

    for r in range(2, min(ws.max_row or 45, 60) + 1):
        col_a = clean_str(ws.cell(r, 1).value) or ""
        col_b = clean_str(ws.cell(r, 2).value) or ""
        col_c = clean_str(ws.cell(r, 3).value) or ""
        v25 = clean_num(ws.cell(r, 5).value)
        v24 = clean_num(ws.cell(r, 6).value)
        la = col_a.lower()
        lb = col_b.lower()
        lc = col_c.lower()

        field = None
        scope = "both"  # 'global', 'service', 'both'

        if "60 61 et 62" in la:
            field, scope = "total_60_61_62", "global"
        elif la.startswith("60212"):
            field = "c60212_fournitures"
        elif la.startswith("60214"):
            field = "c60214_alimentation"
        elif la.startswith("60635"):
            field = "c60635_petit_equip"
        elif la == "611":
            field = "c611_prestations"
        elif la.startswith("6135") or "loyer" in lb or "location de mat" in lb:
            if "loyer" in lb or (la.startswith("6135") and not loyer_seen and "mat" not in lb):
                field = "c6132_loyer"
                loyer_seen = True
            else:
                field = "c6135_loc_materiel"
        elif la.startswith("6156"):
            field = "c6156_maintenance"
        elif la.startswith("621"):
            field = "c621_personnel_ext"
        elif la.startswith("622"):
            field = "c622_honoraires"
        elif la.startswith("624"):
            field = "c624_transport"
        elif la.startswith("63-"):
            field, scope = "c63_impots", "global"
        elif la.startswith("64-"):
            field, scope = "c64_personnel", "global"
        elif la == "64" or (lb.startswith("charges du personnel") and "64-" not in la):
            field, scope = "c64_personnel", "service"
        elif la.startswith("65-"):
            field, scope = "c65_autres_gestion", "global"
        elif la.startswith("66-"):
            field, scope = "c66_financieres", "global"
        elif la.startswith("67-"):
            field, scope = "c67_exceptionnelles", "global"
        elif la.startswith("68-"):
            field, scope = "c68_dotations", "global"
        elif "sous-total des charges" in la and lc != "tous":
            sous_tot_srv_2025 = v25
            sous_tot_srv_2024 = v24
            continue
        elif "bénévolat" in lb or "benevolat" in lb:
            field = "heures_benevolat"

        if field:
            if scope in ("global", "both") and v25 is not None:
                global_2025[field] = v25
            if scope in ("global", "both") and v24 is not None:
                global_2024[field] = v24
            if scope in ("service", "both") and v25 is not None:
                srv_2025[field] = v25
            if scope in ("service", "both") and v24 is not None:
                srv_2024[field] = v24

    # Calcul autres_charges_service si le sous-total service a été explicitement saisi dans l'Excel
    for srv_dict, st_val in ((srv_2025, sous_tot_srv_2025), (srv_2024, sous_tot_srv_2024)):
        if st_val is not None:
            known_sum = sum(
                srv_dict.get(k) or 0.0
                for k in (
                    "c60212_fournitures", "c60214_alimentation", "c60635_petit_equip",
                    "c611_prestations", "c6132_loyer", "c6135_loc_materiel",
                    "c6156_maintenance", "c621_personnel_ext", "c622_honoraires",
                    "c624_transport", "c64_personnel",
                )
            )
            diff = round(st_val - known_sum, 2)
            if abs(diff) > 0.01 and diff > 0:
                srv_dict["autres_charges_service"] = diff

    return {2025: global_2025, 2024: global_2024}, {2025: srv_2025, 2024: srv_2024}


def parse_recettes_sheet(ws):
    """Extrait les colonnes E (2025) et F (2024) en tenant compte d'éventuelles lignes insérées."""
    global_2025 = {"annee": 2025}
    global_2024 = {"annee": 2024}
    srv_2025 = {"annee": 2025}
    srv_2024 = {"annee": 2024}
    sous_tot_srv_2025 = None
    sous_tot_srv_2024 = None

    for r in range(2, min(ws.max_row or 45, 60) + 1):
        col_a = clean_str(ws.cell(r, 1).value) or ""
        col_b = clean_str(ws.cell(r, 2).value) or ""
        col_c = clean_str(ws.cell(r, 3).value) or ""
        v25 = clean_num(ws.cell(r, 5).value)
        v24 = clean_num(ws.cell(r, 6).value)
        la = col_a.lower()
        lb = col_b.lower()
        lc = col_c.lower()

        field = None
        scope = "both"

        if "70 à 73" in la:
            field, scope = "total_70_73", "global"
        elif "participation des familles" in lb:
            field = "r70_familles"
        elif "prestation de service" in lb:
            field = "r70_73_ps_caf"
        elif "bonus ctg" in lb:
            field = "r70_73_ctg_caf"
        elif "cotisations" in lb or "adhésions" in lb:
            field, scope = "r70_75_cotisations", "global"
        elif la.startswith("74-"):
            field, scope = "total_74", "global"
        elif "marches du velay" in lb or ("subvention annuelle" in lb and "marches" not in lb):
            field = "r74_ccmvr"
        elif "ajc" in lb:
            field = "r74_ajc"
        elif la.startswith("76"):
            field, scope = "r76_financiers", "global"
        elif la.startswith("77"):
            field, scope = "r77_exceptionnels", "global"
        elif la.startswith("78"):
            field, scope = "r78_reprises", "global"
        elif la.startswith("79"):
            field, scope = "r79_transferts", "global"
        elif la.startswith("75"):
            field, scope = "r75_autres", "global"
        elif "sous-total des recettes" in la and lc != "tous":
            sous_tot_srv_2025 = v25
            sous_tot_srv_2024 = v24
            continue

        if field:
            if scope in ("global", "both") and v25 is not None:
                global_2025[field] = v25
            if scope in ("global", "both") and v24 is not None:
                global_2024[field] = v24
            if scope in ("service", "both") and v25 is not None:
                srv_2025[field] = v25
            if scope in ("service", "both") and v24 is not None:
                srv_2024[field] = v24

    for srv_dict, st_val in ((srv_2025, sous_tot_srv_2025), (srv_2024, sous_tot_srv_2024)):
        if st_val is not None:
            known_sum = sum(
                srv_dict.get(k) or 0.0
                for k in ("r70_familles", "r70_73_ps_caf", "r70_73_ctg_caf", "r74_ccmvr", "r74_ajc")
            )
            diff = round(st_val - known_sum, 2)
            if abs(diff) > 0.01 and diff > 0:
                srv_dict["autres_recettes_service"] = diff

    return {2025: global_2025, 2024: global_2024}, {2025: srv_2025, 2024: srv_2024}


def parse_bilan_sheet(ws):
    """Extrait le bilan 2025 (col D) et 2024 (col E)."""
    b25 = {"annee": 2025}
    b24 = {"annee": 2024}

    mapping = {
        "total actif immobilise": "actif_immobilise",
        "total actif circulant": "actif_circulant_total",
        "créances clients": "creances_clients",
        "disponibilités": "disponibilites",
        "stock": "stock",
        "valeur mobilière de placement": "vmp",
        "charges constatées d'avance": "charges_constatees_avance",
        "total general actif": "total_actif",
        "total général actif": "total_actif",
        "total fonds propres": "fonds_propres_total",
        "fonds associatifs": "fonds_associatifs",
        "réserves": "reserves",
        "report à nouveau": "report_a_nouveau",
        "résultat de l'exercice": "resultat_exercice",
        "subventions d'investissement": "subventions_investissement",
        "total fonds dedies": "fonds_dedies",
        "total fonds dédiés": "fonds_dedies",
        "total provisions": "provisions",
        "total dettes": "dettes_total",
        "dettes à plus d'un an": "dettes_plus_1an",
        "dettes à moins d'un an": "dettes_moins_1an",
        "dettes fournisseurs": "dettes_fournisseurs_fisc_soc",
        "produits constatés d'avance": "produits_constates_avance",
        "total general passif": "total_passif",
        "total général passif": "total_passif",
    }

    for r in range(2, min(ws.max_row or 45, 60) + 1):
        lbl = (clean_str(ws.cell(r, 3).value) or "").lower()
        if not lbl:
            continue
        v25 = clean_num(ws.cell(r, 4).value)
        v24 = clean_num(ws.cell(r, 5).value)
        for key, col_name in mapping.items():
            if key in lbl:
                if v25 is not None:
                    b25[col_name] = v25
                if v24 is not None:
                    b24[col_name] = v24
                break

    for b in (b25, b24):
        if b.get("total_actif") is None and (b.get("actif_immobilise") is not None or b.get("actif_circulant_total") is not None):
            b["total_actif"] = round((b.get("actif_immobilise") or 0.0) + (b.get("actif_circulant_total") or 0.0), 2)
        if b.get("total_passif") is None and any(b.get(k) is not None for k in ("fonds_propres_total", "fonds_dedies", "provisions", "dettes_total")):
            b["total_passif"] = round(
                (b.get("fonds_propres_total") or 0.0)
                + (b.get("fonds_dedies") or 0.0)
                + (b.get("provisions") or 0.0)
                + (b.get("dettes_total") or 0.0),
                2,
            )

    return {2025: b25, 2024: b24}


def parse_details_sheet(ws):
    """Extrait les données N-1 (2025) et textes utiles de Détails."""
    d = {
        "motivation": clean_str(ws["B3"].value),
        "enfants_2025": None,
        "etp_total_2025": None,
        "salaries_perm_2025": None,
        "etp_admin_2025": None,
        "jours_non_perm_2025": None,
        "heures_facturees_2025": None,
        "heures_realisees_total_2025": None,
        "heures_ouverture_2025": None,
        "projet_asso": None,
        "h_ouverture": None,
        "h_fermeture": None,
        "h_matin_2025": None,
        "h_midi_2025": None,
        "h_soir_2025": None,
        "h_mercredi_2025": None,
        "h_extra_2025": None,
        "remarques": None,
    }
    for r in range(8, min(ws.max_row or 40, 60) + 1):
        lbl = (clean_str(ws.cell(r, 1).value) or "").lower()
        if not lbl:
            continue
        v_prev = ws.cell(r, 2).value
        v_n1 = ws.cell(r, 3).value
        if "enfants différents" in lbl:
            d["enfants_2025"] = clean_num(v_n1)
        elif "permanents (en etp)" in lbl:
            d["etp_total_2025"] = clean_num(v_n1)
        elif "permanents (en nombre)" in lbl:
            d["salaries_perm_2025"] = clean_num(v_n1)
        elif "administratifs (en etp)" in lbl:
            d["etp_admin_2025"] = clean_num(v_n1)
        elif "emplois non permanents" in lbl:
            d["jours_non_perm_2025"] = clean_num(v_n1)
        elif "facturées" in lbl:
            d["heures_facturees_2025"] = clean_num(v_n1)
        elif "présence enfant réalisées" in lbl:
            d["heures_realisees_total_2025"] = clean_num(v_n1)
        elif "ouverture au public" in lbl:
            d["heures_ouverture_2025"] = clean_num(v_n1)
        elif "projet associatif" in lbl:
            d["projet_asso"] = clean_str(v_n1) or clean_str(v_prev)
        elif "heure d'ouverture" in lbl:
            d["h_ouverture"] = clean_str(v_n1) or clean_str(v_prev)
        elif "heure de fermeture" in lbl:
            d["h_fermeture"] = clean_str(v_n1) or clean_str(v_prev)
        elif "périscolaire du matin" in lbl:
            d["h_matin_2025"] = clean_num(v_n1)
        elif "périscolaire du midi" in lbl:
            d["h_midi_2025"] = clean_num(v_n1)
        elif "périscolaire du soir" in lbl:
            d["h_soir_2025"] = clean_num(v_n1)
        elif "périscolaire du mercredi" in lbl:
            d["h_mercredi_2025"] = clean_num(v_n1)
        elif "extrascolaire" in lbl:
            d["h_extra_2025"] = clean_num(v_n1)
        elif "remarque" in lbl:
            d["remarques"] = clean_str(v_n1) or clean_str(v_prev)
    return d


def sum_dict_fields(d1, d2):
    res = {"annee": d1["annee"]}
    all_keys = set(d1.keys()) | set(d2.keys())
    for k in all_keys:
        if k == "annee":
            continue
        v1 = d1.get(k)
        v2 = d2.get(k)
        if v1 is None and v2 is None:
            continue
        res[k] = round((v1 or 0.0) + (v2 or 0.0), 2)
    return res


def has_meaningful_data(d: dict) -> bool:
    return any(v is not None and v != 0 for k, v in d.items() if k != "annee")


def extract_all():
    anomalies = []
    recap_rows = load_recap_subventions()
    raw_files = sorted(glob.glob(str(SUBV_2026_DIR / "**" / "*.xlsx"), recursive=True))

    parsed_files = []
    for path_str in raw_files:
        rel = os.path.relpath(path_str, SUBV_2026_DIR)
        if os.path.normpath(rel) in IGNORED_FILES:
            anomalies.append(f"Fichier ignoré (version obsolète remplacée) : `{rel}`")
            continue

        wb = openpyxl.load_workbook(path_str, data_only=True)
        if "Fiche identité" not in wb.sheetnames:
            wb.close()
            continue

        ws_id = wb["Fiche identité"]
        raw_siret = ws_id["B6"].value
        siren, siret = clean_siret(raw_siret)
        if str(raw_siret).strip() != siret and str(raw_siret).strip().rstrip(".0") != siret:
            anomalies.append(f"SIRET corrigé sur `{rel}` : `{raw_siret}` -> `{siret}` (SIREN `{siren}`)")

        if not is_valid_luhn(siren):
            anomalies.append(f"ALERTE Luhn invalide sur SIREN `{siren}` dans `{rel}`")

        raw_mail = clean_str(ws_id["B4"].value)
        mail = clean_email(raw_mail)
        if raw_mail and mail != raw_mail.lower():
            anomalies.append(f"Email corrigé sur `{rel}` : `{raw_mail}` -> `{mail}`")

        # Membres CA et Bureau
        membres_ca = []
        for r in range(2, 46):
            m_name = clean_str(ws_id.cell(r, 7).value)
            if m_name:
                membres_ca.append(m_name)

        membres_bureau = []
        for r in range(2, 26):
            b_nom = clean_str(ws_id.cell(r, 9).value)
            b_role = clean_str(ws_id.cell(r, 10).value)
            if b_nom:
                membres_bureau.append({"nom": b_nom, "role": b_role or ""})

        # Axes cochés
        ws_axes = wb["Axes"]
        axes_checked = []
        for r in range(2, 7):
            if ws_axes.cell(r, 5).value:
                axes_checked.append((r, clean_str(ws_axes.cell(r, 4).value)))

        details = parse_details_sheet(wb["Détails"])
        charges_glob, charges_srv = parse_charges_sheet(wb["Charges"])
        recettes_glob, recettes_srv = parse_recettes_sheet(wb["Recettes"])
        bilan = parse_bilan_sheet(wb["Bilan comptable"])

        def find_comment(ws_sheet):
            for rr in range(20, min(ws_sheet.max_row or 35, 45) + 1):
                lbl = (clean_str(ws_sheet.cell(rr, 1).value) or "").lower()
                if "commentaire" in lbl:
                    return clean_str(ws_sheet.cell(rr, 2).value)
            return None

        parsed_files.append({
            "rel": rel,
            "siren": siren,
            "siret": siret,
            "nom": clean_str(ws_id["B3"].value),
            "mail": mail,
            "nb_min_ca": clean_num(ws_id["B5"].value),
            "nb_adherents": clean_num(ws_id["B7"].value),
            "declarant": clean_str(ws_id["B8"].value),
            "sub_dem_2026": clean_num(ws_id["B9"].value),
            "sub_2025": clean_num(ws_id["C12"].value),
            "sub_2024": clean_num(ws_id["D12"].value),
            "membres_ca": membres_ca,
            "membres_bureau": membres_bureau,
            "axes": axes_checked,
            "details": details,
            "charges_glob": charges_glob,
            "charges_srv": charges_srv,
            "recettes_glob": recettes_glob,
            "recettes_srv": recettes_srv,
            "bilan": bilan,
            "commentaire_charges": find_comment(wb["Charges"]),
            "commentaire_recettes": find_comment(wb["Recettes"]),
        })
        wb.close()

    # Regroupement par SIREN (1 dossier unique par SIREN)
    by_siren = {}
    for pf in parsed_files:
        by_siren.setdefault(pf["siren"], []).append(pf)

    consolidated = []
    for siren, files in sorted(by_siren.items()):
        meta = SIREN_METADATA.get(siren, {})
        nom = meta.get("nom") or files[0]["nom"]
        commune = meta.get("commune")
        email = meta.get("email_principal") or next((f["mail"] for f in files if f["mail"]), None)
        siret_siege = files[0]["siret"]

        if siren == "392397469":
            anomalies.append(
                f"Fusion multi-établissements sous SIREN `392397469` (*Arc en Jeux* + *RPE La Farandole*) : "
                f"email principal `{email}`, interlocuteur RPE secondaire `contact@rpefarandole.fr`."
            )

        # Choisir les données identité / CA / Bureau les plus complètes
        best_ca = max(files, key=lambda f: len(f["membres_ca"]))["membres_ca"]
        best_bur = max(files, key=lambda f: len(f["membres_bureau"]))["membres_bureau"]
        nb_min_ca = next((int(f["nb_min_ca"]) for f in files if f["nb_min_ca"]), None)
        nb_adh = next((int(f["nb_adherents"]) for f in files if f["nb_adherents"]), None)
        declarant = next((f["declarant"] for f in files if f["declarant"]), None)

        # Subventions historiques 2024 / 2025 / 2026
        subv_histo = {}
        for y_key, field in (("2024", "sub_2024"), ("2025", "sub_2025"), ("2026", "sub_dem_2026")):
            vals = [f[field] for f in files if f[field] is not None]
            if vals:
                # Pour multi-fichiers avec montants distincts par service (ex. Planet'air, Sympas Loups, 6 Loupiots, Farandole)
                if len(set(vals)) > 1 and siren in ("392397469", "451698328", "779157064", "779154798", "483087177"):
                    subv_histo[y_key] = round(sum(vals), 2)
                else:
                    subv_histo[y_key] = round(vals[0], 2)

        # Consolidation Global Charges / Recettes & Bilan
        main_file = files[0]
        if siren == "779157064":  # Planet'air : 3 11 a les comptes globaux complets 2024 & 2025
            main_file = next((f for f in files if "3 11" in f["rel"]), files[0])
        elif siren in ("413859786", "477660054", "483087177"):
            main_file = next((f for f in files if "PERI" in f["rel"].upper() or "EXTRA" in f["rel"].upper() or "version 2026.xlsx" in f["rel"]), files[0])

        charges_glob = {2025: dict(main_file["charges_glob"][2025]), 2024: dict(main_file["charges_glob"][2024])}
        recettes_glob = {2025: dict(main_file["recettes_glob"][2025]), 2024: dict(main_file["recettes_glob"][2024])}
        bilan = {2025: dict(main_file["bilan"][2025]), 2024: dict(main_file["bilan"][2024])}

        if siren == "451698328" and len(files) == 2:
            # Les 6 Loupiots : chaque fichier avait mis uniquement son service en Global
            charges_glob[2025] = sum_dict_fields(files[0]["charges_glob"][2025], files[1]["charges_glob"][2025])
            charges_glob[2024] = sum_dict_fields(files[0]["charges_glob"][2024], files[1]["charges_glob"][2024])
            recettes_glob[2025] = sum_dict_fields(files[0]["recettes_glob"][2025], files[1]["recettes_glob"][2025])
            recettes_glob[2024] = sum_dict_fields(files[0]["recettes_glob"][2024], files[1]["recettes_glob"][2024])
            anomalies.append("Consolidation `Les 6 Loupiots` (451698328) : somme des comptes MC + RPE pour constituer le Global 2024 & 2025.")

        elif siren == "779154798" and len(files) == 2:
            # Sympas Loups : en 2025 Centre et Ados étaient séparés (165k + 49k), en 2024 c'était le même total (161k)
            f_centre = next((f for f in files if "CENTRE" in f["rel"]), files[0])
            f_ados = next((f for f in files if "ADOS" in f["rel"]), files[1])
            charges_glob[2025] = sum_dict_fields(f_centre["charges_glob"][2025], f_ados["charges_glob"][2025])
            recettes_glob[2025] = sum_dict_fields(f_centre["recettes_glob"][2025], f_ados["recettes_glob"][2025])
            charges_glob[2024] = dict(f_centre["charges_glob"][2024])
            recettes_glob[2024] = dict(f_centre["recettes_glob"][2024])
            anomalies.append("Consolidation `Sympas Loups` (779154798) : somme Centre + Ados en 2025, total unique Centre conservé en 2024.")

        # Vérification bilan 2024/2025 incomplet (pour le rapport)
        for y in (2025, 2024):
            by = bilan[y]
            ta, tp = by.get("total_actif"), by.get("total_passif")
            if ta is None or tp is None or abs((ta or 0) - (tp or 0)) >= 10:
                anomalies.append(f"Bilan {y} incomplet ou déséquilibré pour `{nom}` (`{siren}`) : Actif={ta}, Passif={tp} (l'association pourra le corriger avec trace).")

        # Création des services pré-cochés
        services = []
        service_charges = []
        service_recettes = []
        ordre = 0

        for pf in files:
            axe_row = pf["axes"][0][0] if pf["axes"] else None
            det = pf["details"]

            if axe_row == 2:  # Crèche
                ordre += 1
                is_micro = "micro" in (pf["nom"] or "").lower() or "loupiots" in (pf["nom"] or "").lower()
                srv_key = "creche"
                services.append({
                    "client_key": srv_key,
                    "ordre": ordre,
                    "type_service": "creche",
                    "libelle": "Crèche / Micro-crèche",
                    "sous_options": {"regime": "paje" if is_micro else "psu", "partenaire_caf": True},
                    "motivation": det["motivation"],
                    "details_2026": {
                        "enfants_accueillis": det["enfants_2025"],
                        "etp_total": det["etp_total_2025"],
                        "etp_admin": det["etp_admin_2025"],
                        "salaries_perm": det["salaries_perm_2025"],
                        "jours_non_perm": det["jours_non_perm_2025"],
                        "heures_facturees": det["heures_facturees_2025"],
                        "h_ouverture": det["h_ouverture"],
                        "h_fermeture": det["h_fermeture"],
                        "projet_asso": det["projet_asso"],
                        "remarques": det["remarques"],
                    },
                    "details_2027": {},
                })
                # Mono-service pur -> on importe charges/recettes service si disponibles
                for y in (2025, 2024):
                    cs = dict(pf["charges_srv"][y])
                    if len(files) == 1 and cs.get("c64_personnel") is None and pf["charges_glob"][y].get("c64_personnel") is not None:
                        cs["c64_personnel"] = pf["charges_glob"][y]["c64_personnel"]
                    if has_meaningful_data(cs):
                        cs["service_client_key"] = srv_key
                        service_charges.append(cs)
                    rs = dict(pf["recettes_srv"][y])
                    if has_meaningful_data(rs):
                        rs["service_client_key"] = srv_key
                        service_recettes.append(rs)

            elif axe_row == 3:  # Périscolaire & Extrascolaire -> éclater selon les heures 2025
                h_m = det["h_matin_2025"] or 0
                h_mi = det["h_midi_2025"] or 0
                h_s = det["h_soir_2025"] or 0
                h_mer = det["h_mercredi_2025"] or 0
                h_ext = det["h_extra_2025"] or 0

                # Cas spécial Les têtes en l'air (lignes décalées dans Détails 2026)
                if siren == "839628641":
                    h_mer = 10857
                    h_ext = 4626
                    anomalies.append("`Les Têtes en l'Air` (839628641) : décalage de lignes dans `Détails` 2026 corrigé (Mercredi=10857 h, Extra=4626 h).")

                if h_m > 0 or h_mi > 0 or h_s > 0:
                    ordre += 1
                    services.append({
                        "client_key": "periscolaire_mms",
                        "ordre": ordre,
                        "type_service": "periscolaire_mms",
                        "libelle": "Périscolaire Matin / Midi / Soir",
                        "sous_options": {
                            "creneaux_mms": {
                                "matin": h_m > 0,
                                "midi": h_mi > 0,
                                "soir": h_s > 0,
                            }
                        },
                        "motivation": det["motivation"],
                        "details_2026": {
                            "heures_matin": h_m or None,
                            "heures_midi": h_mi or None,
                            "heures_soir": h_s or None,
                            "projet_asso": det["projet_asso"],
                        },
                        "details_2027": {},
                    })

                if h_mer > 0:
                    ordre += 1
                    services.append({
                        "client_key": "periscolaire_mercredi",
                        "ordre": ordre,
                        "type_service": "periscolaire_mercredi",
                        "libelle": "Périscolaire du Mercredi",
                        "sous_options": {},
                        "motivation": det["motivation"],
                        "details_2026": {"heures_realisees": h_mer, "projet_asso": det["projet_asso"]},
                        "details_2027": {},
                    })

                if h_ext > 0 or (h_m == 0 and h_mi == 0 and h_s == 0 and h_mer == 0):
                    ordre += 1
                    services.append({
                        "client_key": "extrascolaire",
                        "ordre": ordre,
                        "type_service": "extrascolaire",
                        "libelle": "Extrascolaire (Vacances 3-10 ans)",
                        "sous_options": {},
                        "motivation": det["motivation"],
                        "details_2026": {"heures_realisees": h_ext or None, "projet_asso": det["projet_asso"]},
                        "details_2027": {},
                    })
                    # Si seul Extrascolaire existe dans ce fichier (ex. Club Jeunesse), on importe le détail service
                    if h_m == 0 and h_mi == 0 and h_s == 0 and h_mer == 0:
                        for y in (2025, 2024):
                            cs = dict(pf["charges_srv"][y])
                            if has_meaningful_data(cs):
                                cs["service_client_key"] = "extrascolaire"
                                service_charges.append(cs)
                            rs = dict(pf["recettes_srv"][y])
                            if has_meaningful_data(rs):
                                rs["service_client_key"] = "extrascolaire"
                                service_recettes.append(rs)

            elif axe_row == 4:  # Ados
                ordre += 1
                srv_key = "ados"
                services.append({
                    "client_key": srv_key,
                    "ordre": ordre,
                    "type_service": "ados",
                    "libelle": "Accueil Ados (Collège+)",
                    "sous_options": {},
                    "motivation": det["motivation"],
                    "details_2026": {
                        "enfants_accueillis": det["enfants_2025"],
                        "etp_total": det["etp_total_2025"],
                        "heures_realisees": det["heures_realisees_total_2025"],
                        "projet_asso": det["projet_asso"],
                        "remarques": det["remarques"],
                    },
                    "details_2027": {},
                })
                for y in (2025, 2024):
                    if y == 2024 and siren in ("779154798", "779157064"):
                        continue
                    cs = dict(pf["charges_srv"][y])
                    if has_meaningful_data(cs):
                        cs["service_client_key"] = srv_key
                        service_charges.append(cs)
                    rs = dict(pf["recettes_srv"][y])
                    if has_meaningful_data(rs):
                        rs["service_client_key"] = srv_key
                        service_recettes.append(rs)

            elif axe_row == 5:  # Autres accueils CAF (RPE / Ludothèque)
                ordre += 1
                is_ludo = "ricochet" in (pf["nom"] or "").lower() or "ludothèque" in pf["rel"].lower()
                srv_key = "autre_caf_ludo" if is_ludo else "autre_caf_rpe"
                lbl = "Ludothèque" if is_ludo else "Relais Petite Enfance (RPE)"
                services.append({
                    "client_key": srv_key,
                    "ordre": ordre,
                    "type_service": "autre_caf",
                    "libelle": lbl,
                    "sous_options": {},
                    "motivation": det["motivation"],
                    "details_2026": {
                        "enfants_accueillis": det["enfants_2025"],
                        "etp_total": det["etp_total_2025"],
                        "heures_ouverture": det["heures_ouverture_2025"],
                        "projet_asso": det["projet_asso"],
                    },
                    "details_2027": {},
                })
                for y in (2025, 2024):
                    cs = dict(pf["charges_srv"][y])
                    if has_meaningful_data(cs):
                        cs["service_client_key"] = srv_key
                        service_charges.append(cs)
                    rs = dict(pf["recettes_srv"][y])
                    if has_meaningful_data(rs):
                        rs["service_client_key"] = srv_key
                        service_recettes.append(rs)

            elif axe_row == 6:  # Solidarités
                if siren == "484111950":  # ACIJA : 3 services distincts
                    for ckey, stype, slib in (
                        ("autre_caf_paej", "autre_caf", "PAEJ (Point Accueil Écoute Jeunes)"),
                        ("autre_caf_clas", "autre_caf", "CLAS (Contrat Local Accompagnement Scolarité)"),
                        ("classique_pij", "classique", "PIJ / Eurodesk / Guid'Assos"),
                    ):
                        ordre += 1
                        services.append({
                            "client_key": ckey,
                            "ordre": ordre,
                            "type_service": stype,
                            "libelle": slib,
                            "sous_options": {},
                            "motivation": det["motivation"],
                            "details_2026": {"projet_asso": det["projet_asso"]},
                            "details_2027": {},
                        })
                else:
                    ordre += 1
                    srv_key = "classique_principal"
                    services.append({
                        "client_key": srv_key,
                        "ordre": ordre,
                        "type_service": "classique",
                        "libelle": nom,
                        "sous_options": {},
                        "motivation": det["motivation"],
                        "details_2026": {
                            "etp_total": det["etp_total_2025"],
                            "heures_ouverture": det["heures_ouverture_2025"],
                            "projet_asso": det["projet_asso"],
                        },
                        "details_2027": {},
                    })

        # Assembler charges/recettes globales + services
        charges_all = []
        for y in (2025, 2024):
            cg = dict(charges_glob[y])
            if has_meaningful_data(cg):
                cg["service_client_key"] = None
                charges_all.append(cg)
        charges_all.extend(service_charges)

        recettes_all = []
        for y in (2025, 2024):
            rg = dict(recettes_glob[y])
            if has_meaningful_data(rg):
                rg["service_client_key"] = None
                recettes_all.append(rg)
        recettes_all.extend(service_recettes)

        bilan_all = []
        for y in (2025, 2024):
            by = dict(bilan[y])
            if has_meaningful_data(by):
                bilan_all.append(by)

        consolidated.append({
            "association": {
                "siren": siren,
                "siret_siege": siret_siege,
                "nom": nom,
                "commune": commune,
                "email_contact": email,
                "created_by_self": False,
                "is_verified": True,
            },
            "dossier": {
                "annee_campagne": 2027,
                "parcours": "en_ligne",
                "statut": "non_commence",
                "declarant_nom": declarant,
                "nb_min_ca_statuts": nb_min_ca,
                "nb_adherents": nb_adh,
                "membres_ca": best_ca,
                "membres_bureau": best_bur,
                "subv_ccmvr_histo": subv_histo,
                "projet_asso_2026": next((f["details"]["projet_asso"] for f in files if f["details"]["projet_asso"]), None),
            },
            "services": services,
            "charges": charges_all,
            "recettes": recettes_all,
            "bilan": bilan_all,
            "source_files": [f["rel"] for f in files],
        })

    return consolidated, anomalies, recap_rows


def write_report(consolidated, anomalies):
    report_path = SCRIPTS_DIR / "rapport_anomalies_2026.md"
    lines = [
        "# Rapport d'Extraction & Assainissement des Dossiers 2026",
        "",
        f"Généré le : `{datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}`",
        "",
        f"## 1. Synthèse : **{len(consolidated)} associations (SIREN uniques)** consolidées",
        "",
        "| SIREN | Association | Commune | Email principal | Services pré-cochés | Subv. 2025 (€) | Bilans |",
        "|---|---|---|---|---|---:|---|",
    ]
    for item in consolidated:
        a = item["association"]
        d = item["dossier"]
        srvs = ", ".join(s["libelle"] for s in item["services"])
        s25 = d["subv_ccmvr_histo"].get("2025")
        s25_txt = f"{s25:,.0f}".replace(",", " ") if s25 is not None else "—"
        bil_yrs = ", ".join(str(b["annee"]) for b in item["bilan"]) or "Aucun"
        lines.append(
            f"| `{a['siren']}` | {a['nom']} | {a['commune'] or '—'} | {a['email_contact'] or '—'} | {srvs} | {s25_txt} | {bil_yrs} |"
        )

    lines.extend([
        "",
        "## 2. Anomalies détectées, corrections appliquées & points de vigilance",
        "",
    ])
    for an in anomalies:
        lines.append(f"- {an}")

    lines.extend([
        "",
        "## 3. Associations Solidarités 2026 sans classeur Excel (dépôt PDF/CERFA)",
        "",
        "Ces structures n'avaient pas de classeur Excel structuré dans `Subventions 2026/Solidarités/`. "
        "Elles pourront utiliser le bouton **Première demande / Parcours CERFA** sur le portail (ou être ajoutées manuellement depuis l'Espace Admin) :",
        "",
        "| Association | Commune | Objet | Subv. 2025 | Demandé 2026 |",
        "|---|---|---|---:|---:|",
    ])
    for sol in SOLIDARITES_SANS_EXCEL:
        lines.append(f"| {sol['nom']} | {sol['commune']} | {sol['objet']} | {sol['subv_2025']} € | {sol['subv_2026_dem']} € |")

    report_path.write_text("\n".join(lines), encoding="utf-8")
    return report_path


def load_env_file():
    for env_path in (SCRIPTS_DIR / ".env", ROOT_DIR / ".env"):
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def supabase_request(base_url: str, secret_key: str, method: str, path: str, body=None, prefer=None):
    url = f"{base_url.rstrip('/')}/rest/v1/{path.lstrip('/')}"
    headers = {
        "apikey": secret_key,
        "Content-Type": "application/json",
    }
    if secret_key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {secret_key}"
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
        raise RuntimeError(f"Erreur Supabase {method} {path} -> HTTP {e.code}: {err_body}") from e


def normalize_rows(rows):
    """PostgREST exige que tous les objets d'un même bulk POST possèdent exactement les mêmes clés."""
    if not rows:
        return rows
    all_keys = sorted({k for r in rows for k in r.keys()})
    return [{k: r.get(k, None) for k in all_keys} for r in rows]


def apply_import(consolidated, base_url: str, secret_key: str, app_base_url: str):
    publipostage = []

    for item in consolidated:
        asso_payload = item["association"]
        # Upsert association (ne pas toucher access_token/code_acces s'il existe déjà)
        res_asso = supabase_request(
            base_url, secret_key, "POST",
            "demandesub2027_associations?on_conflict=siren",
            body=asso_payload,
            prefer="resolution=merge-duplicates,return=representation",
        )
        asso_row = res_asso[0]
        asso_id = asso_row["id"]

        # Vérifier si un dossier existe déjà avec un statut modifié par l'association
        existing_dos = supabase_request(
            base_url, secret_key, "GET",
            f"demandesub2027_dossiers?association_id=eq.{asso_id}&annee_campagne=eq.2027&select=id,statut",
        )
        if existing_dos and existing_dos[0]["statut"] != "non_commence":
            dossier_id = existing_dos[0]["id"]
            print(f"  [SKIP] {asso_row['nom']} ({asso_row['siren']}) : dossier déjà en statut '{existing_dos[0]['statut']}'")
        else:
            dos_payload = dict(item["dossier"])
            dos_payload["association_id"] = asso_id
            res_dos = supabase_request(
                base_url, secret_key, "POST",
                "demandesub2027_dossiers?on_conflict=association_id,annee_campagne",
                body=dos_payload,
                prefer="resolution=merge-duplicates,return=representation",
            )
            dossier_id = res_dos[0]["id"]

            # Upsert services et récupérer le mapping client_key -> service_id
            key_to_id = {}
            if item["services"]:
                srv_payloads = normalize_rows([dict(s, dossier_id=dossier_id) for s in item["services"]])
                res_srvs = supabase_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_services?on_conflict=dossier_id,client_key",
                    body=srv_payloads,
                    prefer="resolution=merge-duplicates,return=representation",
                )
                for sr in res_srvs:
                    key_to_id[sr["client_key"]] = sr["id"]

            # Remplacement propre des charges & recettes 2024/2025
            supabase_request(
                base_url, secret_key, "DELETE",
                f"demandesub2027_charges?dossier_id=eq.{dossier_id}&annee=in.(2024,2025)",
            )
            if item["charges"]:
                chg_payloads = []
                for c in item["charges"]:
                    c_copy = {k: v for k, v in c.items() if k != "service_client_key"}
                    c_copy["dossier_id"] = dossier_id
                    ck = c.get("service_client_key")
                    c_copy["service_id"] = key_to_id.get(ck) if ck else None
                    chg_payloads.append(c_copy)
                supabase_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_charges",
                    body=normalize_rows(chg_payloads),
                    prefer="return=minimal",
                )

            supabase_request(
                base_url, secret_key, "DELETE",
                f"demandesub2027_recettes?dossier_id=eq.{dossier_id}&annee=in.(2024,2025)",
            )
            if item["recettes"]:
                rec_payloads = []
                for r_row in item["recettes"]:
                    r_copy = {k: v for k, v in r_row.items() if k != "service_client_key"}
                    r_copy["dossier_id"] = dossier_id
                    ck = r_row.get("service_client_key")
                    r_copy["service_id"] = key_to_id.get(ck) if ck else None
                    rec_payloads.append(r_copy)
                supabase_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_recettes",
                    body=normalize_rows(rec_payloads),
                    prefer="return=minimal",
                )

            if item["bilan"]:
                bil_payloads = normalize_rows([dict(b, dossier_id=dossier_id) for b in item["bilan"]])
                supabase_request(
                    base_url, secret_key, "POST",
                    "demandesub2027_bilan?on_conflict=dossier_id,annee",
                    body=bil_payloads,
                    prefer="resolution=merge-duplicates,return=minimal",
                )

            print(
                f"  [OK] {asso_row['nom']} ({asso_row['siren']}) -> "
                f"{len(item['services'])} srv | {len(item['charges'])} chg | {len(item['recettes'])} rec | {len(item['bilan'])} bil"
            )

        lien = f"{app_base_url.rstrip('/')}/?t={asso_row['access_token']}"
        publipostage.append({
            "Nom": asso_row["nom"],
            "Commune": asso_row.get("commune") or "",
            "SIREN": asso_row["siren"],
            "Email": asso_row.get("email_contact") or "",
            "Code_Acces": asso_row["code_acces"],
            "Lien_Direct": lien,
            "Services": " | ".join(s["libelle"] for s in item["services"]),
        })

    csv_path = SCRIPTS_DIR / "publipostage_2027.csv"
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["Nom", "Commune", "SIREN", "Email", "Code_Acces", "Lien_Direct", "Services"],
            delimiter=";",
        )
        writer.writeheader()
        writer.writerows(publipostage)
    print(f"\nFichier publipostage généré (local uniquement) : {csv_path}")


def main():
    parser = argparse.ArgumentParser(description="Import des dossiers 2026 vers Supabase 2027")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Analyse uniquement (par défaut)")
    group.add_argument("--apply", action="store_true", help="Exécute l'import réel dans Supabase")
    args = parser.parse_args()

    consolidated, anomalies, _ = extract_all()
    report_path = write_report(consolidated, anomalies)
    preview_path = SCRIPTS_DIR / "preview_import_2026.json"
    preview_path.write_text(json.dumps(consolidated, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Analyse terminée : {len(consolidated)} SIREN uniques, {len(anomalies)} anomalies tracées.")
    print(f"Rapport écrit : {report_path}")

    if not args.apply:
        print("Mode --dry-run : aucune écriture dans Supabase effectuée.")
        return 0

    load_env_file()
    base_url = os.environ.get("SUPABASE_URL", "").strip()
    secret_key = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    app_base_url = os.environ.get("APP_BASE_URL", "https://example.github.io/support-subvention-2027").strip()

    if not base_url or not secret_key or secret_key.startswith("<"):
        print("ERREUR: SUPABASE_URL et SUPABASE_SECRET_KEY doivent être définis (env ou scripts/.env).", file=sys.stderr)
        return 1

    print("\nDémarrage de l'import vers Supabase...")
    apply_import(consolidated, base_url, secret_key, app_base_url)
    print("Import Supabase terminé avec succès.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
