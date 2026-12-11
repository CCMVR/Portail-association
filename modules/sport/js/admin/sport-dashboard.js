import { computeSportScore } from '../calcul-sport.js';
import { DEFAULT_SPORT_BAREME, STATUT_LABELS } from '../config.js';
import {
  applyPropositionToPortail,
  listAdminSportDossiers,
  saveCampagneConfig,
  setStatutStaff,
} from '../supabase-client.js';
import { closeModal, esc, fmtEuro, fmtNum, openModal, showToast } from '../ui-helpers.js';

let adminConfig = null;
let adminDossiers = [];
let simMode = 'point'; // 'point' | 'enveloppe'

export async function renderSportAdmin(container, isElu = false) {
  container.innerHTML = `<div class="card"><div class="muted">Chargement de la campagne Sport 2027…</div></div>`;
  try {
    const res = await listAdminSportDossiers(isElu);
    adminConfig = res.config || { annee: 2027, valeur_point: 5.25, enveloppe_cible: 60000, bareme_json: { ...DEFAULT_SPORT_BAREME } };
    adminConfig.bareme_json = { ...DEFAULT_SPORT_BAREME, ...(adminConfig.bareme_json || {}) };
    adminDossiers = res.dossiers || [];
    drawDashboard(container, isElu);
  } catch (err) {
    container.innerHTML = `<div class="banner banner-danger">Erreur chargement campagne Sport 2027 : ${esc(err.message)}</div>`;
  }
}

function computeAllSimulations() {
  const b = adminConfig.bareme_json;
  const raw = adminDossiers.map((d) => {
    const has2027Input = d.statut !== 'non_commence';
    const baseGrille = has2027Input ? (d.grille_json || {}) : (d.historique_2026_json?.grille_json || {});
    const calc = computeSportScore(baseGrille, { valeur_point: 1, bareme_json: b });
    return {
      dossier: d,
      has2027Input,
      totalPoints: calc.totalPoints,
      totalAidesDirectes: calc.totalAidesDirectes,
      volets: calc.volets,
    };
  });

  const sumPoints = raw.reduce((s, r) => s + r.totalPoints, 0);
  const sumAides = raw.reduce((s, r) => s + r.totalAidesDirectes, 0);

  let valPoint = Number(adminConfig.valeur_point) || 5.25;
  if (simMode === 'enveloppe' && sumPoints > 0) {
    const restePoints = Math.max(0, (Number(adminConfig.enveloppe_cible) || 0) - sumAides);
    valPoint = Math.round((restePoints / sumPoints) * 10000) / 10000;
    adminConfig.valeur_point = valPoint;
  }

  const rows = raw.map((r) => {
    const montantSimule = Math.round(((r.totalPoints * valPoint) + r.totalAidesDirectes) * 100) / 100;
    return { ...r, montantSimule };
  });

  const totalSimule = rows.reduce((s, r) => s + r.montantSimule, 0);
  return { rows, valPoint, sumPoints, sumAides, totalSimule };
}

function drawDashboard(container, isElu) {
  const sim = computeAllSimulations();
  const b = adminConfig.bareme_json;
  const dis = isElu ? 'disabled' : '';

  container.innerHTML = `
    <div class="card">
      <div class="flex-between">
        <div>
          <h2 style="margin-bottom:4px;">🏅 Campagne Sport 2027 — Simulateur & Commission</h2>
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
        <h3 style="margin:0;">Simulateur d'enveloppe & Options Nouveau mandat</h3>
        <div class="flex-gap">
          <span class="badge badge-soumis">Total Points : ${fmtNum(sim.sumPoints)} pts</span>
          <span class="badge badge-brouillon">Aides directes : ${fmtEuro(sim.sumAides)}</span>
          <span class="badge badge-valide">Enveloppe simulée : ${fmtEuro(sim.totalSimule)}</span>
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
        <div class="grid-3 mt-1">
          <label class="flex-gap">
            <input type="checkbox" id="opt-seniors-60" ${b.activer_seniors_60_plus ? 'checked' : ''} ${dis}>
            Activer catégorie Séniors 60+ (${b.pts_seniors_60_plus || 4} pts)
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
          <tbody>
            ${sim.rows.length === 0 ? `<tr><td colspan="8" class="muted text-center">Aucun dossier Sport 2027 enregistré.</td></tr>` : sim.rows.map((r) => {
              const d = r.dossier;
              const pts26 = Number(d.historique_2026_json?.total_points || 0);
              const badgeCls = `badge-${d.statut || 'non_commence'}`;
              return `
                <tr>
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
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-refresh-sport-admin').onclick = () => renderSportAdmin(container, isElu);
  document.getElementById('btn-export-sport-xlsx').onclick = () => exportCommissionExcel(sim);

  if (!isElu) {
    document.getElementById('sim-mode-sel').onchange = (e) => { simMode = e.target.value; drawDashboard(container, isElu); };
    document.getElementById('sim-val-point').oninput = (e) => { adminConfig.valeur_point = Number(e.target.value) || 0; drawDashboard(container, isElu); };
    document.getElementById('sim-enveloppe').oninput = (e) => { adminConfig.enveloppe_cible = Number(e.target.value) || 0; drawDashboard(container, isElu); };
    document.getElementById('opt-seniors-60').onchange = (e) => { b.activer_seniors_60_plus = e.target.checked; drawDashboard(container, isElu); };
    document.getElementById('opt-cap-ecole').onchange = (e) => { b.plafond_interventions_ecole = e.target.value === '' ? null : Number(e.target.value); drawDashboard(container, isElu); };
    document.getElementById('opt-cap-alsh').onchange = (e) => { b.plafond_interventions_alsh = e.target.value === '' ? null : Number(e.target.value); drawDashboard(container, isElu); };

    document.getElementById('btn-save-sport-cfg').onclick = async () => {
      try {
        await saveCampagneConfig(2027, adminConfig.valeur_point, adminConfig.enveloppe_cible, adminConfig.bareme_json);
        showToast('Paramètres de la campagne Sport 2027 enregistrés.', 'ok');
      } catch (err) {
        showToast(err.message, 'err');
      }
    };

    container.querySelectorAll('.btn-apply-prop').forEach((btn) => {
      btn.onclick = async () => {
        const d = adminDossiers.find((x) => x.id === btn.dataset.id);
        if (!d) return;
        const val = window.prompt(`Montant proposé pour ${d.nom_club} (€) :`, String(btn.dataset.sim));
        if (val === null) return;
        const numVal = Number(val.replace(',', '.'));
        if (!Number.isFinite(numVal) || numVal < 0) {
          showToast('Montant invalide.', 'warn');
          return;
        }
        try {
          const res = await applyPropositionToPortail(d.id, numVal, d.notes_internes || null);
          showToast(`Proposition (${fmtEuro(numVal)}) reportée vers le Portail !`, 'ok');
          if (window.parent && window.parent !== window && window.location.origin !== 'null') {
            window.parent.postMessage({ type: 'CCMVR_SPORT_PROPOSITION_APPLIED', montant_propose: numVal, portail_dossier_id: res?.portail_dossier_id || null }, window.location.origin);
          }
          renderSportAdmin(container, isElu);
        } catch (err) {
          showToast(err.message, 'err');
        }
      };
    });
  }

  container.querySelectorAll('.btn-view-club').forEach((btn) => {
    btn.onclick = () => {
      const row = sim.rows.find((x) => x.dossier.id === btn.dataset.id);
      if (!row) return;
      const d = row.dossier;
      openModal({
        title: `${d.nom_club} — Détail Commission`,
        htmlContent: `
          <div class="grid-3 mb-2">
            <div class="card" style="margin-bottom:0;"><strong>Total Points :</strong> ${fmtNum(row.totalPoints)} pts</div>
            <div class="card" style="margin-bottom:0;"><strong>Aides directes :</strong> ${fmtEuro(row.totalAidesDirectes)}</div>
            <div class="card" style="margin-bottom:0;"><strong>Simulé 2027 :</strong> ${fmtEuro(row.montantSimule)}</div>
          </div>
          <div class="sp-table-wrap">
            <table class="sp-table">
              <thead><tr><th>Volet</th><th class="text-right">Points</th></tr></thead>
              <tbody>
                <tr><td>1. Licences</td><td class="text-right">${fmtNum(row.volets.v1)}</td></tr>
                <tr><td>2. Formation & Professionnalisation</td><td class="text-right">${fmtNum(row.volets.v2)}</td></tr>
                <tr><td>3. Initiatives / Actions locales</td><td class="text-right">${fmtNum(row.volets.v3)}</td></tr>
                <tr><td>4. Labels & Sélections</td><td class="text-right">${fmtNum(row.volets.v4)}</td></tr>
                <tr><td>5. Participation citoyenne</td><td class="text-right">${fmtNum(row.volets.v5)}</td></tr>
                <tr><td>6. Manifestations & Stages</td><td class="text-right">${fmtNum(row.volets.v6)}</td></tr>
                <tr><td>7. Mixité sociale</td><td class="text-right">${fmtNum(row.volets.v7)}</td></tr>
              </tbody>
            </table>
          </div>
          ${!isElu ? `
            <div class="flex-between mt-2">
              <button type="button" class="btn btn-outline btn-sm" id="mdl-mark-incomplet">Marquer Incomplet</button>
              <button type="button" class="btn btn-green btn-sm" id="mdl-mark-valide">Valider le dossier Sport</button>
            </div>
          ` : ''}
        `,
      });
      if (!isElu) {
        document.getElementById('mdl-mark-incomplet').onclick = async () => {
          const motif = window.prompt('Motif de la demande de complément :', d.motif_incomplet || '');
          if (motif === null) return;
          await setStatutStaff(d.id, 'incomplet', motif);
          closeModal();
          renderSportAdmin(container, isElu);
        };
        document.getElementById('mdl-mark-valide').onclick = async () => {
          await setStatutStaff(d.id, 'valide', null);
          closeModal();
          renderSportAdmin(container, isElu);
        };
      }
    };
  });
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
