import { fmtEuro, parseNum } from '../calcul-compta.js';
import { SUPPORT_EMAIL } from '../config.js';
import { canSubmitFinal, flushSave, isReadOnly, notify, scheduleAutoSave, state, submitFinalDossier } from '../state.js';
import { uploadDocument, uploadDocumentAuth } from '../supabase-client.js';
import { esc, formatDocTypeLabel, renderPrintReceipt, showToast } from '../ui-helpers.js';
import { validateDossier } from '../validation.js';

export function renderCerfaFlow(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const asso = state.data.association;
  const dos = state.data.dossier;
  const decl = dos.declaration || {};
  const docs = state.data.documents || [];
  const checkRes = validateDossier(state);

  container.innerHTML = `
    <div class="card">
      <div class="flex-between mb-2">
        <div>
          <h2 style="margin:0;">Parcours Simplifié — Dépôt CERFA 12156*06</h2>
          <p class="muted" style="margin:4px 0 0;">Réservé aux associations non conventionnées CAF souhaitant déposer leur dossier CERFA légal.</p>
        </div>
        ${!ro ? `<button type="button" class="btn btn-outline btn-sm" id="btn-switch-online">Basculer vers le formulaire en ligne complet</button>` : ''}
      </div>

      ${ro ? `
        <div class="banner banner-ok flex-between">
          <div>
            <strong>Dossier CERFA transmis le ${dos.submitted_at ? new Date(dos.submitted_at).toLocaleString('fr-FR') : '—'}.</strong>
            Votre dépôt est enregistré et verrouillé.
          </div>
          <button type="button" class="btn btn-primary" id="btn-cerfa-print">Télécharger / Imprimer mon récépissé PDF</button>
        </div>
      ` : ''}

      <div class="grid-2">
        <div class="form-group">
          <label>Nom de l'association *</label>
          <input type="text" class="form-control" id="c-nom" value="${esc(asso.nom)}" ${dis}>
        </div>
        <div class="form-group">
          <label>SIREN / SIRET</label>
          <input type="text" class="form-control" value="${esc(asso.siren)} ${asso.siret_siege ? '/ ' + esc(asso.siret_siege) : ''}" disabled>
        </div>
        <div class="form-group">
          <label>Email de contact *</label>
          <input type="email" class="form-control" id="c-email" value="${esc(asso.email_contact || '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Nom et Prénom du déclarant *</label>
          <input type="text" class="form-control" id="c-decl" value="${esc(dos.declarant_nom || '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Subvention demandée à la CCMVR en 2027 (€) *</label>
          <input type="number" step="0.01" min="0" class="form-control num" id="c-subv" value="${esc(dos.subvention_demandee_total ?? 0)}" ${dis}>
        </div>
        <div class="form-group">
          <label>Commune</label>
          <input type="text" class="form-control" id="c-commune" value="${esc(asso.commune || '')}" ${dis}>
        </div>
      </div>

      <div class="form-group">
        <label>Résumé / objet de la demande (optionnel)</label>
        <textarea class="xl-textarea" id="c-motiv" ${dis}>${esc(dos.motivation_globale || '')}</textarea>
      </div>

      <div class="card mt-2" style="background:#FAFBFD;">
        <h3>Dépôt des pièces (max 3 Mo/fichier — PDF / JPG / PNG)</h3>
        ${docs.length > 0 ? `
          <ul>${docs.map((d) => `<li><strong>${esc(formatDocTypeLabel(d))}</strong> : ${esc(d.file_name)}</li>`).join('')}</ul>
        ` : `<p class="muted">Aucun document déposé pour l'instant.</p>`}

        ${!ro ? `
          <div class="grid-3 mt-1">
            <div class="form-group">
              <label>Formulaire CERFA 12156*06 (PDF) *</label>
              <div class="flex-gap">
                <input type="file" id="c-file-cerfa" accept=".pdf,.jpg,.jpeg,.png" class="form-control form-control-neutral">
                <button type="button" class="btn btn-primary btn-sm" id="c-btn-up-cerfa">Envoyer CERFA</button>
              </div>
            </div>
            <div class="form-group" id="c-rib-upload-group">
              <label>RIB de l'association *</label>
              <div class="flex-gap">
                <input type="file" id="c-file-rib" accept=".pdf,.jpg,.jpeg,.png" ${decl.rib_par_mail ? 'disabled' : ''} class="form-control form-control-neutral">
                <button type="button" class="btn btn-primary btn-sm" id="c-btn-up-rib" ${decl.rib_par_mail ? 'disabled' : ''}>Envoyer RIB</button>
              </div>
            </div>
            <div class="form-group">
              <label>Plaquette comptable (Bilan &amp; CR, si disponible — optionnel)</label>
              <div class="flex-gap">
                <input type="file" id="c-file-plaquette" accept=".pdf,.jpg,.jpeg,.png" class="form-control form-control-neutral">
                <button type="button" class="btn btn-outline btn-sm" id="c-btn-up-plaquette">Envoyer Plaquette</button>
              </div>
            </div>
          </div>
          <label class="flex-gap mt-1" style="cursor:pointer;">
            <input type="checkbox" id="c-chk-rib-mail" ${decl.rib_par_mail ? 'checked' : ''}>
            <span>J'envoie mon RIB par mail à <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></span>
          </label>
        ` : ''}
      </div>

      ${!ro ? `
        <div class="mt-2" id="c-validation-zone">
          ${checkRes.blocking.length > 0 ? `
            <div class="banner banner-danger">
              <strong>Éléments manquants avant envoi :</strong>
              <ul style="margin:6px 0 0;padding-left:20px;">
                ${checkRes.blocking.map((b) => `<li>${esc(b.message)}</li>`).join('')}
              </ul>
            </div>
          ` : `
            <div class="banner banner-ok">Dossier CERFA complet (${fmtEuro(Number(dos.subvention_demandee_total) || 0)}). Prêt à être transmis.</div>
          `}
          ${!canSubmitFinal() ? `
            <div class="banner banner-yellow">
              <strong>Compte secondaire (droits restreints) :</strong> vous pouvez préparer le brouillon CERFA, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement le dossier.
            </div>
          ` : ''}
          <div class="flex-between">
            <span class="muted">En validant, vous attestez l'exactitude des informations transmises.</span>
            <button type="button" class="btn btn-green" id="c-btn-submit" ${(!checkRes.isValid || !canSubmitFinal()) ? 'disabled' : ''}>Transmettre mon dossier CERFA</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;

  const btnPrint = document.getElementById('btn-cerfa-print');
  if (btnPrint) {
    btnPrint.onclick = () => {
      renderPrintReceipt(state.data);
      window.print();
    };
  }

  if (!ro) {
    const updateCerfaValidationUi = () => {
      const res = validateDossier(state);
      const valZone = document.getElementById('c-validation-zone');
      if (valZone) {
        const bannerEl = valZone.querySelector('.banner');
        if (bannerEl) {
          if (res.blocking.length > 0) {
            bannerEl.className = 'banner banner-danger';
            bannerEl.innerHTML = `<strong>Éléments manquants avant envoi :</strong><ul style="margin:6px 0 0;padding-left:20px;">${res.blocking.map((b) => `<li>${esc(b.message)}</li>`).join('')}</ul>`;
          } else {
            bannerEl.className = 'banner banner-ok';
            bannerEl.innerHTML = `Dossier CERFA complet (${fmtEuro(Number(dos.subvention_demandee_total) || 0)}). Prêt à être transmis.`;
          }
        }
      }
      const btnSub = document.getElementById('c-btn-submit');
      if (btnSub) btnSub.disabled = !res.isValid || !canSubmitFinal();
    };

    const btnSwitch = document.getElementById('btn-switch-online');
    if (btnSwitch) {
      btnSwitch.onclick = async () => {
        try {
          dos.parcours = 'en_ligne';
          await flushSave();
          state.activeTab = 'notice';
          notify('tab');
        } catch (err) {
          showToast(err.message || 'Impossible de basculer de parcours.', 'err');
        }
      };
    }

    document.getElementById('c-nom').addEventListener('input', (e) => { asso.nom = e.target.value; scheduleAutoSave(); updateCerfaValidationUi(); });
    document.getElementById('c-email').addEventListener('input', (e) => { asso.email_contact = e.target.value.trim(); scheduleAutoSave(); updateCerfaValidationUi(); });
    document.getElementById('c-commune').addEventListener('input', (e) => { asso.commune = e.target.value; scheduleAutoSave(); updateCerfaValidationUi(); });
    document.getElementById('c-decl').addEventListener('input', (e) => { dos.declarant_nom = e.target.value; scheduleAutoSave(); updateCerfaValidationUi(); });
    document.getElementById('c-subv').addEventListener('input', (e) => {
      dos.subvention_demandee_total = parseNum(e.target.value) || 0;
      scheduleAutoSave();
      updateCerfaValidationUi();
    });
    document.getElementById('c-motiv').addEventListener('input', (e) => { dos.motivation_globale = e.target.value; scheduleAutoSave(); });
    document.getElementById('c-chk-rib-mail').addEventListener('change', (e) => {
      dos.declaration = dos.declaration || {};
      dos.declaration.rib_par_mail = e.target.checked;
      scheduleAutoSave();
      const ribFile = document.getElementById('c-file-rib');
      const ribBtn = document.getElementById('c-btn-up-rib');
      if (ribFile) ribFile.disabled = e.target.checked;
      if (ribBtn) ribBtn.disabled = e.target.checked;
      updateCerfaValidationUi();
    });

    const uploadFn = async (inpId, dtype, uploadOptions = {}) => {
      const file = document.getElementById(inpId)?.files?.[0];
      if (!file) return showToast('Sélectionnez un fichier.', 'err');
      try {
        showToast('Envoi en cours...');
        const doc = state.authMode === 'portal'
          ? await uploadDocumentAuth(state.portalStructureId || asso.structure_id, dos.id, dtype, file, uploadOptions)
          : await uploadDocument(state.token, dos.id, dtype, file, uploadOptions);
        state.data.documents = [doc, ...(state.data.documents || [])];
        showToast('Document enregistré.', 'ok');
        renderCerfaFlow(container);
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
    document.getElementById('c-btn-up-cerfa').onclick = () => uploadFn('c-file-cerfa', 'cerfa');
    document.getElementById('c-btn-up-rib').onclick = () => uploadFn('c-file-rib', 'rib');
    document.getElementById('c-btn-up-plaquette').onclick = () => uploadFn('c-file-plaquette', 'autre', {
      fileNamePrefix: 'PLAQUETTE_',
      storagePrefix: 'plaquette',
    });

    document.getElementById('c-btn-submit').onclick = async () => {
      if (!window.confirm('Confirmer la transmission définitive de votre dossier CERFA ?')) return;
      try {
        dos.declaration = dos.declaration || {};
        if (!dos.declaration.fait_le) dos.declaration.fait_le = new Date().toISOString().slice(0, 10);
        if (!dos.declaration.fait_a) dos.declaration.fait_a = asso.commune || 'CCMVR';
        const fresh = await submitFinalDossier();
        showToast('Dossier CERFA transmis avec succès !', 'ok');
        renderPrintReceipt(fresh);
        renderCerfaFlow(container);
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  }
}
