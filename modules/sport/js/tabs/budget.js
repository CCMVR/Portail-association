import { getCurrentScore, isReadOnly, scheduleAutoSave, state } from '../state.js';
import { esc, fmtEuro } from '../ui-helpers.js';

export function renderBudgetTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const dos = state.dossier || {};
  const b = dos.budget_json || (dos.budget_json = {});
  const score = getCurrentScore();
  if (!ro && (b.montant_demande === undefined || b.montant_demande === null || b.montant_demande === '') && score.montantTotal > 0) {
    b.montant_demande = score.montantTotal;
  }

  container.innerHTML = `
    <div class="card">
      <h2>4. Projet associatif & Synthèse budgétaire 2027</h2>
      <div class="banner banner-info">
        Estimation indicative issue de votre grille : <strong>${fmtEuro(score.montantTotal)}</strong>
        (${score.totalPoints} pts × ${fmtEuro(score.valeurPoint)} + ${fmtEuro(score.totalAidesDirectes)} d'aides directes).
      </div>

      <div class="form-group">
        <label>Projet du club / Perspectives 2027 *</label>
        <textarea class="form-control b-inp" data-k="projet_club" rows="4" placeholder="Décrivez les actions phares, objectifs sportifs et éducatifs 2027..." ${dis}>${esc(b.projet_club || '')}</textarea>
      </div>

      <div class="grid-3 mt-1">
        <div class="form-group">
          <label>Total Charges réalisées 2026 (€)</label>
          <input type="number" step="0.01" min="0" class="form-control num b-inp" data-k="charges_2026" value="${esc(b.charges_2026 ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Total Produits réalisés 2026 (€)</label>
          <input type="number" step="0.01" min="0" class="form-control num b-inp" data-k="recettes_2026" value="${esc(b.recettes_2026 ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Budget Prévisionnel 2027 équilibré (€)</label>
          <input type="number" step="0.01" min="0" class="form-control num b-inp" data-k="budget_prev_2027" value="${esc(b.budget_prev_2027 ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Subvention CCMVR demandée 2027 (€) *</label>
          <input type="number" step="0.01" min="0" class="form-control num b-inp" data-k="montant_demande" value="${esc(b.montant_demande ?? score.montantTotal)}" ${dis}>
        </div>
        <div class="form-group">
          <label>Autres subventions publiques demandées (€)</label>
          <input type="number" step="0.01" min="0" class="form-control num b-inp" data-k="autres_subv_publiques" value="${esc(b.autres_subv_publiques ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Trésorerie disponible au dernier bilan (€)</label>
          <input type="number" step="0.01" class="form-control num b-inp" data-k="tresorerie" value="${esc(b.tresorerie ?? '')}" ${dis}>
        </div>
      </div>

      <div class="sheet-nav-footer">
        <button type="button" class="btn btn-outline" id="btn-bdg-prev">← 3. Grille d'évaluation</button>
        <button type="button" class="btn btn-orange" id="btn-bdg-next">Étape suivante : 5. Attestation & Dépôt →</button>
      </div>
    </div>
  `;

  if (!ro) {
    container.querySelectorAll('.b-inp').forEach((el) => {
      el.addEventListener('input', () => {
        b[el.dataset.k] = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value;
        scheduleAutoSave();
      });
    });
  }

  document.getElementById('btn-bdg-prev').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'grille' }));
  document.getElementById('btn-bdg-next').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'declaration' }));
}
