ALTER TABLE "ordens_servico" ALTER COLUMN "equipamento" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "campos_observacao" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ordens_servico" ADD COLUMN "observacoes_extras" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "observacoes_extras" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Marca/modelo, nº de série e acessórios passam a fazer parte do texto de Equipamentos.
UPDATE ordens_servico SET equipamento = nullif(concat_ws(E'\n',
  nullif(concat_ws(' ', equipamento, marca_modelo), ''),
  CASE WHEN numero_serie IS NOT NULL THEN 'Nº de série: ' || numero_serie END,
  CASE WHEN acessorios IS NOT NULL THEN 'Acessórios: ' || acessorios END), '');
--> statement-breakpoint
ALTER TABLE "ordens_servico" DROP COLUMN "marca_modelo";--> statement-breakpoint
ALTER TABLE "ordens_servico" DROP COLUMN "numero_serie";--> statement-breakpoint
ALTER TABLE "ordens_servico" DROP COLUMN "acessorios";