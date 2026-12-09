import { computeBilanSummary, fmtEuro, fmtPctEvolution, parseNum } from '../calcul-compta.js';
import { BILAN_HELP_TEXTS } from '../config.js';
import {
  getOrCreateRow,
  isReadOnly,
  notify,
  recordHistoricalChange,
  scheduleAutoSave,
  state,
} from '../state.js';
import { esc, openModal, promptHistoCorrectionModal } from '../ui-helpers.js';

const YEARS = [2026, 2025, 2024];

function refreshBilanCalculated(container) {
  const byYear = {};
  const sums = {};
  for (const y of YEARS) {
    byYear[y] = getOrCreateRow('bilan', y);
    sums[y] = computeBilanSummary(byYear[y]);
  }

  for (const y of YEARS) {
    const s = sums[y];
    const set = (k, val) => {
      const el = container.querySelector(`[data-bil-calc="${k}_${y}"]`);
      if (el) el.textContent = val === null ? '—' : fmtEuro(val);
    };
    set('actCircAutres', s.actCircAutres);
    set('fpAutres', s.fpAutres);
    set('detAutres', s.detAutres);
    set('diff', s.diff);

    const confEl = container.querySelector(`[data-bil-conf="${y}"]`);
    if (confEl) {
      if (s.diff === null) {
        confEl.innerHTML = `<span class="badge badge-non_commence">Non renseigné</span>`;
      } else if (s.conforme) {
        confEl.innerHTML = `<span class="badge badge-ok">OK</span>`;
      } else {
        confEl.innerHTML = `<span class="badge badge-danger">Déséquilibre</span>`;
      }
    }
  }

  const allKeys = [
    'actif_immobilise', 'actif_circulant_total', 'creances_clients', 'disponibilites',
    'stock', 'vmp', 'charges_constatees_avance', 'actCircAutres', 'total_actif',
    'fonds_propres_total', 'fonds_associatifs', 'reserves', 'report_a_nouveau',
    'resultat_exercice', 'subventions_investissement', 'fpAutres', 'fonds_dedies',
    'provisions', 'dettes_total', 'dettes_plus_1an', 'dettes_moins_1an',
    'dettes_fournisseurs_fisc_soc', 'produits_constates_avance', 'detAutres', 'total_passif',
  ];
  for (const k of allKeys) {
    const getV = (y) => {
      if (k === 'actCircAutres') return sums[y].actCircAutres;
      if (k === 'fpAutres') return sums[y].fpAutres;
      if (k === 'detAutres') return sums[y].detAutres;
      if (k === 'total_actif') return sums[y].totalActif;
      if (k === 'total_passif') return sums[y].totalPassif;
      return parseNum(byYear[y][k]);
    };
    const e26 = container.querySelector(`[data-bil-evo="${k}_26_25"]`);
    const e25 = container.querySelector(`[data-bil-evo="${k}_25_24"]`);
    if (e26) e26.textContent = fmtPctEvolution(getV(2026), getV(2025));
    if (e25) e25.textContent = fmtPctEvolution(getV(2025), getV(2024));
  }
}

export function renderBilanTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const dos = state.data.dossier;

  const rowInputs = (field) => YEARS.map((y) => {
    const row = getOrCreateRow('bilan', y);
    const isHist = y === 2025 || y === 2024;
    const locked = ro || (isHist && !state.editHistoUnlocked);
    const tdClass = isHist
      ? `cell-gray ${state.editHistoUnlocked && !ro ? 'is-editable-histo' : ''}`
      : 'cell-green';
    return `
      <td class="${tdClass}">
        <input type="text" inputmode="decimal" class="xl-input num bil-inp"
               data-year="${y}" data-field="${field}"
               value="${esc(row[field] ?? '')}" ${locked ? 'disabled' : ''}>
      </td>
    `;
  }).join('');

  const calcCells = (key) => YEARS.map((y) => `<td class="cell-calc" data-bil-calc="${key}_${y}">—</td>`).join('');
  const evoCells = (key) => `
    <td class="cell-gray" data-bil-evo="${key}_26_25">—</td>
    <td class="cell-gray" data-bil-evo="${key}_25_24">—</td>
  `;
  const helpBtn = (helpKey) => BILAN_HELP_TEXTS[helpKey]
    ? `<button type="button" class="help-btn" data-help="${helpKey}" title="Explication pédagogique">?</button>`
    : '';

  container.innerHTML = `
    <div class="banner banner-info flex-between">
      <div>
        <strong>Bilan Comptable — Périmètre Global Association uniquement</strong>
        <div class="muted">Les boutons <strong>?</strong> affichent la définition et un exemple concret pour chaque poste du bilan.</div>
      </div>
      ${!ro ? `
        <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-histo-bil">
          ${state.editHistoUnlocked ? 'Historique 2024/2025 déverrouillé' : 'Corriger l’historique 2024 / 2025'}
        </button>
      ` : ''}
    </div>

    <div class="flex-between mb-1">
      <label class="flex-gap" style="cursor:pointer;">
        <input type="checkbox" id="chk-no-bilan-n1" ${dos.no_bilan_n1 ? 'checked' : ''} ${dis}>
        <span>Association dispensée de bilan comptable / pas de bilan N-1 (2026)</span>
      </label>
    </div>

    <div class="xl-table-wrap">
      <table class="xl-table">
        <thead>
          <tr>
            <th style="width:36px;"></th>
            <th style="width:75px;">Comptes</th>
            <th style="min-width:250px;">Postes du Bilan</th>
            <th class="col-green-head">2026</th>
            <th class="col-gray-head">2025</th>
            <th class="col-gray-head">2024</th>
            <th class="col-gray-head">Évol. 25/26</th>
            <th class="col-gray-head">Évol. 24/25</th>
          </tr>
        </thead>
        <tbody>
          <tr class="row-blue-dark">
            <td rowspan="9" class="cell-blue-vert">ACTIF</td>
            <td class="lbl-cell text-center">2</td>
            <td class="lbl-cell">TOTAL ACTIF IMMOBILISÉ</td>
            ${rowInputs('actif_immobilise')}
            ${evoCells('actif_immobilise')}
          </tr>
          <tr class="row-blue-dark">
            <td class="lbl-cell text-center">4 et 5</td>
            <td class="lbl-cell">TOTAL ACTIF CIRCULANT</td>
            ${rowInputs('actif_circulant_total')}
            ${evoCells('actif_circulant_total')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Créances clients, usagers et comptes rattachés</td>
            ${rowInputs('creances_clients')}
            ${evoCells('creances_clients')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Disponibilités (banque, caisse, livrets…)</td>
            ${rowInputs('disponibilites')}
            ${evoCells('disponibilites')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Stock</td>
            ${rowInputs('stock')}
            ${evoCells('stock')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Valeurs mobilières de placement (VMP)</td>
            ${rowInputs('vmp')}
            ${evoCells('vmp')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Charges constatées d'avance</td>
            ${rowInputs('charges_constatees_avance')}
            ${evoCells('charges_constatees_avance')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Autres actifs circulants (calculé)</td>
            ${calcCells('actCircAutres')}
            ${evoCells('actCircAutres')}
          </tr>
          <tr class="row-total-dark">
            <td></td>
            <td>TOTAL GÉNÉRAL ACTIF</td>
            ${rowInputs('total_actif')}
            ${evoCells('total_actif')}
          </tr>

          <tr class="row-blue-dark">
            <td rowspan="16" class="cell-yellow-vert">PASSIF</td>
            <td class="lbl-cell text-center">10 à 13</td>
            <td class="lbl-cell">TOTAL FONDS PROPRES</td>
            ${rowInputs('fonds_propres_total')}
            ${evoCells('fonds_propres_total')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Fonds associatifs (sans droit de reprise) ${helpBtn('fonds_associatifs')}</td>
            ${rowInputs('fonds_associatifs')}
            ${evoCells('fonds_associatifs')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Réserves ${helpBtn('reserves')}</td>
            ${rowInputs('reserves')}
            ${evoCells('reserves')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Report à nouveau ${helpBtn('report_a_nouveau')}</td>
            ${rowInputs('report_a_nouveau')}
            ${evoCells('report_a_nouveau')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Résultat de l'exercice ${helpBtn('resultat_exercice')}</td>
            ${rowInputs('resultat_exercice')}
            ${evoCells('resultat_exercice')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Subventions d'investissement</td>
            ${rowInputs('subventions_investissement')}
            ${evoCells('subventions_investissement')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Autres fonds propres (calculé)</td>
            ${calcCells('fpAutres')}
            ${evoCells('fpAutres')}
          </tr>
          <tr class="row-blue-dark">
            <td class="lbl-cell"></td>
            <td class="lbl-cell">TOTAL FONDS DÉDIÉS ${helpBtn('fonds_dedies')}</td>
            ${rowInputs('fonds_dedies')}
            ${evoCells('fonds_dedies')}
          </tr>
          <tr class="row-blue-dark">
            <td class="lbl-cell text-center">15</td>
            <td class="lbl-cell">TOTAL PROVISIONS ${helpBtn('provisions')}</td>
            ${rowInputs('provisions')}
            ${evoCells('provisions')}
          </tr>
          <tr class="row-blue-dark">
            <td class="lbl-cell text-center">4 et 5</td>
            <td class="lbl-cell">TOTAL DETTES</td>
            ${rowInputs('dettes_total')}
            ${evoCells('dettes_total')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Dettes à plus d'un an</td>
            ${rowInputs('dettes_plus_1an')}
            ${evoCells('dettes_plus_1an')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Dettes à moins d'un an</td>
            ${rowInputs('dettes_moins_1an')}
            ${evoCells('dettes_moins_1an')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Dettes fournisseurs, fiscales et sociales</td>
            ${rowInputs('dettes_fournisseurs_fisc_soc')}
            ${evoCells('dettes_fournisseurs_fisc_soc')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Produits constatés d'avance</td>
            ${rowInputs('produits_constates_avance')}
            ${evoCells('produits_constates_avance')}
          </tr>
          <tr>
            <td class="lbl-blue-light"></td>
            <td class="lbl-blue-light">Autres dettes (calculé)</td>
            ${calcCells('detAutres')}
            ${evoCells('detAutres')}
          </tr>
          <tr class="row-total-dark">
            <td></td>
            <td>TOTAL GÉNÉRAL PASSIF</td>
            ${rowInputs('total_passif')}
            ${evoCells('total_passif')}
          </tr>

          <tr class="row-result">
            <td colspan="3">DIFFÉRENCE ACTIF − PASSIF</td>
            ${calcCells('diff')}
            <td colspan="2" class="cell-gray"></td>
          </tr>
          <tr>
            <td colspan="3" class="lbl-blue-light"><strong>Conformité (Actif = Passif à ±10 €)</strong></td>
            <td class="text-center" data-bil-conf="2026"></td>
            <td class="text-center" data-bil-conf="2025"></td>
            <td class="text-center" data-bil-conf="2024"></td>
            <td colspan="2" class="cell-gray"></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-bil-prev">← Recettes</button>
      <button type="button" class="btn btn-green" id="btn-bil-next">Étape suivante : Déclaration & Pièces →</button>
    </div>
  `;

  refreshBilanCalculated(container);

  container.querySelectorAll('.help-btn').forEach((btn) => {
    btn.onclick = () => {
      const h = BILAN_HELP_TEXTS[btn.dataset.help];
      if (h) {
        openModal({
          title: h.titre,
          htmlContent: `<p style="white-space:pre-line;">${esc(h.texte)}</p>`,
        });
      }
    };
  });

  if (!ro) {
    container.querySelectorAll('.bil-inp').forEach((inp) => {
      let oldSnapshot = inp.value;
      inp.addEventListener('input', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        const row = getOrCreateRow('bilan', y);
        row[f] = parseNum(e.target.value);
        refreshBilanCalculated(container);
        scheduleAutoSave();
      });
      inp.addEventListener('change', (e) => {
        const y = Number(e.target.dataset.year);
        const f = e.target.dataset.field;
        if ((y === 2024 || y === 2025) && state.editHistoUnlocked) {
          recordHistoricalChange({
            tableCible: 'bilan',
            annee: y,
            champ: f,
            serviceLibelle: 'Global Association',
            oldVal: oldSnapshot,
            newVal: e.target.value,
            motif: state.histoMotif || 'Correction historique bilan',
          });
          oldSnapshot = e.target.value;
        }
      });
    });

    const btnHisto = document.getElementById('btn-toggle-histo-bil');
    if (btnHisto) {
      btnHisto.onclick = () => {
        if (state.editHistoUnlocked) {
          state.editHistoUnlocked = false;
          renderBilanTab(container);
        } else {
          promptHistoCorrectionModal((motif) => {
            state.histoMotif = motif;
            state.editHistoUnlocked = true;
            renderBilanTab(container);
          });
        }
      };
    }

    document.getElementById('chk-no-bilan-n1').addEventListener('change', (e) => {
      dos.no_bilan_n1 = e.target.checked;
      scheduleAutoSave();
    });
  }

  document.getElementById('btn-bil-prev').onclick = () => { state.activeTab = 'recettes'; notify('tab'); };
  document.getElementById('btn-bil-next').onclick = () => { state.activeTab = 'declaration'; notify('tab'); };
}
