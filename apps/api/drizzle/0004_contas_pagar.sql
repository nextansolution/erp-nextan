ALTER TABLE "lancamentos" ADD COLUMN "documento" varchar(60);--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "codigo_barras" varchar(60);--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "observacoes" text;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "grupo_id" uuid;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "parcela" integer;--> statement-breakpoint
ALTER TABLE "lancamentos" ADD COLUMN "total_parcelas" integer;