const pool = require('../db/pool');
const { hojeComercial, somarDias, diaTexto } = require('../lib/vigencia');
const avisos = require('./emails');

// Marketplace de Lojas — Etapa 3 (migration 123). Lojas, planos e assinaturas
// da loja (receita própria da Mostraí), catálogo da vitrine e contato.
//
// Nada daqui lê ou escreve `planos`, `assinaturas`, `pontos`, `dispositivos`
// ou qualquer tabela da playlist: a rede própria (Mostraí Core) não enxerga
// loja nenhuma, e a loja não enxerga a rede própria. A única linha da Core
// que muda é `anunciantes.papeis`, que ganha o rótulo 'loja' (nenhuma regra
// da Core decide nada por ele).
//
// Sem venda ao comprador: a vitrine capta contato. Pedido, cobrança e split
// de terceiro ficam para a V2 do San Checkout.

class ErroLoja extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

// `db`: quem já está dentro de uma transação (a aprovação da candidatura
// junta ativar, papel e contrato) passa o cliente dela, e o passo roda nela.
async function emTransacao(fn, db = null) {
  if (db) return fn(db);
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const r = await fn(cliente);
    await cliente.query('COMMIT');
    return r;
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}

// ------------------------------------------------------------------ validação
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SLUG_ESPACO = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS_ESPACO = ['tela_indoor', 'painel_led', 'totem', 'outdoor', 'empena', 'outro'];
// O selo da vitrine (migration 125), independente da publicação (`status`).
const DISPONIBILIDADES = ['disponivel', 'parcialmente_lotado', 'temporariamente_indisponivel', 'indisponivel'];
const PERIODOS = ['dia', 'semana', 'mes'];
// Modalidade comercial da loja (migration 126). `taxa`: sem mensalidade, com
// percentual da Mostraí por venda (San Checkout V2); `mensal`/`anual`: contrato.
const MODALIDADES_LOJA = ['taxa', 'mensal', 'anual'];

function texto(valor, campo, { min = 0, max = 200, obrigatorio = false } = {}) {
  if (valor === undefined || valor === null || String(valor).trim() === '') {
    if (obrigatorio) throw new ErroLoja(`${campo} é obrigatório`);
    return null;
  }
  const t = String(valor).trim();
  if (t.length < min || t.length > max) throw new ErroLoja(`${campo}: entre ${min} e ${max} caracteres`);
  return t;
}

const soDigitos = (v) => (v === undefined || v === null ? null : String(v).replace(/\D/g, '') || null);

// CPF ou CNPJ com o dígito verificador conferido (src/br/documento.js — o
// mesmo validador do cadastro da conta; aceita o CNPJ alfanumérico de
// julho/2026). Antes só o tamanho era conferido e qualquer sequência passava.
function documento(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const { limpar, validarCpfOuCnpj } = require('../br/documento');
  const erro = validarCpfOuCnpj(v);
  if (erro) throw new ErroLoja(erro);
  return limpar(v);
}

function telefone(v) {
  const d = soDigitos(v);
  if (d && (d.length < 10 || d.length > 11)) throw new ErroLoja('telefone: DDD + número');
  return d;
}

function email(v, { obrigatorio = false } = {}) {
  const e = texto(v, 'e-mail', { min: 3, max: 200, obrigatorio });
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ErroLoja('e-mail inválido');
  return e ? e.toLowerCase() : null;
}

function uf(v, { obrigatorio = false } = {}) {
  const u = texto(v, 'UF', { min: 2, max: 2, obrigatorio });
  if (u && !/^[A-Za-z]{2}$/.test(u)) throw new ErroLoja('UF inválida');
  return u ? u.toUpperCase() : null;
}

function inteiro(v, campo, { min, max, padrao = null } = {}) {
  if (v === undefined || v === null || v === '') return padrao;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new ErroLoja(`${campo}: inteiro entre ${min} e ${max}`);
  return n;
}

// `casas`: dinheiro e percentual têm 2; coordenadas, 6 — a coluna é
// numeric(9,6), e arredondar a 2 casas deslocava o ponto no mapa em até ~1 km
// (varredura de 30/11/2026).
function decimal(v, campo, { min = 0, max = 1e8, padrao = null, casas = 2 } = {}) {
  if (v === undefined || v === null || v === '') return padrao;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new ErroLoja(`${campo}: número entre ${min} e ${max}`);
  const f = 10 ** casas;
  return Math.round(n * f) / f;
}

function dia(v, campo) {
  if (!DIA.test(String(v ?? '')) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new ErroLoja(`${campo}: data no formato AAAA-MM-DD`);
  }
  return String(v);
}

function slug(v, padrao = SLUG, campo = 'endereço') {
  const s = String(v ?? '')
    .trim()
    .toLowerCase();
  if (!padrao.test(s)) throw new ErroLoja(`${campo}: só letras minúsculas, números e hífen`);
  return s;
}

const unicoViolado = (err) => err?.code === '23505';

// ------------------------------------------------------------------ vigência
// Último dia do contrato: início + N meses − 1 dia (o último dia é inclusivo,
// no relógio de Matão — a régua de src/lib/vigencia.js).
function fimDoContrato(inicio, meses) {
  const d = new Date(`${inicio}T00:00:00Z`);
  const diaDoMes = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + Number(meses));
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(diaDoMes, ultimo));
  return somarDias(d.toISOString().slice(0, 10), -1);
}

// Onde a loja está agora. É a MESMA regra de `visivelSql` (abaixo), em JS,
// para o Admin e a dona verem o porquê.
//   na_vitrine · rascunho · aguardando_pagamento · suspensa · encerrada ·
//   conta_indisponivel · sem_assinatura · aguardando_inicio · vencida ·
//   inadimplente · teste_encerrado
// Modalidade por taxa (migration 126) não tem contrato: ativa e com a conta
// de pé, está na vitrine.
function situacao(loja, assinatura, conta, agora = new Date()) {
  const hoje = hojeComercial(agora);
  if (loja.status !== 'ativa') return loja.status;
  if (!conta || conta.suspenso || conta.excluido_em) return 'conta_indisponivel';
  if (loja.modalidade === 'taxa') return 'na_vitrine';
  if (assinatura?.status !== 'ativa') return 'sem_assinatura';
  if (diaTexto(assinatura.inicio) > hoje) return 'aguardando_inicio';
  // Teste grátis (migration 129): sem nenhum pagamento ainda, a loja fica na
  // vitrine até o último dia do teste — e sai sozinha depois dele.
  // Assinatura no cartão ainda sem pagamento e sem teste (a renovação depois
  // de um contrato que acabou): só entra com o primeiro ciclo pago.
  if (!assinatura.pago_ate && (assinatura.teste_ate || assinatura.checkout_id)) {
    if (!assinatura.teste_ate) return 'aguardando_pagamento';
    return diaTexto(assinatura.teste_ate) >= hoje ? 'na_vitrine' : 'teste_encerrado';
  }
  if (diaTexto(assinatura.fim) < hoje) {
    // No cartão, o fim anda com cada ciclo pago: passou dele sem renovação
    // cancelada = o ciclo seguinte não entrou.
    return assinatura.checkout_assinatura && !assinatura.renovacao_cancelada_em ? 'inadimplente' : 'vencida';
  }
  const pagoAte = assinatura.pago_ate ? diaTexto(assinatura.pago_ate) : somarDias(assinatura.inicio, -1);
  if (somarDias(pagoAte, assinatura.dias_tolerancia) < hoje) return 'inadimplente';
  return 'na_vitrine';
}

// A loja aparece na vitrine: ativa (o que, no contrato, só acontece depois do
// primeiro pagamento — o gate de `aguardando_pagamento`), conta de pé e, no
// contrato, assinatura ativa, vigente hoje e em dia (último dia pago +
// tolerância). Na modalidade por taxa não há contrato. No teste grátis
// (migration 129, ainda sem pagamento), vale até `teste_ate`. `p` é o
// parâmetro com o dia de hoje em Matão ('AAAA-MM-DD').
const visivelSql = (l, p) => `(${l}.status = 'ativa'
  AND EXISTS (SELECT 1 FROM anunciantes ca WHERE ca.id = ${l}.conta_id AND NOT ca.suspenso AND ca.excluido_em IS NULL)
  AND (${l}.modalidade = 'taxa' OR EXISTS (SELECT 1 FROM assinaturas_loja sa
               WHERE sa.loja_id = ${l}.id AND sa.status = 'ativa'
                 AND sa.inicio <= ${p}::date AND sa.fim >= ${p}::date
                 AND CASE WHEN sa.pago_ate IS NULL AND (sa.teste_ate IS NOT NULL OR sa.checkout_id IS NOT NULL)
                          THEN COALESCE(sa.teste_ate >= ${p}::date, false)
                          ELSE COALESCE(sa.pago_ate, sa.inicio - 1) + sa.dias_tolerancia >= ${p}::date END)))`;

async function registrarEvento(db, lojaId, acao, detalhe, autor) {
  await db.query(
    'INSERT INTO lojas_eventos (loja_id, acao, detalhe, autor, autor_access) VALUES ($1, $2, $3, $4, $5)',
    [lojaId, acao, detalhe || {}, String(autor?.operador || 'admin').slice(0, 200), autor?.operadorAccess || null],
  );
}

// ------------------------------------------------------------------ planos
const MODALIDADES = ['mensal', 'anual'];

function lerPlano(d, parcial = false) {
  const p = {};
  if (!parcial || d.nome !== undefined) p.nome = texto(d.nome, 'nome', { min: 2, max: 60, obrigatorio: true });
  if (!parcial || d.modalidade !== undefined) {
    if (!MODALIDADES.includes(d.modalidade)) throw new ErroLoja('modalidade: mensal ou anual');
    p.modalidade = d.modalidade;
  }
  if (!parcial || d.prazo_meses !== undefined) {
    p.prazo_meses = inteiro(d.prazo_meses, 'prazo em meses', { min: 1, max: 60 });
    if (p.prazo_meses === null) throw new ErroLoja('prazo em meses é obrigatório');
  }
  if (!parcial || d.valor_mensal !== undefined) {
    p.valor_mensal = decimal(d.valor_mensal, 'valor mensal', { min: 0, max: 1e6 });
    if (p.valor_mensal === null) throw new ErroLoja('valor mensal é obrigatório');
  }
  if (!parcial || d.taxa_percentual !== undefined) {
    p.taxa_percentual = decimal(d.taxa_percentual, 'taxa sobre vendas', { min: 0, max: 30, padrao: 0 });
  }
  if (!parcial || d.dias_tolerancia !== undefined) {
    p.dias_tolerancia = inteiro(d.dias_tolerancia, 'dias de tolerância', { min: 0, max: 30, padrao: 5 });
  }
  // Etapa 1 de refinamento (migration 128): limite de espaços ativos (vazio =
  // ilimitado) e nível de destaque na vitrine (1 Start, 2 Essencial, 3 Pro).
  if (!parcial || d.limite_espacos !== undefined) {
    p.limite_espacos = inteiro(d.limite_espacos, 'limite de espaços', { min: 1, max: 10000 });
  }
  if (!parcial || d.nivel_destaque !== undefined) {
    p.nivel_destaque = inteiro(d.nivel_destaque, 'nível de destaque', { min: 1, max: 3, padrao: 1 });
  }
  // Consolidação (migration 129): dias grátis depois da aprovação, sem
  // cartão. 0 = sem teste (aprovação → aguardando o primeiro pagamento).
  if (!parcial || d.dias_teste !== undefined) {
    p.dias_teste = inteiro(d.dias_teste, 'dias de teste', { min: 0, max: 30, padrao: 0 });
  }
  if (d.ativo !== undefined) p.ativo = Boolean(d.ativo);
  return p;
}

async function criarPlano(dados) {
  const id = slug(dados.id, /^[a-z0-9][a-z0-9-]{1,39}$/, 'id do plano');
  const p = lerPlano(dados);
  if (p.modalidade === 'anual' && p.prazo_meses < 12) throw new ErroLoja('plano anual: 12 meses ou mais');
  try {
    const { rows } = await pool.query(
      `INSERT INTO planos_loja (id, nome, modalidade, prazo_meses, valor_mensal, taxa_percentual, dias_tolerancia, ativo,
                               limite_espacos, nivel_destaque, dias_teste)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, true), $9, $10, $11) RETURNING *`,
      [
        id,
        p.nome,
        p.modalidade,
        p.prazo_meses,
        p.valor_mensal,
        p.taxa_percentual,
        p.dias_tolerancia,
        p.ativo ?? null,
        p.limite_espacos,
        p.nivel_destaque,
        p.dias_teste,
      ],
    );
    return rows[0];
  } catch (err) {
    if (unicoViolado(err)) throw new ErroLoja('já existe um plano de loja com esse id', 409);
    throw err;
  }
}

// Mudar o plano não muda contrato assinado (a assinatura copiou os valores).
async function atualizarPlano(id, dados) {
  const p = lerPlano(dados, true);
  const campos = Object.keys(p);
  if (!campos.length) throw new ErroLoja('nada para alterar');
  const sets = campos.map((c, i) => `${c} = $${i + 2}`);
  const { rows } = await pool
    .query(`UPDATE planos_loja SET ${sets.join(', ')}, atualizado_em = now() WHERE id = $1 RETURNING *`, [
      id,
      ...campos.map((c) => p[c]),
    ])
    .catch((err) => {
      if (err.code === '23514') throw new ErroLoja('plano anual: 12 meses ou mais');
      throw err;
    });
  if (!rows[0]) throw new ErroLoja('plano de loja não encontrado', 404);
  return rows[0];
}

async function listarPlanos() {
  const { rows } = await pool.query(
    'SELECT * FROM planos_loja ORDER BY ativo DESC, modalidade, prazo_meses, nivel_destaque, valor_mensal, id',
  );
  return rows;
}

// Os planos que a vitrine mostra (Home, candidatura e painel): só os mensais
// ativos — o modelo comercial único da consolidação (03/12/2026): assinatura
// mensal no cartão. "Por taxa" e "Anual+" não entram em contratação nova.
// Sem nada interno (taxa, tolerância, datas).
async function listarPlanosPublicos() {
  const { rows } = await pool.query(
    `SELECT id, nome, modalidade, prazo_meses, valor_mensal, limite_espacos, nivel_destaque, dias_teste
       FROM planos_loja WHERE ativo AND modalidade = 'mensal' ORDER BY nivel_destaque, valor_mensal, id`,
  );
  return rows.map((p) => ({ ...p, valor_mensal: Number(p.valor_mensal) }));
}

// ------------------------------------------------------------------ lojas
// Endereço público (rede social, site): só http(s); a rede social precisa
// ser do domínio dela. `@usuario` vira o endereço do Instagram/TikTok. Nunca
// `javascript:` nem outro esquema (o link vai para a página pública).
function urlPublica(v, campo, { dominios = null, perfil = null } = {}) {
  let t = texto(v, campo, { max: 300 });
  if (!t) return null;
  if (perfil && /^@[\w.]{1,60}$/.test(t)) t = perfil(t.slice(1));
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
  } catch {
    throw new ErroLoja(`${campo}: endereço inválido`);
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new ErroLoja(`${campo}: endereço http(s) inválido`);
  if (dominios) {
    const host = u.hostname.toLowerCase();
    if (!dominios.some((d) => host === d || host.endsWith(`.${d}`))) {
      throw new ErroLoja(`${campo}: use um endereço do ${dominios[0]}`);
    }
  }
  const final = u.toString();
  if (final.length > 300) throw new ErroLoja(`${campo}: endereço longo demais`);
  return final;
}

function cor(v, campo = 'cor') {
  const c = texto(v, campo, { max: 7 });
  if (c && !/^#[0-9a-fA-F]{6}$/.test(c)) throw new ErroLoja(`${campo}: #RRGGBB`);
  return c;
}

function lerLoja(d, parcial = false) {
  const l = {};
  const campo = (nome, fn) => {
    if (!parcial || d[nome] !== undefined) l[nome] = fn(d[nome]);
  };
  campo('nome', (v) => texto(v, 'nome', { min: 2, max: 80, obrigatorio: true }));
  campo('razao_social', (v) => texto(v, 'razão social', { max: 120 }));
  campo('documento', documento);
  campo('email', (v) => email(v));
  campo('telefone', telefone);
  campo('cidade', (v) => texto(v, 'cidade', { max: 80 }));
  campo('uf', (v) => uf(v));
  campo('descricao', (v) => texto(v, 'descrição', { max: 2000 }) || '');
  campo('cor_primaria', (v) => cor(v));
  // Vitrine institucional (migration 128, as abas do painel).
  campo('whatsapp', telefone);
  campo('categoria', (v) => texto(v, 'categoria', { max: 60 }));
  campo('subcategoria', (v) => texto(v, 'subcategoria', { max: 60 }));
  campo('horario_funcionamento', (v) => texto(v, 'horário de funcionamento', { max: 300 }));
  campo('horarios_especiais', (v) => texto(v, 'horários especiais', { max: 500 }));
  campo('instagram_url', (v) =>
    urlPublica(v, 'Instagram', {
      dominios: ['instagram.com'],
      perfil: (u) => `https://www.instagram.com/${u}/`,
    }),
  );
  campo('facebook_url', (v) => urlPublica(v, 'Facebook', { dominios: ['facebook.com', 'fb.com'] }));
  campo('tiktok_url', (v) =>
    urlPublica(v, 'TikTok', { dominios: ['tiktok.com'], perfil: (u) => `https://www.tiktok.com/@${u}` }),
  );
  campo('site_url', (v) => urlPublica(v, 'site'));
  campo('cor_secundaria', (v) => cor(v, 'cor secundária'));
  campo('seo_titulo', (v) => texto(v, 'título SEO', { max: 70 }));
  campo('seo_descricao', (v) => texto(v, 'descrição SEO', { max: 160 }));
  campo('endereco', (v) => texto(v, 'endereço', { max: 200 }));
  campo('latitude', (v) => decimal(v, 'latitude', { min: -90, max: 90, casas: 6 }));
  campo('longitude', (v) => decimal(v, 'longitude', { min: -180, max: 180, casas: 6 }));
  if (d.latitude !== undefined || d.longitude !== undefined) {
    if (((l.latitude ?? null) === null) !== ((l.longitude ?? null) === null)) {
      throw new ErroLoja('informe latitude e longitude juntas');
    }
  }
  // Logo, banner e galeria NÃO entram por aqui: só pelo upload (gravarImagem), que
  // confere o tipo e guarda no Storage da Mostraí — URL livre não.
  return l;
}

const COLUNAS_LOJA = [
  'nome',
  'razao_social',
  'documento',
  'email',
  'telefone',
  'cidade',
  'uf',
  'descricao',
  'cor_primaria',
  'whatsapp',
  'categoria',
  'subcategoria',
  'horario_funcionamento',
  'horarios_especiais',
  'instagram_url',
  'facebook_url',
  'tiktok_url',
  'site_url',
  'cor_secundaria',
  'seo_titulo',
  'seo_descricao',
  'endereco',
  'latitude',
  'longitude',
];

async function criarLoja(dados, autor) {
  const contaId = inteiro(dados.conta_id, 'conta', { min: 1, max: 2147483647 });
  if (!contaId) throw new ErroLoja('conta é obrigatória');
  const s = slug(dados.slug);
  const l = lerLoja(dados);
  return emTransacao(async (db) => {
    const { rows: conta } = await db.query('SELECT id, excluido_em FROM anunciantes WHERE id = $1 FOR UPDATE', [
      contaId,
    ]);
    if (!conta[0] || conta[0].excluido_em) throw new ErroLoja('conta não encontrada', 404);
    let loja;
    try {
      const { rows } = await db.query(
        `INSERT INTO lojas (conta_id, slug, ${COLUNAS_LOJA.join(', ')})
         VALUES ($1, $2, ${COLUNAS_LOJA.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING *`,
        [contaId, s, ...COLUNAS_LOJA.map((c) => l[c])],
      );
      loja = rows[0];
    } catch (err) {
      if (unicoViolado(err)) {
        throw new ErroLoja(
          String(err.constraint).includes('slug') ? 'esse endereço já é de outra loja' : 'essa conta já tem loja',
          409,
        );
      }
      throw err;
    }
    // O rótulo do papel na conta — o mesmo caminho do papel 'ponto'.
    await require('../conta/modos').adicionarPapel(contaId, 'loja', db);
    await registrarEvento(db, loja.id, 'loja_criada', { slug: s }, autor);
    return loja;
  });
}

// Curadoria do perfil público (migration 127, pedido do dono de 01/12/2026):
// numa loja já aprovada, o que identifica a loja para quem compra — nome
// fantasia, logo, telefone e e-mail públicos — muda só depois da revisão do
// Admin. O resto (descrição, cidade, cor) a dona muda direto, como antes.
// Etapa 1 de refinamento (migration 128): o WhatsApp público e o endereço da
// loja (/loja/<slug>, link já divulgado) também passam pela revisão; o banner
// sobe como a logo (gravarImagem).
const CAMPOS_PERFIL_CURADOS = ['nome', 'telefone', 'email', 'whatsapp', 'slug'];
const IMAGENS_CURADAS = ['logo_url', 'banner_url'];
const STATUS_COM_CURADORIA = ['ativa', 'suspensa'];

// Junta a alteração nova à que já estava na fila: o campo que voltou ao valor
// da vitrine sai do pedido. Devolve null quando não sobra nada.
function juntarAlteracao(loja, pedido) {
  const pendente = { ...(loja.alteracao_pendente || {}) };
  for (const [campo, valor] of Object.entries(pedido)) {
    const atual = campo === 'logo_url' ? loja.logo_url : loja[campo];
    if ((valor ?? null) === (atual ?? null)) delete pendente[campo];
    else pendente[campo] = valor ?? null;
  }
  return Object.keys(pendente).length ? pendente : null;
}

async function gravarAlteracaoPendente(db, loja, pendente, autor) {
  const { rows } = await db.query(
    `UPDATE lojas SET alteracao_pendente = $2::jsonb,
            alteracao_enviada_em = CASE WHEN $2::jsonb IS NULL THEN NULL ELSE now() END,
            alteracao_motivo = NULL, atualizado_em = now()
      WHERE id = $1 RETURNING *`,
    [loja.id, pendente === null ? null : JSON.stringify(pendente)],
  );
  if (pendente) {
    await registrarEvento(db, loja.id, 'perfil_enviado_para_revisao', { campos: Object.keys(pendente) }, autor);
  }
  return rows[0];
}

async function atualizarLoja(id, dados, autor, { soVitrine = false } = {}) {
  const l = lerLoja(dados, true);
  // Endereço da loja (aba 04): validado aqui; quem decide se vai direto ou
  // para a revisão é a regra da curadoria abaixo.
  if (dados.slug !== undefined && dados.slug !== null && dados.slug !== '') l.slug = slug(dados.slug);
  let paraRevisao = null;
  const r = await emTransacao(async (db) => {
    // A dona edita o perfil e o contato. Razão social e documento ela só
    // preenche enquanto a loja está em rascunho: depois de o Admin ativar,
    // o cadastro conferido só muda pelo Admin. O endereço (/loja/<slug>)
    // nunca muda por aqui — link já divulgado quebraria.
    const curados = {};
    let atual = null;
    if (soVitrine) {
      const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [id]);
      atual = rows[0];
      if (!atual) throw new ErroLoja('loja não encontrada', 404);
      if (atual.status !== 'rascunho') {
        delete l.razao_social;
        delete l.documento;
      }
      if (STATUS_COM_CURADORIA.includes(atual.status)) {
        for (const c of CAMPOS_PERFIL_CURADOS) {
          if (c in l) {
            curados[c] = l[c];
            delete l[c];
          }
        }
      }
    }
    const novoSlug = l.slug ?? curados.slug;
    if (novoSlug) {
      const { rows: dono } = await db.query('SELECT 1 FROM lojas WHERE slug = $1 AND id <> $2', [novoSlug, id]);
      if (dono[0]) throw new ErroLoja('esse endereço já é de outra loja', 409);
    }
    const campos = Object.keys(l);
    if (!campos.length && !Object.keys(curados).length) throw new ErroLoja('nada para alterar');
    let loja = atual;
    if (campos.length) {
      const { rows } = await db
        .query(
          `UPDATE lojas SET ${campos.map((c, i) => `${c} = $${i + 2}`).join(', ')}, atualizado_em = now()
            WHERE id = $1 RETURNING *`,
          [id, ...campos.map((c) => l[c])],
        )
        .catch((err) => {
          if (unicoViolado(err)) throw new ErroLoja('esse endereço já é de outra loja', 409);
          throw err;
        });
      if (!rows[0]) throw new ErroLoja('loja não encontrada', 404);
      loja = rows[0];
      await registrarEvento(db, id, soVitrine ? 'vitrine_editada' : 'cadastro_editado', { campos }, autor);
    }
    if (Object.keys(curados).length) {
      const pendente = juntarAlteracao(loja, curados);
      const antes = JSON.stringify(loja.alteracao_pendente ?? null);
      if (JSON.stringify(pendente) !== antes) {
        loja = await gravarAlteracaoPendente(db, loja, pendente, autor);
        if (pendente) paraRevisao = loja;
      }
    }
    return { ...loja, revisao_exigida: Boolean(loja.alteracao_pendente) };
  });
  if (paraRevisao) await avisos.avisarPerfilPendente(paraRevisao);
  return r;
}

// A fila do Admin: lojas com alteração de perfil esperando revisão, com o que
// está na vitrine e o que a dona pediu, lado a lado.
async function perfisPendentes() {
  const { rows } = await pool.query(
    `SELECT id, slug, nome, telefone, email, whatsapp, logo_url, banner_url, status, alteracao_pendente, alteracao_enviada_em
       FROM lojas WHERE alteracao_pendente IS NOT NULL AND anonimizada_em IS NULL
      ORDER BY alteracao_enviada_em, id LIMIT 300`,
  );
  return rows;
}

// Aprovar aplica a alteração (a logo nova vira a pública e a antiga sai do
// bucket); recusar descarta, com motivo (a logo enviada sai do bucket).
async function revisarPerfil(lojaId, { acao, motivo }, autor) {
  if (!['aprovar', 'recusar'].includes(acao)) throw new ErroLoja('ação: aprovar ou recusar');
  const m = acao === 'recusar' ? texto(motivo, 'motivo', { min: 3, max: 500, obrigatorio: true }) : null;
  const apagar = [];
  const loja = await emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    const atual = rows[0];
    if (!atual) throw new ErroLoja('loja não encontrada', 404);
    if (!atual.alteracao_pendente) throw new ErroLoja('a loja não tem alteração de perfil para revisar', 409);
    const pedido = atual.alteracao_pendente;
    const campos = Object.keys(pedido).filter((c) => [...CAMPOS_PERFIL_CURADOS, ...IMAGENS_CURADAS].includes(c));
    if (acao === 'aprovar') {
      if (campos.length) {
        await db
          .query(`UPDATE lojas SET ${campos.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [
            lojaId,
            ...campos.map((c) => pedido[c]),
          ])
          .catch((err) => {
            if (unicoViolado(err))
              throw new ErroLoja('o endereço pedido já é de outra loja — recuse com o motivo', 409);
            if (err.code === '23514') throw new ErroLoja('a alteração pedida não é válida');
            throw err;
          });
      }
      for (const img of IMAGENS_CURADAS) if (img in pedido && atual[img]) apagar.push(atual[img]);
    } else {
      for (const img of IMAGENS_CURADAS) if (pedido[img]) apagar.push(pedido[img]);
    }
    const { rows: nova } = await db.query(
      `UPDATE lojas SET alteracao_pendente = NULL, alteracao_enviada_em = NULL, alteracao_revisada_em = now(),
              alteracao_motivo = $2, atualizado_em = now()
        WHERE id = $1 RETURNING *`,
      [lojaId, m],
    );
    await registrarEvento(
      db,
      lojaId,
      acao === 'aprovar' ? 'perfil_aprovado' : 'perfil_recusado',
      { campos: Object.keys(pedido), motivo: m },
      autor,
    );
    return nova[0];
  });
  // O storage não participa da transação: apaga depois, e só o que é desta
  // loja e não está mais em uso.
  for (const url of apagar) {
    if (url !== loja.logo_url && url !== loja.banner_url) await removerImagemDaLoja(lojaId, url);
  }
  await avisos.avisarPerfilRevisado(loja);
  return loja;
}

// O que o Admin muda à mão pelo botão de status. Ativar uma loja em rascunho
// é a APROVAÇÃO (modalidade e condições — aprovarLoja), e sair de
// `aguardando_pagamento` para `ativa` é o PAGAMENTO registrado
// (registrarPagamento): nenhum dos dois passa por aqui (migration 126).
const TRANSICOES = {
  rascunho: ['encerrada'],
  aguardando_pagamento: ['encerrada'],
  ativa: ['suspensa', 'encerrada'],
  suspensa: ['ativa', 'encerrada'],
  encerrada: [],
};

// Grava a troca de status e o evento — o passo comum ao botão do Admin, à
// aprovação e ao pagamento. Quem chama já conferiu a regra.
async function trocarStatus(db, id, de, para, motivo, autor) {
  const { rows } = await db.query(
    'UPDATE lojas SET status = $2, motivo_status = $3, atualizado_em = now() WHERE id = $1 RETURNING *',
    [id, para, motivo],
  );
  await registrarEvento(db, id, 'status', { de, para, motivo }, autor);
  return rows[0];
}

async function mudarStatus(id, status, motivo, autor, db = null) {
  if (!TRANSICOES[status]) throw new ErroLoja('status inválido');
  const m = texto(motivo, 'motivo', { max: 300 });
  if (['suspensa', 'encerrada'].includes(status) && !m) throw new ErroLoja('informe o motivo');
  return emTransacao(async (db) => {
    const { rows: atual } = await db.query('SELECT status FROM lojas WHERE id = $1 FOR UPDATE', [id]);
    if (!atual[0]) throw new ErroLoja('loja não encontrada', 404);
    if (!TRANSICOES[atual[0].status].includes(status)) {
      if (status === 'ativa' && atual[0].status === 'rascunho') {
        throw new ErroLoja('loja em rascunho é ativada pela aprovação (modalidade e condições comerciais)', 409);
      }
      if (status === 'ativa' && atual[0].status === 'aguardando_pagamento') {
        throw new ErroLoja('a loja é ativada quando o pagamento for registrado no contrato', 409);
      }
      throw new ErroLoja(`não dá para passar de ${atual[0].status} para ${status}`, 409);
    }
    return trocarStatus(db, id, atual[0].status, status, m, autor);
  }, db);
}

async function assinaturaAtiva(lojaId, db = pool) {
  const { rows } = await db.query(
    "SELECT * FROM assinaturas_loja WHERE loja_id = $1 AND status = 'ativa' ORDER BY id DESC LIMIT 1",
    [lojaId],
  );
  return rows[0] || null;
}

async function contaDaLoja(loja, db = pool) {
  const { rows } = await db.query('SELECT id, suspenso, excluido_em FROM anunciantes WHERE id = $1', [loja.conta_id]);
  return rows[0] || null;
}

// ------------------------------------------------------------------ plano e limite de espaços
// Etapa 1 de refinamento (migration 128). O que vale é o CONTRATO em curso
// (a assinatura copiou limite e destaque do plano). Loja sem contrato — por
// taxa, ou ainda sem plano — fica com o limite do Start e sem destaque
// (decisão provisória, a confirmar com o dono; LIMITE_SEM_PLANO).
const LIMITE_SEM_PLANO = 3;
// Ajustável só em teste (como `outbox.config`): testes de curadoria e filtros
// usam mais espaços numa loja por taxa.
const config = { limiteSemPlano: LIMITE_SEM_PLANO };
const SELO_DO_DESTAQUE = { 2: 'Verificada', 3: 'Pro' };

async function planoDaLoja(lojaId, db = pool) {
  const { rows } = await db.query(
    `SELECT l.modalidade, s.plano_loja_id, s.limite_espacos, s.nivel_destaque, p.nome AS plano_nome,
            (SELECT count(*)::int FROM lojas_espacos e WHERE e.loja_id = l.id AND e.status <> 'arquivado') AS ativos
       FROM lojas l
       LEFT JOIN assinaturas_loja s ON s.loja_id = l.id AND s.status = 'ativa'
       LEFT JOIN planos_loja p ON p.id = s.plano_loja_id
      WHERE l.id = $1`,
    [lojaId],
  );
  const r = rows[0];
  if (!r) return null;
  const contrato = Boolean(r.plano_loja_id);
  const nivel = contrato ? Number(r.nivel_destaque) : 0;
  return {
    plano_id: r.plano_loja_id ?? null,
    plano_nome: contrato ? r.plano_nome : r.modalidade === 'taxa' ? 'Por taxa' : null,
    limite_espacos: contrato ? (r.limite_espacos ?? null) : config.limiteSemPlano,
    nivel_destaque: nivel,
    selo: SELO_DO_DESTAQUE[nivel] ?? null,
    espacos_ativos: r.ativos,
  };
}

// Espaço "ativo" = qualquer um fora do arquivo (rascunho, em análise, com
// ajuste, publicado ou pausado). Chamado com a linha da loja travada.
async function conferirLimiteDeEspacos(db, lojaId) {
  const p = await planoDaLoja(lojaId, db);
  if (p && p.limite_espacos !== null && p.espacos_ativos >= p.limite_espacos) {
    throw new ErroLoja(
      `o plano ${p.plano_nome || 'atual'} permite até ${p.limite_espacos} espaços ativos — arquive um espaço ou mude de plano`,
      409,
    );
  }
}

// A ficha da loja com a situação calculada (Admin e dona).
async function ficha(lojaId, agora = new Date()) {
  const { rows } = await pool.query('SELECT * FROM lojas WHERE id = $1', [lojaId]);
  const loja = rows[0];
  if (!loja) return null;
  const [assinatura, conta, espacos, contatos] = await Promise.all([
    assinaturaAtiva(loja.id),
    contaDaLoja(loja),
    pool.query(
      `SELECT e.*, CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'nome', c.nome, 'slug', c.slug) END AS categoria
         FROM lojas_espacos e ${JOIN_CATEGORIA} WHERE e.loja_id = $1 ORDER BY e.ordem, e.id`,
      [loja.id],
    ),
    pool.query(
      'SELECT count(*)::int AS total, count(*) FILTER (WHERE lido_em IS NULL)::int AS novos FROM lojas_contatos WHERE loja_id = $1',
      [loja.id],
    ),
  ]);
  const formatos = await formatosDosEspacos(espacos.rows.map((e) => e.id));
  return {
    ...loja,
    situacao: situacao(loja, assinatura, conta, agora),
    condicoes: condicoesDe(loja, assinatura),
    assinatura,
    espacos: espacos.rows.map((e) => ({ ...e, formatos: formatos.get(e.id) || [] })),
    categorias: await listarCategorias(loja.id),
    contatos: contatos.rows[0],
    plano: await planoDaLoja(loja.id),
    cobranca: resumoDaCobranca(loja, assinatura, agora),
  };
}

// O que a aba 05 mostra e deixa fazer (consolidação, 03/12/2026): teste
// grátis e dias que faltam, próxima cobrança no cartão, recusa, cancelamento
// — e quais botões valem agora. A regra de cada botão é conferida de novo na
// rota; isto só desenha a tela.
function resumoDaCobranca(loja, a, agora = new Date()) {
  const hoje = hojeComercial(agora);
  const noCartaoDisponivel = require('./checkout').configurado();
  if (!a) {
    return {
      tem_assinatura: false,
      pode_assinar_de_novo: loja.status === 'ativa' && loja.modalidade !== 'taxa',
      cartao_disponivel: noCartaoDisponivel,
    };
  }
  const pago = Boolean(a.pago_ate || a.checkout_assinatura);
  const testeAte = a.teste_ate ? diaTexto(a.teste_ate) : null;
  const emTeste = Boolean(testeAte && !pago && testeAte >= hoje);
  const restantes = emTeste
    ? Math.round((Date.parse(`${testeAte}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86400000) + 1
    : 0;
  const vivoNoCartao = Boolean(a.checkout_assinatura && !a.renovacao_cancelada_em);
  const fimPassou = diaTexto(a.fim) < hoje;
  return {
    tem_assinatura: true,
    plano_id: a.plano_loja_id,
    valor_mensal: Number(a.valor_mensal),
    teste_ate: testeAte,
    em_teste: emTeste,
    teste_dias_restantes: restantes,
    teste_encerrado: Boolean(testeAte && !pago && testeAte < hoje),
    pago_ate: a.pago_ate ? diaTexto(a.pago_ate) : null,
    no_cartao: Boolean(a.checkout_assinatura),
    proxima_cobranca: vivoNoCartao && a.pago_ate ? somarDias(diaTexto(a.pago_ate), 1) : null,
    renovacao_cancelada: Boolean(a.renovacao_cancelada_em),
    cobranca_falhou: Boolean(a.cobranca_falhou_em),
    fim: diaTexto(a.fim),
    cartao_disponivel: noCartaoDisponivel,
    pode_trocar_plano: !pago && ['ativa', 'aguardando_pagamento'].includes(loja.status),
    pode_assinar:
      !pago &&
      !a.renovacao_cancelada_em &&
      ['ativa', 'aguardando_pagamento'].includes(loja.status) &&
      (Boolean(a.checkout_id) || (a.modalidade === 'mensal' && a.prazo_meses === 1)),
    pode_atualizar_cartao: vivoNoCartao,
    pode_cancelar: vivoNoCartao,
    pode_assinar_de_novo: loja.status === 'ativa' && pago && fimPassou && !vivoNoCartao,
  };
}

// O que a dona vê da própria loja: sem o login de quem operou no Admin
// (`aprovado_por` do espaço, `criado_por` do contrato) — é dado interno da
// Mostraí (o usuário do Admin é metade da credencial), não da loja.
function semOperador(r) {
  if (!r) return r;
  const { aprovado_por: _a, criado_por: _c, ...resto } = r;
  return resto;
}
async function fichaDaDona(lojaId, agora = new Date()) {
  const f = await ficha(lojaId, agora);
  if (!f) return null;
  return { ...f, assinatura: semOperador(f.assinatura), espacos: f.espacos.map(semOperador) };
}

// ------------------------------------------------------------------ condições comerciais
// O que a loja paga à Mostraí, num lugar só — é daqui que a V2 do San
// Checkout vai ler quando a venda pela plataforma existir (CONSTRAINTS.md,
// "Fora da V1"). Por taxa: o percentual definido pelo Admin na loja. No
// contrato: o percentual do plano, copiado na assinatura. A tarifa do meio de
// pagamento de cada pedido é sempre da loja (isencao_tarifa_gateway = false,
// travado no banco).
function condicoesDe(loja, assinatura) {
  const porTaxa = loja.modalidade === 'taxa';
  const percentual = porTaxa ? loja.taxa_percentual : assinatura ? assinatura.taxa_percentual : null;
  return {
    modalidade: loja.modalidade ?? null,
    modalidade_solicitada: loja.modalidade_solicitada ?? null,
    taxa_percentual: percentual === null || percentual === undefined ? null : Number(percentual),
    origem_taxa: porTaxa ? 'loja' : assinatura ? 'assinatura' : null,
    assinatura_id: porTaxa ? null : (assinatura?.id ?? null),
    plano_loja_id: porTaxa ? null : (assinatura?.plano_loja_id ?? null),
    isencao_tarifa_gateway: Boolean(loja.isencao_tarifa_gateway),
  };
}

async function condicoesComerciais(lojaId, db = pool) {
  const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1', [lojaId]);
  if (!rows[0]) return null;
  return condicoesDe(rows[0], await assinaturaAtiva(lojaId, db));
}

const lerPercentual = (v) => decimal(v, 'percentual da Mostraí', { min: 0, max: 30 });

// O Admin muda as condições de uma loja já aprovada: o percentual da taxa, ou
// a modalidade. Para ir ao contrato (mensal/anual), a loja precisa ter antes
// uma assinatura ativa daquela modalidade ("Novo contrato" na ficha); para ir
// à taxa, basta o percentual — o contrato que houver o Admin cancela à parte.
// Loja que aguardava o primeiro pagamento e vai para a taxa fica ativa na hora
// (por taxa não há pagamento a esperar) — sem registrar pagamento que não houve.
async function alterarCondicoes(lojaId, dados, autor) {
  const modalidade = dados.modalidade;
  if (!MODALIDADES_LOJA.includes(modalidade)) throw new ErroLoja('modalidade: taxa, mensal ou anual');
  return emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    const loja = rows[0];
    if (!loja) throw new ErroLoja('loja não encontrada', 404);
    if (!['ativa', 'suspensa', 'aguardando_pagamento'].includes(loja.status)) {
      throw new ErroLoja('condições comerciais mudam em loja aprovada (ativa, suspensa ou aguardando pagamento)', 409);
    }
    let percentual = null;
    if (modalidade === 'taxa') {
      percentual = lerPercentual(dados.taxa_percentual);
      if (percentual === null) throw new ErroLoja('informe o percentual da Mostraí (modalidade por taxa)');
    } else {
      const a = await assinaturaAtiva(lojaId, db);
      if (!a || a.modalidade !== modalidade) {
        throw new ErroLoja(`crie antes um contrato ${modalidade === 'anual' ? 'Anual+' : 'Mensal'} para a loja`, 409);
      }
    }
    // Status antes da modalidade: o banco não aceita `aguardando_pagamento` por taxa.
    if (modalidade === 'taxa' && loja.status === 'aguardando_pagamento') {
      await trocarStatus(db, lojaId, 'aguardando_pagamento', 'ativa', null, autor);
    }
    const { rows: nova } = await db.query(
      'UPDATE lojas SET modalidade = $2, taxa_percentual = $3, atualizado_em = now() WHERE id = $1 RETURNING *',
      [lojaId, modalidade, percentual],
    );
    await registrarEvento(
      db,
      lojaId,
      'condicoes_comerciais',
      {
        de: { modalidade: loja.modalidade, taxa_percentual: loja.taxa_percentual },
        para: { modalidade, taxa_percentual: percentual },
      },
      autor,
    );
    return { ...condicoesDe(nova[0], await assinaturaAtiva(lojaId, db)), loja_status: nova[0].status };
  });
}

// Histórico da loja para o Admin: todas as assinaturas (com os pagamentos
// de cada uma) e os últimos eventos (status, pagamento, moderação, edições).
async function historico(lojaId) {
  const [assinaturas, eventos] = await Promise.all([
    pool.query(
      `SELECT s.*, COALESCE((SELECT json_agg(p ORDER BY p.id) FROM assinaturas_loja_pagamentos p
                              WHERE p.assinatura_id = s.id), '[]') AS pagamentos
         FROM assinaturas_loja s WHERE s.loja_id = $1 ORDER BY s.id DESC`,
      [lojaId],
    ),
    pool.query(
      'SELECT acao, detalhe, autor, ocorrido_em FROM lojas_eventos WHERE loja_id = $1 ORDER BY id DESC LIMIT 100',
      [lojaId],
    ),
  ]);
  return { assinaturas: assinaturas.rows, eventos: eventos.rows };
}

// Contas para virar loja (Admin): busca por nome, e-mail ou id; só contas
// de pé e que ainda não têm loja.
async function buscarContas(busca) {
  const termo = texto(busca, 'busca', { min: 2, max: 120, obrigatorio: true });
  const id = /^\d{1,9}$/.test(termo) ? Number(termo) : null;
  const { rows } = await pool.query(
    `SELECT a.id, a.nome_empresa, a.contato_email, a.cidade, a.uf
       FROM anunciantes a
      WHERE a.excluido_em IS NULL AND NOT a.conta_propria
        AND NOT EXISTS (SELECT 1 FROM lojas l WHERE l.conta_id = a.id)
        AND (a.id = $2 OR a.nome_empresa ILIKE $1 OR a.contato_email ILIKE $1)
      ORDER BY a.nome_empresa, a.id LIMIT 20`,
    [`%${termo.replace(/[%_\\]/g, (c) => `\\${c}`)}%`, id],
  );
  return rows;
}

async function lojaDaConta(contaId) {
  const { rows } = await pool.query('SELECT id FROM lojas WHERE conta_id = $1', [contaId]);
  return rows[0]?.id ?? null;
}

async function listarLojas(agora = new Date()) {
  const { rows } = await pool.query(
    `SELECT l.*, a.nome_empresa AS conta_nome, a.suspenso AS conta_suspensa, a.excluido_em AS conta_excluida_em
       FROM lojas l JOIN anunciantes a ON a.id = l.conta_id ORDER BY l.nome, l.id`,
  );
  const assinaturas = await pool.query("SELECT * FROM assinaturas_loja WHERE status = 'ativa'");
  const porLoja = new Map(assinaturas.rows.map((s) => [s.loja_id, s]));
  return rows.map((l) => ({
    ...l,
    assinatura: porLoja.get(l.id) || null,
    situacao: situacao(l, porLoja.get(l.id), { suspenso: l.conta_suspensa, excluido_em: l.conta_excluida_em }, agora),
  }));
}

// ------------------------------------------------------------------ assinatura
// Id do link do San Checkout: imprevisível, com prefixo próprio (nunca colide
// com o id de uma assinatura da Mostraí Core — src/lojas/checkout.js).
const novoCheckoutId = () => `loja-${require('node:crypto').randomUUID()}`;

// Nova assinatura: uma ativa por loja. A que já existe só sai do lugar se já
// venceu (renovação) — antes disso, o Admin cancela primeiro, com motivo.
//
// Plano com teste grátis (migration 129) e a loja nunca testou: o contrato
// nasce no teste — `teste_ate` = início + dias − 1, e o `fim` acompanha (o
// fim anda com cada ciclo pago no cartão, src/lojas/checkout.js), já com o
// id do Checkout: sem pagamento, só fica na vitrine enquanto dura o teste.
async function criarAssinatura(
  lojaId,
  { plano_loja_id: planoId, inicio },
  autor,
  agora = new Date(),
  db = null,
  { semTeste = false, cartao = false } = {},
) {
  const ini = dia(inicio ?? hojeComercial(agora), 'início');
  return emTransacao(async (db) => {
    const { rows: loja } = await db.query('SELECT id, status FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    if (!loja[0]) throw new ErroLoja('loja não encontrada', 404);
    if (loja[0].status === 'encerrada') throw new ErroLoja('loja encerrada não recebe assinatura', 409);
    const { rows: plano } = await db.query('SELECT * FROM planos_loja WHERE id = $1', [planoId]);
    if (!plano[0]) throw new ErroLoja('plano de loja não encontrado', 404);
    if (!plano[0].ativo) throw new ErroLoja('plano de loja inativo', 409);
    const atual = await assinaturaAtiva(lojaId, db);
    if (atual) {
      if (diaTexto(atual.fim) >= hojeComercial(agora)) {
        throw new ErroLoja('a loja já tem assinatura em curso — cancele antes ou espere vencer', 409);
      }
      await db.query("UPDATE assinaturas_loja SET status = 'encerrada' WHERE id = $1", [atual.id]);
    }
    const p = plano[0];
    const { rows: testou } = await db.query(
      'SELECT 1 FROM assinaturas_loja WHERE loja_id = $1 AND teste_ate IS NOT NULL LIMIT 1',
      [lojaId],
    );
    const comTeste = p.dias_teste > 0 && !semTeste && !testou[0];
    const testeAte = comTeste ? somarDias(ini, p.dias_teste - 1) : null;
    // No cartão: o contrato do teste grátis, e o que a dona assina de novo pelo
    // painel. O contrato que o Admin cria à mão segue o caminho antigo (sem
    // id do Checkout, pagamento registrado por ele, tolerância desde o início)
    // — o id ainda pode nascer depois, se a dona assinar no cartão (checkout.js).
    const noCartao = p.modalidade === 'mensal' && p.prazo_meses === 1 && (comTeste || cartao);
    const { rows } = await db.query(
      `INSERT INTO assinaturas_loja (loja_id, plano_loja_id, modalidade, prazo_meses, valor_mensal, taxa_percentual,
                                     dias_tolerancia, inicio, fim, criado_por, limite_espacos, nivel_destaque,
                                     teste_ate, checkout_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
      [
        lojaId,
        p.id,
        p.modalidade,
        p.prazo_meses,
        p.valor_mensal,
        p.taxa_percentual,
        p.dias_tolerancia,
        ini,
        testeAte ?? fimDoContrato(ini, p.prazo_meses),
        String(autor?.operador || 'admin').slice(0, 200),
        p.limite_espacos,
        p.nivel_destaque,
        testeAte,
        noCartao ? novoCheckoutId() : null,
      ],
    );
    await registrarEvento(
      db,
      lojaId,
      'assinatura_criada',
      {
        assinatura_id: rows[0].id,
        plano: p.id,
        inicio: ini,
        fim: rows[0].fim,
        teste_ate: testeAte,
        substituiu: atual?.id ?? null,
      },
      autor,
    );
    return rows[0];
  }, db);
}

// Pagamento registrado pelo Admin: estende `pago_ate` (nunca para trás e
// nunca além do fim do contrato).
async function registrarPagamento(assinaturaId, dados, autor) {
  const pagoAte = dia(dados.pago_ate, 'pago até');
  const valor = decimal(dados.valor, 'valor', { min: 0.01, max: 1e7 });
  if (valor === null) throw new ErroLoja('valor é obrigatório');
  const meio = texto(dados.meio, 'meio', { min: 1, max: 40, obrigatorio: true });
  const referencia = texto(dados.referencia, 'referência', { max: 120 });
  return emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM assinaturas_loja WHERE id = $1 FOR UPDATE', [assinaturaId]);
    const a = rows[0];
    if (!a) throw new ErroLoja('assinatura não encontrada', 404);
    if (a.status !== 'ativa') throw new ErroLoja('assinatura não está ativa', 409);
    if (pagoAte < diaTexto(a.inicio) || pagoAte > diaTexto(a.fim)) {
      throw new ErroLoja('"pago até" precisa estar dentro do contrato', 400);
    }
    if (a.pago_ate && pagoAte <= diaTexto(a.pago_ate)) throw new ErroLoja('esse período já está pago', 409);
    const { rows: pag } = await db.query(
      `INSERT INTO assinaturas_loja_pagamentos (assinatura_id, pago_ate, valor, meio, referencia, registrado_por, registrado_por_access)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        a.id,
        pagoAte,
        valor,
        meio,
        referencia,
        String(autor?.operador || 'admin').slice(0, 200),
        autor?.operadorAccess || null,
      ],
    );
    const { rows: nova } = await db.query('UPDATE assinaturas_loja SET pago_ate = $2 WHERE id = $1 RETURNING *', [
      a.id,
      pagoAte,
    ]);
    await registrarEvento(db, a.loja_id, 'pagamento', { assinatura_id: a.id, pago_ate: pagoAte, valor, meio }, autor);
    // Gate de pagamento (migration 126): a loja aprovada no contrato espera o
    // primeiro pagamento fora da vitrine; registrado, ela fica ativa.
    const { rows: loja } = await db.query('SELECT status FROM lojas WHERE id = $1 FOR UPDATE', [a.loja_id]);
    let lojaStatus = loja[0].status;
    if (lojaStatus === 'aguardando_pagamento') {
      lojaStatus = (await trocarStatus(db, a.loja_id, 'aguardando_pagamento', 'ativa', null, autor)).status;
    }
    return { assinatura: nova[0], pagamento: pag[0], loja_status: lojaStatus };
  });
}

async function cancelarAssinatura(assinaturaId, motivo, autor) {
  const m = texto(motivo, 'motivo', { min: 1, max: 300, obrigatorio: true });
  return emTransacao(async (db) => {
    const { rows } = await db.query(
      `UPDATE assinaturas_loja SET status = 'cancelada', cancelada_em = now(), motivo_cancelamento = $2
        WHERE id = $1 AND status = 'ativa' RETURNING *`,
      [assinaturaId, m],
    );
    if (!rows[0]) throw new ErroLoja('assinatura ativa não encontrada', 404);
    await registrarEvento(db, rows[0].loja_id, 'assinatura_cancelada', { assinatura_id: rows[0].id, motivo: m }, autor);
    return rows[0];
  });
}

// ------------------------------------------------------------------ plano pela dona
// Consolidação (03/12/2026). A dona escolhe o plano no painel (aba 05):
//   · antes de qualquer pagamento (no teste grátis, ou com o teste já
//     encerrado): troca livre, na mesma assinatura — o valor que o Checkout
//     vai cobrar é o do plano escolhido (GET /plano lê da assinatura);
//   · depois do primeiro pagamento no cartão: o San Checkout não troca o
//     valor de assinatura de cartão já paga (API.md 5.6) — o caminho é
//     cancelar a renovação e, terminado o mês pago, assinar o plano novo.
async function planoPublico(db, planoId) {
  const { rows } = await db.query("SELECT * FROM planos_loja WHERE id = $1 AND ativo AND modalidade = 'mensal'", [
    String(planoId ?? ''),
  ]);
  if (!rows[0]) throw new ErroLoja('escolha um dos planos: Start, Essencial ou Pro');
  return rows[0];
}

async function trocarPlanoDaDona(lojaId, planoId, autor) {
  return emTransacao(async (db) => {
    const { rows: loja } = await db.query('SELECT id, status FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    if (!loja[0]) throw new ErroLoja('loja não encontrada', 404);
    if (!['ativa', 'aguardando_pagamento'].includes(loja[0].status)) {
      throw new ErroLoja('o plano muda com a loja ativa — fale com a Mostraí', 409);
    }
    const p = await planoPublico(db, planoId);
    const { rows } = await db.query(
      "SELECT * FROM assinaturas_loja WHERE loja_id = $1 AND status = 'ativa' FOR UPDATE",
      [lojaId],
    );
    const a = rows[0];
    if (!a) throw new ErroLoja('a loja não tem assinatura — escolha o plano em "Assinar"', 409);
    if (a.pago_ate || a.checkout_assinatura) {
      throw new ErroLoja(
        'com a assinatura já paga no cartão, o plano não muda no meio do mês: cancele a renovação e, quando o mês pago acabar, assine o plano novo — ou fale com a Mostraí',
        409,
      );
    }
    if (a.plano_loja_id === p.id) return a;
    const { rows: ativos } = await db.query(
      "SELECT count(*)::int AS n FROM lojas_espacos WHERE loja_id = $1 AND status <> 'arquivado'",
      [lojaId],
    );
    if (p.limite_espacos !== null && ativos[0].n > p.limite_espacos) {
      throw new ErroLoja(
        `o plano ${p.nome} permite até ${p.limite_espacos} pontos ativos e a loja tem ${ativos[0].n} — arquive alguns antes`,
        409,
      );
    }
    const { rows: nova } = await db.query(
      `UPDATE assinaturas_loja SET plano_loja_id = $2, valor_mensal = $3, taxa_percentual = $4, dias_tolerancia = $5,
              limite_espacos = $6, nivel_destaque = $7
        WHERE id = $1 RETURNING *`,
      [a.id, p.id, p.valor_mensal, p.taxa_percentual, p.dias_tolerancia, p.limite_espacos, p.nivel_destaque],
    );
    await registrarEvento(db, lojaId, 'plano_trocado', { assinatura_id: a.id, de: a.plano_loja_id, para: p.id }, autor);
    return nova[0];
  });
}

// Assinar de novo (aba 05), depois que o contrato acabou: o mês pago terminou
// com a renovação cancelada, ou o contrato antigo (anual, por prazo) venceu.
// Sem teste grátis — ele é um só por loja. Assinatura ainda sem pagamento =
// é só trocar o plano dela. Cartão recusado com a assinatura ainda viva no
// Checkout: o caminho é atualizar o cartão, não abrir outra (cobraria em dobro).
async function assinarDeNovo(lojaId, planoId, autor, agora = new Date()) {
  const a = await assinaturaAtiva(lojaId);
  if (a && !a.pago_ate && !a.checkout_assinatura) return trocarPlanoDaDona(lojaId, planoId, autor);
  if (a && diaTexto(a.fim) >= hojeComercial(agora)) {
    throw new ErroLoja('a assinatura atual ainda está em curso', 409);
  }
  if (a?.checkout_assinatura && !a.renovacao_cancelada_em) {
    throw new ErroLoja('a assinatura no cartão ainda está ativa no Checkout — atualize o cartão pelo painel', 409);
  }
  const p = await planoPublico(pool, planoId);
  return emTransacao(async (db) => {
    const { rows: loja } = await db.query('SELECT id, status, modalidade FROM lojas WHERE id = $1 FOR UPDATE', [
      lojaId,
    ]);
    if (loja[0]?.status !== 'ativa') throw new ErroLoja('a loja precisa estar ativa para assinar', 409);
    if (loja[0].modalidade === 'taxa') throw new ErroLoja('loja por taxa não assina plano — fale com a Mostraí', 409);
    if (loja[0].modalidade !== 'mensal') {
      await db.query("UPDATE lojas SET modalidade = 'mensal', atualizado_em = now() WHERE id = $1", [lojaId]);
    }
    return criarAssinatura(lojaId, { plano_loja_id: p.id }, autor, agora, db, { semTeste: true, cartao: true });
  });
}

// ------------------------------------------------------------------ espaços
function lerEspaco(d, parcial = false) {
  const e = {};
  const campo = (nome, fn) => {
    if (!parcial || d[nome] !== undefined) e[nome] = fn(d[nome]);
  };
  campo('nome', (v) => texto(v, 'nome', { min: 2, max: 80, obrigatorio: true }));
  campo('tipo', (v) => {
    if (!TIPOS_ESPACO.includes(v)) throw new ErroLoja(`tipo: ${TIPOS_ESPACO.join(', ')}`);
    return v;
  });
  campo('descricao', (v) => texto(v, 'descrição', { max: 2000 }) || '');
  campo('endereco', (v) => texto(v, 'endereço', { max: 200 }));
  campo('bairro', (v) => texto(v, 'bairro', { max: 80 }));
  campo('cidade', (v) => texto(v, 'cidade', { min: 2, max: 80, obrigatorio: true }));
  campo('uf', (v) => uf(v, { obrigatorio: true }));
  campo('latitude', (v) => decimal(v, 'latitude', { min: -90, max: 90, casas: 6 }));
  campo('longitude', (v) => decimal(v, 'longitude', { min: -180, max: 180, casas: 6 }));
  campo('medidas', (v) => texto(v, 'medidas', { max: 80 }));
  campo('fluxo_estimado_mensal', (v) => inteiro(v, 'fluxo estimado', { min: 0, max: 100000000 }));
  campo('preco', (v) => decimal(v, 'preço', { min: 0, max: 1e7 }));
  campo('periodo_preco', (v) => {
    if (v === undefined || v === null || v === '') return null;
    if (!PERIODOS.includes(v)) throw new ErroLoja('período do preço: dia, semana ou mes');
    return v;
  });
  campo('ordem', (v) => inteiro(v, 'ordem', { min: 0, max: 10000, padrao: 0 }));
  campo('disponibilidade', (v) => {
    const x = v ?? 'disponivel';
    if (!DISPONIBILIDADES.includes(x)) throw new ErroLoja(`disponibilidade: ${DISPONIBILIDADES.join(', ')}`);
    return x;
  });
  campo('beneficios', lerBeneficios);
  // Consolidação (migration 129): quanto tempo o anúncio fica na tela (ex.:
  // "15 s por inserção", "30 s, 1 semana"), em que horário a tela exibe (ex.:
  // "06:00–22:00, todos os dias") e o WhatsApp de quem atende o ponto — vazio
  // = o da loja. Texto livre curto: cada ponto vende do seu jeito.
  campo('duracao_anuncio', (v) => texto(v, 'duração do anúncio', { max: 80 }));
  campo('horario_exibicao', (v) => texto(v, 'horários de exibição', { max: 120 }));
  campo('whatsapp', telefone);
  if (d.latitude !== undefined || d.longitude !== undefined) {
    if (((e.latitude ?? null) === null) !== ((e.longitude ?? null) === null)) {
      throw new ErroLoja('informe latitude e longitude juntas');
    }
  }
  if (d.preco !== undefined || d.periodo_preco !== undefined) {
    if (((e.preco ?? null) === null) !== ((e.periodo_preco ?? null) === null)) {
      throw new ErroLoja('preço e período vão juntos (ou os dois vazios, "sob consulta")');
    }
  }
  return e;
}

// Benefícios: lista (ou texto, um por linha) de até 12 itens de 2 a 120
// caracteres, sem repetir.
function lerBeneficios(v) {
  if (v === undefined || v === null || v === '') return [];
  const brutos = Array.isArray(v) ? v : String(v).split(/\r?\n/);
  const itens = [];
  for (const b of brutos) {
    const t = String(b ?? '').trim();
    if (!t) continue;
    if (t.length < 2 || t.length > 120) throw new ErroLoja('cada benefício: entre 2 e 120 caracteres');
    if (!itens.some((i) => i.toLowerCase() === t.toLowerCase())) itens.push(t);
  }
  if (itens.length > 12) throw new ErroLoja('até 12 benefícios por espaço');
  return itens;
}

// Status do espaço (migration 126). A dona não publica direto: ela ENVIA
// (`pendente_aprovacao`) e o Admin aprova (`publicado`) ou pede ajuste
// (`ajuste_solicitado`, com motivo). `aprovado_em` é a aprovação vigente — o
// banco não deixa `publicado` sem ela (CHECK lojas_espacos_publicado_aprovado).
const STATUS_ESPACO = ['rascunho', 'pendente_aprovacao', 'ajuste_solicitado', 'publicado', 'pausado', 'arquivado'];
// O que a dona pode pedir. `publicado` e `pendente_aprovacao` são o mesmo
// pedido ("quero na vitrine"): vira publicado só quando já há aprovação vigente.
const STATUS_DA_DONA = ['rascunho', 'pendente_aprovacao', 'publicado', 'pausado', 'arquivado'];
// Mudança nestes campos derruba a aprovação (foto e formatos também, nas
// funções deles): o que o Admin aprovou é o que a vitrine mostra.
const CAMPOS_CRITICOS = [
  'nome',
  'tipo',
  'endereco',
  'bairro',
  'cidade',
  'uf',
  'latitude',
  'longitude',
  'preco',
  'periodo_preco',
  // Contato que o anunciante vai usar: trocar o número passa pela revisão
  // (a mesma regra do WhatsApp da loja — CAMPOS_PERFIL_CURADOS).
  'whatsapp',
];
const NUMERICOS = new Set(['latitude', 'longitude', 'preco']);

const mesmoValor = (campo, a, b) => {
  const va = a === undefined || a === '' ? null : a;
  const vb = b === undefined || b === '' ? null : b;
  if (va === null || vb === null) return va === vb;
  return NUMERICOS.has(campo) ? Number(va) === Number(vb) : String(va) === String(vb);
};

async function criarEspaco(lojaId, dados, autor) {
  const s = slug(dados.slug, SLUG_ESPACO, 'endereço do espaço');
  const e = lerEspaco(dados);
  const enviar = dados.status === 'publicado' || dados.status === 'pendente_aprovacao';
  const status = enviar ? 'pendente_aprovacao' : 'rascunho';
  const criado = await emTransacao(async (db) => {
    // Limite do plano (migration 128): a linha da loja travada segura dois
    // cadastros ao mesmo tempo de passarem juntos do limite.
    const { rows: loja } = await db.query('SELECT id FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    if (!loja[0]) throw new ErroLoja('loja não encontrada', 404);
    await conferirLimiteDeEspacos(db, lojaId);
    // Categoria (migration 130): opcional, e só da própria loja.
    if (dados.categoria_id !== undefined) e.categoria_id = await categoriaDaLoja(db, lojaId, dados.categoria_id);
    const colunas = Object.keys(e);
    try {
      const { rows } = await db.query(
        `INSERT INTO lojas_espacos (loja_id, slug, status, enviado_em, ${colunas.join(', ')})
         VALUES ($1, $2, $3, ${enviar ? 'now()' : 'NULL'}, ${colunas.map((_, i) => `$${i + 4}`).join(', ')}) RETURNING *`,
        [lojaId, s, status, ...colunas.map((c) => e[c])],
      );
      await registrarEvento(db, lojaId, 'espaco_criado', { espaco_id: rows[0].id, slug: s, status }, autor);
      return { ...rows[0], categoria: await categoriaDoEspaco(db, rows[0].categoria_id) };
    } catch (err) {
      if (unicoViolado(err)) throw new ErroLoja('a loja já tem um espaço com esse endereço', 409);
      if (err.code === '23514') throw new ErroLoja('dados do espaço inválidos');
      throw err;
    }
  });
  if (enviar) await avisos.avisarEspacoNaFila(criado.id);
  return criado;
}

// Edição pela dona. Regras (migration 126):
//  · mudar um campo crítico derruba a aprovação; se o espaço estava na
//    vitrine, ele volta para a fila do Admin (sai da vitrine até a revisão);
//  · "publicar" vira `publicado` só com aprovação vigente (espaço pausado
//    que nada crítico mudou); senão, vai para a fila (`pendente_aprovacao`);
//  · espaço BLOQUEADO pelo Admin (migration 124) não vai para a vitrine nem
//    para a fila — só o Admin libera (o banco também recusa publicar).
async function atualizarEspaco(lojaId, espacoId, dados, autor) {
  const e = lerEspaco(dados, true);
  const pedido = dados.status;
  if (pedido !== undefined && !STATUS_DA_DONA.includes(pedido)) {
    throw new ErroLoja(`status: ${STATUS_DA_DONA.join(', ')}`);
  }
  if (!Object.keys(e).length && pedido === undefined && dados.categoria_id === undefined) {
    throw new ErroLoja('nada para alterar');
  }
  const r = await emTransacao(async (db) => {
    // A loja primeiro (mesma ordem de trava de criarEspaco): sair do arquivo
    // conta no limite de espaços do plano.
    await db.query('SELECT id FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    const { rows: linhas } = await db.query('SELECT * FROM lojas_espacos WHERE id = $1 AND loja_id = $2 FOR UPDATE', [
      espacoId,
      lojaId,
    ]);
    const atual = linhas[0];
    if (!atual) throw new ErroLoja('espaço não encontrado', 404);
    if (atual.status === 'arquivado' && pedido !== undefined && pedido !== 'arquivado') {
      await conferirLimiteDeEspacos(db, lojaId);
    }
    // Categoria (migration 130): da própria loja, e NÃO é campo crítico — é a
    // organização da loja, não o que o Admin aprovou.
    if (dados.categoria_id !== undefined) e.categoria_id = await categoriaDaLoja(db, lojaId, dados.categoria_id);
    const criticos = CAMPOS_CRITICOS.filter((c) => c in e && !mesmoValor(c, e[c], atual[c]));
    let status = atual.status;
    let aprovado = atual.aprovado_em;
    let enviado = atual.enviado_em;
    let revisaoExigida = false;
    if (criticos.length && aprovado) {
      aprovado = null;
      revisaoExigida = true;
      if (status === 'publicado') {
        status = 'pendente_aprovacao';
        enviado = new Date();
      }
    }
    if (pedido !== undefined && pedido !== atual.status) {
      if (pedido === 'publicado' || pedido === 'pendente_aprovacao') {
        if (atual.bloqueado_admin_em) {
          throw new ErroLoja(`espaço bloqueado pela Mostraí (${atual.bloqueado_motivo}) — só o Admin libera`, 409);
        }
        if (aprovado && status === 'pausado') status = 'publicado';
        else if (status !== 'pendente_aprovacao' && status !== 'publicado') {
          status = 'pendente_aprovacao';
          enviado = new Date();
        }
      } else if (pedido === 'pausado') {
        if (status !== 'publicado') throw new ErroLoja('só espaço na vitrine vai para pausa', 409);
        status = 'pausado';
      } else if (pedido === 'rascunho') {
        if (status === 'arquivado' || status === 'publicado') {
          throw new ErroLoja('espaço na vitrine sai pela pausa; arquivado volta pelo envio', 409);
        }
        status = 'rascunho';
      } else {
        status = pedido; // arquivado
      }
    }
    const campos = Object.keys(e);
    const valores = [...campos.map((c) => e[c]), status, aprovado, enviado];
    const { rows } = await db
      .query(
        `UPDATE lojas_espacos SET ${campos.map((c, i) => `${c} = $${i + 3}`).join(', ')}${campos.length ? ',' : ''}
                status = $${campos.length + 3}, aprovado_em = $${campos.length + 4}, enviado_em = $${campos.length + 5},
                aprovado_por = CASE WHEN $${campos.length + 4}::timestamptz IS NULL THEN NULL ELSE aprovado_por END,
                atualizado_em = now()
          WHERE id = $1 AND loja_id = $2 RETURNING *`,
        [espacoId, lojaId, ...valores],
      )
      .catch((err) => {
        if (err.code === '23514') {
          throw new ErroLoja('dados do espaço inválidos (preço com período, coordenadas juntas)');
        }
        throw err;
      });
    if (campos.length) await registrarEvento(db, lojaId, 'espaco_editado', { espaco_id: espacoId, campos }, autor);
    if (revisaoExigida) {
      await registrarEvento(db, lojaId, 'espaco_revisao_exigida', { espaco_id: espacoId, campos: criticos }, autor);
    }
    if (status !== atual.status) {
      await registrarEvento(
        db,
        lojaId,
        'espaco_status',
        { espaco_id: espacoId, de: atual.status, para: status },
        autor,
      );
    }
    return {
      ...rows[0],
      categoria: await categoriaDoEspaco(db, rows[0].categoria_id),
      revisao_exigida: revisaoExigida,
    };
  });
  // Envio, reenvio ou edição crítica que devolveu o espaço à fila: o Admin sabe.
  await avisos.avisarEspacoNaFila(espacoId);
  return r;
}

// Mudança crítica feita fora de atualizarEspaco (foto nova, formato criado,
// editado ou removido): derruba a aprovação; espaço na vitrine volta à fila.
// No mesmo `db` da mudança. Sem aprovação vigente, não faz nada.
async function invalidarAprovacao(db, lojaId, espacoId, motivo, autor) {
  const { rows } = await db.query(
    `UPDATE lojas_espacos SET aprovado_em = NULL, aprovado_por = NULL,
            status = CASE WHEN status = 'publicado' THEN 'pendente_aprovacao' ELSE status END,
            enviado_em = CASE WHEN status = 'publicado' THEN now() ELSE enviado_em END,
            atualizado_em = now()
      WHERE id = $1 AND loja_id = $2 AND aprovado_em IS NOT NULL RETURNING status`,
    [espacoId, lojaId],
  );
  if (rows[0])
    await registrarEvento(db, lojaId, 'espaco_revisao_exigida', { espaco_id: espacoId, campos: [motivo] }, autor);
  return Boolean(rows[0]);
}

// Curadoria do Admin (migration 126): aprovar põe na vitrine; pedir ajuste
// devolve à dona com o motivo, que ela vê no painel. Só espaço na fila.
async function revisarEspaco(espacoId, { acao, motivo }, autor) {
  if (!['aprovar', 'ajuste'].includes(acao)) throw new ErroLoja('ação: aprovar ou ajuste');
  const m = acao === 'ajuste' ? texto(motivo, 'motivo', { min: 3, max: 500, obrigatorio: true }) : null;
  const quem = String(autor?.operador || 'admin').slice(0, 200);
  const revisado = await emTransacao(async (db) => {
    const { rows: atual } = await db.query('SELECT * FROM lojas_espacos WHERE id = $1 FOR UPDATE', [espacoId]);
    if (!atual[0]) throw new ErroLoja('espaço não encontrado', 404);
    if (atual[0].status !== 'pendente_aprovacao') throw new ErroLoja('o espaço não está na fila de aprovação', 409);
    if (atual[0].bloqueado_admin_em) throw new ErroLoja('espaço bloqueado — libere antes de aprovar', 409);
    const { rows } = await db.query(
      acao === 'aprovar'
        ? `UPDATE lojas_espacos SET status = 'publicado', aprovado_em = now(), ultima_aprovacao_em = now(),
                  aprovado_por = $2, revisao_motivo = NULL, revisado_em = now(), atualizado_em = now()
            WHERE id = $1 RETURNING *`
        : `UPDATE lojas_espacos SET status = 'ajuste_solicitado', revisao_motivo = $2, revisado_em = now(),
                  aprovado_em = NULL, aprovado_por = NULL, atualizado_em = now()
            WHERE id = $1 RETURNING *`,
      // Cada consulta recebe só os parâmetros que usa (o Postgres recusa um
      // parâmetro sem tipo: "could not determine data type of parameter").
      acao === 'aprovar' ? [espacoId, quem] : [espacoId, m],
    );
    await registrarEvento(
      db,
      atual[0].loja_id,
      acao === 'aprovar' ? 'espaco_aprovado' : 'espaco_ajuste_solicitado',
      { espaco_id: espacoId, motivo: m },
      autor,
    );
    return rows[0];
  });
  await avisos.avisarEspacoRevisado(revisado);
  return revisado;
}

// A fila do Admin: o espaço inteiro para revisar (fotos, localização,
// formatos, benefícios e preço), do envio mais antigo para o mais novo.
async function espacosPendentes() {
  const { rows } = await pool.query(
    `SELECT e.*, l.slug AS loja_slug, l.nome AS loja_nome, l.status AS loja_status, l.modalidade AS loja_modalidade
       FROM lojas_espacos e JOIN lojas l ON l.id = e.loja_id
      WHERE e.status = 'pendente_aprovacao'
      ORDER BY e.enviado_em, e.id
      LIMIT 300`,
  );
  const formatos = await formatosDosEspacos(rows.map((e) => e.id));
  return rows.map((e) => ({ ...e, formatos: formatos.get(e.id) || [] }));
}

// Moderação do Admin: `bloquear` tira o espaço da vitrine (vira `pausado`),
// derruba a aprovação e trava o reenvio pela dona; `liberar` só destrava — o
// espaço continua pausado e, para voltar, passa de novo pela aprovação.
async function moderarEspaco(lojaId, espacoId, { acao, motivo }, autor) {
  if (!['bloquear', 'liberar'].includes(acao)) throw new ErroLoja('ação: bloquear ou liberar');
  const m = acao === 'bloquear' ? texto(motivo, 'motivo', { min: 3, max: 300, obrigatorio: true }) : null;
  return emTransacao(async (db) => {
    const { rows } = await db.query(
      acao === 'bloquear'
        ? `UPDATE lojas_espacos SET status = CASE WHEN status = 'arquivado' THEN status ELSE 'pausado' END,
                  bloqueado_admin_em = now(), bloqueado_motivo = $3, aprovado_em = NULL, aprovado_por = NULL,
                  atualizado_em = now()
            WHERE id = $1 AND loja_id = $2 RETURNING *`
        : `UPDATE lojas_espacos SET bloqueado_admin_em = NULL, bloqueado_motivo = NULL, atualizado_em = now()
            WHERE id = $1 AND loja_id = $2 AND bloqueado_admin_em IS NOT NULL RETURNING *`,
      acao === 'bloquear' ? [espacoId, lojaId, m] : [espacoId, lojaId],
    );
    if (!rows[0])
      throw new ErroLoja(acao === 'liberar' ? 'espaço bloqueado não encontrado' : 'espaço não encontrado', 404);
    await registrarEvento(
      db,
      lojaId,
      `espaco_${acao === 'bloquear' ? 'bloqueado' : 'liberado'}`,
      {
        espaco_id: espacoId,
        motivo: m,
      },
      autor,
    );
    return rows[0];
  });
}

// Fila de moderação do Admin: os espaços de todas as lojas, publicados
// primeiro, com a loja e a situação dela.
async function espacosParaModeracao(agora = new Date()) {
  const { rows } = await pool.query(
    `SELECT e.id, e.loja_id, e.slug, e.nome, e.tipo, e.cidade, e.uf, e.status, e.foto_url, e.preco, e.periodo_preco,
            e.bloqueado_admin_em, e.bloqueado_motivo, e.atualizado_em, e.aprovado_em, e.revisao_motivo,
            l.slug AS loja_slug, l.nome AS loja_nome, ${visivelSql('l', '$1')} AS loja_na_vitrine
       FROM lojas_espacos e JOIN lojas l ON l.id = e.loja_id
      WHERE e.status <> 'arquivado' OR e.bloqueado_admin_em IS NOT NULL
      ORDER BY (e.status = 'publicado') DESC, e.atualizado_em DESC, e.id DESC
      LIMIT 500`,
    [hojeComercial(agora)],
  );
  return rows;
}

// Imagem da loja (logo) e do espaço (foto): sempre enviada ao Storage da
// Mostraí — a CSP do site só mostra imagem de lá (src/server.js, img-src).
// Tipo pelos primeiros bytes, nunca pelo nome (src/lib/imagem.js).
//
// Desde 01/12/2026 (auditoria do Marketplace) a imagem é RECODIFICADA antes
// de subir (src/lib/ffmpeg.js, prepararImagemWeb): sai sem EXIF/GPS/aparelho,
// na orientação certa e no tamanho da página — foto até 1600 px (JPEG), logo
// até 512 px (PNG se veio PNG/WebP, para manter a transparência; JPEG se veio
// JPEG). O arquivo anterior que não for mais usado sai do bucket.
//
// Logo nova de loja já aprovada, enviada pela dona, não vai direto para a
// vitrine: sobe com nome próprio (`loja-<id>-logo-<versão>`) e espera a
// revisão do Admin junto do resto do perfil (revisarPerfil).
const IMAGEM_WEB = {
  logo: { ladoMaximo: 512 },
  // Etapa 1 de refinamento (migration 128): banner (capa horizontal) e a
  // galeria da empresa passam pelo mesmo sanitizador da foto do espaço.
  banner: { ladoMaximo: 1600, saida: 'jpeg' },
  galeria: { ladoMaximo: 1600, saida: 'jpeg' },
  espaco: { ladoMaximo: 1600, saida: 'jpeg' },
  // Consolidação (migration 129): até 4 fotos do ponto além da principal.
  'espaco-foto': { ladoMaximo: 1600, saida: 'jpeg' },
};
const LIMITE_GALERIA = 8;
const LIMITE_FOTOS_ESPACO = 4;
// Só o que a Mostraí grava para uma loja é apagado — nunca um caminho qualquer.
const CAMINHO_DA_IMAGEM = /^lojas\/loja-(\d+)-(?:logo|banner|galeria|espaco-\d+(?:-foto)?)(?:-\d+)?\.(?:jpg|png|webp)$/;
const COLUNA_DA_IMAGEM = { logo: 'logo_url', banner: 'banner_url' };

function caminhoDaImagem(url) {
  const semQuery = String(url || '').split('?')[0];
  const arquivo = /(loja-\d+-[a-z0-9-]+\.(?:jpg|png|webp))$/.exec(semQuery)?.[1];
  return arquivo ? `lojas/${arquivo}` : null;
}

async function removerImagemDaLoja(lojaId, url) {
  const caminho = caminhoDaImagem(url);
  const m = caminho && CAMINHO_DA_IMAGEM.exec(caminho);
  if (!m || Number(m[1]) !== Number(lojaId)) return false;
  return require('../lib/ffmpeg').removerDoStorage(caminho);
}

async function gravarImagem(alvo, ids, buffer, { daDona = false } = {}) {
  const { tipoDaImagem, EXTENSAO } = require('../lib/imagem');
  const tipo = tipoDaImagem(buffer);
  if (!tipo) throw new ErroLoja('envie uma imagem (JPG, PNG ou WebP)');
  // Confere o dono ANTES de subir: espaço de outra loja não deixa arquivo
  // órfão no Storage.
  const daLoja = alvo !== 'espaco' && alvo !== 'espaco-foto';
  const { rows: existe } = daLoja
    ? await pool.query(
        'SELECT id, status, logo_url, banner_url, galeria_urls, alteracao_pendente FROM lojas WHERE id = $1',
        [ids.lojaId],
      )
    : await pool.query('SELECT id, foto_url, fotos_urls FROM lojas_espacos WHERE id = $1 AND loja_id = $2', [
        ids.espacoId,
        ids.lojaId,
      ]);
  if (!existe[0]) throw new ErroLoja(daLoja ? 'loja não encontrada' : 'espaço não encontrado', 404);
  if (alvo === 'galeria' && (existe[0].galeria_urls || []).length >= LIMITE_GALERIA) {
    throw new ErroLoja(`a galeria tem até ${LIMITE_GALERIA} fotos — remova uma antes`, 409);
  }
  if (alvo === 'espaco-foto' && (existe[0].fotos_urls || []).length >= LIMITE_FOTOS_ESPACO) {
    throw new ErroLoja(`o ponto tem até ${LIMITE_FOTOS_ESPACO} fotos extras — remova uma antes`, 409);
  }
  const ffmpeg = require('../lib/ffmpeg');
  const config = IMAGEM_WEB[alvo];
  const saida = config.saida || (tipo === 'image/jpeg' ? 'jpeg' : 'png');
  let pronta;
  try {
    pronta = await ffmpeg.prepararImagemWeb(buffer, { ladoMaximo: config.ladoMaximo, saida });
  } catch (err) {
    if (err.status === 400) throw new ErroLoja(err.message);
    if (err.status === 503) throw new ErroLoja(err.message, 503);
    throw err;
  }
  const ext = EXTENSAO[pronta.contentType];
  const coluna = COLUNA_DA_IMAGEM[alvo];
  const emRevisao = Boolean(coluna) && daDona && STATUS_COM_CURADORIA.includes(existe[0].status);
  const caminho =
    alvo === 'espaco'
      ? `lojas/loja-${ids.lojaId}-espaco-${ids.espacoId}.${ext}`
      : alvo === 'espaco-foto'
        ? `lojas/loja-${ids.lojaId}-espaco-${ids.espacoId}-foto-${Date.now()}.${ext}`
        : alvo === 'galeria' || emRevisao
          ? `lojas/loja-${ids.lojaId}-${alvo}-${Date.now()}.${ext}`
          : `lojas/loja-${ids.lojaId}-${alvo}.${ext}`;
  let url;
  try {
    url = await ffmpeg.subirParaStorage(pronta.buffer, caminho, pronta.contentType);
  } catch {
    throw new ErroLoja('falha ao salvar a imagem', 502);
  }
  const final = `${url}?v=${Date.now()}`;

  if (alvo === 'galeria') {
    // Entra no fim da galeria, com o limite conferido de novo no próprio
    // UPDATE (dois envios ao mesmo tempo não passam de 8).
    const { rows: g } = await pool.query(
      `UPDATE lojas SET galeria_urls = galeria_urls || to_jsonb($2::text), atualizado_em = now()
        WHERE id = $1 AND jsonb_array_length(galeria_urls) < $3 RETURNING galeria_urls`,
      [ids.lojaId, final, LIMITE_GALERIA],
    );
    if (!g[0]) {
      await removerImagemDaLoja(ids.lojaId, final);
      throw new ErroLoja(`a galeria tem até ${LIMITE_GALERIA} fotos — remova uma antes`, 409);
    }
    return { url: final, galeria_urls: g[0].galeria_urls };
  }

  if (alvo === 'espaco-foto') {
    const { rows: f } = await pool.query(
      `UPDATE lojas_espacos SET fotos_urls = fotos_urls || to_jsonb($3::text), atualizado_em = now()
        WHERE id = $1 AND loja_id = $2 AND jsonb_array_length(fotos_urls) < $4 RETURNING fotos_urls`,
      [ids.espacoId, ids.lojaId, final, LIMITE_FOTOS_ESPACO],
    );
    if (!f[0]) {
      await removerImagemDaLoja(ids.lojaId, final);
      throw new ErroLoja(`o ponto tem até ${LIMITE_FOTOS_ESPACO} fotos extras — remova uma antes`, 409);
    }
    // Foto nova = o que a vitrine mostra mudou: nova aprovação, como a principal.
    const revisao = await invalidarAprovacao(pool, ids.lojaId, ids.espacoId, 'foto', ids.autor);
    if (revisao) await avisos.avisarEspacoNaFila(ids.espacoId);
    return { url: final, fotos_urls: f[0].fotos_urls, revisao_exigida: revisao };
  }

  const anterior = daLoja ? existe[0][coluna] : existe[0].foto_url;

  if (emRevisao) {
    // A imagem pública continua a aprovada; a nova entra no pedido de revisão.
    const pendenteAntes = existe[0].alteracao_pendente?.[coluna] || null;
    const loja = await emTransacao(async (db) => {
      const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [ids.lojaId]);
      return gravarAlteracaoPendente(db, rows[0], juntarAlteracao(rows[0], { [coluna]: final }), ids.autor);
    });
    if (pendenteAntes) await removerImagemDaLoja(ids.lojaId, pendenteAntes);
    await avisos.avisarPerfilPendente(loja);
    return { url: final, revisao_exigida: true, em_revisao: true };
  }

  const { rows } = daLoja
    ? await pool.query(`UPDATE lojas SET ${coluna} = $2, atualizado_em = now() WHERE id = $1 RETURNING id`, [
        ids.lojaId,
        final,
      ])
    : await pool.query(
        'UPDATE lojas_espacos SET foto_url = $3, atualizado_em = now() WHERE id = $1 AND loja_id = $2 RETURNING id',
        [ids.espacoId, ids.lojaId, final],
      );
  if (!rows[0]) throw new ErroLoja(daLoja ? 'loja não encontrada' : 'espaço não encontrado', 404);
  // Trocou de arquivo (outra extensão): o antigo sai do bucket. Mesmo caminho
  // = o upload já sobrescreveu.
  if (anterior && caminhoDaImagem(anterior) !== caminho) await removerImagemDaLoja(ids.lojaId, anterior);
  // Foto nova num espaço aprovado: nova aprovação (o que está na vitrine foi o aprovado).
  const revisao =
    alvo === 'espaco' ? await invalidarAprovacao(pool, ids.lojaId, ids.espacoId, 'foto', ids.autor) : false;
  if (revisao) await avisos.avisarEspacoNaFila(ids.espacoId);
  return { url: final, revisao_exigida: revisao };
}

// Tira uma foto da galeria (a dona, ou o Admin moderando): sai da lista e do
// bucket. URL que não está na galeria desta loja = 404, nada apagado.
async function removerDaGaleria(lojaId, url, autor) {
  const alvo = String(url || '');
  const { rows } = await pool.query(
    `UPDATE lojas SET galeria_urls = COALESCE((SELECT jsonb_agg(x) FROM jsonb_array_elements(galeria_urls) x
                                               WHERE x #>> '{}' <> $2), '[]'::jsonb),
            atualizado_em = now()
      WHERE id = $1 AND galeria_urls @> jsonb_build_array($2::text) RETURNING galeria_urls`,
    [lojaId, alvo],
  );
  if (!rows[0]) throw new ErroLoja('foto não encontrada na galeria', 404);
  await registrarEvento(pool, lojaId, 'galeria_foto_removida', {}, autor);
  await removerImagemDaLoja(lojaId, alvo);
  return { galeria_urls: rows[0].galeria_urls };
}

// Tira uma foto extra do ponto: sai da lista e do bucket (sem nova aprovação —
// tirar não põe nada novo na vitrine).
async function removerFotoDoEspaco(lojaId, espacoId, url, autor) {
  const alvo = String(url || '');
  const { rows } = await pool.query(
    `UPDATE lojas_espacos SET fotos_urls = COALESCE((SELECT jsonb_agg(x) FROM jsonb_array_elements(fotos_urls) x
                                                    WHERE x #>> '{}' <> $3), '[]'::jsonb),
            atualizado_em = now()
      WHERE id = $1 AND loja_id = $2 AND fotos_urls @> jsonb_build_array($3::text) RETURNING fotos_urls`,
    [espacoId, lojaId, alvo],
  );
  if (!rows[0]) throw new ErroLoja('foto não encontrada no ponto', 404);
  await registrarEvento(pool, lojaId, 'espaco_foto_removida', { espaco_id: espacoId }, autor);
  await removerImagemDaLoja(lojaId, alvo);
  return { fotos_urls: rows[0].fotos_urls };
}

// ------------------------------------------------------------------ formatos
// Pacotes/formatos de exibição de um espaço (migration 125): nome, duração
// (s), frequência (exibições por hora) e preço por período — ou "sob
// consulta". Até 20 por espaço. A dona só alcança os da própria loja.
const LIMITE_FORMATOS = 20;

function lerFormato(d) {
  const f = {
    nome: texto(d.nome, 'nome do formato', { min: 2, max: 80, obrigatorio: true }),
    duracao_segundos: inteiro(d.duracao_segundos, 'duração (segundos)', { min: 1, max: 3600 }),
    frequencia_exibicoes: inteiro(d.frequencia_exibicoes, 'exibições por hora', { min: 1, max: 10000 }),
    ordem: inteiro(d.ordem, 'ordem', { min: 0, max: 10000, padrao: 0 }),
    sob_consulta: d.sob_consulta === true || d.sob_consulta === 'true' || d.sob_consulta === 'on',
  };
  if (f.sob_consulta) {
    f.preco = null;
    f.periodo = null;
  } else {
    f.preco = decimal(d.preco, 'preço', { min: 0, max: 1e7 });
    f.periodo = d.periodo === undefined || d.periodo === null || d.periodo === '' ? null : d.periodo;
    if (f.periodo !== null && !PERIODOS.includes(f.periodo)) throw new ErroLoja('período: dia, semana ou mes');
    if (f.preco === null || f.periodo === null) {
      throw new ErroLoja('informe preço e período do formato, ou marque "sob consulta"');
    }
  }
  return f;
}

const COLUNAS_FORMATO = [
  'nome',
  'duracao_segundos',
  'frequencia_exibicoes',
  'periodo',
  'preco',
  'sob_consulta',
  'ordem',
];

const formatoPublico = (f) => ({
  id: f.id,
  nome: f.nome,
  duracao_segundos: f.duracao_segundos,
  frequencia_exibicoes: f.frequencia_exibicoes,
  periodo: f.periodo,
  preco: f.preco === null ? null : Number(f.preco),
  sob_consulta: f.sob_consulta,
  ordem: f.ordem,
});

async function formatosDosEspacos(ids, db = pool) {
  const mapa = new Map();
  if (!ids.length) return mapa;
  const { rows } = await db.query(
    'SELECT * FROM lojas_espacos_formatos WHERE espaco_id = ANY($1::int[]) ORDER BY espaco_id, ordem, id',
    [ids],
  );
  for (const f of rows) {
    if (!mapa.has(f.espaco_id)) mapa.set(f.espaco_id, []);
    mapa.get(f.espaco_id).push(formatoPublico(f));
  }
  return mapa;
}

async function criarFormato(lojaId, espacoId, dados, autor) {
  const f = lerFormato(dados);
  const r = await emTransacao(async (db) => {
    const { rows: e } = await db.query('SELECT id FROM lojas_espacos WHERE id = $1 AND loja_id = $2 FOR UPDATE', [
      espacoId,
      lojaId,
    ]);
    if (!e[0]) throw new ErroLoja('espaço não encontrado', 404);
    const { rows: n } = await db.query(
      'SELECT count(*)::int AS total FROM lojas_espacos_formatos WHERE espaco_id = $1',
      [espacoId],
    );
    if (n[0].total >= LIMITE_FORMATOS) throw new ErroLoja(`até ${LIMITE_FORMATOS} formatos por espaço`, 409);
    const { rows } = await db.query(
      `INSERT INTO lojas_espacos_formatos (espaco_id, ${COLUNAS_FORMATO.join(', ')})
       VALUES ($1, ${COLUNAS_FORMATO.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING *`,
      [espacoId, ...COLUNAS_FORMATO.map((c) => f[c])],
    );
    await registrarEvento(db, lojaId, 'formato_criado', { espaco_id: espacoId, formato_id: rows[0].id }, autor);
    const revisao = await invalidarAprovacao(db, lojaId, espacoId, 'formatos', autor);
    return { ...formatoPublico(rows[0]), revisao_exigida: revisao };
  });
  if (r.revisao_exigida) await avisos.avisarEspacoNaFila(espacoId);
  return r;
}

// Edição: o que não vier fica como está (o formato inteiro é conferido de novo).
async function atualizarFormato(lojaId, formatoId, dados, autor) {
  let espacoId = null;
  const r = await emTransacao(async (db) => {
    const { rows: atual } = await db.query(
      `SELECT f.* FROM lojas_espacos_formatos f JOIN lojas_espacos e ON e.id = f.espaco_id
        WHERE f.id = $1 AND e.loja_id = $2 FOR UPDATE OF f`,
      [formatoId, lojaId],
    );
    if (!atual[0]) throw new ErroLoja('formato não encontrado', 404);
    espacoId = atual[0].espaco_id;
    const f = lerFormato({ ...atual[0], ...dados });
    const mudou = COLUNAS_FORMATO.some((c) =>
      c === 'preco' ? !mesmoValor('preco', f[c], atual[0][c]) : (f[c] ?? null) !== (atual[0][c] ?? null),
    );
    const { rows } = await db.query(
      `UPDATE lojas_espacos_formatos SET ${COLUNAS_FORMATO.map((c, i) => `${c} = $${i + 2}`).join(', ')}, atualizado_em = now()
        WHERE id = $1 RETURNING *`,
      [formatoId, ...COLUNAS_FORMATO.map((c) => f[c])],
    );
    await registrarEvento(db, lojaId, 'formato_editado', { formato_id: formatoId }, autor);
    // Preço, duração ou nome do pacote mudou num espaço aprovado: nova aprovação.
    const revisao = mudou ? await invalidarAprovacao(db, lojaId, atual[0].espaco_id, 'formatos', autor) : false;
    return { ...formatoPublico(rows[0]), revisao_exigida: revisao };
  });
  if (r.revisao_exigida) await avisos.avisarEspacoNaFila(espacoId);
  return r;
}

// Formato é oferta, não histórico: sai de verdade. O pedido que já o citou
// guarda o nome (lojas_contatos.formato_nome) e perde só o vínculo.
async function removerFormato(lojaId, formatoId, autor) {
  let espacoId = null;
  const r = await emTransacao(async (db) => {
    const { rows } = await db.query(
      `DELETE FROM lojas_espacos_formatos f USING lojas_espacos e
        WHERE f.id = $1 AND e.id = f.espaco_id AND e.loja_id = $2 RETURNING f.id, f.espaco_id`,
      [formatoId, lojaId],
    );
    if (!rows[0]) throw new ErroLoja('formato não encontrado', 404);
    espacoId = rows[0].espaco_id;
    await registrarEvento(
      db,
      lojaId,
      'formato_removido',
      { formato_id: formatoId, espaco_id: rows[0].espaco_id },
      autor,
    );
    const revisao = await invalidarAprovacao(db, lojaId, rows[0].espaco_id, 'formatos', autor);
    return { ok: true, revisao_exigida: revisao };
  });
  if (r.revisao_exigida) await avisos.avisarEspacoNaFila(espacoId);
  return r;
}

// ------------------------------------------------------------------ vitrine
// ------------------------------------------------------------------ categorias da loja
// Migration 130 (pedido do dono de 03/12/2026): cada loja cria as próprias
// categorias para organizar os pontos ("Painel de LED", "Outdoor beira de
// pista", "Lona"...). O `tipo` do espaço continua sendo do sistema (filtro
// comum da vitrine); a categoria é da loja. Não passa pela curadoria — como a
// galeria —, mas o nome é texto limpo (sem HTML) e o Admin pode excluir uma
// categoria imprópria. Excluir nunca apaga espaço: ele fica "Sem categoria".
const LIMITE_CATEGORIAS = 30;

function lerNomeDaCategoria(v) {
  const t = String(v ?? '')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) throw new ErroLoja('nome da categoria é obrigatório');
  if (/[<>]/.test(t)) throw new ErroLoja('nome da categoria: sem HTML — os sinais < e > não valem');
  if (t.length < 2 || t.length > 60) throw new ErroLoja('nome da categoria: entre 2 e 60 caracteres');
  return t;
}
function slugDaCategoria(nome) {
  const s = nome
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  if (!s) throw new ErroLoja('nome da categoria: use letras ou números');
  return s;
}
const ERRO_CATEGORIA_REPETIDA = () => new ErroLoja('a loja já tem uma categoria com esse nome', 409);

// As categorias da loja, com quantos espaços cada uma tem (todos os que
// apontam para ela — os que ficariam "Sem categoria" se ela fosse excluída).
async function listarCategorias(lojaId, db = pool) {
  const { rows } = await db.query(
    `SELECT c.id, c.nome, c.slug, c.ordem, c.criado_em, c.atualizado_em,
            (SELECT count(*)::int FROM lojas_espacos e WHERE e.categoria_id = c.id) AS total_espacos
       FROM lojas_categorias c WHERE c.loja_id = $1 ORDER BY c.ordem, lower(c.nome), c.id`,
    [lojaId],
  );
  return rows;
}

async function criarCategoria(lojaId, dados, autor) {
  const nome = lerNomeDaCategoria(dados.nome);
  const s = slugDaCategoria(nome);
  const ordemPedida = dados.ordem === undefined ? null : inteiro(dados.ordem, 'ordem', { min: 0, max: 10000 });
  return emTransacao(async (db) => {
    // A linha da loja travada: duas criações ao mesmo tempo não passam juntas do limite.
    const { rows: loja } = await db.query('SELECT id FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    if (!loja[0]) throw new ErroLoja('loja não encontrada', 404);
    const { rows: conta } = await db.query(
      'SELECT count(*)::int AS total, COALESCE(max(ordem) + 1, 0) AS proxima FROM lojas_categorias WHERE loja_id = $1',
      [lojaId],
    );
    if (conta[0].total >= LIMITE_CATEGORIAS) {
      throw new ErroLoja(`até ${LIMITE_CATEGORIAS} categorias por loja — exclua uma antes de criar outra`, 409);
    }
    const ordem = ordemPedida ?? Math.min(conta[0].proxima, 10000);
    try {
      const { rows } = await db.query(
        `INSERT INTO lojas_categorias (loja_id, nome, slug, ordem) VALUES ($1, $2, $3, $4)
         RETURNING id, nome, slug, ordem, criado_em, atualizado_em`,
        [lojaId, nome, s, ordem],
      );
      await registrarEvento(db, lojaId, 'categoria_criada', { categoria_id: rows[0].id, nome }, autor);
      return { ...rows[0], total_espacos: 0 };
    } catch (err) {
      if (unicoViolado(err)) throw ERRO_CATEGORIA_REPETIDA();
      throw err;
    }
  });
}

// Renomear e/ou reordenar. Só a categoria da própria loja (outra loja = 404).
async function atualizarCategoria(lojaId, categoriaId, dados, autor) {
  const mudanca = {};
  if (dados.nome !== undefined) {
    mudanca.nome = lerNomeDaCategoria(dados.nome);
    mudanca.slug = slugDaCategoria(mudanca.nome);
  }
  if (dados.ordem !== undefined) mudanca.ordem = inteiro(dados.ordem, 'ordem', { min: 0, max: 10000, padrao: 0 });
  const campos = Object.keys(mudanca);
  if (!campos.length) throw new ErroLoja('nada para alterar (nome ou ordem)');
  return emTransacao(async (db) => {
    try {
      const { rows } = await db.query(
        `UPDATE lojas_categorias SET ${campos.map((c, i) => `${c} = $${i + 3}`).join(', ')}, atualizado_em = now()
          WHERE id = $1 AND loja_id = $2 RETURNING id, nome, slug, ordem, criado_em, atualizado_em`,
        [categoriaId, lojaId, ...campos.map((c) => mudanca[c])],
      );
      if (!rows[0]) throw new ErroLoja('categoria não encontrada', 404);
      await registrarEvento(db, lojaId, 'categoria_editada', { categoria_id: categoriaId, campos }, autor);
      const { rows: n } = await db.query('SELECT count(*)::int AS total FROM lojas_espacos WHERE categoria_id = $1', [
        categoriaId,
      ]);
      return { ...rows[0], total_espacos: n[0].total };
    } catch (err) {
      if (unicoViolado(err)) throw ERRO_CATEGORIA_REPETIDA();
      throw err;
    }
  });
}

// Excluir: os espaços ficam, "Sem categoria" (ON DELETE SET NULL da
// migration 130). A resposta diz quantos ficaram sem categoria.
async function removerCategoria(lojaId, categoriaId, autor) {
  return emTransacao(async (db) => {
    const { rows } = await db.query('SELECT id, nome FROM lojas_categorias WHERE id = $1 AND loja_id = $2 FOR UPDATE', [
      categoriaId,
      lojaId,
    ]);
    if (!rows[0]) throw new ErroLoja('categoria não encontrada', 404);
    const { rows: n } = await db.query('SELECT count(*)::int AS total FROM lojas_espacos WHERE categoria_id = $1', [
      categoriaId,
    ]);
    await db.query('DELETE FROM lojas_categorias WHERE id = $1 AND loja_id = $2', [categoriaId, lojaId]);
    await registrarEvento(
      db,
      lojaId,
      'categoria_excluida',
      { categoria_id: categoriaId, nome: rows[0].nome, espacos_sem_categoria: n[0].total },
      autor,
    );
    return { removida: true, id: categoriaId, espacos_sem_categoria: n[0].total };
  });
}

// O `categoria_id` que veio no corpo do espaço: vazio = "Sem categoria";
// senão, precisa ser categoria da MESMA loja (o banco confere de novo pela
// chave composta). Travada para leitura: não some no meio do cadastro.
async function categoriaDaLoja(db, lojaId, v) {
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ErroLoja('categoria inválida');
  const { rows } = await db.query('SELECT id FROM lojas_categorias WHERE id = $1 AND loja_id = $2 FOR SHARE', [
    n,
    lojaId,
  ]);
  if (!rows[0]) throw new ErroLoja('categoria não encontrada nesta loja');
  return n;
}
// A categoria de um espaço como objeto ({ id, nome, slug }) ou null.
async function categoriaDoEspaco(db, categoriaId) {
  if (!categoriaId) return null;
  const { rows } = await db.query('SELECT id, nome, slug FROM lojas_categorias WHERE id = $1', [categoriaId]);
  return rows[0] || null;
}

// A categoria nas consultas públicas: o JOIN e o objeto (nome e slug, sem id).
const JOIN_CATEGORIA = 'LEFT JOIN lojas_categorias c ON c.id = e.categoria_id';
const CATEGORIA_PUBLICA = `CASE WHEN c.id IS NULL THEN NULL
  ELSE json_build_object('nome', c.nome, 'slug', c.slug) END AS categoria`;

// As categorias que aparecem como filtro na página da loja: só as que têm
// espaço na lista mostrada, na ordem da loja, com a contagem.
async function categoriasComEspacos(lojaId, espacos, db = pool) {
  const { rows } = await db.query(
    'SELECT nome, slug FROM lojas_categorias WHERE loja_id = $1 ORDER BY ordem, lower(nome), id',
    [lojaId],
  );
  return rows
    .map((c) => ({ ...c, total: espacos.filter((e) => e.categoria?.slug === c.slug).length }))
    .filter((c) => c.total > 0);
}

// O que a vitrine mostra de uma loja e de um espaço: nada de documento,
// razão social, conta, assinatura ou valores do contrato.
// Nível de destaque da loja na vitrine: o do contrato em curso (0 sem
// contrato — por taxa). Migration 128.
const DESTAQUE_SQL = (l) =>
  `COALESCE((SELECT max(sa.nivel_destaque) FROM assinaturas_loja sa WHERE sa.loja_id = ${l}.id AND sa.status = 'ativa'), 0)`;
const LOJA_PUBLICA = `l.slug, l.nome, l.cidade, l.uf, l.descricao, l.logo_url, l.cor_primaria, l.telefone, l.email,
  l.banner_url, l.cor_secundaria, l.categoria, l.subcategoria, l.whatsapp, l.horario_funcionamento, l.horarios_especiais,
  l.instagram_url, l.facebook_url, l.tiktok_url, l.site_url, l.endereco, l.latitude, l.longitude, l.galeria_urls,
  l.seo_titulo, l.seo_descricao, ${DESTAQUE_SQL('l')} AS nivel_destaque`;
// O que a página pública recebe da loja: coordenadas como número e o selo do plano.
const lojaParaPublico = (l) => ({
  ...l,
  latitude: l.latitude === null || l.latitude === undefined ? null : Number(l.latitude),
  longitude: l.longitude === null || l.longitude === undefined ? null : Number(l.longitude),
  nivel_destaque: Number(l.nivel_destaque || 0),
  selo: SELO_DO_DESTAQUE[Number(l.nivel_destaque || 0)] ?? null,
});
const ESPACO_PUBLICO = `e.slug, e.nome, e.tipo, e.descricao, e.endereco, e.bairro, e.cidade, e.uf, e.latitude, e.longitude,
  e.medidas, e.fluxo_estimado_mensal, e.preco, e.periodo_preco, e.foto_url, e.disponibilidade, e.beneficios,
  e.nota_media, e.avaliacoes_total, e.duracao_anuncio, e.horario_exibicao, e.whatsapp, e.fotos_urls`;
// O card da vitrine (consolidação, 03/12/2026): foto, nome, localização
// (bairro, cidade, UF), o resumo de duração e horários, o preço médio (ou
// "Sob consulta"), disponibilidade, estrelas e a identidade da loja. O resto
// mora na página do ponto. Cidade, UF e tipo também servem aos filtros.
const ESPACO_CARTAO = `e.slug, e.nome, e.tipo, e.bairro, e.cidade, e.uf, e.foto_url, e.disponibilidade, e.nota_media,
  e.avaliacoes_total, e.duracao_anuncio, e.horario_exibicao, e.preco, e.periodo_preco`;
// Pedido repetido (mesmo e-mail e mensagem para a mesma loja) dentro desta
// janela é tratado como envio duplicado — o anti-spam que não guarda IP.
const JANELA_DUPLICADO_MIN = 10;

// Nota da vitrine: sem avaliação aprovada, a nota inicial é 5,0 e o espaço é
// "Novo" (decisão do dono de 30/11/2026); com avaliação, a média real.
const NOTA_INICIAL = 5;
function comNota(r) {
  const { nota_media: media, avaliacoes_total: total, ...resto } = r;
  return {
    ...resto,
    nota: media === null || media === undefined ? NOTA_INICIAL : Number(media),
    avaliacoes_total: Number(total || 0),
    novo: !Number(total || 0),
  };
}

const publicoDoEspaco = (r) =>
  comNota({
    ...r,
    latitude: r.latitude === null ? null : Number(r.latitude),
    longitude: r.longitude === null ? null : Number(r.longitude),
    preco: r.preco === null ? null : Number(r.preco),
  });

// Vitrine com filtros (varredura de 30/11/2026): cidade e UF, tipo de mídia,
// disponibilidade (uma das 4, ou `com_vaga` = disponível ou parcialmente
// lotado), busca por nome do espaço, bairro, cidade ou loja, e ordem:
//   recentes  — os aprovados mais recentemente primeiro (padrão);
//   avaliados — maior média de avaliações APROVADAS (o "5,0 · Novo" sem
//               avaliação vai para o fim: não é nota de cliente);
//   cidade    — por cidade e loja.
const ORDENS_VITRINE = {
  recentes: 'e.aprovado_em DESC NULLS LAST, e.id DESC',
  avaliados: 'e.nota_media DESC NULLS LAST, e.avaliacoes_total DESC, e.aprovado_em DESC NULLS LAST, e.id DESC',
  cidade: 'e.cidade, l.nome, e.ordem, e.id',
};
const COM_VAGA = ['disponivel', 'parcialmente_lotado'];
const curinga = (t) => `%${String(t).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

async function vitrine(
  {
    cidade = null,
    uf: ufFiltro = null,
    tipo = null,
    disponibilidade = null,
    q = null,
    ordem = null,
    categoria = null,
  } = {},
  agora = new Date(),
) {
  const hoje = hojeComercial(agora);
  const c = texto(cidade, 'cidade', { max: 80 });
  const u = ufFiltro ? uf(ufFiltro) : null;
  if (tipo && !TIPOS_ESPACO.includes(tipo)) throw new ErroLoja('tipo inválido');
  if (disponibilidade && disponibilidade !== 'com_vaga' && !DISPONIBILIDADES.includes(disponibilidade)) {
    throw new ErroLoja('disponibilidade inválida');
  }
  const ordemSql = ORDENS_VITRINE[ordem || 'recentes'];
  if (!ordemSql) throw new ErroLoja(`ordem: ${Object.keys(ORDENS_VITRINE).join(', ')}`);
  const busca = texto(q, 'busca', { max: 80 });
  // Categoria criada pelas lojas (migration 130): pelo NOME, sem distinguir
  // maiúscula — "Outdoor de lona" de duas lojas é o mesmo filtro.
  const cat = texto(categoria, 'categoria', { max: 60 });
  const disp = !disponibilidade ? null : disponibilidade === 'com_vaga' ? COM_VAGA : [disponibilidade];
  const { rows } = await pool.query(
    `SELECT ${ESPACO_CARTAO}, ${CATEGORIA_PUBLICA}, l.slug AS loja_slug, l.nome AS loja_nome, l.logo_url AS loja_logo,
            ${DESTAQUE_SQL('l')} AS loja_destaque
       FROM lojas_espacos e JOIN lojas l ON l.id = e.loja_id ${JOIN_CATEGORIA}
      WHERE e.status = 'publicado' AND e.bloqueado_admin_em IS NULL AND ${visivelSql('l', '$1')}
        AND ($2::text IS NULL OR lower(e.cidade) = lower($2))
        AND ($3::text IS NULL OR e.tipo = $3)
        AND ($4::text IS NULL OR e.uf = $4)
        AND ($5::text[] IS NULL OR e.disponibilidade = ANY($5))
        AND ($6::text IS NULL OR e.nome ILIKE $6 OR e.bairro ILIKE $6 OR e.cidade ILIKE $6 OR l.nome ILIKE $6
             OR c.nome ILIKE $6)
        AND ($7::text IS NULL OR lower(c.nome) = lower($7))
      ORDER BY loja_destaque DESC, ${ordemSql}
      LIMIT 500`,
    [hoje, c, tipo || null, u, disp, busca ? curinga(busca) : null, cat],
  );
  // Plano da loja antes do critério escolhido (Pro → Essencial → Start → sem plano).
  return rows.map((r) => {
    const destaque = Number(r.loja_destaque || 0);
    return {
      ...comNota(r),
      preco: r.preco === null ? null : Number(r.preco),
      loja_destaque: destaque,
      loja_selo: SELO_DO_DESTAQUE[destaque] ?? null,
    };
  });
}

// As opções dos filtros: só o que existe na vitrine hoje (cidade com UF e
// quantos espaços, e os tipos com espaço).
async function filtrosDaVitrine(agora = new Date()) {
  const hoje = hojeComercial(agora);
  const base = `FROM lojas_espacos e JOIN lojas l ON l.id = e.loja_id ${JOIN_CATEGORIA}
     WHERE e.status = 'publicado' AND e.bloqueado_admin_em IS NULL AND ${visivelSql('l', '$1')}`;
  const [cidades, tipos, categorias] = await Promise.all([
    pool.query(
      `SELECT e.cidade, e.uf, count(*)::int AS total ${base} GROUP BY e.cidade, e.uf ORDER BY e.cidade, e.uf`,
      [hoje],
    ),
    pool.query(`SELECT e.tipo, count(*)::int AS total ${base} GROUP BY e.tipo ORDER BY e.tipo`, [hoje]),
    // As categorias das lojas, juntas pelo nome (sem distinguir maiúscula).
    pool.query(
      `SELECT min(c.nome) AS nome, count(*)::int AS total ${base} AND c.id IS NOT NULL
        GROUP BY lower(c.nome) ORDER BY total DESC, lower(min(c.nome)) LIMIT 60`,
      [hoje],
    ),
  ]);
  return { cidades: cidades.rows, tipos: tipos.rows, categorias: categorias.rows };
}

// As lojas na vitrine hoje, para o sitemap (só o endereço público).
async function lojasDoSitemap(agora = new Date()) {
  const { rows } = await pool.query(
    `SELECT l.slug FROM lojas l WHERE ${visivelSql('l', '$1')}
        AND EXISTS (SELECT 1 FROM lojas_espacos e WHERE e.loja_id = l.id AND e.status = 'publicado'
                      AND e.bloqueado_admin_em IS NULL)
      ORDER BY l.slug LIMIT 5000`,
    [hojeComercial(agora)],
  );
  return rows;
}

async function lojaVisivel(slugLoja, agora, db = pool) {
  const { rows } = await db.query(
    `SELECT l.id, ${LOJA_PUBLICA} FROM lojas l WHERE l.slug = $1 AND ${visivelSql('l', '$2')}`,
    [String(slugLoja ?? '').toLowerCase(), hojeComercial(agora)],
  );
  return rows[0] || null;
}

// A página da loja lista os espaços como cards (o detalhe é a página de cada um).
async function lojaPublica(slugLoja, agora = new Date()) {
  const loja = await lojaVisivel(slugLoja, agora);
  if (!loja) return null;
  const { rows: espacos } = await pool.query(
    `SELECT ${ESPACO_CARTAO}, ${CATEGORIA_PUBLICA} FROM lojas_espacos e ${JOIN_CATEGORIA}
      WHERE e.loja_id = $1 AND e.status = 'publicado' AND e.bloqueado_admin_em IS NULL ORDER BY e.ordem, e.id`,
    [loja.id],
  );
  const { id: _id, ...publica } = loja;
  return {
    ...lojaParaPublico(publica),
    avaliacao: await avaliacaoDaLoja(loja.id),
    // Os filtros da página (pílulas "Todos", "Painel de LED"...): só as
    // categorias com espaço na vitrine.
    categorias: await categoriasComEspacos(loja.id, espacos),
    espacos: espacos.map((e) => cartaoDoEspaco({ ...e, loja_slug: loja.slug, loja_logo: loja.logo_url })),
  };
}

// O card do ponto: nota (5,0 "Novo" sem avaliação) e preço como número.
const cartaoDoEspaco = (e) =>
  comNota({ ...e, preco: e.preco === null || e.preco === undefined ? null : Number(e.preco) });

// Avaliação da LOJA (o card da loja na página do ponto): a média das
// avaliações APROVADAS de todos os pontos publicados dela. Sem nenhuma, a
// mesma regra do ponto: 5,0 e "Nova".
async function avaliacaoDaLoja(lojaId, db = pool) {
  const { rows } = await db.query(
    `SELECT round(avg(a.nota)::numeric, 1) AS media, count(*)::int AS total
       FROM lojas_espacos_avaliacoes a JOIN lojas_espacos e ON e.id = a.espaco_id
      WHERE e.loja_id = $1 AND a.status = 'aprovada' AND e.status = 'publicado' AND e.bloqueado_admin_em IS NULL`,
    [lojaId],
  );
  const total = rows[0]?.total || 0;
  return { nota: total ? Number(rows[0].media) : NOTA_INICIAL, total, nova: !total };
}

// Pré-visualização da dona (aba 05): a página como fica, mesmo fora da
// vitrine, já com o que está em revisão (nome, contato, logo, banner,
// endereço) e com os espaços que ainda não foram publicados (marcados).
// Só a própria loja (a rota não recebe id).
async function previaDaDona(lojaId) {
  const { rows } = await pool.query(
    `SELECT l.id, l.status, l.alteracao_pendente, ${LOJA_PUBLICA} FROM lojas l WHERE l.id = $1`,
    [lojaId],
  );
  if (!rows[0]) return null;
  const { id, status, alteracao_pendente: pendente, ...publica } = rows[0];
  const pedido = pendente || {};
  const comPedido = { ...publica };
  for (const c of [...CAMPOS_PERFIL_CURADOS, ...IMAGENS_CURADAS]) if (c in pedido) comPedido[c] = pedido[c];
  const { rows: espacos } = await pool.query(
    `SELECT ${ESPACO_CARTAO}, ${CATEGORIA_PUBLICA}, e.status AS status_espaco FROM lojas_espacos e ${JOIN_CATEGORIA}
      WHERE e.loja_id = $1 AND e.status <> 'arquivado' ORDER BY e.ordem, e.id`,
    [id],
  );
  return {
    ...lojaParaPublico(comPedido),
    previa: true,
    status_loja: status,
    em_revisao: Object.keys(pedido),
    categorias: await categoriasComEspacos(id, espacos),
    espacos: espacos.map((e) => cartaoDoEspaco({ ...e, loja_slug: comPedido.slug, loja_logo: comPedido.logo_url })),
  };
}

// Página do espaço (/loja/<slug>/<espaco>): o espaço inteiro, os formatos e
// as avaliações APROVADAS (as 30 mais recentes). Só loja na vitrine e espaço
// publicado e sem bloqueio.
async function espacoPublico(slugLoja, slugEspaco, agora = new Date()) {
  const loja = await lojaVisivel(slugLoja, agora);
  if (!loja) return null;
  const { rows } = await pool.query(
    `SELECT e.id, ${ESPACO_PUBLICO}, ${CATEGORIA_PUBLICA} FROM lojas_espacos e ${JOIN_CATEGORIA}
      WHERE e.loja_id = $1 AND e.slug = $2 AND e.status = 'publicado' AND e.bloqueado_admin_em IS NULL`,
    [loja.id, String(slugEspaco ?? '').toLowerCase()],
  );
  if (!rows[0]) return null;
  const { id: espacoId, ...espaco } = rows[0];
  const [formatos, avaliacoes] = await Promise.all([
    formatosDosEspacos([espacoId]),
    pool.query(
      `SELECT nota, comentario, autor, criado_em FROM lojas_espacos_avaliacoes
        WHERE espaco_id = $1 AND status = 'aprovada' ORDER BY criado_em DESC, id DESC LIMIT 30`,
      [espacoId],
    ),
  ]);
  const { id: _id, ...publica } = loja;
  return {
    loja: { ...lojaParaPublico(publica), avaliacao: await avaliacaoDaLoja(loja.id) },
    espaco: {
      ...publicoDoEspaco(espaco),
      // O WhatsApp do botão "Falar no WhatsApp": o do ponto, ou o da loja.
      whatsapp_contato: espaco.whatsapp || loja.whatsapp || null,
      formatos: formatos.get(espacoId) || [],
    },
    avaliacoes: avaliacoes.rows,
  };
}

// Contato pela vitrine: só para loja visível e espaço publicado dela. O
// formato (opcional) precisa ser do espaço escolhido.
async function registrarContato(slugLoja, dados, agora = new Date()) {
  const loja = await lojaVisivel(slugLoja, agora);
  if (!loja) throw new ErroLoja('loja não encontrada', 404);
  const lojaId = loja.id;
  let espacoId = null;
  let formato = null;
  if (dados.espaco) {
    const { rows: e } = await pool.query(
      "SELECT id FROM lojas_espacos WHERE loja_id = $1 AND slug = $2 AND status = 'publicado' AND bloqueado_admin_em IS NULL",
      [lojaId, String(dados.espaco).toLowerCase()],
    );
    if (!e[0]) throw new ErroLoja('espaço não encontrado', 404);
    espacoId = e[0].id;
  }
  if (dados.formato !== undefined && dados.formato !== null && dados.formato !== '') {
    if (!espacoId) throw new ErroLoja('escolha o espaço do formato');
    const formatoId = inteiro(dados.formato, 'formato', { min: 1, max: 2147483647 });
    const { rows: f } = await pool.query(
      'SELECT id, nome FROM lojas_espacos_formatos WHERE id = $1 AND espaco_id = $2',
      [formatoId, espacoId],
    );
    if (!f[0]) throw new ErroLoja('formato não encontrado', 404);
    formato = f[0];
  }
  const nome = texto(dados.nome, 'nome', { min: 2, max: 120, obrigatorio: true });
  const mail = email(dados.email, { obrigatorio: true });
  const mensagem = texto(dados.mensagem, 'mensagem', { min: 1, max: 2000, obrigatorio: true });
  const { rows: repetido } = await pool.query(
    `SELECT 1 FROM lojas_contatos
      WHERE loja_id = $1 AND lower(email) = lower($2) AND mensagem = $3
        AND criado_em > now() - make_interval(mins => $4)`,
    [lojaId, mail, mensagem, JANELA_DUPLICADO_MIN],
  );
  if (repetido[0]) throw new ErroLoja('este pedido já foi enviado — a loja responde no contato que você informou', 409);
  const { rows: c } = await pool.query(
    `INSERT INTO lojas_contatos (loja_id, espaco_id, nome, email, telefone, mensagem, periodo_desejado, formato_id, formato_nome)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, criado_em`,
    [
      lojaId,
      espacoId,
      nome,
      mail,
      telefone(dados.telefone),
      mensagem,
      texto(dados.periodo_desejado, 'período desejado', { max: 120 }),
      formato?.id ?? null,
      formato?.nome ?? null,
    ],
  );
  // A dona fica sabendo na hora (o lead é relido do banco no envio).
  await avisos.avisarLead(lojaId, c[0].id);
  return c[0];
}

// ------------------------------------------------------------------ avaliações
// Qualquer visitante avalia um espaço publicado (o limitador por IP fica na
// rota). Entra como `pendente`: só a aprovação do Admin a põe na página e na
// média do espaço (cache `nota_media`/`avaliacoes_total`, recalculado na mesma
// transação da moderação).
async function registrarAvaliacao(slugLoja, slugEspaco, dados, agora = new Date()) {
  const nota = inteiro(dados.nota, 'nota', { min: 1, max: 5 });
  if (nota === null) throw new ErroLoja('dê uma nota de 1 a 5');
  const autorNome = texto(dados.autor, 'nome', { min: 2, max: 80, obrigatorio: true });
  const comentario = texto(dados.comentario, 'comentário', { max: 1000 });
  const loja = await lojaVisivel(slugLoja, agora);
  if (!loja) throw new ErroLoja('loja não encontrada', 404);
  const { rows: e } = await pool.query(
    "SELECT id FROM lojas_espacos WHERE loja_id = $1 AND slug = $2 AND status = 'publicado' AND bloqueado_admin_em IS NULL",
    [loja.id, String(slugEspaco ?? '').toLowerCase()],
  );
  if (!e[0]) throw new ErroLoja('espaço não encontrado', 404);
  const { rows: repetida } = await pool.query(
    `SELECT 1 FROM lojas_espacos_avaliacoes
      WHERE espaco_id = $1 AND lower(autor) = lower($2) AND criado_em > now() - interval '24 hours'`,
    [e[0].id, autorNome],
  );
  if (repetida[0]) throw new ErroLoja('você já avaliou este espaço hoje — obrigado!', 409);
  const { rows } = await pool.query(
    `INSERT INTO lojas_espacos_avaliacoes (espaco_id, nota, comentario, autor) VALUES ($1, $2, $3, $4)
     RETURNING id, status, criado_em`,
    [e[0].id, nota, comentario, autorNome],
  );
  return rows[0];
}

async function recalcularNota(db, espacoId) {
  await db.query(
    `UPDATE lojas_espacos SET
       nota_media = (SELECT round(avg(nota)::numeric, 1) FROM lojas_espacos_avaliacoes WHERE espaco_id = $1 AND status = 'aprovada'),
       avaliacoes_total = (SELECT count(*) FROM lojas_espacos_avaliacoes WHERE espaco_id = $1 AND status = 'aprovada')
     WHERE id = $1`,
    [espacoId],
  );
}

const STATUS_AVALIACAO = ['pendente', 'aprovada', 'recusada'];

async function avaliacoesParaModeracao({ status = 'pendente' } = {}) {
  if (status && !STATUS_AVALIACAO.includes(status)) throw new ErroLoja('status: pendente, aprovada ou recusada');
  const { rows } = await pool.query(
    `SELECT a.id, a.nota, a.comentario, a.autor, a.status, a.moderada_em, a.moderada_por, a.criado_em,
            e.id AS espaco_id, e.slug AS espaco_slug, e.nome AS espaco_nome, l.id AS loja_id, l.slug AS loja_slug, l.nome AS loja_nome
       FROM lojas_espacos_avaliacoes a JOIN lojas_espacos e ON e.id = a.espaco_id JOIN lojas l ON l.id = e.loja_id
      WHERE ($1::text IS NULL OR a.status = $1)
      ORDER BY a.criado_em DESC, a.id DESC LIMIT 300`,
    [status || null],
  );
  return rows;
}

// Aprovar ou recusar (inclusive voltar atrás numa já moderada). A média do
// espaço muda junto, na mesma transação.
async function moderarAvaliacao(avaliacaoId, acao, autor) {
  const novo = { aprovar: 'aprovada', recusar: 'recusada' }[acao];
  if (!novo) throw new ErroLoja('ação: aprovar ou recusar');
  return emTransacao(async (db) => {
    const { rows } = await db.query(
      `UPDATE lojas_espacos_avaliacoes SET status = $2, moderada_em = now(), moderada_por = $3
        WHERE id = $1 RETURNING id, espaco_id, status`,
      [avaliacaoId, novo, String(autor?.operador || 'admin').slice(0, 200)],
    );
    if (!rows[0]) throw new ErroLoja('avaliação não encontrada', 404);
    await recalcularNota(db, rows[0].espaco_id);
    const { rows: e } = await db.query(
      'SELECT loja_id, nota_media, avaliacoes_total FROM lojas_espacos WHERE id = $1',
      [rows[0].espaco_id],
    );
    await registrarEvento(
      db,
      e[0].loja_id,
      `avaliacao_${novo}`,
      { avaliacao_id: rows[0].id, espaco_id: rows[0].espaco_id },
      autor,
    );
    return { ...rows[0], ...comNota({ nota_media: e[0].nota_media, avaliacoes_total: e[0].avaliacoes_total }) };
  });
}

// ------------------------------------------------------------------ candidatura
// A empresa se candidata pela própria conta (formulário "Criar minha loja"):
// a loja nasce em `rascunho`, marcada como candidatura, com o endereço
// sugerido a partir do nome — e SEM o papel 'loja' (o painel só abre na
// aprovação). O Admin confirma o endereço, escolhe o plano e aprova: ativa,
// papel e contrato numa transação só.
function slugSugerido(nome) {
  const base = String(nome || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 34)
    .replace(/-+$/g, '');
  return base.length >= 2 ? base : 'loja';
}

async function slugLivre(db, base) {
  for (let n = 1; n <= 50; n++) {
    const candidato = n === 1 ? base : `${base}-${n}`;
    const { rows } = await db.query('SELECT 1 FROM lojas WHERE slug = $1', [candidato]);
    if (!rows[0]) return candidato;
  }
  throw new ErroLoja('não foi possível sugerir um endereço — fale com a Mostraí', 409);
}

// Modelo comercial único (consolidação, 03/12/2026): a candidatura escolhe
// um dos planos mensais públicos (Start, Essencial, Pro) — `plano_loja_id` —
// e a modalidade é a mensal. `modalidade` sem plano é o caminho antigo, que o
// repositório ainda aceita (lojas e testes anteriores); a rota pública só
// aceita o plano (src/lojas/routes.js).
async function candidatarLoja(contaId, dados) {
  const l = lerLoja(dados);
  let modalidade = dados.modalidade;
  let planoSolicitado = null;
  if (dados.plano_loja_id !== undefined && dados.plano_loja_id !== null && dados.plano_loja_id !== '') {
    const { rows } = await pool.query("SELECT id FROM planos_loja WHERE id = $1 AND ativo AND modalidade = 'mensal'", [
      String(dados.plano_loja_id),
    ]);
    if (!rows[0]) throw new ErroLoja('escolha um dos planos: Start, Essencial ou Pro');
    planoSolicitado = rows[0].id;
    modalidade = 'mensal';
  }
  if (!MODALIDADES_LOJA.includes(modalidade)) {
    throw new ErroLoja('escolha a modalidade: por taxa, contrato mensal ou contrato anual');
  }
  if (!l.documento) throw new ErroLoja('CNPJ ou CPF é obrigatório');
  // Empresa (CNPJ) informa a razão social; pessoa física (CPF) não precisa.
  if (l.documento.length === 14 && !l.razao_social) throw new ErroLoja('razão social é obrigatória para CNPJ');
  if (!l.telefone && !l.whatsapp) throw new ErroLoja('WhatsApp ou telefone é obrigatório');
  if (!l.cidade) throw new ErroLoja('cidade é obrigatória');
  if (!l.uf) throw new ErroLoja('UF é obrigatória');
  const loja = await emTransacao(async (db) => {
    const { rows: conta } = await db.query(
      'SELECT id, excluido_em, suspenso, conta_propria FROM anunciantes WHERE id = $1 FOR UPDATE',
      [contaId],
    );
    if (!conta[0] || conta[0].excluido_em) throw new ErroLoja('conta não encontrada', 404);
    if (conta[0].suspenso || conta[0].conta_propria) throw new ErroLoja('esta conta não pode abrir loja', 403);
    const { rows: ja } = await db.query('SELECT id FROM lojas WHERE conta_id = $1', [contaId]);
    if (ja[0]) throw new ErroLoja('esta conta já tem uma loja ou uma candidatura', 409);
    const s = await slugLivre(db, slugSugerido(l.nome));
    const { rows } = await db.query(
      `INSERT INTO lojas (conta_id, slug, ${COLUNAS_LOJA.join(', ')}, candidatura_em, modalidade_solicitada, plano_solicitado)
       VALUES ($1, $2, ${COLUNAS_LOJA.map((_, i) => `$${i + 3}`).join(', ')}, now(), $${COLUNAS_LOJA.length + 3},
               $${COLUNAS_LOJA.length + 4})
       RETURNING *`,
      [contaId, s, ...COLUNAS_LOJA.map((c) => l[c]), modalidade, planoSolicitado],
    );
    // Sem dado cadastral no histórico (ele é imutável e a recusa anonimiza).
    await registrarEvento(
      db,
      rows[0].id,
      'candidatura_recebida',
      { modalidade, plano: planoSolicitado },
      { operador: `conta:${contaId}` },
    );
    return rows[0];
  });
  await avisos.avisarCandidatura(loja.id);
  return loja;
}

// Conta única (Etapa 1 de refinamento): o formulário "Criar minha loja" já
// vem com o que a conta tem. Documento só se o dígito confere.
async function sugestaoDaConta(contaId) {
  const { rows } = await pool.query(
    'SELECT nome_empresa, cpf_cnpj, contato_telefone, contato_email, cidade, uf FROM anunciantes WHERE id = $1',
    [contaId],
  );
  const c = rows[0];
  if (!c) return null;
  const { validarCpfOuCnpj, formatar } = require('../br/documento');
  const tel = soDigitos(c.contato_telefone);
  return {
    nome: c.nome_empresa || null,
    documento: c.cpf_cnpj && !validarCpfOuCnpj(c.cpf_cnpj) ? formatar(c.cpf_cnpj) : null,
    telefone: tel && tel.length >= 10 && tel.length <= 11 ? tel : null,
    email: c.contato_email && !/\.invalid$/.test(c.contato_email) ? c.contato_email : null,
    cidade: c.cidade || null,
    uf: c.uf || null,
  };
}

// O que a conta vê da própria candidatura (a página "Criar minha loja").
async function candidaturaDaConta(contaId) {
  const { rows } = await pool.query(
    `SELECT l.id, l.slug, l.nome, l.status, l.motivo_status, l.candidatura_em, l.recusada_em,
            l.modalidade_solicitada, l.modalidade, l.plano_solicitado, p.nome AS plano_solicitado_nome,
            ('loja' = ANY(a.papeis)) AS aprovada
       FROM lojas l JOIN anunciantes a ON a.id = l.conta_id
       LEFT JOIN planos_loja p ON p.id = l.plano_solicitado WHERE l.conta_id = $1`,
    [contaId],
  );
  return rows[0] || null;
}

async function candidaturasPendentes() {
  const { rows } = await pool.query(
    `SELECT l.*, a.nome_empresa AS conta_nome, a.contato_email AS conta_email
       FROM lojas l JOIN anunciantes a ON a.id = l.conta_id
      WHERE l.status = 'rascunho' AND l.candidatura_em IS NOT NULL
      ORDER BY l.candidatura_em, l.id`,
  );
  return rows;
}

async function candidaturaPendente(db, lojaId) {
  const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
  if (!rows[0]) throw new ErroLoja('loja não encontrada', 404);
  if (rows[0].candidatura_em === null || rows[0].status !== 'rascunho') {
    throw new ErroLoja('esta loja não é uma candidatura pendente', 409);
  }
  return rows[0];
}

// Aprovação comercial (migration 126) de uma loja em rascunho — candidatura
// ou criada pela Mostraí. Numa transação: confirma (ou troca) o endereço,
// fixa a modalidade e as condições, dá o papel 'loja' à conta e:
//   taxa          → ativa na hora (percentual da Mostraí definido aqui);
//   mensal/anual  → cria o contrato do plano e fica em `aguardando_pagamento`
//                   até o primeiro pagamento registrado (registrarPagamento).
// Qualquer falha desfaz tudo.
async function aprovarLoja(lojaId, dados, autor, agora = new Date()) {
  const r = await emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM lojas WHERE id = $1 FOR UPDATE', [lojaId]);
    const loja = rows[0];
    if (!loja) throw new ErroLoja('loja não encontrada', 404);
    if (loja.status !== 'rascunho') throw new ErroLoja('só loja em rascunho é aprovada', 409);
    const modalidade = dados.modalidade || loja.modalidade_solicitada;
    if (!MODALIDADES_LOJA.includes(modalidade)) throw new ErroLoja('modalidade: taxa, mensal ou anual');
    const s = dados.slug === undefined || dados.slug === null || dados.slug === '' ? loja.slug : slug(dados.slug);
    if (s !== loja.slug) {
      try {
        await db.query('UPDATE lojas SET slug = $2, atualizado_em = now() WHERE id = $1', [lojaId, s]);
      } catch (err) {
        if (unicoViolado(err)) throw new ErroLoja('esse endereço já é de outra loja', 409);
        throw err;
      }
    }
    let assinatura = null;
    let status;
    let percentual = null;
    let planoId = null;
    if (modalidade === 'taxa') {
      percentual = lerPercentual(dados.taxa_percentual);
      if (percentual === null) throw new ErroLoja('informe o percentual da Mostraí (modalidade por taxa)');
      await db.query("UPDATE lojas SET modalidade = 'taxa', taxa_percentual = $2 WHERE id = $1", [lojaId, percentual]);
      status = 'ativa';
    } else {
      // O plano que a dona escolheu na candidatura vale, a menos que o Admin troque.
      planoId = dados.plano_loja_id || loja.plano_solicitado;
      if (!planoId) throw new ErroLoja('escolha o plano de loja');
      const { rows: plano } = await db.query('SELECT modalidade, dias_teste FROM planos_loja WHERE id = $1', [planoId]);
      if (!plano[0]) throw new ErroLoja('plano de loja não encontrado', 404);
      if (plano[0].modalidade !== modalidade) {
        throw new ErroLoja(`o plano escolhido é ${plano[0].modalidade} e a modalidade aprovada é ${modalidade}`, 409);
      }
      await db.query('UPDATE lojas SET modalidade = $2, taxa_percentual = NULL WHERE id = $1', [lojaId, modalidade]);
      // Plano com teste grátis (migration 129): a loja entra na vitrine já na
      // aprovação, e o teste corre a partir dela. Sem teste: o gate antigo,
      // aguardando o primeiro pagamento.
      status = plano[0].dias_teste > 0 ? 'ativa' : 'aguardando_pagamento';
    }
    await trocarStatus(db, lojaId, 'rascunho', status, null, autor);
    if (modalidade !== 'taxa') {
      // Contrato novo = cartão (modelo único): o id do Checkout nasce já na
      // aprovação, com ou sem dias de teste no plano.
      assinatura = await criarAssinatura(lojaId, { plano_loja_id: planoId, inicio: dados.inicio }, autor, agora, db, {
        cartao: true,
      });
    }
    await require('../conta/modos').adicionarPapel(loja.conta_id, 'loja', db);
    await registrarEvento(
      db,
      lojaId,
      'loja_aprovada',
      {
        slug: s,
        candidatura: Boolean(loja.candidatura_em),
        modalidade,
        modalidade_solicitada: loja.modalidade_solicitada,
        taxa_percentual: percentual,
        assinatura_id: assinatura?.id ?? null,
      },
      autor,
    );
    return { loja_id: lojaId, slug: s, modalidade, status, taxa_percentual: percentual, assinatura };
  });
  await avisos.avisarAprovada(lojaId);
  return r;
}
// Nome antigo (a fila de candidaturas usa o mesmo passo).
const aprovarCandidatura = aprovarLoja;

async function recusarCandidatura(lojaId, motivo, autor) {
  const m = texto(motivo, 'motivo', { min: 3, max: 300, obrigatorio: true });
  const r = await emTransacao(async (db) => {
    await candidaturaPendente(db, lojaId);
    await mudarStatus(lojaId, 'encerrada', m, autor, db);
    await db.query('UPDATE lojas SET recusada_em = now() WHERE id = $1', [lojaId]);
    await registrarEvento(db, lojaId, 'candidatura_recusada', {}, autor);
    return { loja_id: lojaId, status: 'encerrada' };
  });
  await avisos.avisarRecusada(lojaId);
  return r;
}

async function filasDoAdmin() {
  const { rows } = await pool.query(
    `SELECT (SELECT count(*)::int FROM lojas WHERE status = 'rascunho' AND candidatura_em IS NOT NULL) AS lojas_candidaturas,
            (SELECT count(*)::int FROM lojas_espacos WHERE status = 'pendente_aprovacao') AS lojas_espacos_pendentes,
            (SELECT count(*)::int FROM lojas_espacos_avaliacoes WHERE status = 'pendente') AS lojas_avaliacoes,
            (SELECT count(*)::int FROM lojas WHERE alteracao_pendente IS NOT NULL AND anonimizada_em IS NULL)
              AS lojas_perfis_pendentes`,
  );
  return rows[0];
}

async function statusDaLoja(lojaId) {
  const { rows } = await pool.query('SELECT status FROM lojas WHERE id = $1', [lojaId]);
  return rows[0]?.status ?? null;
}

// A conta só alcança o painel da loja com o papel 'loja' — candidatura ainda
// não aprovada (ou recusada) não entra.
async function lojaDaDona(contaId) {
  const { rows } = await pool.query(
    `SELECT l.id FROM lojas l JOIN anunciantes a ON a.id = l.conta_id
      WHERE l.conta_id = $1 AND 'loja' = ANY(a.papeis)`,
    [contaId],
  );
  return rows[0]?.id ?? null;
}

async function contatosDaLoja(lojaId) {
  const { rows } = await pool.query(
    `SELECT c.id, c.nome, c.email, c.telefone, c.mensagem, c.periodo_desejado, c.lido_em, c.respondido_em, c.criado_em,
            c.formato_nome, e.slug AS espaco_slug, e.nome AS espaco_nome
       FROM lojas_contatos c LEFT JOIN lojas_espacos e ON e.id = c.espaco_id
      WHERE c.loja_id = $1 ORDER BY c.criado_em DESC, c.id DESC`,
    [lojaId],
  );
  return rows;
}

async function marcarContatoLido(lojaId, contatoId) {
  const { rows } = await pool.query(
    'UPDATE lojas_contatos SET lido_em = COALESCE(lido_em, now()) WHERE id = $1 AND loja_id = $2 RETURNING id, lido_em',
    [contatoId, lojaId],
  );
  if (!rows[0]) throw new ErroLoja('contato não encontrado', 404);
  return rows[0];
}

// Respondido também é lido.
async function marcarContatoRespondido(lojaId, contatoId) {
  const { rows } = await pool.query(
    `UPDATE lojas_contatos SET lido_em = COALESCE(lido_em, now()), respondido_em = COALESCE(respondido_em, now())
      WHERE id = $1 AND loja_id = $2 RETURNING id, lido_em, respondido_em`,
    [contatoId, lojaId],
  );
  if (!rows[0]) throw new ErroLoja('contato não encontrado', 404);
  return rows[0];
}

// ------------------------------------------------------------------ retenção
// LGPD (docs/inventario-de-dados.md): o contato recebido pela vitrine é dado
// de quem escreveu e fica 12 meses — depois sai, lido ou não. Expurgo de
// hora em hora, no mesmo arranjo das filas da Mostraí (webhook-inbox, outbox).
// ------------------------------------------------------------------ métricas (plano Pro)
// Consolidação (migration 129): visualizações da página da loja e de cada
// ponto, e cliques no "Falar no WhatsApp", somados por dia. Só contadores —
// sem IP, sem cookie, sem identificar quem viu. Conta para toda loja na
// vitrine; o painel mostra só para o Pro. Guardadas por 13 meses.
const TIPOS_METRICA = { visualizacao: 'visualizacoes', whatsapp: 'cliques_whatsapp' };
const RETENCAO_METRICAS_DIAS = 400;

async function registrarMetrica(slugLoja, slugEspaco, tipo, agora = new Date()) {
  const coluna = TIPOS_METRICA[tipo];
  if (!coluna) throw new ErroLoja('métrica inválida');
  const loja = await lojaVisivel(slugLoja, agora);
  if (!loja) return false;
  let espacoId = null;
  if (slugEspaco) {
    const { rows } = await pool.query(
      "SELECT id FROM lojas_espacos WHERE loja_id = $1 AND slug = $2 AND status = 'publicado' AND bloqueado_admin_em IS NULL",
      [loja.id, String(slugEspaco).toLowerCase()],
    );
    if (!rows[0]) return false;
    espacoId = rows[0].id;
  }
  await pool.query(
    `INSERT INTO lojas_metricas_dia (loja_id, espaco_id, dia, ${coluna}) VALUES ($1, $2, $3, 1)
     ON CONFLICT (loja_id, dia, (COALESCE(espaco_id, 0))) DO UPDATE SET ${coluna} = lojas_metricas_dia.${coluna} + 1`,
    [loja.id, espacoId, hojeComercial(agora)],
  );
  return true;
}

// O painel do Pro: os últimos N dias (loja e pontos somados, e por ponto).
async function metricasDaLoja(lojaId, dias = 30, agora = new Date()) {
  const desde = somarDias(hojeComercial(agora), -(dias - 1));
  const [porDia, porPonto] = await Promise.all([
    pool.query(
      `SELECT dia::text AS dia, sum(visualizacoes)::int AS visualizacoes, sum(cliques_whatsapp)::int AS cliques_whatsapp
         FROM lojas_metricas_dia WHERE loja_id = $1 AND dia >= $2::date GROUP BY dia ORDER BY dia`,
      [lojaId, desde],
    ),
    pool.query(
      `SELECT e.slug, e.nome, COALESCE(sum(m.visualizacoes), 0)::int AS visualizacoes,
              COALESCE(sum(m.cliques_whatsapp), 0)::int AS cliques_whatsapp
         FROM lojas_espacos e
         LEFT JOIN lojas_metricas_dia m ON m.espaco_id = e.id AND m.dia >= $2::date
        WHERE e.loja_id = $1 AND e.status <> 'arquivado'
        GROUP BY e.id ORDER BY visualizacoes DESC, e.ordem, e.id`,
      [lojaId, desde],
    ),
  ]);
  const total = porDia.rows.reduce(
    (t, d) => ({
      visualizacoes: t.visualizacoes + d.visualizacoes,
      cliques_whatsapp: t.cliques_whatsapp + d.cliques_whatsapp,
    }),
    { visualizacoes: 0, cliques_whatsapp: 0 },
  );
  return { desde, dias, total, por_dia: porDia.rows, por_ponto: porPonto.rows };
}

async function expurgarMetricasAntigas(agora = new Date()) {
  const { rowCount } = await pool.query('DELETE FROM lojas_metricas_dia WHERE dia < $1::date', [
    somarDias(hojeComercial(agora), -RETENCAO_METRICAS_DIAS),
  ]);
  return rowCount;
}

const RETENCAO_CONTATOS_MESES = 12;

async function expurgarContatosAntigos() {
  const { rowCount } = await pool.query(
    `DELETE FROM lojas_contatos WHERE criado_em < now() - make_interval(months => $1)`,
    [RETENCAO_CONTATOS_MESES],
  );
  return rowCount;
}

// Candidatura recusada (migration 125): o cadastro da empresa (nome, CNPJ ou
// CPF, telefone, e-mail, descrição, endereço público) fica 6 meses — o mesmo
// prazo da candidatura de ponto recusada — e então é anonimizado. A linha
// fica (o histórico da loja é imutável e aponta para ela); a conta não muda.
const RETENCAO_RECUSA_MESES = 6;

async function anonimizarCandidaturasRecusadas() {
  const { rowCount } = await pool.query(
    `UPDATE lojas SET nome = 'Candidatura recusada', slug = 'recusada-' || id, razao_social = NULL, documento = NULL,
            email = NULL, telefone = NULL, descricao = '', logo_url = NULL, cor_primaria = NULL, motivo_status = NULL,
            whatsapp = NULL, banner_url = NULL, categoria = NULL, subcategoria = NULL, horario_funcionamento = NULL,
            horarios_especiais = NULL, instagram_url = NULL, facebook_url = NULL, tiktok_url = NULL, site_url = NULL,
            cor_secundaria = NULL, seo_titulo = NULL, seo_descricao = NULL, endereco = NULL, latitude = NULL,
            longitude = NULL, galeria_urls = '[]'::jsonb,
            atualizado_em = now()
      WHERE recusada_em < now() - make_interval(months => $1) AND slug <> 'recusada-' || id`,
    [RETENCAO_RECUSA_MESES],
  );
  return rowCount;
}

// Avaliação recusada pelo Admin não aparece em lugar nenhum; sai em 6 meses.
async function expurgarAvaliacoesRecusadas() {
  const { rowCount } = await pool.query(
    `DELETE FROM lojas_espacos_avaliacoes
      WHERE status = 'recusada' AND moderada_em < now() - make_interval(months => $1)`,
    [RETENCAO_RECUSA_MESES],
  );
  return rowCount;
}

// ------------------------------------------------------------------ LGPD: exclusão da conta
// Decisão fechada do dono (01/12/2026). Quando a conta dona da loja pede a
// exclusão, a loja sai NA HORA — não espera os 60 dias da anonimização da
// conta (src/titular/repository.js), porque o que ela tem é público:
//   apagado já   — nome fantasia, descrição, telefone e e-mail públicos,
//                  cidade, cor, logo (do bucket também), os espaços com as
//                  fotos (do bucket também), formatos, avaliações e os pedidos
//                  de orçamento recebidos (dado de terceiros que só existia
//                  para esta loja), e os e-mails da loja ainda na fila;
//   5 anos       — razão social/nome civil e CPF/CNPJ, com os contratos e
//                  pagamentos que apontam para a loja (obrigação fiscal), sem
//                  nada público; depois, expurgados (expurgarFiscalVencido).
//                  Loja que nunca teve contrato não tem obrigação fiscal: o
//                  documento sai junto, na hora.
// O contrato em curso é cancelado (a cobrança da loja é registrada à mão pela
// Mostraí — não há cobrança automática a desligar). A linha da loja fica: o
// histórico (lojas_eventos) é imutável e aponta para ela.
const ANOS_GUARDA_FISCAL = 5;
const MOTIVO_EXCLUSAO = 'conta excluída pelo titular';

async function anonimizarLojaDaConta(contaId, agora = new Date()) {
  const imagens = [];
  const noCheckout = [];
  const r = await emTransacao(async (db) => {
    const { rows } = await db.query('SELECT * FROM lojas WHERE conta_id = $1 FOR UPDATE', [contaId]);
    const loja = rows[0];
    if (!loja || loja.anonimizada_em) return null;
    const { rows: espacos } = await db.query('SELECT id, foto_url, fotos_urls FROM lojas_espacos WHERE loja_id = $1', [
      loja.id,
    ]);
    const ids = espacos.map((e) => e.id);
    imagens.push(
      loja.logo_url,
      loja.banner_url,
      loja.alteracao_pendente?.logo_url,
      loja.alteracao_pendente?.banner_url,
      ...(loja.galeria_urls || []),
      ...espacos.map((e) => e.foto_url),
      ...espacos.flatMap((e) => e.fotos_urls || []),
    );
    const contatos = await db.query('DELETE FROM lojas_contatos WHERE loja_id = $1', [loja.id]);
    const avaliacoes = await db.query('DELETE FROM lojas_espacos_avaliacoes WHERE espaco_id = ANY($1::int[])', [ids]);
    await db.query('DELETE FROM lojas_espacos_formatos WHERE espaco_id = ANY($1::int[])', [ids]);
    // Métricas (só contadores) saem com a loja.
    await db.query('DELETE FROM lojas_metricas_dia WHERE loja_id = $1', [loja.id]);
    await db.query('DELETE FROM lojas_espacos WHERE loja_id = $1', [loja.id]);
    // As categorias são texto da loja (migration 130): saem com os espaços.
    await db.query('DELETE FROM lojas_categorias WHERE loja_id = $1', [loja.id]);
    const { rows: canceladas } = await db.query(
      `UPDATE assinaturas_loja SET status = 'cancelada', cancelada_em = now(), motivo_cancelamento = $2
        WHERE loja_id = $1 AND status = 'ativa'
        RETURNING id, checkout_id, checkout_documento, checkout_assinatura, renovacao_cancelada_em`,
      [loja.id, MOTIVO_EXCLUSAO],
    );
    // Assinatura viva no cartão: a cobrança recorrente para no Checkout,
    // depois do commit (a chamada não participa da transação).
    noCheckout.push(...canceladas.filter((a) => a.checkout_assinatura && !a.renovacao_cancelada_em));
    const { rows: contrato } = await db.query('SELECT 1 FROM assinaturas_loja WHERE loja_id = $1 LIMIT 1', [loja.id]);
    const guardaFiscal = Boolean(contrato[0]);
    const { rows: nova } = await db.query(
      `UPDATE lojas SET nome = 'Loja removida', slug = 'removida-' || id, email = NULL, telefone = NULL,
              descricao = '', logo_url = NULL, cor_primaria = NULL, cidade = NULL, uf = NULL,
              whatsapp = NULL, banner_url = NULL, categoria = NULL, subcategoria = NULL, horario_funcionamento = NULL,
              horarios_especiais = NULL, instagram_url = NULL, facebook_url = NULL, tiktok_url = NULL, site_url = NULL,
              cor_secundaria = NULL, seo_titulo = NULL, seo_descricao = NULL, endereco = NULL, latitude = NULL,
              longitude = NULL, galeria_urls = '[]'::jsonb,
              status = 'encerrada', motivo_status = $2,
              alteracao_pendente = NULL, alteracao_enviada_em = NULL, alteracao_motivo = NULL,
              razao_social = CASE WHEN $3 THEN razao_social ELSE NULL END,
              documento = CASE WHEN $3 THEN documento ELSE NULL END,
              anonimizada_em = now(),
              fiscal_ate = CASE WHEN $3 THEN ($4::date + make_interval(years => $5))::date ELSE NULL END,
              fiscal_expurgado_em = CASE WHEN $3 THEN NULL ELSE now() END,
              atualizado_em = now()
        WHERE id = $1 RETURNING id, fiscal_ate`,
      [loja.id, MOTIVO_EXCLUSAO, guardaFiscal, hojeComercial(agora), ANOS_GUARDA_FISCAL],
    );
    // Os e-mails da loja que ainda não saíram (aviso de lead, de contrato…).
    await db.query(
      `DELETE FROM email_outbox WHERE anunciante_id = $1 AND left(tipo, 5) = 'loja_'
          AND status IN ('na_fila', 'tentando_de_novo')`,
      [contaId],
    );
    // Sem dado pessoal no histórico (ele é imutável): só contagens e ids.
    await registrarEvento(
      db,
      loja.id,
      'loja_anonimizada',
      {
        de: loja.status,
        espacos: ids.length,
        contatos: contatos.rowCount,
        avaliacoes: avaliacoes.rowCount,
        assinaturas_canceladas: canceladas.map((a) => a.id),
        guarda_fiscal_ate: nova[0].fiscal_ate,
      },
      { operador: `conta:${contaId}` },
    );
    return { loja_id: loja.id, espacos: ids.length, fiscal_ate: nova[0].fiscal_ate };
  });
  // Fora da transação: o storage não participa dela (remover de novo é inofensivo).
  if (r) for (const url of imagens.filter(Boolean)) await removerImagemDaLoja(r.loja_id, url);
  for (const a of noCheckout) await require('./checkout').cancelarNoCheckout(a, r.loja_id, MOTIVO_EXCLUSAO);
  return r;
}

// Rede de segurança da rotina de hora em hora: conta excluída cuja loja ainda
// não foi anonimizada (a chamada na exclusão falhou, ou a conta foi excluída
// por outro caminho).
async function anonimizarLojasDeContasExcluidas(agora = new Date()) {
  const { rows } = await pool.query(
    `SELECT l.conta_id FROM lojas l JOIN anunciantes a ON a.id = l.conta_id
      WHERE a.excluido_em IS NOT NULL AND l.anonimizada_em IS NULL LIMIT 100`,
  );
  let n = 0;
  for (const { conta_id: contaId } of rows) if (await anonimizarLojaDaConta(contaId, agora)) n++;
  return n;
}

// Fim da guarda fiscal (5 anos): razão social e documento saem. Os contratos e
// pagamentos ficam como registro contábil da Mostraí, sem ninguém identificável
// pela loja (a conta já foi anonimizada pela regra dela).
async function expurgarFiscalVencido(agora = new Date()) {
  const { rows } = await pool.query(
    `UPDATE lojas SET razao_social = NULL, documento = NULL, fiscal_expurgado_em = now(), atualizado_em = now()
      WHERE fiscal_ate < $1::date AND fiscal_expurgado_em IS NULL RETURNING id`,
    [hojeComercial(agora)],
  );
  // O documento do pagador gravado do Checkout (migration 129) sai junto.
  if (rows.length) {
    await pool.query('UPDATE assinaturas_loja SET checkout_documento = NULL WHERE loja_id = ANY($1::int[])', [
      rows.map((l) => l.id),
    ]);
  }
  return rows.length;
}

async function rodarRetencao(agora = new Date()) {
  return {
    lojas_anonimizadas: await anonimizarLojasDeContasExcluidas(agora),
    contatos: await expurgarContatosAntigos(),
    candidaturas: await anonimizarCandidaturasRecusadas(),
    avaliacoes: await expurgarAvaliacoesRecusadas(),
    fiscal: await expurgarFiscalVencido(agora),
    metricas: await expurgarMetricasAntigas(agora),
    // Não é retenção, mas é a mesma volta de hora em hora: os avisos de
    // contrato (5 dias antes do fim e a saída da vitrine) — src/lojas/emails.js.
    contratos: await avisos.verificarContratos(agora),
    // Assinatura no cartão: o pagamento que o aviso do Checkout não trouxe.
    cartao: await require('./checkout').conciliar(agora),
  };
}

let timerRetencao = null;
function iniciarRetencao() {
  const rodar = () => rodarRetencao().catch((err) => console.error('retenção do Marketplace:', err.message));
  rodar();
  timerRetencao = setInterval(rodar, 60 * 60 * 1000);
  timerRetencao.unref();
}

module.exports = {
  LIMITE_CATEGORIAS,
  listarCategorias,
  criarCategoria,
  atualizarCategoria,
  removerCategoria,
  removerFotoDoEspaco,
  LIMITE_FOTOS_ESPACO,
  registrarMetrica,
  metricasDaLoja,
  avaliacaoDaLoja,
  emTransacao,
  registrarEvento,
  trocarStatus,
  assinaturaAtiva,
  contaDaLoja,
  trocarPlanoDaDona,
  assinarDeNovo,
  config,
  LIMITE_SEM_PLANO,
  LIMITE_GALERIA,
  planoDaLoja,
  listarPlanosPublicos,
  removerDaGaleria,
  previaDaDona,
  sugestaoDaConta,
  lojasDoSitemap,
  ANOS_GUARDA_FISCAL,
  CAMPOS_PERFIL_CURADOS,
  anonimizarLojaDaConta,
  anonimizarLojasDeContasExcluidas,
  expurgarFiscalVencido,
  perfisPendentes,
  revisarPerfil,
  caminhoDaImagem,
  MODALIDADES_LOJA,
  STATUS_ESPACO,
  CAMPOS_CRITICOS,
  fichaDaDona,
  semOperador,
  JANELA_DUPLICADO_MIN,
  aprovarLoja,
  condicoesComerciais,
  alterarCondicoes,
  revisarEspaco,
  espacosPendentes,
  filtrosDaVitrine,
  statusDaLoja,
  RETENCAO_CONTATOS_MESES,
  RETENCAO_RECUSA_MESES,
  DISPONIBILIDADES,
  NOTA_INICIAL,
  criarFormato,
  atualizarFormato,
  removerFormato,
  espacoPublico,
  registrarAvaliacao,
  avaliacoesParaModeracao,
  moderarAvaliacao,
  slugSugerido,
  candidatarLoja,
  candidaturaDaConta,
  candidaturasPendentes,
  filasDoAdmin,
  aprovarCandidatura,
  recusarCandidatura,
  lojaDaDona,
  anonimizarCandidaturasRecusadas,
  expurgarAvaliacoesRecusadas,
  rodarRetencao,
  historico,
  buscarContas,
  moderarEspaco,
  espacosParaModeracao,
  gravarImagem,
  marcarContatoRespondido,
  expurgarContatosAntigos,
  iniciarRetencao,
  ErroLoja,
  TIPOS_ESPACO,
  fimDoContrato,
  situacao,
  visivelSql,
  criarPlano,
  atualizarPlano,
  listarPlanos,
  criarLoja,
  atualizarLoja,
  mudarStatus,
  ficha,
  lojaDaConta,
  listarLojas,
  criarAssinatura,
  registrarPagamento,
  cancelarAssinatura,
  criarEspaco,
  atualizarEspaco,
  vitrine,
  lojaPublica,
  registrarContato,
  contatosDaLoja,
  marcarContatoLido,
};
