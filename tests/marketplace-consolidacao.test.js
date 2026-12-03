require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const session = require('express-session');

// Marketplace — consolidação final (pedido do dono de 03/12/2026, migration
// 129). Modelo comercial único: 3 planos mensais (Start R$29 / Essencial R$69
// / Pro R$99), só cartão, pelo San Checkout, com 3 dias grátis SEM cartão a
// partir da aprovação do Admin. Sem a assinatura paga no fim do teste — ou
// com o cartão recusado / renovação cancelada, passada a tolerância — a loja
// sai da vitrine sozinha. Cobre:
//   1. teste grátis, pagamento no cartão (webhook idempotente) e bloqueio;
//   2. GET /plano/loja-… para o Checkout (chave, valor, isolamento);
//   3. recusa, cancelamento, estorno e conciliação;
//   4. troca de plano antes do pagamento e "assinar de novo" depois;
//   5. limites 3 / 10 / ilimitado e ordem da vitrine pelo destaque;
//   6. o ponto completo (duração, horários, WhatsApp, fotos) e o card da loja
//      na página do produto; métricas do Pro;
//   7. Home: a seção do Marketplace e os cards dos planos;
//   8. nada da Mostraí Core muda.
//
// Nenhuma chamada sai para o Checkout de verdade: as funções da Core que
// falam com ele são trocadas por dublês dentro de cada teste.

process.env.MARKETPLACE_ATIVO = '1';
process.env.SAN_CHECKOUT_KEY = 'chave-de-teste-consolidacao';
process.env.SAN_CHECKOUT_CONTRATANTE_ID = 'mostrai';
process.env.SAN_CHECKOUT_BASE_URL = 'https://checkout.exemplo';
process.env.SAN_CHECKOUT_API_URL = 'https://api.checkout.exemplo';

const sufixo = () => randomUUID().slice(0, 8);
const ADMIN = { operador: 'admin-teste', operadorAccess: null };
const DONA = { operador: 'conta-teste', operadorAccess: null };
const RAIZ = path.join(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
const DIA = 86400000;
const daqui = (dias) => new Date(Date.now() + dias * DIA);

const pool = require('../src/db/pool');
const lojas = require('../src/lojas/repository');
const checkout = require('../src/lojas/checkout');
const sanCheckout = require('../src/financeiro/san-checkout');
const inbox = require('../src/financeiro/webhook-inbox');
const anunciantesRepo = require('../src/anunciantes/repository');
const { hojeComercial, somarDias, diaTexto } = require('../src/lib/vigencia');

test.after(async () => {
  await require('../src/lib/eventos').aguardarGravacoes();
  await pool.end();
});

const CNPJ = '11.222.333/0001-81';
const CNPJ_DIGITOS = '11222333000181';

async function novaConta() {
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Consolidação ${sufixo()}`,
    cpf_cnpj: randomUUID().replace(/-/g, '').slice(0, 11),
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `consolidacao-${randomUUID()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
  });
  return anunciantesRepo.buscarPorId(conta.id);
}

const CANDIDATURA = (extra = {}) => ({
  nome: `Painéis ${sufixo()}`,
  documento: CNPJ,
  razao_social: 'Painéis Consolidação Ltda',
  whatsapp: '(16) 99999-0000',
  email: 'loja@example.com',
  cidade: 'Matão',
  uf: 'SP',
  plano_loja_id: 'start',
  ...extra,
});

// Loja aprovada no plano escolhido, com os 3 dias grátis (sem pagamento).
async function lojaEmTeste(plano = 'start', extra = {}, agora = new Date()) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA({ plano_loja_id: plano, ...extra }));
  const ap = await lojas.aprovarCandidatura(cand.id, { inicio: hojeComercial(agora) }, ADMIN, agora);
  return { conta, lojaId: cand.id, slug: ap.slug, assinatura: ap.assinatura, aprovacao: ap };
}

const ESPACO = (slug, extra = {}) => ({
  slug,
  nome: `Ponto ${slug}`,
  tipo: 'painel_led',
  cidade: 'Matão',
  uf: 'SP',
  status: 'publicado',
  ...extra,
});

async function publicar(lojaId, dados) {
  const e = await lojas.criarEspaco(lojaId, dados, ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  return e;
}

const naVitrine = async (slugLoja, agora = new Date()) =>
  (await lojas.vitrine({}, agora)).some((e) => e.loja_slug === slugLoja);

const lerAssinatura = async (id) => (await pool.query('SELECT * FROM assinaturas_loja WHERE id = $1', [id])).rows[0];

// O aviso como a inbox da Core entrega (processador por tipo).
const aviso = (a, evento, extra = {}) =>
  inbox.processadores.assinatura({
    versao: 2,
    tipo: 'assinatura',
    eventoId: randomUUID(),
    ocorridoEm: new Date().toISOString(),
    evento,
    planoId: a.checkout_id,
    documento: CNPJ_DIGITOS,
    ...extra,
  });

// Troca uma função da Core por um dublê enquanto `fn` roda.
async function comDuble(modulo, nome, duble, fn) {
  const original = modulo[nome];
  modulo[nome] = duble;
  try {
    return await fn();
  } finally {
    modulo[nome] = original;
  }
}

async function subirApp(montar) {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'teste-consolidacao', resave: false, saveUninitialized: false }));
  app.use((req, _res, proximo) => {
    if (req.headers['x-admin'] === '1') {
      req.session.isAdmin = true;
      req.session.adminUsuario = 'admin-teste';
    }
    if (req.headers['x-conta']) req.session.anuncianteId = Number(req.headers['x-conta']);
    proximo();
  });
  montar(app);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ erro: err.message }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const chamar = async (metodo, caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        ...cabecalhos,
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  return { chamar, fechar: () => new Promise((r) => server.close(r)) };
}

// ===========================================================================
// 1. Teste grátis, cartão e bloqueio automático.
test('os 3 planos oficiais: mensais, R$29/69/99, limites 3/10/ilimitado, destaque 1/2/3 e 3 dias grátis', async () => {
  const planos = await lojas.listarPlanosPublicos();
  const porId = Object.fromEntries(planos.map((p) => [p.id, p]));
  for (const [id, valor, limite, nivel] of [
    ['start', 29, 3, 1],
    ['essencial', 69, 10, 2],
    ['pro', 99, null, 3],
  ]) {
    const p = porId[id];
    assert.ok(p, `plano ${id} publicado`);
    assert.strictEqual(p.modalidade, 'mensal');
    assert.strictEqual(Number(p.valor_mensal), valor);
    assert.strictEqual(p.limite_espacos, limite);
    assert.strictEqual(Number(p.nivel_destaque), nivel);
    assert.strictEqual(p.dias_teste, 3);
  }
  // "Por taxa" e "Anual+" não aparecem para contratação nova.
  assert.ok(planos.every((p) => p.modalidade === 'mensal'));
});

test('aprovação → 3 dias grátis sem cartão: na vitrine até o 3º dia; no 4º sai sozinha (teste_encerrado)', async () => {
  const { lojaId, slug, assinatura: a, aprovacao } = await lojaEmTeste('start');
  assert.strictEqual(aprovacao.status, 'ativa', 'plano com teste: a loja fica ativa na hora');
  const hoje = hojeComercial();
  assert.strictEqual(diaTexto(a.teste_ate), somarDias(hoje, 2), '3 dias: hoje, amanhã e depois');
  assert.match(a.checkout_id, /^loja-[0-9a-f-]{36}$/);
  assert.strictEqual(a.pago_ate, null);
  await publicar(lojaId, ESPACO(`teste-${sufixo()}`));

  assert.ok(await naVitrine(slug), 'no teste: na vitrine');
  assert.ok(await naVitrine(slug, daqui(2)), 'último dia do teste: ainda na vitrine');
  assert.ok(!(await naVitrine(slug, daqui(3))), 'dia seguinte ao teste: fora da vitrine, sem cobrança');

  const f = await lojas.ficha(lojaId);
  assert.strictEqual(f.situacao, 'na_vitrine');
  assert.strictEqual(f.cobranca.em_teste, true);
  assert.strictEqual(f.cobranca.teste_dias_restantes, 3);
  assert.strictEqual(f.cobranca.pode_assinar, true);
  const depois = await lojas.ficha(lojaId, daqui(3));
  assert.strictEqual(depois.situacao, 'teste_encerrado');
  assert.strictEqual(depois.cobranca.teste_encerrado, true);
  assert.strictEqual(depois.cobranca.pode_assinar, true, 'pode assinar depois do teste para voltar');
  // Nenhum pagamento foi criado sozinho.
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1',
    [a.id],
  );
  assert.strictEqual(rows[0].n, 0);
});

test('o teste grátis é um só por loja: assinar de novo não ganha outro', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('start');
  // Pagou (1º ciclo), cancelou, e o mês acabou.
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: `sub_${sufixo()}`, valor: 29 });
  await checkout.marcarRenovacaoCancelada(a.id, DONA, 'teste');
  const fim = diaTexto((await lerAssinatura(a.id)).fim);
  const depois = new Date(`${somarDias(fim, 1)}T15:00:00Z`);
  const nova = await lojas.assinarDeNovo(lojaId, 'essencial', DONA, depois);
  assert.strictEqual(nova.teste_ate, null, 'sem teste na segunda assinatura');
  assert.match(nova.checkout_id, /^loja-/, 'a nova assinatura vai para o cartão');
  assert.notStrictEqual(nova.checkout_id, a.checkout_id);
  assert.strictEqual(nova.plano_loja_id, 'essencial');
  assert.strictEqual(Number(nova.valor_mensal), 69);
});

test('assinatura no cartão: "criada" credita 1 mês uma vez por chargeId; loja fica na vitrine depois do teste', async () => {
  const { lojaId, slug, assinatura: a } = await lojaEmTeste('essencial');
  await publicar(lojaId, ESPACO(`cartao-${sufixo()}`));
  const chargeId = `ch_${sufixo()}`;
  const r1 = await aviso(a, 'criada', { chargeId, assinaturaId: 'sub_consolidacao', valor: 69 });
  assert.strictEqual(r1.estendido, true);
  const r2 = await aviso(a, 'criada', { chargeId, assinaturaId: 'sub_consolidacao', valor: 69 });
  assert.strictEqual(r2.repetido, true, 'reentrega do mesmo chargeId não credita de novo');
  const r3 = await aviso(a, 'cobranca_confirmada', { chargeId, assinaturaId: 'sub_consolidacao', valor: 69 });
  assert.strictEqual(r3.repetido, true, 'mesmo ciclo em outro evento: não credita de novo');

  const atual = await lerAssinatura(a.id);
  const hoje = hojeComercial();
  assert.strictEqual(diaTexto(atual.pago_ate), lojas.fimDoContrato(hoje, 1), 'um mês a partir do pagamento');
  assert.strictEqual(atual.checkout_assinatura, 'sub_consolidacao');
  assert.strictEqual(atual.checkout_documento, CNPJ_DIGITOS);
  const { rows: pags } = await pool.query(
    'SELECT origem, charge_id, valor FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1',
    [a.id],
  );
  assert.deepStrictEqual(
    pags.map((p) => [p.origem, p.charge_id, Number(p.valor)]),
    [['checkout', chargeId, 69]],
  );
  assert.ok(await naVitrine(slug, daqui(5)), 'pago: segue na vitrine depois do teste');
  const f = await lojas.ficha(lojaId);
  assert.strictEqual(f.cobranca.no_cartao, true);
  assert.strictEqual(f.cobranca.pode_assinar, false);
  assert.strictEqual(f.cobranca.pode_cancelar, true);
  assert.strictEqual(f.cobranca.proxima_cobranca, somarDias(diaTexto(atual.pago_ate), 1));

  // O 2º ciclo começa no dia seguinte ao último pago (sem buraco nem sobreposição).
  const amanhaDoFim = new Date(`${diaTexto(atual.pago_ate)}T15:00:00Z`);
  await aviso(a, 'cobranca_confirmada', {
    chargeId: `ch_${sufixo()}`,
    assinaturaId: 'sub_consolidacao',
    valor: 69,
    ocorridoEm: amanhaDoFim.toISOString(),
  });
  const ciclo2 = await lerAssinatura(a.id);
  assert.strictEqual(
    diaTexto(ciclo2.pago_ate),
    lojas.fimDoContrato(somarDias(diaTexto(atual.pago_ate), 1), 1),
    'o 2º mês emenda no 1º',
  );
});

test('loja sem teste (plano com 0 dias): aprovada fica aguardando o cartão; o 1º pagamento libera', async () => {
  const id = `sem-teste-${sufixo()}`;
  await lojas.criarPlano({
    id,
    nome: 'Sem teste',
    modalidade: 'mensal',
    prazo_meses: 1,
    valor_mensal: 50,
    nivel_destaque: 1,
    limite_espacos: 3,
    dias_teste: 0,
  });
  try {
    const { lojaId, slug, assinatura: a, aprovacao } = await lojaEmTeste(id);
    assert.strictEqual(aprovacao.status, 'aguardando_pagamento');
    assert.strictEqual(a.teste_ate, null);
    assert.ok(!(await naVitrine(slug)));
    await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: `sub_${sufixo()}`, valor: 50 });
    const { rows } = await pool.query('SELECT status FROM lojas WHERE id = $1', [lojaId]);
    assert.strictEqual(rows[0].status, 'ativa', 'o pagamento no cartão ativa a loja sem o Admin');
  } finally {
    await pool.query('UPDATE planos_loja SET ativo = false WHERE id = $1', [id]);
  }
});

test('cartão recusado: avisa a dona, a loja segue na tolerância e depois sai da vitrine (inadimplente)', async () => {
  const { lojaId, slug, assinatura: a } = await lojaEmTeste('start');
  await publicar(lojaId, ESPACO(`recusa-${sufixo()}`));
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_recusa', valor: 29 });
  const paga = await lerAssinatura(a.id);
  const eventoId = randomUUID();
  const r = await aviso(a, 'cobranca_falhou', { eventoId, chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_recusa' });
  assert.strictEqual(r.aplicado, 'falhou');
  const repetido = await aviso(a, 'cobranca_falhou', { eventoId, assinaturaId: 'sub_recusa' });
  assert.strictEqual(repetido.repetido, true, 'mesmo eventoId: uma vez só');
  assert.ok((await lerAssinatura(a.id)).cobranca_falhou_em);
  const f = await lojas.ficha(lojaId);
  assert.strictEqual(f.cobranca.cobranca_falhou, true);
  assert.strictEqual(f.cobranca.pode_atualizar_cartao, true);
  // O e-mail com o link de troca de cartão foi para a fila.
  const { rows: mails } = await pool.query(
    "SELECT count(*)::int AS n FROM lojas_eventos WHERE loja_id = $1 AND acao = 'cobranca_falhou'",
    [lojaId],
  );
  assert.strictEqual(mails[0].n, 1);

  const pagoAte = diaTexto(paga.pago_ate);
  const tol = paga.dias_tolerancia;
  const dentro = new Date(`${somarDias(pagoAte, tol)}T15:00:00Z`);
  const fora = new Date(`${somarDias(pagoAte, tol + 1)}T15:00:00Z`);
  assert.ok(await naVitrine(slug, dentro), 'na tolerância: segue na vitrine');
  assert.ok(!(await naVitrine(slug, fora)), 'passada a tolerância sem pagamento: fora');
  assert.strictEqual((await lojas.ficha(lojaId, fora)).situacao, 'inadimplente');

  // Link de troca de cartão: o do Checkout com o token `renovar` da Core.
  const link = await checkout.linkDoCartao(lojaId);
  assert.match(link.checkoutUrl, new RegExp(`assinatura=${a.checkout_id}.*&renovar=`));
});

test('cancelamento: pop-up fechado sem pagar não encerra nada; cancelada depois de paga vale até o fim do mês pago', async () => {
  const { lojaId, slug, assinatura: a } = await lojaEmTeste('start');
  await publicar(lojaId, ESPACO(`cancela-${sufixo()}`));
  const desistiu = await aviso(a, 'cancelada', {});
  assert.strictEqual(desistiu.aplicado, 'desistencia');
  assert.strictEqual((await lerAssinatura(a.id)).renovacao_cancelada_em, null);

  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_cancela', valor: 29 });
  // Aviso de uma assinatura antiga da Asaas (trocada pelo link de cartão): só histórico.
  const antiga = await aviso(a, 'cancelada', { assinaturaId: 'sub_outra' });
  assert.strictEqual(antiga.ignorado, 'assinatura antiga');
  const r = await aviso(a, 'cancelada', { assinaturaId: 'sub_cancela' });
  assert.strictEqual(r.aplicado, 'cancelada');
  const atual = await lerAssinatura(a.id);
  assert.ok(atual.renovacao_cancelada_em);
  assert.strictEqual(diaTexto(atual.fim), diaTexto(atual.pago_ate), 'sem tolerância depois do cancelamento');
  const pagoAte = diaTexto(atual.pago_ate);
  assert.ok(await naVitrine(slug, new Date(`${pagoAte}T15:00:00Z`)));
  assert.ok(!(await naVitrine(slug, new Date(`${somarDias(pagoAte, 1)}T15:00:00Z`))));
  // Cancelada: o Checkout não cobra mais (GET /plano some).
  assert.strictEqual(await checkout.respostaPlano(a.checkout_id), null);
});

// Revisão do PR #174: na troca de cartão (link `renovar`), o Checkout cancela
// a assinatura antiga da Asaas depois que a nova é paga — e o `cancelada` da
// antiga pode chegar antes do `criada` da nova.
test('troca de cartão fora de ordem: o pagamento da assinatura nova desfaz a renovação cancelada', async () => {
  const { lojaId, slug, assinatura: a } = await lojaEmTeste('start');
  await publicar(lojaId, ESPACO(`troca-${sufixo()}`));
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_velha', valor: 29 });
  // O `cancelada` da antiga chega primeiro: ainda é a "de agora", marca.
  const cancelou = await aviso(a, 'cancelada', { assinaturaId: 'sub_velha' });
  assert.strictEqual(cancelou.aplicado, 'cancelada');
  assert.ok((await lerAssinatura(a.id)).renovacao_cancelada_em);
  assert.strictEqual(await checkout.respostaPlano(a.checkout_id), null);

  // O `criada` da nova: dinheiro por OUTRA assinatura da Asaas — a marca sai.
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_nova', valor: 29 });
  const atual = await lerAssinatura(a.id);
  assert.strictEqual(atual.renovacao_cancelada_em, null);
  assert.strictEqual(atual.checkout_assinatura, 'sub_nova');
  assert.strictEqual(
    diaTexto(atual.fim),
    somarDias(diaTexto(atual.pago_ate), atual.dias_tolerancia),
    'tolerância de volta',
  );
  assert.ok(await naVitrine(slug, new Date(`${somarDias(diaTexto(atual.pago_ate), 1)}T15:00:00Z`)));
  assert.ok(await checkout.respostaPlano(a.checkout_id), 'o Checkout volta a poder cobrar');
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM lojas_eventos WHERE loja_id = $1 AND acao = 'renovacao_retomada'",
    [lojaId],
  );
  assert.strictEqual(rows[0].n, 1);
  // Um `cancelada` atrasado da antiga agora é só histórico.
  const atrasado = await aviso(a, 'cancelada', { assinaturaId: 'sub_velha' });
  assert.strictEqual(atrasado.ignorado, 'assinatura antiga');
  assert.strictEqual((await lerAssinatura(a.id)).renovacao_cancelada_em, null);
});

test('renovação cancelada de verdade: ciclo da MESMA assinatura não desfaz a marca', async () => {
  const { assinatura: a } = await lojaEmTeste('start');
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_mesma', valor: 29 });
  await aviso(a, 'cancelada', { assinaturaId: 'sub_mesma' });
  // Uma cobrança que entrou antes do cancelamento e chegou depois.
  await aviso(a, 'cobranca_confirmada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_mesma', valor: 29 });
  assert.ok((await lerAssinatura(a.id)).renovacao_cancelada_em);
  assert.strictEqual(await checkout.respostaPlano(a.checkout_id), null);
});

test('troca de cartão com o aviso da assinatura nova perdido: a conciliação acha o ciclo e desfaz a marca', async () => {
  const { assinatura: a } = await lojaEmTeste('start');
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_antiga_c', valor: 29 });
  await aviso(a, 'cancelada', { assinaturaId: 'sub_antiga_c' });
  const chargeId = `ch_${sufixo()}`;
  await comDuble(
    sanCheckout,
    'consultarAssinatura',
    async (planoId) =>
      planoId === a.checkout_id
        ? {
            status: 'ativa',
            assinaturaId: 'sub_nova_c',
            documento: CNPJ_DIGITOS,
            ultimaCobranca: { chargeId, status: 'confirmado', valorCobrado: 29, criadoEm: new Date().toISOString() },
          }
        : null,
    () => checkout.conciliar(),
  );
  const atual = await lerAssinatura(a.id);
  assert.strictEqual(atual.renovacao_cancelada_em, null);
  assert.strictEqual(atual.checkout_assinatura, 'sub_nova_c');
});

test('CNPJ alfanumérico: o cartão é recusado antes (o Checkout só trabalha com dígitos)', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('start', { documento: '12.ABC.345/01DE-35' });
  await assert.rejects(
    checkout.iniciarAssinatura(lojaId, DONA),
    (e) => e.status === 409 && /CNPJ com letras/.test(e.message),
  );
  assert.strictEqual(await checkout.respostaPlano(a.checkout_id), null, 'GET /plano não cobra com documento truncado');
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM lojas_eventos WHERE loja_id = $1 AND acao = 'checkout_iniciado'",
    [lojaId],
  );
  assert.strictEqual(rows[0].n, 0);
});

test('cancelar renovação pela dona: cancela no Checkout ANTES de marcar; Checkout recusou = nada muda', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('start');
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_dona', valor: 29 });
  await comDuble(
    sanCheckout,
    'cancelarAssinatura',
    async () => {
      throw new Error('Checkout fora do ar');
    },
    async () => {
      await assert.rejects(checkout.cancelarRenovacao(lojaId, DONA), /fora do ar/);
    },
  );
  assert.strictEqual((await lerAssinatura(a.id)).renovacao_cancelada_em, null);
  const chamadas = [];
  await comDuble(
    sanCheckout,
    'cancelarAssinatura',
    async (planoId, documento) => {
      chamadas.push([planoId, documento]);
      return { cancelada: true };
    },
    async () => {
      const r = await checkout.cancelarRenovacao(lojaId, DONA);
      assert.ok(r.fim);
    },
  );
  assert.deepStrictEqual(chamadas, [[a.checkout_id, CNPJ_DIGITOS]]);
  assert.ok((await lerAssinatura(a.id)).renovacao_cancelada_em);
});

test('estorno total desfaz o ciclo (a loja volta ao fim do teste); estorno parcial só registra', async () => {
  const { lojaId, slug, assinatura: a } = await lojaEmTeste('start');
  await publicar(lojaId, ESPACO(`estorno-${sufixo()}`));
  const chargeId = `ch_${sufixo()}`;
  await aviso(a, 'criada', { chargeId, assinaturaId: 'sub_estorno', valor: 29 });
  assert.ok(await naVitrine(slug, daqui(10)));
  const parcial = await aviso(a, 'cobranca_estornada', {
    chargeId,
    assinaturaId: 'sub_estorno',
    statusFinanceiro: 'estornado_parcial',
  });
  assert.strictEqual(parcial.aplicado, 'cobranca_estornada');
  assert.ok((await lerAssinatura(a.id)).pago_ate, 'parcial: o ciclo continua');
  await aviso(a, 'cobranca_estornada', { chargeId, assinaturaId: 'sub_estorno', statusFinanceiro: 'estornado' });
  const atual = await lerAssinatura(a.id);
  assert.strictEqual(atual.pago_ate, null);
  assert.strictEqual(diaTexto(atual.fim), diaTexto(atual.teste_ate));
  assert.ok(!(await naVitrine(slug, daqui(10))), 'sem o ciclo estornado: fora da vitrine depois do teste');
});

test('documento diferente do que o pagador confirmou: nada é creditado', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('start');
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_doc', valor: 29 });
  const antes = await lerAssinatura(a.id);
  const r = await aviso(a, 'cobranca_confirmada', {
    chargeId: `ch_${sufixo()}`,
    assinaturaId: 'sub_doc',
    documento: '52998224725',
  });
  assert.strictEqual(r.ignorado, 'documento divergente');
  assert.strictEqual(diaTexto((await lerAssinatura(a.id)).pago_ate), diaTexto(antes.pago_ate));
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM lojas_eventos WHERE loja_id = $1 AND acao = 'checkout_documento_divergente'",
    [lojaId],
  );
  assert.strictEqual(rows[0].n, 1);
});

test('conciliação: pagamento sem aviso (webhook perdido) é creditado pela consulta ao Checkout', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('pro');
  const { checkoutUrl } = await checkout.iniciarAssinatura(lojaId, DONA);
  assert.ok(checkoutUrl.startsWith('https://checkout.exemplo/index.html?c=mostrai&assinatura=loja-'));
  assert.ok(checkoutUrl.includes(a.checkout_id));
  const chargeId = `ch_${sufixo()}`;
  const consultadas = [];
  await comDuble(
    sanCheckout,
    'consultarAssinatura',
    async (planoId, documento) => {
      consultadas.push(planoId);
      if (planoId !== a.checkout_id) return null;
      assert.strictEqual(documento, CNPJ_DIGITOS);
      return {
        status: 'ativa',
        assinaturaId: 'sub_conciliada',
        ultimaCobranca: { chargeId, status: 'confirmado', valorCobrado: 99, criadoEm: new Date().toISOString() },
      };
    },
    async () => {
      await checkout.conciliar();
      await checkout.conciliar(); // a segunda volta não credita de novo
    },
  );
  assert.ok(consultadas.includes(a.checkout_id));
  assert.ok(
    consultadas.every((id) => id.startsWith('loja-')),
    'a conciliação da loja só consulta ids de loja',
  );
  const atual = await lerAssinatura(a.id);
  assert.strictEqual(diaTexto(atual.pago_ate), lojas.fimDoContrato(hojeComercial(), 1));
  assert.strictEqual(atual.checkout_assinatura, 'sub_conciliada');
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1',
    [a.id],
  );
  assert.strictEqual(rows[0].n, 1);
});

// ===========================================================================
// 2. GET /plano para o Checkout, e o isolamento da Core.
test('GET /plano/loja-…: exige a chave; devolve o plano da loja (valor do contrato, MONTHLY, pagador)', async () => {
  const financeiro = require('../src/financeiro/routes');
  const app = await subirApp((a) => a.use(financeiro.router));
  try {
    const { assinatura: a } = await lojaEmTeste('essencial');
    const sem = await app.chamar('GET', `/plano/${a.checkout_id}`);
    assert.strictEqual(sem.status, 401);
    const chave = { 'X-Checkout-Key': process.env.SAN_CHECKOUT_KEY };
    const r = await app.chamar('GET', `/plano/${a.checkout_id}`, null, chave);
    assert.strictEqual(r.status, 200, JSON.stringify(r.corpo));
    assert.strictEqual(r.corpo.planoId, a.checkout_id);
    assert.strictEqual(r.corpo.valor, 69);
    assert.strictEqual(r.corpo.ciclo, 'MONTHLY');
    assert.match(r.corpo.nome, /Essencial/);
    assert.strictEqual(r.corpo.pagador.documento, CNPJ_DIGITOS);
    assert.strictEqual(r.corpo.pagador.telefone, '16999990000');
    // Id de loja inventado: 404, sem vazar nada.
    const inventado = await app.chamar('GET', `/plano/loja-${randomUUID()}`, null, chave);
    assert.strictEqual(inventado.status, 404);
    // Marketplace desligado: o Checkout não cobra loja.
    process.env.MARKETPLACE_ATIVO = '0';
    try {
      assert.strictEqual((await app.chamar('GET', `/plano/${a.checkout_id}`, null, chave)).status, 404);
    } finally {
      process.env.MARKETPLACE_ATIVO = '1';
    }
  } finally {
    await app.fechar();
  }
});

test('Core intacta: id da Core (UUID puro) segue para a Core no GET /plano e no webhook; loja- nunca chega lá', async () => {
  const chamadas = { plano: [], webhook: [] };
  await comDuble(
    sanCheckout,
    'montarRespostaPlano',
    async (id) => {
      chamadas.plano.push(id);
      return null;
    },
    async () => {
      const financeiro = require('../src/financeiro/routes');
      const app = await subirApp((a) => a.use(financeiro.router));
      try {
        const chave = { 'X-Checkout-Key': process.env.SAN_CHECKOUT_KEY };
        const core = randomUUID();
        await app.chamar('GET', `/plano/${core}`, null, chave);
        await app.chamar('GET', `/plano/loja-${randomUUID()}`, null, chave);
        assert.deepStrictEqual(chamadas.plano, [core]);
      } finally {
        await app.fechar();
      }
    },
  );
  await comDuble(
    sanCheckout,
    'processarWebhookAssinatura',
    async (p) => {
      chamadas.webhook.push(p.planoId);
      return { ok: true };
    },
    async () => {
      const core = randomUUID();
      await inbox.processadores.assinatura({ tipo: 'assinatura', planoId: core, evento: 'criada' });
      await inbox.processadores.assinatura({ tipo: 'assinatura', planoId: `loja-${randomUUID()}`, evento: 'criada' });
      assert.deepStrictEqual(chamadas.webhook, [core]);
    },
  );
});

test('Core intacta: a migration 129 só mexe em tabela do Marketplace, e as 11 tabelas dele têm RLS', async () => {
  const sql = ler('src/db/migrations/129_marketplace_assinatura_cartao_e_ponto.sql').replace(/--.*$/gm, '');
  const tocadas = new Set(
    [...sql.matchAll(/(?:ALTER TABLE|CREATE TABLE|UPDATE|INSERT INTO|DELETE FROM)\s+(\w+)/gi)].map((m) => m[1]),
  );
  const DO_MARKETPLACE = /^(lojas|lojas_\w+|planos_loja|assinaturas_loja|assinaturas_loja_pagamentos)$/;
  for (const t of tocadas) assert.match(t, DO_MARKETPLACE, `a migration 129 mexe em ${t}`);
  assert.ok(!/DROP\s/i.test(sql), 'nada destrutivo');
  const tabelas = [
    'planos_loja',
    'lojas',
    'assinaturas_loja',
    'assinaturas_loja_pagamentos',
    'lojas_espacos',
    'lojas_espacos_formatos',
    'lojas_espacos_avaliacoes',
    'lojas_contatos',
    'lojas_eventos',
    'lojas_checkout_eventos',
    'lojas_metricas_dia',
  ];
  const { rows } = await pool.query(
    `SELECT relname, relrowsecurity FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
      AND relname = ANY($1)`,
    [tabelas],
  );
  assert.strictEqual(rows.length, 11);
  for (const r of rows) assert.ok(r.relrowsecurity, `RLS em ${r.relname}`);
  // Os planos da Core continuam como estavam (nenhum plano de loja vazou para lá).
  const { rows: core } = await pool.query(
    "SELECT count(*)::int AS n FROM planos WHERE id IN ('start', 'essencial', 'pro')",
  );
  assert.strictEqual(core[0].n, 0);
});

// ===========================================================================
// 3. Troca de plano, limites e destaque.
test('troca de plano pela dona: livre antes do pagamento (cabendo os pontos); depois, só cancelando', async () => {
  const { lojaId, assinatura: a } = await lojaEmTeste('pro');
  for (let i = 0; i < 4; i++)
    await lojas.criarEspaco(lojaId, ESPACO(`troca-${i}-${sufixo()}`, { status: 'rascunho' }), DONA);
  await assert.rejects(lojas.trocarPlanoDaDona(lojaId, 'start', DONA), /até 3 pontos ativos e a loja tem 4/);
  const ess = await lojas.trocarPlanoDaDona(lojaId, 'essencial', DONA);
  assert.strictEqual(ess.plano_loja_id, 'essencial');
  assert.strictEqual(Number(ess.valor_mensal), 69);
  assert.strictEqual(Number(ess.nivel_destaque), 2);
  assert.strictEqual(diaTexto(ess.teste_ate), diaTexto(a.teste_ate), 'trocar de plano não reinicia o teste');
  await assert.rejects(lojas.trocarPlanoDaDona(lojaId, 'anual-qualquer', DONA));
  await aviso(a, 'criada', { chargeId: `ch_${sufixo()}`, assinaturaId: 'sub_troca', valor: 69 });
  await assert.rejects(lojas.trocarPlanoDaDona(lojaId, 'pro', DONA), /cancele a renovação/);
  // Assinar de novo com o mês ainda em curso: recusado.
  await assert.rejects(lojas.assinarDeNovo(lojaId, 'pro', DONA), /em curso/);
});

test('limites dos planos: Start 3, Essencial 10, Pro ilimitado (pontos fora do arquivo)', async () => {
  for (const [plano, limite] of [
    ['start', 3],
    ['essencial', 10],
    ['pro', null],
  ]) {
    const { lojaId } = await lojaEmTeste(plano);
    const n = limite ?? 12;
    for (let i = 0; i < n; i++) {
      await lojas.criarEspaco(lojaId, ESPACO(`lim-${i}-${sufixo()}`, { status: 'rascunho' }), DONA);
    }
    if (limite) {
      await assert.rejects(
        lojas.criarEspaco(lojaId, ESPACO(`lim-x-${sufixo()}`, { status: 'rascunho' }), DONA),
        new RegExp(`até ${limite} espaços ativos`),
        `${plano}: o ${limite + 1}º ponto é recusado`,
      );
    } else {
      assert.strictEqual((await lojas.planoDaLoja(lojaId)).limite_espacos, null);
    }
  }
});

test('vitrine ordenada pelo destaque do plano: Pro → Essencial → Start (também no teste grátis)', async () => {
  const cidade = `Destaque ${sufixo()}`;
  const ordem = [];
  for (const plano of ['start', 'pro', 'essencial']) {
    const { lojaId, slug } = await lojaEmTeste(plano);
    await publicar(lojaId, ESPACO(`dst-${plano}-${sufixo()}`, { cidade }));
    ordem.push([plano, slug]);
  }
  const lista = await lojas.vitrine({ cidade });
  const slugs = lista.map((e) => e.loja_slug);
  const pos = Object.fromEntries(ordem.map(([p, s]) => [p, slugs.indexOf(s)]));
  assert.ok(pos.pro === 0 && pos.essencial === 1 && pos.start === 2, JSON.stringify(slugs));
});

// ===========================================================================
// 4. O ponto completo, o card e a página do produto com o card da loja.
test('ponto: duração, horários, WhatsApp próprio (ou o da loja), preço médio ou "Sob consulta", card e página com a loja', async () => {
  const { lojaId, slug } = await lojaEmTeste('essencial', { whatsapp: '(16) 98888-7777' });
  const comTudo = `ponto-${sufixo()}`;
  const semPreco = `ponto-${sufixo()}`;
  await publicar(
    lojaId,
    ESPACO(comTudo, {
      duracao_anuncio: '15 s por inserção',
      horario_exibicao: 'todos os dias, 6h às 23h',
      whatsapp: '(16) 97777-6666',
      preco: '350,00'.replace(',', '.'),
      periodo_preco: 'semana',
      bairro: 'Centro',
    }),
  );
  await publicar(lojaId, ESPACO(semPreco));
  await assert.rejects(
    lojas.criarEspaco(lojaId, ESPACO(`ruim-${sufixo()}`, { duracao_anuncio: 'x'.repeat(81) }), DONA),
    /duração do anúncio/,
  );

  // Card da vitrine: o que o anunciante decide de cara.
  const card = (await lojas.vitrine({})).find((e) => e.slug === comTudo);
  for (const k of [
    'foto_url',
    'nome',
    'bairro',
    'cidade',
    'uf',
    'duracao_anuncio',
    'horario_exibicao',
    'disponibilidade',
  ]) {
    assert.ok(k in card, `card tem ${k}`);
  }
  assert.strictEqual(card.preco, 350);
  assert.strictEqual(card.periodo_preco, 'semana');
  assert.strictEqual(card.loja_nome.length > 0, true);
  assert.ok('nota' in card && 'avaliacoes_total' in card, 'estrelas');

  // Página do produto: WhatsApp do ponto, e o card da loja.
  const p = await lojas.espacoPublico(slug, comTudo);
  assert.strictEqual(p.espaco.whatsapp_contato, '16977776666');
  assert.strictEqual(p.espaco.duracao_anuncio, '15 s por inserção');
  assert.strictEqual(p.loja.slug, slug);
  assert.strictEqual(p.loja.selo, 'Verificada');
  assert.strictEqual(p.loja.cidade, 'Matão');
  assert.strictEqual(p.loja.uf, 'SP');
  assert.ok('logo_url' in p.loja);
  assert.deepStrictEqual(Object.keys(p.loja.avaliacao).sort(), ['nota', 'nova', 'total']);
  // Sem WhatsApp próprio: o da loja. Sem preço: "Sob consulta" na tela.
  const q = await lojas.espacoPublico(slug, semPreco);
  assert.strictEqual(q.espaco.whatsapp_contato, '16988887777');
  assert.strictEqual(q.espaco.preco, null);
  // Dado interno não vaza.
  for (const k of ['id', 'documento', 'razao_social', 'conta_id']) assert.ok(!(k in p.loja), `loja sem ${k}`);

  // Front: o card e a página usam esses campos (e o link do WhatsApp leva o nome do ponto).
  const espacoJs = ler('public/vitrine/espaco.page.js');
  assert.match(espacoJs, /whatsapp_contato/);
  assert.match(espacoJs, /Ver loja completa/);
  const html = ler('src/lojas/paginas/espaco.html');
  for (const id of ['cartaoLoja', 'espacoFicha', 'espacoFotosExtra']) assert.ok(html.includes(`id="${id}"`), id);
});

const imagem = require('./apoio-imagem');
test('fotos extras do ponto: até 4, sem EXIF, removidas do banco ao tirar', {
  skip: !imagem.temFfmpeg && 'sem FFmpeg',
}, async () => {
  const pasta = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mkt-cons-'));
  const antes = process.env.STORAGE_CAPTURA;
  process.env.STORAGE_CAPTURA = pasta;
  try {
    const { lojaId } = await lojaEmTeste('start');
    const e = await publicar(lojaId, ESPACO(`fotos-${sufixo()}`));
    const urls = [];
    for (let i = 0; i < 4; i++) {
      const r = await lojas.gravarImagem(
        'espaco-foto',
        { lojaId, espacoId: e.id, autor: DONA },
        imagem.jpegComExif({ largura: 1600, altura: 900, orientacao: 1 }),
      );
      urls.push(r.url);
      assert.strictEqual(r.fotos_urls.length, i + 1);
    }
    await assert.rejects(
      lojas.gravarImagem(
        'espaco-foto',
        { lojaId, espacoId: e.id, autor: DONA },
        imagem.jpegComExif({ largura: 1600, altura: 900, orientacao: 1 }),
      ),
      /até 4 fotos extras/,
    );
    const gravada = fs.readFileSync(path.join(pasta, urls[0].split('?')[0].split('/').pop()));
    assert.ok(!imagem.temMetadado(gravada), 'sem EXIF');
    const r = await lojas.removerFotoDoEspaco(lojaId, e.id, urls[0], DONA);
    assert.strictEqual(r.fotos_urls.length, 3);
    assert.ok(!r.fotos_urls.includes(urls[0]));
  } finally {
    if (antes === undefined) delete process.env.STORAGE_CAPTURA;
    else process.env.STORAGE_CAPTURA = antes;
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('métricas: visualizações e cliques no WhatsApp por dia; o painel só abre no Pro', async () => {
  const lojasRotas = require('../src/lojas/routes');
  const app = await subirApp((a) => a.use(lojasRotas));
  try {
    const pro = await lojaEmTeste('pro');
    const start = await lojaEmTeste('start');
    const esp = `met-${sufixo()}`;
    await publicar(pro.lojaId, ESPACO(esp));
    await app.chamar('GET', `/marketplace/api/lojas/${pro.slug}`);
    await app.chamar('GET', `/marketplace/api/lojas/${pro.slug}/espacos/${esp}`);
    await app.chamar('GET', `/marketplace/api/lojas/${pro.slug}/espacos/${esp}`);
    const clique = await app.chamar('POST', `/marketplace/api/lojas/${pro.slug}/whatsapp`, { espaco: esp });
    assert.strictEqual(clique.status, 204);
    const m = await app.chamar('GET', '/conta/loja/metricas', null, { 'X-Conta': String(pro.conta.id) });
    assert.strictEqual(m.status, 200, JSON.stringify(m.corpo));
    assert.strictEqual(m.corpo.total.visualizacoes, 3);
    assert.strictEqual(m.corpo.total.cliques_whatsapp, 1);
    const ponto = m.corpo.por_ponto.find((x) => x.slug === esp);
    assert.deepStrictEqual([ponto.visualizacoes, ponto.cliques_whatsapp], [2, 1]);
    const negado = await app.chamar('GET', '/conta/loja/metricas', null, { 'X-Conta': String(start.conta.id) });
    assert.strictEqual(negado.status, 403);
    // Sem dado pessoal: só contadores.
    const { rows } = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'lojas_metricas_dia' ORDER BY 1",
    );
    assert.deepStrictEqual(
      rows.map((r) => r.column_name),
      ['cliques_whatsapp', 'dia', 'espaco_id', 'id', 'loja_id', 'visualizacoes'],
    );
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 5. Fluxo completo pelas rotas: conta → candidatura com plano → Admin →
//    painel (5 abas) → ponto → assinatura no cartão.
test('fluxo completo pelas rotas: candidatura com plano, aprovação só mensal, painel, ponto e assinar no cartão', async () => {
  const lojasRotas = require('../src/lojas/routes');
  const app = await subirApp((a) => a.use(lojasRotas));
  try {
    const conta = await novaConta();
    const eu = { 'X-Conta': String(conta.id) };
    const adm = { 'X-Admin': '1' };
    // Sem plano: recusado. Modalidade antiga no corpo: ignorada.
    const semPlano = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA({ plano_loja_id: undefined }), eu);
    assert.strictEqual(semPlano.status, 400, JSON.stringify(semPlano.corpo));
    const cand = await app.chamar(
      'POST',
      '/conta/loja/candidatura',
      CANDIDATURA({ plano_loja_id: 'pro', modalidade: 'taxa' }),
      eu,
    );
    assert.strictEqual(cand.status, 201, JSON.stringify(cand.corpo));
    const minha = await app.chamar('GET', '/conta/loja/candidatura', null, eu);
    assert.strictEqual(minha.corpo.candidatura.plano_solicitado, 'pro');
    assert.strictEqual(minha.corpo.candidatura.plano_solicitado_nome, 'Pro');
    const lojaId = cand.corpo.id;
    // Admin: taxa e anual fechados para loja nova.
    for (const modalidade of ['taxa', 'anual']) {
      const r = await app.chamar(
        'POST',
        `/admin/lojas/candidaturas/${lojaId}/aprovar`,
        { modalidade, taxa_percentual: 5 },
        adm,
      );
      assert.strictEqual(r.status, 400, modalidade);
    }
    const ap = await app.chamar('POST', `/admin/lojas/candidaturas/${lojaId}/aprovar`, {}, adm);
    assert.strictEqual(ap.status, 200, JSON.stringify(ap.corpo));
    assert.strictEqual(ap.corpo.status, 'ativa');
    assert.strictEqual(ap.corpo.assinatura.plano_loja_id, 'pro');

    // Painel: a ficha traz a cobrança; as 5 abas existem.
    const painel = await app.chamar('GET', '/conta/loja', null, eu);
    assert.strictEqual(painel.status, 200);
    assert.strictEqual(painel.corpo.cobranca.em_teste, true);
    assert.strictEqual(painel.corpo.cobranca.pode_assinar, true);
    assert.ok(!('criado_por' in painel.corpo.assinatura), 'sem o operador do Admin');
    const html = ler('src/lojas/paginas/minha-loja.html');
    for (const aba of ['identidade', 'comercial', 'conteudo', 'seo', 'publicacao']) {
      assert.ok(html.includes(`id="aba-${aba}"`), aba);
    }
    for (const id of [
      'caixaAssinatura',
      'acoesAssinatura',
      'planosDisponiveis',
      'caixaMetricas',
      'eDuracaoAnuncio',
      'eHorarioExibicao',
      'eWhatsapp',
      'blocoFotosExtra',
    ]) {
      assert.ok(html.includes(`id="${id}"`), id);
    }
    // Aba 01–04: salva o perfil.
    const perfil = await app.chamar(
      'PATCH',
      '/conta/loja',
      { descricao: 'Painéis no centro', instagram_url: '@painel' },
      eu,
    );
    assert.strictEqual(perfil.status, 200, JSON.stringify(perfil.corpo));
    // Aba 03 (pontos): o ponto com os campos novos.
    const esp = await app.chamar(
      'POST',
      '/conta/loja/espacos',
      ESPACO(`fluxo-${sufixo()}`, {
        status: 'rascunho',
        duracao_anuncio: '30 s',
        horario_exibicao: '8h às 22h',
        whatsapp: '16977776666',
      }),
      eu,
    );
    assert.strictEqual(esp.status, 201, JSON.stringify(esp.corpo));
    assert.strictEqual(esp.corpo.horario_exibicao, '8h às 22h');
    // Aba 05: troca de plano antes do pagamento e o link do cartão.
    const troca = await app.chamar('POST', '/conta/loja/assinatura/plano', { plano_loja_id: 'essencial' }, eu);
    assert.strictEqual(troca.status, 200, JSON.stringify(troca.corpo));
    assert.strictEqual(troca.corpo.plano_loja_id, 'essencial');
    const assinar = await app.chamar('POST', '/conta/loja/assinatura/checkout', {}, eu);
    assert.strictEqual(assinar.status, 200, JSON.stringify(assinar.corpo));
    assert.match(assinar.corpo.checkoutUrl, /^https:\/\/checkout\.exemplo\/index\.html\?c=mostrai&assinatura=loja-/);
    // Outra conta não alcança a loja.
    const outra = await novaConta();
    const alheia = await app.chamar('POST', '/conta/loja/assinatura/checkout', {}, { 'X-Conta': String(outra.id) });
    assert.ok([403, 404].includes(alheia.status));
    // Sem cobrança no cartão ainda: nada a cancelar.
    const cancelar = await app.chamar('POST', '/conta/loja/assinatura/cancelar', {}, eu);
    assert.strictEqual(cancelar.status, 409);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 6. Home e textos: o que a dona lê bate com a regra (sem cobrança automática).
test('Home: seção do Marketplace só com a chave ligada, com pontos, os 3 planos, "3 dias grátis + cartão" e o CTA', () => {
  const html = ler('public/index.html');
  const secao = html.match(/<section[^>]*id="marketplaceHome"[\s\S]*?<\/section>/)[0];
  assert.match(secao, /data-mkt hidden/, 'escondida até o servidor dizer que está ligado');
  assert.ok(secao.includes('Para quem quer anunciar') && secao.includes('Para quem tem espaço de mídia'));
  assert.ok(secao.includes('id="mktHomePontos"') && secao.includes('href="/marketplace"'));
  assert.ok(secao.includes('id="mktHomePlanos"'));
  assert.ok(secao.includes('3 dias grátis + assinatura mensal no cartão'));
  assert.ok(secao.includes('href="/anunciante/criar-loja">Criar minha loja</a>'));
  assert.ok(!/<script>/.test(html) && !/ style="/.test(secao), 'CSP: sem script nem estilo inline');
  assert.ok(html.includes('<script src="/vitrine/marketplace-home.js"></script>'));
  const js = ler('public/vitrine/marketplace-home.js');
  assert.match(js, /marketplaceAtivo\(\)/);
  assert.match(js, /\/marketplace\/api\/espacos/);
  assert.match(js, /\/marketplace\/api\/planos/);

  // Os cards dos planos (o mesmo componente da Home, da candidatura e do painel).
  const window = { location: { hostname: 'mostrai.exemplo' } };
  const ctx = vm.createContext({ window, document: { addEventListener() {}, querySelector: () => null } });
  window.esc = (v) =>
    String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  vm.runInContext(ler('public/vitrine/vitrine-comum.js'), ctx);
  const V = window.VITRINE;
  const card = (p) => V.cartaoDePlano({ dias_teste: 3, ...p });
  const start = card({ id: 'start', nome: 'Start', valor_mensal: 29, limite_espacos: 3, nivel_destaque: 1 });
  const ess = card({ id: 'essencial', nome: 'Essencial', valor_mensal: 69, limite_espacos: 10, nivel_destaque: 2 });
  const pro = card({ id: 'pro', nome: 'Pro', valor_mensal: 99, limite_espacos: null, nivel_destaque: 3 });
  assert.match(start, /R\$\s29,00/);
  assert.match(start, /Até 3 pontos ativos/);
  assert.match(ess, /Selo Loja Verificada/);
  assert.match(ess, /Prioridade na vitrine sobre o Start/);
  assert.match(pro, /Pontos ilimitados/);
  assert.match(pro, /Topo da vitrine/);
  assert.match(pro, /Métricas de visualizações e cliques no WhatsApp/);
  for (const c of [start, ess, pro]) assert.match(c, /3 dias grátis \+ assinatura mensal no cartão/);
});

test('textos da regra: teste sem cartão, 1ª mensalidade na assinatura, sem cobrança automática prometida', () => {
  const termos = ler('public/termos-de-uso.html');
  const privacidade = ler('public/politica-de-privacidade.html');
  const textos = [
    ler('src/lojas/paginas/criar-loja.html'),
    ler('public/vitrine/minha-loja.page.js'),
    ler('src/lojas/emails.js'),
    termos,
  ].join('\n');
  assert.match(textos, /3 dias grátis/);
  assert.match(textos, /1ª mensalidade/);
  assert.doesNotMatch(textos, /cobrança automática (?:após|depois do|no fim do) teste/i);
  // Termos §7 e Política citam o modelo e o San Checkout.
  assert.match(termos, /Start/);
  assert.match(termos, /Essencial/);
  assert.match(termos, /Pro/);
  assert.match(termos, /sem cartão/i);
  assert.match(privacidade, /San Checkout/);
  assert.match(privacidade, /métricas/i);
});
