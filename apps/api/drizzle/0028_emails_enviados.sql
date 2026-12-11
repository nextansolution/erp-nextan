ALTER TYPE "public"."status_mensagem" ADD VALUE 'DEVOLVIDA';--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "rastreio" varchar(100);--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "aberta_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "aberturas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "leitura_confirmada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "devolvida_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "email_envio" varchar(200);--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "email_envio_senha_cifrada" text;--> statement-breakpoint
CREATE INDEX "mensagens_rastreio_idx" ON "mensagens" USING btree ("rastreio");--> statement-breakpoint
CREATE INDEX "mensagens_enviadas_idx" ON "mensagens" USING btree ("empresa_id","direcao","criado_em");