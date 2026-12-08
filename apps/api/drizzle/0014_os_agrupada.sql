ALTER TYPE "public"."status_os" ADD VALUE 'AGRUPADA';--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "agrupada_na_os_id" uuid;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD CONSTRAINT "ordens_servico_agrupada_na_os_id_ordens_servico_id_fk" FOREIGN KEY ("agrupada_na_os_id") REFERENCES "public"."ordens_servico"("id") ON DELETE no action ON UPDATE no action;