require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const session = require('express-session');

// Marketplace de Lojas — Etapa 1 de refinamento (pedido do dono de 03/12/2026,
// migration 128):
//   1. conta única → "Criar loja": volta ao formulário depois de entrar ou
//      criar a conta, CTAs só com a chave ligada, candidatura com CPF ou CNPJ;
//   2. planos Start / Essencial / Pro: limite de espaços ativos (3, 10,
//      ilimitado) e nível de destaque;
//   3. as 5 abas do painel salvam e aparecem na página pública (banner e
//      galeria sem EXIF, SEO no <head>, WhatsApp, redes só http(s));
//   4. vitrine ordenada pelo plano (Pro → Essencial → Start → sem plano);
//   5. nada da Mostraí Core muda (tabelas, planos e RLS).

const sufixo = () => randomUUID().slice(0, 8);
const rodada = sufixo();
const ADMIN = { operador: 'admin-teste', operadorAccess: null };
const RAIZ = path.join(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');

const pool = require('../src/db/pool');
const lojas = require('../src/lojas/repository');
const anunciantesRepo = require('../src/anunciantes/repository');
const { hojeComercial } = require('../src/lib/vigencia');
const imagem = require('./apoio-imagem');

test.after(async () => {
  await require('../src/lib/eventos').aguardarGravacoes();
  delete process.env.MARKETPLACE_ATIVO;
  await pool.end();
});

const CPF = '529.982.247-25';
const CNPJ = '11.222.333/0001-81';

async function novaConta(cpfCnpj = randomUUID().replace(/-/g, '').slice(0, 11)) {
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Etapa1 ${sufixo()}`,
    cpf_cnpj: cpfCnpj,
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `etapa1-${randomUUID()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
  });
  return anunciantesRepo.buscarPorId(conta.id);
}

const CANDIDATURA = (extra = {}) => ({
  nome: `Painéis ${sufixo()}`,
  documento: CNPJ,
  razao_social: 'Painéis Etapa Ltda',
  telefone: '(16) 99999-0000',
  cidade: 'Matão',
  uf: 'SP',
  descricao: 'Painéis no centro',
  // Modelo comercial único (consolidação): a candidatura escolhe o plano.
  plano_loja_id: 'start',
  ...extra,
});

const ESPACO = (slug, extra = {}) => ({
  slug,
  nome: `Espaço ${slug}`,
  tipo: 'painel_led',
  cidade: 'Matão',
  uf: 'SP',
  status: 'publicado',
  ...extra,
});

// Loja no plano oficial (seed da migration 128), paga e na vitrine.
async function lojaNoPlano(planoId, extra = {}) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(extra));
  const ap = await lojas.aprovarCandidatura(cand.id, { plano_loja_id: planoId, inicio: hojeComercial() }, ADMIN);
  await lojas.registrarPagamento(ap.assinatura.id, { pago_ate: ap.assinatura.fim, valor: 29, meio: 'pix' }, ADMIN);
  return { conta, lojaId: cand.id, slug: ap.slug, assinatura: ap.assinatura };
}

async function lojaPorTaxa(extra = {}) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA({ modalidade: 'taxa', plano_loja_id: null, ...extra }));
  await lojas.aprovarLoja(cand.id, { taxa_percentual: 10 }, ADMIN);
  return { conta, lojaId: cand.id, slug: cand.slug };
}

async function publicar(lojaId, dados) {
  const e = await lojas.criarEspaco(lojaId, dados, ADMIN);
  return lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
}

// Pasta local no lugar do Storage (STORAGE_CAPTURA): o arquivo "do bucket".
function comStorageLocal() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-e1-'));
  const antes = process.env.STORAGE_CAPTURA;
  process.env.STORAGE_CAPTURA = pasta;
  const arquivo = (url) => path.join(pasta, String(url).split('?')[0].split('/').pop());
  return {
    existe: (url) => fs.existsSync(arquivo(url)),
    ler: (url) => fs.readFileSync(arquivo(url)),
    fim: () => {
      if (antes === undefined) delete process.env.STORAGE_CAPTURA;
      else process.env.STORAGE_CAPTURA = antes;
      fs.rmSync(pasta, { recursive: true, force: true });
    },
  };
}

async function subirApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'teste-etapa1', resave: false, saveUninitialized: false }));
  app.use((req, _res, proximo) => {
    if (req.headers['x-admin'] === '1') {
      req.session.isAdmin = true;
      req.session.adminUsuario = 'admin-teste';
    }
    if (req.headers['x-conta']) req.session.anuncianteId = Number(req.headers['x-conta']);
    proximo();
  });
  app.use(require('../src/lojas/routes'));
  app.use((err, _req, res, _next) => res.status(500).json({ erro: err.message }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const chamar = async (metodo, caminho, corpo, cabecalhos = {}) => {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `10.9.${Math.floor(Math.random() * 250)}.1`,
        ...cabecalhos,
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };
  const pagina = async (caminho) => {
    const r = await fetch(`${base}${caminho}`);
    return { status: r.status, html: await r.text() };
  };
  return { chamar, pagina, fechar: () => new Promise((r) => server.close(r)) };
}

// Os scripts do site (sem build) rodam num `window` falso.
function navegador() {
  const window = {
    location: { hostname: 'mostrai.exemplo', origin: 'https://mostrai.exemplo', href: 'https://mostrai.exemplo/' },
  };
  const ctx = vm.createContext({
    window,
    MutationObserver: class {
      observe() {}
    },
    document: {
      documentElement: {},
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    navigator: {},
  });
  window.esc = (v) => String(v);
  vm.runInContext(ler('public/config.js'), ctx);
  vm.runInContext(ler('public/vitrine/vitrine-comum.js'), ctx);
  return window;
}

// ===========================================================================
// 1. Conta única → Criar loja.
test('login → criar loja: a volta aceita o formulário da loja (sem .html) e as páginas .html de sempre; nada de outro domínio', () => {
  const { destinoDeVolta } = navegador();
  assert.strictEqual(destinoDeVolta('/anunciante/criar-loja'), '/anunciante/criar-loja');
  assert.strictEqual(destinoDeVolta('/anunciante/minha-loja'), '/anunciante/minha-loja');
  assert.strictEqual(destinoDeVolta('/anunciante/minha-loja/previa'), '/anunciante/minha-loja/previa');
  // O retorno padrão (.html) continua.
  assert.strictEqual(destinoDeVolta('/anunciante/painel.html'), '/anunciante/painel.html');
  assert.strictEqual(destinoDeVolta('/anunciante/campanhas.html'), '/anunciante/campanhas.html');
  // Redirecionamento aberto, não.
  for (const ruim of [
    '//evil.example/x.html',
    'https://evil.example/anunciante/criar-loja',
    '/anunciante/criar-loja/../../x',
    '/anunciante/painel',
    'javascript:alert(1)',
    '',
    null,
  ]) {
    assert.strictEqual(destinoDeVolta(ruim), null, String(ruim));
  }
  // Login e cadastro usam a mesma regra e levam o `voltar` um para o outro.
  for (const arq of ['public/anunciante/login.page.js', 'public/anunciante/cadastro.page.js']) {
    const js = ler(arq);
    assert.match(js, /window\.destinoDeVolta\(/, arq);
    assert.match(js, /voltar/, arq);
  }
  // A página de criar loja manda para o login/cadastro com a volta certa.
  assert.match(ler('public/vitrine/criar-loja.page.js'), /voltar=%2Fanunciante%2Fcriar-loja/);
});

test('CTAs "Criar loja": Home, menu público e painel da conta, todos atrás da chave do Marketplace', () => {
  const home = ler('public/index.html');
  assert.match(home, /<a [^>]*href="\/anunciante\/criar-loja"[^>]*data-mkt[^>]*hidden[^>]*>Criar loja de DOOH<\/a>/);
  const layout = ler('public/layout.js');
  assert.match(layout, /LINK_CRIAR_LOJA_PUBLICO/);
  assert.match(layout, /href="\/anunciante\/criar-loja"[^>]*data-mkt/);
  const painel = ler('public/anunciante/painel.html');
  assert.match(painel, /data-mkt data-criar-loja hidden/);
});

test('candidatura pela conta: sugestão vem da conta; CPF sem razão social passa; CNPJ exige razão social; dígito conferido', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    // Pessoa física: CPF válido na conta vira sugestão formatada.
    const pf = await novaConta('52998224725');
    const daPf = { 'x-conta': String(pf.id) };
    const vazio = (await app.chamar('GET', '/conta/loja/candidatura', null, daPf)).corpo;
    assert.strictEqual(vazio.candidatura, null);
    assert.strictEqual(vazio.sugestao.documento, CPF);
    assert.strictEqual(vazio.sugestao.cidade, 'Matão');
    assert.strictEqual(vazio.sugestao.uf, 'SP');
    assert.strictEqual(vazio.sugestao.telefone, '16999990000');
    const comCpf = await app.chamar(
      'POST',
      '/conta/loja/candidatura',
      CANDIDATURA({ documento: CPF, razao_social: null, telefone: '(16) 98888-7777' }),
      daPf,
    );
    assert.strictEqual(comCpf.status, 201, JSON.stringify(comCpf.corpo));
    const salvaPf = await lojas.ficha(comCpf.corpo.id);
    assert.strictEqual(salvaPf.documento, '52998224725');
    assert.strictEqual(salvaPf.razao_social, null);
    assert.strictEqual(salvaPf.descricao, 'Painéis no centro');
    // Depois da candidatura, a sugestão não vem mais (o formulário mostra o status).
    const depois = (await app.chamar('GET', '/conta/loja/candidatura', null, daPf)).corpo;
    assert.strictEqual(depois.candidatura.status, 'rascunho');
    assert.strictEqual(depois.sugestao, null);

    // Empresa: CNPJ sem razão social é recusado; com ela, passa.
    const pj = await novaConta();
    const daPj = { 'x-conta': String(pj.id) };
    assert.strictEqual((await app.chamar('GET', '/conta/loja/candidatura', null, daPj)).corpo.sugestao.documento, null);
    const semRazao = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA({ razao_social: '' }), daPj);
    assert.strictEqual(semRazao.status, 400);
    assert.match(semRazao.corpo.erro, /razão social/);
    const digito = await app.chamar(
      'POST',
      '/conta/loja/candidatura',
      CANDIDATURA({ documento: '11.222.333/0001-82' }),
      daPj,
    );
    assert.strictEqual(digito.status, 400);
    assert.match(digito.corpo.erro, /CNPJ inválido/);
    const comCnpj = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA(), daPj);
    assert.strictEqual(comCnpj.status, 201, JSON.stringify(comCnpj.corpo));
    const salvaPj = await lojas.ficha(comCnpj.corpo.id);
    assert.strictEqual(salvaPj.documento, '11222333000181');
    assert.strictEqual(salvaPj.razao_social, 'Painéis Etapa Ltda');
    // Uma loja por conta.
    assert.strictEqual((await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA(), daPj)).status, 409);

    // As páginas do caminho existem com a chave ligada.
    assert.strictEqual((await app.pagina('/anunciante/criar-loja')).status, 200);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 2. Planos e limites.
test('migration 128: os 3 planos oficiais (seed idempotente) e a lista pública', async () => {
  const { rows } = await pool.query(
    `SELECT id, nome, modalidade, prazo_meses, valor_mensal::float AS valor, limite_espacos, nivel_destaque
       FROM planos_loja WHERE id IN ('start', 'essencial', 'pro') ORDER BY nivel_destaque`,
  );
  assert.deepStrictEqual(rows, [
    {
      id: 'start',
      nome: 'Start',
      modalidade: 'mensal',
      prazo_meses: 1,
      valor: 29,
      limite_espacos: 3,
      nivel_destaque: 1,
    },
    {
      id: 'essencial',
      nome: 'Essencial',
      modalidade: 'mensal',
      prazo_meses: 1,
      valor: 69,
      limite_espacos: 10,
      nivel_destaque: 2,
    },
    {
      id: 'pro',
      nome: 'Pro',
      modalidade: 'mensal',
      prazo_meses: 1,
      valor: 99,
      limite_espacos: null,
      nivel_destaque: 3,
    },
  ]);
  // Rodar o seed de novo não duplica nem muda nada.
  const sql = ler('src/db/migrations/128_marketplace_planos_e_vitrine_institucional.sql');
  const seed = sql.slice(sql.indexOf('INSERT INTO planos_loja'), sql.indexOf('ON CONFLICT (id) DO NOTHING;') + 28);
  await pool.query(seed);
  const { rows: total } = await pool.query(
    "SELECT count(*)::int AS n FROM planos_loja WHERE id IN ('start', 'essencial', 'pro')",
  );
  assert.strictEqual(total[0].n, 3);

  const publicos = await lojas.listarPlanosPublicos();
  const oficiais = publicos.filter((p) => ['start', 'essencial', 'pro'].includes(p.id));
  assert.strictEqual(oficiais.length, 3);
  for (const p of oficiais) {
    assert.ok('limite_espacos' in p && 'nivel_destaque' in p, p.id);
    assert.ok(!('taxa_percentual' in p) || Number(p.taxa_percentual) === 0, p.id);
  }
});

test('limite de espaços: Start 3, Essencial 10, Pro ilimitado; arquivar libera a vaga e reativar respeita o limite', async () => {
  const casos = [
    ['start', 3],
    ['essencial', 10],
  ];
  for (const [plano, limite] of casos) {
    const { lojaId, assinatura } = await lojaNoPlano(plano);
    assert.strictEqual(assinatura.limite_espacos, limite, 'o contrato copia o limite do plano');
    const espacos = [];
    for (let i = 0; i < limite; i += 1) espacos.push(await lojas.criarEspaco(lojaId, ESPACO(`${plano}-${i}`), ADMIN));
    const uso = await lojas.planoDaLoja(lojaId);
    assert.deepStrictEqual(
      { limite: uso.limite_espacos, ativos: uso.espacos_ativos, plano: uso.plano_id },
      { limite, ativos: limite, plano },
    );
    await assert.rejects(lojas.criarEspaco(lojaId, ESPACO(`${plano}-mais`), ADMIN), (err) => {
      assert.strictEqual(err.status, 409);
      assert.match(err.message, new RegExp(`permite até ${limite} espaços ativos`));
      return true;
    });
    // Arquivar libera uma vaga…
    await lojas.atualizarEspaco(lojaId, espacos[0].id, { status: 'arquivado' }, ADMIN);
    const novo = await lojas.criarEspaco(lojaId, ESPACO(`${plano}-novo`), ADMIN);
    assert.ok(novo.id);
    // …e o arquivado não volta enquanto o limite estiver cheio.
    await assert.rejects(lojas.atualizarEspaco(lojaId, espacos[0].id, { status: 'rascunho' }, ADMIN), /permite até/);
  }
  // Pro: sem limite.
  const pro = await lojaNoPlano('pro');
  assert.strictEqual(pro.assinatura.limite_espacos, null);
  for (let i = 0; i < 12; i += 1) await lojas.criarEspaco(pro.lojaId, ESPACO(`pro-${i}`), ADMIN);
  const usoPro = await lojas.planoDaLoja(pro.lojaId);
  assert.strictEqual(usoPro.limite_espacos, null);
  assert.strictEqual(usoPro.espacos_ativos, 12);
  assert.strictEqual(usoPro.selo, 'Pro');
  // Sem contrato (por taxa): o limite do Start, sem destaque.
  const taxa = await lojaPorTaxa();
  const usoTaxa = await lojas.planoDaLoja(taxa.lojaId);
  assert.strictEqual(usoTaxa.limite_espacos, lojas.LIMITE_SEM_PLANO);
  assert.strictEqual(usoTaxa.nivel_destaque, 0);
  assert.strictEqual(usoTaxa.selo, null);
});

test('limite pela rota da dona: o 4º espaço no Start é 409 com a mensagem do plano', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const { conta } = await lojaNoPlano('start');
    const daDona = { 'x-conta': String(conta.id) };
    for (let i = 0; i < 3; i += 1) {
      const r = await app.chamar('POST', '/conta/loja/espacos', ESPACO(`rota-${i}`, { status: 'rascunho' }), daDona);
      assert.strictEqual(r.status, 201, JSON.stringify(r.corpo));
    }
    const quarto = await app.chamar('POST', '/conta/loja/espacos', ESPACO('rota-3', { status: 'rascunho' }), daDona);
    assert.strictEqual(quarto.status, 409);
    assert.match(quarto.corpo.erro, /Start permite até 3/);
    const ficha = (await app.chamar('GET', '/conta/loja', null, daDona)).corpo;
    assert.strictEqual(ficha.plano.limite_espacos, 3);
    assert.strictEqual(ficha.plano.espacos_ativos, 3);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 3. As 5 abas do painel.
test('abas 01–04: cada aba salva o que é dela; curados (nome, WhatsApp, endereço) esperam o Admin; a página pública mostra tudo', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const { conta, lojaId, slug } = await lojaNoPlano('essencial');
    await publicar(lojaId, ESPACO('aba-led'));
    const daDona = { 'x-conta': String(conta.id) };
    const patch = (corpo) => app.chamar('PATCH', '/conta/loja', corpo, daDona);

    // 01 Identidade: nome (curado) e descrição (direta).
    const novoNome = `Vitrine Etapa ${sufixo()}`;
    const r1 = await patch({ nome: novoNome, descricao: 'Telas no centro de Matão' });
    assert.strictEqual(r1.status, 200, JSON.stringify(r1.corpo));
    assert.strictEqual(r1.corpo.revisao_exigida, true);

    // 02 Comercial.
    const r2 = await patch({
      categoria: 'Mídia exterior',
      subcategoria: 'Painel de LED',
      endereco: 'Av. Central, 100 — Centro',
      latitude: -21.6033,
      longitude: -48.3658,
      whatsapp: '(16) 98877-6655',
      horario_funcionamento: 'Seg a Sex, 8h às 18h',
      horarios_especiais: 'Feriados: fechado',
      instagram_url: '@vitrine.etapa',
      facebook_url: 'facebook.com/vitrineetapa',
      tiktok_url: '@vitrineetapa',
      site_url: 'https://vitrine.example/',
    });
    assert.strictEqual(r2.status, 200, JSON.stringify(r2.corpo));

    // 04 Personalização e SEO: endereço (curado), cores e meta.
    const novoSlug = `vitrine-etapa-${rodada}`;
    const r4 = await patch({
      slug: novoSlug,
      cor_primaria: '#112233',
      cor_secundaria: '#AABBCC',
      seo_titulo: 'Painéis de LED em Matão | Vitrine Etapa',
      seo_descricao: 'Anuncie nos painéis do centro de Matão.',
    });
    assert.strictEqual(r4.status, 200, JSON.stringify(r4.corpo));

    // Antes da revisão: a página pública segue com o aprovado; o direto já vale.
    const antes = await lojas.lojaPublica(slug);
    assert.notStrictEqual(antes.nome, novoNome);
    assert.strictEqual(antes.whatsapp, null);
    assert.strictEqual(antes.categoria, 'Mídia exterior');
    assert.strictEqual(antes.instagram_url, 'https://www.instagram.com/vitrine.etapa/');
    assert.strictEqual(antes.tiktok_url, 'https://www.tiktok.com/@vitrineetapa');
    assert.strictEqual(antes.facebook_url, 'https://facebook.com/vitrineetapa');
    assert.strictEqual(antes.cor_secundaria, '#AABBCC');
    assert.strictEqual(antes.latitude, -21.6033);
    assert.strictEqual(antes.longitude, -48.3658);
    const pendente = (await lojas.ficha(lojaId)).alteracao_pendente;
    assert.deepStrictEqual(Object.keys(pendente).sort(), ['nome', 'slug', 'whatsapp']);
    assert.strictEqual(pendente.whatsapp, '16988776655');

    // A pré-visualização (aba 05) já mostra o pedido.
    const previa = await app.chamar('GET', '/conta/loja/previa', null, daDona);
    assert.strictEqual(previa.status, 200);
    assert.strictEqual(previa.corpo.previa, true);
    assert.strictEqual(previa.corpo.nome, novoNome);
    assert.strictEqual(previa.corpo.slug, novoSlug);
    assert.strictEqual(previa.corpo.selo, 'Verificada');
    assert.deepStrictEqual(previa.corpo.em_revisao.sort(), ['nome', 'slug', 'whatsapp']);
    assert.strictEqual((await app.chamar('GET', '/conta/loja/previa')).status, 401);
    const paginaPrevia = await app.pagina('/anunciante/minha-loja/previa');
    assert.strictEqual(paginaPrevia.status, 200);
    assert.match(paginaPrevia.html, /data-previa="1"/);
    assert.match(paginaPrevia.html, /<meta name="robots" content="noindex, nofollow">/);

    // O Admin aprova: tudo na página pública, no endereço novo.
    await lojas.revisarPerfil(lojaId, { acao: 'aprovar' }, ADMIN);
    assert.strictEqual(await lojas.lojaPublica(slug), null, 'o endereço antigo saiu');
    const pub = await lojas.lojaPublica(novoSlug);
    assert.strictEqual(pub.nome, novoNome);
    assert.strictEqual(pub.whatsapp, '16988776655');
    assert.strictEqual(pub.descricao, 'Telas no centro de Matão');
    assert.strictEqual(pub.horario_funcionamento, 'Seg a Sex, 8h às 18h');
    assert.strictEqual(pub.horarios_especiais, 'Feriados: fechado');
    assert.strictEqual(pub.endereco, 'Av. Central, 100 — Centro');
    assert.strictEqual(pub.site_url, 'https://vitrine.example/');
    assert.strictEqual(pub.selo, 'Verificada');
    assert.deepStrictEqual(pub.galeria_urls, []);
    for (const proibido of ['documento', 'razao_social', 'conta_id', 'alteracao_pendente', '11222333000181']) {
      assert.ok(!JSON.stringify(pub).includes(proibido), proibido);
    }

    // SEO no <head> da página da loja (escapado), sem noindex.
    const html = (await app.pagina(`/loja/${novoSlug}`)).html;
    assert.match(html, /<title>Painéis de LED em Matão \| Vitrine Etapa · Marketplace Mostraí<\/title>/);
    assert.match(html, /<meta name="description" content="Anuncie nos painéis do centro de Matão\.">/);
    assert.match(html, /property="og:title" content="Painéis de LED em Matão \| Vitrine Etapa"/);
    assert.ok(!html.includes('noindex'));
    assert.ok(!html.includes('data-previa'));
  } finally {
    await app.fechar();
  }
});

test('abas: endereços e cores validados (só http(s), domínio da rede certo, #RRGGBB, latitude com longitude, endereço único)', async () => {
  const { lojaId } = await lojaNoPlano('start');
  const outra = await lojaNoPlano('start');
  const dona = { operador: 'conta:teste' };
  const tentar = (dados) => lojas.atualizarLoja(lojaId, dados, dona, { soVitrine: true });
  await assert.rejects(tentar({ site_url: 'javascript:alert(1)' }), /http\(s\)/);
  await assert.rejects(tentar({ site_url: 'data:text/html,oi' }), /http\(s\)/);
  await assert.rejects(tentar({ instagram_url: 'https://evil.example/perfil' }), /instagram\.com/);
  await assert.rejects(tentar({ facebook_url: 'https://instagram.com/x' }), /facebook\.com/);
  await assert.rejects(tentar({ tiktok_url: 'ftp://tiktok.com/x' }), /http\(s\)/);
  await assert.rejects(tentar({ cor_secundaria: '#12' }), /#RRGGBB/);
  await assert.rejects(tentar({ latitude: -21.6 }), /latitude e longitude juntas/);
  await assert.rejects(tentar({ whatsapp: '123' }), /DDD/);
  await assert.rejects(tentar({ seo_titulo: 'x'.repeat(71) }), /título SEO/);
  await assert.rejects(tentar({ slug: outra.slug }), (err) => err.status === 409);
  // Campo vazio apaga (o formulário manda null).
  await tentar({ site_url: 'https://ok.example' });
  await tentar({ site_url: null });
  assert.strictEqual((await lojas.ficha(lojaId)).site_url, null);
});

test('aba 01 e 03: banner (curado) e galeria (direta, até 8) sem EXIF/GPS; remover tira da página e do bucket', {
  skip: !imagem.temFfmpeg && 'sem FFmpeg',
}, async () => {
  const storage = comStorageLocal();
  try {
    const { conta, lojaId, slug } = await lojaNoPlano('pro');
    const dona = { operador: `conta:${conta.id}` };
    const foto = imagem.jpegComExif({ largura: 2400, altura: 900, orientacao: 1 });
    assert.ok(imagem.temMetadado(foto));

    // Banner da dona numa loja aprovada: vai para a revisão, sem metadado.
    const b = await lojas.gravarImagem('banner', { lojaId, autor: dona }, foto, { daDona: true });
    assert.strictEqual(b.em_revisao, true);
    assert.match(b.url, new RegExp(`loja-${lojaId}-banner-\\d+\\.jpg\\?v=`));
    const bannerSalvo = storage.ler(b.url);
    assert.ok(!imagem.temMetadado(bannerSalvo), 'banner sem EXIF/GPS');
    assert.ok(!bannerSalvo.includes(Buffer.from(imagem.MARCA)));
    assert.ok(imagem.dimensoes(bannerSalvo).largura <= 1600);
    assert.strictEqual((await lojas.lojaPublica(slug)).banner_url, null, 'a página espera a revisão');
    await lojas.revisarPerfil(lojaId, { acao: 'aprovar' }, ADMIN);
    assert.strictEqual((await lojas.lojaPublica(slug)).banner_url, b.url);

    // Galeria: direto na página, sem metadado, até 8.
    const urls = [];
    for (let i = 0; i < 8; i += 1) {
      const g = await lojas.gravarImagem('galeria', { lojaId, autor: dona }, foto);
      assert.ok(!imagem.temMetadado(storage.ler(g.url)), `galeria ${i} sem EXIF`);
      urls.push(g.url);
    }
    assert.deepStrictEqual((await lojas.lojaPublica(slug)).galeria_urls, urls);
    await assert.rejects(lojas.gravarImagem('galeria', { lojaId, autor: dona }, foto), (err) => {
      assert.strictEqual(err.status, 409);
      assert.match(err.message, /até 8 fotos/);
      return true;
    });
    // Remover (dona ou Admin): sai da página e do bucket; URL de fora é 404 e nada some.
    await lojas.removerDaGaleria(lojaId, urls[2], dona);
    assert.ok(!storage.existe(urls[2]));
    assert.deepStrictEqual(
      (await lojas.lojaPublica(slug)).galeria_urls,
      urls.filter((_, i) => i !== 2),
    );
    await assert.rejects(
      lojas.removerDaGaleria(lojaId, '/e2e-storage/loja-1-logo.png', ADMIN),
      (err) => err.status === 404,
    );
    const outra = await lojaNoPlano('start');
    await assert.rejects(lojas.removerDaGaleria(outra.lojaId, urls[0], ADMIN), (err) => err.status === 404);
    assert.ok(storage.existe(urls[0]), 'foto de outra loja não sai');
  } finally {
    storage.fim();
  }
});

test('aba 05: a dona no aguardo do pagamento (plano sem teste) vê a prévia, mas não configura; a prévia mostra espaço ainda não publicado', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const conta = await novaConta();
    const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA());
    // Plano sem teste grátis (dias_teste = 0): o gate antigo, aguardando o 1º pagamento.
    const semTeste = await lojas.criarPlano({
      id: `sem-teste-${sufixo()}`,
      nome: 'Sem teste',
      modalidade: 'mensal',
      prazo_meses: 1,
      valor_mensal: 29,
      limite_espacos: 3,
    });
    await lojas.aprovarCandidatura(cand.id, { plano_loja_id: semTeste.id, inicio: hojeComercial() }, ADMIN);
    const daDona = { 'x-conta': String(conta.id) };
    const previa = await app.chamar('GET', '/conta/loja/previa', null, daDona);
    assert.strictEqual(previa.status, 200);
    assert.strictEqual(previa.corpo.status_loja, 'aguardando_pagamento');
    assert.strictEqual((await app.chamar('PATCH', '/conta/loja', { categoria: 'X' }, daDona)).status, 409);
    // Espaço em rascunho aparece na prévia (marcado), nunca na página pública.
    await lojas.criarEspaco(cand.id, ESPACO('previa-rascunho', { status: 'rascunho' }), ADMIN);
    const comEspaco = (await app.chamar('GET', '/conta/loja/previa', null, daDona)).corpo;
    assert.deepStrictEqual(
      comEspaco.espacos.map((e) => [e.slug, e.status_espaco]),
      [['previa-rascunho', 'rascunho']],
    );
    assert.strictEqual(await lojas.lojaPublica(cand.slug), null);
  } finally {
    await app.fechar();
  }
});

// ===========================================================================
// 4. Página pública: WhatsApp e selo; vitrine por destaque.
test('página da loja: link do WhatsApp com a mensagem pronta e selo do plano (Verificada / Pro)', () => {
  const V = navegador().VITRINE;
  const link = V.linkWhatsapp('(16) 98877-6655', 'Olá! Vi a Loja X no Marketplace da Mostraí e quero um orçamento.');
  assert.strictEqual(
    link,
    'https://wa.me/5516988776655?text=Ol%C3%A1!%20Vi%20a%20Loja%20X%20no%20Marketplace%20da%20Mostra%C3%AD%20e%20quero%20um%20or%C3%A7amento.',
  );
  assert.strictEqual(V.linkWhatsapp('123', 'x'), null);
  assert.strictEqual(V.linkWhatsapp(null, 'x'), null);
  assert.match(V.seloDoPlano('Verificada'), /Verificada/);
  assert.match(V.seloDoPlano('Pro'), /Pro/);
  assert.strictEqual(V.seloDoPlano(null), '');
  // A página usa o WhatsApp (ou o telefone) e só abre redes http(s).
  const js = ler('public/vitrine/loja.page.js');
  assert.match(js, /linkWhatsapp\(\s*l\.whatsapp \|\| l\.telefone/);
  assert.match(ler('src/lojas/paginas/loja.html'), /id="btnWhatsapp"/);
});

test('vitrine: Pro → Essencial → Start → sem plano antes do critério escolhido; o card traz o selo', async () => {
  const cidade = `Destaque${rodada}`;
  // Criados do menor destaque para o maior: "recentes" sozinho daria a ordem inversa.
  const ordem = [
    ['pro', await lojaNoPlano('pro')],
    ['taxa', await lojaPorTaxa()],
    ['start', await lojaNoPlano('start')],
    ['essencial', await lojaNoPlano('essencial')],
  ];
  // Publica do maior destaque para o menor: o mais recente é o sem plano.
  for (const [nome, loja] of ordem) await publicar(loja.lojaId, ESPACO(`dest-${nome}`, { cidade }));
  const slugDe = Object.fromEntries(ordem.map(([nome, l]) => [l.slug, nome]));
  for (const criterio of ['recentes', 'avaliados', 'cidade']) {
    const cards = await lojas.vitrine({ cidade, ordem: criterio });
    assert.deepStrictEqual(
      cards.map((c) => slugDe[c.loja_slug]),
      ['pro', 'essencial', 'start', 'taxa'],
      criterio,
    );
    assert.deepStrictEqual(
      cards.map((c) => [c.loja_destaque, c.loja_selo]),
      [
        [3, 'Pro'],
        [2, 'Verificada'],
        [1, null],
        [0, null],
      ],
    );
  }
});

// ===========================================================================
// 5. Não-interferência.
test('não-interferência: a migration 128 só toca tabelas do Marketplace; RLS ligado nas 9; planos da Core intactos', async () => {
  const { rows: colunas } = await pool.query(
    `SELECT DISTINCT table_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('limite_espacos', 'nivel_destaque', 'banner_url', 'galeria_urls', 'seo_titulo',
                            'horarios_especiais', 'tiktok_url', 'cor_secundaria')
      ORDER BY table_name`,
  );
  assert.deepStrictEqual(
    colunas.map((c) => c.table_name),
    ['assinaturas_loja', 'lojas', 'planos_loja'],
  );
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
  ];
  const { rows: rls } = await pool.query(
    `SELECT relname, relrowsecurity FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1) ORDER BY relname`,
    [tabelas],
  );
  assert.strictEqual(rls.length, tabelas.length);
  for (const t of rls) assert.strictEqual(t.relrowsecurity, true, t.relname);

  // Os planos da Mostraí Core (anunciantes/pontos) não mudam com o fluxo inteiro.
  const retrato = async () => JSON.stringify((await pool.query('SELECT * FROM planos ORDER BY 1')).rows);
  const antes = await retrato();
  const { lojaId } = await lojaNoPlano('pro');
  await publicar(lojaId, ESPACO('nao-interfere'));
  await lojas.atualizarLoja(lojaId, { categoria: 'Mídia', seo_titulo: 'Teste' }, ADMIN);
  assert.strictEqual(await retrato(), antes);
  // A tabela de planos da Core não ganhou coluna do Marketplace.
  const { rows: core } = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'planos'
        AND column_name IN ('limite_espacos', 'nivel_destaque')`,
  );
  assert.deepStrictEqual(core, []);
});

test('rotas novas somem com a chave desligada', async () => {
  delete process.env.MARKETPLACE_ATIVO;
  const app = await subirApp();
  try {
    for (const [m, c] of [
      ['GET', '/marketplace/api/planos'],
      ['GET', '/conta/loja/previa'],
      ['POST', '/conta/loja/banner'],
      ['POST', '/conta/loja/galeria'],
      ['DELETE', '/conta/loja/galeria'],
      ['POST', '/admin/lojas/1/banner'],
      ['DELETE', '/admin/lojas/1/galeria'],
    ]) {
      const r = await app.chamar(m, c, m === 'GET' ? null : {}, { 'x-admin': '1', 'x-conta': '1' });
      assert.strictEqual(r.status, 404, `${m} ${c}`);
    }
    assert.strictEqual((await app.pagina('/anunciante/minha-loja/previa')).status, 404);
  } finally {
    await app.fechar();
  }
});
