ALTER TABLE public.panels ADD COLUMN IF NOT EXISTS pro_owned boolean NOT NULL DEFAULT false;
ALTER TABLE public.panel_services ADD COLUMN IF NOT EXISTS pro_owned boolean NOT NULL DEFAULT false;
ALTER TABLE public.task_metrics ADD COLUMN IF NOT EXISTS backup_service_ids uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS panels_user_id_idx ON public.panels (user_id);
CREATE INDEX IF NOT EXISTS panel_services_user_pro_idx ON public.panel_services (user_id, pro_owned);

CREATE POLICY "Pro owners read own panels" ON public.panels FOR SELECT TO authenticated
  USING (pro_owned AND user_id = (select auth.uid()));
CREATE POLICY "Pro owners read own services" ON public.panel_services FOR SELECT TO authenticated
  USING (pro_owned AND user_id = (select auth.uid()));

CREATE TABLE public.pro_bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  platform text NOT NULL DEFAULT 'instagram',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pro_bundles_user_idx ON public.pro_bundles (user_id, created_at desc);
ALTER TABLE public.pro_bundles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own bundles read" ON public.pro_bundles FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));
GRANT SELECT ON public.pro_bundles TO authenticated;
GRANT ALL ON public.pro_bundles TO service_role;