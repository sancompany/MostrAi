require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const express = require('express');
const session = require('express-session');
const pool = require('../src/db/pool');
const lojas = require('../src/lojas/repository');
const { hojeComercial } = require('../src/lib/vigencia');
const anunciantesRepo = require('../src/anunciantes/repository');

// Marketplace de Lojas — refinamentos do Modo Vitrine (migration 125):
// candidatura pela conta e aprovação no Admin, formatos/pacotes, benefícios,
// os 4 status de disponibilidade, avaliações moderadas (nota inicial 5,0 ·
// Novo), card enxuto da vitrine e a página /loja/<slug>/<espaco>. A
// não-interferência com a rede própria está em tests/marketplace-lojas.test.js
// ("rede própria intacta"), que passa por todo este fluxo.

const sufixo = () => randomUUID().slice(0, 8);
const ADMIN = { operador: 'admin-teste', operadorAccess: null };

test.after(async () => {
  await require('../src/lib/eventos').aguardarGravacoes();
  delete process.env.MARKETPLACE_ATIVO;
  await pool.end();
});

async function novaConta() {
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Empresa Teste ${sufixo()}`,
    cpf_cnpj: randomUUID().replace(/-/g, '').slice(0, 11),
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `vitrine-${randomUUID()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
  });
  return anunciantesRepo.buscarPorId(conta.id);
}

const novoPlano = () =>
  lojas.criarPlano({
    id: `mr-${sufixo()}`,
    nome: 'Mensal teste',
    modalidade: 'mensal',
    prazo_meses: 1,
    valor_mensal: 99,
    dias_tolerancia: 5,
  });

const CANDIDATURA = (nome) => ({
  nome,
  documento: '11.222.333/0001-81',
  razao_social: 'Painéis Teste Ltda',
  telefone: '(16) 99999-0000',
  cidade: 'Matão',
  uf: 'SP',
  descricao: 'Painéis no centro',
  // Modelo comercial único (consolidação): a candidatura escolhe o plano.
  plano_loja_id: 'start',
});

// Loja na vitrine pelo caminho novo: candidatura + aprovação (mensal) + o
// primeiro pagamento (gate da migration 126).
async function lojaAprovada(nome = `Painéis ${sufixo()}`) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(nome));
  const plano = await novoPlano();
  const ap = await lojas.aprovarCandidatura(cand.id, { plano_loja_id: plano.id, inicio: hojeComercial() }, ADMIN);
  await lojas.registrarPagamento(ap.assinatura.id, { pago_ate: ap.assinatura.fim, valor: 99, meio: 'pix' }, ADMIN);
  return { conta, lojaId: cand.id, slug: ap.slug, assinatura: ap.assinatura, plano };
}

// Espaço na vitrine: enviado pela dona e aprovado pelo Admin (curadoria).
async function publicar(lojaId, dados) {
  const e = await lojas.criarEspaco(lojaId, dados, ADMIN);
  return lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
}

const ESPACO = (slug, extra = {}) => ({
  slug,
  nome: `Espaço ${slug}`,
  tipo: 'painel_led',
  cidade: 'Matão',
  uf: 'SP',
  status: 'publicado',
  ...extra,
});

const papeis = async (contaId) => (await anunciantesRepo.buscarPorId(contaId)).papeis;

// ---------------------------------------------------------------------------
// 1. Banco (migration 125).
test('migration 125: disponibilidade padrão, CHECKs de disponibilidade, nota coerente e RLS nas tabelas novas', async () => {
  const { lojaId } = await lojaAprovada();
  const e = await lojas.criarEspaco(lojaId, ESPACO('led-db'), ADMIN);
  assert.strictEqual(e.disponibilidade, 'disponivel');
  assert.deepStrictEqual(e.beneficios, []);
  assert.strictEqual(e.nota_media, null);
  assert.strictEqual(e.avaliacoes_total, 0);
  await assert.rejects(
    pool.query("UPDATE lojas_espacos SET disponibilidade = 'lotado' WHERE id = $1", [e.id]),
    (err) => err.code === '23514',
  );
  await assert.rejects(
    pool.query('UPDATE lojas_espacos SET avaliacoes_total = 3 WHERE id = $1', [e.id]),
    (err) => err.code === '23514',
  );
  const { rows } = await pool.query(
    `SELECT relname, relrowsecurity FROM pg_class
      WHERE relname IN ('lojas_espacos_formatos', 'lojas_espacos_avaliacoes') ORDER BY relname`,
  );
  assert.deepStrictEqual(
    rows.map((r) => [r.relname, r.relrowsecurity]),
    [
      ['lojas_espacos_avaliacoes', true],
      ['lojas_espacos_formatos', true],
    ],
  );
});

// ---------------------------------------------------------------------------
// 2. Candidatura e aprovação.
test('candidatura: loja em rascunho com endereço sugerido, sem o papel "loja"; dados obrigatórios; uma por conta', async () => {
  const conta = await novaConta();
  const nome = `Painéis São João ${sufixo()}`;
  await assert.rejects(lojas.candidatarLoja(conta.id, { ...CANDIDATURA(nome), documento: null }), /CNPJ ou CPF/);
  await assert.rejects(lojas.candidatarLoja(conta.id, { ...CANDIDATURA(nome), telefone: '' }), /WhatsApp/);
  await assert.rejects(lojas.candidatarLoja(conta.id, { ...CANDIDATURA(nome), uf: null }), /UF/);
  const loja = await lojas.candidatarLoja(conta.id, CANDIDATURA(nome));
  assert.strictEqual(loja.status, 'rascunho');
  assert.ok(loja.candidatura_em);
  assert.strictEqual(loja.slug, lojas.slugSugerido(nome));
  assert.match(loja.slug, /^paineis-sao-joao-/);
  assert.strictEqual(loja.documento, '11222333000181');
  assert.strictEqual(loja.telefone, '16999990000');
  assert.ok(!(await papeis(conta.id)).includes('loja'), 'sem o papel antes da aprovação');
  assert.strictEqual(await lojas.lojaDaDona(conta.id), null);
  await assert.rejects(lojas.candidatarLoja(conta.id, CANDIDATURA(nome)), (e) => e.status === 409);

  // Mesmo nome em outra conta: o endereço ganha sufixo.
  const outra = await novaConta();
  const segunda = await lojas.candidatarLoja(outra.id, CANDIDATURA(nome));
  assert.strictEqual(segunda.slug, `${loja.slug}-2`);

  const fila = await lojas.candidaturasPendentes();
  assert.ok(fila.some((c) => c.id === loja.id) && fila.some((c) => c.id === segunda.id));
  assert.ok((await lojas.filasDoAdmin()).lojas_candidaturas >= 2);
  // O histórico não guarda dado cadastral da candidatura.
  const { rows } = await pool.query(
    "SELECT detalhe FROM lojas_eventos WHERE loja_id = $1 AND acao = 'candidatura_recebida'",
    [loja.id],
  );
  assert.deepStrictEqual(rows[0].detalhe, { modalidade: 'mensal', plano: 'start' });
});

test('aprovação: confirma o endereço, libera o papel "loja", cria o contrato e espera o pagamento — tudo ou nada', async () => {
  const conta = await novaConta();
  // Candidatura pelo caminho antigo (modalidade, sem plano escolhido): a
  // aprovação exige o plano.
  const cand = await lojas.candidatarLoja(conta.id, {
    ...CANDIDATURA(`Totens ${sufixo()}`),
    plano_loja_id: null,
    modalidade: 'mensal',
  });
  const plano = await novoPlano();
  await assert.rejects(lojas.aprovarCandidatura(cand.id, {}, ADMIN), /plano/);

  // Endereço já usado: nada muda (nem status, nem papel, nem contrato).
  const ocupado = await lojaAprovada();
  await assert.rejects(
    lojas.aprovarCandidatura(cand.id, { slug: ocupado.slug, plano_loja_id: plano.id }, ADMIN),
    (e) => e.status === 409,
  );
  // Plano inexistente no meio do caminho: a ativação também volta.
  await assert.rejects(
    lojas.aprovarCandidatura(cand.id, { plano_loja_id: 'nao-existe' }, ADMIN),
    (e) => e.status === 404,
  );
  let ficha = await lojas.ficha(cand.id);
  assert.strictEqual(ficha.status, 'rascunho');
  assert.strictEqual(ficha.assinatura, null);
  assert.ok(!(await papeis(conta.id)).includes('loja'));

  const novoSlug = `totens-${sufixo()}`;
  const ap = await lojas.aprovarCandidatura(
    cand.id,
    { slug: novoSlug, plano_loja_id: plano.id, inicio: hojeComercial() },
    ADMIN,
  );
  assert.strictEqual(ap.slug, novoSlug);
  assert.strictEqual(ap.status, 'aguardando_pagamento');
  ficha = await lojas.ficha(cand.id);
  assert.strictEqual(ficha.status, 'aguardando_pagamento');
  assert.strictEqual(ficha.slug, novoSlug);
  assert.strictEqual(ficha.assinatura.plano_loja_id, plano.id);
  assert.strictEqual(ficha.situacao, 'aguardando_pagamento', 'sem o primeiro pagamento, fora da vitrine');
  assert.strictEqual(ficha.condicoes.modalidade, 'mensal');
  const p = await papeis(conta.id);
  assert.ok(p.includes('loja') && p.includes('anunciante'));
  assert.strictEqual(await lojas.lojaDaDona(conta.id), cand.id);
  assert.ok(!(await lojas.candidaturasPendentes()).some((c) => c.id === cand.id));
  await assert.rejects(lojas.aprovarCandidatura(cand.id, { plano_loja_id: plano.id }, ADMIN), (e) => e.status === 409);
  const { rows } = await pool.query('SELECT acao FROM lojas_eventos WHERE loja_id = $1 ORDER BY id', [cand.id]);
  assert.deepStrictEqual(
    rows.map((r) => r.acao),
    ['candidatura_recebida', 'status', 'assinatura_criada', 'loja_aprovada'],
  );
  // Loja criada pelo Admin direto não é candidatura.
  await assert.rejects(
    lojas.aprovarCandidatura(ocupado.lojaId, { plano_loja_id: plano.id }, ADMIN),
    (e) => e.status === 409,
  );
});

test('recusa: encerra com motivo, a conta vê o motivo e, depois de 6 meses, o cadastro é anonimizado', async () => {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA(`Recusa ${sufixo()}`));
  await assert.rejects(lojas.recusarCandidatura(cand.id, '', ADMIN), /motivo/);
  await lojas.recusarCandidatura(cand.id, 'CNPJ não confere', ADMIN);
  const vista = await lojas.candidaturaDaConta(conta.id);
  assert.strictEqual(vista.status, 'encerrada');
  assert.strictEqual(vista.motivo_status, 'CNPJ não confere');
  assert.ok(vista.recusada_em);
  assert.strictEqual(vista.aprovada, false);
  assert.ok(!(await papeis(conta.id)).includes('loja'));
  await assert.rejects(lojas.aprovarCandidatura(cand.id, { plano_loja_id: 'x' }, ADMIN), (e) => e.status === 409);

  // Antes dos 6 meses nada muda; depois, o cadastro sai (a linha fica).
  await lojas.anonimizarCandidaturasRecusadas();
  assert.strictEqual((await lojas.ficha(cand.id)).documento, '11222333000181');
  await pool.query("UPDATE lojas SET recusada_em = now() - interval '7 months' WHERE id = $1", [cand.id]);
  assert.ok((await lojas.anonimizarCandidaturasRecusadas()) >= 1);
  const f = await lojas.ficha(cand.id);
  assert.strictEqual(f.nome, 'Candidatura recusada');
  assert.strictEqual(f.slug, `recusada-${cand.id}`);
  for (const c of ['documento', 'razao_social', 'telefone', 'email', 'motivo_status'])
    assert.strictEqual(f[c], null, c);
  assert.strictEqual(f.descricao, '');
  // Rodar de novo não toca na mesma linha.
  const antes = f.atualizado_em;
  await lojas.anonimizarCandidaturasRecusadas();
  assert.deepStrictEqual((await lojas.ficha(cand.id)).atualizado_em, antes);
});

// ---------------------------------------------------------------------------
// 3. Painel: formatos, benefícios e disponibilidade.
test('formatos: preço com período ou sob consulta; edição parcial; só no espaço da própria loja; remover não apaga o pedido', async () => {
  const a = await lojaAprovada();
  const b = await lojaAprovada();
  const e = await lojas.criarEspaco(a.lojaId, ESPACO('led-f'), ADMIN);
  const eB = await lojas.criarEspaco(b.lojaId, ESPACO('led-b'), ADMIN);

  await assert.rejects(
    lojas.criarFormato(a.lojaId, e.id, { nome: 'Sem período', preco: 100 }, ADMIN),
    /preço e período/,
  );
  await assert.rejects(lojas.criarFormato(a.lojaId, e.id, { nome: 'X' }, ADMIN), /nome do formato/);
  await assert.rejects(
    lojas.criarFormato(a.lojaId, e.id, { nome: 'Longo', duracao_segundos: 0, sob_consulta: true }, ADMIN),
    /duração/,
  );
  await assert.rejects(
    lojas.criarFormato(a.lojaId, eB.id, { nome: 'Alheio', sob_consulta: true }, ADMIN),
    (err) => err.status === 404,
  );

  const f1 = await lojas.criarFormato(
    a.lojaId,
    e.id,
    { nome: 'Pacote 15 s', duracao_segundos: 15, frequencia_exibicoes: 6, preco: '300.50', periodo: 'semana' },
    ADMIN,
  );
  assert.deepStrictEqual(
    {
      preco: f1.preco,
      periodo: f1.periodo,
      sob: f1.sob_consulta,
      dur: f1.duracao_segundos,
      freq: f1.frequencia_exibicoes,
    },
    { preco: 300.5, periodo: 'semana', sob: false, dur: 15, freq: 6 },
  );
  const f2 = await lojas.criarFormato(
    a.lojaId,
    e.id,
    { nome: 'Pacote 30 s', sob_consulta: true, preco: 999, periodo: 'mes' },
    ADMIN,
  );
  assert.strictEqual(f2.preco, null, 'sob consulta descarta o preço');
  assert.strictEqual(f2.periodo, null);

  // Edição parcial: muda só o nome; o resto fica.
  const f1b = await lojas.atualizarFormato(a.lojaId, f1.id, { nome: 'Pacote 15 s (centro)' }, ADMIN);
  assert.strictEqual(f1b.nome, 'Pacote 15 s (centro)');
  assert.strictEqual(f1b.preco, 300.5);
  await assert.rejects(lojas.atualizarFormato(b.lojaId, f1.id, { nome: 'Roubo' }, ADMIN), (err) => err.status === 404);
  // Virar sob consulta limpa preço e período.
  const f1c = await lojas.atualizarFormato(a.lojaId, f1.id, { sob_consulta: true }, ADMIN);
  assert.deepStrictEqual([f1c.preco, f1c.periodo, f1c.sob_consulta], [null, null, true]);

  const ficha = await lojas.ficha(a.lojaId);
  assert.deepStrictEqual(
    ficha.espacos.find((x) => x.id === e.id).formatos.map((f) => f.nome),
    ['Pacote 15 s (centro)', 'Pacote 30 s'],
  );

  // Pedido com formato: só formato do espaço escolhido; o nome fica copiado.
  // O pedido só sai de espaço na vitrine — aprovado pela curadoria.
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const dados = { nome: 'Cliente', email: 'c@example.com', mensagem: 'Orçamento' };
  await assert.rejects(lojas.registrarContato(a.slug, { ...dados, formato: f2.id }), /escolha o espaço/);
  const fB = await lojas.criarFormato(b.lojaId, eB.id, { nome: 'De outra loja', sob_consulta: true }, ADMIN);
  await assert.rejects(
    lojas.registrarContato(a.slug, { ...dados, espaco: 'led-f', formato: fB.id }),
    (err) => err.status === 404,
  );
  await lojas.registrarContato(a.slug, { ...dados, espaco: 'led-f', formato: f2.id });
  await lojas.removerFormato(a.lojaId, f2.id, ADMIN);
  await assert.rejects(lojas.removerFormato(a.lojaId, f2.id, ADMIN), (err) => err.status === 404);
  const [contato] = await lojas.contatosDaLoja(a.lojaId);
  assert.strictEqual(contato.formato_nome, 'Pacote 30 s');
  const { rows } = await pool.query('SELECT formato_id FROM lojas_contatos WHERE loja_id = $1', [a.lojaId]);
  assert.strictEqual(rows[0].formato_id, null);
});

test('formatos: no máximo 20 por espaço', async () => {
  const a = await lojaAprovada();
  const e = await lojas.criarEspaco(a.lojaId, ESPACO('led-lim'), ADMIN);
  for (let i = 1; i <= 20; i++) await lojas.criarFormato(a.lojaId, e.id, { nome: `F${i}`, sob_consulta: true }, ADMIN);
  await assert.rejects(
    lojas.criarFormato(a.lojaId, e.id, { nome: 'F21', sob_consulta: true }, ADMIN),
    (err) => err.status === 409,
  );
});

test('benefícios: lista aparada e sem repetição; texto com um por linha; até 12 itens de 2 a 120 caracteres', async () => {
  const a = await lojaAprovada();
  const e = await publicar(
    a.lojaId,
    ESPACO('led-ben', { beneficios: ['  Estacionamento  ', 'estacionamento', '', 'Relatório mensal'] }),
  );
  assert.deepStrictEqual(e.beneficios, ['Estacionamento', 'Relatório mensal']);
  const e2 = await lojas.atualizarEspaco(a.lojaId, e.id, { beneficios: 'Wi-Fi\nCâmera 24 h\n' }, ADMIN);
  assert.deepStrictEqual(e2.beneficios, ['Wi-Fi', 'Câmera 24 h']);
  await assert.rejects(
    lojas.atualizarEspaco(a.lojaId, e.id, { beneficios: Array.from({ length: 13 }, (_, i) => `Item ${i}`) }, ADMIN),
    /até 12/,
  );
  await assert.rejects(lojas.atualizarEspaco(a.lojaId, e.id, { beneficios: ['x'] }, ADMIN), /entre 2 e 120/);
  const detalhe = await lojas.espacoPublico(a.slug, 'led-ben');
  assert.deepStrictEqual(detalhe.espaco.beneficios, ['Wi-Fi', 'Câmera 24 h']);
});

test('disponibilidade: os 4 status, independentes da publicação — o espaço segue na vitrine com o selo', async () => {
  const a = await lojaAprovada();
  const e = await publicar(a.lojaId, ESPACO('led-disp'));
  assert.deepStrictEqual(lojas.DISPONIBILIDADES, [
    'disponivel',
    'parcialmente_lotado',
    'temporariamente_indisponivel',
    'indisponivel',
  ]);
  for (const d of lojas.DISPONIBILIDADES) {
    const x = await lojas.atualizarEspaco(a.lojaId, e.id, { disponibilidade: d }, ADMIN);
    assert.strictEqual(x.disponibilidade, d);
    assert.strictEqual(x.status, 'publicado', 'a disponibilidade não mexe na publicação');
    const card = (await lojas.vitrine({})).find((c) => c.loja_slug === a.slug && c.slug === 'led-disp');
    assert.ok(card, `na vitrine com "${d}"`);
    assert.strictEqual(card.disponibilidade, d);
  }
  await assert.rejects(lojas.atualizarEspaco(a.lojaId, e.id, { disponibilidade: 'lotado' }, ADMIN), /disponibilidade/);
  // Pausado (publicação) sai da vitrine, seja qual for a disponibilidade.
  await lojas.atualizarEspaco(a.lojaId, e.id, { status: 'pausado' }, ADMIN);
  assert.ok(!(await lojas.vitrine({})).some((c) => c.loja_slug === a.slug));
});

// ---------------------------------------------------------------------------
// 4. Avaliações e card enxuto.
test('avaliações: nota inicial 5,0 · Novo; pendente não conta; aprovada entra na média; recusar recalcula', async () => {
  const a = await lojaAprovada();
  await publicar(a.lojaId, ESPACO('led-av'));
  const cardDe = async () => (await lojas.vitrine({})).find((c) => c.loja_slug === a.slug);
  let card = await cardDe();
  assert.deepStrictEqual([card.nota, card.avaliacoes_total, card.novo], [5, 0, true]);

  await assert.rejects(lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 0, autor: 'Ana' }), /nota/);
  await assert.rejects(lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 6, autor: 'Ana' }), /nota/);
  await assert.rejects(lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 4 }), /nome/);
  await assert.rejects(
    lojas.registrarAvaliacao(a.slug, 'nao-existe', { nota: 4, autor: 'Ana' }),
    (e) => e.status === 404,
  );

  const r1 = await lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 4, autor: 'Ana', comentario: 'Bom ponto' });
  const r2 = await lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 5, autor: 'Bruno' });
  const r3 = await lojas.registrarAvaliacao(a.slug, 'led-av', { nota: 1, autor: 'Spam' });
  assert.strictEqual(r1.status, 'pendente');
  card = await cardDe();
  assert.strictEqual(card.novo, true, 'pendente não conta');
  assert.deepStrictEqual((await lojas.espacoPublico(a.slug, 'led-av')).avaliacoes, []);
  assert.ok((await lojas.avaliacoesParaModeracao()).some((x) => x.id === r3.id));
  assert.ok((await lojas.filasDoAdmin()).lojas_avaliacoes >= 3);

  await lojas.moderarAvaliacao(r1.id, 'aprovar', ADMIN);
  const m = await lojas.moderarAvaliacao(r2.id, 'aprovar', ADMIN);
  assert.deepStrictEqual([m.nota, m.avaliacoes_total, m.novo], [4.5, 2, false]);
  await lojas.moderarAvaliacao(r3.id, 'recusar', ADMIN);
  card = await cardDe();
  assert.deepStrictEqual([card.nota, card.avaliacoes_total, card.novo], [4.5, 2, false]);
  const pub = await lojas.espacoPublico(a.slug, 'led-av');
  assert.deepStrictEqual(pub.avaliacoes.map((x) => x.autor).sort(), ['Ana', 'Bruno']);
  assert.ok(!JSON.stringify(pub.avaliacoes).includes('Spam'));
  // Voltar atrás numa aprovada recalcula; sem nenhuma aprovada, volta a "Novo".
  await lojas.moderarAvaliacao(r1.id, 'recusar', ADMIN);
  await lojas.moderarAvaliacao(r2.id, 'recusar', ADMIN);
  card = await cardDe();
  assert.deepStrictEqual([card.nota, card.avaliacoes_total, card.novo], [5, 0, true]);
  await assert.rejects(lojas.moderarAvaliacao(r1.id, 'apagar', ADMIN), /aprovar ou recusar/);

  // Recusada sai em 6 meses (retenção).
  await pool.query("UPDATE lojas_espacos_avaliacoes SET moderada_em = now() - interval '7 months' WHERE id = $1", [
    r3.id,
  ]);
  assert.ok((await lojas.expurgarAvaliacoesRecusadas()) >= 1);
  const { rows } = await pool.query('SELECT id FROM lojas_espacos_avaliacoes WHERE id = $1', [r3.id]);
  assert.strictEqual(rows.length, 0);
});

test('card: foto, nome, localização, duração/horários, preço médio, disponibilidade, estrelas e a loja (consolidação)', async () => {
  const a = await lojaAprovada();
  await pool.query("UPDATE lojas SET logo_url = '/e2e-storage/logo.png' WHERE id = $1", [a.lojaId]);
  await publicar(
    a.lojaId,
    ESPACO('led-card', {
      descricao: 'Longa',
      preco: 100,
      periodo_preco: 'mes',
      latitude: -21.6,
      longitude: -48.3,
      bairro: 'Centro',
      duracao_anuncio: '15 s por inserção',
      horario_exibicao: '06:00–22:00',
    }),
  );
  const card = (await lojas.vitrine({})).find((c) => c.loja_slug === a.slug);
  assert.deepStrictEqual(Object.keys(card).sort(), [
    'avaliacoes_total',
    'bairro',
    // Categoria criada pela loja (migration 130): { nome, slug } ou null.
    'categoria',
    'cidade',
    'disponibilidade',
    'duracao_anuncio',
    'foto_url',
    'horario_exibicao',
    'loja_destaque',
    'loja_logo',
    'loja_nome',
    'loja_selo',
    'loja_slug',
    'nome',
    'nota',
    'novo',
    'periodo_preco',
    'preco',
    'slug',
    'tipo',
    'uf',
  ]);
  assert.deepStrictEqual(
    [card.bairro, card.duracao_anuncio, card.horario_exibicao, card.preco, card.periodo_preco],
    ['Centro', '15 s por inserção', '06:00–22:00', 100, 'mes'],
  );
  assert.strictEqual(card.loja_logo, '/e2e-storage/logo.png');
  // A página da loja usa o mesmo card.
  const pagina = await lojas.lojaPublica(a.slug);
  assert.strictEqual(pagina.espacos[0].loja_logo, '/e2e-storage/logo.png');
  assert.strictEqual(pagina.espacos[0].preco, 100);
  assert.ok(!('descricao' in pagina.espacos[0]) && !('latitude' in pagina.espacos[0]));
  // O detalhe tem tudo, menos dado cadastral.
  const d = await lojas.espacoPublico(a.slug, 'led-card');
  assert.strictEqual(d.espaco.preco, 100);
  assert.strictEqual(d.espaco.descricao, 'Longa');
  assert.ok(!('id' in d.espaco) && !('id' in d.loja));
  for (const proibido of ['documento', 'razao_social', 'conta_id', '11222333000181']) {
    assert.ok(!JSON.stringify(d).includes(proibido), proibido);
  }
});

// ---------------------------------------------------------------------------
// 5. Rotas e páginas.
async function subirApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: 'teste-refinos', resave: false, saveUninitialized: false }));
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
        'X-Forwarded-For': `10.8.${Math.floor(Math.random() * 250)}.1`,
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
  return { chamar, pagina, fechar: () => new Promise((r) => server.close(r)) };
}

const semNadaInline = (html, rotulo) => {
  assert.ok(!/<style/i.test(html), `${rotulo}: <style>`);
  assert.ok(!/\sstyle\s*=/i.test(html), `${rotulo}: style=`);
  assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html), `${rotulo}: script inline`);
  assert.ok(!/\son[a-z]+\s*=/i.test(html), `${rotulo}: handler inline`);
};

test('rotas desligadas: estado público responde { ativo: false }; candidatura, avaliações, formatos e páginas novas dão 404', async () => {
  delete process.env.MARKETPLACE_ATIVO;
  const app = await subirApp();
  try {
    const estado = await app.chamar('GET', '/marketplace/api/estado');
    assert.strictEqual(estado.status, 200);
    assert.deepStrictEqual(estado.corpo, { ativo: false });
    const chamadas = [
      ['GET', '/conta/loja/candidatura'],
      ['POST', '/conta/loja/candidatura'],
      ['POST', '/conta/loja/espacos/1/formatos'],
      ['PATCH', '/conta/loja/formatos/1'],
      ['DELETE', '/conta/loja/formatos/1'],
      ['GET', '/admin/lojas/candidaturas'],
      ['GET', '/admin/lojas/filas'],
      ['POST', '/admin/lojas/candidaturas/1/aprovar'],
      ['POST', '/admin/lojas/1/aprovar'],
      ['POST', '/admin/lojas/1/condicoes'],
      ['GET', '/admin/lojas/espacos/pendentes'],
      ['POST', '/admin/lojas/espacos/1/revisao'],
      ['GET', '/marketplace/api/filtros'],
      ['GET', '/admin/lojas/avaliacoes'],
      ['POST', '/admin/lojas/avaliacoes/1/moderacao'],
      ['GET', '/marketplace/api/lojas/x/espacos/y'],
      ['POST', '/marketplace/api/lojas/x/espacos/y/avaliacoes'],
    ];
    for (const [m, c] of chamadas) {
      assert.strictEqual(
        (await app.chamar(m, c, m === 'GET' ? null : {}, { 'x-admin': '1', 'x-conta': '1' })).status,
        404,
        `${m} ${c}`,
      );
    }
    for (const c of ['/anunciante/criar-loja', '/loja/x/y']) assert.strictEqual((await app.pagina(c)).status, 404, c);
  } finally {
    await app.fechar();
  }
});

test('rotas ligadas: candidatura com modalidade, painel fechado até aprovar, pagamento, curadoria do espaço, formatos e avaliação', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  const admin = { 'x-admin': '1' };
  try {
    assert.deepStrictEqual((await app.chamar('GET', '/marketplace/api/estado')).corpo, { ativo: true });
    const conta = await novaConta();
    const daConta = { 'x-conta': String(conta.id) };
    assert.strictEqual((await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA('X'))).status, 401);
    const semCandidatura = (await app.chamar('GET', '/conta/loja/candidatura', null, daConta)).corpo;
    assert.strictEqual(semCandidatura.candidatura, null);
    // Sugestão da conta para preencher o formulário (só o que já é dela).
    assert.ok(semCandidatura.sugestao && typeof semCandidatura.sugestao === 'object');
    assert.strictEqual((await app.chamar('GET', '/conta/loja', null, daConta)).status, 404);

    const nome = `Outdoors ${sufixo()}`;
    const cand = await app.chamar('POST', '/conta/loja/candidatura', CANDIDATURA(nome), daConta);
    assert.strictEqual(cand.status, 201, JSON.stringify(cand.corpo));
    assert.strictEqual(cand.corpo.status, 'rascunho');
    const vista = await app.chamar('GET', '/conta/loja/candidatura', null, daConta);
    assert.strictEqual(vista.corpo.candidatura.aprovada, false);
    // Painel fechado antes da aprovação.
    const fechado = await app.chamar('GET', '/conta/loja', null, daConta);
    assert.strictEqual(fechado.status, 403);
    assert.strictEqual(fechado.corpo.candidatura, 'rascunho');
    assert.strictEqual((await app.chamar('POST', '/conta/loja/espacos', ESPACO('x'), daConta)).status, 403);

    // Admin: fila, contador e aprovação.
    const fila = await app.chamar('GET', '/admin/lojas/candidaturas', null, admin);
    assert.ok(fila.corpo.some((c) => c.id === cand.corpo.id));
    assert.ok((await app.chamar('GET', '/admin/lojas/filas', null, admin)).corpo.lojas_candidaturas >= 1);
    const plano = await novoPlano();
    const ap = await app.chamar(
      'POST',
      `/admin/lojas/candidaturas/${cand.corpo.id}/aprovar`,
      { slug: cand.corpo.slug, plano_loja_id: plano.id },
      admin,
    );
    assert.strictEqual(ap.status, 200, JSON.stringify(ap.corpo));
    assert.strictEqual(ap.corpo.status, 'aguardando_pagamento');
    assert.ok((await papeis(conta.id)).includes('loja'));
    // Mensal sem o primeiro pagamento: o painel abre (com as instruções), a
    // configuração fica fechada e a loja não aparece ao público.
    const esperando = await app.chamar('GET', '/conta/loja', null, daConta);
    assert.strictEqual(esperando.status, 200);
    assert.strictEqual(esperando.corpo.situacao, 'aguardando_pagamento');
    const travada = await app.chamar('POST', '/conta/loja/espacos', ESPACO('cedo'), daConta);
    assert.strictEqual(travada.status, 409, JSON.stringify(travada.corpo));
    assert.strictEqual((await app.chamar('GET', `/marketplace/api/lojas/${ap.corpo.slug}`)).status, 404);
    const pago = await app.chamar(
      'POST',
      `/admin/lojas/assinaturas/${ap.corpo.assinatura.id}/pagamentos`,
      { pago_ate: ap.corpo.assinatura.fim, valor: 99, meio: 'pix' },
      admin,
    );
    assert.strictEqual(pago.status, 201, JSON.stringify(pago.corpo));
    const ficha = await app.chamar('GET', '/conta/loja', null, daConta);
    assert.strictEqual(ficha.status, 200);
    assert.strictEqual(ficha.corpo.status, 'ativa');
    assert.strictEqual(ficha.corpo.situacao, 'na_vitrine');

    // Dona: espaço, disponibilidade, benefícios e formatos pelas rotas. O
    // espaço ENVIADO vai para a fila da curadoria, não para a vitrine.
    const esp = await app.chamar(
      'POST',
      '/conta/loja/espacos',
      ESPACO('outdoor-1', { tipo: 'outdoor', beneficios: ['Iluminado à noite'] }),
      daConta,
    );
    assert.strictEqual(esp.status, 201, JSON.stringify(esp.corpo));
    assert.strictEqual(esp.corpo.status, 'pendente_aprovacao');
    const disp = await app.chamar(
      'PATCH',
      `/conta/loja/espacos/${esp.corpo.id}`,
      { disponibilidade: 'temporariamente_indisponivel' },
      daConta,
    );
    assert.strictEqual(disp.corpo.disponibilidade, 'temporariamente_indisponivel');
    const f = await app.chamar(
      'POST',
      `/conta/loja/espacos/${esp.corpo.id}/formatos`,
      { nome: 'Bissemana', preco: 1200, periodo: 'semana' },
      daConta,
    );
    assert.strictEqual(f.status, 201, JSON.stringify(f.corpo));
    assert.strictEqual(
      (await app.chamar('PATCH', `/conta/loja/formatos/${f.corpo.id}`, { nome: 'Bissemana (rodovia)' }, daConta)).corpo
        .nome,
      'Bissemana (rodovia)',
    );
    // Outra conta não alcança o formato.
    const outra = await lojaAprovada();
    assert.strictEqual(
      (await app.chamar('DELETE', `/conta/loja/formatos/${f.corpo.id}`, null, { 'x-conta': String(outra.conta.id) }))
        .status,
      404,
    );

    // Curadoria: fora da vitrine até o Admin aprovar pela fila.
    const slug = ap.corpo.slug;
    assert.strictEqual((await app.chamar('GET', `/marketplace/api/lojas/${slug}/espacos/outdoor-1`)).status, 404);
    const pendentes = await app.chamar('GET', '/admin/lojas/espacos/pendentes', null, admin);
    assert.ok(pendentes.corpo.some((x) => x.id === esp.corpo.id && x.formatos.length === 1));
    assert.ok((await app.chamar('GET', '/admin/lojas/filas', null, admin)).corpo.lojas_espacos_pendentes >= 1);
    const rev = await app.chamar('POST', `/admin/lojas/espacos/${esp.corpo.id}/revisao`, { acao: 'aprovar' }, admin);
    assert.strictEqual(rev.status, 200, JSON.stringify(rev.corpo));
    assert.strictEqual(rev.corpo.status, 'publicado');

    // Vitrine: card, detalhe, avaliação (pendente) e pedido com formato.
    const det = await app.chamar('GET', `/marketplace/api/lojas/${slug}/espacos/outdoor-1`);
    assert.strictEqual(det.status, 200);
    assert.deepStrictEqual(det.corpo.espaco.beneficios, ['Iluminado à noite']);
    assert.deepStrictEqual(
      det.corpo.espaco.formatos.map((x) => x.nome),
      ['Bissemana (rodovia)'],
    );
    assert.deepStrictEqual([det.corpo.espaco.nota, det.corpo.espaco.novo], [5, true]);
    const av = await app.chamar('POST', `/marketplace/api/lojas/${slug}/espacos/outdoor-1/avaliacoes`, {
      nota: 5,
      autor: 'Carla',
      comentario: 'Ótima visibilidade',
    });
    assert.strictEqual(av.status, 201);
    assert.strictEqual(av.corpo.status, 'pendente');
    assert.strictEqual(
      (await app.chamar('POST', `/marketplace/api/lojas/${slug}/espacos/outdoor-1/avaliacoes`, { nota: 9, autor: 'Z' }))
        .status,
      400,
    );
    const mod = await app.chamar(
      'POST',
      `/admin/lojas/avaliacoes/${av.corpo.id}/moderacao`,
      { acao: 'aprovar' },
      admin,
    );
    assert.strictEqual(mod.status, 200);
    assert.deepStrictEqual([mod.corpo.nota, mod.corpo.novo], [5, false]);
    const contato = await app.chamar('POST', `/marketplace/api/lojas/${slug}/contato`, {
      nome: 'Cliente',
      email: 'c@example.com',
      mensagem: 'Quero a bissemana',
      espaco: 'outdoor-1',
      formato: f.corpo.id,
    });
    assert.strictEqual(contato.status, 201, JSON.stringify(contato.corpo));
    const caixa = await app.chamar('GET', '/conta/loja/contatos', null, daConta);
    assert.strictEqual(caixa.corpo[0].formato_nome, 'Bissemana (rodovia)');
    assert.strictEqual((await app.chamar('GET', `/marketplace/api/lojas/${slug}/espacos/nao-existe`)).status, 404);
  } finally {
    await app.fechar();
  }
});

test('página /loja/<slug>/<espaco>: título e meta escapados, sem nada inline; fora da vitrine é 404; /anunciante/criar-loja abre', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const a = await lojaAprovada();
    await publicar(
      a.lojaId,
      ESPACO('painel-x', {
        nome: 'Painel <b>&</b> "Centro" $&',
        descricao: '<script>alert(1)</script> Avenida',
        bairro: 'Centro',
      }),
    );
    await pool.query("UPDATE lojas_espacos SET foto_url = 'https://exemplo.supabase.co/x.png' WHERE loja_id = $1", [
      a.lojaId,
    ]);
    const p = await app.pagina(`/loja/${a.slug}/painel-x`);
    assert.strictEqual(p.status, 200);
    assert.strictEqual(p.cache, 'no-store, no-transform', 'a borda não injeta script (decisão D6)');
    assert.ok(
      p.html.includes('<title>Painel &lt;b&gt;&amp;&lt;/b&gt; &quot;Centro&quot; $&amp; — Centro, Matão/SP ·'),
      p.html.slice(0, 900),
    );
    assert.ok(p.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!p.html.includes('<script>alert'));
    assert.ok(!p.html.includes('{{'), 'nenhum marcador sobrando');
    assert.ok(p.html.includes(`data-loja="${a.slug}" data-espaco="painel-x"`));
    assert.ok(p.html.includes('<meta property="og:image" content="https://exemplo.supabase.co/x.png">'));
    assert.ok(
      p.html.includes(`<link rel="canonical" href="https://mostrai.sancocore.com.br/loja/${a.slug}/painel-x">`),
    );
    semNadaInline(p.html, 'espaço');
    // Endereço em maiúsculas leva ao mesmo espaço.
    assert.strictEqual((await app.pagina(`/loja/${a.slug.toUpperCase()}/PAINEL-X`)).status, 200);

    const criar = await app.pagina('/anunciante/criar-loja');
    assert.strictEqual(criar.status, 200);
    semNadaInline(criar.html, 'criar-loja');
    for (const c of [`/loja/${a.slug}`, '/marketplace', '/anunciante/minha-loja']) {
      semNadaInline((await app.pagina(c)).html, c);
    }

    // Espaço pausado, bloqueado ou de loja suspensa: 404 do site.
    await pool.query("UPDATE lojas_espacos SET status = 'pausado' WHERE loja_id = $1", [a.lojaId]);
    assert.strictEqual((await app.pagina(`/loja/${a.slug}/painel-x`)).status, 404);
    await pool.query("UPDATE lojas_espacos SET status = 'publicado' WHERE loja_id = $1", [a.lojaId]);
    await lojas.mudarStatus(a.lojaId, 'suspensa', 'teste', ADMIN);
    assert.strictEqual((await app.pagina(`/loja/${a.slug}/painel-x`)).status, 404);
    assert.strictEqual((await app.pagina(`/loja/${a.slug}/nao-existe`)).status, 404);
  } finally {
    await app.fechar();
  }
});

test('LGPD: a exportação da titular traz os formatos dos espaços — não as avaliações de terceiros', async () => {
  const a = await lojaAprovada();
  const e = await lojas.criarEspaco(a.lojaId, ESPACO('led-lgpd'), ADMIN);
  await lojas.criarFormato(a.lojaId, e.id, { nome: 'Pacote LGPD', sob_consulta: true }, ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await lojas.registrarAvaliacao(a.slug, 'led-lgpd', { nota: 5, autor: 'Terceira Pessoa' });
  const exp = await require('../src/titular/repository').exportarConta(a.conta.id);
  assert.deepStrictEqual(
    exp.formatos_dos_espacos.map((f) => f.nome),
    ['Pacote LGPD'],
  );
  assert.ok(!JSON.stringify(exp).includes('Terceira Pessoa'));
});
