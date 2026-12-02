-- Marketplace de Lojas — pacote da auditoria (pedido do dono de 01/12/2026).
-- Só tabelas do Marketplace (lojas). Nada da rede própria (Mostraí Core) muda.
-- Aditiva: colunas novas anuláveis e um CHECK de documento mais largo (aceita
-- tudo o que o anterior aceitava). Nenhum dado existente é alterado.

-- 1. LGPD na exclusão da conta (decisão fechada do dono, 01/12/2026). A loja
--    da conta excluída é anonimizada NA HORA (perfil, contato, logo, espaços e
--    fotos); o que sustenta obrigação fiscal — razão social/nome civil e
--    CPF/CNPJ, com os contratos e pagamentos que apontam para a loja — fica 5
--    anos, sem nada público, e então é expurgado pela rotina de retenção.
ALTER TABLE lojas ADD COLUMN anonimizada_em timestamptz;
ALTER TABLE lojas ADD COLUMN fiscal_ate date;
ALTER TABLE lojas ADD COLUMN fiscal_expurgado_em timestamptz;
ALTER TABLE lojas ADD CONSTRAINT lojas_fiscal_so_anonimizada
  CHECK (fiscal_ate IS NULL OR anonimizada_em IS NOT NULL);
CREATE INDEX ix_lojas_fiscal_ate ON lojas (fiscal_ate)
  WHERE fiscal_ate IS NOT NULL AND fiscal_expurgado_em IS NULL;

-- 2. Curadoria do perfil público. Loja já aprovada que muda nome fantasia,
--    logo ou telefone/e-mail público: a mudança espera a revisão do Admin
--    (`alteracao_pendente`, só os campos mudados); a vitrine segue com o que
--    foi aprovado. Recusa guarda o motivo, que a dona vê no painel.
ALTER TABLE lojas ADD COLUMN alteracao_pendente jsonb;
ALTER TABLE lojas ADD COLUMN alteracao_enviada_em timestamptz;
ALTER TABLE lojas ADD COLUMN alteracao_revisada_em timestamptz;
ALTER TABLE lojas ADD COLUMN alteracao_motivo text CHECK (char_length(alteracao_motivo) <= 500);
ALTER TABLE lojas ADD CONSTRAINT lojas_alteracao_coerente
  CHECK ((alteracao_pendente IS NULL) = (alteracao_enviada_em IS NULL));
CREATE INDEX ix_lojas_alteracao_pendente ON lojas (alteracao_enviada_em) WHERE alteracao_pendente IS NOT NULL;

-- 3. CPF/CNPJ com dígito verificador (src/br/documento.js). O CNPJ é
--    alfanumérico desde julho de 2026 (IN RFB 2.229/2024): 12 posições de
--    letra ou dígito e 2 verificadores numéricos. O CHECK anterior só aceitava
--    dígitos; este aceita os mesmos valores e o CNPJ novo.
ALTER TABLE lojas DROP CONSTRAINT lojas_documento_check;
ALTER TABLE lojas ADD CONSTRAINT lojas_documento_check
  CHECK (documento ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$');
