-- Marketplace de Lojas — refinamentos do Modo Vitrine (30/11/2026, pedido do
-- dono). SÓ colunas e tabelas novas do Marketplace: nenhuma tabela da rede
-- própria (planos, assinaturas, pontos, dispositivos, playlist) muda.
--
-- 1) Disponibilidade do espaço — o selo da vitrine. Independente da coluna
--    `status` (publicação): o espaço publicado e "temporariamente
--    indisponível" continua na vitrine com o selo, em vez de sumir.
-- 2) Benefícios — lista curta de itens que a loja oferece no espaço.
-- 3) Formatos/pacotes de exibição por espaço (duração, frequência, preço).
-- 4) Avaliações moderadas pelo Admin, com a média em cache no espaço.
-- 5) Candidatura de loja pela própria conta: a loja nasce em `rascunho`,
--    marcada como candidatura, e o Admin aprova (ou recusa) num só passo.

-- ---------------------------------------------------------------------------
-- 1) e 2) Disponibilidade e benefícios.
ALTER TABLE lojas_espacos ADD COLUMN disponibilidade text NOT NULL DEFAULT 'disponivel'
  CHECK (disponibilidade IN ('disponivel', 'parcialmente_lotado', 'temporariamente_indisponivel', 'indisponivel'));
-- Até 12 itens; cada item é conferido (2 a 120 caracteres) no repositório.
ALTER TABLE lojas_espacos ADD COLUMN beneficios text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(beneficios) <= 12);

-- 4) Cache da média: só avaliações APROVADAS contam. Sem nenhuma, a média
--    fica nula e a vitrine mostra "5,0 · Novo" (nota inicial, decisão do
--    dono de 30/11/2026).
ALTER TABLE lojas_espacos ADD COLUMN nota_media numeric(2, 1) CHECK (nota_media BETWEEN 1 AND 5);
ALTER TABLE lojas_espacos ADD COLUMN avaliacoes_total int NOT NULL DEFAULT 0 CHECK (avaliacoes_total >= 0);
ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_nota_coerente
  CHECK ((avaliacoes_total = 0) = (nota_media IS NULL));

-- ---------------------------------------------------------------------------
-- 3) Formatos/pacotes de exibição. `frequencia_exibicoes` é por HORA (a
--    unidade da Mostraí para inserção em tela); `periodo` é o período do
--    preço. Sob consulta = sem preço e sem período.
CREATE TABLE lojas_espacos_formatos (
  id serial PRIMARY KEY,
  espaco_id int NOT NULL REFERENCES lojas_espacos(id),
  nome text NOT NULL CHECK (char_length(nome) BETWEEN 2 AND 80),
  duracao_segundos int CHECK (duracao_segundos BETWEEN 1 AND 3600),
  frequencia_exibicoes int CHECK (frequencia_exibicoes BETWEEN 1 AND 10000),
  periodo text CHECK (periodo IN ('dia', 'semana', 'mes')),
  preco numeric(10, 2) CHECK (preco >= 0),
  sob_consulta boolean NOT NULL DEFAULT false,
  ordem int NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (sob_consulta = (preco IS NULL)),
  CHECK ((preco IS NULL) = (periodo IS NULL))
);
CREATE INDEX ix_lojas_espacos_formatos_espaco ON lojas_espacos_formatos (espaco_id, ordem, id);

-- O pedido de orçamento lembra o formato escolhido. O nome vai copiado: o
-- formato pode mudar ou sair depois, o pedido continua dizendo o que foi pedido.
ALTER TABLE lojas_contatos ADD COLUMN formato_id int REFERENCES lojas_espacos_formatos(id) ON DELETE SET NULL;
ALTER TABLE lojas_contatos ADD COLUMN formato_nome text CHECK (char_length(formato_nome) <= 80);

-- ---------------------------------------------------------------------------
-- 4) Avaliações. Qualquer visitante avalia (com limitador por IP); só entra na
--    média e na página depois de o Admin aprovar. `autor` é o nome que a
--    pessoa quer mostrar — nenhum e-mail ou documento.
CREATE TABLE lojas_espacos_avaliacoes (
  id serial PRIMARY KEY,
  espaco_id int NOT NULL REFERENCES lojas_espacos(id),
  nota smallint NOT NULL CHECK (nota BETWEEN 1 AND 5),
  comentario text CHECK (char_length(comentario) <= 1000),
  autor text NOT NULL CHECK (char_length(autor) BETWEEN 2 AND 80),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada')),
  moderada_em timestamptz,
  moderada_por text CHECK (char_length(moderada_por) <= 200),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'pendente') = (moderada_em IS NULL))
);
CREATE INDEX ix_lojas_espacos_avaliacoes_espaco ON lojas_espacos_avaliacoes (espaco_id, status, criado_em DESC);
CREATE INDEX ix_lojas_espacos_avaliacoes_pendentes ON lojas_espacos_avaliacoes (criado_em) WHERE status = 'pendente';

-- ---------------------------------------------------------------------------
-- 5) Candidatura. `candidatura_em`: a loja veio do formulário da própria conta
--    (e não do Admin) — enquanto estiver em `rascunho`, está na fila do Admin.
--    `recusada_em`: o Admin recusou (a loja vai a `encerrada`); depois de 6
--    meses o cadastro é anonimizado (src/lojas/repository.js, retenção).
ALTER TABLE lojas ADD COLUMN candidatura_em timestamptz;
ALTER TABLE lojas ADD COLUMN recusada_em timestamptz;
ALTER TABLE lojas ADD CONSTRAINT lojas_recusa_coerente
  CHECK (recusada_em IS NULL OR (candidatura_em IS NOT NULL AND status = 'encerrada'));
CREATE INDEX ix_lojas_candidaturas ON lojas (candidatura_em) WHERE status = 'rascunho' AND candidatura_em IS NOT NULL;

-- Toda tabela do `public` nasce com RLS e sem política (migration 031 —
-- fecha a API REST do Supabase; tests/rls.test.js).
ALTER TABLE lojas_espacos_formatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos_avaliacoes ENABLE ROW LEVEL SECURITY;
