import { SERVICE_TYPES } from '../config.js';
import { state, isReadOnly, scheduleAutoSave, recomputeSubventionTotal, notify } from '../state.js';
import { esc, showToast } from '../ui-helpers.js';

function genClientKey(type) {
  return `${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function renderServicesTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const services = state.data.services || [];

  const cardsHtml = SERVICE_TYPES.map((st) => {
    const matching = services.filter((s) => s.type_service === st.type);
    const isChecked = matching.length > 0;

    return `
      <div class="service-choice-card ${isChecked ? 'checked' : ''}">
        <div class="flex-between">
          <label style="display:flex;align-items:flex-start;gap:10px;cursor:${ro ? 'default' : 'pointer'};margin:0;">
            <input type="checkbox" class="srv-cat-toggle" data-type="${st.type}" ${isChecked ? 'checked' : ''} ${dis} style="margin-top:3px;transform:scale(1.2);">
            <div>
              <strong style="font-size:14.5px;color:#142A54;">${esc(st.titre)}</strong>
              <div class="muted">${esc(st.description)}</div>
            </div>
          </label>
          ${!ro && isChecked ? `
            <button type="button" class="btn btn-outline btn-sm btn-add-srv-in-cat" data-type="${st.type}">
              + Ajouter un autre service
            </button>
          ` : ''}
        </div>

        ${isChecked ? `
          <div class="mt-2" style="padding-left:26px;">
            ${matching.map((srv, idx) => `
              <div style="background:#FFFFFF;border:1px solid #C8D4EA;border-radius:6px;padding:10px 12px;margin-bottom:8px;">
                <div class="flex-between">
                  <div style="flex:1;min-width:220px;">
                    <label class="muted" style="font-size:11.5px;">Nom / libellé du service ${matching.length > 1 ? `#${idx + 1}` : ''}</label>
                    <input type="text" class="form-control srv-libelle-input" data-key="${esc(srv.client_key)}" value="${esc(srv.libelle)}" ${dis}>
                  </div>
                  ${!ro && matching.length > 1 ? `
                    <button type="button" class="btn btn-danger btn-sm btn-remove-srv" data-key="${esc(srv.client_key)}" style="margin-top:16px;">Retirer</button>
                  ` : ''}
                </div>

                ${st.type === 'creche' ? `
                  <div class="flex-gap mt-1">
                    <span class="muted"><strong>Régime tarifaire :</strong></span>
                    <label><input type="radio" name="regime_${esc(srv.client_key)}" class="srv-creche-regime" data-key="${esc(srv.client_key)}" value="psu" ${(srv.sous_options?.regime || 'psu') === 'psu' ? 'checked' : ''} ${dis}> Crèche PSU (barème CNAF)</label>
                    <label><input type="radio" name="regime_${esc(srv.client_key)}" class="srv-creche-regime" data-key="${esc(srv.client_key)}" value="paje" ${srv.sous_options?.regime === 'paje' ? 'checked' : ''} ${dis}> Micro-crèche PAJE</label>
                    ${srv.sous_options?.regime === 'paje' ? `
                      <label style="margin-left:10px;">
                        <input type="checkbox" class="srv-paje-caf" data-key="${esc(srv.client_key)}" ${srv.sous_options?.partenaire_caf !== false ? 'checked' : ''} ${dis}> Conventionnée / partenaire CAF
                      </label>
                    ` : ''}
                  </div>
                ` : ''}

                ${st.type === 'periscolaire_mms' ? `
                  <div class="flex-gap mt-1">
                    <span class="muted"><strong>Créneaux assurés :</strong></span>
                    <label><input type="checkbox" class="srv-mms-opt" data-key="${esc(srv.client_key)}" data-slot="matin" ${srv.sous_options?.creneaux_mms?.matin ? 'checked' : ''} ${dis}> Matin</label>
                    <label><input type="checkbox" class="srv-mms-opt" data-key="${esc(srv.client_key)}" data-slot="midi" ${srv.sous_options?.creneaux_mms?.midi ? 'checked' : ''} ${dis}> Midi</label>
                    <label><input type="checkbox" class="srv-mms-opt" data-key="${esc(srv.client_key)}" data-slot="soir" ${srv.sous_options?.creneaux_mms?.soir ? 'checked' : ''} ${dis}> Soir</label>
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="banner banner-yellow">
      <strong>Nouveauté 2027 :</strong> cochez <strong>tous les services</strong> pour lesquels votre association demande une subvention dans ce dossier unique.
      Si votre association porte plusieurs actions distinctes dans une même catégorie (ex. <em>PAEJ</em> et <em>CLAS</em>), cliquez sur <em>« + Ajouter un autre service »</em>.
    </div>

    ${cardsHtml}

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-srv-prev">← Fiche identité</button>
      <button type="button" class="btn btn-green" id="btn-srv-next">Étape suivante : Détails des services →</button>
    </div>
  `;

  if (!ro) {
    container.querySelectorAll('.srv-cat-toggle').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const type = e.target.dataset.type;
        const meta = SERVICE_TYPES.find((t) => t.type === type);
        if (e.target.checked) {
          const newKey = genClientKey(type);
          const sousOpts = {};
          if (type === 'creche') sousOpts.regime = 'psu';
          if (type === 'periscolaire_mms') sousOpts.creneaux_mms = { matin: true, midi: false, soir: true };
          state.data.services.push({
            client_key: newKey,
            ordre: state.data.services.length + 1,
            type_service: type,
            libelle: meta.defaultLibelle,
            sous_options: sousOpts,
            subvention_demandee: 0,
            motivation: '',
            details_2026: {},
            details_2027: {},
            mode_ventilation: 'analytique_reel',
            pourcentage_cle: null,
          });
        } else {
          const toRemove = state.data.services.filter((s) => s.type_service === type);
          const hasData = toRemove.some((s) =>
            (Number(s.subvention_demandee) || 0) > 0 ||
            Boolean((s.motivation || '').trim()) ||
            Object.keys(s.details_2026 || {}).length > 0 ||
            Object.keys(s.details_2027 || {}).length > 0 ||
            state.data.charges.some((c) => c.service_client_key === s.client_key) ||
            state.data.recettes.some((r) => r.service_client_key === s.client_key)
          );
          if (hasData && !window.confirm(`Décocher « ${meta.titre} » supprimera les données saisies sur ce service. Continuer ?`)) {
            e.target.checked = true;
            return;
          }
          const keysToRemove = new Set(toRemove.map((s) => s.client_key));
          state.data.services = state.data.services.filter((s) => s.type_service !== type);
          state.data.charges = state.data.charges.filter((c) => !keysToRemove.has(c.service_client_key));
          state.data.recettes = state.data.recettes.filter((r) => !keysToRemove.has(r.service_client_key));
          recomputeSubventionTotal();
        }
        scheduleAutoSave();
        renderServicesTab(container);
      });
    });

    container.querySelectorAll('.btn-add-srv-in-cat').forEach((btn) => {
      btn.onclick = () => {
        const type = btn.dataset.type;
        const meta = SERVICE_TYPES.find((t) => t.type === type);
        const count = state.data.services.filter((s) => s.type_service === type).length + 1;
        state.data.services.push({
          client_key: genClientKey(type),
          ordre: state.data.services.length + 1,
          type_service: type,
          libelle: `${meta.defaultLibelle} #${count}`,
          sous_options: type === 'creche' ? { regime: 'psu' } : (type === 'periscolaire_mms' ? { creneaux_mms: { matin: true, midi: false, soir: true } } : {}),
          subvention_demandee: 0,
          motivation: '',
          details_2026: {},
          details_2027: {},
          mode_ventilation: 'analytique_reel',
          pourcentage_cle: null,
        });
        scheduleAutoSave();
        renderServicesTab(container);
        showToast('Service supplémentaire ajouté.');
      };
    });

    container.querySelectorAll('.btn-remove-srv').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.key;
        const srv = state.data.services.find((s) => s.client_key === key);
        const hasData = srv && (
          (Number(srv.subvention_demandee) || 0) > 0 ||
          Boolean((srv.motivation || '').trim()) ||
          Object.keys(srv.details_2026 || {}).length > 0 ||
          Object.keys(srv.details_2027 || {}).length > 0 ||
          state.data.charges.some((c) => c.service_client_key === key) ||
          state.data.recettes.some((r) => r.service_client_key === key)
        );
        if (hasData && !window.confirm(`Retirer le service « ${srv.libelle || key} » supprimera ses données saisies. Continuer ?`)) {
          return;
        }
        state.data.services = state.data.services.filter((s) => s.client_key !== key);
        state.data.charges = state.data.charges.filter((c) => c.service_client_key !== key);
        state.data.recettes = state.data.recettes.filter((r) => r.service_client_key !== key);
        recomputeSubventionTotal();
        scheduleAutoSave();
        renderServicesTab(container);
      };
    });

    container.querySelectorAll('.srv-libelle-input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const srv = state.data.services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) srv.libelle = e.target.value;
        scheduleAutoSave();
      });
    });

    container.querySelectorAll('.srv-creche-regime').forEach((rad) => {
      rad.addEventListener('change', (e) => {
        const srv = state.data.services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) {
          srv.sous_options = srv.sous_options || {};
          srv.sous_options.regime = e.target.value;
          if (e.target.value === 'paje' && srv.sous_options.partenaire_caf === undefined) {
            srv.sous_options.partenaire_caf = true;
          }
          scheduleAutoSave();
          renderServicesTab(container);
        }
      });
    });

    container.querySelectorAll('.srv-paje-caf').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const srv = state.data.services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) {
          srv.sous_options = srv.sous_options || {};
          srv.sous_options.partenaire_caf = e.target.checked;
          scheduleAutoSave();
        }
      });
    });

    container.querySelectorAll('.srv-mms-opt').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const srv = state.data.services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) {
          srv.sous_options = srv.sous_options || {};
          srv.sous_options.creneaux_mms = srv.sous_options.creneaux_mms || {};
          srv.sous_options.creneaux_mms[e.target.dataset.slot] = e.target.checked;
          scheduleAutoSave();
        }
      });
    });
  }

  document.getElementById('btn-srv-prev').onclick = () => { state.activeTab = 'identite'; notify('tab'); };
  document.getElementById('btn-srv-next').onclick = () => { state.activeTab = 'details'; notify('tab'); };
}
