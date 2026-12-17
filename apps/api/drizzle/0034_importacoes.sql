CREATE TABLE "importacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" uuid,
	"origem" varchar(20) NOT NULL,
	"sistema" varchar(40),
	"tipo" varchar(20),
	"arquivo" varchar(200) NOT NULL,
	"status" varchar(12) DEFAULT 'ANALISADA' NOT NULL,
	"tabelas" jsonb,
	"mapeamento" jsonb,
	"mapeado_por" varchar(12),
	"nota_ia" text,
	"tipo_item" varchar(10),
	"resumo" jsonb,
	"excluidos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"criados" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"importada_em" timestamp with time zone,
	"desfeita_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "importacoes" ADD CONSTRAINT "importacoes_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "importacoes" ADD CONSTRAINT "importacoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "importacoes_empresa_idx" ON "importacoes" USING btree ("empresa_id","criado_em");--> statement-breakpoint
ALTER TABLE importacoes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE importacoes FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY importacoes_isolamento ON importacoes
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
