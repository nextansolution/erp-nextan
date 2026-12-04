CREATE TYPE "public"."status_pedido" AS ENUM('ORCAMENTO', 'APROVADO', 'FATURADO', 'CANCELADO');--> statement-breakpoint
CREATE TABLE "pedido_itens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"pedido_id" uuid NOT NULL,
	"item_id" uuid,
	"descricao" varchar(200) NOT NULL,
	"quantidade" numeric(12, 3) DEFAULT '1' NOT NULL,
	"valor_unitario" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"cliente_id" uuid NOT NULL,
	"vendedor_id" uuid,
	"status" "status_pedido" DEFAULT 'ORCAMENTO' NOT NULL,
	"validade" date,
	"previsao_entrega" date,
	"condicao_pagamento" varchar(200),
	"desconto" numeric(14, 2) DEFAULT '0' NOT NULL,
	"frete" numeric(14, 2) DEFAULT '0' NOT NULL,
	"observacoes" text,
	"aprovado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pedido_itens" ADD CONSTRAINT "pedido_itens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_itens" ADD CONSTRAINT "pedido_itens_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_itens" ADD CONSTRAINT "pedido_itens_item_id_itens_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_cliente_id_pessoas_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."pessoas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_vendedor_id_usuarios_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_empresa_numero_uq" ON "pedidos" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "pedidos_cliente_idx" ON "pedidos" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "pedidos_status_idx" ON "pedidos" USING btree ("empresa_id","status");--> statement-breakpoint
ALTER TABLE pedidos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE pedidos FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY pedidos_isolamento ON pedidos
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
ALTER TABLE pedido_itens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE pedido_itens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY pedido_itens_isolamento ON pedido_itens
  USING (empresa_id = app_empresa_id()) WITH CHECK (empresa_id = app_empresa_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON pedidos, pedido_itens TO erp_app;
