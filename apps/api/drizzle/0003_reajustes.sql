CREATE TABLE "indices_mensais" (
	"indice" "indice_reajuste" NOT NULL,
	"mes" date NOT NULL,
	"percentual" numeric(9, 4) NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "indices_mensais_indice_mes_pk" PRIMARY KEY("indice","mes")
);
--> statement-breakpoint
CREATE TABLE "reajustes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"contrato_id" uuid NOT NULL,
	"data_base" date NOT NULL,
	"origem" varchar(10) NOT NULL,
	"periodo_inicio" date,
	"periodo_fim" date,
	"percentual" numeric(9, 4) NOT NULL,
	"valor_anterior" numeric(14, 2) NOT NULL,
	"valor_novo" numeric(14, 2) NOT NULL,
	"usuario_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reajustes" ADD CONSTRAINT "reajustes_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reajustes" ADD CONSTRAINT "reajustes_contrato_id_contratos_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contratos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reajustes" ADD CONSTRAINT "reajustes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reajustes_contrato_idx" ON "reajustes" USING btree ("contrato_id");--> statement-breakpoint
-- Reajustes são da empresa: mesma regra de isolamento das outras tabelas.
ALTER TABLE reajustes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reajustes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY reajustes_isolamento ON reajustes
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON reajustes TO erp_app;
--> statement-breakpoint
-- Índices do Banco Central: dado público, a aplicação só lê e acrescenta meses.
GRANT SELECT, INSERT ON indices_mensais TO erp_app;
