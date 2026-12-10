import {
  computeBilanSummary,
  computeChargesSummary,
  computeRecettesSummary,
  parseNum,
} from '../calcul-compta.js';
import {
  CHARGES_60_62_LINES,
  CHARGES_CLASSES_GLOBAL,
  DECLARATION_ITEMS,
  SERVICE_TYPES,
  STATUT_LABELS,
} from '../config.js';
import { computeRatiosForYear } from './ratios-officiels.js';
import { simulateDossier2027 } from './simulateur-2027.js';

const FILLS = {
  green: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFDA' } },
  greenHead: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6E0B4' } },
  blueDark: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8EA9DB' } },
  blueLight: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } },
  gray: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } },
  yellow: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } },
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FF8E95A3' } },
  bottom: { style: 'thin', color: { argb: 'FF8E95A3' } },
  left: { style: 'thin', color: { argb: 'FF8E95A3' } },
  right: { style: 'thin', color: { argb: 'FF8E95A3' } },
};

function styleRow(row, fill, bold = false, numCols = []) {
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (fill) cell.fill = fill;
    cell.border = THIN_BORDER;
    cell.font = { name: 'Calibri', size: 10.5, bold };
    if (numCols.includes(colNumber)) {
      cell.numFmt = '#,##0.00 €';
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    } else {
      cell.alignment = { vertical: 'middle', wrapText: true };
    }
  });
}

function triggerDownload(buffer, fileName) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Génère l'export Excel individuel complet d'une association
 * fidèle à l'arborescence du modèle Ouvert + Ratios + Simulation 2027.
 */
export async function exportAssociationExcel(bundle, territorialHandicap) {
  const ExcelJS = window.ExcelJS;
  if (!ExcelJS) throw new Error('Librairie ExcelJS non chargée.');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'CCMVR — Contrôle de Gestion';
  wb.created = new Date();

  const a = bundle.association || {};
  const d = bundle.dossier || {};
  const services = bundle.services || [];
  const sim = simulateDossier2027(bundle, territorialHandicap, '2027');

  // 1. Fiche identité
  const wsId = wb.addWorksheet('Fiche identité');
  wsId.columns = [{ width: 42 }, { width: 32 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 4 }, { width: 28 }, { width: 28 }, { width: 22 }];
  const contacts = d.declaration?.contacts || {};
  const idRows = [
    ['Année de la demande de subvention', 2027],
    ['Nom de l’association', a.nom || ''],
    ['Commune', a.commune || ''],
    ['Mail de contact de l’association', a.email_contact || ''],
    ['Téléphone de contact de l’association', contacts.asso_tel || ''],
    ['Mail de contact de la présidence', contacts.president_email || ''],
    ['Téléphone de contact de la présidence', contacts.president_tel || ''],
    ['Nombre de membres min. CA (statuts)', d.nb_min_ca_statuts ?? ''],
    ['SIREN', a.siren || ''],
    ['SIRET siège', a.siret_siege || ''],
    ['Nombre total d’adhérents', d.nb_adherents ?? ''],
    ['Nom et Prénom du déclarant', d.declarant_nom || ''],
    ['Subvention demandée CCMVR 2027', Number(d.subvention_demandee_total) || 0],
  ];
  idRows.forEach((rVals, idx) => {
    const r = wsId.addRow(rVals);
    r.getCell(1).fill = FILLS.blueLight;
    r.getCell(1).border = THIN_BORDER;
    r.getCell(1).font = { bold: true };
    r.getCell(2).fill = idx === 12 ? FILLS.gray : FILLS.green;
    r.getCell(2).border = THIN_BORDER;
    if (idx === 12) r.getCell(2).numFmt = '#,##0.00 €';
  });
  wsId.addRow([]);
  const hHead = wsId.addRow(['Historique CCMVR', 'BP 2027', '2026', '2025', '2024']);
  styleRow(hHead, FILLS.blueLight, true);
  const hData = wsId.addRow([
    'Subvention fonctionnement CCMVR (hors AJC)',
    Number(d.subvention_demandee_total) || 0,
    d.subv_ccmvr_histo?.['2026'] ?? null,
    d.subv_ccmvr_histo?.['2025'] ?? null,
    d.subv_ccmvr_histo?.['2024'] ?? null,
  ]);
  styleRow(hData, FILLS.green, false, [2, 3, 4, 5]);

  // CA et Bureau sur la droite (colonnes G..I)
  wsId.getCell('G1').value = "Membres du Conseil d'Administration";
  wsId.getCell('G1').fill = FILLS.blueLight;
  wsId.getCell('G1').font = { bold: true };
  (d.membres_ca || []).forEach((m, i) => {
    const cell = wsId.getCell(`G${i + 2}`);
    cell.value = m;
    cell.fill = FILLS.green;
    cell.border = THIN_BORDER;
  });
  wsId.getCell('H1').value = 'Membres du bureau';
  wsId.getCell('I1').value = 'Rôle';
  wsId.getCell('H1').fill = FILLS.blueLight;
  wsId.getCell('I1').fill = FILLS.blueLight;
  wsId.getCell('H1').font = { bold: true };
  wsId.getCell('I1').font = { bold: true };
  (d.membres_bureau || []).forEach((b, i) => {
    const c1 = wsId.getCell(`H${i + 2}`);
    const c2 = wsId.getCell(`I${i + 2}`);
    c1.value = b.nom || '';
    c2.value = b.role || '';
    c1.fill = FILLS.green;
    c2.fill = FILLS.green;
    c1.border = THIN_BORDER;
    c2.border = THIN_BORDER;
  });

  // 2. Services
  const wsSrv = wb.addWorksheet('Services');
  wsSrv.columns = [{ width: 32 }, { width: 42 }, { width: 22 }, { width: 20 }, { width: 16 }];
  styleRow(wsSrv.addRow(['Service', 'Catégorie', 'Subvention demandée 2027', 'Ventilation Charges', '% Clé']), FILLS.blueLight, true);
  services.forEach((s) => {
    const meta = SERVICE_TYPES.find((t) => t.type === s.type_service);
    const r = wsSrv.addRow([
      s.libelle,
      meta ? meta.titre : s.type_service,
      Number(s.subvention_demandee) || 0,
      s.mode_ventilation,
      s.pourcentage_cle != null ? `${s.pourcentage_cle} %` : '',
    ]);
    styleRow(r, FILLS.green, false, [3]);
  });

  // 3. Détails
  const wsDet = wb.addWorksheet('Détails');
  wsDet.columns = [{ width: 38 }, { width: 24 }, { width: 24 }, { width: 45 }];
  styleRow(wsDet.addRow(['Motivation globale 2027', d.motivation_globale || '']), FILLS.blueLight, true);
  wsDet.addRow(['Projet associatif 2026', d.projet_asso_2026 || '']);
  wsDet.addRow(['Projet associatif 2027', d.projet_asso_2027 || '']);
  wsDet.addRow([]);
  services.forEach((s) => {
    styleRow(wsDet.addRow([`SERVICE : ${s.libelle}`, 'Prévisionnel 2027', 'Réalisé 2026', 'Précisions']), FILLS.blueDark, true);
    const d27 = s.details_2027 || {};
    const d26 = s.details_2026 || {};
    const pairs = [
      ['Subvention demandée 2027', Number(s.subvention_demandee) || 0, '—'],
      [s.type_service === 'creche' ? 'Nombre de places en crèche' : "Nombre maximum d'enfants accueillis en même temps", d27.jauge_places ?? '', d26.jauge_places ?? ''],
      ['Enfants / usagers accueillis', d27.enfants_accueillis ?? '', d26.enfants_accueillis ?? ''],
      ['ETP total', d27.etp_total ?? '', d26.etp_total ?? ''],
      ['ETP présence enfants', d27.etp_presence ?? '', d26.etp_presence ?? ''],
      ['ETP administratif', d27.etp_admin ?? '', d26.etp_admin ?? ''],
      ['ETP direction / gestion', d27.etp_direction ?? '', d26.etp_direction ?? ''],
      ['Heures facturées (Crèche)', d27.heures_facturees ?? '', d26.heures_facturees ?? ''],
      ['Heures réalisées (ALSH/Ados)', d27.heures_realisees ?? '', d26.heures_realisees ?? ''],
      ['Heures ouverture annuelles', d27.heures_ouverture ?? '', d26.heures_ouverture ?? ''],
      ['Handicap diag avéré (h)', d27.handicap_diag_heures ?? '', d26.handicap_diag_heures ?? ''],
      ['Handicap en cours (h)', d27.handicap_encours_heures ?? '', d26.handicap_encours_heures ?? ''],
      ["Jours de navettes avec chauffeur obligatoires école-structure dans l'année", d27.navette_jours ?? '', d26.navette_jours ?? ''],
      ['Type de local', d27.type_local || 'public', d26.type_local || 'public'],
    ];
    pairs.forEach((p) => styleRow(wsDet.addRow(p), FILLS.green, false));
    wsDet.addRow([]);
  });

  // 4. Charges (Global + colonnes côte à côte par service pour BP 2027 & CR 2026 + historique 2025/2024 Global)
  const wsChg = wb.addWorksheet('Charges');
  const chgHeaders = ['Compte', 'Libellé', 'Global BP 2027', 'Global CR 2026', 'Global CR 2025', 'Global CR 2024'];
  services.forEach((s) => {
    chgHeaders.push(`${s.libelle} (BP 2027)`, `${s.libelle} (CR 2026)`);
  });
  wsChg.columns = chgHeaders.map((_, i) => ({ width: i === 1 ? 42 : 16 }));
  styleRow(wsChg.addRow(chgHeaders), FILLS.blueLight, true);

  const findChg = (sk, y) => (bundle.charges || []).find((c) => (c.service_id || null) === sk && Number(c.annee) === y) || {};
  const chgNumCols = Array.from({ length: chgHeaders.length - 2 }, (_, i) => i + 3);

  const buildChgRow = (code, label, getter, fill, bold = false) => {
    const vals = [
      code,
      label,
      getter(findChg(null, 2027), false),
      getter(findChg(null, 2026), false),
      getter(findChg(null, 2025), false),
      getter(findChg(null, 2024), false),
    ];
    services.forEach((s) => {
      vals.push(getter(findChg(s.id, 2027), true), getter(findChg(s.id, 2026), true));
    });
    styleRow(wsChg.addRow(vals), fill, bold, chgNumCols);
  };

  buildChgRow('60-62', 'Achats / services extérieurs — TOTAL', (r, isS) => computeChargesSummary(r, isS).total60_62, FILLS.blueDark, true);
  CHARGES_60_62_LINES.forEach((l) => buildChgRow(l.code, l.label, (r) => parseNum(r[l.key]), FILLS.green));
  buildChgRow('—', 'Autres 60-62', (r, isS) => computeChargesSummary(r, isS).autres60_62, FILLS.gray);
  CHARGES_CLASSES_GLOBAL.forEach((c) => buildChgRow(c.code, c.label, (r) => parseNum(r[c.key]), FILLS.blueDark));
  buildChgRow('63,65-68', 'Autres charges affectées (services)', (r, isS) => (isS ? parseNum(r.autres_charges_service) : null), FILLS.blueLight);
  buildChgRow('ST(1)', 'SOUS-TOTAL DES CHARGES (1)', (r, isS) => computeChargesSummary(r, isS).sousTotal1, FILLS.blueDark, true);
  buildChgRow('86', 'Contributions volontaires (20 €/h)', (r, isS) => computeChargesSummary(r, isS).valBen, FILLS.gray);
  buildChgRow('TOT', 'TOTAL GÉNÉRAL CHARGES (1)+(2)', (r, isS) => computeChargesSummary(r, isS).totalGeneral, FILLS.blueDark, true);

  // 5. Recettes
  const wsRec = wb.addWorksheet('Recettes');
  const recHeaders = ['Compte', 'Libellé', 'Global BP 2027', 'Global CR 2026', 'Global CR 2025', 'Global CR 2024'];
  services.forEach((s) => {
    recHeaders.push(`${s.libelle} (BP 2027)`, `${s.libelle} (CR 2026)`);
  });
  wsRec.columns = recHeaders.map((_, i) => ({ width: i === 1 ? 42 : 16 }));
  styleRow(wsRec.addRow(recHeaders), FILLS.blueLight, true);
  const findRec = (sk, y) => (bundle.recettes || []).find((r) => (r.service_id || null) === sk && Number(r.annee) === y) || {};
  const recNumCols = Array.from({ length: recHeaders.length - 2 }, (_, i) => i + 3);
  const buildRecRow = (code, label, getter, fill, bold = false) => {
    const vals = [
      code,
      label,
      getter(findRec(null, 2027), findChg(null, 2027), false),
      getter(findRec(null, 2026), findChg(null, 2026), false),
      getter(findRec(null, 2025), findChg(null, 2025), false),
      getter(findRec(null, 2024), findChg(null, 2024), false),
    ];
    services.forEach((s) => {
      vals.push(
        getter(findRec(s.id, 2027), findChg(s.id, 2027), true),
        getter(findRec(s.id, 2026), findChg(s.id, 2026), true)
      );
    });
    styleRow(wsRec.addRow(vals), fill, bold, recNumCols);
  };
  buildRecRow('70-73', 'Produits des services — TOTAL', (r, c, isS) => computeRecettesSummary(r, c.heures_benevolat, isS).total70_73, FILLS.blueDark, true);
  buildRecRow('70', 'Participation des familles', (r) => parseNum(r.r70_familles), FILLS.green);
  buildRecRow('70/73', 'PS CAF (Prestation de service CAF)', (r) => parseNum(r.r70_73_ps_caf), FILLS.green);
  buildRecRow('70/73', 'Bonus CTG CAF', (r) => parseNum(r.r70_73_ctg_caf), FILLS.green);
  buildRecRow('70/73', 'Autres recettes CAF', (r) => parseNum(r.r70_73_autres_caf), FILLS.green);
  buildRecRow('70/75', 'Cotisations, Adhésions', (r) => parseNum(r.r70_75_cotisations), FILLS.green);
  buildRecRow('—', 'Autres produits 70-73', (r, c, isS) => computeRecettesSummary(r, c.heures_benevolat, isS).autres70_73, FILLS.gray);
  buildRecRow('74', "Subventions d'exploitation — TOTAL", (r, c, isS) => computeRecettesSummary(r, c.heures_benevolat, isS).total74, FILLS.blueDark, true);
  buildRecRow('74', 'Subvention CCMVR', (r) => parseNum(r.r74_ccmvr), FILLS.green);
  buildRecRow('74', 'Subvention AJC', (r) => parseNum(r.r74_ajc), FILLS.green);
  buildRecRow('—', 'Autres subventions 74', (r, c, isS) => computeRecettesSummary(r, c.heures_benevolat, isS).autres74, FILLS.gray);
  buildRecRow('76-79', 'Produits financiers / excep. / reprises / autres', (r, _c, isS) => {
    if (isS) return parseNum(r.autres_recettes_service);
    const vals = [r.r76_financiers, r.r77_exceptionnels, r.r78_reprises, r.r79_transferts, r.r75_autres].map(parseNum);
    return vals.some((v) => v !== null) ? vals.reduce((acc, v) => acc + (v || 0), 0) : null;
  }, FILLS.blueLight);
  buildRecRow('ST(1)', 'SOUS-TOTAL DES RECETTES (1)', (r, c, isS) => computeRecettesSummary(r, c.heures_benevolat, isS).sousTotal1, FILLS.blueDark, true);
  buildRecRow('RES', 'RÉSULTAT (Recettes (1) − Charges (1))', (r, c, isS) => {
    const rs = computeRecettesSummary(r, c.heures_benevolat, isS).sousTotal1;
    const cs = computeChargesSummary(c, isS).sousTotal1;
    return (rs !== null || cs !== null) ? ((rs || 0) - (cs || 0)) : null;
  }, FILLS.yellow, true);

  // 6. Bilan comptable
  const wsBil = wb.addWorksheet('Bilan comptable');
  wsBil.columns = [{ width: 12 }, { width: 40 }, { width: 18 }, { width: 18 }, { width: 18 }];
  styleRow(wsBil.addRow(['Bloc', 'Poste du Bilan', '2026', '2025', '2024']), FILLS.blueLight, true);
  const findBil = (y) => (bundle.bilans || []).find((b) => Number(b.annee) === y) || {};
  const bRows = [
    ['ACTIF', 'Total Actif Immobilisé', 'actif_immobilise', FILLS.blueDark],
    ['ACTIF', 'Total Actif Circulant', 'actif_circulant_total', FILLS.blueDark],
    ['ACTIF', '  dont Disponibilités', 'disponibilites', FILLS.green],
    ['ACTIF', '  dont VMP', 'vmp', FILLS.green],
    ['ACTIF', '  dont Créances clients', 'creances_clients', FILLS.green],
    ['ACTIF', 'TOTAL GÉNÉRAL ACTIF', 'total_actif', FILLS.blueDark],
    ['PASSIF', 'Total Fonds Propres', 'fonds_propres_total', FILLS.yellow],
    ['PASSIF', 'Total Fonds Dédiés', 'fonds_dedies', FILLS.yellow],
    ['PASSIF', 'Total Provisions', 'provisions', FILLS.yellow],
    ['PASSIF', 'Total Dettes', 'dettes_total', FILLS.yellow],
    ['PASSIF', 'TOTAL GÉNÉRAL PASSIF', 'total_passif', FILLS.blueDark],
  ];
  bRows.forEach(([bloc, lbl, key, fill]) => {
    const vals = [bloc, lbl, parseNum(findBil(2026)[key]), parseNum(findBil(2025)[key]), parseNum(findBil(2024)[key])];
    styleRow(wsBil.addRow(vals), fill, lbl.startsWith('TOTAL'), [3, 4, 5]);
  });
  const diffRow = wsBil.addRow([
    'CONTRÔLE',
    'Différence Actif − Passif',
    computeBilanSummary(findBil(2026)).diff,
    computeBilanSummary(findBil(2025)).diff,
    computeBilanSummary(findBil(2024)).diff,
  ]);
  styleRow(diffRow, FILLS.gray, true, [3, 4, 5]);

  // 7. Déclaration
  const wsDec = wb.addWorksheet('Déclaration');
  wsDec.columns = [{ width: 72 }, { width: 14 }];
  styleRow(wsDec.addRow(['Engagement', 'Réponse']), FILLS.blueLight, true);
  DECLARATION_ITEMS.forEach((it) => {
    const txt = it.texte.replace('{MONTANT}', `${d.subvention_demandee_total || 0}`);
    styleRow(wsDec.addRow([txt, d.declaration?.[it.key] || '—']), FILLS.green);
  });
  wsDec.addRow(['Fait le', d.declaration?.fait_le || '']);
  wsDec.addRow(['À', d.declaration?.fait_a || '']);

  // 8. Ratios et contrôle
  const wsRat = wb.addWorksheet('Ratios et contrôle');
  wsRat.columns = [{ width: 42 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }];
  styleRow(wsRat.addRow(['Indicateur financier', 'BP 2027', '2026', '2025', '2024']), FILLS.blueDark, true);
  const rats = [2027, 2026, 2025, 2024].map((y) => computeRatiosForYear(y, bundle));
  const ratDefs = [
    ['Total Charges (1)', 'totalCharges', '#,##0.00 €'],
    ['Total Produits (1)', 'totalProduits', '#,##0.00 €'],
    ['Résultat', 'resultat', '#,##0.00 €'],
    ['Trésorerie (Dispo + VMP)', 'tresorerie', '#,##0.00 €'],
    ['Trésorerie en jours de charges (Formule officielle)', 'joursTresorerie', '0.0 "j"'],
    ['Fonds de roulement disponible', 'frDispo', '#,##0.00 €'],
    ['BFR', 'bfr', '#,##0.00 €'],
    ['Indépendance financière (FP / Passif)', 'indepFin', '0.0%'],
    ['Dépendance CCMVR (CCMVR / Produits)', 'depCcmvr', '0.0%'],
    ['Poids masse salariale (64 / Charges)', 'poidsMasseSal', '0.0%'],
  ];
  ratDefs.forEach(([lbl, key, fmt]) => {
    const row = wsRat.addRow([lbl, ...rats.map((rt) => rt[key])]);
    styleRow(row, lbl.includes('officielle') ? FILLS.yellow : null, lbl.includes('officielle'));
    [2, 3, 4, 5].forEach((cIdx) => { row.getCell(cIdx).numFmt = fmt; });
  });

  // 9. Simulation 2027 (Admin)
  const wsSim = wb.addWorksheet('Simulation 2027');
  wsSim.columns = [{ width: 28 }, { width: 36 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 16 }];
  styleRow(wsSim.addRow(['Service', 'Méthode 2027', 'Demandé', 'Socle Fixe', 'Part Variable', 'Régul. Treso', 'Régul. Access.', 'Théorique Final']), FILLS.blueDark, true);
  sim.services.forEach((sr) => {
    const r = wsSim.addRow([sr.libelle, sr.methode, sr.demandee, sr.sf_total, sr.pv_total, sr.reg_treso, sr.reg_access, sr.theorique_final]);
    styleRow(r, FILLS.green, false, [3, 4, 5, 6, 7, 8]);
  });
  styleRow(wsSim.addRow(['TOTAL', '', sim.totalDemande, '', '', '', '', sim.totalTheorique]), FILLS.yellow, true, [3, 8]);

  const buffer = await wb.xlsx.writeBuffer();
  const safeNom = String(a.nom || a.siren || 'association').replace(/[^a-zA-Z0-9_-]/g, '_');
  triggerDownload(buffer, `CCMVR_Subvention2027_${safeNom}_${a.siren}.xlsx`);
}

/**
 * Export Excel consolidé multi-associations (tableau de synthèse Contrôle de Gestion).
 */
export async function exportConsolidatedExcel(allBundles, territorialHandicap) {
  const ExcelJS = window.ExcelJS;
  if (!ExcelJS) throw new Error('Librairie ExcelJS non chargée.');

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Synthèse Associations 2027');
  ws.columns = [
    { width: 20 }, { width: 34 }, { width: 14 }, { width: 16 }, { width: 14 },
    { width: 16 }, { width: 16 }, { width: 16 }, { width: 14 }, { width: 14 },
  ];
  styleRow(ws.addRow([
    'Commune', 'Association', 'SIREN', 'Statut', 'Parcours',
    'Subv. 2025', 'Demandé 2027', 'Simulé 2027', 'Écart', 'Trésorerie (j)',
  ]), FILLS.blueDark, true);

  const wsSrv = wb.addWorksheet('Détail par Service 2027');
  wsSrv.columns = [
    { width: 30 }, { width: 14 }, { width: 28 }, { width: 36 },
    { width: 16 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 16 },
  ];
  styleRow(wsSrv.addRow([
    'Association', 'SIREN', 'Service', 'Méthode 2027',
    'Demandé', 'Socle Fixe', 'Part Variable', 'Régulations', 'Théorique 2027',
  ]), FILLS.blueDark, true);

  for (const b of allBundles) {
    const a = b.association || {};
    const d = b.dossier || {};
    const sim = simulateDossier2027(b, territorialHandicap, '2027');
    const r = ws.addRow([
      a.commune || '',
      a.nom || '',
      a.siren || '',
      STATUT_LABELS[d.statut] || d.statut,
      d.parcours,
      d.subv_ccmvr_histo?.['2025'] ?? null,
      sim.totalDemande,
      sim.totalTheorique,
      sim.totalTheorique - sim.totalDemande,
      sim.joursTreso,
    ]);
    styleRow(r, null, false, [6, 7, 8, 9]);

    for (const sr of sim.services) {
      const srRow = wsSrv.addRow([
        a.nom || '',
        a.siren || '',
        sr.libelle,
        sr.methode,
        sr.demandee,
        sr.sf_total,
        sr.pv_total,
        (sr.reg_treso || 0) + (sr.reg_access || 0),
        sr.theorique_final,
      ]);
      styleRow(srRow, null, false, [5, 6, 7, 8, 9]);
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  triggerDownload(buffer, `CCMVR_Consolidation_Subventions_2027_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Génère le CSV UTF-8 BOM pour publipostage (liens directs + codes d'accès).
 */
export function exportPublipostageCsv(allBundles, baseUrl) {
  const cleanBase = baseUrl.split('?')[0].split('#')[0];
  const header = ['Nom', 'Commune', 'SIREN', 'Email', 'Statut', 'Code_Acces', 'Lien_Direct', 'Services'];
  const escCsv = (v) => {
    let str = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };

  const lines = [header.join(';')];
  for (const b of allBundles) {
    const a = b.association || {};
    const d = b.dossier || {};
    const link = `${cleanBase}?t=${a.access_token}`;
    const srvs = (b.services || []).map((s) => s.libelle).join(' | ');
    lines.push([
      escCsv(a.nom),
      escCsv(a.commune || ''),
      escCsv(a.siren),
      escCsv(a.email_contact || ''),
      escCsv(STATUT_LABELS[d.statut] || d.statut),
      escCsv(a.code_acces),
      escCsv(link),
      escCsv(srvs),
    ].join(';'));
  }

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `CCMVR_Publipostage_2027_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
