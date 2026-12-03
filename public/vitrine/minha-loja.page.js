// /anunciante/minha-loja — o painel da conta dona de uma loja do Marketplace:
// a situação do contrato com a Mostraí, os espaços da vitrine, os pedidos de
// orçamento e o perfil. Toda regra é do servidor (/conta/loja/*): a conta só
// alcança a própria loja, e o espaço bloqueado pela Mostraí não volta para a
// vitrine por aqui (o servidor e o banco recusam).
(() => {
  const V = window.VITRINE;
  const esc = (v) => window.esc(v ?? '');
  const $ = (id) => document.getElementById(id);
  const dia = (v) => (v ? window.dataBR(v) : '—');

  async function api(caminho, opts = {}) {
    let r;
    try {
      r = await fetch(`${API_BASE_URL}${caminho}`, {
        credentials: 'include',
        ...opts,
        headers: opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
      });
    } catch {
      throw new Error('sem conexão com o servidor — tente de novo');
    }
    if (r.status === 401) {
      window.sessaoExpirada();
      throw new Error('sessão encerrada');
    }
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(corpo.erro || 'não foi possível concluir');
      err.status = r.status;
      throw err;
    }
    return corpo;
  }

  let LOJA = null;
  const REVISAO =
    'O espaço voltou para a aprovação da Mostraí: mudança em nome, tipo, endereço, foto, preço ou formatos de espaço aprovado passa por nova revisão (ele sai da vitrine até lá).';

  // ------------------------------------------------------------ situação
  const SITUACOES = {
    na_vitrine: [
      'ok',
      'Sua loja está no Marketplace',
      'Os espaços publicados aparecem na vitrine e na página da loja.',
    ],
    rascunho: [
      'pendente',
      'Loja em preparação',
      'Monte o perfil e os espaços e envie-os para aprovação. A Mostraí aprova a loja e as condições comerciais.',
    ],
    aguardando_pagamento: [
      'pendente',
      'Aprovada — aguardando o pagamento',
      'A Mostraí aprovou a sua loja no contrato abaixo. Combine o pagamento com a Mostraí: assim que ele for registrado, o painel libera o perfil, os espaços e a vitrine.',
    ],
    suspensa: ['err', 'Loja suspensa pela Mostraí', ''],
    encerrada: ['err', 'Loja encerrada', 'O contrato terminou. Fale com a Mostraí para voltar.'],
    conta_indisponivel: ['err', 'Conta indisponível', 'A conta dona da loja está suspensa. Fale com a Mostraí.'],
    sem_assinatura: [
      'pendente',
      'Sem contrato ativo',
      'A loja não aparece na vitrine sem um plano de loja. Fale com a Mostraí.',
    ],
    aguardando_inicio: ['pendente', 'Contrato ainda não começou', ''],
    vencida: ['err', 'Contrato vencido', 'A loja saiu da vitrine. Fale com a Mostraí para renovar.'],
    inadimplente: ['err', 'Pagamento em atraso', 'A loja saiu da vitrine até o pagamento ser registrado pela Mostraí.'],
  };

  function desenharSituacao(l) {
    const [tipo, titulo, textoPadrao] = SITUACOES[l.situacao] || ['pendente', l.situacao, ''];
    const a = l.assinatura;
    let texto = textoPadrao;
    if (l.situacao === 'suspensa') texto = l.motivo_status ? `Motivo: ${l.motivo_status}` : 'Fale com a Mostraí.';
    if (l.situacao === 'aguardando_inicio' && a) texto = `A loja entra na vitrine em ${dia(a.inicio)}.`;
    const c = l.condicoes || {};
    const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const contrato =
      c.modalidade === 'taxa'
        ? `<dl class="loja-contrato">
          <div><dt>Modalidade</dt><dd>Por taxa · sem mensalidade</dd></div>
          <div><dt>Taxa da Mostraí</dt><dd>${esc(V.notaBR(c.taxa_percentual ?? 0))}% por venda pela plataforma</dd></div>
          <div><dt>Meio de pagamento</dt><dd>tarifa de cada pedido por conta da loja</dd></div>
        </dl>
        <p class="u-dim u-fs-78 u-m-0">Enquanto a venda pela plataforma não estiver disponível, a vitrine capta pedidos de orçamento e não há cobrança.</p>`
        : a
          ? `<dl class="loja-contrato">
          <div><dt>Plano</dt><dd>${esc(a.modalidade === 'anual' ? 'Anual+' : 'Mensal')} · ${esc(a.prazo_meses)} ${Number(a.prazo_meses) === 1 ? 'mês' : 'meses'}</dd></div>
          <div><dt>Valor</dt><dd>${esc(moeda(a.valor_mensal))} por mês</dd></div>
          <div><dt>Vigência</dt><dd>${dia(a.inicio)} a ${dia(a.fim)}</dd></div>
          <div><dt>Pago até</dt><dd>${a.pago_ate ? dia(a.pago_ate) : 'nenhum pagamento registrado'}</dd></div>
        </dl>`
          : '';
    const pagar =
      l.situacao === 'aguardando_pagamento'
        ? '<p class="u-m-0"><a class="btn primary mini" href="/contato.html">Falar com a Mostraí sobre o pagamento</a></p>'
        : '';
    $('situacaoLoja').innerHTML = `
      <div class="loja-situacao loja-situacao-${tipo}">
        <p class="section-eyebrow">${esc(l.nome)} · /loja/${esc(l.slug)}</p>
        <h1>${esc(titulo)}</h1>
        ${texto ? `<p>${esc(texto)}</p>` : ''}
        ${contrato}
        ${pagar}
      </div>`;
    desenharAvisos(l);
    const link = $('linkPublico');
    link.href = `/loja/${encodeURIComponent(l.slug)}`;
    link.hidden = l.situacao !== 'na_vitrine';
  }

  // Avisos do painel (varredura de 30/11/2026): o que pede ação da dona.
  function desenharAvisos(l) {
    const espacos = l.espacos || [];
    const ajuste = espacos.filter((e) => e.status === 'ajuste_solicitado');
    const fila = espacos.filter((e) => e.status === 'pendente_aprovacao');
    const novos = l.contatos?.novos || 0;
    const itens = [];
    if (ajuste.length) {
      itens.push(
        `<li class="aviso-err"><b>${ajuste.length} ${ajuste.length === 1 ? 'espaço precisa' : 'espaços precisam'} de ajuste</b>: ${ajuste
          .map((e) => esc(e.nome))
          .join(', ')}. Veja o motivo no card, ajuste e envie de novo.</li>`,
      );
    }
    if (fila.length) {
      itens.push(
        `<li><b>${fila.length} ${fila.length === 1 ? 'espaço em análise' : 'espaços em análise'}</b> pela Mostraí. Eles entram na vitrine quando forem aprovados.</li>`,
      );
    }
    if (novos) {
      itens.push(
        `<li class="aviso-ok"><b>${novos} ${novos === 1 ? 'pedido de orçamento novo' : 'pedidos de orçamento novos'}</b> esperando resposta. <a href="#tituloContatos">Ver pedidos</a>.</li>`,
      );
    }
    $('avisosLoja').innerHTML = itens.length ? `<ul class="lista-avisos">${itens.join('')}</ul>` : '';
    $('contadorContatos').textContent = novos ? `${novos} ${novos === 1 ? 'novo' : 'novos'}` : '';
    $('contadorContatos').hidden = !novos;
  }

  // ------------------------------------------------------------ espaços
  const STATUS = {
    publicado: ['badge-ok', 'Na vitrine'],
    pendente_aprovacao: ['badge-info', 'Em análise'],
    ajuste_solicitado: ['badge-err', 'Ajuste solicitado'],
    rascunho: ['badge-neutro', 'Rascunho'],
    pausado: ['badge-pendente', 'Pausado'],
    arquivado: ['badge-neutro', 'Arquivado'],
  };

  // O botão principal do card, pelo status (a curadoria decide o resto no servidor).
  function botaoPrincipal(e, bloqueado) {
    const b = (acao, texto, primario = true) =>
      `<button type="button" class="btn ${primario ? 'primary' : 'ghost'} mini" data-acao="${acao}" data-id="${e.id}"${bloqueado ? ' disabled title="Bloqueado pela Mostraí"' : ''}>${texto}</button>`;
    if (e.status === 'publicado') return b('despublicar', 'Tirar da vitrine', false);
    if (e.status === 'pendente_aprovacao') return b('cancelar', 'Cancelar envio', false);
    if (e.status === 'pausado' && e.aprovado_em) return b('publicar', 'Voltar à vitrine');
    return b('publicar', 'Enviar para aprovação');
  }

  const opcoesDisp = (atual) =>
    Object.entries(V.DISPONIBILIDADE)
      .map(([v, [, r]]) => `<option value="${v}"${v === (atual || 'disponivel') ? ' selected' : ''}>${esc(r)}</option>`)
      .join('');

  function desenharEspacos(espacos) {
    const vivos = espacos.filter((e) => e.status !== 'arquivado' || e.bloqueado_admin_em);
    if (!vivos.length) {
      $('listaEspacos').innerHTML =
        '<p class="empty-state">Nenhum espaço ainda. Cadastre o primeiro: tela, painel, totem, outdoor ou empena.</p>';
      return;
    }
    $('listaEspacos').innerHTML = `<div class="pontos-grid vitrine-grid">${vivos
      .map((e) => {
        const [classe, rotulo] = STATUS[e.status] || ['badge-neutro', e.status];
        const bloqueado = Boolean(e.bloqueado_admin_em);
        const publicar = botaoPrincipal(e, bloqueado);
        const revisao =
          e.status === 'ajuste_solicitado'
            ? `<p class="espaco-bloqueio"><b>Ajuste pedido pela Mostraí:</b> ${esc(e.revisao_motivo)}</p>`
            : e.status === 'pendente_aprovacao'
              ? `<p class="u-dim u-fs-78 u-m-0">Na fila da Mostraí desde ${esc(dia(e.enviado_em))}.</p>`
              : '';
        return `<article class="ponto-card espaco-card espaco-gestao">
          <div class="ponto-card-media">${V.foto(e.foto_url, e.nome)}</div>
          <div class="espaco-selos"><span class="badge ${classe}">${rotulo}</span>${
            bloqueado ? '<span class="badge badge-err">Bloqueado pela Mostraí</span>' : ''
          }</div>
          <h4>${esc(e.nome)}</h4>
          <p>${esc(V.TIPOS[e.tipo] || e.tipo)} · ${esc(V.onde(e))}</p>
          <div class="espaco-card-linha u-m-0">${V.estrelas({ nota: e.nota_media ?? 5, avaliacoes_total: e.avaliacoes_total, novo: !e.avaliacoes_total })}</div>
          <label class="espaco-disp-campo">Disponibilidade
            <select data-disp="${e.id}" aria-label="Disponibilidade de ${esc(e.nome)}">${opcoesDisp(e.disponibilidade)}</select>
          </label>
          <p class="espaco-preco"><b>${esc(
            (e.formatos || []).length
              ? `${e.formatos.length} ${e.formatos.length === 1 ? 'formato' : 'formatos'} de exibição`
              : V.precoTexto(e),
          )}</b></p>
          ${bloqueado ? `<p class="espaco-bloqueio">${esc(e.bloqueado_motivo)}. Só a Mostraí libera a volta para a vitrine.</p>` : ''}
          ${revisao}
          <div class="espaco-acoes">
            ${publicar}
            <button type="button" class="btn ghost mini" data-acao="editar" data-id="${e.id}">Editar</button>
            <button type="button" class="btn ghost mini" data-acao="foto" data-id="${e.id}">Foto</button>
            <button type="button" class="btn ghost mini" data-acao="formatos" data-id="${e.id}">Formatos</button>
            ${e.status === 'publicado' && LOJA?.situacao === 'na_vitrine' ? `<a class="btn ghost mini" href="${V.linkDoEspaco(LOJA.slug, e.slug)}" target="_blank" rel="noopener">Ver página</a>` : ''}
            ${e.status !== 'arquivado' ? `<button type="button" class="btn perigo-sutil mini" data-acao="arquivar" data-id="${e.id}">Arquivar</button>` : ''}
          </div>
        </article>`;
      })
      .join('')}</div>
      <input type="file" id="arqFotoEspaco" accept="image/jpeg,image/png,image/webp" hidden>`;
  }

  // ------------------------------------------------------------ contatos
  function desenharContatos(contatos) {
    if (!contatos.length) {
      $('listaContatos').innerHTML =
        '<p class="empty-state">Nenhum pedido ainda. Eles chegam pelo formulário da página da loja.</p>';
      return;
    }
    $('listaContatos').innerHTML = `<ul class="lista-contatos">${contatos
      .map((c) => {
        const estado = c.respondido_em
          ? '<span class="badge badge-ok">Respondido</span>'
          : c.lido_em
            ? '<span class="badge badge-neutro">Lido</span>'
            : '<span class="badge badge-pendente">Novo</span>';
        const tel = (c.telefone || '').replace(/\D/g, '');
        return `<li class="contato-item${c.lido_em ? '' : ' contato-novo'}">
          <div class="contato-topo">${estado}<b>${esc(c.nome)}</b><span class="u-dim">${esc(window.dataBR(c.criado_em))}</span></div>
          ${c.espaco_nome ? `<p class="u-dim u-m-0">Espaço: ${esc(c.espaco_nome)}${c.formato_nome ? ` · Formato: ${esc(c.formato_nome)}` : ''}</p>` : ''}
          ${c.periodo_desejado ? `<p class="u-dim u-m-0">Período: ${esc(c.periodo_desejado)}</p>` : ''}
          <p class="contato-mensagem">${esc(c.mensagem)}</p>
          <p class="contato-canais"><a href="mailto:${esc(c.email)}">${esc(c.email)}</a>${
            tel
              ? ` · <a href="https://wa.me/55${esc(tel)}" target="_blank" rel="noopener">WhatsApp ${esc(V.telefoneBR(c.telefone))}</a>`
              : ''
          }</p>
          <div class="espaco-acoes">
            ${c.lido_em ? '' : `<button type="button" class="btn ghost mini" data-contato="lido" data-id="${c.id}">Marcar como lido</button>`}
            ${c.respondido_em ? '' : `<button type="button" class="btn ghost mini" data-contato="respondido" data-id="${c.id}">Marcar como respondido</button>`}
          </div>
        </li>`;
      })
      .join('')}</ul>
      <p class="u-dim u-fs-78">Pedidos com mais de 12 meses são apagados automaticamente (LGPD).</p>`;
  }

  // ------------------------------------------------------------ configuração em 5 abas
  // Etapa 1 de refinamento (migration 128): 01 Identidade, 02 Informações
  // comerciais, 03 Conteúdo & galeria, 04 Personalização & SEO e 05 Publicação
  // & plano. Cada aba salva só os próprios campos (PATCH /conta/loja).
  // Curadoria do perfil (migration 127): na loja aprovada, nome, logo, banner,
  // telefone, WhatsApp, e-mail e o endereço da página passam pela revisão da
  // Mostraí. O formulário mostra o que a dona pediu (senão salvar outra aba
  // desfazia o pedido) e o aviso diz o que está em revisão — ou o motivo.
  const ROTULOS_REVISAO = {
    nome: 'nome',
    logo_url: 'logo',
    banner_url: 'banner',
    telefone: 'telefone',
    whatsapp: 'WhatsApp',
    email: 'e-mail',
    slug: 'endereço da página',
  };
  const ABAS = ['identidade', 'comercial', 'conteudo', 'seo', 'publicacao'];
  const MODALIDADE_TEXTO = { taxa: 'Por taxa', mensal: 'Contrato mensal', anual: 'Contrato Anual+' };

  function abrirAba(nome, focar = false) {
    const alvo = ABAS.includes(nome) ? nome : 'identidade';
    for (const a of ABAS) {
      const tab = $(`tab-${a}`);
      const ativo = a === alvo;
      tab.setAttribute('aria-selected', String(ativo));
      tab.tabIndex = ativo ? 0 : -1;
      $(`aba-${a}`).hidden = !ativo;
    }
    if (focar) $(`tab-${alvo}`).focus();
    try {
      history.replaceState(null, '', `#aba-${alvo}`);
    } catch {}
  }
  document.querySelector('.loja-abas').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-aba]');
    if (b) abrirAba(b.dataset.aba);
  });
  document.querySelector('.loja-abas').addEventListener('keydown', (ev) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(ev.key)) return;
    const atual = ABAS.indexOf(document.activeElement?.dataset?.aba);
    if (atual < 0) return;
    ev.preventDefault();
    abrirAba(ABAS[(atual + (ev.key === 'ArrowRight' ? 1 : ABAS.length - 1)) % ABAS.length], true);
  });
  abrirAba((window.location.hash || '').replace('#aba-', ''));

  function desenharRevisaoDoPerfil(l) {
    const aviso = $('avisoPerfilRevisao');
    const pendente = l.alteracao_pendente || null;
    const curada = l.status === 'ativa' || l.status === 'suspensa';
    if (pendente) {
      const campos = Object.keys(pendente).map((c) => ROTULOS_REVISAO[c] || c);
      aviso.className = 'loja-perfil-revisao loja-perfil-revisao-pendente';
      aviso.innerHTML = `<b>Em revisão pela Mostraí:</b> ${esc(campos.join(', '))}. Enquanto isso, a vitrine mostra os dados aprovados. A pré-visualização já mostra o pedido.`;
    } else if (l.alteracao_motivo) {
      aviso.className = 'loja-perfil-revisao loja-perfil-revisao-recusada';
      aviso.innerHTML = `<b>A Mostraí não aprovou a última alteração do perfil.</b> Motivo: ${esc(l.alteracao_motivo)}`;
    } else if (curada) {
      aviso.className = 'loja-perfil-revisao';
      aviso.textContent =
        'Nome, logo, banner, telefone, WhatsApp, e-mail e o endereço da página passam por uma revisão rápida da Mostraí antes de aparecer na vitrine.';
    }
    aviso.hidden = !(pendente || l.alteracao_motivo || curada);
  }

  // Preenche um formulário com os valores da loja (o pedido em revisão por cima).
  function preencherForm(form, l) {
    const pedido = l.alteracao_pendente || {};
    for (const el of form.elements) {
      if (!el.name) continue;
      const v = el.name in pedido ? pedido[el.name] : l[el.name];
      if (el.type === 'color') {
        if (/^#[0-9a-fA-F]{6}$/.test(v || '')) el.value = v;
      } else el.value = v === null || v === undefined ? '' : String(v);
    }
  }

  function desenharUsoDoPlano(l) {
    const p = l.plano || {};
    const ativos = p.espacos_ativos ?? 0;
    const temLimite = p.limite_espacos !== null && p.limite_espacos !== undefined;
    const cheio = temLimite && ativos >= p.limite_espacos;
    // "2/3 pontos ativos"; sem limite (Pro): "5 pontos ativos · ilimitado".
    const uso = temLimite
      ? `<b>${esc(ativos)}/${esc(p.limite_espacos)}</b> pontos ativos`
      : `<b>${esc(ativos)}</b> ${ativos === 1 ? 'ponto ativo' : 'pontos ativos'} · ilimitado`;
    $('usoPlano').innerHTML = `${uso}${p.plano_nome ? ` · plano ${esc(p.plano_nome)}` : ''}${
      cheio ? ' — <span class="u-txt-erro">limite do plano atingido: arquive um espaço ou mude de plano</span>' : ''
    }`;
  }

  function desenharGaleria(l) {
    const fotos = Array.isArray(l.galeria_urls) ? l.galeria_urls : [];
    $('galeriaPainel').innerHTML = fotos.length
      ? fotos
          .map(
            (u) => `<figure><img src="${esc(u)}" alt="Foto da galeria" loading="lazy">
              <button type="button" class="btn perigo-sutil mini" data-tirar-foto="${esc(u)}">Remover</button></figure>`,
          )
          .join('')
      : '<p class="empty-state">Nenhuma foto ainda.</p>';
    $('btnAddGaleria').hidden = fotos.length >= 8;
  }

  async function desenharPublicacao(l) {
    const p = l.plano || {};
    const SIT = {
      na_vitrine: 'Na vitrine (pública)',
      aguardando_pagamento: 'Aprovada — aguardando o pagamento',
      rascunho: 'Em preparação',
      suspensa: 'Suspensa pela Mostraí',
      encerrada: 'Encerrada',
    };
    const plano = p.plano_nome
      ? `${esc(p.plano_nome)}${p.selo ? ` · selo <b>${esc(p.selo)}</b>` : ''} · ${p.limite_espacos ? `até ${esc(p.limite_espacos)} ${p.limite_espacos === 1 ? 'ponto' : 'pontos'}` : 'pontos ilimitados'}`
      : 'Sem plano contratado';
    $('resumoPublicacao').innerHTML = `
      <div><dt>Status da loja</dt><dd>${esc(SIT[l.situacao] || l.situacao)}</dd></div>
      <div><dt>Visibilidade</dt><dd>${l.situacao === 'na_vitrine' ? `Pública em <a href="/loja/${encodeURIComponent(l.slug)}" target="_blank" rel="noopener">/loja/${esc(l.slug)}</a>` : 'Fora da vitrine — só você vê pela pré-visualização'}</dd></div>
      <div><dt>Modalidade</dt><dd>${esc(MODALIDADE_TEXTO[l.modalidade] || '—')}</dd></div>
      <div><dt>Plano</dt><dd>${plano}</dd></div>
      <div><dt>Pontos ativos</dt><dd>${esc(p.espacos_ativos ?? 0)}${p.limite_espacos ? ` de ${esc(p.limite_espacos)}` : ''}</dd></div>`;
    try {
      const planos = await api('/marketplace/api/planos');
      const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      $('planosDisponiveis').innerHTML = planos
        .filter((x) => x.modalidade === 'mensal')
        .map(
          (x) => `<div class="loja-plano${x.id === p.plano_id ? ' loja-plano-atual' : ''}">
            <b>${esc(x.nome)}</b> <span>${moeda(x.valor_mensal)}/mês</span>
            <small>${x.limite_espacos ? `até ${esc(x.limite_espacos)} pontos` : 'pontos ilimitados'}${x.nivel_destaque >= 2 ? ` · selo ${x.nivel_destaque === 3 ? 'Pro' : 'Verificada'}` : ''} · destaque nível ${esc(x.nivel_destaque)}</small>
            ${x.id === p.plano_id ? '<span class="badge badge-ok">seu plano</span>' : ''}
          </div>`,
        )
        .join('');
    } catch {
      $('planosDisponiveis').innerHTML = '';
    }
  }

  function desenharPerfil(l) {
    for (const form of document.querySelectorAll('.form-loja')) preencherForm(form, l);
    const pedido = l.alteracao_pendente || {};
    const livre = l.status === 'rascunho';
    const fCad = document.querySelector('[data-aba-form="cadastro"]');
    fCad.razao_social.disabled = !livre;
    fCad.documento.disabled = !livre;
    $('btnSalvarCadastro').hidden = !livre;
    $('avisoCadastro').textContent = livre
      ? 'Depois que a Mostraí ativar a loja, razão social e documento só mudam pela Mostraí.'
      : 'Conferidos pela Mostraí. Para mudar, fale com a gente.';
    const logo = 'logo_url' in pedido ? pedido.logo_url : l.logo_url;
    $('logoAtual').innerHTML = logo
      ? `<img src="${esc(logo)}" alt="${'logo_url' in pedido ? 'Logo enviado, em revisão' : 'Logo atual'}">`
      : `<span>${esc((l.nome || '?').trim().charAt(0).toUpperCase())}</span>`;
    const banner = 'banner_url' in pedido ? pedido.banner_url : l.banner_url;
    $('bannerAtual').innerHTML = banner
      ? `<img src="${esc(banner)}" alt="${'banner_url' in pedido ? 'Banner enviado, em revisão' : 'Banner atual'}">`
      : '<span>Sem banner</span>';
    $('linkMapaLoja').innerHTML = V.linkDoMapa({ ...l, bairro: null });
    V.aplicarCor(l.cor_primaria);
    desenharRevisaoDoPerfil(l);
    desenharUsoDoPlano(l);
    desenharGaleria(l);
    desenharPublicacao(l);
    for (const el of document.querySelectorAll('[data-conta]')) contar(el);
  }
  function contar(rotulo) {
    const campo = $(rotulo.dataset.conta);
    rotulo.textContent = `${campo.value.length}/${campo.maxLength}`;
  }
  for (const el of document.querySelectorAll('[data-conta]')) {
    $(el.dataset.conta).addEventListener('input', () => contar(el));
  }

  async function carregar() {
    try {
      const [loja, contatos] = await Promise.all([api('/conta/loja'), api('/conta/loja/contatos')]);
      LOJA = loja;
      desenharSituacao(loja);
      desenharEspacos(loja.espacos || []);
      desenharContatos(contatos);
      desenharPerfil(loja);
      travarConfiguracao(loja.status);
    } catch (err) {
      mostrarSemLoja(err);
    }
  }

  function mostrarSemLoja(err) {
    if (err.status !== 404 && err.status !== 403) {
      $('situacaoLoja').innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`;
      return;
    }
    const recusada = Boolean(err.candidatura?.recusada_em);
    $('situacaoLoja').innerHTML =
      err.status === 403
        ? `<div class="loja-situacao loja-situacao-${recusada ? 'err' : 'pendente'}"><h1>${recusada ? 'Candidatura não aprovada' : 'Candidatura em análise'}</h1>
          <p>${recusada ? 'Veja o motivo' : 'O painel da loja abre quando a Mostraí aprovar'}: <a href="/anunciante/criar-loja">ver a candidatura</a>.</p></div>`
        : `<div class="loja-situacao loja-situacao-pendente"><h1>Esta conta não tem loja</h1>
          <p>O Marketplace é para empresas com espaços de publicidade. Quer mostrar os seus? <a href="/anunciante/criar-loja">Criar minha loja</a>.</p></div>`;
    for (const id of ['listaEspacos', 'listaContatos']) $(id).innerHTML = '';
    $('secaoConfig').hidden = true;
    $('btnNovoEspaco').hidden = true;
  }

  // Gate de pagamento (migration 126): no contrato, perfil e espaços abrem
  // depois do pagamento registrado; loja encerrada não se edita. O servidor
  // recusa do mesmo jeito (409) — aqui é só para não oferecer o que não vai.
  function travarConfiguracao(status) {
    const travada = status === 'aguardando_pagamento' || status === 'encerrada';
    $('btnNovoEspaco').hidden = travada;
    for (const el of $('secaoConfig').querySelectorAll(
      '.form-loja input, .form-loja textarea, .form-loja select, .form-loja button, [data-escolher], [data-tirar-foto]',
    )) {
      if (travada) el.disabled = true;
    }
    $('avisoTrava').hidden = !travada;
    $('avisoTrava').textContent =
      status === 'aguardando_pagamento'
        ? 'Perfil e espaços abrem depois da confirmação do pagamento pela Mostraí.'
        : 'Loja encerrada: perfil e espaços ficam só para consulta.';
    if (travada && !(LOJA?.espacos || []).length) {
      $('listaEspacos').innerHTML = `<p class="empty-state">${esc($('avisoTrava').textContent)}</p>`;
    }
  }

  // ------------------------------------------------------------ diálogo do espaço
  const dlg = $('dlgEspaco');
  const formEspaco = $('formEspaco');
  let editando = null;
  $('eTipo').innerHTML = Object.entries(V.TIPOS)
    .map(([v, r]) => `<option value="${v}">${esc(r)}</option>`)
    .join('');
  $('eDisponibilidade').innerHTML = opcoesDisp('disponivel');

  function abrirEspaco(espaco = null) {
    editando = espaco;
    formEspaco.reset();
    $('tituloDlgEspaco').textContent = espaco ? 'Editar espaço' : 'Novo espaço';
    $('linhaSlug').hidden = Boolean(espaco);
    formEspaco.querySelector('[data-msg]').textContent = '';
    $('avisoRevisao').hidden = !espaco?.aprovado_em;
    if (espaco) {
      for (const campo of [
        'nome',
        'tipo',
        'descricao',
        'endereco',
        'bairro',
        'cidade',
        'uf',
        'latitude',
        'longitude',
        'medidas',
        'fluxo_estimado_mensal',
        'preco',
        'periodo_preco',
        'disponibilidade',
      ]) {
        if (formEspaco[campo]) formEspaco[campo].value = espaco[campo] ?? '';
      }
      formEspaco.beneficios.value = (espaco.beneficios || []).join('\n');
    } else if (LOJA) {
      formEspaco.cidade.value = LOJA.cidade || '';
      formEspaco.uf.value = LOJA.uf || '';
    }
    dlg.showModal();
  }
  dlg.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => dlg.close()));

  const slugDe = (t) =>
    String(t || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  $('eNome').addEventListener('input', () => {
    if (!editando && !$('eSlug').dataset.mexido) $('eSlug').value = slugDe($('eNome').value);
  });
  $('eSlug').addEventListener('input', () => {
    $('eSlug').dataset.mexido = '1';
  });

  formEspaco.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = formEspaco.querySelector('[data-msg]');
    const dados = Object.fromEntries(new FormData(formEspaco));
    for (const k of Object.keys(dados)) if (dados[k] === '') dados[k] = null;
    dados.beneficios = String(dados.beneficios || '')
      .split('\n')
      .map((b) => b.trim())
      .filter(Boolean);
    if (dados.preco) dados.preco = String(dados.preco).replace(',', '.');
    if (dados.latitude) dados.latitude = String(dados.latitude).replace(',', '.');
    if (dados.longitude) dados.longitude = String(dados.longitude).replace(',', '.');
    msg.textContent = 'Salvando...';
    msg.className = 'form-msg';
    try {
      let aviso = '';
      if (editando) {
        delete dados.slug;
        const r = await api(`/conta/loja/espacos/${editando.id}`, { method: 'PATCH', body: JSON.stringify(dados) });
        if (r.revisao_exigida) aviso = REVISAO;
      } else {
        if (!dados.slug) dados.slug = slugDe(dados.nome);
        await api('/conta/loja/espacos', { method: 'POST', body: JSON.stringify(dados) });
        aviso = 'Espaço salvo como rascunho. Quando estiver pronto, clique em "Enviar para aprovação" no card.';
      }
      dlg.close();
      await carregar();
      if (aviso) informar(aviso);
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg err';
    }
  });

  $('btnNovoEspaco').addEventListener('click', () => abrirEspaco());

  // Ações dos cards (delegadas: a lista é redesenhada a cada carga).
  let fotoDoEspaco = null;
  $('listaEspacos').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-acao]');
    if (!b || b.disabled) return;
    const espaco = (LOJA?.espacos || []).find((e) => String(e.id) === b.dataset.id);
    if (!espaco) return;
    const acao = b.dataset.acao;
    if (acao === 'editar') return abrirEspaco(espaco);
    if (acao === 'formatos') return abrirFormatos(espaco);
    if (acao === 'foto') {
      fotoDoEspaco = espaco.id;
      return $('arqFotoEspaco')?.click();
    }
    const status = { publicar: 'publicado', despublicar: 'pausado', arquivar: 'arquivado', cancelar: 'rascunho' }[acao];
    b.disabled = true;
    try {
      const r = await api(`/conta/loja/espacos/${espaco.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await carregar();
      if (acao === 'publicar' && r.status === 'pendente_aprovacao') {
        informar('Espaço enviado para aprovação. A Mostraí revisa e ele entra na vitrine quando for aprovado.');
      }
    } catch (err) {
      b.disabled = false;
      alertar(err.message);
    }
  });
  $('listaEspacos').addEventListener('change', async (ev) => {
    const sel = ev.target.closest('[data-disp]');
    if (sel) {
      sel.disabled = true;
      try {
        await api(`/conta/loja/espacos/${sel.dataset.disp}`, {
          method: 'PATCH',
          body: JSON.stringify({ disponibilidade: sel.value }),
        });
        await carregar();
      } catch (err) {
        sel.disabled = false;
        alertar(err.message);
      }
      return;
    }
    if (ev.target.id !== 'arqFotoEspaco' || !ev.target.files[0] || !fotoDoEspaco) return;
    const corpo = new FormData();
    corpo.append('arquivo', ev.target.files[0]);
    try {
      const r = await api(`/conta/loja/espacos/${fotoDoEspaco}/foto`, { method: 'POST', body: corpo });
      await carregar();
      if (r.revisao_exigida) informar(REVISAO);
    } catch (err) {
      alertar(err.message);
    }
  });

  // ------------------------------------------------------------ formatos do espaço
  const dlgF = $('dlgFormatos');
  const formF = $('formFormato');
  let espacoDosFormatos = null;
  let formatoEditando = null;
  dlgF.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => dlgF.close()));

  function limparFormato() {
    formatoEditando = null;
    formF.reset();
    $('tituloFormFormato').textContent = 'Novo formato';
    $('btnCancelarFormato').hidden = true;
    formF.querySelector('[data-msg]').textContent = '';
    ligarSobConsulta();
  }
  function ligarSobConsulta() {
    const sob = $('fSobConsulta').checked;
    $('fPreco').disabled = sob;
    $('fPeriodo').disabled = sob;
  }
  $('fSobConsulta').addEventListener('change', ligarSobConsulta);
  $('btnCancelarFormato').addEventListener('click', limparFormato);

  function desenharFormatos() {
    const e = (LOJA?.espacos || []).find((x) => x.id === espacoDosFormatos);
    const lista = e?.formatos || [];
    $('formatosDoEspaco').textContent = e
      ? `${e.nome}: os pacotes que aparecem na página do espaço e no pedido de orçamento (até 20).`
      : '';
    $('listaFormatos').innerHTML = lista.length
      ? lista
          .map(
            (
              f,
            ) => `<li><span><b>${esc(f.nome)}</b> ${V.formatoTexto(f) ? `· ${esc(V.formatoTexto(f))} ` : ''}· ${esc(V.formatoPreco(f))}</span>
              <span class="espaco-acoes u-m-0">
                <button type="button" class="btn ghost mini" data-formato-editar="${f.id}">Editar</button>
                <button type="button" class="btn perigo-sutil mini" data-formato-remover="${f.id}">Remover</button>
              </span></li>`,
          )
          .join('')
      : '<li class="u-dim">Nenhum formato ainda. Sem formatos, a página mostra o preço de referência do espaço.</li>';
  }

  function abrirFormatos(espaco) {
    espacoDosFormatos = espaco.id;
    limparFormato();
    desenharFormatos();
    dlgF.showModal();
  }

  $('listaFormatos').addEventListener('click', async (ev) => {
    const e = (LOJA?.espacos || []).find((x) => x.id === espacoDosFormatos);
    const ed = ev.target.closest('[data-formato-editar]');
    const rm = ev.target.closest('[data-formato-remover]');
    if (ed) {
      const f = (e?.formatos || []).find((x) => String(x.id) === ed.dataset.formatoEditar);
      if (!f) return;
      formatoEditando = f.id;
      formF.nome.value = f.nome;
      formF.duracao_segundos.value = f.duracao_segundos ?? '';
      formF.frequencia_exibicoes.value = f.frequencia_exibicoes ?? '';
      formF.preco.value = f.preco ?? '';
      formF.periodo.value = f.periodo ?? '';
      formF.sob_consulta.checked = Boolean(f.sob_consulta);
      ligarSobConsulta();
      $('tituloFormFormato').textContent = 'Editar formato';
      $('btnCancelarFormato').hidden = false;
      formF.nome.focus();
      return;
    }
    if (rm) {
      rm.disabled = true;
      try {
        const r = await api(`/conta/loja/formatos/${rm.dataset.formatoRemover}`, { method: 'DELETE' });
        await carregar();
        limparFormato();
        desenharFormatos();
        if (r.revisao_exigida) {
          formF.querySelector('[data-msg]').textContent = REVISAO;
          formF.querySelector('[data-msg]').className = 'form-msg ok';
        }
      } catch (err) {
        rm.disabled = false;
        formF.querySelector('[data-msg]').textContent = err.message;
        formF.querySelector('[data-msg]').className = 'form-msg err';
      }
    }
  });

  formF.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = formF.querySelector('[data-msg]');
    const sob = formF.sob_consulta.checked;
    const dados = {
      nome: formF.nome.value,
      duracao_segundos: formF.duracao_segundos.value || null,
      frequencia_exibicoes: formF.frequencia_exibicoes.value || null,
      sob_consulta: sob,
      preco: sob ? null : String(formF.preco.value || '').replace(',', '.') || null,
      periodo: sob ? null : formF.periodo.value || null,
    };
    msg.textContent = 'Salvando...';
    msg.className = 'form-msg';
    try {
      const r = formatoEditando
        ? await api(`/conta/loja/formatos/${formatoEditando}`, { method: 'PATCH', body: JSON.stringify(dados) })
        : await api(`/conta/loja/espacos/${espacoDosFormatos}/formatos`, {
            method: 'POST',
            body: JSON.stringify(dados),
          });
      await carregar();
      limparFormato();
      desenharFormatos();
      msg.textContent = r.revisao_exigida ? `Formato salvo. ${REVISAO}` : 'Formato salvo.';
      msg.className = 'form-msg ok';
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg err';
    }
  });

  $('listaContatos').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-contato]');
    if (!b) return;
    b.disabled = true;
    try {
      await api(`/conta/loja/contatos/${b.dataset.id}/${b.dataset.contato}`, { method: 'POST' });
      desenharContatos(await api('/conta/loja/contatos'));
    } catch (err) {
      b.disabled = false;
      alertar(err.message);
    }
  });

  // Mensagem de ação, no topo do painel (junto dos avisos).
  function mensagemDoPainel(texto, tipo) {
    const m = $('msgPainel');
    m.textContent = texto;
    m.className = `form-msg ${tipo}`;
    m.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const alertar = (texto) => mensagemDoPainel(texto, 'err');
  const informar = (texto) => mensagemDoPainel(texto, 'ok');

  // ------------------------------------------------------------ abas: salvar e imagens
  // Cada aba envia só os próprios campos. Vazio vira null (apaga o campo).
  for (const form of document.querySelectorAll('.form-loja')) {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const msg = form.querySelector('[data-msg]');
      const dados = {};
      for (const el of form.elements) {
        if (!el.name || el.disabled) continue;
        const v = el.value.trim();
        dados[el.name] = v === '' ? (el.name === 'descricao' ? '' : null) : v;
      }
      if (dados.uf) dados.uf = dados.uf.toUpperCase();
      if (!Object.keys(dados).length) return;
      msg.textContent = 'Salvando...';
      msg.className = 'form-msg';
      try {
        const r = await api('/conta/loja', { method: 'PATCH', body: JSON.stringify(dados) });
        const emRevisao = Object.keys(r?.alteracao_pendente || {}).some((c) => c in dados);
        msg.textContent = emRevisao
          ? 'Salvo. O que identifica a loja (nome, contato ou endereço da página) vai para a revisão da Mostraí antes de aparecer na vitrine.'
          : 'Salvo.';
        msg.className = 'form-msg ok';
        await carregar();
      } catch (err) {
        msg.textContent = err.message;
        msg.className = 'form-msg err';
      }
    });
  }
  document.addEventListener('click', (ev) => {
    const g = ev.target.closest('[data-escolher]');
    if (g) $(g.dataset.escolher)?.click();
  });
  async function enviarImagem(ev, caminho, msg, textos) {
    const arquivo = ev.target.files[0];
    if (!arquivo) return;
    const corpo = new FormData();
    corpo.append('arquivo', arquivo);
    msg.textContent = 'Enviando a imagem...';
    msg.className = 'form-msg';
    try {
      const r = await api(caminho, { method: 'POST', body: corpo });
      msg.textContent = r?.em_revisao ? textos.revisao : textos.ok;
      msg.className = 'form-msg ok';
      await carregar();
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg err';
    } finally {
      ev.target.value = '';
    }
  }
  const msgIdentidade = () => document.querySelector('[data-aba-form="identidade"] [data-msg]');
  $('arqLogo').addEventListener('change', (ev) =>
    enviarImagem(ev, '/conta/loja/logo', msgIdentidade(), {
      ok: 'Logo atualizado.',
      revisao: 'Logo enviado para a revisão da Mostraí — a vitrine mostra o logo atual até a aprovação.',
    }),
  );
  $('arqBanner').addEventListener('change', (ev) =>
    enviarImagem(ev, '/conta/loja/banner', msgIdentidade(), {
      ok: 'Banner atualizado.',
      revisao: 'Banner enviado para a revisão da Mostraí — a vitrine mostra o banner atual até a aprovação.',
    }),
  );
  $('arqGaleria').addEventListener('change', (ev) =>
    enviarImagem(ev, '/conta/loja/galeria', $('msgGaleria'), { ok: 'Foto adicionada à galeria.', revisao: '' }),
  );
  $('galeriaPainel').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-tirar-foto]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      await api('/conta/loja/galeria', { method: 'DELETE', body: JSON.stringify({ url: b.dataset.tirarFoto }) });
      $('msgGaleria').textContent = 'Foto removida.';
      $('msgGaleria').className = 'form-msg ok';
      await carregar();
    } catch (err) {
      b.disabled = false;
      $('msgGaleria').textContent = err.message;
      $('msgGaleria').className = 'form-msg err';
    }
  });

  // Conta primeiro (o cabeçalho, o perfil e a trava do e-mail são do layout).
  // Conta sem o papel 'loja' (sem loja, ou candidatura em análise): nem
  // pergunta pela loja — mostra o caminho da candidatura.
  async function semPapel() {
    let cand = null;
    try {
      cand = (await api('/conta/loja/candidatura')).candidatura;
    } catch {}
    const erro = new Error(cand ? 'candidatura em análise' : 'esta conta não tem loja');
    erro.status = cand ? 403 : 404;
    erro.candidatura = cand;
    return erro;
  }

  window
    .carregarConta()
    .then(async (conta) => {
      if (window.montarPerfil) window.montarPerfil(conta, () => {});
      if (conta && !(conta.papeis || []).includes('loja')) return mostrarSemLoja(await semPapel());
      return carregar();
    })
    // Falha transitória ao ler a conta não decide nada: a loja carrega igual
    // (o 401 de verdade a própria leitura da loja trata).
    .catch(() => carregar());
})();
