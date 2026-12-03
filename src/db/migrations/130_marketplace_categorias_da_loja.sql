-- Marketplace de Lojas — categorias criadas pela própria loja (pedido do dono
-- de 03/12/2026). Em vez de uma lista fixa, cada loja organiza os pontos dela
-- do jeito do negócio dela ("Painel de LED", "Outdoor beira de pista",
-- "Outdoor de lona", "Totem indoor"...). O `tipo` do espaço (migration 123)
-- continua existindo e continua sendo do sistema — é o filtro comum da
-- vitrine; a categoria é da loja.
--
-- Só tabelas do Marketplace; nada da Mostraí Core muda. Aditiva e idempotente
-- (IF NOT EXISTS em tudo): uma tabela nova com RLS e uma coluna anulável.

CREATE TABLE IF NOT EXISTS lojas_categorias (
  id serial PRIMARY KEY,
  loja_id int NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  -- 2 a 60 caracteres, sem espaço nas pontas nem espaço duplicado, sem
  -- sinal de HTML e sem caractere de controle. Quem normaliza é o código
  -- (src/lojas/repository.js, lerNomeDaCategoria); o banco só recusa o que
  -- escapar dele.
  nome text NOT NULL CHECK (
    char_length(nome) BETWEEN 2 AND 60
    AND nome = btrim(nome)
    AND nome !~ '\s\s'
    AND nome !~ '[<>]'
    AND nome !~ '[[:cntrl:]]'
  ),
  -- Derivado do nome; é o que a página da loja usa no filtro por categoria.
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  ordem int NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 10000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (loja_id, slug),
  -- Alvo da chave composta abaixo: o espaço só aponta para categoria da
  -- MESMA loja, conferido pelo banco, não só pelo código.
  UNIQUE (id, loja_id)
);
CREATE INDEX IF NOT EXISTS ix_lojas_categorias_loja ON lojas_categorias (loja_id, ordem, id);

-- O espaço (ponto) ganha a categoria, opcional. Excluir a categoria NÃO
-- apaga espaço nenhum: só zera `categoria_id` ("Sem categoria"). A chave é
-- composta (categoria_id, loja_id) para o banco recusar categoria de outra
-- loja, e o SET NULL só zera `categoria_id` — `loja_id` fica (Postgres 15+).
ALTER TABLE lojas_espacos ADD COLUMN IF NOT EXISTS categoria_id int;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lojas_espacos_categoria_da_mesma_loja') THEN
    ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_categoria_da_mesma_loja
      FOREIGN KEY (categoria_id, loja_id) REFERENCES lojas_categorias (id, loja_id)
      ON DELETE SET NULL (categoria_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ix_lojas_espacos_categoria ON lojas_espacos (categoria_id) WHERE categoria_id IS NOT NULL;

-- Toda tabela do `public` nasce com RLS e sem política (migration 031 —
-- fecha a API REST do Supabase para a chave pública; tests/rls.test.js).
-- Quem lê e escreve é o servidor (src/lojas/routes.js): a vitrine só mostra
-- categoria de loja visível, e só a dona (ou o Admin) altera.
ALTER TABLE lojas_categorias ENABLE ROW LEVEL SECURITY;
