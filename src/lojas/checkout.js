const pool = require('../db/pool');
const { hojeComercial, somarDias, diaTexto } = require('../lib/vigencia');

// Assinatura da LOJA no cartão, pelo San Checkout (consolidação do
// Marketplace, 03/12/2026). Modelo pull, o mesmo contrato da Mostraí Core
// (API.md do Checkout, v2):
//
//   aprovação do Admin → 3 dias grátis, SEM cartão (teste_ate)
//   dona clica "Assinar no cartão" → link do Checkout com o `checkout_id`
//   Checkout → GET /plano/<checkout_id> (respostaPlano, abaixo) → cobra a
//   primeira mensalidade NA HORA (o Checkout não tem carência — API.md 7.6)
//   Checkout → webhook `criada` / `cobranca_confirmada` → creditarCiclo
//   (um mês por `chargeId`, nunca dois), a loja segue na vitrine
//   sem pagamento no fim do teste → sai da vitrine sozinha (visivelSql)
//
// Isolamento: o `checkout_id` tem o prefixo `loja-` e só existe em
// `assinaturas_loja`. A rota GET /plano/:id e o processador do webhook da
// Mostraí Core desviam para cá SÓ esse prefixo (src/financeiro/routes.js e
// webhook-inbox.js) — os ids da Core são UUID puro e seguem o caminho de
// sempre, sem mudança nenhuma. Nada daqui lê ou escreve tabela da Core: a
// dedupe dos avisos é `lojas_checkout_eventos`, não `webhooks_processados`.
//
// A chave do Checkout, a assinatura HMAC do webhook e o token de renovação
// continuam sendo os da Core (src/financeiro/san-checkout.js): é o mesmo
// contratante no Checkout, com a mesma chave.

const PREFIXO = 'loja-';
const ehDaLoja = (id) => typeof id === 'string' && id.startsWith(PREFIXO);
const ativo = () => process.env.MARKETPLACE_ATIVO === '1';
const soDigitos = (v) => String(v || '').replace(/\D/g, '');
const repo = () => require('./repository');
const sanCheckout = () => require('../financeiro/san-checkout');
const avisos = () => require('./emails');

const autorCheckout = { operador: 'san-checkout', operadorAccess: null };
const MEIO = 'cartão (San Checkout)';

function configurado() {
  return Boolean(
    process.env.SAN_CHECKOUT_BASE_URL &&
      process.env.SAN_CHECKOUT_API_URL &&
      process.env.SAN_CHECKOUT_CONTRATANTE_ID &&
      process.env.SAN_CHECKOUT_KEY,
  );
}

async function assinaturaComLoja(where, param, db = pool) {
  const { rows } = await db.query(
    `SELECT s.*, l.nome AS loja_nome, l.razao_social, l.documento, l.whatsapp AS loja_whatsapp,
            l.telefone AS loja_telefone, l.status AS loja_status, l.anonimizada_em, a.contato_email AS conta_email,
            p.nome AS plano_nome
       FROM assinaturas_loja s JOIN lojas l ON l.id = s.loja_id JOIN anunciantes a ON a.id = l.conta_id
       JOIN planos_loja p ON p.id = s.plano_loja_id
      WHERE ${where}`,
    [param],
  );
  return rows[0] || null;
}

// O documento que identifica a assinatura no Checkout: o que o pagador
// confirmou lá (gravado do primeiro webhook), senão o da loja — a mesma
// regra da Core (documentoDaAssinatura, AUD-006).
const documentoDe = (a) => soDigitos(a.checkout_documento || a.documento);

// O Checkout só trabalha com o documento em dígitos: a pop-up dele faz
// `replace(/\D/g, '')` e o token de renovação é conferido contra isso (ver
// soDigitos em src/financeiro/san-checkout.js). O CNPJ alfanumérico (IN RFB
// 2.229/2024), que o cadastro da loja aceita, perderia as letras e viraria
// outro documento — consulta, cancelamento e troca de cartão errariam a
// assinatura. Até o Checkout aceitar letra, esse documento não vai para o
// cartão: a dona recebe o motivo antes, em vez de uma assinatura quebrada.
const documentoComLetra = (a) => /[A-Za-z]/.test(String(a.checkout_documento || a.documento || ''));
const ERRO_CNPJ_COM_LETRA = 'o pagamento no cartão ainda não aceita CNPJ com letras — fale com a Mostraí';

// ------------------------------------------------------------------ GET /plano/<checkout_id>
// Só com o Marketplace ligado, e só assinatura em curso que ainda pode ser
// cobrada (loja ativa ou esperando o primeiro pagamento, sem renovação
// cancelada). Valor = o do plano copiado na assinatura (o Checkout congela o
// valor na criação — API.md 4.2).
async function respostaPlano(checkoutId) {
  if (!ativo() || !ehDaLoja(checkoutId)) return null;
  const a = await assinaturaComLoja('s.checkout_id = $1', checkoutId);
  if (a?.status !== 'ativa' || a.renovacao_cancelada_em || a.anonimizada_em || documentoComLetra(a)) return null;
  if (!['ativa', 'aguardando_pagamento'].includes(a.loja_status)) return null;
  const telefone = soDigitos(a.loja_whatsapp || a.loja_telefone);
  return {
    planoId: a.checkout_id,
    nome: `Plano ${a.plano_nome} · Marketplace Mostraí`,
    descricao: `Loja ${a.loja_nome} na vitrine do Marketplace da Mostraí, cobrança mensal.`,
    valor: Number(a.valor_mensal),
    ciclo: 'MONTHLY',
    pagador: {
      nome: a.razao_social || a.loja_nome,
      email: a.conta_email,
      documento: documentoDe(a) || undefined,
      telefone: telefone.length >= 10 && telefone.length <= 11 ? telefone : undefined,
    },
  };
}

// ------------------------------------------------------------------ links
const volta = () =>
  process.env.SITE_URL
    ? `&returnUrl=${encodeURIComponent(`${process.env.SITE_URL}/anunciante/minha-loja?aba=publicacao`)}`
    : '';

function linkAssinar(checkoutId) {
  return `${process.env.SAN_CHECKOUT_BASE_URL}/index.html?c=${process.env.SAN_CHECKOUT_CONTRATANTE_ID}&assinatura=${checkoutId}${volta()}`;
}

// Troca de cartão / cobrança recusada (API.md 7.3): o mesmo link com o token
// `renovar` assinado pela chave — gerado pela função da Core, que é a dona
// dessa regra (sem token, o Checkout criaria OUTRA assinatura e cobraria em
// dobro). Sem token possível: null.
function linkRenovar(a) {
  const daCore = sanCheckout().linkRenovarAssinatura(a.checkout_id, documentoDe(a));
  const token = daCore ? new URL(daCore).searchParams.get('renovar') : null;
  return token ? `${linkAssinar(a.checkout_id)}&renovar=${token}` : null;
}

// ------------------------------------------------------------------ dona: assinar, cartão, cancelar
const { ErroLoja } = require('./repository');

// "Assinar no cartão" (aba 05). Antes do primeiro pagamento (no teste ou
// depois dele): o link de assinatura. Já pago: não há o que assinar — para
// trocar o cartão, `linkDoCartao`.
async function iniciarAssinatura(lojaId, autor) {
  if (!configurado()) throw new ErroLoja('o pagamento no cartão está indisponível agora — fale com a Mostraí', 503);
  const a = await assinaturaComLoja("s.loja_id = $1 AND s.status = 'ativa'", lojaId);
  if (!a) throw new ErroLoja('escolha um plano antes de assinar', 409);
  if (!['ativa', 'aguardando_pagamento'].includes(a.loja_status)) {
    throw new ErroLoja('a loja precisa estar ativa para assinar', 409);
  }
  if (a.renovacao_cancelada_em)
    throw new ErroLoja('a renovação foi cancelada — assine de novo quando o mês pago acabar', 409);
  if (a.pago_ate || a.checkout_assinatura) throw new ErroLoja('a assinatura já está paga no cartão', 409);
  let checkoutId = a.checkout_id;
  if (!checkoutId) {
    // Contrato anterior à migration 129 (mensal de 1 mês): ganha o id agora.
    if (a.modalidade !== 'mensal' || a.prazo_meses !== 1) {
      throw new ErroLoja('este contrato não é cobrado no cartão — fale com a Mostraí', 409);
    }
    checkoutId = `${PREFIXO}${require('node:crypto').randomUUID()}`;
    await pool.query('UPDATE assinaturas_loja SET checkout_id = $2 WHERE id = $1 AND checkout_id IS NULL', [
      a.id,
      checkoutId,
    ]);
  }
  if (!documentoDe(a)) throw new ErroLoja('a loja precisa do CNPJ ou CPF para assinar — fale com a Mostraí', 409);
  if (documentoComLetra(a)) throw new ErroLoja(ERRO_CNPJ_COM_LETRA, 409);
  await repo().registrarEvento(
    pool,
    lojaId,
    'checkout_iniciado',
    { assinatura_id: a.id, plano: a.plano_loja_id },
    autor,
  );
  return { checkoutUrl: linkAssinar(checkoutId) };
}

async function linkDoCartao(lojaId) {
  if (!configurado()) throw new ErroLoja('o pagamento no cartão está indisponível agora — fale com a Mostraí', 503);
  const a = await assinaturaComLoja("s.loja_id = $1 AND s.status = 'ativa'", lojaId);
  if (!a?.checkout_assinatura || a.renovacao_cancelada_em) {
    throw new ErroLoja('não há assinatura no cartão para atualizar', 409);
  }
  if (documentoComLetra(a)) throw new ErroLoja(ERRO_CNPJ_COM_LETRA, 409);
  const link = linkRenovar(a);
  if (!link) throw new ErroLoja('não foi possível montar o link do cartão — fale com a Mostraí', 503);
  return { checkoutUrl: link };
}

// Cancela no Checkout ANTES de marcar aqui (a mesma ordem da Core): se o
// Checkout não confirmar, nada muda e quem chama recebe erro — nunca uma
// loja "cancelada" com a Asaas ainda cobrando.
async function cancelarNaFonte(a) {
  const doc = documentoDe(a);
  const r = await sanCheckout().cancelarAssinatura(a.checkout_id, doc);
  if (r?.inexistente) {
    const estado = await sanCheckout().consultarAssinatura(a.checkout_id, doc);
    if (estado && estado.status !== 'cancelada') {
      throw new ErroLoja('o Checkout não achou a assinatura para cancelar — fale com a Mostraí', 502);
    }
  }
}

// A dona (ou o Admin) cancela a renovação: a cobrança para no Checkout e a
// loja fica na vitrine até o fim do mês já pago — sem tolerância depois.
async function cancelarRenovacao(lojaId, autor) {
  const a = await assinaturaComLoja("s.loja_id = $1 AND s.status = 'ativa'", lojaId);
  if (!a) throw new ErroLoja('a loja não tem assinatura', 409);
  if (a.renovacao_cancelada_em) return { ja_cancelada: true, fim: diaTexto(a.fim) };
  if (!a.checkout_assinatura) {
    throw new ErroLoja(
      'não há cobrança no cartão para cancelar — sem assinar, a loja só sai da vitrine no fim do teste',
      409,
    );
  }
  if (configurado()) await cancelarNaFonte(a);
  else throw new ErroLoja('o Checkout está indisponível agora — tente de novo', 503);
  return marcarRenovacaoCancelada(a.id, autor, 'cancelada pela loja');
}

async function marcarRenovacaoCancelada(assinaturaId, autor, motivo, db = null) {
  return repo().emTransacao(async (cx) => {
    const { rows } = await cx.query(
      `UPDATE assinaturas_loja SET renovacao_cancelada_em = COALESCE(renovacao_cancelada_em, now()),
              fim = GREATEST(inicio, COALESCE(pago_ate, teste_ate, fim))
        WHERE id = $1 RETURNING *`,
      [assinaturaId],
    );
    if (!rows[0]) return null;
    await repo().registrarEvento(
      cx,
      rows[0].loja_id,
      'renovacao_cancelada',
      { assinatura_id: assinaturaId, motivo, fim: diaTexto(rows[0].fim) },
      autor,
    );
    return { fim: diaTexto(rows[0].fim), assinatura: rows[0] };
  }, db);
}

// Exclusão da conta / encerramento: melhor esforço, sem lançar. Falhou = um
// evento no histórico para o Admin cancelar no painel do Checkout.
async function cancelarNoCheckout(a, lojaId, motivo) {
  try {
    if (!configurado()) throw new Error('Checkout sem configuração');
    await cancelarNaFonte(a);
    await pool.query(
      'UPDATE assinaturas_loja SET renovacao_cancelada_em = COALESCE(renovacao_cancelada_em, now()) WHERE id = $1',
      [a.id],
    );
    await repo().registrarEvento(pool, lojaId, 'renovacao_cancelada', { assinatura_id: a.id, motivo }, autorCheckout);
    return true;
  } catch (err) {
    console.error(`loja ${lojaId}: cancelar a assinatura no Checkout falhou: ${String(err.message).slice(0, 200)}`);
    await repo()
      .registrarEvento(
        pool,
        lojaId,
        'cancelamento_checkout_pendente',
        { assinatura_id: a.id, motivo, erro: String(err.message).slice(0, 200) },
        autorCheckout,
      )
      .catch(() => {});
    return false;
  }
}

// ------------------------------------------------------------------ ciclo pago
// Um mês por `chargeId` (a chave natural do Checkout). O ciclo novo começa no
// dia seguinte ao último pago — se ainda dentro da tolerância — ou no dia do
// pagamento (primeiro ciclo, ou a loja ficou fora e voltou). O `fim` anda
// junto: último dia pago + tolerância.
async function creditarCiclo(checkoutId, { chargeId, valor, dia, assinaturaAsaas, documento }) {
  return repo().emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM assinaturas_loja WHERE checkout_id = $1 FOR UPDATE', [checkoutId]);
    const a = rows[0];
    if (!a) return { ignorado: 'assinatura não encontrada' };
    const valorPago = Number(valor) > 0 ? Number(valor) : Number(a.valor_mensal);
    const pagoAteAntes = a.pago_ate ? diaTexto(a.pago_ate) : null;
    const emDia = pagoAteAntes && somarDias(pagoAteAntes, a.dias_tolerancia) >= dia;
    const inicioCiclo = emDia ? somarDias(pagoAteAntes, 1) : dia;
    const pagoAte = repo().fimDoContrato(inicioCiclo, 1);
    const { rows: pag } = await db.query(
      `INSERT INTO assinaturas_loja_pagamentos (assinatura_id, pago_ate, valor, meio, referencia, registrado_por,
                                                charge_id, origem)
       VALUES ($1, $2, $3, $4, $5, 'san-checkout', $5, 'checkout')
       ON CONFLICT (charge_id) DO NOTHING RETURNING id`,
      [a.id, pagoAte, valorPago, MEIO, String(chargeId).slice(0, 120)],
    );
    if (!pag[0]) return { repetido: true };
    if (a.status !== 'ativa') {
      // Dinheiro entrou numa assinatura que já não está em curso (cancelada
      // pelo Admin): fica registrado, e o Admin decide (estorno ou religar).
      await repo().registrarEvento(
        db,
        a.loja_id,
        'pagamento_sem_contrato_ativo',
        { assinatura_id: a.id, charge_id: chargeId, valor: valorPago },
        autorCheckout,
      );
      return { registrado: true, estendido: false };
    }
    const fim = somarDias(pagoAte, a.dias_tolerancia);
    const fimFinal = diaTexto(a.fim) > fim ? diaTexto(a.fim) : fim;
    const doc = soDigitos(documento);
    const assinaturaPaga = assinaturaAsaas ? String(assinaturaAsaas).slice(0, 120) : null;
    // Cartão trocado pelo link de renovação: o Checkout cancela a assinatura
    // antiga da Asaas depois que a nova é paga, e o `cancelada` da antiga pode
    // chegar ANTES do `criada` da nova — quando chega, ela ainda é a "de agora"
    // e a renovação fica marcada como cancelada. Dinheiro entrando por OUTRA
    // assinatura da Asaas é a prova de que a cobrança continua: a marca sai,
    // para a loja não sumir da vitrine com o cartão novo sendo cobrado.
    const retomada = Boolean(
      a.renovacao_cancelada_em && assinaturaPaga && a.checkout_assinatura && assinaturaPaga !== a.checkout_assinatura,
    );
    await db.query(
      `UPDATE assinaturas_loja SET pago_ate = $2, fim = $3, cobranca_falhou_em = NULL,
              checkout_assinatura = COALESCE($4, checkout_assinatura),
              checkout_documento = COALESCE(checkout_documento, $5),
              renovacao_cancelada_em = CASE WHEN $6 THEN NULL ELSE renovacao_cancelada_em END
        WHERE id = $1`,
      [a.id, pagoAte, fimFinal, assinaturaPaga, doc.length === 11 || doc.length === 14 ? doc : null, retomada],
    );
    if (retomada) {
      await repo().registrarEvento(
        db,
        a.loja_id,
        'renovacao_retomada',
        { assinatura_id: a.id, motivo: 'cartão trocado: a assinatura nova da Asaas foi paga', charge_id: chargeId },
        autorCheckout,
      );
    }
    await repo().registrarEvento(
      db,
      a.loja_id,
      'pagamento',
      { assinatura_id: a.id, origem: 'checkout', charge_id: chargeId, pago_ate: pagoAte, valor: valorPago, meio: MEIO },
      autorCheckout,
    );
    if (Math.abs(valorPago - Number(a.valor_mensal)) >= 0.01) {
      await repo().registrarEvento(
        db,
        a.loja_id,
        'pagamento_valor_divergente',
        { assinatura_id: a.id, charge_id: chargeId, cobrado: valorPago, plano: Number(a.valor_mensal) },
        autorCheckout,
      );
    }
    const { rows: loja } = await db.query('SELECT status FROM lojas WHERE id = $1 FOR UPDATE', [a.loja_id]);
    if (loja[0]?.status === 'aguardando_pagamento') {
      await repo().trocarStatus(db, a.loja_id, 'aguardando_pagamento', 'ativa', null, autorCheckout);
    }
    return { registrado: true, estendido: true, pago_ate: pagoAte };
  });
}

// Estorno total ou contestação de um ciclo: o `pago_ate` volta ao ciclo
// anterior (ou a nada) — a loja sai da vitrine se o ciclo estornado era o que
// a cobria. O pagamento fica no histórico (registro contábil imutável).
async function desfazerCiclo(db, a, chargeId) {
  const { rows: pag } = await db.query('SELECT id FROM assinaturas_loja_pagamentos WHERE charge_id = $1', [chargeId]);
  if (!pag[0]) return false;
  const { rows: antes } = await db.query(
    'SELECT max(pago_ate) AS pago_ate FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1 AND id < $2',
    [a.id, pag[0].id],
  );
  const pagoAte = antes[0].pago_ate ? diaTexto(antes[0].pago_ate) : null;
  const base = pagoAte
    ? somarDias(pagoAte, a.dias_tolerancia)
    : a.teste_ate
      ? diaTexto(a.teste_ate)
      : diaTexto(a.inicio);
  const fim = base < diaTexto(a.inicio) ? diaTexto(a.inicio) : base;
  await db.query('UPDATE assinaturas_loja SET pago_ate = $2, fim = $3 WHERE id = $1', [a.id, pagoAte, fim]);
  return true;
}

// ------------------------------------------------------------------ webhook
const EVENTOS_QUE_CREDITAM = new Set(['criada', 'cobranca_confirmada']);
const diaDoEvento = (payload) => {
  const t = payload.ocorridoEm ? new Date(payload.ocorridoEm) : new Date();
  return hojeComercial(Number.isNaN(t.getTime()) ? new Date() : t);
};

// Chamado pelo processador da inbox da Core (src/financeiro/webhook-inbox.js)
// quando o `planoId` é de loja. Lançar = a inbox tenta de novo; retornar =
// tratado (inclusive "ignorado", que é a resposta a evento desconhecido).
async function processarWebhook(payload) {
  if (payload?.tipo !== 'assinatura' || !ehDaLoja(payload.planoId)) return { ignorado: 'formato' };
  const a = await assinaturaComLoja('s.checkout_id = $1', payload.planoId);
  if (!a) {
    console.error('webhook de loja: assinatura não encontrada para o planoId recebido');
    return { ignorado: 'assinatura não encontrada' };
  }
  // A chave do Checkout é planoId + documento: documento diferente do que o
  // pagador já confirmou não credita nada (fica no histórico para o Admin).
  const doc = soDigitos(payload.documento);
  if (a.checkout_documento && doc && doc !== a.checkout_documento) {
    await repo().registrarEvento(
      pool,
      a.loja_id,
      'checkout_documento_divergente',
      { assinatura_id: a.id, evento: String(payload.evento || '').slice(0, 60) },
      autorCheckout,
    );
    return { ignorado: 'documento divergente' };
  }

  if (EVENTOS_QUE_CREDITAM.has(payload.evento)) {
    let chargeId = payload.chargeId;
    let valor = payload.valor;
    if (!chargeId) {
      // v2 sempre traz o chargeId nesses eventos; sem ele, a conciliação
      // (API.md 5.3) diz qual cobrança entrou. Sem resposta: tenta de novo.
      const estado = await sanCheckout().consultarAssinatura(a.checkout_id, doc || documentoDe(a));
      if (estado?.ultimaCobranca?.status !== 'confirmado') throw new Error('ciclo sem chargeId e sem confirmação');
      chargeId = estado.ultimaCobranca.chargeId;
      valor = estado.ultimaCobranca.valorCobrado ?? valor;
    }
    return creditarCiclo(a.checkout_id, {
      chargeId,
      valor,
      dia: diaDoEvento(payload),
      assinaturaAsaas: payload.assinaturaId,
      documento: doc,
    });
  }

  // Os outros avisos: uma vez por fato (eventoId), na mesma transação do efeito.
  const chave =
    `${payload.evento}|${payload.eventoId || `${payload.chargeId || ''}|${payload.assinaturaId || ''}`}`.slice(0, 300);
  let avisarFalha = false;
  const r = await repo().emTransacao(async (db) => {
    const { rowCount } = await db.query(
      `INSERT INTO lojas_checkout_eventos (chave, assinatura_id, evento, charge_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (chave) DO NOTHING`,
      [
        chave,
        a.id,
        String(payload.evento || 'desconhecido').slice(0, 60),
        payload.chargeId ? String(payload.chargeId).slice(0, 120) : null,
      ],
    );
    if (!rowCount) return { repetido: true };
    const { rows } = await db.query('SELECT * FROM assinaturas_loja WHERE id = $1 FOR UPDATE', [a.id]);
    const atual = rows[0];
    // Aviso de uma assinatura da Asaas que não é a de agora (a antiga, trocada
    // pelo link de cartão novo): só histórico.
    const outraAssinatura =
      payload.assinaturaId && atual.checkout_assinatura && payload.assinaturaId !== atual.checkout_assinatura;
    switch (payload.evento) {
      case 'cobranca_falhou':
        if (outraAssinatura) return { ignorado: 'assinatura antiga' };
        await db.query('UPDATE assinaturas_loja SET cobranca_falhou_em = now() WHERE id = $1', [a.id]);
        await repo().registrarEvento(
          db,
          a.loja_id,
          'cobranca_falhou',
          { assinatura_id: a.id, charge_id: payload.chargeId ?? null },
          autorCheckout,
        );
        avisarFalha = true;
        return { aplicado: 'falhou' };
      case 'cancelada':
        if (outraAssinatura) return { ignorado: 'assinatura antiga' };
        // Pop-up de assinatura nova fechada sem pagar também chega como
        // `cancelada` (API.md 4.3.5): sem nada pago, não há o que encerrar.
        if (!atual.checkout_assinatura && !atual.pago_ate) {
          await repo().registrarEvento(db, a.loja_id, 'checkout_desistencia', { assinatura_id: a.id }, autorCheckout);
          return { aplicado: 'desistencia' };
        }
        await marcarRenovacaoCancelada(a.id, autorCheckout, 'cancelada no Checkout', db);
        return { aplicado: 'cancelada' };
      case 'cobranca_estornada':
      case 'cobranca_contestada': {
        const total = payload.evento === 'cobranca_contestada' || payload.statusFinanceiro === 'estornado';
        const desfeito = total && payload.chargeId ? await desfazerCiclo(db, atual, payload.chargeId) : false;
        await repo().registrarEvento(
          db,
          a.loja_id,
          payload.evento,
          { assinatura_id: a.id, charge_id: payload.chargeId ?? null, parcial: !total, ciclo_desfeito: desfeito },
          autorCheckout,
        );
        return { aplicado: payload.evento };
      }
      default:
        // plano_trocado, troca_revertida (a loja não troca plano pelo Checkout)
        // e evento novo: só histórico. Desconhecido nunca é erro (API.md 4.3).
        await repo().registrarEvento(
          db,
          a.loja_id,
          'checkout_aviso',
          { assinatura_id: a.id, evento: String(payload.evento || '').slice(0, 60) },
          autorCheckout,
        );
        return { ignorado: 'evento sem efeito' };
    }
  });
  if (avisarFalha) await avisos().avisarCobrancaFalhou(a.id, payload.chargeId);
  return r;
}

// ------------------------------------------------------------------ conciliação
// Segunda camada (API.md 5.3 — "ausência de notificação nunca significa
// pago"): de hora em hora, junto da retenção, as assinaturas de loja em que
// um pagamento pode ter acontecido sem o aviso chegar:
//   · checkout aberto nos últimos 3 dias e nada pago ainda;
//   · renovação do mês: o último dia pago é ontem, hoje ou está na tolerância;
//   · renovação marcada cancelada nos últimos 3 dias — se foi o `cancelada`
//     da assinatura antiga numa troca de cartão e o aviso da nova se perdeu,
//     a consulta acha o ciclo da nova e `creditarCiclo` desfaz a marca.
// No máximo 30 por volta, em ordem aleatória (com mais de 30 elegíveis, uma
// ordem fixa conferiria sempre as mesmas e deixaria as outras de fora). Erro
// numa não para as outras.
async function conciliar(agora = new Date()) {
  if (!ativo() || !configurado()) return { conferidas: 0, creditadas: 0 };
  const hoje = hojeComercial(agora);
  const { rows } = await pool.query(
    `SELECT s.*, l.documento FROM assinaturas_loja s JOIN lojas l ON l.id = s.loja_id
      WHERE s.status = 'ativa' AND s.checkout_id IS NOT NULL AND l.anonimizada_em IS NULL
        AND ((s.pago_ate IS NULL AND EXISTS (SELECT 1 FROM lojas_eventos e WHERE e.loja_id = s.loja_id
                AND e.acao = 'checkout_iniciado' AND e.ocorrido_em > now() - interval '3 days'))
          OR (s.checkout_assinatura IS NOT NULL AND s.renovacao_cancelada_em IS NULL
              AND s.pago_ate BETWEEN $1::date - 1 - s.dias_tolerancia AND $1::date + 1)
          OR (s.checkout_assinatura IS NOT NULL AND s.renovacao_cancelada_em > now() - interval '3 days'))
      ORDER BY random() LIMIT 30`,
    [hoje],
  );
  let creditadas = 0;
  for (const a of rows) {
    try {
      const estado = await sanCheckout().consultarAssinatura(a.checkout_id, documentoDe(a));
      const ultima = estado?.ultimaCobranca;
      if (ultima?.status === 'confirmado' && ultima.chargeId) {
        const r = await creditarCiclo(a.checkout_id, {
          chargeId: ultima.chargeId,
          valor: ultima.valorCobrado,
          dia: ultima.criadoEm ? hojeComercial(new Date(ultima.criadoEm)) : hoje,
          assinaturaAsaas: estado.assinaturaId,
          documento: estado.documento,
        });
        if (r.estendido) creditadas++;
      }
      if (estado?.status === 'cancelada' && a.checkout_assinatura && !a.renovacao_cancelada_em) {
        await marcarRenovacaoCancelada(a.id, autorCheckout, 'cancelada no Checkout (conciliação)');
      }
    } catch (err) {
      console.error(`conciliação da assinatura de loja ${a.id}: ${String(err.message).slice(0, 200)}`);
    }
  }
  return { conferidas: rows.length, creditadas };
}

module.exports = {
  PREFIXO,
  ehDaLoja,
  configurado,
  respostaPlano,
  linkAssinar,
  linkRenovar,
  iniciarAssinatura,
  linkDoCartao,
  cancelarRenovacao,
  cancelarNaFonte,
  cancelarNoCheckout,
  marcarRenovacaoCancelada,
  creditarCiclo,
  processarWebhook,
  conciliar,
};
