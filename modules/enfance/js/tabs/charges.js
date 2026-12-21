import {
  applyChargesPercentKey,
  computeChargesSummary,
  fmtEuro,
  fmtPctEvolution,
  getEvolutionClass,
  parseNum,
} from '../calcul-compta.js';
import {
  BENEVOLAT_TAUX_HORAIRE,
  CHARGES_60_62_LINES,
  CHARGES_CLASSES_GLOBAL,
} from '../config.js';
import {
  getOrCreateRow,
  isReadOnly,
  notify,
  recordHistoricalChange,
  scheduleAutoSave,
  state,
} from '../state.js';
import { esc, promptHistoCorrectionModal, showToast } from '../ui-helpers.js';

const YEARS = [2024, 2025, 2026, 2027];

function isFilledNum(v) {
  return v !== null && v !== undefined && String(v).trim() !== '';
}

function isChargesGlobalYearDone(row) {
  const s = computeChargesSummary(row, false);
  return s.total60_62 !== null
    && isFilledNum(row.c63_impots)
    && isFilledNum(row.c64_personnel)
    && isFilledNum(row.c65_autres_gestion)
    && isFilledNum(row.c66_financieres)
    && isFilledNum(row.c67_exceptionnelles)
    && isFilledNum(row.c68_dotations);
}

function isChargesServiceYearDone(row) {
  const s = computeChargesSummary(row, true);
  return s.total60_62 !== null
    && isFilledNum(row.c64_personnel)
    && isFilledNum(row.autres_charges_service);
}

function refreshChargesCalculatedCells(container, isService, serviceKey) {
  const rowsByYear = {};
  const sumsByYear = {};
  for (const y of YEARS) {
    rowsByYear[y] = getOrCreateRow('charges', y, serviceKey);
    sumsByYear[y] = computeChargesSummary(rowsByYear[y], isService);
  }

  for (const y of YEARS) {
    const s = sumsByYear[y];
    const setCell = (name, val) => {
      const el = container.querySelector(`[data-chg-calc="${name}_${y}"]`);
      if (el) el.textContent = fmtEuro(val);
    };
    if (!isService) {
      setCell('total_60_62_glob', s.total60_62);
    } else {
      setCell('total_60_62_srv', s.total60_62);
    }
    setCell('sous_total_1', s.sousTotal1);
    setCell('val_ben', s.valBen);
    setCell('total_gen', s.totalGeneral);
  }

  // Évolutions %
  const allKeys = [
    'total_60_61_62',
    ...CHARGES_60_62_LINES.map((l) => l.key),
    'autres_60_62',
    ...CHARGES_CLASSES_GLOBAL.map((c) => c.key),
    'autres_charges_service',
    'sous_total_1',
    'val_ben',
    'heures_benevolat',
    'total_gen',
  ];
  for (const k of allKeys) {
    const getVal = (y) => {
      if (k === 'autres_60_62') return sumsByYear[y].autres60_62;
      if (k === 'sous_total_1') return sumsByYear[y].sousTotal1;
      if (k === 'val_ben') return sumsByYear[y].valBen;
      if (k === 'total_gen') return sumsByYear[y].totalGeneral;
      if (k === 'total_60_61_62' && isService) return sumsByYear[y].total60_62;
      return parseNum(rowsByYear[y][k]);
    };
    const setEvo = (sel, curr, prev) => {
      const el = container.querySelector(sel);
      if (!el) return;
      el.textContent = fmtPctEvolution(curr, prev);
      el.classList.remove('cell-evo-bad', 'cell-evo-good');
      const pol = (k === 'val_ben' || k === 'heures_benevolat') ? 'neutral' : 'charges';
      const cls = getEvolutionClass(curr, prev, pol);
      if (cls) el.classList.add(cls);
    };
    setEvo(`[data-chg-evo="${k}_25_24"]`, getVal(2025), getVal(2024));
    setEvo(`[data-chg-evo="${k}_26_25"]`, getVal(2026), getVal(2025));
    setEvo(`[data-chg-evo="${k}_27_26"]`, getVal(2027), getVal(2026));
  }

  // Bandeau cohérence services vs global & statut sous-onglets analytiques
  const dos = state.data.dossier || {};
  const services = state.data.services || [];
  const updateSubtabStatus = (key, ok) => {
    const pill = container.querySelector(`[data-subtab-status="${key}"]`);
    if (pill) {
      pill.textContent = ok ? '✓' : 'À compléter';
      pill.className = `subtab-status ${ok ? 'subtab-status-ok' : 'subtab-status-todo'}`;
    }
    const btn = container.querySelector(`.subtab-btn[data-subtab="${key}"]`);
    if (btn) {
      btn.classList.toggle('is-done', ok);
      btn.classList.toggle('is-todo', !ok);
    }
  };
  const gRow27 = getOrCreateRow('charges', 2027, null);
  const gRow26 = getOrCreateRow('charges', 2026, null);
  updateSubtabStatus('global', isChargesGlobalYearDone(gRow27) && (dos.no_cr_n1 || isChargesGlobalYearDone(gRow26)));
  for (const s of services) {
    const sRow27 = getOrCreateRow('charges', 2027, s.client_key);
    const sRow26 = getOrCreateRow('charges', 2026, s.client_key);
    updateSubtabStatus(s.client_key, isChargesServiceYearDone(sRow27) && (dos.no_cr_n1 || isChargesServiceYearDone(sRow26)));
  }

  for (const y of [2027, 2026]) {
    const gRow = getOrCreateRow('charges', y, null);
    const gTot = computeChargesSummary(gRow, false).sousTotal1;
    const srvTot = services.reduce((acc, s) => {
      const r = getOrCreateRow('charges', y, s.client_key);
      return acc + (computeChargesSummary(r, true).sousTotal1 || 0);
    }, 0);
    const el = container.querySelector(`[data-coherence-chg="${y}"]`);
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

export function renderChargesTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const services = state.data.services || [];
  const dos = state.data.dossier;

  if (state.activeChargesSubtab !== 'global' && !services.some((s) => s.client_key === state.activeChargesSubtab)) {
    state.activeChargesSubtab = 'global';
  }
  const isService = state.activeChargesSubtab !== 'global';
  const activeService = isService ? services.find((s) => s.client_key === state.activeChargesSubtab) : null;
  const serviceKey = activeService ? activeService.client_key : null;

  const rowInputs = (field, isGrayProtected = false) => YEARS.map((y) => {
    const row = getOrCreateRow('charges', y, serviceKey);
    const isHistYear = y === 2025 || y === 2024;
    const locked = ro || (isHistYear && !state.editHistoUnlocked);
    const val = (field === 'autres_60_61_62_saisi' && !isService && !isFilledNum(row.autres_60_61_62_saisi) && isFilledNum(row.total_60_61_62))
      ? (computeChargesSummary(row, false).autres60_62 ?? '')
      : (row[field] ?? '');
    const tdClass = isHistYear
      ? `cell-gray ${state.editHistoUnlocked && !ro ? 'is-editable-histo' : ''}`
      : `cell-green ${isFilledNum(val) ? 'cell-filled' : 'cell-todo'}`;
    return `
      <td class="${tdClass}">
        <input type="text" inputmode="decimal" class="xl-input num chg-inp"
               data-year="${y}" data-field="${field}"
               value="${esc(val)}" ${locked ? 'disabled' : ''}>
      </td>
    `;
  }).join('');

  const evoCells = (k) => `
    <td class="cell-gray" data-chg-evo="${k}_25_24">—</td>
    <td class="cell-gray" data-chg-evo="${k}_26_25">—</td>
    <td class="cell-gray" data-chg-evo="${k}_27_26">—</td>
  `;

  const calcRowCells = (calcKey) => YEARS.map((y) => `
    <td class="cell-calc" data-chg-calc="${calcKey}_${y}">—</td>
  `).join('');

  if (services.length === 1 && (services[0].pourcentage_cle === null || services[0].pourcentage_cle === undefined || services[0].pourcentage_cle === '')) {
    services[0].pourcentage_cle = 100;
  }
  const sumPctKey = services.reduce((acc, s) => acc + (Number(s.pourcentage_cle) || 0), 0);

  container.innerHTML = `
    <div class="subtabs-bar">
      <button type="button" class="subtab-btn is-global ${!isService ? 'active' : ''}" data-subtab="global">
        Global Association (Tous services) <span class="subtab-status" data-subtab-status="global"></span>
      </button>
      ${services.map((s) => `
        <button type="button" class="subtab-btn ${state.activeChargesSubtab === s.client_key ? 'active' : ''}" data-subtab="${esc(s.client_key)}">
          ${esc(s.libelle)} <span class="subtab-status" data-subtab-status="${esc(s.client_key)}"></span>
        </button>
      `).join('')}
    </div>

    <div class="banner banner-info flex-between">
      <div>
        <strong>${isService ? `Détail Service : ${esc(activeService.libelle)} (bleu clair)` : 'Périmètre Global de toute l’association (bleu foncé)'}</strong>
        <div class="muted" style="margin-top:3px;">
          <span data-coherence-chg="2027"></span> &nbsp;|&nbsp; <span data-coherence-chg="2026"></span>
        </div>
        ${services.length > 0 ? `
          <div style="margin-top:4px;font-size:12.5px;color:#1F3A68;">
            <strong>Ventilation analytique obligatoire :</strong> chaque sous-onglet service doit être renseigné avant transmission (saisie directe ou via l’assistant de ventilation en % ci-dessous).
          </div>
        ` : ''}
      </div>
      <div class="flex-gap">
        ${!ro ? `
          <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-histo-chg">
            ${state.editHistoUnlocked ? 'Historique 2024/2025 déverrouillé' : 'Corriger l’historique 2024 / 2025'}
          </button>
        ` : ''}
      </div>
    </div>

    ${!ro && services.length > 0 ? `
      <details class="card mb-2" style="padding:12px 16px;background:#FAFBFD;" ${isService ? '' : ''}>
        <summary style="cursor:pointer;font-weight:700;color:var(--ccmvr-violet);">
          Assistant optionnel : ventiler automatiquement les charges par % depuis le Global Association
        </summary>
        <p class="muted mt-1">
          Si votre association ne tient pas de comptabilité analytique séparée pour ses services, vous pouvez indiquer un pourcentage par service (total ≤ 100 %).
          Les montants calculés restent entièrement modifiables ligne par ligne ensuite.
        </p>
        <div class="grid-3 mt-1">
          ${services.map((s) => `
            <div class="form-group" style="margin-bottom:4px;">
              <label>% pour ${esc(s.libelle)}</label>
              <input type="number" step="0.1" min="0" max="100" class="form-control num cle-pct-inp" data-key="${esc(s.client_key)}" value="${esc(s.pourcentage_cle ?? (services.length === 1 ? 100 : ''))}">
            </div>
          `).join('')}
        </div>
        <div class="flex-between mt-1">
          <span class="muted">Total réparti : <strong id="cle-pct-sum">${sumPctKey.toFixed(1)} %</strong> (Reste non ventilé : <strong id="cle-pct-rest">${Math.max(0, 100 - sumPctKey).toFixed(1)} %</strong>)</span>
          <button type="button" class="btn btn-primary btn-sm" id="btn-apply-cle-pct">Appliquer la clé % aux services (2027 & 2026)</button>
        </div>
      </details>
    ` : ''}

    <div class="flex-between mb-1">
      <label class="flex-gap" style="cursor:pointer;">
        <input type="checkbox" id="chk-no-cr-n1" ${dos.no_cr_n1 ? 'checked' : ''} ${dis}>
        <span>Nouvelle association créée en 2026/2027 — pas de compte de résultat N-1 (2026)</span>
      </label>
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
            <th style="min-width:240px;">Libellé Charges</th>
            <th style="width:110px;">Périmètre</th>
            <th class="col-gray-head">CR 31/12/2024</th>
            <th class="col-gray-head">CR 31/12/2025</th>
            <th class="col-orange-head">CR 31/12/2026</th>
            <th class="col-orange-head">BP 2027</th>
            <th class="col-gray-head">Évol. 24/25</th>
            <th class="col-gray-head">Évol. 25/26</th>
            <th class="col-gray-head">Évol. 26/27</th>
          </tr>
        </thead>
        <tbody>
          ${!isService ? `
            <tr class="row-blue-dark">
              <td class="lbl-cell">60, 61 et 62</td>
              <td class="lbl-cell">Achats / services extérieurs / autres — TOTAL (calculé)</td>
              <td class="lbl-cell text-center">Tous</td>
              ${calcRowCells('total_60_62_glob')}
              ${evoCells('total_60_61_62')}
            </tr>
          ` : `
            <tr class="row-total-light">
              <td>60, 61 et 62</td>
              <td>Achats / services extérieurs — Sous-total service</td>
              <td class="text-center">${esc(activeService.libelle)}</td>
              ${calcRowCells('total_60_62_srv')}
              ${evoCells('total_60_61_62')}
            </tr>
          `}

          ${CHARGES_60_62_LINES.map((l) => `
            <tr>
              <td class="lbl-blue-light text-center">${l.code}</td>
              <td class="lbl-blue-light">${l.label}</td>
              <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
              ${rowInputs(l.key)}
              ${evoCells(l.key)}
            </tr>
          `).join('')}

          <tr>
            <td class="lbl-blue-light text-center">—</td>
            <td class="lbl-blue-light">Autres 60 / 61 / 62 (saisie directe)</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Détail'}</td>
            ${rowInputs('autres_60_61_62_saisi')}
            ${evoCells('autres_60_62')}
          </tr>

          ${!isService ? `
            ${CHARGES_CLASSES_GLOBAL.map((c) => `
              <tr class="row-blue-dark">
                <td class="lbl-cell">${c.code}</td>
                <td class="lbl-cell">${c.label}</td>
                <td class="lbl-cell text-center">Tous</td>
                ${rowInputs(c.key)}
                ${evoCells(c.key)}
              </tr>
            `).join('')}
          ` : `
            <tr>
              <td class="lbl-blue-light text-center">64</td>
              <td class="lbl-blue-light">Charges de personnel affectées au service</td>
              <td class="lbl-blue-light text-center">${esc(activeService.libelle)}</td>
              ${rowInputs('c64_personnel')}
              ${evoCells('c64_personnel')}
            </tr>
            <tr>
              <td class="lbl-blue-light text-center">63, 65–68</td>
              <td class="lbl-blue-light">Autres charges affectées au service (impôts, gestion, dotations…)</td>
              <td class="lbl-blue-light text-center">${esc(activeService.libelle)}</td>
              ${rowInputs('autres_charges_service')}
              ${evoCells('autres_charges_service')}
            </tr>
          `}

          <tr class="${isService ? 'row-total-light' : 'row-total-dark'}">
            <td colspan="2">SOUS-TOTAL DES CHARGES (1)</td>
            <td class="text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('sous_total_1')}
            ${evoCells('sous_total_1')}
          </tr>

          <tr class="${isService ? '' : 'row-blue-dark'}">
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'}">86</td>
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'}">Valorisation du bénévolat (${BENEVOLAT_TAUX_HORAIRE} €/h — hors calcul du résultat)</td>
            <td class="${isService ? 'lbl-blue-light' : 'lbl-cell'} text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('val_ben')}
            ${evoCells('val_ben')}
          </tr>

          <tr>
            <td class="lbl-blue-light text-center">—</td>
            <td class="lbl-blue-light">Nombre d'heures de bénévolat dans l'année</td>
            <td class="lbl-blue-light text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${rowInputs('heures_benevolat')}
            ${evoCells('heures_benevolat')}
          </tr>

          <tr class="${isService ? 'row-total-light' : 'row-total-dark'}">
            <td colspan="2">TOTAL GÉNÉRAL INFORMATIF (1) + (2) avec bénévolat 86</td>
            <td class="text-center">${isService ? esc(activeService.libelle) : 'Tous'}</td>
            ${calcRowCells('total_gen')}
            ${evoCells('total_gen')}
          </tr>
        </tbody>
      </table>
    </div>
      </div>
    </div>

    <div class="form-group mt-2">
      <label>Commentaire(s) éventuel(s) sur les charges — ${isService ? esc(activeService.libelle) : 'Global Association'} (refacturation, évolution, explications…)</label>
      <textarea class="xl-textarea" id="chg-comment" ${dis}>${esc(isService ? (activeService.details_2027?.commentaire_charges || '') : (dos.commentaire_charges || ''))}</textarea>
    </div>

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-chg-prev">← Détails</button>
      <button type="button" class="btn btn-green" id="btn-chg-next">Étape suivante : Recettes →</button>
    </div>
  `;

  refreshChargesCalculatedCells(container, isService, serviceKey);

  // Sous-onglets
  container.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.activeChargesSubtab = btn.dataset.subtab;
      renderChargesTab(container);
    };
  });

  if (!ro) {
    // Saisie cellules
    container.querySelectorAll('.chg-inp').forEach((inp) => {
      let oldSnapshot = inp.value;
      inp.addEventListener('input', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        const row = getOrCreateRow('charges', y, serviceKey);
        row[f] = parseNum(e.target.value);
        if (!isService) {
          row.total_60_61_62 = computeChargesSummary(row, false).total60_62;
        }
        const td = e.target.closest('td');
        if (td && y >= 2026) {
          td.classList.toggle('cell-filled', isFilledNum(e.target.value));
          td.classList.toggle('cell-todo', !isFilledNum(e.target.value));
        }
        if (isService && activeService && activeService.mode_ventilation === 'cle_pourcentage') {
          activeService.mode_ventilation = 'mixte';
        }
        refreshChargesCalculatedCells(container, isService, serviceKey);
        scheduleAutoSave();
      });
      inp.addEventListener('change', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        if ((y === 2024 || y === 2025) && state.editHistoUnlocked) {
          recordHistoricalChange({
            tableCible: 'charges',
            annee: y,
            champ: f,
            serviceLibelle: activeService ? activeService.libelle : 'Global Association',
            oldVal: oldSnapshot,
            newVal: e.target.value,
            motif: state.histoMotif || 'Correction historique charges',
          });
          oldSnapshot = e.target.value;
        }
      });
    });

    const btnHisto = document.getElementById('btn-toggle-histo-chg');
    if (btnHisto) {
      btnHisto.onclick = () => {
        if (state.editHistoUnlocked) {
          state.editHistoUnlocked = false;
          renderChargesTab(container);
        } else {
          promptHistoCorrectionModal((motif) => {
            state.histoMotif = motif;
            state.editHistoUnlocked = true;
            renderChargesTab(container);
          });
        }
      };
    }

    document.getElementById('chk-no-cr-n1').addEventListener('change', (e) => {
      dos.no_cr_n1 = e.target.checked;
      refreshChargesCalculatedCells(container, isService, serviceKey);
      scheduleAutoSave();
    });

    document.getElementById('chg-comment').addEventListener('input', (e) => {
      if (isService && activeService) {
        activeService.details_2027 = activeService.details_2027 || {};
        activeService.details_2027.commentaire_charges = e.target.value;
      } else {
        dos.commentaire_charges = e.target.value;
      }
      scheduleAutoSave();
    });

    // Ventilation %
    container.querySelectorAll('.cle-pct-inp').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const srv = services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) srv.pourcentage_cle = parseNum(e.target.value);
        const tot = services.reduce((acc, s) => acc + (Number(s.pourcentage_cle) || 0), 0);
        const sumEl = document.getElementById('cle-pct-sum');
        const restEl = document.getElementById('cle-pct-rest');
        if (sumEl) sumEl.textContent = `${tot.toFixed(1)} %`;
        if (restEl) restEl.textContent = `${Math.max(0, 100 - tot).toFixed(1)} %`;
      });
    });

    const btnApplyPct = document.getElementById('btn-apply-cle-pct');
    if (btnApplyPct) {
      btnApplyPct.onclick = () => {
        const tot = services.reduce((acc, s) => acc + (Number(s.pourcentage_cle) || 0), 0);
        if (tot <= 0 || tot > 100.01) {
          showToast('La somme des pourcentages doit être comprise entre 1 % et 100 %.', 'err');
          return;
        }
        for (const s of services) {
          const pct = Number(s.pourcentage_cle) || 0;
          if (pct <= 0) continue;
          for (const y of [2027, 2026]) {
            const gRow = getOrCreateRow('charges', y, null);
            const sRow = getOrCreateRow('charges', y, s.client_key);
            Object.assign(sRow, applyChargesPercentKey(gRow, pct));
          }
          s.mode_ventilation = 'cle_pourcentage';
        }
        scheduleAutoSave();
        renderChargesTab(container);
        showToast('Ventilation par % appliquée sur les charges des services.', 'ok');
      };
    }
  }

  document.getElementById('btn-chg-prev').onclick = () => { state.activeTab = 'details'; notify('tab'); };
  document.getElementById('btn-chg-next').onclick = () => { state.activeTab = 'recettes'; notify('tab'); };
}
