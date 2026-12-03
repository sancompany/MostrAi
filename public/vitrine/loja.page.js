// /loja/<slug> — a página pública da loja: perfil (logo, cor, descrição,
// contato), os espaços publicados (cards enxutos: cada um leva à página dele,
// /loja/<slug>/<espaco>) e o pedido de orçamento geral. O servidor só entrega
// esta página enquanto a loja está na vitrine; os dados vêm de
// GET /marketplace/api/lojas/<slug>.
(() => {
  const V = window.VITRINE;
  const slug = document.body.dataset.loja;
  const esc = (v) => window.esc(v ?? '');
  const $ = (id) => document.getElementById(id);
  const form = $('formContato');
  const msg = $('msg');
  const selEspaco = $('espaco');

  const previa = document.body.dataset.previa === '1';
  const linhas = (t) => esc(t).replace(/\n/g, '<br>');

  // Identidade completa da loja (Etapa 1 de refinamento, migration 128):
  // banner, logo, nome, selo do plano, categoria, onde fica (rota no mapa),
  // horários, redes, galeria e o botão direto de WhatsApp.
  function desenharLoja(l) {
    V.aplicarCor(l.cor_primaria);
    if (/^#[0-9a-fA-F]{6}$/.test(l.cor_secundaria || '')) {
      document.documentElement.style.setProperty('--loja-cor-2', l.cor_secundaria);
    }
    $('lojaNome').textContent = l.nome;
    if (l.banner_url) {
      $('lojaBanner').innerHTML = `<img src="${esc(l.banner_url)}" alt="">`;
      $('lojaBanner').hidden = false;
    }
    const categoria = [l.categoria, l.subcategoria].filter(Boolean).join(' · ');
    $('lojaCidade').textContent =
      [categoria, [l.cidade, l.uf].filter(Boolean).join('/')].filter(Boolean).join(' — ') || 'Marketplace';
    // Nota da loja = média das avaliações aprovadas dos pontos dela.
    const av = l.avaliacao || {};
    $('lojaSelos').innerHTML =
      `${V.seloDoPlano(l.selo)} ${V.estrelas({ nota: av.nota ?? 5, avaliacoes_total: av.total, novo: !av.total })}`;
    $('lojaDescricao').textContent = l.descricao || '';
    $('lojaLogo').innerHTML = l.logo_url
      ? `<img src="${esc(l.logo_url)}" alt="">`
      : `<span>${esc((l.nome || '?').trim().charAt(0).toUpperCase())}</span>`;
    const tel = (l.telefone || '').replace(/\D/g, '');
    $('lojaContatos').innerHTML = [
      l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : '',
      tel ? `<a href="tel:+55${esc(tel)}">${esc(V.telefoneBR(l.telefone))}</a>` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const wa = V.linkWhatsapp(
      l.whatsapp || l.telefone,
      `Olá! Vi a ${l.nome} no Marketplace da Mostraí e quero um orçamento.`,
    );
    if (wa) {
      $('btnWhatsapp').href = wa;
      $('btnWhatsapp').hidden = false;
    }

    // Onde fica, horários e redes.
    const temEndereco = Boolean(l.endereco || l.cidade || l.latitude !== null);
    $('lojaEndereco').textContent = [l.endereco, [l.cidade, l.uf].filter(Boolean).join('/')].filter(Boolean).join(', ');
    $('lojaMapa').innerHTML = V.linkDoMapa({ ...l, bairro: null });
    $('blocoEndereco').hidden = !temEndereco;
    $('lojaHorario').innerHTML = l.horario_funcionamento ? linhas(l.horario_funcionamento) : '';
    $('lojaHorariosEspeciais').innerHTML = l.horarios_especiais ? linhas(l.horarios_especiais) : '';
    $('blocoHorarios').hidden = !(l.horario_funcionamento || l.horarios_especiais);
    const redes = [
      ['instagram_url', 'Instagram'],
      ['facebook_url', 'Facebook'],
      ['tiktok_url', 'TikTok'],
      ['site_url', 'Site oficial'],
    ].filter(([c]) => /^https?:\/\//i.test(l[c] || ''));
    $('lojaRedes').innerHTML = redes
      .map(([c, rotulo]) => `<li><a href="${esc(l[c])}" target="_blank" rel="noopener nofollow">${rotulo}</a></li>`)
      .join('');
    $('blocoRedes').hidden = !redes.length;
    $('secaoInfo').hidden = $('blocoEndereco').hidden && $('blocoHorarios').hidden && $('blocoRedes').hidden;

    const galeria = Array.isArray(l.galeria_urls) ? l.galeria_urls : [];
    $('lojaGaleria').innerHTML = galeria
      .map((u) => `<figure><img src="${esc(u)}" alt="Foto de ${esc(l.nome)}" loading="lazy"></figure>`)
      .join('');
    $('secaoGaleria').hidden = !galeria.length;

    V.ligarCompartilhar($('btnCompartilhar'), {
      titulo: l.nome,
      texto: `${l.nome} no Marketplace da Mostraí`,
      url: previa ? `${window.location.origin}/loja/${encodeURIComponent(l.slug)}` : window.location.href,
      msg: $('msgCompartilhar'),
    });
    V.ligarCopiar($('btnCopiarLink'), {
      url: previa ? `${window.location.origin}/loja/${encodeURIComponent(l.slug)}` : window.location.href,
      msg: $('msgCompartilhar'),
    });
    const espacos = l.espacos || [];
    const cartaoDaPagina = (e) =>
      previa && e.status_espaco && e.status_espaco !== 'publicado'
        ? V.cartao(e).replace('<h4>', '<p class="badge badge-pendente u-m-0">Ainda não publicado</p><h4>')
        : V.cartao(e);
    // Categorias criadas pela loja (migration 130): pílulas "Todos" + as que
    // têm espaço. A escolha fica no endereço (#categoria=<slug>) para o link
    // compartilhado abrir filtrado.
    const categorias = Array.isArray(l.categorias) ? l.categorias : [];
    const desenharEspacos = (slugCategoria) => {
      const lista = slugCategoria ? espacos.filter((e) => e.categoria?.slug === slugCategoria) : espacos;
      $('espacos').innerHTML = lista.length
        ? lista.map(cartaoDaPagina).join('')
        : '<p class="empty-state">Esta loja ainda não publicou espaços. Mande uma mensagem pelo formulário abaixo.</p>';
      for (const b of $('filtroCategorias').querySelectorAll('button')) {
        b.setAttribute('aria-pressed', String((b.dataset.categoria || '') === (slugCategoria || '')));
      }
    };
    if (categorias.length) {
      $('filtroCategorias').innerHTML = [
        `<button type="button" data-categoria="">Todos <span>${espacos.length}</span></button>`,
        ...categorias.map(
          (c) =>
            `<button type="button" data-categoria="${esc(c.slug)}">${esc(c.nome)} <span>${esc(c.total)}</span></button>`,
        ),
      ].join('');
      $('filtroCategorias').hidden = false;
      $('filtroCategorias').addEventListener('click', (ev) => {
        const b = ev.target.closest('button[data-categoria]');
        if (!b) return;
        const escolhida = b.dataset.categoria;
        history.replaceState(
          null,
          '',
          escolhida ? `#categoria=${encodeURIComponent(escolhida)}` : window.location.pathname + window.location.search,
        );
        desenharEspacos(escolhida);
      });
    }
    const pedida = new URLSearchParams(window.location.hash.slice(1)).get('categoria');
    desenharEspacos(categorias.some((c) => c.slug === pedida) ? pedida : '');
    selEspaco.insertAdjacentHTML(
      'beforeend',
      espacos.map((e) => `<option value="${esc(e.slug)}">${esc(e.nome)}</option>`).join(''),
    );
    if (previa) {
      document.title = `Pré-visualização · ${l.nome}`;
      const revisao = (l.em_revisao || []).length
        ? ' Inclui o que está em revisão pela Mostraí (nome, contato, logo, banner ou endereço): na vitrine, só depois da aprovação.'
        : '';
      $('avisoPrevia').innerHTML =
        `<b>Pré-visualização</b> — só você vê esta página. Endereço público: <code>/loja/${esc(l.slug)}</code>.${revisao} <a href="/anunciante/minha-loja">Voltar ao painel</a>`;
      $('avisoPrevia').hidden = false;
      // Na prévia o pedido de orçamento não é enviado.
      for (const el of form.querySelectorAll('input, select, textarea, button')) el.disabled = true;
    }
  }

  fetch(
    previa ? `${API_BASE_URL}/conta/loja/previa` : `${API_BASE_URL}/marketplace/api/lojas/${encodeURIComponent(slug)}`,
    {
      credentials: previa ? 'include' : 'same-origin',
    },
  )
    .then((r) => {
      if (r.status === 401 && previa) {
        window.location.href = '/anunciante/login.html?voltar=%2Fanunciante%2Fminha-loja%2Fprevia';
        throw new Error('sem sessão');
      }
      if (!r.ok) throw new Error(`resposta ${r.status}`);
      return r.json();
    })
    .then(desenharLoja)
    .catch(() => {
      $('espacos').innerHTML =
        '<p class="empty-state">Não foi possível carregar a loja agora. Tente de novo em instantes.</p>';
    });

  const botao = form.querySelector('[type="submit"]');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const dados = Object.fromEntries(new FormData(form));
    if (!dados.nome?.trim() || !dados.email?.trim() || !dados.mensagem?.trim()) {
      msg.textContent = 'Preencha nome, e-mail e mensagem.';
      msg.className = 'form-msg err';
      return;
    }
    for (const k of Object.keys(dados)) if (dados[k] === '') delete dados[k];
    msg.textContent = 'Enviando...';
    msg.className = 'form-msg';
    botao.disabled = true;
    try {
      const r = await fetch(`${API_BASE_URL}/marketplace/api/lojas/${encodeURIComponent(slug)}/contato`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
      });
      const corpo = await r.json().catch(() => ({}));
      if (r.status === 409) {
        // Pedido repetido: já está com a loja — confirmação, não erro.
        msg.textContent = V.frase(corpo.erro || 'este pedido já foi enviado');
        msg.className = 'form-msg ok';
        form.reset();
        return;
      }
      if (!r.ok) throw new Error(corpo.erro || 'não foi possível enviar');
      msg.textContent = 'Pedido enviado! A loja responde no contato que você informou.';
      msg.className = 'form-msg ok';
      form.reset();
    } catch (err) {
      msg.textContent = `Não foi possível enviar: ${err.message}.`;
      msg.className = 'form-msg err';
    } finally {
      botao.disabled = false;
    }
  });
})();
