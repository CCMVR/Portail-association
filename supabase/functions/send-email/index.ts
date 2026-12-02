// Edge Function Supabase : send-email (Relais Brevo)
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  // Preflight CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Méthode POST requise" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const brevoApiKey = Deno.env.get("BREVO_API_KEY");
    const senderEmail = Deno.env.get("SENDER_EMAIL");

    if (!brevoApiKey || !senderEmail) {
      return new Response(
        JSON.stringify({ error: "Configuration manquante (BREVO_API_KEY ou SENDER_EMAIL non définis)" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = await req.json();
    const { to, recipientName, subject, htmlContent, textContent } = body;

    if (!to || !subject || !htmlContent) {
      return new Response(
        JSON.stringify({ error: "Paramètres obligatoires : to, subject, htmlContent" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Appel direct API Brevo v3
    const brevoResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": brevoApiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: "CCMVR - Service Subventions",
          email: senderEmail.trim(),
        },
        to: [{ email: to.trim(), name: recipientName ? recipientName.trim() : to.trim() }],
        subject: subject,
        htmlContent: htmlContent,
        textContent: textContent || undefined,
      }),
    });

    const result = await brevoResponse.json();

    if (!brevoResponse.ok) {
      return new Response(
        JSON.stringify({ success: false, error: result.message || "Erreur Brevo", details: result }),
        { status: brevoResponse.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: true, messageId: result.messageId }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
