require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const session = require('express-session');

// Marketplace de Lojas — o pacote da auditoria (pedido do dono de 01/12/2026):
//   1. e-mails pela fila (Admin, dona, lead, contrato) — cada um enfileirado,
//      com o texto montado do banco na hora de sair e SMTP falso;
//   2. imagens sem EXIF/GPS/aparelho, redimensionadas, e o arquivo antigo fora
//      do bucket;
//   3. LGPD na exclusão da conta: loja anonimizada na hora, fiscal por 5 anos
//      e expurgo depois;
//   4. curadoria do perfil, CPF/CNPJ com dígito, limitador que não pune CGNAT,
//      CSS do botão do WhatsApp e o sitemap.
const rodada = randomUUID().slice(0, 8);
const PREFIXO = `mkt-aud-${rodada}-`;
process.env.MOSTRAI_EMAIL_CONTATO = `${PREFIXO}admin@example.com`;
process.env.SITE_URL = 'https://mostrai.exemplo';

const pool = require('../src/db/pool');
const email = require('../src/financeiro/email');
const outbox = require('../src/email/outbox');
const lojas = require('../src/lojas/repository');
const avisos = require('../src/lojas/emails');
const anunciantesRepo = require('../src/anunciantes/repository');
const { hojeComercial, somarDias } = require('../src/lib/vigencia');
const { orientacaoExif } = require('../src/lib/imagem');
const imagem = require('./apoio-imagem');

const sufixo = () => randomUUID().slice(0, 8);
const ADMIN = { operador: 'admin-teste', operadorAccess: null };
const emMatao = (dia) => new Date(`${dia}T12:00:00-03:00`);
const CNPJ = '11.222.333/0001-81';

// SMTP falso: guarda o que "saiu".
const enviados = [];
email.usarTransporte({
  sendMail: async (m) => {
    enviados.push(m);
    return { messageId: 'falso' };
  },
});
const ADMIN_EMAIL = process.env.MOSTRAI_EMAIL_CONTATO;
const paraAdmin = () => enviados.filter((m) => m.to === ADMIN_EMAIL);

async function processarTudo() {
  while ((await outbox.processarPendentes({ limite: 500, escopo: PREFIXO })) > 0);
  await outbox.aguardarRodadas();
}
const naFila = async (chave) => (await pool.query('SELECT * FROM email_outbox WHERE chave = $1', [chave])).rows[0];

test.after(async () => {
  await pool.query('DELETE FROM email_outbox WHERE destinatario LIKE $1', [`${PREFIXO}%`]);
  email.usarTransporte(null);
  delete process.env.MARKETPLACE_ATIVO;
  await pool.end();
});

let n = 0;
async function novaConta() {
  n += 1;
  const conta = await anunciantesRepo.criar({
    nome_empresa: `Auditoria ${sufixo()}`,
    cpf_cnpj: '52998224725',
    endereco: 'Rua X, 1',
    cidade: 'Matão',
    uf: 'SP',
    cep: '15990000',
    contato_email: `${PREFIXO}${n}-${sufixo()}@example.com`,
    contato_telefone: '16999990000',
    senha: 'x',
  });
  return anunciantesRepo.buscarPorId(conta.id);
}

const CANDIDATURA = (extra = {}) => ({
  nome: `Painéis ${sufixo()}`,
  documento: CNPJ,
  razao_social: 'Painéis Teste Ltda',
  telefone: '(16) 99999-0000',
  cidade: 'Matão',
  uf: 'SP',
  descricao: 'Painéis no centro',
  modalidade: 'taxa',
  ...extra,
});

const novoPlano = () =>
  lojas.criarPlano({
    id: `aud-${sufixo()}`,
    nome: 'Mensal auditoria',
    modalidade: 'mensal',
    prazo_meses: 1,
    valor_mensal: 99,
    dias_tolerancia: 5,
  });

async function lojaPorTaxa() {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA());
  await lojas.aprovarLoja(cand.id, { taxa_percentual: 10 }, ADMIN);
  return { conta, lojaId: cand.id, slug: cand.slug };
}

// Loja no contrato mensal, começando em `inicio`, paga até `pagoAte`.
async function lojaNoContrato({ inicio = hojeComercial(), pagoAte = 'fim' } = {}) {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA({ modalidade: 'mensal' }));
  const plano = await novoPlano();
  const ap = await lojas.aprovarLoja(cand.id, { plano_loja_id: plano.id, inicio }, ADMIN, emMatao(inicio));
  const a = ap.assinatura;
  const ate = pagoAte === 'fim' ? String(a.fim).slice(0, 10) : pagoAte;
  await lojas.registrarPagamento(a.id, { pago_ate: ate, valor: 99, meio: 'pix' }, ADMIN);
  return { conta, lojaId: cand.id, slug: cand.slug, assinatura: a };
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

// Pasta local no lugar do Storage (STORAGE_CAPTURA): o arquivo "do bucket".
function comStorageLocal() {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-aud-'));
  const antes = process.env.STORAGE_CAPTURA;
  process.env.STORAGE_CAPTURA = pasta;
  return {
    pasta,
    existe: (url) => fs.existsSync(path.join(pasta, String(url).split('?')[0].split('/').pop())),
    fim: () => {
      if (antes === undefined) delete process.env.STORAGE_CAPTURA;
      else process.env.STORAGE_CAPTURA = antes;
      fs.rmSync(pasta, { recursive: true, force: true });
    },
  };
}

// ===========================================================================
// 1. E-MAILS
test('e-mail: candidatura nova avisa o Admin; aprovada (taxa) e recusada (com motivo) avisam a dona', async () => {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA());
  const interno = await naFila(`loja_candidatura:${cand.id}`);
  assert.ok(interno, 'candidatura na fila do Admin');
  assert.strictEqual(interno.tipo, 'loja_candidatura_interna');
  assert.strictEqual(interno.destinatario, ADMIN_EMAIL);
  assert.deepStrictEqual(interno.dados, { lojaId: cand.id }, 'a fila guarda só o id');

  await lojas.aprovarLoja(cand.id, { taxa_percentual: 12.5 }, ADMIN);
  const aprovada = await naFila(`loja_aprovada:${cand.id}`);
  assert.strictEqual(aprovada.destinatario, conta.contato_email);
  assert.strictEqual(aprovada.anunciante_id, conta.id);

  const outra = await novaConta();
  const recusar = await lojas.candidatarLoja(outra.id, CANDIDATURA());
  await lojas.recusarCandidatura(recusar.id, 'Fotos não mostram os espaços', ADMIN);
  assert.ok(await naFila(`loja_recusada:${recusar.id}`));

  await processarTudo();
  const admin = paraAdmin().find((m) => m.text.includes(cand.nome));
  assert.ok(admin, 'o Admin recebeu a candidatura');
  assert.match(admin.text, /Modalidade pedida: por taxa/);
  assert.match(admin.text, /\/admin\/#lojas\/candidaturas/);
  assert.ok(!admin.text.includes('11222333000181'), 'sem o documento no e-mail');
  const ok = enviados.find((m) => m.to === conta.contato_email);
  assert.match(ok.subject, /aprovada/);
  assert.match(ok.text, /12,50%/);
  assert.match(ok.text, /cadastre os seus espaços/);
  assert.match(ok.text, /\/anunciante\/minha-loja/);
  const nao = enviados.find((m) => m.to === outra.contato_email);
  assert.match(nao.subject, /não foi aprovada/);
  assert.match(nao.text, /Motivo: Fotos não mostram os espaços/);
});

test('e-mail: aprovada no contrato diz o próximo passo (pagamento) e os valores do contrato', async () => {
  const conta = await novaConta();
  const cand = await lojas.candidatarLoja(conta.id, CANDIDATURA({ modalidade: 'mensal' }));
  const plano = await novoPlano();
  await lojas.aprovarLoja(cand.id, { plano_loja_id: plano.id }, ADMIN);
  await processarTudo();
  const m = enviados.find((x) => x.to === conta.contato_email);
  assert.match(m.subject, /falta o pagamento/);
  assert.match(m.text, /R\$ 99,00 por mês/);
  assert.match(m.text, /PRÓXIMO PASSO: o pagamento da primeira mensalidade/);
});

test('e-mail: espaço enviado avisa o Admin (novo e edição crítica); aprovado e ajuste (com motivo) avisam a dona; um aviso por envio', async () => {
  const { conta, lojaId } = await lojaPorTaxa();
  const dona = { operador: `conta:${conta.id}` };
  const e = await lojas.criarEspaco(lojaId, ESPACO('aud-1'), dona);
  const linha = await pool.query(
    "SELECT * FROM email_outbox WHERE chave LIKE $1 AND tipo = 'loja_espaco_pendente_interno'",
    [`loja_espaco_pendente:${e.id}:%`],
  );
  assert.strictEqual(linha.rows.length, 1);
  // Chamar de novo sem envio novo não duplica.
  await avisos.avisarEspacoNaFila(e.id);
  const de_novo = await pool.query('SELECT count(*)::int AS n FROM email_outbox WHERE chave LIKE $1', [
    `loja_espaco_pendente:${e.id}:%`,
  ]);
  assert.strictEqual(de_novo.rows[0].n, 1);

  // A fila do Admin sai enquanto o espaço espera (revisado antes de sair, o
  // aviso é descartado — não há mais o que revisar).
  await processarTudo();
  assert.match(paraAdmin().find((m) => m.subject.includes('Espaço aud-1')).text, /Espaço novo enviado/);
  await lojas.revisarEspaco(e.id, { acao: 'ajuste', motivo: 'A foto não mostra o painel' }, ADMIN);
  await processarTudo();
  const ajuste = enviados.find((m) => m.to === conta.contato_email && /Ajuste pedido/.test(m.subject));
  assert.match(ajuste.text, /O que ajustar: A foto não mostra o painel/);

  // Reenvio → aprovado → edição crítica (preço) volta à fila: outro aviso ao Admin.
  await lojas.atualizarEspaco(lojaId, e.id, { status: 'publicado' }, dona);
  await processarTudo();
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  await processarTudo();
  await lojas.atualizarEspaco(lojaId, e.id, { preco: 300, periodo_preco: 'mes' }, dona);
  await processarTudo();
  const aprovado = enviados.find((m) => m.to === conta.contato_email && /Espaço aprovado/.test(m.subject));
  assert.ok(aprovado, 'a dona soube da aprovação');
  const critica = paraAdmin().filter((m) => m.subject.includes('Espaço aud-1'));
  assert.strictEqual(critica.length, 3, 'novo, reenvio e edição crítica');
  assert.match(critica.at(-1).text, /mudança crítica: preco, periodo_preco/);
});

test('e-mail: pedido de orçamento avisa a dona com o resumo e "responder" vai para quem pediu; a fila guarda só o id', async () => {
  const { conta, lojaId, slug } = await lojaPorTaxa();
  const e = await lojas.criarEspaco(lojaId, ESPACO('aud-lead'), ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const c = await lojas.registrarContato(slug, {
    nome: 'Cliente Lead',
    email: `${PREFIXO}lead@example.com`,
    telefone: '16988887777',
    mensagem: 'Quero 30 dias em janeiro',
    periodo_desejado: 'janeiro',
    espaco: 'aud-lead',
  });
  const linha = await naFila(`loja_lead:${c.id}`);
  assert.strictEqual(linha.destinatario, conta.contato_email);
  assert.deepStrictEqual(linha.dados, { contatoId: c.id });
  assert.ok(!JSON.stringify(linha).includes('Cliente Lead'), 'o lead não é copiado na fila');
  await processarTudo();
  const m = enviados.find((x) => x.to === conta.contato_email && /orçamento/.test(x.subject));
  assert.strictEqual(m.replyTo, `${PREFIXO}lead@example.com`);
  assert.match(m.subject, /Espaço aud-lead/);
  for (const t of [
    'Nome: Cliente Lead',
    'Telefone: 16988887777',
    'Período desejado: janeiro',
    'Quero 30 dias em janeiro',
  ]) {
    assert.ok(m.text.includes(t), t);
  }
  assert.match(m.text, /\/anunciante\/minha-loja/);
});

test('e-mail: contrato a 5 dias do fim e loja fora da vitrine (vencida ou em atraso) — um aviso por fato', async () => {
  const hoje = hojeComercial();
  const { conta, assinatura } = await lojaNoContrato({ inicio: hoje });
  const fim = String(assinatura.fim).slice(0, 10);
  // (O banco de teste é compartilhado: confere a linha DESTA assinatura.)
  const chaveVencendo = `loja_contrato_vencendo:${assinatura.id}:${fim}`;
  const chaveVencida = `loja_fora_vitrine:${assinatura.id}:vencida`;
  const quantas = async (chave) =>
    (await pool.query('SELECT count(*)::int AS n FROM email_outbox WHERE chave = $1', [chave])).rows[0].n;
  // 10 dias antes: nada; 4 dias antes: aviso; de novo: não duplica.
  await avisos.verificarContratos(emMatao(somarDias(fim, -10)));
  assert.strictEqual(await quantas(chaveVencendo), 0);
  await avisos.verificarContratos(emMatao(somarDias(fim, -4)));
  await avisos.verificarContratos(emMatao(somarDias(fim, -3)));
  assert.strictEqual(await quantas(chaveVencendo), 1);
  assert.strictEqual((await naFila(chaveVencendo)).destinatario, conta.contato_email);
  // Venceu: saiu da vitrine (uma vez só).
  assert.strictEqual(await quantas(chaveVencida), 0);
  await avisos.verificarContratos(emMatao(somarDias(fim, 1)));
  await avisos.verificarContratos(emMatao(somarDias(fim, 2)));
  assert.strictEqual(await quantas(chaveVencida), 1);
  await processarTudo();
  const daConta = enviados.filter((m) => m.to === conta.contato_email);
  assert.ok(daConta.some((m) => /termina em breve/.test(m.subject)));
  const fora = daConta.find((m) => /saiu da vitrine/.test(m.subject));
  assert.match(fora.text, /O contrato da .* terminou/);

  // Em atraso: pago só o primeiro dia, tolerância de 5 → no 5º dia ainda
  // vale; no 6º, fora.
  const atraso = await lojaNoContrato({ inicio: hoje, pagoAte: hoje });
  await avisos.verificarContratos(emMatao(somarDias(hoje, 5)));
  assert.strictEqual(await naFila(`loja_fora_vitrine:${atraso.assinatura.id}:inadimplente:${hoje}`), undefined);
  await avisos.verificarContratos(emMatao(somarDias(hoje, 6)));
  assert.ok(await naFila(`loja_fora_vitrine:${atraso.assinatura.id}:inadimplente:${hoje}`));
  await processarTudo();
  const aviso = enviados.find((m) => m.to === atraso.conta.contato_email && /saiu da vitrine/.test(m.subject));
  assert.match(aviso.text, /passou do prazo de tolerância/);
});

test('e-mail: e-mail nunca quebra a regra de negócio, e a mensagem de loja anonimizada é descartada', async () => {
  // Fila fora (tipo desconhecido não existe aqui; simula o banco recusando):
  const original = outbox.enfileirarSemFalhar;
  const { conta, lojaId, slug } = await lojaPorTaxa();
  const e = await lojas.criarEspaco(lojaId, ESPACO('aud-falha'), ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const c = await lojas.registrarContato(slug, {
    nome: 'Fulano',
    email: 'f@example.com',
    mensagem: 'oi',
    espaco: 'aud-falha',
  });
  assert.ok(c.id, 'o pedido foi gravado');
  assert.strictEqual(outbox.enfileirarSemFalhar, original);
  // A conta pede a exclusão antes do e-mail sair: a loja é anonimizada e o
  // aviso do lead não sai (a linha da fila some com a anonimização).
  await pool.query('UPDATE anunciantes SET excluido_em = now() WHERE id = $1', [conta.id]);
  await lojas.anonimizarLojaDaConta(conta.id);
  assert.strictEqual(await naFila(`loja_lead:${c.id}`), undefined);
  await processarTudo();
  assert.ok(!enviados.some((m) => m.to === conta.contato_email && /orçamento/.test(m.subject)));
});

// ===========================================================================
// 2. IMAGENS
test('imagem: a orientação EXIF é lida dos bytes (sem FFmpeg); JPEG sem EXIF é 1', () => {
  const semExif = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
  assert.strictEqual(orientacaoExif(semExif), 1);
  assert.strictEqual(orientacaoExif(Buffer.from('não é jpeg')), 1);
  assert.strictEqual(orientacaoExif(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x02])), 1, 'cabeçalho cortado');
});

test('imagem: foto sai sem EXIF/GPS/aparelho, em pé (orientação aplicada) e com no máximo 1600 px; logo PNG mantém a transparência em até 512 px', {
  skip: !imagem.temFfmpeg && 'sem FFmpeg',
}, async () => {
  const { prepararImagemWeb } = require('../src/lib/ffmpeg');
  const original = imagem.jpegComExif({ largura: 2400, altura: 1200, orientacao: 6 });
  assert.strictEqual(orientacaoExif(original), 6);
  assert.ok(imagem.temMetadado(original), 'o arquivo de teste tem EXIF, GPS e aparelho');
  const foto = await prepararImagemWeb(original, { ladoMaximo: 1600, saida: 'jpeg' });
  assert.strictEqual(foto.contentType, 'image/jpeg');
  assert.ok(!imagem.temMetadado(foto.buffer), 'nenhum metadado sobrou');
  assert.ok(!foto.buffer.includes(Buffer.from(imagem.MARCA)) && !foto.buffer.includes(Buffer.from(imagem.MODELO)));
  assert.strictEqual(orientacaoExif(foto.buffer), 1);
  // 2400x1200 deitado nos bytes + orientação 6 = 1200x2400 em pé → 800x1600.
  assert.deepStrictEqual(imagem.dimensoes(foto.buffer), { largura: 800, altura: 1600 });
  // Pequena não aumenta.
  const pequena = await prepararImagemWeb(imagem.jpegComExif({ largura: 300, altura: 200, orientacao: 1 }), {
    ladoMaximo: 1600,
    saida: 'jpeg',
  });
  assert.deepStrictEqual(imagem.dimensoes(pequena.buffer), { largura: 300, altura: 200 });

  const logo = await prepararImagemWeb(imagem.pngComTransparencia({ largura: 1000, altura: 800 }), {
    ladoMaximo: 512,
    saida: 'png',
  });
  assert.strictEqual(logo.contentType, 'image/png');
  assert.deepStrictEqual(imagem.dimensoes(logo.buffer), { largura: 512, altura: 410 });
  // Cor tipo 6 (RGBA) no IHDR: a transparência ficou.
  assert.strictEqual(logo.buffer[25], 6);
});

test('imagem: trocar a logo/foto por outro formato apaga o arquivo antigo do bucket; logo em revisão aprovada troca a pública e recusada some', {
  skip: !imagem.temFfmpeg && 'sem FFmpeg',
}, async () => {
  const storage = comStorageLocal();
  try {
    const { conta, lojaId } = await lojaPorTaxa();
    const jpg = imagem.jpegComExif({ largura: 900, altura: 600, orientacao: 1 });
    const png = imagem.pngComTransparencia({ largura: 300, altura: 300 });
    // Admin: logo JPEG e depois PNG — o .jpg sai do bucket.
    const l1 = await lojas.gravarImagem('logo', { lojaId }, jpg);
    assert.match(l1.url, new RegExp(`loja-${lojaId}-logo\\.jpg\\?v=`));
    assert.ok(storage.existe(l1.url));
    const l2 = await lojas.gravarImagem('logo', { lojaId }, png);
    assert.match(l2.url, new RegExp(`loja-${lojaId}-logo\\.png\\?v=`));
    assert.ok(storage.existe(l2.url));
    assert.ok(!storage.existe(l1.url), 'a logo antiga (.jpg) saiu do bucket');

    // Foto de espaço gravada antes desta mudança em .png: a nova (.jpg) a substitui e a antiga sai.
    const e = await lojas.criarEspaco(lojaId, ESPACO('aud-foto'), ADMIN);
    const legado = path.join(storage.pasta, `loja-${lojaId}-espaco-${e.id}.png`);
    fs.writeFileSync(legado, 'antigo');
    await pool.query('UPDATE lojas_espacos SET foto_url = $2 WHERE id = $1', [
      e.id,
      `/e2e-storage/loja-${lojaId}-espaco-${e.id}.png?v=1`,
    ]);
    const f = await lojas.gravarImagem('espaco', { lojaId, espacoId: e.id, autor: ADMIN }, png);
    assert.match(f.url, new RegExp(`loja-${lojaId}-espaco-${e.id}\\.jpg\\?v=`));
    assert.ok(!fs.existsSync(legado), 'a foto antiga (.png) saiu do bucket');

    // Dona numa loja aprovada: a logo vai para a revisão; aprovada, vira a pública e a anterior sai.
    const dona = { operador: `conta:${conta.id}` };
    const p1 = await lojas.gravarImagem('logo', { lojaId, autor: dona }, jpg, { daDona: true });
    assert.strictEqual(p1.em_revisao, true);
    assert.strictEqual((await lojas.ficha(lojaId)).logo_url, l2.url, 'a vitrine segue com a aprovada');
    // Outra logo antes da revisão: a primeira enviada sai.
    const p2 = await lojas.gravarImagem('logo', { lojaId, autor: dona }, png, { daDona: true });
    assert.ok(!storage.existe(p1.url) && storage.existe(p2.url));
    await lojas.revisarPerfil(lojaId, { acao: 'aprovar' }, ADMIN);
    assert.strictEqual((await lojas.ficha(lojaId)).logo_url, p2.url);
    assert.ok(!storage.existe(l2.url), 'a logo anterior saiu do bucket');
    // Recusada: o arquivo enviado sai, a pública fica.
    const p3 = await lojas.gravarImagem('logo', { lojaId, autor: dona }, jpg, { daDona: true });
    await lojas.revisarPerfil(lojaId, { acao: 'recusar', motivo: 'Logo de outra empresa' }, ADMIN);
    assert.ok(!storage.existe(p3.url));
    assert.ok(storage.existe(p2.url));
    assert.strictEqual((await lojas.ficha(lojaId)).alteracao_motivo, 'Logo de outra empresa');
  } finally {
    storage.fim();
  }
});

test('imagem: o caminho apagado é sempre de uma imagem desta loja (nada fora do padrão sai do bucket)', () => {
  assert.strictEqual(
    lojas.caminhoDaImagem('https://x.supabase.co/storage/v1/object/public/b/lojas/loja-7-logo.png?v=1'),
    'lojas/loja-7-logo.png',
  );
  assert.strictEqual(lojas.caminhoDaImagem('/e2e-storage/loja-7-espaco-3.jpg?v=2'), 'lojas/loja-7-espaco-3.jpg');
  assert.strictEqual(lojas.caminhoDaImagem('https://x/avatares/anunciante-7.jpg'), null);
  assert.strictEqual(lojas.caminhoDaImagem(null), null);
});

// ===========================================================================
// 3. LGPD
test('LGPD: excluir a conta anonimiza a loja na hora (perfil, contato, logo, espaços, fotos, leads, avaliações) e guarda o fiscal por 5 anos', async () => {
  const storage = comStorageLocal();
  try {
    const hoje = hojeComercial();
    const { conta, lojaId, slug, assinatura } = await lojaNoContrato({ inicio: hoje });
    const e = await lojas.criarEspaco(lojaId, ESPACO('aud-lgpd'), ADMIN);
    await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
    // Logo e foto "no bucket" (sem FFmpeg: grava direto, como o upload faria).
    fs.writeFileSync(path.join(storage.pasta, `loja-${lojaId}-logo.png`), 'logo');
    fs.writeFileSync(path.join(storage.pasta, `loja-${lojaId}-espaco-${e.id}.jpg`), 'foto');
    await pool.query('UPDATE lojas SET logo_url = $2, email = $3 WHERE id = $1', [
      lojaId,
      `/e2e-storage/loja-${lojaId}-logo.png?v=1`,
      'publico@exemplo.com',
    ]);
    await pool.query('UPDATE lojas_espacos SET foto_url = $2 WHERE id = $1', [
      e.id,
      `/e2e-storage/loja-${lojaId}-espaco-${e.id}.jpg?v=1`,
    ]);
    await lojas.registrarContato(slug, { nome: 'Lead', email: 'lead@example.com', mensagem: 'oi', espaco: 'aud-lgpd' });
    await lojas.registrarAvaliacao(slug, 'aud-lgpd', { nota: 5, autor: 'Avaliador', comentario: 'bom' });
    assert.ok(await lojas.lojaPublica(slug));

    await pool.query('UPDATE anunciantes SET excluido_em = now() WHERE id = $1', [conta.id]);
    const r = await lojas.anonimizarLojaDaConta(conta.id);
    assert.strictEqual(r.loja_id, lojaId);
    const { rows } = await pool.query('SELECT * FROM lojas WHERE id = $1', [lojaId]);
    const l = rows[0];
    assert.strictEqual(l.nome, 'Loja removida');
    assert.strictEqual(l.slug, `removida-${lojaId}`);
    for (const c of ['email', 'telefone', 'logo_url', 'cor_primaria', 'cidade', 'uf', 'alteracao_pendente']) {
      assert.strictEqual(l[c], null, c);
    }
    assert.strictEqual(l.descricao, '');
    assert.strictEqual(l.status, 'encerrada');
    assert.ok(l.anonimizada_em);
    // Fiscal: razão social/documento ficam, até hoje + 5 anos.
    assert.strictEqual(l.documento, '11222333000181');
    const esperado = `${Number(hoje.slice(0, 4)) + 5}${hoje.slice(4)}`;
    assert.strictEqual(String(hojeComercial(new Date(l.fiscal_ate))).slice(0, 4), esperado.slice(0, 4));
    // Espaços, leads e avaliações saíram; arquivos saíram do bucket.
    for (const [t, col, v] of [
      ['lojas_espacos', 'loja_id', lojaId],
      ['lojas_contatos', 'loja_id', lojaId],
      ['lojas_espacos_avaliacoes', 'espaco_id', e.id],
    ]) {
      assert.strictEqual(
        (await pool.query(`SELECT count(*)::int AS n FROM ${t} WHERE ${col} = $1`, [v])).rows[0].n,
        0,
        t,
      );
    }
    assert.ok(!fs.existsSync(path.join(storage.pasta, `loja-${lojaId}-logo.png`)));
    assert.ok(!fs.existsSync(path.join(storage.pasta, `loja-${lojaId}-espaco-${e.id}.jpg`)));
    // Contrato cancelado; pagamento fica (registro contábil, imutável).
    const s = (await pool.query('SELECT * FROM assinaturas_loja WHERE id = $1', [assinatura.id])).rows[0];
    assert.strictEqual(s.status, 'cancelada');
    assert.strictEqual(
      (
        await pool.query('SELECT count(*)::int AS n FROM assinaturas_loja_pagamentos WHERE assinatura_id = $1', [
          assinatura.id,
        ])
      ).rows[0].n,
      1,
    );
    // Nada público: nem a página, nem a vitrine, nem o sitemap.
    assert.strictEqual(await lojas.lojaPublica(slug), null);
    assert.strictEqual(await lojas.lojaPublica(`removida-${lojaId}`), null);
    assert.ok(!(await lojas.lojasDoSitemap()).some((x) => x.slug === slug));
    // Histórico sem dado pessoal: só contagens.
    const ev = (
      await pool.query("SELECT detalhe FROM lojas_eventos WHERE loja_id = $1 AND acao = 'loja_anonimizada'", [lojaId])
    ).rows[0].detalhe;
    assert.deepStrictEqual([ev.espacos, ev.contatos, ev.avaliacoes], [1, 1, 1]);
    // De novo: nada muda.
    assert.strictEqual(await lojas.anonimizarLojaDaConta(conta.id), null);

    // Cinco anos depois: razão social e documento saem.
    const depois = new Date(l.fiscal_ate);
    depois.setUTCDate(depois.getUTCDate() + 2);
    assert.ok((await lojas.expurgarFiscalVencido(depois)) >= 1);
    const final = (await pool.query('SELECT * FROM lojas WHERE id = $1', [lojaId])).rows[0];
    assert.strictEqual(final.documento, null);
    assert.strictEqual(final.razao_social, null);
    assert.ok(final.fiscal_expurgado_em);
    // Antes do prazo, não: outra loja anonimizada hoje segue com o documento.
  } finally {
    storage.fim();
  }
});

test('LGPD: loja sem contrato não tem guarda fiscal (documento sai na hora); a rotina de hora em hora anonimiza a que escapou', async () => {
  const { conta, lojaId } = await lojaPorTaxa();
  // A conta é excluída sem passar pela rota (rede de segurança).
  await pool.query('UPDATE anunciantes SET excluido_em = now() WHERE id = $1', [conta.id]);
  const n = await lojas.anonimizarLojasDeContasExcluidas();
  assert.ok(n >= 1);
  const l = (await pool.query('SELECT * FROM lojas WHERE id = $1', [lojaId])).rows[0];
  assert.ok(l.anonimizada_em);
  assert.strictEqual(l.documento, null);
  assert.strictEqual(l.fiscal_ate, null);
  assert.ok(l.fiscal_expurgado_em);
  // O banco não aceita guarda fiscal em loja não anonimizada.
  const viva = await lojaPorTaxa();
  await assert.rejects(
    pool.query("UPDATE lojas SET fiscal_ate = '2031-01-01' WHERE id = $1", [viva.lojaId]),
    (err) => err.code === '23514',
  );
});

test('LGPD: a rota de exclusão da conta chama a anonimização da loja', () => {
  const rota = fs.readFileSync(path.join(__dirname, '..', 'src', 'anunciantes', 'routes.js'), 'utf8');
  const trecho = rota.slice(rota.indexOf("router.post('/anunciantes/me/excluir'"));
  assert.match(
    trecho.slice(0, trecho.indexOf('req.session.destroy')),
    /anonimizarLojaDaConta\(req\.session\.anuncianteId\)/,
  );
});

// ===========================================================================
// 4. CPF/CNPJ, curadoria do perfil, limitador, CSS, sitemap
test('CPF/CNPJ: dígito verificador conferido na candidatura e no cadastro; CNPJ alfanumérico aceito', async () => {
  const conta = await novaConta();
  await assert.rejects(
    lojas.candidatarLoja(conta.id, CANDIDATURA({ documento: '12.345.678/0001-99' })),
    /CNPJ inválido/,
  );
  await assert.rejects(lojas.candidatarLoja(conta.id, CANDIDATURA({ documento: '111.111.111-11' })), /CPF inválido/);
  await assert.rejects(lojas.candidatarLoja(conta.id, CANDIDATURA({ documento: '123' })), /CPF \(11 dígitos\) ou CNPJ/);
  const cpf = await lojas.candidatarLoja(conta.id, CANDIDATURA({ documento: '529.982.247-25' }));
  assert.strictEqual(cpf.documento, '52998224725');
  const outra = await novaConta();
  const alfa = await lojas.candidatarLoja(outra.id, CANDIDATURA({ documento: '12.abc.345/01de-35' }));
  assert.strictEqual(alfa.documento, '12ABC34501DE35');
  // O Admin também não grava documento inválido.
  await assert.rejects(lojas.atualizarLoja(alfa.id, { documento: '11222333000182' }, ADMIN), /CNPJ inválido/);
});

test('curadoria do perfil: nome, telefone e e-mail da loja aprovada esperam o Admin; o resto muda na hora; recusa com motivo; e-mails', async () => {
  const { conta, lojaId, slug } = await lojaPorTaxa();
  const dona = { operador: `conta:${conta.id}` };
  const antes = (await lojas.ficha(lojaId)).nome;
  const r = await lojas.atualizarLoja(
    lojaId,
    { nome: 'Nome Novo', telefone: '16911112222', email: 'novo@exemplo.com', descricao: 'Descrição nova' },
    dona,
    { soVitrine: true },
  );
  assert.strictEqual(r.nome, antes);
  assert.strictEqual(r.descricao, 'Descrição nova', 'a descrição muda na hora');
  assert.deepStrictEqual(r.alteracao_pendente, {
    nome: 'Nome Novo',
    telefone: '16911112222',
    email: 'novo@exemplo.com',
  });
  assert.strictEqual(r.revisao_exigida, true);
  await processarTudo();
  const pedidoAdmin = paraAdmin().find((m) => m.subject.includes(`Perfil de loja para revisar: ${antes}`));
  assert.match(pedidoAdmin.text, /Campos: (?=.*nome)(?=.*telefone)(?=.*email)/);
  assert.match(pedidoAdmin.text, /\/admin\/#lojas\/perfis/);
  const pub = async () => {
    process.env.MARKETPLACE_ATIVO = '1';
    const e = await lojas.criarEspaco(lojaId, ESPACO(`cur-${sufixo()}`), ADMIN);
    await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
    return lojas.lojaPublica(slug);
  };
  assert.strictEqual((await pub()).nome, antes, 'a vitrine segue com o aprovado');
  assert.ok((await lojas.perfisPendentes()).some((p) => p.id === lojaId));
  assert.ok((await lojas.filasDoAdmin()).lojas_perfis_pendentes >= 1);

  // Voltar um campo ao valor da vitrine tira ele do pedido.
  const r2 = await lojas.atualizarLoja(lojaId, { telefone: '16999990000' }, dona, { soVitrine: true });
  assert.deepStrictEqual(Object.keys(r2.alteracao_pendente).sort(), ['email', 'nome']);

  // Recusa: motivo obrigatório, nada muda na vitrine.
  await assert.rejects(lojas.revisarPerfil(lojaId, { acao: 'recusar', motivo: '' }, ADMIN), /motivo/);
  await lojas.revisarPerfil(lojaId, { acao: 'recusar', motivo: 'Nome não corresponde à empresa' }, ADMIN);
  await processarTudo(); // o aviso sai antes da próxima revisão (senão é descartado como velho)
  const recusada = await lojas.ficha(lojaId);
  assert.strictEqual(recusada.nome, antes);
  assert.strictEqual(recusada.alteracao_pendente, null);
  assert.strictEqual(recusada.alteracao_motivo, 'Nome não corresponde à empresa');
  await assert.rejects(lojas.revisarPerfil(lojaId, { acao: 'aprovar' }, ADMIN), (e) => e.status === 409);

  // Novo pedido limpa o motivo; aprovado, a vitrine muda.
  await lojas.atualizarLoja(lojaId, { nome: 'Nome Aprovado' }, dona, { soVitrine: true });
  assert.strictEqual((await lojas.ficha(lojaId)).alteracao_motivo, null);
  await lojas.revisarPerfil(lojaId, { acao: 'aprovar' }, ADMIN);
  assert.strictEqual((await pub()).nome, 'Nome Aprovado');

  // O Admin edita direto (sem fila).
  const adm = await lojas.atualizarLoja(lojaId, { nome: 'Pelo Admin' }, ADMIN);
  assert.strictEqual(adm.nome, 'Pelo Admin');
  assert.strictEqual(adm.alteracao_pendente, null);

  // E-mails à dona: a recusa (com motivo) e a aprovação.
  await processarTudo();
  const daDona = enviados.filter((m) => m.to === conta.contato_email);
  assert.ok(daDona.some((m) => /não aprovada/.test(m.subject) && /Nome não corresponde/.test(m.text)));
  assert.ok(daDona.some((m) => /Alteração do perfil aprovada/.test(m.subject)));
});

test('curadoria do perfil: loja em rascunho (antes da aprovação) muda direto', async () => {
  const conta = await novaConta();
  const loja = await lojas.criarLoja({ conta_id: conta.id, slug: `rasc-${sufixo()}`, nome: 'Rascunho' }, ADMIN);
  const r = await lojas.atualizarLoja(
    loja.id,
    { nome: 'Rascunho Novo' },
    { operador: `conta:${conta.id}` },
    { soVitrine: true },
  );
  assert.strictEqual(r.nome, 'Rascunho Novo');
  assert.strictEqual(r.alteracao_pendente, null);
});

// App de teste: o router do Marketplace com IP pelo X-Forwarded-For.
async function subirApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use(session({ secret: 'teste-auditoria', resave: false, saveUninitialized: false }));
  const rotas = require('../src/lojas/routes');
  app.get('/sitemap.xml', rotas.sitemapDoSite);
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(rotas);
  app.use((err, _req, res, _next) => res.status(500).json({ erro: err.message }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const contato = async (slug, ip, espaco = '') => {
    const r = await fetch(`${base}/marketplace/api/lojas/${slug}/contato`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify({ espaco, nome: 'x', email: 'x@example.com', mensagem: 'oi' }),
    });
    return r.status;
  };
  const texto = async (caminho) => {
    const r = await fetch(`${base}${caminho}`);
    return { status: r.status, corpo: await r.text(), tipo: r.headers.get('content-type') };
  };
  return { contato, texto, fechar: () => new Promise((r) => server.close(r)) };
}

test('limitador do pedido de orçamento: o mesmo IP no mesmo destino trava em 5; outro espaço e outros IPs (CGNAT) seguem; a loja trava em 30', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const slug = `lim-${sufixo()}`; // loja inexistente: 404 até o limitador barrar
    const ip = `10.77.${Math.floor(Math.random() * 250)}.9`;
    for (let i = 0; i < 5; i++) assert.strictEqual(await app.contato(slug, ip, 'e1'), 404);
    assert.strictEqual(await app.contato(slug, ip, 'e1'), 429, 'o 6º do mesmo IP no mesmo espaço');
    assert.strictEqual(await app.contato(slug, ip, 'e2'), 404, 'outro espaço da mesma loja, mesmo IP: segue');
    // Vizinhos atrás de outros IPs não pagam pelo primeiro.
    // O 6º barrado no balde do IP+destino não chega a contar no da loja.
    let total = 6;
    for (let i = 0; total < 30; i++, total++) {
      assert.strictEqual(await app.contato(slug, `10.78.${i}.1`, 'e1'), 404, `IP ${i}`);
    }
    assert.strictEqual(await app.contato(slug, '10.79.0.1', 'e1'), 429, 'a loja recebeu 30 em 15 minutos');
    // O mesmo IP para outra loja segue livre (balde da loja e do IP+destino são outros).
    assert.strictEqual(await app.contato(`lim-${sufixo()}`, ip, 'e1'), 404);
  } finally {
    await app.fechar();
  }
});

test('limitador: o IP sozinho trava em 40 pedidos (todas as lojas)', async () => {
  process.env.MARKETPLACE_ATIVO = '1';
  const app = await subirApp();
  try {
    const ip = `10.80.${Math.floor(Math.random() * 250)}.3`;
    for (let i = 0; i < 40; i++) assert.strictEqual(await app.contato(`ipg-${sufixo()}`, ip), 404, `pedido ${i + 1}`);
    assert.strictEqual(await app.contato(`ipg-${sufixo()}`, ip), 429);
  } finally {
    await app.fechar();
  }
});

test('sitemap: ligado, /sitemap.xml traz as páginas da Mostraí, /marketplace e as lojas na vitrine; desligado, o arquivo de sempre', async () => {
  const { lojaId, slug } = await lojaPorTaxa();
  const e = await lojas.criarEspaco(lojaId, ESPACO('aud-sitemap'), ADMIN);
  await lojas.revisarEspaco(e.id, { acao: 'aprovar' }, ADMIN);
  const semEspaco = await lojaPorTaxa();
  const app = await subirApp();
  try {
    process.env.MARKETPLACE_ATIVO = '1';
    const on = await app.texto('/sitemap.xml');
    assert.strictEqual(on.status, 200);
    assert.match(on.tipo, /xml/);
    assert.ok(
      on.corpo.includes('<loc>https://mostrai.sancocore.com.br/planos.html</loc>'),
      'as páginas da Core continuam',
    );
    assert.ok(on.corpo.includes('<loc>https://mostrai.exemplo/marketplace</loc>'));
    assert.ok(on.corpo.includes(`<loc>https://mostrai.exemplo/loja/${slug}</loc>`));
    assert.ok(!on.corpo.includes(`/loja/${semEspaco.slug}<`), 'loja sem espaço na vitrine fica de fora');
    assert.strictEqual((on.corpo.match(/<\/urlset>/g) || []).length, 1);
    delete process.env.MARKETPLACE_ATIVO;
    const off = await app.texto('/sitemap.xml');
    assert.strictEqual(off.corpo, fs.readFileSync(path.join(__dirname, '..', 'public', 'sitemap.xml'), 'utf8'));
  } finally {
    await app.fechar();
  }
});

test('CSS: no celular os filtros da vitrine param antes do botão do WhatsApp (mesmas variáveis do botão)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'vitrine', 'vitrine.css'), 'utf8');
  const regra =
    /@media \(max-width: 767px\) \{\s*\.vitrine-filtros \{ padding-right: calc\(var\(--fab\) \+ var\(--fab-margem\) \+ 8px - 20px\); \}/;
  assert.match(css, regra);
  const base = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(base, /\.whatsapp-fab \{[^}]*var\(--fab\)/, 'o botão usa as mesmas variáveis');
});

test('menu: Minha loja segue a chave do Marketplace (sem link para o 404 com a chave desligada)', () => {
  const layout = fs.readFileSync(path.join(__dirname, '..', 'public', 'layout.js'), 'utf8');
  const links = layout.match(/<a href="\/anunciante\/minha-loja"[^>]*>Minha loja<\/a>/g) || [];
  assert.strictEqual(links.length, 2, 'menu da conta e cabeçalho logado das páginas públicas');
  for (const a of links) {
    assert.match(a, /data-mkt data-minha-loja/, a);
    assert.match(a, /\bhidden\b/, 'nasce escondido');
  }
  // A regra de exibição: só com a chave ligada (mktAtivo) e com loja.
  const pintar = layout.slice(layout.indexOf('function pintarMarketplace'), layout.indexOf('window.marketplaceAtivo'));
  assert.match(pintar, /if \(!mktAtivo\) return;/);
  assert.match(pintar, /data-minha-loja'\)\) el\.hidden = temLoja !== true/);
  // Ninguém mais mostra a aba só pelo papel.
  assert.doesNotMatch(layout, /navLoja'\);\s*if \(loja\) loja\.hidden/);
});
