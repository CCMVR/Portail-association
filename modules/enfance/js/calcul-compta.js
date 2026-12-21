import { BENEVOLAT_TAUX_HORAIRE, CHARGES_60_62_LINES } from './config.js';

export function parseNum(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val * 100) / 100 : null;
  const cleaned = String(val)
    .replace(/\u202f|\u00a0|\s/g, '')
    .replace('€', '')
    .replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function fmtEuro(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val) + ' €';
}

export function fmtNum(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return '';
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function fmtInputVal(val) {
  if (val === null || val === undefined || val === '') return '';
  return String(val);
}

export function fmtPctEvolution(curr, prev) {
  if (curr === null || curr === undefined || prev === null || prev === undefined || prev === 0) {
    return '—';
  }
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)} %`;
}

export function getEvolutionClass(curr, prev, polarity = 'neutral') {
  if (curr === null || curr === undefined || prev === null || prev === undefined || prev === 0) {
    return '';
  }
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  if (Math.abs(pct) < 0.05) return '';
  if (polarity === 'charges') {
    return pct > 0 ? 'cell-evo-bad' : 'cell-evo-good';
  }
  if (polarity === 'recettes') {
    return pct > 0 ? 'cell-evo-good' : 'cell-evo-bad';
  }
  return '';
}

export function computeChargesSummary(row = {}, isService = false) {
  let detail60_62 = 0;
  let hasDetail60_62 = false;
  for (const l of CHARGES_60_62_LINES) {
    const v = parseNum(row[l.key]);
    if (v !== null) {
      detail60_62 += v;
      hasDetail60_62 = true;
    }
  }

  let total60_62 = null;
  let autres60_62 = null;
  let sousTotal1 = null;

  if (!isService) {
    const a60 = parseNum(row.autres_60_61_62_saisi);
    const t60 = parseNum(row.total_60_61_62);
    if (a60 !== null) {
      autres60_62 = a60;
      total60_62 = Math.round((detail60_62 + a60) * 100) / 100;
    } else if (t60 !== null) {
      // Compatibilité historique (lignes 2024/2025 ou import avec total saisi)
      autres60_62 = hasDetail60_62 ? Math.max(0, Math.round((t60 - detail60_62) * 100) / 100) : t60;
      total60_62 = Math.round((detail60_62 + autres60_62) * 100) / 100;
    } else if (hasDetail60_62) {
      total60_62 = Math.round(detail60_62 * 100) / 100;
    }
    const c63 = parseNum(row.c63_impots);
    const c64 = parseNum(row.c64_personnel);
    const c65 = parseNum(row.c65_autres_gestion);
    const c66 = parseNum(row.c66_financieres);
    const c67 = parseNum(row.c67_exceptionnelles);
    const c68 = parseNum(row.c68_dotations);
    const vals = [total60_62, c63, c64, c65, c66, c67, c68];
    if (vals.some((v) => v !== null)) {
      sousTotal1 = Math.round(vals.reduce((acc, v) => acc + (v || 0), 0) * 100) / 100;
    }
  } else {
    const a60 = parseNum(row.autres_60_61_62_saisi);
    if (hasDetail60_62 || a60 !== null) {
      total60_62 = Math.round((detail60_62 + (a60 || 0)) * 100) / 100;
    }
    autres60_62 = a60;
    const c64 = parseNum(row.c64_personnel);
    const autresSrv = parseNum(row.autres_charges_service);
    if (total60_62 !== null || c64 !== null || autresSrv !== null) {
      sousTotal1 = Math.round(((total60_62 || 0) + (c64 || 0) + (autresSrv || 0)) * 100) / 100;
    }
  }

  const hBen = parseNum(row.heures_benevolat);
  const valBen = hBen !== null ? Math.round(hBen * BENEVOLAT_TAUX_HORAIRE * 100) / 100 : null;
  const totalGeneral = (sousTotal1 !== null || valBen !== null)
    ? Math.round(((sousTotal1 || 0) + (valBen || 0)) * 100) / 100
    : null;

  return {
    detail60_62: hasDetail60_62 ? Math.round(detail60_62 * 100) / 100 : null,
    total60_62,
    autres60_62,
    sousTotal1,
    valBen,
    totalGeneral,
  };
}

export function computeRecettesSummary(row = {}, heuresBenevolat = null, isService = false) {
  const fam = parseNum(row.r70_familles);
  const ps = parseNum(row.r70_73_ps_caf);
  const ctg = parseNum(row.r70_73_ctg_caf);
  const autresCaf = parseNum(row.r70_73_autres_caf);
  const cotis = parseNum(row.r70_75_cotisations);
  const ccmvr = parseNum(row.r74_ccmvr);
  const ajc = parseNum(row.r74_ajc);

  let total70_73 = null;
  let autres70_73 = null;
  let total74 = null;
  let autres74 = null;
  let sousTotal1 = null;

  if (!isService) {
    const a70 = parseNum(row.autres_70_73_saisi);
    const t70 = parseNum(row.total_70_73);
    const hasDet70 = [fam, ps, ctg, autresCaf, cotis].some((v) => v !== null);
    const det70 = (fam || 0) + (ps || 0) + (ctg || 0) + (autresCaf || 0) + (cotis || 0);
    if (a70 !== null) {
      autres70_73 = a70;
      total70_73 = Math.round((det70 + a70) * 100) / 100;
    } else if (t70 !== null) {
      autres70_73 = hasDet70 ? Math.max(0, Math.round((t70 - det70) * 100) / 100) : t70;
      total70_73 = Math.round((det70 + autres70_73) * 100) / 100;
    } else if (hasDet70) {
      total70_73 = Math.round(det70 * 100) / 100;
    }

    const a74 = parseNum(row.autres_74_saisi);
    const t74 = parseNum(row.total_74);
    const hasDet74 = [ccmvr, ajc].some((v) => v !== null);
    const det74 = (ccmvr || 0) + (ajc || 0);
    if (a74 !== null) {
      autres74 = a74;
      total74 = Math.round((det74 + a74) * 100) / 100;
    } else if (t74 !== null) {
      autres74 = hasDet74 ? Math.max(0, Math.round((t74 - det74) * 100) / 100) : t74;
      total74 = Math.round((det74 + autres74) * 100) / 100;
    } else if (hasDet74) {
      total74 = Math.round(det74 * 100) / 100;
    }

    const r76 = parseNum(row.r76_financiers);
    const r77 = parseNum(row.r77_exceptionnels);
    const r78 = parseNum(row.r78_reprises);
    const r79 = parseNum(row.r79_transferts);
    const r75 = parseNum(row.r75_autres);
    const parts = [total70_73, total74, r76, r77, r78, r79, r75];
    if (parts.some((v) => v !== null)) {
      sousTotal1 = Math.round(parts.reduce((acc, v) => acc + (v || 0), 0) * 100) / 100;
    }
  } else {
    const autresSrv = parseNum(row.autres_recettes_service);
    const det70Parts = [fam, ps, ctg, autresCaf, cotis];
    if (det70Parts.some((v) => v !== null)) {
      total70_73 = Math.round(det70Parts.reduce((acc, v) => acc + (v || 0), 0) * 100) / 100;
    }
    const det74Parts = [ccmvr, ajc];
    if (det74Parts.some((v) => v !== null)) {
      total74 = Math.round(det74Parts.reduce((acc, v) => acc + (v || 0), 0) * 100) / 100;
    }
    const parts = [fam, ps, ctg, autresCaf, cotis, ccmvr, ajc, autresSrv];
    if (parts.some((v) => v !== null)) {
      sousTotal1 = Math.round(parts.reduce((acc, v) => acc + (v || 0), 0) * 100) / 100;
    }
  }

  const hBen = parseNum(heuresBenevolat);
  const valBen = hBen !== null ? Math.round(hBen * BENEVOLAT_TAUX_HORAIRE * 100) / 100 : null;
  const totalGeneral = (sousTotal1 !== null || valBen !== null)
    ? Math.round(((sousTotal1 || 0) + (valBen || 0)) * 100) / 100
    : null;

  return {
    total70_73,
    autres70_73,
    total74,
    autres74,
    sousTotal1,
    valBen,
    totalGeneral,
  };
}

export function computeBilanSummary(row = {}) {
  const actImmo = parseNum(row.actif_immobilise);
  const actCircTot = parseNum(row.actif_circulant_total);
  const detActCirc = (parseNum(row.creances_clients) || 0)
    + (parseNum(row.disponibilites) || 0)
    + (parseNum(row.stock) || 0)
    + (parseNum(row.vmp) || 0)
    + (parseNum(row.charges_constatees_avance) || 0);
  const actCircAutres = actCircTot !== null ? Math.round((actCircTot - detActCirc) * 100) / 100 : null;
  const totalActifSaisi = parseNum(row.total_actif);
  const totalActifCalc = (actImmo !== null || actCircTot !== null)
    ? Math.round(((actImmo || 0) + (actCircTot || 0)) * 100) / 100
    : null;
  const totalActif = totalActifSaisi !== null ? totalActifSaisi : totalActifCalc;

  const fpTot = parseNum(row.fonds_propres_total);
  const detFp = (parseNum(row.fonds_associatifs) || 0)
    + (parseNum(row.reserves) || 0)
    + (parseNum(row.report_a_nouveau) || 0)
    + (parseNum(row.resultat_exercice) || 0)
    + (parseNum(row.subventions_investissement) || 0);
  const fpAutres = fpTot !== null ? Math.round((fpTot - detFp) * 100) / 100 : null;

  const fd = parseNum(row.fonds_dedies);
  const prov = parseNum(row.provisions);
  const detTot = parseNum(row.dettes_total);
  const detDet = (parseNum(row.dettes_plus_1an) || 0)
    + (parseNum(row.dettes_moins_1an) || 0)
    + (parseNum(row.dettes_fournisseurs_fisc_soc) || 0)
    + (parseNum(row.produits_constates_avance) || 0);
  const detAutres = detTot !== null ? Math.round((detTot - detDet) * 100) / 100 : null;

  const totalPassifSaisi = parseNum(row.total_passif);
  const totalPassifCalc = [fpTot, fd, prov, detTot].some((v) => v !== null)
    ? Math.round(((fpTot || 0) + (fd || 0) + (prov || 0) + (detTot || 0)) * 100) / 100
    : null;
  const totalPassif = totalPassifSaisi !== null ? totalPassifSaisi : totalPassifCalc;

  const diff = (totalActif !== null && totalPassif !== null)
    ? Math.round((totalActif - totalPassif) * 100) / 100
    : null;
  const conforme = diff !== null && totalActif > 0 && Math.abs(diff) <= 10;

  return {
    actCircAutres,
    fpAutres,
    detAutres,
    totalActif,
    totalPassif,
    diff,
    conforme,
  };
}

export function applyChargesPercentKey(globalRow = {}, pct) {
  const ratio = (Number(pct) || 0) / 100;
  const round2 = (v) => (v !== null && v !== undefined ? Math.round(v * ratio * 100) / 100 : null);
  const gSum = computeChargesSummary(globalRow, false);

  const out = {};
  for (const l of CHARGES_60_62_LINES) {
    out[l.key] = round2(parseNum(globalRow[l.key]));
  }
  out.autres_60_61_62_saisi = gSum.autres60_62 !== null ? round2(gSum.autres60_62) : null;
  out.c64_personnel = round2(parseNum(globalRow.c64_personnel));

  const otherClasses = [
    parseNum(globalRow.c63_impots),
    parseNum(globalRow.c65_autres_gestion),
    parseNum(globalRow.c66_financieres),
    parseNum(globalRow.c67_exceptionnelles),
    parseNum(globalRow.c68_dotations),
  ];
  if (otherClasses.some((v) => v !== null)) {
    const sumOther = otherClasses.reduce((a, b) => a + (b || 0), 0);
    out.autres_charges_service = round2(sumOther);
  } else {
    out.autres_charges_service = null;
  }
  out.heures_benevolat = round2(parseNum(globalRow.heures_benevolat));
  return out;
}

export function applyRecettesPercentKey(globalRow = {}, pct) {
  const ratio = (Number(pct) || 0) / 100;
  const round2 = (v) => (v !== null && v !== undefined ? Math.round(v * ratio * 100) / 100 : null);
  const gSum = computeRecettesSummary(globalRow, null, false);

  const out = {
    r70_familles: round2(parseNum(globalRow.r70_familles)),
    r70_73_ps_caf: round2(parseNum(globalRow.r70_73_ps_caf)),
    r70_73_ctg_caf: round2(parseNum(globalRow.r70_73_ctg_caf)),
    r70_73_autres_caf: round2(parseNum(globalRow.r70_73_autres_caf)),
    r74_ccmvr: round2(parseNum(globalRow.r74_ccmvr)),
    r74_ajc: round2(parseNum(globalRow.r74_ajc)),
  };

  const directSum = (parseNum(globalRow.r70_familles) || 0)
    + (parseNum(globalRow.r70_73_ps_caf) || 0)
    + (parseNum(globalRow.r70_73_ctg_caf) || 0)
    + (parseNum(globalRow.r70_73_autres_caf) || 0)
    + (parseNum(globalRow.r74_ccmvr) || 0)
    + (parseNum(globalRow.r74_ajc) || 0);

  if (gSum.sousTotal1 !== null) {
    const rem = Math.round((gSum.sousTotal1 - directSum) * 100) / 100;
    out.autres_recettes_service = rem !== 0 ? round2(rem) : null;
  } else {
    out.autres_recettes_service = null;
  }
  return out;
}
