// Marketplace de Lojas — peças comuns das páginas da vitrine (/marketplace,
// /loja/<slug>) e do painel da loja (/anunciante/minha-loja). Sem bundler:
// tudo pendurado em `window.VITRINE`, como o resto do site faz com config.js.
// Texto vindo do banco passa SEMPRE por esc() antes de virar HTML.
(() => {
  const esc = (v) => window.esc(v ?? '');

  const TIPOS = {
    tela_indoor: 'Tela ou mídia indoor',
    painel_led: 'Painel de LED',
    totem: 'Totem',
    outdoor: 'Outdoor, placa ou frontlight',
    empena: 'Empena',
    outro: 'Outro formato',
  };
  const PERIODO = { dia: 'dia', semana: 'semana', mes: 'mês' };

  const precoTexto = (e) =>
    e.preco === null || e.preco === undefined || e.preco === ''
      ? 'Sob consulta'
      : `${Number(e.preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} por ${PERIODO[e.periodo_preco] || e.periodo_preco}`;

  const onde = (e) =>
    [e.endereco, e.bairro, e.cidade && e.uf ? `${e.cidade}/${e.uf}` : e.cidade].filter(Boolean).join(', ');

  // Mapa: link para o Google Maps (a CSP do site não carrega mapa de fora em
  // página nenhuma além do embed de Matão). Coordenada, quando há, é mais
  // precisa que o endereço.
  function linkDoMapa(e) {
    const alvo =
      e.latitude !== null && e.latitude !== undefined && e.longitude !== null && e.longitude !== undefined
        ? `${e.latitude},${e.longitude}`
        : onde(e);
    if (!alvo) return '';
    return `<a class="mapa-link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(alvo)}" target="_blank" rel="noopener">📍 Ver no mapa</a>`;
  }

  // Mesmo placeholder dos cards de ponto (public/pontos.page.js).
  function foto(url, nome) {
    if (url) return `<img src="${esc(url)}" alt="${esc(nome || '')}" loading="lazy">`;
    return `<div class="ponto-foto-placeholder" role="img" aria-label="${esc(nome ? `${nome}, sem foto` : 'Espaço sem foto')}">
      <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <path d="M12 16v4M8 20h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
    </div>`;
  }

  // Disponibilidade (migration 125): o selo do card e da página do espaço.
  const DISPONIBILIDADE = {
    disponivel: ['disp-ok', 'Disponível'],
    parcialmente_lotado: ['disp-parcial', 'Parcialmente lotado'],
    temporariamente_indisponivel: ['disp-temp', 'Temporariamente indisponível'],
    indisponivel: ['disp-indisp', 'Indisponível'],
  };
  function seloDisponibilidade(v) {
    const [classe, rotulo] = DISPONIBILIDADE[v] || DISPONIBILIDADE.disponivel;
    return `<span class="selo-disp ${classe}">${esc(rotulo)}</span>`;
  }

  // Estrelas: sem avaliação aprovada, "5,0 · Novo" (nota inicial); com
  // avaliação, a média real e quantas.
  const notaBR = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function estrelas(e) {
    const nota = notaBR(e.nota ?? 5);
    const total = Number(e.avaliacoes_total || 0);
    const extra = e.novo || !total ? ' · Novo' : ` (${total})`;
    const rotulo =
      e.novo || !total
        ? `Nota ${nota}, espaço novo, sem avaliações ainda`
        : `Nota ${nota} de 5, ${total} ${total === 1 ? 'avaliação' : 'avaliações'}`;
    return `<span class="estrelas" role="img" aria-label="${esc(rotulo)}"><span aria-hidden="true">★</span> ${esc(nota)}${esc(extra)}</span>`;
  }

  const linkDoEspaco = (lojaSlug, espacoSlug) =>
    `/loja/${encodeURIComponent(lojaSlug)}/${encodeURIComponent(espacoSlug)}`;

  // Logo da loja dona, pequeno, sobre a foto (ou a inicial, se não houver).
  function logoDaLoja(url, nome) {
    return url
      ? `<span class="card-loja-logo"><img src="${esc(url)}" alt="${esc(nome ? `Logo de ${nome}` : 'Logo da loja')}" loading="lazy"></span>`
      : `<span class="card-loja-logo card-loja-inicial" aria-hidden="true">${esc((nome || '?').trim().charAt(0).toUpperCase())}</span>`;
  }

  // Card da vitrine (consolidação, 03/12/2026): foto, nome, localização,
  // duração/horários em resumo, preço médio (ou "Sob consulta"),
  // disponibilidade, estrelas e a identidade da loja (logo, nome, selo). O
  // card inteiro leva à página do ponto, onde mora o resto.
  // Categoria criada pela loja (migration 130): um selo no card e na página do
  // ponto. Texto da loja — sempre escapado.
  function seloCategoria(c) {
    return c?.nome ? `<span class="badge selo-categoria">${esc(c.nome)}</span>` : '';
  }

  function cartao(e) {
    const href = linkDoEspaco(e.loja_slug, e.slug);
    const local = [e.bairro, e.cidade && e.uf ? `${e.cidade}/${e.uf}` : e.cidade].filter(Boolean).join(', ');
    const exibicao = [e.duracao_anuncio, e.horario_exibicao].filter(Boolean).join(' · ');
    return `<article class="ponto-card espaco-card espaco-card-enxuto">
      <a class="espaco-card-link" href="${href}" aria-label="${esc(`${e.nome}${e.loja_nome ? `, de ${e.loja_nome}` : ''}`)}">
        <div class="ponto-card-media">${foto(e.foto_url, e.nome)}${logoDaLoja(e.loja_logo, e.loja_nome)}</div>
        ${e.categoria?.nome ? `<p class="espaco-card-categoria">${seloCategoria(e.categoria)}</p>` : ''}
        <h4>${esc(e.nome)}</h4>
        ${local ? `<p class="espaco-card-local">📍 ${esc(local)}</p>` : ''}
        ${exibicao ? `<p class="espaco-card-exibicao">⏱ ${esc(exibicao)}</p>` : ''}
        <p class="espaco-card-preco"><span class="u-dim">Preço médio:</span> <b>${esc(precoTexto(e))}</b></p>
        <div class="espaco-card-linha">${estrelas(e)}${seloDisponibilidade(e.disponibilidade)}</div>
        ${e.loja_nome ? `<p class="espaco-card-loja">${esc(e.loja_nome)} ${seloDoPlano(e.loja_selo)}</p>` : ''}
      </a>
    </article>`;
  }

  // Os 3 planos (Start, Essencial, Pro) descritos pelo que o banco diz: limite
  // de pontos e nível de destaque. Usado na Home, no "Criar minha loja" e no
  // painel — o texto de cada plano mora num lugar só.
  const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function recursosDoPlano(p) {
    const r = [
      p.limite_espacos ? `Até ${p.limite_espacos} pontos ativos` : 'Pontos ilimitados',
      'Vitrine + botão de WhatsApp',
    ];
    if (Number(p.nivel_destaque) === 2) r.push('Selo Loja Verificada', 'Prioridade na vitrine sobre o Start');
    if (Number(p.nivel_destaque) >= 3) {
      r.push('Selo Pro', 'Topo da vitrine', 'Métricas de visualizações e cliques no WhatsApp');
    }
    return r;
  }
  // `escolha`: nome do campo de rádio (formulário); sem ele, card informativo.
  function cartaoDePlano(p, { escolha = null, marcado = false, atual = false } = {}) {
    const teste =
      Number(p.dias_teste) > 0
        ? `<p class="plano-teste">${esc(p.dias_teste)} dias grátis + assinatura mensal no cartão</p>`
        : '';
    const corpo = `<span class="plano-nome">${esc(p.nome)}${Number(p.nivel_destaque) >= 3 ? ' <span class="badge selo-plano selo-plano-pro">Mais completo</span>' : ''}${atual ? ' <span class="badge">Plano atual</span>' : ''}</span>
      <span class="plano-preco"><b>${esc(moeda(p.valor_mensal))}</b>/mês</span>
      ${teste}
      <ul class="plano-recursos">${recursosDoPlano(p)
        .map((x) => `<li>${esc(x)}</li>`)
        .join('')}</ul>`;
    if (!escolha) return `<article class="plano-cartao plano-nivel-${esc(p.nivel_destaque)}">${corpo}</article>`;
    return `<label class="plano-cartao plano-opcao plano-nivel-${esc(p.nivel_destaque)}">
      <input type="radio" name="${esc(escolha)}" value="${esc(p.id)}"${marcado ? ' checked' : ''} required>
      <span class="plano-corpo">${corpo}</span>
    </label>`;
  }

  // Formato/pacote: "15 s · 6 por hora · R$ 300,00 por semana" (ou sob consulta).
  function formatoTexto(f) {
    const partes = [];
    if (f.duracao_segundos) partes.push(`${f.duracao_segundos} s`);
    if (f.frequencia_exibicoes) partes.push(`${Number(f.frequencia_exibicoes).toLocaleString('pt-BR')} por hora`);
    return partes.join(' · ');
  }
  const formatoPreco = (f) =>
    f.sob_consulta || f.preco === null || f.preco === undefined
      ? 'Sob consulta'
      : `${Number(f.preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} por ${PERIODO[f.periodo] || f.periodo}`;

  // Compartilhar (varredura de 30/11/2026): o menu nativo do celular quando
  // existe (WhatsApp, Instagram...), senão copia o link. `msg` recebe o aviso.
  function ligarCompartilhar(botao, { titulo, texto, url = window.location.href, msg }) {
    if (!botao) return;
    const avisar = (t, ok = true) => {
      if (!msg) return;
      msg.textContent = t;
      msg.className = `form-msg ${ok ? 'ok' : 'err'}`;
    };
    botao.addEventListener('click', async () => {
      if (navigator.share) {
        try {
          await navigator.share({ title: titulo, text: texto, url });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return; // a pessoa fechou o menu
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        avisar('Link copiado. É só colar no WhatsApp ou onde quiser.');
      } catch {
        avisar(`Copie o link: ${url}`, false);
      }
    });
  }
  function ligarCopiar(botao, { url = window.location.href, msg }) {
    if (!botao) return;
    botao.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        if (msg) {
          msg.textContent = 'Link copiado.';
          msg.className = 'form-msg ok';
        }
      } catch {
        if (msg) {
          msg.textContent = `Copie o link: ${url}`;
          msg.className = 'form-msg err';
        }
      }
    });
  }

  // Cor da marca da loja: via CSSOM (a CSP proíbe style= inline). Só #RRGGBB.
  // O texto sobre ela (botão) é branco ou quase preto, o que der mais
  // contraste — a loja pode escolher azul-escuro ou amarelo-claro.
  function aplicarCor(cor, alvo = document.documentElement) {
    if (typeof cor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(cor)) return;
    const canal = (i) => {
      const c = Number.parseInt(cor.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luz = 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5);
    const contrasteBranco = 1.05 / (luz + 0.05);
    const contrasteEscuro = (luz + 0.05) / 0.0545; // #1a0f00 ≈ luminância 0,0045
    alvo.style.setProperty('--loja-cor', cor);
    alvo.style.setProperty('--loja-sobre', contrasteBranco >= contrasteEscuro ? '#ffffff' : '#1a0f00');
  }

  // Telefone com DDD como (16) 99999-0000; o que não for 10/11 dígitos fica como veio.
  function telefoneBR(v) {
    const d = String(v || '').replace(/\D/g, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return String(v || '');
  }

  // Texto do servidor como frase: maiúscula no começo e ponto final só se
  // faltar ("você já avaliou… — obrigado!" não ganha ponto a mais).
  function frase(t) {
    const x = String(t || '').trim();
    if (!x) return '';
    return `${x.charAt(0).toUpperCase()}${x.slice(1)}${/[.!?]$/.test(x) ? '' : '.'}`;
  }

  // "Falar no WhatsApp" (Etapa 1 de refinamento): wa.me com o número com DDI
  // 55 e a mensagem pronta. Número fora de 10/11 dígitos não vira link.
  function linkWhatsapp(numero, mensagem) {
    const d = String(numero || '').replace(/\D/g, '');
    if (d.length !== 10 && d.length !== 11) return null;
    return `https://wa.me/55${d}?text=${encodeURIComponent(mensagem || '')}`;
  }

  // Selo do plano da loja: "Verificada" no Essencial, "Pro" no Pro.
  function seloDoPlano(selo) {
    if (!selo) return '';
    return `<span class="badge selo-plano selo-plano-${selo === 'Pro' ? 'pro' : 'verificada'}">${selo === 'Pro' ? '★ Pro' : '✓ Loja Verificada'}</span>`;
  }

  window.VITRINE = {
    moeda,
    recursosDoPlano,
    cartaoDePlano,
    linkWhatsapp,
    seloDoPlano,
    seloCategoria,
    TIPOS,
    PERIODO,
    DISPONIBILIDADE,
    precoTexto,
    onde,
    linkDoMapa,
    foto,
    cartao,
    estrelas,
    seloDisponibilidade,
    linkDoEspaco,
    logoDaLoja,
    formatoTexto,
    formatoPreco,
    notaBR,
    aplicarCor,
    telefoneBR,
    ligarCompartilhar,
    ligarCopiar,
    frase,
  };
})();
