-- Marketplace de Lojas — consolidação (pedido do dono de 03/12/2026): modelo
-- comercial único (3 planos mensais no cartão pelo San Checkout, com 3 dias
-- grátis SEM cartão depois da aprovação do Admin), campos novos do ponto
-- (duração, horários, WhatsApp, fotos extras) e as métricas do plano Pro.
--
-- Só tabelas do Marketplace; nada da Mostraí Core muda. Aditiva: colunas
-- novas anuláveis (ou com padrão), duas tabelas novas com RLS, e os 3 planos
-- oficiais ganham os 3 dias de teste. "Por taxa" e "Anual+" continuam
-- válidos no banco (lojas antigas seguem como estão) — quem fecha a porta
-- deles no fluxo novo é o código (src/lojas/repository.js).

-- 1. Teste grátis por plano. 0 = sem teste (o contrato antigo: aprovação →
--    aguardando o primeiro pagamento). Os 3 oficiais: 3 dias.
ALTER TABLE planos_loja ADD COLUMN dias_teste int NOT NULL DEFAULT 0 CHECK (dias_teste BETWEEN 0 AND 30);
UPDATE planos_loja SET dias_teste = 3 WHERE id IN ('start', 'essencial', 'pro');

-- 2. Assinatura no cartão (San Checkout, modelo pull).
--    teste_ate             último dia do teste grátis (NULL = sem teste).
--    checkout_id           o id que vai no link do Checkout e volta como
--                          `planoId` no GET /plano e no webhook. Imprevisível
--                          (UUID) e com prefixo próprio, para nunca colidir
--                          com o id de uma assinatura da Mostraí Core.
--    checkout_documento    o documento (só dígitos) que o pagador confirmou na
--                          tela do Checkout — a chave do Checkout é o par
--                          planoId + documento (API.md 4.3.4).
--    checkout_assinatura   o id da assinatura na Asaas (só para conferência).
--    renovacao_cancelada_em a dona (ou o Admin) cancelou a recorrência: a loja
--                          fica na vitrine até o fim do mês pago, e acabou.
--    cobranca_falhou_em    última recusa do cartão (sai quando um ciclo entra).
ALTER TABLE assinaturas_loja ADD COLUMN teste_ate date;
ALTER TABLE assinaturas_loja ADD COLUMN checkout_id text UNIQUE
  CHECK (checkout_id ~ '^loja-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
ALTER TABLE assinaturas_loja ADD COLUMN checkout_documento text CHECK (checkout_documento ~ '^[0-9]{11}$|^[0-9]{14}$');
ALTER TABLE assinaturas_loja ADD COLUMN checkout_assinatura text CHECK (char_length(checkout_assinatura) <= 120);
ALTER TABLE assinaturas_loja ADD COLUMN renovacao_cancelada_em timestamptz;
ALTER TABLE assinaturas_loja ADD COLUMN cobranca_falhou_em timestamptz;
ALTER TABLE assinaturas_loja ADD CONSTRAINT assinaturas_loja_teste_no_contrato
  CHECK (teste_ate IS NULL OR teste_ate >= inicio);

-- Pagamento que veio do Checkout: o `chargeId` da Asaas é a chave natural —
-- o mesmo ciclo nunca é creditado duas vezes (API.md 4.3.4: "credite o ciclo
-- uma vez por chargeId"). Pagamento registrado à mão pelo Admin: sem chargeId.
ALTER TABLE assinaturas_loja_pagamentos ADD COLUMN charge_id text UNIQUE CHECK (char_length(charge_id) <= 120);
ALTER TABLE assinaturas_loja_pagamentos ADD COLUMN origem text NOT NULL DEFAULT 'admin'
  CHECK (origem IN ('admin', 'checkout'));
ALTER TABLE assinaturas_loja_pagamentos ADD CONSTRAINT assinaturas_loja_pagamentos_checkout_com_charge
  CHECK (origem <> 'checkout' OR charge_id IS NOT NULL);

-- Os avisos do Checkout que não creditam ciclo (falhou, cancelada, estorno,
-- contestação): um registro por fato, para a reentrega não repetir o efeito.
-- Sem dado pessoal (nem documento nem e-mail): só ids e o evento.
CREATE TABLE lojas_checkout_eventos (
  chave text PRIMARY KEY CHECK (char_length(chave) <= 300),
  assinatura_id int REFERENCES assinaturas_loja(id),
  evento text NOT NULL CHECK (char_length(evento) <= 60),
  charge_id text CHECK (char_length(charge_id) <= 120),
  recebido_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_lojas_checkout_eventos_assinatura ON lojas_checkout_eventos (assinatura_id);

-- 3. O plano que a dona escolheu na candidatura (o Admin aprova nele, ou
--    troca). Só referência: a aprovação copia as condições para o contrato.
ALTER TABLE lojas ADD COLUMN plano_solicitado text REFERENCES planos_loja(id);

-- 4. O ponto (espaço) ganha o que o anunciante pergunta primeiro: quanto tempo
--    o anúncio fica na tela, em que horário a tela liga, o WhatsApp de quem
--    atende aquele ponto (vazio = o da loja) e até 4 fotos além da principal.
--    Preço médio = o `preco` + `periodo_preco` que já existiam (vazio = "Sob
--    consulta").
ALTER TABLE lojas_espacos ADD COLUMN duracao_anuncio text CHECK (char_length(duracao_anuncio) <= 80);
ALTER TABLE lojas_espacos ADD COLUMN horario_exibicao text CHECK (char_length(horario_exibicao) <= 120);
ALTER TABLE lojas_espacos ADD COLUMN whatsapp text CHECK (whatsapp ~ '^[0-9]{10,11}$');
ALTER TABLE lojas_espacos ADD COLUMN fotos_urls jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(fotos_urls) = 'array' AND jsonb_array_length(fotos_urls) <= 4);

-- 5. Métricas do plano Pro: visualizações da página da loja e do ponto, e
--    cliques no WhatsApp, somados por dia. Sem IP, sem cookie, sem pessoa —
--    só contadores. `espaco_id` NULL = a página da loja.
CREATE TABLE lojas_metricas_dia (
  id bigserial PRIMARY KEY,
  loja_id int NOT NULL REFERENCES lojas(id),
  espaco_id int REFERENCES lojas_espacos(id),
  dia date NOT NULL,
  visualizacoes int NOT NULL DEFAULT 0 CHECK (visualizacoes >= 0),
  cliques_whatsapp int NOT NULL DEFAULT 0 CHECK (cliques_whatsapp >= 0)
);
CREATE UNIQUE INDEX ux_lojas_metricas_dia ON lojas_metricas_dia (loja_id, dia, (COALESCE(espaco_id, 0)));

-- 6. RLS em toda tabela do Marketplace (as duas novas e as anteriores,
--    reafirmado para a migration não depender das outras).
ALTER TABLE lojas_checkout_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_metricas_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE planos_loja ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinaturas_loja ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinaturas_loja_pagamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos_formatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos_avaliacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_eventos ENABLE ROW LEVEL SECURITY;
