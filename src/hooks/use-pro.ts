import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseBundleItems } from "@/lib/pro";

export const proKeys = { panels: ["pro-panels"], services: ["pro-services"], bundles: ["pro-bundles"] } as const;

export const useProPanels = () =>
  useQuery({
    queryKey: proKeys.panels,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("panels")
        .select("id, name, api_url, key_last4, balance, currency, status, last_error, last_synced_at, service_count")
        .eq("pro_owned", true)
        .order("created_at");
      if (error) throw new Error("Could not load your panels");
      return data;
    },
  });

export const useProServices = () =>
  useQuery({
    queryKey: proKeys.services,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("panel_services")
        .select("id, panel_id, service_id, name, type, rate, min_qty, max_qty")
        .eq("pro_owned", true)
        .order("rate")
        .limit(5000);
      if (error) throw new Error("Could not load your services");
      return data;
    },
  });

export const useProBundles = () =>
  useQuery({
    queryKey: proKeys.bundles,
    queryFn: async () => {
      const { data, error } = await supabase.from("pro_bundles").select("id, name, platform, items, updated_at").order("updated_at", { ascending: false });
      if (error) throw new Error("Could not load your bundles");
      return data.map((b) => ({ ...b, items: parseBundleItems(b.items) }));
    },
  });
