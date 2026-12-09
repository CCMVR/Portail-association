import { SUPPORT_EMAIL } from '../config.js';
import { state, notify } from '../state.js';
import { esc } from '../ui-helpers.js';

export function renderNoticeTab(container) {
  const assoName = state.data?.association?.nom || 'votre association';
  container.innerHTML = `
    <div class="banner banner-info">
      <strong>Bienvenue, ${esc(assoName)} !</strong>
      Ce portail remplace l'ancien classeur Excel annuel pour votre demande de subvention <strong>2027</strong> auprès de la CCMVR.
      Vos données s'enregistrent automatiquement en brouillon au fil de la saisie.
    </div>

    <div class="xl-table-wrap">
      <table class="xl-table">
        <thead>
          <tr>
            <th style="width:70px;">Étape</th>
            <th>Consignes d'utilisation du dossier en ligne</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="text-center"><strong>1</strong></td>
            <td>Ce formulaire est à destination des demandes de subvention de fonctionnement annuelles à la <strong>CCMVR</strong> uniquement (campagne <strong>2027</strong>).</td>
          </tr>
          <tr>
            <td class="text-center"><strong>2</strong></td>
            <td><strong>Un seul dossier pour toute l'association :</strong> si vous gérez plusieurs services (ex. Crèche + Périscolaire + Mercredi + Extrascolaire + Ados), déclarez-les tous dans l'onglet <em>Services</em> au lieu d'envoyer plusieurs fichiers.</td>
          </tr>
          <tr>
            <td class="text-center"><strong>3</strong></td>
            <td>Veuillez parcourir chaque onglet les uns après les autres, <strong>dans l'ordre</strong> (barre en haut du dossier) : <em>Fiche identité → Services → Détails → Charges → Recettes → Bilan comptable → Déclaration</em>.</td>
          </tr>
          <tr>
            <td class="text-center"><strong>4</strong></td>
            <td>
              <strong>Code couleur dynamique pour faciliter votre suivi :</strong>
              <div class="grid-2 mt-1">
                <div style="background:var(--xl-todo-bg);border:1px solid var(--xl-todo-border);padding:8px 10px;border-radius:4px;">
                  <strong>Cases orange clair :</strong> Cases à remplir (encore vides).
                </div>
                <div style="background:var(--xl-green-bg);border:1px solid var(--xl-green-border);padding:8px 10px;border-radius:4px;">
                  <strong>Cases vert clair :</strong> Cases complétées (y compris avec la valeur <code>0</code>).
                </div>
                <div style="background:var(--xl-gray-bg);border:1px solid var(--xl-gray-border);padding:8px 10px;border-radius:4px;">
                  <strong>Cases grises :</strong> Données historiques 2025 / 2024 déjà pré-remplies et totaux automatiques (modifiables avec motif si erreur constatée).
                </div>
                <div style="background:var(--xl-blue-dark);border:1px solid var(--xl-blue-strong);padding:8px 10px;border-radius:4px;">
                  <strong>Bleu foncé :</strong> Périmètre global de toute l'association (tous services confondus).
                </div>
                <div style="background:var(--xl-blue-light);border:1px solid var(--xl-blue-border);padding:8px 10px;border-radius:4px;">
                  <strong>Bleu clair :</strong> Détail propre à chaque service subventionné.
                </div>
              </div>
            </td>
          </tr>
          <tr>
            <td class="text-center"><strong>5</strong></td>
            <td>Vous pouvez fermer la page et reprendre plus tard via votre lien personnalisé ou votre couple <em>SIREN + Code d'accès</em>.</td>
          </tr>
          <tr>
            <td class="text-center"><strong>6</strong></td>
            <td>Une fois complété, validez votre demande dans l'onglet <strong>Déclaration</strong> et joignez votre <strong>RIB</strong> (ou adressez-le par mail à <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>). Un récapitulatif PDF horodaté vous sera proposé immédiatement.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="sheet-nav-footer">
      <span class="muted">En cas de question : <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></span>
      <button type="button" class="btn btn-green" id="btn-notice-next">Commencer / Continuer vers Fiche identité →</button>
    </div>
  `;

  document.getElementById('btn-notice-next').onclick = () => {
    state.activeTab = 'identite';
    notify('tab');
  };
}
