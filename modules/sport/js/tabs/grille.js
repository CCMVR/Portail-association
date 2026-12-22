import { computeSportScore } from '../calcul-sport.js';
import { DEFAULT_SPORT_BAREME } from '../config.js';
import { isReadOnly, scheduleAutoSave, state } from '../state.js';
import { esc, fmtEuro, fmtNum } from '../ui-helpers.js';

function ensureGrilleStructure(dos) {
  if (!dos.grille_json || typeof dos.grille_json !== 'object') dos.grille_json = {};
  const g = dos.grille_json;
  g.volet1 = g.volet1 || {};
  g.volet2 = g.volet2 || {};
  g.volet2.initiateurs_2a = Array.isArray(g.volet2.initiateurs_2a) ? g.volet2.initiateurs_2a : [];
  g.volet2.federaux_2b = Array.isArray(g.volet2.federaux_2b) ? g.volet2.federaux_2b : [];
  g.volet2.be_non_sal_2c = Array.isArray(g.volet2.be_non_sal_2c) ? g.volet2.be_non_sal_2c : [];
  g.volet2.be_alternance_2d = Array.isArray(g.volet2.be_alternance_2d) ? g.volet2.be_alternance_2d : [];
  g.volet2.be_salaries_2e = Array.isArray(g.volet2.be_salaries_2e) ? g.volet2.be_salaries_2e : [];
  g.volet2.formations_2f = Array.isArray(g.volet2.formations_2f) ? g.volet2.formations_2f : [];
  g.volet3 = g.volet3 || {};
  g.volet3.nouvelles_activites_3a = Array.isArray(g.volet3.nouvelles_activites_3a) ? g.volet3.nouvelles_activites_3a : [];
  g.volet3.materiel_handicap_3b = Array.isArray(g.volet3.materiel_handicap_3b) ? g.volet3.materiel_handicap_3b : [];
  g.volet4 = g.volet4 || {};
  g.volet4.selections_4b = Array.isArray(g.volet4.selections_4b) ? g.volet4.selections_4b : [];
  g.volet5 = g.volet5 || {};
  g.volet6 = g.volet6 || {};
  g.volet7 = g.volet7 || {};
  return g;
}

function updateLiveBar(g, cfg) {
  const res = computeSportScore(g, cfg);
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('kpi-total-pts', `${fmtNum(res.totalPoints)} pts`);
  set('kpi-total-aides', fmtEuro(res.totalAidesDirectes));
  set('kpi-total-est', fmtEuro(res.montantTotal));
  set('v1-pts-badge', `${fmtNum(res.volets.v1)} pts • ${fmtEuro(res.montantsVolets.v1)}`);
  set('v2-pts-badge', `${fmtNum(res.volets.v2)} pts • ${fmtEuro(res.montantsVolets.v2)}`);
  set('v3-pts-badge', `${fmtNum(res.volets.v3)} pts • ${fmtEuro(res.montantsVolets.v3)}`);
  set('v4-pts-badge', `${fmtNum(res.volets.v4)} pts • ${fmtEuro(res.montantsVolets.v4)}`);
  set('v5-pts-badge', `${fmtNum(res.volets.v5)} pts • ${fmtEuro(res.montantsVolets.v5)}`);
  set('v6-pts-badge', `${fmtNum(res.volets.v6)} pts • ${fmtEuro(res.montantsVolets.v6)}`);
  set('v7-pts-badge', `${fmtNum(res.volets.v7)} pts • ${fmtEuro(res.montantsVolets.v7)}`);
  if (res.v1Details) {
    Object.entries(res.v1Details).forEach(([k, d]) => {
      set(`v1-line-${k}`, `${fmtNum(d.pts)} pts (${fmtEuro(d.montant)})`);
    });
  }
  set('v2a-sub-badge', res.aidesConvertiesEnPoints
    ? `${fmtNum(res.pointsAidesDirectes.pts2a)} pts (${fmtEuro(res.aides.aide2a)})`
    : fmtEuro(res.aides.aide2a));
  set('v2e-sub-badge', res.aidesConvertiesEnPoints
    ? `${fmtNum(res.pointsAidesDirectes.pts2e)} pts (${fmtEuro(res.aides.aide2e)})`
    : fmtEuro(res.aides.aide2e));
  set('v3b-sub-badge', res.aidesConvertiesEnPoints
    ? `${fmtNum(res.pointsAidesDirectes.pts3b)} pts (${fmtEuro(res.aides.aide3b)})`
    : fmtEuro(res.aides.aide3b));
}

export function renderGrilleTab(container) {
  const ro = isReadOnly();
  const dis = ro ? 'disabled' : '';
  const dos = state.dossier || {};
  const g = ensureGrilleStructure(dos);
  const cfg = state.config || {};
  const b = { ...DEFAULT_SPORT_BAREME, ...(cfg.bareme_json || {}) };
  const score = computeSportScore(g, cfg);

  const renderDynamicTable = (arrKey, list, cols, addLabel) => `
    <div class="sp-table-wrap">
      <table class="sp-table">
        <thead>
          <tr>
            ${cols.map((c) => `<th>${c.label}</th>`).join('')}
            ${ro ? '' : '<th style="width:42px;"></th>'}
          </tr>
        </thead>
        <tbody>
          ${list.length === 0 ? `<tr><td colspan="${cols.length + (ro ? 0 : 1)}" class="muted text-center">Aucune ligne saisie.</td></tr>` : list.map((row, idx) => `
            <tr>
              ${cols.map((c) => {
                if (c.type === 'checkbox') {
                  return `<td class="text-center"><input type="checkbox" class="dyn-inp" data-arr="${arrKey}" data-idx="${idx}" data-f="${c.key}" ${row[c.key] ? 'checked' : ''} ${dis}></td>`;
                }
                if (c.type === 'select') {
                  return `<td><select class="sp-input dyn-inp" data-arr="${arrKey}" data-idx="${idx}" data-f="${c.key}" ${dis}>${c.options.map((o) => `<option value="${o.v}" ${row[c.key] === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}</select></td>`;
                }
                return `<td><input type="${c.type || 'text'}" ${c.type === 'number' ? 'step="0.5" min="0"' : ''} class="sp-input ${c.type === 'number' ? 'num' : ''} dyn-inp" data-arr="${arrKey}" data-idx="${idx}" data-f="${c.key}" value="${esc(row[c.key] ?? '')}" ${dis}></td>`;
              }).join('')}
              ${ro ? '' : `<td class="text-center"><button type="button" class="btn btn-outline btn-sm btn-del-dyn" data-arr="${arrKey}" data-idx="${idx}">×</button></td>`}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ${ro ? '' : `<button type="button" class="btn btn-outline btn-sm btn-add-dyn mb-1" data-arr="${arrKey}">${addLabel}</button>`}
  `;

  container.innerHTML = `
    <div class="sticky-score-bar">
      <div>
        <strong style="font-size:13.5px;">Grille d'évaluation Sport 2027 (7 Volets)</strong>
        <div class="muted" style="color:#CBD5E1;">Valeur du point : ${fmtEuro(score.valeurPoint)} / pt${score.aidesConvertiesEnPoints ? ' • Toutes les aides sont converties en points' : ''}</div>
      </div>
      <div class="score-kpis">
        <div class="score-kpi"><span>Total Points</span><strong id="kpi-total-pts">${fmtNum(score.totalPoints)} pts</strong></div>
        ${score.aidesConvertiesEnPoints ? '' : `<div class="score-kpi"><span>Aides directes (€)</span><strong id="kpi-total-aides">${fmtEuro(score.totalAidesDirectes)}</strong></div>`}
        <div class="score-kpi highlight"><span>Subvention estimée</span><strong id="kpi-total-est">${fmtEuro(score.montantTotal)}</strong></div>
      </div>
    </div>

    <!-- VOLET 1 -->
    <div class="volet-card">
      <div class="volet-header">
        <h3>1. Aide à la gestion du club — Licences</h3>
        <span class="badge badge-soumis" id="v1-pts-badge">${fmtNum(score.volets.v1)} pts • ${fmtEuro(score.montantsVolets.v1)}</span>
      </div>
      <div class="volet-body">
        <div class="sp-table-wrap">
          <table class="sp-table">
            <thead><tr><th>Catégorie de licence</th><th style="width:130px;">Nombre total</th><th style="width:100px;">Barème</th><th style="width:170px;" class="text-right">Points &amp; Montant</th></tr></thead>
            <tbody>
              <tr>
                <td>Séniors (26 ans et +)</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="seniors_26_59" value="${esc(g.volet1.seniors_26_59 ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_seniors_26_59} pt</td>
                <td class="text-right font-bold" id="v1-line-seniors_26_59">${fmtNum(score.v1Details.seniors_26_59.pts)} pts (${fmtEuro(score.v1Details.seniors_26_59.montant)})</td>
              </tr>
              ${b.activer_seniors_60_plus ? `
                <tr>
                  <td>Séniors 60 ans et + (Sport santé / loisirs)</td>
                  <td><input type="number" min="0" class="sp-input num v1-inp" data-k="seniors_60_plus" value="${esc(g.volet1.seniors_60_plus ?? '')}" ${dis}></td>
                  <td class="text-right muted">${b.pts_seniors_60_plus} pts</td>
                  <td class="text-right font-bold" id="v1-line-seniors_60_plus">${fmtNum(score.v1Details.seniors_60_plus.pts)} pts (${fmtEuro(score.v1Details.seniors_60_plus.montant)})</td>
                </tr>
              ` : ''}
              <tr>
                <td>Adultes (18 à 25 ans)</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="adultes_18_25" value="${esc(g.volet1.adultes_18_25 ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_adultes_18_25} pts</td>
                <td class="text-right font-bold" id="v1-line-adultes_18_25">${fmtNum(score.v1Details.adultes_18_25.pts)} pts (${fmtEuro(score.v1Details.adultes_18_25.montant)})</td>
              </tr>
              <tr>
                <td>Jeunes (7 à 17 ans)</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="jeunes_7_17" value="${esc(g.volet1.jeunes_7_17 ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_jeunes_7_17} pts</td>
                <td class="text-right font-bold" id="v1-line-jeunes_7_17">${fmtNum(score.v1Details.jeunes_7_17.pts)} pts (${fmtEuro(score.v1Details.jeunes_7_17.montant)})</td>
              </tr>
              <tr>
                <td>Enfants (6 ans et moins)</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="enfants_6_moins" value="${esc(g.volet1.enfants_6_moins ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_enfants_6_moins} pts</td>
                <td class="text-right font-bold" id="v1-line-enfants_6_moins">${fmtNum(score.v1Details.enfants_6_moins.pts)} pts (${fmtEuro(score.v1Details.enfants_6_moins.montant)})</td>
              </tr>
              <tr>
                <td>Sport adapté (handicap mental ou psychique) tous âges</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="sport_adapte" value="${esc(g.volet1.sport_adapte ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_sport_adapte} pts</td>
                <td class="text-right font-bold" id="v1-line-sport_adapte">${fmtNum(score.v1Details.sport_adapte.pts)} pts (${fmtEuro(score.v1Details.sport_adapte.montant)})</td>
              </tr>
              <tr>
                <td>Licences « Hors-compétition » (dirigeants, arbitres, bénévoles)</td>
                <td><input type="number" min="0" class="sp-input num v1-inp" data-k="hors_competition" value="${esc(g.volet1.hors_competition ?? '')}" ${dis}></td>
                <td class="text-right muted">${b.pts_hors_competition} pts</td>
                <td class="text-right font-bold" id="v1-line-hors_competition">${fmtNum(score.v1Details.hors_competition.pts)} pts (${fmtEuro(score.v1Details.hors_competition.montant)})</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- VOLET 2 -->
    <div class="volet-card">
      <div class="volet-header">
        <h3>2. Aide à la formation, professionnalisation & structuration</h3>
        <span class="badge badge-soumis" id="v2-pts-badge">${fmtNum(score.volets.v2)} pts • ${fmtEuro(score.montantsVolets.v2)}</span>
      </div>
      <div class="volet-body">
        <div class="flex-between">
          <p class="muted"><strong>2a. Initiateurs et arbitres</strong> (25 % TTC hors frais annexes${score.aidesConvertiesEnPoints ? `, convertis en points à ${fmtEuro(score.valeurPoint)}/pt` : ''})</p>
          <span class="badge badge-brouillon" id="v2a-sub-badge">${score.aidesConvertiesEnPoints ? `${fmtNum(score.pointsAidesDirectes.pts2a)} pts (${fmtEuro(score.aides.aide2a)})` : fmtEuro(score.aides.aide2a)}</span>
        </div>
        ${renderDynamicTable('volet2.initiateurs_2a', g.volet2.initiateurs_2a, [
          { key: 'organisateur', label: 'Organisateur' },
          { key: 'intitule', label: 'Intitulé formation' },
          { key: 'montant_ttc', label: 'Montant TTC (€)', type: 'number' },
        ], '+ Ajouter une formation initiateur/arbitre')}

        <p class="muted mt-1"><strong>2b. Entraîneurs fédéraux & Service Civique</strong> (1 séance/sem = ${b.pts_2b_1_seance} pts, ≥ 2 séances = ${b.pts_2b_2_seances} pts)</p>
        ${renderDynamicTable('volet2.federaux_2b', g.volet2.federaux_2b, [
          { key: 'nom_prenom', label: 'Nom / Prénom' },
          { key: 'diplome', label: 'Diplôme fédéral' },
          { key: 'seances_hebdo', label: 'Séances / sem.', type: 'number' },
        ], '+ Ajouter un entraîneur fédéral')}

        <p class="muted mt-1"><strong>2c. Entraîneurs Brevet d'État non salariés / EPS</strong> (1 séance = ${b.pts_2c_1_seance} pts, 2 séances max = ${b.pts_2c_2_seances} pts)</p>
        ${renderDynamicTable('volet2.be_non_sal_2c', g.volet2.be_non_sal_2c, [
          { key: 'nom_prenom', label: 'Nom / Prénom' },
          { key: 'diplome', label: 'Nature du diplôme' },
          { key: 'seances_hebdo', label: 'Séances / sem.', type: 'number' },
        ], '+ Ajouter un BE non salarié')}

        <p class="muted mt-1"><strong>2d. BE en formation en alternance</strong> (heures/sem × ${b.pts_2d_heure} pts, plafonné à ${b.plafond_2d_heures} h)</p>
        ${renderDynamicTable('volet2.be_alternance_2d', g.volet2.be_alternance_2d, [
          { key: 'nom_prenom', label: 'Nom / Prénom' },
          { key: 'formation', label: 'Nature du BE en cours' },
          { key: 'heures_hebdo', label: 'Heures / sem.', type: 'number' },
        ], '+ Ajouter un alternant BE')}

        <div class="flex-between mt-1">
          <p class="muted"><strong>2e. Entraîneurs Brevet d'État salariés</strong> (heures/mois × 12 × ${b.euro_2e_heure_mois} €, max ${b.plafond_2e_heures_mois} h/mois${score.aidesConvertiesEnPoints ? `, convertis en points` : ''})</p>
          <span class="badge badge-brouillon" id="v2e-sub-badge">${score.aidesConvertiesEnPoints ? `${fmtNum(score.pointsAidesDirectes.pts2e)} pts (${fmtEuro(score.aides.aide2e)})` : fmtEuro(score.aides.aide2e)}</span>
        </div>
        ${renderDynamicTable('volet2.be_salaries_2e', g.volet2.be_salaries_2e, [
          { key: 'nom_prenom', label: 'Nom / Prénom' },
          { key: 'diplome', label: 'Nature du BE' },
          { key: 'heures_mensuelles', label: 'Heures / mois', type: 'number' },
        ], '+ Ajouter un BE salarié')}

        <p class="muted mt-1"><strong>2f. Formation bénévoles & salariés (vie associative)</strong> (${b.pts_2f_formation} pts/formation, max ${b.plafond_2f_formations} par club/an, 1 par personne)</p>
        ${renderDynamicTable('volet2.formations_2f', g.volet2.formations_2f, [
          { key: 'nom_prenom', label: 'Nom / Prénom' },
          { key: 'intitule', label: 'Intitulé formation' },
        ], '+ Ajouter une formation vie associative')}
      </div>
    </div>

    <!-- VOLET 3 -->
    <div class="volet-card">
      <div class="volet-header">
        <h3>3. Initiatives / Actions locales</h3>
        <span class="badge badge-soumis" id="v3-pts-badge">${fmtNum(score.volets.v3)} pts • ${fmtEuro(score.montantsVolets.v3)}</span>
      </div>
      <div class="volet-body">
        <p class="muted"><strong>3a. Nouvelle activité / pratique</strong> (limité à ${b.plafond_3a_activites} : ${b.pts_3a_standard} pts ou ${b.pts_3a_adapte} pts si sport adapté)</p>
        ${renderDynamicTable('volet3.nouvelles_activites_3a', g.volet3.nouvelles_activites_3a, [
          { key: 'nature', label: 'Nature de l’activité' },
          { key: 'public_cible', label: 'Public cible' },
          { key: 'sport_adapte', label: 'Sport adapté ?', type: 'checkbox' },
        ], '+ Ajouter une nouvelle activité')}

        <div class="flex-between mt-1">
          <p class="muted"><strong>3b. Moyens matériels spécifiques au handicap</strong> (20 % TTC, max ${fmtEuro(b.plafond_3b_euro)}${score.aidesConvertiesEnPoints ? `, convertis en points` : ''})</p>
          <span class="badge badge-brouillon" id="v3b-sub-badge">${score.aidesConvertiesEnPoints ? `${fmtNum(score.pointsAidesDirectes.pts3b)} pts (${fmtEuro(score.aides.aide3b)})` : fmtEuro(score.aides.aide3b)}</span>
        </div>
        ${renderDynamicTable('volet3.materiel_handicap_3b', g.volet3.materiel_handicap_3b, [
          { key: 'nature', label: 'Nature de la dépense' },
          { key: 'public_cible', label: 'Public cible' },
          { key: 'montant_ttc', label: 'Montant TTC (€)', type: 'number' },
        ], '+ Ajouter une dépense matériel handicap')}
      </div>
    </div>

    <!-- VOLET 4 -->
    <div class="volet-card">
      <div class="volet-header">
        <h3>4. Valoriser le travail de formation des clubs</h3>
        <span class="badge badge-soumis" id="v4-pts-badge">${fmtNum(score.volets.v4)} pts • ${fmtEuro(score.montantsVolets.v4)}</span>
      </div>
      <div class="volet-body">
        <div class="grid-2 mb-1">
          <div class="form-group">
            <label>4a. Label fédéral école (1 seul label par club)</label>
            <select class="form-control v4-sel" data-k="label_4a" ${dis}>
              <option value="" ${!g.volet4.label_4a ? 'selected' : ''}>Aucun label fédéral</option>
              <option value="bronze" ${g.volet4.label_4a === 'bronze' ? 'selected' : ''}>Bronze / 1* (${b.pts_4a_bronze} pts)</option>
              <option value="argent" ${g.volet4.label_4a === 'argent' ? 'selected' : ''}>Argent / 2** (${b.pts_4a_argent} pts)</option>
              <option value="or" ${g.volet4.label_4a === 'or' ? 'selected' : ''}>Or / 3*** (${b.pts_4a_or} pts)</option>
            </select>
          </div>
          <div class="form-group">
            <label>Intitulé exact du label</label>
            <input type="text" class="form-control v4-inp" data-k="label_4a_nom" value="${esc(g.volet4.label_4a_nom || '')}" ${dis}>
          </div>
        </div>
        <p class="muted"><strong>4b. Sélections des sportifs lors de stages</strong> (Dép = ${b.pts_4b_dep} pts, Ligue AuRA = ${b.pts_4b_aura} pts, Nationale = ${b.pts_4b_nat} pts — 1 sélection/sportif/niveau)</p>
        ${renderDynamicTable('volet4.selections_4b', g.volet4.selections_4b, [
          { key: 'niveau', label: 'Niveau', type: 'select', options: [{ v: 'dep', l: 'Comité Dép. (5 pts)' }, { v: 'aura', l: 'Ligue AuRA (10 pts)' }, { v: 'nat', l: 'Nationale (20 pts)' }] },
          { key: 'nom_prenom', label: 'Nom / Prénom du sportif' },
          { key: 'dates', label: 'Lieu & Dates' },
        ], '+ Ajouter une sélection')}
      </div>
    </div>

    <!-- VOLET 5 & 6 & 7 -->
    <div class="volet-card">
      <div class="volet-header">
        <h3>5. Participation citoyenne du club sur le territoire</h3>
        <span class="badge badge-soumis" id="v5-pts-badge">${fmtNum(score.volets.v5)} pts • ${fmtEuro(score.montantsVolets.v5)}</span>
      </div>
      <div class="volet-body grid-2">
        <label class="flex-gap"><input type="checkbox" class="v5-chk" data-k="forum" ${g.volet5.forum ? 'checked' : ''} ${dis}> Présence aux forums du territoire (${b.pts_5_forum} pts)</label>
        <div class="form-group">
          <label>Animations CCMVR / commune (${b.pts_5_animation} pts / participation)</label>
          <input type="number" min="0" class="form-control num v5-inp" data-k="animations_nb" value="${esc(g.volet5.animations_nb ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Interventions en centre de loisirs (min ${b.min_5_alsh}, ${b.pts_5_alsh} pts/interv.${b.plafond_interventions_alsh ? `, max ${b.plafond_interventions_alsh}` : ''})</label>
          <input type="number" min="0" class="form-control num v5-inp" data-k="alsh_nb" value="${esc(g.volet5.alsh_nb ?? '')}" ${dis}>
        </div>
        <div class="form-group">
          <label>Interventions en école 1er degré (min ${b.min_5_ecole}, ${b.pts_5_ecole} pts/interv.${b.plafond_interventions_ecole ? `, max ${b.plafond_interventions_ecole}` : ''})</label>
          <input type="number" min="0" class="form-control num v5-inp" data-k="ecoles_nb" value="${esc(g.volet5.ecoles_nb ?? '')}" ${dis}>
        </div>
      </div>
    </div>

    <div class="volet-card">
      <div class="volet-header">
        <h3>6. Manifestations sportives & Stages sur la CCMVR</h3>
        <span class="badge badge-soumis" id="v6-pts-badge">${fmtNum(score.volets.v6)} pts • ${fmtEuro(score.montantsVolets.v6)}</span>
      </div>
      <div class="volet-body grid-2">
        <div class="form-group">
          <label>6a. Nombre de stages organisés sur la CCMVR (${b.pts_6a_stage} pts / stage)</label>
          <input type="number" min="0" class="form-control num v6-inp" data-k="stages_nb" value="${esc(g.volet6.stages_nb ?? '')}" ${dis}>
        </div>
        <div>
          <label style="display:block;font-size:12px;font-weight:700;margin-bottom:6px;">6b. Compétitions organisées (max 1 par niveau)</label>
          <div class="flex-gap">
            <label><input type="checkbox" class="v6-chk" data-k="comp_dep" ${g.volet6.comp_dep ? 'checked' : ''} ${dis}> Dép. (${b.pts_6b_dep} pts)</label>
            <label><input type="checkbox" class="v6-chk" data-k="comp_reg" ${g.volet6.comp_reg ? 'checked' : ''} ${dis}> Rég. (${b.pts_6b_reg} pts)</label>
            <label><input type="checkbox" class="v6-chk" data-k="comp_nat" ${g.volet6.comp_nat ? 'checked' : ''} ${dis}> Nat. (${b.pts_6b_nat} pts)</label>
          </div>
        </div>
      </div>
    </div>

    <div class="volet-card">
      <div class="volet-header">
        <h3>7. Mixité sociale (Loi du 4 août 2014 — taux 40 % à 60 %)</h3>
        <span class="badge badge-soumis" id="v7-pts-badge">${fmtNum(score.volets.v7)} pts • ${fmtEuro(score.montantsVolets.v7)}</span>
      </div>
      <div class="volet-body grid-4">
        <div class="form-group"><label>Bureau — Femmes</label><input type="number" min="0" class="form-control num v7-inp" data-k="bureau_femmes" value="${esc(g.volet7.bureau_femmes ?? '')}" ${dis}></div>
        <div class="form-group"><label>Bureau — Hommes</label><input type="number" min="0" class="form-control num v7-inp" data-k="bureau_hommes" value="${esc(g.volet7.bureau_hommes ?? '')}" ${dis}></div>
        <div class="form-group"><label>Encadrants — Femmes</label><input type="number" min="0" class="form-control num v7-inp" data-k="enc_femmes" value="${esc(g.volet7.enc_femmes ?? '')}" ${dis}></div>
        <div class="form-group"><label>Encadrants — Hommes</label><input type="number" min="0" class="form-control num v7-inp" data-k="enc_hommes" value="${esc(g.volet7.enc_hommes ?? '')}" ${dis}></div>
      </div>
    </div>

    <div class="sheet-nav-footer">
      <button type="button" class="btn btn-outline" id="btn-gr-prev">← 2. Fiche Club</button>
      <button type="button" class="btn btn-orange" id="btn-gr-next">Étape suivante : 4. Projet & Budget →</button>
    </div>
  `;

  if (!ro) {
    const refresh = () => { updateLiveBar(g, cfg); scheduleAutoSave(); };
    container.querySelectorAll('.v1-inp').forEach((el) => el.addEventListener('input', () => { g.volet1[el.dataset.k] = Number(el.value) || 0; refresh(); }));
    container.querySelectorAll('.v4-sel, .v4-inp').forEach((el) => el.addEventListener('change', () => { g.volet4[el.dataset.k] = el.value; refresh(); }));
    container.querySelectorAll('.v5-inp').forEach((el) => el.addEventListener('input', () => { g.volet5[el.dataset.k] = Number(el.value) || 0; refresh(); }));
    container.querySelectorAll('.v5-chk').forEach((el) => el.addEventListener('change', () => { g.volet5[el.dataset.k] = el.checked; refresh(); }));
    container.querySelectorAll('.v6-inp').forEach((el) => el.addEventListener('input', () => { g.volet6[el.dataset.k] = Number(el.value) || 0; refresh(); }));
    container.querySelectorAll('.v6-chk').forEach((el) => el.addEventListener('change', () => { g.volet6[el.dataset.k] = el.checked; refresh(); }));
    container.querySelectorAll('.v7-inp').forEach((el) => el.addEventListener('input', () => { g.volet7[el.dataset.k] = Number(el.value) || 0; refresh(); }));

    container.querySelectorAll('.dyn-inp').forEach((el) => {
      const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const [vKey, aKey] = el.dataset.arr.split('.');
        const idx = Number(el.dataset.idx);
        const target = g[vKey][aKey][idx];
        if (!target) return;
        target[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (Number(el.value) || 0) : el.value;
        refresh();
      });
    });

    container.querySelectorAll('.btn-add-dyn').forEach((btn) => {
      btn.onclick = () => {
        const [vKey, aKey] = btn.dataset.arr.split('.');
        g[vKey][aKey].push(aKey === 'selections_4b' ? { niveau: 'dep', nom_prenom: '', dates: '' } : {});
        renderGrilleTab(container);
        scheduleAutoSave();
      };
    });

    container.querySelectorAll('.btn-del-dyn').forEach((btn) => {
      btn.onclick = () => {
        const [vKey, aKey] = btn.dataset.arr.split('.');
        g[vKey][aKey].splice(Number(btn.dataset.idx), 1);
        renderGrilleTab(container);
        scheduleAutoSave();
      };
    });
  }

  document.getElementById('btn-gr-prev').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'identite' }));
  document.getElementById('btn-gr-next').onclick = () => window.dispatchEvent(new CustomEvent('sport-switch-tab', { detail: 'budget' }));
}
