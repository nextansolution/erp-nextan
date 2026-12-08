CREATE TABLE "meios_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" varchar(100) NOT NULL,
	"forma" varchar(20) DEFAULT 'BOLETO' NOT NULL,
	"dias" jsonb DEFAULT '[0]'::jsonb NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "meio_pagamento_id" uuid;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "vencimentos" jsonb;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "meio_pagamento_id" uuid;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "vencimentos" jsonb;--> statement-breakpoint
ALTER TABLE "meios_pagamento" ADD CONSTRAINT "meios_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meios_pagamento_empresa_idx" ON "meios_pagamento" USING btree ("empresa_id");--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_meio_pagamento_id_meios_pagamento_id_fk" FOREIGN KEY ("meio_pagamento_id") REFERENCES "public"."meios_pagamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_meio_pagamento_id_meios_pagamento_id_fk" FOREIGN KEY ("meio_pagamento_id") REFERENCES "public"."meios_pagamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE meios_pagamento ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE meios_pagamento FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY meios_pagamento_isolamento ON meios_pagamento
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON meios_pagamento TO erp_app;
