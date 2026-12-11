import {
  computeChargesSummary,
  computeRecettesSummary,
  fmtEuro,
  fmtPctEvolution,
  parseNum,
} from '../calcul-compta.js';
import { BENEVOLAT_TAUX_HORAIRE } from '../config.js';
import {
  getOrCreateRow,
  isReadOnly,
  notify,
  recordHistoricalChange,
  scheduleAutoSave,
  state,
} from '../state.js';
import { esc, promptHistoCorrectionModal } from '../ui-helpers.js';

const YEARS = [2027, 2026, 2025, 2024];

function refreshRecettesCalculatedCells(container, isService, serviceKey) {
  const recByYear = {};
  const chgByYear = {};
  const sumRecByYear = {};
  const sumChgByYear = {};

  for (const y of YEARS) {
    recByYear[y] = getOrCreateRow('recettes', y, serviceKey);
    chgByYear[y] = getOrCreateRow('charges', y, serviceKey);
    sumChgByYear[y] = computeChargesSummary(chgByYear[y], isService);
    sumRecByYear[y] = computeRecettesSummary(recByYear[y], chgByYear[y].heures_benevolat, isService);
  }

  for (const y of YEARS) {
    const rSum = sumRecByYear[y];
    const cSum = sumChgByYear[y];
    const setCell = (name, val) => {
      const el = container.querySelector(`[data-rec-calc="${name}_${y}"]`);
      if (el) el.textContent = val === null ? '—' : fmtEuro(val);
    };
    if (!isService) {
      setCell('autres_70_73', rSum.autres70_73);
      setCell('autres_74', rSum.autres74);
    }
    setCell('sous_total_1', rSum.sousTotal1);
    setCell('val_ben', rSum.valBen);
    setCell('total_gen', rSum.totalGeneral);
    const hBenEl = container.querySelector(`[data-rec-calc="h_ben_${y}"]`);
    if (hBenEl) hBenEl.textContent = chgByYear[y].heures_benevolat ?? '—';

    const res = (rSum.sousTotal1 !== null || cSum.sousTotal1 !== null)
      ? Math.round(((rSum.sousTotal1 || 0) - (cSum.sousTotal1 || 0)) * 100) / 100
      : null;
    const resEl = container.querySelector(`[data-rec-calc="resultat_${y}"]`);
    if (resEl) {
      resEl.textContent = fmtEuro(res);
      resEl.style.color = res !== null && res < 0 ? '#9C0006' : '#10203E';
    }
  }

  const allKeys = [
    'total_70_73', 'r70_familles', 'r70_73_ps_caf', 'r70_73_ctg_caf', 'r70_73_autres_caf', 'r70_75_cotisations', 'autres_70_73',
    'total_74', 'r74_ccmvr', 'r74_ajc', 'autres_74',
    'r76_financiers', 'r77_exceptionnels', 'r78_reprises', 'r79_transferts', 'r75_autres',
    'autres_recettes_service', 'sous_total_1', 'val_ben', 'total_gen', 'resultat',
  ];
  for (const k of allKeys) {
    const getVal = (y) => {
      if (k === 'autres_70_73') return sumRecByYear[y].autres70_73;
      if (k === 'autres_74') return sumRecByYear[y].autres74;
      if (k === 'sous_total_1') return sumRecByYear[y].sousTotal1;
      if (k === 'val_ben') return sumRecByYear[y].valBen;
      if (k === 'total_gen') return sumRecByYear[y].totalGeneral;
      if (k === 'resultat') {
        const rs = sumRecByYear[y].sousTotal1;
        const cs = sumChgByYear[y].sousTotal1;
        return (rs !== null || cs !== null) ? ((rs || 0) - (cs || 0)) : null;
      }
      return parseNum(recByYear[y][k]);
    };
    const e27 = container.querySelector(`[data-rec-evo="${k}_27_26"]`);
    const e26 = container.querySelector(`[data-rec-evo="${k}_26_25"]`);
    const e25 = container.querySelector(`[data-rec-evo="${k}_25_24"]`);
    if (e27) e27.textContent = fmtPctEvolution(getVal(2027), getVal(2026));
    if (e26) e26.textContent = fmtPctEvolution(getVal(2026), getVal(2025));
    if (e25) e25.textContent = fmtPctEvolution(getVal(2025), getVal(2024));
  }

  const dos = state.data.dossier || {};
  const services = state.data.services || [];
  const updateSubtabStatus = (key, ok) => {
    const pill = container.querySelector(`[data-subtab-status="${key}"]`);
    if (!pill) return;
    pill.textContent = ok ? '✓' : 'À compléter';
    pill.className = `subtab-status ${ok ? 'subtab-status-ok' : 'subtab-status-todo'}`;
  };
  const glob27 = computeRecettesSummary(getOrCreateRow('recettes', 2027, null), null, false).sousTotal1;
  const glob26 = computeRecettesSummary(getOrCreateRow('recettes', 2026, null), null, false).sousTotal1;
  updateSubtabStatus('global', glob27 !== null && glob27 > 0 && (dos.no_cr_n1 || (glob26 !== null && glob26 > 0)));
  for (const s of services) {
    const s27 = computeRecettesSummary(getOrCreateRow('recettes', 2027, s.client_key), null, true).sousTotal1;
    const s26 = computeRecettesSummary(getOrCreateRow('recettes', 2026, s.client_key), null, true).sousTotal1;
    updateSubtabStatus(s.client_key, s27 !== null && s27 > 0 && (dos.no_cr_n1 || s26 !== null));
  }

  for (const y of [2027, 2026]) {
    const gTot = computeRecettesSummary(getOrCreateRow('recettes', y, null), null, false).sousTotal1;
    const srvTot = services.reduce((acc, s) => {
      return acc + (computeRecettesSummary(getOrCreateRow('recettes', y, s.client_key), null, true).sousTotal1 || 0);
    }, 0);
    const el = container.querySelector(`[data-coherence-rec="${y}"]`);
    if (el) {
      if (gTot === null) {
        el.innerHTML = `<span class="muted">Global ${y} non saisi</span>`;
      } else {
        const diff = Math.round((gTot - srvTot) * 100) / 100;
        const badgeCls = diff < -10 ? 'badge-danger' : 'badge-ok';
        el.innerHTML = `Services = <strong>${fmtEuro(srvTot, 0)}</strong> / Global = <strong>${fmtEuro(gTot, 0)}</strong> <span class="badge ${badgeCls}">Autres / non ventilé : ${fmtEuro(diff, 0)}</span>`;
      }
    }
  }
}

export function renderRecettesTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const services = state.data.services || [];
  const dos = state.data.dossier;

  if (state.activeRecettesSubtab !== 'global' && !services.some((s) => s.client_key === state.activeRecettesSubtab)) {
    state.activeRecettesSubtab = 'global';
  }
  const isService = state.activeRecettesSubtab !== 'global';
  const activeService = isService ? services.find((s) => s.client_key === state.activeRecettesSubtab) : null;
  const serviceKey = activeService ? activeService.client_key : null;

  const rowInputs = (field) => YEARS.map((y) => {
    const row = getOrCreateRow('recettes', y, serviceKey);
    const isHistYear = y === 2025 || y === 2024;
    const locked = ro || (isHistYear && !state.editHistoUnlocked);
    const tdClass = isHistYear
      ? `cell-gray ${state.editHistoUnlocked && !ro ? 'is-editable-histo' : ''}`
      : 'cell-green';
    return `
      <td class="${tdClass}">
        <input type="text" inputmode="decimal" class="xl-input num rec-inp"
               data-year="${y}" data-field="${field}"
               value="${esc(row[field] ?? '')}" ${locked ? 'disabled' : ''}>
      </td>
    `;
  }).join('');

  const evoCells = (k) => `
    <td class="cell-gray" data-rec-evo="${k}_27_26">—</td>
    <td class="cell-gray" data-rec-evo="${k}_26_25">—</td>
    <td class="cell-gray" data-rec-evo="${k}_25_24">—</td>
  `;

  const calcRowCells = (calcKey) => YEARS.map((y) => `
    <td class="cell-calc" data-rec-calc="${calcKey}_${y}">—</td>
  `).join('');

  container.innerHTML = `
    <div class="subtabs-bar">
      <button type="button" class="subtab-btn is-global ${!isService ? 'active' : ''}" data-subtab="global">
        Global Association (Tous services) <span class="subtab-status" data-subtab-status="global"></span>
      </button>
      ${services.map((s) => `
        <button type="button" class="subtab-btn ${state.activeRecettesSubtab === s.client_key ? 'active' : ''}" data-subtab="${esc(s.client_key)}">
          ${esc(s.libelle)} <span class="subtab-status" data-subtab-status="${esc(s.client_key)}"></span>
        </button>
      `).join('')}
    </div>

    <div class="banner banner-info flex-between">
      <div>
        <strong>${isService ? `Recettes Service : ${esc(activeService.libelle)} (bleu clair)` : 'Recettes Globales de toute l’association (bleu foncé)'}</strong>
        <div class="muted" style="margin-top:3px;">
          <span data-coherence-rec="2027"></span> &nbsp;|&nbsp; <span data-coherence-rec="2026"></span>
        </div>
        ${services.length > 0 ? `
          <div style="margin-top:4px;font-size:12.5px;color:#1F3A68;">
            <strong>Ventilation analytique obligatoire :</strong> veuillez également compléter chaque sous-onglet service (BP 2027 et CR 2026) avant transmission.
          </div>
        ` : ''}
      </div>
      ${!ro ? `
        <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-histo-rec">
          ${state.editHistoUnlocked ? 'Historique 2024/2025 déverrouillé' : 'Corriger l’historique 2024 / 2025'}
        </button>
      ` : ''}
    </div>

    <div class="scope-rail-layout">
      <div class="scope-rail ${isService ? 'is-service' : 'is-global'}">
        <div class="scope-rail-sticky">${isService ? `SERVICE • ${esc(activeService.libelle)}` : 'GLOBAL ASSOCIATION (TOUS SERVICES)'}</div>
      </div>
      <div class="scope-rail-content">
    <div class="xl-table-wrap">
      <table class="xl-table">
        <thead>
          <tr>
            <th style="width:95px;">Compte</th>
            <th style="min-width:240px;">Libellé Recettes</th>
            <th style="width:110px;">Périmètre</th>
            <th class="col-green-head">BP 2027</th>
            <th class="col-green-head">CR 31/12/2026</th>
            <th class="col-gray-head">CR 31/12/2025</th>
            <th class="col-gray-head">CR 31/12/2024</th>
            <th class="col-gray-head">Évol. 26/27</th>
            <th class="col-gray-head">Évol. 25/26</th>
            <th class="col-gray-head">Évol. 24/25</th>
          </tr>
        </thead>
        <tbody>
          ${!isService ? `
            <tr class="row-blue-dark">
              <td class="lbl-cell">70 à 73</td>
              <td class="lbl-cell">Produits des services — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('total_70_73')}
              ${evoCells('total_70_73')}
            </tr>
          ` : ''}

          <tr>
            <td class="lbl-blue-light text-center">70</td>
            <td class="lbl-blue-light">Participation des familles</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r70_familles')}
            ${evoCells('r70_familles')}
          </tr>
          <tr>
            <td class="lbl-blue-light text-center">70 ou 73</td>
            <td class="lbl-blue-light">PS CAF (Prestation de service CAF)</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r70_73_ps_caf')}
            ${evoCells('r70_73_ps_caf')}
          </tr>
          <tr>
            <td class="lbl-blue-light text-center">70 ou 73</td>
            <td class="lbl-blue-light">Bonus CTG CAF</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r70_73_ctg_caf')}
            ${evoCells('r70_73_ctg_caf')}
          </tr>
          <tr>
            <td class="lbl-blue-light text-center">70 ou 73</td>
            <td class="lbl-blue-light">Autres recettes CAF</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r70_73_autres_caf')}
            ${evoCells('r70_73_autres_caf')}
          </tr>

          ${!isService ? `
            <tr>
              <td class="lbl-blue-light text-center">70 ou 75</td>
              <td class="lbl-blue-light">Cotisations, Adhésions</td>
              <td class="lbl-blue-light text-center">Tous</td>
              ${rowInputs('r70_75_cotisations')}
              ${evoCells('r70_75_cotisations')}
            </tr>
            <tr>
              <td class="lbl-blue-light text-center">—</td>
              <td class="lbl-blue-light">Autres produits des services (calculé)</td>
              <td class="lbl-blue-light text-center">Détail</td>
              ${calcRowCells('autres_70_73')}
              ${evoCells('autres_70_73')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">74</td>
              <td class="lbl-cell">Subventions d'exploitation — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('total_74')}
              ${evoCells('total_74')}
            </tr>
          ` : ''}

          <tr>
            <td class="lbl-blue-light text-center">74</td>
            <td class="lbl-blue-light">Subvention Marches du Velay Rochebaron (fonctionnement annuel)</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r74_ccmvr')}
            ${evoCells('r74_ccmvr')}
          </tr>
          <tr>
            <td class="lbl-blue-light text-center">74</td>
            <td class="lbl-blue-light">Subvention AJC (CCMVR)</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('r74_ajc')}
            ${evoCells('r74_ajc')}
          </tr>

          ${!isService ? `
            <tr>
              <td class="lbl-blue-light text-center">—</td>
              <td class="lbl-blue-light">Autres subventions (État, CD43, Communes, CAF…)</td>
              <td class="lbl-blue-light text-center">Détail</td>
              ${calcRowCells('autres_74')}
              ${evoCells('autres_74')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">76</td>
              <td class="lbl-cell">Produits financiers — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('r76_financiers')}
              ${evoCells('r76_financiers')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">77</td>
              <td class="lbl-cell">Produits exceptionnels — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('r77_exceptionnels')}
              ${evoCells('r77_exceptionnels')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">78</td>
              <td class="lbl-cell">Reprises sur amortissements et provisions — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('r78_reprises')}
              ${evoCells('r78_reprises')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">79</td>
              <td class="lbl-cell">Transferts de charges — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('r79_transferts')}
              ${evoCells('r79_transferts')}
            </tr>
            <tr class="row-blue-dark">
              <td class="lbl-cell">75</td>
              <td class="lbl-cell">Autres produits — TOTAL</td>
              <td class="lbl-cell text-center">Tous</td>
              ${rowInputs('r75_autres')}
              ${evoCells('r75_autres')}
            </tr>
          ` : `
            <tr>
              <td class="lbl-blue-light text-center">74 / 75–79</td>
              <td class="lbl-blue-light">Autres recettes affectées au service (cotisations, autres subventions, produits…)</td>
              <td class="lbl-blue-light text-center">${esc(activeService.libelle)}</td>
              ${rowInputs('autres_recettes_service')}
              ${evoCells('autres_recettes_service')}
            </tr>
          `}

          <tr class="${isService ? 'row-total-light' : 'row-total-dark'}">
            <td colspan="2">SOUS-TOTAL DES RECETTES (1)</td>
            <td class="text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('sous_total_1')}
            ${evoCells('sous_total_1')}
          </tr>

          <tr class="${isService ? '' : 'row-blue-dark'}">
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'}">86</td>
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'}">Contributions volontaires en nature (${BENEVOLAT_TAUX_HORAIRE} €/h — repris de Charges)</td>
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'} text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('val_ben')}
            ${evoCells('val_ben')}
          </tr>

          <tr>
            <td class="lbl-blue-light text-center">—</td>
            <td class="lbl-blue-light">Nombre d'heures de bénévolat dans l'année (repris de Charges)</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('h_ben')}
            <td class="cell-gray">—</td><td class="cell-gray">—</td><td class="cell-gray">—</td>
          </tr>

          <tr class="${isService ? 'row-total-light' : 'row-total-dark'}">
            <td colspan="2">TOTAL GÉNÉRAL DES RECETTES (1) + (2)</td>
            <td class="text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('total_gen')}
            ${evoCells('total_gen')}
          </tr>

          <tr class="row-result">
            <td colspan="2">RÉSULTAT (Recettes (1) − Charges (1))</td>
            <td class="text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('resultat')}
            ${evoCells('resultat')}
          </tr>
        </tbody>
      </table>
    </div>
      </div>
    </div>

    <div class="form-group mt-2">
      <label>Commentaire(s) éventuel(s) sur les recettes (refacturation, évolution, appel à projet…)</label>
      <textarea class="xl-textarea" id="rec-comment" ${dis}>${esc(dos.commentaire_recettes || '')}</textarea>
    </div>

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-rec-prev">← Charges</button>
      <button type="button" class="btn btn-green" id="btn-rec-next">Étape suivante : Bilan comptable →</button>
    </div>
  `;

  refreshRecettesCalculatedCells(container, isService, serviceKey);

  container.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.activeRecettesSubtab = btn.dataset.subtab;
      renderRecettesTab(container);
    };
  });

  if (!ro) {
    container.querySelectorAll('.rec-inp').forEach((inp) => {
      let oldSnapshot = inp.value;
      inp.addEventListener('input', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        const row = getOrCreateRow('recettes', y, serviceKey);
        row[f] = parseNum(e.target.value);
        refreshRecettesCalculatedCells(container, isService, serviceKey);
        scheduleAutoSave();
      });
      inp.addEventListener('change', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        if ((y === 2024 || y === 2025) && state.editHistoUnlocked) {
          recordHistoricalChange({
            tableCible: 'recettes',
            annee: y,
            champ: f,
            serviceLibelle: activeService ? activeService.libelle : 'Global Association',
            oldVal: oldSnapshot,
            newVal: e.target.value,
            motif: state.histoMotif || 'Correction historique recettes',
          });
          oldSnapshot = e.target.value;
        }
      });
    });

    const btnHisto = document.getElementById('btn-toggle-histo-rec');
    if (btnHisto) {
      btnHisto.onclick = () => {
        if (state.editHistoUnlocked) {
          state.editHistoUnlocked = false;
          renderRecettesTab(container);
        } else {
          promptHistoCorrectionModal((motif) => {
            state.histoMotif = motif;
            state.editHistoUnlocked = true;
            renderRecettesTab(container);
          });
        }
      };
    }

    document.getElementById('rec-comment').addEventListener('input', (e) => {
      dos.commentaire_recettes = e.target.value;
      scheduleAutoSave();
    });
  }

  document.getElementById('btn-rec-prev').onclick = () => { state.activeTab = 'charges'; notify('tab'); };
  document.getElementById('btn-rec-next').onclick = () => { state.activeTab = 'bilan'; notify('tab'); };
}
