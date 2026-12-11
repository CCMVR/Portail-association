import { computeSportScore } from './calcul-sport.js';
import { getMyDossierAuth, saveMyDossierAuth, submitMyDossierAuth } from './supabase-client.js';

export const state = {
  portalContext: null,
  config: null,
  dossier: null,
  documents: [],
  activeTab: 'notice',
  saveStatus: 'idle',
  dirty: false,
  conflictDetected: false,
  conflictMessage: '',
};

const listeners = new Set();
let saveTimer = null;
let saveGeneration = 0;
let activeSavePromise = null;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  listeners.forEach((fn) => {
    try { fn(state); } catch (_) {}
  });
}

export function isReadOnly() {
  const role = state.portalContext?.role || 'association';
  if (role === 'elu') return true;
  if (role === 'association') {
    const st = state.dossier?.statut;
    if (st === 'soumis' || st === 'valide') return true;
    const tier = state.portalContext?.account_tier || 'principal';
    const perms = state.portalContext?.asso_permissions || {};
    if (tier !== 'principal' && perms.edit_dossiers === false) return true;
  }
  return false;
}

export function canSubmit() {
  if (isReadOnly()) return false;
  const role = state.portalContext?.role || 'association';
  if (role === 'association') {
    const tier = state.portalContext?.account_tier || 'principal';
    const perms = state.portalContext?.asso_permissions || {};
    if (tier !== 'principal' && perms.submit_dossiers === false) return false;
  }
  return true;
}

export function getCurrentScore() {
  return computeSportScore(state.dossier?.grille_json || {}, state.config || {});
}

export async function loadPortalDossier(structureId = null) {
  const res = await getMyDossierAuth(structureId);
  state.config = res?.config || null;
  state.dossier = res?.dossier || null;
  state.documents = Array.isArray(res?.documents) ? res.documents : [];
  state.conflictDetected = false;
  state.dirty = false;
  state.saveStatus = 'idle';
  notify();
  return state.dossier;
}

function buildSavePayload() {
  const score = getCurrentScore();
  return {
    identite_json: state.dossier?.identite_json || {},
    grille_json: state.dossier?.grille_json || {},
    budget_json: state.dossier?.budget_json || {},
    attestation_json: state.dossier?.attestation_json || {},
    total_points: score.totalPoints,
    total_aides_directes: score.totalAidesDirectes,
    montant_simule: score.montantTotal,
  };
}

export function scheduleAutoSave() {
  if (isReadOnly() || !state.dossier) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveGeneration += 1;
  state.dirty = true;
  state.saveStatus = 'saving';
  if (window.parent && window.parent !== window && window.location.origin !== 'null') {
    window.parent.postMessage({ type: 'CCMVR_SPORT_DIRTY', dirty: true }, window.location.origin);
  }
  notify();
  saveTimer = setTimeout(() => { flushSave().catch(() => {}); }, 1100);
}

export async function flushSave() {
  if (isReadOnly() || !state.dossier) return null;
  if (activeSavePromise) {
    await activeSavePromise.catch(() => {});
    if (!state.dirty) return state.dossier;
  }
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const genAtStart = saveGeneration;
  state.saveStatus = 'saving';
  notify();

  const runSave = async () => {
    try {
      const updated = await saveMyDossierAuth(
        buildSavePayload(),
        state.dossier.updated_at || null,
        state.portalContext?.structure_id || null
      );
      if (updated) {
        state.dossier.updated_at = updated.updated_at || state.dossier.updated_at;
        state.dossier.statut = updated.statut || state.dossier.statut;
        state.dossier.total_points = updated.total_points ?? state.dossier.total_points;
        state.dossier.total_aides_directes = updated.total_aides_directes ?? state.dossier.total_aides_directes;
        state.dossier.montant_simule = updated.montant_simule ?? state.dossier.montant_simule;
        if (updated.portail_dossier_id) state.dossier.portail_dossier_id = updated.portail_dossier_id;
      }
      state.conflictDetected = false;
      if (saveGeneration === genAtStart) {
        state.dirty = false;
        state.saveStatus = 'saved';
        if (window.parent && window.parent !== window && window.location.origin !== 'null') {
          window.parent.postMessage({ type: 'CCMVR_SPORT_DIRTY', dirty: false }, window.location.origin);
        }
        notify();
      } else {
        state.dirty = true;
        scheduleAutoSave();
      }
      return state.dossier;
    } catch (err) {
      if (String(err?.message || '').includes('CONFLICT_UPDATED_AT')) {
        state.conflictDetected = true;
        state.conflictMessage = err.message;
      }
      state.saveStatus = 'error';
      notify();
      throw err;
    } finally {
      activeSavePromise = null;
    }
  };

  activeSavePromise = runSave();
  return activeSavePromise;
}

export async function submitFinalDossier() {
  if (activeSavePromise) {
    await activeSavePromise.catch(() => {});
  }
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const res = await submitMyDossierAuth(
    buildSavePayload(),
    state.dossier?.updated_at || null,
    state.portalContext?.structure_id || null
  );
  if (res?.dossier) state.dossier = res.dossier;
  state.dirty = false;
  state.saveStatus = 'saved';
  if (window.parent && window.parent !== window && window.location.origin !== 'null') {
    window.parent.postMessage({ type: 'CCMVR_SPORT_DIRTY', dirty: false }, window.location.origin);
  }
  notify();
  return res;
}
