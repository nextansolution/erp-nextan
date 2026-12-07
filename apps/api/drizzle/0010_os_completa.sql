CREATE TYPE "public"."segmento_empresa" AS ENUM('GERAL', 'INFORMATICA');--> statement-breakpoint
CREATE TABLE "os_anexos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"os_id" uuid NOT NULL,
	"nome" varchar(200) NOT NULL,
	"tipo_conteudo" varchar(50) NOT NULL,
	"tamanho" integer NOT NULL,
	"conteudo" "bytea" NOT NULL,
	"usuario_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "segmento" "segmento_empresa" DEFAULT 'GERAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "garantia_padrao_dias" integer;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "data_abertura" date DEFAULT (now() at time zone 'America/Sao_Paulo')::date NOT NULL;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "condicao_pagamento" varchar(200);--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "garantia_dias" integer;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "equipamento" varchar(200);--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "marca_modelo" varchar(200);--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "numero_serie" varchar(100);--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "acessorios" varchar(500);--> statement-breakpoint
ALTER TABLE "os_itens" ADD COLUMN "tipo" "tipo_item" DEFAULT 'SERVICO' NOT NULL;--> statement-breakpoint
ALTER TABLE "os_anexos" ADD CONSTRAINT "os_anexos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "os_anexos" ADD CONSTRAINT "os_anexos_os_id_ordens_servico_id_fk" FOREIGN KEY ("os_id") REFERENCES "public"."ordens_servico"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "os_anexos" ADD CONSTRAINT "os_anexos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "os_anexos_os_idx" ON "os_anexos" USING btree ("os_id");--> statement-breakpoint
-- OS já existentes: a data da OS é o dia em que foram criadas.
UPDATE ordens_servico SET data_abertura = (criado_em at time zone 'America/Sao_Paulo')::date;
--> statement-breakpoint
-- Itens antigos que vieram do catálogo herdam o tipo (produto/serviço) do catálogo.
UPDATE os_itens o SET tipo = i.tipo FROM itens i WHERE i.id = o.item_id;
--> statement-breakpoint
ALTER TABLE os_anexos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE os_anexos FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY os_anexos_isolamento ON os_anexos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON os_anexos TO erp_app;
