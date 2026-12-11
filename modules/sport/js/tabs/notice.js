import { state } from '../state.js';
import { esc } from '../ui-helpers.js';

export function renderNoticeTab(container) {
  const cfg = state.config || {};
  const dateLim = cfg.date_limite ? new Date(cfg.date_limite).toLocaleDateString('fr-FR') : '15 février 2027';
  const dos = state.dossier || {};
  const histo = dos.historique_2026_json || {};

  container.innerHTML = `
    <div class="card">
      <h2>Procédure Demande de Subvention Sport 2027 — CCMVR</h2>
      <p class="muted">
        Ce formulaire dématérialisé remplace l'ancien envoi Framaforms + classeur Excel. Vos saisies s'enregistrent automatiquement en brouillon et seront transmises directement au Service Sport et à la Commission thématique.
      </p>

      ${histo.total_points ? `
        <div class="banner banner-info mt-1">
          <strong>Historique 2026 retrouvé pour ${esc(dos.nom_club)} :</strong>
          ${esc(histo.total_points)} points • Aides directes : ${Number(histo.total_aides_directes || 0).toLocaleString('fr-FR')} €
          ${histo.subvention_2026 ? `• Subvention 2026 : ${Number(histo.subvention_2026).toLocaleString('fr-FR')} €` : ''}
        </div>
      ` : ''}

      <div class="grid-2 mt-2">
        <div class="card" style="margin-bottom:0;background:#F8FAFC;">
          <h3>1. Calendrier & Circuit d'instruction</h3>
          <ul style="padding-left:18px;margin:6px 0;">
            <li><strong>Date limite de dépôt :</strong> ${esc(dateLim)}</li>
            <li><strong>Contrôle administratif :</strong> vérification de complétude des pièces par le Service Sport.</li>
            <li><strong>Instruction & Commission :</strong> calcul automatique sur les 7 volets, proposition soumise à la Commission Sport puis votée au Conseil Communautaire (budget supplémentaire).</li>
            <li><strong>Conventionnement :</strong> suivi et signature électronique directement sur votre espace Portail CCMVR.</li>
          </ul>
        </div>
        <div class="card" style="margin-bottom:0;background:#FFF7ED;border-color:#FED7AA;">
          <h3>2. Seuils légaux & Obligations</h3>
          <ul style="padding-left:18px;margin:6px 0;">
            <li><strong>Cumul annuel ≥ 23 000 € :</strong> visa préalable du Contrôle de Gestion + Convention d'Objectifs et de Moyens obligatoire (Décret n° 2001-495).</li>
            <li><strong>Aides publiques ≥ 153 000 € :</strong> publication et certification des comptes par un Commissaire aux Comptes (Art. L. 612-4 C. com.).</li>
            <li><strong>Contrat d'Engagement Républicain (CER) :</strong> souscription et respect obligatoires (Décret n° 2021-1947).</li>
          </ul>
        </div>
      </div>

      <div class="sheet-nav-footer">
        <span class="muted">Étape 1 sur 5</span>
        <button type="button" class="btn btn-orange" id="btn-notice-next">Commencer : 2. Fiche Club →</button>
      </div>
    </div>
  `;

  document.getElementById('btn-notice-next').onclick = () => {
    window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'identite' }));
  };
}
