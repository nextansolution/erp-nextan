CREATE TYPE "public"."canal_mensagem" AS ENUM('EMAIL', 'WHATSAPP');--> statement-breakpoint
CREATE TYPE "public"."direcao_mensagem" AS ENUM('SAIDA', 'ENTRADA');--> statement-breakpoint
CREATE TYPE "public"."status_mensagem" AS ENUM('PENDENTE', 'ENVIADA', 'ERRO', 'SEM_DESTINATARIO', 'RECEBIDA');--> statement-breakpoint
CREATE TABLE "contas_email" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome_remetente" varchar(150) NOT NULL,
	"endereco" varchar(200) NOT NULL,
	"usuario" varchar(200) NOT NULL,
	"senha_cifrada" text,
	"smtp_host" varchar(200) NOT NULL,
	"smtp_porta" integer DEFAULT 465 NOT NULL,
	"smtp_seguro" boolean DEFAULT true NOT NULL,
	"imap_host" varchar(200),
	"imap_porta" integer DEFAULT 993 NOT NULL,
	"imap_seguro" boolean DEFAULT true NOT NULL,
	"pasta_entrada" varchar(100) DEFAULT 'INBOX' NOT NULL,
	"pasta_enviados" varchar(100),
	"enviar_boleto_automatico" boolean DEFAULT true NOT NULL,
	"imap_ultimo_uid" bigint,
	"imap_uid_validity" bigint,
	"ultima_leitura_em" timestamp with time zone,
	"ultimo_erro" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"pessoa_id" uuid NOT NULL,
	"lancamento_id" uuid,
	"cobranca_id" uuid,
	"canal" "canal_mensagem" NOT NULL,
	"direcao" "direcao_mensagem" NOT NULL,
	"status" "status_mensagem" NOT NULL,
	"de" varchar(300),
	"para" varchar(600),
	"assunto" varchar(300),
	"texto" text,
	"id_mensagem" varchar(300),
	"em_resposta_a" varchar(300),
	"referencias" text,
	"resposta_de_id" uuid,
	"erro" text,
	"usuario_id" uuid,
	"lida_em" timestamp with time zone,
	"lida_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contas_email" ADD CONSTRAINT "contas_email_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_lancamento_id_lancamentos_id_fk" FOREIGN KEY ("lancamento_id") REFERENCES "public"."lancamentos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_cobranca_id_cobrancas_id_fk" FOREIGN KEY ("cobranca_id") REFERENCES "public"."cobrancas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_resposta_de_id_mensagens_id_fk" FOREIGN KEY ("resposta_de_id") REFERENCES "public"."mensagens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_lida_por_usuarios_id_fk" FOREIGN KEY ("lida_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contas_email_empresa_uq" ON "contas_email" USING btree ("empresa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mensagens_empresa_id_mensagem_uq" ON "mensagens" USING btree ("empresa_id","id_mensagem");--> statement-breakpoint
CREATE INDEX "mensagens_pessoa_idx" ON "mensagens" USING btree ("empresa_id","pessoa_id","criado_em");--> statement-breakpoint
CREATE INDEX "mensagens_lancamento_idx" ON "mensagens" USING btree ("lancamento_id");--> statement-breakpoint
CREATE INDEX "mensagens_nao_lidas_idx" ON "mensagens" USING btree ("empresa_id") WHERE "mensagens"."direcao" = 'ENTRADA' and "mensagens"."lida_em" is null;--> statement-breakpoint
ALTER TABLE contas_email ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contas_email FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contas_email_isolamento ON contas_email
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE mensagens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mensagens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY mensagens_isolamento ON mensagens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON contas_email, mensagens TO erp_app;