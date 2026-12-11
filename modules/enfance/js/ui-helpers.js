import { fmtEuro } from './calcul-compta.js';
import { SERVICE_TYPES, STATUT_LABELS } from './config.js';

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDocTypeLabel(doc) {
  if (doc?.doc_type === 'autre' && /^PLAQUETTE_/i.test(doc?.file_name || '')) {
    return 'PLAQUETTE';
  }
  return String(doc?.doc_type || 'autre').toUpperCase();
}

export function showToast(msg, type = 'info') {
  if (typeof window !== 'undefined' && window.parent && window.parent !== window && window.location.origin !== 'null') {
    try {
      window.parent.postMessage({ type: 'CCMVR_ENFANCE_TOAST', msg: String(msg || ''), kind: type }, window.location.origin);
    } catch (_) {}
  }
  const cont = document.getElementById('toast-container');
  if (!cont) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'ok' ? 'toast-ok' : type === 'err' ? 'toast-err' : ''}`;
  el.textContent = msg;
  cont.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4200);
}

export function openModal({ title, htmlContent }) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || !titleEl || !bodyEl) return;
  titleEl.textContent = title;
  bodyEl.innerHTML = htmlContent;
  backdrop.classList.remove('hidden');
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
}

export function promptHistoCorrectionModal(onConfirm) {
  openModal({
    title: "Corriger l'historique pré-rempli (2024 / 2025)",
    htmlContent: `
      <div class="banner banner-yellow">
        Les colonnes grises <strong>2025</strong> et <strong>2024</strong> reprennent vos déclarations précédentes.
        Si vous constatez une erreur (ex. comptes provisoires corrigés par votre expert-comptable),
        indiquez le motif ci-dessous. Chaque modification sera enregistrée dans le journal d'audit pour le contrôleur de gestion.
      </div>
      <div class="form-group">
        <label for="histo-motif-input">Motif de la correction *</label>
        <textarea id="histo-motif-input" class="xl-textarea" placeholder="Ex : Mise à jour suite au bilan définitif certifié du cabinet comptable..."></textarea>
      </div>
      <div class="flex-between mt-2">
        <button type="button" class="btn btn-outline" id="btn-cancel-histo">Annuler</button>
        <button type="button" class="btn btn-warn" id="btn-confirm-histo">Déverrouiller les colonnes 2024 / 2025</button>
      </div>
    `,
  });
  document.getElementById('btn-cancel-histo').onclick = closeModal;
  document.getElementById('btn-confirm-histo').onclick = () => {
    const motif = document.getElementById('histo-motif-input').value.trim();
    if (motif.length < 4) {
      showToast('Veuillez préciser un motif (minimum 4 caractères).', 'err');
      return;
    }
    closeModal();
    onConfirm(motif);
  };
}

export function updateFieldCompletionStyle(el, root = document) {
  if (!el || el.disabled || el.readOnly) return;
  if (el.classList.contains('form-control-neutral')) return;

  if (el.type === 'radio' && el.name) {
    const group = Array.from(root.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`));
    const hasChecked = group.some((r) => r.checked);
    group.forEach((r) => {
      const td = r.closest('td.cell-green');
      if (td) {
        td.classList.toggle('cell-filled', hasChecked);
        td.classList.toggle('cell-todo', !hasChecked);
      }
    });
    return;
  }

  if (el.type === 'checkbox' || el.type === 'file') return;

  const rawStr = String(el.value ?? '').trim();
  let isFilled = rawStr !== '';
  if (isFilled && (el.classList.contains('num') || el.type === 'number')) {
    const cleanedNum = rawStr.replace(/\u202f|\u00a0|\s/g, '').replace('€', '').replace(',', '.');
    isFilled = cleanedNum !== '' && Number.isFinite(Number(cleanedNum));
  }
  const td = el.closest('td');
  if (td && td.classList.contains('cell-green') && !td.classList.contains('cell-gray') && !td.classList.contains('is-editable-histo')) {
    td.classList.toggle('cell-filled', isFilled);
    td.classList.toggle('cell-todo', !isFilled);
    return;
  }

  if (el.classList.contains('form-control') || el.classList.contains('xl-textarea')) {
    el.classList.toggle('field-filled', isFilled);
    el.classList.toggle('field-todo', !isFilled);
  }
}

export function applyCompletionStyling(root) {
  if (!root) return;
  const fields = root.querySelectorAll('input, textarea, select');
  fields.forEach((el) => updateFieldCompletionStyle(el, root));
}

export function renderPrintReceipt(data) {
  const container = document.getElementById('print-receipt-area');
  if (!container || !data) return;
  const a = data.association || {};
  const d = data.dossier || {};
  const srvs = data.services || [];
  const docs = data.documents || [];
  const submittedStr = d.submitted_at
    ? new Date(d.submitted_at).toLocaleString('fr-FR')
    : new Date().toLocaleString('fr-FR');

  const srvRows = srvs.map((s) => {
    const meta = SERVICE_TYPES.find((t) => t.type === s.type_service);
    return `
      <tr>
        <td>${esc(s.libelle)}</td>
        <td>${esc(meta ? meta.titre : s.type_service)}</td>
        <td class="text-right">${fmtEuro(Number(s.subvention_demandee) || 0)}</td>
      </tr>
    `;
  }).join('');

  container.innerHTML = `
    <div class="receipt-header">
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="./assets/logo.png" alt="Logo CCMVR">
        <div>
          <strong style="font-size:15px;color:#3D3566;">Communauté de Communes Marches du Velay Rochebaron</strong><br>
          <span>Récépissé de demande de subvention de fonctionnement — Campagne 2027</span>
        </div>
      </div>
      <div style="text-align:right;">
        <strong>Statut :</strong> ${esc(STATUT_LABELS[d.statut] || d.statut)}<br>
        <strong>Horodatage :</strong> ${esc(submittedStr)}
      </div>
    </div>

    <div class="receipt-section">
      <h3>1. Identification de l'association</h3>
      <table class="receipt-table">
        <tr><th>Nom de l'association</th><td>${esc(a.nom)}</td><th>SIREN</th><td>${esc(a.siren)}</td></tr>
        <tr><th>SIRET siège</th><td>${esc(a.siret_siege || '—')}</td><th>Commune</th><td>${esc(a.commune || '—')}</td></tr>
        <tr><th>Contact association</th><td>${esc(a.email_contact || '—')}${d.declaration?.contacts?.asso_tel ? ` / ${esc(d.declaration.contacts.asso_tel)}` : ''}</td><th>Contact présidence</th><td>${esc(d.declaration?.contacts?.president_email || '—')}${d.declaration?.contacts?.president_tel ? ` / ${esc(d.declaration.contacts.president_tel)}` : ''}</td></tr>
        <tr><th>Déclarant</th><td>${esc(d.declarant_nom)}</td><th>Parcours</th><td>${d.parcours === 'cerfa' ? 'Dépôt CERFA' : 'Formulaire complet en ligne'}</td></tr>
        <tr><th>Total demandé 2027</th><td colspan="3"><strong>${fmtEuro(Number(d.subvention_demandee_total) || 0)}</strong></td></tr>
      </table>
    </div>

    ${srvs.length > 0 ? `
      <div class="receipt-section">
        <h3>2. Services déclarés pour 2027</h3>
        <table class="receipt-table">
          <thead><tr><th>Service</th><th>Catégorie</th><th class="text-right">Subvention demandée 2027</th></tr></thead>
          <tbody>${srvRows}</tbody>
        </table>
      </div>
    ` : ''}

    <div class="receipt-section">
      <h3>3. Pièces justificatives & Déclaration</h3>
      <table class="receipt-table">
        <tr><th>Documents déposés</th><td>${docs.length > 0 ? docs.map((doc) => esc(`${formatDocTypeLabel(doc)} : ${doc.file_name}`)).join('<br>') : 'Aucun fichier téléversé'}</td></tr>
        <tr><th>Envoi RIB par mail</th><td>${d.declaration?.rib_par_mail ? 'Oui (envoi par mail déclaré)' : 'Non'}</td></tr>
        <tr><th>Fait le / À</th><td>${esc(d.declaration?.fait_le || '—')} à ${esc(d.declaration?.fait_a || '—')}</td></tr>
      </table>
    </div>
  `;
}
