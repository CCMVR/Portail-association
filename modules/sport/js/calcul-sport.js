import { DEFAULT_SPORT_BAREME, DEFAULT_VALEUR_POINT } from './config.js';

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function r2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

/**
 * Calcule les points des 7 volets et les aides directes en € selon le barème Sport CCMVR.
 * Lorsque `convertir_aides_en_points` est actif (défaut), les aides 2a/2e/3b sont converties
 * en points (aide / valeur_point) afin d'unifier l'ensemble de la subvention en points.
 */
export function computeSportScore(grille = {}, config = {}) {
  const b = { ...DEFAULT_SPORT_BAREME, ...(config?.bareme_json || config || {}) };
  const valeurPoint = Number(config?.valeur_point) > 0 ? Number(config.valeur_point) : DEFAULT_VALEUR_POINT;
  const convertAides = b.convertir_aides_en_points !== false && valeurPoint > 0;

  // 1. Licences compétition & hors-compétition
  const lic = grille.volet1 || {};
  const ptsSeniors26_59 = num(lic.seniors_26_59) * num(b.pts_seniors_26_59);
  const ptsSeniors60 = b.activer_seniors_60_plus ? num(lic.seniors_60_plus) * num(b.pts_seniors_60_plus) : 0;
  const ptsAdultes = num(lic.adultes_18_25) * num(b.pts_adultes_18_25);
  const ptsJeunes = num(lic.jeunes_7_17) * num(b.pts_jeunes_7_17);
  const ptsEnfants = num(lic.enfants_6_moins) * num(b.pts_enfants_6_moins);
  const ptsAdapte = num(lic.sport_adapte) * num(b.pts_sport_adapte);
  const ptsHorsComp = num(lic.hors_competition) * num(b.pts_hors_competition);
  const v1Points = ptsSeniors26_59 + ptsSeniors60 + ptsAdultes + ptsJeunes + ptsEnfants + ptsAdapte + ptsHorsComp;

  // 2. Formation, professionnalisation & structuration
  const v2 = grille.volet2 || {};
  const initList = Array.isArray(v2.initiateurs_2a) ? v2.initiateurs_2a : [];
  const aide2a = initList.reduce((s, r) => s + num(r.montant_ttc) * num(b.taux_2a_initiateurs), 0);

  const fedList = Array.isArray(v2.federaux_2b) ? v2.federaux_2b : [];
  const pts2b = fedList.reduce((s, r) => {
    const seances = Math.min(2, Math.floor(num(r.seances_hebdo)));
    if (seances >= 2) return s + num(b.pts_2b_2_seances);
    if (seances === 1) return s + num(b.pts_2b_1_seance);
    return s;
  }, 0);

  const beNonSalList = Array.isArray(v2.be_non_sal_2c) ? v2.be_non_sal_2c : [];
  const pts2c = beNonSalList.reduce((s, r) => {
    const seances = Math.min(2, Math.floor(num(r.seances_hebdo)));
    if (seances >= 2) return s + num(b.pts_2c_2_seances);
    if (seances === 1) return s + num(b.pts_2c_1_seance);
    return s;
  }, 0);

  const beAltList = Array.isArray(v2.be_alternance_2d) ? v2.be_alternance_2d : [];
  const cap2d = num(b.plafond_2d_heures) || 25;
  const pts2d = beAltList.reduce((s, r) => s + Math.min(cap2d, num(r.heures_hebdo)) * num(b.pts_2d_heure), 0);

  const beSalList = Array.isArray(v2.be_salaries_2e) ? v2.be_salaries_2e : [];
  const cap2e = num(b.plafond_2e_heures_mois) || 80;
  const aide2e = beSalList.reduce((s, r) => s + Math.min(cap2e, num(r.heures_mensuelles)) * 12 * num(b.euro_2e_heure_mois), 0);

  const formList = Array.isArray(v2.formations_2f) ? v2.formations_2f : [];
  const cap2f = Math.floor(num(b.plafond_2f_formations) || 2);
  // Une même personne ne peut être comptée que pour 1 formation par saison
  const seenPersons = new Set();
  let formCount = 0;
  for (const f of formList) {
    const key = String(f.nom_prenom || '').trim().toLowerCase();
    if (!key) continue;
    if (seenPersons.has(key)) continue;
    seenPersons.add(key);
    formCount += 1;
    if (formCount >= cap2f) break;
  }
  const pts2f = formCount * num(b.pts_2f_formation);
  const v2Points = pts2b + pts2c + pts2d + pts2f;

  // 3. Initiatives / actions locales
  const v3 = grille.volet3 || {};
  const actList = (Array.isArray(v3.nouvelles_activites_3a) ? v3.nouvelles_activites_3a : []).slice(0, Math.floor(num(b.plafond_3a_activites) || 2));
  const pts3a = actList.reduce((s, r) => {
    if (!String(r.nature || '').trim()) return s;
    return s + (r.sport_adapte ? num(b.pts_3a_adapte) : num(b.pts_3a_standard));
  }, 0);

  const matList = Array.isArray(v3.materiel_handicap_3b) ? v3.materiel_handicap_3b : [];
  const brute3b = matList.reduce((s, r) => s + num(r.montant_ttc) * num(b.taux_3b_handicap), 0);
  const aide3b = Math.min(num(b.plafond_3b_euro) || 1000, brute3b);

  // 4. Formation des clubs (Labels + Sélections)
  const v4 = grille.volet4 || {};
  const labelMap = { bronze: num(b.pts_4a_bronze), argent: num(b.pts_4a_argent), or: num(b.pts_4a_or) };
  const pts4a = labelMap[v4.label_4a] || 0;
  const selList = Array.isArray(v4.selections_4b) ? v4.selections_4b : [];
  const seenSel = new Set();
  let pts4b = 0;
  for (const r of selList) {
    const niv = r.niveau || '';
    const who = String(r.nom_prenom || '').trim().toLowerCase();
    if (!niv || !who) continue;
    const dedup = `${who}::${niv}`;
    if (seenSel.has(dedup)) continue;
    seenSel.add(dedup);
    if (niv === 'dep') pts4b += num(b.pts_4b_dep);
    else if (niv === 'aura') pts4b += num(b.pts_4b_aura);
    else if (niv === 'nat') pts4b += num(b.pts_4b_nat);
  }
  const v4Points = pts4a + pts4b;

  // 5. Participation citoyenne
  const v5 = grille.volet5 || {};
  const pts5Forum = v5.forum ? num(b.pts_5_forum) : 0;
  const pts5Anim = num(v5.animations_nb) * num(b.pts_5_animation);
  const rawAlsh = Math.floor(num(v5.alsh_nb));
  const effAlsh = rawAlsh >= (num(b.min_5_alsh) || 2)
    ? (b.plafond_interventions_alsh ? Math.min(rawAlsh, num(b.plafond_interventions_alsh)) : rawAlsh)
    : 0;
  const pts5Alsh = effAlsh * num(b.pts_5_alsh);

  const rawEcole = Math.floor(num(v5.ecoles_nb));
  const effEcole = rawEcole >= (num(b.min_5_ecole) || 2)
    ? (b.plafond_interventions_ecole ? Math.min(rawEcole, num(b.plafond_interventions_ecole)) : rawEcole)
    : 0;
  const pts5Ecole = effEcole * num(b.pts_5_ecole);
  const v5Points = pts5Forum + pts5Anim + pts5Alsh + pts5Ecole;

  // 6. Manifestations sportives
  const v6 = grille.volet6 || {};
  const pts6a = num(v6.stages_nb) * num(b.pts_6a_stage);
  const pts6b = (v6.comp_dep ? num(b.pts_6b_dep) : 0) + (v6.comp_reg ? num(b.pts_6b_reg) : 0) + (v6.comp_nat ? num(b.pts_6b_nat) : 0);
  const v6Points = pts6a + pts6b;

  // 7. Mixité sociale (taux femmes ou hommes entre 40% et 60% inclus)
  const v7 = grille.volet7 || {};
  const isBalanced = (f, h) => {
    const tot = num(f) + num(h);
    if (tot <= 0) return false;
    const pct = (num(f) / tot) * 100;
    return pct >= 40 && pct <= 60;
  };
  const pts7Bureau = isBalanced(v7.bureau_femmes, v7.bureau_hommes) ? num(b.pts_7_mixite_bureau) : 0;
  const pts7Enc = isBalanced(v7.enc_femmes, v7.enc_hommes) ? num(b.pts_7_mixite_encadrement) : 0;
  const v7Points = pts7Bureau + pts7Enc;

  const rawBasePoints = v1Points + v2Points + pts3a + v4Points + v5Points + v6Points + v7Points;
  const rawTotalAides = aide2a + aide2e + aide3b;

  const pts2a = convertAides ? aide2a / valeurPoint : 0;
  const pts2e = convertAides ? aide2e / valeurPoint : 0;
  const pts3b = convertAides ? aide3b / valeurPoint : 0;

  const v1OutPts = r2(v1Points);
  const v2OutPts = r2(v2Points + pts2a + pts2e);
  const v3OutPts = r2(pts3a + pts3b);
  const v4OutPts = r2(v4Points);
  const v5OutPts = r2(v5Points);
  const v6OutPts = r2(v6Points);
  const v7OutPts = r2(v7Points);

  const totalPoints = convertAides ? r2(rawBasePoints + pts2a + pts2e + pts3b) : r2(rawBasePoints);
  const totalAidesDirectes = convertAides ? 0 : r2(rawTotalAides);
  const montantPoints = r2(rawBasePoints * valeurPoint + (convertAides ? rawTotalAides : 0));
  const montantTotal = convertAides ? montantPoints : r2(montantPoints + totalAidesDirectes);

  return {
    volets: {
      v1: v1OutPts,
      v2: v2OutPts,
      v3: v3OutPts,
      v4: v4OutPts,
      v5: v5OutPts,
      v6: v6OutPts,
      v7: v7OutPts,
    },
    montantsVolets: {
      v1: r2(v1Points * valeurPoint),
      v2: r2(v2Points * valeurPoint + aide2a + aide2e),
      v3: r2(pts3a * valeurPoint + aide3b),
      v4: r2(v4Points * valeurPoint),
      v5: r2(v5Points * valeurPoint),
      v6: r2(v6Points * valeurPoint),
      v7: r2(v7Points * valeurPoint),
    },
    v1Details: {
      seniors_26_59: { pts: r2(ptsSeniors26_59), montant: r2(ptsSeniors26_59 * valeurPoint) },
      seniors_60_plus: { pts: r2(ptsSeniors60), montant: r2(ptsSeniors60 * valeurPoint) },
      adultes_18_25: { pts: r2(ptsAdultes), montant: r2(ptsAdultes * valeurPoint) },
      jeunes_7_17: { pts: r2(ptsJeunes), montant: r2(ptsJeunes * valeurPoint) },
      enfants_6_moins: { pts: r2(ptsEnfants), montant: r2(ptsEnfants * valeurPoint) },
      sport_adapte: { pts: r2(ptsAdapte), montant: r2(ptsAdapte * valeurPoint) },
      hors_competition: { pts: r2(ptsHorsComp), montant: r2(ptsHorsComp * valeurPoint) },
    },
    aides: {
      aide2a: r2(aide2a),
      aide2e: r2(aide2e),
      aide3b: r2(aide3b),
    },
    pointsAidesDirectes: {
      pts2a: r2(pts2a),
      pts2e: r2(pts2e),
      pts3b: r2(pts3b),
      total: r2(pts2a + pts2e + pts3b),
    },
    aidesConvertiesEnPoints: convertAides,
    rawBasePoints: r2(rawBasePoints),
    rawTotalAides: r2(rawTotalAides),
    totalPoints,
    totalAidesDirectes,
    valeurPoint,
    montantPoints,
    montantTotal,
  };
}
