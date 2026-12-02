const pool = require('../db/pool');
const email = require('../financeiro/email');
const { hojeComercial, somarDias, diaTexto } = require('../lib/vigencia');

// E-mails do Marketplace de Lojas — pela MESMA fila durável da Mostraí
// (src/email/outbox.js, migration 097). Pedido do dono de 01/12/2026, depois
// da auditoria do Marketplace:
//   Admin — candidatura nova; espaço (ou perfil) enviado para aprovação.
//   Dona  — candidatura aprovada (próximo passo; pagamento se Mensal/Anual+)
//           ou recusada (motivo); espaço aprovado ou com ajuste pedido
//           (motivo); pedido de orçamento novo; contrato a 5 dias do fim; e a
//           loja que saiu da vitrine (contrato vencido ou pagamento em atraso).
//
// Dois lados, como o resto da fila:
//   · `avisar*` — quem chama DEPOIS do commit da regra de negócio. Nunca
//     lança (enfileirarSemFalhar): e-mail não desfaz aprovação nem pedido.
//   · `enviar*` — o modelo que a fila roda na hora de mandar. A fila guarda só
//     os ids; o texto é montado com o que está no banco NAQUELE momento — o
//     lead, o motivo e a loja não ficam copiados em `email_outbox`. Se a loja
//     foi anonimizada (exclusão da conta) ou o lead já saiu, a mensagem é
//     descartada em vez de enviada.
//
// Destinatário da dona: o e-mail da CONTA (o verificado no cadastro), não o
// e-mail público da loja. `anunciante_id` = a conta: a anonimização da conta
// apaga o que ainda estiver na fila (src/titular/repository.js).
//
// Chaves (idempotência — o mesmo fato gera um e-mail só):
//   loja_candidatura_interna:<loja>            loja_aprovada:<loja>
//   loja_recusada:<loja>                       loja_lead:<contato>
//   loja_espaco_pendente:<espaco>:<enviado_em> loja_espaco_revisado:<espaco>:<revisado_em>
//   loja_perfil_pendente:<loja>:<enviado_em>   loja_perfil_revisado:<loja>:<revisado_em>
//   loja_contrato_vencendo:<assinatura>:<fim>
//   loja_fora_vitrine:<assinatura>:vencida | :inadimplente:<pago_ate>

const outbox = () => require('../email/outbox');
const site = () => process.env.SITE_URL || 'https://mostrai.sancocore.com.br';
const painelDaLoja = () => `${site()}/anunciante/minha-loja`;
const filaDoAdmin = (aba) => `${site()}/admin/#lojas/${aba}`;
const reais = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
const MODALIDADE = { taxa: 'por taxa sobre vendas', mensal: 'contrato Mensal', anual: 'contrato Anual+' };
const MESES = { 1: '1 mês', 12: '12 meses' };
const dataBr = (d) => {
  const [a, m, dd] = diaTexto(d).split('-');
  return `${dd}/${m}/${a}`;
};
const descartar = (motivo) => ({ descartar: motivo });
const epoch = (t) => new Date(t).getTime();

// ------------------------------------------------------------------ leitura
async function lojaComConta(lojaId) {
  const { rows } = await pool.query(
    `SELECT l.*, a.contato_email AS conta_email, a.nome_empresa AS conta_nome, a.excluido_em AS conta_excluida_em
       FROM lojas l JOIN anunciantes a ON a.id = l.conta_id WHERE l.id = $1`,
    [lojaId],
  );
  return rows[0] || null;
}

async function espacoComLoja(espacoId) {
  const { rows } = await pool.query('SELECT * FROM lojas_espacos WHERE id = $1', [espacoId]);
  if (!rows[0]) return null;
  return { espaco: rows[0], loja: await lojaComConta(rows[0].loja_id) };
}

// Loja que não deve mais receber nada: anonimizada (conta excluída) ou cuja
// conta pediu a exclusão.
const lojaFora = (loja) => !loja || loja.anonimizada_em || loja.conta_excluida_em;

// ------------------------------------------------------------------ envio
const interno = (para, assunto, linhas) =>
  email.enviar({
    to: para,
    subject: `Mostraí — ${assunto}`,
    conteudo: { text: linhas.filter((l) => l !== null && l !== undefined && l !== false).join('\n') },
  });

const paraDona = (loja, { assunto, previa, titulo, paragrafos, botao, depois, replyTo }) =>
  email.enviar({
    to: loja.conta_email,
    replyTo,
    subject: `${assunto} — Mostraí`,
    conteudo: email.mensagem({
      previa,
      titulo,
      saudacao: `Olá, ${loja.conta_nome || loja.nome}!`,
      paragrafos,
      botao,
      depois,
      quebrasDeLinha: true,
    }),
  });

async function enviarCandidaturaInterna(l) {
  const loja = await lojaComConta(l.dados.lojaId);
  if (!loja || loja.anonimizada_em) return descartar('candidatura não existe mais');
  await interno(l.destinatario, `Candidatura nova de loja no Marketplace`, [
    `Loja: ${loja.nome}`,
    loja.cidade ? `Cidade: ${loja.cidade}${loja.uf ? `/${loja.uf}` : ''}` : null,
    `Modalidade pedida: ${MODALIDADE[loja.modalidade_solicitada] || '—'}`,
    `Conta: #${loja.conta_id}`,
    '',
    'Confira o cadastro, o endereço sugerido e a modalidade antes de aprovar.',
    `Fila: ${filaDoAdmin('candidaturas')}`,
  ]);
}

async function enviarEspacoPendenteInterno(l) {
  const r = await espacoComLoja(l.dados.espacoId);
  if (!r || lojaFora(r.loja)) return descartar('espaço ou loja não existe mais');
  const { espaco, loja } = r;
  if (espaco.status !== 'pendente_aprovacao') return descartar('o espaço já saiu da fila');
  // Já foi aprovado antes: é uma edição crítica (o que mudou, pelo histórico).
  let campos = [];
  if (espaco.ultima_aprovacao_em) {
    const { rows } = await pool.query(
      `SELECT detalhe FROM lojas_eventos
        WHERE loja_id = $1 AND acao = 'espaco_revisao_exigida' AND (detalhe->>'espaco_id')::int = $2
        ORDER BY id DESC LIMIT 1`,
      [loja.id, espaco.id],
    );
    campos = rows[0]?.detalhe?.campos || [];
  }
  await interno(l.destinatario, `Espaço para aprovar: ${espaco.nome}`, [
    espaco.ultima_aprovacao_em
      ? `Espaço já aprovado antes voltou para a fila (mudança crítica${campos.length ? `: ${campos.join(', ')}` : ''}).`
      : 'Espaço novo enviado para aprovação.',
    '',
    `Loja: ${loja.nome}`,
    `Espaço: ${espaco.nome} — ${espaco.cidade}/${espaco.uf}`,
    '',
    `Fila: ${filaDoAdmin('espacos')}`,
  ]);
}

async function enviarPerfilPendenteInterno(l) {
  const loja = await lojaComConta(l.dados.lojaId);
  if (lojaFora(loja)) return descartar('loja não existe mais');
  if (!loja.alteracao_pendente) return descartar('a alteração já foi revisada');
  await interno(l.destinatario, `Perfil de loja para revisar: ${loja.nome}`, [
    'Uma loja aprovada mudou dados públicos do perfil (nome fantasia, logo ou contato).',
    'O que está na vitrine continua o aprovado até a revisão.',
    '',
    `Loja: ${loja.nome}`,
    `Campos: ${Object.keys(loja.alteracao_pendente).join(', ')}`,
    '',
    `Fila: ${filaDoAdmin('perfis')}`,
  ]);
}

async function enviarLojaAprovada(l) {
  const loja = await lojaComConta(l.dados.lojaId);
  if (lojaFora(loja)) return descartar('loja não existe mais');
  if (loja.modalidade === 'taxa') {
    return paraDona(loja, {
      assunto: 'Sua loja foi aprovada',
      previa: 'A sua loja já está ativa no Marketplace da Mostraí.',
      titulo: 'Sua loja foi aprovada',
      paragrafos: [
        `A Mostraí aprovou a ${loja.nome} no Marketplace, na modalidade por taxa sobre vendas (${Number(loja.taxa_percentual).toFixed(2).replace('.', ',')}% por venda feita pela plataforma, quando a venda pela plataforma existir).`,
        'PRÓXIMO PASSO: cadastre os seus espaços. Cada espaço passa por uma aprovação rápida da Mostraí antes de aparecer na vitrine.',
      ],
      botao: { texto: 'Abrir o painel da loja', url: painelDaLoja() },
    });
  }
  const { rows } = await pool.query(
    "SELECT * FROM assinaturas_loja WHERE loja_id = $1 AND status = 'ativa' ORDER BY id DESC LIMIT 1",
    [loja.id],
  );
  const a = rows[0];
  return paraDona(loja, {
    assunto: 'Sua loja foi aprovada — falta o pagamento',
    previa: 'Aprovada no contrato: a configuração abre depois do primeiro pagamento.',
    titulo: 'Sua loja foi aprovada',
    paragrafos: [
      `A Mostraí aprovou a ${loja.nome} no Marketplace, no ${MODALIDADE[loja.modalidade] || 'contrato'}.`,
      a
        ? `Contrato: ${reais(a.valor_mensal)} por mês, ${MESES[a.prazo_meses] || `${a.prazo_meses} meses`}, de ${dataBr(a.inicio)} a ${dataBr(a.fim)}.`
        : null,
      'PRÓXIMO PASSO: o pagamento da primeira mensalidade. A equipe da Mostraí combina com você a forma de pagamento — é só responder este e-mail ou falar pelo contato do site.',
      'Assim que o pagamento for registrado, o painel libera o perfil, os espaços e a vitrine.',
    ].filter(Boolean),
    botao: { texto: 'Ver a situação da loja', url: painelDaLoja() },
  });
}

async function enviarLojaRecusada(l) {
  const loja = await lojaComConta(l.dados.lojaId);
  // Recusada há mais de 6 meses já foi anonimizada (rodarRetencao): não sai.
  if (lojaFora(loja) || !loja.recusada_em || !loja.motivo_status) return descartar('candidatura não existe mais');
  return paraDona(loja, {
    assunto: 'Sua candidatura de loja não foi aprovada',
    previa: 'A Mostraí analisou a sua candidatura ao Marketplace.',
    titulo: 'Candidatura não aprovada',
    paragrafos: [
      `A Mostraí analisou a candidatura da ${loja.nome} ao Marketplace e, desta vez, ela não foi aprovada.`,
      `Motivo: ${loja.motivo_status}`,
      'Se der para resolver o que foi apontado, responda este e-mail que a gente conversa.',
    ],
  });
}

async function enviarEspacoRevisado(l) {
  const r = await espacoComLoja(l.dados.espacoId);
  if (!r || lojaFora(r.loja)) return descartar('espaço ou loja não existe mais');
  const { espaco, loja } = r;
  if (epoch(espaco.revisado_em) !== Number(l.dados.revisadoEm)) return descartar('houve uma revisão mais nova');
  if (espaco.status === 'ajuste_solicitado') {
    return paraDona(loja, {
      assunto: `Ajuste pedido no espaço ${espaco.nome}`,
      previa: 'A Mostraí pediu um ajuste antes de publicar o espaço.',
      titulo: 'Ajuste pedido no espaço',
      paragrafos: [
        `A Mostraí revisou o espaço "${espaco.nome}" e pediu um ajuste antes de publicar.`,
        `O que ajustar: ${espaco.revisao_motivo}`,
        'Corrija no painel e envie de novo: ele volta para a fila de aprovação.',
      ],
      botao: { texto: 'Abrir o painel da loja', url: painelDaLoja() },
    });
  }
  if (espaco.status !== 'publicado') return descartar('o espaço mudou de situação depois da revisão');
  return paraDona(loja, {
    assunto: `Espaço aprovado: ${espaco.nome}`,
    previa: 'O seu espaço foi aprovado pela Mostraí.',
    titulo: 'Espaço aprovado',
    paragrafos: [
      `A Mostraí aprovou o espaço "${espaco.nome}".`,
      'Ele aparece na vitrine do Marketplace enquanto a loja estiver em dia.',
    ],
    botao: { texto: 'Abrir o painel da loja', url: painelDaLoja() },
  });
}

async function enviarPerfilRevisado(l) {
  const loja = await lojaComConta(l.dados.lojaId);
  if (lojaFora(loja)) return descartar('loja não existe mais');
  if (epoch(loja.alteracao_revisada_em) !== Number(l.dados.revisadoEm)) return descartar('houve uma revisão mais nova');
  const recusada = Boolean(loja.alteracao_motivo);
  return paraDona(loja, {
    assunto: recusada ? 'Alteração do perfil não aprovada' : 'Alteração do perfil aprovada',
    previa: 'A Mostraí revisou a alteração do perfil da loja.',
    titulo: recusada ? 'Alteração do perfil não aprovada' : 'Alteração do perfil aprovada',
    paragrafos: recusada
      ? [
          'A Mostraí revisou a alteração do perfil da loja (nome, logo ou contato) e não aprovou desta vez. A vitrine continua com os dados anteriores.',
          `Motivo: ${loja.alteracao_motivo}`,
        ]
      : ['A Mostraí aprovou a alteração do perfil da loja: a vitrine já mostra os dados novos.'],
    botao: { texto: 'Abrir o painel da loja', url: painelDaLoja() },
  });
}

async function enviarLead(l) {
  const { rows } = await pool.query(
    `SELECT c.*, e.nome AS espaco_nome FROM lojas_contatos c LEFT JOIN lojas_espacos e ON e.id = c.espaco_id
      WHERE c.id = $1`,
    [l.dados.contatoId],
  );
  const c = rows[0];
  if (!c) return descartar('o pedido não existe mais');
  const loja = await lojaComConta(c.loja_id);
  if (lojaFora(loja)) return descartar('loja não existe mais');
  return paraDona(loja, {
    assunto: `Novo pedido de orçamento${c.espaco_nome ? ` — ${c.espaco_nome}` : ''}`,
    previa: `${c.nome} pediu um orçamento pela vitrine da Mostraí.`,
    titulo: 'Novo pedido de orçamento',
    // "Responder" neste e-mail vai direto para quem pediu.
    replyTo: c.email,
    paragrafos: [
      'Chegou um pedido de orçamento pela vitrine do Marketplace:',
      [
        `Nome: ${c.nome}`,
        `E-mail: ${c.email}`,
        c.telefone ? `Telefone: ${c.telefone}` : null,
        c.espaco_nome ? `Espaço: ${c.espaco_nome}` : 'Espaço: (não escolheu — pedido para a loja)',
        c.formato_nome ? `Formato: ${c.formato_nome}` : null,
        c.periodo_desejado ? `Período desejado: ${c.periodo_desejado}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      `Mensagem:\n${c.mensagem}`,
      'Responda direto a este e-mail (vai para quem pediu) e marque o pedido como respondido no painel.',
    ],
    botao: { texto: 'Ver o pedido no painel', url: painelDaLoja() },
    depois: ['Os pedidos ficam no painel por 12 meses e depois saem sozinhos (LGPD).'],
  });
}

async function assinaturaComLoja(assinaturaId) {
  const { rows } = await pool.query('SELECT * FROM assinaturas_loja WHERE id = $1', [assinaturaId]);
  if (!rows[0]) return null;
  return { a: rows[0], loja: await lojaComConta(rows[0].loja_id) };
}

async function enviarContratoVencendo(l) {
  const r = await assinaturaComLoja(l.dados.assinaturaId);
  if (!r || lojaFora(r.loja)) return descartar('loja não existe mais');
  const { a, loja } = r;
  if (a.status !== 'ativa' || diaTexto(a.fim) < hojeComercial()) return descartar('o contrato já não está em curso');
  return paraDona(loja, {
    assunto: 'Seu contrato da loja termina em breve',
    previa: `O contrato da ${loja.nome} termina em ${dataBr(a.fim)}.`,
    titulo: 'Seu contrato termina em breve',
    paragrafos: [
      `O contrato da ${loja.nome} no Marketplace termina em ${dataBr(a.fim)}.`,
      'Depois dessa data, a loja e os espaços saem da vitrine até um contrato novo.',
      'Para renovar, responda este e-mail ou fale com a Mostraí pelo contato do site.',
    ],
    botao: { texto: 'Ver a situação da loja', url: painelDaLoja() },
  });
}

async function enviarForaDaVitrine(l) {
  const r = await assinaturaComLoja(l.dados.assinaturaId);
  if (!r || lojaFora(r.loja)) return descartar('loja não existe mais');
  const { a, loja } = r;
  const vencida = l.dados.motivo === 'vencida';
  return paraDona(loja, {
    assunto: 'Sua loja saiu da vitrine',
    previa: vencida ? 'O contrato da loja terminou.' : 'O pagamento do contrato está em atraso.',
    titulo: 'Sua loja saiu da vitrine',
    paragrafos: [
      vencida
        ? `O contrato da ${loja.nome} terminou em ${dataBr(a.fim)} e a loja saiu da vitrine do Marketplace.`
        : `O pagamento do contrato da ${loja.nome} passou do prazo de tolerância e a loja saiu da vitrine do Marketplace.`,
      'Os seus espaços, formatos e pedidos continuam guardados no painel.',
      vencida
        ? 'Para voltar, responda este e-mail ou fale com a Mostraí sobre um contrato novo.'
        : 'Assim que o pagamento for registrado pela Mostraí, a loja volta sozinha. Dúvidas? É só responder este e-mail.',
    ],
    botao: { texto: 'Ver a situação da loja', url: painelDaLoja() },
  });
}

// Os modelos que a fila registra (src/email/outbox.js).
const MODELOS = {
  loja_candidatura_interna: { classe: 'operacional', enviar: enviarCandidaturaInterna },
  loja_espaco_pendente_interno: { classe: 'operacional', enviar: enviarEspacoPendenteInterno },
  loja_perfil_pendente_interno: { classe: 'operacional', enviar: enviarPerfilPendenteInterno },
  loja_aprovada: { classe: 'transacional', enviar: enviarLojaAprovada },
  loja_recusada: { classe: 'operacional', enviar: enviarLojaRecusada },
  loja_espaco_revisado: { classe: 'operacional', enviar: enviarEspacoRevisado },
  loja_perfil_revisado: { classe: 'operacional', enviar: enviarPerfilRevisado },
  loja_lead: { classe: 'operacional', enviar: enviarLead },
  loja_contrato_vencendo: { classe: 'transacional', enviar: enviarContratoVencendo },
  loja_fora_vitrine: { classe: 'transacional', enviar: enviarForaDaVitrine },
};

// ------------------------------------------------------------------ enfileirar
const paraAdmin = (tipo, chave, dados) => {
  const destino = outbox().remetenteInterno();
  if (!destino) return null;
  return outbox().enfileirarSemFalhar({ tipo, chave, para: destino, dados });
};

async function paraContaDaLoja(lojaId, tipo, chave, dados) {
  try {
    const loja = await lojaComConta(lojaId);
    if (lojaFora(loja) || !loja.conta_email) return null;
    return outbox().enfileirarSemFalhar({ tipo, chave, para: loja.conta_email, anuncianteId: loja.conta_id, dados });
  } catch (err) {
    console.error(`e-mail ${tipo} não entrou na fila (a operação segue valendo): ${outbox().sanitizar(err)}`);
    return null;
  }
}

const avisarCandidatura = (lojaId) => paraAdmin('loja_candidatura_interna', `loja_candidatura:${lojaId}`, { lojaId });
const avisarAprovada = (lojaId) => paraContaDaLoja(lojaId, 'loja_aprovada', `loja_aprovada:${lojaId}`, { lojaId });
const avisarRecusada = (lojaId) => paraContaDaLoja(lojaId, 'loja_recusada', `loja_recusada:${lojaId}`, { lojaId });
const avisarLead = (lojaId, contatoId) => paraContaDaLoja(lojaId, 'loja_lead', `loja_lead:${contatoId}`, { contatoId });

// Espaço na fila do Admin: quem mexeu (envio, reenvio, edição crítica, foto,
// formato) chama depois do commit. Só enfileira se o espaço ESTÁ na fila; a
// chave é o `enviado_em` — chamar de novo sem envio novo não duplica.
async function avisarEspacoNaFila(espacoId) {
  try {
    const { rows } = await pool.query('SELECT status, enviado_em FROM lojas_espacos WHERE id = $1', [espacoId]);
    if (rows[0]?.status !== 'pendente_aprovacao' || !rows[0].enviado_em) return null;
    return paraAdmin('loja_espaco_pendente_interno', `loja_espaco_pendente:${espacoId}:${epoch(rows[0].enviado_em)}`, {
      espacoId,
    });
  } catch (err) {
    console.error(`aviso de espaço na fila não entrou: ${outbox().sanitizar(err)}`);
    return null;
  }
}

async function avisarEspacoRevisado(espaco) {
  return paraContaDaLoja(
    espaco.loja_id,
    'loja_espaco_revisado',
    `loja_espaco_revisado:${espaco.id}:${epoch(espaco.revisado_em)}`,
    { espacoId: espaco.id, revisadoEm: epoch(espaco.revisado_em) },
  );
}

const avisarPerfilPendente = (loja) =>
  paraAdmin('loja_perfil_pendente_interno', `loja_perfil_pendente:${loja.id}:${epoch(loja.alteracao_enviada_em)}`, {
    lojaId: loja.id,
  });

const avisarPerfilRevisado = (loja) =>
  paraContaDaLoja(
    loja.id,
    'loja_perfil_revisado',
    `loja_perfil_revisado:${loja.id}:${epoch(loja.alteracao_revisada_em)}`,
    {
      lojaId: loja.id,
      revisadoEm: epoch(loja.alteracao_revisada_em),
    },
  );

// Contratos (rodada de hora em hora, junto da retenção): 5 dias antes do fim,
// e a saída da vitrine por contrato vencido ou pagamento além da tolerância.
// A chave segura o "um e-mail por fato"; a janela de 30 dias para trás evita
// avisar, num deploy, de contrato que venceu há muito tempo.
const DIAS_AVISO_FIM = 5;
const JANELA_SAIDA_DIAS = 30;

async function verificarContratos(agora = new Date()) {
  const hoje = hojeComercial(agora);
  const { rows } = await pool.query(
    `SELECT s.id, s.loja_id, s.fim, s.pago_ate, s.inicio, s.dias_tolerancia
       FROM assinaturas_loja s JOIN lojas l ON l.id = s.loja_id
       JOIN anunciantes a ON a.id = l.conta_id
      WHERE s.status = 'ativa' AND l.status = 'ativa' AND l.modalidade IN ('mensal', 'anual')
        AND l.anonimizada_em IS NULL AND a.excluido_em IS NULL AND NOT a.suspenso
        AND s.inicio <= $1::date AND s.fim >= $1::date - $2::int`,
    [hoje, JANELA_SAIDA_DIAS],
  );
  const r = { vencendo: 0, vencidas: 0, inadimplentes: 0 };
  for (const s of rows) {
    const fim = diaTexto(s.fim);
    if (fim < hoje) {
      const q = await paraContaDaLoja(s.loja_id, 'loja_fora_vitrine', `loja_fora_vitrine:${s.id}:vencida`, {
        assinaturaId: s.id,
        motivo: 'vencida',
      });
      if (q?.novo) r.vencidas++;
      continue;
    }
    if (fim <= somarDias(hoje, DIAS_AVISO_FIM)) {
      const q = await paraContaDaLoja(s.loja_id, 'loja_contrato_vencendo', `loja_contrato_vencendo:${s.id}:${fim}`, {
        assinaturaId: s.id,
      });
      if (q?.novo) r.vencendo++;
    }
    const pagoAte = s.pago_ate ? diaTexto(s.pago_ate) : somarDias(diaTexto(s.inicio), -1);
    const limite = somarDias(pagoAte, s.dias_tolerancia);
    if (limite < hoje && limite >= somarDias(hoje, -JANELA_SAIDA_DIAS)) {
      const q = await paraContaDaLoja(
        s.loja_id,
        'loja_fora_vitrine',
        `loja_fora_vitrine:${s.id}:inadimplente:${pagoAte}`,
        { assinaturaId: s.id, motivo: 'inadimplente' },
      );
      if (q?.novo) r.inadimplentes++;
    }
  }
  return r;
}

module.exports = {
  MODELOS,
  DIAS_AVISO_FIM,
  avisarCandidatura,
  avisarAprovada,
  avisarRecusada,
  avisarLead,
  avisarEspacoNaFila,
  avisarEspacoRevisado,
  avisarPerfilPendente,
  avisarPerfilRevisado,
  verificarContratos,
};
