const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { operadorDaRequisicao } = require('../lib/operador');
const { limiteTentativas, limitePorBaldes } = require('../lib/limite-tentativas');
const { comSemTransformacao } = require('../lib/html-sem-transformacao');
const repo = require('./repository');
const checkout = require('./checkout');

// Marketplace de Lojas. Quatro portas:
//   /admin/lojas/*            Admin (já atrás do requireAdminSession de server.js)
//   /conta/loja/*             a conta dona da loja (sessão da Mostraí)
//   /marketplace/api/*        vitrine pública (só leitura + contato)
//   páginas                   /marketplace, /loja/<slug>, /anunciante/minha-loja
//
// DESLIGADO POR PADRÃO: sem MARKETPLACE_ATIVO=1 o router se retira inteiro
// (`next('router')`) e quem responde é o 404 do site — página para quem pediu
// página, JSON para a API —, como se nada disto existisse. O deploy não liga
// nada sozinho. A única exceção é GET /admin/marketplace/estado, que diz ao
// Admin se mostra o item "Lojas" no menu.

const router = express.Router();
const ativo = () => process.env.MARKETPLACE_ATIVO === '1';
const PREFIXOS = [
  '/admin/lojas',
  '/conta/loja',
  '/marketplace',
  '/loja',
  '/anunciante/minha-loja',
  '/anunciante/criar-loja',
  '/anunciante/api/minha-loja',
];
const coberto = (p) => PREFIXOS.some((x) => p === x || p.startsWith(`${x}/`));

router.get('/admin/marketplace/estado', (_req, res) => res.json({ ativo: ativo() }));
// A mesma pergunta para o site público (menu, Home): /admin passa pelo
// Cloudflare Access em produção e o visitante não chega lá.
router.get('/marketplace/api/estado', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ativo: ativo() });
});

router.use((req, _res, next) => {
  if (ativo() || !coberto(req.path)) return next();
  return next('router');
});

const id = (valor) => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new repo.ErroLoja('id inválido', 404);
  return n;
};
const autor = (req) => operadorDaRequisicao(req);

// Imagem (logo da loja, foto do espaço): até 5 MB, em memória — o tipo real
// é conferido pelos bytes em repo.gravarImagem.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const receberImagem = (req, res, next) =>
  upload.single('arquivo')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE')
      return res.status(413).json({ erro: 'imagem grande demais — o máximo é 5 MB' });
    if (err) return next(err);
    if (!req.file) return res.status(400).json({ erro: 'envie uma imagem (JPG, PNG ou WebP)' });
    next();
  });

// ------------------------------------------------------------------ Admin
router.get('/admin/lojas/planos', async (_req, res) => res.json(await repo.listarPlanos()));
router.post('/admin/lojas/planos', async (req, res) => res.status(201).json(await repo.criarPlano(req.body || {})));
router.patch('/admin/lojas/planos/:id', async (req, res) =>
  res.json(await repo.atualizarPlano(String(req.params.id), req.body || {})),
);
router.get('/admin/lojas/contas', async (req, res) => res.json(await repo.buscarContas(req.query.busca)));
router.get('/admin/lojas/espacos', async (_req, res) => res.json(await repo.espacosParaModeracao()));
// Curadoria individual (migration 126): a fila dos espaços enviados pelas
// lojas. Aprovar põe na vitrine; ajuste devolve à loja com o motivo.
router.get('/admin/lojas/espacos/pendentes', async (_req, res) => res.json(await repo.espacosPendentes()));
router.post('/admin/lojas/espacos/:espaco/revisao', async (req, res) =>
  res.json(
    await repo.revisarEspaco(id(req.params.espaco), { acao: req.body?.acao, motivo: req.body?.motivo }, autor(req)),
  ),
);
// Curadoria do perfil (migration 127): loja aprovada que mudou nome fantasia,
// logo ou contato público. Aprovar aplica; recusar descarta, com motivo.
router.get('/admin/lojas/perfis/pendentes', async (_req, res) => res.json(await repo.perfisPendentes()));
router.post('/admin/lojas/:id/perfil/revisao', async (req, res) =>
  res.json(await repo.revisarPerfil(id(req.params.id), { acao: req.body?.acao, motivo: req.body?.motivo }, autor(req))),
);

// Candidaturas (migrations 125 e 126): a fila do Admin. Aprovar = confirmar o
// endereço e a modalidade (taxa com o percentual da Mostraí, ou mensal/anual
// com o plano) — papel 'loja', status e contrato numa transação; no contrato a
// loja espera o pagamento. Recusar encerra a candidatura, com motivo.
// Contadores do menu do Admin (a fila das candidaturas e a das avaliações):
// o módulo Lojas busca os próprios, sem mexer no /admin/resumo da Core.
router.get('/admin/lojas/filas', async (_req, res) => res.json(await repo.filasDoAdmin()));
router.get('/admin/lojas/candidaturas', async (_req, res) => res.json(await repo.candidaturasPendentes()));
const dadosDaAprovacao = (b = {}) => ({
  slug: b.slug,
  modalidade: b.modalidade,
  taxa_percentual: b.taxa_percentual,
  plano_loja_id: b.plano_loja_id,
  inicio: b.inicio,
});
// Modelo comercial único (consolidação, 03/12/2026): contratação nova é só
// pelos planos mensais no cartão. "Por taxa" e "Anual+" seguem valendo para
// as lojas que já estão neles (o repositório e o banco aceitam), mas a
// aprovação pelo Admin não abre loja nova neles.
function soPlanoMensal(b = {}) {
  if (b.modalidade && b.modalidade !== 'mensal') {
    throw new repo.ErroLoja('contratação nova é só pelos planos mensais (Start, Essencial ou Pro)');
  }
  return { ...dadosDaAprovacao(b), modalidade: 'mensal' };
}
router.post('/admin/lojas/candidaturas/:id/aprovar', async (req, res) =>
  res.json(await repo.aprovarLoja(id(req.params.id), soPlanoMensal(req.body), autor(req))),
);
router.post('/admin/lojas/candidaturas/:id/recusar', async (req, res) =>
  res.json(await repo.recusarCandidatura(id(req.params.id), req.body?.motivo, autor(req))),
);

// Avaliações dos espaços: entram pendentes; só a aprovada aparece e conta na média.
router.get('/admin/lojas/avaliacoes', async (req, res) =>
  res.json(await repo.avaliacoesParaModeracao({ status: req.query.status ?? 'pendente' })),
);
router.post('/admin/lojas/avaliacoes/:id/moderacao', async (req, res) =>
  res.json(await repo.moderarAvaliacao(id(req.params.id), req.body?.acao, autor(req))),
);

router.get('/admin/lojas', async (_req, res) => res.json(await repo.listarLojas()));
router.post('/admin/lojas', async (req, res) => res.status(201).json(await repo.criarLoja(req.body || {}, autor(req))));
router.get('/admin/lojas/:id', async (req, res) => {
  const f = await repo.ficha(id(req.params.id));
  if (!f) return res.status(404).json({ erro: 'loja não encontrada' });
  res.json({ ...f, historico: await repo.historico(f.id) });
});
router.patch('/admin/lojas/:id', async (req, res) =>
  res.json(await repo.atualizarLoja(id(req.params.id), req.body || {}, autor(req))),
);
// Encerrar a loja para também a cobrança no cartão — no Checkout PRIMEIRO
// (falhou = nada muda e o Admin vê o erro).
router.post('/admin/lojas/:id/status', async (req, res) => {
  const lojaId = id(req.params.id);
  if (req.body?.status === 'encerrada') await pararCobrancaNoCartao(lojaId, autor(req), 'loja encerrada pela Mostraí');
  res.json(await repo.mudarStatus(lojaId, req.body?.status, req.body?.motivo, autor(req)));
});
async function pararCobrancaNoCartao(lojaId, quem, motivo) {
  const a = await repo.assinaturaAtiva(lojaId);
  if (!a?.checkout_assinatura || a.renovacao_cancelada_em) return;
  const { rows } = await require('../db/pool').query('SELECT documento FROM lojas WHERE id = $1', [lojaId]);
  if (!checkout.configurado()) throw new repo.ErroLoja('o Checkout está indisponível — tente de novo', 503);
  await checkout.cancelarNaFonte({ ...a, documento: rows[0]?.documento });
  await checkout.marcarRenovacaoCancelada(a.id, quem, motivo);
}
// A mesma aprovação para a loja criada pela Mostraí ("Nova loja"), na ficha.
router.post('/admin/lojas/:id/aprovar', async (req, res) =>
  res.json(await repo.aprovarLoja(id(req.params.id), soPlanoMensal(req.body), autor(req))),
);
// Condições comerciais de uma loja já aprovada (percentual da taxa ou modalidade).
router.post('/admin/lojas/:id/condicoes', async (req, res) =>
  res.json(
    await repo.alterarCondicoes(
      id(req.params.id),
      { modalidade: req.body?.modalidade, taxa_percentual: req.body?.taxa_percentual },
      autor(req),
    ),
  ),
);
router.post('/admin/lojas/:id/logo', receberImagem, async (req, res) =>
  res.json(await repo.gravarImagem('logo', { lojaId: id(req.params.id) }, req.file.buffer)),
);
// Banner (capa) e galeria pelo Admin: direto, sem a fila de revisão. A
// galeria da dona vai direto para a página; o Admin modera tirando a foto.
router.post('/admin/lojas/:id/banner', receberImagem, async (req, res) =>
  res.json(await repo.gravarImagem('banner', { lojaId: id(req.params.id) }, req.file.buffer)),
);
router.delete('/admin/lojas/:id/galeria', async (req, res) =>
  res.json(await repo.removerDaGaleria(id(req.params.id), req.body?.url, autor(req))),
);
router.post('/admin/lojas/:id/assinaturas', async (req, res) =>
  res.status(201).json(await repo.criarAssinatura(id(req.params.id), req.body || {}, autor(req))),
);
router.post('/admin/lojas/assinaturas/:id/pagamentos', async (req, res) =>
  res.status(201).json(await repo.registrarPagamento(id(req.params.id), req.body || {}, autor(req))),
);
router.post('/admin/lojas/assinaturas/:id/cancelar', async (req, res) => {
  const assinaturaId = id(req.params.id);
  // Assinatura viva no cartão: a cobrança para no Checkout antes.
  const { rows } = await require('../db/pool').query('SELECT loja_id FROM assinaturas_loja WHERE id = $1', [
    assinaturaId,
  ]);
  if (rows[0]) await pararCobrancaNoCartao(rows[0].loja_id, autor(req), 'assinatura cancelada pela Mostraí');
  res.json(await repo.cancelarAssinatura(assinaturaId, req.body?.motivo, autor(req)));
});
// Categorias de uma loja (migration 130): o Admin vê, renomeia e exclui uma
// categoria imprópria — a categoria não passa pela curadoria prévia.
router.get('/admin/lojas/:id/categorias', async (req, res) => res.json(await repo.listarCategorias(id(req.params.id))));
router.patch('/admin/lojas/:id/categorias/:categoria', async (req, res) =>
  res.json(await repo.atualizarCategoria(id(req.params.id), id(req.params.categoria), req.body || {}, autor(req))),
);
router.delete('/admin/lojas/:id/categorias/:categoria', async (req, res) =>
  res.json(await repo.removerCategoria(id(req.params.id), id(req.params.categoria), autor(req))),
);
router.get('/admin/lojas/:id/contatos', async (req, res) => res.json(await repo.contatosDaLoja(id(req.params.id))));
// Moderação: bloquear tira da vitrine e trava a republicação pela dona;
// liberar destrava (o espaço segue pausado até ela publicar).
router.post('/admin/lojas/:id/espacos/:espaco/moderacao', async (req, res) =>
  res.json(
    await repo.moderarEspaco(
      id(req.params.id),
      id(req.params.espaco),
      { acao: req.body?.acao, motivo: req.body?.motivo },
      autor(req),
    ),
  ),
);

// ------------------------------------------------------------------ dona da loja
// A conta logada só alcança a PRÓPRIA loja (uma por conta): nenhum id de
// loja vem da requisição.
async function exigirDonaDaLoja(req, res, next) {
  if (!req.session?.anuncianteId) return res.status(401).json({ erro: 'não autenticado' });
  const lojaId = await repo.lojaDaDona(req.session.anuncianteId);
  if (!lojaId) {
    // Candidatura ainda sem aprovação (sem o papel 'loja'): o painel não abre.
    const cand = await repo.candidaturaDaConta(req.session.anuncianteId);
    if (cand) return res.status(403).json({ erro: 'candidatura em análise pela Mostraí', candidatura: cand.status });
    return res.status(404).json({ erro: 'esta conta não tem loja' });
  }
  req.lojaId = lojaId;
  next();
}
const autorDaConta = (req) => ({ operador: `conta:${req.session.anuncianteId}`, operadorAccess: null });

// Gate de pagamento (migration 126): no contrato, a configuração da loja
// (perfil, logo, espaços, formatos, fotos) abre depois do primeiro pagamento.
// Loja encerrada também não se edita. Ler continua livre.
async function exigirConfiguravel(req, res, next) {
  const status = await repo.statusDaLoja(req.lojaId);
  if (status === 'aguardando_pagamento') {
    return res.status(409).json({
      erro: 'a configuração da loja abre depois da confirmação do pagamento pela Mostraí',
      status,
    });
  }
  if (status === 'encerrada') return res.status(409).json({ erro: 'loja encerrada', status });
  next();
}
const dona = [exigirDonaDaLoja, exigirConfiguravel];

// Candidatura pela própria conta ("Criar minha loja"). Sem o papel ainda.
const exigirConta = (req, res, next) =>
  req.session?.anuncianteId ? next() : res.status(401).json({ erro: 'não autenticado' });
// Conta única: sem candidatura ainda, a resposta traz a `sugestao` (o que a
// conta já tem) para o formulário vir preenchido.
router.get('/conta/loja/candidatura', exigirConta, async (req, res) => {
  const candidatura = await repo.candidaturaDaConta(req.session.anuncianteId);
  res.json({ candidatura, sugestao: candidatura ? null : await repo.sugestaoDaConta(req.session.anuncianteId) });
});
// Modelo comercial único: a candidatura escolhe um dos planos mensais (Start,
// Essencial, Pro). "Por taxa" e "Anual+" não entram em loja nova.
router.post('/conta/loja/candidatura', exigirConta, limiteTentativas, async (req, res) => {
  const { modalidade: _m, ...dados } = req.body || {};
  if (!dados.plano_loja_id) throw new repo.ErroLoja('escolha um dos planos: Start, Essencial ou Pro');
  const loja = await repo.candidatarLoja(req.session.anuncianteId, dados);
  res.status(201).json({ id: loja.id, slug: loja.slug, status: loja.status });
});

router.get('/conta/loja', exigirDonaDaLoja, async (req, res) => res.json(await repo.fichaDaDona(req.lojaId)));
router.patch('/conta/loja', dona, async (req, res) =>
  res.json(await repo.atualizarLoja(req.lojaId, req.body || {}, autorDaConta(req), { soVitrine: true })),
);
// Banner (capa horizontal, aba 01): como a logo — loja aprovada manda para a
// revisão. Galeria (aba 03): até 8 fotos, sem revisão prévia.
router.post('/conta/loja/banner', dona, receberImagem, async (req, res) =>
  res.json(
    await repo.gravarImagem('banner', { lojaId: req.lojaId, autor: autorDaConta(req) }, req.file.buffer, {
      daDona: true,
    }),
  ),
);
router.post('/conta/loja/galeria', dona, receberImagem, async (req, res) =>
  res
    .status(201)
    .json(await repo.gravarImagem('galeria', { lojaId: req.lojaId, autor: autorDaConta(req) }, req.file.buffer)),
);
router.delete('/conta/loja/galeria', dona, async (req, res) =>
  res.json(await repo.removerDaGaleria(req.lojaId, req.body?.url, autorDaConta(req))),
);
// Pré-visualização (aba 05): a página pública como fica, com o que está em
// revisão — mesmo antes do pagamento (ler é livre; o gate só trava configurar).
router.get('/conta/loja/previa', exigirDonaDaLoja, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await repo.previaDaDona(req.lojaId));
});
router.post('/conta/loja/logo', dona, receberImagem, async (req, res) =>
  res.json(
    await repo.gravarImagem('logo', { lojaId: req.lojaId, autor: autorDaConta(req) }, req.file.buffer, {
      daDona: true,
    }),
  ),
);
router.post('/conta/loja/espacos', dona, async (req, res) =>
  res.status(201).json(repo.semOperador(await repo.criarEspaco(req.lojaId, req.body || {}, autorDaConta(req)))),
);
router.patch('/conta/loja/espacos/:espaco', dona, async (req, res) =>
  res.json(
    repo.semOperador(await repo.atualizarEspaco(req.lojaId, id(req.params.espaco), req.body || {}, autorDaConta(req))),
  ),
);
router.post('/conta/loja/espacos/:espaco/foto', dona, receberImagem, async (req, res) =>
  res.json(
    await repo.gravarImagem(
      'espaco',
      { lojaId: req.lojaId, espacoId: id(req.params.espaco), autor: autorDaConta(req) },
      req.file.buffer,
    ),
  ),
);
// Categorias da própria loja (migration 130). Dois endereços para a mesma
// rota: /conta/loja/* é o padrão do painel; /anunciante/api/minha-loja/* é o
// nome pedido pelo dono (03/12/2026). Ler é livre (como a ficha); criar,
// renomear, reordenar e excluir passam pelo gate de configuração.
const CATEGORIAS = ['/conta/loja/categorias', '/anunciante/api/minha-loja/categorias'];
const CATEGORIA = CATEGORIAS.map((p) => `${p}/:categoria`);
router.get(CATEGORIAS, exigirDonaDaLoja, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ limite: repo.LIMITE_CATEGORIAS, categorias: await repo.listarCategorias(req.lojaId) });
});
router.post(CATEGORIAS, dona, async (req, res) =>
  res.status(201).json(await repo.criarCategoria(req.lojaId, req.body || {}, autorDaConta(req))),
);
router.patch(CATEGORIA, dona, async (req, res) =>
  res.json(await repo.atualizarCategoria(req.lojaId, id(req.params.categoria), req.body || {}, autorDaConta(req))),
);
router.delete(CATEGORIA, dona, async (req, res) =>
  res.json(await repo.removerCategoria(req.lojaId, id(req.params.categoria), autorDaConta(req))),
);

// Formatos/pacotes de exibição do espaço.
router.post('/conta/loja/espacos/:espaco/formatos', dona, async (req, res) =>
  res.status(201).json(await repo.criarFormato(req.lojaId, id(req.params.espaco), req.body || {}, autorDaConta(req))),
);
router.patch('/conta/loja/formatos/:formato', dona, async (req, res) =>
  res.json(await repo.atualizarFormato(req.lojaId, id(req.params.formato), req.body || {}, autorDaConta(req))),
);
router.delete('/conta/loja/formatos/:formato', dona, async (req, res) =>
  res.json(await repo.removerFormato(req.lojaId, id(req.params.formato), autorDaConta(req))),
);
// Fotos extras do ponto (até 4, além da principal) — como a principal: EXIF
// fora, redimensionada, e a nova derruba a aprovação.
router.post('/conta/loja/espacos/:espaco/fotos', dona, receberImagem, async (req, res) =>
  res
    .status(201)
    .json(
      await repo.gravarImagem(
        'espaco-foto',
        { lojaId: req.lojaId, espacoId: id(req.params.espaco), autor: autorDaConta(req) },
        req.file.buffer,
      ),
    ),
);
router.delete('/conta/loja/espacos/:espaco/fotos', dona, async (req, res) =>
  res.json(await repo.removerFotoDoEspaco(req.lojaId, id(req.params.espaco), req.body?.url, autorDaConta(req))),
);

// Assinatura (aba 05). Plano: troca livre antes do primeiro pagamento.
// Assinar: o link do San Checkout (cartão; a 1ª mensalidade sai na hora).
// Cartão: o link para trocar o cartão (cobrança recusada). Cancelar: a
// renovação para e a loja fica até o fim do mês pago. Assinar de novo: depois
// que o contrato acabou. Nenhum id vem da requisição — só a própria loja.
router.post('/conta/loja/assinatura/plano', exigirDonaDaLoja, limiteTentativas, async (req, res) =>
  res.json(repo.semOperador(await repo.trocarPlanoDaDona(req.lojaId, req.body?.plano_loja_id, autorDaConta(req)))),
);
router.post('/conta/loja/assinatura/checkout', exigirDonaDaLoja, limiteTentativas, async (req, res) =>
  res.json(await checkout.iniciarAssinatura(req.lojaId, autorDaConta(req))),
);
router.post('/conta/loja/assinatura/cartao', exigirDonaDaLoja, limiteTentativas, async (req, res) =>
  res.json(await checkout.linkDoCartao(req.lojaId)),
);
router.post('/conta/loja/assinatura/cancelar', exigirDonaDaLoja, limiteTentativas, async (req, res) => {
  const r = await checkout.cancelarRenovacao(req.lojaId, autorDaConta(req));
  res.json({ cancelada: true, fim: r.fim });
});
router.post('/conta/loja/assinatura/nova', exigirDonaDaLoja, limiteTentativas, async (req, res) =>
  res.json(repo.semOperador(await repo.assinarDeNovo(req.lojaId, req.body?.plano_loja_id, autorDaConta(req)))),
);
// Métricas (plano Pro): visualizações e cliques no WhatsApp dos últimos 30 dias.
router.get('/conta/loja/metricas', exigirDonaDaLoja, async (req, res) => {
  const plano = await repo.planoDaLoja(req.lojaId);
  if (plano?.nivel_destaque !== 3) {
    return res.status(403).json({ erro: 'as métricas de cliques e visualizações são do plano Pro' });
  }
  res.json(await repo.metricasDaLoja(req.lojaId));
});

router.get('/conta/loja/contatos', exigirDonaDaLoja, async (req, res) =>
  res.json(await repo.contatosDaLoja(req.lojaId)),
);
router.post('/conta/loja/contatos/:contato/lido', exigirDonaDaLoja, async (req, res) =>
  res.json(await repo.marcarContatoLido(req.lojaId, id(req.params.contato))),
);
router.post('/conta/loja/contatos/:contato/respondido', exigirDonaDaLoja, async (req, res) =>
  res.json(await repo.marcarContatoRespondido(req.lojaId, id(req.params.contato))),
);

// Métrica de página vista: nunca atrasa nem derruba a resposta.
const contar = (slug, espaco, tipo) =>
  repo.registrarMetrica(slug, espaco, tipo).catch((err) => console.error('métrica do Marketplace:', err.message));

// ------------------------------------------------------------------ vitrine pública
router.get('/marketplace/api/espacos', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const q = req.query;
  res.json(
    await repo.vitrine({
      cidade: q.cidade || null,
      uf: q.uf || null,
      tipo: q.tipo || null,
      disponibilidade: q.disponibilidade || null,
      q: q.q || null,
      ordem: q.ordem || null,
      categoria: q.categoria || null,
    }),
  );
});
// Os planos de loja ativos (Start, Essencial, Pro…): candidatura e painel.
router.get('/marketplace/api/planos', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await repo.listarPlanosPublicos());
});
router.get('/marketplace/api/filtros', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await repo.filtrosDaVitrine());
});
router.get('/marketplace/api/lojas/:slug', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const loja = await repo.lojaPublica(req.params.slug);
  if (!loja) return res.status(404).json({ erro: 'loja não encontrada' });
  contar(req.params.slug, null, 'visualizacao');
  res.json(loja);
});
router.get('/marketplace/api/lojas/:slug/espacos/:espaco', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const r = await repo.espacoPublico(req.params.slug, req.params.espaco);
  if (!r) return res.status(404).json({ erro: 'espaço não encontrado' });
  contar(req.params.slug, req.params.espaco, 'visualizacao');
  res.json(r);
});
// Clique no "Falar no WhatsApp" (sendBeacon da página): só soma 1 no dia.
// Sem IP, sem cookie. O limitador por IP segura quem fica clicando.
router.post('/marketplace/api/lojas/:slug/whatsapp', limiteTentativas, async (req, res) => {
  const espaco = typeof req.body?.espaco === 'string' ? req.body.espaco.slice(0, 60) : null;
  await repo.registrarMetrica(req.params.slug, espaco, 'whatsapp').catch(() => false);
  res.status(204).end();
});
// Anti-spam dos formulários públicos (varredura de 30/11/2026), além do
// limitador por IP (10 envios por 15 min por rota) e da recusa de envio
// repetido (repositório): o campo `site` fica escondido de quem usa o
// formulário de verdade e o robô o preenche. Preenchido, a resposta é a de
// sucesso — o robô não aprende nada — e nada é gravado.
const robo = (req) => typeof req.body?.site === 'string' && req.body.site.trim() !== '';

// Avaliação: entra pendente, aparece só depois da moderação do Admin.
router.post('/marketplace/api/lojas/:slug/espacos/:espaco/avaliacoes', limiteTentativas, async (req, res) => {
  if (robo(req)) return res.status(201).json({ ok: true, status: 'pendente' });
  const a = await repo.registrarAvaliacao(req.params.slug, req.params.espaco, req.body || {});
  res.status(201).json({ ok: true, id: a.id, status: a.status });
});
// Pedido de orçamento: limitador por DESTINO além do IP (auditoria de
// 01/12/2026). O balde único por IP+rota (10 em 15 min para todas as lojas)
// travava junto quem divide o IP — CGNAT de operadora, rede de shopping.
// Agora, em 15 minutos:
//   · mesmo IP para a mesma loja e o mesmo espaço: 5 (o spam de um lugar só);
//   · mesmo IP, qualquer loja: 40 (cabe uma vizinhança atrás do mesmo IP);
//   · a mesma loja, de qualquer IP: 30 (a caixa da dona não vira alvo de
//     spam distribuído).
// O pedido repetido (mesmo e-mail e mensagem em 10 min) continua recusado
// no repositório, e o campo isca continua.
const destinoDoContato = (req) => {
  const loja = String(req.params.slug || '')
    .toLowerCase()
    .slice(0, 60);
  const espaco = String(req.body?.espaco || '')
    .toLowerCase()
    .slice(0, 60);
  return { loja, espaco };
};
const limiteDoContato = limitePorBaldes((req, ip) => {
  const { loja, espaco } = destinoDoContato(req);
  return [
    { chave: `contato:ip-destino:${ip}:${loja}:${espaco}`, max: 5 },
    { chave: `contato:ip:${ip}`, max: 40 },
    { chave: `contato:loja:${loja}`, max: 30 },
  ];
});
router.post('/marketplace/api/lojas/:slug/contato', limiteDoContato, async (req, res) => {
  if (robo(req)) return res.status(201).json({ ok: true });
  const c = await repo.registrarContato(req.params.slug, req.body || {});
  res.status(201).json({ ok: true, id: c.id });
});

// ------------------------------------------------------------------ páginas
// HTML sem build, como o resto do site: o texto vem por JS das rotas acima.
// /loja/<slug> só existe enquanto a loja está na vitrine (senão, o 404 do
// site), e o título e a descrição já saem no HTML (busca e prévia de link).
const PAGINAS = path.join(__dirname, 'paginas');
const lerPagina = (nome) => fs.readFileSync(path.join(PAGINAS, `${nome}.html`), 'utf8');
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
// `no-transform` como todo HTML da Mostraí (decisão D6, src/lib/html-sem-transformacao.js):
// sem ele, a borda da Cloudflare injeta o beacon do Web Analytics, que a CSP
// recusa (erro de console visto em produção ao ligar o Marketplace, 30/11/2026).
const enviarHtml = (res, html) => res.set('Cache-Control', comSemTransformacao('no-store')).type('html').send(html);
// Prévia de link (WhatsApp, Instagram): a primeira imagem completa (https) da
// lista — a foto do espaço, a logo da loja — ou a marca da Mostraí.
const IMAGEM_PADRAO = 'https://mostrai.sancocore.com.br/img/logo-mostrai-full.png';
const ogImagem = (candidatas, alt) => {
  const url = candidatas.find((u) => /^https:\/\//.test(u || '')) || IMAGEM_PADRAO;
  return `<meta property="og:image" content="${escHtml(url)}">
  <meta property="og:image:alt" content="${escHtml(alt)}">
  <meta name="twitter:card" content="summary_large_image">`;
};

router.get('/marketplace', (_req, res) => enviarHtml(res, lerPagina('marketplace')));
router.get('/anunciante/minha-loja', (_req, res) => enviarHtml(res, lerPagina('minha-loja')));
// A página da loja em modo pré-visualização (só a dona: os dados vêm de
// GET /conta/loja/previa, que exige a sessão dela). Nunca indexada.
router.get('/anunciante/minha-loja/previa', (_req, res) => {
  const html = lerPagina('loja')
    .replaceAll('{{TITULO}}', 'Pré-visualização da loja')
    .replaceAll('{{NOME}}', 'Pré-visualização da loja')
    .replaceAll('{{DESCRICAO}}', 'Pré-visualização da página pública da loja.')
    .replaceAll('{{SLUG}}', '')
    .replace('{{PREVIA}}', ' data-previa="1"')
    .replace('{{ROBOTS}}', '<meta name="robots" content="noindex, nofollow">')
    .replace('{{OG_IMAGEM}}', '');
  enviarHtml(res, html);
});
router.get('/anunciante/criar-loja', (_req, res) => enviarHtml(res, lerPagina('criar-loja')));
router.get('/loja/:slug', async (req, res, next) => {
  const loja = await repo.lojaPublica(req.params.slug);
  if (!loja) return next();
  // SEO da aba 04 (migration 128): título e descrição escolhidos pela loja
  // valem para <title>, description e og:*; sem eles, os de sempre.
  const titulo =
    loja.seo_titulo || `${loja.nome}${loja.cidade ? ` — ${loja.cidade}${loja.uf ? `/${loja.uf}` : ''}` : ''}`;
  const descricao =
    loja.seo_descricao ||
    (loja.descricao || '').slice(0, 160) ||
    `Espaços de publicidade de ${loja.nome} no Marketplace da Mostraí.`;
  const imagem = ogImagem([loja.banner_url, ...loja.espacos.map((e) => e.foto_url), loja.logo_url], loja.nome);
  const html = lerPagina('loja')
    .replaceAll('{{TITULO}}', () => escHtml(titulo))
    .replaceAll('{{NOME}}', () => escHtml(loja.nome))
    .replaceAll('{{DESCRICAO}}', () => escHtml(descricao))
    .replaceAll('{{SLUG}}', () => escHtml(loja.slug))
    .replace('{{PREVIA}}', '')
    .replace('{{ROBOTS}}', '')
    .replace('{{OG_IMAGEM}}', () => imagem);
  enviarHtml(res, html);
});
// Página do espaço: o detalhe que o card da vitrine não mostra (descrição,
// formatos, benefícios, mapa, avaliações e o pedido de orçamento já ligado ao
// espaço). Fora da vitrine (loja ou espaço), o 404 do site.
router.get('/loja/:slug/:espaco', async (req, res, next) => {
  const r = await repo.espacoPublico(req.params.slug, req.params.espaco);
  if (!r) return next();
  const { loja, espaco } = r;
  const onde = [espaco.bairro, espaco.cidade && espaco.uf ? `${espaco.cidade}/${espaco.uf}` : espaco.cidade]
    .filter(Boolean)
    .join(', ');
  const titulo = `${espaco.nome}${onde ? ` — ${onde}` : ''}`;
  const descricao =
    (espaco.descricao || '').slice(0, 160) ||
    `${espaco.nome}, espaço de publicidade de ${loja.nome} no Marketplace da Mostraí.`;
  const imagem = ogImagem([espaco.foto_url, loja.logo_url], `${espaco.nome} — ${loja.nome}`);
  const html = lerPagina('espaco')
    .replaceAll('{{TITULO}}', () => escHtml(titulo))
    .replaceAll('{{DESCRICAO}}', () => escHtml(descricao))
    .replaceAll('{{LOJA_NOME}}', () => escHtml(loja.nome))
    .replaceAll('{{SLUG}}', () => escHtml(loja.slug))
    .replaceAll('{{ESPACO}}', () => escHtml(espaco.slug))
    .replace('{{OG_IMAGEM}}', () => imagem);
  enviarHtml(res, html);
});

// Erros de regra viram resposta com status; o resto segue para o tratador
// geral do servidor.
router.use((err, _req, res, next) => {
  if (err instanceof repo.ErroLoja) return res.status(err.status).json({ erro: err.message });
  return next(err);
});

// /sitemap.xml do site com o Marketplace dentro (auditoria de 01/12/2026):
// /marketplace e cada loja NA VITRINE. Montado em src/server.js ANTES dos
// arquivos estáticos; com o Marketplace desligado passa adiante e quem
// responde é o public/sitemap.xml de sempre, sem mudança nenhuma. O arquivo
// estático continua sendo a base (as páginas da Mostraí Core).
const SITEMAP_BASE = path.join(__dirname, '..', '..', 'public', 'sitemap.xml');
async function sitemapDoSite(_req, res, next) {
  if (!ativo()) return next();
  try {
    const base = (process.env.SITE_URL || 'https://mostrai.sancocore.com.br').replace(/\/$/, '');
    const lojas = await repo.lojasDoSitemap();
    const urls = [`${base}/marketplace`, ...lojas.map((l) => `${base}/loja/${l.slug}`)]
      .map((u) => `  <url><loc>${escHtml(u)}</loc></url>`)
      .join('\n');
    const xml = fs.readFileSync(SITEMAP_BASE, 'utf8').replace('</urlset>', () => `${urls}\n</urlset>`);
    res.set('Cache-Control', 'public, max-age=3600').type('application/xml').send(xml);
  } catch (err) {
    // Banco fora: o sitemap estático de sempre (o Marketplace fica de fora).
    console.error('sitemap do Marketplace indisponível:', err.message);
    next();
  }
}

module.exports = router;
module.exports.sitemapDoSite = sitemapDoSite;
