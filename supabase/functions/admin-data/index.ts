import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { adminActionBody, parseBody } from "../_shared/validation.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUser = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const projectUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!projectUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Admin service unavailable" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const createAdminClient = () => createClient(projectUrl, serviceRoleKey);

    // Check request body for action-based routing
    let body: any = {};
    try {
      const raw = await req.json();
      const parsed = parseBody(adminActionBody, raw);
      if (!parsed.ok) {
        return new Response(JSON.stringify({ error: parsed.message }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      body = parsed.data || {};
    } catch {
      // No body — default to admin dashboard action
    }

    // ─── Action: expire-trial (user can only expire their OWN trial; end_date forced to the past) ───
    if (body?.action === "expire-trial") {
      const targetUserId = body.user_id;

      if (targetUserId !== user.id) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Force end date to a past timestamp — ignore client-supplied value to prevent trial extension
      const pastDate = new Date(Date.now() - 60_000).toISOString();
      const adminClient = createAdminClient();

      const { error: updateError } = await adminClient
        .from("subscriptions")
        .update({
          subscription_end_date: pastDate,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", targetUserId)
        .eq("plan_status", "trial");

      if (updateError) {
        console.error("Expire trial error:", updateError);
        return new Response(JSON.stringify({ error: "Failed to expire trial" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Administrator-only actions use a protected role, never an email comparison.
    const { data: isAdmin, error: roleError } = await supabaseUser.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (roleError) {
      console.error("Admin role verification failed:", roleError.code);
      return new Response(JSON.stringify({ error: "Could not verify access" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createAdminClient();

    // ─── Action: set-test-trial (admin-only, still limited to the caller) ───
    if (body?.action === "set-test-trial") {
      const targetUserId = body.user_id;
      if (targetUserId !== user.id) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const now = new Date();
      const endDate = new Date(now.getTime() + 2 * 60 * 1000); // 2 minutes

      const { error: updateError } = await adminClient
        .from("subscriptions")
        .upsert({
          user_id: targetUserId,
          plan_status: "trial",
          subscription_start_date: now.toISOString(),
          subscription_end_date: endDate.toISOString(),
          updated_at: now.toISOString(),
        }, { onConflict: "user_id" });

      if (updateError) {
        console.error("Set test trial error:", updateError);
        return new Response(JSON.stringify({ error: "Failed to set test trial" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true, expires_at: endDate.toISOString() }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── Default: Admin dashboard data ───
    const { data: authUsers } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
    const allUsers = authUsers?.users || [];

    const { data: subs } = await adminClient.from("subscriptions").select("*");
    const activeSubs = (subs || []).filter(
      (s: any) => s.plan_status === "active" && new Date(s.subscription_end_date) > new Date()
    );

    const { data: payments } = await adminClient
      .from("payments")
      .select("*")
      .order("created_at", { ascending: false });

    const totalRevenue = (payments || [])
      .filter((p: any) => p.status === "captured")
      .reduce((sum: number, p: any) => sum + p.amount, 0);

    const subsByUser = new Map<string, string>();
    for (const s of activeSubs) {
      subsByUser.set(s.user_id, s.plan_status);
    }

    const userRows = allUsers.map((u: any) => ({
      id: u.id,
      email: u.email || "",
      created_at: u.created_at,
      plan_status: subsByUser.get(u.id) || "free",
    }));

    return new Response(
      JSON.stringify({
        metrics: {
          totalUsers: allUsers.length,
          totalPayments: (payments || []).length,
          activeSubscriptions: activeSubs.length,
          revenue: totalRevenue,
        },
        users: userRows,
        payments: payments || [],
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Admin-data error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
