// Home — a seção do Marketplace (consolidação, 03/12/2026). Só roda com o
// Marketplace ligado (o layout mostra os [data-mkt] pela mesma pergunta ao
// servidor). Pontos em destaque: os primeiros da vitrine, que o servidor já
// ordena pelo plano da loja (Pro → Essencial → Start). Planos: os 3 do banco.
(() => {
  const V = window.VITRINE;
  const $ = (id) => document.getElementById(id);
  if (!V || !$('marketplaceHome')) return;
  const pegar = (caminho) =>
    fetch(`${API_BASE_URL}${caminho}`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  window.marketplaceAtivo().then(async (ativo) => {
    if (!ativo) return;
    const [espacos, planos] = await Promise.all([pegar('/marketplace/api/espacos'), pegar('/marketplace/api/planos')]);
    const destaque = espacos.slice(0, 4);
    $('mktHomePontos').innerHTML = destaque.length
      ? destaque.map(V.cartao).join('')
      : '<p class="u-dim">Os primeiros pontos estão chegando. Tem outdoor, placa, painel ou tela? Seja a primeira loja da sua cidade.</p>';
    $('mktHomePlanos').innerHTML = planos
      .map(
        (p) =>
          `<div class="plano-home">${V.cartaoDePlano(p)}<a class="btn ${Number(p.nivel_destaque) >= 3 ? 'primary' : 'ghost'} block" href="/anunciante/criar-loja?plano=${encodeURIComponent(p.id)}">Começar no ${window.esc(p.nome)}</a></div>`,
      )
      .join('');
  });
})();
