-- Papel usado pela aplicação. NÃO é superusuário nem dono das tabelas,
-- então o Row-Level Security vale para ele.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
    CREATE ROLE erp_app LOGIN PASSWORD 'erp_app';
  END IF;
END $$;
