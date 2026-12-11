ALTER TABLE "mensagens" ADD COLUMN "os_id" uuid;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_os_id_ordens_servico_id_fk" FOREIGN KEY ("os_id") REFERENCES "public"."ordens_servico"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mensagens_os_idx" ON "mensagens" USING btree ("os_id");