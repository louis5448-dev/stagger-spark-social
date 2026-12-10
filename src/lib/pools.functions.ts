import { guessMetric } from "./curves";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
const idInput = z.object({ retailId: z.string().uuid() });
export const getServicePool = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (role.error || role.data !== true) throw new Error("Admin access required");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const { data: base, error } = await admin
      .from("panel_services")
      .select("id,name,platform,type,min_qty,max_qty")
      .eq("id", data.retailId)
      .single();
    if (error) throw new Error("Service unavailable");
    const { data: candidates, error: candidateError } = await admin
      .from("panel_services")
      .select("id,name,service_id,panel_id,type,platform,min_qty,max_qty,panels(name)")
      .eq("platform", base.platform ?? "").eq("pro_owned", false)
      .lte("min_qty", base.min_qty)
      .gte("max_qty", base.max_qty)
      .order("name")
      .limit(500);
    if (candidateError) throw new Error("Unable to load pool candidates");
    const { data: members } = await admin
      .from("service_pool_members")
      .select("wholesale_service_id")
      .eq("retail_service_id", data.retailId)
      .order("position");
    return {
      candidates: (candidates ?? []).filter(
        (c) => c.type === base.type && guessMetric(c.name) === guessMetric(base.name),
      ),
      members: members?.length ? members.map((m) => m.wholesale_service_id) : [data.retailId],
    };
  });
export const saveServicePool = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    idInput.extend({ members: z.array(z.string().uuid()).min(1).max(3) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (role.error || role.data !== true) throw new Error("Admin access required");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const { error } = await admin.rpc("admin_set_service_pool", {
      _actor_id: context.userId,
      _retail_id: data.retailId,
      _members: data.members,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
