import { SPORT_DOC_TYPES } from '../config.js';
import { canSubmit, getCurrentScore, isReadOnly, scheduleAutoSave, state, submitFinalDossier } from '../state.js';
import { deleteSportDocument, getSportDocumentSignedUrl, uploadSportDocument } from '../supabase-client.js';
import { closeModal, esc, fmtEuro, fmtNum, openModal, showToast } from '../ui-helpers.js';

export function renderDeclarationTab(container) {
  const ro = isReadOnly();
  const submittable = canSubmit();
  const dis = ro ? 'disabled' : '';
  const dos = state.dossier || {};
  const att = dos.attestation_json || (dos.attestation_json = {});
  const docs = state.documents || [];
  const score = getCurrentScore();

  container.innerHTML = `
    <div class="card">
      <h2>5. Pièces justificatives & Attestation sur l'honneur</h2>

      <div class="banner banner-info">
        <strong>Récapitulatif de votre demande 2027 :</strong>
        ${fmtNum(score.totalPoints)} points • Aides directes : ${fmtEuro(score.totalAidesDirectes)} • Estimation grille : <strong>${fmtEuro(score.montantTotal)}</strong>
      </div>

      <h3>Pièces justificatives du dossier Sport</h3>
      <div class="sp-table-wrap">
        <table class="sp-table">
          <thead>
            <tr>
              <th>Type de pièce</th>
              <th>Fichier(s) déposé(s)</th>
              ${ro ? '' : '<th style="width:160px;">Action</th>'}
            </tr>
          </thead>
          <tbody>
            ${SPORT_DOC_TYPES.map((dt) => {
              const matching = docs.filter((d) => d.doc_type === dt.id);
              return `
                <tr>
                  <td>
                    <strong>${esc(dt.label)}</strong>
                    ${dt.required ? '<span class="badge badge-incomplet" style="margin-left:6px;">Requis</span>' : ''}
                  </td>
                  <td>
                    ${matching.length === 0 ? '<span class="muted">Aucun fichier</span>' : matching.map((m) => `
                      <div class="flex-gap" style="margin-bottom:3px;">
                        <span>📎 ${esc(m.file_name)}</span>
                        <button type="button" class="btn btn-outline btn-sm btn-view-doc" data-path="${esc(m.storage_path)}">👁️ Voir</button>
                        ${ro ? '' : `<button type="button" class="btn btn-outline btn-sm btn-del-doc" data-id="${esc(m.id)}">Supprimer</button>`}
                      </div>
                    `).join('')}
                  </td>
                  ${ro ? '' : `
                    <td>
                      <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                        + Joindre PDF/Excel
                        <input type="file" class="hidden doc-file-inp" data-type="${esc(dt.id)}" accept=".pdf,.xlsx,.xls,.doc,.docx,.jpg,.png">
                      </label>
                    </td>
                  `}
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <h3 class="mt-2">Attestation sur l'honneur & Contrat d'Engagement Républicain</h3>
      <div class="card" style="background:#F8FAFC;">
        <div class="grid-2 mb-1">
          <div class="form-group">
            <label>Je soussigné(e) (Nom & Prénom du signataire) *</label>
            <input type="text" class="form-control att-inp" data-k="signataire_nom" value="${esc(att.signataire_nom || dos.identite_json?.president || '')}" ${dis}>
          </div>
          <div class="form-group">
            <label>Fait à (Commune) *</label>
            <input type="text" class="form-control att-inp" data-k="fait_a" value="${esc(att.fait_a || dos.identite_json?.ville || '')}" ${dis}>
          </div>
        </div>
        <label class="flex-gap mb-1"><input type="checkbox" class="att-chk" data-k="certifie_regularite" ${att.certifie_regularite ? 'checked' : ''} ${dis}> Certifie que l'association est régulièrement déclarée, dispose d'une assurance RC et est en règle au regard des obligations fiscales et sociales.</label>
        <label class="flex-gap mb-1"><input type="checkbox" class="att-chk" data-k="certifie_exactitude" ${att.certifie_exactitude ? 'checked' : ''} ${dis}> Certifie exact et sincère l'ensemble des informations, licences et justificatifs transmis.</label>
        <label class="flex-gap"><input type="checkbox" class="att-chk" data-k="certifie_cer" ${att.certifie_cer ? 'checked' : ''} ${dis}> Souscrit au Contrat d'Engagement Républicain (Décret n° 2021-1947) et s'engage à le faire respecter.</label>
      </div>

      ${dos.statut === 'soumis' || dos.statut === 'valide' ? `
        <div class="banner banner-ok">
          ✓ Votre dossier Sport 2027 a bien été transmis au Service Sport et synchronisé dans votre suivi Portail.
        </div>
      ` : ''}

      ${!ro && !submittable ? `
        <div class="banner banner-info">
          ℹ️ Compte secondaire : vous pouvez préparer le dossier et déposer des pièces en brouillon, mais seul le compte principal (ou un compte habilité à soumettre) peut transmettre la demande définitive.
        </div>
      ` : ''}

      <div class="sheet-nav-footer">
        <button type="button" class="btn btn-outline" id="btn-dec-prev">← 4. Projet & Budget</button>
        ${ro ? '' : `<button type="button" class="btn btn-green" id="btn-submit-sport" ${!submittable ? 'disabled title="Réservé au compte principal ou compte habilité à soumettre"' : ''}>🚀 Valider et transmettre définitivement au Service Sport</button>`}
      </div>
    </div>
  `;

  container.querySelectorAll('.btn-view-doc').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const url = await getSportDocumentSignedUrl(btn.dataset.path);
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  });

  if (!ro) {
    container.querySelectorAll('.att-inp').forEach((el) => el.addEventListener('input', () => { att[el.dataset.k] = el.value; scheduleAutoSave(); }));
    container.querySelectorAll('.att-chk').forEach((el) => el.addEventListener('change', () => { att[el.dataset.k] = el.checked; scheduleAutoSave(); }));

    container.querySelectorAll('.doc-file-inp').forEach((inp) => {
      inp.onchange = async () => {
        const file = inp.files?.[0];
        if (!file) return;
        try {
          const row = await uploadSportDocument(dos.id, dos.structure_id || state.portalContext?.structure_id, inp.dataset.type, file);
          state.documents.unshift(row);
          showToast(`Pièce « ${file.name} » ajoutée.`, 'ok');
          renderDeclarationTab(container);
        } catch (err) {
          showToast(err.message, 'err');
        }
      };
    });

    container.querySelectorAll('.btn-del-doc').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await deleteSportDocument(btn.dataset.id);
          state.documents = state.documents.filter((d) => d.id !== btn.dataset.id);
          showToast('Pièce supprimée.', 'info');
          renderDeclarationTab(container);
        } catch (err) {
          showToast(err.message, 'err');
        }
      };
    });

    const subBtn = document.getElementById('btn-submit-sport');
    if (subBtn && submittable) {
      subBtn.onclick = () => {
        if (!att.signataire_nom || !att.certifie_regularite || !att.certifie_exactitude || !att.certifie_cer) {
          showToast('Veuillez compléter le signataire et cocher les 3 attestations sur l’honneur.', 'warn');
          return;
        }
        const missingDocs = SPORT_DOC_TYPES
          .filter((dt) => dt.required && !docs.some((d) => d.doc_type === dt.id))
          .map((dt) => dt.label);
        if (missingDocs.length > 0) {
          showToast(`Pièce(s) requise(s) manquante(s) : ${missingDocs.join(' • ')}`, 'warn');
          return;
        }
        openModal({
          title: 'Confirmer la transmission définitive',
          htmlContent: `
            <p class="muted" style="margin-bottom:14px;">
              Une fois transmis au Service Sport, votre dossier Sport 2027 sera verrouillé pour instruction et synchronisé automatiquement avec votre suivi Portail.
            </p>
            <div class="flex-between">
              <button type="button" class="btn btn-outline" id="mdl-cancel-submit">Annuler</button>
              <button type="button" class="btn btn-green" id="mdl-confirm-submit">🚀 Confirmer et transmettre</button>
            </div>
          `,
        });
        document.getElementById('mdl-cancel-submit').onclick = closeModal;
        document.getElementById('mdl-confirm-submit').onclick = async () => {
          const cBtn = document.getElementById('mdl-confirm-submit');
          if (cBtn) cBtn.disabled = true;
          subBtn.disabled = true;
          try {
            const res = await submitFinalDossier();
            closeModal();
            showToast('Dossier Sport 2027 transmis et synchronisé sur le Portail !', 'ok');
            if (window.parent && window.parent !== window && window.location.origin !== 'null') {
              window.parent.postMessage({ type: 'CCMVR_SPORT_SUBMITTED', portail_dossier_id: res?.portail_dossier_id || null }, window.location.origin);
            }
            renderDeclarationTab(container);
          } catch (err) {
            showToast(err.message, 'err');
            if (cBtn) cBtn.disabled = false;
            subBtn.disabled = false;
          }
        };
      };
    }
  }

  document.getElementById('btn-dec-prev').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'budget' }));
}
