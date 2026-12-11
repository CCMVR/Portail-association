import { renderSportAdmin } from './admin/sport-dashboard.js';
import { STATUT_LABELS } from './config.js';
import { flushSave, isReadOnly, loadPortalDossier, state, subscribe } from './state.js';
import { clearPortalSessionContext, setPortalSessionContext } from './supabase-client.js';
import { renderBudgetTab } from './tabs/budget.js';
import { renderDeclarationTab } from './tabs/declaration.js';
import { renderGrilleTab } from './tabs/grille.js';
import { renderIdentiteTab } from './tabs/identite.js';
import { renderNoticeTab } from './tabs/notice.js';
import { closeModal, showToast } from './ui-helpers.js';

const TABS = [
  { id: 'notice', label: '1. Notice', render: renderNoticeTab },
  { id: 'identite', label: '2. Fiche Club', render: renderIdentiteTab },
  { id: 'grille', label: '3. Grille 7 Volets', render: renderGrilleTab },
  { id: 'budget', label: '4. Projet & Budget', render: renderBudgetTab },
  { id: 'declaration', label: '5. Pièces & Dépôt', render: renderDeclarationTab },
];

const viewLanding = document.getElementById('view-landing');
const viewAsso = document.getElementById('view-association');
const viewAdmin = document.getElementById('view-admin');
const headerAssoStatus = document.getElementById('header-asso-status');

const urlParams = new URLSearchParams(window.location.search);
const isEmbedded = urlParams.get('embedded') === '1';
let embeddedInitialized = false;

function showView(which) {
  document.documentElement.classList.remove('is-embedded-boot');
  viewLanding.classList.toggle('hidden', which !== 'landing');
  viewAsso.classList.toggle('hidden', which !== 'association');
  viewAdmin.classList.toggle('hidden', which !== 'admin');
  headerAssoStatus.classList.toggle('hidden', which !== 'association');
}

function updateHeaderStatus() {
  const d = state.dossier;
  if (!d) return;
  document.getElementById('hdr-club-nom').textContent = d.nom_club || 'Club Sportif';
  const badge = document.getElementById('hdr-statut-badge');
  badge.className = `badge badge-${d.statut || 'non_commence'}`;
  badge.textContent = STATUT_LABELS[d.statut] || d.statut;

  const saveEl = document.getElementById('hdr-save-status');
  saveEl.className = `save-indicator ${state.saveStatus}`;
  if (state.saveStatus === 'saving') saveEl.textContent = 'Enregistrement…';
  else if (state.saveStatus === 'saved') saveEl.textContent = 'Enregistré ✓';
  else if (state.saveStatus === 'error') saveEl.textContent = 'Erreur sauvegarde';
  else saveEl.textContent = isReadOnly() ? 'Lecture seule' : 'Prêt';

  const manualBtn = document.getElementById('btn-manual-save');
  if (manualBtn) manualBtn.classList.toggle('hidden', isReadOnly());
}

function renderTabsBar() {
  const bar = document.getElementById('sport-tabs-bar');
  bar.innerHTML = TABS.map((t) => `
    <button type="button" class="sport-tab-btn ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>
  `).join('');
  bar.querySelectorAll('.sport-tab-btn').forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });
}

function renderActiveTab() {
  const panel = document.getElementById('sport-sheet-panel');
  const t = TABS.find((x) => x.id === state.activeTab) || TABS[0];
  t.render(panel);
  renderTabsBar();
}

function switchTab(tabId) {
  if (state.dirty && !isReadOnly()) {
    flushSave().catch(() => {});
  }
  state.activeTab = tabId;
  renderActiveTab();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (isEmbedded && window.parent && window.parent !== window && window.location.origin !== 'null') {
    window.parent.postMessage({ type: 'CCMVR_SPORT_SCROLL_TOP' }, window.location.origin);
  }
}

window.addEventListener('sport-switch-tab', (e) => {
  if (e.detail) switchTab(e.detail);
});

subscribe(updateHeaderStatus);

document.getElementById('modal-close-btn').onclick = closeModal;
document.getElementById('btn-manual-save').onclick = async () => {
  try {
    await flushSave();
    showToast('Brouillon Sport 2027 enregistré.', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
};

async function bootFromContext(ctx) {
  if (embeddedInitialized) return;
  embeddedInitialized = true;
  state.portalContext = ctx;
  setPortalSessionContext(ctx);

  if (ctx.mode === 'admin' || ctx.mode === 'pole' || ctx.mode === 'elu' || ctx.role === 'admin' || ctx.role === 'pole_metier' || ctx.role === 'elu') {
    showView('admin');
    await renderSportAdmin(viewAdmin, ctx.role === 'elu' || ctx.mode === 'elu', ctx.focus_siren || null);
    return;
  }

  try {
    await loadPortalDossier(ctx.structure_id || null);
    showView('association');
    renderActiveTab();
  } catch (err) {
    showView('landing');
    showToast(err.message, 'err');
  }
}

if (isEmbedded) {
  const brand = document.getElementById('sport-brand-block');
  if (brand) brand.classList.add('hidden');

  window.addEventListener('message', async (event) => {
    if (window.location.origin === 'null' || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'CCMVR_SPORT_INIT_CONTEXT') {
      await bootFromContext(msg);
    } else if (msg.type === 'CCMVR_TOKEN_REFRESHED' && msg.access_token && state.portalContext) {
      state.portalContext.access_token = msg.access_token;
      setPortalSessionContext(state.portalContext);
    } else if (msg.type === 'CCMVR_SIGNED_OUT') {
      clearPortalSessionContext();
    }
  });

  if (typeof ResizeObserver !== 'undefined' && window.parent && window.parent !== window && window.location.origin !== 'null') {
    let t = null;
    const postH = () => {
      const h = Math.max(document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0);
      if (h > 0) window.parent.postMessage({ type: 'CCMVR_SPORT_HEIGHT', height: h }, window.location.origin);
    };
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(postH, 120);
    });
    if (document.body) ro.observe(document.body);
  }

  if (window.parent && window.parent !== window && window.location.origin !== 'null') {
    window.parent.postMessage({ type: 'CCMVR_SPORT_READY' }, window.location.origin);
  }
} else {
  showView('landing');
}
