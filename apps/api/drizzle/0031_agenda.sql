CREATE TYPE "public"."status_compromisso" AS ENUM('AGENDADO', 'CONCLUIDO', 'CANCELADO');--> statement-breakpoint
CREATE TABLE "compromissos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"titulo" varchar(200) NOT NULL,
	"descricao" text,
	"local" varchar(200),
	"inicio" timestamp with time zone NOT NULL,
	"fim" timestamp with time zone NOT NULL,
	"dia_inteiro" boolean DEFAULT false NOT NULL,
	"responsavel_id" uuid NOT NULL,
	"pessoa_id" uuid,
	"aviso_minutos" integer,
	"aviso_em" timestamp with time zone,
	"aviso_enviado_em" timestamp with time zone,
	"aviso_erro" text,
	"status" "status_compromisso" DEFAULT 'AGENDADO' NOT NULL,
	"origem" varchar(20) DEFAULT 'TELA' NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contas_whatsapp" ADD COLUMN "modelo_agenda" varchar(120);--> statement-breakpoint
ALTER TABLE "compromissos" ADD CONSTRAINT "compromissos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compromissos" ADD CONSTRAINT "compromissos_responsavel_id_usuarios_id_fk" FOREIGN KEY ("responsavel_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compromissos" ADD CONSTRAINT "compromissos_pessoa_id_pessoas_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compromissos" ADD CONSTRAINT "compromissos_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "compromissos_empresa_inicio_idx" ON "compromissos" USING btree ("empresa_id","inicio");--> statement-breakpoint
CREATE INDEX "compromissos_aviso_idx" ON "compromissos" USING btree ("aviso_em") WHERE "compromissos"."status" = 'AGENDADO' and "compromissos"."aviso_enviado_em" is null;--> statement-breakpoint
ALTER TABLE compromissos ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE compromissos FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY compromissos_isolamento ON compromissos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
