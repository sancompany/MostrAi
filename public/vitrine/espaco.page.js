// /loja/<slug>/<espaco> — a página de um espaço do Marketplace: foto, selo de
// disponibilidade, estrelas, descrição, formatos/pacotes, benefícios, mapa,
// avaliações aprovadas e o pedido de orçamento já ligado ao espaço (e ao
// formato escolhido). O servidor só entrega esta página enquanto a loja está
// na vitrine e o espaço está publicado; os dados vêm de
// GET /marketplace/api/lojas/<slug>/espacos/<espaco>.
(() => {
  const V = window.VITRINE;
  const slug = document.body.dataset.loja;
  const espacoSlug = document.body.dataset.espaco;
  const esc = (v) => window.esc(v ?? '');
  const $ = (id) => document.getElementById(id);
  const base = `${API_BASE_URL}/marketplace/api/lojas/${encodeURIComponent(slug)}`;

  function desenhar({ loja, espaco: e, avaliacoes }) {
    V.aplicarCor(loja.cor_primaria);
    $('linkLoja').textContent = loja.nome;
    $('espacoFoto').innerHTML = `${V.foto(e.foto_url, e.nome)}${V.logoDaLoja(loja.logo_url, loja.nome)}`;
    $('espacoTipo').textContent = `${V.TIPOS[e.tipo] || e.tipo} · ${loja.nome}`;
    $('espacoNome').textContent = e.nome;
    $('espacoSelos').innerHTML =
      `${V.seloCategoria(e.categoria)}${V.estrelas(e)}${V.seloDisponibilidade(e.disponibilidade)}`;
    $('espacoOnde').textContent = V.onde(e);
    const medidas = [
      e.medidas,
      e.fluxo_estimado_mensal
        ? `${Number(e.fluxo_estimado_mensal).toLocaleString('pt-BR')} pessoas/mês (estimativa)`
        : '',
    ].filter(Boolean);
    $('espacoMedidas').textContent = medidas.join(' · ');
    // Consolidação (03/12/2026): o que o anunciante pergunta primeiro.
    const ficha = [
      ['Duração do anúncio', e.duracao_anuncio],
      ['Horários de exibição', e.horario_exibicao],
      ['Preço médio', V.precoTexto(e)],
    ].filter(([, v]) => v);
    $('espacoFicha').innerHTML = ficha.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    // "Falar no WhatsApp": o número do ponto, ou o da loja; mensagem com o nome do ponto.
    const zap = V.linkWhatsapp(
      e.whatsapp_contato,
      `Olá! Vi o ponto "${e.nome}" no Marketplace da Mostraí e quero saber sobre anunciar nele.`,
    );
    $('espacoAcoes').innerHTML =
      `${zap ? `<a class="btn primary mini btn-whatsapp" id="btnWhatsapp" href="${esc(zap)}" target="_blank" rel="noopener">Falar no WhatsApp</a>` : ''}${V.linkDoMapa(e)}<a class="btn ${zap ? 'ghost' : 'primary'} mini" href="#secaoContato">Pedir orçamento</a>`;
    // Clique no WhatsApp conta para as métricas do plano Pro (só um número no
    // dia; nada de quem clicou). sendBeacon não segura a navegação.
    $('btnWhatsapp')?.addEventListener('click', () => {
      try {
        navigator.sendBeacon?.(
          `${base}/whatsapp`,
          new Blob([JSON.stringify({ espaco: espacoSlug })], { type: 'application/json' }),
        );
      } catch {
        // métrica nunca atrapalha o contato
      }
    });
    const fotos = e.fotos_urls || [];
    $('blocoFotos').hidden = !fotos.length;
    $('espacoFotosExtra').innerHTML = fotos.map((u) => V.foto(u, e.nome)).join('');
    // O card da loja: logo, nome, selo, cidade/UF, avaliação e o link.
    const av = loja.avaliacao || { nota: 5, total: 0, nova: true };
    $('cartaoLoja').innerHTML = `<div class="loja-cartao-topo">${V.logoDaLoja(loja.logo_url, loja.nome)}
        <div><b class="loja-cartao-nome">${esc(loja.nome)}</b> ${V.seloDoPlano(loja.selo)}
        ${loja.cidade ? `<p class="u-dim u-m-0">${esc(loja.cidade)}${loja.uf ? `/${esc(loja.uf)}` : ''}</p>` : ''}</div></div>
      <p class="u-m-0">${V.estrelas({ nota: av.nota, avaliacoes_total: av.total, novo: av.nova })} <span class="u-dim u-fs-78">avaliação da loja</span></p>
      <a class="btn ghost mini" href="/loja/${encodeURIComponent(slug)}">Ver loja completa</a>`;
    $('espacoDescricao').textContent = e.descricao || 'A loja ainda não escreveu uma descrição para este espaço.';
    $('notaInicial').hidden = !e.novo;
    V.ligarCompartilhar($('btnCompartilhar'), {
      titulo: `${e.nome} · ${loja.nome}`,
      texto: `${e.nome} (${V.TIPOS[e.tipo] || e.tipo}) no Marketplace da Mostraí`,
      msg: $('msgCompartilhar'),
    });
    V.ligarCopiar($('btnCopiarLink'), { msg: $('msgCompartilhar') });

    // Formatos: a lista e as opções do pedido. Sem formato cadastrado, o
    // preço de referência do espaço (se houver) vale como único.
    const formatos = e.formatos || [];
    $('espacoFormatos').innerHTML = formatos.length
      ? `<ul class="lista-formatos">${formatos
          .map(
            (f) => `<li class="formato-item">
              <div><b>${esc(f.nome)}</b>${V.formatoTexto(f) ? `<span class="u-dim">${esc(V.formatoTexto(f))}</span>` : ''}</div>
              <span class="formato-preco">${esc(V.formatoPreco(f))}</span>
              <button type="button" class="btn ghost mini" data-formato="${f.id}">Quero este</button>
            </li>`,
          )
          .join('')}</ul>`
      : `<p class="u-dim">${esc(V.precoTexto(e))} · combine o formato direto com a loja.</p>`;
    $('formato').insertAdjacentHTML(
      'beforeend',
      formatos.map((f) => `<option value="${f.id}">${esc(f.nome)} — ${esc(V.formatoPreco(f))}</option>`).join(''),
    );
    $('formato').closest('div').hidden = !formatos.length;

    const beneficios = e.beneficios || [];
    $('blocoBeneficios').hidden = !beneficios.length;
    $('espacoBeneficios').innerHTML = beneficios.map((b) => `<li>${esc(b)}</li>`).join('');

    $('espacoAvaliacoes').innerHTML = avaliacoes.length
      ? `<ul class="lista-avaliacoes">${avaliacoes
          .map(
            (a) => `<li class="avaliacao-item">
              <div class="avaliacao-topo"><span class="estrelas" role="img" aria-label="Nota ${a.nota} de 5"><span aria-hidden="true">${'★'.repeat(a.nota)}${'☆'.repeat(5 - a.nota)}</span></span>
              <b>${esc(a.autor)}</b><span class="u-dim">${esc(window.dataBR(a.criado_em))}</span></div>
              ${a.comentario ? `<p class="u-m-0">${esc(a.comentario)}</p>` : ''}
            </li>`,
          )
          .join('')}</ul>`
      : '<p class="u-dim">Ainda não há avaliações. Este espaço é novo no Marketplace — seja a primeira pessoa a avaliar.</p>';
  }

  fetch(`${base}/espacos/${encodeURIComponent(espacoSlug)}`)
    .then((r) => {
      if (!r.ok) throw new Error(`resposta ${r.status}`);
      return r.json();
    })
    .then(desenhar)
    .catch(() => {
      $('espacoFormatos').innerHTML =
        '<p class="empty-state">Não foi possível carregar o espaço agora. Tente de novo em instantes.</p>';
      $('espacoAvaliacoes').innerHTML = '';
    });

  // "Quero este": escolhe o formato no pedido e leva até ele.
  $('espacoFormatos').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-formato]');
    if (!b) return;
    $('formato').value = b.dataset.formato;
    $('secaoContato').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('nome').focus({ preventScroll: true });
  });

  async function enviar(form, url, msg, okTexto, montar) {
    const botao = form.querySelector('[type="submit"]');
    const dados = montar(Object.fromEntries(new FormData(form)));
    if (!dados) return;
    msg.textContent = 'Enviando...';
    msg.className = 'form-msg';
    botao.disabled = true;
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
      });
      const corpo = await r.json().catch(() => ({}));
      if (r.status === 409) {
        // Envio repetido: o pedido (ou a avaliação) já está com a loja — não é
        // erro de quem escreveu, então a mensagem é de confirmação.
        msg.textContent = V.frase(corpo.erro || 'este envio já foi feito');
        msg.className = 'form-msg ok';
        form.reset();
        return;
      }
      if (!r.ok) throw new Error(corpo.erro || 'não foi possível enviar');
      msg.textContent = okTexto;
      msg.className = 'form-msg ok';
      form.reset();
    } catch (err) {
      msg.textContent = `Não foi possível enviar: ${err.message}.`;
      msg.className = 'form-msg err';
    } finally {
      botao.disabled = false;
    }
  }

  $('formContato').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const msg = $('msg');
    enviar(
      ev.currentTarget,
      `${base}/contato`,
      msg,
      'Pedido enviado! A loja recebe agora e responde no e-mail ou WhatsApp que você informou. Não há pagamento por aqui.',
      (dados) => {
        if (!dados.nome?.trim() || !dados.email?.trim() || !dados.mensagem?.trim()) {
          msg.textContent = 'Preencha nome, e-mail e mensagem.';
          msg.className = 'form-msg err';
          return null;
        }
        for (const k of Object.keys(dados)) if (dados[k] === '') delete dados[k];
        return { ...dados, espaco: espacoSlug };
      },
    );
  });

  $('formAvaliacao').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const msg = $('msgAvaliacao');
    enviar(
      ev.currentTarget,
      `${base}/espacos/${encodeURIComponent(espacoSlug)}/avaliacoes`,
      msg,
      'Obrigado! Sua avaliação aparece aqui depois de revisada.',
      (dados) => {
        if (!dados.autor?.trim()) {
          msg.textContent = 'Escreva seu nome.';
          msg.className = 'form-msg err';
          return null;
        }
        return {
          nota: Number(dados.nota),
          autor: dados.autor,
          comentario: dados.comentario || null,
          site: dados.site || undefined,
        };
      },
    );
  });
})();
