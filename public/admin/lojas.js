// Marketplace de Lojas — Admin → Lojas (migrations 123 e 124).
//
// Abas: Lojas (lista e ficha: status, contrato, pagamentos, espaços,
// contatos e histórico), Candidaturas (a fila do "Criar minha loja"), Planos
// de loja, Moderação (espaços de todas as lojas) e Avaliações (migration 125). Arquivo próprio, carregado ANTES de index.page.js (o mesmo arranjo
// de admin/trimundi.js): o módulo `lojas` de lá chama as funções daqui, e as
// peças de lá (api, pegar, abrirModal, caixaTabela...) são resolvidas na hora
// do uso. Toda regra é do servidor (/admin/lojas/*): esta tela só mostra e
// envia. Texto vindo do banco passa por esc() antes de virar HTML.
//
// O item "Lojas" só aparece no menu com o Marketplace ligado
// (MARKETPLACE_ATIVO=1 — GET /admin/marketplace/estado).
(() => {
  const doAdmin =
    (nome) =>
    (...args) =>
      window[nome](...args);
  const api = doAdmin('api');
  const pegar = doAdmin('pegar');
  const abrirModal = doAdmin('abrirModal');
  const confirmarModal = doAdmin('confirmarModal');
  const toast = doAdmin('toast');
  const vazio = doAdmin('vazio');
  const erroNoModal = doAdmin('erroNoModal');
  const caixaTabela = doAdmin('caixaTabela');
  const turbinarTabela = doAdmin('turbinarTabela');
  const migalha = doAdmin('migalha');
  const fichaCabecalho = doAdmin('fichaCabecalho');
  const fmt = doAdmin('fmt');
  const esc = (v) => window.esc(v ?? '');
  const dia = (v) => (v ? window.dataBR(v) : '—');

  const TIPOS = {
    tela_indoor: 'Tela ou mídia indoor',
    painel_led: 'Painel de LED',
    totem: 'Totem',
    outdoor: 'Outdoor, placa ou frontlight',
    empena: 'Empena',
    outro: 'Outro formato',
  };
  const SITUACAO = {
    na_vitrine: ['badge-ok', 'Na vitrine'],
    rascunho: ['badge-neutro', 'Rascunho'],
    aguardando_pagamento: ['badge-pendente', 'Aguardando pagamento'],
    suspensa: ['badge-err', 'Suspensa'],
    encerrada: ['badge-neutro', 'Encerrada'],
    conta_indisponivel: ['badge-err', 'Conta indisponível'],
    sem_assinatura: ['badge-pendente', 'Sem contrato'],
    aguardando_inicio: ['badge-info', 'Contrato a começar'],
    vencida: ['badge-err', 'Contrato vencido'],
    inadimplente: ['badge-err', 'Pagamento em atraso'],
  };
  const selo = (sit) => {
    const [classe, rotulo] = SITUACAO[sit] || ['badge-neutro', sit];
    return `<span class="badge ${classe}">${esc(rotulo)}</span>`;
  };
  const STATUS_ESPACO = {
    publicado: 'Na vitrine',
    pendente_aprovacao: 'Em análise',
    ajuste_solicitado: 'Ajuste solicitado',
    rascunho: 'Rascunho',
    pausado: 'Pausado',
    arquivado: 'Arquivado',
  };
  const MODALIDADE = { taxa: 'Por taxa', mensal: 'Contrato mensal', anual: 'Contrato Anual+' };
  const DISP = {
    disponivel: 'Disponível',
    parcialmente_lotado: 'Parcialmente lotado',
    temporariamente_indisponivel: 'Temporariamente indisponível',
    indisponivel: 'Indisponível',
  };
  const pct = (v) => `${Number(v ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

  // Aprovação comercial (consolidação, 03/12/2026): modelo único — a loja
  // nova entra num dos planos mensais (Start, Essencial, Pro), já com o plano
  // que a dona escolheu na candidatura marcado. Plano com dias de teste: a
  // loja fica ativa na hora e os dias grátis começam no início do contrato;
  // depois, a dona assina no cartão pelo painel. "Por taxa" e "Anual+" seguem
  // só para as lojas antigas (o servidor recusa na aprovação nova).
  function aprovarModal(loja, planos, aoConcluir) {
    const mensais = planos.filter((p) => p.ativo && p.modalidade === 'mensal' && Number(p.prazo_meses) === 1);
    const pedido = loja.plano_solicitado;
    const opcoes = mensais
      .map(
        (p) =>
          `<option value="${esc(p.id)}"${p.id === pedido ? ' selected' : ''}>${esc(p.nome)} · ${fmt(p.valor_mensal)}/mês${Number(p.dias_teste) ? ` · ${esc(p.dias_teste)} dias grátis` : ''}${p.id === pedido ? ' (escolhido pela loja)' : ''}</option>`,
      )
      .join('');
    const { form } = formularioModal({
      titulo: `Aprovar ${loja.nome}`,
      botao: 'Aprovar',
      campos: `
        ${campo('aprSlug', 'Endereço da loja (/loja/…)', 'name="slug" required maxlength="40" pattern="[a-z0-9-]+"', loja.slug)}
        <div><label for="aprPlano">Plano de loja${pedido ? ` <span class="u-fw-400">(escolhido: ${esc(pedido)})</span>` : ''}</label>
          <select id="aprPlano" name="plano_loja_id" required>${opcoes || '<option value="">— crie um plano mensal —</option>'}</select></div>
        ${campo('aprInicio', 'Início do contrato (os dias grátis contam daqui)', 'name="inicio" type="date"', new Date().toISOString().slice(0, 10))}
        <p class="u-dim u-fs-78 u-m-0">Com dias grátis, a loja fica ativa na hora, sem cartão. No fim do teste, sem a assinatura paga no cartão (que a dona faz no painel, pelo San Checkout), ela sai da vitrine sozinha. Sem dias grátis, a loja espera a 1ª mensalidade no cartão.</p>`,
      aoEnviar: async (dados) => {
        dados.modalidade = 'mensal';
        const r = await enviar(
          loja.candidatura_em ? `/admin/lojas/candidaturas/${loja.id}/aprovar` : `/admin/lojas/${loja.id}/aprovar`,
          'POST',
          dados,
        );
        toast(
          r.status === 'ativa'
            ? 'Loja aprovada e ativa (teste grátis começou).'
            : 'Loja aprovada — aguardando a assinatura no cartão.',
        );
        await aoConcluir();
      },
    });
    return form;
  }

  // Erro de escrita → mensagem do servidor.
  async function enviar(caminho, metodo, corpo) {
    const r = await api(caminho, { method: metodo, body: corpo ? JSON.stringify(corpo) : undefined });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dados.erro || 'não foi possível concluir');
    return dados;
  }

  // Formulário em modal: junta os campos, envia e fecha; erro fica no modal.
  function formularioModal({ titulo, campos, botao, aoEnviar, largo = false }) {
    const { dlg, fechar } = abrirModal({
      titulo,
      largo,
      corpo: `<form id="formLojaModal" class="modal-form" novalidate>${campos}<p class="form-msg" data-msg role="status"></p></form>`,
      rodape: `<button type="button" class="btn ghost" data-fechar>Cancelar</button>
        <button type="submit" form="formLojaModal" class="btn primary">${esc(botao)}</button>`,
    });
    const form = dlg.querySelector('#formLojaModal');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const dados = Object.fromEntries(new FormData(form));
      for (const k of Object.keys(dados)) if (dados[k] === '') dados[k] = null;
      const btn = dlg.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        await aoEnviar(dados, form);
        fechar();
      } catch (err) {
        erroNoModal(dlg, err.message);
        btn.disabled = false;
      }
    });
    return { dlg, form };
  }

  const campo = (id, rotulo, attrs = '', valor = '') =>
    `<div><label for="${id}">${rotulo}</label><input id="${id}" ${attrs} value="${esc(valor)}"></div>`;

  // ------------------------------------------------------------------ lista
  async function renderLista(el) {
    const lojas = await pegar('/admin/lojas');
    const linhas = lojas
      .map((l) => {
        const a = l.assinatura;
        return `<tr class="linha-clicavel" data-filtro="${esc(l.situacao)}" data-loja="${l.id}">
          <td><b>${esc(l.nome)}</b><small class="cat-detalhe">/loja/${esc(l.slug)}</small></td>
          <td>${esc(l.conta_nome)}</td>
          <td>${esc([l.cidade, l.uf].filter(Boolean).join('/')) || '<span class="u-dim">—</span>'}</td>
          <td>${selo(l.situacao)}${
            l.candidatura_em && l.status === 'rascunho'
              ? ` <a class="badge badge-pendente" href="#lojas/candidaturas">Candidatura${l.modalidade_solicitada ? ` · ${esc(MODALIDADE[l.modalidade_solicitada])}` : ''}</a>`
              : l.recusada_em
                ? ' <span class="badge badge-neutro">Recusada</span>'
                : ''
          }</td>
          <td>${a ? `${dia(a.inicio)} a ${dia(a.fim)}` : '<span class="u-dim">—</span>'}</td>
          <td>${a?.pago_ate ? dia(a.pago_ate) : '<span class="u-dim">—</span>'}</td>
        </tr>`;
      })
      .join('');
    const conta = (s) => lojas.filter((l) => l.situacao === s).length;
    el.innerHTML = `
      <div class="barra-pagina">
        <p class="barra-pagina-texto">${conta('na_vitrine')} na vitrine · ${lojas.length} no total</p>
        <button class="btn primary" type="button" id="btnNovaLoja">+ Nova loja</button>
      </div>
      ${
        lojas.length
          ? caixaTabela({
              chips: [
                { valor: '', nome: 'Todas' },
                { valor: 'na_vitrine', nome: 'Na vitrine' },
                { valor: 'rascunho', nome: 'Rascunho' },
                { valor: 'inadimplente', nome: 'Em atraso' },
                { valor: 'vencida', nome: 'Vencidas' },
                { valor: 'suspensa', nome: 'Suspensas' },
              ],
              html: `<table><thead><tr><th data-ord>Loja</th><th data-ord>Conta</th><th data-ord>Cidade</th><th data-ord>Situação</th><th data-ord>Contrato</th><th data-ord>Pago até</th></tr></thead><tbody>${linhas}</tbody></table>`,
              unidade: 'loja|lojas',
            })
          : vazio('Nenhuma loja ainda', 'Crie a primeira a partir de uma conta da Mostraí.')
      }`;
    const caixa = el.querySelector('.tabela-caixa');
    if (caixa) turbinarTabela(caixa);
    el.querySelectorAll('tr[data-loja]').forEach((tr) =>
      tr.addEventListener('click', () => {
        location.hash = `lojas/lojas/${tr.dataset.loja}`;
      }),
    );
    el.querySelector('#btnNovaLoja').addEventListener('click', () => novaLoja());
  }

  // Nova loja: escolhe a conta (busca), dá o endereço e o nome. A conta ganha
  // o papel 'loja' no servidor.
  function novaLoja() {
    const { dlg, form } = formularioModal({
      titulo: 'Nova loja',
      botao: 'Criar loja',
      campos: `
        <div><label for="lojaBusca">Conta dona da loja</label>
          <input id="lojaBusca" type="search" placeholder="Nome, e-mail ou número da conta" autocomplete="off">
          <input type="hidden" name="conta_id">
          <ul class="lojas-contas" data-contas></ul>
          <p class="u-dim u-fs-85 u-m-0" data-conta-escolhida>Nenhuma conta escolhida.</p></div>
        ${campo('lojaNome', 'Nome da loja', 'name="nome" maxlength="80" required')}
        ${campo('lojaSlug', 'Endereço público (/loja/...)', 'name="slug" maxlength="40" pattern="[a-z0-9-]+" required placeholder="extradoor"')}
        <div class="campos">
          ${campo('lojaDoc', 'CNPJ ou CPF', 'name="documento" inputmode="numeric" maxlength="18"')}
          ${campo('lojaRazao', 'Razão social', 'name="razao_social" maxlength="120"')}
        </div>
        <div class="campos">
          ${campo('lojaCidade', 'Cidade', 'name="cidade" maxlength="80"')}
          ${campo('lojaUf', 'UF', 'name="uf" maxlength="2"')}
        </div>`,
      aoEnviar: async (dados) => {
        if (!dados.conta_id) throw new Error('escolha a conta dona da loja');
        const loja = await enviar('/admin/lojas', 'POST', dados);
        toast('Loja criada.');
        location.hash = `lojas/lojas/${loja.id}`;
      },
    });
    const busca = dlg.querySelector('#lojaBusca');
    const lista = dlg.querySelector('[data-contas]');
    const escolhida = dlg.querySelector('[data-conta-escolhida]');
    let timer = null;
    busca.addEventListener('input', () => {
      clearTimeout(timer);
      const termo = busca.value.trim();
      if (termo.length < 2) {
        lista.innerHTML = '';
        return;
      }
      timer = setTimeout(async () => {
        try {
          const contas = await pegar(`/admin/lojas/contas?busca=${encodeURIComponent(termo)}`);
          lista.innerHTML = contas.length
            ? contas
                .map(
                  (c) =>
                    `<li><button type="button" class="btn-linha" data-conta="${c.id}" data-nome="${esc(c.nome_empresa)}">#${c.id} · ${esc(c.nome_empresa)} <span class="u-dim">${esc(c.contato_email || '')}</span></button></li>`,
                )
                .join('')
            : '<li class="u-dim">Nenhuma conta sem loja com esse termo.</li>';
        } catch {
          lista.innerHTML = '<li class="u-txt-erro">Não foi possível buscar agora.</li>';
        }
      }, 250);
    });
    lista.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-conta]');
      if (!b) return;
      form.conta_id.value = b.dataset.conta;
      escolhida.textContent = `Conta escolhida: #${b.dataset.conta} · ${b.dataset.nome}`;
      if (!form.nome.value) form.nome.value = b.dataset.nome;
      if (!form.slug.value) {
        form.slug.value = b.dataset.nome
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
      }
      lista.innerHTML = '';
    });
  }

  // ------------------------------------------------------------------ ficha
  async function renderFicha(el, lojaId) {
    let l;
    try {
      l = await pegar(`/admin/lojas/${lojaId}`);
    } catch {
      el.innerHTML = '<p class="form-msg err">Loja não encontrada. <a href="#lojas/lojas">Voltar</a></p>';
      return;
    }
    const [planos, contatos] = await Promise.all([
      pegar('/admin/lojas/planos'),
      pegar(`/admin/lojas/${lojaId}/contatos`),
    ]);
    const a = l.assinatura;
    const recarregar = () => renderFicha(el, lojaId);

    const acoesStatus = {
      rascunho: [],
      aguardando_pagamento: [],
      ativa: [['suspensa', 'Suspender', 'ghost']],
      suspensa: [['ativa', 'Reativar', 'primary']],
      encerrada: [],
    }[l.status];
    const botoesStatus = [
      l.status === 'rascunho'
        ? '<button type="button" class="btn primary mini" data-aprovar-loja>Aprovar…</button>'
        : '',
      ...(acoesStatus || []).map(
        ([s, rotulo, estilo]) =>
          `<button type="button" class="btn ${estilo} mini" data-status="${s}">${rotulo}</button>`,
      ),
      l.status !== 'encerrada'
        ? '<button type="button" class="btn perigo-sutil mini" data-status="encerrada">Encerrar</button>'
        : '',
    ].join('');

    const c = l.condicoes || {};
    const condicoes = c.modalidade
      ? `<dl class="lojas-kv">
          <div><dt>Modalidade</dt><dd>${esc(MODALIDADE[c.modalidade])}${c.modalidade_solicitada && c.modalidade_solicitada !== c.modalidade ? ` <span class="u-dim">(pedida: ${esc(MODALIDADE[c.modalidade_solicitada])})</span>` : ''}</dd></div>
          <div><dt>Taxa da Mostraí por venda</dt><dd>${c.taxa_percentual === null ? '—' : pct(c.taxa_percentual)} <span class="u-dim">(${c.origem_taxa === 'loja' ? 'definida na loja' : 'do plano'})</span></dd></div>
          <div><dt>Tarifa do meio de pagamento</dt><dd>por conta da loja${c.isencao_tarifa_gateway ? '' : ' (sem isenção)'}</dd></div>
        </dl>
        ${['ativa', 'suspensa', 'aguardando_pagamento'].includes(l.status) ? '<div class="lojas-botoes"><button type="button" class="btn ghost mini" data-condicoes>Alterar condições…</button></div>' : ''}`
      : `<p class="u-dim">${l.modalidade_solicitada ? `Pediu ${esc(MODALIDADE[l.modalidade_solicitada])}. ` : ''}As condições são definidas na aprovação.</p>`;
    const avisoPagamento =
      l.status === 'aguardando_pagamento'
        ? '<p class="aviso-info">Aprovada: a loja está fora da vitrine e com a configuração fechada até a 1ª mensalidade entrar — a dona assina no cartão pelo painel (San Checkout). Pagamento combinado por fora: registre-o no botão abaixo.</p>'
        : '';
    const contrato = a
      ? `<dl class="lojas-kv">
          <div><dt>Plano</dt><dd>${esc(a.plano_loja_id)} · ${a.modalidade === 'anual' ? 'Anual' : 'Mensal'} · ${esc(a.prazo_meses)} m</dd></div>
          <div><dt>Valor</dt><dd>${fmt(a.valor_mensal)} / mês${Number(a.taxa_percentual) ? ` · taxa ${esc(a.taxa_percentual)}% (só quando houver venda)` : ''}</dd></div>
          <div><dt>Vigência</dt><dd>${dia(a.inicio)} a ${dia(a.fim)}</dd></div>
          <div><dt>Pago até</dt><dd>${a.pago_ate ? dia(a.pago_ate) : 'nada pago ainda'} · tolerância ${esc(a.dias_tolerancia)} dias</dd></div>
          ${a.teste_ate ? `<div><dt>Teste grátis</dt><dd>até ${dia(a.teste_ate)}</dd></div>` : ''}
          <div><dt>Cartão (San Checkout)</dt><dd>${a.checkout_assinatura ? `assinatura ativa${a.renovacao_cancelada_em ? ` · renovação cancelada em ${dia(a.renovacao_cancelada_em)}` : ''}${a.cobranca_falhou_em ? ` · <b>cobrança recusada em ${dia(a.cobranca_falhou_em)}</b>` : ''}` : a.checkout_id ? 'ainda não assinou' : 'fora do cartão (contrato antigo)'}</dd></div>
        </dl>
        <div class="lojas-botoes">
          <button type="button" class="btn primary mini" data-pagamento="${a.id}">Registrar pagamento</button>
          <button type="button" class="btn ghost mini" data-nova-assinatura>Renovar (após vencer)</button>
          <button type="button" class="btn perigo-sutil mini" data-cancelar="${a.id}">Cancelar contrato</button>
        </div>`
      : `${vazio('Sem contrato ativo', 'A loja só aparece na vitrine com um plano de loja vigente e em dia.')}
        <div class="lojas-botoes"><button type="button" class="btn primary mini" data-nova-assinatura>Nova assinatura</button></div>`;

    const espacos = l.espacos || [];
    const tabelaEspacos = espacos.length
      ? `<table class="lojas-tabela"><thead><tr><th>Espaço</th><th>Tipo</th><th>Cidade</th><th>Status</th><th><span class="u-sr">Ação</span></th></tr></thead><tbody>${espacos
          .map(
            (
              e,
            ) => `<tr><td><b>${esc(e.nome)}</b>${e.bloqueado_admin_em ? `<small class="cat-detalhe u-txt-erro">bloqueado: ${esc(e.bloqueado_motivo)}</small>` : ''}</td>
              <td>${esc(TIPOS[e.tipo] || e.tipo)}${e.categoria?.nome ? `<small class="cat-detalhe">${esc(e.categoria.nome)}</small>` : ''}</td><td>${esc(e.cidade)}/${esc(e.uf)}</td><td>${esc(STATUS_ESPACO[e.status] || e.status)}</td>
              <td class="u-ta-r">${
                e.bloqueado_admin_em
                  ? `<button type="button" class="btn-linha" data-liberar="${e.id}">Liberar</button>`
                  : `<button type="button" class="btn-linha" data-bloquear="${e.id}">Bloquear</button>`
              }</td></tr>`,
          )
          .join('')}</tbody></table>`
      : vazio('Nenhum espaço cadastrado', 'A dona da loja cadastra os espaços pelo painel dela.');

    // Categorias criadas pela loja (migration 130): sem curadoria prévia — o
    // Admin exclui uma imprópria (os espaços ficam "Sem categoria").
    const categorias = l.categorias || [];
    const listaCategorias = categorias.length
      ? `<table class="lojas-tabela"><thead><tr><th>Categoria</th><th>Espaços</th><th><span class="u-sr">Ação</span></th></tr></thead><tbody>${categorias
          .map(
            (c) => `<tr><td>${esc(c.nome)}</td><td>${esc(c.total_espacos)}</td>
              <td class="u-ta-r"><button type="button" class="btn-linha" data-excluir-categoria="${esc(c.id)}" data-nome="${esc(c.nome)}">Excluir</button></td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="u-dim">A loja ainda não criou categorias.</p>';

    const h = l.historico || { assinaturas: [], eventos: [] };
    const historicoPagamentos = h.assinaturas.length
      ? `<table class="lojas-tabela"><thead><tr><th>Contrato</th><th>Vigência</th><th>Status</th><th>Pagamentos</th></tr></thead><tbody>${h.assinaturas
          .map(
            (
              s,
            ) => `<tr><td>${esc(s.plano_loja_id)} · ${fmt(s.valor_mensal)}/mês</td><td>${dia(s.inicio)} a ${dia(s.fim)}</td><td>${esc(s.status)}</td>
              <td>${
                s.pagamentos.length
                  ? s.pagamentos
                      .map(
                        (p) =>
                          `${dia(p.registrado_em)}: ${fmt(p.valor)} (${esc(p.meio)}${p.referencia ? ` · ${esc(p.referencia)}` : ''}) até ${dia(p.pago_ate)}`,
                      )
                      .join('<br>')
                  : '<span class="u-dim">nenhum</span>'
              }</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="u-dim">Nenhum contrato ainda.</p>';
    const eventos = h.eventos.length
      ? `<ul class="lojas-eventos">${h.eventos
          .map(
            (ev) =>
              `<li><span class="u-dim">${dia(ev.ocorrido_em)}</span> ${esc(ev.acao.replace(/_/g, ' '))} <span class="u-dim">· ${esc(ev.autor)}</span></li>`,
          )
          .join('')}</ul>`
      : '<p class="u-dim">Sem eventos.</p>';
    const listaContatos = contatos.length
      ? `<ul class="lojas-eventos">${contatos
          .slice(0, 20)
          .map(
            (c) =>
              `<li><span class="u-dim">${dia(c.criado_em)}</span> <b>${esc(c.nome)}</b> · ${esc(c.email)}${c.espaco_nome ? ` · ${esc(c.espaco_nome)}` : ''}${c.respondido_em ? ' · respondido' : c.lido_em ? ' · lido' : ' · <b>novo</b>'}</li>`,
          )
          .join('')}</ul>`
      : '<p class="u-dim">Nenhum pedido de orçamento ainda.</p>';

    el.innerHTML = `
      ${migalha([{ rotulo: 'Lojas', href: '#lojas/lojas' }, { rotulo: l.nome }])}
      <div class="ficha-candidatura lojas-ficha">
        ${fichaCabecalho({
          foto: l.logo_url ? `<img src="${esc(l.logo_url)}" alt="">` : '<div class="ponto-foto-placeholder"></div>',
          nome: esc(l.nome),
          badge: selo(l.situacao),
          endereco: `<a href="/loja/${encodeURIComponent(l.slug)}" target="_blank" rel="noopener">/loja/${esc(l.slug)}</a>${l.cidade ? ` · ${esc(l.cidade)}${l.uf ? `/${esc(l.uf)}` : ''}` : ''}`,
          meta: `Conta #${esc(l.conta_id)}${l.documento ? ` · documento ${esc(l.documento)}` : ''}${l.razao_social ? ` · ${esc(l.razao_social)}` : ''}${l.motivo_status ? ` · motivo: ${esc(l.motivo_status)}` : ''}`,
        })}
        <div class="lojas-botoes">${botoesStatus}<button type="button" class="btn ghost mini" data-editar>Editar cadastro</button>
          <button type="button" class="btn ghost mini" data-escolher-arquivo="arqLogoAdmin">Trocar logo</button>
          <input type="file" id="arqLogoAdmin" accept="image/jpeg,image/png,image/webp" hidden>
          <button type="button" class="btn ghost mini" data-escolher-arquivo="arqBannerAdmin">Trocar banner</button>
          <input type="file" id="arqBannerAdmin" accept="image/jpeg,image/png,image/webp" hidden></div>
        <p class="u-m-0"><b>Plano:</b> ${esc(l.plano?.plano_nome || 'sem plano')} · ${esc(l.plano?.espacos_ativos ?? 0)}${l.plano?.limite_espacos ? `/${esc(l.plano.limite_espacos)}` : ''} pontos ativos${l.plano?.limite_espacos ? '' : ' (ilimitado)'}${l.plano?.selo ? ` · selo ${esc(l.plano.selo)}` : ''}</p>
        ${
          (l.galeria_urls || []).length
            ? `<h4 class="lojas-titulo">Galeria (${l.galeria_urls.length})</h4><div class="lojas-galeria">${l.galeria_urls
                .map(
                  (u) =>
                    `<figure><img src="${esc(u)}" alt="Foto da galeria"><button type="button" class="btn-linha" data-tirar-foto="${esc(u)}">Remover</button></figure>`,
                )
                .join('')}</div>`
            : ''
        }

        <h4 class="lojas-titulo">Condições comerciais</h4>
        ${condicoes}
        <h4 class="lojas-titulo">Contrato com a Mostraí</h4>
        ${avisoPagamento}
        ${c.modalidade === 'taxa' && !a ? '<p class="u-dim">Modalidade por taxa: sem contrato nem mensalidade.</p>' : contrato}
        <h4 class="lojas-titulo">Espaços (${espacos.length})</h4>
        ${tabelaEspacos}
        <h4 class="lojas-titulo">Categorias da loja (${categorias.length})</h4>
        ${listaCategorias}
        <h4 class="lojas-titulo">Pedidos de orçamento (${l.contatos?.total ?? 0}${l.contatos?.novos ? `, ${l.contatos.novos} novos` : ''})</h4>
        ${listaContatos}
        <h4 class="lojas-titulo">Contratos e pagamentos</h4>
        ${historicoPagamentos}
        <h4 class="lojas-titulo">Histórico</h4>
        ${eventos}
      </div>`;

    // Status (motivo obrigatório para suspender e encerrar).
    el.querySelectorAll('[data-status]').forEach((b) =>
      b.addEventListener('click', () => {
        const status = b.dataset.status;
        const pedeMotivo = status === 'suspensa' || status === 'encerrada';
        if (!pedeMotivo) {
          return enviar(`/admin/lojas/${lojaId}/status`, 'POST', { status })
            .then(() => {
              toast('Loja atualizada.');
              recarregar();
            })
            .catch((err) => toast(err.message, 'err'));
        }
        formularioModal({
          titulo: status === 'suspensa' ? 'Suspender loja' : 'Encerrar loja',
          botao: status === 'suspensa' ? 'Suspender' : 'Encerrar',
          campos: `<div><label for="lojaMotivo">Motivo</label><textarea id="lojaMotivo" name="motivo" rows="3" maxlength="300" required></textarea></div>
            ${status === 'encerrada' ? '<p class="aviso-info u-m-0">Encerrada é final: a loja sai da vitrine e não volta.</p>' : ''}`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/${lojaId}/status`, 'POST', { status, motivo: dados.motivo });
            toast('Loja atualizada.');
            recarregar();
          },
        });
      }),
    );

    el.querySelector('[data-aprovar-loja]')?.addEventListener('click', () => aprovarModal(l, planos, recarregar));
    el.querySelector('[data-condicoes]')?.addEventListener('click', () => {
      const { dlg } = formularioModal({
        titulo: 'Condições comerciais',
        botao: 'Salvar condições',
        campos: `<div><label for="cModalidade">Modalidade</label><select id="cModalidade" name="modalidade">${Object.entries(
          MODALIDADE,
        )
          .map(([v, r]) => `<option value="${v}"${v === c.modalidade ? ' selected' : ''}>${esc(r)}</option>`)
          .join('')}</select></div>
          ${campo('cPct', 'Percentual da Mostraí por venda (%) — por taxa', 'name="taxa_percentual" inputmode="decimal"', c.modalidade === 'taxa' ? c.taxa_percentual : '')}
          <p class="u-dim u-fs-78 u-m-0">Para ir ao contrato mensal ou Anual+, crie antes o contrato da modalidade ("Nova assinatura"). Para ir à taxa, informe o percentual; um contrato em curso você cancela à parte. Loja aguardando o primeiro pagamento que vai para a taxa fica ativa na hora.</p>`,
        aoEnviar: async (dados) => {
          if (dados.taxa_percentual) dados.taxa_percentual = String(dados.taxa_percentual).replace(',', '.');
          const r = await enviar(`/admin/lojas/${lojaId}/condicoes`, 'POST', dados);
          toast(
            l.status === 'aguardando_pagamento' && r?.loja_status === 'ativa'
              ? 'Condições salvas — loja ativa (por taxa não há pagamento a esperar).'
              : 'Condições salvas.',
          );
          recarregar();
        },
      });
      return dlg;
    });

    el.querySelector('[data-editar]')?.addEventListener('click', () =>
      formularioModal({
        titulo: 'Editar cadastro da loja',
        botao: 'Salvar',
        campos: `${campo('eNome', 'Nome', 'name="nome" maxlength="80"', l.nome)}
          <div class="campos">${campo('eDoc', 'CNPJ ou CPF', 'name="documento" maxlength="18"', l.documento)}${campo('eRazao', 'Razão social', 'name="razao_social" maxlength="120"', l.razao_social)}</div>
          <div class="campos">${campo('eEmail', 'E-mail', 'name="email" type="email" maxlength="200"', l.email)}${campo('eTel', 'Telefone', 'name="telefone" maxlength="20"', l.telefone)}</div>
          <div class="campos">${campo('eCidade', 'Cidade', 'name="cidade" maxlength="80"', l.cidade)}${campo('eUf', 'UF', 'name="uf" maxlength="2"', l.uf)}</div>`,
        aoEnviar: async (dados) => {
          await enviar(`/admin/lojas/${lojaId}`, 'PATCH', dados);
          toast('Cadastro salvo.');
          recarregar();
        },
      }),
    );

    for (const [inputId, alvo, nome] of [
      ['arqLogoAdmin', 'logo', 'o logo'],
      ['arqBannerAdmin', 'banner', 'o banner'],
    ]) {
      el.querySelector(`#${inputId}`).addEventListener('change', async (ev) => {
        const arquivo = ev.target.files[0];
        if (!arquivo) return;
        const corpo = new FormData();
        corpo.append('arquivo', arquivo);
        const r = await fetch(`${API_BASE_URL}/admin/lojas/${lojaId}/${alvo}`, {
          method: 'POST',
          credentials: 'include',
          body: corpo,
        }).catch(() => null);
        if (!r?.ok)
          return toast((await r?.json().catch(() => ({})))?.erro || `Não foi possível enviar ${nome}.`, 'err');
        toast('Imagem atualizada.');
        recarregar();
      });
    }
    // Moderação da galeria: a foto sai da página e do bucket.
    el.querySelectorAll('[data-tirar-foto]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await enviar(`/admin/lojas/${lojaId}/galeria`, 'DELETE', { url: b.dataset.tirarFoto });
          toast('Foto removida da galeria.');
          recarregar();
        } catch (err) {
          b.disabled = false;
          toast(err.message, 'err');
        }
      }),
    );

    el.querySelectorAll('[data-nova-assinatura]').forEach((b) =>
      b.addEventListener('click', () => {
        const ativos = planos.filter((p) => p.ativo);
        if (!ativos.length) return toast('Crie um plano de loja antes (aba Planos de loja).', 'err');
        formularioModal({
          titulo: a ? 'Renovar contrato' : 'Nova assinatura',
          botao: 'Criar contrato',
          campos: `<div><label for="aPlano">Plano de loja</label><select id="aPlano" name="plano_loja_id">${ativos
            .map(
              (p) =>
                `<option value="${esc(p.id)}">${esc(p.nome)} — ${fmt(p.valor_mensal)}/mês · ${esc(p.prazo_meses)} meses</option>`,
            )
            .join('')}</select></div>
            ${campo('aInicio', 'Início do contrato', 'name="inicio" type="date"')}
            <p class="u-dim u-fs-85 u-m-0">Vazio = hoje. O fim é o início + o prazo do plano − 1 dia. Renovação só depois de o contrato atual vencer.</p>`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/${lojaId}/assinaturas`, 'POST', dados);
            toast('Contrato criado.');
            recarregar();
          },
        });
      }),
    );

    el.querySelector('[data-pagamento]')?.addEventListener('click', () =>
      formularioModal({
        titulo: 'Registrar pagamento',
        botao: 'Registrar',
        campos: `${campo('pAte', 'Pago até (último dia coberto)', `name="pago_ate" type="date" required max="${esc(a.fim)}"`)}
          <div class="campos">${campo('pValor', 'Valor (R$)', 'name="valor" inputmode="decimal" required')}${campo('pMeio', 'Meio', 'name="meio" maxlength="40" required placeholder="Pix, boleto, transferência"')}</div>
          ${campo('pRef', 'Referência', 'name="referencia" maxlength="120" placeholder="Comprovante, id da transação"')}
          <p class="u-dim u-fs-85 u-m-0">O registro não se altera depois. Fora do contrato ou para trás, o servidor recusa.</p>`,
        aoEnviar: async (dados) => {
          if (dados.valor) dados.valor = String(dados.valor).replace(',', '.');
          const r = await enviar(`/admin/lojas/assinaturas/${a.id}/pagamentos`, 'POST', dados);
          toast(
            l.status === 'aguardando_pagamento' && r.loja_status === 'ativa'
              ? 'Pagamento registrado — a loja foi liberada.'
              : 'Pagamento registrado.',
          );
          recarregar();
        },
      }),
    );

    el.querySelector('[data-cancelar]')?.addEventListener('click', () =>
      formularioModal({
        titulo: 'Cancelar contrato',
        botao: 'Cancelar contrato',
        campos: `<div><label for="cMotivo">Motivo</label><textarea id="cMotivo" name="motivo" rows="3" maxlength="300" required></textarea></div>
          <p class="aviso-info u-m-0">A loja sai da vitrine na hora.</p>`,
        aoEnviar: async (dados) => {
          await enviar(`/admin/lojas/assinaturas/${a.id}/cancelar`, 'POST', dados);
          toast('Contrato cancelado.');
          recarregar();
        },
      }),
    );

    ligarModeracao(el, lojaId, recarregar);

    el.querySelectorAll('[data-excluir-categoria]').forEach((b) =>
      b.addEventListener('click', async () => {
        const ok = await confirmarModal({
          titulo: 'Excluir categoria',
          texto: `<p>Excluir a categoria <b>${esc(b.dataset.nome)}</b>? Os espaços dela continuam cadastrados, sem categoria.</p>`,
          botao: 'Excluir',
        });
        if (!ok) return;
        try {
          const r = await enviar(`/admin/lojas/${lojaId}/categorias/${b.dataset.excluirCategoria}`, 'DELETE');
          toast(
            `Categoria excluída${r?.espacos_sem_categoria ? ` — ${r.espacos_sem_categoria} espaço(s) sem categoria` : ''}.`,
          );
          recarregar();
        } catch (err) {
          toast(err.message, 'err');
        }
      }),
    );
  }

  // Bloquear / liberar espaço (ficha da loja e aba Moderação).
  function ligarModeracao(el, lojaFixa, recarregar) {
    el.querySelectorAll('[data-bloquear]').forEach((b) =>
      b.addEventListener('click', () => {
        const lojaId = lojaFixa || b.dataset.loja;
        formularioModal({
          titulo: 'Bloquear espaço',
          botao: 'Bloquear',
          campos: `<div><label for="mMotivo">Motivo (a dona vê)</label><textarea id="mMotivo" name="motivo" rows="3" maxlength="300" required placeholder="Ex.: foto sem relação com o espaço"></textarea></div>
            <p class="aviso-info u-m-0">O espaço sai da vitrine e a dona não consegue publicar de novo até você liberar.</p>`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/${lojaId}/espacos/${b.dataset.bloquear}/moderacao`, 'POST', {
              acao: 'bloquear',
              motivo: dados.motivo,
            });
            toast('Espaço bloqueado.');
            recarregar();
          },
        });
      }),
    );
    el.querySelectorAll('[data-liberar]').forEach((b) =>
      b.addEventListener('click', async () => {
        const lojaId = lojaFixa || b.dataset.loja;
        const ok = await confirmarModal({
          titulo: 'Liberar espaço',
          texto: '<p>O espaço continua pausado. A dona pode publicar de novo pelo painel dela.</p>',
          botao: 'Liberar',
        });
        if (!ok) return;
        try {
          await enviar(`/admin/lojas/${lojaId}/espacos/${b.dataset.liberar}/moderacao`, 'POST', { acao: 'liberar' });
          toast('Espaço liberado.');
          recarregar();
        } catch (err) {
          toast(err.message, 'err');
        }
      }),
    );
  }

  window.renderLojasLista = (el, resto) => (resto ? renderFicha(el, Number(resto)) : renderLista(el));

  // ------------------------------------------------------------------ planos
  window.renderLojasPlanos = async function renderLojasPlanos(el) {
    const planos = await pegar('/admin/lojas/planos');
    const recarregar = () => renderLojasPlanos(el);
    el.innerHTML = `
      <div class="barra-pagina">
        <p class="barra-pagina-texto">O que a Mostraí cobra de cada loja para estar no Marketplace. Mudar um plano não muda contrato já assinado.</p>
        <button class="btn primary" type="button" id="btnNovoPlano">+ Novo plano de loja</button>
      </div>
      ${
        planos.length
          ? `<div class="tabela-caixa"><div class="rolagem"><table><thead><tr><th>Plano</th><th>Modalidade</th><th>Prazo</th><th>Valor</th><th>Taxa sobre vendas</th><th>Tolerância</th><th>Pontos</th><th>Destaque</th><th>Ativo</th><th><span class="u-sr">Ação</span></th></tr></thead><tbody>${planos
              .map(
                (p) => `<tr><td><b>${esc(p.nome)}</b><small class="cat-detalhe">${esc(p.id)}</small></td>
                  <td>${p.modalidade === 'anual' ? 'Anual+' : 'Mensal'}</td><td>${esc(p.prazo_meses)} meses</td>
                  <td>${fmt(p.valor_mensal)}/mês</td><td>${esc(p.taxa_percentual)}%</td><td>${esc(p.dias_tolerancia)} dias</td>
                  <td>${p.limite_espacos ? `até ${esc(p.limite_espacos)}` : 'ilimitado'}</td><td>${esc(['', 'Start', 'Essencial (Verificada)', 'Pro'][p.nivel_destaque] || p.nivel_destaque)}</td>
                  <td>${p.ativo ? 'Sim' : '<span class="u-dim">Não</span>'}</td>
                  <td class="u-ta-r"><button type="button" class="btn-linha" data-plano="${esc(p.id)}">Editar</button></td></tr>`,
              )
              .join('')}</tbody></table></div></div>
            <p class="u-dim u-fs-85">A taxa sobre vendas fica registrada no contrato, mas não é cobrada nesta versão: venda ao comprador depende da V2 do San Checkout.</p>`
          : vazio('Nenhum plano de loja', 'Crie o Mensal e o Anual+ com os valores que a Mostraí vai cobrar.')
      }`;
    const formPlano = (p) =>
      formularioModal({
        titulo: p ? 'Editar plano de loja' : 'Novo plano de loja',
        botao: p ? 'Salvar' : 'Criar plano',
        campos: `${p ? '' : campo('plId', 'Identificador', 'name="id" maxlength="40" pattern="[a-z0-9-]+" required placeholder="loja-mensal"')}
          ${campo('plNome', 'Nome', 'name="nome" maxlength="60" required', p?.nome)}
          <div class="campos">
            <div><label for="plMod">Modalidade</label><select id="plMod" name="modalidade"><option value="mensal"${p?.modalidade === 'mensal' ? ' selected' : ''}>Mensal</option><option value="anual"${p?.modalidade === 'anual' ? ' selected' : ''}>Anual+ (12 meses ou mais)</option></select></div>
            ${campo('plPrazo', 'Prazo (meses)', 'name="prazo_meses" inputmode="numeric" required', p?.prazo_meses ?? 1)}
          </div>
          <div class="campos">
            ${campo('plValor', 'Valor por mês (R$)', 'name="valor_mensal" inputmode="decimal" required', p?.valor_mensal)}
            ${campo('plTaxa', 'Taxa sobre vendas (%)', 'name="taxa_percentual" inputmode="decimal"', p?.taxa_percentual ?? 0)}
          </div>
          <div class="campos">
            ${campo('plTol', 'Tolerância após o último dia pago (dias)', 'name="dias_tolerancia" inputmode="numeric"', p?.dias_tolerancia ?? 5)}
            ${campo('plLimite', 'Limite de pontos ativos (vazio = ilimitado)', 'name="limite_espacos" inputmode="numeric"', p?.limite_espacos ?? '')}
          </div>
          <div class="campos">
            ${campo('plTeste', 'Dias de teste grátis (0 = sem teste; só no 1º contrato da loja)', 'name="dias_teste" inputmode="numeric"', p?.dias_teste ?? 0)}
          </div>
          <div class="campos">
            <div><label for="plDestaque">Destaque na vitrine</label><select id="plDestaque" name="nivel_destaque">${[
              [1, 'Nível 1 — Start'],
              [2, 'Nível 2 — Essencial (selo Verificada)'],
              [3, 'Nível 3 — Pro (selo Pro)'],
            ]
              .map(
                ([v, r]) =>
                  `<option value="${v}"${Number(p?.nivel_destaque ?? 1) === v ? ' selected' : ''}>${r}</option>`,
              )
              .join('')}</select></div>
            <div><label for="plAtivo">Disponível para novos contratos</label><select id="plAtivo" name="ativo"><option value="true"${p?.ativo !== false ? ' selected' : ''}>Sim</option><option value="false"${p?.ativo === false ? ' selected' : ''}>Não</option></select></div>
          </div>`,
        aoEnviar: async (dados) => {
          dados.ativo = dados.ativo !== 'false';
          if (dados.limite_espacos === '') dados.limite_espacos = null;
          for (const k of ['valor_mensal', 'taxa_percentual'])
            if (dados[k]) dados[k] = String(dados[k]).replace(',', '.');
          if (p) await enviar(`/admin/lojas/planos/${encodeURIComponent(p.id)}`, 'PATCH', dados);
          else await enviar('/admin/lojas/planos', 'POST', dados);
          toast('Plano salvo.');
          recarregar();
        },
      });
    el.querySelector('#btnNovoPlano').addEventListener('click', () => formPlano(null));
    el.querySelectorAll('[data-plano]').forEach((b) =>
      b.addEventListener('click', () => formPlano(planos.find((p) => p.id === b.dataset.plano))),
    );
  };

  // ------------------------------------------------------------------ moderação
  window.renderLojasModeracao = async function renderLojasModeracao(el) {
    const espacos = await pegar('/admin/lojas/espacos');
    const recarregar = () => renderLojasModeracao(el);
    const linhas = espacos
      .map((e) => {
        const filtro = e.bloqueado_admin_em ? 'bloqueado' : e.status;
        return `<tr data-filtro="${esc(filtro)}">
          <td><b>${esc(e.nome)}</b>${e.bloqueado_admin_em ? `<small class="cat-detalhe u-txt-erro">${esc(e.bloqueado_motivo)}</small>` : ''}</td>
          <td><a href="#lojas/lojas/${e.loja_id}">${esc(e.loja_nome)}</a>${e.loja_na_vitrine ? '' : ' <span class="u-dim">(fora da vitrine)</span>'}</td>
          <td>${esc(TIPOS[e.tipo] || e.tipo)}</td><td>${esc(e.cidade)}/${esc(e.uf)}</td>
          <td>${esc(e.bloqueado_admin_em ? 'Bloqueado' : STATUS_ESPACO[e.status] || e.status)}</td>
          <td class="u-ta-r">${
            e.bloqueado_admin_em
              ? `<button type="button" class="btn-linha" data-liberar="${e.id}" data-loja="${e.loja_id}">Liberar</button>`
              : `<button type="button" class="btn-linha" data-bloquear="${e.id}" data-loja="${e.loja_id}">Bloquear</button>`
          }</td></tr>`;
      })
      .join('');
    el.innerHTML = espacos.length
      ? caixaTabela({
          chips: [
            { valor: '', nome: 'Todos' },
            { valor: 'publicado', nome: 'Publicados' },
            { valor: 'bloqueado', nome: 'Bloqueados' },
            { valor: 'pausado', nome: 'Pausados' },
            { valor: 'rascunho', nome: 'Rascunho' },
          ],
          html: `<table><thead><tr><th data-ord>Espaço</th><th data-ord>Loja</th><th data-ord>Tipo</th><th data-ord>Cidade</th><th data-ord>Status</th><th><span class="u-sr">Ação</span></th></tr></thead><tbody>${linhas}</tbody></table>`,
          unidade: 'espaço|espaços',
          dica: 'Bloquear tira da vitrine e impede a dona de publicar de novo até você liberar.',
          ativo: 'publicado',
        })
      : vazio('Nenhum espaço cadastrado', 'Os espaços aparecem aqui quando as lojas cadastrarem.');
    const caixa = el.querySelector('.tabela-caixa');
    if (caixa) turbinarTabela(caixa);
    ligarModeracao(el, null, recarregar);
  };

  // ------------------------------------------------------------------ candidaturas
  // A fila do "Criar minha loja": confirmar o endereço, escolher o plano e
  // aprovar (ativa + papel 'loja' + contrato, numa transação no servidor) — ou
  // recusar com motivo.
  window.renderLojasCandidaturas = async function renderLojasCandidaturas(el) {
    const [cands, planos] = await Promise.all([pegar('/admin/lojas/candidaturas'), pegar('/admin/lojas/planos')]);
    const recarregar = async () => {
      await window.atualizarFilasLojas?.();
      return renderLojasCandidaturas(el);
    };
    if (!cands.length) {
      el.innerHTML = vazio(
        'Nenhuma candidatura na fila',
        'Empresas pedem a loja pelo botão "Criar minha loja" da Home. Elas aparecem aqui.',
      );
      return;
    }
    el.innerHTML = `<div class="lojas-candidaturas">${cands
      .map(
        (c) => `<article class="card lojas-candidatura" data-cand="${c.id}">
          <div class="lojas-candidatura-topo"><h3 class="u-m-0">${esc(c.nome)}</h3><span class="u-dim">desde ${esc(dia(c.candidatura_em))}</span></div>
          <dl class="lojas-dados">
            <div><dt>Conta</dt><dd>${esc(c.conta_nome)} · ${esc(c.conta_email || '')}</dd></div>
            <div><dt>CNPJ/CPF</dt><dd>${esc(c.documento || '—')}</dd></div>
            <div><dt>Razão social</dt><dd>${esc(c.razao_social || '—')}</dd></div>
            <div><dt>WhatsApp</dt><dd>${esc(c.telefone || '—')}</dd></div>
            <div><dt>E-mail</dt><dd>${esc(c.email || '—')}</dd></div>
            <div><dt>Cidade</dt><dd>${esc([c.cidade, c.uf].filter(Boolean).join('/') || '—')}</dd></div>
            <div><dt>Plano escolhido</dt><dd>${esc(c.plano_solicitado || (c.modalidade_solicitada ? MODALIDADE[c.modalidade_solicitada] : 'não informado'))}</dd></div>
          </dl>
          ${c.descricao ? `<p class="lojas-candidatura-desc">${esc(c.descricao)}</p>` : ''}
          <p class="u-dim u-m-0">Endereço sugerido: /loja/${esc(c.slug)}</p>
          <div class="espaco-acoes">
            <button type="button" class="btn primary mini" data-aprovar="${c.id}">Aprovar…</button>
            <button type="button" class="btn ghost mini" data-recusar="${c.id}">Recusar…</button>
          </div>
        </article>`,
      )
      .join('')}</div>`;
    el.querySelectorAll('[data-aprovar]').forEach((b) =>
      b.addEventListener('click', () => {
        const c = cands.find((x) => String(x.id) === b.dataset.aprovar);
        aprovarModal(c, planos, recarregar);
      }),
    );
    el.querySelectorAll('[data-recusar]').forEach((b) =>
      b.addEventListener('click', () => {
        const c = cands.find((x) => String(x.id) === b.dataset.recusar);
        formularioModal({
          titulo: `Recusar ${c.nome}`,
          botao: 'Recusar candidatura',
          campos: `<div><label for="recMotivo">Motivo (a empresa vê)</label><textarea id="recMotivo" name="motivo" rows="3" maxlength="300" required></textarea></div>
            <p class="u-dim u-fs-78">A candidatura vai para encerrada. O cadastro da empresa é anonimizado em 6 meses (LGPD).</p>`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/candidaturas/${c.id}/recusar`, 'POST', dados);
            toast('Candidatura recusada.');
            await recarregar();
          },
        });
      }),
    );
  };

  // ------------------------------------------------------------------ perfis pendentes
  // Curadoria do perfil (migration 127): loja aprovada que mudou nome
  // fantasia, logo ou telefone/e-mail público. Lado a lado o que está na
  // vitrine e o que a dona pediu; aprovar aplica, recusar devolve com motivo.
  const ROTULO_PERFIL = {
    nome: 'Nome fantasia',
    telefone: 'Telefone público',
    email: 'E-mail público',
    logo_url: 'Logo',
    banner_url: 'Banner (capa)',
    whatsapp: 'WhatsApp público',
    slug: 'Endereço da página (/loja/…)',
  };
  window.renderLojasPerfisPendentes = async function renderLojasPerfisPendentes(el) {
    const lista = await pegar('/admin/lojas/perfis/pendentes');
    const recarregar = async () => {
      await window.atualizarFilasLojas?.();
      return renderLojasPerfisPendentes(el);
    };
    if (!lista.length) {
      el.innerHTML = vazio(
        'Nenhum perfil esperando revisão',
        'Quando uma loja aprovada mudar o nome fantasia, a logo ou o contato público, a mudança aparece aqui antes de ir para a vitrine.',
      );
      return;
    }
    const valor = (campo, v, nome) => {
      if (campo === 'logo_url' || campo === 'banner_url') {
        return v
          ? `<img class="lojas-perfil-logo" src="${esc(v)}" alt="Logo de ${esc(nome)}">`
          : '<span class="u-dim">sem logo</span>';
      }
      return v ? esc(v) : '<span class="u-dim">(vazio)</span>';
    };
    el.innerHTML = `<div class="lojas-candidaturas">${lista
      .map(
        (l) => `<article class="card lojas-candidatura">
          <div class="lojas-candidatura-topo"><h3 class="u-m-0"><a href="#lojas/lojas/${l.id}">${esc(l.nome)}</a></h3>
            <span class="u-dim">enviado em ${esc(dia(l.alteracao_enviada_em))}</span></div>
          <table class="lojas-perfil-diff"><thead><tr><th>Campo</th><th>Na vitrine hoje</th><th>Pedido pela loja</th></tr></thead><tbody>
            ${Object.entries(l.alteracao_pendente || {})
              .map(
                ([campo, novo]) =>
                  `<tr><td>${esc(ROTULO_PERFIL[campo] || campo)}</td><td>${valor(campo, l[campo], l.nome)}</td><td>${valor(campo, novo, l.nome)}</td></tr>`,
              )
              .join('')}
          </tbody></table>
          <div class="espaco-acoes">
            <button type="button" class="btn primary mini" data-perfil="${l.id}" data-acao="aprovar">Aprovar — vai para a vitrine</button>
            <button type="button" class="btn ghost mini" data-perfil="${l.id}" data-acao="recusar">Recusar…</button>
          </div>
        </article>`,
      )
      .join('')}</div>`;
    el.querySelectorAll('[data-perfil]').forEach((b) =>
      b.addEventListener('click', async () => {
        const lojaId = b.dataset.perfil;
        if (b.dataset.acao === 'aprovar') {
          b.disabled = true;
          try {
            await enviar(`/admin/lojas/${lojaId}/perfil/revisao`, 'POST', { acao: 'aprovar' });
            toast('Alteração aprovada — a vitrine já mostra os dados novos.');
            await recarregar();
          } catch (err) {
            b.disabled = false;
            toast(err.message, 'err');
          }
          return;
        }
        formularioModal({
          titulo: 'Recusar alteração do perfil',
          botao: 'Recusar e avisar a loja',
          campos: `<div><label for="pfMotivo">Motivo (a loja vê)</label><textarea id="pfMotivo" name="motivo" rows="4" maxlength="500" required placeholder="Ex.: o nome novo não corresponde à empresa cadastrada"></textarea></div>`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/${lojaId}/perfil/revisao`, 'POST', { acao: 'recusar', motivo: dados.motivo });
            toast('Alteração recusada — a loja vê o motivo no painel.');
            await recarregar();
          },
        });
      }),
    );
  };

  // ------------------------------------------------------------------ espaços pendentes
  // Curadoria individual (migration 126): cada espaço enviado pela loja passa
  // por aqui antes da vitrine. O Admin revisa foto, localização, formatos,
  // benefícios e preço; aprova (vai à vitrine) ou pede ajuste com motivo.
  window.renderLojasEspacosPendentes = async function renderLojasEspacosPendentes(el) {
    const lista = await pegar('/admin/lojas/espacos/pendentes');
    const recarregar = async () => {
      await window.atualizarFilasLojas?.();
      return renderLojasEspacosPendentes(el);
    };
    if (!lista.length) {
      el.innerHTML = vazio(
        'Nenhum espaço esperando aprovação',
        'Quando uma loja enviar um espaço (novo ou alterado), ele aparece aqui antes de ir para a vitrine.',
      );
      return;
    }
    const mapa = (e) =>
      e.latitude !== null && e.latitude !== undefined
        ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${e.latitude},${e.longitude}`)}" target="_blank" rel="noopener">ver no mapa</a>`
        : '';
    const preco = (e) =>
      e.preco === null || e.preco === undefined
        ? 'sob consulta'
        : `${fmt(e.preco)} por ${e.periodo_preco === 'mes' ? 'mês' : e.periodo_preco}`;
    el.innerHTML = `<div class="lojas-candidaturas">${lista
      .map(
        (e) => `<article class="card lojas-candidatura lojas-espaco-revisao">
          <div class="lojas-revisao-grid">
            <div class="lojas-revisao-foto">${e.foto_url ? `<img src="${esc(e.foto_url)}" alt="Foto enviada de ${esc(e.nome)}">` : '<div class="ponto-foto-placeholder">sem foto</div>'}</div>
            <div>
              <div class="lojas-candidatura-topo"><h3 class="u-m-0">${esc(e.nome)}</h3>
                <span class="u-dim">enviado em ${esc(dia(e.enviado_em))}${e.ultima_aprovacao_em ? ` · <b>reenvio</b> (aprovado antes em ${esc(dia(e.ultima_aprovacao_em))})` : ''}</span></div>
              <p class="u-m-0"><a href="#lojas/lojas/${e.loja_id}">${esc(e.loja_nome)}</a> · ${esc(TIPOS[e.tipo] || e.tipo)} · ${esc(DISP[e.disponibilidade] || e.disponibilidade)}</p>
              <dl class="lojas-dados">
                <div><dt>Endereço</dt><dd>${esc([e.endereco, e.bairro, `${e.cidade}/${e.uf}`].filter(Boolean).join(', '))} ${mapa(e)}</dd></div>
                <div><dt>Preço de referência</dt><dd>${esc(preco(e))}</dd></div>
                <div><dt>Medidas · fluxo</dt><dd>${esc(e.medidas || '—')} · ${e.fluxo_estimado_mensal ? `${Number(e.fluxo_estimado_mensal).toLocaleString('pt-BR')}/mês` : '—'}</dd></div>
              </dl>
              ${e.descricao ? `<p class="lojas-candidatura-desc">${esc(e.descricao)}</p>` : ''}
              ${(e.beneficios || []).length ? `<p class="u-m-0"><b>Benefícios:</b> ${e.beneficios.map((b) => esc(b)).join(' · ')}</p>` : ''}
              ${
                (e.formatos || []).length
                  ? `<ul class="lojas-eventos">${e.formatos
                      .map(
                        (f) =>
                          `<li><b>${esc(f.nome)}</b>${f.duracao_segundos ? ` · ${esc(f.duracao_segundos)} s` : ''}${f.frequencia_exibicoes ? ` · ${esc(f.frequencia_exibicoes)}/hora` : ''} · ${f.sob_consulta ? 'sob consulta' : `${fmt(f.preco)} por ${f.periodo === 'mes' ? 'mês' : esc(f.periodo)}`}</li>`,
                      )
                      .join('')}</ul>`
                  : '<p class="u-dim u-m-0">Sem formatos cadastrados.</p>'
              }
              <div class="espaco-acoes">
                <button type="button" class="btn primary mini" data-revisar="${e.id}" data-acao="aprovar">Aprovar — vai para a vitrine</button>
                <button type="button" class="btn ghost mini" data-revisar="${e.id}" data-acao="ajuste">Pedir ajuste…</button>
              </div>
            </div>
          </div>
        </article>`,
      )
      .join('')}</div>`;
    el.querySelectorAll('[data-revisar]').forEach((b) =>
      b.addEventListener('click', async () => {
        const espacoId = b.dataset.revisar;
        if (b.dataset.acao === 'aprovar') {
          b.disabled = true;
          try {
            await enviar(`/admin/lojas/espacos/${espacoId}/revisao`, 'POST', { acao: 'aprovar' });
            toast('Espaço aprovado — já está na vitrine (se a loja estiver ativa e em dia).');
            await recarregar();
          } catch (err) {
            b.disabled = false;
            toast(err.message, 'err');
          }
          return;
        }
        formularioModal({
          titulo: 'Pedir ajuste',
          botao: 'Devolver para a loja',
          campos: `<div><label for="rvMotivo">O que precisa mudar (a loja vê)</label><textarea id="rvMotivo" name="motivo" rows="4" maxlength="500" required placeholder="Ex.: a foto não mostra o painel; o preço não bate com o formato"></textarea></div>`,
          aoEnviar: async (dados) => {
            await enviar(`/admin/lojas/espacos/${espacoId}/revisao`, 'POST', { acao: 'ajuste', motivo: dados.motivo });
            toast('Ajuste pedido — a loja vê o motivo no painel.');
            await recarregar();
          },
        });
      }),
    );
  };

  // ------------------------------------------------------------------ avaliações
  const STATUS_AV = { pendente: 'Pendente', aprovada: 'Aprovada', recusada: 'Recusada' };
  window.renderLojasAvaliacoes = async function renderLojasAvaliacoes(el) {
    const lista = await pegar('/admin/lojas/avaliacoes?status=');
    const recarregar = async () => {
      await window.atualizarFilasLojas?.();
      return renderLojasAvaliacoes(el);
    };
    const linhas = lista
      .map(
        (a) => `<tr data-filtro="${esc(a.status)}">
          <td>${'★'.repeat(a.nota)}<span class="u-dim">${'☆'.repeat(5 - a.nota)}</span></td>
          <td><b>${esc(a.autor)}</b>${a.comentario ? `<small class="cat-detalhe">${esc(a.comentario)}</small>` : ''}</td>
          <td><a href="/loja/${encodeURIComponent(a.loja_slug)}/${encodeURIComponent(a.espaco_slug)}" target="_blank" rel="noopener">${esc(a.espaco_nome)}</a><small class="cat-detalhe">${esc(a.loja_nome)}</small></td>
          <td>${esc(dia(a.criado_em))}</td>
          <td>${esc(STATUS_AV[a.status] || a.status)}</td>
          <td class="u-ta-r">
            ${a.status !== 'aprovada' ? `<button type="button" class="btn-linha" data-av="${a.id}" data-acao="aprovar">Aprovar</button>` : ''}
            ${a.status !== 'recusada' ? `<button type="button" class="btn-linha" data-av="${a.id}" data-acao="recusar">Recusar</button>` : ''}
          </td></tr>`,
      )
      .join('');
    el.innerHTML = lista.length
      ? caixaTabela({
          chips: [
            { valor: '', nome: 'Todas' },
            { valor: 'pendente', nome: 'Pendentes' },
            { valor: 'aprovada', nome: 'Aprovadas' },
            { valor: 'recusada', nome: 'Recusadas' },
          ],
          html: `<table><thead><tr><th data-ord>Nota</th><th data-ord>Autor e comentário</th><th data-ord>Espaço</th><th data-ord>Data</th><th data-ord>Status</th><th><span class="u-sr">Ação</span></th></tr></thead><tbody>${linhas}</tbody></table>`,
          unidade: 'avaliação|avaliações',
          dica: 'Só a avaliação aprovada aparece na página do espaço e entra na média.',
          ativo: 'pendente',
        })
      : vazio(
          'Nenhuma avaliação ainda',
          'As avaliações enviadas na página de cada espaço aparecem aqui para moderação.',
        );
    const caixa = el.querySelector('.tabela-caixa');
    if (caixa) turbinarTabela(caixa);
    el.querySelectorAll('[data-av]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await enviar(`/admin/lojas/avaliacoes/${b.dataset.av}/moderacao`, 'POST', { acao: b.dataset.acao });
          toast(b.dataset.acao === 'aprovar' ? 'Avaliação aprovada.' : 'Avaliação recusada.');
          await recarregar();
        } catch (err) {
          b.disabled = false;
          toast(err.message);
        }
      }),
    );
  };

  // Contadores do módulo (fila de candidaturas e de avaliações): o Admin soma
  // estes aos do /admin/resumo (index.page.js, qtdFila).
  window.LOJAS_FILAS = {};
  window.atualizarFilasLojas = async function atualizarFilasLojas() {
    try {
      window.LOJAS_FILAS = (await pegar('/admin/lojas/filas')) || {};
    } catch {
      window.LOJAS_FILAS = {};
    }
    window.pintarContadores?.();
  };

  // Menu: o item "Lojas" só com o Marketplace ligado. Quem chama
  // (index.page.js, mostrarApp) recebe true/false; falha = não mostra.
  window.marketplaceNoMenu = async function marketplaceNoMenu() {
    try {
      const r = await fetch(`${API_BASE_URL}/admin/marketplace/estado`, { credentials: 'include' });
      if (!r.ok) return false;
      return Boolean((await r.json()).ativo);
    } catch {
      return false;
    }
  };
})();
