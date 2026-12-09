// ==============================================================================
// SUPABASE EDGE FUNCTION : send-email (Relais Brevo + OTP Serveur Sécurisés)
// ==============================================================================
// - Les e-mails génériques (`send_notification` / défaut) exigent un JWT staff valide.
// - Les flux OTP d'inscription (`request_signup_otp` / `complete_signup_with_otp`)
//   et de signature (`request_signature_otp` / `verify_signature_otp`) génèrent,
//   hashent (SHA-256) et vérifient les codes strictement côté serveur dans `ccmvr_otps`,
//   avec templates HTML construits côté serveur et rate-limiting.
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

const STAFF_ROLES = new Set([
  "admin",
  "pole_metier",
  "pole_accueil",
  "pole_batiments",
  "service_technique",
  "pole_dsi",
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsonRes(cors: Record<string, string>, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function buildServerEmailHtml(opts: {
  badgeText: string;
  title: string;
  subtitle: string;
  contentHtml: string;
  noticeText?: string;
}): string {
  const primaryColor = "#0f766e";
  const darkColor = "#0f172a";
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:20px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#334155;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table width="620" border="0" cellspacing="0" cellpadding="0" style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <tr><td style="background:${primaryColor};padding:24px 30px;color:#ffffff;">
          <table width="100%" border="0" cellspacing="0" cellpadding="0"><tr>
            <td>
              <div style="font-size:11px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:#99f6e4;margin-bottom:4px;">Communauté de Communes Marches du Velay Rochebaron</div>
              <h1 style="margin:0;font-size:19px;font-weight:800;color:#ffffff;line-height:1.3;">${escapeHtml(opts.title)}</h1>
              <p style="margin:4px 0 0 0;font-size:13px;color:#ccfbf1;">${escapeHtml(opts.subtitle)}</p>
            </td>
            <td align="right" valign="top">
              <span style="display:inline-block;background:rgba(255,255,255,0.2);color:#ffffff;font-size:11px;font-weight:700;padding:4px 10px;border-radius:20px;border:1px solid rgba(255,255,255,0.3);">${escapeHtml(opts.badgeText)}</span>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 30px;">
          ${opts.contentHtml}
          <div style="margin-top:32px;padding-top:20px;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;line-height:1.6;">
            <strong style="color:${darkColor};">Pôle Contrôle de Gestion &amp; Vie Associative</strong><br>
            Communauté de Communes Marches du Velay Rochebaron<br>
            ZA La Borie 1, 9 rue de l'Épée, BP 7060, 43120 Monistrol-sur-Loire<br>
            Tél. : 04 71 61 74 34 &bull; Courriel : contact@marchesduvelayrochebaron.fr
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:14px 30px;border-top:1px solid #e2e8f0;text-align:center;font-size:11px;color:#94a3b8;line-height:1.5;">
          ${escapeHtml(opts.noticeText || "Notification officielle automatisée émise par la CCMVR. Conformément au RGPD, vous disposez d'un droit d'accès et de rectification auprès de la collectivité.")}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function sendViaBrevo(params: {
  brevoApiKey: string;
  senderEmail: string;
  to: string;
  recipientName: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
}): Promise<{ ok: boolean; status: number; messageId?: string; error?: string }> {
  const brevoResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "api-key": params.brevoApiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: { name: "CCMVR - Service Subventions", email: params.senderEmail.trim() },
      to: [{ email: params.to.trim(), name: (params.recipientName || params.to).trim() }],
      subject: params.subject,
      htmlContent: params.htmlContent,
      textContent: params.textContent || undefined,
    }),
  });

  const rawText = await brevoResponse.text();
  let result: Record<string, unknown> = {};
  try {
    result = rawText ? JSON.parse(rawText) : {};
  } catch {
    result = {};
  }

  if (!brevoResponse.ok) {
    return {
      ok: false,
      status: brevoResponse.status,
      error: String(result.message || `Erreur relais messagerie (${brevoResponse.status})`),
    };
  }
  return { ok: true, status: 200, messageId: String(result.messageId || "") };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonRes(corsHeaders, 405, { success: false, error: "Méthode POST requise." });
  }

  try {
    const brevoApiKey = Deno.env.get("BREVO_API_KEY");
    const senderEmail = Deno.env.get("SENDER_EMAIL");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!brevoApiKey || !senderEmail || !supabaseUrl || !serviceRoleKey) {
      return jsonRes(corsHeaders, 500, {
        success: false,
        error: "Configuration serveur manquante (BREVO_API_KEY, SENDER_EMAIL ou clés Supabase).",
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json();
    const action = String(body.action || "send_notification").toLowerCase();

    // --------------------------------------------------------------------------
    // ACTION 1 : Demande OTP d'inscription (génération + rate-limit serveur)
    // --------------------------------------------------------------------------
    if (action === "request_signup_otp") {
      const email = String(body.email || "").trim().toLowerCase();
      const nomAsso = String(body.nomAsso || "Association").trim().slice(0, 200);
      if (!EMAIL_REGEX.test(email)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Adresse e-mail invalide." });
      }

      // Vérifier si un compte Auth existe déjà avec cet email
      const { data: existingProf } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("email", email)
        .maybeSingle();
      if (existingProf) {
        return jsonRes(corsHeaders, 409, {
          success: false,
          error: "Cette adresse e-mail possède déjà un compte sur le portail. Veuillez vous connecter ou utiliser « Mot de passe oublié ».",
        });
      }

      // Rate-limit : max 3 codes générés sur 15 min par adresse email
      const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count } = await adminClient
        .from("ccmvr_otps")
        .select("id", { count: "exact", head: true })
        .eq("purpose", "signup")
        .ilike("email", email)
        .gte("created_at", windowStart);

      if ((count || 0) >= 3) {
        return jsonRes(corsHeaders, 429, {
          success: false,
          error: "Trop de demandes de code pour cette adresse e-mail. Réessayez dans 15 minutes.",
        });
      }

      const otpCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`signup:${email}:${otpCode}`);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      const { error: insErr } = await adminClient.from("ccmvr_otps").insert({
        purpose: "signup",
        email,
        code_hash: codeHash,
        expires_at: expiresAt,
      });
      if (insErr) {
        return jsonRes(corsHeaders, 500, { success: false, error: "Impossible de créer le jeton OTP." });
      }

      const contentHtml = `
        <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour,</p>
        <p style="font-size:14px;color:#334155;line-height:1.6;">
          Vous venez d'initier la création de votre compte extranet sur le <b>Portail des Subventions &amp; Conventions</b> de la CCMVR
          pour l'association <b>${escapeHtml(nomAsso)}</b>.
        </p>
        <div style="background:#f0fdfa;border:2px dashed #0f766e;padding:22px;text-align:center;border-radius:8px;margin:24px 0;">
          <span style="font-size:12px;font-weight:bold;color:#0f766e;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:8px;">Votre code d'activation temporaire :</span>
          <span style="font-family:monospace,Courier;font-size:34px;font-weight:800;letter-spacing:8px;color:#0f766e;background:#ffffff;padding:8px 20px;border-radius:6px;border:1px solid #99f6e4;display:inline-block;">${otpCode}</span>
          <p style="margin:12px 0 0 0;font-size:12px;color:#64748b;">Ce code à usage unique expire dans <b>15 minutes</b>.</p>
        </div>
        <p style="font-size:13px;color:#64748b;line-height:1.5;">Saisissez ce code sur la page d'inscription pour valider définitivement votre adresse e-mail et activer votre accès.</p>
      `;

      const html = buildServerEmailHtml({
        badgeText: "Activation de Compte",
        title: "Vérification de votre Adresse E-mail",
        subtitle: "Code de sécurité pour finaliser votre inscription",
        contentHtml,
        noticeText: "Si vous n'avez pas sollicité la création de ce compte, veuillez ignorer ce message.",
      });

      const sent = await sendViaBrevo({
        brevoApiKey,
        senderEmail,
        to: email,
        recipientName: nomAsso,
        subject: `[CCMVR] Validation de votre compte associatif — Code : ${otpCode}`,
        htmlContent: html,
      });

      if (!sent.ok) {
        return jsonRes(corsHeaders, sent.status, { success: false, error: sent.error });
      }
      return jsonRes(corsHeaders, 200, { success: true, messageId: sent.messageId });
    }

    // --------------------------------------------------------------------------
    // ACTION 2 : Vérification OTP & Création atomique Compte + Structure + Profil
    // --------------------------------------------------------------------------
    if (action === "complete_signup_with_otp") {
      const p = body.payload || {};
      const email = String(p.email || p.email_contact || "").trim().toLowerCase();
      const password = String(p.password || "").trim();
      const otpCode = String(body.code || "").trim();
      const cleanSiret = String(p.siret || "").replace(/\s+/g, "");

      if (!EMAIL_REGEX.test(email) || password.length < 6 || !/^\d{6}$/.test(otpCode)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "E-mail, mot de passe (≥ 6 car.) ou code OTP invalide." });
      }
      if (!/^\d{14}$/.test(cleanSiret)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Numéro SIRET invalide (14 chiffres requis)." });
      }

      const { data: otpRow } = await adminClient
        .from("ccmvr_otps")
        .select("*")
        .eq("purpose", "signup")
        .ilike("email", email)
        .is("consumed_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!otpRow) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Aucun code d'activation actif pour cette adresse e-mail." });
      }
      if (new Date(otpRow.expires_at).getTime() < Date.now()) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Ce code a expiré. Veuillez demander un nouveau code." });
      }
      if ((otpRow.attempts || 0) >= (otpRow.max_attempts || 5)) {
        return jsonRes(corsHeaders, 429, { success: false, error: "Nombre maximal d'essais atteint. Veuillez demander un nouveau code." });
      }

      const expectedHash = await sha256Hex(`signup:${email}:${otpCode}`);
      if (expectedHash !== otpRow.code_hash) {
        await adminClient.from("ccmvr_otps").update({ attempts: (otpRow.attempts || 0) + 1 }).eq("id", otpRow.id);
        return jsonRes(corsHeaders, 400, { success: false, error: "Code incorrect. Vérifiez les 6 chiffres reçus par e-mail." });
      }

      // Vérifier si la structure SIRET existe déjà et si elle est déjà revendiquée
      const { data: existingStruct } = await adminClient
        .from("structures")
        .select("*")
        .eq("siret", cleanSiret)
        .maybeSingle();

      if (existingStruct) {
        const { data: claimedProf } = await adminClient
          .from("profiles")
          .select("id")
          .eq("structure_id", existingStruct.id)
          .limit(1)
          .maybeSingle();
        if (claimedProf) {
          return jsonRes(corsHeaders, 409, {
            success: false,
            error: `Cette association (SIRET ${cleanSiret}) dispose déjà d'un compte actif sur le portail.`,
          });
        }
        const existingContact = String(existingStruct.email_contact || "").trim().toLowerCase();
        if (existingContact && !/@association\.local$/.test(existingContact) && existingContact !== email) {
          return jsonRes(corsHeaders, 403, {
            success: false,
            error: "Cette fiche association pré-importée est associée à une autre adresse de contact officielle. Contactez le Contrôle de Gestion CCMVR.",
          });
        }
      }

      const nomOfficiel = String(p.nom_officiel || existingStruct?.nom_officiel || "").trim();
      if (!nomOfficiel) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Nom officiel de l'association requis." });
      }

      const repPrenom = String(p.representant_prenom || "").trim();
      const repNom = String(p.representant_nom || "").trim();
      const cleanFonction = String(p.representant_fonction || "Président(e)")
        .replace(/\s*\([^)]*\)\s*$/, "")
        .trim() || "Président(e)";
      const signataireCer = `${repPrenom} ${repNom}`.trim() || nomOfficiel;

      // Créer l'utilisateur Supabase Auth déjà confirmé (e-mail vérifié par OTP)
      const { data: authCreated, error: authErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nom_officiel: nomOfficiel, siret: cleanSiret },
      });

      if (authErr || !authCreated?.user) {
        const msg = authErr?.message || "Impossible de créer le compte utilisateur.";
        const isDup = /already been registered|already exists/i.test(msg);
        return jsonRes(corsHeaders, isDup ? 409 : 400, {
          success: false,
          error: isDup
            ? "Cette adresse e-mail possède déjà un compte sur le portail. Veuillez vous connecter ou utiliser « Mot de passe oublié »."
            : msg,
        });
      }

      const newUserId = authCreated.user.id;
      let savedStruct: Record<string, unknown> | null = null;

      try {
        if (existingStruct) {
          const { data: updStruct, error: sErr } = await adminClient
            .from("structures")
            .update({
              rna: existingStruct.rna || p.rna || null,
              nom_dusage: existingStruct.nom_dusage || p.nom_dusage || existingStruct.nom_officiel,
              adresse_siege: existingStruct.adresse_siege || p.adresse_siege || null,
              code_postal: existingStruct.code_postal || p.code_postal || null,
              ville: existingStruct.ville || p.ville || null,
              email_contact: email,
              telephone: p.telephone || existingStruct.telephone || null,
              representant_prenom: repPrenom || existingStruct.representant_prenom || null,
              representant_nom: repNom || existingStruct.representant_nom || null,
              representant_fonction: cleanFonction,
              signataire_cer_nom: signataireCer,
              date_signature_cer: existingStruct.date_signature_cer || new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", existingStruct.id)
            .select()
            .single();
          if (sErr) throw sErr;
          savedStruct = updStruct;
        } else {
          const { data: insStruct, error: sErr } = await adminClient
            .from("structures")
            .insert({
              siret: cleanSiret,
              rna: p.rna || null,
              nom_officiel: nomOfficiel,
              nom_dusage: p.nom_dusage || nomOfficiel,
              adresse_siege: p.adresse_siege || null,
              code_postal: p.code_postal || null,
              ville: p.ville || null,
              email_contact: email,
              telephone: p.telephone || null,
              representant_prenom: repPrenom || null,
              representant_nom: repNom || null,
              representant_fonction: cleanFonction,
              iban: "",
              bic: "",
              signataire_cer_nom: signataireCer,
              date_signature_cer: new Date().toISOString(),
            })
            .select()
            .single();
          if (sErr) throw sErr;
          savedStruct = insStruct;
        }

        const { error: profErr } = await adminClient.from("profiles").upsert({
          id: newUserId,
          email,
          nom_complet: signataireCer,
          role: "association",
          pole_code: null,
          structure_id: savedStruct!.id,
          updated_at: new Date().toISOString(),
        });
        if (profErr) throw profErr;

        await adminClient.from("ccmvr_otps").update({ consumed_at: new Date().toISOString(), user_id: newUserId }).eq("id", otpRow.id);
      } catch (dbErr) {
        // Rollback propre de l'utilisateur Auth en cas d'échec BDD
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
        return jsonRes(corsHeaders, 500, { success: false, error: (dbErr as Error)?.message || "Erreur d'enregistrement de la structure." });
      }

      // E-mail de bienvenue non bloquant
      const welcomeHtml = buildServerEmailHtml({
        badgeText: "Compte Activé",
        title: "Bienvenue sur le Portail CCMVR",
        subtitle: "Création de compte association & accès extranet",
        contentHtml: `
          <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(signataireCer)}</b>,</p>
          <p style="font-size:14px;color:#334155;line-height:1.6;">Nous vous confirmons la création réussie de votre espace association sur le <b>Portail Intercommunal des Subventions &amp; Conventions</b> de la CCMVR.</p>
          <div style="background:#f0fdfa;border-left:4px solid #0f766e;padding:16px;border-radius:6px;margin:20px 0;">
            <ul style="margin:0;padding-left:18px;font-size:13px;color:#334155;line-height:1.7;">
              <li><b>Association :</b> ${escapeHtml(nomOfficiel)}</li>
              <li><b>SIRET :</b> ${escapeHtml(cleanSiret)}</li>
              <li><b>Identifiant de connexion :</b> ${escapeHtml(email)}</li>
              <li><b>Contrat d'Engagement Républicain (CER) :</b> Signé &amp; rattaché</li>
            </ul>
          </div>
        `,
      });
      await sendViaBrevo({
        brevoApiKey,
        senderEmail,
        to: email,
        recipientName: nomOfficiel,
        subject: `[CCMVR] Confirmation de création de votre compte association — ${nomOfficiel}`,
        htmlContent: welcomeHtml,
      }).catch(() => {});

      return jsonRes(corsHeaders, 200, { success: true, structure: savedStruct });
    }

    // --------------------------------------------------------------------------
    // À PARTIR D'ICI : JWT UTILISATEUR OBLIGATOIRE
    // --------------------------------------------------------------------------
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonRes(corsHeaders, 401, { success: false, error: "Authentification requise." });
    }

    const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userRes?.user) {
      return jsonRes(corsHeaders, 401, { success: false, error: "Session utilisateur invalide ou expirée." });
    }

    const { data: callerProfile } = await adminClient
      .from("profiles")
      .select("role, structure_id, email")
      .eq("id", userRes.user.id)
      .maybeSingle();

    if (!callerProfile) {
      return jsonRes(corsHeaders, 403, { success: false, error: "Profil utilisateur introuvable." });
    }

    // --------------------------------------------------------------------------
    // ACTION 3 : Demande OTP de Signature Électronique (Association propriétaire)
    // --------------------------------------------------------------------------
    if (action === "request_signature_otp") {
      const conventionId = String(body.convention_id || "").trim();
      const signataireId = String(body.signataire_id || "").trim();
      if (!conventionId) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Identifiant de convention requis." });
      }

      const { data: conv } = await adminClient
        .from("conventions")
        .select("*")
        .eq("id", conventionId)
        .maybeSingle();
      if (!conv) {
        return jsonRes(corsHeaders, 404, { success: false, error: "Convention introuvable." });
      }
      if (callerProfile.role === "association" && conv.structure_id !== callerProfile.structure_id) {
        return jsonRes(corsHeaders, 403, { success: false, error: "Accès refusé à cette convention." });
      }
      if (callerProfile.role !== "association" && !STAFF_ROLES.has(callerProfile.role)) {
        return jsonRes(corsHeaders, 403, { success: false, error: "Rôle non autorisé." });
      }
      if (!["TRANSMIS_ASSO", "SIGNE_CCMVR"].includes(String(conv.statut_signature || ""))) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Cette convention n'est pas en attente de signature association." });
      }

      const { data: struct } = await adminClient
        .from("structures")
        .select("*")
        .eq("id", conv.structure_id)
        .single();

      // Résoudre le signataire habilité depuis la base (jamais depuis un email arbitraire client)
      const signataires = Array.isArray(struct.signataires_habilites) ? struct.signataires_habilites : [];
      const chosenSig = signataires.find((s: Record<string, unknown>) => String(s?.id || "") === signataireId) || signataires[0];
      const repName = chosenSig
        ? `${chosenSig.prenom || ""} ${chosenSig.nom || ""}`.trim()
        : (`${struct.representant_prenom || ""} ${struct.representant_nom || ""}`.trim() || "Président(e)");
      const repFonction = String(chosenSig?.fonction || struct.representant_fonction || "Mandataire habilité(e)");
      const targetEmail = String(chosenSig?.email || struct.email_contact || callerProfile.email || "").trim().toLowerCase();

      if (!EMAIL_REGEX.test(targetEmail)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Aucune adresse e-mail valide pour le signataire." });
      }

      const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count } = await adminClient
        .from("ccmvr_otps")
        .select("id", { count: "exact", head: true })
        .eq("purpose", "signature")
        .eq("convention_id", conventionId)
        .gte("created_at", windowStart);
      if ((count || 0) >= 5) {
        return jsonRes(corsHeaders, 429, { success: false, error: "Trop de codes de signature demandés. Réessayez dans 15 minutes." });
      }

      const otpCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`signature:${userRes.user.id}:${conventionId}:${otpCode}`);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      await adminClient.from("ccmvr_otps").insert({
        purpose: "signature",
        email: targetEmail,
        user_id: userRes.user.id,
        convention_id: conventionId,
        code_hash: codeHash,
        expires_at: expiresAt,
      });

      const montantNum = Number(body.montant || 0);
      const montantFmt = montantNum > 0
        ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(montantNum)
        : "";

      const contentHtml = `
        <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(repName)}</b>,</p>
        <p style="font-size:14px;color:#334155;line-height:1.6;">
          Vous avez initié la procédure de <b>Signature Électronique Simple (SES)</b> pour la convention <b>#${escapeHtml(conv.code_hex || "ACTE")}</b>
          liant <b>${escapeHtml(struct.nom_officiel)}</b> à la CCMVR${montantFmt ? ` (${escapeHtml(montantFmt)})` : ""}.
        </p>
        <div style="background:#f0fdfa;border:2px dashed #0f766e;padding:22px;text-align:center;border-radius:8px;margin:24px 0;">
          <span style="font-size:12px;font-weight:bold;color:#0f766e;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:8px;">Votre code secret de signature :</span>
          <span style="font-family:monospace,Courier;font-size:34px;font-weight:800;letter-spacing:8px;color:#0f766e;background:#ffffff;padding:8px 20px;border-radius:6px;border:1px solid #99f6e4;display:inline-block;">${otpCode}</span>
          <p style="margin:12px 0 0 0;font-size:12px;color:#64748b;">Ce code à usage unique expire dans <b>15 minutes</b>.</p>
        </div>
        <div style="background:#f8fafc;border-left:4px solid #cbd5e1;padding:12px 16px;border-radius:4px;font-size:12px;color:#64748b;line-height:1.5;">
          Conformément à l'article 1367 du Code civil et au règlement eIDAS, la validation de ce code vaut consentement exprès aux clauses de la convention.
        </div>
      `;

      const html = buildServerEmailHtml({
        badgeText: "Signature Électronique",
        title: "Validation de Signature Contractuelle",
        subtitle: `Convention #${conv.code_hex || "ACTE"} — Code de sécurité`,
        contentHtml,
        noticeText: "Ce code de validation a valeur de signature contractuelle. Ne le communiquez à aucun tiers.",
      });

      const sent = await sendViaBrevo({
        brevoApiKey,
        senderEmail,
        to: targetEmail,
        recipientName: repName,
        subject: `[CCMVR] Code de signature électronique — Convention #${conv.code_hex || "ACTE"}`,
        htmlContent: html,
      });

      if (!sent.ok) {
        return jsonRes(corsHeaders, sent.status, { success: false, error: sent.error });
      }
      return jsonRes(corsHeaders, 200, {
        success: true,
        email: targetEmail,
        repName,
        repFonction,
      });
    }

    // --------------------------------------------------------------------------
    // ACTION 4 : Vérification OTP Signature & Scellement Serveur SHA-256
    // --------------------------------------------------------------------------
    if (action === "verify_signature_otp") {
      const conventionId = String(body.convention_id || "").trim();
      const otpCode = String(body.code || "").trim();
      const repName = String(body.repName || "").trim();
      const repFonction = String(body.repFonction || "Mandataire habilité(e)").trim();

      if (!conventionId || !/^\d{6}$/.test(otpCode)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Code à 6 chiffres et convention requis." });
      }

      const { data: conv } = await adminClient
        .from("conventions")
        .select("*")
        .eq("id", conventionId)
        .maybeSingle();
      if (!conv) {
        return jsonRes(corsHeaders, 404, { success: false, error: "Convention introuvable." });
      }
      if (callerProfile.role === "association" && conv.structure_id !== callerProfile.structure_id) {
        return jsonRes(corsHeaders, 403, { success: false, error: "Accès refusé à cette convention." });
      }
      if (!["TRANSMIS_ASSO", "SIGNE_CCMVR"].includes(String(conv.statut_signature || ""))) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Convention non ouverte à la signature." });
      }

      const { data: otpRow } = await adminClient
        .from("ccmvr_otps")
        .select("*")
        .eq("purpose", "signature")
        .eq("user_id", userRes.user.id)
        .eq("convention_id", conventionId)
        .is("consumed_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!otpRow) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Session de signature expirée ou inexistante. Redemandez un code." });
      }
      if (new Date(otpRow.expires_at).getTime() < Date.now()) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Le code de signature a expiré." });
      }
      if ((otpRow.attempts || 0) >= (otpRow.max_attempts || 5)) {
        return jsonRes(corsHeaders, 429, { success: false, error: "Trop de tentatives erronées. Redemandez un nouveau code." });
      }

      const expectedHash = await sha256Hex(`signature:${userRes.user.id}:${conventionId}:${otpCode}`);
      if (expectedHash !== otpRow.code_hash) {
        await adminClient.from("ccmvr_otps").update({ attempts: (otpRow.attempts || 0) + 1 }).eq("id", otpRow.id);
        return jsonRes(corsHeaders, 400, { success: false, error: "Code de signature incorrect." });
      }

      const dateIso = new Date().toISOString();
      const sealDigest = await sha256Hex(`${conventionId}|${conv.code_hex}|${otpRow.email}|${dateIso}|${userRes.user.id}`);
      const sealHash = `SES-SHA256-${sealDigest.slice(0, 24).toUpperCase()}`;

      const { data: struct } = await adminClient
        .from("structures")
        .select("nom_officiel, representant_prenom, representant_nom, representant_fonction")
        .eq("id", conv.structure_id)
        .single();

      const finalRepName = repName || `${struct.representant_prenom || ""} ${struct.representant_nom || ""}`.trim() || "Président(e)";
      const auditTrail = {
        signataire_nom: finalRepName,
        signataire_fonction: repFonction || struct.representant_fonction || "Mandataire habilité(e)",
        email: otpRow.email,
        date: dateIso,
        seal_hash: sealHash,
        methode: "OTP E-mail Serveur (SES eIDAS Art. 1367 Code Civil)",
        statut_juridique: "VALIDE_ET_OPPOSABLE",
      };

      const hasPresidente = Boolean(conv.date_signature_ccmvr || conv.statut_signature === "SIGNE_CCMVR");
      const nextStatut = hasPresidente ? "VALIDE" : "SIGNE_ASSO";

      const { data: updatedConv, error: updErr } = await adminClient
        .from("conventions")
        .update({
          statut_signature: nextStatut,
          date_signature_asso: dateIso,
          audit_signature_asso: auditTrail,
        })
        .eq("id", conventionId)
        .select()
        .single();

      if (updErr) {
        return jsonRes(corsHeaders, 500, { success: false, error: updErr.message });
      }

      await adminClient.from("ccmvr_otps").update({ consumed_at: dateIso }).eq("id", otpRow.id);

      const horodatage = new Date(dateIso).toLocaleString("fr-FR");
      const receiptHtml = buildServerEmailHtml({
        badgeText: "Acte Paraphé",
        title: "Récépissé de Signature Électronique",
        subtitle: `Convention #${conv.code_hex || "ACTE"} validée et scellée`,
        contentHtml: `
          <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(finalRepName)}</b>,</p>
          <p style="font-size:14px;color:#334155;line-height:1.6;">Votre signature électronique a été apposée avec succès sur la <b>Convention #${escapeHtml(conv.code_hex || "ACTE")}</b> (${escapeHtml(struct.nom_officiel)}).</p>
          <div style="background:#f0fdf4;border-left:4px solid #16a34a;padding:18px;border-radius:6px;margin:20px 0;">
            <ul style="margin:0;padding-left:20px;font-size:13px;color:#334155;line-height:1.8;">
              <li><b>Signataire :</b> ${escapeHtml(finalRepName)}</li>
              <li><b>E-mail vérifié :</b> ${escapeHtml(otpRow.email)}</li>
              <li><b>Horodatage certifié :</b> ${escapeHtml(horodatage)}</li>
              <li><b>Empreinte SHA-256 :</b> <code style="font-size:11px;background:#e2e8f0;padding:2px 6px;border-radius:4px;">${escapeHtml(sealHash)}</code></li>
            </ul>
          </div>
        `,
      });

      await sendViaBrevo({
        brevoApiKey,
        senderEmail,
        to: otpRow.email,
        recipientName: finalRepName,
        subject: `[CCMVR] Récépissé officiel d'émargement — Convention #${conv.code_hex || "ACTE"} signée`,
        htmlContent: receiptHtml,
      }).catch(() => {});

      return jsonRes(corsHeaders, 200, {
        success: true,
        convention: updatedConv,
        sealHash,
        auditTrail,
      });
    }

    // --------------------------------------------------------------------------
    // ACTION 5 : Relais de notification métier (réservé strictement au Staff)
    // --------------------------------------------------------------------------
    if (!STAFF_ROLES.has(callerProfile.role)) {
      return jsonRes(corsHeaders, 403, {
        success: false,
        error: "L'envoi direct de courriels métier est réservé aux agents habilités de la CCMVR.",
      });
    }

    const { to, recipientName, subject, htmlContent, textContent } = body;
    const cleanTo = String(to || "").trim();
    const cleanSubject = String(subject || "").trim();
    const cleanHtml = String(htmlContent || "");

    if (!EMAIL_REGEX.test(cleanTo) || !cleanSubject || !cleanHtml) {
      return jsonRes(corsHeaders, 400, { success: false, error: "Paramètres obligatoires : to valide, subject, htmlContent." });
    }
    if (cleanSubject.length > 250 || cleanHtml.length > 100_000) {
      return jsonRes(corsHeaders, 400, { success: false, error: "Taille du sujet ou du message dépassée." });
    }

    const sent = await sendViaBrevo({
      brevoApiKey,
      senderEmail,
      to: cleanTo,
      recipientName: String(recipientName || cleanTo),
      subject: cleanSubject,
      htmlContent: cleanHtml,
      textContent: textContent ? String(textContent) : undefined,
    });

    if (!sent.ok) {
      return jsonRes(corsHeaders, sent.status, { success: false, error: sent.error });
    }
    return jsonRes(corsHeaders, 200, { success: true, messageId: sent.messageId });
  } catch (err) {
    return jsonRes(corsHeaders, 500, { success: false, error: (err as Error)?.message || "Erreur serveur." });
  }
});
