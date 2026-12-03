const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Marketplace — posicionamento multi-formato (pedido do dono de 03/12/2026):
// a vitrine é um catálogo aberto a QUALQUER formato de mídia, físico ou
// digital (outdoor de lona, placa de beira de pista e de rodovia, frontlight,
// empena, totem, painel de LED, tela, mídia indoor) — nunca só "painel de
// LED". Estes testes travam o texto das telas públicas e internas e do
// Termos §7.1: quem mexer num texto e tirar os formatos físicos vê falhar.

const RAIZ = path.join(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
const semTags = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Os formatos físicos que precisam aparecer junto com os digitais.
const FISICOS = [/outdoor/i, /placa/i, /frontlight/i, /empena/i];
const DIGITAIS = [/painel de LED|painéis de LED/i, /tela/i];

function citaTodos(texto, padroes, onde) {
  for (const p of padroes) assert.match(texto, p, `${onde}: falta ${p}`);
}

test('Home: a seção do Marketplace cita formatos físicos e digitais, e o card de quem tem espaço não é só de tela', () => {
  const html = ler('public/index.html');
  const secao = html.slice(
    html.indexOf('id="marketplaceHome"'),
    html.indexOf('</section>', html.indexOf('id="marketplaceHome"')),
  );
  const texto = semTags(secao);
  citaTodos(texto, [...FISICOS, ...DIGITAIS], 'Home');
  assert.match(texto, /beira de pista|rodovia/i);
  assert.ok(texto.includes('Para quem tem espaço de mídia'));
  assert.doesNotMatch(texto, /Para quem tem tela ou ponto/);
  // A chamada curta do topo também.
  assert.match(html, /Tem outdoor, placa, painel ou tela\?/);
});

test('/marketplace: cabeçalho, descrição e og:description abertos a qualquer formato', () => {
  const html = ler('src/lojas/paginas/marketplace.html');
  const lead = html.match(/<p class="lead[^"]*">([\s\S]*?)<\/p>/)[1];
  citaTodos(lead, [...FISICOS, ...DIGITAIS], '/marketplace (lead)');
  assert.match(lead, /físico ou digital/);
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  citaTodos(desc, [/outdoor/i, /placa/i, /LED/], '/marketplace (description)');
  const og = html.match(/<meta property="og:description" content="([^"]+)"/)[1];
  citaTodos(og, [/outdoor/i, /placa/i], '/marketplace (og:description)');
});

test('criar loja e painel: orientam o cadastro de outdoor físico/estático além de tela digital', () => {
  const criar = semTags(ler('src/lojas/paginas/criar-loja.html'));
  citaTodos(criar, [...FISICOS, ...DIGITAIS], '/anunciante/criar-loja');
  for (const campo of [/medidas/i, /localização/i, /fotos/i, /período de exibição/i, /WhatsApp/i, /preço médio/i]) {
    assert.match(criar, campo, `/anunciante/criar-loja: falta ${campo}`);
  }

  const painel = ler('src/lojas/paginas/minha-loja.html');
  const dialogo = semTags(
    painel.slice(painel.indexOf('id="dlgEspaco"'), painel.indexOf('</dialog>', painel.indexOf('id="dlgEspaco"'))),
  );
  assert.match(dialogo, /tela digital ou outdoor físico\/estático/);
  assert.match(dialogo, /período da veiculação/);
  // O exemplo do nome deixou de ser um painel de LED.
  assert.match(painel, /placeholder="Ex\.: Outdoor da Rodovia/);
  // As sugestões de subcategoria cobrem OOH estático, não só DOOH e LED.
  for (const sub of ['Mídia exterior (OOH)', 'Placas de beira de pista e rodovia', 'Frontlight e backlight']) {
    assert.ok(painel.includes(`<option value="${sub}">`), `subcategoria: falta ${sub}`);
  }
  const vazio = ler('public/vitrine/minha-loja.page.js');
  assert.match(vazio, /Cadastre o primeiro: outdoor, placa de rodovia, frontlight/);
});

test('os nomes dos tipos mostram que "outdoor" cobre placa e frontlight (vitrine e Admin iguais)', () => {
  for (const arquivo of ['public/vitrine/vitrine-comum.js', 'public/admin/lojas.js']) {
    const js = ler(arquivo);
    assert.ok(js.includes("outdoor: 'Outdoor, placa ou frontlight'"), arquivo);
    assert.ok(js.includes("tela_indoor: 'Tela ou mídia indoor'"), arquivo);
    assert.ok(js.includes("outro: 'Outro formato'"), arquivo);
  }
  // Os valores gravados no banco não mudam (migration 123): só o rótulo.
  const { TIPOS_ESPACO } = require('../src/lojas/repository');
  assert.deepStrictEqual(TIPOS_ESPACO, ['tela_indoor', 'painel_led', 'totem', 'outdoor', 'empena', 'outro']);
});

test('Termos §7.1: espaços de publicidade de qualquer formato, físicos ou digitais', () => {
  const termos = semTags(ler('public/termos-de-uso.html'));
  const item = termos.slice(termos.indexOf('O que é.'), termos.indexOf('O que é.') + 700);
  assert.match(item, /qualquer formato, físicos ou digitais/);
  citaTodos(item, [...FISICOS, ...DIGITAIS], 'Termos §7.1');
});

test('README do Marketplace: a regra de comunicação e as decisões do item 10 como definitivas', () => {
  const readme = ler('docs/marketplace/README.md');
  assert.match(readme, /qualquer formato de mídia, físico ou digital/);
  assert.match(readme, /\*\*Regras definitivas\*\*/);
  assert.doesNotMatch(readme, /10\. Consolidação \(03\/12\/2026\), a confirmar/);
});
