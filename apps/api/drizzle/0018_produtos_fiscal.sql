CREATE TABLE "perfis_fiscais" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" varchar(100) NOT NULL,
	"tipo" "tipo_item" NOT NULL,
	"padrao" boolean DEFAULT false NOT NULL,
	"origem" varchar(1) DEFAULT '0' NOT NULL,
	"cfop_estadual" varchar(4),
	"cfop_interestadual" varchar(4),
	"icms_cst" varchar(3),
	"icms_aliquota" numeric(5, 2),
	"pis_cst" varchar(2),
	"pis_aliquota" numeric(6, 4),
	"cofins_cst" varchar(2),
	"cofins_aliquota" numeric(6, 4),
	"ipi_cst" varchar(2),
	"ipi_aliquota" numeric(5, 2),
	"ipi_enquadramento" varchar(3),
	"iss_aliquota" numeric(5, 2),
	"c_class_trib" varchar(6),
	"ibs_cbs_cst" varchar(3),
	"conferido" boolean DEFAULT false NOT NULL,
	"observacoes" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "regime_tributario" varchar(20);--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "inscricao_estadual" varchar(20);--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "inscricao_municipal" varchar(20);--> statement-breakpoint
ALTER TABLE "itens" ADD COLUMN "gtin" varchar(14);--> statement-breakpoint
ALTER TABLE "itens" ADD COLUMN "cest" varchar(7);--> statement-breakpoint
ALTER TABLE "itens" ADD COLUMN "nbs" varchar(9);--> statement-breakpoint
ALTER TABLE "itens" ADD COLUMN "perfil_fiscal_id" uuid;--> statement-breakpoint
ALTER TABLE "perfis_fiscais" ADD CONSTRAINT "perfis_fiscais_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "perfis_fiscais_empresa_idx" ON "perfis_fiscais" USING btree ("empresa_id");--> statement-breakpoint
ALTER TABLE "itens" ADD CONSTRAINT "itens_perfil_fiscal_id_perfis_fiscais_id_fk" FOREIGN KEY ("perfil_fiscal_id") REFERENCES "public"."perfis_fiscais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE perfis_fiscais ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE perfis_fiscais FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY perfis_fiscais_isolamento ON perfis_fiscais
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON perfis_fiscais TO erp_app;
