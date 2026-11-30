// /anunciante/criar-loja — a candidatura da conta a uma loja do Marketplace.
// A loja nasce em rascunho, na fila do Admin, SEM o papel 'loja': o painel
// (/anunciante/minha-loja) só abre depois da aprovação. Regras no servidor
// (POST /conta/loja/candidatura). Página pública (é o destino do botão da
// Home): sem sessão, mostra como criar a conta ou entrar.
(() => {
  const esc = (v) => window.esc(v ?? '');
  const $ = (id) => document.getElementById(id);
  const form = $('formCandidatura');
  const estado = $('estadoCandidatura');

  async function api(caminho, opts = {}) {
    let r;
    try {
      r = await fetch(`${API_BASE_URL}${caminho}`, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        ...opts,
      });
    } catch {
      throw new Error('sem conexão com o servidor — tente de novo');
    }
    if (r.status === 401) {
      semSessao();
      throw new Error('entre na sua conta para continuar');
    }
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(corpo.erro || 'não foi possível concluir');
    return corpo;
  }

  function semSessao() {
    form.hidden = true;
    estado.innerHTML = `<div class="loja-situacao loja-situacao-pendente"><h2 class="u-m-0">Primeiro, a sua conta na Mostraí</h2>
      <p>A loja fica ligada a uma conta: é por ela que você recebe os pedidos de orçamento. Depois de entrar, volte aqui pelo botão <b>Criar loja</b> do menu.</p>
      <div class="cta-row"><a class="btn primary" href="/anunciante/cadastro.html">Criar minha conta</a>
      <a class="btn ghost" href="/anunciante/login.html">Já tenho conta: entrar</a></div></div>`;
  }

  function mostrar(c) {
    if (!c) {
      estado.innerHTML = '';
      form.hidden = false;
      return;
    }
    form.hidden = true;
    if (c.aprovada) {
      estado.innerHTML = `<div class="loja-situacao loja-situacao-ok"><h1>Sua loja foi aprovada</h1>
        <p>Monte os espaços e o perfil no painel da loja.</p>
        <p><a class="btn primary" href="/anunciante/minha-loja">Abrir minha loja</a></p></div>`;
      return;
    }
    if (c.status === 'encerrada' && c.recusada_em) {
      estado.innerHTML = `<div class="loja-situacao loja-situacao-err"><h1>Candidatura não aprovada</h1>
        ${c.motivo_status ? `<p>Motivo: ${esc(c.motivo_status)}</p>` : ''}
        <p>Para conversar sobre isso, <a href="/contato.html">fale com a Mostraí</a>.</p></div>`;
      return;
    }
    const MOD = { taxa: 'Por taxa', mensal: 'Contrato mensal', anual: 'Contrato Anual+' };
    estado.innerHTML = `<div class="loja-situacao loja-situacao-pendente"><h1>Candidatura em análise</h1>
      ${c.modalidade_solicitada ? `<p>Modalidade pedida: <b>${esc(MOD[c.modalidade_solicitada])}</b>.</p>` : ''}
      <p>Recebemos o cadastro de <b>${esc(c.nome)}</b> em ${esc(window.dataBR(c.candidatura_em))}. A Mostraí confere os dados e entra em contato para combinar o plano.</p>
      <p class="u-dim">Endereço sugerido da loja: /loja/${esc(c.slug)} (a Mostraí confirma na aprovação).</p></div>`;
  }

  async function carregar() {
    try {
      mostrar((await api('/conta/loja/candidatura')).candidatura);
    } catch (err) {
      estado.innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`;
    }
  }

  // Prévia do endereço, só para orientar (quem decide é o servidor e o Admin).
  const slugDe = (t) =>
    String(t || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 34);
  $('cNome').addEventListener('input', () => {
    const s = slugDe($('cNome').value);
    $('sugestaoSlug').textContent = s ? `Endereço sugerido: mostrai.sancocore.com.br/loja/${s}` : '';
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = $('msgCandidatura');
    const dados = Object.fromEntries(new FormData(form));
    for (const k of Object.keys(dados)) if (dados[k] === '') dados[k] = null;
    if (dados.uf) dados.uf = dados.uf.toUpperCase();
    if (!dados.nome || !dados.documento || !dados.telefone || !dados.cidade || !dados.uf || !dados.modalidade) {
      msg.textContent = 'Preencha nome fantasia, CNPJ ou CPF, WhatsApp, cidade, UF e escolha a modalidade.';
      msg.className = 'form-msg err';
      return;
    }
    const botao = form.querySelector('[type="submit"]');
    botao.disabled = true;
    msg.textContent = 'Enviando...';
    msg.className = 'form-msg';
    try {
      await api('/conta/loja/candidatura', { method: 'POST', body: JSON.stringify(dados) });
      await carregar();
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'form-msg err';
    } finally {
      botao.disabled = false;
    }
  });

  window.carregarSessao().then((conta) => (conta ? carregar() : semSessao()));
})();
