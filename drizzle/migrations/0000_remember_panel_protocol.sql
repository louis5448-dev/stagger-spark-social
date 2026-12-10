ALTER TABLE public.panels ADD COLUMN api_adapter jsonb;
COMMENT ON COLUMN public.panels.api_adapter IS 'Verified transport/auth/REST shape only, never credentials';