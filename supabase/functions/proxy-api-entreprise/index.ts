// ==============================================================================
// SUPABASE EDGE FUNCTION : proxy-api-entreprise
// Relais sécurisé pour l'API Entreprise v4 DINUM / DJEPVA
// ==============================================================================
// Exige un JWT Supabase Auth valide et un contrôle RBAC sur public.profiles.
// Aucun paramètre `file_url` arbitraire accepté (protection anti-SSRF / vol de secret).
// ==============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const ALLOWED_ORIGINS = new Set([
  "https://ccmvr.github.io",
  "https://mjacquiot.github.io",
]);

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const allowOrigin = isAllowedOrigin(origin) ? origin! : "https://ccmvr.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}

const STAFF_ROLES = new Set([
  "admin",
  "pole_metier",
  "pole_accueil",
  "pole_batiments",
  "service_technique",
  "pole_dsi",
  "elu",
]);

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SIREN_REGEX = /^\d{9}$/;
const RNA_REGEX = /^W[0-9A-Z]{9}$/;

function jsonErr(cors: Record<string, string>, status: number, error: string, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "GET") {
    return jsonErr(corsHeaders, 405, "Méthode GET requise.");
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const token = Deno.env.get("API_ENTREPRISE_TOKEN");

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonErr(corsHeaders, 500, "Configuration serveur Supabase manquante.");
    }
    if (!token) {
      return jsonErr(corsHeaders, 500, "Configuration manquante : secret API_ENTREPRISE_TOKEN non défini sur Supabase.");
    }

    // 1. Authentification JWT stricte + vérification du profil RBAC
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonErr(corsHeaders, 401, "Authentification requise.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userRes?.user) {
      return jsonErr(corsHeaders, 401, "Session utilisateur invalide ou expirée.");
    }

    const { data: profile, error: profErr } = await adminClient
      .from("profiles")
      .select("role, structure_id, access_status")
      .eq("id", userRes.user.id)
      .maybeSingle();

    if (profErr || !profile) {
      return jsonErr(corsHeaders, 403, "Profil utilisateur introuvable ou non autorisé.");
    }

    const isStaff = STAFF_ROLES.has(profile.role);
    const isAsso = profile.role === "association" && Boolean(profile.structure_id);
    if (!isStaff && !isAsso) {
      return jsonErr(corsHeaders, 403, "Accès refusé à la passerelle API Entreprise.");
    }
    if (isAsso && (profile.access_status || "actif") !== "actif") {
      return jsonErr(corsHeaders, 403, "Votre compte associatif est en attente de validation ou désactivé.");
    }

    let ownSiren = "";
    let ownRna = "";
    if (isAsso) {
      const { data: ownStruct } = await adminClient
        .from("structures")
        .select("siret, rna")
        .eq("id", profile.structure_id)
        .maybeSingle();
      ownSiren = String(ownStruct?.siret || "").replace(/\D/g, "").slice(0, 9);
      ownRna = String(ownStruct?.rna || "").trim().toUpperCase();
    }

    const url = new URL(req.url);
    const ccmvrSiret = "20007342700011";
    const anneeContexte = new Date().getFullYear();

    // 2. Téléchargement d'un fichier PDF binaire via file_uuid uniquement (aucun file_url arbitraire)
    const fileUuid = (url.searchParams.get("file_uuid") || "").trim();
    if (fileUuid) {
      if (!UUID_REGEX.test(fileUuid)) {
        return jsonErr(corsHeaders, 400, "Paramètre file_uuid invalide.");
      }

      if (isAsso) {
        const ownIdentifier = ownRna || ownSiren;
        if (!ownIdentifier) {
          return jsonErr(corsHeaders, 403, "Structure associative sans identifiant SIREN/RNA valide.");
        }
        const checkUrl = `https://entreprise.api.gouv.fr/v4/djepva/api-association/associations/${encodeURIComponent(ownIdentifier)}?context=CCMVR_Gestion_Conventions&recipient=${ccmvrSiret}&object=Instruction_dossiers_subventions_${anneeContexte}`;
        const checkResp = await fetch(checkUrl, {
          headers: {
            "Authorization": `Bearer ${token}`,
            "Accept": "application/json",
          },
        });
        if (!checkResp.ok) {
          return jsonErr(corsHeaders, 403, "Impossible de vérifier l'appartenance du document pour votre structure.");
        }
        const checkRaw = await checkResp.text();
        if (!checkRaw.toLowerCase().includes(fileUuid.toLowerCase())) {
          return jsonErr(corsHeaders, 403, "Accès refusé : ce document n'appartient pas à votre structure associative.");
        }
      }

      const targetFileUrl = `https://entreprise.api.gouv.fr/proxy/files/${encodeURIComponent(fileUuid)}?context=CCMVR_Gestion_Conventions&recipient=${ccmvrSiret}&object=Instruction_dossiers_subventions_${anneeContexte}`;

      const fileResponse = await fetch(targetFileUrl, {
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/pdf, application/octet-stream, */*",
        },
      });

      if (!fileResponse.ok) {
        return jsonErr(corsHeaders, fileResponse.status, "Le serveur national de l'État (DINUM / RNA) n'a pas pu restituer le fichier.", {
          status: fileResponse.status,
        });
      }

      const contentType = fileResponse.headers.get("content-type") || "application/pdf";
      const safeFileName = `${fileUuid.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;

      return new Response(fileResponse.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": contentType,
          "Content-Disposition": `inline; filename="${safeFileName}"`,
        },
      });
    }

    // 3. Récupération des métadonnées DJEPVA / RNA (SIREN 9 chiffres ou RNA W + 9 alphanum)
    const rawSiren = (url.searchParams.get("siren") || "").replace(/\s+/g, "").slice(0, 9);
    const rawRna = (url.searchParams.get("rna") || "").replace(/\s+/g, "").toUpperCase();
    const identifier = rawRna || rawSiren;

    if (!identifier || (!SIREN_REGEX.test(identifier) && !RNA_REGEX.test(identifier))) {
      return jsonErr(corsHeaders, 400, "Identifiant 'siren' (9 chiffres), 'rna' (W...) ou 'file_uuid' valide obligatoire.");
    }

    if (isAsso) {
      const matchesOwn =
        (SIREN_REGEX.test(identifier) && ownSiren && identifier === ownSiren) ||
        (RNA_REGEX.test(identifier) && ownRna && identifier === ownRna);
      if (!matchesOwn) {
        return jsonErr(corsHeaders, 403, "Consultation limitée à votre propre structure associative.");
      }
    }

    const targetUrl = `https://entreprise.api.gouv.fr/v4/djepva/api-association/associations/${encodeURIComponent(identifier)}?context=CCMVR_Gestion_Conventions&recipient=${ccmvrSiret}&object=Instruction_dossiers_subventions_${anneeContexte}`;

    const apiResponse = await fetch(targetUrl, {
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/json",
      },
    });

    const rawText = await apiResponse.text();
    let data: unknown = null;
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      return jsonErr(corsHeaders, 502, "Réponse non JSON reçue de l'API Entreprise.");
    }

    return new Response(JSON.stringify(data), {
      status: apiResponse.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return jsonErr(corsHeaders, 500, (error as Error)?.message || "Erreur interne Edge Function.");
  }
});
