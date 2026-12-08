CREATE TYPE "public"."status_nota" AS ENUM('PENDENTE', 'EMITIDA', 'ERRO', 'CANCELADA');--> statement-breakpoint
CREATE TABLE "config_nfse" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"ambiente" varchar(12) DEFAULT 'homologacao' NOT NULL,
	"emitir_com_boleto" boolean DEFAULT false NOT NULL,
	"certificado_cifrado" text,
	"certificado_titular" varchar(200),
	"certificado_documento" varchar(14),
	"certificado_validade" timestamp with time zone,
	"inscricao_municipal" varchar(15),
	"codigo_municipio" varchar(7),
	"cidade" varchar(100),
	"uf" varchar(2),
	"opcao_simples" varchar(1) DEFAULT '3' NOT NULL,
	"regime_apuracao_simples" varchar(1) DEFAULT '1',
	"regime_especial" varchar(1) DEFAULT '0' NOT NULL,
	"codigo_tributacao" varchar(6),
	"codigo_nbs" varchar(9),
	"aliquota_iss" numeric(4, 2),
	"percentual_tributos_simples" numeric(5, 2),
	"iss_retido" boolean DEFAULT false NOT NULL,
	"serie" varchar(5) DEFAULT '1' NOT NULL,
	"proximo_numero_homologacao" integer DEFAULT 1 NOT NULL,
	"proximo_numero_producao" integer DEFAULT 1 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notas_servico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"lancamento_id" uuid,
	"contrato_id" uuid,
	"pessoa_id" uuid NOT NULL,
	"ambiente" varchar(12) NOT NULL,
	"serie" varchar(5) NOT NULL,
	"numero_dps" integer NOT NULL,
	"id_dps" varchar(45) NOT NULL,
	"chave_acesso" varchar(50),
	"numero" varchar(13),
	"valor" numeric(14, 2) NOT NULL,
	"descricao" text NOT NULL,
	"codigo_tributacao" varchar(6) NOT NULL,
	"status" "status_nota" DEFAULT 'PENDENTE' NOT NULL,
	"erro" text,
	"xml_dps" text,
	"xml_nfse" text,
	"emitida_em" timestamp with time zone,
	"cancelada_em" timestamp with time zone,
	"motivo_cancelamento" text,
	"usuario_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contratos" ADD COLUMN "emitir_nfse" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "config_nfse" ADD CONSTRAINT "config_nfse_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_servico" ADD CONSTRAINT "notas_servico_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_servico" ADD CONSTRAINT "notas_servico_lancamento_id_lancamentos_id_fk" FOREIGN KEY ("lancamento_id") REFERENCES "public"."lancamentos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_servico" ADD CONSTRAINT "notas_servico_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_servico" ADD CONSTRAINT "notas_servico_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_servico" ADD CONSTRAINT "notas_servico_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "config_nfse_empresa_uq" ON "config_nfse" USING btree ("empresa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notas_servico_dps_uq" ON "notas_servico" USING btree ("empresa_id","ambiente","serie","numero_dps");--> statement-breakpoint
CREATE UNIQUE INDEX "notas_servico_lancamento_viva_uq" ON "notas_servico" USING btree ("lancamento_id","ambiente") WHERE "notas_servico"."status" in ('PENDENTE', 'EMITIDA');--> statement-breakpoint
CREATE INDEX "notas_servico_empresa_idx" ON "notas_servico" USING btree ("empresa_id","criado_em");--> statement-breakpoint
ALTER TABLE config_nfse ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE config_nfse FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY config_nfse_isolamento ON config_nfse
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON config_nfse TO erp_app;
--> statement-breakpoint
ALTER TABLE notas_servico ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notas_servico FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notas_servico_isolamento ON notas_servico
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON notas_servico TO erp_app;
