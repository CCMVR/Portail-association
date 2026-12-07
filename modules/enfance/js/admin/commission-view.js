import { fmtEuro, parseNum } from '../calcul-compta.js';
import { STATUT_LABELS } from '../config.js';
import { esc } from '../ui-helpers.js';
import { simulateDossier2027 } from './simulateur-2027.js';

const commissionFilterState = {
  commune: 'all',
  serviceType: 'all',
  tresoAlert: 'all',
  sortBy: 'demandee_desc',
};

function getSubv2026(bundle) {
  const histo = bundle.dossier?.subv_ccmvr_histo || {};
  const vH = parseNum(histo['2026'] ?? histo.y2026);
  if (vH !== null) return vH;
  const r26 = (bundle.recettes || []).find((r) => !r.service_id && Number(r.annee) === 2026);
  return parseNum(r26?.r74_ccmvr) || 0;
}

function getServiceCategoryBucket(bundle) {
  const srvs = bundle.services || [];
  if (bundle.dossier?.parcours === 'cerfa' && srvs.length === 0) return 'classique';
  if (srvs.some((s) => s.type_service === 'creche')) return 'creche';
  if (srvs.some((s) => ['periscolaire_mms', 'periscolaire_mercredi', 'extrascolaire'].includes(s.type_service))) return 'alsh';
  if (srvs.some((s) => s.type_service === 'ados')) return 'ados';
  if (srvs.some((s) => s.type_service === 'autre_caf')) return 'autre_caf';
  return 'classique';
}

function buildComparativeSvg(rows) {
  const topRows = rows
    .slice()
    .sort((a, b) => Math.max(b.demandee, b.theorique, b.verse2026) - Math.max(a.demandee, a.theorique, a.verse2026))
    .slice(0, 15);

  if (topRows.length === 0) {
    return `<p class="muted">Aucune donnée à afficher pour ce filtre.</p>`;
  }

  const maxVal = Math.max(
    1,
    ...topRows.map((r) => Math.max(r.demandee, r.theorique, r.verse2026))
  );
  const labelW = 220;
  const chartW = 540;
  const valW = 175;
  const totalW = labelW + chartW + valW;
  const rowH = 38;
  const headerH = 28;
  const totalH = headerH + topRows.length * rowH + 14;

  const bars = topRows.map((r, idx) => {
    const y = headerH + idx * rowH;
    const wDem = Math.round((r.demandee / maxVal) * chartW);
    const wSim = Math.round((r.theorique / maxVal) * chartW);
    const w26 = Math.round((r.verse2026 / maxVal) * chartW);
    const shortName = r.nom.length > 30 ? `${r.nom.slice(0, 29)}…` : r.nom;
    return `
      <g>
        <line x1="0" y1="${y + rowH - 2}" x2="${totalW}" y2="${y + rowH - 2}" stroke="#E5E7EB" stroke-width="1" />
        <text x="4" y="${y + 16}" font-size="11" font-weight="600" fill="#1F2430">${esc(shortName)}</text>
        <text x="4" y="${y + 29}" font-size="9.5" fill="#5A6275">${esc(r.commune || '—')}</text>
        <rect x="${labelW}" y="${y + 5}" width="${wDem}" height="8" rx="2" fill="#4472C4" />
        <rect x="${labelW}" y="${y + 15}" width="${wSim}" height="8" rx="2" fill="#2E7D32" />
        <rect x="${labelW}" y="${y + 25}" width="${w26}" height="7" rx="2" fill="#9CA3AF" />
        <text x="${labelW + chartW + 8}" y="${y + 13}" font-size="10" font-weight="700" fill="#2B4C8C">${esc(fmtEuro(r.demandee, 0))}</text>
        <text x="${labelW + chartW + 8}" y="${y + 24}" font-size="10" font-weight="700" fill="#274E13">${esc(fmtEuro(r.theorique, 0))}</text>
        <text x="${labelW + chartW + 92}" y="${y + 24}" font-size="9.5" fill="#5A6275">(${esc(fmtEuro(r.verse2026, 0))})</text>
      </g>
    `;
  }).join('');

  return `
    <div style="overflow-x:auto;">
      <svg viewBox="0 0 ${totalW} ${totalH}" style="width:100%;min-width:760px;height:auto;display:block;">
        <rect x="${labelW}" y="6" width="12" height="10" rx="2" fill="#4472C4" />
        <text x="${labelW + 17}" y="15" font-size="11" font-weight="600" fill="#1F2430">Demandé 2027</text>
        <rect x="${labelW + 125}" y="6" width="12" height="10" rx="2" fill="#2E7D32" />
        <text x="${labelW + 142}" y="15" font-size="11" font-weight="600" fill="#1F2430">Simulé Référentiel 2027</text>
        <rect x="${labelW + 305}" y="6" width="12" height="10" rx="2" fill="#9CA3AF" />
        <text x="${labelW + 322}" y="15" font-size="11" font-weight="600" fill="#5A6275">Versé 2026</text>
        <text x="${labelW + chartW + 8}" y="15" font-size="10" font-weight="600" fill="#5A6275">Dem. / Sim. (2026)</text>
        ${bars}
      </svg>
    </div>
  `;
}

export function renderCommissionSummaryView(
  container,
  bundles,
  territorialHandicap,
  { onSelectAsso, onRefresh, isEluOnly = false }
) {
  const enriched = bundles.map((b) => {
    const a = b.association;
    const d = b.dossier || {};
    const sim = simulateDossier2027(b, territorialHandicap, '2027');
    const verse2026 = getSubv2026(b);
    const ecartSimu2026 = Math.round((sim.totalTheorique - verse2026) * 100) / 100;
    const bucket = getServiceCategoryBucket(b);
    return {
      bundle: b,
      id: a.id,
      nom: a.nom,
      siren: a.siren,
      commune: a.commune || 'Non précisée',
      statut: d.statut || 'non_commence',
      services: b.services || [],
      bucket,
      demandee: sim.totalDemande,
      theorique: sim.totalTheorique,
      verse2026,
      ecartSimu2026,
      joursTreso: sim.joursTreso,
      tauxRefactionTreso: sim.tauxRefactionTreso,
    };
  });

  const communes = Array.from(new Set(enriched.map((r) => r.commune))).sort((a, b) => a.localeCompare(b, 'fr'));

  const filtered = enriched.filter((r) => {
    if (commissionFilterState.commune !== 'all' && r.commune !== commissionFilterState.commune) return false;
    if (commissionFilterState.serviceType !== 'all') {
      if (commissionFilterState.serviceType === 'alsh') {
        if (!r.services.some((s) => ['periscolaire_mms', 'periscolaire_mercredi', 'extrascolaire'].includes(s.type_service))) return false;
      } else if (commissionFilterState.serviceType === 'classique') {
        if (r.bucket !== 'classique') return false;
      } else if (!r.services.some((s) => s.type_service === commissionFilterState.serviceType)) {
        return false;
      }
    }
    if (commissionFilterState.tresoAlert === 'sup150' && !(r.joursTreso !== null && r.joursTreso > 150)) return false;
    if (commissionFilterState.tresoAlert === 'inf90' && !(r.joursTreso !== null && r.joursTreso < 90)) return false;
    if (commissionFilterState.tresoAlert === 'normal' && !(r.joursTreso !== null && r.joursTreso >= 90 && r.joursTreso <= 150)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    switch (commissionFilterState.sortBy) {
      case 'nom_asc': return a.nom.localeCompare(b.nom, 'fr');
      case 'theorique_desc': return b.theorique - a.theorique;
      case 'ecart_desc': return b.ecartSimu2026 - a.ecartSimu2026;
      case 'treso_desc': return (b.joursTreso ?? -1) - (a.joursTreso ?? -1);
      case 'demandee_desc':
      default:
        return b.demandee - a.demandee;
    }
  });

  const nbDeposes = filtered.filter((r) => ['soumis', 'valide'].includes(r.statut)).length;
  const totDem = filtered.reduce((acc, r) => acc + r.demandee, 0);
  const totSim = filtered.reduce((acc, r) => acc + r.theorique, 0);
  const tot2026 = filtered.reduce((acc, r) => acc + r.verse2026, 0);
  const ecartGlobal = totSim - tot2026;
  const nbSup150 = filtered.filter((r) => r.joursTreso !== null && r.joursTreso > 150).length;
  const nbInf90 = filtered.filter((r) => r.joursTreso !== null && r.joursTreso < 90).length;

  container.innerHTML = `
    <div class="flex-between mb-2">
      <div>
        <h2 style="margin:0;color:var(--ccmvr-violet);">Synthèse Commission &amp; Élus — Enfance, Jeunesse &amp; Solidarités 2027</h2>
        <span class="muted">
          ${isEluOnly ? 'Mode consultation Commission (lecture seule) • ' : ''}
          Enveloppe Handicap Territoriale : 10 000 € / ${territorialHandicap.totalHeq} h-éq. (${territorialHandicap.tauxHoraire.toFixed(4)} €/h)
        </span>
      </div>
      <div class="flex-gap">
        <button type="button" class="btn btn-outline btn-sm" id="btn-comm-refresh">Actualiser</button>
      </div>
    </div>

    <div class="admin-kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Structures suivies</div><div class="kpi-val">${filtered.length} <span class="muted" style="font-size:12px;">(${nbDeposes} déposés)</span></div></div>
      <div class="kpi-card"><div class="kpi-label">Enveloppe demandée 2027</div><div class="kpi-val">${fmtEuro(totDem, 0)}</div></div>
      <div class="kpi-card" style="border-left-color:var(--xl-green-focus);"><div class="kpi-label">Théorique Référentiel 2027</div><div class="kpi-val">${fmtEuro(totSim, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Écart 2027 vs Versé 2026</div><div class="kpi-val" style="color:${ecartGlobal >= 0 ? '#274E13' : '#9C0006'};">${ecartGlobal >= 0 ? '+' : ''}${fmtEuro(ecartGlobal, 0)}</div></div>
      <div class="kpi-card" style="border-left-color:var(--ccmvr-orange);"><div class="kpi-label">Tréso &gt; 150 j (Régul.)</div><div class="kpi-val">${nbSup150}</div></div>
      <div class="kpi-card" style="border-left-color:var(--ccmvr-magenta);"><div class="kpi-label">Tréso &lt; 90 j (Vigilance)</div><div class="kpi-val">${nbInf90}</div></div>
    </div>

    <div class="card mb-2">
      <div class="flex-between mb-1">
        <h3 style="margin:0;">Comparatif graphique (Top 15 enveloppes du périmètre filtré)</h3>
        <span class="muted">Cliquez sur une structure dans le tableau ci-dessous pour consulter son analyse détaillée</span>
      </div>
      ${buildComparativeSvg(filtered)}
    </div>

    <div class="card">
      <div class="flex-between mb-2" style="flex-wrap:wrap;gap:8px;">
        <div class="flex-gap" style="flex-wrap:wrap;">
          <select id="comm-f-commune" class="form-control form-control-neutral" style="width:190px;">
            <option value="all">Toutes les communes</option>
            ${communes.map((c) => `<option value="${esc(c)}" ${commissionFilterState.commune === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select id="comm-f-type" class="form-control form-control-neutral" style="width:210px;">
            <option value="all" ${commissionFilterState.serviceType === 'all' ? 'selected' : ''}>Tous les services</option>
            <option value="creche" ${commissionFilterState.serviceType === 'creche' ? 'selected' : ''}>Crèche / Micro-crèche</option>
            <option value="alsh" ${commissionFilterState.serviceType === 'alsh' ? 'selected' : ''}>ALSH (Péri / Merc. / Extra.)</option>
            <option value="ados" ${commissionFilterState.serviceType === 'ados' ? 'selected' : ''}>Accueil Ados</option>
            <option value="autre_caf" ${commissionFilterState.serviceType === 'autre_caf' ? 'selected' : ''}>CAF sans heure (RPE, Ludo…)</option>
            <option value="classique" ${commissionFilterState.serviceType === 'classique' ? 'selected' : ''}>Solidarités / CERFA / Classique</option>
          </select>
          <select id="comm-f-treso" class="form-control form-control-neutral" style="width:195px;">
            <option value="all" ${commissionFilterState.tresoAlert === 'all' ? 'selected' : ''}>Toute trésorerie</option>
            <option value="sup150" ${commissionFilterState.tresoAlert === 'sup150' ? 'selected' : ''}>Tréso &gt; 150 j (Régul.)</option>
            <option value="normal" ${commissionFilterState.tresoAlert === 'normal' ? 'selected' : ''}>Tréso 90–150 j</option>
            <option value="inf90" ${commissionFilterState.tresoAlert === 'inf90' ? 'selected' : ''}>Tréso &lt; 90 j (Tension)</option>
          </select>
        </div>
        <select id="comm-sort" class="form-control form-control-neutral" style="width:215px;">
          <option value="demandee_desc" ${commissionFilterState.sortBy === 'demandee_desc' ? 'selected' : ''}>Trier : Demandé 2027 ↓</option>
          <option value="theorique_desc" ${commissionFilterState.sortBy === 'theorique_desc' ? 'selected' : ''}>Trier : Simulé 2027 ↓</option>
          <option value="ecart_desc" ${commissionFilterState.sortBy === 'ecart_desc' ? 'selected' : ''}>Trier : Écart 2027 vs 2026 ↓</option>
          <option value="treso_desc" ${commissionFilterState.sortBy === 'treso_desc' ? 'selected' : ''}>Trier : Jours trésorerie ↓</option>
          <option value="nom_asc" ${commissionFilterState.sortBy === 'nom_asc' ? 'selected' : ''}>Trier : Nom A → Z</option>
        </select>
      </div>

      <div class="xl-table-wrap">
        <table class="xl-table">
          <thead>
            <tr>
              <th>Association</th>
              <th>Commune</th>
              <th>Statut</th>
              <th>Services</th>
              <th>Versé 2026</th>
              <th>Demandé 2027</th>
              <th>Simulé 2027</th>
              <th>Écart Simu/26</th>
              <th>Tréso (j)</th>
              <th style="width:110px;">Fiche</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((r) => `
              <tr>
                <td>
                  <strong>${esc(r.nom)}</strong>
                  <div class="muted">${esc(r.siren)}</div>
                </td>
                <td>${esc(r.commune)}</td>
                <td class="text-center"><span class="badge badge-${r.statut}">${esc(STATUT_LABELS[r.statut] || r.statut)}</span></td>
                <td>${r.services.map((s) => `<span class="badge badge-info">${esc(s.libelle)}</span>`).join(' ') || '<span class="muted">CERFA / À préciser</span>'}</td>
                <td class="text-right">${fmtEuro(r.verse2026, 0)}</td>
                <td class="text-right"><strong>${fmtEuro(r.demandee, 0)}</strong></td>
                <td class="text-right"><strong style="color:#274E13;">${fmtEuro(r.theorique, 0)}</strong></td>
                <td class="text-right" style="color:${r.ecartSimu2026 >= 0 ? '#274E13' : '#9C0006'};">
                  ${r.ecartSimu2026 >= 0 ? '+' : ''}${fmtEuro(r.ecartSimu2026, 0)}
                </td>
                <td class="text-center">
                  ${r.joursTreso === null ? '—' : `<span class="badge ${r.joursTreso > 150 ? 'badge-warn' : r.joursTreso < 90 ? 'badge-danger' : 'badge-ok'}">${r.joursTreso} j</span>`}
                </td>
                <td class="text-center">
                  <button type="button" class="btn btn-primary btn-sm btn-comm-open" data-id="${r.id}">Consulter</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-comm-refresh').onclick = () => onRefresh?.();
  document.getElementById('comm-f-commune').onchange = (e) => {
    commissionFilterState.commune = e.target.value;
    renderCommissionSummaryView(container, bundles, territorialHandicap, { onSelectAsso, onRefresh, isEluOnly });
  };
  document.getElementById('comm-f-type').onchange = (e) => {
    commissionFilterState.serviceType = e.target.value;
    renderCommissionSummaryView(container, bundles, territorialHandicap, { onSelectAsso, onRefresh, isEluOnly });
  };
  document.getElementById('comm-f-treso').onchange = (e) => {
    commissionFilterState.tresoAlert = e.target.value;
    renderCommissionSummaryView(container, bundles, territorialHandicap, { onSelectAsso, onRefresh, isEluOnly });
  };
  document.getElementById('comm-sort').onchange = (e) => {
    commissionFilterState.sortBy = e.target.value;
    renderCommissionSummaryView(container, bundles, territorialHandicap, { onSelectAsso, onRefresh, isEluOnly });
  };
  container.querySelectorAll('.btn-comm-open').forEach((btn) => {
    btn.onclick = () => onSelectAsso?.(btn.dataset.id);
  });
}
