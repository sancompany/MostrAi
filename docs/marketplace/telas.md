# Telas do Marketplace

Todas as telas, abas, janelas, formulários e estados de tela do Marketplace de
Lojas, e o que leva de uma à outra. Lido do código em 02/12/2026, na branch do
PR #173 (`claude/beautiful-faraday-cjq1nt-marketplace-melhorias`), e atualizado
em 03/12/2026 com a Etapa 1 de refinamento (migration 128: 5 abas,
pré-visualização, volta do login para "Criar loja", CTAs novas):

- `src/lojas/paginas/*.html` (`marketplace`, `loja`, `espaco`, `criar-loja`, `minha-loja`)
- `public/vitrine/*.js` (`marketplace.page.js`, `loja.page.js`, `espaco.page.js`,
  `criar-loja.page.js`, `minha-loja.page.js`, `vitrine-comum.js`)
- `public/admin/lojas.js` e o módulo `lojas` de `public/admin/index.page.js`
- `public/layout.js` (menus e itens `data-mkt`)
- `src/lojas/emails.js` (os e-mails da fila e os links que eles levam)
- `src/lojas/routes.js` (rotas e a chave `MARKETPLACE_ATIVO`)

Complementa `docs/teia.md` (seção "Marketplace de Lojas"), que mapeia as
**funções**. Este documento mapeia as **telas**: são 62 itens e 116 ligações.
A página "Telas do Marketplace" (grafo interativo, anterior à Etapa 1) é a versão resumida, com 37
itens; ela junta estados e janelas que aqui aparecem separados. A estrutura
completa para o diagrama está na seção 2.3.

**Consolidação de 03/12/2026 (migration 129) — o que mudou nas telas.** As
seções abaixo descrevem as telas até a Etapa 1; onde a consolidação mexeu,
vale este resumo:

| Tela | Mudança |
|---|---|
| Home (`public/index.html`, `#marketplaceHome`, `public/vitrine/marketplace-home.js`) | Seção nova, só com a chave ligada (`data-mkt`): "Para quem quer anunciar" e "Para quem tem tela ou ponto", 4 pontos em destaque (os primeiros de `GET /marketplace/api/espacos`, já na ordem do plano) com "Ver todos no Marketplace", os 3 cards de plano ("3 dias grátis + assinatura mensal no cartão", botão "Começar no X" → `/anunciante/criar-loja?plano=X`) e o CTA "Criar minha loja". |
| Criar minha loja | Escolha do plano (cards de rádio, `?plano=` marca um), WhatsApp obrigatório, telefone e e-mail opcionais, cidade/UF e "Localização"; o texto diz 3 dias grátis a partir da aprovação, sem cartão, e a 1ª mensalidade na assinatura. Sem "modalidade". Em análise: mostra o plano escolhido. |
| Painel → aba 05 "Publicação & plano" | Caixa "Assinatura": contagem do teste ("faltam N dias"), "Assinar no cartão · R$X/mês" (→ San Checkout; volta em `?aba=publicacao`), "Atualizar cartão" (cartão recusado), "Cancelar renovação" (confirmação), pago até / próxima cobrança; cards dos 3 planos com "Trocar para o X" (antes do 1º pagamento) ou "Assinar o X" (depois que o mês pago acabou). Plano Pro: caixa "Métricas dos últimos 30 dias" (visualizações, cliques no WhatsApp, por ponto). O topo do painel ganha os estados "O teste grátis acabou" e "Aprovada — falta assinar", com o botão "Ver assinatura". |
| Painel → diálogo do espaço | Campos "Duração do anúncio", "Horários de exibição", "WhatsApp deste ponto" e "Preço médio (vazio = Sob consulta)"; no ponto já salvo, "Mais fotos do ponto" (até 4, adicionar e remover). |
| Card do ponto (vitrine, loja, Home) | Foto, nome, local (bairro, cidade/UF), duração/horários, preço médio ou "Sob consulta", disponibilidade, estrelas e o nome da loja com o selo. |
| Página do ponto | Ficha (duração, horários, preço médio), fotos extras, "Falar no WhatsApp" (`wa.me` com o nome do ponto; o clique soma nas métricas) e o card "Quem anuncia este ponto" (logo, nome, selo, cidade/UF, nota da loja, "Ver loja completa"). |
| Página da loja | A nota da loja (média das avaliações aprovadas dos pontos) ao lado do selo. |
| Admin → "Aprovar…" | Só o plano mensal (com o escolhido pela loja marcado) e o início; sem "Por taxa"/"Anual+". Candidatura mostra "Plano escolhido". Ficha do contrato: teste grátis e o estado do cartão (assinatura ativa, renovação cancelada, cobrança recusada). Plano de loja: "Dias de teste grátis". |
| E-mails | Aprovação com os 3 dias grátis e o passo da assinatura; "teste acabando" (último dia ou véspera); "cartão recusado" com o link de troca de cartão; "fora da vitrine" também pelo fim do teste. |

**Como ler.** Cada item tem um **ID** (usado na teia de conexões da seção 2), o
tipo, onde fica, o que exibe ou faz, **de onde chega** e **para onde leva**.

Tipos usados:

- **página** — HTML servido por uma rota;
- **aba** — uma aba do Admin (endereço `#lojas/...`);
- **seção** — uma parte de uma página que tem vida própria;
- **janela** — `<dialog>` ou modal do Admin;
- **formulário** — envia dados sem trocar de página;
- **estado** — o que a mesma página mostra conforme a situação.

---

## 1. Todas as telas, uma a uma

### 1.1 Portas de entrada (fora do Marketplace, na Mostraí Core)

**E1 · Menu público → "Marketplace" e "Criar loja"** — itens de menu.
- **Onde:** `public/layout.js`, `navPublico()`. Ficam logo depois de "Onde estamos?" (`/pontos.html`), como `LINK_MARKETPLACE` e `LINK_CRIAR_LOJA_PUBLICO` (Etapa 1), os dois com `data-mkt hidden`.
- **Exibe:** os links `/marketplace` e `/anunciante/criar-loja`. Nasce escondido e só aparece quando `GET /marketplace/api/estado` responde `{ativo: true}` (`pintarMarketplace`). O estado fica guardado 5 minutos no `sessionStorage` (`mostrai.mkt`).
- **Chega de:** qualquer página com `data-layout="publico"`.
- **Leva para:** V1 (vitrine); "Criar loja" → D1 (sem sessão) ou D2 (com sessão).

**E2 · Menu da conta → "Minha loja" e "Criar loja"** — itens de menu.
- **Onde:** `public/layout.js`. São dois menus.
  - `navConta()`, nas páginas da conta: `#navLoja` e `[data-mkt][data-criar-loja]`.
  - O cabeçalho que a conta logada ganha nas páginas públicas (bloco ~linha 398) traz "Minha loja" (só com o papel `loja`), "Marketplace" (`LINK_MARKETPLACE`) e "Criar loja".
- **Exibe:**
  - "Minha loja" aparece quando a conta tem o papel `loja` **e** a chave está ligada: os dois links usam `data-mkt data-minha-loja` e seguem `pintarMarketplace`, como "Marketplace". Até o PR #173 ele dependia só do papel e levava ao 404 com a chave desligada (seção 3.3).
  - "Criar loja" aparece só com a chave ligada e para quem ainda não tem loja (`temLoja === false`).
- **Chega de:** qualquer página com a conta logada.
- **Leva para:** "Minha loja" → D8 (painel). "Criar loja" → D2/D3/D4/D5, conforme o estado da candidatura. "Marketplace" → V1.

**E3 · Home → "Criar loja de DOOH" e "Criar minha loja"** — trechos da página.
- **Onde:** `public/index.html`: o botão "Criar loja de DOOH" na fila de botões do topo (Etapa 1) e a chamada `<span data-mkt hidden>` mais abaixo.
- **Exibe:** "Criar loja de DOOH" e "Tem painéis, totens ou outdoors? Criar minha loja no Marketplace." Os dois somem com a chave desligada.
- **Chega de:** `/`.
- **Leva para:** `/anunciante/criar-loja` (D1 sem sessão; D2 com sessão).

**E4 · Entrar / Criar conta** — páginas da Core.
- **Onde:** `/anunciante/login.html` e `/anunciante/cadastro.html`.
- **Exibe:** login e cadastro da Mostraí. Desde a Etapa 1 (03/12/2026) os dois guardam `?voltar=` e o passam de um para o outro ("Criar conta" ↔ "Entrar"); `window.destinoDeVolta` (`public/config.js`) aceita as páginas `.html` de sempre e, sem extensão, só `/anunciante/criar-loja`, `/anunciante/minha-loja` e `/anunciante/minha-loja/previa`.
- **Chega de:** D1 ("Criar minha conta" / "Já tenho conta: entrar", com `?voltar=/anunciante/criar-loja`), D14 sem sessão e dos botões do menu público.
- **Leva para:** com `voltar` = criar loja, direto ao formulário (D2); com `voltar` = prévia, D14; sem `voltar`, o Painel da conta e, dali, E2/E8.

**E5 · Perfil → "Excluir minha conta"** — botão da Core.
- **Onde:** `public/perfil.js:126`, que chama `POST /anunciantes/me/excluir`.
- **Faz:** exclui a conta. Se ela tem loja, a loja é anonimizada na hora (`anonimizarLojaDaConta`) e sai da vitrine.
- **Chega de:** o perfil da conta (avatar).
- **Leva para:** a sessão é encerrada. A loja some de V1/V2/V3, que passam a dar o 404 (V4), e do sitemap.

**E6 · Contato da Mostraí** — página da Core.
- **Onde:** `/contato.html`.
- **Chega de:**
  - D5 ("fale com a Mostraí");
  - D8a ("Falar com a Mostraí sobre o pagamento").
- **Leva para:** a mensagem para a Mostraí (fora do Marketplace).

**E7 · Mapa externo** — link para fora.
- **Onde:** `vitrine-comum.js`, `linkDoMapa`.
- **Exibe:** o espaço no Google Maps (coordenadas, ou o endereço).
- **Chega de:** V3 (ações do topo).
- **Leva para:** fora do site.

**E8 · Painel da conta → "Criar loja de DOOH"** — aviso no painel (Etapa 1).
- **Onde:** `public/anunciante/painel.html`, `<p class="dashboard-notice painel-loja-cta" data-mkt data-criar-loja hidden>` logo depois dos alertas da conta.
- **Exibe:** o convite para abrir a loja, só com a chave ligada **e** para conta sem loja (a mesma regra do "Criar loja" do menu, `pintarMarketplace`).
- **Chega de:** o Painel da conta (inclusive depois do login sem `voltar`).
- **Leva para:** D2 (ou o estado da candidatura: D3, D4, D5).

### 1.2 Visitante (sem login)

**V1 · Vitrine** — página `/marketplace`.
- **Onde:** `marketplace.html` + `marketplace.page.js`.
- **Exibe:**
  - o título "Espaços de publicidade, direto com quem tem";
  - os filtros: Buscar (nome do espaço, categoria, bairro, cidade ou loja), Cidade (só as cidades com espaço na vitrine), Tipo de mídia, Categoria (as criadas pelas lojas, juntas pelo nome, só as que têm espaço na vitrine — migration 130), Disponibilidade (Qualquer, Com vaga, Só disponíveis, Parcialmente lotado, Temporariamente indisponível, Indisponível) e Ordenar (Mais recentes, Melhor avaliados, Cidade A–Z);
  - a contagem;
  - os cards enxutos (foto, logo da loja, o selo da categoria criada pela loja, nome, estrelas, selo de disponibilidade e o selo do plano — "✓ Verificada" no Essencial, "★ Pro" no Pro).
- **Ordem:** o destaque do plano da loja vem antes do critério escolhido (Pro → Essencial → Start → sem plano).
- **Endereço:** os filtros vão para o endereço (`?q=&cidade=&uf=&tipo=&categoria=&disponibilidade=&ordem=`, via `history.replaceState`). A busca espera 300 ms de digitação.
- **Estados:**
  - "Carregando os espaços...";
  - **V1a vazia** — "Ainda não há espaços no Marketplace", com o link "Crie a sua loja";
  - **V1b filtro sem resultado** — "Nenhum espaço com esse filtro", com o botão "Limpar filtros";
  - **V1c erro** — "Não foi possível carregar os espaços agora".
- **Chega de:** E1, de V2 ("← Todos os espaços do Marketplace"), de V3 (migalha "Marketplace"), do sitemap e de link compartilhado.
- **Leva para:** V3 (o card inteiro é link para `/loja/<slug>/<espaço>`); "Crie a sua loja" → D1/D2.

**V2 · Página da loja** — página `/loja/<slug>`.
- **Onde:** `loja.html` + `loja.page.js`. O título, a descrição e as tags `og:` saem no HTML do servidor — com o título e a descrição de SEO da loja (aba 04) quando houver, e o banner como `og:image`.
- **Exibe:**
  - "← Todos os espaços do Marketplace";
  - o banner (aba 01), as duas cores e a logo da loja, categoria · subcategoria — cidade/UF, nome, o selo do plano, descrição;
  - contatos públicos: e-mail `mailto:` e telefone `tel:`;
  - "Falar no WhatsApp" (`wa.me/55<número>` com "Olá! Vi a <loja> no Marketplace da Mostraí e quero um orçamento."; usa o WhatsApp, ou o telefone);
  - os botões "Compartilhar a loja" e "Copiar link";
  - "Onde fica" (endereço e "Ver no mapa" → E7), "Horário de funcionamento" (com os horários especiais) e "Redes e site" (só links `http(s)`);
  - a galeria (até 8 fotos);
  - "Espaços disponíveis" (cards, cada um com o selo da categoria), com as **pílulas de categoria** em cima quando a loja tem categoria com espaço publicado: "Todos (N)" e cada categoria com a contagem, na ordem da loja; a escolhida fica marcada (`aria-pressed`) e vai para o endereço (`#categoria=<slug>`), e o link compartilhado abre filtrado;
  - a seção "Peça um orçamento" (V2f).
- **Estados:**
  - "Esta loja ainda não publicou espaços. Mande uma mensagem pelo formulário abaixo.";
  - erro: "Não foi possível carregar a loja agora".
- **Chega de:** V3 (migalha com o nome da loja), do sitemap e de link compartilhado.
- **Leva para:** V3 (card), V1 (voltar), V2f, E7 (mapa) e o WhatsApp da loja (fora do site).
- **Fora da vitrine:** sem pagamento, vencida, suspensa, encerrada, anonimizada ou com a conta excluída, a rota responde o 404 do site (V4).

**V2f · Pedido de orçamento (geral da loja)** — formulário em V2.
- **Onde:** `#formContato` em `loja.html`.
- **Campos:** nome, WhatsApp (opcional), e-mail, espaço (lista dos publicados ou "Ainda não sei / vários"), período desejado (opcional), mensagem e o campo isca escondido `site`.
- **Faz:** `POST /marketplace/api/lojas/<slug>/contato`.
- **Respostas:**
  - **201** — "Pedido enviado! A loja responde no contato que você informou.";
  - **409** — envio repetido: mostra a frase do servidor como **confirmação**, não como erro;
  - **429** — limite de envios: "muitos envios — espere N minuto(s)";
  - **400/404** — "Não foi possível enviar: …".
- **Chega de:** V2.
- **Leva para:** fica na página. No servidor, grava o lead e enfileira M8 (e-mail à dona), que aparece em D12.

**V3 · Página do espaço** — página `/loja/<slug>/<espaço>`.
- **Onde:** `espaco.html` + `espaco.page.js`. O título e as tags `og:` saem no HTML.
- **Exibe:**
  - a migalha "Marketplace › <loja>";
  - foto com a logo da loja, tipo, nome, o selo da categoria criada pela loja, estrelas e selo de disponibilidade, onde fica, medidas e fluxo;
  - as ações: mapa (E7), "Tenho interesse" (âncora `#secaoContato`), "Compartilhar", "Copiar link";
  - "Sobre o espaço";
  - "Formatos de exibição", cada um com "Quero este", que escolhe o formato no pedido e rola até ele;
  - "Benefícios", se houver;
  - "Avaliações": as 30 aprovadas mais recentes e o aviso da nota inicial 5,0 quando o espaço é novo;
  - "Avaliar este espaço" (V3a) e "Tenho interesse" (V3f).
- **Estados:**
  - sem avaliações: "Ainda não há avaliações… seja a primeira pessoa a avaliar";
  - sem formatos: o preço de referência ou "sob consulta";
  - erro: "Não foi possível carregar o espaço agora".
- **Chega de:** V1 e V2 (card), do sitemap (pela loja) e de link compartilhado.
- **Leva para:** V1, V2, E7, V3f, V3a.
- **Fora da vitrine:** espaço não publicado, bloqueado ou de loja fora da vitrine dá V4.

**V3f · "Tenho interesse" (pedido de orçamento do espaço)** — formulário em V3.
- **Onde:** `#formContato` em `espaco.html`.
- **Campos:** formato (só aparece se o espaço tem formatos), nome, WhatsApp (opcional), e-mail, período (opcional), mensagem e o campo isca `site`. O espaço vai junto, fixo.
- **Faz:** `POST /marketplace/api/lojas/<slug>/contato`.
- **Respostas:**
  - **201** — "Pedido enviado! A loja recebe agora e responde no e-mail ou WhatsApp que você informou. Não há pagamento por aqui.";
  - 409, 429 e erro como em V2f.
- **Chega de:** V3 ("Tenho interesse", "Quero este").
- **Leva para:** fica na página. Grava o lead e enfileira M8, que aparece em D12.

**V3a · "Avaliar este espaço"** — formulário dentro de `<details>` em V3.
- **Campos:** nota de 1 a 5 (começa em 5), nome público, comentário (opcional) e o campo isca.
- **Faz:** `POST /marketplace/api/lojas/<slug>/espacos/<espaço>/avaliacoes`.
- **Respostas:**
  - **201** — "Obrigado! Sua avaliação aparece aqui depois de revisada.";
  - **409** — o mesmo nome no mesmo espaço em 24 h, mostrado como confirmação;
  - **429** — o limitador por IP.
- **Chega de:** V3.
- **Leva para:** a fila A8 (Avaliações). Aprovada, volta a V3 e conta na média.

**V4 · 404 do site** — página de erro (Core). (Até a revisão de 02/12/2026 este
item era "V5": a numeração pulava de V3a para V5 sem nenhuma tela no meio. Não
havia V4 previsto; o 404 passou a ser V4.)
- **Exibe:** o 404 padrão.
- **Chega de:**
  - V2 ou V3 com a loja ou o espaço fora da vitrine;
  - qualquer rota do Marketplace com a chave desligada (seção 3).
- **Leva para:** o menu do site.

### 1.3 Conta e dona da loja

**D1 · Criar loja — sem sessão** — estado de `/anunciante/criar-loja`.
- **Onde:** `criar-loja.page.js`, `semSessao()`.
- **Exibe:** "Primeiro, a sua conta na Mostraí", explicando que a loja fica ligada a uma conta. Diz para voltar pelo botão "Criar loja" do menu.
- **Chega de:** E1, E3 e V1a quando não há sessão (a leitura da candidatura responde 401).
- **Leva para:** "Criar minha conta" → `/anunciante/cadastro.html?voltar=%2Fanunciante%2Fcriar-loja`; "Já tenho conta: entrar" → `/anunciante/login.html?voltar=%2Fanunciante%2Fcriar-loja` (E4). Depois de entrar ou criar a conta, a pessoa volta direto a D2.

**D2 · Criar loja — formulário da candidatura** — formulário.
- **Onde:** `#formCandidatura`.
- **Campos:**
  - nome fantasia;
  - CNPJ ou CPF, conferido pelo dígito verificador no servidor;
  - razão social (obrigatória com CNPJ, opcional com CPF — conferido na tela e no servidor);
  - WhatsApp/telefone;
  - e-mail (opcional);
  - cidade e UF;
  - descrição (opcional);
  - modalidade: "Por taxa", "Contrato mensal" ou "Contrato Anual+" (a opção anual some sem plano anual ativo).
- **Exibe também:** a prévia "Endereço sugerido: …/loja/<slug>" e os planos mensais (Start, Essencial, Pro, com o valor e os pontos, de `GET /marketplace/api/planos`). Os campos vazios vêm preenchidos com o que a conta já tem (`sugestao`: nome, documento válido, telefone, e-mail, cidade, UF). A validação na tela é "Preencha nome fantasia, CNPJ ou CPF, WhatsApp, cidade, UF e escolha a modalidade."
- **Faz:** `POST /conta/loja/candidatura` (limitado por IP).
- **Chega de:** E1 e E2 ("Criar loja"), E3, E8, V1a e E4 (volta do login/cadastro), com sessão e sem candidatura.
- **Leva para:** D3. No servidor, enfileira M1 para o Admin. Erros aparecem no formulário (CPF/CNPJ inválido, conta que já tem loja, conta suspensa).

**D3 · Candidatura em análise** — estado de `/anunciante/criar-loja`.
- **Exibe:** "Candidatura em análise", a modalidade pedida, "Recebemos o cadastro de <nome> em <data>" e o endereço sugerido.
- **Chega de:** D2 (depois do envio), E2 e D7.
- **Leva para:** depois da decisão do Admin (A3) e do e-mail M4/M5, D4 ou D5.

**D4 · Sua loja foi aprovada** — estado de `/anunciante/criar-loja`.
- **Exibe:** "Monte os espaços e o perfil no painel da loja."
- **Chega de:** E2/E3 para quem já tem o papel `loja` (a candidatura aprovada).
- **Leva para:** "Abrir minha loja" → D8.

**D5 · Candidatura não aprovada** — estado de `/anunciante/criar-loja`.
- **Exibe:** o motivo da recusa e "fale com a Mostraí".
- **Chega de:** M5 (e-mail da recusa), E2 e D7.
- **Leva para:** E6.

**D6 · Minha loja — esta conta não tem loja** — estado de `/anunciante/minha-loja`.
- **Onde:** `mostrarSemLoja`, com status 404.
- **Exibe:** "Esta conta não tem loja"; esconde a configuração (D13) e o botão "Novo espaço".
- **Chega de:** acesso direto, por URL ou link antigo, de conta sem o papel `loja`.
- **Leva para:** "Criar minha loja" → D2.

**D7 · Minha loja — candidatura em análise ou não aprovada** — estado de `/anunciante/minha-loja`.
- **Onde:** `mostrarSemLoja`, com status 403.
- **Exibe:** "Candidatura em análise" ("O painel da loja abre quando a Mostraí aprovar") ou "Candidatura não aprovada" ("Veja o motivo").
- **Chega de:** acesso direto de conta com candidatura e sem o papel.
- **Leva para:** "ver a candidatura" → D3 ou D5.

**D8 · Minha loja — painel** — página `/anunciante/minha-loja` (layout da conta).
- **Onde:** `minha-loja.html` + `minha-loja.page.js`.
- **Exibe no topo (`#situacaoLoja`):** "<nome> · /loja/<slug>" e a situação, uma de 11 (`SITUACOES`):
  - na vitrine — "Sua loja está no Marketplace";
  - em preparação (rascunho);
  - aguardando pagamento (D8a);
  - suspensa (com o motivo);
  - encerrada;
  - conta indisponível;
  - sem contrato ativo;
  - contrato ainda não começou (com a data);
  - contrato vencido;
  - pagamento em atraso.

  Junto vêm as condições: **por taxa** (taxa da Mostraí, tarifa do meio de pagamento) ou **contrato** (plano, valor por mês, vigência, pago até).
- **Avisos (`#avisosLoja`):**
  - "N espaços precisam de ajuste" (com os nomes);
  - "N espaços em análise";
  - "N pedidos de orçamento novos — Ver pedidos" (âncora `#tituloContatos`).
- **Outros elementos:** a mensagem do painel (`#msgPainel`) mostra o retorno das ações. O "Ver página pública" foi para a aba 05 de D13.
- **Seções:** D13 (configuração em 5 abas), D9 (espaços) e D12 (pedidos).
- **Chega de:** E2 ("Minha loja"), D4, e-mails M4, M6, M7, M8, M9 e M10 (todos com o botão para `/anunciante/minha-loja`, sem âncora) e o Admin (A2) registrando o pagamento.
- **Leva para:** D9, D10, D11, D12, D13 e E6.

**D8a · Minha loja — aguardando pagamento ou encerrada (travada)** — estado de D8.
- **Onde:** `travarConfiguracao`.
- **Exibe:** "Aprovada — aguardando o pagamento", o contrato e o botão "Falar com a Mostraí sobre o pagamento". O aviso diz:
  - aguardando pagamento: "Perfil e espaços abrem depois da confirmação do pagamento pela Mostraí.";
  - encerrada: "Loja encerrada: perfil e espaços ficam só para consulta."

  O botão "Novo espaço" some e os formulários das abas (D13) ficam desabilitados. O servidor também recusa, com 409. A pré-visualização (D14) continua abrindo.
- **Chega de:** M4 (aprovada no contrato) e E2.
- **Leva para:** E6. Depois de A2f ("Registrar pagamento"), o painel abre por completo (D8).

**D9 · Espaços da loja** — seção de D8.
- **Exibe:** os cards dos espaços (os arquivados só aparecem se bloqueados). Cada card tem:
  - foto, o selo de status e, se for o caso, "Bloqueado pela Mostraí";
  - nome, tipo e onde fica, estrelas;
  - a lista de **disponibilidade**, que muda na hora com `PATCH`;
  - os formatos ou o preço;
  - o motivo do bloqueio ou do ajuste, ou "Na fila da Mostraí desde <data>".

  Os status possíveis são: Na vitrine, Em análise, Ajuste solicitado, Rascunho, Pausado e Arquivado.
- **Botões:**
  - o principal, que depende do status: "Enviar para aprovação", "Cancelar envio", "Tirar da vitrine" ou "Voltar à vitrine";
  - "Editar" (D10);
  - "Foto", que escolhe um arquivo e envia `POST …/foto`;
  - "Formatos" (D11);
  - "Ver página", só para espaço publicado de loja na vitrine; abre V3 em nova aba;
  - "Arquivar".

  O botão "Novo espaço" abre D10. Com a lista vazia: "Nenhum espaço ainda. Cadastre o primeiro…". Com o limite do plano cheio (Start 3, Essencial 10, Pro ilimitado; por taxa 3), criar ou desarquivar responde 409 "o plano X permite até N espaços ativos — arquive um espaço ou mude de plano".
- **Retornos:**
  - "Espaço enviado para aprovação. A Mostraí revisa e ele entra na vitrine quando for aprovado.";
  - foto nova num espaço aprovado: o aviso de que ele volta para a revisão.
- **Chega de:** D8 e M6.
- **Leva para:** D10, D11 e V3. Enviar ou fazer uma mudança crítica enfileira M2 (fila A4).

**D10 · Janela do espaço ("Novo espaço" ou "Editar")** — janela `#dlgEspaco`.
- **Campos:**
  - nome, tipo, endereço do espaço (só ao criar), descrição;
  - **categoria** (as da loja, mais "Sem categoria") e o atalho "Criar categoria agora" — cria pelo `POST /conta/loja/categorias` e já deixa escolhida, sem perder o resto do que foi preenchido (Enter no campo cria a categoria, não salva o ponto). Trocar a categoria não manda o espaço de volta para a aprovação;
  - disponibilidade, benefícios (um por linha, até 12);
  - endereço, bairro, cidade, UF;
  - latitude e longitude (opcionais);
  - medidas, fluxo estimado por mês;
  - preço de referência com o período (dia/semana/mês) ou vazio para "sob consulta".
- **Exibe também:** com o espaço aprovado, o aviso "mudar nome, tipo, endereço, coordenadas ou preço manda o espaço de volta para a aprovação".
- **Botões:** "Salvar espaço" (`POST`/`PATCH`) e "Cancelar"/"×".
- **Chega de:** D9 ("Novo espaço", "Editar").
- **Leva para:** D9 (fecha e recarrega). Uma mudança crítica num espaço aprovado enfileira M2.

**D11 · Janela de formatos** — janela `#dlgFormatos`.
- **Exibe:** a lista de formatos do espaço, com editar e remover, e o formulário "Novo formato":
  - nome, duração (segundos), exibições por hora, preço e período;
  - "Sob consulta (sem preço na vitrine)".
- **Botões:** "Salvar formato", "Cancelar edição", "Fechar".
- **Chega de:** D9 ("Formatos").
- **Leva para:** D9. Criar, editar ou remover formato de espaço aprovado o devolve à fila e enfileira M2.

**D12 · Pedidos de orçamento** — seção de D8.
- **Exibe:**
  - o contador "N novos";
  - cada pedido com o selo Novo, Lido ou Respondido, nome e data;
  - espaço e formato, período e mensagem;
  - e-mail (`mailto:`) e WhatsApp (`wa.me`);
  - os botões "Marcar como lido" e "Marcar como respondido";
  - a nota "Pedidos com mais de 12 meses são apagados automaticamente (LGPD)".

  Vazio: "Nenhum pedido ainda. Eles chegam pelo formulário da página da loja."
- **Chega de:** D8 (aviso "Ver pedidos" → `#tituloContatos`) e M8.
- **Leva para:** fora do site (e-mail, WhatsApp).

**D13 · Configuração da loja ("Sua loja em 5 passos")** — seção com 5 abas de D8 (`#secaoConfig`, Etapa 1 de 03/12/2026).
- **Onde:** `minha-loja.html` (`role="tablist"`, botões `#tab-<aba>` e painéis `#aba-<aba>`) + `minha-loja.page.js` (`abrirAba`; a aba aberta fica no endereço, `#aba-<nome>`, e as setas do teclado trocam de aba). Cada formulário (`.form-loja[data-aba-form]`) envia `PATCH /conta/loja` **só com os campos da aba** e mostra o retorno na própria aba (`[data-msg]`).
- **Aviso de revisão (`#avisoPerfilRevisao`), acima das abas:** um de três textos:
  - "Em revisão pela Mostraí: <campos>. Enquanto isso, a vitrine mostra os dados aprovados.";
  - "A Mostraí não aprovou a última alteração do perfil. Motivo: …";
  - "Nome, logo, banner, telefone, WhatsApp, e-mail e o endereço da página passam por uma revisão rápida da Mostraí antes de aparecer na vitrine."
- **01 Identidade:** nome da loja e descrição; "Trocar logo" e "Trocar banner" (arquivo JPG/PNG/WebP até 5 MB, regravado sem EXIF; `POST /conta/loja/logo` e `/conta/loja/banner`).
- **02 Informações comerciais:** categoria e subcategoria, endereço, cidade/UF, latitude e longitude (com "Ver no mapa"), telefone, WhatsApp, e-mail, horário de funcionamento, horários especiais, Instagram, Facebook, TikTok e site. Os "Dados cadastrais" (razão social e CNPJ/CPF) ficam aqui, editáveis **só em rascunho**.
- **03 Conteúdo & produtos:** a seção **"Categorias da minha loja"** (migration 130): campo "Nova categoria" (exemplo "Painel de LED, Outdoor beira de pista, Lona...") com "Criar categoria" (`POST /conta/loja/categorias`; desligado com 30), e a lista das categorias com quantos pontos cada uma tem, "↑"/"↓" (reordena — é a ordem das pílulas na página da loja), "Renomear" (campo no lugar do nome, "Salvar"/"Cancelar" → `PATCH`) e "Excluir" (confirmação: "Os N pontos dela continuam cadastrados, só que sem categoria. Nenhum ponto é apagado." → `DELETE`; a resposta diz quantos ficaram sem categoria). A galeria (até 8 fotos; "Adicionar foto" → `POST /conta/loja/galeria`; "Remover" → `DELETE /conta/loja/galeria`) e o uso do plano — "2/3 pontos ativos · plano Start" (sem limite: "N pontos ativos · ilimitado"), em vermelho quando cheio — com o atalho "Gerenciar os espaços (pontos)" → D9.
- **04 Personalização & SEO:** endereço da página (`/loja/<slug>`), cor principal e secundária, título e descrição para o Google (contadores de 70 e 160).
- **05 Publicação & plano:** status da loja, visibilidade (pública em `/loja/<slug>` ou fora da vitrine), modalidade, plano (nome, selo e limite), pontos ativos, os planos disponíveis, "Ver página pública" (só na vitrine) e "Pré-visualizar página" (também no topo da seção).
- **Retornos:** "Salvo." / "Salvo. … vai para a revisão da Mostraí…"; "Logo/banner enviado para a revisão da Mostraí…"; erros do servidor na aba (endereço inválido, rede de outro domínio, cor fora de `#RRGGBB`, latitude sem longitude, endereço da página já usado, galeria cheia).
- **Chega de:** D8 e M7.
- **Leva para:** D13 (recarrega), D9 (atalho da aba 03), D14 ("Pré-visualizar página"), V2 ("Ver página pública"). Nome, logo, banner, telefone, WhatsApp, e-mail ou endereço da página de loja aprovada enfileiram M3 (fila A5).

**D14 · Pré-visualização da página** — página `/anunciante/minha-loja/previa` (Etapa 1).
- **Onde:** o mesmo `loja.html` + `loja.page.js` de V2, com `data-previa="1"` e `noindex`; os dados vêm de `GET /conta/loja/previa` (só a dona).
- **Exibe:** o aviso no topo ("Pré-visualização — só você vê esta página", o endereço público, o que está em revisão e "Voltar ao painel") e a página como ficará: o que está em revisão já aplicado e os espaços ainda não publicados marcados. O formulário de contato fica desligado.
- **Chega de:** D13 ("Pré-visualizar página", nova aba) e E4 (volta do login).
- **Leva para:** D8 ("Voltar ao painel"); sem sessão, E4 com `?voltar=/anunciante/minha-loja/previa`. Abre também com a loja travada (D8a).

### 1.4 E-mails (fila `email_outbox`, `src/lojas/emails.js`)

Cada e-mail tem um gatilho, que é a função que o põe na fila depois do commit.
Todos os e-mails da dona levam o botão para
`${SITE_URL}/anunciante/minha-loja` (`painelDaLoja()`, sem âncora). Os internos
levam a linha "Fila: ${SITE_URL}/admin/#lojas/<aba>". Se a loja foi anonimizada,
a conta excluída, o lead apagado ou já houve revisão mais nova, o e-mail é
**descartado**, não enviado.

| ID | Tipo (`email_outbox.tipo`) | Para | Gatilho (função → tela de origem) | Assunto | Leva para |
|---|---|---|---|---|---|
| **M1** | `loja_candidatura_interna` | caixa da Mostraí (`MOSTRAI_EMAIL_CONTATO`) | `avisarCandidatura` ← `candidatarLoja` ← D2 | "Mostraí — Candidatura nova de loja no Marketplace" | A3 (`#lojas/candidaturas`) |
| **M2** | `loja_espaco_pendente_interno` | caixa da Mostraí | `avisarEspacoNaFila` ← `criarEspaco`, `atualizarEspaco`, `gravarImagem` (foto de espaço aprovado), `criarFormato`/`atualizarFormato`/`removerFormato` ← D9, D10, D11 | "Mostraí — Espaço para aprovar: <espaço>" (diz se é novo ou mudança crítica, com os campos) | A4 (`#lojas/espacos`) |
| **M3** | `loja_perfil_pendente_interno` | caixa da Mostraí | `avisarPerfilPendente` ← `atualizarLoja` (nome/telefone/WhatsApp/e-mail/endereço da página) e `gravarImagem` (logo ou banner em revisão) ← D13 | "Mostraí — Perfil de loja para revisar: <loja>" | A5 (`#lojas/perfis`) |
| **M4** | `loja_aprovada` | e-mail da conta dona | `avisarAprovada` ← `aprovarLoja` ← A2a (de A3 ou A2) | "Sua loja foi aprovada — Mostraí" (por taxa) ou "Sua loja foi aprovada — falta o pagamento — Mostraí" (contrato) | D8 (por taxa) ou D8a (contrato) |
| **M5** | `loja_recusada` | e-mail da conta dona | `avisarRecusada` ← `recusarCandidatura` ← A3r | "Sua candidatura de loja não foi aprovada — Mostraí" (com o motivo; sem botão: "responda este e-mail") | D5 (pela própria página) |
| **M6** | `loja_espaco_revisado` | e-mail da conta dona | `avisarEspacoRevisado` ← `revisarEspaco` ← A4 / A4m | "Espaço aprovado: <espaço> — Mostraí" ou "Ajuste pedido no espaço <espaço> — Mostraí" | D8 → D9 |
| **M7** | `loja_perfil_revisado` | e-mail da conta dona | `avisarPerfilRevisado` ← `revisarPerfil` ← A5 / A5m | "Alteração do perfil aprovada — Mostraí" ou "Alteração do perfil não aprovada — Mostraí" | D8 → D13 |
| **M8** | `loja_lead` | e-mail da conta dona (`Reply-To` = quem pediu) | `avisarLead` ← `registrarContato` ← V2f, V3f | "Novo pedido de orçamento — <espaço> — Mostraí" | D8 → D12 (e a resposta direta a quem pediu) |
| **M9** | `loja_contrato_vencendo` | e-mail da conta dona | `verificarContratos` ← `rodarRetencao` (de hora em hora), 5 dias antes do fim | "Seu contrato da loja termina em breve — Mostraí" | D8 |
| **M10** | `loja_fora_vitrine` | e-mail da conta dona | `verificarContratos` ← `rodarRetencao`, contrato vencido ou pagamento além da tolerância | "Sua loja saiu da vitrine — Mostraí" | D8 |

### 1.5 Admin → Lojas (`/admin/#lojas/...`)

O módulo "Lojas" fica em `public/admin/index.page.js`, nas abas do módulo
`lojas`, e as telas em `public/admin/lojas.js`. Quatro abas têm contador, vindo
de `GET /admin/lojas/filas`: Candidaturas, Espaços pendentes, Perfis pendentes
e Avaliações.

**A1 · Lojas (lista)** — aba `#lojas/lojas`.
- **Exibe:**
  - "N na vitrine · N no total";
  - os filtros: Todas, Na vitrine, Rascunho, Em atraso, Vencidas, Suspensas;
  - a tabela, ordenável: Loja (/loja/<slug>), Conta, Cidade, Situação, Contrato, Pago até.
- **Selos na Situação:** "Candidatura · <modalidade>", que leva a A3, e "Recusada".

  Vazio: "Nenhuma loja ainda".
- **Chega de:** o menu do Admin, a migalha da ficha e o "Voltar" de A2.
- **Leva para:** a linha → A2; "+ Nova loja" → A1m; o selo "Candidatura" → A3.

**A1m · Nova loja** — janela.
- **Campos:**
  - "Conta dona da loja": busca por nome, e-mail ou número (`GET /admin/lojas/contas`), mostrando só contas sem loja;
  - nome e endereço público (`/loja/...`), preenchidos a partir da conta;
  - CNPJ/CPF, razão social, cidade e UF.
- **Faz:** `POST /admin/lojas`. A loja nasce em rascunho e a conta ganha o papel `loja`.
- **Chega de:** A1.
- **Leva para:** A2 da loja criada.

**A2 · Ficha da loja** — tela `#lojas/lojas/<id>`.
- **Exibe:**
  - a migalha "Lojas › <nome>";
  - o cabeçalho: logo, nome, situação, link `/loja/<slug>` (nova aba), cidade, conta, documento, razão social, motivo;
  - os botões de status;
  - as seções Condições comerciais, Contrato com a Mostraí, Espaços (N), Pedidos de orçamento (até 20), Contratos e pagamentos, Histórico.

  Erro: "Loja não encontrada. Voltar" → A1.
- **Botões:**
  - "Aprovar…" (só em rascunho) → A2a;
  - "Suspender" → A2b; "Reativar" (direto, sem janela); "Encerrar" → A2b;
  - "Editar cadastro" → A2d;
  - "Trocar logo" (envio direto, sem revisão);
  - "Alterar condições…" → A2c;
  - "Registrar pagamento" → A2f;
  - "Renovar (após vencer)" ou "Nova assinatura" → A2e;
  - "Cancelar contrato" → A2g;
  - na tabela de espaços: "Bloquear" → A2h, "Liberar" → A2i.
- **Chega de:** A1, A1m, A3 e A4 (link da loja), A8 e o selo de loja em A7.
- **Leva para:** V2 (nova aba), as janelas acima e D8. Registrar o primeiro pagamento libera D8a → D8.

**A2a · "Aprovar <loja>"** — janela compartilhada entre A2 e A3.
- **Campos:**
  - endereço da loja;
  - modalidade ("pedida: …");
  - **por taxa:** o percentual da Mostraí por venda;
  - **contrato:** o plano de loja da modalidade e o início.

  Sem plano da modalidade, a lista mostra "— crie um plano desta modalidade —" (A6).
- **Faz:**
  - `POST /admin/lojas/candidaturas/<id>/aprovar` para candidatura;
  - `POST /admin/lojas/<id>/aprovar` para loja criada pela Mostraí.
- **Retornos:** "Loja aprovada e ativa." / "Loja aprovada — aguardando o pagamento."
- **Chega de:** A2 ("Aprovar…") e A3 ("Aprovar…").
- **Leva para:** M4 → D8 ou D8a.

**A2b · "Suspender loja" / "Encerrar loja"** — janela com motivo obrigatório.
- **Faz:** `POST /admin/lojas/<id>/status`.
- **Chega de:** A2.
- **Leva para:** A2. A loja sai da vitrine: V2 e V3 dão V4. A dona vê "Loja suspensa pela Mostraí" com o motivo, ou "Loja encerrada", em D8. **Não há e-mail.**

**A2c · "Condições comerciais"** — janela.
- **Campos:** modalidade e percentual. Para mensal/anual, exige antes um contrato ativo da modalidade.
- **Faz:** `POST /admin/lojas/<id>/condicoes`.
- **Chega de:** A2.
- **Leva para:** A2. A dona vê as condições novas em D8.

**A2d · "Editar cadastro da loja"** — janela.
- **Campos:** nome, razão social, documento, e-mail, telefone, cidade, UF, descrição e cor.
- **Faz:** `PATCH /admin/lojas/<id>`, direto, **sem** a fila de revisão do perfil.
- **Chega de:** A2.
- **Leva para:** A2, e muda V2 na hora.

**A2e · "Nova assinatura" / "Renovar contrato"** — janela.
- **Campos:** plano de loja ativo e início. Sem plano ativo: "Crie um plano de loja antes (aba Planos de loja)." → A6.
- **Faz:** `POST /admin/lojas/<id>/assinaturas`.
- **Chega de:** A2.
- **Leva para:** A2 e, sem janela nem botão, para os avisos de contrato. O contrato criado entra na rotina de hora em hora (`rodarRetencao` → `verificarContratos`, em `src/lojas/emails.js`), que põe na fila **M9** ("Seu contrato da loja termina em breve", 5 dias antes do fim) e **M10** ("Sua loja saiu da vitrine", contrato vencido ou pagamento além da tolerância). São as arestas `A2e → M9` e `A2e → M10` da seção 2.3. O contrato criado na aprovação (A2a, modalidade Mensal/Anual+) entra na mesma rotina; o diagrama desenha a ligação só a partir de A2e.

**A2f · "Registrar pagamento"** — janela.
- **Campos:** pago até (no máximo o fim do contrato), valor, meio, referência.
- **Faz:** `POST /admin/lojas/assinaturas/<id>/pagamentos`. O primeiro pagamento tira a loja de "aguardando pagamento".
- **Chega de:** A2.
- **Leva para:** A2, D8a → D8 e a vitrine V1.

**A2g · "Cancelar contrato"** — janela com motivo obrigatório.
- **Faz:** `POST /admin/lojas/assinaturas/<id>/cancelar`.
- **Chega de:** A2.
- **Leva para:** A2. A loja sai da vitrine na hora; D8 mostra "Sem contrato ativo".

**A2h · "Bloquear espaço"** — janela com "Motivo (a dona vê)".
- **Faz:** `POST /admin/lojas/<id>/espacos/<espaço>/moderacao`, ação `bloquear`.
- **Chega de:** A2 (tabela de espaços) e A7.
- **Leva para:** o espaço sai de V1/V2/V3. Em D9, a dona vê "Bloqueado pela Mostraí" com o motivo. **Não há e-mail.**

**A2i · "Liberar espaço"** — janela de confirmação.
- **Faz:** a mesma rota, ação `liberar`. O espaço continua pausado e volta pela fila.
- **Chega de:** A2 e A7.
- **Leva para:** em D9, a dona pode enviar de novo, o que gera M2 e A4.

**A3 · Candidaturas** — aba `#lojas/candidaturas`, com contador.
- **Exibe:** os cards das candidaturas pendentes: nome, conta, modalidade pedida, dados enviados, endereço sugerido. Vazio: "Nenhuma candidatura na fila. Empresas pedem a loja pelo botão “Criar minha loja” da Home."
- **Botões:** "Aprovar…" → A2a; "Recusar…" → A3r.
- **Chega de:** o menu do Admin, M1 e o selo de A1.
- **Leva para:** A2a e A3r.

**A3r · "Recusar <nome>"** — janela com "Motivo (a empresa vê)".
- **Faz:** `POST /admin/lojas/candidaturas/<id>/recusar`. Retorno: "Candidatura recusada."
- **Chega de:** A3.
- **Leva para:** M5 → D5.

**A4 · Espaços pendentes** — aba `#lojas/espacos`, com contador.
- **Exibe:** os cards da fila (do envio mais antigo):
  - a foto enviada;
  - "enviado em …" (e "**reenvio** (aprovado antes em …)");
  - a loja (link para A2), tipo, disponibilidade;
  - endereço com "ver no mapa", preço de referência, medidas e fluxo;
  - descrição, benefícios, formatos.

  Vazio: "Nenhum espaço esperando aprovação".
- **Botões:**
  - "Aprovar — vai para a vitrine": retorno "Espaço aprovado — já está na vitrine (se a loja estiver ativa e em dia).";
  - "Pedir ajuste…" → A4m.
- **Chega de:** o menu do Admin e M2.
- **Leva para:** M6 → D9; o espaço aprovado entra em V1/V2/V3; o link da loja leva a A2.

**A4m · "Pedir ajuste"** — janela com "O que precisa mudar (a loja vê)".
- **Botão:** "Devolver para a loja". Retorno: "Ajuste pedido — a loja vê o motivo no painel."
- **Chega de:** A4.
- **Leva para:** M6 → D9 (status "Ajuste solicitado", com o motivo).

**A5 · Perfis pendentes** — aba `#lojas/perfis`, com contador.
- **Exibe:** um card por loja, com a tabela "Campo · Na vitrine hoje · Pedido pela loja". As logos aparecem lado a lado. Vazio: "Nenhum perfil esperando revisão".
- **Botões:**
  - "Aprovar — vai para a vitrine": retorno "Alteração aprovada — a vitrine já mostra os dados novos.";
  - "Recusar…" → A5m.
- **Chega de:** o menu do Admin e M3.
- **Leva para:** M7 → D13; a aprovação muda V2/V3 (e os cards em V1); o nome da loja leva a A2.

**A5m · "Recusar alteração do perfil"** — janela com "Motivo (a loja vê)".
- **Botão:** "Recusar e avisar a loja". Retorno: "Alteração recusada — a loja vê o motivo no painel."
- **Chega de:** A5.
- **Leva para:** M7 → D13 (aviso com o motivo).

**A6 · Planos de loja** — aba `#lojas/planos`.
- **Exibe:** a tabela Plano, Modalidade, Prazo, Valor, Taxa sobre vendas, Tolerância, Ativo, com o botão de editar e "Novo plano". Vazio: "Nenhum plano de loja — Crie o Mensal e o Anual+…".
- **Chega de:** o menu do Admin e os avisos de A2a e A2e.
- **Leva para:** A6m. Os planos ativos aparecem em A2a e A2e.

**A6m · "Novo plano de loja" / "Editar plano de loja"** — janela.
- **Campos:** id, nome, modalidade, prazo, valor mensal, taxa, tolerância, ativo.
- **Faz:** `POST /admin/lojas/planos` ou `PATCH /admin/lojas/planos/<id>`. Retorno: "Plano salvo." Mudar o plano não muda contrato assinado.
- **Chega de:** A6.
- **Leva para:** A6.

**A7 · Moderação** — aba `#lojas/moderacao`.
- **Exibe:**
  - os filtros: Todos, Publicados, Bloqueados, Pausados, Rascunho;
  - a tabela: Espaço, Loja (link para A2, com "(fora da vitrine)" quando for o caso), Tipo, Cidade, Status;
  - a dica "Bloquear tira da vitrine e impede a dona de publicar de novo até você liberar".
- **Botões:** "Bloquear" → A2h; "Liberar" → A2i.
- **Chega de:** o menu do Admin.
- **Leva para:** A2h, A2i e A2.

**A8 · Avaliações** — aba `#lojas/avaliacoes`, com contador.
- **Exibe:** os filtros por status (pendente, aprovada, recusada) e a tabela Nota, Autor e comentário, Espaço (com a loja), Data, Status.
- **Botões:** "Aprovar" e "Recusar". Também servem para voltar atrás numa avaliação já moderada.
- **Retornos:** "Avaliação aprovada." / "Avaliação recusada."
- **Chega de:** o menu do Admin e V3a (o contador sobe).
- **Leva para:** a aprovada aparece em V3 e entra na média dos cards em V1 e V2.

---

## 2. Teia de conexões (entradas e saídas)

### 2.1 Entradas e saídas por tela

Gatilho = o que a pessoa (ou o sistema) faz para seguir o caminho.

| Tela | Chega por (origem → gatilho) | Sai para (destino ← gatilho) |
|---|---|---|
| **E1** Menu público | qualquer página pública | V1 ← "Marketplace" · D1/D2 ← "Criar loja" |
| **E2** Menu da conta | qualquer página com a conta logada | D8 ← "Minha loja" · D2/D3/D4/D5 ← "Criar loja" · V1 ← "Marketplace" |
| **E3** Home | `/` | D1/D2 ← "Criar loja de DOOH"/"Criar minha loja" |
| **E4** Entrar/Criar conta | D1 ← "Criar minha conta"/"Já tenho conta: entrar" · D14 ← sem sessão | D2 ← volta com `?voltar=/anunciante/criar-loja` · D14 ← volta à prévia · E2 (pelo Painel da conta, sem `voltar`) |
| **E5** Excluir conta | perfil da conta | V4 ← loja anonimizada (V2/V3 deixam de existir) |
| **E6** Contato | D5 ← "fale com a Mostraí" · D8a ← "Falar com a Mostraí sobre o pagamento" | — |
| **E7** Mapa externo | V3 ← link do mapa · V2 ← "Ver no mapa" (onde fica a loja) | — (fora do site) |
| **E8** Painel da conta | o Painel da conta (conta sem loja, chave ligada) | D2 ← "Criar loja de DOOH" |
| **V1** Vitrine | E1 · V2 ← "← Todos os espaços" · V3 ← migalha "Marketplace" · sitemap · A4 ← espaço aprovado · A2f ← pagamento libera a loja | V3 ← card · D1/D2 ← "Crie a sua loja" (V1a) |
| **V2** Página da loja | V3 ← migalha (nome da loja) · D13 ← "Ver página pública" (aba 05) · A2 ← link `/loja/<slug>` · sitemap | V3 ← card · V1 ← "← Todos os espaços" · V2f · E7 ← "Ver no mapa" · WhatsApp da loja ← "Falar no WhatsApp" (fora) · V4 (fora da vitrine) |
| **V2f** Pedido geral | V2 | M8 ← pedido enviado |
| **V3** Página do espaço | V1 ← card · V2 ← card · D9 ← "Ver página" · A8 ← avaliação aprovada · A4 ← espaço aprovado · A2h/A7 ← bloquear (tira) | V1 ← migalha · V2 ← migalha · E7 ← mapa · V3f ← "Tenho interesse"/"Quero este" · V3a ← "Avaliar este espaço" · V4 (fora da vitrine) |
| **V3f** Tenho interesse | V3 | M8 ← pedido enviado |
| **V3a** Avaliar | V3 | A8 ← avaliação pendente |
| **V4** 404 | V2/V3 fora da vitrine · E5 · qualquer rota com a chave desligada | menu do site |
| **D1** Criar loja sem sessão | E1 · E3 · V1a | E4 ← "Criar minha conta"/"entrar" (com `?voltar=`) |
| **D2** Formulário | E1/E2 ← "Criar loja" · E3 · E8 · V1a · D6 ← "Criar minha loja" · E4 ← volta do login/cadastro | D3 ← "Enviar candidatura" · M1 |
| **D3** Em análise | D2 · E2 · D7 ← "ver a candidatura" | D4/D5 (depois de A3) |
| **D4** Aprovada | E2/E3 (conta com o papel `loja`) | D8 ← "Abrir minha loja" |
| **D5** Não aprovada | M5 · E2 · D7 ← "ver a candidatura" | E6 ← "fale com a Mostraí" |
| **D6** Sem loja | acesso direto a `/anunciante/minha-loja` | D2 ← "Criar minha loja" |
| **D7** Candidatura (403) | acesso direto a `/anunciante/minha-loja` | D3/D5 ← "ver a candidatura" |
| **D8** Painel | E2 ← "Minha loja" · D4 ← "Abrir minha loja" · D14 ← "Voltar ao painel" · M4 (taxa) · M6 · M7 · M8 · M9 · M10 · A2f ← pagamento | D9 · D10 ← "Novo espaço" · D12 ← "Ver pedidos" · D13 |
| **D8a** Travada | M4 (contrato) · E2 | E6 ← "Falar com a Mostraí sobre o pagamento" · D8 ← A2f |
| **D9** Espaços | D8 · D13 ← "Gerenciar os espaços" (aba 03) · M6 | D10 ← "Editar" · D11 ← "Formatos" · V3 ← "Ver página" · M2 ← "Enviar para aprovação"/foto nova |
| **D10** Janela do espaço | D9 ← "Novo espaço"/"Editar" | D9 ← "Salvar espaço"/"Cancelar" · M2 ← mudança crítica |
| **D11** Janela de formatos | D9 ← "Formatos" | D9 ← "Fechar" · M2 ← formato criado/editado/removido |
| **D12** Pedidos | D8 ← "Ver pedidos" · M8 | e-mail/WhatsApp (fora) |
| **D13** Configuração (5 abas) | D8 · M7 | M3 ← nome/logo/banner/telefone/WhatsApp/e-mail/endereço da página · D9 ← "Gerenciar os espaços" · D14 ← "Pré-visualizar página" · V2 ← "Ver página pública" |
| **D14** Pré-visualização | D13 ← "Pré-visualizar página" · E4 ← volta do login | D8 ← "Voltar ao painel" · E4 ← sem sessão |
| **M1** | D2 | A3 |
| **M2** | D9 · D10 · D11 | A4 |
| **M3** | D13 | A5 |
| **M4** | A2a | D8 (taxa) · D8a (contrato) |
| **M5** | A3r | D5 |
| **M6** | A4 · A4m | D9 |
| **M7** | A5 · A5m | D13 |
| **M8** | V2f · V3f | D12 |
| **M9** | A2e (contrato → rotina de hora em hora; o contrato da aprovação, A2a, entra na mesma rotina) | D8 |
| **M10** | A2e (contrato → rotina de hora em hora; o contrato da aprovação, A2a, entra na mesma rotina) | D8 |
| **A1** Lojas | menu do Admin · A2 ← migalha/"Voltar" | A2 ← linha · A1m ← "+ Nova loja" · A3 ← selo "Candidatura" |
| **A1m** Nova loja | A1 | A2 ← "Criar loja" |
| **A2** Ficha | A1 · A1m · A3 · A4 · A7 (link da loja) | A2a · A2b · A2c · A2d · A2e · A2f · A2g · A2h · A2i · V2 ← `/loja/<slug>` |
| **A2a** Aprovar | A2 · A3 | M4 · A6 ← "crie um plano desta modalidade" |
| **A2b** Suspender/Encerrar | A2 | A2 · V4 (a loja sai da vitrine) · D8 (situação) |
| **A2c** Condições | A2 | A2 · D8 |
| **A2d** Editar cadastro | A2 | A2 · V2 |
| **A2e** Nova assinatura/Renovar | A2 | A2 · A6 ← sem plano ativo · M9 ← 5 dias antes do fim · M10 ← vencido ou em atraso (as duas pela rotina de hora em hora) |
| **A2f** Registrar pagamento | A2 | A2 · D8 · V1 |
| **A2g** Cancelar contrato | A2 | A2 · D8 · V4 |
| **A2h** Bloquear espaço | A2 · A7 | V3 (sai) · D9 (motivo) |
| **A2i** Liberar espaço | A2 · A7 | D9 |
| **A3** Candidaturas | menu do Admin · M1 · A1 | A2a ← "Aprovar…" · A3r ← "Recusar…" |
| **A3r** Recusar | A3 | M5 |
| **A4** Espaços pendentes | menu do Admin · M2 | M6 ← "Aprovar" · A4m ← "Pedir ajuste…" · V1/V3 ← aprovado · A2 ← loja |
| **A4m** Pedir ajuste | A4 | M6 |
| **A5** Perfis pendentes | menu do Admin · M3 | M7 ← "Aprovar"/"Recusar" · A5m · V2 ← aprovado · A2 ← loja |
| **A5m** Recusar perfil | A5 | M7 |
| **A6** Planos | menu do Admin · A2a · A2e | A6m |
| **A6m** Plano | A6 | A6 (e A2a/A2e passam a oferecê-lo) |
| **A7** Moderação | menu do Admin | A2h · A2i · A2 |
| **A8** Avaliações | menu do Admin · V3a | V3 ← aprovada |

### 2.2 Navegação vinda de `public/layout.js`

| Elemento | Menu | Condição para aparecer | Destino |
|---|---|---|---|
| `LINK_MARKETPLACE` ("Marketplace", `data-mkt`) | menu público (`navPublico`) e cabeçalho da conta logada nas páginas públicas | chave ligada (`marketplaceAtivo()` → `pintarMarketplace`) | V1 |
| `#navLoja` ("Minha loja", `data-mkt data-minha-loja`) | menu da conta (`navConta`) | chave ligada **e** conta com o papel `loja` (`temLoja === true`, em `pintarMarketplace`) | D8 |
| "Minha loja" (sem id, `data-mkt data-minha-loja`) | cabeçalho da conta logada nas páginas públicas | chave ligada **e** conta com o papel `loja` | D8 |
| `[data-mkt][data-criar-loja]` ("Criar loja") | menu da conta e cabeçalho logado | chave ligada **e** conta sem loja (`temLoja === false`) | D2/D3/D4/D5 |
| `index.html` `<span data-mkt>` ("Criar minha loja") | Home | chave ligada | D1/D2 |
| Admin → item "Lojas" | `index.page.js` (`mostrarApp` → `marketplaceNoMenu`) | `GET /admin/marketplace/estado` → `{ativo: true}` | A1…A8 |

### 2.3 Estrutura de nós e arestas (para o diagrama interativo)

Estrutura completa (62 nós, 116 arestas) para um diagrama interativo. Para cada tela,
ela permite acender os caminhos de **entrada** (arestas com `para = id`) e os de
**saída** (arestas com `de = id`).

```js
// Raias (colunas do diagrama). Na página "Telas do Marketplace" o `x` de cada
// raia é FIXO no código (não é calculado nem recebido): é o centro da coluna,
// em unidades do viewBox, de largura lógica W = 1320. O SVG é desenhado uma vez
// nessas coordenadas (`viewBox="0 0 1320 H"`) e o navegador o escala com
// `width: 100%`; no celular, o contêiner `overflow-x: auto` segura o desenho com
// `min-width: 1100px`. Cada nó é uma caixa de 184 × 46 centrada em
// (x da raia, 58 + linha × 78), com H = 58 + 10 × 78 + 20 = 858. Ali cada nó
// traz também a `linha` (0 a 9) na raia. A lista NOS abaixo não traz `linha`:
// para desenhá-la, use a ordem do nó dentro da raia.
const RAIAS = [
  { id: 'ent',  nome: 'Portas de entrada (Core)', cor: 'cinza',    x: 100  },
  { id: 'pub',  nome: 'Visitante',                cor: 'vermelho', x: 380  },
  { id: 'dona', nome: 'Conta e dona da loja',     cor: 'azul',     x: 660  },
  { id: 'mail', nome: 'E-mails (fila)',           cor: 'âmbar',    x: 940  },
  { id: 'adm',  nome: 'Admin → Lojas',            cor: 'verde',    x: 1220 },
];
// Nó: { id, raia, tipo: 'pagina'|'aba'|'secao'|'janela'|'formulario'|'estado'|'email'|'menu', nome, rota }
const NOS = [
  { id: 'E1', raia: 'ent', tipo: 'menu', nome: 'Menu público → Marketplace / Criar loja', rota: 'layout.js navPublico' },
  { id: 'E2', raia: 'ent', tipo: 'menu', nome: 'Menu da conta → Minha loja / Criar loja', rota: 'layout.js navConta' },
  { id: 'E3', raia: 'ent', tipo: 'pagina', nome: 'Home → Criar loja de DOOH', rota: '/' },
  { id: 'E4', raia: 'ent', tipo: 'pagina', nome: 'Entrar / Criar conta', rota: '/anunciante/login.html · cadastro.html' },
  { id: 'E5', raia: 'ent', tipo: 'secao', nome: 'Perfil → Excluir minha conta', rota: 'perfil.js' },
  { id: 'E6', raia: 'ent', tipo: 'pagina', nome: 'Contato da Mostraí', rota: '/contato.html' },
  { id: 'E7', raia: 'ent', tipo: 'pagina', nome: 'Mapa externo', rota: 'Google Maps' },
  { id: 'E8', raia: 'ent', tipo: 'secao', nome: 'Painel da conta → Criar loja de DOOH', rota: '/anunciante/painel.html' },
  { id: 'V1', raia: 'pub', tipo: 'pagina', nome: 'Vitrine', rota: '/marketplace' },
  { id: 'V2', raia: 'pub', tipo: 'pagina', nome: 'Página da loja', rota: '/loja/<slug>' },
  { id: 'V2f', raia: 'pub', tipo: 'formulario', nome: 'Pedido de orçamento (loja)', rota: '/loja/<slug> #formContato' },
  { id: 'V3', raia: 'pub', tipo: 'pagina', nome: 'Página do espaço', rota: '/loja/<slug>/<espaço>' },
  { id: 'V3f', raia: 'pub', tipo: 'formulario', nome: 'Tenho interesse', rota: '/loja/<slug>/<espaço> #formContato' },
  { id: 'V3a', raia: 'pub', tipo: 'formulario', nome: 'Avaliar este espaço', rota: '/loja/<slug>/<espaço> #formAvaliacao' },
  { id: 'V4', raia: 'pub', tipo: 'pagina', nome: '404 do site', rota: '—' },
  { id: 'D1', raia: 'dona', tipo: 'estado', nome: 'Criar loja · sem sessão', rota: '/anunciante/criar-loja' },
  { id: 'D2', raia: 'dona', tipo: 'formulario', nome: 'Criar loja · formulário', rota: '/anunciante/criar-loja' },
  { id: 'D3', raia: 'dona', tipo: 'estado', nome: 'Candidatura em análise', rota: '/anunciante/criar-loja' },
  { id: 'D4', raia: 'dona', tipo: 'estado', nome: 'Sua loja foi aprovada', rota: '/anunciante/criar-loja' },
  { id: 'D5', raia: 'dona', tipo: 'estado', nome: 'Candidatura não aprovada', rota: '/anunciante/criar-loja' },
  { id: 'D6', raia: 'dona', tipo: 'estado', nome: 'Minha loja · sem loja (404)', rota: '/anunciante/minha-loja' },
  { id: 'D7', raia: 'dona', tipo: 'estado', nome: 'Minha loja · candidatura (403)', rota: '/anunciante/minha-loja' },
  { id: 'D8', raia: 'dona', tipo: 'pagina', nome: 'Minha loja · painel', rota: '/anunciante/minha-loja' },
  { id: 'D8a', raia: 'dona', tipo: 'estado', nome: 'Minha loja · travada', rota: '/anunciante/minha-loja' },
  { id: 'D9', raia: 'dona', tipo: 'secao', nome: 'Espaços da loja', rota: '/anunciante/minha-loja' },
  { id: 'D10', raia: 'dona', tipo: 'janela', nome: 'Janela do espaço', rota: '#dlgEspaco' },
  { id: 'D11', raia: 'dona', tipo: 'janela', nome: 'Janela de formatos', rota: '#dlgFormatos' },
  { id: 'D12', raia: 'dona', tipo: 'secao', nome: 'Pedidos de orçamento', rota: '/anunciante/minha-loja #tituloContatos' },
  { id: 'D13', raia: 'dona', tipo: 'secao', nome: 'Configuração em 5 abas', rota: '/anunciante/minha-loja #secaoConfig' },
  { id: 'D14', raia: 'dona', tipo: 'pagina', nome: 'Pré-visualização', rota: '/anunciante/minha-loja/previa' },
  { id: 'M1', raia: 'mail', tipo: 'email', nome: 'Candidatura nova (Admin)', rota: 'loja_candidatura_interna' },
  { id: 'M2', raia: 'mail', tipo: 'email', nome: 'Espaço para aprovar (Admin)', rota: 'loja_espaco_pendente_interno' },
  { id: 'M3', raia: 'mail', tipo: 'email', nome: 'Perfil para revisar (Admin)', rota: 'loja_perfil_pendente_interno' },
  { id: 'M4', raia: 'mail', tipo: 'email', nome: 'Loja aprovada (dona)', rota: 'loja_aprovada' },
  { id: 'M5', raia: 'mail', tipo: 'email', nome: 'Candidatura recusada (dona)', rota: 'loja_recusada' },
  { id: 'M6', raia: 'mail', tipo: 'email', nome: 'Espaço aprovado / ajuste (dona)', rota: 'loja_espaco_revisado' },
  { id: 'M7', raia: 'mail', tipo: 'email', nome: 'Perfil aprovado / recusado (dona)', rota: 'loja_perfil_revisado' },
  { id: 'M8', raia: 'mail', tipo: 'email', nome: 'Pedido de orçamento (dona)', rota: 'loja_lead' },
  { id: 'M9', raia: 'mail', tipo: 'email', nome: 'Contrato termina em breve (dona)', rota: 'loja_contrato_vencendo' },
  { id: 'M10', raia: 'mail', tipo: 'email', nome: 'Loja saiu da vitrine (dona)', rota: 'loja_fora_vitrine' },
  { id: 'A1', raia: 'adm', tipo: 'aba', nome: 'Lojas', rota: '#lojas/lojas' },
  { id: 'A1m', raia: 'adm', tipo: 'janela', nome: 'Nova loja', rota: '#lojas/lojas' },
  { id: 'A2', raia: 'adm', tipo: 'pagina', nome: 'Ficha da loja', rota: '#lojas/lojas/<id>' },
  { id: 'A2a', raia: 'adm', tipo: 'janela', nome: 'Aprovar <loja>', rota: 'ficha / candidaturas' },
  { id: 'A2b', raia: 'adm', tipo: 'janela', nome: 'Suspender / Encerrar loja', rota: 'ficha' },
  { id: 'A2c', raia: 'adm', tipo: 'janela', nome: 'Condições comerciais', rota: 'ficha' },
  { id: 'A2d', raia: 'adm', tipo: 'janela', nome: 'Editar cadastro da loja', rota: 'ficha' },
  { id: 'A2e', raia: 'adm', tipo: 'janela', nome: 'Nova assinatura / Renovar', rota: 'ficha' },
  { id: 'A2f', raia: 'adm', tipo: 'janela', nome: 'Registrar pagamento', rota: 'ficha' },
  { id: 'A2g', raia: 'adm', tipo: 'janela', nome: 'Cancelar contrato', rota: 'ficha' },
  { id: 'A2h', raia: 'adm', tipo: 'janela', nome: 'Bloquear espaço', rota: 'ficha / moderação' },
  { id: 'A2i', raia: 'adm', tipo: 'janela', nome: 'Liberar espaço', rota: 'ficha / moderação' },
  { id: 'A3', raia: 'adm', tipo: 'aba', nome: 'Candidaturas', rota: '#lojas/candidaturas' },
  { id: 'A3r', raia: 'adm', tipo: 'janela', nome: 'Recusar candidatura', rota: '#lojas/candidaturas' },
  { id: 'A4', raia: 'adm', tipo: 'aba', nome: 'Espaços pendentes', rota: '#lojas/espacos' },
  { id: 'A4m', raia: 'adm', tipo: 'janela', nome: 'Pedir ajuste', rota: '#lojas/espacos' },
  { id: 'A5', raia: 'adm', tipo: 'aba', nome: 'Perfis pendentes', rota: '#lojas/perfis' },
  { id: 'A5m', raia: 'adm', tipo: 'janela', nome: 'Recusar alteração do perfil', rota: '#lojas/perfis' },
  { id: 'A6', raia: 'adm', tipo: 'aba', nome: 'Planos de loja', rota: '#lojas/planos' },
  { id: 'A6m', raia: 'adm', tipo: 'janela', nome: 'Novo / Editar plano', rota: '#lojas/planos' },
  { id: 'A7', raia: 'adm', tipo: 'aba', nome: 'Moderação', rota: '#lojas/moderacao' },
  { id: 'A8', raia: 'adm', tipo: 'aba', nome: 'Avaliações', rota: '#lojas/avaliacoes' },
];
// Aresta: [de, para, gatilho]
const ARESTAS = [
  ['E1', 'V1', 'Marketplace'], ['E1', 'D1', 'Criar loja (sem sessão)'], ['E1', 'D2', 'Criar loja (com sessão)'], ['E2', 'D8', 'Minha loja'], ['E2', 'D2', 'Criar loja'], ['E2', 'V1', 'Marketplace'],
  ['E3', 'D1', 'Criar minha loja (sem sessão)'], ['E3', 'D2', 'Criar minha loja (com sessão)'],
  ['E4', 'E2', 'volta pelo menu'], ['E4', 'D2', 'volta ao formulário (?voltar=)'], ['E4', 'D14', 'volta à prévia'],
  ['E8', 'D2', 'Criar loja de DOOH'], ['E5', 'V4', 'loja anonimizada'],
  ['V1', 'V3', 'card'], ['V1', 'D2', 'Crie a sua loja (vitrine vazia)'],
  ['V2', 'V3', 'card'], ['V2', 'V1', '← Todos os espaços'], ['V2', 'V2f', 'Peça um orçamento'], ['V2', 'V4', 'fora da vitrine'],
  ['V3', 'V1', 'migalha'], ['V3', 'V2', 'migalha (nome da loja)'], ['V3', 'E7', 'mapa'],
  ['V3', 'V3f', 'Tenho interesse / Quero este'], ['V3', 'V3a', 'Avaliar este espaço'], ['V3', 'V4', 'fora da vitrine'],
  ['V2f', 'M8', 'pedido enviado'], ['V3f', 'M8', 'pedido enviado'], ['V3a', 'A8', 'avaliação pendente'],
  ['D1', 'E4', 'Criar minha conta / entrar'], ['D2', 'D3', 'Enviar candidatura'], ['D2', 'M1', 'candidatura na fila'],
  ['D3', 'D4', 'aprovada'], ['D3', 'D5', 'recusada'], ['D4', 'D8', 'Abrir minha loja'], ['D5', 'E6', 'fale com a Mostraí'],
  ['D6', 'D2', 'Criar minha loja'], ['D7', 'D3', 'ver a candidatura'], ['D7', 'D5', 'ver a candidatura'],
  ['D8', 'D9', 'espaços'], ['D8', 'D10', 'Novo espaço'], ['D8', 'D12', 'Ver pedidos'], ['D8', 'D13', 'configuração'],
  ['D13', 'V2', 'Ver página pública'], ['V2', 'E7', 'Ver no mapa'], ['D8a', 'E6', 'Falar com a Mostraí sobre o pagamento'],
  ['D9', 'D10', 'Editar'], ['D9', 'D11', 'Formatos'], ['D9', 'V3', 'Ver página'], ['D9', 'M2', 'Enviar para aprovação / foto nova'],
  ['D10', 'D9', 'Salvar espaço'], ['D10', 'M2', 'mudança crítica'], ['D11', 'D9', 'Fechar'], ['D11', 'M2', 'formato mudou'],
  ['D13', 'M3', 'nome, logo, banner, contato ou endereço'], ['D13', 'D9', 'Gerenciar os espaços'], ['D13', 'D14', 'Pré-visualizar página'],
  ['D14', 'D8', 'Voltar ao painel'], ['D14', 'E4', 'sem sessão: entrar e voltar'],
  ['M1', 'A3', 'link da fila'], ['M2', 'A4', 'link da fila'], ['M3', 'A5', 'link da fila'],
  ['M4', 'D8', 'por taxa: abrir o painel'], ['M4', 'D8a', 'contrato: falta o pagamento'], ['M5', 'D5', 'motivo da recusa'],
  ['M6', 'D9', 'abrir o painel'], ['M7', 'D13', 'abrir o painel'], ['M8', 'D12', 'Ver o pedido no painel'],
  ['M9', 'D8', 'Ver a situação da loja'], ['M10', 'D8', 'Ver a situação da loja'],
  ['A1', 'A2', 'linha da tabela'], ['A1', 'A1m', '+ Nova loja'], ['A1', 'A3', 'selo Candidatura'], ['A1m', 'A2', 'Criar loja'],
  ['A2', 'A2a', 'Aprovar…'], ['A2', 'A2b', 'Suspender / Encerrar'], ['A2', 'A2c', 'Alterar condições…'],
  ['A2', 'A2d', 'Editar cadastro'], ['A2', 'A2e', 'Nova assinatura / Renovar'], ['A2', 'A2f', 'Registrar pagamento'],
  ['A2', 'A2g', 'Cancelar contrato'], ['A2', 'A2h', 'Bloquear'], ['A2', 'A2i', 'Liberar'], ['A2', 'V2', '/loja/<slug>'],
  ['A2a', 'M4', 'aprovada'], ['A2a', 'A6', 'crie um plano desta modalidade'],
  ['A2b', 'V4', 'loja sai da vitrine'], ['A2b', 'D8', 'situação suspensa/encerrada'], ['A2c', 'D8', 'condições novas'],
  ['A2d', 'V2', 'cadastro direto'], ['A2e', 'A6', 'sem plano ativo'], ['A2e', 'M9', 'rotina: 5 dias antes do fim'], ['A2e', 'M10', 'rotina: vencido ou em atraso'],
  ['A2f', 'D8', 'pagamento libera'], ['A2f', 'V1', 'loja entra na vitrine'], ['A2g', 'D8', 'sem contrato ativo'],
  ['A2h', 'V3', 'espaço sai da vitrine'], ['A2h', 'D9', 'motivo do bloqueio'], ['A2i', 'D9', 'pode reenviar'],
  ['A3', 'A2a', 'Aprovar…'], ['A3', 'A3r', 'Recusar…'], ['A3r', 'M5', 'recusada'],
  ['A4', 'M6', 'Aprovar'], ['A4', 'A4m', 'Pedir ajuste…'], ['A4', 'V3', 'aprovado entra'], ['A4', 'A2', 'loja'], ['A4m', 'M6', 'ajuste pedido'],
  ['A5', 'M7', 'Aprovar'], ['A5', 'A5m', 'Recusar…'], ['A5', 'V2', 'aprovado muda'], ['A5', 'A2', 'loja'], ['A5m', 'M7', 'recusada'],
  ['A6', 'A6m', 'Novo / Editar plano'], ['A7', 'A2h', 'Bloquear'], ['A7', 'A2i', 'Liberar'], ['A7', 'A2', 'loja'],
  ['A8', 'V3', 'aprovada aparece'],
];
```

O que o componente precisa fazer:

- **Destaque:** ao escolher uma tela, acender as arestas em que ela é a origem
  (`de`) ou o destino (`para`), com o gatilho escrito, e marcar as telas
  vizinhas. Escolher um vizinho troca o foco.
- **Rolagem no celular:** o SVG fica num contêiner `overflow-x: auto` com largura
  mínima de cerca de 1100 px, para que as cinco raias continuem lado a lado; a
  página não rola de lado. Embaixo do mapa, a lista de telas (como na seção 1)
  serve de leitura no celular.

A mesma teia em Mermaid, para quem prefere ver no GitHub:

```mermaid
flowchart LR
  subgraph ent["Portas de entrada"]
    E1["Menu público"]
    E2["Menu da conta"]
    E3["Home"]
    E4["Entrar / Criar conta"]
    E5["Excluir conta"]
    E6["Contato"]
    E7["Mapa externo"]
    E8["Painel da conta"]
  end
  subgraph pub["Visitante"]
    V1["/marketplace"]
    V2["/loja/slug"]
    V2f(["Pedido geral"])
    V3["/loja/slug/espaço"]
    V3f(["Tenho interesse"])
    V3a(["Avaliar"])
    V4["404"]
  end
  subgraph dona["Conta e dona da loja"]
    D1(["Criar loja: sem sessão"])
    D2(["Criar loja: formulário"])
    D3(["Em análise"])
    D4(["Aprovada"])
    D5(["Não aprovada"])
    D6(["Minha loja: sem loja"])
    D7(["Minha loja: candidatura"])
    D8["Minha loja: painel"]
    D8a(["Travada"])
    D9["Espaços"]
    D10(["Janela do espaço"])
    D11(["Janela de formatos"])
    D12["Pedidos"]
    D13["Configuração (5 abas)"]
    D14["Pré-visualização"]
  end
  subgraph mail["E-mails"]
    M1>"Candidatura nova"]
    M2>"Espaço para aprovar"]
    M3>"Perfil para revisar"]
    M4>"Aprovada"]
    M5>"Recusada"]
    M6>"Espaço revisado"]
    M7>"Perfil revisado"]
    M8>"Pedido de orçamento"]
    M9>"Contrato acabando"]
    M10>"Fora da vitrine"]
  end
  subgraph adm["Admin: Lojas"]
    A1["Lojas"]
    A1m(["Nova loja"])
    A2["Ficha"]
    A2a(["Aprovar"])
    A2b(["Suspender / Encerrar"])
    A2c(["Condições"])
    A2d(["Editar cadastro"])
    A2e(["Nova assinatura"])
    A2f(["Registrar pagamento"])
    A2g(["Cancelar contrato"])
    A2h(["Bloquear espaço"])
    A2i(["Liberar espaço"])
    A3["Candidaturas"]
    A3r(["Recusar"])
    A4["Espaços pendentes"]
    A4m(["Pedir ajuste"])
    A5["Perfis pendentes"]
    A5m(["Recusar perfil"])
    A6["Planos"]
    A6m(["Plano"])
    A7["Moderação"]
    A8["Avaliações"]
  end
  E1-->V1
  E1-->D1
  E1-->D2
  E2-->D8
  E2-->D2
  E2-->V1
  E3-->D1
  E3-->D2
  E4-->E2
  E4-->D2
  E4-->D14
  E8-->D2
  E5-->V4
  V1-->V3
  V1-->D2
  V2-->V3
  V2-->V1
  V2-->V2f
  V2-->V4
  V3-->V1
  V3-->V2
  V3-->E7
  V3-->V3f
  V3-->V3a
  V3-->V4
  V2f-->M8
  V3f-->M8
  V3a-->A8
  D1-->E4
  D2-->D3
  D2-->M1
  D3-->D4
  D3-->D5
  D4-->D8
  D5-->E6
  D6-->D2
  D7-->D3
  D7-->D5
  D8-->D9
  D8-->D10
  D8-->D12
  D8-->D13
  D13-->V2
  V2-->E7
  D8a-->E6
  D9-->D10
  D9-->D11
  D9-->V3
  D9-->M2
  D10-->D9
  D10-->M2
  D11-->D9
  D11-->M2
  D13-->M3
  D13-->D9
  D13-->D14
  D14-->D8
  D14-->E4
  M1-->A3
  M2-->A4
  M3-->A5
  M4-->D8
  M4-->D8a
  M5-->D5
  M6-->D9
  M7-->D13
  M8-->D12
  M9-->D8
  M10-->D8
  A1-->A2
  A1-->A1m
  A1-->A3
  A1m-->A2
  A2-->A2a
  A2-->A2b
  A2-->A2c
  A2-->A2d
  A2-->A2e
  A2-->A2f
  A2-->A2g
  A2-->A2h
  A2-->A2i
  A2-->V2
  A2a-->M4
  A2a-->A6
  A2b-->V4
  A2b-->D8
  A2c-->D8
  A2d-->V2
  A2e-->A6
  A2e-->M9
  A2e-->M10
  A2f-->D8
  A2f-->V1
  A2g-->D8
  A2h-->V3
  A2h-->D9
  A2i-->D9
  A3-->A2a
  A3-->A3r
  A3r-->M5
  A4-->M6
  A4-->A4m
  A4-->V3
  A4-->A2
  A4m-->M6
  A5-->M7
  A5-->A5m
  A5-->V2
  A5-->A2
  A5m-->M7
  A6-->A6m
  A7-->A2h
  A7-->A2i
  A7-->A2
  A8-->V3
```

---

## 3. Estado desligado (`MARKETPLACE_ATIVO` diferente de `1`)

Quem decide é `src/lojas/routes.js`. Sem `MARKETPLACE_ATIVO=1`, o router se
retira (`next('router')`) para todo caminho igual ou abaixo dos `PREFIXOS`, e
quem responde é o 404 do site: página para quem pediu página, JSON para a API.

### 3.1 O que responde 404

| Prefixo | O que cai | Telas deste documento |
|---|---|---|
| `/marketplace` (e `/marketplace/...`) | a página `/marketplace` e toda a API pública: `/marketplace/api/espacos`, `/marketplace/api/filtros`, `/marketplace/api/lojas/<slug>`, `/marketplace/api/lojas/<slug>/espacos/<espaço>`, `POST …/contato`, `POST …/avaliacoes` | V1, V2f, V3f, V3a (os envios) |
| `/loja` (e `/loja/...`) | `/loja/<slug>` e `/loja/<slug>/<espaço>` | V2, V3 |
| `/anunciante/minha-loja` (e `/anunciante/minha-loja/previa`) | o painel da dona e a pré-visualização | D6, D7, D8, D8a, D9–D14 |
| `/anunciante/criar-loja` | a página da candidatura | D1–D5 |
| `/conta/loja` (e `/conta/loja/...`) | a API da dona e da candidatura: `/conta/loja`, `/conta/loja/candidatura`, `/conta/loja/logo`, `/conta/loja/banner`, `/conta/loja/galeria`, `/conta/loja/previa`, `/conta/loja/espacos…`, `/conta/loja/formatos…`, `/conta/loja/contatos…` | as leituras e os envios de D2 e D8–D14 |
| `/admin/lojas` (e `/admin/lojas/...`) | toda a API do Admin: lista, ficha, planos, contas, espaços, pendentes, perfis, candidaturas, avaliações, filas, status, condições, logo, assinaturas, pagamentos, moderação | A1–A8 e as janelas (A1m, A2a–A2i, A3r, A4m, A5m, A6m) |

Também caem o `/sitemap.xml` com as lojas, que volta a servir o `public/sitemap.xml`
estático, sem `/marketplace` nem lojas, e os e-mails novos: sem as rotas, nada
novo entra na fila. A rotina de hora em hora (`iniciarRetencao`) continua
rodando, ligada ou não, e pode enfileirar M9 e M10 para contratos que já
existiam.

**Exceções (respondem mesmo desligado):**
- `GET /admin/marketplace/estado` → `{ativo: false}` (o Admin decide se mostra "Lojas");
- `GET /marketplace/api/estado` → `{ativo: false}`, com `Cache-Control: no-store` (os menus decidem o que mostrar).

### 3.2 O que some dos menus (`public/layout.js` e Admin)

| Item | Onde | Desligado |
|---|---|---|
| "Marketplace" (`LINK_MARKETPLACE`, `data-mkt`) | menu público e cabeçalho da conta logada nas páginas públicas | **oculto** (continua `hidden`: `pintarMarketplace` só age com `mktAtivo`) |
| "Criar loja" (`[data-mkt][data-criar-loja]`) | menu da conta e cabeçalho logado | **oculto** |
| "Criar minha loja" (`<span data-mkt>`) | Home (`public/index.html`) | **oculto** |
| Item "Lojas" do Admin | `public/admin/index.page.js` (módulo `lojas`, `oculto: true`) | **oculto** (`marketplaceNoMenu` devolve `false`) |
| "Minha loja" (`#navLoja` e o link do cabeçalho logado) | menu da conta e cabeçalho logado | **oculto** (desde o PR #173: `data-mkt data-minha-loja`; antes ficava visível pelo papel e levava ao 404) |

### 3.3 Pontas soltas do estado desligado (lidas no código, não corrigidas)

**A primeira está resolvida no PR #173.** As outras três ficam como
**pendência posterior**, de baixa prioridade ou só registro:

| # | Ponta solta | Neste PR | Depois |
|---|---|---|---|
| 1 | "Minha loja" leva ao 404 com a chave desligada | **sim — resolvida** (`public/layout.js`: os dois links ganharam `data-mkt data-minha-loja hidden` e `pintarMarketplace` só os mostra com a chave ligada e o papel `loja`) | — |
| 2 | Admin abre `#lojas/...` pelo endereço direto e mostra erro | não | pendência baixa: é o comportamento de todo módulo oculto do Admin |
| 3 | Cache de 5 minutos do estado da chave nos menus | não | pendência baixa: aceitar como está ou diminuir o tempo |
| 4 | Botões de e-mails já enviados caem no 404 | não | registro: não há o que fazer num e-mail já enviado |

- **"Minha loja" levava ao 404 — resolvido no PR #173.** Com a chave
  desligada, a conta que tem o papel `loja` via "Minha loja" no menu, e o link
  caía no 404 (D8 está atrás do prefixo `/anunciante/minha-loja`). A rota já
  era a certa; o que faltava era seguir a chave. Os dois links agora têm
  `data-mkt data-minha-loja hidden` e `pintarMarketplace` só os mostra com a
  chave ligada e a conta com loja. Conferido no navegador nas 8 combinações
  (menu da conta e cabeçalho público × chave ligada/desligada × com e sem
  loja). O teste "menu: Minha loja segue a chave" (`tests/marketplace-auditoria.test.js`)
  segura a regra.
- **Admin pelo endereço direto.** O item "Lojas" some do menu, mas `oculto` só
  tira o botão. O módulo continua alcançável por `#lojas/...`, como os outros
  módulos ocultos do Admin. Aberta assim, a tela chama `/admin/lojas/*`, recebe
  404 e mostra o erro de carregamento do módulo.
- **Cache de 5 minutos.** Os menus guardam o estado da chave por 5 minutos no
  `sessionStorage` (`mostrai.mkt`). Quem já tinha a aba aberta pode ver
  "Marketplace" e "Criar loja" por até 5 minutos depois de desligar, e o link
  cai no 404.
- **E-mails já enviados.** Os botões dos e-mails já enviados (M4 a M10 para a
  dona, M1 a M3 para o Admin) passam a cair no 404, ou no Admin com erro.
