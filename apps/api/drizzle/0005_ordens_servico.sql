CREATE TYPE "public"."prioridade" AS ENUM('BAIXA', 'NORMAL', 'ALTA', 'URGENTE');--> statement-breakpoint
CREATE TYPE "public"."status_os" AS ENUM('ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA');--> statement-breakpoint
CREATE TABLE "ordens_servico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"cliente_id" uuid NOT NULL,
	"contrato_id" uuid,
	"status" "status_os" DEFAULT 'ABERTA' NOT NULL,
	"prioridade" "prioridade" DEFAULT 'NORMAL' NOT NULL,
	"solicitacao" text NOT NULL,
	"solucao" text,
	"tecnico_id" uuid,
	"previsao" date,
	"concluida_em" timestamp with time zone,
	"desconto" numeric(14, 2) DEFAULT '0' NOT NULL,
	"observacoes" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "os_itens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"os_id" uuid NOT NULL,
	"item_id" uuid,
	"descricao" varchar(200) NOT NULL,
	"quantidade" numeric(12, 3) DEFAULT '1' NOT NULL,
	"valor_unitario" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "origem_id" uuid;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_cliente_id_pessoas_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_tecnico_id_usuarios_id_fk" FOREIGN KEY ("tecnico_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "os_itens" ADD CONSTRAINT "os_itens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "os_itens" ADD CONSTRAINT "os_itens_os_id_ordens_servico_id_fk" FOREIGN KEY ("os_id") REFERENCES "public"."ordens_servico"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "os_itens" ADD CONSTRAINT "os_itens_item_id_itens_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "os_empresa_numero_uq" ON "ordens_servico" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "os_cliente_idx" ON "ordens_servico" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "os_status_idx" ON "ordens_servico" USING btree ("empresa_id","status");--> statement-breakpoint
ALTER TABLE ordens_servico ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ordens_servico FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ordens_servico_isolamento ON ordens_servico
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE os_itens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE os_itens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY os_itens_isolamento ON os_itens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ordens_servico, os_itens TO erp_app;
