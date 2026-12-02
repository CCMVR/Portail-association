// ==============================================================================
// SUPABASE EDGE FUNCTION : proxy-api-entreprise
// Relais sécurisé pour l'API Entreprise v4 DINUM / DJEPVA
// ==============================================================================
// 
// OBJECTIF :
// 1. Masquer le jeton confidentiel (Bearer 3fbf31bf...) côté serveur
// 2. Éliminer totalement les erreurs de blocage CORS du navigateur client
// 
// DÉPLOIEMENT EN 2 COMMANDES CLI :
// 1. Configuration du secret :
//    supabase secrets set API_ENTREPRISE_TOKEN=3fbf31bf-0832-460a-8eeb-aac4f2a90c35
// 2. Déploiement :
//    supabase functions deploy proxy-api-entreprise --no-verify-jwt
// ==============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

serve(async (req) => {
  // 1. Réponse immédiate aux requêtes OPTIONS (Preflight CORS du navigateur)
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const token = Deno.env.get("API_ENTREPRISE_TOKEN") || "eyJhbGciOiJIUzI1NiJ9.eyJ1aWQiOiIzZmJmMzFiZi0wODMyLTQ2MGEtOGVlYi1hYWM0ZjJhOTBjMzUiLCJqdGkiOiIzZmJmMzFiZi0wODMyLTQ2MGEtOGVlYi1hYWM0ZjJhOTBjMzUiLCJzY29wZXMiOlsiYXNzb2NpYXRpb25zX2RqZXB2YSIsInVuaXRlc19sZWdhbGVzX2V0YWJsaXNzZW1lbnRzX2luc2VlIiwib3Blbl9kYXRhIl0sInN1YiI6IkNvbnRyw7RsZSBkZSBnZXN0aW9uIiwiZXh0cmFfaW5mbyI6e30sImlhdCI6MTcyNzM0NTE5NiwidmVyc2lvbiI6IjEuMCIsImV4cCI6MTgzNDEzNTE2MX0.e1Oo_SKTEMp0BajLZYaZFp5-lYu_C5zijTiS-6O_Kw8";
    const ccmvrSiret = "20007342700011";

    // 2. Traitement d'un téléchargement de fichier PDF binaire (statuts, PV, comptes)
    const fileUuid = url.searchParams.get("file_uuid");
    const fileUrlParam = url.searchParams.get("file_url");
    if (fileUuid || fileUrlParam) {
      const targetFileUrl = fileUrlParam || `https://entreprise.api.gouv.fr/proxy/files/${fileUuid}?context=CCMVR_Gestion_Conventions&recipient=${ccmvrSiret}&object=Instruction_dossiers_subventions_2026`;

      const fileResponse = await fetch(targetFileUrl, {
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/pdf, application/octet-stream, */*",
        },
      });

      if (!fileResponse.ok) {
        const errorText = await fileResponse.text();
        return new Response(JSON.stringify({
          error: "Le serveur national de l'État (DINUM / RNA) n'a pas pu restituer le fichier.",
          status: fileResponse.status,
          detail: errorText
        }), {
          status: fileResponse.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const contentType = fileResponse.headers.get("content-type") || "application/pdf";
      const disposition = fileResponse.headers.get("content-disposition") || `inline; filename="${fileUuid || 'document'}.pdf"`;

      return new Response(fileResponse.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": contentType,
          "Content-Disposition": disposition,
        }
      });
    }

    // 3. Traitement de la récupération des métadonnées d'une association (SIREN / RNA)
    const identifier = (url.searchParams.get("siren") || url.searchParams.get("rna") || "").replace(/\s+/g, "");

    if (!identifier) {
      return new Response(JSON.stringify({ error: "Identifiant 'siren', 'rna' ou 'file_uuid' obligatoire." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Appel serveur à serveur sécurisé vers la DINUM (hors navigateur, CORS inactif)
    const targetUrl = `https://entreprise.api.gouv.fr/v4/djepva/api-association/associations/${identifier}?context=CCMVR_Gestion_Conventions&recipient=${ccmvrSiret}&object=Instruction_dossiers_subventions_2026`;

    const apiResponse = await fetch(targetUrl, {
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/json",
      },
    });

    const data = await apiResponse.json();

    return new Response(JSON.stringify(data), {
      status: apiResponse.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message || "Erreur interne Edge Function" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
