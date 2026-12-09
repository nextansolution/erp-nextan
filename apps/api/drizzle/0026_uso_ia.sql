CREATE TABLE "uso_ia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" uuid,
	"recurso" varchar(30) NOT NULL,
	"modelo" varchar(60) NOT NULL,
	"chamadas" integer DEFAULT 1 NOT NULL,
	"tokens_entrada" integer DEFAULT 0 NOT NULL,
	"tokens_saida" integer DEFAULT 0 NOT NULL,
	"tokens_cache_leitura" integer DEFAULT 0 NOT NULL,
	"tokens_cache_escrita" integer DEFAULT 0 NOT NULL,
	"custo_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"origem" varchar(10) NOT NULL,
	"erro" varchar(300),
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "ia_franquia_mensal" integer;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "ia_saldo_extra" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "uso_ia" ADD CONSTRAINT "uso_ia_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uso_ia" ADD CONSTRAINT "uso_ia_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "uso_ia_empresa_data_idx" ON "uso_ia" USING btree ("empresa_id","criado_em");--> statement-breakpoint
ALTER TABLE uso_ia ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE uso_ia FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY uso_ia_isolamento ON uso_ia
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
