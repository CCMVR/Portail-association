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
const DEFAULT_ASSO_PERMS = {
  edit_profil: true,
  edit_dossiers: true,
  submit_dossiers: true,
  sign_and_minibus: true,
};

function normalizeAssoPerms(raw: unknown): Record<string, boolean> {
  const src = (raw && typeof raw === "object") ? (raw as Record<string, unknown>) : {};
  return {
    edit_profil: src.edit_profil !== false,
    edit_dossiers: src.edit_dossiers !== false,
    submit_dossiers: src.submit_dossiers !== false,
    sign_and_minibus: src.sign_and_minibus !== false,
  };
}

function digitsOnly(val: unknown): string {
  return String(val ?? "").replace(/\D/g, "");
}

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

async function hmacSha256Hex(secret: string, input: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(input));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizePortalUrl(raw: unknown): string {
  const fallback = "https://ccmvr.github.io/Portail-association/";
  const str = String(raw || "").trim();
  if (!str) return fallback;
  try {
    const parsed = new URL(str);
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(parsed.origin);
    if (parsed.protocol !== "https:" && !isLocal) return fallback;
    const envAllowed = (Deno.env.get("ALLOWED_PORTAL_ORIGINS") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const allowed = isAllowedOrigin(parsed.origin)
      || envAllowed.includes(parsed.origin)
      || /\.github\.io$/i.test(parsed.hostname);
    return allowed ? parsed.toString() : fallback;
  } catch {
    return fallback;
  }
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
    // ACTION 0 : Vérification publique anonyme du statut SIREN avant inscription
    // --------------------------------------------------------------------------
    if (action === "check_siren_status") {
      const cleanDigits = digitsOnly(body.siret || body.siren);
      if (cleanDigits.length < 9) {
        return jsonRes(corsHeaders, 400, { success: false, error: "SIREN/SIRET invalide." });
      }
      const siren = cleanDigits.slice(0, 9);
      const { data: candidates } = await adminClient
        .from("structures")
        .select("id, siret, nom_officiel")
        .like("siret", `${siren}%`);

      const existingStruct = (candidates || []).find((s: Record<string, unknown>) =>
        digitsOnly(s.siret).slice(0, 9) === siren
      ) || null;

      if (!existingStruct) {
        return jsonRes(corsHeaders, 200, {
          success: true,
          siren,
          exists: false,
          has_active_principal: false,
          structure_nom: null,
        });
      }

      const [{ data: activePrincipals }, { data: pendingPrincipals }] = await Promise.all([
        adminClient
          .from("profiles")
          .select("id")
          .eq("structure_id", existingStruct.id)
          .eq("role", "association")
          .eq("account_tier", "principal")
          .eq("access_status", "actif")
          .limit(1),
        adminClient
          .from("association_preauthorizations")
          .select("id")
          .eq("structure_id", existingStruct.id)
          .eq("status", "en_attente_inscription")
          .eq("target_tier", "principal")
          .limit(1),
      ]);

      const hasPrincipal = ((activePrincipals || []).length > 0) || ((pendingPrincipals || []).length > 0);
      return jsonRes(corsHeaders, 200, {
        success: true,
        siren,
        exists: true,
        has_active_principal: hasPrincipal,
        structure_nom: String(existingStruct.nom_officiel || ""),
      });
    }

    // --------------------------------------------------------------------------
    // ACTION 1 : Demande OTP d'inscription (génération + rate-limit serveur)
    // --------------------------------------------------------------------------
    if (action === "request_signup_otp") {
      const email = String(body.email || "").trim().toLowerCase();
      const nomAsso = String(body.nomAsso || "Association").trim().slice(0, 200);
      if (!EMAIL_REGEX.test(email)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Adresse e-mail invalide." });
      }

      // Vérifier si un compte existe déjà avec cet email
      const { data: existingProf } = await adminClient
        .from("profiles")
        .select("id, role, access_status")
        .ilike("email", email)
        .maybeSingle();
      if (existingProf) {
        if (existingProf.access_status === "en_attente") {
          return jsonRes(corsHeaders, 409, {
            success: false,
            error: "Une demande d'accès avec cette adresse e-mail est déjà en attente de validation par le compte principal.",
          });
        }
        if (existingProf.access_status === "suspendu" || existingProf.access_status === "revoque") {
          return jsonRes(corsHeaders, 403, {
            success: false,
            error: "Cette adresse e-mail correspond à un accès suspendu ou révoqué. Contactez le compte principal de votre association ou la CCMVR.",
          });
        }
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

      const otpSecret = Deno.env.get("OTP_HMAC_SECRET") || serviceRoleKey;
      const otpCode = generateSixDigitOtp();
      const codeHash = await hmacSha256Hex(otpSecret, `signup:${email}:${otpCode}`);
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
      const cleanDigits = digitsOnly(p.siret);
      const cleanSiret = cleanDigits.length === 14
        ? cleanDigits
        : (cleanDigits.length === 9 ? `${cleanDigits}00000` : "");
      const siren = cleanSiret.slice(0, 9);

      if (!EMAIL_REGEX.test(email) || password.length < 6 || !/^\d{6}$/.test(otpCode)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "E-mail, mot de passe (≥ 6 car.) ou code OTP invalide." });
      }
      if (!/^\d{14}$/.test(cleanSiret)) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Numéro SIRET/SIREN invalide (9 ou 14 chiffres requis)." });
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

      const otpSecret = Deno.env.get("OTP_HMAC_SECRET") || serviceRoleKey;
      const expectedHash = await hmacSha256Hex(otpSecret, `signup:${email}:${otpCode}`);
      if (!constantTimeEqualHex(expectedHash, String(otpRow.code_hash || ""))) {
        await adminClient.from("ccmvr_otps").update({ attempts: (otpRow.attempts || 0) + 1 }).eq("id", otpRow.id);
        return jsonRes(corsHeaders, 400, { success: false, error: "Code incorrect. Vérifiez les 6 chiffres reçus par e-mail." });
      }

      // Consommation atomique anti-TOCTOU avant création de compte
      const { data: consumedOtp, error: consumeErr } = await adminClient
        .from("ccmvr_otps")
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", otpRow.id)
        .is("consumed_at", null)
        .select("id")
        .maybeSingle();
      if (consumeErr || !consumedOtp) {
        return jsonRes(corsHeaders, 409, { success: false, error: "Ce code de validation a déjà été utilisé. Demandez un nouveau code." });
      }

      // Rechercher une structure existante par SIREN (9 chiffres) ou SIRET exact
      const { data: structCandidates } = await adminClient
        .from("structures")
        .select("*")
        .like("siret", `${siren}%`);

      const existingStruct = (structCandidates || []).find((s: Record<string, unknown>) =>
        digitsOnly(s.siret) === cleanSiret
      ) || (structCandidates || []).find((s: Record<string, unknown>) =>
        digitsOnly(s.siret).slice(0, 9) === siren
      ) || null;

      let existingProfiles: Array<Record<string, unknown>> = [];
      let pendingPreauths: Array<Record<string, unknown>> = [];

      if (existingStruct) {
        const [profRes, preauthRes] = await Promise.all([
          adminClient
            .from("profiles")
            .select("*")
            .eq("structure_id", existingStruct.id)
            .eq("role", "association"),
          adminClient
            .from("association_preauthorizations")
            .select("*")
            .eq("structure_id", existingStruct.id)
            .eq("status", "en_attente_inscription"),
        ]);
        existingProfiles = profRes.data || [];
        pendingPreauths = preauthRes.data || [];
      }

      const matchedPreauth = pendingPreauths.find(
        (pa) => String(pa.email || "").trim().toLowerCase() === email
      ) || null;
      const activePrincipal = existingProfiles.find(
        (pr) => pr.account_tier === "principal" && (pr.access_status || "actif") === "actif"
      ) || null;
      const otherPrincipalPreauth = pendingPreauths.find(
        (pa) => pa.target_tier === "principal" && String(pa.email || "").trim().toLowerCase() !== email
      ) || null;

      let targetTier: "principal" | "secondaire" = "principal";
      let accessStatus: "actif" | "en_attente" = "actif";
      let targetPerms: Record<string, boolean> = { ...DEFAULT_ASSO_PERMS };

      const structContactEmail = String(existingStruct?.email_contact || "").trim().toLowerCase();
      const matchesExistingContact = Boolean(structContactEmail && structContactEmail === email);

      if (!existingStruct) {
        targetTier = "principal";
        accessStatus = "actif";
      } else if (matchedPreauth) {
        targetTier = matchedPreauth.target_tier === "principal" ? "principal" : "secondaire";
        accessStatus = "actif";
        targetPerms = targetTier === "principal"
          ? { ...DEFAULT_ASSO_PERMS }
          : normalizeAssoPerms(matchedPreauth.asso_permissions);
      } else if (!activePrincipal && !otherPrincipalPreauth && matchesExistingContact) {
        // Seul l'e-mail de contact certifié de la structure existante peut s'auto-activer Principal sans pré-autorisation
        targetTier = "principal";
        accessStatus = "actif";
      } else {
        // Compte supplémentaire ou structure sans correspondance e-mail -> en attente de validation
        targetTier = "secondaire";
        accessStatus = "en_attente";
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
        user_metadata: { nom_officiel: nomOfficiel, siret: cleanSiret, siren },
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
      const nowIso = new Date().toISOString();

      try {
        if (existingStruct) {
          const curContact = String(existingStruct.email_contact || "").trim().toLowerCase();
          const shouldInitEmailContact = accessStatus === "actif" && (!curContact || /@association\.local$/.test(curContact));
          const { data: updStruct, error: sErr } = await adminClient
            .from("structures")
            .update({
              rna: existingStruct.rna || p.rna || null,
              nom_dusage: existingStruct.nom_dusage || p.nom_dusage || existingStruct.nom_officiel,
              adresse_siege: existingStruct.adresse_siege || p.adresse_siege || null,
              code_postal: existingStruct.code_postal || p.code_postal || null,
              ville: existingStruct.ville || p.ville || null,
              email_contact: shouldInitEmailContact ? email : existingStruct.email_contact,
              telephone: existingStruct.telephone || p.telephone || null,
              representant_prenom: existingStruct.representant_prenom || repPrenom || null,
              representant_nom: existingStruct.representant_nom || repNom || null,
              representant_fonction: existingStruct.representant_fonction || cleanFonction,
              signataire_cer_nom: existingStruct.signataire_cer_nom || signataireCer,
              date_signature_cer: existingStruct.date_signature_cer || nowIso,
              updated_at: nowIso,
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
              date_signature_cer: nowIso,
            })
            .select()
            .single();
          if (sErr) throw sErr;
          savedStruct = insStruct;
        }

        // Si ce compte devient principal (ex. via pré-autorisation principal), rétrograder l'ancien principal actif en secondaire
        if (targetTier === "principal" && accessStatus === "actif" && existingProfiles.length > 0) {
          await adminClient
            .from("profiles")
            .update({ account_tier: "secondaire", updated_at: nowIso })
            .eq("structure_id", savedStruct!.id)
            .eq("role", "association")
            .eq("account_tier", "principal");
        }

        const { error: profErr } = await adminClient.from("profiles").upsert({
          id: newUserId,
          email,
          nom_complet: signataireCer,
          role: "association",
          pole_code: null,
          structure_id: savedStruct!.id,
          account_tier: targetTier,
          access_status: accessStatus,
          asso_permissions: targetPerms,
          requested_at: nowIso,
          validated_at: accessStatus === "actif" ? nowIso : null,
          updated_at: nowIso,
        });
        if (profErr) throw profErr;

        if (matchedPreauth) {
          await adminClient
            .from("association_preauthorizations")
            .update({ status: "utilisee", updated_at: nowIso })
            .eq("id", matchedPreauth.id);
        }

        // Rattacher les éventuelles données Enfance-Jeunesse 2027 historiques présentes sur ce SIREN
        const { data: enfAsso } = await adminClient
          .from("demandesub2027_associations")
          .select("id, structure_id, email_contact")
          .eq("siren", siren)
          .maybeSingle();
        if (enfAsso) {
          const enfEmail = String(enfAsso.email_contact || "").trim().toLowerCase();
          await adminClient
            .from("demandesub2027_associations")
            .update({
              structure_id: savedStruct!.id,
              email_contact: (!enfEmail && accessStatus === "actif") ? email : enfAsso.email_contact,
            })
            .eq("id", enfAsso.id);
        }

        // Rattacher également les éventuels dossiers Sport 2027 historiques présents sur ce SIREN
        await adminClient
          .from("sport_dossiers_2027")
          .update({
            structure_id: savedStruct!.id,
            updated_at: nowIso,
          })
          .eq("siren", siren)
          .is("structure_id", null);

        await adminClient.from("ccmvr_otps").update({ consumed_at: nowIso, user_id: newUserId }).eq("id", otpRow.id);
      } catch (dbErr) {
        // Rollback propre de l'utilisateur Auth en cas d'échec BDD
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
        return jsonRes(corsHeaders, 500, { success: false, error: (dbErr as Error)?.message || "Erreur d'enregistrement de la structure." });
      }

      // E-mails transactionnels Brevo selon le cas (actif vs en attente de validation)
      if (accessStatus === "en_attente") {
        const pendingHtml = buildServerEmailHtml({
          badgeText: "Demande en attente",
          title: "Demande d'accès enregistrée",
          subtitle: `Validation requise par le compte principal — ${nomOfficiel}`,
          contentHtml: `
            <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(signataireCer)}</b>,</p>
            <p style="font-size:14px;color:#334155;line-height:1.6;">
              Votre adresse e-mail a bien été vérifiée. L'association <b>${escapeHtml(nomOfficiel)}</b> (SIREN <code>${escapeHtml(siren)}</code>) disposant déjà d'un compte principal sur le portail, votre demande de création de compte secondaire a été transmise au responsable du compte principal pour validation.
            </p>
            <p style="font-size:13px;color:#475569;line-height:1.6;">
              Vous recevrez un courriel dès que votre accès sera activé (ou en cas de refus).
            </p>
          `,
        });
        await sendViaBrevo({
          brevoApiKey,
          senderEmail,
          to: email,
          recipientName: signataireCer,
          subject: `[CCMVR] Demande d'accès en attente de validation — ${nomOfficiel}`,
          htmlContent: pendingHtml,
        }).catch(() => {});

        if (activePrincipal && EMAIL_REGEX.test(String(activePrincipal.email || ""))) {
          const notifyPrincipalHtml = buildServerEmailHtml({
            badgeText: "Action requise",
            title: "Nouvelle demande d'accès à votre espace association",
            subtitle: `${nomOfficiel} — SIREN ${siren}`,
            contentHtml: `
              <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour,</p>
              <p style="font-size:14px;color:#334155;line-height:1.6;">
                <b>${escapeHtml(signataireCer)}</b> (<code>${escapeHtml(email)}</code>) vient de demander la création d'un compte secondaire rattaché à votre association <b>${escapeHtml(nomOfficiel)}</b>.
              </p>
              <div style="background:#fffbeb;border-left:4px solid #d97706;padding:16px;border-radius:6px;margin:20px 0;font-size:13px;color:#78350f;">
                Connectez-vous au portail CCMVR et ouvrez l'onglet <b>« Paramètres &amp; Accès »</b> pour accepter cette demande (en choisissant ses droits) ou la refuser.
              </div>
            `,
          });
          await sendViaBrevo({
            brevoApiKey,
            senderEmail,
            to: String(activePrincipal.email),
            recipientName: String(activePrincipal.nom_complet || nomOfficiel),
            subject: `[CCMVR] Demande de compte secondaire à valider — ${nomOfficiel}`,
            htmlContent: notifyPrincipalHtml,
          }).catch(() => {});
        }
      } else {
        const welcomeHtml = buildServerEmailHtml({
          badgeText: targetTier === "principal" ? "Compte Principal Activé" : "Compte Secondaire Activé",
          title: "Bienvenue sur le Portail CCMVR",
          subtitle: "Création de compte association & accès extranet",
          contentHtml: `
            <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(signataireCer)}</b>,</p>
            <p style="font-size:14px;color:#334155;line-height:1.6;">Nous vous confirmons l'activation de votre accès (${targetTier === "principal" ? "<b>Compte Principal</b>" : "<b>Compte Secondaire</b>"}) sur le <b>Portail Intercommunal des Subventions &amp; Conventions</b> de la CCMVR.</p>
            <div style="background:#f0fdfa;border-left:4px solid #0f766e;padding:16px;border-radius:6px;margin:20px 0;">
              <ul style="margin:0;padding-left:18px;font-size:13px;color:#334155;line-height:1.7;">
                <li><b>Association :</b> ${escapeHtml(nomOfficiel)}</li>
                <li><b>SIREN / SIRET :</b> ${escapeHtml(siren)} / ${escapeHtml(cleanSiret)}</li>
                <li><b>Identifiant de connexion :</b> ${escapeHtml(email)}</li>
                <li><b>Statut du compte :</b> ${targetTier === "principal" ? "Compte Principal (gestion des accès activée)" : "Compte Secondaire habilité"}</li>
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

        if (targetTier === "principal" && activePrincipal && String(activePrincipal.email || "").toLowerCase() !== email) {
          const demoteHtml = buildServerEmailHtml({
            badgeText: "Changement de Compte Principal",
            title: "Mise à jour des droits d'administration",
            subtitle: `${nomOfficiel} (SIREN ${siren})`,
            contentHtml: `
              <p style="font-size:14px;color:#334155;line-height:1.6;">
                Le compte pré-autorisé <b>${escapeHtml(signataireCer)}</b> (<code>${escapeHtml(email)}</code>) vient d'être activé en tant que <b>Compte Principal</b> de l'association <b>${escapeHtml(nomOfficiel)}</b>.
              </p>
              <p style="font-size:13px;color:#475569;line-height:1.6;">
                Votre compte est désormais passé au statut de <b>Compte Secondaire</b>.
              </p>
            `,
          });
          await sendViaBrevo({
            brevoApiKey,
            senderEmail,
            to: String(activePrincipal.email),
            recipientName: String(activePrincipal.nom_complet || nomOfficiel),
            subject: `[CCMVR] Changement de compte principal — ${nomOfficiel}`,
            htmlContent: demoteHtml,
          }).catch(() => {});
        }
      }

      return jsonRes(corsHeaders, 200, {
        success: true,
        structure: savedStruct,
        account_tier: targetTier,
        access_status: accessStatus,
        pending_validation: accessStatus === "en_attente",
      });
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
      .select("id, role, structure_id, email, nom_complet, account_tier, access_status, asso_permissions")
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
      if (callerProfile.role === "association") {
        if ((callerProfile.access_status || "actif") !== "actif") {
          return jsonRes(corsHeaders, 403, { success: false, error: "Votre compte associatif n'est pas actif." });
        }
        if (conv.structure_id !== callerProfile.structure_id) {
          return jsonRes(corsHeaders, 403, { success: false, error: "Accès refusé à cette convention." });
        }
        const perms = normalizeAssoPerms(callerProfile.asso_permissions);
        if (callerProfile.account_tier === "secondaire" && !perms.sign_and_minibus) {
          return jsonRes(corsHeaders, 403, { success: false, error: "Votre compte secondaire n'est pas habilité à signer les conventions." });
        }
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

      const otpSecret = Deno.env.get("OTP_HMAC_SECRET") || serviceRoleKey;
      const otpCode = generateSixDigitOtp();
      const codeHash = await hmacSha256Hex(otpSecret, `signature:${userRes.user.id}:${conventionId}:${otpCode}`);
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
          Conformément à l'article 1367 du Code civil, la validation de ce code constitue une Signature Électronique Simple (SES) manifestant votre consentement exprès aux clauses de la convention.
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
      if (callerProfile.role === "association") {
        if ((callerProfile.access_status || "actif") !== "actif") {
          return jsonRes(corsHeaders, 403, { success: false, error: "Votre compte associatif n'est pas actif." });
        }
        if (conv.structure_id !== callerProfile.structure_id) {
          return jsonRes(corsHeaders, 403, { success: false, error: "Accès refusé à cette convention." });
        }
        const perms = normalizeAssoPerms(callerProfile.asso_permissions);
        if (callerProfile.account_tier === "secondaire" && !perms.sign_and_minibus) {
          return jsonRes(corsHeaders, 403, { success: false, error: "Votre compte secondaire n'est pas habilité à signer les conventions." });
        }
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

      const otpSecret = Deno.env.get("OTP_HMAC_SECRET") || serviceRoleKey;
      const expectedHash = await hmacSha256Hex(otpSecret, `signature:${userRes.user.id}:${conventionId}:${otpCode}`);
      if (!constantTimeEqualHex(expectedHash, String(otpRow.code_hash || ""))) {
        await adminClient.from("ccmvr_otps").update({ attempts: (otpRow.attempts || 0) + 1 }).eq("id", otpRow.id);
        return jsonRes(corsHeaders, 400, { success: false, error: "Code de signature incorrect." });
      }

      const dateIso = new Date().toISOString();
      // Consommation atomique anti-TOCTOU avant apposition de la signature
      const { data: consumedSigOtp, error: consumeSigErr } = await adminClient
        .from("ccmvr_otps")
        .update({ consumed_at: dateIso })
        .eq("id", otpRow.id)
        .is("consumed_at", null)
        .select("id")
        .maybeSingle();
      if (consumeSigErr || !consumedSigOtp) {
        return jsonRes(corsHeaders, 409, { success: false, error: "Ce code de signature a déjà été utilisé. Redemandez un code." });
      }

      const canonicalPayload = JSON.stringify({
        id: conv.id,
        code_hex: conv.code_hex,
        structure_id: conv.structure_id,
        type_convention: conv.type_convention,
        date_debut: conv.date_debut,
        date_fin: conv.date_fin,
        montant_nouveau: conv.montant_nouveau ?? null,
        nom_fichier_docx: conv.nom_fichier_docx ?? null,
        custom_meta: conv.custom_meta ?? null,
      });
      const documentHash = await sha256Hex(canonicalPayload);
      const sealDigest = await sha256Hex(`${conventionId}|${conv.code_hex}|${documentHash}|${otpRow.email}|${dateIso}|${userRes.user.id}`);
      const sealHash = `SES-SHA256-${sealDigest.slice(0, 24).toUpperCase()}`;
      const ipClient = req.headers.get("cf-connecting-ip")
        || (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim()
        || null;
      const userAgent = (req.headers.get("user-agent") || "").slice(0, 250) || null;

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
        document_hash: documentHash,
        ip_client: ipClient,
        user_agent: userAgent,
        methode: "OTP E-mail Serveur (Signature Électronique Simple — Art. 1367 Code Civil)",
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

      const horodatage = new Date(dateIso).toLocaleString("fr-FR");
      const receiptHtml = buildServerEmailHtml({
        badgeText: "Acte Paraphé",
        title: "Récépissé de Signature Électronique Simple",
        subtitle: `Convention #${conv.code_hex || "ACTE"} validée et scellée`,
        contentHtml: `
          <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(finalRepName)}</b>,</p>
          <p style="font-size:14px;color:#334155;line-height:1.6;">Votre Signature Électronique Simple (SES — Art. 1367 C. civ.) a été apposée avec succès sur la <b>Convention #${escapeHtml(conv.code_hex || "ACTE")}</b> (${escapeHtml(struct.nom_officiel)}).</p>
          <div style="background:#f0fdf4;border-left:4px solid #16a34a;padding:18px;border-radius:6px;margin:20px 0;">
            <ul style="margin:0;padding-left:20px;font-size:13px;color:#334155;line-height:1.8;">
              <li><b>Signataire :</b> ${escapeHtml(finalRepName)}</li>
              <li><b>E-mail vérifié :</b> ${escapeHtml(otpRow.email)}</li>
              <li><b>Horodatage serveur (UTC/FR) :</b> ${escapeHtml(horodatage)}</li>
              <li><b>Empreinte du sceau (SHA-256) :</b> <code style="font-size:11px;background:#e2e8f0;padding:2px 6px;border-radius:4px;">${escapeHtml(sealHash)}</code></li>
              <li><b>Empreinte du document :</b> <code style="font-size:11px;background:#e2e8f0;padding:2px 6px;border-radius:4px;">${escapeHtml(documentHash.slice(0, 24).toUpperCase())}</code></li>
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
    // ACTION 4B : Gestion multi-comptes Association (Principal actif ou Admin)
    // --------------------------------------------------------------------------
    if (action === "manage_asso_account") {
      const isAdmin = callerProfile.role === "admin";
      const isPrincipal = callerProfile.role === "association"
        && (callerProfile.access_status || "actif") === "actif"
        && (callerProfile.account_tier || "principal") === "principal";

      if (!isAdmin && !isPrincipal) {
        return jsonRes(corsHeaders, 403, {
          success: false,
          error: "Seul le Compte Principal actif ou l'Administrateur peut gérer les accès de l'association.",
        });
      }

      const targetStructureId = isAdmin
        ? String(body.structure_id || callerProfile.structure_id || "").trim()
        : String(callerProfile.structure_id || "").trim();

      if (!targetStructureId) {
        return jsonRes(corsHeaders, 400, { success: false, error: "Identifiant de structure requis." });
      }

      const { data: struct } = await adminClient
        .from("structures")
        .select("id, siret, nom_officiel, email_contact")
        .eq("id", targetStructureId)
        .maybeSingle();
      if (!struct) {
        return jsonRes(corsHeaders, 404, { success: false, error: "Structure introuvable." });
      }
      const siren = digitsOnly(struct.siret).slice(0, 9);
      const subAction = String(body.sub_action || "list").toLowerCase();
      const nowIso = new Date().toISOString();
      const portalUrl = sanitizePortalUrl(body.portal_url);

      const loadAccountsState = async () => {
        const [pRes, paRes] = await Promise.all([
          adminClient
            .from("profiles")
            .select("id, email, nom_complet, account_tier, access_status, asso_permissions, requested_at, validated_at, created_at")
            .eq("structure_id", targetStructureId)
            .eq("role", "association")
            .order("created_at", { ascending: true }),
          adminClient
            .from("association_preauthorizations")
            .select("id, email, nom_complet, fonction, target_tier, asso_permissions, status, created_at")
            .eq("structure_id", targetStructureId)
            .eq("status", "en_attente_inscription")
            .order("created_at", { ascending: false }),
        ]);
        return {
          accounts: pRes.data || [],
          preauthorizations: paRes.data || [],
        };
      };

      if (subAction === "list") {
        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "approve_pending") {
        const targetId = String(body.target_profile_id || "").trim();
        const perms = normalizeAssoPerms(body.asso_permissions);
        const { data: targetProf } = await adminClient
          .from("profiles")
          .select("*")
          .eq("id", targetId)
          .eq("structure_id", targetStructureId)
          .eq("role", "association")
          .maybeSingle();
        if (!targetProf) {
          return jsonRes(corsHeaders, 404, { success: false, error: "Compte demandeur introuvable." });
        }
        await adminClient
          .from("profiles")
          .update({
            access_status: "actif",
            account_tier: targetProf.account_tier === "principal" ? "principal" : "secondaire",
            asso_permissions: perms,
            validated_at: nowIso,
            validated_by: userRes.user.id,
            updated_at: nowIso,
          })
          .eq("id", targetId);

        const html = buildServerEmailHtml({
          badgeText: "Accès Validé",
          title: "Votre accès association est activé",
          subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
          contentHtml: `
            <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(targetProf.nom_complet || targetProf.email)}</b>,</p>
            <p style="font-size:14px;color:#334155;line-height:1.6;">
              Votre demande de rattachement à l'association <b>${escapeHtml(struct.nom_officiel)}</b> a été acceptée. Vous pouvez désormais vous connecter au portail avec votre adresse e-mail <code>${escapeHtml(targetProf.email)}</code>.
            </p>
          `,
        });
        await sendViaBrevo({
          brevoApiKey,
          senderEmail,
          to: String(targetProf.email),
          recipientName: String(targetProf.nom_complet || targetProf.email),
          subject: `[CCMVR] Votre compte secondaire est activé — ${struct.nom_officiel}`,
          htmlContent: html,
        }).catch(() => {});

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "reject_pending") {
        const targetId = String(body.target_profile_id || "").trim();
        const { data: targetProf } = await adminClient
          .from("profiles")
          .select("*")
          .eq("id", targetId)
          .eq("structure_id", targetStructureId)
          .eq("role", "association")
          .maybeSingle();
        if (!targetProf) {
          return jsonRes(corsHeaders, 404, { success: false, error: "Compte demandeur introuvable." });
        }
        await adminClient
          .from("profiles")
          .update({
            access_status: "revoque",
            account_tier: "secondaire",
            validated_at: nowIso,
            validated_by: userRes.user.id,
            updated_at: nowIso,
          })
          .eq("id", targetId);

        const html = buildServerEmailHtml({
          badgeText: "Demande Refusée",
          title: "Décision sur votre demande d'accès",
          subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
          contentHtml: `
            <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour <b>${escapeHtml(targetProf.nom_complet || targetProf.email)}</b>,</p>
            <p style="font-size:14px;color:#334155;line-height:1.6;">
              Votre demande d'accès à l'espace de l'association <b>${escapeHtml(struct.nom_officiel)}</b> n'a pas été acceptée par le titulaire du compte principal.
            </p>
          `,
        });
        await sendViaBrevo({
          brevoApiKey,
          senderEmail,
          to: String(targetProf.email),
          recipientName: String(targetProf.nom_complet || targetProf.email),
          subject: `[CCMVR] Demande d'accès non retenue — ${struct.nom_officiel}`,
          htmlContent: html,
        }).catch(() => {});

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "update_permissions") {
        const perms = normalizeAssoPerms(body.asso_permissions);
        if (body.target_profile_id) {
          await adminClient
            .from("profiles")
            .update({ asso_permissions: perms, updated_at: nowIso })
            .eq("id", String(body.target_profile_id))
            .eq("structure_id", targetStructureId)
            .eq("role", "association");
        } else if (body.target_preauth_id) {
          await adminClient
            .from("association_preauthorizations")
            .update({ asso_permissions: perms, updated_at: nowIso })
            .eq("id", String(body.target_preauth_id))
            .eq("structure_id", targetStructureId);
        } else {
          return jsonRes(corsHeaders, 400, { success: false, error: "Cible requise." });
        }
        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "set_status") {
        const targetId = String(body.target_profile_id || "").trim();
        const nextStatus = String(body.next_status || "").trim();
        if (!["actif", "suspendu", "revoque"].includes(nextStatus)) {
          return jsonRes(corsHeaders, 400, { success: false, error: "Statut cible invalide." });
        }
        const { data: targetProf } = await adminClient
          .from("profiles")
          .select("*")
          .eq("id", targetId)
          .eq("structure_id", targetStructureId)
          .eq("role", "association")
          .maybeSingle();
        if (!targetProf) {
          return jsonRes(corsHeaders, 404, { success: false, error: "Compte introuvable." });
        }

        // Si on suspend/révoque le compte principal, promouvoir un successeur secondaire actif s'il existe
        if (targetProf.account_tier === "principal" && nextStatus !== "actif") {
          const successorId = String(body.successor_profile_id || "").trim();
          let successor: Record<string, unknown> | null = null;
          if (successorId) {
            const { data: suc } = await adminClient
              .from("profiles")
              .select("*")
              .eq("id", successorId)
              .eq("structure_id", targetStructureId)
              .eq("role", "association")
              .eq("access_status", "actif")
              .neq("id", targetId)
              .maybeSingle();
            successor = suc;
          } else {
            const { data: sucList } = await adminClient
              .from("profiles")
              .select("*")
              .eq("structure_id", targetStructureId)
              .eq("role", "association")
              .eq("access_status", "actif")
              .neq("id", targetId)
              .order("created_at", { ascending: true })
              .limit(1);
            successor = (sucList || [])[0] || null;
          }

          if (!successor) {
            return jsonRes(corsHeaders, 400, {
              success: false,
              error: "Impossible de suspendre ou révoquer l'unique Compte Principal actif sans désigner un compte secondaire actif pour prendre le relais.",
            });
          }

          await adminClient
            .from("profiles")
            .update({
              account_tier: "principal",
              asso_permissions: DEFAULT_ASSO_PERMS,
              updated_at: nowIso,
            })
            .eq("id", successor.id);

          const sucHtml = buildServerEmailHtml({
            badgeText: "Nouveau Compte Principal",
            title: "Vous êtes désormais Compte Principal",
            subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
            contentHtml: `<p style="font-size:14px;color:#334155;">Suite à la désactivation du précédent compte principal, votre compte <code>${escapeHtml(successor.email)}</code> est automatiquement passé <b>Compte Principal</b> de l'association <b>${escapeHtml(struct.nom_officiel)}</b>.</p>`,
          });
          await sendViaBrevo({
            brevoApiKey,
            senderEmail,
            to: String(successor.email),
            recipientName: String(successor.nom_complet || successor.email),
            subject: `[CCMVR] Passage en Compte Principal — ${struct.nom_officiel}`,
            htmlContent: sucHtml,
          }).catch(() => {});

          await adminClient
            .from("profiles")
            .update({
              access_status: nextStatus,
              account_tier: "secondaire",
              validated_by: userRes.user.id,
              updated_at: nowIso,
            })
            .eq("id", targetId);
        } else {
          await adminClient
            .from("profiles")
            .update({
              access_status: nextStatus,
              validated_at: nextStatus === "actif" ? (targetProf.validated_at || nowIso) : targetProf.validated_at,
              validated_by: userRes.user.id,
              updated_at: nowIso,
            })
            .eq("id", targetId);
        }

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "promote_to_principal") {
        const targetProfileId = String(body.target_profile_id || "").trim();
        const targetPreauthId = String(body.target_preauth_id || "").trim();

        const { data: oldPrincipals } = await adminClient
          .from("profiles")
          .select("id, email, nom_complet")
          .eq("structure_id", targetStructureId)
          .eq("role", "association")
          .eq("account_tier", "principal");

        if (targetProfileId) {
          const { data: targetProf } = await adminClient
            .from("profiles")
            .select("*")
            .eq("id", targetProfileId)
            .eq("structure_id", targetStructureId)
            .eq("role", "association")
            .maybeSingle();
          if (!targetProf) {
            return jsonRes(corsHeaders, 404, { success: false, error: "Compte cible introuvable." });
          }
          if (targetProf.access_status !== "actif") {
            return jsonRes(corsHeaders, 400, { success: false, error: "Seul un compte actif peut être promu Compte Principal." });
          }

          await adminClient
            .from("profiles")
            .update({ account_tier: "secondaire", updated_at: nowIso })
            .eq("structure_id", targetStructureId)
            .eq("role", "association")
            .eq("account_tier", "principal")
            .neq("id", targetProfileId);

          await adminClient
            .from("association_preauthorizations")
            .update({ target_tier: "secondaire", updated_at: nowIso })
            .eq("structure_id", targetStructureId)
            .eq("status", "en_attente_inscription")
            .eq("target_tier", "principal");

          await adminClient
            .from("profiles")
            .update({
              account_tier: "principal",
              asso_permissions: DEFAULT_ASSO_PERMS,
              updated_at: nowIso,
            })
            .eq("id", targetProfileId);

          const newPrinHtml = buildServerEmailHtml({
            badgeText: "Compte Principal",
            title: "Promotion au rôle de Compte Principal",
            subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
            contentHtml: `<p style="font-size:14px;color:#334155;">Votre compte <code>${escapeHtml(targetProf.email)}</code> est désormais <b>Compte Principal</b> pour l'association <b>${escapeHtml(struct.nom_officiel)}</b>. Vous disposez de l'ensemble des droits et de la gestion des accès.</p>`,
          });
          await sendViaBrevo({
            brevoApiKey,
            senderEmail,
            to: String(targetProf.email),
            recipientName: String(targetProf.nom_complet || targetProf.email),
            subject: `[CCMVR] Vous êtes désormais Compte Principal — ${struct.nom_officiel}`,
            htmlContent: newPrinHtml,
          }).catch(() => {});

          for (const op of (oldPrincipals || [])) {
            if (op.id !== targetProfileId && EMAIL_REGEX.test(String(op.email || ""))) {
              const oldPrinHtml = buildServerEmailHtml({
                badgeText: "Rétrogradation en Secondaire",
                title: "Changement de Compte Principal",
                subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
                contentHtml: `<p style="font-size:14px;color:#334155;">Le rôle de <b>Compte Principal</b> pour <b>${escapeHtml(struct.nom_officiel)}</b> a été transféré à <code>${escapeHtml(targetProf.email)}</code>. Votre compte passe au statut de <b>Compte Secondaire</b>.</p>`,
              });
              await sendViaBrevo({
                brevoApiKey,
                senderEmail,
                to: String(op.email),
                recipientName: String(op.nom_complet || op.email),
                subject: `[CCMVR] Changement de compte principal — ${struct.nom_officiel}`,
                htmlContent: oldPrinHtml,
              }).catch(() => {});
            }
          }
        } else if (targetPreauthId) {
          const { data: targetPa } = await adminClient
            .from("association_preauthorizations")
            .select("*")
            .eq("id", targetPreauthId)
            .eq("structure_id", targetStructureId)
            .eq("status", "en_attente_inscription")
            .maybeSingle();
          if (!targetPa) {
            return jsonRes(corsHeaders, 404, { success: false, error: "Pré-autorisation introuvable." });
          }

          // Ne pas rétrograder le Principal actif tant que le futur Principal pré-autorisé n'a pas activé son compte (complete_signup_with_otp gère le transfert)
          await adminClient
            .from("association_preauthorizations")
            .update({ target_tier: "secondaire", updated_at: nowIso })
            .eq("structure_id", targetStructureId)
            .eq("status", "en_attente_inscription")
            .neq("id", targetPreauthId);

          await adminClient
            .from("association_preauthorizations")
            .update({
              target_tier: "principal",
              asso_permissions: DEFAULT_ASSO_PERMS,
              updated_at: nowIso,
            })
            .eq("id", targetPreauthId);

          const paHtml = buildServerEmailHtml({
            badgeText: "Invitation Compte Principal",
            title: "Votre e-mail est désigné futur Compte Principal",
            subtitle: `${struct.nom_officiel} (SIREN ${siren})`,
            contentHtml: `
              <p style="font-size:14px;color:#334155;line-height:1.6;">
                Vous avez été désigné(e) comme <b>futur Compte Principal</b> de l'association <b>${escapeHtml(struct.nom_officiel)}</b>.
              </p>
              <p style="font-size:13px;color:#334155;line-height:1.6;">
                Créez dès maintenant votre compte sur <a href="${escapeHtml(portalUrl)}">${escapeHtml(portalUrl)}</a> avec le SIREN <code>${escapeHtml(siren)}</code> et cette adresse e-mail <code>${escapeHtml(targetPa.email)}</code> : vos droits de Compte Principal seront activés automatiquement lors de votre inscription.
              </p>
            `,
          });
          await sendViaBrevo({
            brevoApiKey,
            senderEmail,
            to: String(targetPa.email),
            recipientName: String(targetPa.nom_complet || targetPa.email),
            subject: `[CCMVR] Désignation futur Compte Principal — ${struct.nom_officiel}`,
            htmlContent: paHtml,
          }).catch(() => {});
        } else {
          return jsonRes(corsHeaders, 400, { success: false, error: "Cible de promotion requise." });
        }

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "preauthorize") {
        const preEmail = String(body.email || "").trim().toLowerCase();
        const nomComplet = String(body.nom_complet || "").trim();
        const fonction = String(body.fonction || "Membre habilité(e)").trim();
        const targetTier = (isAdmin && body.target_tier === "principal") ? "principal" : (body.target_tier === "principal" ? "principal" : "secondaire");
        const perms = targetTier === "principal" ? { ...DEFAULT_ASSO_PERMS } : normalizeAssoPerms(body.asso_permissions);

        if (!EMAIL_REGEX.test(preEmail)) {
          return jsonRes(corsHeaders, 400, { success: false, error: "Adresse e-mail à pré-autoriser invalide." });
        }

        const { data: existingProf } = await adminClient
          .from("profiles")
          .select("id, role, structure_id, access_status")
          .ilike("email", preEmail)
          .maybeSingle();
        if (existingProf) {
          if (existingProf.structure_id === targetStructureId) {
            return jsonRes(corsHeaders, 409, {
              success: false,
              error: "Cet e-mail dispose déjà d'un profil sur cette association (gérez-le directement dans la liste ci-dessus).",
            });
          }
          return jsonRes(corsHeaders, 409, {
            success: false,
            error: "Cette adresse e-mail est déjà utilisée par un autre compte du portail.",
          });
        }

        // Ne pas rétrograder le Principal actuel avant que le futur Principal n'active son compte via complete_signup_with_otp
        if (targetTier === "principal") {
          await adminClient
            .from("association_preauthorizations")
            .update({ target_tier: "secondaire", updated_at: nowIso })
            .eq("structure_id", targetStructureId)
            .eq("status", "en_attente_inscription")
            .eq("target_tier", "principal");
        }

        const { data: existingPa } = await adminClient
          .from("association_preauthorizations")
          .select("id")
          .eq("structure_id", targetStructureId)
          .ilike("email", preEmail)
          .eq("status", "en_attente_inscription")
          .maybeSingle();

        if (existingPa) {
          await adminClient
            .from("association_preauthorizations")
            .update({
              nom_complet: nomComplet || null,
              fonction,
              target_tier: targetTier,
              asso_permissions: perms,
              updated_at: nowIso,
            })
            .eq("id", existingPa.id);
        } else {
          await adminClient
            .from("association_preauthorizations")
            .insert({
              structure_id: targetStructureId,
              siren,
              email: preEmail,
              nom_complet: nomComplet || null,
              fonction,
              target_tier: targetTier,
              asso_permissions: perms,
              status: "en_attente_inscription",
              created_by: userRes.user.id,
            });
        }

        const inviteHtml = buildServerEmailHtml({
          badgeText: targetTier === "principal" ? "Invitation Principal" : "Invitation Pré-autorisée",
          title: `Invitation à rejoindre l'espace de ${struct.nom_officiel}`,
          subtitle: `SIREN ${siren}`,
          contentHtml: `
            <p style="font-size:15px;color:#1e293b;margin-top:0;">Bonjour${nomComplet ? ` <b>${escapeHtml(nomComplet)}</b>` : ""},</p>
            <p style="font-size:14px;color:#334155;line-height:1.6;">
              Votre adresse e-mail <code>${escapeHtml(preEmail)}</code> a été pré-autorisée pour accéder à l'espace de l'association <b>${escapeHtml(struct.nom_officiel)}</b> en qualité de <b>${targetTier === "principal" ? "Compte Principal" : "Compte Secondaire"}</b>.
            </p>
            <div style="background:#f0fdfa;border-left:4px solid #0f766e;padding:16px;border-radius:6px;margin:20px 0;font-size:13px;color:#334155;line-height:1.7;">
              <b>Pour activer votre accès :</b><br>
              1. Rendez-vous sur <a href="${escapeHtml(portalUrl)}">${escapeHtml(portalUrl)}</a><br>
              2. Cliquez sur <b>« + Créer un compte Association »</b><br>
              3. Saisissez le SIREN <code>${escapeHtml(siren)}</code> (ou SIRET <code>${escapeHtml(struct.siret)}</code>) et votre e-mail <code>${escapeHtml(preEmail)}</code>.<br>
              Votre compte sera activé immédiatement sans attente supplémentaire.
            </div>
          `,
        });
        await sendViaBrevo({
          brevoApiKey,
          senderEmail,
          to: preEmail,
          recipientName: nomComplet || preEmail,
          subject: `[CCMVR] Invitation à créer votre compte — ${struct.nom_officiel}`,
          htmlContent: inviteHtml,
        }).catch(() => {});

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      if (subAction === "cancel_preauthorization") {
        const preauthId = String(body.target_preauth_id || "").trim();
        await adminClient
          .from("association_preauthorizations")
          .update({ status: "annulee", updated_at: nowIso })
          .eq("id", preauthId)
          .eq("structure_id", targetStructureId);

        const stateData = await loadAccountsState();
        return jsonRes(corsHeaders, 200, { success: true, ...stateData });
      }

      return jsonRes(corsHeaders, 400, { success: false, error: `Sous-action inconnue : ${subAction}` });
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
