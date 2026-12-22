import { computeSportScore } from '../calcul-sport.js';
import { DEFAULT_SPORT_BAREME, DEFAULT_VALEUR_POINT, SPORT_DOC_TYPES, STATUT_LABELS } from '../config.js';
import {
  applyPropositionToPortail,
  getSportDocumentSignedUrl,
  listAdminSportDossiers,
  listPortailDossierJustificatifs,
  listSportDocuments,
  saveCampagneConfig,
  setStatutStaff,
  tryOpenLocalDesktopDocument,
} from '../supabase-client.js';
import { closeModal, esc, fmtEuro, fmtNum, openModal, showToast } from '../ui-helpers.js';

let adminConfig = null;
let adminDossiers = [];
let simMode = 'point'; // 'point' | 'enveloppe'

export async function renderSportAdmin(container, isElu = false, focusSiren = null) {
  container.innerHTML = `<div class="card"><div class="muted">Chargement de la campagne Sport 2027…</div></div>`;
  try {
    const res = await listAdminSportDossiers(isElu);
    adminConfig = res.config || { annee: 2027, valeur_point: DEFAULT_VALEUR_POINT, enveloppe_cible: 60000, bareme_json: { ...DEFAULT_SPORT_BAREME } };
    adminConfig.bareme_json = { ...DEFAULT_SPORT_BAREME, ...(adminConfig.bareme_json || {}) };
    adminDossiers = res.dossiers || [];
    drawDashboard(container, isElu, focusSiren);
  } catch (err) {
    container.innerHTML = `<div class="banner banner-danger">Erreur chargement campagne Sport 2027 : ${esc(err.message)}</div>`;
  }
}

function computeAllSimulations() {
  const b = adminConfig.bareme_json;
  const rawBase = adminDossiers.map((d) => {
    const has2027Input = d.statut !== 'non_commence';
    const baseGrille = has2027Input ? (d.grille_json || {}) : (d.historique_2026_json?.grille_json || {});
    const baseCalc = computeSportScore(baseGrille, { valeur_point: 1, bareme_json: { ...b, convertir_aides_en_points: false } });
    return {
      dossier: d,
      has2027Input,
      baseGrille,
      rawBasePoints: baseCalc.totalPoints,
      rawAides: baseCalc.totalAidesDirectes,
    };
  });

  const sumBasePoints = rawBase.reduce((s, r) => s + r.rawBasePoints, 0);
  const sumRawAides = rawBase.reduce((s, r) => s + r.rawAides, 0);

  let valPoint = Number(adminConfig.valeur_point) || DEFAULT_VALEUR_POINT;
  if (simMode === 'enveloppe' && sumBasePoints > 0) {
    const restePoints = Math.max(0, (Number(adminConfig.enveloppe_cible) || 0) - sumRawAides);
    valPoint = Math.round((restePoints / sumBasePoints) * 10000) / 10000;
    adminConfig.valeur_point = valPoint;
  }

  const rows = rawBase.map((r) => {
    const calc = computeSportScore(r.baseGrille, { valeur_point: valPoint, bareme_json: b });
    return {
      dossier: r.dossier,
      has2027Input: r.has2027Input,
      baseGrille: r.baseGrille,
      totalPoints: calc.totalPoints,
      totalAidesDirectes: calc.totalAidesDirectes,
      volets: calc.volets,
      montantsVolets: calc.montantsVolets,
      montantSimule: calc.montantTotal,
    };
  });

  const sumPoints = Math.round(rows.reduce((s, r) => s + r.totalPoints, 0) * 100) / 100;
  const sumAides = Math.round(rows.reduce((s, r) => s + r.totalAidesDirectes, 0) * 100) / 100;
  const totalSimule = Math.round(rows.reduce((s, r) => s + r.montantSimule, 0) * 100) / 100;
  return { rows, valPoint, sumPoints, sumAides, totalSimule };
}

function buildRowsHtml(sim, isElu, focusSiren = null) {
  if (sim.rows.length === 0) {
    return `<tr><td colspan="8" class="muted text-center">Aucun dossier Sport 2027 enregistré.</td></tr>`;
  }
  const cleanFocus = focusSiren ? String(focusSiren).replace(/\D/g, '').slice(0, 9) : '';
  return sim.rows.map((r) => {
    const d = r.dossier;
    const pts26 = Number(d.historique_2026_json?.total_points || 0);
    const badgeCls = `badge-${d.statut || 'non_commence'}`;
    const isFocused = cleanFocus && String(d.siren || '').replace(/\D/g, '').slice(0, 9) === cleanFocus;
    return `
      <tr style="${isFocused ? 'background:#FFF7ED;' : ''}">
        <td>
          <strong>${esc(d.nom_club)}</strong>
          ${d.siren ? `<div class="muted">SIREN ${esc(d.siren)}</div>` : ''}
          ${!r.has2027Input && pts26 > 0 ? '<div class="muted" style="color:#B45309;">Basé sur historique 2026</div>' : ''}
        </td>
        <td><span class="badge ${badgeCls}">${esc(STATUT_LABELS[d.statut] || d.statut)}</span></td>
        <td class="text-right">${pts26 > 0 ? fmtNum(pts26) + ' pts' : '—'}</td>
        <td class="text-right"><strong>${fmtNum(r.totalPoints)} pts</strong></td>
        <td class="text-right">${fmtEuro(r.totalAidesDirectes)}</td>
        <td class="text-right"><strong style="color:#1D4ED8;">${fmtEuro(r.montantSimule)}</strong></td>
        <td class="text-right"><strong>${d.montant_propose !== null && d.montant_propose !== undefined ? fmtEuro(d.montant_propose) : '—'}</strong></td>
        <td>
          <div class="flex-gap">
            <button type="button" class="btn btn-outline btn-sm btn-view-club" data-id="${esc(d.id)}">Détail</button>
            ${isElu ? '' : `
              <button type="button" class="btn btn-primary btn-sm btn-apply-prop" data-id="${esc(d.id)}" data-sim="${r.montantSimule}" title="Reporter ce montant vers le dossier Portail / Commission">Reporter</button>
            `}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openReporterModal(d, defaultSim, container, isElu) {
  openModal({
    title: `Reporter vers Commission / Portail — ${d.nom_club}`,
    htmlContent: `
      <div class="form-group">
        <label>Montant proposé pour le vote (€) *</label>
        <input type="number" step="0.01" min="0" class="form-control num" id="mdl-prop-montant" value="${esc(defaultSim)}">
      </div>
      <div class="form-group">
        <label>Note interne Pôle Sport (invisible au club)</label>
        <textarea class="form-control" id="mdl-prop-notes" rows="3" placeholder="Observations d'instruction ou arbitrages...">${esc(d.notes_internes || '')}</textarea>
      </div>
      <div class="flex-between mt-2">
        <button type="button" class="btn btn-outline" id="mdl-prop-cancel">Annuler</button>
        <button type="button" class="btn btn-primary" id="mdl-prop-confirm">💾 Reporter ce montant</button>
      </div>
    `,
  });
  document.getElementById('mdl-prop-cancel').onclick = closeModal;
  document.getElementById('mdl-prop-confirm').onclick = async () => {
    const val = document.getElementById('mdl-prop-montant')?.value ?? '';
    const notes = document.getElementById('mdl-prop-notes')?.value ?? '';
    const numVal = Number(String(val).replace(',', '.'));
    if (!Number.isFinite(numVal) || numVal < 0) {
      showToast('Montant invalide.', 'warn');
      return;
    }
    const btn = document.getElementById('mdl-prop-confirm');
    if (btn) btn.disabled = true;
    try {
      const res = await applyPropositionToPortail(d.id, numVal, notes.trim() || null);
      closeModal();
      showToast(`Proposition (${fmtEuro(numVal)}) reportée vers le Portail !`, 'ok');
      if (window.parent && window.parent !== window && window.location.origin !== 'null') {
        window.parent.postMessage({
          type: 'CCMVR_SPORT_PROPOSITION_APPLIED',
          montant_propose: numVal,
          portail_dossier_id: res?.portail_dossier_id || null,
        }, window.location.origin);
      }
      renderSportAdmin(container, isElu);
    } catch (err) {
      showToast(err.message, 'err');
      if (btn) btn.disabled = false;
    }
  };
}

function openIncompletModal(d, container, isElu) {
  openModal({
    title: `Demander un complément — ${d.nom_club}`,
    htmlContent: `
      <div class="form-group">
        <label>Motif de la demande de complément (visible par le club) *</label>
        <textarea class="form-control" id="mdl-incomplet-motif" rows="4" placeholder="Ex: Merci de joindre le PV de la dernière AG et le justificatif fédéral des licences...">${esc(d.motif_incomplet || '')}</textarea>
      </div>
      <div class="flex-between mt-2">
        <button type="button" class="btn btn-outline" id="mdl-inc-cancel">Annuler</button>
        <button type="button" class="btn btn-orange" id="mdl-inc-confirm">Enregistrer comme Incomplet</button>
      </div>
    `,
  });
  document.getElementById('mdl-inc-cancel').onclick = closeModal;
  document.getElementById('mdl-inc-confirm').onclick = async () => {
    const motif = (document.getElementById('mdl-incomplet-motif')?.value || '').trim();
    if (!motif) {
      showToast('Veuillez préciser un motif pour le club.', 'warn');
      return;
    }
    const btn = document.getElementById('mdl-inc-confirm');
    if (btn) btn.disabled = true;
    try {
      await setStatutStaff(d.id, 'incomplet', motif);
      closeModal();
      showToast('Dossier marqué comme incomplet.', 'info');
      renderSportAdmin(container, isElu);
    } catch (err) {
      showToast(err.message, 'err');
      if (btn) btn.disabled = false;
    }
  };
}

async function openClubDetailModal(row, container, isElu) {
  const d = row.dossier;
  const idJ = d.identite_json || {};
  const bJ = d.budget_json || {};
  const gJ = row.baseGrille || {};
  const v1 = gJ.volet1 || {};
  const v2 = gJ.volet2 || {};
  const v3 = gJ.volet3 || {};

  openModal({
    title: `${d.nom_club} — Détail Commission Sport 2027`,
    htmlContent: `<div class="muted">Chargement du dossier et des pièces justificatives…</div>`,
  });

  let docs = [];
  let portailJustifs = [];
  let docsErr = null;
  try {
    const [spDocs, pDocs] = await Promise.all([
      listSportDocuments(d.id),
      d.portail_dossier_id ? listPortailDossierJustificatifs(d.portail_dossier_id) : Promise.resolve([]),
    ]);
    docs = spDocs;
    portailJustifs = pDocs;
  } catch (err) {
    docsErr = err.message;
  }

  const docLabels = Object.fromEntries(SPORT_DOC_TYPES.map((t) => [t.id, t.label]));
  const allDocsRows = [
    ...docs.map((doc) => ({
      label: docLabels[doc.doc_type] || doc.doc_type,
      file_name: doc.file_name,
      storage_path: doc.storage_path,
    })),
    ...portailJustifs.map((j) => ({
      label: j.volet_id === 'complement_instruction' ? 'Pièce complémentaire (Incomplet)' : (j.volet_id || 'Justificatif Portail'),
      file_name: j.nom_fichier,
      storage_path: j.storage_path,
    })),
  ];
  const docsHtml = docsErr
    ? `<div class="banner banner-danger">Impossible de charger les pièces : ${esc(docsErr)}</div>`
    : allDocsRows.length === 0
      ? `<div class="muted">Aucune pièce justificative déposée.</div>`
      : `<div class="sp-table-wrap"><table class="sp-table"><thead><tr><th>Pièce</th><th>Fichier</th><th style="width:110px;">Action</th></tr></thead><tbody>
          ${allDocsRows.map((doc) => `
            <tr>
              <td>${esc(doc.label)}</td>
              <td>📎 ${esc(doc.file_name)}</td>
              <td><button type="button" class="btn btn-outline btn-sm mdl-view-sport-doc" data-path="${esc(doc.storage_path)}">👁️ Ouvrir</button></td>
            </tr>
          `).join('')}
        </tbody></table></div>`;

  openModal({
    title: `${d.nom_club} — Détail Commission Sport 2027`,
    htmlContent: `
      <div class="grid-3 mb-1">
        <div class="card" style="margin-bottom:0;"><strong>Statut :</strong> <span class="badge badge-${esc(d.statut || 'non_commence')}">${esc(STATUT_LABELS[d.statut] || d.statut)}</span></div>
        <div class="card" style="margin-bottom:0;"><strong>SIREN :</strong> ${esc(d.siren || '—')}</div>
        <div class="card" style="margin-bottom:0;"><strong>Commune :</strong> ${esc(idJ.ville || '—')}</div>
      </div>

      ${d.motif_incomplet ? `<div class="banner banner-warn"><strong>Motif incomplet :</strong> ${esc(d.motif_incomplet)}</div>` : ''}

      <div class="grid-3 mb-1">
        <div class="card" style="margin-bottom:0;"><strong>Total Points :</strong> ${fmtNum(row.totalPoints)} pts</div>
        <div class="card" style="margin-bottom:0;"><strong>Aides directes :</strong> ${fmtEuro(row.totalAidesDirectes)}</div>
        <div class="card" style="margin-bottom:0;"><strong>Simulé 2027 :</strong> <strong style="color:#1D4ED8;">${fmtEuro(row.montantSimule)}</strong></div>
      </div>

      <h4 class="mt-1 mb-1">Détail de la Grille 7 Volets</h4>
      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead><tr><th>Volet</th><th>Éléments déclarés</th><th class="text-right">Points</th><th class="text-right">Montant (€)</th></tr></thead>
          <tbody>
            <tr>
              <td>1. Licences</td>
              <td class="muted">
                Séniors 26-59: ${fmtNum(v1.seniors_26_59 || 0)} • 60+: ${fmtNum(v1.seniors_60_plus || 0)} • Adultes 18-25: ${fmtNum(v1.adultes_18_25 || 0)} • Jeunes 7-17: ${fmtNum(v1.jeunes_7_17 || 0)} • Enfants ≤6: ${fmtNum(v1.enfants_6_moins || 0)} • Adapté: ${fmtNum(v1.sport_adapte || 0)} • Hors comp.: ${fmtNum(v1.hors_competition || 0)}
              </td>
              <td class="text-right">${fmtNum(row.volets.v1)}</td>
              <td class="text-right">${fmtEuro(row.montantsVolets?.v1 || 0)}</td>
            </tr>
            <tr>
              <td>2. Formation &amp; Encadrement</td>
              <td class="muted">Initiateurs: ${(v2.initiateurs_2a || []).length} • Fédéraux: ${(v2.federaux_2b || []).length} • BE non sal.: ${(v2.be_non_sal_2c || []).length} • Alt.: ${(v2.be_alternance_2d || []).length} • BE sal.: ${(v2.be_salaries_2e || []).length} • Form.: ${(v2.formations_2f || []).length}</td>
              <td class="text-right">${fmtNum(row.volets.v2)}</td>
              <td class="text-right">${fmtEuro(row.montantsVolets?.v2 || 0)}</td>
            </tr>
            <tr>
              <td>3. Initiatives / Actions locales</td>
              <td class="muted">Nouvelles activités: ${(v3.nouvelles_activites_3a || []).length} • Matériel handicap: ${(v3.materiel_handicap_3b || []).length}</td>
              <td class="text-right">${fmtNum(row.volets.v3)}</td>
              <td class="text-right">${fmtEuro(row.montantsVolets?.v3 || 0)}</td>
            </tr>
            <tr><td>4. Labels &amp; Sélections</td><td class="muted">—</td><td class="text-right">${fmtNum(row.volets.v4)}</td><td class="text-right">${fmtEuro(row.montantsVolets?.v4 || 0)}</td></tr>
            <tr><td>5. Participation citoyenne</td><td class="muted">—</td><td class="text-right">${fmtNum(row.volets.v5)}</td><td class="text-right">${fmtEuro(row.montantsVolets?.v5 || 0)}</td></tr>
            <tr><td>6. Manifestations &amp; Stages</td><td class="muted">—</td><td class="text-right">${fmtNum(row.volets.v6)}</td><td class="text-right">${fmtEuro(row.montantsVolets?.v6 || 0)}</td></tr>
            <tr><td>7. Mixité sociale</td><td class="muted">—</td><td class="text-right">${fmtNum(row.volets.v7)}</td><td class="text-right">${fmtEuro(row.montantsVolets?.v7 || 0)}</td></tr>
          </tbody>
        </table>
      </div>

      <h4 class="mt-2 mb-1">Projet associatif &amp; Synthèse budgétaire</h4>
      <div class="card" style="background:#F8FAFC;margin-bottom:8px;">
        <p style="margin-bottom:8px;">${esc(bJ.projet_club || 'Aucun projet rédigé.')}</p>
        <div class="grid-3">
          <div><strong>Charges 2026 :</strong> ${bJ.charges_2026 !== undefined && bJ.charges_2026 !== '' ? fmtEuro(bJ.charges_2026) : '—'}</div>
          <div><strong>Produits 2026 :</strong> ${bJ.recettes_2026 !== undefined && bJ.recettes_2026 !== '' ? fmtEuro(bJ.recettes_2026) : '—'}</div>
          <div><strong>Budget prév. 2027 :</strong> ${bJ.budget_prev_2027 !== undefined && bJ.budget_prev_2027 !== '' ? fmtEuro(bJ.budget_prev_2027) : '—'}</div>
          <div><strong>Demandé CCMVR :</strong> ${bJ.montant_demande !== undefined && bJ.montant_demande !== '' ? fmtEuro(bJ.montant_demande) : '—'}</div>
          <div><strong>Autres subv. pub. :</strong> ${bJ.autres_subv_publiques !== undefined && bJ.autres_subv_publiques !== '' ? fmtEuro(bJ.autres_subv_publiques) : '—'}</div>
          <div><strong>Trésorerie :</strong> ${bJ.tresorerie !== undefined && bJ.tresorerie !== '' ? fmtEuro(bJ.tresorerie) : '—'}</div>
        </div>
      </div>

      <h4 class="mt-2 mb-1">Pièces justificatives (${allDocsRows.length})</h4>
      ${docsHtml}

      ${!isElu ? `
        <div class="flex-between mt-2">
          <button type="button" class="btn btn-outline btn-sm" id="mdl-mark-incomplet">Marquer Incomplet</button>
          <div class="flex-gap">
            <button type="button" class="btn btn-primary btn-sm" id="mdl-open-reporter">Reporter vers Portail</button>
            <button type="button" class="btn btn-green btn-sm" id="mdl-mark-valide">Valider le dossier Sport</button>
          </div>
        </div>
      ` : ''}
    `,
  });

  document.querySelectorAll('.mdl-view-sport-doc').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const local = await tryOpenLocalDesktopDocument(btn.dataset.path);
        if (local?.handled) {
          showToast('📂 Document ouvert depuis le dossier local synchronisé.', 'ok');
          return;
        }
        const url = await getSportDocumentSignedUrl(btn.dataset.path);
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  });

  if (!isElu) {
    document.getElementById('mdl-mark-incomplet').onclick = () => openIncompletModal(d, container, isElu);
    document.getElementById('mdl-open-reporter').onclick = () => openReporterModal(d, row.montantSimule, container, isElu);
    document.getElementById('mdl-mark-valide').onclick = async () => {
      try {
        await setStatutStaff(d.id, 'valide', null);
        closeModal();
        showToast('Dossier Sport validé.', 'ok');
        renderSportAdmin(container, isElu);
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  }
}

function bindTableRowActions(container, sim, isElu) {
  if (!isElu) {
    container.querySelectorAll('.btn-apply-prop').forEach((btn) => {
      btn.onclick = () => {
        const d = adminDossiers.find((x) => x.id === btn.dataset.id);
        if (!d) return;
        openReporterModal(d, btn.dataset.sim, container, isElu);
      };
    });
  }

  container.querySelectorAll('.btn-view-club').forEach((btn) => {
    btn.onclick = () => {
      const row = sim.rows.find((x) => x.dossier.id === btn.dataset.id);
      if (row) openClubDetailModal(row, container, isElu);
    };
  });
}

function refreshSimulatorView(container, isElu, focusSiren = null) {
  const sim = computeAllSimulations();
  const kpiPts = document.getElementById('sim-kpi-points');
  const kpiAides = document.getElementById('sim-kpi-aides');
  const kpiEnv = document.getElementById('sim-kpi-enveloppe');
  if (kpiPts) kpiPts.textContent = `Total Points : ${fmtNum(sim.sumPoints)} pts`;
  if (kpiAides) kpiAides.textContent = `Aides directes : ${fmtEuro(sim.sumAides)}`;
  if (kpiEnv) kpiEnv.textContent = `Enveloppe simulée : ${fmtEuro(sim.totalSimule)}`;

  const valInp = document.getElementById('sim-val-point');
  const envInp = document.getElementById('sim-enveloppe');
  if (valInp && !isElu) {
    valInp.disabled = simMode === 'enveloppe';
    if (simMode === 'enveloppe') valInp.value = sim.valPoint;
  }
  if (envInp && !isElu) {
    envInp.disabled = simMode === 'point';
  }

  const tbody = document.getElementById('sport-admin-tbody');
  if (tbody) {
    tbody.innerHTML = buildRowsHtml(sim, isElu, focusSiren);
    bindTableRowActions(container, sim, isElu);
  }
  return sim;
}

function drawDashboard(container, isElu, focusSiren = null) {
  const sim = computeAllSimulations();
  const b = adminConfig.bareme_json;
  const dis = isElu ? 'disabled' : '';

  container.innerHTML = `
    <div class="card">
      <div class="flex-between">
        <div>
          <h2 style="margin-bottom:4px;">🏅 Campagne Sport 2027 — Simulateur &amp; Commission</h2>
          <p class="muted" style="margin:0;">
            ${isElu ? 'Consultation Commission & Conseil (100 % lecture seule).' : 'Pilotage Service Sport & Contrôle de Gestion : simulateur de valeur du point, options Nouveau mandat et report vers Commission / Conseil.'}
          </p>
        </div>
        <div class="flex-gap">
          <button type="button" class="btn btn-outline btn-sm" id="btn-export-sport-xlsx">📊 Export Excel Commission</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-refresh-sport-admin">🔄 Actualiser</button>
        </div>
      </div>
    </div>

    <!-- SIMULATEUR & PARAMÈTRES -->
    <div class="card">
      <div class="flex-between mb-1">
        <h3 style="margin:0;">Simulateur d'enveloppe &amp; Options Nouveau mandat</h3>
        <div class="flex-gap">
          <span class="badge badge-soumis" id="sim-kpi-points">Total Points : ${fmtNum(sim.sumPoints)} pts</span>
          <span class="badge badge-brouillon" id="sim-kpi-aides">Aides directes : ${fmtEuro(sim.sumAides)}</span>
          <span class="badge badge-valide" id="sim-kpi-enveloppe">Enveloppe simulée : ${fmtEuro(sim.totalSimule)}</span>
        </div>
      </div>

      <div class="grid-3 mt-1">
        <div class="form-group">
          <label>Mode de calcul</label>
          <select class="form-control" id="sim-mode-sel" ${dis}>
            <option value="point" ${simMode === 'point' ? 'selected' : ''}>Fixer la valeur du point (€/pt)</option>
            <option value="enveloppe" ${simMode === 'enveloppe' ? 'selected' : ''}>Plafonner à une enveloppe cible (€)</option>
          </select>
        </div>
        <div class="form-group">
          <label>Valeur du point (€ / pt)</label>
          <input type="number" step="0.01" min="0" class="form-control num" id="sim-val-point" value="${esc(sim.valPoint)}" ${simMode === 'enveloppe' || isElu ? 'disabled' : ''}>
        </div>
        <div class="form-group">
          <label>Enveloppe cible (€)</label>
          <input type="number" step="100" min="0" class="form-control num" id="sim-enveloppe" value="${esc(adminConfig.enveloppe_cible || 60000)}" ${simMode === 'point' || isElu ? 'disabled' : ''}>
        </div>
      </div>

      <div class="card" style="background:#FFF7ED;border-color:#FED7AA;padding:10px 14px;margin-top:8px;">
        <div class="flex-between">
          <strong style="font-size:12.5px;color:#9A3412;">Options « Nouveau mandat » (simulation instantanée sans modifier les saisies des clubs)</strong>
          ${isElu ? '' : '<button type="button" class="btn btn-orange btn-sm" id="btn-save-sport-cfg">💾 Enregistrer la config 2027</button>'}
        </div>
        <div class="grid-2 mt-1">
          <label class="flex-gap">
            <input type="checkbox" id="opt-seniors-60" ${b.activer_seniors_60_plus ? 'checked' : ''} ${dis}>
            Activer catégorie Séniors 60+ (${b.pts_seniors_60_plus || 4} pts)
          </label>
          <label class="flex-gap">
            <input type="checkbox" id="opt-convert-aides" ${b.convertir_aides_en_points !== false ? 'checked' : ''} ${dis}>
            Convertir les aides directes (2a, 2e, 3b) en points
          </label>
          <div class="form-group" style="margin-bottom:0;">
            <label>Plafond interv. écoles (vide = illimité)</label>
            <input type="number" min="0" class="form-control num" id="opt-cap-ecole" value="${esc(b.plafond_interventions_ecole ?? '')}" ${dis}>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label>Plafond interv. centres de loisirs</label>
            <input type="number" min="0" class="form-control num" id="opt-cap-alsh" value="${esc(b.plafond_interventions_alsh ?? '')}" ${dis}>
          </div>
        </div>
      </div>
    </div>

    <!-- TABLEAU COMPARATIF CLUBS -->
    <div class="card">
      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead>
            <tr>
              <th>Club sportif</th>
              <th>Statut 2027</th>
              <th class="text-right">Points 2026</th>
              <th class="text-right">Points simulés</th>
              <th class="text-right">Aides directes</th>
              <th class="text-right">Simulation 2027</th>
              <th class="text-right">Proposé Portail</th>
              <th style="width:220px;">Actions</th>
            </tr>
          </thead>
          <tbody id="sport-admin-tbody">
            ${buildRowsHtml(sim, isElu, focusSiren)}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-refresh-sport-admin').onclick = () => renderSportAdmin(container, isElu);
  document.getElementById('btn-export-sport-xlsx').onclick = () => exportCommissionExcel(computeAllSimulations());
  bindTableRowActions(container, sim, isElu);

  if (!isElu) {
    document.getElementById('sim-mode-sel').onchange = (e) => { simMode = e.target.value; refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('sim-val-point').oninput = (e) => { adminConfig.valeur_point = Number(e.target.value) || 0; refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('sim-enveloppe').oninput = (e) => { adminConfig.enveloppe_cible = Number(e.target.value) || 0; refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('opt-seniors-60').onchange = (e) => { b.activer_seniors_60_plus = e.target.checked; refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('opt-convert-aides').onchange = (e) => { b.convertir_aides_en_points = e.target.checked; refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('opt-cap-ecole').oninput = (e) => { b.plafond_interventions_ecole = e.target.value === '' ? null : Number(e.target.value); refreshSimulatorView(container, isElu, focusSiren); };
    document.getElementById('opt-cap-alsh').oninput = (e) => { b.plafond_interventions_alsh = e.target.value === '' ? null : Number(e.target.value); refreshSimulatorView(container, isElu, focusSiren); };

    document.getElementById('btn-save-sport-cfg').onclick = async () => {
      try {
        await saveCampagneConfig(2027, adminConfig.valeur_point, adminConfig.enveloppe_cible, adminConfig.bareme_json);
        showToast('Paramètres de la campagne Sport 2027 enregistrés.', 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  }

  if (focusSiren) {
    const cleanFocus = String(focusSiren).replace(/\D/g, '').slice(0, 9);
    const targetRow = sim.rows.find((r) => String(r.dossier.siren || '').replace(/\D/g, '').slice(0, 9) === cleanFocus);
    if (targetRow) {
      openClubDetailModal(targetRow, container, isElu);
    }
  }
}

async function exportCommissionExcel(sim) {
  if (!window.ExcelJS) {
    showToast('Librairie ExcelJS non disponible.', 'err');
    return;
  }
  const wb = new window.ExcelJS.Workbook();
  const ws = wb.addWorksheet('Commission Sport 2027');
  ws.addRow(['Club', 'SIREN', 'Statut', 'Points 2026', 'Points 2027', 'Aides directes (€)', 'Simulation 2027 (€)', 'Proposé Portail (€)']);
  ws.getRow(1).font = { bold: true };
  for (const r of sim.rows) {
    const d = r.dossier;
    ws.addRow([
      d.nom_club,
      d.siren || '',
      STATUT_LABELS[d.statut] || d.statut,
      Number(d.historique_2026_json?.total_points || 0),
      r.totalPoints,
      r.totalAidesDirectes,
      r.montantSimule,
      d.montant_propose ?? '',
    ]);
  }
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Commission_Sport_2027_CCMVR.xlsx';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
