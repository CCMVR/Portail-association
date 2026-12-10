import { computeBilanSummary, computeChargesSummary, computeRecettesSummary, parseNum } from '../calcul-compta.js';

/**
 * Formule officielle de trésorerie en nombre de jours de charges décaissables :
 * (Disponibilités + VMP) / (Sous-total Charges (1) - Dotations 68) * 365
 */
export function computeJoursTresorerie(bilanRow = {}, chargesRow = {}) {
  const dispo = parseNum(bilanRow.disponibilites) || 0;
  const vmp = parseNum(bilanRow.vmp) || 0;
  const treso = dispo + vmp;
  const cSum = computeChargesSummary(chargesRow, false);
  const c68 = parseNum(chargesRow.c68_dotations) || 0;
  const chargesDecaissables = (cSum.sousTotal1 || 0) - c68;
  if (chargesDecaissables <= 0 || (bilanRow.disponibilites == null && bilanRow.vmp == null)) {
    return null;
  }
  return Math.round(((treso / chargesDecaissables) * 365) * 10) / 10;
}

export function computeRatiosForYear(year, dossierBundle) {
  const chargesRow = (dossierBundle.charges || []).find((c) => !c.service_id && Number(c.annee) === year) || {};
  const recettesRow = (dossierBundle.recettes || []).find((r) => !r.service_id && Number(r.annee) === year) || {};
  // Pour BP 2027, on rapproche avec le dernier bilan clos disponible (2026, sinon 2025) à titre indicatif pour la trésorerie
  const bilans = dossierBundle.bilans || [];
  const bilanRow = (
    year === 2027
      ? (bilans.find((b) => Number(b.annee) === 2026) || bilans.find((b) => Number(b.annee) === 2025))
      : bilans.find((b) => Number(b.annee) === year)
  ) || {};
  const bSum = computeBilanSummary(bilanRow);

  const cSum = computeChargesSummary(chargesRow, false);
  const rSum = computeRecettesSummary(recettesRow, chargesRow.heures_benevolat, false);

  const totalCharges = cSum.sousTotal1;
  const totalProduits = rSum.sousTotal1;
  const resultat = (totalProduits !== null || totalCharges !== null)
    ? Math.round(((totalProduits || 0) - (totalCharges || 0)) * 100) / 100
    : null;

  const dispo = parseNum(bilanRow.disponibilites) || 0;
  const vmp = parseNum(bilanRow.vmp) || 0;
  const tresorerie = (bilanRow.disponibilites != null || bilanRow.vmp != null) ? dispo + vmp : null;
  const joursTresorerie = computeJoursTresorerie(bilanRow, chargesRow);

  const fp = parseNum(bilanRow.fonds_propres_total);
  const passif = bSum.totalPassif;
  const immo = parseNum(bilanRow.actif_immobilise);
  const fd = parseNum(bilanRow.fonds_dedies) || 0;
  const prov = parseNum(bilanRow.provisions) || 0;
  const detLong = parseNum(bilanRow.dettes_plus_1an) || 0;

  const frReserve = (fp !== null && immo !== null) ? fp + fd + prov + detLong - immo : null;
  const frDispo = (fp !== null && immo !== null) ? fp + detLong - immo : null;

  const stock = parseNum(bilanRow.stock) || 0;
  const creances = parseNum(bilanRow.creances_clients) || 0;
  const cca = parseNum(bilanRow.charges_constatees_avance) || 0;
  const detCourt = (parseNum(bilanRow.dettes_moins_1an) || 0)
    + (parseNum(bilanRow.dettes_fournisseurs_fisc_soc) || 0)
    + (parseNum(bilanRow.produits_constates_avance) || 0);
  const bfr = (bSum.totalActif != null) ? (stock + creances + cca - detCourt) : null;

  const indepFin = (fp !== null && passif && passif > 0) ? fp / passif : null;
  const resSurProd = (resultat !== null && totalProduits && totalProduits > 0) ? resultat / totalProduits : null;
  const ccmvr = parseNum(recettesRow.r74_ccmvr) || 0;
  const depCcmvr = (totalProduits && totalProduits > 0) ? ccmvr / totalProduits : null;
  const tot74 = rSum.total74 || 0;
  const cafTotal = (parseNum(recettesRow.r70_73_ps_caf) || 0)
    + (parseNum(recettesRow.r70_73_ctg_caf) || 0)
    + (parseNum(recettesRow.r70_73_autres_caf) || 0);
  const aidesPubliques = tot74 + cafTotal;
  const depSub = (totalProduits && totalProduits > 0) ? aidesPubliques / totalProduits : null;
  const c64 = parseNum(chargesRow.c64_personnel) || 0;
  const poidsMasseSal = (totalCharges && totalCharges > 0) ? c64 / totalCharges : null;

  const autofinancement = (totalProduits && totalProduits > 0)
    ? ((totalProduits - aidesPubliques) / totalProduits)
    : null;

  return {
    annee: year,
    totalCharges,
    totalProduits,
    resultat,
    masseSalariale: parseNum(chargesRow.c64_personnel),
    c68Dotations: parseNum(chargesRow.c68_dotations),
    subvCcmvr: parseNum(recettesRow.r74_ccmvr),
    totalSubventions: parseNum(recettesRow.total_74),
    tresorerie,
    joursTresorerie,
    frReserve,
    frDispo,
    bfr,
    fondsAssociatifs: fp,
    indepFin,
    resSurProd,
    depCcmvr,
    depSub,
    poidsMasseSal,
    autofinancement,
  };
}

export function computeRiskScore(ratio2026) {
  let score = 0;
  let maxScore = 0;
  const add = (val, weight, fn) => {
    if (val === null || val === undefined) return;
    maxScore += weight;
    score += fn(val);
  };
  add(ratio2026.joursTresorerie, 4, (v) => (v < 60 ? 4 : v < 90 ? 2 : v > 250 ? 1 : 0));
  add(ratio2026.indepFin, 4, (v) => (v < 0.2 ? 4 : v < 0.4 ? 2 : 0));
  add(ratio2026.resSurProd, 4, (v) => (v < -0.05 ? 4 : v < 0 ? 2 : 0));
  add(ratio2026.depCcmvr, 4, (v) => (v > 0.6 ? 4 : v > 0.4 ? 2 : 0));
  add(ratio2026.poidsMasseSal, 3, (v) => (v > 0.85 ? 3 : v > 0.75 ? 1 : 0));
  return { score, maxScore };
}
