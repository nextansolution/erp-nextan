ALTER TABLE "contratos" ALTER COLUMN "emitir_nfse" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "contratos" ADD COLUMN "nota_fiscal" varchar(10) DEFAULT 'NENHUMA' NOT NULL;--> statement-breakpoint
ALTER TABLE "config_nfse" DROP COLUMN "emitir_com_boleto";