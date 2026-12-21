import { calcAdosCreneauxTotal, calcServiceHeuresOuverture } from '../calcul-heures.js';
import { fmtEuro, fmtNum, parseNum } from '../calcul-compta.js';
import { SERVICE_TYPES } from '../config.js';
import { state, isReadOnly, recomputeSubventionTotal, scheduleAutoSave, notify } from '../state.js';
import { esc, showToast } from '../ui-helpers.js';

function getNumField(obj, key) {
  return obj && obj[key] !== undefined && obj[key] !== null ? obj[key] : '';
}

function isFilledVal(v) {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

function renderHoursCalculator(srv, year, ro) {
  const dis = ro ? 'disabled' : '';
  const dObj = year === 2027 ? (srv.details_2027 || {}) : (srv.details_2026 || {});
  const h = dObj.horaires || {};
  const totalAuto = calcServiceHeuresOuverture(srv.type_service, srv.sous_options, dObj);

  if (srv.type_service === 'ados') {
    const creneaux = Array.isArray(dObj.ados_creneaux) ? dObj.ados_creneaux : [];
    const presetTypes = ['Journée vacances', 'Demi-journée', 'Soirée', 'Mercredi / Samedi', 'Séjour / Autre'];
    return `
      <div class="calc-hours-box">
        <div class="flex-between mb-1">
          <h4>Calculateur spécial Accueil Ados — Multi-créneaux (${year === 2027 ? 'Prévisionnel 2027' : 'Réalisé 2026'})</h4>
          <span class="badge badge-info">Total calculé : <strong data-ados-total="${esc(srv.client_key)}_${year}">${fmtNum(totalAuto)} h/an</strong></span>
        </div>
        <div class="xl-table-wrap">
          <table class="xl-table">
            <thead>
              <tr>
                <th>Type de créneau</th>
                <th>Précision (ex. vendredi soir)</th>
                <th>Nb séances / an</th>
                <th>Durée / séance (h)</th>
                <th>Heures annuelles</th>
                ${ro ? '' : '<th style="width:40px;"></th>'}
              </tr>
            </thead>
            <tbody>
              ${creneaux.map((c, idx) => {
                const subTot = (Number(c.nb_seances) || 0) * (Number(c.duree_heures) || 0);
                return `
                  <tr>
                    <td class="cell-green">
                      <select class="xl-input ados-cr-field" data-key="${esc(srv.client_key)}" data-year="${year}" data-idx="${idx}" data-field="type" ${dis}>
                        ${presetTypes.map((pt) => `<option value="${esc(pt)}" ${c.type === pt ? 'selected' : ''}>${esc(pt)}</option>`).join('')}
                      </select>
                    </td>
                    <td class="cell-green"><input type="text" class="xl-input ados-cr-field" data-key="${esc(srv.client_key)}" data-year="${year}" data-idx="${idx}" data-field="libelle" value="${esc(c.libelle || '')}" placeholder="Ex: 1 vendredi sur 2" ${dis}></td>
                    <td class="cell-green"><input type="number" step="0.5" min="0" class="xl-input num ados-cr-field" data-key="${esc(srv.client_key)}" data-year="${year}" data-idx="${idx}" data-field="nb_seances" value="${esc(c.nb_seances ?? '')}" ${dis}></td>
                    <td class="cell-green"><input type="number" step="0.25" min="0" class="xl-input num ados-cr-field" data-key="${esc(srv.client_key)}" data-year="${year}" data-idx="${idx}" data-field="duree_heures" value="${esc(c.duree_heures ?? '')}" ${dis}></td>
                    <td class="cell-calc" data-ados-row="${esc(srv.client_key)}_${year}_${idx}">${fmtNum(subTot)} h</td>
                    ${ro ? '' : `<td class="text-center"><button type="button" class="btn btn-outline btn-sm btn-del-ados-cr" data-key="${esc(srv.client_key)}" data-year="${year}" data-idx="${idx}">×</button></td>`}
                  </tr>
                `;
              }).join('')}
              ${creneaux.length === 0 ? `<tr><td colspan="6" class="muted text-center">Ajoutez vos créneaux (journées vacances, demi-journées, soirées...).</td></tr>` : ''}
            </tbody>
          </table>
        </div>
        ${ro ? '' : `<button type="button" class="btn btn-outline btn-sm btn-add-ados-cr" data-key="${esc(srv.client_key)}" data-year="${year}">+ Ajouter un bloc horaire Ados</button>`}
      </div>
    `;
  }

  if (srv.type_service === 'periscolaire_mms') {
    const slots = srv.sous_options?.creneaux_mms || {};
    const slotDefs = [
      { id: 'matin', label: 'Matin', active: slots.matin },
      { id: 'midi', label: 'Midi', active: slots.midi },
      { id: 'soir', label: 'Soir', active: slots.soir },
    ].filter((x) => x.active);

    return `
      <div class="calc-hours-box">
        <div class="flex-between mb-1">
          <h4>Horaires d'ouverture Périscolaire (${year === 2027 ? 'Prévisionnel 2027' : 'Réalisé 2026'})</h4>
          <span class="badge badge-info">Ouverture calculée : <strong data-h-ouv="${esc(srv.client_key)}_${year}">${fmtNum(totalAuto)} h/an</strong></span>
        </div>
        <div class="grid-3">
          <div class="form-group">
            <label>Jours scolaires / semaine</label>
            <input type="number" step="0.5" min="1" max="5" class="form-control srv-horaire-inp" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="jours_semaine" value="${esc(h.jours_semaine ?? 4)}" ${dis}>
          </div>
          <div class="form-group">
            <label>Semaines fermeture (sur 36 sem.)</label>
            <input type="number" step="1" min="0" max="36" class="form-control srv-horaire-inp" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="semaines_fermeture" value="${esc(h.semaines_fermeture ?? 0)}" ${dis}>
          </div>
        </div>
        <div class="grid-3">
          ${slotDefs.map((sl) => `
            <div style="background:#FFFFFF;border:1px solid #C8D4EA;padding:8px;border-radius:4px;">
              <strong>Créneau ${sl.label}</strong>
              <div class="flex-gap mt-1">
                <input type="text" class="xl-input srv-horaire-inp" style="background:var(--xl-green-bg);border:1px solid var(--xl-green-border);" placeholder="Début (ex: 7h30)" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="${sl.id}_debut" value="${esc(h[sl.id + '_debut'] || '')}" ${dis}>
                <input type="text" class="xl-input srv-horaire-inp" style="background:var(--xl-green-bg);border:1px solid var(--xl-green-border);" placeholder="Fin (ex: 8h45)" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="${sl.id}_fin" value="${esc(h[sl.id + '_fin'] || '')}" ${dis}>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  const baseInfo = srv.type_service === 'periscolaire_mercredi'
    ? { baseSem: 36, fermLabel: 'Mercredis fermés (sur 36)', showJours: false, defFerm: 0, defJours: 1 }
    : srv.type_service === 'extrascolaire'
      ? { baseSem: 16, fermLabel: 'Semaines fermeture vacances (sur 16)', showJours: true, defFerm: 3, defJours: 5 }
      : { baseSem: 52, fermLabel: 'Semaines de fermeture / an (sur 52)', showJours: true, defFerm: 5, defJours: 5 };

  return `
    <div class="calc-hours-box">
      <div class="flex-between mb-1">
        <h4>Horaires d'ouverture au public (${year === 2027 ? 'Prévisionnel 2027' : 'Réalisé 2026'})</h4>
        <span class="badge badge-info">Ouverture calculée : <strong data-h-ouv="${esc(srv.client_key)}_${year}">${fmtNum(totalAuto)} h/an</strong></span>
      </div>
      <div class="grid-3">
        <div class="form-group">
          <label>Heure ouverture (ex: 7h30)</label>
          <input type="text" class="form-control srv-horaire-inp ${isFilledVal(h.ouverture || dObj.h_ouverture) ? 'field-filled' : 'field-todo'}" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="ouverture" value="${esc(h.ouverture || dObj.h_ouverture || '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Heure fermeture (ex: 18h30)</label>
          <input type="text" class="form-control srv-horaire-inp ${isFilledVal(h.fermeture || dObj.h_fermeture) ? 'field-filled' : 'field-todo'}" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="fermeture" value="${esc(h.fermeture || dObj.h_fermeture || '')}" ${dis}>
        </div>
        ${baseInfo.showJours ? `
          <div class="form-group">
            <label>Jours ouverts / semaine</label>
            <input type="number" step="0.5" min="1" max="7" class="form-control srv-horaire-inp" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="jours_semaine" value="${esc(h.jours_semaine ?? baseInfo.defJours)}" ${dis}>
          </div>
        ` : ''}
        <div class="form-group">
          <label>${baseInfo.fermLabel}</label>
          <input type="number" step="1" min="0" max="${baseInfo.baseSem}" class="form-control srv-horaire-inp" data-key="${esc(srv.client_key)}" data-year="${year}" data-hfield="semaines_fermeture" value="${esc(h.semaines_fermeture ?? baseInfo.defFerm)}" ${dis}>
        </div>
      </div>
    </div>
  `;
}

function renderServiceCard(srv, ro) {
  const dis = ro ? 'disabled' : '';
  const meta = SERVICE_TYPES.find((t) => t.type === srv.type_service);
  const d25 = srv.details_2025 || {};
  const d26 = srv.details_2026 || {};
  const d27 = srv.details_2027 || {};

  const row2Cols = (label, field, type = 'number', step = '0.01') => {
    const v25 = getNumField(d25, field);
    const v26 = getNumField(d26, field);
    const v27 = getNumField(d27, field);
    return `
      <tr>
        <td class="lbl-blue-light">${label}</td>
        <td class="cell-gray">${isFilledVal(v25) ? esc(v25) : '—'}</td>
        <td class="cell-green ${isFilledVal(v26) ? 'cell-filled' : 'cell-todo'}"><input type="${type}" ${type === 'number' ? `step="${step}"` : ''} class="xl-input ${type === 'number' ? 'num' : ''} srv-det-inp" data-key="${esc(srv.client_key)}" data-year="2026" data-field="${field}" value="${esc(v26)}" ${dis}></td>
        <td class="cell-green ${isFilledVal(v27) ? 'cell-filled' : 'cell-todo'}"><input type="${type}" ${type === 'number' ? `step="${step}"` : ''} class="xl-input ${type === 'number' ? 'num' : ''} srv-det-inp" data-key="${esc(srv.client_key)}" data-year="2027" data-field="${field}" value="${esc(v27)}" ${dis}></td>
      </tr>
    `;
  };

  const isEnfanceAlsh = ['creche', 'periscolaire_mms', 'periscolaire_mercredi', 'extrascolaire', 'ados'].includes(srv.type_service);
  const mmsSlots = srv.sous_options?.creneaux_mms || {};

  return `
    <div class="scope-rail-layout">
      <div class="scope-rail is-service" title="Service : ${esc(srv.libelle)}">
        <div class="scope-rail-sticky">SERVICE • ${esc(srv.libelle)}</div>
      </div>
      <div class="scope-rail-content">
        <div class="service-detail-card">
      <div class="service-detail-header">
        <div>
          <h3>${esc(srv.libelle)}</h3>
          <span class="muted">${esc(meta ? meta.titre : srv.type_service)}</span>
        </div>
        ${!ro ? `
          <button type="button" class="btn btn-warn btn-sm btn-copy-26-27" data-key="${esc(srv.client_key)}" title="Copier toutes les données du Réalisé 2026 vers le Prévisionnel 2027">
            📋 Pré-remplir le Prévisionnel 2027 à l'identique du Réalisé 2026
          </button>
        ` : ''}
      </div>

      <div class="service-detail-body">
        <div class="form-group">
          <label>Utilisation prévisionnelle et justification spécifique pour ce service</label>
          <textarea class="xl-textarea srv-motiv-inp" data-key="${esc(srv.client_key)}" placeholder="Ex : Répartition salaires, besoins spécifiques 2027, projets..." ${dis}>${esc(srv.motivation || '')}</textarea>
        </div>

        <div class="xl-table-wrap">
          <table class="xl-table">
            <thead>
              <tr>
                <th style="width:43%;">Indicateurs du service</th>
                <th class="col-gray-head" style="width:15%;">Déclaré 2025 (Réf.)</th>
                <th class="col-orange-head" style="width:21%;">Réalisé 2026</th>
                <th class="col-orange-head" style="width:21%;">Prévisionnel 2027</th>
              </tr>
            </thead>
            <tbody>
              ${isEnfanceAlsh || srv.type_service === 'autre_caf' ? row2Cols(srv.type_service === 'creche' ? 'Nombre de places en crèche *' : "Nombre maximum d'enfants accueillis en même temps *", 'jauge_places', 'number', '1') : ''}
              ${row2Cols(srv.type_service === 'classique' ? "Nombre d'adhérents ou usagers concernés" : "Nombre d'enfants / usagers différents accueillis", 'enfants_accueillis', 'number', '1')}
              ${row2Cols('ETP total du service', 'etp_total')}
              ${row2Cols("ETP en présence d'enfants / public", 'etp_presence')}
              ${row2Cols('ETP administratif', 'etp_admin')}
              ${row2Cols('ETP de gestion de structure / direction', 'etp_direction')}
              ${row2Cols('Nombre de salariés permanents (personnes physiques)', 'salaries_perm', 'number', '1')}
              ${row2Cols('Nombre de journées réalisées par des emplois non permanents', 'jours_non_perm', 'number', '0.5')}

              ${srv.type_service === 'creche' ? `
                ${row2Cols("Nombre d'heures de présence enfant facturées *", 'heures_facturees')}
                ${row2Cols("Taux d'occupation (%)", 'taux_occupation')}
              ` : ''}

              ${srv.type_service === 'periscolaire_mms' ? `
                ${mmsSlots.matin ? row2Cols("Heures de présence enfant réalisées : Périscolaire du Matin", 'heures_matin') : ''}
                ${mmsSlots.midi ? row2Cols("Heures de présence enfant réalisées : Périscolaire du Midi", 'heures_midi') : ''}
                ${mmsSlots.soir ? row2Cols("Heures de présence enfant réalisées : Périscolaire du Soir", 'heures_soir') : ''}
                <tr>
                  <td class="lbl-blue-dark">Total heures réalisées Périscolaire (Matin + Midi + Soir)</td>
                  <td class="cell-gray">${d25.heures_realisees !== undefined ? fmtNum(d25.heures_realisees) : '—'}</td>
                  <td class="cell-calc" data-mms-tot="${esc(srv.client_key)}_2026">${fmtNum(d26.heures_realisees)}</td>
                  <td class="cell-calc" data-mms-tot="${esc(srv.client_key)}_2027">${fmtNum(d27.heures_realisees)}</td>
                </tr>
              ` : ''}

              ${['periscolaire_mercredi', 'extrascolaire', 'ados'].includes(srv.type_service) ? row2Cols("Nombre d'heures de présence enfant / jeune réalisées *", 'heures_realisees') : ''}
              ${['extrascolaire', 'ados'].includes(srv.type_service) ? row2Cols('Rémunération moyenne des animateurs en CEE (€/jour ou €/h brut)', 'remuneration_cee') : ''}

              ${isEnfanceAlsh ? `
                ${row2Cols('Heures inclusion handicap — Diagnostic avéré (h)', 'handicap_diag_heures')}
                ${row2Cols('Heures inclusion handicap — En cours de diagnostic (h)', 'handicap_encours_heures')}
                ${row2Cols("Jours de navettes avec chauffeur obligatoires école-structure dans l'année", 'navette_jours', 'number', '1')}
              ` : ''}

              <tr>
                <td class="lbl-blue-light">Type de local utilisé par le service</td>
                <td class="cell-green" colspan="3">
                  <select class="xl-input srv-local-type" data-key="${esc(srv.client_key)}" ${dis}>
                    <option value="public" ${(d27.type_local || 'public') === 'public' ? 'selected' : ''}>Locaux publics mis à disposition gratuitement (EPCI / Commune)</option>
                    <option value="prive" ${d27.type_local === 'prive' ? 'selected' : ''}>Locaux privés (loyers et charges assumés par l'association)</option>
                  </select>
                </td>
              </tr>

              <tr>
                <td class="lbl-blue-light">Remarques / précisions sur ce service</td>
                <td class="cell-gray" style="text-align:left;font-size:12px;">${esc(d25.remarques || '—')}</td>
                <td class="cell-green ${isFilledVal(d26.remarques) ? 'cell-filled' : 'cell-todo'}"><textarea rows="4" class="xl-textarea srv-det-inp" style="min-height:86px;width:100%;resize:vertical;" data-key="${esc(srv.client_key)}" data-year="2026" data-field="remarques" placeholder="Précisions, contexte, remarques 2026..." ${dis}>${esc(d26.remarques || '')}</textarea></td>
                <td class="cell-green ${isFilledVal(d27.remarques) ? 'cell-filled' : 'cell-todo'}"><textarea rows="4" class="xl-textarea srv-det-inp" style="min-height:86px;width:100%;resize:vertical;" data-key="${esc(srv.client_key)}" data-year="2027" data-field="remarques" placeholder="Précisions, contexte, remarques 2027..." ${dis}>${esc(d27.remarques || '')}</textarea></td>
              </tr>
            </tbody>
          </table>
        </div>

        ${renderHoursCalculator(srv, 2026, ro)}
        ${renderHoursCalculator(srv, 2027, ro)}
      </div>
    </div>
      </div>
    </div>
  `;
}

export function renderDetailsTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const dos = state.data.dossier;
  const services = state.data.services || [];
  const rh = dos.rh_globales || {};

  container.innerHTML = `
    <div class="scope-rail-layout">
      <div class="scope-rail is-global" title="Périmètre global de toute l'association">
        <div class="scope-rail-sticky">GLOBAL • TOUS SERVICES</div>
      </div>
      <div class="scope-rail-content">
        <div class="card mb-2" style="background:#F7F9FD;border-color:var(--xl-blue-strong);">
      <div class="flex-between">
        <h3 style="margin:0;">1. Informations générales de l'association (Tous services)</h3>
        <div><strong>Total subvention demandée en 2027 : <span id="det-global-subv">${fmtEuro(Number(dos.subvention_demandee_total) || 0)}</span></strong></div>
      </div>

      <div class="form-group mt-2">
        <label>Motivation globale de la demande de subvention (pourquoi la subvention est demandée, besoins globaux, équilibre financier) *</label>
        <textarea class="xl-textarea" id="det-motiv-glob" placeholder="Expliquez les besoins financiers 2027, l'utilisation prévue des fonds publics..." ${dis}>${esc(dos.motivation_globale || '')}</textarea>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label>Axe(s) principal(aux) du projet associatif — 2026</label>
          <textarea class="xl-textarea" id="det-proj-26" ${dis}>${esc(dos.projet_asso_2026 || '')}</textarea>
        </div>
        <div class="form-group">
          <label>Axe(s) principal(aux) du projet associatif — 2027</label>
          <textarea class="xl-textarea" id="det-proj-27" ${dis}>${esc(dos.projet_asso_2027 || '')}</textarea>
        </div>
      </div>

      <div class="xl-table-wrap">
        <table class="xl-table">
          <thead>
            <tr>
              <th>Mouvements RH sur l'ensemble de la structure</th>
              <th class="col-orange-head">Réalisé 2026</th>
              <th class="col-orange-head">Prévisionnel 2027</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="lbl-blue-dark">Nombre de ruptures conventionnelles sur l'année</td>
              <td class="cell-green ${isFilledVal(rh.ruptures_2026) ? 'cell-filled' : 'cell-todo'}"><input type="number" min="0" step="1" class="xl-input num rh-glob-inp" data-rkey="ruptures_2026" value="${esc(rh.ruptures_2026 ?? '')}" ${dis}></td>
              <td class="cell-green ${isFilledVal(rh.ruptures_2027) ? 'cell-filled' : 'cell-todo'}"><input type="number" min="0" step="1" class="xl-input num rh-glob-inp" data-rkey="ruptures_2027" value="${esc(rh.ruptures_2027 ?? '')}" ${dis}></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
      </div>
    </div>

    ${services.length === 0
      ? `<div class="banner banner-danger">Aucun service sélectionné. Veuillez cocher au moins un service dans l'onglet <strong>Services</strong>.</div>`
      : services.map((s) => renderServiceCard(s, ro)).join('')}

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-det-prev">← Services</button>
      <button type="button" class="btn btn-green" id="btn-det-next">Étape suivante : Charges →</button>
    </div>
  `;

  if (!ro) {
    document.getElementById('det-motiv-glob').addEventListener('input', (e) => { dos.motivation_globale = e.target.value; scheduleAutoSave(); });
    document.getElementById('det-proj-26').addEventListener('input', (e) => { dos.projet_asso_2026 = e.target.value; scheduleAutoSave(); });
    document.getElementById('det-proj-27').addEventListener('input', (e) => { dos.projet_asso_2027 = e.target.value; scheduleAutoSave(); });

    container.querySelectorAll('.rh-glob-inp').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        if (!dos.rh_globales) dos.rh_globales = {};
        dos.rh_globales[e.target.dataset.rkey] = parseNum(e.target.value);
        const td = e.target.closest('td');
        if (td) {
          td.classList.toggle('cell-filled', isFilledVal(e.target.value));
          td.classList.toggle('cell-todo', !isFilledVal(e.target.value));
        }
        scheduleAutoSave();
      });
    });

    container.querySelectorAll('.btn-copy-26-27').forEach((btn) => {
      btn.onclick = () => {
        const srv = services.find((s) => s.client_key === btn.dataset.key);
        if (!srv) return;
        const prev27 = srv.details_2027 || {};
        const clone26 = JSON.parse(JSON.stringify(srv.details_2026 || {}));
        if (prev27._subv_user_edited) clone26._subv_user_edited = true;
        if (prev27.commentaire_charges !== undefined) clone26.commentaire_charges = prev27.commentaire_charges;
        if (prev27.commentaire_recettes !== undefined) clone26.commentaire_recettes = prev27.commentaire_recettes;
        srv.details_2027 = clone26;
        scheduleAutoSave();
        renderDetailsTab(container);
        showToast(`Prévisionnel 2027 de « ${srv.libelle} » pré-rempli à partir du Réalisé 2026.`, 'ok');
      };
    });

    container.querySelectorAll('.srv-motiv-inp').forEach((ta) => {
      ta.addEventListener('input', (e) => {
        const srv = services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) srv.motivation = e.target.value;
        scheduleAutoSave();
      });
    });

    container.querySelectorAll('.srv-local-type').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const srv = services.find((s) => s.client_key === e.target.dataset.key);
        if (srv) {
          srv.details_2027 = srv.details_2027 || {};
          srv.details_2026 = srv.details_2026 || {};
          srv.details_2027.type_local = e.target.value;
          srv.details_2026.type_local = e.target.value;
          scheduleAutoSave();
        }
      });
    });

    container.querySelectorAll('.srv-det-inp').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const { key, year, field } = e.target.dataset;
        const srv = services.find((s) => s.client_key === key);
        if (!srv) return;
        const prop = year === '2027' ? 'details_2027' : 'details_2026';
        srv[prop] = srv[prop] || {};
        srv[prop][field] = e.target.type === 'number' ? parseNum(e.target.value) : e.target.value;
        const td = e.target.closest('td');
        if (td) {
          td.classList.toggle('cell-filled', isFilledVal(e.target.value));
          td.classList.toggle('cell-todo', !isFilledVal(e.target.value));
        }

        if (srv.type_service === 'periscolaire_mms' && ['heures_matin', 'heures_midi', 'heures_soir'].includes(field)) {
          const dY = srv[prop];
          const sum = (Number(dY.heures_matin) || 0) + (Number(dY.heures_midi) || 0) + (Number(dY.heures_soir) || 0);
          dY.heures_realisees = Math.round(sum * 100) / 100;
          const cell = container.querySelector(`[data-mms-tot="${key}_${year}"]`);
          if (cell) cell.textContent = fmtNum(dY.heures_realisees);
        }
        scheduleAutoSave();
      });
    });

    container.querySelectorAll('.srv-horaire-inp').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const { key, year, hfield } = e.target.dataset;
        const srv = services.find((s) => s.client_key === key);
        if (!srv) return;
        const prop = year === '2027' ? 'details_2027' : 'details_2026';
        srv[prop] = srv[prop] || {};
        srv[prop].horaires = srv[prop].horaires || {};
        srv[prop].horaires[hfield] = e.target.type === 'number' ? parseNum(e.target.value) : e.target.value;
        e.target.classList.toggle('field-filled', isFilledVal(e.target.value));
        e.target.classList.toggle('field-todo', !isFilledVal(e.target.value));
        const tot = calcServiceHeuresOuverture(srv.type_service, srv.sous_options, srv[prop]);
        srv[prop].heures_ouverture = tot;
        const badge = container.querySelector(`[data-h-ouv="${key}_${year}"]`);
        if (badge) badge.textContent = `${fmtNum(tot)} h/an`;
        scheduleAutoSave();
      });
    });

    // Multi-créneaux Ados
    container.querySelectorAll('.btn-add-ados-cr').forEach((btn) => {
      btn.onclick = () => {
        const { key, year } = btn.dataset;
        const srv = services.find((s) => s.client_key === key);
        if (!srv) return;
        const prop = year === '2027' ? 'details_2027' : 'details_2026';
        srv[prop] = srv[prop] || {};
        srv[prop].ados_creneaux = srv[prop].ados_creneaux || [];
        srv[prop].ados_creneaux.push({ type: 'Journée vacances', libelle: '', nb_seances: 1, duree_heures: 8 });
        srv[prop].heures_ouverture = calcAdosCreneauxTotal(srv[prop].ados_creneaux);
        scheduleAutoSave();
        renderDetailsTab(container);
      };
    });

    container.querySelectorAll('.btn-del-ados-cr').forEach((btn) => {
      btn.onclick = () => {
        const { key, year, idx } = btn.dataset;
        const srv = services.find((s) => s.client_key === key);
        if (!srv) return;
        const prop = year === '2027' ? 'details_2027' : 'details_2026';
        srv[prop].ados_creneaux.splice(Number(idx), 1);
        srv[prop].heures_ouverture = calcAdosCreneauxTotal(srv[prop].ados_creneaux);
        scheduleAutoSave();
        renderDetailsTab(container);
      };
    });

    container.querySelectorAll('.ados-cr-field').forEach((inp) => {
      const handler = (e) => {
        const { key, year, idx, field } = e.target.dataset;
        const srv = services.find((s) => s.client_key === key);
        if (!srv) return;
        const prop = year === '2027' ? 'details_2027' : 'details_2026';
        const cr = srv[prop].ados_creneaux[Number(idx)];
        cr[field] = e.target.type === 'number' ? parseNum(e.target.value) : e.target.value;
        const rowSub = (Number(cr.nb_seances) || 0) * (Number(cr.duree_heures) || 0);
        const rowEl = container.querySelector(`[data-ados-row="${key}_${year}_${idx}"]`);
        if (rowEl) rowEl.textContent = `${fmtNum(rowSub)} h`;
        const tot = calcAdosCreneauxTotal(srv[prop].ados_creneaux);
        srv[prop].heures_ouverture = tot;
        const totEl = container.querySelector(`[data-ados-total="${key}_${year}"]`);
        if (totEl) totEl.textContent = `${fmtNum(tot)} h/an`;
        scheduleAutoSave();
      };
      inp.addEventListener('input', handler);
      inp.addEventListener('change', handler);
    });
  }

  document.getElementById('btn-det-prev').onclick = () => { state.activeTab = 'services'; notify('tab'); };
  document.getElementById('btn-det-next').onclick = () => { state.activeTab = 'charges'; notify('tab'); };
}
