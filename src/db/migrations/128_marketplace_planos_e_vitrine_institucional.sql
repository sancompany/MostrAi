-- Marketplace de Lojas — Etapa 1 de refinamento (pedido do dono de 03/12/2026):
-- os 3 planos de assinatura (Start R$ 29 / Essencial R$ 69 / Pro R$ 99) e a
-- vitrine institucional da loja (as 5 abas do painel). Só tabelas do
-- Marketplace; nada da Mostraí Core muda. Aditiva: colunas novas anuláveis
-- (ou com padrão) e três linhas de plano inseridas só se não existirem.

-- 1. Planos: limite de espaços ativos e nível de destaque na vitrine.
--    `limite_espacos` NULL = ilimitado. `nivel_destaque`: 1 Start,
--    2 Essencial, 3 Pro — a vitrine ordena por ele antes do critério escolhido.
ALTER TABLE planos_loja ADD COLUMN limite_espacos int CHECK (limite_espacos >= 1);
ALTER TABLE planos_loja ADD COLUMN nivel_destaque int NOT NULL DEFAULT 1 CHECK (nivel_destaque BETWEEN 1 AND 3);

-- O contrato copia o plano (mudar o plano não muda contrato assinado — a
-- mesma regra do valor e da taxa, migration 123).
ALTER TABLE assinaturas_loja ADD COLUMN limite_espacos int CHECK (limite_espacos >= 1);
ALTER TABLE assinaturas_loja ADD COLUMN nivel_destaque int NOT NULL DEFAULT 1 CHECK (nivel_destaque BETWEEN 1 AND 3);

-- Os 3 planos oficiais, mensais (30 dias = 1 mês de contrato), sem taxa sobre
-- vendas e com 5 dias de tolerância (o padrão dos planos de loja). Idempotente:
-- se o Admin já tiver criado um plano com o mesmo id, ele fica como está.
INSERT INTO planos_loja (id, nome, modalidade, prazo_meses, valor_mensal, taxa_percentual, dias_tolerancia, ativo,
                         limite_espacos, nivel_destaque)
VALUES ('start', 'Start', 'mensal', 1, 29.00, 0, 5, true, 3, 1),
       ('essencial', 'Essencial', 'mensal', 1, 69.00, 0, 5, true, 10, 2),
       ('pro', 'Pro', 'mensal', 1, 99.00, 0, 5, true, NULL, 3)
ON CONFLICT (id) DO NOTHING;

-- 2. Vitrine institucional da loja (abas 01 a 04 do painel).
ALTER TABLE lojas ADD COLUMN banner_url text CHECK (char_length(banner_url) <= 500);
ALTER TABLE lojas ADD COLUMN categoria text CHECK (char_length(categoria) <= 60);
ALTER TABLE lojas ADD COLUMN subcategoria text CHECK (char_length(subcategoria) <= 60);
ALTER TABLE lojas ADD COLUMN whatsapp text CHECK (whatsapp ~ '^[0-9]{10,11}$');
ALTER TABLE lojas ADD COLUMN horario_funcionamento text CHECK (char_length(horario_funcionamento) <= 300);
ALTER TABLE lojas ADD COLUMN horarios_especiais text CHECK (char_length(horarios_especiais) <= 500);
ALTER TABLE lojas ADD COLUMN instagram_url text CHECK (char_length(instagram_url) <= 300);
ALTER TABLE lojas ADD COLUMN facebook_url text CHECK (char_length(facebook_url) <= 300);
ALTER TABLE lojas ADD COLUMN tiktok_url text CHECK (char_length(tiktok_url) <= 300);
ALTER TABLE lojas ADD COLUMN site_url text CHECK (char_length(site_url) <= 300);
ALTER TABLE lojas ADD COLUMN cor_secundaria text CHECK (cor_secundaria ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE lojas ADD COLUMN seo_titulo text CHECK (char_length(seo_titulo) <= 70);
ALTER TABLE lojas ADD COLUMN seo_descricao text CHECK (char_length(seo_descricao) <= 160);
ALTER TABLE lojas ADD COLUMN galeria_urls jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(galeria_urls) = 'array' AND jsonb_array_length(galeria_urls) <= 8);
-- Endereço da loja e o ponto no mapa (aba 02), como no espaço.
ALTER TABLE lojas ADD COLUMN endereco text CHECK (char_length(endereco) <= 200);
ALTER TABLE lojas ADD COLUMN latitude numeric(9, 6) CHECK (latitude BETWEEN -90 AND 90);
ALTER TABLE lojas ADD COLUMN longitude numeric(9, 6) CHECK (longitude BETWEEN -180 AND 180);
ALTER TABLE lojas ADD CONSTRAINT lojas_coordenadas_juntas CHECK ((latitude IS NULL) = (longitude IS NULL));

-- 3. RLS continua ligado em toda tabela do Marketplace (nenhuma tabela nova;
--    reafirmado aqui para a migration não depender de a anterior ter feito).
ALTER TABLE planos_loja ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinaturas_loja ENABLE ROW LEVEL SECURITY;
ALTER TABLE assinaturas_loja_pagamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos_formatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_espacos_avaliacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE lojas_eventos ENABLE ROW LEVEL SECURITY;
