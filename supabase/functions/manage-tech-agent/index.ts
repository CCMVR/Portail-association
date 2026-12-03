// ==============================================================================
// SUPABASE EDGE FUNCTION : manage-tech-agent
// Gestion sécurisée des comptes Supabase Auth invisibles pour les Agents Techniques
// (<identifiant>@tech.ccmvr.local) — Aucun mot de passe en clair en base de données
// ==============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_MANAGER_ROLES = new Set(["admin", "service_technique", "pole_batiments"]);

function normalizeIdentifiant(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]/g, "");
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Méthode POST requise." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Secrets SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquants." }, 500);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Authentification requise." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Vérification stricte de l'identité et du rôle de l'appelant
    const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userRes?.user) {
      return jsonResponse({ error: "Session utilisateur invalide ou expirée." }, 401);
    }

    const { data: callerProfile, error: profErr } = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", userRes.user.id)
      .single();

    if (profErr || !callerProfile || !ALLOWED_MANAGER_ROLES.has(callerProfile.role)) {
      return jsonResponse({ error: "Droits insuffisants pour administrer les agents techniques." }, 403);
    }

    const body = await req.json();
    const action = String(body.action || "upsert").toLowerCase();

    if (action === "create" || action === "update" || action === "upsert") {
      const prenom = String(body.prenom || "").trim();
      const nom = String(body.nom || "").trim().toUpperCase();
      const identifiant = normalizeIdentifiant(body.identifiant || `${prenom.charAt(0)}.${nom}`);
      const codeAcces = String(body.code_acces || "").trim();
      const specialite = String(body.specialite || "Agent technique polyvalent").trim();
      const telephone = String(body.telephone || "").trim();
      const estChef = Boolean(body.est_chef);
      const actif = body.actif !== false;

      if (!prenom || !nom || !identifiant) {
        return jsonResponse({ error: "Prénom, nom et identifiant sont obligatoires." }, 400);
      }

      const techEmail = `${identifiant}@tech.ccmvr.local`;
      const profileRole = estChef ? "service_technique" : "agent_technique";
      const nomComplet = `${prenom} ${nom}`.trim();

      // Rechercher un agent existant par id ou identifiant
      let existingAgent: Record<string, unknown> | null = null;
      if (body.id) {
        const { data } = await adminClient.from("agents_techniques").select("*").eq("id", body.id).maybeSingle();
        existingAgent = data;
      }
      if (!existingAgent) {
        const { data } = await adminClient.from("agents_techniques").select("*").eq("identifiant", identifiant).maybeSingle();
        existingAgent = data;
      }

      let authUserId = existingAgent?.auth_user_id ? String(existingAgent.auth_user_id) : "";

      if (!authUserId) {
        if (codeAcces.length < 6) {
          return jsonResponse({ error: "Le code d'accès doit comporter au moins 6 caractères." }, 400);
        }
        // Créer ou rattacher le compte Supabase Auth technique invisible
        const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
          email: techEmail,
          password: codeAcces,
          email_confirm: true,
          user_metadata: { nom_complet: nomComplet, identifiant, type: "agent_technique" },
        });
        if (createAuthErr) {
          // Si le compte Auth existe déjà (ex: migration d'un agent existant), le retrouver par email
          const { data: listRes } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const foundAuth = (listRes?.users || []).find((u) => (u.email || "").toLowerCase() === techEmail);
          if (!foundAuth) {
            return jsonResponse({ error: createAuthErr.message }, 400);
          }
          authUserId = foundAuth.id;
          await adminClient.auth.admin.updateUserById(authUserId, {
            password: codeAcces,
            email_confirm: true,
            ban_duration: actif ? "none" : "876000h",
          });
        } else {
          authUserId = createdAuth.user.id;
        }
      } else {
        const updateAuthPayload: Record<string, unknown> = {
          email: techEmail,
          email_confirm: true,
          ban_duration: actif ? "none" : "876000h",
        };
        if (codeAcces) {
          if (codeAcces.length < 6) {
            return jsonResponse({ error: "Le code d'accès doit comporter au moins 6 caractères." }, 400);
          }
          updateAuthPayload.password = codeAcces;
        }
        const { error: updErr } = await adminClient.auth.admin.updateUserById(authUserId, updateAuthPayload);
        if (updErr) {
          return jsonResponse({ error: updErr.message }, 400);
        }
      }

      // Synchroniser public.profiles
      const { error: profUpsertErr } = await adminClient.from("profiles").upsert({
        id: authUserId,
        email: techEmail,
        nom_complet: nomComplet,
        role: profileRole,
        pole_code: "TECHNIQUE",
      });
      if (profUpsertErr) {
        return jsonResponse({ error: profUpsertErr.message }, 500);
      }

      // Synchroniser public.agents_techniques (sans stocker de mot de passe en clair)
      const agentId = (existingAgent?.id as string) || body.id || crypto.randomUUID();
      const { data: savedAgent, error: agErr } = await adminClient
        .from("agents_techniques")
        .upsert({
          id: agentId,
          auth_user_id: authUserId,
          prenom,
          nom,
          identifiant,
          specialite,
          telephone: telephone || null,
          est_chef: estChef,
          actif,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (agErr) {
        return jsonResponse({ error: agErr.message }, 500);
      }
      return jsonResponse({ success: true, agent: savedAgent });
    }

    if (action === "reset_code") {
      const agentId = String(body.id || "");
      const newCode = String(body.code_acces || "").trim();
      if (!agentId || newCode.length < 6) {
        return jsonResponse({ error: "ID agent et nouveau code (6 caractères minimum) requis." }, 400);
      }
      const { data: ag } = await adminClient.from("agents_techniques").select("*").eq("id", agentId).single();
      if (!ag) return jsonResponse({ error: "Agent introuvable." }, 404);

      const techEmail = `${normalizeIdentifiant(ag.identifiant)}@tech.ccmvr.local`;
      let authUserId = ag.auth_user_id;
      if (!authUserId) {
        const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
          email: techEmail,
          password: newCode,
          email_confirm: true,
        });
        if (cErr) {
          const { data: listRes } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const found = (listRes?.users || []).find((u) => (u.email || "").toLowerCase() === techEmail);
          if (!found) return jsonResponse({ error: cErr.message }, 400);
          authUserId = found.id;
        } else {
          authUserId = created.user.id;
        }
        await adminClient.from("agents_techniques").update({ auth_user_id: authUserId }).eq("id", agentId);
        await adminClient.from("profiles").upsert({
          id: authUserId,
          email: techEmail,
          nom_complet: `${ag.prenom} ${ag.nom}`.trim(),
          role: ag.est_chef ? "service_technique" : "agent_technique",
          pole_code: "TECHNIQUE",
        });
      }
      const { error: uErr } = await adminClient.auth.admin.updateUserById(authUserId, { password: newCode });
      if (uErr) return jsonResponse({ error: uErr.message }, 400);
      return jsonResponse({ success: true });
    }

    if (action === "toggle_active") {
      const agentId = String(body.id || "");
      const actif = Boolean(body.actif);
      const { data: ag, error: fErr } = await adminClient
        .from("agents_techniques")
        .update({ actif, updated_at: new Date().toISOString() })
        .eq("id", agentId)
        .select()
        .single();
      if (fErr || !ag) return jsonResponse({ error: fErr?.message || "Agent introuvable." }, 404);
      if (ag.auth_user_id) {
        await adminClient.auth.admin.updateUserById(ag.auth_user_id, {
          ban_duration: actif ? "none" : "876000h",
        });
      }
      return jsonResponse({ success: true, agent: ag });
    }

    if (action === "delete") {
      const agentId = String(body.id || "");
      const { data: ag } = await adminClient.from("agents_techniques").select("auth_user_id").eq("id", agentId).maybeSingle();
      await adminClient.from("agents_techniques").delete().eq("id", agentId);
      if (ag?.auth_user_id) {
        await adminClient.auth.admin.deleteUser(ag.auth_user_id).catch(() => {});
      }
      return jsonResponse({ success: true });
    }

    return jsonResponse({ error: `Action inconnue : ${action}` }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error)?.message || "Erreur serveur" }, 500);
  }
});
