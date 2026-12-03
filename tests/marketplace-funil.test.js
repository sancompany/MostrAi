require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const pool = require('../src/db/pool');
const lojas = require('../src/lojas/repository');
const { hojeComercial } = require('../src/lib/vigencia');
const anunciantesRepo = require('../src/anunciantes/repository');
const criativosRepo = require('../src/anunciantes/criativos-repository');
const dispositivosRepo = require('../src/dispositivos/repository');
const gerador = require('../src/playlist/gerador');
const { instalarPlayer, tirarDoSorteio } = require('./apoio-player');

// Marketplace de Lojas — o funil completo (migration 126, pedido do dono de
// 30/11/2026): criar conta → candidatura com modalidade → aprovação no Admin
// → pagamento (mensal/Anual+) → configuração da loja → aprovação de CADA
// espaço → vitrine. Mais a varredura da vitrine (filtros, ordem, busca,
// prévia de link, anti-spam) e a NÃO-INTERFERÊNCIA com a rede própria.

const sufixo = () => randomUUID().slice(0, 8);
const ADMIN = { operador: 'admin-teste', operadorAccess: null };
const HORARIO_24H = Object.fromEntries(
  ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'].map((d) => [d, [{ abre: '00:00', fecha: '24:00' }]]),
);

const criados = { pontos: [] };
test.after(async () => {
  await require('../src/lib/eventos').aguardarGravacoes();
  for (const pontoId of criados.pontos) {
    const telas = 'SELECT id FROM dispositivos WHERE ponto_id = $1';
    await pool.query(`DELETE FROM execucoes_confirmadas WHERE dispositivo_id IN (${telas})`, [pontoId]);
    await pool.query(`DELETE FROM exibicoes_contador WHERE dispositivo_id IN (${telas})`, [pontoId]);
    await pool.query(`DELETE FROM midias_exibicoes_contador WHERE dispositivo_id IN (${telas})`, [pontoId]);
    await pool.query(`DELETE FROM playlist_hora_congelada WHERE dispositivo_id IN (${telas})`, [pontoId]);
    await pool.query('DELETE FROM anunciantes_pontos WHERE ponto_id = $1', [pontoId]);
    await pool.query('DELETE FROM dispositivos WHERE ponto_id = $1', [pontoId]);
    await pool.query('DELETE FROM pontos WHERE id = $1', [pontoId]);
  }
  delete process.env.MARKETPLACE_ATIVO;
  await pool.end();
});

async function novaConta({ plano = null } = {}) {
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Funil Teste ${sufixo()}`,
    cpf_cnpj: randomUUID().replace(/-/g, '').slice(0, 11),
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `funil-${randomUUID()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
  });
  if (plano) await pool.query('UPDATE anunciantes SET plano_id = $2 WHERE id = $1', [conta.id, plano]);
  return anunciantesRepo.buscarPorId(conta.id);
}

const novoPlano = (modalidade = 'mensal') =>
  lojas.criarPlano({
    id: `mf-${sufixo()}`,
    nome: modalidade === 'anual' ? 'Anual+ teste' : 'Mensal teste',
    modalidade,
    prazo_meses: modalidade === 'anual' ? 12 : 1,
    valor_mensal: modalidade === 'anual' ? 69 : 99,
    dias_tolerancia: 5,
  });

const CANDIDATURA = (nome, modalidade) => ({
  nome,
  documento: '11.222.333/0001-81',
  razao_social: 'Painéis Teste Ltda',
  telefone: '(16) 99999-0000',
  cidade: 'Matão',
  uf: 'SP',
  descricao: 'Painéis no centro',
  modalidade,
});

async function candidatura(modalidade, nome = `Funil ${sufixo()}`) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(nome, modalidade));
  return { conta, lojaId: cand.id, slug: cand.slug };
}

// Loja aprovada por taxa: ativa na hora, sem contrato.
async function lojaPorTaxa(percentual = 12.5) {
  const c = await candidatura('taxa');
  await lojas.aprovarLoja(c.lojaId, { taxa_percentual: percentual }, ADMIN);
  return c;
}

// Loja aprovada no contrato, ainda sem o primeiro pagamento.
async function lojaAguardandoPagamento(modalidade = 'mensal') {
  const c = await candidatura(modalidade);
  const plano = await novoPlano(modalidade);
  const ap = await lojas.aprovarLoja(c.lojaId, { plano_loja_id: plano.id, inicio: hojeComercial() }, ADMIN);
  return { ...c, plano, assinatura: ap.assinatura };
}

const ESPACO = (slug, extra = {}) => ({
  slug,
  nome: `Espaço ${slug}`,
  tipo: 'painel_led',
  cidade: 'Matão',
  uf: 'SP',
  status: 'publicado', // o pedido da dona é "quero na vitrine": vira envio para a fila
  ...extra,
});

const enviar = (lojaId, dados) => lojas.criarEspaco(lojaId, dados, ADMIN);
async function publicar(lojaId, dados) {
  const e = await enviar(lojaId, dados);
  return lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
}
const doEspaco = async (id) => (await pool.query('SELECT * FROM lojas_espacos WHERE id = $1', [id])).rows[0];
const naVitrine = async (slugLoja, slugEspaco) =>
  (await lojas.vitrine({})).some((c) => c.loja_slug === slugLoja && c.slug === slugEspaco);
const eventos = async (lojaId) =>
  (await pool.query('SELECT acao, detalhe FROM lojas_eventos WHERE loja_id = $1 ORDER BY id', [lojaId])).rows;
const papeis = async (contaId) => (await anunciantesRepo.buscarPorId(contaId)).papeis;
const violaCheck = (err) => err.code === '23514';

// ---------------------------------------------------------------------------
// 1. Candidatura com modalidade.
test('candidatura: a modalidade é obrigatória e fica como pedida; o Admin vê o pedido na fila', async () => {
  const conta = await novaConta();
  const nome = `Pedido ${sufixo()}`;
  await assert.rejects(lojas.candidatarLoja(conta.id, CANDIDATURA(nome)), /modalidade/);
  await assert.rejects(lojas.candidatarLoja(conta.id, CANDIDATURA(nome, 'semanal')), /modalidade/);
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(nome, 'anual'));
  assert.strictEqual(cand.status, 'rascunho');
  assert.strictEqual(cand.modalidade_solicitada, 'anual');
  assert.strictEqual(cand.modalidade, null, 'a modalidade vale só depois da aprovação');
  assert.strictEqual(cand.taxa_percentual, null);
  assert.strictEqual(cand.isencao_tarifa_gateway, false);

  const vista = await lojas.candidaturaDaConta(conta.id);
  assert.deepStrictEqual([vista.modalidade_solicitada, vista.modalidade, vista.aprovada], ['anual', null, false]);
  const naFila = (await lojas.candidaturasPendentes()).find((c) => c.id === cand.id);
  assert.strictEqual(naFila.modalidade_solicitada, 'anual');
  const f = await lojas.ficha(cand.id);
  assert.deepStrictEqual(f.condicoes, {
    modalidade: null,
    modalidade_solicitada: 'anual',
    taxa_percentual: null,
    origem_taxa: null,
    assinatura_id: null,
    plano_loja_id: null,
    isencao_tarifa_gateway: false,
  });
});

// ---------------------------------------------------------------------------
// 2. Aprovação.
test('aprovação por taxa: percentual obrigatório (0 a 30), ativa na hora, na vitrine sem contrato, sem isenção da tarifa do meio de pagamento', async () => {
  const { conta, lojaId, slug } = await candidatura('taxa');
  await assert.rejects(lojas.aprovarLoja(lojaId, {}, ADMIN), /percentual/);
  await assert.rejects(lojas.aprovarLoja(lojaId, { taxa_percentual: 31 }, ADMIN), /percentual/);
  await assert.rejects(lojas.aprovarLoja(lojaId, { taxa_percentual: -1 }, ADMIN), /percentual/);
  assert.strictEqual((await lojas.ficha(lojaId)).status, 'rascunho', 'falha não aprova pela metade');
  assert.ok(!(await papeis(conta.id)).includes('loja'));

  const ap = await lojas.aprovarLoja(lojaId, { taxa_percentual: '12.5' }, ADMIN);
  assert.deepStrictEqual([ap.status, ap.modalidade, ap.taxa_percentual, ap.assinatura], ['ativa', 'taxa', 12.5, null]);
  const f = await lojas.ficha(lojaId);
  assert.strictEqual(f.status, 'ativa');
  assert.strictEqual(f.situacao, 'na_vitrine', 'por taxa não há contrato nem pagamento a esperar');
  assert.deepStrictEqual(f.condicoes, {
    modalidade: 'taxa',
    modalidade_solicitada: 'taxa',
    taxa_percentual: 12.5,
    origem_taxa: 'loja',
    assinatura_id: null,
    plano_loja_id: null,
    isencao_tarifa_gateway: false,
  });
  assert.deepStrictEqual(await lojas.condicoesComerciais(lojaId), f.condicoes);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM assinaturas_loja WHERE loja_id = $1', [lojaId]);
  assert.strictEqual(rows[0].n, 0);
  assert.ok((await papeis(conta.id)).includes('loja'));
  assert.strictEqual(await lojas.lojaDaDona(conta.id), lojaId);

  await publicar(lojaId, ESPACO('taxa-1'));
  assert.ok(await naVitrine(slug, 'taxa-1'));
  assert.ok(await lojas.lojaPublica(slug));
  const ev = await eventos(lojaId);
  assert.deepStrictEqual(ev.map((e) => e.acao).slice(0, 3), ['candidatura_recebida', 'status', 'loja_aprovada']);
  const aprovada = ev.find((e) => e.acao === 'loja_aprovada').detalhe;
  assert.deepStrictEqual([aprovada.modalidade, aprovada.taxa_percentual, aprovada.assinatura_id], ['taxa', 12.5, null]);
});

test('aprovação: o Admin troca a modalidade pedida; plano de outra modalidade é 409 e nada muda; contrato espera o pagamento', async () => {
  const { conta, lojaId } = await candidatura('mensal');
  const mensal = await novoPlano('mensal');
  const anual = await novoPlano('anual');
  await assert.rejects(lojas.aprovarLoja(lojaId, { modalidade: 'semestral' }, ADMIN), /modalidade/);
  await assert.rejects(
    lojas.aprovarLoja(lojaId, { modalidade: 'anual', plano_loja_id: mensal.id }, ADMIN),
    (e) => e.status === 409 && /mensal/.test(e.message),
  );
  await assert.rejects(lojas.aprovarLoja(lojaId, { modalidade: 'anual' }, ADMIN), /plano/);
  let f = await lojas.ficha(lojaId);
  assert.deepStrictEqual([f.status, f.modalidade, f.assinatura], ['rascunho', null, null]);
  assert.ok(!(await papeis(conta.id)).includes('loja'));

  const ap = await lojas.aprovarLoja(
    lojaId,
    { modalidade: 'anual', plano_loja_id: anual.id, inicio: hojeComercial() },
    ADMIN,
  );
  assert.strictEqual(ap.status, 'aguardando_pagamento');
  f = await lojas.ficha(lojaId);
  assert.deepStrictEqual([f.status, f.situacao], ['aguardando_pagamento', 'aguardando_pagamento']);
  assert.strictEqual(f.condicoes.modalidade, 'anual');
  assert.strictEqual(f.condicoes.modalidade_solicitada, 'mensal', 'o pedido original fica registrado');
  assert.strictEqual(f.condicoes.origem_taxa, 'assinatura');
  assert.strictEqual(f.condicoes.plano_loja_id, anual.id);
  assert.strictEqual(f.condicoes.assinatura_id, ap.assinatura.id);
  assert.strictEqual(f.condicoes.isencao_tarifa_gateway, false);
  assert.ok((await papeis(conta.id)).includes('loja'), 'o painel abre (com as instruções de pagamento)');

  // Pedido por taxa aprovado no contrato também vale.
  const outra = await candidatura('taxa');
  const ap2 = await lojas.aprovarLoja(outra.lojaId, { modalidade: 'mensal', plano_loja_id: mensal.id }, ADMIN);
  assert.strictEqual(ap2.status, 'aguardando_pagamento');
  // Loja criada pela Mostraí ("Nova loja") passa pela mesma aprovação.
  const dona = await novaConta();
  const criada = await lojas.criarLoja(
    { conta_id: dona.id, slug: `nova-${sufixo()}`, nome: 'Nova pela Mostraí', cidade: 'Matão', uf: 'SP' },
    ADMIN,
  );
  assert.strictEqual(criada.status, 'rascunho');
  await assert.rejects(
    lojas.aprovarLoja(criada.id, {}, ADMIN),
    /modalidade/,
    'sem candidatura, a modalidade vem do Admin',
  );
  assert.strictEqual(
    (await lojas.aprovarLoja(criada.id, { modalidade: 'taxa', taxa_percentual: 0 }, ADMIN)).status,
    'ativa',
  );
  await assert.rejects(
    lojas.aprovarLoja(criada.id, { modalidade: 'taxa', taxa_percentual: 5 }, ADMIN),
    (e) => e.status === 409,
  );
});

// ---------------------------------------------------------------------------
// 3. Gate de pagamento.
test('gate de pagamento: aguardando pagamento fica fora da vitrine, o botão de status não ativa e o primeiro pagamento libera', async () => {
  const { lojaId, slug, assinatura } = await lojaAguardandoPagamento('mensal');
  // Mesmo com um espaço aprovado (pelo repositório), nada aparece ao público.
  await publicar(lojaId, ESPACO('gate-1'));
  assert.strictEqual(await lojas.lojaPublica(slug), null);
  assert.ok(!(await naVitrine(slug, 'gate-1')));
  assert.strictEqual(await lojas.espacoPublico(slug, 'gate-1'), null);
  await assert.rejects(
    lojas.registrarContato(slug, { nome: 'Cliente', email: 'c@example.com', mensagem: 'oi' }),
    (e) => e.status === 404,
  );
  await assert.rejects(
    lojas.mudarStatus(lojaId, 'ativa', null, ADMIN),
    (e) => e.status === 409 && /pagamento/.test(e.message),
  );
  await assert.rejects(lojas.mudarStatus(lojaId, 'suspensa', 'teste', ADMIN), (e) => e.status === 409);
  // O banco não aceita "aguardando pagamento" por taxa.
  await assert.rejects(
    pool.query("UPDATE lojas SET modalidade = 'taxa', taxa_percentual = 10 WHERE id = $1", [lojaId]),
    violaCheck,
  );

  const r = await lojas.registrarPagamento(assinatura.id, { pago_ate: assinatura.fim, valor: 99, meio: 'pix' }, ADMIN);
  assert.strictEqual(r.loja_status, 'ativa');
  const f = await lojas.ficha(lojaId);
  assert.deepStrictEqual([f.status, f.situacao], ['ativa', 'na_vitrine']);
  assert.ok(await naVitrine(slug, 'gate-1'));
  const ev = (await eventos(lojaId)).map((e) => e.acao);
  const iPag = ev.lastIndexOf('pagamento');
  assert.ok(iPag > 0 && ev[iPag + 1] === 'status', 'o pagamento e a ativação, na mesma transação');
  // Encerrar continua possível antes do pagamento.
  const outra = await lojaAguardandoPagamento('anual');
  const enc = await lojas.mudarStatus(outra.lojaId, 'encerrada', 'desistiu', ADMIN);
  assert.strictEqual(enc.status, 'encerrada');
});

test('condições: o Admin muda percentual e modalidade depois da aprovação; aguardando pagamento indo para a taxa fica ativa; o banco trava a isenção', async () => {
  const t = await lojaPorTaxa(12.5);
  const c1 = await lojas.alterarCondicoes(t.lojaId, { modalidade: 'taxa', taxa_percentual: 8 }, ADMIN);
  assert.deepStrictEqual(
    [c1.modalidade, c1.taxa_percentual, c1.origem_taxa, c1.loja_status],
    ['taxa', 8, 'loja', 'ativa'],
  );
  await assert.rejects(
    lojas.alterarCondicoes(t.lojaId, { modalidade: 'taxa', taxa_percentual: 30.5 }, ADMIN),
    /percentual/,
  );
  await assert.rejects(lojas.alterarCondicoes(t.lojaId, { modalidade: 'taxa' }, ADMIN), /percentual/);
  await assert.rejects(
    lojas.alterarCondicoes(t.lojaId, { modalidade: 'mensal' }, ADMIN),
    (e) => e.status === 409 && /contrato Mensal/.test(e.message),
  );
  const plano = await novoPlano('mensal');
  const a = await lojas.criarAssinatura(t.lojaId, { plano_loja_id: plano.id }, ADMIN);
  const c2 = await lojas.alterarCondicoes(t.lojaId, { modalidade: 'mensal' }, ADMIN);
  assert.deepStrictEqual([c2.modalidade, c2.origem_taxa, c2.assinatura_id], ['mensal', 'assinatura', a.id]);
  const { rows } = await pool.query('SELECT taxa_percentual FROM lojas WHERE id = $1', [t.lojaId]);
  assert.strictEqual(rows[0].taxa_percentual, null, 'no contrato, o percentual mora na assinatura');
  assert.ok((await eventos(t.lojaId)).some((e) => e.acao === 'condicoes_comerciais'));

  // Aguardando o primeiro pagamento e passando à taxa: ativa sem pagamento inventado.
  const g = await lojaAguardandoPagamento('mensal');
  const c3 = await lojas.alterarCondicoes(g.lojaId, { modalidade: 'taxa', taxa_percentual: 10 }, ADMIN);
  assert.deepStrictEqual([c3.modalidade, c3.taxa_percentual, c3.loja_status], ['taxa', 10, 'ativa']);
  assert.strictEqual((await lojas.ficha(g.lojaId)).situacao, 'na_vitrine');
  const { rows: pag } = await pool.query(
    'SELECT count(*)::int AS n FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1',
    [g.assinatura.id],
  );
  assert.strictEqual(pag[0].n, 0);

  // Rascunho não tem condições a mudar (elas nascem na aprovação).
  const r = await candidatura('taxa');
  await assert.rejects(
    lojas.alterarCondicoes(r.lojaId, { modalidade: 'taxa', taxa_percentual: 5 }, ADMIN),
    (e) => e.status === 409,
  );

  // O banco: sem isenção da tarifa, percentual só por taxa.
  await assert.rejects(
    pool.query('UPDATE lojas SET isencao_tarifa_gateway = true WHERE id = $1', [t.lojaId]),
    violaCheck,
  );
  await assert.rejects(pool.query('UPDATE lojas SET taxa_percentual = 5 WHERE id = $1', [t.lojaId]), violaCheck);
  await assert.rejects(pool.query('UPDATE lojas SET taxa_percentual = NULL WHERE id = $1', [g.lojaId]), violaCheck);
  await assert.rejects(pool.query('UPDATE lojas SET taxa_percentual = 45 WHERE id = $1', [g.lojaId]), violaCheck);
});

// ---------------------------------------------------------------------------
// 4. Curadoria individual dos espaços.
test('curadoria: a dona envia; o Admin aprova ou pede ajuste com motivo; o reenvio volta à fila', async () => {
  // Mais de 3 espaços numa loja por taxa (limite sem plano, migration 128): ajustado só neste teste.
  lojas.config.limiteSemPlano = null;
  test.after(() => {
    lojas.config.limiteSemPlano = lojas.LIMITE_SEM_PLANO;
  });
  const { lojaId, slug } = await lojaPorTaxa();
  const e = await enviar(lojaId, ESPACO('cur-1'));
  assert.strictEqual(e.status, 'pendente_aprovacao');
  assert.ok(e.enviado_em);
  assert.strictEqual(e.aprovado_em, null);
  assert.ok(!(await naVitrine(slug, 'cur-1')), 'enviado não é publicado');
  const rascunho = await enviar(lojaId, ESPACO('cur-rasc', { status: 'rascunho' }));
  assert.deepStrictEqual([rascunho.status, rascunho.enviado_em], ['rascunho', null]);

  const fila = await lojas.espacosPendentes();
  const item = fila.find((x) => x.id === e.id);
  assert.ok(item, 'na fila do Admin');
  assert.deepStrictEqual([item.loja_slug, item.loja_status, item.loja_modalidade], [slug, 'ativa', 'taxa']);
  assert.ok(Array.isArray(item.formatos));
  assert.ok(!fila.some((x) => x.id === rascunho.id), 'rascunho não vai para a fila');
  assert.ok((await lojas.filasDoAdmin()).lojas_espacos_pendentes >= 1);

  await assert.rejects(lojas.revisarEspaco(rascunho.id, { acao: 'aprovar' }, ADMIN), (x) => x.status === 409);
  await assert.rejects(lojas.revisarEspaco(e.id, { acao: 'publicar' }, ADMIN), /aprovar ou ajuste/);
  await assert.rejects(lojas.revisarEspaco(e.id, { acao: 'ajuste' }, ADMIN), /motivo/);
  await assert.rejects(lojas.revisarEspaco(999999999, { acao: 'aprovar' }, ADMIN), (x) => x.status === 404);

  const aj = await lojas.revisarEspaco(e.id, { acao: 'ajuste', motivo: 'A foto está escura — envie outra' }, ADMIN);
  assert.deepStrictEqual([aj.status, aj.revisao_motivo], ['ajuste_solicitado', 'A foto está escura — envie outra']);
  assert.ok(aj.revisado_em);
  assert.ok(!(await lojas.espacosPendentes()).some((x) => x.id === e.id), 'sai da fila até o reenvio');
  assert.ok(!(await naVitrine(slug, 'cur-1')));
  // A dona vê o motivo no painel.
  const naFicha = (await lojas.ficha(lojaId)).espacos.find((x) => x.id === e.id);
  assert.strictEqual(naFicha.revisao_motivo, 'A foto está escura — envie outra');
  await assert.rejects(lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN), (x) => x.status === 409);
  // A dona não se dá "ajuste" nem "publicado" sem aprovação.
  await assert.rejects(lojas.atualizarEspaco(lojaId, e.id, { status: 'ajuste_solicitado' }, ADMIN), /status/);

  // Reenvio: volta à fila; o motivo anterior fica para o Admin ver o que pediu.
  const re = await lojas.atualizarEspaco(lojaId, e.id, { descricao: 'Foto nova enviada', status: 'publicado' }, ADMIN);
  assert.strictEqual(re.status, 'pendente_aprovacao');
  assert.ok(new Date(re.enviado_em) >= new Date(e.enviado_em));
  assert.ok((await lojas.espacosPendentes()).some((x) => x.id === e.id));

  const ok = await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  assert.strictEqual(ok.status, 'publicado');
  assert.ok(ok.aprovado_em && ok.ultima_aprovacao_em);
  assert.strictEqual(ok.aprovado_por, 'admin-teste');
  assert.strictEqual(ok.revisao_motivo, null);
  assert.ok(await naVitrine(slug, 'cur-1'));
  const acoes = (await eventos(lojaId)).map((x) => x.acao);
  for (const a of ['espaco_criado', 'espaco_ajuste_solicitado', 'espaco_status', 'espaco_aprovado']) {
    assert.ok(acoes.includes(a), a);
  }

  // A fila anda do envio mais antigo para o mais novo.
  const x1 = await enviar(lojaId, ESPACO('cur-a'));
  const x2 = await enviar(lojaId, ESPACO('cur-b'));
  await pool.query("UPDATE lojas_espacos SET enviado_em = now() - interval '2 hours' WHERE id = $1", [x2.id]);
  const ordem = (await lojas.espacosPendentes()).map((x) => x.id).filter((id) => [x1.id, x2.id].includes(id));
  assert.deepStrictEqual(ordem, [x2.id, x1.id]);
});

test('curadoria: mudança crítica num espaço aprovado volta à fila; mudança comum não; pausar e voltar sem mudança crítica não pede nova aprovação', async () => {
  const { lojaId, slug } = await lojaPorTaxa();
  const e = await publicar(
    lojaId,
    ESPACO('crit-1', {
      endereco: 'Av. Brasil, 100',
      bairro: 'Centro',
      preco: 100,
      periodo_preco: 'mes',
      latitude: -21.6,
      longitude: -48.36,
    }),
  );
  assert.ok(await naVitrine(slug, 'crit-1'));

  // Comum: descrição, disponibilidade, benefícios, medidas, ordem — e "mudar" para o mesmo valor.
  for (const mudanca of [
    { descricao: 'Mais detalhes' },
    { disponibilidade: 'parcialmente_lotado' },
    { beneficios: ['Relatório mensal'] },
    { medidas: '3 x 2 m' },
    { ordem: 3 },
    { nome: e.nome, cidade: 'Matão' },
    { preco: '100.00', periodo_preco: 'mes' },
    { latitude: '-21.60', longitude: -48.36 },
  ]) {
    const r = await lojas.atualizarEspaco(lojaId, e.id, mudanca, ADMIN);
    assert.deepStrictEqual([r.status, r.revisao_exigida], ['publicado', false], JSON.stringify(mudanca));
  }

  // Crítica: nome, tipo, endereço, bairro, cidade/UF, coordenadas, preço.
  for (const mudanca of [
    { nome: 'Painel novo' },
    { tipo: 'totem' },
    { endereco: 'Av. Brasil, 200' },
    { bairro: 'Jardim' },
    { cidade: 'Araraquara' },
    { uf: 'MG' },
    { latitude: -21.7, longitude: -48.36 },
    { preco: 150, periodo_preco: 'mes' },
    { preco: null, periodo_preco: null },
  ]) {
    const r = await lojas.atualizarEspaco(lojaId, e.id, mudanca, ADMIN);
    assert.deepStrictEqual(
      [r.status, r.revisao_exigida, r.aprovado_em],
      ['pendente_aprovacao', true, null],
      JSON.stringify(mudanca),
    );
    assert.ok(r.ultima_aprovacao_em, 'o Admin vê que é reenvio de espaço que já esteve na vitrine');
    assert.ok(!(await naVitrine(slug, 'crit-1')), 'sai da vitrine até a revisão');
    await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  }
  assert.ok(
    (await eventos(lojaId)).some((x) => x.acao === 'espaco_revisao_exigida' && x.detalhe.campos.includes('uf')),
  );

  // Pausa e volta sem mudança crítica: direto para a vitrine.
  const p = await lojas.atualizarEspaco(lojaId, e.id, { status: 'pausado' }, ADMIN);
  assert.strictEqual(p.status, 'pausado');
  assert.ok(!(await naVitrine(slug, 'crit-1')));
  const v = await lojas.atualizarEspaco(lojaId, e.id, { status: 'publicado' }, ADMIN);
  assert.strictEqual(v.status, 'publicado');
  assert.ok(await naVitrine(slug, 'crit-1'));
  // Pausado com mudança crítica: a aprovação cai e a volta passa pela fila.
  await lojas.atualizarEspaco(lojaId, e.id, { status: 'pausado' }, ADMIN);
  const pc = await lojas.atualizarEspaco(lojaId, e.id, { nome: 'Outro nome' }, ADMIN);
  assert.deepStrictEqual([pc.status, pc.aprovado_em, pc.revisao_exigida], ['pausado', null, true]);
  const volta = await lojas.atualizarEspaco(lojaId, e.id, { status: 'publicado' }, ADMIN);
  assert.strictEqual(volta.status, 'pendente_aprovacao');

  // Só espaço na vitrine vai para a pausa; na vitrine, sai pela pausa.
  await assert.rejects(lojas.atualizarEspaco(lojaId, e.id, { status: 'pausado' }, ADMIN), (x) => x.status === 409);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await assert.rejects(lojas.atualizarEspaco(lojaId, e.id, { status: 'rascunho' }, ADMIN), (x) => x.status === 409);

  // Coordenadas com as 6 casas da coluna (antes, 2: o ponto no mapa saía ~1 km).
  const geo = await lojas.atualizarEspaco(lojaId, e.id, { latitude: '-21.603456', longitude: '-48.365432' }, ADMIN);
  assert.deepStrictEqual([Number(geo.latitude), Number(geo.longitude)], [-21.603456, -48.365432]);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const pub = await lojas.espacoPublico(slug, 'crit-1');
  assert.deepStrictEqual([pub.espaco.latitude, pub.espaco.longitude], [-21.603456, -48.365432]);

  // O banco: publicado só com aprovação; ajuste só com motivo; fila só com envio.
  await assert.rejects(pool.query('UPDATE lojas_espacos SET aprovado_em = NULL WHERE id = $1', [e.id]), violaCheck);
  await assert.rejects(
    pool.query("UPDATE lojas_espacos SET status = 'ajuste_solicitado', revisao_motivo = NULL WHERE id = $1", [e.id]),
    violaCheck,
  );
  await assert.rejects(
    pool.query("UPDATE lojas_espacos SET status = 'pendente_aprovacao', enviado_em = NULL WHERE id = $1", [e.id]),
    violaCheck,
  );
});

test('curadoria: formato novo, editado ou removido num espaço aprovado pede nova aprovação; no espaço em análise, não muda nada', async () => {
  const { lojaId, slug } = await lojaPorTaxa();
  const e = await publicar(lojaId, ESPACO('fmt-1'));
  const f = await lojas.criarFormato(lojaId, e.id, { nome: 'Pacote 15 s', preco: 300, periodo: 'semana' }, ADMIN);
  assert.strictEqual(f.revisao_exigida, true);
  assert.strictEqual((await doEspaco(e.id)).status, 'pendente_aprovacao');
  assert.ok(!(await naVitrine(slug, 'fmt-1')));
  // Em análise: mexer no formato não "derruba" nada (não há aprovação vigente).
  const f2 = await lojas.atualizarFormato(lojaId, f.id, { nome: 'Pacote 15 s (centro)' }, ADMIN);
  assert.strictEqual(f2.revisao_exigida, false);
  assert.strictEqual((await doEspaco(e.id)).status, 'pendente_aprovacao');

  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const f3 = await lojas.atualizarFormato(lojaId, f.id, { preco: 350, periodo: 'semana' }, ADMIN);
  assert.strictEqual(f3.revisao_exigida, true);
  assert.strictEqual((await doEspaco(e.id)).status, 'pendente_aprovacao');

  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const rem = await lojas.removerFormato(lojaId, f.id, ADMIN);
  assert.deepStrictEqual([rem.ok, rem.revisao_exigida], [true, true]);
  const depois = await doEspaco(e.id);
  assert.deepStrictEqual([depois.status, depois.aprovado_em], ['pendente_aprovacao', null]);
  const ev = (await eventos(lojaId)).filter((x) => x.acao === 'espaco_revisao_exigida').map((x) => x.detalhe.campos[0]);
  assert.ok(ev.filter((c) => c === 'formatos').length >= 3, JSON.stringify(ev));
});

test('curadoria × moderação: bloqueio derruba a aprovação; liberar não republica; a volta passa pela fila; bloqueado não é aprovado', async () => {
  const { lojaId, slug } = await lojaPorTaxa();
  const e = await publicar(lojaId, ESPACO('mod-1'));
  const b = await lojas.moderarEspaco(lojaId, e.id, { acao: 'bloquear', motivo: 'Foto de terceiro' }, ADMIN);
  assert.strictEqual(b.status, 'pausado');
  let atual = await doEspaco(e.id);
  assert.strictEqual(atual.aprovado_em, null, 'o bloqueio derruba a aprovação');
  assert.ok(!(await naVitrine(slug, 'mod-1')));
  await assert.rejects(lojas.atualizarEspaco(lojaId, e.id, { status: 'publicado' }, ADMIN), /bloqueado/);
  await assert.rejects(lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN), (x) => x.status === 409);

  await lojas.moderarEspaco(lojaId, e.id, { acao: 'liberar' }, ADMIN);
  atual = await doEspaco(e.id);
  assert.deepStrictEqual([atual.status, atual.bloqueado_admin_em], ['pausado', null], 'liberar não republica');
  const volta = await lojas.atualizarEspaco(lojaId, e.id, { status: 'publicado' }, ADMIN);
  assert.strictEqual(volta.status, 'pendente_aprovacao', 'a volta passa pela curadoria');
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  assert.ok(await naVitrine(slug, 'mod-1'));

  // Espaço bloqueado enquanto estava na fila: sai da fila e não é aprovado.
  const p = await enviar(lojaId, ESPACO('mod-2'));
  await lojas.moderarEspaco(lojaId, p.id, { acao: 'bloquear', motivo: 'Endereço falso' }, ADMIN);
  assert.ok(!(await lojas.espacosPendentes()).some((x) => x.id === p.id));
  await assert.rejects(lojas.revisarEspaco(p.id, { acao: 'aprovar' }, ADMIN), (x) => x.status === 409);
});

// ---------------------------------------------------------------------------
// 5. Vitrine: filtros, busca e ordem.
test('vitrine: cidade/UF, tipo, disponibilidade (com vaga), busca por nome/bairro/cidade/loja e ordem; opções só do que está na vitrine', async () => {
  // Mais de 3 espaços numa loja por taxa (limite sem plano, migration 128): ajustado só neste teste.
  lojas.config.limiteSemPlano = null;
  test.after(() => {
    lojas.config.limiteSemPlano = lojas.LIMITE_SEM_PLANO;
  });
  const marca = sufixo().replace(/[^a-z]/g, 'x');
  const C1 = `Vila ${marca}`;
  const C2 = `Serra ${marca}`;
  const { lojaId, slug } = await lojaPorTaxa();
  await pool.query('UPDATE lojas SET nome = $2 WHERE id = $1', [lojaId, `Rede ${marca}`]);
  const a1 = await publicar(lojaId, ESPACO('f-a1', { cidade: C1, bairro: 'Centro Histórico', tipo: 'painel_led' }));
  const a2 = await publicar(
    lojaId,
    ESPACO('f-a2', { cidade: C1, bairro: 'Jardim', tipo: 'outdoor', disponibilidade: 'indisponivel' }),
  );
  const a3 = await publicar(
    lojaId,
    ESPACO('f-a3', { cidade: C2, uf: 'MG', tipo: 'totem', disponibilidade: 'parcialmente_lotado' }),
  );
  await enviar(lojaId, ESPACO('f-pend', { cidade: C1 })); // em análise: nunca aparece
  // Aprovações em ordem conhecida: a1 a mais antiga, a3 a mais recente.
  for (const [e, min] of [
    [a1, 30],
    [a2, 20],
    [a3, 10],
  ]) {
    await pool.query(`UPDATE lojas_espacos SET aprovado_em = now() - make_interval(mins => $2) WHERE id = $1`, [
      e.id,
      min,
    ]);
  }
  const slugs = async (f) => (await lojas.vitrine(f)).filter((c) => c.loja_slug === slug).map((c) => c.slug);

  assert.deepStrictEqual((await slugs({ cidade: C1 })).sort(), ['f-a1', 'f-a2']);
  assert.deepStrictEqual((await slugs({ cidade: C1.toUpperCase() })).sort(), ['f-a1', 'f-a2'], 'cidade sem caixa');
  assert.deepStrictEqual(await slugs({ cidade: C1, uf: 'MG' }), []);
  assert.deepStrictEqual(await slugs({ uf: 'mg', q: marca }), ['f-a3']);
  assert.deepStrictEqual(await slugs({ cidade: C1, tipo: 'outdoor' }), ['f-a2']);
  assert.deepStrictEqual((await slugs({ q: marca, disponibilidade: 'com_vaga' })).sort(), ['f-a1', 'f-a3']);
  assert.deepStrictEqual(await slugs({ q: marca, disponibilidade: 'indisponivel' }), ['f-a2']);
  assert.deepStrictEqual(await slugs({ q: 'centro histórico', cidade: C1 }), ['f-a1'], 'busca pelo bairro');
  assert.deepStrictEqual(await slugs({ q: 'espaço f-a2' }), ['f-a2'], 'busca pelo nome do espaço');
  assert.deepStrictEqual((await slugs({ q: `rede ${marca}` })).length, 3, 'busca pelo nome da loja');
  assert.deepStrictEqual(await slugs({ q: `serra ${marca}` }), ['f-a3'], 'busca pela cidade');
  assert.deepStrictEqual(await slugs({ q: '%' }), [], 'curinga é texto');
  assert.deepStrictEqual(
    await slugs({ q: marca }),
    ['f-a3', 'f-a2', 'f-a1'],
    'padrão: aprovados mais recentes primeiro',
  );

  // Melhor avaliados: média das APROVADAS; sem avaliação ("5,0 · Novo") vai para o fim.
  const r1 = await lojas.registrarAvaliacao(slug, 'f-a1', { nota: 3, autor: 'Ana' });
  const r2 = await lojas.registrarAvaliacao(slug, 'f-a2', { nota: 5, autor: 'Bia' });
  await lojas.registrarAvaliacao(slug, 'f-a3', { nota: 1, autor: 'Pendente' }); // não moderada: não conta
  await lojas.moderarAvaliacao(r1.id, 'aprovar', ADMIN);
  await lojas.moderarAvaliacao(r2.id, 'aprovar', ADMIN);
  assert.deepStrictEqual(await slugs({ q: marca, ordem: 'avaliados' }), ['f-a2', 'f-a1', 'f-a3']);
  assert.deepStrictEqual(await slugs({ q: marca, ordem: 'cidade' }), ['f-a3', 'f-a1', 'f-a2']);

  for (const ruim of [{ tipo: 'radio' }, { disponibilidade: 'lotado' }, { ordem: 'preco' }, { uf: 'S1' }]) {
    await assert.rejects(lojas.vitrine(ruim), (e) => e.status === 400, JSON.stringify(ruim));
  }

  const opcoes = await lojas.filtrosDaVitrine();
  const deC1 = opcoes.cidades.find((c) => c.cidade === C1);
  assert.deepStrictEqual(deC1, { cidade: C1, uf: 'SP', total: 2 }, 'o espaço em análise não conta');
  assert.deepStrictEqual(
    opcoes.cidades.find((c) => c.cidade === C2),
    { cidade: C2, uf: 'MG', total: 1 },
  );
  assert.ok(opcoes.tipos.some((t) => t.tipo === 'totem' && t.total >= 1));
});

// ---------------------------------------------------------------------------
// 6. Anti-spam e envio repetido.
test('anti-spam: pedido igual em 10 minutos e avaliação do mesmo nome em 24 h são recusados', async () => {
  const { slug, lojaId } = await lojaPorTaxa();
  await publicar(lojaId, ESPACO('spam-1'));
  const dados = { nome: 'Cliente', email: 'Cliente@Example.com', mensagem: 'Quero orçamento', espaco: 'spam-1' };
  await lojas.registrarContato(slug, dados);
  await assert.rejects(
    lojas.registrarContato(slug, { ...dados, email: 'cliente@example.com' }),
    (e) => e.status === 409 && /já foi enviado/.test(e.message),
  );
  await lojas.registrarContato(slug, { ...dados, mensagem: 'Outra pergunta' });
  await pool.query("UPDATE lojas_contatos SET criado_em = now() - interval '11 minutes' WHERE loja_id = $1", [lojaId]);
  await lojas.registrarContato(slug, dados); // passou a janela
  assert.strictEqual(lojas.JANELA_DUPLICADO_MIN, 10);

  await lojas.registrarAvaliacao(slug, 'spam-1', { nota: 5, autor: 'Ana' });
  await assert.rejects(lojas.registrarAvaliacao(slug, 'spam-1', { nota: 1, autor: ' ana ' }), (e) => e.status === 409);
  await lojas.registrarAvaliacao(slug, 'spam-1', { nota: 4, autor: 'Bruno' });
});

// ---------------------------------------------------------------------------
// 7. Rotas e páginas.
async function subirApp({ core = false } = {}) {
  const app = express();
  // O limitador conta no banco por IP+rota, e os arquivos de teste rodam ao
  // mesmo tempo no mesmo banco: com `trust proxy`, cada chamada daqui vale
  // pelo X-Forwarded-For sorteado e não divide o balde de 127.0.0.1 com os
  // outros arquivos.
  app.set('trust proxy', true);
  app.use(express.json());
  app.use(session({ secret: 'teste-funil', resave: false, saveUninitialized: false }));
  app.use((req, _res, proximo) => {
    if (req.headers['x-admin'] === '1') {
      req.session.isAdmin = true;
      req.session.adminUsuario = 'admin-teste';
    }
    if (req.headers['x-conta']) req.session.anuncianteId = Number(req.headers['x-conta']);
    proximo();
  });
  app.use(require('../src/lojas/routes'));
  // Sentinela da rede própria: o que o Marketplace não responde chega aqui.
  if (core) app.use((req, res) => res.json({ core: true, caminho: req.path }));
  app.use((err, _req, res, _next) => res.status(500).json({ erro: err.message }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const chamar = async (metodo, caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `10.7.${Math.floor(Math.random() * 250)}.1`,
        ...cabecalhos,
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  const pagina = async (caminho) => {
    const r = await fetch(`${base}${caminho}`);
    return { status: r.status, html: await r.text(), cache: r.headers.get('cache-control') };
  };
  const subir = async (caminho, buffer, nome, cabecalhos = {}) => {
    const form = new FormData();
    form.append('arquivo', new Blob([buffer]), nome);
    const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: cabecalhos, body: form });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  return { chamar, pagina, subir, fechar: () => new Promise((r) => server.close(r)) };
}

test('rotas do funil: modalidade na candidatura, aprovação por taxa, condições, fila de espaços, ajuste, foto nova e trava da configuração', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-funil-'));
  const capturaAntes = process.env.STORAGE_CAPTURA;
  process.env.STORAGE_CAPTURA = pasta;
  const app = await subirApp();
  const admin = { 'x-admin': '1' };
  try {
    const conta = await novaConta();
    const daConta = { 'x-conta': String(conta.id) };
    const nome = `Rotas ${sufixo()}`;
    // Modelo comercial único (consolidação): a rota pública só aceita um dos
    // planos mensais — "Por taxa" e "Anual+" não abrem loja nova.
    const sem = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA(nome), daConta);
    assert.strictEqual(sem.status, 400);
    assert.match(sem.corpo.erro, /Start, Essencial ou Pro/);
    const porTaxa = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA(nome, 'taxa'), daConta);
    assert.strictEqual(porTaxa.status, 400);
    const anual = await app.chamar(
      'POST',
      '/conta/loja/candidatura',
      { ...CANDIDATURA(nome, 'anual'), plano_loja_id: 'nao-existe' },
      daConta,
    );
    assert.strictEqual(anual.status, 400);
    const cand = await app.chamar(
      'POST',
      '/conta/loja/candidatura',
      { ...CANDIDATURA(nome, 'taxa'), plano_loja_id: 'start' },
      daConta,
    );
    assert.strictEqual(cand.status, 201, JSON.stringify(cand.corpo));
    const vista = await app.chamar('GET', '/conta/loja/candidatura', null, daConta);
    assert.deepStrictEqual(
      [vista.corpo.candidatura.modalidade_solicitada, vista.corpo.candidatura.plano_solicitado],
      ['mensal', 'start'],
    );

    // O Admin também não aprova loja nova por taxa nem no Anual+.
    for (const modalidade of ['taxa', 'anual']) {
      const r = await app.chamar(
        'POST',
        `/admin/lojas/candidaturas/${cand.corpo.id}/aprovar`,
        { modalidade, taxa_percentual: 10 },
        admin,
      );
      assert.strictEqual(r.status, 400, modalidade);
      assert.match(r.corpo.erro, /planos mensais/);
    }
    // Sem plano no pedido do Admin: vale o que a dona escolheu, com os 3 dias grátis.
    const ap = await app.chamar('POST', `/admin/lojas/candidaturas/${cand.corpo.id}/aprovar`, {}, admin);
    assert.strictEqual(ap.status, 200, JSON.stringify(ap.corpo));
    assert.deepStrictEqual([ap.corpo.status, ap.corpo.assinatura.plano_loja_id], ['ativa', 'start']);
    assert.ok(ap.corpo.assinatura.teste_ate && ap.corpo.assinatura.checkout_id.startsWith('loja-'));
    // Loja que já existia por taxa continua podendo ser ajustada pelo Admin
    // (retrocompatibilidade): as condições comerciais seguem aceitando taxa.
    const cond = await app.chamar(
      'POST',
      `/admin/lojas/${cand.corpo.id}/condicoes`,
      { modalidade: 'taxa', taxa_percentual: 7.5 },
      admin,
    );
    assert.strictEqual(cond.status, 200, JSON.stringify(cond.corpo));
    assert.strictEqual(cond.corpo.taxa_percentual, 7.5);
    const ficha = await app.chamar('GET', '/conta/loja', null, daConta);
    assert.deepStrictEqual([ficha.corpo.situacao, ficha.corpo.condicoes.taxa_percentual], ['na_vitrine', 7.5]);

    // Espaço enviado → fila → ajuste com motivo → a dona vê → reenvio → aprovação.
    const esp = await app.chamar('POST', '/conta/loja/espacos', ESPACO('rota-1'), daConta);
    assert.strictEqual(esp.status, 201, JSON.stringify(esp.corpo));
    assert.strictEqual(esp.corpo.status, 'pendente_aprovacao');
    const fila = await app.chamar('GET', '/admin/lojas/espacos/pendentes', null, admin);
    assert.ok(fila.corpo.some((x) => x.id === esp.corpo.id));
    const semMotivo = await app.chamar(
      'POST',
      `/admin/lojas/espacos/${esp.corpo.id}/revisao`,
      { acao: 'ajuste' },
      admin,
    );
    assert.strictEqual(semMotivo.status, 400);
    const aj = await app.chamar(
      'POST',
      `/admin/lojas/espacos/${esp.corpo.id}/revisao`,
      { acao: 'ajuste', motivo: 'Informe o endereço completo' },
      admin,
    );
    assert.strictEqual(aj.corpo.status, 'ajuste_solicitado');
    const vistaDona = (await app.chamar('GET', '/conta/loja', null, daConta)).corpo.espacos.find(
      (x) => x.id === esp.corpo.id,
    );
    assert.strictEqual(vistaDona.revisao_motivo, 'Informe o endereço completo');
    const reenvio = await app.chamar(
      'PATCH',
      `/conta/loja/espacos/${esp.corpo.id}`,
      { endereco: 'Rua Nove de Julho, 500', status: 'publicado' },
      daConta,
    );
    assert.strictEqual(reenvio.corpo.status, 'pendente_aprovacao');
    assert.strictEqual(
      (await app.chamar('POST', '/admin/lojas/espacos/999999999/revisao', { acao: 'aprovar' }, admin)).status,
      404,
    );
    const ok = await app.chamar('POST', `/admin/lojas/espacos/${esp.corpo.id}/revisao`, { acao: 'aprovar' }, admin);
    assert.strictEqual(ok.corpo.status, 'publicado');
    assert.strictEqual(ok.corpo.aprovado_por, 'admin-teste', 'o Admin vê quem aprovou');
    assert.strictEqual((await app.chamar('GET', `/marketplace/api/lojas/${ap.corpo.slug}/espacos/rota-1`)).status, 200);
    // A dona não vê o login de quem operou no Admin: nem no painel, nem na
    // resposta da edição, nem na exportação LGPD.
    const painel = await app.chamar('GET', '/conta/loja', null, daConta);
    const noPainel = painel.corpo.espacos.find((x) => x.id === esp.corpo.id);
    assert.ok(noPainel.aprovado_em && !('aprovado_por' in noPainel));
    const editado = await app.chamar(
      'PATCH',
      `/conta/loja/espacos/${esp.corpo.id}`,
      { descricao: 'Nova descrição' },
      daConta,
    );
    assert.ok(editado.corpo.aprovado_em && !('aprovado_por' in editado.corpo));
    const g0 = await lojaAguardandoPagamento('mensal');
    const fichaG0 = await app.chamar('GET', '/conta/loja', null, { 'x-conta': String(g0.conta.id) });
    assert.ok(fichaG0.corpo.assinatura.id && !('criado_por' in fichaG0.corpo.assinatura));
    const exp = await require('../src/titular/repository').exportarConta(conta.id);
    assert.ok(exp.espacos_da_loja.length && exp.espacos_da_loja.every((x) => !('aprovado_por' in x)));
    const expG0 = await require('../src/titular/repository').exportarConta(g0.conta.id);
    assert.ok(expG0.assinaturas_da_loja.length && expG0.assinaturas_da_loja.every((x) => !('criado_por' in x)));
    assert.ok(!JSON.stringify([painel.corpo, editado.corpo, fichaG0.corpo, exp, expG0]).includes('admin-teste'));

    // Foto nova num espaço aprovado: volta à fila (a foto é recodificada pelo
    // FFmpeg — sem ele na máquina, esta parte é pulada).
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    if (require('./apoio-imagem').temFfmpeg) {
      const real = require('./apoio-imagem').pngComTransparencia({ largura: 64, altura: 64 });
      const foto = await app.subir(`/conta/loja/espacos/${esp.corpo.id}/foto`, real, 'f.png', daConta);
      assert.strictEqual(foto.status, 200, JSON.stringify(foto.corpo));
      assert.strictEqual(foto.corpo.revisao_exigida, true);
      assert.strictEqual((await doEspaco(esp.corpo.id)).status, 'pendente_aprovacao');
      assert.strictEqual(
        (await app.chamar('GET', `/marketplace/api/lojas/${ap.corpo.slug}/espacos/rota-1`)).status,
        404,
      );
    }

    // Filtros pela rota: opções e parâmetro inválido.
    const opcoes = await app.chamar('GET', '/marketplace/api/filtros');
    assert.strictEqual(opcoes.status, 200);
    assert.ok(Array.isArray(opcoes.corpo.cidades) && Array.isArray(opcoes.corpo.tipos));
    assert.strictEqual((await app.chamar('GET', '/marketplace/api/espacos?ordem=preco')).status, 400);
    assert.strictEqual(
      (await app.chamar('GET', '/marketplace/api/espacos?disponibilidade=com_vaga&ordem=avaliados')).status,
      200,
    );

    // Aguardando pagamento: lê o painel, não configura. Encerrada: idem.
    const g = await lojaAguardandoPagamento('mensal');
    const daG = { 'x-conta': String(g.conta.id) };
    assert.strictEqual((await app.chamar('GET', '/conta/loja', null, daG)).corpo.situacao, 'aguardando_pagamento');
    for (const [m, c, corpo] of [
      ['PATCH', '/conta/loja', { descricao: 'x' }],
      ['POST', '/conta/loja/espacos', ESPACO('g-1')],
      ['PATCH', '/conta/loja/espacos/1', { descricao: 'x' }],
      ['POST', '/conta/loja/espacos/1/formatos', { nome: 'F', sob_consulta: true }],
      ['PATCH', '/conta/loja/formatos/1', { nome: 'F' }],
      ['DELETE', '/conta/loja/formatos/1', null],
    ]) {
      const r = await app.chamar(m, c, corpo, daG);
      assert.strictEqual(r.status, 409, `${m} ${c}`);
      assert.strictEqual(r.corpo.status, 'aguardando_pagamento');
    }
    assert.strictEqual((await app.subir('/conta/loja/logo', PNG, 'l.png', daG)).status, 409);
    assert.strictEqual((await app.chamar('GET', '/conta/loja/contatos', null, daG)).status, 200);
    await lojas.mudarStatus(g.lojaId, 'encerrada', 'teste', ADMIN);
    const enc = await app.chamar('PATCH', '/conta/loja', { descricao: 'x' }, daG);
    assert.deepStrictEqual([enc.status, enc.corpo.status], [409, 'encerrada']);
  } finally {
    await app.fechar();
    if (capturaAntes === undefined) delete process.env.STORAGE_CAPTURA;
    else process.env.STORAGE_CAPTURA = capturaAntes;
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('anti-spam nas rotas: o campo isca preenchido responde como sucesso e não grava nada', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const { slug, lojaId } = await lojaPorTaxa();
    const e = await publicar(lojaId, ESPACO('isca-1'));
    const contato = await app.chamar('POST', `/marketplace/api/lojas/${slug}/contato`, {
      nome: 'Robô',
      email: 'robo@example.com',
      mensagem: 'compre já',
      site: 'https://spam.example',
    });
    assert.deepStrictEqual([contato.status, contato.corpo.ok, contato.corpo.id], [201, true, undefined]);
    const av = await app.chamar('POST', `/marketplace/api/lojas/${slug}/espacos/isca-1/avaliacoes`, {
      nota: 1,
      autor: 'Robô',
      site: 'x',
    });
    assert.deepStrictEqual([av.status, av.corpo.status], [201, 'pendente']);
    const { rows } = await pool.query(
      `SELECT (SELECT count(*)::int FROM lojas_contatos WHERE loja_id = $1) AS contatos,
              (SELECT count(*)::int FROM lojas_espacos_avaliacoes WHERE espaco_id = $2) AS avaliacoes`,
      [lojaId, e.id],
    );
    assert.deepStrictEqual(rows[0], { contatos: 0, avaliacoes: 0 });
    // Campo vazio (a pessoa de verdade): grava.
    const real = await app.chamar('POST', `/marketplace/api/lojas/${slug}/contato`, {
      nome: 'Pessoa',
      email: 'pessoa@example.com',
      mensagem: 'Quero saber o preço',
      site: '',
    });
    assert.strictEqual(real.status, 201);
    assert.ok(real.corpo.id);
  } finally {
    await app.fechar();
  }
});

test('prévia de link: /loja/<slug> e /loja/<slug>/<espaco> com og:title, og:description e og:image (foto, logo ou a marca); botões de compartilhar', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const { slug, lojaId } = await lojaPorTaxa();
    await pool.query("UPDATE lojas SET nome = 'Painéis & Cia', descricao = 'Telas no centro de Matão' WHERE id = $1", [
      lojaId,
    ]);
    await publicar(lojaId, ESPACO('og-1', { descricao: 'Painel na praça' }));
    const marca = '<meta property="og:image" content="https://mostrai.sancocore.com.br/img/logo-mostrai-full.png">';
    let p = await app.pagina(`/loja/${slug}`);
    assert.strictEqual(p.status, 200);
    assert.ok(
      p.html.includes('<meta property="og:title" content="Painéis &amp; Cia — Matão/SP">'),
      p.html.slice(0, 1500),
    );
    assert.ok(p.html.includes('<meta property="og:description" content="Telas no centro de Matão">'));
    assert.ok(p.html.includes(marca), 'sem foto nem logo: a marca da Mostraí');
    assert.ok(p.html.includes('<meta name="twitter:card" content="summary_large_image">'));
    assert.ok(p.html.includes('id="btnCompartilhar"') && p.html.includes('id="btnCopiarLink"'));
    assert.ok(p.html.includes('name="site"'), 'campo isca no formulário de contato');
    assert.ok(!p.html.includes('{{'));

    // Logo completa (https) vale; endereço relativo não serve de prévia.
    await pool.query("UPDATE lojas SET logo_url = 'https://exemplo.supabase.co/logo.png' WHERE id = $1", [lojaId]);
    await pool.query("UPDATE lojas_espacos SET foto_url = '/e2e-storage/foto.png' WHERE loja_id = $1", [lojaId]);
    p = await app.pagina(`/loja/${slug}`);
    assert.ok(p.html.includes('<meta property="og:image" content="https://exemplo.supabase.co/logo.png">'));
    // Foto completa do espaço: primeiro lugar.
    await pool.query("UPDATE lojas_espacos SET foto_url = 'https://exemplo.supabase.co/foto.png' WHERE loja_id = $1", [
      lojaId,
    ]);
    p = await app.pagina(`/loja/${slug}`);
    assert.ok(p.html.includes('<meta property="og:image" content="https://exemplo.supabase.co/foto.png">'));
    const d = await app.pagina(`/loja/${slug}/og-1`);
    assert.strictEqual(d.status, 200);
    assert.ok(d.html.includes('<meta property="og:image" content="https://exemplo.supabase.co/foto.png">'));
    assert.ok(d.html.includes('<meta property="og:description" content="Painel na praça">'));
    assert.ok(d.html.includes('id="btnCompartilhar"') && d.html.includes('id="btnCopiarLink"'));
    assert.ok(!d.html.includes('{{'));

    // Loja esperando o pagamento não tem página.
    const g = await lojaAguardandoPagamento('mensal');
    assert.strictEqual((await app.pagina(`/loja/${g.slug}`)).status, 404);
  } finally {
    await app.fechar();
  }
});

test('páginas do Marketplace: todo HTML sai com no-store e no-transform (a borda não injeta script — decisão D6)', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const { slug, lojaId } = await lojaPorTaxa();
    await publicar(lojaId, ESPACO('d6-1'));
    for (const caminho of [
      '/marketplace',
      '/anunciante/minha-loja',
      '/anunciante/criar-loja',
      `/loja/${slug}`,
      `/loja/${slug}/d6-1`,
    ]) {
      const p = await app.pagina(caminho);
      assert.strictEqual(p.status, 200, caminho);
      assert.strictEqual(p.cache, 'no-store, no-transform', caminho);
    }
  } finally {
    await app.fechar();
  }
});

// ---------------------------------------------------------------------------
// 8. NÃO-INTERFERÊNCIA com a rede própria (Mostraí Core) — o caminho por taxa
// e a curadoria inteira (envio, ajuste, aprovação, mudança crítica, bloqueio,
// condições). O caminho no contrato está em marketplace-lojas.test.js.
test('rede própria intacta: playlist idêntica, conta sem plano/ciclo/obrigação novos e rotas da Core passam direto pelo Marketplace', async () => {
  const conta = await novaConta({ plano: 'essencial-1m' });
  const urlDaPeca = `https://exemplo.test/mf-${sufixo()}.mp4`;
  const c = await criativosRepo.criar({
    anunciante_id: conta.id,
    arquivo_original_url: 'original.mp4',
    arquivo_normalizado_url: urlDaPeca,
    thumbnail_url: null,
    duracao_segundos: 15,
  });
  await criativosRepo.atualizar(c.id, { status: 'aprovado' });
  const { rows } = await pool.query(
    `INSERT INTO pontos (nome, endereco, cidade, uf, cep, segmento, responsavel_nome, responsavel_contato, horario_semanal)
     VALUES ($1, 'R', 'Matão', 'SP', '1', 'outro', 'R', '1', $2) RETURNING id`,
    [`MF ${sufixo()}`, JSON.stringify(HORARIO_24H)],
  );
  const pontoId = rows[0].id;
  criados.pontos.push(pontoId);
  await tirarDoSorteio(pontoId);
  const tela = await dispositivosRepo.criar(pontoId, {});
  await instalarPlayer(tela.id);
  await pool.query(
    'INSERT INTO anunciantes_pontos (anunciante_id, ponto_id, escolhido_em) VALUES ($1, $2, clock_timestamp())',
    [conta.id, pontoId],
  );
  const hora = new Date();
  hora.setMinutes(0, 0, 0);
  const gerar = async () => {
    await pool.query('DELETE FROM playlist_hora_congelada WHERE dispositivo_id = $1', [tela.id]);
    await pool.query('DELETE FROM exibicoes_contador WHERE dispositivo_id = $1', [tela.id]);
    await pool.query('DELETE FROM midias_exibicoes_contador WHERE dispositivo_id = $1', [tela.id]);
    const { servidorAgora: _relogio, ...envelope } = await gerador.gerarPlaylistDaHora(
      await dispositivosRepo.buscarComPonto(tela.id),
      hora,
    );
    return envelope;
  };
  const retrato = async () =>
    (
      await pool.query(
        `SELECT (SELECT plano_id FROM anunciantes WHERE id = $1) AS plano,
                (SELECT count(*)::int FROM assinaturas WHERE anunciante_id = $1) AS assinaturas,
                (SELECT count(*)::int FROM ciclos_contratados WHERE anunciante_id = $1) AS ciclos,
                (SELECT count(*)::int FROM obrigacoes_veiculacao WHERE anunciante_id = $1) AS obrigacoes,
                (SELECT count(*)::int FROM anunciantes_pontos WHERE anunciante_id = $1) AS escolhas,
                (SELECT count(*)::int FROM dispositivos WHERE ponto_id = $2) AS telas,
                (SELECT status FROM pontos WHERE id = $2) AS status_ponto`,
        [conta.id, pontoId],
      )
    ).rows[0];

  const antes = await gerar();
  const coreAntes = await retrato();
  assert.ok(JSON.stringify(antes).includes(urlDaPeca));

  // O funil inteiro com a própria conta anunciante virando loja por taxa.
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(`Telas da Conta ${sufixo()}`, 'taxa'));
  await lojas.aprovarLoja(cand.id, { taxa_percentual: 15 }, ADMIN);
  const e = await enviar(cand.id, ESPACO('core-1', { tipo: 'tela_indoor' }));
  await lojas.revisarEspaco(e.id, { acao: 'ajuste', motivo: 'Falta a foto do local' }, ADMIN);
  await lojas.atualizarEspaco(cand.id, e.id, { status: 'publicado' }, ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await lojas.criarFormato(cand.id, e.id, { nome: 'Pacote', sob_consulta: true }, ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await lojas.atualizarEspaco(cand.id, e.id, { nome: 'Tela da recepção' }, ADMIN);
  await lojas.moderarEspaco(cand.id, e.id, { acao: 'bloquear', motivo: 'conferência' }, ADMIN);
  await lojas.moderarEspaco(cand.id, e.id, { acao: 'liberar' }, ADMIN);
  await lojas.atualizarEspaco(cand.id, e.id, { status: 'publicado' }, ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await lojas.alterarCondicoes(cand.id, { modalidade: 'taxa', taxa_percentual: 9 }, ADMIN);
  await lojas.registrarContato(cand.slug, {
    nome: 'Cliente',
    email: 'c@example.com',
    mensagem: 'oi',
    espaco: 'core-1',
  });
  await lojaAguardandoPagamento('anual');

  assert.deepStrictEqual(await gerar(), antes, 'a playlist da rede própria não muda');
  assert.deepStrictEqual(await retrato(), coreAntes, 'nada da Core muda para a conta e o ponto');
  const p = await papeis(conta.id);
  assert.ok(p.includes('anunciante') && p.includes('loja'));

  // Rotas: ligado ou desligado, o que é da Core passa pelo router do
  // Marketplace sem ser tocado (nem pelas travas da dona da loja).
  for (const chave of ['1', undefined]) {
    if (chave) process.env.MARKETPLACE_ATIVO = chave;
    else delete process.env.MARKETPLACE_ATIVO;
    const app = await subirApp({ core: true });
    try {
      for (const caminho of [
        '/admin/resumo',
        '/admin/anunciantes',
        '/admin/lojistas',
        '/api/playlist/1',
        '/player/config',
        '/conta/perfil',
        '/conta/lojas',
        '/anunciante/painel',
        '/lojas',
        '/marketplaces',
      ]) {
        const r = await app.chamar('GET', caminho, null, { 'x-conta': String(conta.id) });
        assert.deepStrictEqual(
          [r.status, r.corpo?.core, r.corpo?.caminho],
          [200, true, caminho],
          `${chave} ${caminho}`,
        );
      }
    } finally {
      await app.fechar();
    }
  }
});
