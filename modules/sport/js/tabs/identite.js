import { isReadOnly, scheduleAutoSave, state } from '../state.js';
import { esc } from '../ui-helpers.js';

export function renderIdentiteTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const dos = state.dossier || {};
  const idj = dos.identite_json || (dos.identite_json = {});
  const bureau = idj.bureau || (idj.bureau = {});

  container.innerHTML = `
    <div class="card">
      <h2>2. Fiche d'identification du club sportif</h2>
      <p class="muted">Complétez les informations spécifiques à votre association sportive (agrément J&S, fédération, effectifs et bureau).</p>

      <div class="grid-3 mt-2">
        <div class="form-group">
          <label>Nom du club / Association</label>
          <input type="text" class="form-control id-inp" data-k="nom_club" value="${esc(idj.nom_club || dos.nom_club || '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>N° Agrément Jeunesse & Sports</label>
          <input type="text" class="form-control id-inp" data-k="agrement_js" value="${esc(idj.agrement_js || '')}" placeholder="Ex: 43-S-..." ${dis}>
        </div>
        <div class="form-group">
          <label>Fédération d'affiliation *</label>
          <input type="text" class="form-control id-inp" data-k="federation" value="${esc(idj.federation || '')}" placeholder="Ex: FFTA, FFME, FFA, FFR, FFN..." ${dis}>
        </div>
        <div class="form-group">
          <label>Nombre d'adhérents</label>
          <input type="number" min="0" class="form-control num id-inp" data-k="nb_adherents" value="${esc(idj.nb_adherents ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Nombre de bénévoles</label>
          <input type="number" min="0" class="form-control num id-inp" data-k="nb_benevoles" value="${esc(idj.nb_benevoles ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Nombre de salariés</label>
          <input type="number" min="0" class="form-control num id-inp" data-k="nb_salaries" value="${esc(idj.nb_salaries ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Site internet</label>
          <input type="url" class="form-control id-inp" data-k="site_web" value="${esc(idj.site_web || '')}" placeholder="https://..." ${dis}>
        </div>
        <div class="form-group">
          <label>Réseaux sociaux</label>
          <input type="text" class="form-control id-inp" data-k="reseaux_sociaux" value="${esc(idj.reseaux_sociaux || '')}" placeholder="Facebook, Instagram..." ${dis}>
        </div>
        <div class="form-group">
          <label>Date de création</label>
          <input type="text" class="form-control id-inp" data-k="date_creation" value="${esc(idj.date_creation || '')}" placeholder="JJ/MM/AAAA" ${dis}>
        </div>
      </div>

      <h3 class="mt-2">Composition du Bureau de l'association</h3>
      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead>
            <tr>
              <th>Fonction</th>
              <th>Nom & Prénom</th>
              <th>Adresse e-mail</th>
              <th>Téléphone</th>
            </tr>
          </thead>
          <tbody>
            ${[
              ['president', 'Président(e)'],
              ['vice_president', 'Vice-président(e)'],
              ['tresorier', 'Trésorier(e)'],
              ['tresorier_adjoint', 'Trésorier(e) adjoint(e)'],
              ['secretaire', 'Secrétaire'],
              ['secretaire_adjoint', 'Secrétaire adjoint(e)'],
            ].map(([key, label]) => {
              const row = bureau[key] || {};
              return `
                <tr>
                  <td><strong>${label}</strong></td>
                  <td><input type="text" class="sp-input bur-inp" data-role="${key}" data-f="nom" value="${esc(row.nom || '')}" ${dis}></td>
                  <td><input type="email" class="sp-input bur-inp" data-role="${key}" data-f="email" value="${esc(row.email || '')}" ${dis}></td>
                  <td><input type="text" class="sp-input bur-inp" data-role="${key}" data-f="tel" value="${esc(row.tel || '')}" ${dis}></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="sheet-nav-footer">
        <button type="button" class="btn btn-outline" id="btn-id-prev">← Notice</button>
        <button type="button" class="btn btn-orange" id="btn-id-next">Étape suivante : 3. Grille d'évaluation →</button>
      </div>
    </div>
  `;

  if (!ro) {
    container.querySelectorAll('.id-inp').forEach((inp) => {
      inp.addEventListener('input', () => {
        idj[inp.dataset.k] = inp.type === 'number' ? (inp.value === '' ? '' : Number(inp.value)) : inp.value;
        scheduleAutoSave();
      });
    });
    container.querySelectorAll('.bur-inp').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (!bureau[inp.dataset.role]) bureau[inp.dataset.role] = {};
        bureau[inp.dataset.role][inp.dataset.f] = inp.value;
        scheduleAutoSave();
      });
    });
  }

  document.getElementById('btn-id-prev').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'notice' }));
  document.getElementById('btn-id-next').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'grille' }));
}
