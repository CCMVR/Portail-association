import { STORAGE_BUCKET, SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';

let portalSession = null;

export function setPortalSessionContext(ctx) {
  portalSession = ctx ? { ...ctx } : null;
}

export function clearPortalSessionContext() {
  portalSession = null;
}

function getAuthToken() {
  return portalSession?.access_token || SUPABASE_ANON_KEY;
}

async function callRpc(fnName, params = {}) {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = text;
  }
  if (!resp.ok) {
    throw new Error(data?.message || data?.error || data?.hint || `Erreur RPC ${fnName} (${resp.status})`);
  }
  return data;
}

async function restGet(path) {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
    },
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw new Error(data?.message || `Erreur GET ${path} (${resp.status})`);
  }
  return data;
}

export async function getMyDossierAuth(structureId = null) {
  return callRpc('sport2027_get_my_dossier_auth', { p_structure_id: structureId || null });
}

export async function saveMyDossierAuth(payload, expectedUpdatedAt = null, structureId = null) {
  return callRpc('sport2027_save_my_dossier_auth', {
    p_payload: payload,
    p_expected_updated_at: expectedUpdatedAt,
    p_structure_id: structureId || null,
  });
}

export async function submitMyDossierAuth(payload, expectedUpdatedAt = null, structureId = null) {
  return callRpc('sport2027_submit_my_dossier_auth', {
    p_payload: payload,
    p_expected_updated_at: expectedUpdatedAt,
    p_structure_id: structureId || null,
  });
}

export async function uploadSportDocument(dossierId, structureId, docType, file) {
  if (!structureId) {
    throw new Error('Identifiant de structure manquant pour le dépôt sécurisé.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${structureId}/sport2027/${Date.now()}_${safeName}`;

  const upResp = await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: file,
  });
  if (!upResp.ok) {
    const errText = await upResp.text().catch(() => '');
    throw new Error(`Upload impossible (${upResp.status}) : ${errText}`);
  }

  const insResp = await fetch(`${SUPABASE_URL}/rest/v1/sport_documents_2027`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      dossier_id: dossierId,
      doc_type: docType,
      file_name: file.name,
      storage_path: storagePath,
      mime_type: file.type || 'application/pdf',
      size_bytes: file.size || 0,
    }),
  });
  const rows = await insResp.json().catch(() => []);
  if (!insResp.ok) {
    throw new Error(rows?.message || `Enregistrement pièce impossible (${insResp.status})`);
  }
  return Array.isArray(rows) ? rows[0] : rows;
}

export async function deleteSportDocument(docId) {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/sport_documents_2027?id=eq.${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
    },
  });
  if (!resp.ok) {
    throw new Error(`Suppression impossible (${resp.status})`);
  }
}

export async function listSportDocuments(dossierId) {
  if (!dossierId) return [];
  const rows = await restGet(`sport_documents_2027?dossier_id=eq.${encodeURIComponent(dossierId)}&select=*&order=created_at.desc`);
  return Array.isArray(rows) ? rows : [];
}

export function tryOpenLocalDesktopDocument(storagePath, bucket = STORAGE_BUCKET) {
  if (!storagePath || typeof window === 'undefined' || !window.parent || window.parent === window) {
    return Promise.resolve({ handled: false });
  }
  return new Promise((resolve) => {
    const reqId = `sport-doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      resolve({ handled: false });
    }, 800);
    const onMsg = (ev) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (!d || d.type !== 'CCMVR_OPEN_STORAGE_DOC_RESULT' || d.request_id !== reqId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve({ handled: Boolean(d.handled), local_path: d.local_path || null });
    };
    window.addEventListener('message', onMsg);
    try {
      window.parent.postMessage({
        type: 'CCMVR_OPEN_STORAGE_DOC',
        request_id: reqId,
        storage_path: storagePath,
        bucket,
      }, window.location.origin);
    } catch (_) {
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve({ handled: false });
    }
  });
}

export async function getSportDocumentSignedUrl(storagePath, expiresIn = 300) {
  if (!storagePath) throw new Error('Chemin de fichier manquant.');
  const encodedPath = String(storagePath).split('/').map(encodeURIComponent).join('/');
  const resp = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${STORAGE_BUCKET}/${encodedPath}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${getAuthToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw new Error(data?.message || data?.error || `Accès pièce impossible (${resp.status})`);
  }
  const raw = data?.signedURL || data?.signedUrl || '';
  if (!raw) throw new Error('URL signée non reçue.');
  if (raw.startsWith('http')) return raw;
  return raw.startsWith('/storage/v1') ? `${SUPABASE_URL}${raw}` : `${SUPABASE_URL}/storage/v1${raw.startsWith('/') ? '' : '/'}${raw}`;
}

export async function listAdminSportDossiers(isElu = false) {
  const table = isElu
    ? 'v_sport_dossiers_2027_elu?select=*&order=nom_club.asc'
    : 'sport_dossiers_2027?select=*&order=nom_club.asc';
  const [cfgRows, dossiers] = await Promise.all([
    restGet('sport_campagnes_config?annee=eq.2027&select=*'),
    restGet(table),
  ]);
  return {
    config: Array.isArray(cfgRows) && cfgRows[0] ? cfgRows[0] : null,
    dossiers: Array.isArray(dossiers) ? dossiers : [],
  };
}

export async function saveCampagneConfig(annee, valeurPoint, enveloppeCible, baremeJson) {
  return callRpc('sport2027_save_campagne_config', {
    p_annee: annee,
    p_valeur_point: valeurPoint,
    p_enveloppe_cible: enveloppeCible,
    p_bareme_json: baremeJson,
  });
}

export async function applyPropositionToPortail(sportDossierId, montantPropose, notesInternes = null) {
  return callRpc('sport2027_apply_proposition_to_portail', {
    p_sport_dossier_id: sportDossierId,
    p_montant_propose: montantPropose,
    p_notes_internes: notesInternes,
  });
}

export async function setStatutStaff(sportDossierId, newStatut, motif = null) {
  return callRpc('sport2027_set_statut_staff', {
    p_sport_dossier_id: sportDossierId,
    p_new_statut: newStatut,
    p_motif: motif,
  });
}

export async function listPortailDossierJustificatifs(portailDossierId) {
  if (!portailDossierId) return [];
  try {
    const rows = await restGet(`justificatifs_dossiers?dossier_id=eq.${encodeURIComponent(portailDossierId)}&select=*&order=created_at.desc`);
    return Array.isArray(rows) ? rows : [];
  } catch (_) {
    return [];
  }
}
