import { fmtEuro } from '../calcul-compta.js';
import { STATUT_LABELS } from '../config.js';
import {
  adminCreateAssociation,
  adminDeleteAssociation,
  adminGetSignedDocUrl,
  adminUpdateAssociation,
  adminUpdateDossier,
  applyPropositionToPortail,
  getAdminSession,
  signInAdmin,
  signOutAdmin,
  staffFetchAllData,
  staffSetDossierStatut,
  tryOpenLocalDesktopDocument,
} from '../supabase-client.js';
import { closeModal, esc, formatDocTypeLabel, openModal, showToast } from '../ui-helpers.js';
import { renderCommissionSummaryView } from './commission-view.js';
import { exportAssociationExcel, exportConsolidatedExcel, exportPublipostageCsv } from './export-excel.js';
import { computeRatiosForYear, computeRiskScore } from './ratios-officiels.js';
import { computeTerritorialHandicapPool, simulateDossier2027 } from './simulateur-2027.js';

let adminCache = {
  bundles: [],
  territorialHandicap: { totalHeq: 0, tauxHoraire: 0 },
  filterStatut: 'all',
  search: '',
  selectedAssoId: null,
  selectedDetailTab: 'simu',
  viewMode: 'pilotage', // 'pilotage' | 'commission'
  role: 'admin',
  embedded: false,
};

function groupDataToBundles(raw) {
  const byAsso = new Map();
  for (const a of raw.associations) {
    byAsso.set(a.id, {
      association: a,
      dossier: null,
      services: [],
      charges: [],
      recettes: [],
      bilans: [],
      documents: [],
      historique_modifs: [],
    });
  }
  const byDossier = new Map();
  for (const d of raw.dossiers) {
    const b = byAsso.get(d.association_id);
    if (b) {
      b.dossier = d;
      byDossier.set(d.id, b);
    }
  }
  for (const s of raw.services) byDossier.get(s.dossier_id)?.services.push(s);
  for (const c of raw.charges) byDossier.get(c.dossier_id)?.charges.push(c);
  for (const r of raw.recettes) byDossier.get(r.dossier_id)?.recettes.push(r);
  for (const bl of raw.bilans) byDossier.get(bl.dossier_id)?.bilans.push(bl);
  for (const doc of raw.documents) byDossier.get(doc.dossier_id)?.documents.push(doc);
  for (const h of raw.historique_modifs) byDossier.get(h.dossier_id)?.historique_modifs.push(h);
  return Array.from(byAsso.values());
}

function getBasePortalUrl() {
  return window.location.origin + window.location.pathname;
}

export async function renderAdminRoot(container, onBackHome, options = {}) {
  const sessionInfo = await getAdminSession();
  if (!sessionInfo) {
    renderAdminLogin(container, onBackHome, options);
    return;
  }

  const profileRole = options.role || sessionInfo.profile?.effectiveRole || sessionInfo.profile?.role || 'admin';
  adminCache.role = profileRole;
  adminCache.embedded = Boolean(options.embedded);
  if (profileRole === 'elu') {
    adminCache.viewMode = 'commission';
  }

  container.innerHTML = `<div class="card"><p>Chargement de l'espace de pilotage Enfance-Jeunesse 2027...</p></div>`;
  try {
    const raw = await staffFetchAllData();
    adminCache.bundles = groupDataToBundles(raw);
    adminCache.territorialHandicap = computeTerritorialHandicapPool(adminCache.bundles, '2027');

    if (options.focusSiren) {
      const cleanSiren = String(options.focusSiren).replace(/\D/g, '').slice(0, 9);
      const match = adminCache.bundles.find((b) => b.association.siren === cleanSiren);
      if (match) {
        adminCache.selectedAssoId = match.association.id;
        adminCache.selectedDetailTab = 'simu';
      }
    }

    renderAdminDashboard(container, onBackHome);
  } catch (err) {
    container.innerHTML = `
      <div class="banner banner-danger">
        <strong>Erreur de chargement Back-Office :</strong> ${esc(err.message)}
      </div>
      ${!adminCache.embedded ? `<button type="button" class="btn btn-outline" id="btn-adm-logout-err">Se déconnecter</button>` : ''}
    `;
    const btnOut = document.getElementById('btn-adm-logout-err');
    if (btnOut) {
      btnOut.onclick = async () => {
        await signOutAdmin();
        renderAdminRoot(container, onBackHome, options);
      };
    }
  }
}

function renderAdminLogin(container, onBackHome, options = {}) {
  container.innerHTML = `
    <div class="card" style="max-width:460px;margin:28px auto;">
      <h2>Espace Pilotage Enfance-Jeunesse 2027 (CCMVR)</h2>
      <p class="muted">Authentification réservée au Contrôle de Gestion, au Pôle Enfance-Jeunesse ou aux Élus (Commission).</p>
      <form id="form-admin-login">
        <div class="form-group">
          <label>Email professionnel CCMVR</label>
          <input type="email" id="adm-email" class="form-control" placeholder="controle@ccmvr.fr ou enfance@ccmvr.fr" required>
        </div>
        <div class="form-group">
          <label>Mot de passe</label>
          <input type="password" id="adm-pass" class="form-control" required>
        </div>
        <div class="flex-between mt-2">
          <button type="button" class="btn btn-outline" id="btn-adm-back">← Retour</button>
          <button type="submit" class="btn btn-primary" id="btn-adm-signin">Connexion</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById('btn-adm-back').onclick = onBackHome;
  document.getElementById('form-admin-login').onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('adm-email').value;
    const pass = document.getElementById('adm-pass').value;
    const btn = document.getElementById('btn-adm-signin');
    try {
      btn.disabled = true;
      await signInAdmin(email, pass);
      renderAdminRoot(container, onBackHome, options);
    } catch (err) {
      showToast(err.message, 'err');
      btn.disabled = false;
    }
  };
}

function renderAdminDashboard(container, onBackHome) {
  const bundles = adminCache.bundles;
  const isEluOnly = adminCache.role === 'elu';
  const isAdmin = adminCache.role === 'admin';
  const selected = adminCache.selectedAssoId
    ? bundles.find((b) => b.association.id === adminCache.selectedAssoId)
    : null;

  if (selected) {
    renderAdminDetailView(container, selected, onBackHome);
    return;
  }

  if (isEluOnly || adminCache.viewMode === 'commission') {
    const switcherHtml = !isEluOnly ? `
      <div class="flex-gap mb-2">
        <button type="button" class="btn btn-outline btn-sm" id="btn-switch-pilotage">Tableau de Pilotage</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-switch-commission">Vue Séance Commission (Élus)</button>
      </div>
    ` : '';
    container.innerHTML = `${switcherHtml}<div id="commission-view-mount"></div>`;
    const mount = document.getElementById('commission-view-mount');
    renderCommissionSummaryView(mount, bundles, adminCache.territorialHandicap, {
      isEluOnly,
      onSelectAsso: (assoId) => {
        adminCache.selectedAssoId = assoId;
        renderAdminDashboard(container, onBackHome);
      },
      onRefresh: () => renderAdminRoot(container, onBackHome, { role: adminCache.role, embedded: adminCache.embedded }),
    });
    const btnPil = document.getElementById('btn-switch-pilotage');
    if (btnPil) {
      btnPil.onclick = () => {
        adminCache.viewMode = 'pilotage';
        renderAdminDashboard(container, onBackHome);
      };
    }
    return;
  }

  const totalAssos = bundles.length;
  const soumis = bundles.filter((b) => ['soumis', 'valide'].includes(b.dossier?.statut)).length;
  const brouillons = bundles.filter((b) => ['brouillon', 'a_corriger'].includes(b.dossier?.statut)).length;
  const aVerifier = bundles.filter((b) => b.association.created_by_self && !b.association.is_verified).length;
  const totDem = bundles.reduce((acc, b) => acc + (Number(b.dossier?.subvention_demandee_total) || 0), 0);
  const totSim = bundles.reduce((acc, b) => acc + simulateDossier2027(b, adminCache.territorialHandicap, '2027').totalTheorique, 0);

  const filtered = bundles.filter((b) => {
    const st = b.dossier?.statut || 'non_commence';
    if (adminCache.filterStatut === 'to_verify') {
      if (!(b.association.created_by_self && !b.association.is_verified)) return false;
    } else if (adminCache.filterStatut !== 'all' && st !== adminCache.filterStatut) {
      return false;
    }
    const q = adminCache.search.trim().toLowerCase();
    if (q) {
      const hay = `${b.association.nom} ${b.association.siren} ${b.association.commune || ''} ${b.association.email_contact || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="flex-gap mb-2">
      <button type="button" class="btn btn-primary btn-sm" id="btn-switch-pilotage">Tableau de Pilotage</button>
      <button type="button" class="btn btn-outline btn-sm" id="btn-switch-commission">Vue Séance Commission (Élus)</button>
    </div>

    <div class="flex-between mb-2">
      <div>
        <h2 style="margin:0;color:var(--ccmvr-violet);">Tableau de Pilotage Enfance-Jeunesse — Campagne 2027</h2>
        <span class="muted">Enveloppe Handicap Territoriale : 10 000 € / ${adminCache.territorialHandicap.totalHeq} h-éq. (${adminCache.territorialHandicap.tauxHoraire.toFixed(4)} €/h)</span>
      </div>
      <div class="flex-gap">
        ${isAdmin ? `<button type="button" class="btn btn-outline btn-sm" id="btn-adm-create">+ Nouvelle association</button>` : ''}
        ${isAdmin ? `<button type="button" class="btn btn-outline btn-sm" id="btn-adm-csv">Export Publipostage CSV</button>` : ''}
        <button type="button" class="btn btn-green btn-sm" id="btn-adm-xls-all">Export Consolidé .xlsx</button>
        <button type="button" class="btn btn-outline btn-sm" id="btn-adm-refresh">Actualiser</button>
        ${!adminCache.embedded ? `<button type="button" class="btn btn-outline btn-sm" id="btn-adm-logout">Déconnexion</button>` : ''}
      </div>
    </div>

    <div class="admin-kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Associations suivies</div><div class="kpi-val">${totalAssos}</div></div>
      <div class="kpi-card"><div class="kpi-label">Dossiers transmis / validés</div><div class="kpi-val">${soumis} / ${totalAssos}</div></div>
      <div class="kpi-card"><div class="kpi-label">Brouillons / à corriger</div><div class="kpi-val">${brouillons}</div></div>
      <div class="kpi-card" style="border-left-color:var(--ccmvr-orange);"><div class="kpi-label">Auto-créées à vérifier</div><div class="kpi-val">${aVerifier}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total demandé 2027</div><div class="kpi-val">${fmtEuro(totDem, 0)}</div></div>
      <div class="kpi-card" style="border-left-color:var(--xl-green-focus);"><div class="kpi-label">Total simulé 2027 (barèmes)</div><div class="kpi-val">${fmtEuro(totSim, 0)}</div></div>
    </div>

    <div class="card">
      <div class="flex-between mb-2">
        <div class="flex-gap">
          <input type="text" id="adm-search" class="form-control form-control-neutral" style="width:280px;" placeholder="Rechercher nom, SIREN, commune..." value="${esc(adminCache.search)}">
          <select id="adm-filter-statut" class="form-control form-control-neutral" style="width:210px;">
            <option value="all" ${adminCache.filterStatut === 'all' ? 'selected' : ''}>Tous les statuts</option>
            <option value="non_commence" ${adminCache.filterStatut === 'non_commence' ? 'selected' : ''}>Non commencé</option>
            <option value="brouillon" ${adminCache.filterStatut === 'brouillon' ? 'selected' : ''}>Brouillon</option>
            <option value="soumis" ${adminCache.filterStatut === 'soumis' ? 'selected' : ''}>Soumis</option>
            <option value="a_corriger" ${adminCache.filterStatut === 'a_corriger' ? 'selected' : ''}>À corriger</option>
            <option value="valide" ${adminCache.filterStatut === 'valide' ? 'selected' : ''}>Validé CCMVR</option>
            <option value="to_verify" ${adminCache.filterStatut === 'to_verify' ? 'selected' : ''}>Auto-créées à vérifier</option>
          </select>
        </div>
        <span class="muted" id="adm-filtered-count">${filtered.length} dossier(s) affiché(s)</span>
      </div>

      <div class="xl-table-wrap">
        <table class="xl-table">
          <thead>
            <tr>
              <th>Association &amp; SIREN</th>
              <th>Commune</th>
              <th>Statut</th>
              <th>Services / Ventilation</th>
              <th>Demandé 2027</th>
              <th>Simulé 2027</th>
              <th>Tréso (j)</th>
              <th style="width:290px;">Actions</th>
            </tr>
          </thead>
          <tbody id="adm-pilotage-tbody">
            ${filtered.map((b) => {
              const a = b.association;
              const d = b.dossier || {};
              const st = d.statut || 'non_commence';
              const sim = simulateDossier2027(b, adminCache.territorialHandicap, '2027');
              const hasPctVent = (b.services || []).some((s) => s.mode_ventilation !== 'analytique_reel');
              const unverified = a.created_by_self && !a.is_verified;
              const searchHay = `${a.nom} ${a.siren} ${a.commune || ''} ${a.email_contact || ''}`.toLowerCase();
              return `
                <tr data-search="${esc(searchHay)}">
                  <td>
                    <strong>${esc(a.nom)}</strong>
                    ${unverified ? `<span class="badge badge-warn">À vérifier</span>` : ''}
                    ${d.portail_dossier_id ? `<span class="badge badge-ok">Lié Portail</span>` : ''}
                    <div class="muted">${esc(a.siren)}${a.code_acces ? ` • Code : <code>${esc(a.code_acces)}</code>` : ''}</div>
                  </td>
                  <td>${esc(a.commune || '—')}</td>
                  <td class="text-center"><span class="badge badge-${st}">${esc(STATUT_LABELS[st] || st)}</span></td>
                  <td>
                    <div>${(b.services || []).map((s) => `<span class="badge badge-info">${esc(s.libelle)}</span>`).join(' ') || '<span class="muted">Aucun</span>'}</div>
                    ${hasPctVent ? `<div class="mt-1"><span class="badge badge-warn">Ventilation % / mixte</span></div>` : ''}
                  </td>
                  <td class="text-right"><strong>${fmtEuro(sim.totalDemande, 0)}</strong></td>
                  <td class="text-right"><strong>${fmtEuro(sim.totalTheorique, 0)}</strong></td>
                  <td class="text-center">
                    ${sim.joursTreso === null ? '—' : `<span class="badge ${sim.joursTreso > 150 ? 'badge-warn' : sim.joursTreso < 90 ? 'badge-danger' : 'badge-ok'}">${sim.joursTreso} j</span>`}
                  </td>
                  <td>
                    <div class="flex-gap">
                      <button type="button" class="btn btn-primary btn-sm btn-adm-open" data-id="${a.id}">Analyser</button>
                      ${!adminCache.embedded ? `<button type="button" class="btn btn-outline btn-sm btn-adm-copy" data-token="${a.access_token}" title="Copier le lien direct">Lien</button>` : ''}
                      <button type="button" class="btn btn-green btn-sm btn-adm-xlsx" data-id="${a.id}" title="Export Excel complet">.xlsx</button>
                      ${isAdmin ? `<button type="button" class="btn btn-danger btn-sm btn-adm-del" data-id="${a.id}" data-nom="${esc(a.nom)}" title="Supprimer ce compte">Suppr.</button>` : ''}
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('btn-switch-commission').onclick = () => {
    adminCache.viewMode = 'commission';
    renderAdminDashboard(container, onBackHome);
  };
  document.getElementById('adm-search').addEventListener('input', (e) => {
    adminCache.search = e.target.value;
    const q = adminCache.search.trim().toLowerCase();
    let visibleCount = 0;
    document.querySelectorAll('#adm-pilotage-tbody tr').forEach((tr) => {
      const match = !q || (tr.dataset.search || '').includes(q);
      tr.style.display = match ? '' : 'none';
      if (match) visibleCount += 1;
    });
    const cntEl = document.getElementById('adm-filtered-count');
    if (cntEl) cntEl.textContent = `${visibleCount} dossier(s) affiché(s)`;
  });
  document.getElementById('adm-filter-statut').addEventListener('change', (e) => {
    adminCache.filterStatut = e.target.value;
    renderAdminDashboard(container, onBackHome);
  });
  document.getElementById('btn-adm-refresh').onclick = () => renderAdminRoot(container, onBackHome, { role: adminCache.role, embedded: adminCache.embedded });

  const btnLogout = document.getElementById('btn-adm-logout');
  if (btnLogout) {
    btnLogout.onclick = async () => {
      await signOutAdmin();
      onBackHome();
    };
  }
  const btnCsv = document.getElementById('btn-adm-csv');
  if (btnCsv) {
    btnCsv.onclick = () => exportPublipostageCsv(bundles, getBasePortalUrl());
  }
  document.getElementById('btn-adm-xls-all').onclick = async () => {
    try {
      await exportConsolidatedExcel(bundles, adminCache.territorialHandicap);
    } catch (err) {
      showToast(err.message || 'Erreur export Excel.', 'err');
    }
  };

  const btnCreate = document.getElementById('btn-adm-create');
  if (btnCreate) {
    btnCreate.onclick = () => {
      openModal({
        title: 'Créer manuellement une association',
        htmlContent: `
          <form id="form-adm-new-asso">
            <div class="form-group"><label>SIREN (9 chiffres) *</label><input type="text" id="na-siren" class="form-control" maxlength="9" required></div>
            <div class="form-group"><label>SIRET siège (14 chiffres)</label><input type="text" id="na-siret" class="form-control" maxlength="14"></div>
            <div class="form-group"><label>Nom de l'association *</label><input type="text" id="na-nom" class="form-control" required></div>
            <div class="form-group"><label>Commune</label><input type="text" id="na-commune" class="form-control"></div>
            <div class="form-group"><label>Email de contact</label><input type="email" id="na-email" class="form-control"></div>
            <div class="form-group">
              <label>Parcours par défaut</label>
              <select id="na-parcours" class="form-control">
                <option value="en_ligne">Formulaire complet en ligne</option>
                <option value="cerfa">Dépôt CERFA</option>
              </select>
            </div>
            <div class="flex-between mt-2">
              <button type="button" class="btn btn-outline" id="na-cancel">Annuler</button>
              <button type="submit" class="btn btn-green">Créer l'association</button>
            </div>
          </form>
        `,
      });
      document.getElementById('na-cancel').onclick = closeModal;
      document.getElementById('form-adm-new-asso').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await adminCreateAssociation({
            siren: document.getElementById('na-siren').value,
            siret_siege: document.getElementById('na-siret').value,
            nom: document.getElementById('na-nom').value,
            commune: document.getElementById('na-commune').value,
            email_contact: document.getElementById('na-email').value,
            parcours: document.getElementById('na-parcours').value,
          });
          closeModal();
          showToast('Association créée.', 'ok');
          renderAdminRoot(container, onBackHome, { role: adminCache.role, embedded: adminCache.embedded });
        } catch (err) {
          showToast(err.message, 'err');
        }
      };
    };
  }

  container.querySelectorAll('.btn-adm-open').forEach((btn) => {
    btn.onclick = () => {
      adminCache.selectedAssoId = btn.dataset.id;
      renderAdminDashboard(container, onBackHome);
    };
  });
  container.querySelectorAll('.btn-adm-copy').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const link = `${getBasePortalUrl()}?t=${btn.dataset.token}`;
        await navigator.clipboard.writeText(link);
        showToast('Lien personnalisé copié dans le presse-papiers.', 'ok');
      } catch {
        showToast('Impossible de copier le lien automatiquement.', 'err');
      }
    };
  });
  container.querySelectorAll('.btn-adm-xlsx').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const b = bundles.find((x) => x.association.id === btn.dataset.id);
        if (b) await exportAssociationExcel(b, adminCache.territorialHandicap);
      } catch (err) {
        showToast(err.message || 'Erreur export Excel.', 'err');
      }
    };
  });
  container.querySelectorAll('.btn-adm-del').forEach((btn) => {
    btn.onclick = async () => {
      const { id, nom } = btn.dataset;
      if (!window.confirm(`Supprimer définitivement le compte et toutes les données de « ${nom} » ? Cette action est irréversible.`)) {
        return;
      }
      try {
        await adminDeleteAssociation(id);
        showToast('Compte association supprimé.', 'ok');
        renderAdminRoot(container, onBackHome, { role: adminCache.role, embedded: adminCache.embedded });
      } catch (err) {
        showToast(err.message, 'err');
      }
    };
  });
}

function renderAdminDetailView(container, bundle, onBackHome) {
  const a = bundle.association;
  const d = bundle.dossier || {};
  const isEluOnly = adminCache.role === 'elu';
  const sim = simulateDossier2027(bundle, adminCache.territorialHandicap, '2027');
  const rats = [2027, 2026, 2025, 2024].map((y) => computeRatiosForYear(y, bundle));
  const risk = computeRiskScore(rats[1]);

  const contacts = d.declaration?.contacts || {};
  container.innerHTML = `
    <div class="flex-between mb-2">
      <div>
        <button type="button" class="btn btn-outline btn-sm" id="btn-adm-back-list">← Retour à la liste</button>
        <h2 style="margin:8px 0 2px;color:var(--ccmvr-violet);">${esc(a.nom)} (SIREN ${esc(a.siren)})</h2>
        <span class="badge badge-${d.statut}">${esc(STATUT_LABELS[d.statut] || d.statut)}</span>
        ${d.portail_dossier_id ? `<span class="badge badge-ok" style="margin-left:6px;">Synchronisé Portail Général</span>` : ''}
        <span class="muted" style="margin-left:8px;">Asso : ${esc(a.email_contact || '—')}${contacts.asso_tel ? ` (${esc(contacts.asso_tel)})` : ''} • Présidence : ${esc(contacts.president_email || '—')}${contacts.president_tel ? ` (${esc(contacts.president_tel)})` : ''}</span>
      </div>
      <div class="flex-gap">
        ${!isEluOnly && a.created_by_self && !a.is_verified ? `<button type="button" class="btn btn-primary btn-sm" id="btn-adm-verify">Marquer comme vérifiée</button>` : ''}
        ${!isEluOnly ? `<button type="button" class="btn btn-warn btn-sm" id="btn-adm-reopen">Rouvrir (À corriger)</button>` : ''}
        ${!isEluOnly ? `<button type="button" class="btn btn-green btn-sm" id="btn-adm-validate">Valider CCMVR</button>` : ''}
        ${!isEluOnly && !adminCache.embedded ? `<button type="button" class="btn btn-primary btn-sm" id="btn-adm-open-asso">Ouvrir vue Association</button>` : ''}
        <button type="button" class="btn btn-green btn-sm" id="btn-adm-exp-one">Export .xlsx</button>
      </div>
    </div>

    <div class="subtabs-bar">
      <button type="button" class="subtab-btn ${adminCache.selectedDetailTab === 'simu' ? 'active' : ''}" data-dtab="simu">Simulateur Barèmes 2027</button>
      <button type="button" class="subtab-btn ${adminCache.selectedDetailTab === 'ratios' ? 'active' : ''}" data-dtab="ratios">Ratios &amp; Contrôle</button>
      <button type="button" class="subtab-btn ${adminCache.selectedDetailTab === 'docs' ? 'active' : ''}" data-dtab="docs">Pièces jointes (${bundle.documents.length})</button>
      <button type="button" class="subtab-btn ${adminCache.selectedDetailTab === 'traces' ? 'active' : ''}" data-dtab="traces">Journal modifs 2024/2025 (${bundle.historique_modifs.length})</button>
    </div>

    <div id="adm-detail-body"></div>
  `;

  const body = document.getElementById('adm-detail-body');

  if (adminCache.selectedDetailTab === 'simu') {
    body.innerHTML = `
      <div class="admin-kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Demandé 2027 (Asso)</div><div class="kpi-val">${fmtEuro(sim.totalDemande)}</div></div>
        <div class="kpi-card" style="border-left-color:var(--xl-green-focus);"><div class="kpi-label">Théorique 2027 (Barèmes)</div><div class="kpi-val">${fmtEuro(sim.totalTheorique)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Cumul Subv. 74 (Seuil CAC 153k)</div><div class="kpi-val">${fmtEuro(sim.sub74Total, 0)} ${sim.cacEligible ? '<span class="badge badge-ok">CAC OK</span>' : ''}</div></div>
        <div class="kpi-card"><div class="kpi-label">Trésorerie &gt; 150 j</div><div class="kpi-val">${sim.joursTreso !== null ? `${sim.joursTreso} j` : '—'} (${(sim.tauxRefactionTreso * 100).toFixed(1)} %)</div></div>
      </div>

      <div class="card mb-2">
        <h3>Détail du calcul 2027 par service (strictement interne CCMVR)</h3>
        <div class="xl-table-wrap">
          <table class="xl-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Méthode appliquée</th>
                <th>Demandé 2027</th>
                <th>Socle Fixe</th>
                <th>Part Variable</th>
                <th>Régul. Access.</th>
                <th>Régul. Tréso</th>
                <th>Théorique 2027</th>
              </tr>
            </thead>
            <tbody>
              ${sim.services.map((s) => `
                <tr>
                  <td><strong>${esc(s.libelle)}</strong></td>
                  <td>${esc(s.methode)}</td>
                  <td class="text-right">${fmtEuro(s.demandee)}</td>
                  <td class="text-right">${fmtEuro(s.sf_total)}</td>
                  <td class="text-right">${fmtEuro(s.pv_total)}</td>
                  <td class="text-right">${fmtEuro(s.reg_access)}</td>
                  <td class="text-right">${fmtEuro(s.reg_treso)}</td>
                  <td class="text-right"><strong>${s.theorique_final === null ? 'Instruction libre' : fmtEuro(s.theorique_final)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${!isEluOnly ? `
        <div class="card mb-2" style="background:#F5F8FF;border-color:#8EA9DB;">
          <h3 style="color:var(--ccmvr-violet);margin-top:0;">Reporter le montant arbitré vers le Portail Général (Circuit Instruction &amp; Convention)</h3>
          <p class="muted">Enregistre ou met à jour <code>montant_propose_pole</code> sur le dossier du Portail Général pour passage en Commission et Conseil Communautaire.</p>
          <div class="flex-gap" style="align-items:flex-end;">
            <div class="form-group" style="margin-bottom:0;width:240px;">
              <label>Montant proposé Pôle / CdG (€)</label>
              <input type="number" step="0.01" min="0" id="adm-prop-montant" class="form-control form-control-neutral" value="${esc(sim.totalTheorique)}">
            </div>
            <button type="button" class="btn btn-primary" id="btn-adm-apply-portail">📤 Reporter le montant vers le Portail (Proposition Pôle/CdG)</button>
          </div>
        </div>

        <div class="card">
          <h3>Arbitrages &amp; Notes internes Contrôle de Gestion</h3>
          <div class="grid-3">
            <div class="form-group">
              <label>Forcer jours de trésorerie (laisser vide = auto)</label>
              <input type="number" step="0.5" id="adm-ov-treso" class="form-control form-control-neutral" value="${esc(d.admin_simulation_params?.override_jours_treso ?? '')}">
            </div>
            <div class="form-group">
              <label>Forcer total subventions 74 (seuil CAC 153k€)</label>
              <input type="number" step="1" id="adm-ov-sub74" class="form-control form-control-neutral" value="${esc(d.admin_simulation_params?.override_sub74 ?? '')}">
            </div>
          </div>
          ${(bundle.services || []).filter((s) => s.type_service === 'periscolaire_mms').map((s) => `
            <label class="flex-gap mb-1">
              <input type="checkbox" class="adm-site-ferme" data-key="${esc(s.client_key)}" ${d.admin_simulation_params?.sites_fermes?.[s.client_key] ? 'checked' : ''}>
              <span>Arbitrage régulation (-100 %) : « ${esc(s.libelle)} » est en site scolaire fermé</span>
            </label>
          `).join('')}
          <div class="form-group mt-1">
            <label>Notes d'instruction internes (jamais visibles par l'association)</label>
            <textarea id="adm-notes-txt" class="xl-textarea" style="background:#FFFDF5;">${esc(d.admin_notes || '')}</textarea>
          </div>
          <button type="button" class="btn btn-primary" id="btn-adm-save-notes">Enregistrer arbitrages et notes</button>
        </div>
      ` : ''}
    `;

    const btnApplyPortail = document.getElementById('btn-adm-apply-portail');
    if (btnApplyPortail) {
      btnApplyPortail.onclick = async () => {
        const val = Number(document.getElementById('adm-prop-montant').value);
        if (!Number.isFinite(val) || val < 0) {
          showToast('Saisissez un montant proposé valide (≥ 0 €).', 'err');
          return;
        }
        const notesInput = document.getElementById('adm-notes-txt')?.value ?? d.admin_notes ?? '';
        try {
          btnApplyPortail.disabled = true;
          if (notesInput !== (d.admin_notes || '')) {
            const updatedNotes = await adminUpdateDossier(d.id, { admin_notes: notesInput });
            bundle.dossier = { ...bundle.dossier, ...updatedNotes };
            d.admin_notes = notesInput;
          }
          const res = await applyPropositionToPortail(d.id, val, notesInput || null);
          d.portail_dossier_id = res.portail_dossier_id;
          showToast(`Proposition de ${fmtEuro(res.montant_propose_pole)} reportée sur le Portail Général.`, 'ok');
          if (window.parent && window.parent !== window && window.location.origin !== 'null') {
            window.parent.postMessage({
              type: 'CCMVR_ENFANCE_PROPOSITION_APPLIED',
              portail_dossier_id: res.portail_dossier_id,
              montant_propose: res.montant_propose_pole,
            }, window.location.origin);
          }
          renderAdminDetailView(container, bundle, onBackHome);
        } catch (err) {
          showToast(err.message, 'err');
        } finally {
          btnApplyPortail.disabled = false;
        }
      };
    }

    const btnSaveNotes = document.getElementById('btn-adm-save-notes');
    if (btnSaveNotes) {
      btnSaveNotes.onclick = async () => {
        const sitesFermes = {};
        body.querySelectorAll('.adm-site-ferme').forEach((chk) => {
          sitesFermes[chk.dataset.key] = chk.checked;
        });
        const ovTresoRaw = document.getElementById('adm-ov-treso').value.trim();
        const ovSub74Raw = document.getElementById('adm-ov-sub74').value.trim();
        const ovTresoNum = ovTresoRaw === '' ? null : Number(ovTresoRaw);
        const ovSub74Num = ovSub74Raw === '' ? null : Number(ovSub74Raw);
        if ((ovTresoNum !== null && (!Number.isFinite(ovTresoNum) || ovTresoNum < 0))
            || (ovSub74Num !== null && (!Number.isFinite(ovSub74Num) || ovSub74Num < 0))) {
          showToast('Les valeurs forcées doivent être des nombres positifs valides.', 'err');
          return;
        }
        const params = {
          override_jours_treso: ovTresoNum,
          override_sub74: ovSub74Num,
          sites_fermes: sitesFermes,
        };
        try {
          btnSaveNotes.disabled = true;
          const updated = await adminUpdateDossier(d.id, {
            admin_notes: document.getElementById('adm-notes-txt').value,
            admin_simulation_params: params,
          });
          bundle.dossier = updated;
          showToast('Arbitrages et notes enregistrés.', 'ok');
          renderAdminDetailView(container, bundle, onBackHome);
        } catch (err) {
          showToast(err.message, 'err');
        } finally {
          btnSaveNotes.disabled = false;
        }
      };
    }
  } else if (adminCache.selectedDetailTab === 'ratios') {
    const pct = (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)} %`);
    body.innerHTML = `
      <div class="card">
        <div class="flex-between mb-2">
          <h3 style="margin:0;">Ratios &amp; Contrôle Financier</h3>
          <span class="badge ${risk.score >= 8 ? 'badge-danger' : risk.score >= 4 ? 'badge-warn' : 'badge-ok'}">Score de risque 2026 : ${risk.score} / ${risk.maxScore}</span>
        </div>
        <div class="xl-table-wrap">
          <table class="xl-table">
            <thead>
              <tr><th>Ratio</th><th>BP 2027</th><th>2026</th><th>2025</th><th>2024</th></tr>
            </thead>
            <tbody>
              <tr><td class="lbl-blue-light">Total Charges (1)</td>${rats.map((r) => `<td class="text-right">${fmtEuro(r.totalCharges)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Total Produits (1)</td>${rats.map((r) => `<td class="text-right">${fmtEuro(r.totalProduits)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Résultat</td>${rats.map((r) => `<td class="text-right"><strong>${fmtEuro(r.resultat)}</strong></td>`).join('')}</tr>
              <tr class="row-total-light"><td>Trésorerie en jours de charges (Formule officielle)</td>${rats.map((r) => `<td class="text-right">${r.joursTresorerie === null ? '—' : `${r.joursTresorerie} j`}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Trésorerie nette (Dispo + VMP)</td>${rats.map((r) => `<td class="text-right">${fmtEuro(r.tresorerie)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Fonds de roulement disponible</td>${rats.map((r) => `<td class="text-right">${fmtEuro(r.frDispo)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Besoin en fonds de roulement (BFR)</td>${rats.map((r) => `<td class="text-right">${fmtEuro(r.bfr)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Indépendance financière (Fonds propres / Passif)</td>${rats.map((r) => `<td class="text-right">${pct(r.indepFin)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Dépendance CCMVR (Subv. CCMVR / Produits)</td>${rats.map((r) => `<td class="text-right">${pct(r.depCcmvr)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Poids masse salariale (64 / Charges)</td>${rats.map((r) => `<td class="text-right">${pct(r.poidsMasseSal)}</td>`).join('')}</tr>
              <tr><td class="lbl-blue-light">Taux d'autofinancement (hors subventions 74)</td>${rats.map((r) => `<td class="text-right">${pct(r.autofinancement)}</td>`).join('')}</tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (adminCache.selectedDetailTab === 'docs') {
    body.innerHTML = `
      <div class="card">
        <h3>Pièces jointes déposées dans Storage (<code>demandesub2027_docs</code>)</h3>
        ${bundle.documents.length === 0 ? `<p class="muted">Aucun document téléversé.</p>` : `
          <table class="xl-table">
            <thead><tr><th>Type</th><th>Nom du fichier</th><th>Taille</th><th>Date dépôt</th><th>Action</th></tr></thead>
            <tbody>
              ${bundle.documents.map((doc) => `
                <tr>
                  <td><span class="badge badge-info">${esc(formatDocTypeLabel(doc))}</span></td>
                  <td>${esc(doc.file_name)}</td>
                  <td class="text-right">${Math.round((doc.size_bytes || 0) / 1024)} Ko</td>
                  <td>${new Date(doc.uploaded_at).toLocaleString('fr-FR')}</td>
                  <td class="text-center"><button type="button" class="btn btn-primary btn-sm btn-dl-doc" data-path="${esc(doc.storage_path)}">Télécharger</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `}
      </div>
    `;
    body.querySelectorAll('.btn-dl-doc').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const local = await tryOpenLocalDesktopDocument(btn.dataset.path);
          if (local?.handled) {
            showToast('Document ouvert depuis le dossier local synchronisé.', 'ok');
            return;
          }
          const url = await adminGetSignedDocUrl(btn.dataset.path);
          window.open(url, '_blank', 'noopener');
        } catch (err) {
          showToast(err.message, 'err');
        }
      };
    });
  } else if (adminCache.selectedDetailTab === 'traces') {
    body.innerHTML = `
      <div class="card">
        <h3>Historique des corrections sur 2024 / 2025</h3>
        ${bundle.historique_modifs.length === 0 ? `<p class="muted">Aucune modification sur l'historique pré-rempli.</p>` : `
          <table class="xl-table">
            <thead><tr><th>Date</th><th>Table / Année</th><th>Service</th><th>Champ</th><th>Avant → Après</th><th>Motif</th></tr></thead>
            <tbody>
              ${bundle.historique_modifs.map((h) => `
                <tr>
                  <td>${new Date(h.created_at).toLocaleString('fr-FR')}</td>
                  <td>${esc(h.table_cible)} (${h.annee})</td>
                  <td>${esc(h.service_libelle || '—')}</td>
                  <td><code>${esc(h.champ)}</code></td>
                  <td>${esc(h.ancienne_valeur || '∅')} → <strong>${esc(h.nouvelle_valeur || '∅')}</strong></td>
                  <td>${esc(h.motif)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `}
      </div>
    `;
  }

  document.getElementById('btn-adm-back-list').onclick = () => {
    adminCache.selectedAssoId = null;
    renderAdminDashboard(container, onBackHome);
  };
  container.querySelectorAll('[data-dtab]').forEach((btn) => {
    btn.onclick = () => {
      adminCache.selectedDetailTab = btn.dataset.dtab;
      renderAdminDetailView(container, bundle, onBackHome);
    };
  });
  document.getElementById('btn-adm-exp-one').onclick = async () => {
    try {
      await exportAssociationExcel(bundle, adminCache.territorialHandicap);
    } catch (err) {
      showToast(err.message || 'Erreur export Excel.', 'err');
    }
  };

  const btnOpenAsso = document.getElementById('btn-adm-open-asso');
  if (btnOpenAsso) {
    btnOpenAsso.onclick = () => {
      window.open(`${getBasePortalUrl()}?t=${a.access_token}`, '_blank', 'noopener');
    };
  }

  const btnVerify = document.getElementById('btn-adm-verify');
  if (btnVerify) {
    btnVerify.onclick = async () => {
      try {
        btnVerify.disabled = true;
        bundle.association = await adminUpdateAssociation(a.id, { is_verified: true });
        showToast('Association marquée comme vérifiée.', 'ok');
        renderAdminDetailView(container, bundle, onBackHome);
      } catch (err) {
        showToast(err.message, 'err');
      } finally {
        btnVerify.disabled = false;
      }
    };
  }
  const btnReopen = document.getElementById('btn-adm-reopen');
  if (btnReopen) {
    btnReopen.onclick = async () => {
      try {
        btnReopen.disabled = true;
        const updated = await staffSetDossierStatut(d.id, 'a_corriger');
        bundle.dossier = { ...bundle.dossier, ...updated };
        if (window.parent && window.parent !== window && window.location.origin !== 'null') {
          window.parent.postMessage({ type: 'CCMVR_ENFANCE_STATUS_UPDATED', statut: 'a_corriger' }, window.location.origin);
        }
        showToast('Dossier rouvert pour correction par l’association.', 'ok');
        renderAdminDetailView(container, bundle, onBackHome);
      } catch (err) {
        showToast(err.message, 'err');
      } finally {
        btnReopen.disabled = false;
      }
    };
  }
  const btnValidate = document.getElementById('btn-adm-validate');
  if (btnValidate) {
    btnValidate.onclick = async () => {
      try {
        btnValidate.disabled = true;
        const updated = await staffSetDossierStatut(d.id, 'valide');
        bundle.dossier = { ...bundle.dossier, ...updated };
        if (window.parent && window.parent !== window && window.location.origin !== 'null') {
          window.parent.postMessage({ type: 'CCMVR_ENFANCE_STATUS_UPDATED', statut: 'valide' }, window.location.origin);
        }
        showToast('Dossier validé CCMVR.', 'ok');
        renderAdminDetailView(container, bundle, onBackHome);
      } catch (err) {
        showToast(err.message, 'err');
      } finally {
        btnValidate.disabled = false;
      }
    };
  }
}
