import { renderAdminRoot } from './admin/admin-dashboard.js';
import { STATUT_LABELS } from './config.js';
import {
  clearSession,
  flushSave,
  isReadOnly,
  loadByPortalAuth,
  loadByToken,
  state,
  subscribe,
} from './state.js';
import {
  authByCode,
  clearPortalSessionContext,
  getPortalUserProfile,
  lookupSirenApiGouv,
  registerNewAsso,
  setPortalSessionContext,
} from './supabase-client.js';
import { renderBilanTab } from './tabs/bilan.js';
import { renderCerfaFlow } from './tabs/cerfa-flow.js';
import { renderChargesTab } from './tabs/charges.js';
import { renderDeclarationTab } from './tabs/declaration.js';
import { renderDetailsTab } from './tabs/details.js';
import { renderIdentiteTab } from './tabs/identite.js';
import { renderNoticeTab } from './tabs/notice.js';
import { renderRecettesTab } from './tabs/recettes.js';
import { renderServicesTab } from './tabs/services.js';
import {
  applyCompletionStyling,
  closeModal,
  esc,
  openModal,
  showToast,
  updateFieldCompletionStyle,
} from './ui-helpers.js';
import { validateDossier } from './validation.js';

const TABS = [
  { id: 'notice', label: '1. Notice', render: renderNoticeTab, isNotice: true },
  { id: 'identite', label: '2. Fiche identité', render: renderIdentiteTab },
  { id: 'services', label: '3. Services', render: renderServicesTab },
  { id: 'details', label: '4. Détails', render: renderDetailsTab },
  { id: 'charges', label: '5. Charges', render: renderChargesTab },
  { id: 'recettes', label: '6. Recettes', render: renderRecettesTab },
  { id: 'bilan', label: '7. Bilan comptable', render: renderBilanTab },
  { id: 'declaration', label: '8. Déclaration & Pièces', render: renderDeclarationTab },
];

const viewLanding = document.getElementById('view-landing');
const viewAsso = document.getElementById('view-association');
const viewAdmin = document.getElementById('view-admin');
const headerAssoStatus = document.getElementById('header-asso-status');

const urlParams = new URLSearchParams(window.location.search);
const isEmbedded = urlParams.get('embedded') === '1';
const initialMode = urlParams.get('mode') || '';
const initialStructureId = urlParams.get('structure_id') || null;
const initialFocusSiren = urlParams.get('siren') || null;
let embeddedInitialized = false;
let embeddedBootInProgress = false;
let embeddedContextReceived = false;
let embeddedBootPromise = null;

function configureEmbeddedChrome() {
  if (!isEmbedded) return;
  const brand = document.getElementById('enfance-brand-block');
  const btnAdm = document.getElementById('btn-open-admin');
  const btnExit = document.getElementById('btn-exit-dossier');
  const hdr = document.getElementById('enfance-app-header');
  if (brand) brand.classList.add('hidden');
  if (btnAdm) btnAdm.classList.add('hidden');
  if (btnExit) btnExit.classList.add('hidden');
  if (hdr && initialMode !== 'asso') {
    hdr.classList.add('hidden');
  }
}

function showView(which) {
  document.documentElement.classList.remove('is-embedded-boot');
  viewLanding.classList.toggle('hidden', which !== 'landing');
  viewAsso.classList.toggle('hidden', which !== 'association');
  viewAdmin.classList.toggle('hidden', which !== 'admin');
  headerAssoStatus.classList.toggle('hidden', which !== 'association');
}

function updateHeaderStatus() {
  if (!state.data) return;
  const a = state.data.association;
  const d = state.data.dossier;
  document.getElementById('hdr-asso-nom').textContent = `${a.nom} (${a.siren})`;
  const badge = document.getElementById('hdr-statut-badge');
  badge.className = `badge badge-${d.statut}`;
  badge.textContent = STATUT_LABELS[d.statut] || d.statut;

  const saveEl = document.getElementById('hdr-save-status');
  saveEl.className = `save-indicator ${state.saveStatus}`;
  if (state.conflictDetected) saveEl.textContent = 'Conflit détecté';
  else if (state.saveStatus === 'saving') saveEl.textContent = 'Enregistrement...';
  else if (state.saveStatus === 'saved') saveEl.textContent = 'Enregistré ✓';
  else if (state.saveStatus === 'error') saveEl.textContent = 'Erreur de sauvegarde';
  else saveEl.textContent = isReadOnly() ? 'Verrouillé (lecture seule)' : 'Prêt';

  const manualBtn = document.getElementById('btn-manual-save');
  if (manualBtn) manualBtn.classList.toggle('hidden', isReadOnly());
}

function showConcurrencyConflictModal() {
  openModal({
    title: 'Modification concurrente détectée',
    htmlContent: `
      <div class="banner banner-danger">
        <strong>Protection anti-écrasement :</strong>
        ${esc(state.conflictMessage || "Ce dossier vient d'être modifié par un autre membre de votre association.")}
      </div>
      <p>
        Afin d'éviter d'écraser les saisies d'un collègue sur le même SIREN, l'enregistrement automatique a été mis en pause.
        Rechargez la dernière version enregistrée avant de poursuivre.
      </p>
      <div class="flex-between mt-2">
        <button type="button" class="btn btn-outline" id="btn-conflict-close">Fermer</button>
        <button type="button" class="btn btn-primary" id="btn-conflict-reload">Recharger les dernières saisies</button>
      </div>
    `,
  });
  document.getElementById('btn-conflict-close').onclick = closeModal;
  document.getElementById('btn-conflict-reload').onclick = async () => {
    closeModal();
    if (state.authMode === 'portal') {
      await loadByPortalAuth(state.portalStructureId);
    } else if (state.token) {
      await loadByToken(state.token);
    }
    showToast('Dernière version du dossier rechargée.', 'ok');
  };
}

function renderAssociationWorkspace() {
  if (!state.data) return;
  showView('association');
  updateHeaderStatus();

  const onlineWrap = document.getElementById('asso-online-wrapper');
  const cerfaWrap = document.getElementById('asso-cerfa-wrapper');

  if (state.data.dossier.parcours === 'cerfa') {
    onlineWrap.classList.add('hidden');
    cerfaWrap.classList.remove('hidden');
    renderCerfaFlow(cerfaWrap);
    applyCompletionStyling(viewAsso);
    return;
  }

  onlineWrap.classList.remove('hidden');
  cerfaWrap.classList.add('hidden');

  const checkRes = validateDossier(state);
  const tabsBar = document.getElementById('excel-tabs-bar');
  tabsBar.innerHTML = TABS.map((t) => {
    const hasErr = checkRes.blocking.some((b) => b.tab === t.id);
    const hasWarn = checkRes.warnings.some((w) => w.tab === t.id);
    return `
      <button type="button"
              class="excel-tab-btn ${t.isNotice ? 'tab-notice' : ''} ${state.activeTab === t.id ? 'active' : ''}"
              data-tab="${t.id}">
        <span>${t.label}</span>
        ${hasErr ? '<span class="tab-dot-err" title="Champs obligatoires à compléter"></span>' : (hasWarn ? '<span class="tab-dot-warn" title="Point d’attention"></span>' : '')}
      </button>
    `;
  }).join('');

  tabsBar.querySelectorAll('.excel-tab-btn').forEach((btn) => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab;
      renderAssociationWorkspace();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (isEmbedded && window.parent && window.parent !== window && window.location.origin !== 'null') {
        window.parent.postMessage({ type: 'CCMVR_ENFANCE_SCROLL_TOP' }, window.location.origin);
      }
    };
  });

  const panel = document.getElementById('excel-sheet-panel');
  const active = TABS.find((t) => t.id === state.activeTab) || TABS[0];
  active.render(panel);
  applyCompletionStyling(viewAsso);
}

subscribe((_st, reason) => {
  if (reason === 'save_status') {
    updateHeaderStatus();
    return;
  }
  if (reason === 'conflict') {
    updateHeaderStatus();
    showConcurrencyConflictModal();
    return;
  }
  if (reason === 'loaded' || reason === 'tab' || reason === 'submitted') {
    renderAssociationWorkspace();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (reason === 'tab' && isEmbedded && window.parent && window.parent !== window && window.location.origin !== 'null') {
      window.parent.postMessage({ type: 'CCMVR_ENFANCE_SCROLL_TOP' }, window.location.origin);
    }
  }
});

async function openToken(token, pushUrl = true) {
  try {
    await loadByToken(token);
    if (pushUrl) {
      const u = new URL(window.location.href);
      u.searchParams.set('t', token);
      u.hash = '';
      window.history.replaceState({}, '', u.toString());
    }
  } catch (err) {
    showToast(err.message, 'err');
    showView('landing');
  }
}

function goHome() {
  clearSession();
  const u = new URL(window.location.href);
  u.searchParams.delete('t');
  u.hash = '';
  window.history.replaceState({}, '', u.toString());
  showView('landing');
}

function openAdminView(options = {}) {
  showView('admin');
  if (!isEmbedded) {
    window.history.replaceState({}, '', `${window.location.pathname}#admin`);
  }
  renderAdminRoot(viewAdmin, goHome, options);
}

async function bootEmbeddedPortalMode(ctx = null) {
  if (embeddedBootPromise) {
    await embeddedBootPromise;
    if (!ctx) return embeddedInitialized;
  }
  if (!ctx && embeddedInitialized) {
    return true;
  }
  embeddedBootInProgress = true;
  embeddedBootPromise = (async () => {
    if (ctx) {
      await setPortalSessionContext(ctx);
    }
    const profile = await getPortalUserProfile();
    if (!profile) {
      return false;
    }

    const effectiveMode = ctx?.mode || initialMode || (profile.effectiveRole === 'association' ? 'asso' : profile.effectiveRole);
    const targetRole = ctx?.role || profile.effectiveRole;
    const targetStructureId = ctx?.structure_id || initialStructureId || profile.effectiveStructureId;
    const targetFocusSiren = ctx?.focus_siren || initialFocusSiren || null;

    if (effectiveMode === 'asso' || targetRole === 'association') {
      const effectiveTier = ctx?.account_tier || profile.account_tier || 'principal';
      const perms = ctx?.asso_permissions || profile.asso_permissions || null;
      const isSecondaire = targetRole === 'association' && effectiveTier === 'secondaire';
      state.portalCanEdit = isSecondaire && perms ? perms.edit_dossiers !== false : true;
      state.portalCanSubmit = isSecondaire && perms ? (perms.edit_dossiers !== false && perms.submit_dossiers !== false) : true;
      embeddedInitialized = true;
      try {
        await loadByPortalAuth(targetStructureId);
      } catch (err) {
        showView('association');
        const onlineWrap = document.getElementById('asso-online-wrapper');
        const cerfaWrap = document.getElementById('asso-cerfa-wrapper');
        if (onlineWrap) onlineWrap.classList.add('hidden');
        if (cerfaWrap) {
          cerfaWrap.classList.remove('hidden');
          cerfaWrap.innerHTML = `<div class="card"><div class="banner banner-danger">${esc(err.message)}</div></div>`;
        }
      }
      return true;
    }

    if (targetRole === 'admin' || targetRole === 'elu' || (targetRole === 'pole_metier' && profile.effectivePoleCode === 'ENFANCE')) {
      embeddedInitialized = true;
      openAdminView({
        role: targetRole === 'elu' || effectiveMode === 'elu' ? 'elu' : (targetRole === 'pole_metier' || effectiveMode === 'pole' ? 'pole_metier' : 'admin'),
        embedded: isEmbedded || window.self !== window.top,
        focusSiren: targetFocusSiren,
      });
      return true;
    }

    return false;
  })();

  try {
    return await embeddedBootPromise;
  } finally {
    embeddedBootInProgress = false;
    embeddedBootPromise = null;
  }
}

// ---------------------------------------------------------------------------
// Événements globaux & formulaires d'accueil
// ---------------------------------------------------------------------------
document.getElementById('modal-close-btn').onclick = closeModal;
document.getElementById('modal-backdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});

document.getElementById('btn-open-admin').onclick = () => openAdminView();
document.getElementById('btn-exit-dossier').onclick = goHome;

viewAsso.addEventListener('input', (e) => updateFieldCompletionStyle(e.target, viewAsso));
viewAsso.addEventListener('change', (e) => updateFieldCompletionStyle(e.target, viewAsso));
let completionTimer = null;
const completionObserver = new MutationObserver(() => {
  if (completionTimer) clearTimeout(completionTimer);
  completionTimer = setTimeout(() => applyCompletionStyling(viewAsso), 80);
});
completionObserver.observe(viewAsso, { childList: true, subtree: true });

document.getElementById('btn-manual-save').onclick = async () => {
  try {
    await flushSave();
    showToast('Brouillon enregistré.', 'ok');
  } catch (err) {
    showToast(`Erreur d'enregistrement : ${err.message}`, 'err');
  }
};

document.getElementById('form-login-code').onsubmit = async (e) => {
  e.preventDefault();
  const siren = document.getElementById('login-siren').value;
  const code = document.getElementById('login-code').value;
  const btn = document.getElementById('btn-login-code');
  try {
    btn.disabled = true;
    const res = await authByCode(siren, code);
    await openToken(res.access_token, true);
    showToast(`Bienvenue ${res.nom}`, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  } finally {
    btn.disabled = false;
  }
};

document.getElementById('btn-lookup-siren').onclick = async () => {
  const val = document.getElementById('reg-siren').value;
  const res = await lookupSirenApiGouv(val);
  if (!res) {
    showToast("Aucune association trouvée dans l'annuaire pour ce SIREN/SIRET.", 'err');
    return;
  }
  document.getElementById('reg-nom').value = res.nom;
  document.getElementById('reg-commune').value = res.commune;
  showToast('Données récupérées depuis l’annuaire officiel !', 'ok');
};

document.querySelectorAll('input[name="reg-parcours"]').forEach((rad) => {
  rad.addEventListener('change', () => {
    document.getElementById('box-parcours-enligne').classList.toggle('selected', rad.value === 'en_ligne' && rad.checked);
    document.getElementById('box-parcours-cerfa').classList.toggle('selected', rad.value === 'cerfa' && rad.checked);
  });
});

document.getElementById('form-register-new').onsubmit = async (e) => {
  e.preventDefault();
  const rawId = document.getElementById('reg-siren').value.replace(/\D/g, '');
  const siren = rawId.slice(0, 9);
  const siret = rawId.length === 14 ? rawId : '';
  const nom = document.getElementById('reg-nom').value;
  const commune = document.getElementById('reg-commune').value;
  const email = document.getElementById('reg-email').value;
  const parcours = document.querySelector('input[name="reg-parcours"]:checked')?.value || 'en_ligne';
  const btn = document.getElementById('btn-register-new');

  try {
    btn.disabled = true;
    const res = await registerNewAsso({ siren, siret, nom, email, commune, parcours });
    const directUrl = `${window.location.origin}${window.location.pathname}?t=${res.access_token}`;
    openModal({
      title: 'Dossier 2027 créé avec succès !',
      htmlContent: `
        <div class="banner banner-ok">
          <strong>Notez précieusement vos identifiants d'accès</strong> pour pouvoir reprendre votre dossier plus tard :
        </div>
        <p><strong>SIREN :</strong> <code>${esc(res.siren)}</code></p>
        <p><strong>Code d'accès personnel :</strong> <code style="font-size:16px;padding:2px 8px;background:#FFF2CC;border:1px solid #F4B084;">${esc(res.code_acces)}</code></p>
        <p><strong>Lien direct :</strong><br><input type="text" class="form-control form-control-neutral" value="${esc(directUrl)}" readonly onclick="this.select()"></p>
        <div class="flex-between mt-2">
          <button type="button" class="btn btn-outline" id="btn-copy-new-link">Copier le lien</button>
          <button type="button" class="btn btn-green" id="btn-enter-new-dossier">Accéder à mon dossier →</button>
        </div>
      `,
    });
    document.getElementById('btn-copy-new-link').onclick = async () => {
      try {
        await navigator.clipboard.writeText(directUrl);
        showToast('Lien copié !', 'ok');
      } catch {
        showToast('Impossible de copier automatiquement. Sélectionnez le lien ci-dessus.', 'err');
      }
    };
    document.getElementById('btn-enter-new-dossier').onclick = async () => {
      closeModal();
      await openToken(res.access_token, true);
    };
  } catch (err) {
    showToast(err.message, 'err');
  } finally {
    btn.disabled = false;
  }
};

// Écoute du contexte parent en mode embarqué iframe (Portail Unifié)
let lastEmbeddedCtx = null;
if (isEmbedded) {
  window.addEventListener('message', async (event) => {
    if (window.location.origin === 'null' || event.origin !== window.location.origin) return;
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'CCMVR_INIT_CONTEXT') {
      embeddedContextReceived = true;
      lastEmbeddedCtx = msg;
      await bootEmbeddedPortalMode(msg);
    } else if (msg.type === 'CCMVR_TOKEN_REFRESHED' && msg.access_token) {
      lastEmbeddedCtx = { ...(lastEmbeddedCtx || {}), access_token: msg.access_token };
      await setPortalSessionContext(lastEmbeddedCtx);
    } else if (msg.type === 'CCMVR_SIGNED_OUT') {
      clearPortalSessionContext();
      clearSession();
      showView('landing');
    }
  });

  if (typeof ResizeObserver !== 'undefined' && window.parent && window.parent !== window && window.location.origin !== 'null') {
    let heightTimer = null;
    const postHeight = () => {
      const h = Math.max(document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0);
      if (h > 0) {
        window.parent.postMessage({ type: 'CCMVR_ENFANCE_HEIGHT', height: h }, window.location.origin);
      }
    };
    const ro = new ResizeObserver(() => {
      if (heightTimer) clearTimeout(heightTimer);
      heightTimer = setTimeout(postHeight, 120);
    });
    if (document.body) ro.observe(document.body);
  }
}

// Initialisation au chargement
(async function init() {
  configureEmbeddedChrome();
  const token = urlParams.get('t');

  if (isEmbedded) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'CCMVR_ENFANCE_READY' }, window.location.origin);
    }
    // Fallback si déjà connecté dans la même origine sans attendre le postMessage
    setTimeout(async () => {
      if (!embeddedInitialized && !embeddedBootInProgress && !embeddedContextReceived) {
        const ok = await bootEmbeddedPortalMode(null);
        if (!ok) {
          showView('landing');
        }
      }
    }, 1500);
    return;
  }

  if (token) {
    await openToken(token, false);
  } else if (window.location.hash === '#admin') {
    openAdminView();
  } else {
    const ok = await bootEmbeddedPortalMode(null);
    if (!ok) {
      showView('landing');
    }
  }
})();
