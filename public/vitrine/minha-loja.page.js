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
      'Aprovada — falta assinar',
      'A Mostraí aprovou a sua loja. Assine o plano no cartão na aba "05 Publicação & plano": a 1ª mensalidade é cobrada na hora, e o painel libera o perfil, os pontos e a vitrine.',
    ],
    teste_encerrado: [
      'err',
      'O teste grátis acabou',
      'A loja saiu da vitrine. Para voltar, assine o plano no cartão na aba "05 Publicação & plano" — a 1ª mensalidade é cobrada na hora da assinatura.',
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
    inadimplente: [
      'err',
      'Pagamento em atraso',
      'A loja saiu da vitrine até a mensalidade entrar. Se o cartão recusou, atualize o cartão na aba "05 Publicação & plano".',
    ],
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
          <div><dt>Pago até</dt><dd>${a.pago_ate ? dia(a.pago_ate) : a.teste_ate ? `teste grátis até ${dia(a.teste_ate)}` : 'nenhum pagamento registrado'}</dd></div>
        </dl>`
          : '';
    const cob = l.cobranca || {};
    if (l.situacao === 'na_vitrine' && cob.em_teste) {
      texto = `Teste grátis: ${cob.teste_dias_restantes === 1 ? 'último dia' : `faltam ${cob.teste_dias_restantes} dias`} (até ${dia(cob.teste_ate)}). Para continuar na vitrine depois, assine no cartão na aba "05 Publicação & plano".`;
    }
    const pagar =
      cob.pode_assinar || (cob.pode_atualizar_cartao && cob.cobranca_falhou)
        ? '<p class="u-m-0"><button type="button" class="btn primary mini" data-ir-aba="publicacao">Ver assinatura</button></p>'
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
        '<p class="empty-state">Nenhum espaço ainda. Cadastre o primeiro: outdoor, placa de rodovia, frontlight, empena, totem, painel de LED ou tela.</p>';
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
          }${V.seloCategoria(e.categoria)}</div>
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
  // comerciais, 03 Conteúdo & produtos, 04 Personalização & SEO e 05 Publicação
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
  const abaPedida = new URLSearchParams(window.location.search).get('aba');
  abrirAba(abaPedida || (window.location.hash || '').replace('#aba-', ''));
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ir-aba]');
    if (b) abrirAba(b.dataset.irAba, true);
  });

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

  const moedaBR = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const diasTexto = (n) => (n === 1 ? 'último dia' : `faltam ${n} dias`);

  // O estado da cobrança vem pronto do servidor (ficha.cobranca): aqui só se
  // traduz em texto e botões. Quem decide se pode é o servidor (409 se não).
  function textoDaCobranca(c, l) {
    if (!c.tem_assinatura) {
      return c.pode_assinar_de_novo
        ? '<p class="u-m-0">Sem assinatura ativa: a loja está fora da vitrine. Escolha um plano abaixo para assinar de novo.</p>'
        : '<p class="u-m-0">Sem plano contratado.</p>';
    }
    const linhas = [];
    if (c.em_teste) {
      linhas.push(
        `<p class="assinatura-teste"><b>Teste grátis: ${esc(diasTexto(c.teste_dias_restantes))}</b> (até ${esc(dia(c.teste_ate))}). A loja fica na vitrine sem cobrança até lá.</p>`,
        `<p class="u-m-0">Para continuar depois do teste, assine no cartão: a 1ª mensalidade (${esc(moedaBR(c.valor_mensal))}) é cobrada no momento da assinatura, e as seguintes todo mês. Sem assinatura, a loja sai da vitrine no fim do teste — nada é cobrado automaticamente.</p>`,
      );
    } else if (c.teste_encerrado) {
      linhas.push(
        `<p class="u-m-0"><b>O teste grátis acabou em ${esc(dia(c.teste_ate))}</b> e a loja saiu da vitrine. Assine no cartão para voltar: a 1ª mensalidade (${esc(moedaBR(c.valor_mensal))}) é cobrada na hora.</p>`,
      );
    } else if (c.no_cartao) {
      linhas.push(
        `<dl class="loja-contrato"><div><dt>Assinatura</dt><dd>No cartão · ${esc(moedaBR(c.valor_mensal))}/mês</dd></div>
          <div><dt>Pago até</dt><dd>${esc(dia(c.pago_ate))}</dd></div>
          <div><dt>${c.renovacao_cancelada ? 'Na vitrine até' : 'Próxima cobrança'}</dt><dd>${esc(dia(c.renovacao_cancelada ? c.fim : c.proxima_cobranca))}</dd></div></dl>`,
      );
      if (c.renovacao_cancelada) {
        linhas.push(
          `<p class="u-m-0">Renovação cancelada: não há novas cobranças, e a loja fica na vitrine até ${esc(dia(c.fim))}.</p>`,
        );
      }
      if (c.cobranca_falhou) {
        linhas.push(
          '<p class="aviso-trava">O cartão recusou a última cobrança. Atualize o cartão para a loja não sair da vitrine quando a tolerância acabar.</p>',
        );
      }
    } else if (c.pago_ate) {
      linhas.push(`<p class="u-m-0">Pago até ${esc(dia(c.pago_ate))} (registrado pela Mostraí).</p>`);
    } else if (l.status === 'aguardando_pagamento' || c.pode_assinar) {
      linhas.push(
        `<p class="u-m-0">Falta assinar no cartão: a 1ª mensalidade (${esc(moedaBR(c.valor_mensal))}) é cobrada no momento da assinatura, e a loja entra na vitrine assim que o pagamento é confirmado.</p>`,
      );
    }
    if (c.pode_assinar && !c.cartao_disponivel) {
      linhas.push(
        '<p class="aviso-trava">O pagamento no cartão está indisponível agora. Tente mais tarde ou fale com a Mostraí pelo <a href="/contato.html">contato</a>.</p>',
      );
    }
    return linhas.join('');
  }

  function botoesDaCobranca(c) {
    const b = [];
    if (c.pode_assinar && c.cartao_disponivel) {
      b.push(
        `<button type="button" class="btn primary" data-assinatura="checkout">Assinar no cartão · ${esc(moedaBR(c.valor_mensal))}/mês</button>`,
      );
    }
    if (c.pode_atualizar_cartao && c.cartao_disponivel) {
      b.push(
        `<button type="button" class="btn ${c.cobranca_falhou ? 'primary' : 'ghost'} mini" data-assinatura="cartao">Atualizar cartão</button>`,
      );
    }
    if (c.pode_cancelar) {
      b.push(
        '<button type="button" class="btn perigo-sutil mini" data-assinatura="cancelar">Cancelar renovação</button>',
      );
    }
    return b.join('');
  }

  async function desenharPublicacao(l) {
    const p = l.plano || {};
    const c = l.cobranca || {};
    const SIT = {
      na_vitrine: c.em_teste ? 'Na vitrine (teste grátis)' : 'Na vitrine (pública)',
      aguardando_pagamento: 'Aprovada — falta assinar',
      teste_encerrado: 'Fora da vitrine — teste grátis encerrado',
      inadimplente: 'Fora da vitrine — pagamento em atraso',
      vencida: 'Fora da vitrine — assinatura encerrada',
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
    // Loja antiga "por taxa" não tem assinatura: a caixa some.
    $('caixaAssinatura').hidden = l.modalidade === 'taxa' && !c.tem_assinatura;
    $('estadoAssinatura').innerHTML = textoDaCobranca(c, l);
    $('acoesAssinatura').innerHTML = botoesDaCobranca(c);
    $('notaPlanos').textContent = c.pode_trocar_plano
      ? 'Antes da primeira cobrança, troque de plano à vontade: o novo vale na hora (o limite de pontos precisa caber no plano escolhido).'
      : c.no_cartao && !c.renovacao_cancelada
        ? 'Assinatura no cartão não muda de valor: para trocar de plano, cancele a renovação e, quando o mês pago acabar, assine o novo plano aqui.'
        : '';
    try {
      const planos = await api('/marketplace/api/planos');
      const atual = c.plano_id || p.plano_id;
      $('planosDisponiveis').innerHTML = planos
        .map((x) => {
          let botao = '';
          if (c.pode_assinar_de_novo) {
            botao = `<button type="button" class="btn ${x.id === atual ? 'primary' : 'ghost'} mini" data-plano-op="nova" data-plano="${esc(x.id)}">Assinar o ${esc(x.nome)}</button>`;
          } else if (c.pode_trocar_plano && x.id !== atual) {
            botao = `<button type="button" class="btn ghost mini" data-plano-op="plano" data-plano="${esc(x.id)}">Trocar para o ${esc(x.nome)}</button>`;
          }
          return `<div class="plano-home">${V.cartaoDePlano(x, { atual: x.id === atual })}${botao}</div>`;
        })
        .join('');
    } catch {
      $('planosDisponiveis').innerHTML = '';
    }
    desenharMetricas(p);
  }

  async function desenharMetricas(p) {
    const caixa = $('caixaMetricas');
    caixa.hidden = Number(p.nivel_destaque) !== 3;
    if (caixa.hidden) return;
    try {
      const m = await api('/conta/loja/metricas');
      const linhas = (m.por_ponto || [])
        .map(
          (x) =>
            `<tr><td>${esc(x.nome || 'Página da loja')}</td><td>${esc(x.visualizacoes)}</td><td>${esc(x.cliques_whatsapp)}</td></tr>`,
        )
        .join('');
      $('metricasLoja').innerHTML = `<div class="metricas-grade">
          <div class="metrica"><b>${esc(m.total?.visualizacoes ?? 0)}</b> visualizações</div>
          <div class="metrica"><b>${esc(m.total?.cliques_whatsapp ?? 0)}</b> cliques no WhatsApp</div>
        </div>
        ${linhas ? `<div class="metricas-rolagem"><table class="tabela-metricas"><thead><tr><th>Página</th><th>Visualizações</th><th>Cliques no WhatsApp</th></tr></thead><tbody>${linhas}</tbody></table></div>` : '<p class="u-dim u-m-0">Ainda sem visitas registradas.</p>'}
        <p class="u-dim u-fs-78 u-m-0">Contagem desde ${esc(dia(m.desde))}. Só contadores por dia: sem IP, sem cookie, sem identificar quem visitou.</p>`;
    } catch (err) {
      $('metricasLoja').innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`;
    }
  }

  // Ações da assinatura. Assinar e atualizar cartão levam ao San Checkout (a
  // volta cai em ?aba=publicacao e o painel recarrega o estado).
  async function acaoDaAssinatura(caminho, corpo, b) {
    const msg = $('msgAssinatura');
    b.disabled = true;
    msg.className = 'form-msg';
    msg.textContent = 'Aguarde...';
    try {
      const r = await api(caminho, { method: 'POST', body: JSON.stringify(corpo || {}) });
      if (r.checkoutUrl) {
        msg.textContent = 'Abrindo o pagamento seguro...';
        window.location.assign(r.checkoutUrl);
        return;
      }
      await carregar();
      abrirAba('publicacao');
      return r;
    } catch (err) {
      b.disabled = false;
      msg.className = 'form-msg err';
      msg.textContent = err.message;
    }
  }
  $('aba-publicacao').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-assinatura], [data-plano-op]');
    if (!b || b.disabled) return;
    const acao = b.dataset.assinatura;
    if (acao === 'checkout') return acaoDaAssinatura('/conta/loja/assinatura/checkout', null, b);
    if (acao === 'cartao') return acaoDaAssinatura('/conta/loja/assinatura/cartao', null, b);
    if (acao === 'cancelar') {
      if (
        !window.confirm(
          'Cancelar a renovação? Não haverá novas cobranças, e a loja fica na vitrine até o fim do mês já pago.',
        )
      )
        return;
      const r = await acaoDaAssinatura('/conta/loja/assinatura/cancelar', null, b);
      if (r) informar(`Renovação cancelada. A loja fica na vitrine até ${dia(r.fim)}.`);
      return;
    }
    const plano = b.dataset.plano;
    if (b.dataset.planoOp === 'plano') {
      const r = await acaoDaAssinatura('/conta/loja/assinatura/plano', { plano_loja_id: plano }, b);
      if (r) informar('Plano trocado.');
      return;
    }
    if (b.dataset.planoOp === 'nova') {
      const r = await acaoDaAssinatura('/conta/loja/assinatura/nova', { plano_loja_id: plano }, b);
      if (r) informar('Plano escolhido. Agora assine no cartão para a loja voltar à vitrine.');
    }
  });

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
      desenharCategorias(loja.categorias || []);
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
    for (const el of document.querySelectorAll(
      '#formCategoria input, #formCategoria button, #listaCategorias button',
    )) {
      if (travada) el.disabled = true;
    }
    configTravada = travada;
    $('avisoTrava').hidden = !travada;
    $('avisoTrava').textContent =
      status === 'aguardando_pagamento'
        ? 'Perfil e espaços abrem depois da confirmação do pagamento pela Mostraí.'
        : 'Loja encerrada: perfil e espaços ficam só para consulta.';
    if (travada && !(LOJA?.espacos || []).length) {
      $('listaEspacos').innerHTML = `<p class="empty-state">${esc($('avisoTrava').textContent)}</p>`;
    }
  }

  // ------------------------------------------------------------ categorias da loja
  // Migration 130: a loja cria as próprias categorias (aba 03). Criar,
  // renomear, reordenar e excluir; excluir deixa os pontos "Sem categoria".
  // O servidor confere tudo (nome limpo, sem repetir, até 30, só a própria
  // loja) — aqui é só a tela.
  let CATEGORIAS = [];
  let renomeando = null;
  let configTravada = false;
  const pontosTexto = (n) => (n === 1 ? '1 ponto' : `${n} pontos`);

  function preencherSeletorDeCategoria(selecionada = $('eCategoria').value) {
    $('eCategoria').innerHTML = [
      '<option value="">Sem categoria</option>',
      ...CATEGORIAS.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`),
    ].join('');
    $('eCategoria').value = CATEGORIAS.some((c) => String(c.id) === String(selecionada)) ? String(selecionada) : '';
  }

  function desenharCategorias(lista) {
    CATEGORIAS = lista;
    preencherSeletorDeCategoria();
    $('listaCategorias').innerHTML = lista.length
      ? lista
          .map((c, i) => {
            if (renomeando === c.id) {
              return `<li data-categoria="${esc(c.id)}">
                <input id="renomear-${esc(c.id)}" maxlength="60" value="${esc(c.nome)}" autocomplete="off" aria-label="Novo nome de ${esc(c.nome)}">
                <span class="categoria-acoes">
                  <button type="button" class="btn primary mini" data-cat="salvar">Salvar</button>
                  <button type="button" class="btn ghost mini" data-cat="cancelar">Cancelar</button>
                </span></li>`;
            }
            return `<li data-categoria="${esc(c.id)}">
              <span class="categoria-nome">${esc(c.nome)}</span>
              <span class="badge badge-neutro">${esc(pontosTexto(c.total_espacos || 0))}</span>
              <span class="categoria-acoes">
                <button type="button" class="btn ghost mini" data-cat="subir" aria-label="Subir ${esc(c.nome)}"${i === 0 ? ' disabled' : ''}>↑</button>
                <button type="button" class="btn ghost mini" data-cat="descer" aria-label="Descer ${esc(c.nome)}"${i === lista.length - 1 ? ' disabled' : ''}>↓</button>
                <button type="button" class="btn ghost mini" data-cat="renomear">Renomear</button>
                <button type="button" class="btn perigo-sutil mini" data-cat="excluir">Excluir</button>
              </span></li>`;
          })
          .join('')
      : '<li class="u-dim">Nenhuma categoria ainda. Crie a primeira acima — ela aparece no formulário de cada ponto.</li>';
    const limite = Number($('limiteCategorias').textContent) || 30;
    $('btnCriarCategoria').disabled = configTravada || lista.length >= limite;
    if (configTravada) for (const b of $('listaCategorias').querySelectorAll('button')) b.disabled = true;
  }

  function avisoCategoria(texto, tipo = '') {
    $('msgCategoria').textContent = texto;
    $('msgCategoria').className = `form-msg ${tipo}`.trim();
  }

  async function criarCategoria(nome) {
    const c = await api('/conta/loja/categorias', { method: 'POST', body: JSON.stringify({ nome }) });
    desenharCategorias([...CATEGORIAS, c]);
    return c;
  }

  $('formCategoria').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nome = $('cNome').value.trim();
    if (!nome) return avisoCategoria('Escreva o nome da categoria.', 'err');
    avisoCategoria('Criando...');
    try {
      const c = await criarCategoria(nome);
      $('cNome').value = '';
      avisoCategoria(`Categoria "${c.nome}" criada. Escolha ela no formulário de cada ponto.`, 'ok');
    } catch (err) {
      avisoCategoria(V.frase(err.message), 'err');
    }
  });

  $('listaCategorias').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-cat]');
    if (!b || b.disabled) return;
    const li = b.closest('[data-categoria]');
    const idCat = Number(li.dataset.categoria);
    const c = CATEGORIAS.find((x) => x.id === idCat);
    if (!c) return;
    const acao = b.dataset.cat;
    try {
      if (acao === 'renomear' || acao === 'cancelar') {
        renomeando = acao === 'renomear' ? idCat : null;
        desenharCategorias(CATEGORIAS);
        if (renomeando) $(`renomear-${idCat}`)?.focus();
        return;
      }
      if (acao === 'salvar') {
        const nome = $(`renomear-${idCat}`).value.trim();
        const r = await api(`/conta/loja/categorias/${idCat}`, { method: 'PATCH', body: JSON.stringify({ nome }) });
        renomeando = null;
        avisoCategoria(`Categoria renomeada para "${r.nome}".`, 'ok');
        await carregar();
        return;
      }
      if (acao === 'subir' || acao === 'descer') {
        // Reordena a lista inteira (0, 1, 2...) e grava só o que mudou.
        const nova = [...CATEGORIAS];
        const i = nova.indexOf(c);
        const j = acao === 'subir' ? i - 1 : i + 1;
        if (j < 0 || j >= nova.length) return;
        [nova[i], nova[j]] = [nova[j], nova[i]];
        for (const [ordem, x] of nova.entries()) {
          if (x.ordem !== ordem) {
            await api(`/conta/loja/categorias/${x.id}`, { method: 'PATCH', body: JSON.stringify({ ordem }) });
          }
        }
        avisoCategoria('Ordem atualizada — é a ordem dos filtros na página da loja.', 'ok');
        await carregar();
        return;
      }
      if (acao === 'excluir') {
        const n = c.total_espacos || 0;
        const ok = window.confirm(
          n
            ? `Excluir a categoria "${c.nome}"? ${n === 1 ? 'O ponto dela continua cadastrado' : `Os ${n} pontos dela continuam cadastrados`}, só que sem categoria. Nenhum ponto é apagado.`
            : `Excluir a categoria "${c.nome}"? Nenhum ponto usa esta categoria.`,
        );
        if (!ok) return;
        const r = await api(`/conta/loja/categorias/${idCat}`, { method: 'DELETE' });
        avisoCategoria(
          r.espacos_sem_categoria
            ? `Categoria excluída. ${pontosTexto(r.espacos_sem_categoria)} ficaram sem categoria — continuam cadastrados.`
            : 'Categoria excluída.',
          'ok',
        );
        await carregar();
      }
    } catch (err) {
      avisoCategoria(V.frase(err.message), 'err');
    }
  });
  $('listaCategorias').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !ev.target.matches('input')) return;
    ev.preventDefault();
    ev.target.closest('li').querySelector('[data-cat="salvar"]')?.click();
  });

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
        'duracao_anuncio',
        'horario_exibicao',
        'whatsapp',
      ]) {
        if (formEspaco[campo]) formEspaco[campo].value = espaco[campo] ?? '';
      }
      formEspaco.beneficios.value = (espaco.beneficios || []).join('\n');
      formEspaco.categoria_id.value = espaco.categoria_id ? String(espaco.categoria_id) : '';
    } else if (LOJA) {
      formEspaco.cidade.value = LOJA.cidade || '';
      formEspaco.uf.value = LOJA.uf || '';
    }
    desenharFotosExtra();
    dlg.showModal();
  }

  // Fotos além da principal (até 4): só no ponto já salvo (precisa do id).
  function desenharFotosExtra() {
    const bloco = $('blocoFotosExtra');
    bloco.hidden = !editando;
    if (!editando) return;
    const fotos = editando.fotos_urls || [];
    $('fotosExtraPainel').innerHTML = fotos
      .map(
        (u) => `<figure class="u-m-0"><img src="${esc(u)}" alt="Foto extra de ${esc(editando.nome)}" loading="lazy">
          <button type="button" class="btn perigo-sutil mini" data-tirar-foto-extra="${esc(u)}">Remover</button></figure>`,
      )
      .join('');
    $('btnAddFotoExtra').hidden = fotos.length >= 4;
  }
  $('btnAddFotoExtra').addEventListener('click', () => $('arqFotoExtra').click());
  async function mexerNaFotoExtra(fazer) {
    const msg = formEspaco.querySelector('[data-msg]');
    msg.className = 'form-msg';
    msg.textContent = 'Enviando...';
    try {
      const r = await fazer();
      editando = { ...editando, fotos_urls: r.fotos_urls || [] };
      desenharFotosExtra();
      msg.textContent = r.revisao_exigida ? REVISAO : 'Fotos atualizadas.';
      msg.className = 'form-msg ok';
      carregar();
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg err';
    }
  }
  $('arqFotoExtra').addEventListener('change', (ev) => {
    const arq = ev.target.files[0];
    ev.target.value = '';
    if (!arq || !editando) return;
    const corpo = new FormData();
    corpo.append('arquivo', arq);
    mexerNaFotoExtra(() => api(`/conta/loja/espacos/${editando.id}/fotos`, { method: 'POST', body: corpo }));
  });
  $('fotosExtraPainel').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tirar-foto-extra]');
    if (!b || !editando) return;
    mexerNaFotoExtra(() =>
      api(`/conta/loja/espacos/${editando.id}/fotos`, {
        method: 'DELETE',
        body: JSON.stringify({ url: b.dataset.tirarFotoExtra }),
      }),
    );
  });
  dlg.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => dlg.close()));

  // Atalho: criar a categoria sem sair do formulário do ponto (o resto do que
  // foi preenchido fica como está) e já deixá-la escolhida.
  async function categoriaRapida() {
    const campo = $('eCategoriaNova');
    const msg = formEspaco.querySelector('[data-msg]');
    const nome = campo.value.trim();
    if (!nome) {
      msg.textContent = 'Escreva o nome da categoria nova.';
      msg.className = 'form-msg err';
      return;
    }
    try {
      const c = await criarCategoria(nome);
      preencherSeletorDeCategoria(c.id);
      campo.value = '';
      msg.textContent = `Categoria "${c.nome}" criada e escolhida para este ponto.`;
      msg.className = 'form-msg ok';
    } catch (err) {
      msg.textContent = V.frase(err.message);
      msg.className = 'form-msg err';
    }
  }
  $('btnCategoriaRapida').addEventListener('click', categoriaRapida);
  $('eCategoriaNova').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault(); // Enter aqui cria a categoria, não salva o ponto.
    categoriaRapida();
  });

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
    if (dados.whatsapp) dados.whatsapp = String(dados.whatsapp).replace(/\D/g, '');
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
