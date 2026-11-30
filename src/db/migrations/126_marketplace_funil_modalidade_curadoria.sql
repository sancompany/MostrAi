-- Marketplace de Lojas — o funil completo (30/11/2026, pedido do dono):
--   criar conta → candidatura com modalidade → aprovação no Admin →
--   pagamento (mensal/anual) → configuração da loja → aprovação de CADA
--   espaço → vitrine.
-- SÓ colunas e regras das tabelas do Marketplace (lojas, lojas_espacos):
-- nenhuma tabela da rede própria (planos, assinaturas, pontos, dispositivos,
-- playlist) muda. Os CHECKs de status são trocados por versões que só
-- ACRESCENTAM valores — nenhum dado existente fica inválido.

-- ---------------------------------------------------------------------------
-- 1) Modalidade comercial da loja (estrutura pronta para o San Checkout V2).
--    taxa   — sem mensalidade: a Mostraí fica com `taxa_percentual` de cada
--             venda feita pela plataforma (quando a venda existir — V2) e a
--             tarifa do meio de pagamento de cada pedido é da loja.
--    mensal / anual — contrato por prazo (assinaturas_loja); o percentual
--             para vendas futuras é o do plano, copiado na assinatura
--             (assinaturas_loja.taxa_percentual).
--    `modalidade_solicitada`: o que a empresa pediu na candidatura;
--    `modalidade`: o que o Admin aprovou (nula até a aprovação).
ALTER TABLE lojas ADD COLUMN modalidade_solicitada text
  CHECK (modalidade_solicitada IN ('taxa', 'mensal', 'anual'));
ALTER TABLE lojas ADD COLUMN modalidade text CHECK (modalidade IN ('taxa', 'mensal', 'anual'));
ALTER TABLE lojas ADD COLUMN taxa_percentual numeric(5, 2) CHECK (taxa_percentual BETWEEN 0 AND 30);
-- Percentual na loja só na modalidade por taxa (no contrato, ele mora na assinatura).
ALTER TABLE lojas ADD CONSTRAINT lojas_taxa_da_modalidade
  CHECK ((modalidade IS NOT DISTINCT FROM 'taxa') = (taxa_percentual IS NOT NULL));
-- A tarifa do meio de pagamento é sempre da loja (decisão do dono,
-- 30/11/2026): sem isenção. A coluna existe para a V2 do San Checkout ler a
-- regra daqui; isentar alguém exige decisão nova (e uma migration nova).
ALTER TABLE lojas ADD COLUMN isencao_tarifa_gateway boolean NOT NULL DEFAULT false
  CHECK (NOT isencao_tarifa_gateway);

-- Lojas que já existem com contrato: a modalidade é a do contrato mais recente.
UPDATE lojas l SET modalidade = (
    SELECT s.modalidade FROM assinaturas_loja s WHERE s.loja_id = l.id ORDER BY s.id DESC LIMIT 1)
  WHERE EXISTS (SELECT 1 FROM assinaturas_loja s WHERE s.loja_id = l.id);

-- ---------------------------------------------------------------------------
-- 2) Gate de pagamento: loja aprovada em mensal/anual espera o primeiro
--    pagamento registrado pelo Admin fora da vitrine (e com a configuração
--    fechada). O pagamento a leva a `ativa`.
ALTER TABLE lojas DROP CONSTRAINT lojas_status_check;
ALTER TABLE lojas ADD CONSTRAINT lojas_status_check
  CHECK (status IN ('rascunho', 'aguardando_pagamento', 'ativa', 'suspensa', 'encerrada'));
ALTER TABLE lojas ADD CONSTRAINT lojas_aguardando_pagamento_com_contrato
  CHECK (status <> 'aguardando_pagamento' OR modalidade IN ('mensal', 'anual'));

-- ---------------------------------------------------------------------------
-- 3) Curadoria individual dos espaços: a dona ENVIA, o Admin aprova (vai a
--    `publicado`) ou pede ajuste com motivo. Mudança crítica num espaço
--    aprovado (nome, tipo, endereço, foto, preço, formatos) derruba a
--    aprovação e, se estava na vitrine, ele volta para a fila.
ALTER TABLE lojas_espacos DROP CONSTRAINT lojas_espacos_status_check;
ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_status_check
  CHECK (status IN ('rascunho', 'pendente_aprovacao', 'ajuste_solicitado', 'publicado', 'pausado', 'arquivado'));
ALTER TABLE lojas_espacos ADD COLUMN enviado_em timestamptz;
ALTER TABLE lojas_espacos ADD COLUMN aprovado_em timestamptz;
ALTER TABLE lojas_espacos ADD COLUMN aprovado_por text CHECK (char_length(aprovado_por) <= 200);
-- A última aprovação fica mesmo quando uma mudança a derruba: o Admin vê que
-- é um reenvio de espaço que já esteve na vitrine.
ALTER TABLE lojas_espacos ADD COLUMN ultima_aprovacao_em timestamptz;
ALTER TABLE lojas_espacos ADD COLUMN revisao_motivo text CHECK (char_length(revisao_motivo) <= 500);
ALTER TABLE lojas_espacos ADD COLUMN revisado_em timestamptz;

-- O que já estava publicado antes desta migration conta como aprovado.
UPDATE lojas_espacos SET aprovado_em = atualizado_em, ultima_aprovacao_em = atualizado_em,
                         aprovado_por = 'migration 126'
  WHERE status = 'publicado';

-- Nada chega à vitrine sem aprovação — nem por SQL direto.
ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_publicado_aprovado
  CHECK (status <> 'publicado' OR aprovado_em IS NOT NULL);
ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_ajuste_com_motivo
  CHECK (status <> 'ajuste_solicitado' OR revisao_motivo IS NOT NULL);
ALTER TABLE lojas_espacos ADD CONSTRAINT lojas_espacos_pendente_enviado
  CHECK (status <> 'pendente_aprovacao' OR enviado_em IS NOT NULL);
CREATE INDEX ix_lojas_espacos_pendentes ON lojas_espacos (enviado_em) WHERE status = 'pendente_aprovacao';
