// /marketplace — vitrine geral: só espaços publicados (aprovados pela
// Mostraí) de lojas que estão na vitrine. A regra é do servidor
// (GET /marketplace/api/espacos). Busca por nome/categoria/bairro/cidade/loja,
// filtros de cidade/UF, tipo, categoria (as criadas pelas lojas, migration
// 130) e disponibilidade, e ordem — tudo no endereço
// (?q=&cidade=&uf=&tipo=&categoria=&disponibilidade=&ordem=): o link
// compartilhado abre filtrado.
(() => {
  const V = window.VITRINE;
  const $ = (id) => document.getElementById(id);
  const grid = $('espacos');
  const contagem = $('contagem');
  const form = $('filtros');
  const esc = (v) => window.esc(v ?? '');

  $('filtroTipo').insertAdjacentHTML(
    'beforeend',
    Object.entries(V.TIPOS)
      .map(([valor, rotulo]) => `<option value="${valor}">${esc(rotulo)}</option>`)
      .join(''),
  );

  // Estado inicial: o que veio no endereço.
  const url = new URL(window.location.href);
  const pedido = Object.fromEntries(url.searchParams);
  $('filtroBusca').value = pedido.q || '';
  $('filtroTipo').value = pedido.tipo || '';
  $('filtroDisp').value = pedido.disponibilidade || '';
  $('filtroOrdem').value = pedido.ordem || 'recentes';

  let algumEspaco = null; // a vitrine tem algum espaço (sem filtro)?
  let geracao = 0;

  function filtros() {
    const [cidade, uf] = ($('filtroCidade').value || '|').split('|');
    const f = {
      q: $('filtroBusca').value.trim(),
      cidade,
      uf,
      tipo: $('filtroTipo').value,
      categoria: $('filtroCategoria').value,
      disponibilidade: $('filtroDisp').value,
      ordem: $('filtroOrdem').value,
    };
    return Object.fromEntries(Object.entries(f).filter(([k, v]) => v && !(k === 'ordem' && v === 'recentes')));
  }

  function vazio(filtrado) {
    if (!filtrado && algumEspaco === false) {
      return '<div class="empty-state vitrine-vazio"><p><b>Ainda não há espaços no Marketplace.</b></p><p>As lojas estão chegando. Tem espaços de publicidade? <a href="/anunciante/criar-loja">Crie a sua loja</a>.</p></div>';
    }
    return `<div class="empty-state vitrine-vazio"><p><b>Nenhum espaço com esse filtro.</b></p>
      <p>Tente outra cidade, outro tipo ou menos palavras na busca.</p>
      <button type="button" class="btn ghost mini" id="limparFiltros">Limpar filtros</button></div>`;
  }

  async function carregar() {
    const f = filtros();
    const q = new URLSearchParams(f);
    history.replaceState(null, '', `/marketplace${q.toString() ? `?${q}` : ''}`);
    const minha = ++geracao;
    grid.setAttribute('aria-busy', 'true');
    try {
      const r = await fetch(`${API_BASE_URL}/marketplace/api/espacos?${q}`);
      if (!r.ok) throw new Error(`resposta ${r.status}`);
      const lista = await r.json();
      if (minha !== geracao) return; // chegou uma resposta mais nova
      const filtrado = Object.keys(f).some((k) => k !== 'ordem');
      contagem.textContent = lista.length
        ? `${lista.length} ${lista.length === 1 ? 'espaço' : 'espaços'}${filtrado ? ' com esse filtro' : ''}`
        : '';
      grid.innerHTML = lista.length ? lista.map((e) => V.cartao(e)).join('') : vazio(filtrado);
    } catch {
      if (minha !== geracao) return;
      grid.innerHTML =
        '<p class="empty-state">Não foi possível carregar os espaços agora. Tente de novo em instantes.</p>';
    } finally {
      if (minha === geracao) grid.removeAttribute('aria-busy');
    }
  }

  // Opções de cidade: só as que têm espaço na vitrine hoje.
  fetch(`${API_BASE_URL}/marketplace/api/filtros`)
    .then((r) => (r.ok ? r.json() : { cidades: [], tipos: [] }))
    .catch(() => ({ cidades: [], tipos: [] }))
    .then(({ cidades = [], categorias = [] }) => {
      algumEspaco = cidades.length > 0;
      $('filtroCategoria').insertAdjacentHTML(
        'beforeend',
        categorias.map((c) => `<option value="${esc(c.nome)}">${esc(c.nome)} (${c.total})</option>`).join(''),
      );
      if (pedido.categoria) $('filtroCategoria').value = pedido.categoria;
      if ($('filtroCategoria').selectedIndex < 0) {
        // Categoria do link que não existe mais (ou com outra grafia): uma
        // opção com o pedido, para o filtro continuar valendo e aparecer.
        $('filtroCategoria').insertAdjacentHTML(
          'beforeend',
          `<option value="${esc(pedido.categoria)}">${esc(pedido.categoria)}</option>`,
        );
        $('filtroCategoria').value = pedido.categoria;
      }
      $('filtroCidade').insertAdjacentHTML(
        'beforeend',
        cidades
          .map(
            (c) => `<option value="${esc(`${c.cidade}|${c.uf}`)}">${esc(`${c.cidade}/${c.uf}`)} (${c.total})</option>`,
          )
          .join(''),
      );
      if (pedido.cidade) $('filtroCidade').value = `${pedido.cidade}|${pedido.uf || ''}`;
      if ($('filtroCidade').selectedIndex < 0) $('filtroCidade').value = '';
      carregar();
    });

  let espera = null;
  $('filtroBusca').addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(carregar, 300);
  });
  for (const id of ['filtroCidade', 'filtroTipo', 'filtroCategoria', 'filtroDisp', 'filtroOrdem'])
    $(id).addEventListener('change', carregar);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    clearTimeout(espera);
    carregar();
  });
  grid.addEventListener('click', (ev) => {
    if (!ev.target.closest('#limparFiltros')) return;
    form.reset();
    $('filtroOrdem').value = 'recentes';
    carregar();
  });
})();
