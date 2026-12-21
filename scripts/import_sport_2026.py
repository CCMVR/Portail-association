"""
Import historique 2026 des 6 clubs pilotes Sport (lecture seule stricte sur `module sport/`).
Extrait les effectifs licences, points et aides directes depuis les grilles Excel 2025-2026
et pré-alimente `public.sport_dossiers_2027` (`statut = 'non_commence'`, `historique_2026_json`).

Usage :
  python scripts/import_sport_2026.py --dry-run
  python scripts/import_sport_2026.py --apply
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

import openpyxl

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent
SPORT_DIR = ROOT_DIR / "module sport"

CLUB_FILES = [
    ("1- TIR A L'ARC", "3-_grille_devaluation_subventions_sportives_2025-2026_0.xlsx", "LES ARCHERS DE LA JEUNE LOIRE", "510773112"),
    ("2- ESCALADE", "3-_grille_devaluation_subventions_sportives_2025-2026 Monistrol Verticale.xlsx", "MONISTROL VERTICALE", "437883671"),
    ("3- ATHLE 43", "3-_grille_devaluation_subventions_sportives_2025-2026_athle43_3.xlsx", "ATHLE 43", "437922529"),
    ("4- ACSM", "03_Grille_Evaluation_subventions_sportives_2025-2026_ACSM_version-corrigee_CM.xlsx", "ATHLETIC CLUB SECTEUR MONISTROL (ACSM)", "814888715"),
    ("5- REVE XV", "3-_grille_devaluation_subventions_sportives_2025-2026 VF.xlsx", "RUGBY ENTENTE VELAY EST (REVE XV)", "494186349"),
    ("6- NATATION", "3- Grille d'évaluation subventions sportives  2025-2026.xlsx", "MARCHES DU VELAY NATATION", "420180366"),
]


def load_env_file():
    for env_path in (SCRIPTS_DIR / ".env", ROOT_DIR / ".env"):
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def num(val):
    if val is None or isinstance(val, bool):
        return 0.0
    if isinstance(val, (int, float)):
        return float(val) if val > 0 else 0.0
    s = str(val).replace(",", ".").replace("€", "").strip()
    try:
        v = float(s)
        return v if v > 0 else 0.0
    except ValueError:
        return 0.0


def extract_club_grille(xlsx_path: Path, default_name: str):
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    ws1 = wb[wb.sheetnames[0]]

    # Volet 1 : Licences
    volet1 = {
        "seniors_26_59": int(num(ws1.cell(8, 4).value)),
        "adultes_18_25": int(num(ws1.cell(9, 4).value)),
        "jeunes_7_17": int(num(ws1.cell(10, 4).value)),
        "enfants_6_moins": int(num(ws1.cell(11, 4).value)),
        "sport_adapte": int(num(ws1.cell(12, 4).value)),
        "hors_competition": int(num(ws1.cell(15, 4).value)),
    }

    # Volet 2a Initiateurs (rows 20..22 on sheet 1&2)
    init_2a = []
    for r in range(20, 23):
        org = str(ws1.cell(r, 1).value or "").strip()
        intit = str(ws1.cell(r, 3).value or "").strip()
        mt = num(ws1.cell(r, 5).value)
        if mt > 0:
            init_2a.append({"organisateur": org, "intitule": intit, "montant_ttc": mt})

    # Volet 2b Fédéraux (rows 25..27 on sheet 1&2)
    fed_2b = []
    for r in range(25, ws1.max_row + 1):
        np = str(ws1.cell(r, 1).value or "").strip()
        dip = str(ws1.cell(r, 3).value or "").strip()
        seances = num(ws1.cell(r, 5).value)
        if np and seances > 0 and "total" not in np.lower():
            fed_2b.append({"nom_prenom": np, "diplome": dip, "seances_hebdo": seances})

    # Sheet 2: 2c, 2d, 2e, 2f
    be_non_sal_2c, be_alt_2d, be_sal_2e, form_2f = [], [], [], []
    if len(wb.sheetnames) > 1:
        ws2 = wb[wb.sheetnames[1]]
        for r in range(3, 5):
            np = str(ws2.cell(r, 1).value or "").strip()
            s = num(ws2.cell(r, 6).value)
            if np and s > 0:
                be_non_sal_2c.append({"nom_prenom": np, "diplome": str(ws2.cell(r, 4).value or "").strip(), "seances_hebdo": s})
        for r in range(7, 9):
            np = str(ws2.cell(r, 1).value or "").strip()
            h = num(ws2.cell(r, 6).value)
            if np and h > 0:
                be_alt_2d.append({"nom_prenom": np, "formation": str(ws2.cell(r, 4).value or "").strip(), "heures_hebdo": h})
        for r in range(12, 14):
            np = str(ws2.cell(r, 1).value or "").strip()
            h = num(ws2.cell(r, 6).value)
            if np and h > 0:
                be_sal_2e.append({"nom_prenom": np, "diplome": str(ws2.cell(r, 4).value or "").strip(), "heures_mensuelles": h})
        for r in range(17, ws2.max_row + 1):
            np = str(ws2.cell(r, 1).value or "").strip()
            intit = str(ws2.cell(r, 4).value or "").strip()
            np_low = np.lower()
            if (
                np
                and "total" not in np_low
                and not np_low.startswith("f-")
                and "formation des b" not in np_low
                and "nom / pr" not in np_low
                and "nom/pr" not in np_low
                and "plafond" not in np_low
                and intit.lower() not in {"nature du be", "intitulé", "intitule"}
            ):
                form_2f.append({"nom_prenom": np, "intitule": intit})

    # Sheet 3-4: Volet 3 & 4
    act_3a, mat_3b, sel_4b = [], [], []
    label_4a = ""
    if len(wb.sheetnames) > 2:
        ws3 = wb[wb.sheetnames[2]]
        for r in range(4, 6):
            nat = str(ws3.cell(r, 1).value or "").strip()
            nat_low = nat.lower()
            if (
                nat
                and "exemple" not in nat_low
                and bool(nat.strip(" -–—_./"))
                and nat_low not in {"néant", "neant", "aucun", "aucune", "ras", "n/a"}
            ):
                act_3a.append({"nature": nat, "public_cible": str(ws3.cell(r, 4).value or "").strip(), "sport_adapte": "adapt" in nat_low})
        for r in range(8, 11):
            nat = str(ws3.cell(r, 1).value or "").strip()
            mt = num(ws3.cell(r, 6).value)
            if mt > 0:
                mat_3b.append({"nature": nat, "public_cible": str(ws3.cell(r, 4).value or "").strip(), "montant_ttc": mt})
        for r, lvl in [(14, "bronze"), (15, "argent"), (16, "or")]:
            lbl = str(ws3.cell(r, 6).value or "").strip()
            if lbl:
                label_4a = lvl
        for r in range(19, ws3.max_row + 1):
            c1 = str(ws3.cell(r, 1).value or "").lower()
            who = str(ws3.cell(r, 3).value or "").strip()
            if who and "exemple" not in c1 and "pierre dufour" not in who.lower():
                niv = "nat" if "nation" in c1 else ("aura" if "aura" in c1 or "ligue" in c1 else "dep")
                sel_4b.append({"niveau": niv, "nom_prenom": who, "dates": str(ws3.cell(r, 6).value or "").strip()})

    # Sheet 5-6-7: Volet 5, 6, 7
    v5 = {"forum": False, "animations_nb": 0, "alsh_nb": 0, "ecoles_nb": 0}
    v6 = {"stages_nb": 0, "comp_dep": False, "comp_reg": False, "comp_nat": False}
    v7 = {"bureau_femmes": 0, "bureau_hommes": 0, "enc_femmes": 0, "enc_hommes": 0}
    if len(wb.sheetnames) > 3:
        ws4 = wb[wb.sheetnames[3]]
        v5["forum"] = num(ws4.cell(3, 5).value) > 0 or num(ws4.cell(3, 6).value) > 0
        v5["animations_nb"] = int(num(ws4.cell(4, 5).value))
        v5["alsh_nb"] = int(num(ws4.cell(5, 5).value))
        v5["ecoles_nb"] = int(num(ws4.cell(6, 5).value))
        v6["stages_nb"] = int(num(ws4.cell(12, 5).value))
        v6["comp_dep"] = num(ws4.cell(17, 5).value) > 0 or num(ws4.cell(17, 6).value) > 0
        v6["comp_reg"] = num(ws4.cell(18, 5).value) > 0 or num(ws4.cell(18, 6).value) > 0
        v6["comp_nat"] = num(ws4.cell(19, 5).value) > 0 or num(ws4.cell(19, 6).value) > 0

    grille = {
        "volet1": volet1,
        "volet2": {
            "initiateurs_2a": init_2a,
            "federaux_2b": fed_2b,
            "be_non_sal_2c": be_non_sal_2c,
            "be_alternance_2d": be_alt_2d,
            "be_salaries_2e": be_sal_2e,
            "formations_2f": form_2f,
        },
        "volet3": {
            "nouvelles_activites_3a": act_3a,
            "materiel_handicap_3b": mat_3b,
        },
        "volet4": {
            "label_4a": label_4a,
            "selections_4b": sel_4b,
        },
        "volet5": v5,
        "volet6": v6,
        "volet7": v7,
    }

    # Calcul points 2026 indicatif
    pts = (
        volet1["adultes_18_25"] * 7
        + volet1["jeunes_7_17"] * 6
        + volet1["enfants_6_moins"] * 2
        + volet1["sport_adapte"] * 12
        + volet1["hors_competition"] * 3
        + sum(20 if r["seances_hebdo"] >= 2 else 10 for r in fed_2b)
        + sum(25 if r["seances_hebdo"] >= 2 else 15 for r in be_non_sal_2c)
        + sum(min(25, r["heures_hebdo"]) * 10 for r in be_alt_2d)
        + min(2, len(form_2f)) * 10
        + sum(40 if r["sport_adapte"] else 20 for r in act_3a[:2])
        + ({"bronze": 20, "argent": 30, "or": 40}.get(label_4a, 0))
        + sum({"dep": 5, "aura": 10, "nat": 20}.get(r["niveau"], 0) for r in sel_4b)
        + (20 if v5["forum"] else 0)
        + v5["animations_nb"] * 20
        + (v5["alsh_nb"] * 20 if v5["alsh_nb"] >= 2 else 0)
        + (v5["ecoles_nb"] * 20 if v5["ecoles_nb"] >= 2 else 0)
        + v6["stages_nb"] * 15
        + (25 if v6["comp_dep"] else 0) + (50 if v6["comp_reg"] else 0) + (80 if v6["comp_nat"] else 0)
    )
    aides = (
        sum(r["montant_ttc"] * 0.25 for r in init_2a)
        + sum(min(80, r["heures_mensuelles"]) * 12 * 2 for r in be_sal_2e)
        + min(1000, sum(r["montant_ttc"] * 0.20 for r in mat_3b))
    )

    return {
        "nom_club": default_name,
        "grille_json": grille,
        "total_points": round(pts, 2),
        "total_aides_directes": round(aides, 2),
    }


def rest(base_url: str, key: str, method: str, path: str, body=None):
    url = f"{base_url.rstrip('/')}/rest/v1/{path.lstrip('/')}"
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def main():
    parser = argparse.ArgumentParser(description="Import historique Sport 2026 (6 clubs pilotes)")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    extracted = []
    for folder, fname, club_name, siren in CLUB_FILES:
        fpath = SPORT_DIR / folder / fname
        if not fpath.exists():
            print(f"[WARN] Fichier introuvable : {fpath}", file=sys.stderr)
            continue
        info = extract_club_grille(fpath, club_name)
        info["siren"] = siren
        extracted.append(info)
        print(f" - {club_name:42s} | {info['total_points']:7.1f} pts | aides {info['total_aides_directes']:7.2f} €")

    if not args.apply or args.dry_run:
        print(f"\n[DRY-RUN] {len(extracted)} clubs prêts à être importés.")
        return 0

    load_env_file()
    base_url = os.environ.get("SUPABASE_URL", "").strip()
    secret_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip() or os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    if not base_url or not secret_key:
        print("ERREUR : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis dans scripts/.env", file=sys.stderr)
        return 1

    existing = rest(base_url, secret_key, "GET", "sport_dossiers_2027?annee=eq.2027&select=id,nom_club") or []
    by_name = {x["nom_club"].upper(): x["id"] for x in existing}

    for info in extracted:
        histo = {
            "annee": 2026,
            "total_points": info["total_points"],
            "total_aides_directes": info["total_aides_directes"],
            "grille_json": info["grille_json"],
        }
        payload = {
            "annee": 2027,
            "siren": info.get("siren"),
            "nom_club": info["nom_club"],
            "statut": "non_commence",
            "historique_2026_json": histo,
            "total_points": 0,
            "total_aides_directes": 0,
        }
        eid = by_name.get(info["nom_club"].upper())
        if eid:
            rest(base_url, secret_key, "PATCH", f"sport_dossiers_2027?id=eq.{eid}", payload)
            print(f"   [MAJ] {info['nom_club']}")
        else:
            rest(base_url, secret_key, "POST", "sport_dossiers_2027", payload)
            print(f"   [INSERT] {info['nom_club']}")

    print(f"\nOK : {len(extracted)} clubs importés dans sport_dossiers_2027.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
