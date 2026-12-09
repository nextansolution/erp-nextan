CREATE TYPE "public"."provedor_ia" AS ENUM('LOCAL', 'ANTHROPIC');--> statement-breakpoint
CREATE TABLE "config_ia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"provedor" "provedor_ia" DEFAULT 'LOCAL' NOT NULL,
	"chave_anthropic_cifrada" text,
	"modelo_anthropic" varchar(60) DEFAULT 'claude-opus-5-5' NOT NULL,
	"ultimo_erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "config_ia" ADD CONSTRAINT "config_ia_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "config_ia_empresa_uq" ON "config_ia" USING btree ("empresa_id");--> statement-breakpoint
ALTER TABLE config_ia ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE config_ia FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY config_ia_isolamento ON config_ia
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
