CREATE TYPE "public"."perfil_usuario" AS ENUM('ADMIN', 'FINANCEIRO', 'OPERACIONAL', 'LEITURA');--> statement-breakpoint
CREATE TYPE "public"."situacao_pessoa" AS ENUM('ATIVO', 'INATIVO', 'INADIMPLENTE');--> statement-breakpoint
CREATE TYPE "public"."tipo_item" AS ENUM('PRODUTO', 'SERVICO');--> statement-breakpoint
CREATE TYPE "public"."tipo_pessoa" AS ENUM('PF', 'PJ');--> statement-breakpoint
CREATE TABLE "auditoria" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"empresa_id" uuid NOT NULL,
	"usuario_id" uuid,
	"acao" varchar(30) NOT NULL,
	"entidade" varchar(50) NOT NULL,
	"entidade_id" varchar(64),
	"antes" jsonb,
	"depois" jsonb,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "empresas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"razao_social" varchar(200) NOT NULL,
	"nome_fantasia" varchar(200),
	"cnpj" varchar(14) NOT NULL,
	"email" varchar(200),
	"telefone" varchar(20),
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "empresas_cnpj_unique" UNIQUE("cnpj")
);
--> statement-breakpoint
CREATE TABLE "itens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"codigo" varchar(40) NOT NULL,
	"descricao" varchar(200) NOT NULL,
	"tipo" "tipo_item" NOT NULL,
	"unidade" varchar(10) DEFAULT 'UN' NOT NULL,
	"preco" numeric(14, 2) DEFAULT '0' NOT NULL,
	"ncm" varchar(8),
	"codigo_servico" varchar(10),
	"observacoes" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pessoas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"tipo_pessoa" "tipo_pessoa" NOT NULL,
	"documento" varchar(14) NOT NULL,
	"nome" varchar(200) NOT NULL,
	"nome_fantasia" varchar(200),
	"eh_cliente" boolean DEFAULT true NOT NULL,
	"eh_fornecedor" boolean DEFAULT false NOT NULL,
	"email" varchar(200),
	"email_cobranca" varchar(200),
	"telefone" varchar(20),
	"whatsapp" varchar(20),
	"whatsapp_optin_em" timestamp with time zone,
	"whatsapp_optin_origem" varchar(100),
	"inscricao_estadual" varchar(20),
	"inscricao_municipal" varchar(20),
	"cep" varchar(8),
	"logradouro" varchar(200),
	"numero" varchar(20),
	"complemento" varchar(100),
	"bairro" varchar(100),
	"cidade" varchar(100),
	"uf" varchar(2),
	"codigo_ibge" varchar(7),
	"situacao" "situacao_pessoa" DEFAULT 'ATIVO' NOT NULL,
	"observacoes" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" varchar(150) NOT NULL,
	"email" varchar(200) NOT NULL,
	"senha_hash" text NOT NULL,
	"perfil" "perfil_usuario" DEFAULT 'OPERACIONAL' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"ultimo_login_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itens" ADD CONSTRAINT "itens_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pessoas" ADD CONSTRAINT "pessoas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auditoria_empresa_data_idx" ON "auditoria" USING btree ("empresa_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "itens_empresa_codigo_uq" ON "itens" USING btree ("empresa_id","codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "pessoas_empresa_documento_uq" ON "pessoas" USING btree ("empresa_id","documento");--> statement-breakpoint
CREATE INDEX "pessoas_empresa_nome_idx" ON "pessoas" USING btree ("empresa_id","nome");--> statement-breakpoint
CREATE UNIQUE INDEX "usuarios_email_uq" ON "usuarios" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "usuarios_empresa_idx" ON "usuarios" USING btree ("empresa_id");