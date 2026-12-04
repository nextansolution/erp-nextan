CREATE TYPE "public"."indice_reajuste" AS ENUM('NENHUM', 'IPCA', 'IGPM', 'FIXO');--> statement-breakpoint
CREATE TYPE "public"."origem_lancamento" AS ENUM('CONTRATO', 'AVULSO', 'PEDIDO', 'OS');--> statement-breakpoint
CREATE TYPE "public"."periodicidade" AS ENUM('MENSAL', 'BIMESTRAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL');--> statement-breakpoint
CREATE TYPE "public"."provedor_banco" AS ENUM('CORA', 'C6', 'SIMULADO', 'MANUAL');--> statement-breakpoint
CREATE TYPE "public"."status_cobranca" AS ENUM('PENDENTE', 'EMITIDA', 'PAGA', 'CANCELADA', 'ERRO');--> statement-breakpoint
CREATE TYPE "public"."status_contrato" AS ENUM('ATIVO', 'SUSPENSO', 'ENCERRADO');--> statement-breakpoint
CREATE TYPE "public"."status_lancamento" AS ENUM('ABERTO', 'PAGO', 'CANCELADO');--> statement-breakpoint
CREATE TYPE "public"."tipo_lancamento" AS ENUM('RECEBER', 'PAGAR');--> statement-breakpoint
CREATE TABLE "cobrancas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"lancamento_id" uuid NOT NULL,
	"conta_bancaria_id" uuid NOT NULL,
	"provedor" "provedor_banco" NOT NULL,
	"id_externo" varchar(100),
	"valor" numeric(14, 2) NOT NULL,
	"vencimento" date NOT NULL,
	"linha_digitavel" varchar(60),
	"codigo_barras" varchar(60),
	"pix_copia_cola" text,
	"url_pdf" text,
	"status" "status_cobranca" DEFAULT 'PENDENTE' NOT NULL,
	"valor_pago" numeric(14, 2),
	"pago_em" date,
	"erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contas_bancarias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" varchar(100) NOT NULL,
	"provedor" "provedor_banco" NOT NULL,
	"agencia" varchar(10),
	"conta" varchar(20),
	"credenciais_cifradas" text,
	"ambiente" varchar(12) DEFAULT 'homologacao' NOT NULL,
	"webhook_token" varchar(64) NOT NULL,
	"padrao" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"multa_percentual" numeric(5, 2) DEFAULT '2' NOT NULL,
	"juros_mes_percentual" numeric(5, 2) DEFAULT '1' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contrato_itens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"contrato_id" uuid NOT NULL,
	"item_id" uuid,
	"descricao" varchar(200) NOT NULL,
	"quantidade" numeric(12, 3) DEFAULT '1' NOT NULL,
	"valor_unitario" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contratos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"cliente_id" uuid NOT NULL,
	"descricao" varchar(200) NOT NULL,
	"data_inicio" date NOT NULL,
	"data_fim" date,
	"dia_vencimento" integer NOT NULL,
	"periodicidade" "periodicidade" DEFAULT 'MENSAL' NOT NULL,
	"cobrar_proporcional" boolean DEFAULT true NOT NULL,
	"indice_reajuste" "indice_reajuste" DEFAULT 'NENHUM' NOT NULL,
	"percentual_fixo" numeric(6, 3),
	"proximo_reajuste" date,
	"conta_cobranca_id" uuid,
	"dias_para_suspensao" integer,
	"status" "status_contrato" DEFAULT 'ATIVO' NOT NULL,
	"observacoes" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lancamentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"tipo" "tipo_lancamento" NOT NULL,
	"origem" "origem_lancamento" NOT NULL,
	"contrato_id" uuid,
	"competencia" date,
	"pessoa_id" uuid NOT NULL,
	"descricao" varchar(300) NOT NULL,
	"valor" numeric(14, 2) NOT NULL,
	"vencimento" date NOT NULL,
	"status" "status_lancamento" DEFAULT 'ABERTO' NOT NULL,
	"valor_pago" numeric(14, 2),
	"pago_em" date,
	"categoria" varchar(80),
	"conta_bancaria_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_eventos" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"empresa_id" uuid NOT NULL,
	"conta_bancaria_id" uuid NOT NULL,
	"chave" varchar(200) NOT NULL,
	"payload" jsonb NOT NULL,
	"resultado" varchar(200),
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pessoas" ADD COLUMN "conta_cobranca_id" uuid;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_lancamento_id_lancamentos_id_fk" FOREIGN KEY ("lancamento_id") REFERENCES "public"."lancamentos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_conta_bancaria_id_contas_bancarias_id_fk" FOREIGN KEY ("conta_bancaria_id") REFERENCES "public"."contas_bancarias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contas_bancarias" ADD CONSTRAINT "contas_bancarias_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_itens" ADD CONSTRAINT "contrato_itens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_itens" ADD CONSTRAINT "contrato_itens_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_itens" ADD CONSTRAINT "contrato_itens_item_id_itens_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_cliente_id_pessoas_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contratos" ADD CONSTRAINT "contratos_conta_cobranca_id_contas_bancarias_id_fk" FOREIGN KEY ("conta_cobranca_id") REFERENCES "public"."contas_bancarias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_conta_bancaria_id_contas_bancarias_id_fk" FOREIGN KEY ("conta_bancaria_id") REFERENCES "public"."contas_bancarias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_eventos" ADD CONSTRAINT "webhook_eventos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobrancas_provedor_externo_uq" ON "cobrancas" USING btree ("conta_bancaria_id","id_externo");--> statement-breakpoint
CREATE INDEX "cobrancas_lancamento_idx" ON "cobrancas" USING btree ("lancamento_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contas_bancarias_padrao_uq" ON "contas_bancarias" USING btree ("empresa_id") WHERE "contas_bancarias"."padrao" and "contas_bancarias"."ativo";--> statement-breakpoint
CREATE UNIQUE INDEX "contratos_empresa_numero_uq" ON "contratos" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "contratos_cliente_idx" ON "contratos" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lancamentos_contrato_competencia_uq" ON "lancamentos" USING btree ("contrato_id","competencia");--> statement-breakpoint
CREATE INDEX "lancamentos_empresa_venc_idx" ON "lancamentos" USING btree ("empresa_id","status","vencimento");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_eventos_chave_uq" ON "webhook_eventos" USING btree ("conta_bancaria_id","chave");--> statement-breakpoint
ALTER TABLE "pessoas" ADD CONSTRAINT "pessoas_conta_cobranca_id_contas_bancarias_id_fk" FOREIGN KEY ("conta_cobranca_id") REFERENCES "public"."contas_bancarias"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Row-Level Security das tabelas novas (mesma regra da 0001).
ALTER TABLE contas_bancarias ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contas_bancarias FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contas_bancarias_isolamento ON contas_bancarias
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE contratos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contratos FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contratos_isolamento ON contratos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE contrato_itens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contrato_itens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contrato_itens_isolamento ON contrato_itens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE lancamentos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lancamentos FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY lancamentos_isolamento ON lancamentos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE cobrancas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE cobrancas FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY cobrancas_isolamento ON cobrancas
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE webhook_eventos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE webhook_eventos FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY webhook_eventos_isolamento ON webhook_eventos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO erp_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app;
--> statement-breakpoint
-- Rotinas automáticas (geração de parcelas, suspensão) precisam saber quais empresas existem.
-- Esta função é a única forma de listar empresas fora do contexto de uma delas.
CREATE OR REPLACE FUNCTION listar_empresas_ativas() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT id FROM empresas WHERE ativo $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION listar_empresas_ativas() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION listar_empresas_ativas() TO erp_app;
