import { fmtEuro, parseNum } from '../calcul-compta.js';
import { CAMPAGNE_ANNEE } from '../config.js';
import { state, isReadOnly, scheduleAutoSave, notify, recordHistoricalChange } from '../state.js';
import { esc } from '../ui-helpers.js';

export function renderIdentiteTab(container) {
  const asso = state.data.association;
  const dos = state.data.dossier;
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';

  const histo = dos.subv_ccmvr_histo || {};
  const contacts = dos.declaration?.contacts || {};
  const caList = Array.isArray(dos.membres_ca) ? dos.membres_ca : [];
  const burList = Array.isArray(dos.membres_bureau) ? dos.membres_bureau : [];

  container.innerHTML = `
    <div class="grid-2">
      <div>
        <div class="xl-table-wrap">
          <table class="xl-table">
            <tbody>
              <tr>
                <td class="lbl-blue-light" style="width:52%;">Année de la demande de subvention</td>
                <td class="cell-gray text-center"><strong>${CAMPAGNE_ANNEE}</strong></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Nom de l'association *</td>
                <td class="cell-green"><input type="text" class="xl-input" id="id-nom" value="${esc(asso.nom)}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Commune</td>
                <td class="cell-green"><input type="text" class="xl-input" id="id-commune" value="${esc(asso.commune || '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Mail de contact de l'association *</td>
                <td class="cell-green"><input type="email" class="xl-input" id="id-email" value="${esc(asso.email_contact || '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Téléphone de contact de l'association</td>
                <td class="cell-green"><input type="tel" class="xl-input" id="id-asso-tel" value="${esc(contacts.asso_tel || '')}" placeholder="Ex : 04 71 ..." ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Mail de contact de la présidence</td>
                <td class="cell-green"><input type="email" class="xl-input" id="id-pres-email" value="${esc(contacts.president_email || '')}" placeholder="president@..." ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Téléphone de contact de la présidence</td>
                <td class="cell-green"><input type="tel" class="xl-input" id="id-pres-tel" value="${esc(contacts.president_tel || '')}" placeholder="Ex : 06 ..." ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Nombre de membres minimum dans le CA d'après les statuts</td>
                <td class="cell-green"><input type="number" min="0" class="xl-input num" id="id-min-ca" value="${esc(dos.nb_min_ca_statuts ?? '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">SIREN (identifiant unique de l'association)</td>
                <td class="cell-gray"><strong>${esc(asso.siren)}</strong></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">SIRET du siège (14 chiffres)</td>
                <td class="cell-green"><input type="text" maxlength="14" class="xl-input" id="id-siret" value="${esc(asso.siret_siege || '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Nombre total d'adhérents de l'association</td>
                <td class="cell-green"><input type="number" min="0" class="xl-input num" id="id-adh" value="${esc(dos.nb_adherents ?? '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Nom et Prénom du déclarant *</td>
                <td class="cell-green"><input type="text" class="xl-input" id="id-decl" value="${esc(dos.declarant_nom || '')}" ${dis}></td>
              </tr>
              <tr>
                <td class="lbl-blue-light">Subvention totale demandée à la CCMVR en ${CAMPAGNE_ANNEE}</td>
                <td class="cell-calc" id="id-subv-total-cell">
                  <strong>${fmtEuro(Number(dos.subvention_demandee_total) || 0)}</strong>
                  <div class="muted" style="font-size:11px;font-weight:normal;">(Calculé automatiquement depuis les services)</div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="xl-table-wrap mt-2">
          <table class="xl-table">
            <thead>
              <tr>
                <th style="width:42%;">Historique CCMVR</th>
                <th>BP ${CAMPAGNE_ANNEE}</th>
                <th class="col-green-head">2026</th>
                <th class="col-gray-head">2025</th>
                <th class="col-gray-head">2024</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="lbl-blue-light">Subvention de fonctionnement reçue de la CCMVR (hors AJC)</td>
                <td class="cell-calc">${fmtEuro(Number(dos.subvention_demandee_total) || 0, 0)}</td>
                <td class="cell-green"><input type="text" class="xl-input num histo-subv" data-year="2026" value="${esc(histo['2026'] ?? '')}" ${dis}></td>
                <td class="cell-gray"><input type="text" class="xl-input num histo-subv" data-year="2025" value="${esc(histo['2025'] ?? '')}" ${ro || !state.editHistoUnlocked ? 'disabled' : ''}></td>
                <td class="cell-gray"><input type="text" class="xl-input num histo-subv" data-year="2024" value="${esc(histo['2024'] ?? '')}" ${ro || !state.editHistoUnlocked ? 'disabled' : ''}></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div class="xl-table-wrap">
          <table class="xl-table">
            <thead>
              <tr>
                <th>Membres du Conseil d'Administration</th>
                ${ro ? '' : '<th style="width:46px;"></th>'}
              </tr>
            </thead>
            <tbody id="ca-tbody">
              ${caList.map((m, idx) => `
                <tr>
                  <td class="cell-green"><input type="text" class="xl-input ca-input" data-idx="${idx}" value="${esc(m)}" ${dis}></td>
                  ${ro ? '' : `<td class="text-center"><button type="button" class="btn btn-outline btn-sm btn-del-ca" data-idx="${idx}" title="Supprimer">×</button></td>`}
                </tr>
              `).join('')}
              ${caList.length === 0 ? `<tr><td colspan="2" class="muted text-center">Aucun membre renseigné pour le moment.</td></tr>` : ''}
            </tbody>
          </table>
          ${ro ? '' : `<button type="button" class="btn btn-outline btn-sm mt-1" id="btn-add-ca">+ Ajouter un membre au CA</button>`}
        </div>

        <div class="xl-table-wrap mt-2">
          <table class="xl-table">
            <thead>
              <tr>
                <th>Membres du bureau</th>
                <th>Rôle</th>
                ${ro ? '' : '<th style="width:46px;"></th>'}
              </tr>
            </thead>
            <tbody id="bureau-tbody">
              ${burList.map((b, idx) => `
                <tr>
                  <td class="cell-green"><input type="text" class="xl-input bur-nom" data-idx="${idx}" value="${esc(b.nom || '')}" ${dis}></td>
                  <td class="cell-green"><input type="text" class="xl-input bur-role" data-idx="${idx}" value="${esc(b.role || '')}" placeholder="Président, Trésorier..." ${dis}></td>
                  ${ro ? '' : `<td class="text-center"><button type="button" class="btn btn-outline btn-sm btn-del-bur" data-idx="${idx}" title="Supprimer">×</button></td>`}
                </tr>
              `).join('')}
              ${burList.length === 0 ? `<tr><td colspan="3" class="muted text-center">Aucun membre du bureau renseigné.</td></tr>` : ''}
            </tbody>
          </table>
          ${ro ? '' : `<button type="button" class="btn btn-outline btn-sm mt-1" id="btn-add-bur">+ Ajouter un membre du bureau</button>`}
        </div>
      </div>
    </div>

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-id-prev">← Notice</button>
      <button type="button" class="btn btn-green" id="btn-id-next">Étape suivante : Services →</button>
    </div>
  `;

  if (!ro) {
    const bindVal = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', (e) => { fn(e.target.value); scheduleAutoSave(); });
    };
    bindVal('id-nom', (v) => { asso.nom = v; });
    bindVal('id-commune', (v) => { asso.commune = v; });
    bindVal('id-email', (v) => { asso.email_contact = v.trim(); });
    const ensureContacts = () => {
      dos.declaration = dos.declaration || {};
      dos.declaration.contacts = dos.declaration.contacts || {};
      return dos.declaration.contacts;
    };
    bindVal('id-asso-tel', (v) => { ensureContacts().asso_tel = v.trim(); });
    bindVal('id-pres-email', (v) => { ensureContacts().president_email = v.trim(); });
    bindVal('id-pres-tel', (v) => { ensureContacts().president_tel = v.trim(); });
    bindVal('id-siret', (v) => { asso.siret_siege = v.replace(/\D/g, ''); });
    bindVal('id-min-ca', (v) => { dos.nb_min_ca_statuts = v === '' ? null : parseInt(v, 10); });
    bindVal('id-adh', (v) => { dos.nb_adherents = v === '' ? null : parseInt(v, 10); });
    bindVal('id-decl', (v) => { dos.declarant_nom = v; });

    container.querySelectorAll('.histo-subv').forEach((inp) => {
      let oldSnap = inp.value;
      inp.addEventListener('input', (e) => {
        if (!dos.subv_ccmvr_histo) dos.subv_ccmvr_histo = {};
        dos.subv_ccmvr_histo[e.target.dataset.year] = parseNum(e.target.value);
        scheduleAutoSave();
      });
      inp.addEventListener('change', (e) => {
        const y = Number(e.target.dataset.year);
        if ((y === 2024 || y === 2025) && state.editHistoUnlocked) {
          recordHistoricalChange({
            tableCible: 'dossier_identite',
            annee: y,
            champ: `subv_ccmvr_${y}`,
            serviceLibelle: 'Global Association',
            oldVal: oldSnap,
            newVal: e.target.value,
            motif: state.histoMotif || 'Correction historique subvention CCMVR',
          });
          oldSnap = e.target.value;
        }
      });
    });

    container.querySelectorAll('.ca-input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        caList[Number(e.target.dataset.idx)] = e.target.value;
        dos.membres_ca = caList;
        scheduleAutoSave();
      });
    });
    container.querySelectorAll('.btn-del-ca').forEach((btn) => {
      btn.onclick = () => {
        caList.splice(Number(btn.dataset.idx), 1);
        dos.membres_ca = caList;
        scheduleAutoSave();
        renderIdentiteTab(container);
      };
    });
    const addCa = document.getElementById('btn-add-ca');
    if (addCa) {
      addCa.onclick = () => {
        caList.push('');
        dos.membres_ca = caList;
        renderIdentiteTab(container);
        scheduleAutoSave();
      };
    }

    container.querySelectorAll('.bur-nom').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        burList[Number(e.target.dataset.idx)].nom = e.target.value;
        dos.membres_bureau = burList;
        scheduleAutoSave();
      });
    });
    container.querySelectorAll('.bur-role').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        burList[Number(e.target.dataset.idx)].role = e.target.value;
        dos.membres_bureau = burList;
        scheduleAutoSave();
      });
    });
    container.querySelectorAll('.btn-del-bur').forEach((btn) => {
      btn.onclick = () => {
        burList.splice(Number(btn.dataset.idx), 1);
        dos.membres_bureau = burList;
        scheduleAutoSave();
        renderIdentiteTab(container);
      };
    });
    const addBur = document.getElementById('btn-add-bur');
    if (addBur) {
      addBur.onclick = () => {
        burList.push({ nom: '', role: '' });
        dos.membres_bureau = burList;
        renderIdentiteTab(container);
        scheduleAutoSave();
      };
    }
  }

  document.getElementById('btn-id-prev').onclick = () => { state.activeTab = 'notice'; notify('tab'); };
  document.getElementById('btn-id-next').onclick = () => { state.activeTab = 'services'; notify('tab'); };
}
