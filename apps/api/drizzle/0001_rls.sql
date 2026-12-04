-- Isolamento entre empresas (multiempresa / SaaS).
-- A aplicação conecta como erp_app e, em cada requisição, faz
--   select set_config('app.empresa_id', '<uuid>', true)
-- dentro de uma transação. Sem esse valor, nenhuma linha aparece.

GRANT USAGE ON SCHEMA public TO erp_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO erp_app;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO erp_app;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_empresa_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.empresa_id', true), '')::uuid $$;--> statement-breakpoint

ALTER TABLE pessoas ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE pessoas FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY pessoas_isolamento ON pessoas
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());--> statement-breakpoint

ALTER TABLE itens ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE itens FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY itens_isolamento ON itens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());--> statement-breakpoint

ALTER TABLE auditoria ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE auditoria FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY auditoria_isolamento ON auditoria
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());--> statement-breakpoint

-- empresas: cada empresa só enxerga a si mesma. O cadastro de nova empresa
-- (onboarding) define app.empresa_id com o id novo antes do INSERT.
ALTER TABLE empresas ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE empresas FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY empresas_leitura ON empresas FOR SELECT USING (id = app_empresa_id());--> statement-breakpoint
CREATE POLICY empresas_alteracao ON empresas FOR UPDATE USING (id = app_empresa_id()) WITH CHECK (id = app_empresa_id());--> statement-breakpoint
CREATE POLICY empresas_criacao ON empresas FOR INSERT WITH CHECK (id = app_empresa_id());
