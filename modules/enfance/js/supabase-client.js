import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';
import {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  STORAGE_BUCKET,
  MAX_FILE_BYTES,
  ALLOWED_MIME_TYPES,
} from './config.js';

const isEmbeddedMode = typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).get('embedded') === '1';

let portalAccessToken = null;
let portalSessionOverride = null;

const embeddedAwareFetch = (input, init = {}) => {
  if (isEmbeddedMode && portalAccessToken) {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined) || {});
    if (headers.has('apikey') || !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${portalAccessToken}`);
    } else if (headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${portalAccessToken}`);
    }
    return fetch(input, { ...init, headers });
  }
  return fetch(input, init);
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: !isEmbeddedMode,
    autoRefreshToken: !isEmbeddedMode,
  },
  global: {
    fetch: embeddedAwareFetch,
  },
});

export async function setPortalSessionContext(ctx) {
  portalSessionOverride = ctx || null;
  if (ctx?.access_token) {
    portalAccessToken = ctx.access_token;
    if (supabase.realtime && typeof supabase.realtime.setAuth === 'function') {
      try { supabase.realtime.setAuth(ctx.access_token); } catch {}
    }
  }
  if (!isEmbeddedMode && ctx?.access_token && ctx?.refresh_token) {
    try {
      await supabase.auth.setSession({
        access_token: ctx.access_token,
        refresh_token: ctx.refresh_token,
      });
    } catch (err) {
      console.warn('setPortalSessionContext setSession warning:', err);
    }
  }
}

export function clearPortalSessionContext() {
  portalAccessToken = null;
  portalSessionOverride = null;
}

export async function getPortalUserProfile() {
  let user = null;
  if (isEmbeddedMode && portalAccessToken) {
    try {
      const { data } = await supabase.auth.getUser(portalAccessToken);
      user = data?.user || null;
    } catch {}
  }
  if (!user) {
    const { data: sess } = await supabase.auth.getSession();
    user = sess?.session?.user || null;
  }
  if (!user) return null;

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, email, nom_complet, role, pole_code, structure_id, account_tier, access_status, asso_permissions')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !profile) return null;

  // En mode Supervision Admin, le parent peut transmettre le rôle/structure cible
  if (profile.role === 'admin' && portalSessionOverride) {
    return {
      ...profile,
      effectiveRole: portalSessionOverride.role || profile.role,
      effectivePoleCode: portalSessionOverride.pole_code ?? profile.pole_code,
      effectiveStructureId: portalSessionOverride.structure_id ?? profile.structure_id,
      isRealAdmin: true,
    };
  }

  return {
    ...profile,
    effectiveRole: profile.role,
    effectivePoleCode: profile.pole_code,
    effectiveStructureId: profile.structure_id,
    isRealAdmin: profile.role === 'admin',
  };
}

// ---------------------------------------------------------------------------
// API Entreprises (api.gouv.fr) — auto-complétion SIREN / SIRET publique
// ---------------------------------------------------------------------------
export async function lookupSirenApiGouv(query) {
  const clean = String(query || '').replace(/\D/g, '');
  if (clean.length !== 9 && clean.length !== 14) return null;
  const siren = clean.slice(0, 9);
  try {
    const resp = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(siren)}&per_page=3`);
    if (!resp.ok) return null;
    const json = await resp.json();
    const match = (json.results || []).find((r) => r.siren === siren) || (json.results || [])[0];
    if (!match) return null;
    const siege = match.siege || {};
    return {
      siren: match.siren,
      siret: clean.length === 14 ? clean : siege.siret || '',
      nom: match.nom_complet || match.nom_raison_sociale || '',
      commune: siege.libelle_commune || '',
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// RPC Portail Unifié (Authentification Supabase Portail)
// ---------------------------------------------------------------------------
export async function getMyDossierAuth(structureId = null) {
  const { data, error } = await supabase.rpc('demandesub2027_get_my_dossier_auth', {
    p_structure_id: structureId || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function saveMyDossierAuth(payload, expectedUpdatedAt = null, structureId = null) {
  const { data, error } = await supabase.rpc('demandesub2027_save_my_dossier_auth', {
    p_payload: payload,
    p_expected_updated_at: expectedUpdatedAt || null,
    p_structure_id: structureId || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function submitMyDossierAuth(payload, expectedUpdatedAt = null, structureId = null) {
  const { data, error } = await supabase.rpc('demandesub2027_submit_my_dossier_auth', {
    p_payload: payload || null,
    p_expected_updated_at: expectedUpdatedAt || null,
    p_structure_id: structureId || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

function sanitizeFileName(name) {
  return String(name || 'document')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
}

function resolveAllowedMimeType(file) {
  const raw = String(file?.type || '').toLowerCase();
  if (ALLOWED_MIME_TYPES.includes(raw)) return raw;
  const name = String(file?.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.png')) return 'image/png';
  return raw;
}

export async function uploadDocumentAuth(structureId, dossierId, docType, file, options = {}) {
  if (!file) throw new Error('Aucun fichier sélectionné.');
  if (!structureId) throw new Error('Structure associative non identifiée.');
  const resolvedMime = resolveAllowedMimeType(file);
  if (!ALLOWED_MIME_TYPES.includes(resolvedMime)) {
    throw new Error('Format non accepté. Utilisez uniquement un fichier PDF, JPG ou PNG.');
  }
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    throw new Error('La taille du fichier dépasse la limite autorisée (3 Mo maximum).');
  }

  const prefix = options.fileNamePrefix || '';
  const displayFileName = prefix && !file.name.toUpperCase().startsWith(prefix.toUpperCase())
    ? `${prefix}${file.name}`
    : file.name;
  const storagePrefix = options.storagePrefix || docType;
  const safeName = sanitizeFileName(file.name);
  const storagePath = `auth/${structureId}/${dossierId}/${storagePrefix}_${Date.now()}_${safeName}`;

  const { error: upErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      upsert: false,
      contentType: resolvedMime,
    });
  if (upErr) throw new Error(`Échec de l'envoi du fichier : ${upErr.message}`);

  const { data, error: regErr } = await supabase.rpc('demandesub2027_register_my_document_auth', {
    p_doc_type: docType,
    p_storage_path: storagePath,
    p_file_name: displayFileName,
    p_mime_type: resolvedMime,
    p_size_bytes: file.size,
    p_structure_id: structureId,
  });
  if (regErr) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => {});
    throw new Error(regErr.message);
  }
  return data;
}

// ---------------------------------------------------------------------------
// RPC Portail Association Héritées (Accès par jeton ?t= / SIREN + code)
// ---------------------------------------------------------------------------
export async function authByCode(sirenOrSiret, code) {
  const { data, error } = await supabase.rpc('demandesub2027_auth_by_code', {
    p_siren: sirenOrSiret,
    p_code: code,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function registerNewAsso({ siren, siret, nom, email, commune, parcours }) {
  const { data, error } = await supabase.rpc('demandesub2027_register_new_asso', {
    p_siren: siren || '',
    p_siret: siret || '',
    p_nom: nom,
    p_email: email,
    p_commune: commune || null,
    p_parcours: parcours || 'en_ligne',
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function getDossier(token) {
  const { data, error } = await supabase.rpc('demandesub2027_get_dossier', {
    p_token: token,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function saveDossier(token, payload, expectedUpdatedAt = null) {
  const { data, error } = await supabase.rpc('demandesub2027_save_dossier', {
    p_token: token,
    p_payload: payload,
    p_expected_updated_at: expectedUpdatedAt || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function submitDossier(token, payload, expectedUpdatedAt = null) {
  const { data, error } = await supabase.rpc('demandesub2027_submit_dossier', {
    p_token: token,
    p_payload: payload || null,
    p_expected_updated_at: expectedUpdatedAt || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function uploadDocument(token, dossierId, docType, file, options = {}) {
  if (!file) throw new Error('Aucun fichier sélectionné.');
  const resolvedMime = resolveAllowedMimeType(file);
  if (!ALLOWED_MIME_TYPES.includes(resolvedMime)) {
    throw new Error('Format non accepté. Utilisez uniquement un fichier PDF, JPG ou PNG.');
  }
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    throw new Error('La taille du fichier dépasse la limite autorisée (3 Mo maximum).');
  }

  const prefix = options.fileNamePrefix || '';
  const displayFileName = prefix && !file.name.toUpperCase().startsWith(prefix.toUpperCase())
    ? `${prefix}${file.name}`
    : file.name;
  const storagePrefix = options.storagePrefix || docType;
  const safeName = sanitizeFileName(file.name);
  const storagePath = `${token}/${dossierId}/${storagePrefix}_${Date.now()}_${safeName}`;

  const { error: upErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      upsert: false,
      contentType: resolvedMime,
    });
  if (upErr) throw new Error(`Échec de l'envoi du fichier : ${upErr.message}`);

  const { data, error: regErr } = await supabase.rpc('demandesub2027_register_document', {
    p_token: token,
    p_doc_type: docType,
    p_storage_path: storagePath,
    p_file_name: displayFileName,
    p_mime_type: resolvedMime,
    p_size_bytes: file.size,
  });
  if (regErr) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => {});
    throw new Error(regErr.message);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Auth & Opérations Back-Office (Admin CDG, Pôle ENFANCE, Élus en lecture seule)
// ---------------------------------------------------------------------------
function isAuthorizedBackofficeProfile(profile) {
  if (!profile) return false;
  const role = profile.effectiveRole || profile.role;
  const pole = profile.effectivePoleCode || profile.pole_code;
  return role === 'admin' || role === 'elu' || (role === 'pole_metier' && pole === 'ENFANCE');
}

export async function signInAdmin(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error) throw new Error(error.message);
  const profile = await getPortalUserProfile();
  if (!isAuthorizedBackofficeProfile(profile)) {
    await supabase.auth.signOut();
    throw new Error('Droits insuffisants : accès réservé au Contrôle de Gestion, au Pôle Enfance-Jeunesse ou aux Élus.');
  }
  return data;
}

export async function signOutAdmin() {
  await supabase.auth.signOut();
}

export async function getAdminSession() {
  const { data } = await supabase.auth.getSession();
  if (!data?.session?.user) return null;
  const profile = await getPortalUserProfile();
  if (!isAuthorizedBackofficeProfile(profile)) return null;
  return { session: data.session, profile };
}

async function fetchAllPages(queryBuilderFactory) {
  const pageSize = 1000;
  let from = 0;
  const allRows = [];
  while (true) {
    const { data, error } = await queryBuilderFactory().range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const chunk = data || [];
    allRows.push(...chunk);
    if (chunk.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

export async function staffFetchAllData() {
  const profile = await getPortalUserProfile();
  const isElu = (profile?.effectiveRole || profile?.role) === 'elu';
  const assoSource = isElu ? 'v_demandesub2027_associations_elu' : 'demandesub2027_associations';
  const dossierSource = isElu ? 'v_demandesub2027_dossiers_elu' : 'demandesub2027_dossiers';

  const [associations, dossiers, services, charges, recettes, bilans, documents, historique_modifs] = await Promise.all([
    fetchAllPages(() => supabase.from(assoSource).select('*').order('nom')),
    fetchAllPages(() => supabase.from(dossierSource).select('*').eq('annee_campagne', 2027)),
    fetchAllPages(() => supabase.from('demandesub2027_services').select('*').order('ordre')),
    fetchAllPages(() => supabase.from('demandesub2027_charges').select('*')),
    fetchAllPages(() => supabase.from('demandesub2027_recettes').select('*')),
    fetchAllPages(() => supabase.from('demandesub2027_bilan').select('*')),
    fetchAllPages(() => supabase.from('demandesub2027_documents').select('*').order('uploaded_at', { ascending: false })),
    fetchAllPages(() => supabase.from('demandesub2027_historique_modifs').select('*').order('created_at', { ascending: false })),
  ]);

  return {
    associations,
    dossiers,
    services,
    charges,
    recettes,
    bilans,
    documents,
    historique_modifs,
  };
}

export const adminFetchAllData = staffFetchAllData;

export async function adminUpdateDossier(dossierId, patch) {
  const { data, error } = await supabase
    .from('demandesub2027_dossiers')
    .update(patch)
    .eq('id', dossierId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function staffSetDossierStatut(enfanceDossierId, newStatut, motif = null) {
  const { data, error } = await supabase.rpc('demandesub2027_set_statut_staff', {
    p_enfance_dossier_id: enfanceDossierId,
    p_new_statut: newStatut,
    p_motif: motif,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function applyPropositionToPortail(enfanceDossierId, montantPropose, notesInternes = null) {
  const { data, error } = await supabase.rpc('demandesub2027_apply_proposition_to_portail', {
    p_enfance_dossier_id: enfanceDossierId,
    p_montant_propose: montantPropose,
    p_notes_internes: notesInternes,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminUpdateAssociation(assoId, patch) {
  const { data, error } = await supabase
    .from('demandesub2027_associations')
    .update(patch)
    .eq('id', assoId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminCreateAssociation({ siren, siret_siege, nom, commune, email_contact, parcours }) {
  const cleanSiren = String(siren || '').replace(/\D/g, '').slice(0, 9);
  if (!/^[0-9]{9}$/.test(cleanSiren)) throw new Error('SIREN invalide (9 chiffres requis).');

  const { data: asso, error: errA } = await supabase
    .from('demandesub2027_associations')
    .insert({
      siren: cleanSiren,
      siret_siege: siret_siege ? String(siret_siege).replace(/\D/g, '') : null,
      nom: String(nom || '').trim(),
      commune: commune ? String(commune).trim() : null,
      email_contact: email_contact ? String(email_contact).trim().toLowerCase() : null,
      created_by_self: false,
      is_verified: true,
    })
    .select()
    .single();
  if (errA) throw new Error(errA.message);

  const { error: errD } = await supabase
    .from('demandesub2027_dossiers')
    .insert({
      association_id: asso.id,
      annee_campagne: 2027,
      parcours: parcours || 'en_ligne',
      statut: 'non_commence',
    });
  if (errD) {
    await supabase.from('demandesub2027_associations').delete().eq('id', asso.id).catch(() => {});
    throw new Error(errD.message);
  }
  return asso;
}

export async function adminDeleteAssociation(assoId) {
  const { data, error } = await supabase.rpc('demandesub2027_delete_association_admin', {
    p_association_id: assoId,
  });
  if (error) throw new Error(error.message);
  const paths = Array.isArray(data?.storage_paths) ? data.storage_paths : [];
  if (paths.length > 0) {
    const { error: rmErr } = await supabase.storage.from(STORAGE_BUCKET).remove(paths);
    if (rmErr) console.warn('Suppression partielle Storage Enfance :', rmErr.message);
  }
  return data;
}

export function tryOpenLocalDesktopDocument(storagePath, bucket = STORAGE_BUCKET) {
  if (!storagePath || typeof window === 'undefined' || !window.parent || window.parent === window) {
    return Promise.resolve({ handled: false });
  }
  return new Promise((resolve) => {
    const reqId = `enf-doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

export async function adminGetSignedDocUrl(storagePath) {
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(storagePath, 180);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
