CREATE TABLE "empresa_logos" (
	"empresa_id" uuid PRIMARY KEY NOT NULL,
	"tipo_conteudo" varchar(30) NOT NULL,
	"conteudo" "bytea" NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "empresa_logos" ADD CONSTRAINT "empresa_logos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE empresa_logos ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE empresa_logos FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY empresa_logos_isolamento ON empresa_logos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON empresa_logos TO erp_app;
