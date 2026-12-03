require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const session = require('express-session');

// Marketplace — categorias criadas pela própria loja (pedido do dono de
// 03/12/2026, migration 130). Cada loja organiza os pontos dela com as
// categorias que fizerem sentido para o negócio ("Painel de LED", "Outdoor
// beira de pista", "Outdoor de lona"...). Cobre:
//   1. CRUD pela dona (criar, listar com contagem, renomear, reordenar,
//      excluir), nos dois endereços da rota, com nome limpo e sem repetir;
//   2. limite de 30 por loja e o gate de configuração;
//   3. o ponto com categoria (criar, trocar, tirar) e a exclusão que deixa o
//      ponto "Sem categoria" (ON DELETE SET NULL), sem apagar nada;
//   4. isolamento: a loja A não edita, não exclui nem vincula categoria da B
//      (rota e banco);
//   5. vitrine, página da loja (filtro por categoria) e página do ponto;
//   6. RLS na tabela nova, migration só do Marketplace;
//   7. Mostraí Core intacta: playlist idêntica e rotas da Core sem toque.

process.env.MARKETPLACE_ATIVO = '1';

const sufixo = () => randomUUID().slice(0, 8);
const ADMIN = { operador: 'admin-teste', operadorAccess: null };
const RAIZ = path.join(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');

const pool = require('../src/db/pool');
const lojas = require('../src/lojas/repository');
const anunciantesRepo = require('../src/anunciantes/repository');
const criativosRepo = require('../src/anunciantes/criativos-repository');
const dispositivosRepo = require('../src/dispositivos/repository');
const gerador = require('../src/playlist/gerador');
const { instalarPlayer, tirarDoSorteio } = require('./apoio-player');
const { hojeComercial } = require('../src/lib/vigencia');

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
  await pool.end();
});

async function novaConta(extra = {}) {
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Categorias ${sufixo()}`,
    cpf_cnpj: randomUUID().replace(/-/g, '').slice(0, 11),
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `categorias-${randomUUID()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
    ...extra,
  });
  return anunciantesRepo.buscarPorId(conta.id);
}

// Loja aprovada no Start (3 dias grátis): na vitrine e configurável.
async function lojaAprovada(conta = null) {
  const dona = conta || (await novaConta());
  const cand = await lojas.candidatarLoja(dona.id, {
    nome: `Mídia ${sufixo()}`,
    documento: '11.222.333/0001-81',
    razao_social: 'Mídia Categorias Ltda',
    whatsapp: '(16) 99999-0000',
    email: 'loja@example.com',
    cidade: 'Matão',
    uf: 'SP',
    plano_loja_id: 'pro',
  });
  const ap = await lojas.aprovarCandidatura(cand.id, { inicio: hojeComercial(new Date()) }, ADMIN);
  return { conta: dona, lojaId: cand.id, slug: ap.slug };
}

const ESPACO = (slug, extra = {}) => ({
  slug,
  nome: `Ponto ${slug}`,
  tipo: 'outdoor',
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

async function subirApp({ core = false } = {}) {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use(session({ secret: 'teste-categorias', resave: false, saveUninitialized: false }));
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
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ erro: err.message }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const chamar = async (metodo, caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        ...cabecalhos,
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  return { chamar, fechar: () => new Promise((r) => server.close(r)) };
}

// ===========================================================================
// 1. CRUD pela dona.
test('dona: cria, lista com contagem, renomeia, reordena e exclui — nos dois endereços da rota', async () => {
  const app = await subirApp();
  try {
    const { conta } = await lojaAprovada();
    const eu = { 'X-Conta': String(conta.id) };
    const vazia = await app.chamar('GET', '/anunciante/api/minha-loja/categorias', null, eu);
    assert.strictEqual(vazia.status, 200, JSON.stringify(vazia.corpo));
    assert.deepStrictEqual(vazia.corpo, { limite: 30, categorias: [] });

    // Espaços nas pontas e duplicados são normalizados.
    const led = await app.chamar('POST', '/anunciante/api/minha-loja/categorias', { nome: '  Painel   de LED ' }, eu);
    assert.strictEqual(led.status, 201, JSON.stringify(led.corpo));
    assert.strictEqual(led.corpo.nome, 'Painel de LED');
    assert.strictEqual(led.corpo.slug, 'painel-de-led');
    assert.strictEqual(led.corpo.total_espacos, 0);
    const lona = await app.chamar('POST', '/conta/loja/categorias', { nome: 'Outdoor de lona' }, eu);
    assert.strictEqual(lona.status, 201);
    assert.ok(lona.corpo.ordem > led.corpo.ordem, 'a nova vai para o fim');

    // Nome repetido na mesma loja (maiúscula, acento ou pontuação diferente): 409 claro.
    for (const nome of ['painel de led', 'Painel de LÉD', 'Painel-de-LED']) {
      const r = await app.chamar('POST', '/conta/loja/categorias', { nome }, eu);
      assert.strictEqual(r.status, 409, nome);
      assert.match(r.corpo.erro, /já tem uma categoria com esse nome/);
    }
    // Texto limpo: HTML/script recusado, tamanho controlado, só símbolo não vale.
    for (const nome of ['<script>alert(1)</script>', '<b>LED</b>', 'a', 'x'.repeat(61), '', '   ', '!!!']) {
      const r = await app.chamar('POST', '/conta/loja/categorias', { nome }, eu);
      assert.strictEqual(r.status, 400, `${nome} → ${r.status}`);
    }
    const { rows: html } = await pool.query("SELECT count(*)::int AS n FROM lojas_categorias WHERE nome ~ '[<>]'");
    assert.strictEqual(html[0].n, 0, 'nada com sinal de HTML gravado');

    // Renomear (e o slug acompanha); renomear para um nome que já existe: 409.
    const ren = await app.chamar(
      'PATCH',
      `/anunciante/api/minha-loja/categorias/${lona.corpo.id}`,
      { nome: 'Outdoor beira de pista' },
      eu,
    );
    assert.strictEqual(ren.status, 200, JSON.stringify(ren.corpo));
    assert.strictEqual(ren.corpo.slug, 'outdoor-beira-de-pista');
    const repetida = await app.chamar(
      'PATCH',
      `/conta/loja/categorias/${lona.corpo.id}`,
      { nome: 'PAINEL DE LED' },
      eu,
    );
    assert.strictEqual(repetida.status, 409);
    const nada = await app.chamar('PATCH', `/conta/loja/categorias/${lona.corpo.id}`, {}, eu);
    assert.strictEqual(nada.status, 400);

    // Reordenar: a lista sai na ordem pedida.
    await app.chamar('PATCH', `/conta/loja/categorias/${lona.corpo.id}`, { ordem: 0 }, eu);
    await app.chamar('PATCH', `/conta/loja/categorias/${led.corpo.id}`, { ordem: 1 }, eu);
    const lista = await app.chamar('GET', '/conta/loja/categorias', null, eu);
    assert.deepStrictEqual(
      lista.corpo.categorias.map((c) => c.nome),
      ['Outdoor beira de pista', 'Painel de LED'],
    );
    // A ficha do painel também traz as categorias.
    const ficha = await app.chamar('GET', '/conta/loja', null, eu);
    assert.strictEqual(ficha.corpo.categorias.length, 2);

    // Excluir.
    const del = await app.chamar('DELETE', `/anunciante/api/minha-loja/categorias/${led.corpo.id}`, null, eu);
    assert.strictEqual(del.status, 200, JSON.stringify(del.corpo));
    assert.deepStrictEqual(del.corpo, { removida: true, id: led.corpo.id, espacos_sem_categoria: 0 });
    const denovo = await app.chamar('DELETE', `/conta/loja/categorias/${led.corpo.id}`, null, eu);
    assert.strictEqual(denovo.status, 404);

    // Sem sessão: 401. Conta sem loja: 404.
    assert.strictEqual((await app.chamar('GET', '/conta/loja/categorias')).status, 401);
    assert.strictEqual((await app.chamar('POST', '/anunciante/api/minha-loja/categorias', { nome: 'X1' })).status, 401);
    const semLoja = await novaConta();
    const r = await app.chamar('GET', '/conta/loja/categorias', null, { 'X-Conta': String(semLoja.id) });
    assert.strictEqual(r.status, 404);
  } finally {
    await app.fechar();
  }
});

test('limite de 30 categorias por loja, e loja encerrada só lê', async () => {
  const { lojaId } = await lojaAprovada();
  for (let i = 1; i <= 30; i++) await lojas.criarCategoria(lojaId, { nome: `Categoria ${i}` }, ADMIN);
  await assert.rejects(
    () => lojas.criarCategoria(lojaId, { nome: 'Categoria 31' }, ADMIN),
    (err) => err.status === 409 && /até 30 categorias/.test(err.message),
  );
  assert.strictEqual((await lojas.listarCategorias(lojaId)).length, 30);

  // Gate de configuração (o mesmo dos espaços): encerrada não cria nem exclui.
  const app = await subirApp();
  try {
    const { conta, lojaId: outra } = await lojaAprovada();
    const eu = { 'X-Conta': String(conta.id) };
    const c = await app.chamar('POST', '/conta/loja/categorias', { nome: 'Totem indoor' }, eu);
    assert.strictEqual(c.status, 201);
    await lojas.mudarStatus(outra, 'encerrada', 'teste do gate', ADMIN);
    assert.strictEqual((await app.chamar('GET', '/conta/loja/categorias', null, eu)).status, 200);
    assert.strictEqual((await app.chamar('POST', '/conta/loja/categorias', { nome: 'Lona' }, eu)).status, 409);
    assert.strictEqual(
      (await app.chamar('PATCH', `/conta/loja/categorias/${c.corpo.id}`, { nome: 'Lona' }, eu)).status,
      409,
    );
    assert.strictEqual((await app.chamar('DELETE', `/conta/loja/categorias/${c.corpo.id}`, null, eu)).status, 409);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 2. O ponto com categoria, e a exclusão que não apaga nada.
test('ponto: cria com categoria, troca, tira; excluir a categoria deixa o ponto "Sem categoria"', async () => {
  const app = await subirApp();
  try {
    const { conta, lojaId } = await lojaAprovada();
    const eu = { 'X-Conta': String(conta.id) };
    const led = (await app.chamar('POST', '/conta/loja/categorias', { nome: 'Painel de LED' }, eu)).corpo;
    const lona = (await app.chamar('POST', '/conta/loja/categorias', { nome: 'Outdoor de lona' }, eu)).corpo;

    const criado = await app.chamar(
      'POST',
      '/conta/loja/espacos',
      ESPACO(`cat-${sufixo()}`, { status: 'rascunho', categoria_id: String(led.id) }),
      eu,
    );
    assert.strictEqual(criado.status, 201, JSON.stringify(criado.corpo));
    assert.strictEqual(criado.corpo.categoria_id, led.id);
    assert.deepStrictEqual(criado.corpo.categoria, { id: led.id, nome: 'Painel de LED', slug: 'painel-de-led' });

    // Trocar a categoria de um ponto APROVADO não derruba a aprovação (não é campo crítico).
    await lojas.atualizarEspaco(lojaId, criado.corpo.id, { status: 'publicado' }, ADMIN);
    await lojas.revisarEspaco(criado.corpo.id, { acao: 'aprovar' }, ADMIN);
    const troca = await app.chamar('PATCH', `/conta/loja/espacos/${criado.corpo.id}`, { categoria_id: lona.id }, eu);
    assert.strictEqual(troca.status, 200, JSON.stringify(troca.corpo));
    assert.strictEqual(troca.corpo.categoria.nome, 'Outdoor de lona');
    assert.strictEqual(troca.corpo.status, 'publicado');
    assert.strictEqual(troca.corpo.revisao_exigida, false);

    // A lista conta os pontos de cada categoria.
    const lista = (await app.chamar('GET', '/conta/loja/categorias', null, eu)).corpo.categorias;
    assert.deepStrictEqual(Object.fromEntries(lista.map((c) => [c.nome, c.total_espacos])), {
      'Painel de LED': 0,
      'Outdoor de lona': 1,
    });

    // Excluir a categoria em uso: o ponto continua, sem categoria, na vitrine.
    const del = await app.chamar('DELETE', `/conta/loja/categorias/${lona.id}`, null, eu);
    assert.strictEqual(del.corpo.espacos_sem_categoria, 1);
    const { rows } = await pool.query('SELECT status, categoria_id, loja_id FROM lojas_espacos WHERE id = $1', [
      criado.corpo.id,
    ]);
    assert.deepStrictEqual(rows[0], { status: 'publicado', categoria_id: null, loja_id: lojaId });

    // Tirar a categoria (vazio = "Sem categoria") e voltar a pôr.
    await app.chamar('PATCH', `/conta/loja/espacos/${criado.corpo.id}`, { categoria_id: led.id }, eu);
    const tirar = await app.chamar('PATCH', `/conta/loja/espacos/${criado.corpo.id}`, { categoria_id: '' }, eu);
    assert.strictEqual(tirar.status, 200);
    assert.strictEqual(tirar.corpo.categoria_id, null);
    assert.strictEqual(tirar.corpo.categoria, null);
    // Categoria que não existe: 400.
    const inexistente = await app.chamar(
      'PATCH',
      `/conta/loja/espacos/${criado.corpo.id}`,
      { categoria_id: 999999999 },
      eu,
    );
    assert.strictEqual(inexistente.status, 400);
    const lixo = await app.chamar('PATCH', `/conta/loja/espacos/${criado.corpo.id}`, { categoria_id: 'abc' }, eu);
    assert.strictEqual(lixo.status, 400);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 3. Isolamento entre lojas.
test('isolamento: a loja A não edita, não exclui nem vincula categoria da loja B (rota e banco)', async () => {
  const app = await subirApp();
  try {
    const a = await lojaAprovada();
    const b = await lojaAprovada();
    const contaA = { 'X-Conta': String(a.conta.id) };
    const daB = await lojas.criarCategoria(b.lojaId, { nome: 'Empena' }, ADMIN);

    // Editar ou excluir pela rota da A: 404 (não revela que existe).
    const patch = await app.chamar('PATCH', `/conta/loja/categorias/${daB.id}`, { nome: 'Roubada' }, contaA);
    assert.strictEqual(patch.status, 404);
    const del = await app.chamar('DELETE', `/anunciante/api/minha-loja/categorias/${daB.id}`, null, contaA);
    assert.strictEqual(del.status, 404);
    const listaA = await app.chamar('GET', '/conta/loja/categorias', null, contaA);
    assert.deepStrictEqual(listaA.corpo.categorias, [], 'a A não vê a categoria da B');
    assert.strictEqual((await lojas.listarCategorias(b.lojaId))[0].nome, 'Empena', 'a da B continua igual');

    // Vincular categoria da B a ponto da A: 400, no cadastro e na edição.
    const criar = await app.chamar(
      'POST',
      '/conta/loja/espacos',
      ESPACO(`iso-${sufixo()}`, { status: 'rascunho', categoria_id: daB.id }),
      contaA,
    );
    assert.strictEqual(criar.status, 400, JSON.stringify(criar.corpo));
    assert.match(criar.corpo.erro, /categoria não encontrada nesta loja/);
    const espA = await lojas.criarEspaco(a.lojaId, ESPACO(`iso-${sufixo()}`, { status: 'rascunho' }), ADMIN);
    const editar = await app.chamar('PATCH', `/conta/loja/espacos/${espA.id}`, { categoria_id: daB.id }, contaA);
    assert.strictEqual(editar.status, 400);

    // E o banco recusa sozinho (chave composta categoria_id + loja_id).
    await assert.rejects(
      () => pool.query('UPDATE lojas_espacos SET categoria_id = $1 WHERE id = $2', [daB.id, espA.id]),
      (err) => err.code === '23503',
    );

    // O Admin (e só ele) mexe na categoria de qualquer loja.
    const adm = { 'X-Admin': '1' };
    const doAdmin = await app.chamar('GET', `/admin/lojas/${b.lojaId}/categorias`, null, adm);
    assert.strictEqual(doAdmin.status, 200);
    assert.strictEqual(doAdmin.corpo[0].nome, 'Empena');
    const loteErrado = await app.chamar('DELETE', `/admin/lojas/${a.lojaId}/categorias/${daB.id}`, null, adm);
    assert.strictEqual(loteErrado.status, 404, 'a categoria tem de ser da loja do endereço');
    const excluiu = await app.chamar('DELETE', `/admin/lojas/${b.lojaId}/categorias/${daB.id}`, null, adm);
    assert.strictEqual(excluiu.status, 200);
    const { rows: ev } = await pool.query(
      "SELECT autor FROM lojas_eventos WHERE loja_id = $1 AND acao = 'categoria_excluida'",
      [b.lojaId],
    );
    assert.strictEqual(ev.length, 1, 'o histórico da loja registra');
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 4. Vitrine, página da loja e página do ponto.
test('vitrine: categoria no card, filtro e busca por categoria; página da loja com filtro; página do ponto com o selo', async () => {
  const app = await subirApp();
  try {
    const { lojaId, slug } = await lojaAprovada();
    const nomeLed = `Painel de LED ${sufixo()}`;
    const led = await lojas.criarCategoria(lojaId, { nome: nomeLed }, ADMIN);
    const lona = await lojas.criarCategoria(lojaId, { nome: 'Outdoor de lona' }, ADMIN);
    const vazia = await lojas.criarCategoria(lojaId, { nome: 'Sem ponto nenhum' }, ADMIN);
    const p1 = `led-${sufixo()}`;
    await publicar(lojaId, ESPACO(p1, { tipo: 'painel_led', categoria_id: led.id }));
    await publicar(lojaId, ESPACO(`lona-${sufixo()}`, { categoria_id: lona.id }));
    await publicar(lojaId, ESPACO(`solto-${sufixo()}`));
    // Rascunho com categoria não entra na vitrine nem no filtro.
    await lojas.criarEspaco(lojaId, ESPACO(`rasc-${sufixo()}`, { status: 'rascunho', categoria_id: vazia.id }), ADMIN);

    // Vitrine geral: o card traz a categoria (nome e slug, sem id).
    const todos = await app.chamar('GET', '/marketplace/api/espacos');
    const daLoja = todos.corpo.filter((e) => e.loja_slug === slug);
    assert.strictEqual(daLoja.length, 3);
    const card = daLoja.find((e) => e.slug === p1);
    assert.deepStrictEqual(card.categoria, { nome: nomeLed, slug: led.slug });
    assert.strictEqual(daLoja.filter((e) => e.categoria === null).length, 1);

    // Filtro por categoria (pelo nome, sem distinguir maiúscula) e busca.
    const filtrado = await app.chamar(
      'GET',
      `/marketplace/api/espacos?categoria=${encodeURIComponent(nomeLed.toUpperCase())}`,
    );
    assert.deepStrictEqual(
      filtrado.corpo.map((e) => e.slug),
      [p1],
    );
    const busca = await app.chamar('GET', `/marketplace/api/espacos?q=${encodeURIComponent(nomeLed.slice(-8))}`);
    assert.ok(
      busca.corpo.some((e) => e.slug === p1),
      'a busca acha pelo nome da categoria',
    );
    const filtros = await app.chamar('GET', '/marketplace/api/filtros');
    assert.ok(filtros.corpo.categorias.some((c) => c.nome === nomeLed && c.total === 1));
    assert.ok(!filtros.corpo.categorias.some((c) => c.nome === 'Sem ponto nenhum'), 'só categoria com ponto publicado');
    // Prioridade dos planos continua: o Pro desta loja vem antes do Start de outra.
    const outra = await lojas.candidatarLoja((await novaConta()).id, {
      nome: `Start ${sufixo()}`,
      documento: '11.222.333/0001-81',
      razao_social: 'Start Ltda',
      whatsapp: '(16) 99999-0000',
      email: 'start@example.com',
      cidade: 'Matão',
      uf: 'SP',
      plano_loja_id: 'start',
    });
    const apOutra = await lojas.aprovarCandidatura(outra.id, { inicio: hojeComercial(new Date()) }, ADMIN);
    const lonaStart = await lojas.criarCategoria(outra.id, { nome: 'outdoor de LONA' }, ADMIN);
    await publicar(outra.id, ESPACO(`start-${sufixo()}`, { categoria_id: lonaStart.id }));
    const lonas = await app.chamar('GET', '/marketplace/api/espacos?categoria=Outdoor%20de%20lona');
    const ordem = lonas.corpo.map((e) => e.loja_slug).filter((s) => s === slug || s === apOutra.slug);
    assert.deepStrictEqual(ordem, [slug, apOutra.slug], 'Pro antes do Start, e as duas grafias juntas');

    // Página da loja: as pílulas só com categoria que tem ponto publicado.
    const pagina = await app.chamar('GET', `/marketplace/api/lojas/${slug}`);
    assert.strictEqual(pagina.status, 200);
    assert.deepStrictEqual(pagina.corpo.categorias, [
      { nome: nomeLed, slug: led.slug, total: 1 },
      { nome: 'Outdoor de lona', slug: lona.slug, total: 1 },
    ]);
    assert.ok(pagina.corpo.espacos.every((e) => 'categoria' in e));

    // Página do ponto: a categoria junto da ficha.
    const ponto = await app.chamar('GET', `/marketplace/api/lojas/${slug}/espacos/${p1}`);
    assert.strictEqual(ponto.status, 200);
    assert.deepStrictEqual(ponto.corpo.espaco.categoria, { nome: nomeLed, slug: led.slug });

    // Pré-visualização da dona: o rascunho com categoria aparece nas pílulas dela.
    const previa = await lojas.previaDaDona(lojaId);
    assert.ok(previa.categorias.some((c) => c.nome === 'Sem ponto nenhum'));
  } finally {
    await app.fechar();
  }
});

test('telas: selo da categoria escapado no card, pílulas na página da loja, seletor e seção no painel', () => {
  // O card (o mesmo componente da vitrine, da página da loja e da Home).
  const window = { location: { hostname: 'mostrai.exemplo' } };
  const ctx = vm.createContext({ window, document: { addEventListener() {}, querySelector: () => null } });
  window.esc = (v) =>
    String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  vm.runInContext(ler('public/vitrine/vitrine-comum.js'), ctx);
  const V = window.VITRINE;
  const base = { slug: 'p', nome: 'Ponto', loja_slug: 'l', cidade: 'Matão', uf: 'SP', preco: null };
  const com = V.cartao({ ...base, categoria: { nome: 'Outdoor "beira" & pista', slug: 'o' } });
  assert.match(com, /class="badge selo-categoria">Outdoor &quot;beira&quot; &amp; pista</);
  assert.doesNotMatch(V.cartao({ ...base, categoria: null }), /selo-categoria/);
  assert.strictEqual(V.seloCategoria(null), '');

  // Página da loja: o filtro por categoria e o #categoria= no endereço.
  assert.match(ler('src/lojas/paginas/loja.html'), /id="filtroCategorias" role="group"/);
  const lojaJs = ler('public/vitrine/loja.page.js');
  assert.match(lojaJs, /data-categoria="">Todos/);
  assert.match(lojaJs, /aria-pressed/);
  assert.match(lojaJs, /#categoria=/);
  // Página do ponto: o selo junto das especificações.
  assert.match(ler('public/vitrine/espaco.page.js'), /V\.seloCategoria\(e\.categoria\)/);
  // Vitrine: filtro de categoria e a busca que cita categoria.
  const mkt = ler('src/lojas/paginas/marketplace.html');
  assert.match(mkt, /id="filtroCategoria" name="categoria"/);
  assert.match(mkt, /placeholder="Nome do espaço, categoria, bairro, cidade ou loja"/);
  assert.match(ler('public/vitrine/marketplace.page.js'), /categoria: \$\('filtroCategoria'\)\.value/);

  // Painel: a seção na aba 03 e o seletor no formulário do ponto, com o atalho.
  const painel = ler('src/lojas/paginas/minha-loja.html');
  assert.match(painel, /<span>03<\/span> Conteúdo &amp; produtos/);
  const aba = painel.slice(painel.indexOf('id="aba-conteudo"'), painel.indexOf('id="aba-seo"'));
  assert.match(aba, /Categorias da minha loja/);
  assert.match(aba, /placeholder="Ex\.: Painel de LED, Outdoor beira de pista, Lona\.\.\."/);
  assert.match(aba, /Criar categoria/);
  const dlg = painel.slice(
    painel.indexOf('id="dlgEspaco"'),
    painel.indexOf('</dialog>', painel.indexOf('id="dlgEspaco"')),
  );
  assert.match(dlg, /<select id="eCategoria" name="categoria_id"><option value="">Sem categoria<\/option>/);
  assert.match(dlg, /id="eCategoriaNova"/);
  assert.doesNotMatch(dlg, /id="eCategoriaNova"[^>]*name=/, 'o atalho não vai no corpo do ponto');
  const js = ler('public/vitrine/minha-loja.page.js');
  assert.match(js, /continuam cadastrados/);
  assert.match(js, /\/conta\/loja\/categorias/);
});

// ===========================================================================
// 5. Banco: RLS e migration só do Marketplace.
test('banco: lojas_categorias com RLS; a migration 130 só toca o Marketplace e não destrói nada', async () => {
  const { rows } = await pool.query(
    "SELECT relrowsecurity FROM pg_class WHERE relname = 'lojas_categorias' AND relnamespace = 'public'::regnamespace",
  );
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].relrowsecurity, true, 'RLS ligada');
  const { rows: politicas } = await pool.query(
    "SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'lojas_categorias'",
  );
  assert.strictEqual(politicas[0].n, 0, 'sem política: a chave pública do Supabase não lê nem escreve');
  const sql = ler('src/db/migrations/130_marketplace_categorias_da_loja.sql').replace(/--.*$/gm, '');
  const tocadas = new Set(
    [...sql.matchAll(/(?:ALTER TABLE|CREATE TABLE(?: IF NOT EXISTS)?|UPDATE|INSERT INTO|DELETE FROM)\s+(\w+)/gi)].map(
      (m) => m[1],
    ),
  );
  assert.deepStrictEqual([...tocadas].sort(), ['lojas_categorias', 'lojas_espacos']);
  assert.ok(!/DROP\s/i.test(sql), 'nada destrutivo');
  // ON DELETE CASCADE da loja e SET NULL só do categoria_id.
  const { rows: fks } = await pool.query(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conname = 'lojas_espacos_categoria_da_mesma_loja'
         OR (conrelid = 'lojas_categorias'::regclass AND contype = 'f')`,
  );
  const defs = fks.map((f) => f.def).join(' | ');
  assert.match(defs, /REFERENCES lojas\(id\) ON DELETE CASCADE/);
  assert.match(
    defs,
    /FOREIGN KEY \(categoria_id, loja_id\) REFERENCES lojas_categorias\(id, loja_id\) ON DELETE SET NULL \(categoria_id\)/,
  );
});

// ===========================================================================
// 6. Mostraí Core intacta.
test('Core intacta: playlist idêntica e rotas da Core (/planos, /pontos, playlist, player, assinaturas) sem toque', async () => {
  const conta = await novaConta();
  await pool.query("UPDATE anunciantes SET plano_id = 'essencial-1m' WHERE id = $1", [conta.id]);
  const urlDaPeca = `https://exemplo.test/cat-${sufixo()}.mp4`;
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
    [`CAT ${sufixo()}`, JSON.stringify(HORARIO_24H)],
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
                (SELECT status FROM pontos WHERE id = $2) AS status_ponto,
                (SELECT count(*)::int FROM planos) AS planos_da_core`,
        [conta.id, pontoId],
      )
    ).rows[0];
  const antes = await gerar();
  const coreAntes = await retrato();
  assert.ok(JSON.stringify(antes).includes(urlDaPeca), 'a peça está na playlist da tela');

  // Tudo das categorias, com a própria conta anunciante virando loja.
  const { lojaId } = await lojaAprovada(conta);
  const cat = await lojas.criarCategoria(lojaId, { nome: 'Tela indoor' }, ADMIN);
  const e = await publicar(lojaId, ESPACO(`core-${sufixo()}`, { tipo: 'tela_indoor', categoria_id: cat.id }));
  await lojas.atualizarCategoria(lojaId, cat.id, { nome: 'Telas indoor', ordem: 3 }, ADMIN);
  await lojas.atualizarEspaco(lojaId, e.id, { categoria_id: null }, ADMIN);
  await lojas.removerCategoria(lojaId, cat.id, ADMIN);
  await lojas.vitrine({ categoria: 'Telas indoor' });

  assert.deepStrictEqual(await gerar(), antes, 'a playlist da rede própria não muda');
  assert.deepStrictEqual(await retrato(), coreAntes, 'nada da Core muda');

  // Rotas: ligado ou desligado, o que é da Core passa direto pelo router do Marketplace.
  for (const chave of ['1', undefined]) {
    if (chave) process.env.MARKETPLACE_ATIVO = chave;
    else delete process.env.MARKETPLACE_ATIVO;
    const app = await subirApp({ core: true });
    try {
      for (const caminho of [
        '/planos',
        '/pontos',
        '/api/playlist/1',
        '/player/config',
        '/conta/perfil',
        '/conta/assinatura',
        '/admin/planos',
        '/anunciante/painel',
        '/anunciante/api/outra-coisa',
      ]) {
        const r = await app.chamar('GET', caminho, null, { 'x-conta': String(conta.id) });
        assert.deepStrictEqual(
          [r.status, r.corpo?.core, r.corpo?.caminho],
          [200, true, caminho],
          `${chave} ${caminho}`,
        );
      }
      // Desligado, as rotas novas das categorias também somem (404 do site, não do Marketplace).
      if (!chave) {
        for (const caminho of ['/conta/loja/categorias', '/anunciante/api/minha-loja/categorias']) {
          const r = await app.chamar('GET', caminho, null, { 'x-conta': String(conta.id) });
          assert.deepStrictEqual([r.corpo?.core, r.corpo?.caminho], [true, caminho], `desligado ${caminho}`);
        }
      }
    } finally {
      await app.fechar();
    }
  }
  process.env.MARKETPLACE_ATIVO = '1';
});
