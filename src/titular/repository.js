const pool = require('../db/pool');
const { removerAvatar } = require('../lib/avatar');

// Tudo que a conta gerou, numa leitura só. É a base do direito de acesso e de
// portabilidade (LGPD art. 18, II e V): o titular tem que conseguir ver e levar
// embora o que é dele, sem depender de alguém do outro lado montar isso à mão.
//
// O que NÃO sai daqui: `senha_hash` (não é dado do titular, é credencial —
// exportar hash só ajuda quem roubar o arquivo), a chave e o PIN das telas
// (credencial de aparelho, mesma razão), e id interno de terceiro. O resto sai
// inteiro, inclusive o que ele não digitou — exibições, cobranças, comissões.
async function exportarConta(anuncianteId) {
  const q = (sql, p = [anuncianteId]) => pool.query(sql, p).then((r) => r.rows);

  const [conta] = await q(`
    SELECT id, nome_empresa, cpf_cnpj, endereco, logradouro, numero, complemento, bairro, cidade, uf, cep,
           contato_email, contato_telefone, status, plano_id,
           data_inicio_cobertura, data_expiracao, indicado_por_cupom,
           responsavel_nome, responsavel_cpf, responsavel_email, responsavel_telefone,
           aceitou_termos_em, created_at, foto_url, categoria_id, categoria_livre,
           excluido_em, papeis, plano_cortesia, cortesia_motivo, comodato_plano_id,
           comunicacoes_revogado_em, dados_opcionais_apagados_em
      FROM anunciantes WHERE id = $1`);
  if (!conta) return null;

  const [
    pontos,
    criativos,
    assinaturas,
    cobrancas,
    estornos,
    comissoesGanhas,
    comissoesGeradas,
    exibicoes,
    pagamentosPonto,
    vendedor,
    candidaturas,
    eventosDaConta,
    telas,
    creditos,
    beneficios,
    notificacoes,
    arrependimentos,
    pontosEscolhidos,
    bancoHoras,
    ciclosContratados,
    pedidosAvulsos,
    hospedagens,
    interessesHospedagem,
    saldoHospedagem,
    negociosDaConta,
    lojaDaConta,
    assinaturasDaLoja,
    espacosDaLoja,
    formatosDosEspacos,
  ] = await Promise.all([
    q('SELECT * FROM pontos WHERE anunciante_id = $1 ORDER BY id'),
    q(`SELECT id, arquivo_original_url, arquivo_normalizado_url, thumbnail_url,
              editado_pelo_operador, status, duracao_segundos, created_at, negocio_id
         FROM criativos WHERE anunciante_id = $1 ORDER BY id`),
    q('SELECT * FROM assinaturas WHERE anunciante_id = $1 ORDER BY created_at'),
    q(`SELECT id, plano_id, plano_anterior_id, valor, criado_em, nota_fiscal_status, nota_fiscal_url,
              charge_id, pago_em, pago_em_fonte, status_financeiro, valor_estornado
         FROM cobrancas_confirmadas WHERE anunciante_id = $1 ORDER BY criado_em`),
    // Estornos da conta (migration 120), com a trilha de cada um — menos quem
    // operou: o usuário e o e-mail do Admin são dado de quem trabalha, não do
    // titular.
    q(`SELECT id, cobranca_id, tipo, categoria, valor, motivo, status, solicitado_em, valor_confirmado,
              psp_charge_id, confirmado_em, cancelado_em, cancelado_motivo, arrependimento_id
         FROM estornos WHERE anunciante_id = $1 ORDER BY id`),
    // Duas pontas da mesma tabela: o que esta conta GANHOU indicando alguém,
    // e o que a compra dela GEROU de comissão pra quem a indicou. As duas são
    // dado pessoal dela, por motivos diferentes.
    q(`SELECT id, anunciante_id AS indicou, valor_confirmado, comissao_valor, criado_em, pago_em
         FROM comissoes WHERE vendedor_conta_id = $1 ORDER BY id`),
    q(`SELECT id, valor_confirmado, comissao_valor, criado_em
         FROM comissoes WHERE anunciante_id = $1 ORDER BY id`),
    // `ponto_id` saiu do contador na 036 (a tela já diz o ponto); vem da tela,
    // pra exportação manter o mesmo formato.
    q(`SELECT e.janela_hora, d.ponto_id, e.dispositivo_id, e.vezes_programadas, e.vezes_confirmadas
         FROM exibicoes_contador e
         JOIN dispositivos d ON d.id = e.dispositivo_id
        WHERE e.anunciante_id = $1 ORDER BY e.janela_hora`),
    q(`SELECT pp.* FROM pagamentos_ponto pp
         JOIN pontos p ON p.id = pp.ponto_id
        WHERE p.anunciante_id = $1 ORDER BY pp.competencia`),
    q('SELECT * FROM vendedores WHERE conta_id = $1'),
    q(`SELECT * FROM candidaturas
        WHERE conta_id = $1
           OR contato_email = (SELECT contato_email FROM anunciantes WHERE id = $1)`),
    // Eventos da métrica também são dado do titular: dizem o que a conta fez
    // e quando. Ficar de fora da exportação seria guardar registro de alguém
    // e não entregar quando ela pede.
    q(`SELECT nome, propriedades, criado_em FROM eventos
        WHERE anunciante_id = $1 ORDER BY criado_em`),
    q(`SELECT d.id, d.ponto_id, 'Tela ' || d.numero AS tela, d.status, d.ultima_vez_online,
              d.instalado_em, d.created_at
         FROM dispositivos d
         JOIN pontos p ON p.id = d.ponto_id
        WHERE p.anunciante_id = $1 ORDER BY d.id`),
    // Consolidação (24/09/2026): o que faltava na exportação — tudo que a
    // conta gerou depois do modelo de créditos, e o que ela pediu (LGPD art.
    // 18: o titular leva TUDO, não só o que existia quando a rota nasceu).
    q(`SELECT id, tipo, quantidade, ponto_id, competencia, observacao, criado_em
         FROM creditos_ledger WHERE anunciante_id = $1 ORDER BY criado_em`),
    // A coluna é `created_at` (migration 075); sai como `criado_em`, igual às
    // outras listas da exportação.
    q(`SELECT id, plano_id, origem, status, inicio, valido_ate, ativado_em, encerrado_em, encerrado_motivo, observacao,
              created_at AS criado_em
         FROM planos_administrativos WHERE anunciante_id = $1 ORDER BY created_at`),
    q(`SELECT id, tipo, titulo, descricao, lida_em, criado_em
         FROM notificacoes WHERE anunciante_id = $1 ORDER BY criado_em`),
    q(`SELECT id, assinatura_id, plano_id, valor_a_estornar, contratado_em, pedido_em, status, estornado_em
         FROM arrependimentos WHERE anunciante_id = $1 ORDER BY pedido_em`),
    q(`SELECT ap.ponto_id, p.nome AS ponto, ap.escolhido_em
         FROM anunciantes_pontos ap JOIN pontos p ON p.id = ap.ponto_id
        WHERE ap.anunciante_id = $1 ORDER BY ap.escolhido_em`),
    q('SELECT * FROM banco_horas WHERE anunciante_id = $1 ORDER BY 1'),
    q('SELECT * FROM ciclos_contratados WHERE anunciante_id = $1 ORDER BY 1'),
    q('SELECT * FROM pedidos_avulsos WHERE anunciante_id = $1 ORDER BY 1'),
    // Mostraí Móvel (migrations 113 e 115): a conta como anfitriã de uma
    // tela da rede, com o controle do termo físico (o aceite eletrônico
    // saiu na 115).
    q(`SELECT id, ponto_id, dispositivo_id, local, endereco, inicio, fim, percentual, estado, iniciada_em, encerrada_em,
              tempo_operacional_segundos, beneficio_segundos, termo_assinado, termo_assinado_em
         FROM pontos_moveis_hospedagens WHERE conta_id = $1 ORDER BY id`),
    q(`SELECT id, origem, empresa, responsavel, contato_telefone, contato_email, endereco, categoria_livre, disponibilidade,
              observacao, status, criado_em
         FROM hospedagem_interesses WHERE conta_id = $1 ORDER BY id`),
    q(`SELECT tipo, segundos, hospedagem_id, criado_em
         FROM saldo_hospedagem_lancamentos WHERE conta_id = $1 ORDER BY criado_em`),
    // Negócios ou marcas que a conta anuncia (migration 121) — sem quem
    // validou: o operador é dado de quem trabalha, não do titular.
    q(`SELECT n.id, n.nome, k.nome AS categoria, n.categoria_livre, n.principal, n.mesmo_grupo_declarado_em,
              n.validado_em, n.criado_em
         FROM negocios n LEFT JOIN categorias k ON k.id = n.categoria_id
        WHERE n.anunciante_id = $1 ORDER BY n.id`),
    // Marketplace de Lojas (migration 123): a loja da conta, o contrato com a
    // Mostraí (com os pagamentos) e o catálogo. Os contatos recebidos pela
    // vitrine são dado de quem escreveu, não da titular — ficam de fora.
    q('SELECT * FROM lojas WHERE conta_id = $1 ORDER BY id'),
    q(`SELECT s.*, COALESCE((SELECT json_agg(json_build_object('pago_ate', p.pago_ate, 'valor', p.valor, 'meio', p.meio,
                                                               'referencia', p.referencia, 'registrado_em', p.registrado_em)
                                            ORDER BY p.id)
                               FROM assinaturas_loja_pagamentos p WHERE p.assinatura_id = s.id), '[]') AS pagamentos
         FROM assinaturas_loja s JOIN lojas l ON l.id = s.loja_id WHERE l.conta_id = $1 ORDER BY s.id`),
    q(`SELECT e.* FROM lojas_espacos e JOIN lojas l ON l.id = e.loja_id WHERE l.conta_id = $1 ORDER BY e.id`),
    // Formatos/pacotes dos espaços (migration 125). As avaliações são de quem
    // avaliou, como os contatos — ficam de fora.
    q(`SELECT f.* FROM lojas_espacos_formatos f JOIN lojas_espacos e ON e.id = f.espaco_id JOIN lojas l ON l.id = e.loja_id
        WHERE l.conta_id = $1 ORDER BY f.id`),
  ]);

  return {
    gerado_em: new Date().toISOString(),
    aviso:
      'Exportação de dados pessoais da Mostraí, gerada pelo próprio titular. ' +
      'Não inclui senha nem chave de aparelho, que são credenciais, não dados.',
    conta,
    pontos,
    telas,
    criativos,
    assinaturas,
    cobrancas_confirmadas: cobrancas,
    estornos,
    comissoes_ganhas_como_vendedor: comissoesGanhas,
    comissoes_geradas_pelas_minhas_compras: comissoesGeradas,
    exibicoes_por_hora: exibicoes,
    pagamentos_recebidos_como_ponto: pagamentosPonto,
    cadastro_de_vendedor: vendedor,
    candidaturas_de_ponto: candidaturas,
    eventos_registrados: eventosDaConta,
    creditos: creditos,
    beneficios_por_creditos: beneficios,
    notificacoes,
    pedidos_de_arrependimento: arrependimentos,
    pontos_escolhidos_para_anunciar: pontosEscolhidos,
    banco_de_horas: bancoHoras,
    ciclos_contratados: ciclosContratados,
    pedidos_avulsos: pedidosAvulsos,
    hospedagens_como_anfitria: hospedagens,
    interesses_em_hospedar: interessesHospedagem,
    saldo_de_hospedagem: saldoHospedagem,
    negocios_anunciados: negociosDaConta,
    loja_no_marketplace: lojaDaConta,
    // Sem o login de quem operou no Admin (dado interno da Mostraí).
    assinaturas_da_loja: assinaturasDaLoja.map(({ criado_por: _c, ...a }) => a),
    espacos_da_loja: espacosDaLoja.map(({ aprovado_por: _a, ...e }) => e),
    formatos_dos_espacos: formatosDosEspacos,
  };
}

// Apaga o que é opcional e nulo pro serviço. Não toca em nada que a execução
// do contrato ou a obrigação fiscal exija — isso só sai com a conta. A foto
// sai do bucket junto (src/lib/avatar.js) — zerar só a URL deixava o arquivo
// público.
async function apagarDadosOpcionais(anuncianteId) {
  const { rows } = await pool.query(
    `
    UPDATE anunciantes
       SET responsavel_nome = NULL, responsavel_cpf = NULL,
           responsavel_email = NULL, responsavel_telefone = NULL,
           foto_url = NULL, dados_opcionais_apagados_em = now()
     WHERE id = $1 RETURNING dados_opcionais_apagados_em`,
    [anuncianteId],
  );
  await removerAvatar(anuncianteId);
  return rows[0];
}

// Conta excluída há mais de 60 dias (prazo prometido em POST
// /anunciantes/me/excluir pra recuperação pelo suporte) perde o dado
// pessoal que não sustenta obrigação nenhuma: contato, endereço,
// responsável, senha, consentimentos. Nome e documento FICAM — são o que a
// cobrança confirmada e a nota exigem (obrigação fiscal). O e-mail vira um
// marcador único e a pessoa pode se cadastrar de novo com o mesmo endereço
// (antes ficava preso pra sempre no índice único). Roda no job diário
// (scripts/conciliar.js); idempotente por `anonimizada_em`.
const DIAS_ATE_ANONIMIZAR = 60;
async function anonimizarExcluidas(agora = new Date()) {
  // Tudo numa transação (revisão Codex do PR #80): se a limpeza da trilha de
  // e-mails falhasse depois do UPDATE, a conta já sairia marcada como
  // anonimizada e a próxima rodada (que filtra `anonimizada_em IS NULL`)
  // nunca mais apagaria os endereços antigos.
  const cliente = await pool.connect();
  let rows;
  try {
    await cliente.query('BEGIN');
    ({ rows } = await cliente.query(
      `UPDATE anunciantes
        SET contato_email = 'excluida-' || id || '@anonimo.mostrai.invalid',
            contato_telefone = '',
            senha_hash = 'anonimizada',
            endereco = NULL, logradouro = NULL, numero = NULL, complemento = NULL, bairro = NULL,
            cidade = NULL, uf = NULL, cep = NULL,
            responsavel_nome = NULL, responsavel_cpf = NULL, responsavel_email = NULL, responsavel_telefone = NULL,
            foto_url = NULL, categoria_livre = NULL,
            comunicacoes_revogado_em = COALESCE(comunicacoes_revogado_em, now()),
            anonimizada_em = now()
      WHERE excluido_em IS NOT NULL AND excluido_em < $1::timestamptz - make_interval(days => $2)
        AND anonimizada_em IS NULL
      RETURNING id`,
      [agora, DIAS_ATE_ANONIMIZAR],
    ));
    // Endereços antigos e o que ainda estiver na fila de e-mails da conta
    // também são dado pessoal sem obrigação por trás (migration 097).
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      // O texto livre da categoria do negócio (migration 121) é escrita do
      // cliente, como o `categoria_livre` da conta — sai junto. O nome do
      // negócio fica, como o `nome_empresa`.
      await cliente.query('UPDATE negocios SET categoria_livre = NULL WHERE anunciante_id = ANY($1)', [ids]);
      await cliente.query('DELETE FROM alteracoes_email WHERE anunciante_id = ANY($1)', [ids]);
      await cliente.query('DELETE FROM codigos_email WHERE anunciante_id = ANY($1)', [ids]);
      await cliente.query('DELETE FROM email_outbox WHERE anunciante_id = ANY($1)', [ids]);
    }
    await cliente.query('COMMIT');
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
  // Fora da transação: o storage não participa dela (e remover de novo é
  // inofensivo).
  for (const { id } of rows) await removerAvatar(id);
  return rows.map((r) => r.id);
}

async function definirComunicacoes(anuncianteId, aceita) {
  const { rows } = await pool.query(
    `
    UPDATE anunciantes SET comunicacoes_revogado_em = $2
     WHERE id = $1 RETURNING comunicacoes_revogado_em`,
    [anuncianteId, aceita ? null : new Date()],
  );
  return rows[0];
}

// A primeira cobrança confirmada é quando a contratação se completou — é dela
// que os 7 dias do art. 49 do CDC contam, não do cadastro. "Confirmada" =
// a confirmação do pagamento no PSP (`pago_em`, migration 120; os Termos
// dizem "contados da confirmação do pagamento"), não a hora em que a
// Mostraí gravou.
// "Primeira" = do CONTRATO ATUAL (revisão Codex do PR #130): a cobrança do
// ciclo de COMPRA mais recente — cada assinatura nova grava o primeiro ciclo
// como 'compra'; renovação e troca de plano seguem no mesmo contrato. Quem
// cancelou e voltou (ou desistiu e voltou) tem contrato novo, com 7 dias
// próprios. Conta sem ciclo registrado (histórico): a primeira da conta.
async function primeiraCobranca(anuncianteId) {
  const { rows } = await pool.query(
    `
    SELECT * FROM (
      (SELECT c.id, c.plano_id, c.valor, c.pago_em AS confirmado_em, 0 AS ordem
         FROM ciclos_contratados cic JOIN cobrancas_confirmadas c ON c.id = cic.cobranca_confirmada_id
        WHERE cic.anunciante_id = $1 AND cic.origem = 'compra'
        ORDER BY c.pago_em DESC, c.id DESC LIMIT 1)
      UNION ALL
      (SELECT id, plano_id, valor, pago_em AS confirmado_em, 1 AS ordem FROM cobrancas_confirmadas
        WHERE anunciante_id = $1 ORDER BY pago_em, id LIMIT 1)
    ) t ORDER BY ordem LIMIT 1`,
    [anuncianteId],
  );
  return rows[0] || null;
}

async function arrependimentoAberto(anuncianteId) {
  const { rows } = await pool.query("SELECT * FROM arrependimentos WHERE anunciante_id = $1 AND status = 'pendente'", [
    anuncianteId,
  ]);
  return rows[0] || null;
}

// A última desistência já atendida (devolução confirmada pelo PSP): o direito
// sobre AQUELE contrato foi exercido. Uma compra nova depois dela é outro
// contrato, com prazo próprio (ver `primeiraCobranca`).
async function arrependimentoAtendido(anuncianteId) {
  const { rows } = await pool.query(
    "SELECT * FROM arrependimentos WHERE anunciante_id = $1 AND status = 'estornado' ORDER BY id DESC LIMIT 1",
    [anuncianteId],
  );
  return rows[0] || null;
}

async function registrarArrependimento({ anuncianteId, assinaturaId, planoId, valor, contratadoEm }, db = pool) {
  const { rows } = await db.query(
    `
    INSERT INTO arrependimentos
      (anunciante_id, assinatura_id, plano_id, valor_a_estornar, contratado_em)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (anunciante_id) WHERE status = 'pendente' DO NOTHING
    RETURNING *`,
    [anuncianteId, assinaturaId, planoId, valor, contratadoEm],
  );
  return rows[0] || null;
}

// A fila do Admin: cada desistência com as devoluções dela (uma por
// cobrança, migration 120) e o estado de cada uma — fecha sozinha quando o
// PSP confirma a última. A situação da cobrança vai junto: devolução de
// cobrança contestada (chargeback) fica em espera, não se executa.
async function listarArrependimentos() {
  const { rows } = await pool.query(`
    SELECT a.*, an.nome_empresa, an.cpf_cnpj, an.contato_email,
           COALESCE((SELECT json_agg(json_build_object(
                       'id', e.id, 'cobranca_id', e.cobranca_id, 'valor', e.valor, 'status', e.status,
                       'charge_id', e.psp_charge_id, 'confirmado_em', e.confirmado_em,
                       'valor_confirmado', e.valor_confirmado,
                       'status_financeiro', c.status_financeiro) ORDER BY e.id)
                       FROM estornos e JOIN cobrancas_confirmadas c ON c.id = e.cobranca_id
                      WHERE e.arrependimento_id = a.id), '[]') AS devolucoes
      FROM arrependimentos a
      JOIN anunciantes an ON an.id = a.anunciante_id
     ORDER BY (a.status = 'pendente') DESC, a.pedido_em DESC`);
  return rows;
}

module.exports = {
  exportarConta,
  apagarDadosOpcionais,
  anonimizarExcluidas,
  DIAS_ATE_ANONIMIZAR,
  definirComunicacoes,
  primeiraCobranca,
  arrependimentoAberto,
  arrependimentoAtendido,
  registrarArrependimento,
  listarArrependimentos,
};
