import { simulateDossier2027 } from '../admin/simulateur-2027.js';
import { fmtEuro, fmtNum, parseNum } from '../calcul-compta.js';
import { DECLARATION_ITEMS, SUPPORT_EMAIL } from '../config.js';
import { canSubmitFinal, isReadOnly, notify, recomputeSubventionTotal, scheduleAutoSave, state, submitFinalDossier } from '../state.js';
import { uploadDocument, uploadDocumentAuth } from '../supabase-client.js';
import { esc, formatDocTypeLabel, renderPrintReceipt, showToast } from '../ui-helpers.js';
import { validateDossier } from '../validation.js';

export function renderDeclarationTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const asso = state.data.association;
  const dos = state.data.dossier;
  const services = state.data.services || [];
  dos.declaration = dos.declaration || {};
  const decl = dos.declaration;
  if (!ro && !decl.fait_a && asso.commune) {
    decl.fait_a = asso.commune;
    scheduleAutoSave();
  }

  // Calcul indicatif selon les critères CCMVR 2027 & pré-remplissage modifiable
  const sim = simulateDossier2027({
    dossier: dos,
    services,
    charges: state.data.charges || [],
    recettes: state.data.recettes || [],
    bilans: state.data.bilan || [],
  });
  let didPrefillSubv = false;
  if (!ro && services.length > 0) {
    for (const srv of services) {
      const simRow = sim.services.find((r) => (r.client_key && r.client_key === srv.client_key) || (r.service_id && r.service_id === srv.id));
      if (simRow && simRow.theorique_final !== null && simRow.theorique_final > 0
          && (Number(srv.subvention_demandee) || 0) === 0
          && !srv.details_2027?._subv_user_edited) {
        srv.subvention_demandee = Math.round(simRow.theorique_final);
        didPrefillSubv = true;
      }
    }
    if (didPrefillSubv) {
      recomputeSubventionTotal();
      scheduleAutoSave();
    }
  }

  const docs = state.data.documents || [];
  const totalFmt = fmtNum(Number(dos.subvention_demandee_total) || 0);
  const checkRes = validateDossier(state);

  const docsHtml = docs.length === 0
    ? `<p class="muted">Aucune pièce jointe déposée pour l'instant.</p>`
    : `<ul style="margin:6px 0;padding-left:20px;">
        ${docs.map((d) => `
          <li>
            <span class="badge badge-ok">${esc(formatDocTypeLabel(d))}</span>
            <strong>${esc(d.file_name)}</strong>
            <span class="muted">(${Math.round((d.size_bytes || 0) / 1024)} Ko — déposé le ${new Date(d.uploaded_at).toLocaleDateString('fr-FR')})</span>
          </li>
        `).join('')}
      </ul>`;

  container.innerHTML = `
    ${ro ? `
      <div class="banner banner-ok flex-between">
        <div>
          <strong>Dossier transmis le ${dos.submitted_at ? new Date(dos.submitted_at).toLocaleString('fr-FR') : '—'}.</strong>
          Votre demande est enregistrée et verrouillée en lecture seule.
        </div>
        <button type="button" class="btn btn-primary" id="btn-print-receipt">Télécharger / Imprimer mon récépissé PDF</button>
      </div>
    ` : ''}

    <div class="card mb-2" style="background:#F7F9FD;border-color:var(--xl-blue-strong);">
      <div class="flex-between">
        <div>
          <h3 style="margin:0;">Montant de subvention demandé en 2027 (selon critères CCMVR 2027)</h3>
          <p class="muted" style="margin:4px 0 0;">
            Estimation indicative calculée à partir de vos indicateurs et du bilan saisis (modifiable librement avant transmission ; sous réserve de l'enveloppe handicap, de la trésorerie vérifiée et du vote du Conseil Communautaire).
          </p>
        </div>
        ${!ro && sim.totalTheorique > 0 ? `
          <button type="button" class="btn btn-outline btn-sm" id="btn-apply-sim-subv">Appliquer l'estimation CCMVR 2027</button>
        ` : ''}
      </div>
      <div class="xl-table-wrap mt-1" style="margin-bottom:6px;">
        <table class="xl-table">
          <thead>
            <tr>
              <th>Service</th>
              <th>Référentiel applicable</th>
              <th style="width:170px;">Estimation CCMVR 2027</th>
              <th class="col-orange-head" style="width:190px;">Subvention demandée 2027 (€) *</th>
            </tr>
          </thead>
          <tbody>
            ${services.map((srv) => {
              const simRow = sim.services.find((r) => (r.client_key && r.client_key === srv.client_key) || (r.service_id && r.service_id === srv.id));
              const est = simRow && simRow.theorique_final !== null ? Math.round(simRow.theorique_final) : null;
              return `
                <tr>
                  <td class="lbl-blue-light"><strong>${esc(srv.libelle)}</strong></td>
                  <td class="lbl-blue-light" style="font-size:12px;">${esc(simRow?.methode || 'Instruction CCMVR')}</td>
                  <td class="cell-calc">${est !== null ? fmtEuro(est) : '— (libre)'}</td>
                  <td class="cell-green ${(Number(srv.subvention_demandee) || 0) > 0 ? 'cell-filled' : 'cell-todo'}">
                    <input type="number" step="1" min="0" class="xl-input num decl-subv-inp" data-key="${esc(srv.client_key)}" value="${esc(srv.subvention_demandee ?? 0)}" ${dis}>
                  </td>
                </tr>
              `;
            }).join('')}
            <tr class="row-total-dark">
              <td colspan="2">TOTAL SUBVENTION 2027</td>
              <td style="text-align:right;">${sim.totalTheorique > 0 ? fmtEuro(Math.round(sim.totalTheorique)) : '—'}</td>
              <td style="text-align:right;" id="decl-total-subv-cell">${fmtEuro(Number(dos.subvention_demandee_total) || 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="xl-table-wrap">
      <table class="xl-table">
        <thead>
          <tr>
            <th style="width:180px;">Identité déclarante</th>
            <th>Engagements réglementaires</th>
            <th style="width:70px;">Oui</th>
            <th style="width:70px;">Non</th>
          </tr>
        </thead>
        <tbody>
          <tr class="row-blue-dark">
            <td class="lbl-cell">Je soussigné(e) :</td>
            <td colspan="3" class="lbl-cell">${esc(dos.declarant_nom || '— (à renseigner en Fiche identité)')}</td>
          </tr>
          <tr class="row-blue-dark">
            <td class="lbl-cell">Représentant de l'association :</td>
            <td colspan="3" class="lbl-cell">${esc(asso.nom)} (SIREN ${esc(asso.siren)})</td>
          </tr>

          ${DECLARATION_ITEMS.map((item, idx) => `
            <tr>
              ${idx === 0 ? `<td rowspan="${DECLARATION_ITEMS.length}" class="lbl-blue-dark text-center">Déclare :</td>` : ''}
              <td class="lbl-blue-dark" data-decl-item-text="${item.key}">${esc(item.texte.replace('{MONTANT}', totalFmt))}</td>
              <td class="cell-green text-center">
                <input type="radio" name="decl_${item.key}" class="decl-rad" data-key="${item.key}" value="oui" ${decl[item.key] === 'oui' ? 'checked' : ''} ${dis}>
              </td>
              <td class="cell-green text-center">
                <input type="radio" name="decl_${item.key}" class="decl-rad" data-key="${item.key}" value="non" ${decl[item.key] === 'non' ? 'checked' : ''} ${dis}>
              </td>
            </tr>
          `).join('')}

          <tr>
            <td class="lbl-blue-light">Fait le : *</td>
            <td colspan="3" class="cell-green"><input type="date" class="xl-input" id="decl-date" value="${esc(decl.fait_le || '')}" ${dis}></td>
          </tr>
          <tr>
            <td class="lbl-blue-light">À : *</td>
            <td colspan="3" class="cell-green"><input type="text" class="xl-input" id="decl-lieu" value="${esc(decl.fait_a || asso.commune || '')}" ${dis}></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card mt-2" style="background:#FAFBFD;">
      <h3>Pièces justificatives (RIB obligatoire — max 3 Mo, PDF / JPG / PNG)</h3>
      ${docsHtml}

      ${!ro ? `
        <div class="grid-3 mt-1">
          <div class="form-group">
            <label>Déposer votre RIB * (envoi automatique)</label>
            <input type="file" id="inp-file-rib" accept=".pdf,.jpg,.jpeg,.png" class="form-control form-control-neutral">
          </div>
          <div class="form-group">
            <label>Plaquette comptable (Bilan &amp; CR — optionnel)</label>
            <input type="file" id="inp-file-plaquette" accept=".pdf,.jpg,.jpeg,.png" class="form-control form-control-neutral">
            <span class="muted" style="font-size:11.5px;">PDF/image ≤ 3 Mo (sinon envoyez-la par mail à ${SUPPORT_EMAIL}).</span>
          </div>
          <div class="form-group">
            <label>Autre justificatif (optionnel : handicap, navette, bail…)</label>
            <input type="file" id="inp-file-autre" accept=".pdf,.jpg,.jpeg,.png" class="form-control form-control-neutral">
          </div>
        </div>
        <div id="decl-upload-feedback" class="mt-1"></div>
        <label class="flex-gap mt-1" style="cursor:pointer;">
          <input type="checkbox" id="chk-rib-mail" ${decl.rib_par_mail ? 'checked' : ''}>
          <span>En cas de difficulté ou préférence, j'envoie mon RIB par mail à <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></span>
        </label>
      ` : ''}
    </div>

    ${!ro ? `
      <div class="card mt-2" id="decl-validation-zone">
        <h3>Contrôle de conformité avant transmission</h3>
        <div id="decl-validation-banners">
          ${checkRes.blocking.length > 0 ? `
            <div class="banner banner-danger">
              <strong>Éléments obligatoires manquants (${checkRes.blocking.length}) :</strong>
              <ul style="margin:6px 0 0;padding-left:20px;">
                ${checkRes.blocking.map((b) => `<li>${esc(b.message)}</li>`).join('')}
              </ul>
            </div>
          ` : `
            <div class="banner banner-ok">
              <strong>Tous les contrôles obligatoires sont validés !</strong> Vous pouvez transmettre votre dossier 2027.
            </div>
          `}

          ${checkRes.warnings.length > 0 ? `
            <div class="banner banner-yellow">
              <strong>Points d'attention (non bloquants) :</strong>
              <ul style="margin:6px 0 0;padding-left:20px;">
                ${checkRes.warnings.map((w) => `<li>${esc(w.message)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
          ${!canSubmitFinal() ? `
            <div class="banner banner-yellow mt-1">
              <strong>Compte secondaire (droits restreints) :</strong> vous pouvez préparer le brouillon, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement la demande.
            </div>
          ` : ''}
        </div>

        <div class="sheet-nav-footer">
          <button type="button" class="btn btn-outline" id="btn-decl-prev">← Bilan comptable</button>
          <button type="button" class="btn btn-green" id="btn-submit-final" ${(!checkRes.isValid || !canSubmitFinal()) ? 'disabled' : ''}>
            Valider et transmettre ma demande 2027
          </button>
        </div>
      </div>
    ` : `
      <div class="sheet-nav-footer">
        <button type="button" class="btn btn-outline" id="btn-decl-prev">← Bilan comptable</button>
      </div>
    `}
  `;

  const btnPrint = document.getElementById('btn-print-receipt');
  if (btnPrint) {
    btnPrint.onclick = () => {
      renderPrintReceipt(state.data);
      window.print();
    };
  }

  if (!ro) {
    const updateDeclarationValidationUi = () => {
      const res = validateDossier(state);
      const banners = document.getElementById('decl-validation-banners');
      if (banners) {
        banners.innerHTML = `
          ${res.blocking.length > 0 ? `
            <div class="banner banner-danger">
              <strong>Éléments obligatoires manquants (${res.blocking.length}) :</strong>
              <ul style="margin:6px 0 0;padding-left:20px;">
                ${res.blocking.map((b) => `<li>${esc(b.message)}</li>`).join('')}
              </ul>
            </div>
          ` : `
            <div class="banner banner-ok">
              <strong>Tous les contrôles obligatoires sont validés !</strong> Vous pouvez transmettre votre dossier 2027.
            </div>
          `}
          ${res.warnings.length > 0 ? `
            <div class="banner banner-yellow">
              <strong>Points d'attention (non bloquants) :</strong>
              <ul style="margin:6px 0 0;padding-left:20px;">
                ${res.warnings.map((w) => `<li>${esc(w.message)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
          ${!canSubmitFinal() ? `
            <div class="banner banner-yellow mt-1">
              <strong>Compte secondaire (droits restreints) :</strong> vous pouvez préparer le brouillon, mais seul le compte principal (ou un compte habilité) peut transmettre définitivement la demande.
            </div>
          ` : ''}
        `;
      }
      const btnSub = document.getElementById('btn-submit-final');
      if (btnSub) btnSub.disabled = !res.isValid || !canSubmitFinal();
    };

    const refreshSubvTexts = () => {
      const totCell = document.getElementById('decl-total-subv-cell');
      if (totCell) totCell.textContent = fmtEuro(Number(dos.subvention_demandee_total) || 0);
      const newTotFmt = fmtNum(Number(dos.subvention_demandee_total) || 0);
      for (const item of DECLARATION_ITEMS) {
        const td = container.querySelector(`[data-decl-item-text="${item.key}"]`);
        if (td) td.textContent = item.texte.replace('{MONTANT}', newTotFmt);
      }
      updateDeclarationValidationUi();
    };

    container.querySelectorAll('.decl-subv-inp').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const srv = services.find((s) => s.client_key === e.target.dataset.key);
        if (!srv) return;
        srv.subvention_demandee = parseNum(e.target.value) || 0;
        srv.details_2027 = srv.details_2027 || {};
        srv.details_2027._subv_user_edited = true;
        const td = e.target.closest('td');
        if (td) {
          td.classList.toggle('cell-filled', srv.subvention_demandee > 0);
          td.classList.toggle('cell-todo', srv.subvention_demandee <= 0);
        }
        recomputeSubventionTotal();
        refreshSubvTexts();
        scheduleAutoSave();
      });
    });

    const btnApplySim = document.getElementById('btn-apply-sim-subv');
    if (btnApplySim) {
      btnApplySim.onclick = () => {
        for (const srv of services) {
          const simRow = sim.services.find((r) => (r.client_key && r.client_key === srv.client_key) || (r.service_id && r.service_id === srv.id));
          if (simRow && simRow.theorique_final !== null) {
            srv.subvention_demandee = Math.round(simRow.theorique_final);
            if (srv.details_2027) delete srv.details_2027._subv_user_edited;
          }
        }
        recomputeSubventionTotal();
        scheduleAutoSave();
        renderDeclarationTab(container);
        showToast('Estimation CCMVR 2027 appliquée aux services.', 'ok');
      };
    }

    container.querySelectorAll('.decl-rad').forEach((rad) => {
      rad.addEventListener('change', (e) => {
        dos.declaration = dos.declaration || {};
        dos.declaration[e.target.dataset.key] = e.target.value;
        scheduleAutoSave();
        updateDeclarationValidationUi();
      });
    });

    document.getElementById('decl-date').addEventListener('input', (e) => {
      dos.declaration = dos.declaration || {};
      dos.declaration.fait_le = e.target.value;
      scheduleAutoSave();
      updateDeclarationValidationUi();
    });

    document.getElementById('decl-lieu').addEventListener('input', (e) => {
      dos.declaration = dos.declaration || {};
      dos.declaration.fait_a = e.target.value;
      scheduleAutoSave();
      updateDeclarationValidationUi();
    });

    document.getElementById('chk-rib-mail').addEventListener('change', (e) => {
      dos.declaration = dos.declaration || {};
      dos.declaration.rib_par_mail = e.target.checked;
      scheduleAutoSave();
      updateDeclarationValidationUi();
    });

    const handleUpload = async (inputId, docType, uploadOptions = {}, btnId = null) => {
      const inp = document.getElementById(inputId);
      const fb = document.getElementById('decl-upload-feedback');
      const btn = btnId ? document.getElementById(btnId) : null;
      const origLabel = btn ? btn.textContent : '';
      const file = inp?.files?.[0];
      if (!file) {
        if (fb) fb.innerHTML = `<div class="banner banner-yellow">Sélectionnez d'abord un fichier avant de cliquer sur Envoyer.</div>`;
        showToast('Sélectionnez d’abord un fichier.', 'err');
        return;
      }
      try {
        if (btn) { btn.disabled = true; btn.textContent = 'Envoi…'; }
        if (fb) fb.innerHTML = `<div class="banner banner-info">Envoi du fichier « ${esc(file.name)} » en cours…</div>`;
        showToast('Envoi du fichier en cours...');
        const doc = state.authMode === 'portal'
          ? await uploadDocumentAuth(state.portalStructureId || asso.structure_id, dos.id, docType, file, uploadOptions)
          : await uploadDocument(state.token, dos.id, docType, file, uploadOptions);
        state.data.documents = [doc, ...(state.data.documents || [])];
        showToast('Fichier enregistré avec succès.', 'ok');
        renderDeclarationTab(container);
      } catch (err) {
        if (fb) fb.innerHTML = `<div class="banner banner-danger"><strong>Erreur d'envoi :</strong> ${esc(err.message || err)}</div>`;
        showToast(err.message, 'err');
      } finally {
        if (btn && document.body.contains(btn)) {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      }
    };

    document.getElementById('inp-file-rib').addEventListener('change', () => handleUpload('inp-file-rib', 'rib', {}));
    document.getElementById('inp-file-plaquette').addEventListener('change', () => handleUpload('inp-file-plaquette', 'autre', {
      fileNamePrefix: 'PLAQUETTE_',
      storagePrefix: 'plaquette',
    }));
    document.getElementById('inp-file-autre').addEventListener('change', () => handleUpload('inp-file-autre', 'autre', {}));

    const btnSubmit = document.getElementById('btn-submit-final');
    if (btnSubmit) {
      btnSubmit.onclick = async () => {
        if (!window.confirm("Confirmez-vous la transmission définitive de votre demande de subvention 2027 ? Le dossier sera verrouillé après envoi.")) {
          return;
        }
        try {
          btnSubmit.disabled = true;
          btnSubmit.textContent = 'Transmission en cours...';
          const fresh = await submitFinalDossier();
          showToast('Demande transmise avec succès !', 'ok');
          renderPrintReceipt(fresh);
          renderDeclarationTab(container);
        } catch (err) {
          showToast(err.message, 'err');
          btnSubmit.disabled = false;
          btnSubmit.textContent = 'Valider et transmettre ma demande 2027';
        }
      };
    }
  }

  document.getElementById('btn-decl-prev').onclick = () => { state.activeTab = 'bilan'; notify('tab'); };
}
