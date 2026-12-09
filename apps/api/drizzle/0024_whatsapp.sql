CREATE TYPE "public"."direcao_whatsapp" AS ENUM('ENTRADA', 'SAIDA');--> statement-breakpoint
CREATE TYPE "public"."status_pendencia" AS ENUM('AGUARDANDO', 'CONFIRMADA', 'CANCELADA', 'EXPIRADA', 'ERRO');--> statement-breakpoint
CREATE TABLE "contas_whatsapp" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"phone_number_id" varchar(40) NOT NULL,
	"waba_id" varchar(40),
	"numero_exibicao" varchar(30),
	"credenciais_cifradas" text,
	"webhook_token" varchar(64) NOT NULL,
	"modelo_boleto" varchar(120),
	"modelo_idioma" varchar(10) DEFAULT 'pt_BR' NOT NULL,
	"ultimo_erro" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_mensagens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" uuid,
	"numero" varchar(20) NOT NULL,
	"direcao" "direcao_whatsapp" NOT NULL,
	"tipo" varchar(20) NOT NULL,
	"texto" text,
	"id_externo" varchar(200),
	"erro" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_pendencias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" uuid NOT NULL,
	"tipo" varchar(30) NOT NULL,
	"titulo" varchar(300) NOT NULL,
	"detalhes" jsonb NOT NULL,
	"requisicao" jsonb NOT NULL,
	"status" "status_pendencia" DEFAULT 'AGUARDANDO' NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"resolvida_em" timestamp with time zone,
	"resultado" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "whatsapp" varchar(20);--> statement-breakpoint
ALTER TABLE "contas_whatsapp" ADD CONSTRAINT "contas_whatsapp_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_mensagens" ADD CONSTRAINT "whatsapp_mensagens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_mensagens" ADD CONSTRAINT "whatsapp_mensagens_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_pendencias" ADD CONSTRAINT "whatsapp_pendencias_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_pendencias" ADD CONSTRAINT "whatsapp_pendencias_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contas_whatsapp_empresa_uq" ON "contas_whatsapp" USING btree ("empresa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_mensagens_externo_uq" ON "whatsapp_mensagens" USING btree ("empresa_id","id_externo");--> statement-breakpoint
CREATE INDEX "whatsapp_mensagens_numero_idx" ON "whatsapp_mensagens" USING btree ("empresa_id","numero","criado_em");--> statement-breakpoint
CREATE INDEX "whatsapp_pendencias_usuario_idx" ON "whatsapp_pendencias" USING btree ("empresa_id","usuario_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "usuarios_whatsapp_uq" ON "usuarios" USING btree ("empresa_id","whatsapp") WHERE "usuarios"."whatsapp" is not null and "usuarios"."ativo";--> statement-breakpoint
ALTER TABLE contas_whatsapp ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE contas_whatsapp FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY contas_whatsapp_isolamento ON contas_whatsapp
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE whatsapp_mensagens ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE whatsapp_mensagens FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY whatsapp_mensagens_isolamento ON whatsapp_mensagens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE whatsapp_pendencias ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE whatsapp_pendencias FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY whatsapp_pendencias_isolamento ON whatsapp_pendencias
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
