import { computeChargesSummary, parseNum } from '../calcul-compta.js';
import { computeJoursTresorerie } from './ratios-officiels.js';

const ENVELOPPE_HANDICAP_TERRITOIRE = 10000;
const ELIGIBLE_OPPOSABLE = new Set([
  'creche',
  'periscolaire_mms',
  'periscolaire_mercredi',
  'extrascolaire',
  'ados',
]);

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getEffectiveDetails(service, yearMode = '2027') {
  const d26 = service.details_2026 || {};
  if (yearMode !== '2027') return d26;
  const d27 = service.details_2027 || {};
  const merged = { ...d26 };
  for (const [k, v] of Object.entries(d27)) {
    if (v !== null && v !== undefined && v !== '') {
      merged[k] = v;
    }
  }
  return merged;
}

/**
 * Calcule le total territorial d'heures-équivalentes handicap sur l'ensemble des dossiers
 * (H_Diag + 0.5 * H_EnCours) pour répartir l'enveloppe fermée de 10 000 €.
 */
export function computeTerritorialHandicapPool(allBundles, yearMode = '2027') {
  let totalHeq = 0;
  for (const b of allBundles) {
    for (const s of (b.services || [])) {
      if (!ELIGIBLE_OPPOSABLE.has(s.type_service)) continue;
      const d = getEffectiveDetails(s, yearMode);
      const diag = parseNum(d.handicap_diag_heures) || 0;
      const enc = parseNum(d.handicap_encours_heures) || 0;
      totalHeq += diag + 0.5 * enc;
    }
  }
  const taux = totalHeq > 0 ? ENVELOPPE_HANDICAP_TERRITOIRE / totalHeq : 0;
  return { totalHeq: round2(totalHeq), tauxHoraire: taux };
}

function getLatestClosedBilanAndCharges(bundle) {
  const bilans = bundle.bilans || [];
  const charges = bundle.charges || [];
  // Priorité 2026, sinon 2025
  for (const y of [2026, 2025]) {
    const b = bilans.find((x) => Number(x.annee) === y);
    const c = charges.find((x) => !x.service_id && Number(x.annee) === y);
    if (b && c && (b.disponibilites != null || b.vmp != null) && computeChargesSummary(c, false).sousTotal1 > 0) {
      return { annee: y, bilan: b, charges: c };
    }
  }
  return null;
}

function getTotalSubventionsPubliques(bundle) {
  const recs = bundle.recettes || [];
  for (const y of [2027, 2026, 2025]) {
    const rg = recs.find((x) => !x.service_id && Number(x.annee) === y);
    if (!rg) continue;
    if (parseNum(rg.total_74) != null) {
      return parseNum(rg.total_74);
    }
    const ccmvr = parseNum(rg.r74_ccmvr);
    const ajc = parseNum(rg.r74_ajc);
    if (ccmvr != null || ajc != null) {
      return (ccmvr || 0) + (ajc || 0);
    }
  }
  return 0;
}

/**
 * Simule la subvention 2027 d'un dossier complet selon les 2 référentiels officiels 2027.
 * Strictement réservé à l'Espace Admin.
 */
export function simulateDossier2027(bundle, territorialHandicap = { tauxHoraire: 1.1194, totalHeq: 8933.5 }, yearMode = '2027') {
  const dos = bundle.dossier || {};
  const adminParams = dos.admin_simulation_params || {};
  const services = bundle.services || [];
  const rawOvrSub = Number(adminParams.override_sub74);
  const sub74Total = (adminParams.override_sub74 != null && Number.isFinite(rawOvrSub) && rawOvrSub >= 0)
    ? rawOvrSub
    : getTotalSubventionsPubliques(bundle);
  const cacEligible = sub74Total > 153000;

  const latestTreso = getLatestClosedBilanAndCharges(bundle);
  const joursTresoAuto = latestTreso ? computeJoursTresorerie(latestTreso.bilan, latestTreso.charges) : null;
  const rawOvrTreso = Number(adminParams.override_jours_treso);
  const joursTreso = (adminParams.override_jours_treso != null && Number.isFinite(rawOvrTreso) && rawOvrTreso >= 0)
    ? rawOvrTreso
    : joursTresoAuto;

  // Taux de réfaction trésorerie > 150 j : -0.5 % / jour au-delà de 150 j (plafonné à 100 %)
  let tauxRefactionTreso = 0;
  if (joursTreso !== null && joursTreso > 150) {
    tauxRefactionTreso = Math.min(1, (joursTreso - 150) * 0.005);
  }

  // Tri déterministe des services opposables pour l'attribution du rang 1 (SF-3/4/5/6)
  const opposableOrder = [...services]
    .filter((s) => ELIGIBLE_OPPOSABLE.has(s.type_service))
    .sort((a, b) => {
      const ja = parseNum(getEffectiveDetails(a, yearMode).jauge_places) || 0;
      const jb = parseNum(getEffectiveDetails(b, yearMode).jauge_places) || 0;
      if (jb !== ja) return jb - ja;
      return String(a.libelle || '').localeCompare(String(b.libelle || ''), 'fr');
    });
  const opposableRankMap = new Map(opposableOrder.map((s, idx) => [s.id || s.client_key || s.libelle || idx, idx + 1]));
  const resultsByService = [];

  for (const s of services) {
    const d = getEffectiveDetails(s, yearMode);
    const dem = Number(s.subvention_demandee) || 0;

    // Cas 1 : Note CAF sans fonctionnement à l'heure (55 % PS + 100 % CTG)
    if (s.type_service === 'autre_caf') {
      const recs = bundle.recettes || [];
      const recMatch = (y) => recs.find((r) => ((r.service_id && s.id && r.service_id === s.id) || (r.service_client_key && r.service_client_key === s.client_key)) && Number(r.annee) === y) || {};
      const r27 = recMatch(2027);
      const r26 = recMatch(2026);
      const recSelected = yearMode === '2027'
        ? {
          r70_73_ps_caf: parseNum(r27.r70_73_ps_caf) ?? parseNum(r26.r70_73_ps_caf),
          r70_73_ctg_caf: parseNum(r27.r70_73_ctg_caf) ?? parseNum(r26.r70_73_ctg_caf),
        }
        : r26;
      const ps = parseNum(recSelected.r70_73_ps_caf) ?? parseNum(d.ps_caf) ?? 0;
      const ctg = parseNum(recSelected.r70_73_ctg_caf) ?? parseNum(d.ctg_caf) ?? 0;
      const subv = round2(0.55 * ps + 1.0 * ctg);
      resultsByService.push({
        service_id: s.id,
        client_key: s.client_key,
        libelle: s.libelle,
        type_service: s.type_service,
        methode: 'Note CAF sans fonctionnement à l’heure (55 % PS + 100 % CTG)',
        demandee: dem,
        sf_total: 0,
        pv_total: 0,
        brut: subv,
        reg_treso: 0,
        reg_access: 0,
        theorique_final: subv,
        detail: { ps_caf: ps, ctg_caf: ctg, part_ps: round2(0.55 * ps), part_ctg: round2(ctg) },
      });
      continue;
    }

    // Cas 2 : Demande classique / Solidarités (hors méthode forfaitaire)
    if (!ELIGIBLE_OPPOSABLE.has(s.type_service)) {
      resultsByService.push({
        service_id: s.id,
        client_key: s.client_key,
        libelle: s.libelle,
        type_service: s.type_service,
        methode: 'Instruction libre / Solidarités (hors barème forfaitaire)',
        demandee: dem,
        sf_total: 0,
        pv_total: 0,
        brut: null,
        reg_treso: 0,
        reg_access: 0,
        theorique_final: null,
        detail: {},
      });
      continue;
    }

    // Cas 3 : Référentiel Opposable 2027 (Crèches & ALSH)
    const opposableIndex = opposableRankMap.get(s.id || s.client_key || s.libelle) || 1;
    const isFirst = opposableIndex === 1;
    const jauge = parseNum(d.jauge_places) || 0;
    const isCreche = s.type_service === 'creche';
    const isPaje = isCreche && s.sous_options?.regime === 'paje';
    const pajeNonCaf = isPaje && s.sous_options?.partenaire_caf === false;
    const div = (isCreche && !isPaje) ? 2.3 : 3.0;

    // Heures de référence
    const heures = isCreche
      ? (parseNum(d.heures_facturees) || 0)
      : (parseNum(d.heures_realisees) || 0);
    const hasActivity = jauge > 0 || heures > 0;

    // SF-1 : Direction & RSAI / Adjoints
    let sf1 = 0;
    if (isCreche) {
      if (jauge > 0 && jauge <= 15) sf1 = (54000 * 0.50 + 54000 * 0.10) / div;
      else if (jauge > 15 && jauge <= 24) sf1 = (54000 * 0.75 + 54000 * 0.20) / div;
      else if (jauge > 24) sf1 = (54000 * 1.00 + 54000 * 0.33) / div;
    } else if (hasActivity && s.type_service === 'periscolaire_mms') {
      const slots = s.sous_options?.creneaux_mms || {};
      const f = (slots.matin ? 1 : 0) + (slots.midi ? 1 : 0) + (slots.soir ? 1 : 0) || 1;
      const mult = jauge >= 100 ? 1.4 : jauge >= 50 ? 1.2 : 1.0;
      sf1 = f * (40175 * 8 * 36 / 1607 / 3) * mult;
    } else if (hasActivity && s.type_service === 'periscolaire_mercredi') {
      const mult = jauge >= 100 ? 1.4 : jauge >= 50 ? 1.2 : 1.0;
      sf1 = (40175 * 10 * 36 / 1607 / 3) * mult;
    } else if (hasActivity && s.type_service === 'extrascolaire') {
      const mult = jauge >= 100 ? 1.4 : jauge >= 50 ? 1.2 : 1.0;
      sf1 = (40175 * 50 * 13 / 1607 / 3) * mult;
    } else if (hasActivity && s.type_service === 'ados') {
      const mult = jauge >= 50 ? 1.2 : 1.0;
      sf1 = (40175 * 30 * 13 / 1607 / 3) * mult;
    }

    // SF-2 : Encadrement Hors-Taux (+8%)
    let sf2 = 0;
    if (hasActivity) {
      if (isCreche) {
        sf2 = (50 * 47 * 22 / div) * 1.08;
      } else if (s.type_service === 'periscolaire_mms') {
        const slots = s.sous_options?.creneaux_mms || {};
        const f = (slots.matin ? 1 : 0) + (slots.midi ? 1 : 0) + (slots.soir ? 1 : 0) || 1;
        sf2 = f * (8 * 36 * 22 / 3) * 1.08;
      } else if (s.type_service === 'periscolaire_mercredi') {
        sf2 = (10 * 36 * 22 / 3) * 1.08;
      } else if (s.type_service === 'extrascolaire') {
        sf2 = (50 * 13 * 22 / 3) * 1.08;
      } else if (s.type_service === 'ados') {
        sf2 = (30 * 13 * 22 / 3) * 1.08;
      }
    }

    // SF-3 : Logiciel Métier
    const sf3 = hasActivity ? ((isFirst ? 500 : 0) + 15 * jauge) : 0;

    // SF-4 : Assurances
    const sf4 = hasActivity ? (isFirst ? 2000 : 400) : 0;

    // SF-5 : CAC (> 153 k€ subventions)
    const sf5 = (hasActivity && cacEligible) ? (isFirst ? 5500 : 1100) : 0;

    // SF-6 : Petit Équipement ERP
    const baseEquip = jauge >= 40 ? 1500 : jauge >= 20 ? 1000 : (jauge > 0 ? 500 : 0);
    const sf6 = isFirst ? baseEquip : baseEquip * 0.7;

    const sfTotal = round2(sf1 + sf2 + sf3 + sf4 + sf5 + sf6);

    // PV-1 : Encadrement au Taux Réel (+8%)
    let pv1 = 0;
    if (isCreche) {
      pv1 = (heures / 6) * (22 / div) * 1.08;
    } else if (s.type_service === 'periscolaire_mms') {
      pv1 = (heures / 12) * (22 / 3) * 1.08;
    } else if (s.type_service === 'periscolaire_mercredi') {
      pv1 = (heures / 10) * (22 / 3) * 1.08;
    } else if (s.type_service === 'extrascolaire' || s.type_service === 'ados') {
      pv1 = (heures / 10) * ((0.75 * 22 + 0.25 * 10) / 3) * 1.08;
    }

    // PV-2 : Budget Pédagogique
    let pv2 = 0;
    if (isCreche) pv2 = 120 * jauge;
    else if (s.type_service === 'periscolaire_mms' || s.type_service === 'periscolaire_mercredi') pv2 = 0.10 * heures;
    else pv2 = 0.25 * heures;

    // PV-3 : Intervenants Extérieurs
    const pv3 = 25 * jauge;

    // PV-4 : Sorties Autocar (Forfait 600 €/sortie)
    const nbSorties = !hasActivity ? 0 : (isCreche ? 1 : (s.type_service === 'periscolaire_mms' ? 0 : (s.type_service === 'periscolaire_mercredi' ? 1 : 13)));
    const pv4 = 600 * nbSorties;

    // PV-5 : Spécificités territoriales (+)
    const hDiag = parseNum(d.handicap_diag_heures) || 0;
    const hEnc = parseNum(d.handicap_encours_heures) || 0;
    const pv5Handicap = (hDiag + 0.5 * hEnc) * (territorialHandicap.tauxHoraire || 0);
    const jNav = parseNum(d.navette_jours) || 0;
    const pv5Navette = 70 * jNav;
    const pv5LocalPrive = d.type_local === 'prive' ? 0.50 * heures : 0;
    const pv5Total = pv5Handicap + pv5Navette + pv5LocalPrive;

    const pvTotal = round2(pv1 + pv2 + pv3 + pv4 + pv5Total);
    const brut = round2(sfTotal + pvTotal);

    // Régulations (-)
    const siteScolaireFerme = s.type_service === 'periscolaire_mms'
      && Boolean(adminParams.sites_fermes?.[s.client_key]);

    let afterAccess = brut;
    let regAccess = 0;
    if (siteScolaireFerme) {
      regAccess = -brut;
      afterAccess = 0;
    } else if (pajeNonCaf) {
      regAccess = -round2(brut * 0.35);
      afterAccess = round2(brut * 0.65);
    }

    const regTreso = siteScolaireFerme ? 0 : -round2(afterAccess * tauxRefactionTreso);
    const theoriqueFinal = round2(Math.max(0, afterAccess + regTreso));

    resultsByService.push({
      service_id: s.id,
      client_key: s.client_key,
      libelle: s.libelle,
      type_service: s.type_service,
      methode: isCreche
        ? (isPaje ? 'Référentiel 2027 — Micro-crèche PAJE (33 %)' : 'Référentiel 2027 — Crèche PSU (43,5 %)')
        : 'Référentiel 2027 — ALSH / Ados (33 %)',
      isFirst,
      demandee: dem,
      sf_total: sfTotal,
      pv_total: pvTotal,
      brut,
      reg_access: regAccess,
      reg_treso: regTreso,
      theorique_final: theoriqueFinal,
      detail: {
        sf1: round2(sf1),
        sf2: round2(sf2),
        sf3: round2(sf3),
        sf4: round2(sf4),
        sf5: round2(sf5),
        sf6: round2(sf6),
        pv1: round2(pv1),
        pv2: round2(pv2),
        pv3: round2(pv3),
        pv4: round2(pv4),
        pv5_handicap: round2(pv5Handicap),
        pv5_navette: round2(pv5Navette),
        pv5_local_prive: round2(pv5LocalPrive),
        pajeNonCaf,
        siteScolaireFerme,
      },
    });
  }

  const totalDemande = resultsByService.length > 0
    ? round2(resultsByService.reduce((a, r) => a + (r.demandee || 0), 0))
    : round2(Number(dos.subvention_demandee_total) || 0);
  const totalTheorique = round2(resultsByService.reduce((a, r) => a + (r.theorique_final || 0), 0));

  return {
    sub74Total,
    cacEligible,
    joursTreso,
    tauxRefactionTreso,
    totalDemande,
    totalTheorique,
    services: resultsByService,
  };
}
