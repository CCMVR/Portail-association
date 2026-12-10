// ==============================================================================
// SUPABASE EDGE FUNCTION : manage-tech-agent
// Gestion sécurisée des comptes Supabase Auth invisibles pour les Agents Techniques
// (<identifiant>@tech.ccmvr.local) — Aucun mot de passe en clair en base de données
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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const ALLOWED_MANAGER_ROLES = new Set(["admin", "service_technique", "pole_batiments"]);

function normalizeIdentifiant(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]/g, "");
}

function jsonResponse(cors: Record<string, string>, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

async function findAuthUserByEmail(
  adminClient: ReturnType<typeof createClient>,
  targetEmail: string,
) {
  const cleanEmail = targetEmail.toLowerCase();
  let page = 1;
  const perPage = 1000;
  while (page <= 50) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const users = data?.users || [];
    const found = users.find((u) => (u.email || "").toLowerCase() === cleanEmail);
    if (found) return found;
    if (users.length < perPage) break;
    page += 1;
  }
  return null;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse(corsHeaders, { error: "Méthode POST requise." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(corsHeaders, { error: "Secrets SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquants." }, 500);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse(corsHeaders, { error: "Authentification requise." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userRes?.user) {
      return jsonResponse(corsHeaders, { error: "Session utilisateur invalide ou expirée." }, 401);
    }

    const { data: callerProfile, error: profErr } = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", userRes.user.id)
      .single();

    if (profErr || !callerProfile || !ALLOWED_MANAGER_ROLES.has(callerProfile.role)) {
      return jsonResponse(corsHeaders, { error: "Droits insuffisants pour administrer les agents techniques." }, 403);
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
        return jsonResponse(corsHeaders, { error: "Prénom, nom et identifiant sont obligatoires." }, 400);
      }

      const techEmail = `${identifiant}@tech.ccmvr.local`;
      const profileRole = estChef ? "service_technique" : "agent_technique";
      const nomComplet = `${prenom} ${nom}`.trim();

      let existingAgent: Record<string, unknown> | null = null;
      if (body.id) {
        const { data, error } = await adminClient.from("agents_techniques").select("*").eq("id", body.id).maybeSingle();
        if (error) return jsonResponse(corsHeaders, { error: error.message }, 500);
        existingAgent = data;
      }

      // Vérifier l'unicité de l'identifiant avant toute modification Auth
      const { data: conflictAgent, error: confErr } = await adminClient
        .from("agents_techniques")
        .select("*")
        .eq("identifiant", identifiant)
        .maybeSingle();
      if (confErr) return jsonResponse(corsHeaders, { error: confErr.message }, 500);

      if (conflictAgent && existingAgent && conflictAgent.id !== existingAgent.id) {
        return jsonResponse(corsHeaders, { error: `L'identifiant « ${identifiant} » est déjà attribué à un autre agent.` }, 409);
      }
      if (!existingAgent && conflictAgent) {
        existingAgent = conflictAgent;
      }

      let authUserId = existingAgent?.auth_user_id ? String(existingAgent.auth_user_id) : "";

      if (authUserId) {
        if (authUserId === userRes.user.id && !actif) {
          return jsonResponse(corsHeaders, { error: "Vous ne pouvez pas désactiver votre propre compte." }, 400);
        }
        const { data: targetAuth, error: getAuthErr } = await adminClient.auth.admin.getUserById(authUserId);
        if (getAuthErr || !targetAuth?.user) {
          return jsonResponse(corsHeaders, { error: "Compte Auth technique introuvable." }, 404);
        }
        if (!String(targetAuth.user.email || "").toLowerCase().endsWith("@tech.ccmvr.local")) {
          return jsonResponse(corsHeaders, { error: "Action limitée aux comptes techniques (@tech.ccmvr.local)." }, 403);
        }

        const updateAuthPayload: Record<string, unknown> = {
          email: techEmail,
          email_confirm: true,
          ban_duration: actif ? "none" : "876000h",
        };
        if (codeAcces) {
          if (codeAcces.length < 6) {
            return jsonResponse(corsHeaders, { error: "Le code d'accès doit comporter au moins 6 caractères." }, 400);
          }
          updateAuthPayload.password = codeAcces;
        }
        const { error: updErr } = await adminClient.auth.admin.updateUserById(authUserId, updateAuthPayload);
        if (updErr) {
          return jsonResponse(corsHeaders, { error: updErr.message }, 400);
        }
      } else {
        if (codeAcces.length < 6) {
          return jsonResponse(corsHeaders, { error: "Le code d'accès doit comporter au moins 6 caractères." }, 400);
        }
        const { data: createdAuth, error: createAuthErr } = await adminClient.auth.admin.createUser({
          email: techEmail,
          password: codeAcces,
          email_confirm: true,
          user_metadata: { nom_complet: nomComplet, identifiant, type: "agent_technique" },
        });
        if (createAuthErr) {
          const foundAuth = await findAuthUserByEmail(adminClient, techEmail);
          if (!foundAuth) {
            return jsonResponse(corsHeaders, { error: createAuthErr.message }, 400);
          }
          authUserId = foundAuth.id;
          const { error: updFoundErr } = await adminClient.auth.admin.updateUserById(authUserId, {
            password: codeAcces,
            email_confirm: true,
            ban_duration: actif ? "none" : "876000h",
          });
          if (updFoundErr) {
            return jsonResponse(corsHeaders, { error: updFoundErr.message }, 400);
          }
        } else {
          authUserId = createdAuth.user.id;
        }
      }

      const { error: profUpsertErr } = await adminClient.from("profiles").upsert({
        id: authUserId,
        email: techEmail,
        nom_complet: nomComplet,
        role: profileRole,
        pole_code: "TECHNIQUE",
      });
      if (profUpsertErr) {
        return jsonResponse(corsHeaders, { error: profUpsertErr.message }, 500);
      }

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
        return jsonResponse(corsHeaders, { error: agErr.message }, 500);
      }
      return jsonResponse(corsHeaders, { success: true, agent: savedAgent });
    }

    if (action === "reset_code") {
      const agentId = String(body.id || "").trim();
      const newCode = String(body.code_acces || "").trim();
      if (!agentId || newCode.length < 6) {
        return jsonResponse(corsHeaders, { error: "ID agent et nouveau code (6 caractères minimum) requis." }, 400);
      }
      const { data: ag, error: agErr } = await adminClient.from("agents_techniques").select("*").eq("id", agentId).maybeSingle();
      if (agErr) return jsonResponse(corsHeaders, { error: agErr.message }, 500);
      if (!ag) return jsonResponse(corsHeaders, { error: "Agent introuvable." }, 404);

      const techEmail = `${normalizeIdentifiant(ag.identifiant)}@tech.ccmvr.local`;
      let authUserId = ag.auth_user_id ? String(ag.auth_user_id) : "";
      if (!authUserId) {
        const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
          email: techEmail,
          password: newCode,
          email_confirm: true,
        });
        if (cErr) {
          const found = await findAuthUserByEmail(adminClient, techEmail);
          if (!found) return jsonResponse(corsHeaders, { error: cErr.message }, 400);
          authUserId = found.id;
        } else {
          authUserId = created.user.id;
        }
        const { error: linkErr } = await adminClient
          .from("agents_techniques")
          .update({ auth_user_id: authUserId })
          .eq("id", agentId);
        if (linkErr) return jsonResponse(corsHeaders, { error: linkErr.message }, 500);

        const { error: pErr } = await adminClient.from("profiles").upsert({
          id: authUserId,
          email: techEmail,
          nom_complet: `${ag.prenom} ${ag.nom}`.trim(),
          role: ag.est_chef ? "service_technique" : "agent_technique",
          pole_code: "TECHNIQUE",
        });
        if (pErr) return jsonResponse(corsHeaders, { error: pErr.message }, 500);
      } else {
        const { data: targetAuth } = await adminClient.auth.admin.getUserById(authUserId);
        if (!String(targetAuth?.user?.email || "").toLowerCase().endsWith("@tech.ccmvr.local")) {
          return jsonResponse(corsHeaders, { error: "Action limitée aux comptes techniques (@tech.ccmvr.local)." }, 403);
        }
      }

      const { error: uErr } = await adminClient.auth.admin.updateUserById(authUserId, { password: newCode });
      if (uErr) return jsonResponse(corsHeaders, { error: uErr.message }, 400);
      return jsonResponse(corsHeaders, { success: true });
    }

    if (action === "toggle_active") {
      const agentId = String(body.id || "").trim();
      if (!agentId) {
        return jsonResponse(corsHeaders, { error: "ID agent requis." }, 400);
      }
      const actif = Boolean(body.actif);
      const { data: existing } = await adminClient.from("agents_techniques").select("auth_user_id").eq("id", agentId).maybeSingle();
      if (!existing) {
        return jsonResponse(corsHeaders, { error: "Agent introuvable." }, 404);
      }
      if (existing.auth_user_id === userRes.user.id && !actif) {
        return jsonResponse(corsHeaders, { error: "Vous ne pouvez pas désactiver votre propre compte." }, 400);
      }
      if (existing.auth_user_id) {
        const { data: targetAuth } = await adminClient.auth.admin.getUserById(existing.auth_user_id);
        if (targetAuth?.user && !String(targetAuth.user.email || "").toLowerCase().endsWith("@tech.ccmvr.local")) {
          return jsonResponse(corsHeaders, { error: "Action limitée aux comptes techniques (@tech.ccmvr.local)." }, 403);
        }
      }

      const { data: ag, error: fErr } = await adminClient
        .from("agents_techniques")
        .update({ actif, updated_at: new Date().toISOString() })
        .eq("id", agentId)
        .select()
        .single();
      if (fErr || !ag) return jsonResponse(corsHeaders, { error: fErr?.message || "Agent introuvable." }, 404);

      if (ag.auth_user_id) {
        const { error: banErr } = await adminClient.auth.admin.updateUserById(ag.auth_user_id, {
          ban_duration: actif ? "none" : "876000h",
        });
        if (banErr) return jsonResponse(corsHeaders, { error: banErr.message }, 500);
      }
      return jsonResponse(corsHeaders, { success: true, agent: ag });
    }

    if (action === "delete") {
      const agentId = String(body.id || "").trim();
      if (!agentId) {
        return jsonResponse(corsHeaders, { error: "ID agent requis." }, 400);
      }
      const { data: ag, error: fetchErr } = await adminClient
        .from("agents_techniques")
        .select("id, auth_user_id")
        .eq("id", agentId)
        .maybeSingle();
      if (fetchErr) return jsonResponse(corsHeaders, { error: fetchErr.message }, 500);
      if (!ag) return jsonResponse(corsHeaders, { error: "Agent introuvable." }, 404);

      if (ag.auth_user_id === userRes.user.id) {
        return jsonResponse(corsHeaders, { error: "Vous ne pouvez pas supprimer votre propre compte." }, 400);
      }

      if (ag.auth_user_id) {
        const { data: targetAuth } = await adminClient.auth.admin.getUserById(ag.auth_user_id);
        if (targetAuth?.user && !String(targetAuth.user.email || "").toLowerCase().endsWith("@tech.ccmvr.local")) {
          return jsonResponse(corsHeaders, { error: "Suppression limitée aux comptes techniques (@tech.ccmvr.local)." }, 403);
        }
      }

      const { error: delErr } = await adminClient.from("agents_techniques").delete().eq("id", agentId);
      if (delErr) return jsonResponse(corsHeaders, { error: delErr.message }, 500);

      if (ag.auth_user_id) {
        const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(ag.auth_user_id);
        if (delAuthErr) return jsonResponse(corsHeaders, { error: delAuthErr.message }, 500);
      }
      return jsonResponse(corsHeaders, { success: true });
    }

    return jsonResponse(corsHeaders, { error: `Action inconnue : ${action}` }, 400);
  } catch (err) {
    return jsonResponse(corsHeaders, { error: (err as Error)?.message || "Erreur serveur" }, 500);
  }
});
