import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("WELCOME_EMAIL_FROM") || "Studenthome <welcome@studenthome.in>";

    if (!resendKey) return new Response(JSON.stringify({ error: "Email provider is not configured." }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const authClient = createClient(supabaseUrl, anonKey);
    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData.user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const user = userData.user;
    const admin = createClient(supabaseUrl, serviceRoleKey);
    const { data: existing } = await admin.from("welcome_email_log").select("status").eq("user_id", user.id).maybeSingle();
    if (existing?.status === "sent") return new Response(JSON.stringify({ status: "already_sent" }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    await admin.from("welcome_email_log").upsert({ user_id: user.id, email: user.email ?? "", status: "pending", last_error: null }, { onConflict: "user_id" });

    const html = `<!doctype html><html><body style="margin:0;background:#f6f8fc;font-family:Arial,Helvetica,sans-serif;color:#172033"><div style="max-width:600px;margin:40px auto;background:#fff;border-radius:18px;overflow:hidden"><div style="padding:36px 40px 24px"><div style="font-size:28px;font-weight:700;letter-spacing:-1px;color:#0049ba">studenthome</div><div style="font-size:12px;color:#68758a;margin-top:6px">A product of ADELOS Corp.</div><div style="height:1px;background:#e8edf5;margin:28px 0"></div><h1 style="font-size:28px;line-height:1.25;margin:0 0 18px;color:#101828">Welcome to Studenthome.</h1><p style="font-size:16px;line-height:1.7;color:#475467">We're glad you're here.</p><p style="font-size:16px;line-height:1.7;color:#475467">Studenthome is designed to make your student journey simpler, bringing the tools, information and opportunities you need into one place.</p><p style="font-size:16px;line-height:1.7;color:#475467">Explore institutions, discover opportunities, organize your academic life, and make Studenthome your home for everything student-related.</p><div style="margin:30px 0;padding:16px 20px;background:#f1f6ff;border-radius:12px;color:#0049ba;font-weight:600">Your journey starts here.</div><p style="font-size:16px;line-height:1.7;color:#475467">Welcome aboard.<br><strong>The Studenthome Team</strong></p></div><div style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e8edf5;font-size:12px;color:#7b8798">Studenthome · Part of ADELOS Corp.</div></div></body></html>`;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [user.email], subject: "Welcome to Studenthome 🎓", html }),
    });
    const payload = await response.json();
    if (!response.ok) {
      const message = payload?.message || payload?.error || "Email delivery failed";
      await admin.from("welcome_email_log").update({ status: "failed", last_error: String(message), updated_at: new Date().toISOString() }).eq("user_id", user.id);
      return new Response(JSON.stringify({ error: message }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    await admin.from("welcome_email_log").update({ status: "sent", sent_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() }).eq("user_id", user.id);
    return new Response(JSON.stringify({ status: "sent", id: payload.id }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unexpected error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});