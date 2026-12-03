# Current Handoff

## Updated
2026-12-03 (noite) — **PR #176 em produção** (squash `f9b6542`). Branch
`claude/beautiful-faraday-cjq1nt-marketplace-categorias`: **categorias
criadas pela loja** (migration 130, `lojas_categorias` com RLS sem política,
padrão da 031). Regras que não se desfazem sem contexto: chave composta
`(categoria_id, loja_id)` com `ON DELETE SET NULL (categoria_id)` (PG15+;
produção é 17) — excluir categoria nunca apaga ponto; limite 30 por loja;
nome sem `<>`, único por loja via `slug`; trocar categoria não é campo
crítico; categoria não passa pela curadoria. Rotas em
`/anunciante/api/minha-loja/categorias` (pedido do dono) e
`/conta/loja/categorias` (o painel). Aba 03 virou "Conteúdo & produtos".

2026-12-03 (fim de tarde) — **PR #175 em produção** (squash `b01d9d4`,
`deployedSHA` conferido). Branch `claude/beautiful-faraday-cjq1nt-marketplace-formatos`:
posicionamento multi-formato do Marketplace (regra do dono: catálogo aberto
a qualquer mídia, física ou digital — outdoor de lona, placa de rodovia,
frontlight, empena, totem, LED, tela, indoor; nunca "só LED") na Home,
`/marketplace`, criar loja, painel, rótulos dos tipos e Termos §7.1; os 6
tipos do banco NÃO mudaram (só o rótulo). Item 10 do README do Marketplace
virou regra definitiva. Backlog do CNPJ alfanumérico no San Checkout:
sancompany/san_checkout#76. O pedido do dono veio cortado na "Etapa 3 —
categorias criadas por loja": não desenhar categorias antes do texto inteiro.

2026-12-03 (tarde) — **PR #174 em produção** (squash `9db62f0`, migrations
128/129 aplicadas às 12:38, RLS nas 11 tabelas, Core intacta). Revisão do
Codex no #174 tratada em branch própria
(`claude/beautiful-faraday-cjq1nt-marketplace-revisao`): (1) troca de cartão
com o `cancelada` da antiga antes do `criada` da nova — `creditarCiclo`
desfaz a renovação cancelada quando o ciclo vem de OUTRA assinatura da Asaas,
e a conciliação reconfere as marcadas nos últimos 3 dias; (2) CNPJ
alfanumérico não vai ao cartão (o Checkout só usa dígitos) — 409 com o
motivo. Não desfazer sem contexto.

2026-12-03 — **Marketplace: consolidação final** (pedido do dono, "PROMPT
MESTRE"), mesma branch/PR #174, junto da Etapa 1. Migration 129 (aditiva, só
Marketplace, RLS nas 11 tabelas). Modelo comercial único: 3 planos mensais
(Start/Essencial/Pro) só no cartão pelo San Checkout, 3 dias grátis SEM
cartão a partir da aprovação (decisões do dono: "grátis sem cartão" e "admin
aprova antes"); sem assinatura paga a loja sai da vitrine sozinha.
`src/lojas/checkout.js`: `GET /plano/loja-<uuid>` e o webhook `assinatura`
desviados pelo prefixo em `src/financeiro/routes.js` e `webhook-inbox.js`
(única mudança na Core — UUID puro segue igual). Crédito idempotente por
`chargeId`, recusa (e-mail com link `&renovar=`), cancelamento, estorno,
conciliação horária (30 por volta, ordem aleatória). Painel aba 05 com a
assinatura; ponto com duração/horários/WhatsApp/4 fotos; card da loja na
página do ponto; métricas do Pro (`lojas_metricas_dia`, só contadores);
seção do Marketplace na Home; Admin só aprova plano mensal. Termos §7 e
Política reescritos (anteriores em `public/legal/*-2026-11.html` e
`politica-de-privacidade-2026-12.html`). Testes:
`tests/marketplace-consolidacao.test.js`.
Não desfazer sem contexto: o teste é um só por loja (`assinarDeNovo` usa
`semTeste`); depois de pago, plano não muda (cancelar + assinar de novo — o
Checkout congela o valor); suspensão pelo Admin NÃO cancela o cartão
(encerrar e cancelar contrato, sim). Local: a fila de curadoria do Admin
mostra 300; o banco local de teste acumula pendentes entre rodadas e faz 4
testes antigos falharem — no banco limpo passam.

2026-12-03 — **Marketplace: Etapa 1 de refinamento** (pedido do dono), branch
`claude/beautiful-faraday-cjq1nt-marketplace-melhorias` (PR #174). Migration
128 (aditiva, só tabelas do Marketplace): `planos_loja`/`assinaturas_loja`
com `limite_espacos` (NULL = ilimitado) e `nivel_destaque` (1–3); seed
idempotente Start R$ 29/3/1, Essencial R$ 69/10/2, Pro R$ 99/ilimitado/3
(mensais, 1 mês = "30 dias"); `lojas` com banner, galeria (jsonb ≤ 8),
categoria, WhatsApp, endereço+coordenadas, horários, redes, site, cor
secundária, SEO; RLS reafirmado nas 9 tabelas. Código: conta única → "Criar
loja" (`destinoDeVolta` em `public/config.js`, lista fechada de rotas sem
`.html`; CTAs na Home, menu público e painel da conta; `sugestao` da conta
no formulário; razão social obrigatória só com CNPJ), limite de espaços no
`criarEspaco`/`atualizarEspaco` com a loja travada, painel em 5 abas,
pré-visualização (`/anunciante/minha-loja/previa`), página da loja
institucional com WhatsApp e selo, vitrine ordenada por destaque. Testes em
`tests/marketplace-etapa1.test.js`. Rodar os testes do Marketplace com
`NODE_ENV=test` (senão o LISTEN do SSE segura o processo).
Não desfazer sem contexto (provisório, a confirmar com o dono): loja por taxa
com limite 3 e destaque 0 (`LIMITE_SEM_PLANO`; `config.limiteSemPlano` só é
mexido em teste); galeria sem revisão prévia; banner, WhatsApp e slug
curados. A Política de Privacidade não foi mexida (não pedido) — o inventário
foi atualizado; pendência em docs/marketplace/README.md, item 9.

2026-12-02 — **PUBLICADO: Marketplace, pacote da auditoria** (PR #173, squash
`99be27a`, com autorização do dono). Backup antes do deploy:
`/backups/mostrai-20261202-193340.sql.gz` (184 KB, conferido pelo script).
Migration 127 aplicada pelo arranque do contêiner (7 colunas em `lojas`, CHECK
do documento com o CNPJ alfanumérico, 2 CHECKs novos). Conferido depois do
deploy: `/health` → `ok:true`, `/marketplace/api/estado` → `ativo:true`,
`/planos` e `/pontos` byte a byte iguais aos de antes (Core intacta),
`/sitemap.xml` com `/marketplace`, `/admin` atrás do Cloudflare Access. Em
produção: 0 lojas e 0 planos de loja. O mesmo PR incluiu "Minha loja" seguindo
a chave (`public/layout.js`, `data-mkt data-minha-loja`), `docs/marketplace/telas.md`
(60 telas, 106 ligações) e a seção Marketplace de `docs/teia.md`.
Detalhes do pacote (como era antes do merge):
- E-mails pela fila (`src/lojas/emails.js`, modelos registrados em
  `src/email/outbox.js`): candidatura/espaço/perfil → Admin; aprovada/
  recusada, espaço revisado, perfil revisado, lead, contrato a 5 dias, fora
  da vitrine → e-mail da conta. Fila guarda só ids; texto relido no envio;
  revisão mais nova ou loja anonimizada = descartado.
- Imagens: `prepararImagemWeb` (src/lib/ffmpeg.js) regrava sem metadados,
  aplica a orientação EXIF à mão (`-noautorotate`; 5.1 e 6.1 iguais), foto
  ≤1600 JPEG, logo ≤512 PNG/JPEG; arquivo antigo sai do bucket
  (`removerImagemDaLoja`, só `lojas/loja-<id>-…`). **O upload agora depende
  do FFmpeg** — a imagem de produção tem; o CI passou a instalar.
- LGPD: `anonimizarLojaDaConta` na exclusão da conta (na hora) + rede de
  segurança de hora em hora; razão social/documento 5 anos (`fiscal_ate`)
  só se houve contrato; `expurgarFiscalVencido`.
- Curadoria do perfil: nome/telefone/e-mail/logo da loja `ativa`/`suspensa`
  editados pela dona vão para `alteracao_pendente`; Admin → Lojas → Perfis
  pendentes. O Admin edita direto.
- CPF/CNPJ com dígito (src/br/documento.js; CHECK aceita CNPJ alfanumérico);
  limitador do contato por destino (`limitePorBaldes`); CSS dos filtros vs
  botão do WhatsApp; `/sitemap.xml` com as lojas (handler antes do static).
Não desfazer sem contexto: a loja anonimizada não volta com a recuperação
da conta em 60 dias (decisão do dono). Termos §7 não foram mexidos (não
pedido) — pendência em docs/marketplace/README.md, item 8.

2026-11-30 — **Marketplace LIGADO em produção** (autorização do dono): PR
#170 incorporado (`b201830`), migration 126 aplicada (20:26 UTC, 0 lojas),
`MARKETPLACE_ATIVO=1` no serviço `mostrai` do Northflank (30 chaves; só essa
mudou; `TRIMUNDI_ATIVA=0` mantida). Conferido só com leitura:
`/marketplace/api/estado` → `{ativo:true}`, páginas e API públicas, 401 da
dona sem sessão, `/admin/*` atrás do Cloudflare Access. Para desligar:
remover a variável (ou pôr `0`) no Northflank — o router se retira e o
site volta ao estado anterior; nada se apaga. Achado ao ligar: o HTML do
Marketplace saía sem `no-transform` (decisão D6) e a borda injetava o beacon
da Cloudflare — corrigido no PR seguinte. Planos de loja: nenhum criado; o
Admin cria antes da primeira aprovação no contrato.

2026-11-30 — **Marketplace: o funil completo** (pedido do dono), branch
`claude/beautiful-faraday-cjq1nt-marketplace-funil` (sobre a `main` com os
PRs #168 e #169 incorporados, `818f77b`). Migration 126 (só colunas e regras
de `lojas`/`lojas_espacos`). Funil: candidatura com modalidade (taxa, Mensal,
Anual+) → aprovação no Admin (taxa: ativa na hora com o percentual; contrato:
`aguardando_pagamento` até o primeiro pagamento) → configuração → cada
espaço pela curadoria (fila "Espaços pendentes", aprovar ou pedir ajuste com
motivo) → vitrine. Mais: filtros/ordem/busca, `og:*` + compartilhar,
anti-spam (campo isca `site`, pedido repetido), avisos no painel, Termos §7 e
Política (versões anteriores em `public/legal/`). Merge, migration em
produção e `MARKETPLACE_ATIVO=1` autorizados pelo dono nesta tarefa — o
estado real fica no relatório da sessão e no PR.
Não desfazer sem contexto:
- ativar loja em rascunho é a APROVAÇÃO (`aprovarLoja`) e sair de
  `aguardando_pagamento` é o PAGAMENTO (`registrarPagamento`): o botão de
  status não faz nenhum dos dois (409 com a mensagem);
- loja por taxa fica na vitrine SEM contrato (`visivelSql`); sem venda pela
  plataforma até a V2, ela não paga nada — decisão consciente, está nos Termos;
- `isencao_tarifa_gateway` é travada em falso por CHECK (decisão do dono:
  a tarifa do meio de pagamento é sempre da loja);
- `publicado` exige `aprovado_em` (CHECK): mudança crítica (nome, tipo,
  endereço, bairro, cidade/UF, coordenadas, preço, foto, formatos) derruba a
  aprovação — `CAMPOS_CRITICOS` e `invalidarAprovacao`; bloqueio também derruba;
- o gate da configuração é middleware de rota (`exigirConfiguravel`), não do
  repositório: o Admin e os testes configuram pelo repositório;
- coordenadas com 6 casas (`decimal(..., {casas: 6})`): antes arredondava a 2
  e deslocava o mapa em ~1 km;
- os testes HTTP do funil usam `trust proxy` para não dividir o balde do
  limitador (no banco, IP+rota) de 127.0.0.1 com os outros arquivos.

2026-11-30 — **Marketplace: refinamentos do Modo Vitrine**, branch
`claude/beautiful-faraday-cjq1nt-marketplace-refinos` (sobre a `main` com o
PR #167 incorporado em `d47b8da`), PR em rascunho, sem merge nem deploy.
`MARKETPLACE_ATIVO` segue AUSENTE em produção. Migration 125 (só colunas e
tabelas do Marketplace). Candidatura pela Home → fila do Admin → aprovação
(endereço + plano; ativa + papel `loja` + contrato numa transação),
formatos/pacotes, benefícios, 4 status de disponibilidade, avaliações
moderadas (5,0 · Novo), card enxuto e `/loja/<slug>/<espaco>`.
Não desfazer sem contexto:
- candidatura NÃO dá o papel `loja` — o painel exige o papel (403 até aprovar);
- disponibilidade é coluna à parte de `status`: "indisponível" continua na
  vitrine com selo; pausado/arquivado é que tira;
- só avaliação APROVADA aparece e conta; a média é cache recalculado na
  moderação (CHECK `lojas_espacos_nota_coerente`);
- os contadores do Admin vêm de `/admin/lojas/filas` (o `/admin/resumo` da
  Core não foi mexido);
- `formPerfil`/`msgPerfil` do painel da loja viraram `formLojaPerfil`/
  `msgLojaPerfil`: colidiam com o diálogo de perfil da conta (perfil.js).
Também: PR #168 (teste 30c da distribuição usava o relógio do banco; a CI da
`main` está vermelha por isso desde 27/11, sem relação com o Marketplace).

2026-11-26 — **Marketplace: telas e governança do Modo Vitrine**, branch
`claude/beautiful-faraday-cjq1nt-marketplace-telas` (sobre a `main` com o
PR #166 já incorporado), PR em rascunho, sem merge nem deploy.
`MARKETPLACE_ATIVO` segue AUSENTE em produção (desligado). Migration 124 (só
colunas novas em `lojas_espacos`/`lojas_contatos`). Entregue: trava de
moderação do Admin (`POST /admin/lojas/:id/espacos/:espaco/moderacao`,
substitui a antiga `/status`), retenção de 12 meses dos contatos (expurgo de
hora em hora em `src/server.js`), upload de logo/foto, Admin → Lojas
(`public/admin/lojas.js`), painel da dona (`/anunciante/minha-loja`),
`/marketplace` e `/loja/<slug>` (`public/vitrine/`, `src/lojas/paginas/`).
Não desfazer sem contexto:
- espaço bloqueado não volta a `publicado` nem por SQL (CHECK da 124);
  liberar NÃO republica — quem publica é a dona;
- logo/foto só por upload (URL livre no JSON foi tirada de propósito: a
  CSP só mostra imagem do Storage da Mostraí);
- cor da loja via CSSOM (`VITRINE.aplicarCor`), nunca `style=` (CSP).
- Para rodar a suíte local: `NODE_ENV=test` (com o `.env` de
  desenvolvimento o `node --test` não encerra — igual na `main`).

2026-11-26 — **Marketplace de Lojas — Etapa 3** (decisão do dono), branch
`claude/beautiful-faraday-cjq1nt-marketplace-lojas`, PR #166 — incorporado à
`main` (squash `3de1893`) com autorização do dono, deploy feito com
`MARKETPLACE_ATIVO` desligado. Migration 123 (só tabelas novas: `planos_loja`, `lojas`,
`assinaturas_loja`, `assinaturas_loja_pagamentos`, `lojas_espacos`,
`lojas_contatos`, `lojas_eventos`), módulo `src/lojas/`, rotas desligadas sem
`MARKETPLACE_ATIVO=1`. Porta de entrada: `docs/marketplace/README.md`.
Não desfazer sem contexto:
- plano/assinatura de loja NUNCA em `planos`/`assinaturas` (o gerador e o
  webhook tratariam a loja como anunciante — auditoria R3);
- espaço da vitrine NUNCA em `pontos` (a Etapa 2, filtro `loja_id IS NULL`,
  não foi feita e é pré-requisito do modo Completo);
- venda ao comprador / split vetados pelo San Checkout V1.

2026-11-26 — **TICK bloqueada por ordem do dono, até segundas ordens**:
`TRIMUNDI_ATIVA=0` no serviço `mostrai` do Northflank (só essa variável
mudou); edição 2 pausada pelo mesmo caminho do Admin, com auditoria (a 1 já
estava encerrada). `/ticket/*` e `/tic/*` respondem 503; a Mostraí segue no
ar. Religar: `TRIMUNDI_ATIVA=1` e republicar a edição pelo Admin. A
`SentinelaTick` avisa por e-mail que a TICK está fora (mantida porque também
vigia o `/health` da Mostraí).

2026-11-16 — **PUBLICADO**: PRs #150–#156 incorporados à `main` (squash, na
ordem) com autorização do dono; migrations TICK 013–019 aplicadas em
produção pelo arranque do contêiner, uma por deploy; backup antes
(`/backups/mostrai-20261116-104027.sql.gz`, restauração ensaiada). Nenhuma
campanha criada/ativada — C7 continua bloqueando (vitrine e desconto exigem
`regras_revisadas_em`). Relatório: `docs/trimundi/relatorio-campanhas-2026-11-16.md`.
Não desfazer sem contexto: a correção do Codex de Recompensas (totais à
parte, `itens_cortados`) e as do #154 (CSV sem limite, `atualizar` com a
linha travada e campo igual não conta como mudança).

2026-11-16 — **TICK: campanhas — PR 4 (venda, desconto no checkout e
relâmpago)**, branch `claude/beautiful-faraday-cjq1nt-campanhas-venda` (sobre
a da conta, PR #155). Migration 018 (colunas opcionais `campanha_id` e
`preco_original_centavos` em `pedido_itens`; `campanha_id` em `reservas`).
Não desfazer sem contexto:
- o preço com desconto nasce em `pedidos.montar` (via
  `campanhas.repartirComDesconto`); na criação, sob a trava da edição — é
  ela que impede passar da quantidade promocional;
- `ligarDescontoNoCheckout` e os ganchos `definirUso*` do PR 2 saíram: a
  promoção de preço ativa normalmente;
- pagamento atrasado com desconto passa por `campanhas.descontoAindaCabe`
  (P5) dentro de `pagamentos.aindaCabe`;
- a vitrine (`campanhas.paraVitrine`) só mostra campanha com C7; P7 nas
  decisões.
- P1–P7 APROVADAS pelo dono (16/11). Migration 019: `campanha_disputas`
  (P2) e `pedidos_sem_vaga` (P5, motivo gravado em `pagamentos.confirmar`
  via `faltaDeVaga`); fila em `src/trimundi/sem-vaga.js`, Admin →
  Participantes → "Pagos sem vaga". Merge, migrations em produção, deploy e
  campanha pública continuam NÃO autorizados.

2026-11-16 — **TICK: campanhas — PR 3 (portaria e Minha Conta)**, branch
`claude/beautiful-faraday-cjq1nt-campanhas-conta` (sobre a do Admin, PR #154).
Sem migration. Não desfazer sem contexto:
- a portaria entrega prêmio pela rota única `/ticket/api/checkin/premio`,
  que confere se o prêmio é do ingresso lido ou, na indicação, do ingresso
  principal; as rotas antigas (`/recompensa`, `/beneficio`) seguem;
- `campanhas.daConta` só lê dados da própria conta.

2026-11-16 — **TICK: campanhas — PR 2 (Admin → Campanhas)**, branch
`claude/beautiful-faraday-cjq1nt-campanhas-admin` (sobre a do motor, PR #153).
Migration 017 (modalidade `desconto`). Não desfazer sem contexto:
- `campanhas.ligarDescontoNoCheckout()` fica desligado até o PR 4. Até lá a
  promoção de preço cadastra mas não ativa, e a tela não mostra "Ativar";
- toda campanha criada pelo Admin novo exige regulamento revisado (C7);
- as rotas antigas `/edicoes/:id/campanhas` (indicação "a cada N") seguem
  para compatibilidade;
- pendências P1–P6 estão em `decisoes-comerciais-2026-11-14.md`.

2026-11-16 — **TICK: campanhas — PR 1 (banco e motor)**, branch
`claude/beautiful-faraday-cjq1nt-campanhas-motor` (empilhada sobre a do
Admin, PR #152). Migrations 015 (tabelas novas) e 016 (cópia das campanhas
de indicação antigas com os mesmos ids; tabelas antigas intactas, sem uso).
Não desfazer sem contexto:
- a posição e o prêmio de ordem de compra nascem em
  `campanhas.aoConfirmar`, chamado por `pagamentos.confirmar` sob a trava da
  edição; `pago_em` usa `clock_timestamp()` (R2);
- o livro de conversões é `campanha_indicacoes` (não `indicacoes`); ele nasce
  na confirmação e `indicacao.revisarPedido` só revisa;
- as funções antigas de campanha de indicação (`indicacao.criarCampanha`
  etc.) são um adaptador sobre o modelo novo (nível `repete`);
- prêmio entregue é final por gatilho; posições e eventos são imutáveis;
- os testes de concorrência sobem `TRIMUNDI_POOL_MAX` para 8.

2026-11-15 — **TICK: Admin reorganizado (§9)**, branch
`claude/beautiful-faraday-cjq1nt-admin` (empilhada sobre a de lotes, PR #151).
Sem migration. Não desfazer sem contexto: os ids das abas antigas ficaram
(`promocoes` = Combos, `operadores` = Portaria, `desempenho` = Lotes,
`indicacao` = Indicações) para não quebrar link; `campanhas` usa a mesma
`renderIndicacao` com modo 'campanhas'. Promoters/Comissões/Relatórios/
Configurações só entram quando construídos.

2026-11-15 — **TICK: desempenho de vendas por lote (§7)**, branch
`claude/beautiful-faraday-cjq1nt-lotes` (empilhada sobre a da portaria,
PR #150). Migration 014 (`edicoes.monitor_lotes`, nula = padrão). Não
desfazer sem contexto: o painel calcula tudo do estoque real
(`disponibilidade.carregarLotes`), nada é guardado; largura das barras via
CSSOM porque a CSP do Admin bloqueia `style=""`. Teste novo
`js-publico-sintaxe` compila todo JS de public/.

2026-11-15 — **TICK: portaria completa (§6)**, branch
`claude/beautiful-faraday-cjq1nt-portaria`. Decisões comerciais aprovadas pelo
dono em 14/11/2026: `docs/trimundi/decisoes-comerciais-2026-11-14.md` — é a
fonte das fases seguintes (lotes §7, Admin §9, campanhas, promotores); nada
fora dela entra sem o dono. Migration 013 (`categorias.pulseira`). Não desfazer
sem contexto: a consulta da portaria grava tentativa recusada (já utilizado,
cancelado, bloqueado) com dedupe de 10 s por operador; a recompensa de
indicação só aparece/entrega no ingresso principal da conta
(`checkin.principalDaConta`, mesmo critério de `clientes.painel`). Os 7
operadores de produção ficam só com portaria (decisão B).

2026-11-11 — **TICK: operador na conta TICK**, branch
`claude/beautiful-faraday-cjq1nt-operador-conta` (sobre a de autoindicação,
PR #148). Migration 012 (`operadores.cliente_id`). Não desfazer sem
contexto: `operadores.daSessao` aceita a conta logada ligada a um operador
ativo; `vincular` exige o mesmo e-mail do convite e nunca transfere vínculo;
`reativar` de operador ligado volta para 'ativo' (não pede código).

2026-11-11 — **TICK: autoindicação do operador**, branch
`claude/beautiful-faraday-cjq1nt-autoindicacao`. Operador e conta de cliente
são tabelas separadas (o mesmo e-mail pode existir nas duas); o e-mail é o
que liga as duas contas da mesma pessoa — `indicadorValido` recusa o link de
operador para a conta de cliente com o e-mail dele. Não desfazer sem contexto.
2026-11-11 — **TICK: identificação da operadora pelo MEI**, branch
`claude/beautiful-faraday-cjq1nt-mei`, PR em rascunho. Termos e Política
v1.3 (só a linha de identificação e o número da versão mudaram; v1.2 fica em
`docs/trimundi/legal/`). Não desfazer sem contexto: os dados do MEI moram
só em `legal.js` (`OPERADORA`); o rodapé usa `{{operadora}}`, preenchido
por `paginas.enviar`; endereço, telefone e inscrições não existem no código
porque não foram informados.

2026-11-11 — **TICK: olho na senha do operador e "Indique e acompanhe" na
portaria**, branch `claude/beautiful-faraday-cjq1nt-olho-operador`. O
componente da área de indicação mora em `public/ticket/comum.js`
(`indiqueEAcompanhe`), usado pela conta e pela portaria; a lista de
indicados só vem para o operador (`desempenho.indicacaoDoOperador`).

2026-11-11 — **TICK: seleção de ingressos, titular e número por ingresso**,
branch `claude/beautiful-faraday-cjq1nt-ingressos`, PR em rascunho, nada em
produção. Sem migration.
- Não desfazer sem contexto: o número do ingresso (`lib/numeracao.js`) é
  calculado da ordem do item e da posição da vaga — não guardar posição de
  lista; a compra pela conta sem `participantes` põe tudo no titular (a lista
  explícita ainda é aceita); "últimos N" usa o disponível do LOTE ATUAL, não a
  soma da cadeia; o benefício do titular (recompensa de indicação) só no
  ingresso principal.

2026-11-10 (noite) — **TICK: telas públicas e documentos legais v1.2**, branch
`claude/beautiful-faraday-cjq1nt-conta-legal` (sobre a de indicação, PR #142),
PR em rascunho, nada em produção. Migration 011 (`aceites_conta`,
`indicacao_visitas`); a 010 é do check-in offline (PR #143) — a ordem de
merge é #142, #143, esta.
- Não desfazer sem contexto: os textos de `docs/trimundi/legal/*.txt` são os
  oficiais do dono e as páginas são conferidas palavra por palavra por
  teste — não "corrigir" nada neles (nem os três pontos sem espaço); mudar
  o texto pede `legal.VERSAO` nova e aceite de novo. `aceites_conta` não
  muda nem se apaga. O aceite exige `versao_termos` igual à vigente.
- Teste de navegador: dar a cada contexto um `x-forwarded-for` próprio
  (`apoio.novoIp()`), senão o limitador de login (por IP, guardado no
  banco) barra rodadas seguidas.

2026-11-09 (noite) — **Trimundi, escopo simplificado pelo dono, em 6
commits LOCAIS (sem push, sem PR atualizado, nada em produção)** na branch
`claude/beautiful-faraday-cjq1nt`: esquema `trimundi` no banco da Mostraí
(ADR-049), lote sem sobra, identidade Trimundi (logo), conta do cliente,
benefício por lote, indicação, login próprio do operador. Suíte inteira
verde. Estado: `docs/trimundi/STATUS-IMPLEMENTACAO.md`, "Escopo
simplificado". O dono pediu para revisar antes de push/merge/deploy.
- Não desfazer sem contexto: conexão da Trimundi falha fechado fora do
  esquema; testes da Trimundi usam IP 100.64/10 (a 198.18/15 é dos testes de
  limite da Mostraí); a compra exige conta confirmada.
- Rodar a bateria com o ambiente do CI exportado (DATABASE_URL do usuário
  `mostrai`, NODE_ENV=test); sem NODE_ENV=test o LISTEN do SSE prende o
  processo de teste.

2026-11-09 (tarde) — **Trimundi, Etapas 1 a 6 construídas e testadas;
Etapa 7 (homologação do dono) aberta.** Mesma branch
`claude/beautiful-faraday-cjq1nt`, PR #137 em rascunho, nada em produção.
- Estado de cada parte, riscos e como rodar: `docs/trimundi/STATUS-IMPLEMENTACAO.md`.
- Decisões que só o dono toma: `docs/trimundi/pendencias.md`, "Decisões do
  dono desta execução" (pedido de teste em produção, taxas no reembolso
  total, prazos de D2, sobra de lote, avisos resolvidos à mão).
- Não desfazer sem contexto: reserva = `expiraEm` = 30 min; combo consome o
  estoque do tipo; recusa de cartão não encerra o pedido; login da Mostraí
  com a Trimundi fora do ar responde o 401 de sempre; `jsqr` é dependência
  de produção (servido em `/ticket/jsqr.js`).
- Testes: `tests/trimundi-*.test.js`, banco de teste próprio criado pelo
  teste. Rodar a bateria com o `.env` exportado (o pool da Mostraí não lê o
  `.env` sozinho).

2026-11-09 — **Produção conferida estável + Trimundi, Etapa 0 (só
documentos).** Branch `claude/beautiful-faraday-cjq1nt`, nascida da `main`
(= produção = `f344882`); ela **não** contém a `busy-noether`.
- **Produção, só leitura.** Nada foi alterado.
  - Instâncias: 2 de pé desde 13/10, sem reinício e sem `uncaughtException`;
    memória estável em ~13,6 %.
  - Banco: 3 quedas pontuais de conexão nos processadores de fundo (25, 26
    e 29/10), recuperadas sozinhas.
  - Filas: webhooks, e-mail e pendências vazias.
  - Jobs verdes: conciliação diária, backup de 08/11 (116 KB), apuração de
    01/11.
  - Certificado da Cloudflare válido até 28/01/2027.
  - Nenhuma assinatura paga ativa.
  - Telas: a do ponto 10 ficou desligada no horário de sexta e sábado
    (problema físico); a do Móvel está parada desde 20/10 (esperado).
- **`claude/busy-noether-hheir2`** segue com 34 commits fora da `main`
  (ADR-047; migration 123, não aplicada em produção) e sem PR. Não misturar
  com a Trimundi.
- **Trimundi** (ticketeira, projeto próprio, hospedada aqui com banco
  próprio, ADR-048). A Etapa 0 escreveu:
  - `docs/trimundi/`: spec, CONSTRAINTS, funcional, modelo de dados, api,
    inventário, pendências, próximas versões e README;
  - a exceção e o limite no `CONSTRAINTS.md` da raiz;
  - o `RUNBOOK.md` §11;
  - os ponteiros no `CLAUDE.md` e no `AGENTS.md`.
  
  Nenhum código ainda.
- **Próximo:** Etapa 1 (banco próprio, migrations, RLS, módulo desligado
  sem configuração), depois de o dono confirmar D1 (métrica) e D2
  (retenção) em `docs/trimundi/pendencias.md`. Etapas: spec §11.
- **Não fazer:** merge na `main` sem autorização (publica em produção),
  migration em produção, deploy.

2026-10-13 — **Review-Master, Ciclo 1, lote 1: 1 CRÍTICO + 10 ALTOS + 1
MÉDIO corrigidos** (migration 122, aditiva; branch
`claude/busy-noether-hheir2`, 15 commits sobre `48d6030`; PR do lote 1 a
partir desta branch). Cada AUD foi confirmado por verificação adversarial
(refutador + reprodução em banco isolado) antes da correção, e cada
correção traz teste que falha em `48d6030`. A matriz AUD-nnn e as provas
vivem no artifact "Checkpoint Review-Master" (memória global do agente),
não no repositório. O que mudou e não se desfaz sem contexto:
- Pool e transações (AUD-001/019): leitura DENTRO de transação usa o
  cliente da transação (`creditos/routes.js`,
  `financeiro/plano-administrativo.js#historicoDaConta(contaId, db)`,
  `candidaturas/repository.js#buscarPorId(id, cliente)`, `conta/modos.js`);
  `db/pool.js` com `connectionTimeoutMillis` 5 s, ouvinte de `error` no
  pool e em cada cliente emprestado, sem keepAlive; `uncaughtException`
  loga e sai 1 só como última rede (`server.js`).
- Limitador (AUD-002/003/004): `src/lib/limite-tentativas.js` chaveia pela
  rota declarada; dois baldes independentes (IP/64 + rota; conta + rota —
  10 erros por 15 min cada, IP avaliado antes); `descontarAcerto` desconta
  só a própria tentativa; redefinir a senha libera a conta (`liberarConta`);
  cookie de aparelho conhecido `mostrai.aparelho` (HMAC, sem estado no
  banco, 90 dias, `Path` = rota do login); `CF-Connecting-IP` só quando
  `req.ip` está nas faixas publicadas da Cloudflare. Limites assumidos em
  `CONSTRAINTS.md`; destravar conta em RUNBOOK §6.
- Financeiro (AUD-005/006/007/009): reservas de dedupe gravadas DENTRO da
  transação de `aplicarCicloPago` (webhook, conciliação, admin);
  `assinaturas.documento_pagador` (122) com pendências
  `documento_pagador_divergente` e `documento_pagador_mudou`; 404 do
  Checkout com ciclo pago vira pendência, nunca "cancelado"; desistência e
  exclusão registram o pedido mesmo no 404; troca de plano no cartão → 409
  `codigo: 'troca_de_plano_pela_equipe'` e `/assinar` não manda mais pra
  troca (PG6); estorno total confirmado nos 7 dias reverte o crédito de
  indicação até o saldo do ponto, nunca negativo, resto vira pendência
  (paliativo, PG7; `estornos.js#reverterCreditoDeIndicacao`, ledger
  `estorno_indicacao` + CHECK da 122).
- Upload (AUD-017/018): todo ffmpeg/ffprobe sob `prlimit --as/--cpu` +
  `MALLOC_ARENA_MAX=1` (avisa uma vez se faltar prlimit); teto de custo
  (quadros × pixels; 10 bits; 32 MP); um processo por vez, fila de 5 min →
  503; imagem decodificada uma vez num BMP saneado; timeouts por tipo; a
  linha "processando" nasce ANTES da fila. multer 2.4.0 + passo semanal que
  falha com dependência de produção deprecated
  (`scripts/dependencias-deprecadas.js`). PG8: teto de envios por conta.
- Fora, de propósito: AUD-014 (ocupação 80 % cega ao sorteio) espera a
  decisão 13 do dono — corrigir cria laço com o gerador; os MÉDIOS vão pro
  lote 2. Testes: `npm run check` 1089/1089 em banco recriado; 122 aplicada
  também sobre banco com dado; e2e 01, 02, 03, 11, 13, 14, 23, 25, 36, 46
  e 48 verdes. Revisão de integração do diff inteiro (os grupos foram
  revisados isolados): dois ciclos sem CRÍTICO/ALTO/MÉDIO; quatro BAIXOS
  corrigidos — `await` no `descontarAcerto` dos códigos de e-mail (com o
  `uncaughtException` novo, rejeição solta derrubaria o processo), filtro
  `::1` morto no teste de e-mail, `DELETE FROM webhooks_recebidos` sem
  WHERE no teste do inbox (zerava no meio as entregas do teste de estorno),
  `|` sem escape em tabelas de `docs/api.md`/`docs/funcional.md`.
- Revisão Codex do PR #136 (P2, válido): devolução em parcelas — a parcial
  fecha o pedido aberto e, quando a total chega, `pedidoAbertoDa` não acha
  nada e o momento caía na hora da confirmação (fora do prazo → crédito
  ficava). Agora `estornos.js#momentoDoPedidoDe` acha o pedido em que a
  SOMA pedida (não cancelada, em ordem) alcança o valor pago — não o mais
  antigo: um parcial no 3º dia e o resto no 20º não devolveram no prazo
  (4ª rodada do Codex); sem esse momento nos registros (a Asaas devolveu
  mais do que foi pedido), vale a confirmação. Testes "AUD-009: devolução
  em parcelas" e "parcial pedido no prazo + resto fora dele" em
  `tests/estorno.test.js`.
- Revisão Codex, 2ª rodada (P2, válido): pendência gravada DENTRO de uma
  transação (chave de dedupe, documento do pagador) avisava o admin pelo
  pool antes do COMMIT — o admin recarregava a fila (debounce de 800 ms)
  ainda sem a linha. Agora `registrarPendencia` com client de transação
  publica pelo próprio client (`sse.js#emitirParaAdminNoCommit`): o NOTIFY
  do Postgres só sai no COMMIT e morre no ROLLBACK. Regra que fica: aviso
  em tempo real de algo gravado numa transação vai pelo client dela, nunca
  pelo pool. Teste: `tests/pendencia-aviso-no-commit.test.js`.
- Revisão Codex, 3ª rodada (P2, segurança): o cookie de aparelho não levava
  emissão, então o servidor aceitava um cookie copiado para sempre (o
  `Max-Age` é só do navegador). Agora `<emissão>.<sorteio>.<HMAC(rota, alvo,
  sorteio, emissão)>` e o limitador recusa o que passou de 90 dias (teste
  "vence no servidor em 90 dias"). A outra metade do achado — trocar a
  senha não revoga os aparelhos dos OUTROS navegadores — ficou como limite
  assumido nº 3 do limitador em `CONSTRAINTS.md` (decisão do dono: estado
  por conta × assinatura amarrada à versão da senha); a thread do Codex
  fica aberta até ele decidir.
- Revisão Codex, 5ª rodada (P1, válido): ciclos pagos fora de ordem — a
  inbox reenvia com espera e a conciliação aplica atrasados, então o
  pagamento antigo (documento A) podia entrar DEPOIS do novo (B) e
  `registrarDocumentoDoPagador` devolvia o vigente pra A; cancelar daí ia
  pra recorrência errada de novo. Agora o vigente só troca quando o
  pagamento é mais novo que o mais novo já creditado na assinatura
  (`pagoAntesDoMaisNovo`, pelo `pago_em` do PSP); o atrasado só abre a
  pendência 'documento_pagador_mudou' com `documentoAtrasado`/
  `documentoMantido`. Sem `pago_em` (ciclo à mão) vale a ordem de chegada.
  Teste "pagamento antigo com outro documento que entra depois do novo não
  devolve o vigente" em `tests/assinatura-pendente.test.js`.
- Ambiente dos e2e de navegador: `playwright` tem de resolver a partir de
  `node_modules` (aqui está instalado global em `/opt/node22`, e um
  `npm ci` apaga o link — recriar com `ln -s`); sem isso todo `.mjs` morre
  em `ERR_MODULE_NOT_FOUND` antes do primeiro teste, e o roteiro "passa"
  com 0 ok se o chamador não olhar o código de saída.

2026-10-10 — **Composer "Novo criativo" refinado** (só tela; sem servidor,
banco ou regra). Área de soltar com o cartão do arquivo (prévia: vídeo por
`blob:`, que a CSP aceita em `media-src`; imagem por `data:`, porque
`img-src` não aceita `blob:`), cards de negócio com "outro negócio ou marca"
como rádio do mesmo grupo (antes era um botão que desmarcava tudo e deixava
"nenhum marcado"), rodapé com o que falta + "Enviar para análise"
aria-disabled (o clique leva o foco ao campo; e2e usam `{ force: true }`
nesse clique). A mensagem do envio (`#uploadMsg`) muda de lugar: no rodapé
com o bloco pronto, abaixo do bloco fora disso — um elemento só. O
Chromium do Playwright não tem H.264: a prévia de .mp4 cai no marcador ▶.

2026-10-10 — **Card "Meus criativos": envio sob demanda e substituição no
limite** (só tela, sem migration; branch `claude/busy-noether-hheir2`).
- Fechado, o card é a biblioteca: "X de Y criativos utilizados" + um botão.
  "+ Enviar criativo" abre o "Novo criativo" dentro do card (arquivo →
  negócio → "Enviar para análise"); nada sobe antes do envio, então
  "Cancelar envio" não deixa peça nem negócio. No limite o botão vira
  "↻ Substituir criativo" (escolher peça → arquivo, negócio travado). O
  "Substituir" de cada peça abre a mesma troca. Código:
  `public/meus-criativos.js` (`modo` null/'novo'/'substituir',
  `abrirEnvio`/`fecharEnvio`/`desenharEnvio`, `enviarDoModo`); o envio
  confiável (XHR, chave por arquivo, conferência) não mudou.
- Servidor: só leitura nova em `GET /anunciantes/me/criativos` —
  `guardados` (= `contarCadastrados`) e `tetoGuardados`
  (`CRIATIVOS_POR_CONTA`). Nenhuma regra mudou.
- Decisão do dono em aberto: pelo teto de cadastro (3 guardados, retirados
  contam; revisão do PR #88), um Prime com 3 peças ativas NÃO consegue
  substituir sem antes excluir uma — o card diz isso antes do arquivo.
  Também: duas substituições simultâneas da mesma peça (duas abas, mesmo
  instante) dependem só do SELECT antes do INSERT no servidor; fechar de vez
  pede índice único parcial (migration) — não feito.
- Testes: e2e 48 (os 27 itens), e2e 13/25/47/15/43 adaptados ao modo, e
  `tests/meus-criativos.test.js` (teto na lista = teto no upload).

2026-10-10 — **Negócio ou marca por criativo** (migration 121; RN-74;
branch `claude/busy-noether-hheir2`). Decisões do dono: negócio validado
fica TRAVADO para o cliente (só o Admin muda); "Correção necessária" conta
como responsabilidade do cliente na obrigação.
- `negocios` (um principal por conta + adicionais com declaração de mesmo
  responsável/grupo) e `criativos.negocio_id` com FK composta
  (anunciante_id, negocio_id) — o banco recusa negócio de outra conta.
  Gatilhos: principal criado na hora (`negocio_principal()`), principal não
  validado acompanha o cadastro da conta, aprovação valida o negócio
  (`negocios_validacoes` = auditoria), playlist desatualizada.
- A trava de ramo (`travaDeRamoSql`, gerador) passou a ser POR PEÇA, com
  `n.categoria_id` do negócio validado. Ordem: o limite do plano escolhe as
  peças da conta na rede inteira, depois a trava tira as barradas da tela
  (nunca põe outra no lugar). Saldo de hospedagem filtra pelo mesmo Set.
  `entrada-no-ar` calcula cobertura por categoria de negócio.
- Domínio: `src/anunciantes/negocios.js`. Rotas novas: `GET/PATCH
  /anunciantes/me/negocios`, `POST /anunciantes/me/criativos/:id/reenviar`,
  `GET /admin/anunciantes/:id/negocios`, `PATCH /admin/negocios/:id`;
  `PATCH /admin/criativos/:id` aceita `correcao` e `categoria_id` +
  `motivo_categoria`. Operador: `src/lib/operador.js` (antes local no
  financeiro).
- Testes: `tests/negocios.test.js` (30 itens do pedido), e2e 47. Limites da
  primeira versão: `CONSTRAINTS.md`.
- Não confundir: `anunciantes.categoria_id` continua existindo pro lado
  ponto (categoria inicial do ponto, hospedagem); a do anúncio é a do
  negócio.
- Revisão do Codex no PR #133: peça nova da fila exige categoria mesmo com
  o negócio já validado sem ela (o upload do operador valida sem exigir);
  peça `retirado` que volta ao ar não é aprovação nova e não exige.
  Substituta não vai pra correção (divulga o negócio da peça que troca —
  se não serve, recusa). A checagem "só peça em análise vai pra correção"
  roda na linha travada.

2026-10-10 — **E2E 02 de volta ao verde** (só roteiros). Depende do 01
(contas ana/joao e cookies) e agora para na hora, dizendo isso, se rodado
sozinho. `reset-db.sh` limpa `webhooks_recebidos`: os ids fixos do 02
(`ev-1`…) eram tidos como reentrega da segunda rodada em diante. O roteiro
sai com código ≠ 0 quando há falha. Ordem: reset → restart → 01 → 02.

2026-10-10 — **Testes flaky de concorrência** (PR #131, só testes).
- `node --test` roda os ARQUIVOS em paralelo no mesmo Postgres. Teste que
  lê estado global (max(id), "o que esta chamada devolveu") falha ao acaso.
  Regra: cada teste confere só as próprias linhas.
  - `playlist-invalidacao` SV3 "fora de ordem": T1/T2 em REPEATABLE READ —
    o `max(id)` de `playlist_mudancas` é a marca da própria transação.
  - `pontos-ocupacao` e `rede-admin-v2` (teste 4): conferem
    `escolha_bloqueada_em` do ponto, não o retorno de `avaliarBloqueios()`
    (outras rotas rodam a mesma avaliação global e travam primeiro).
- Antes de mexer num teste "flaky", reproduzir com carga concorrente (ver a
  descrição do PR #131); nunca pular/desligar.

2026-10-10 — **PR #130 no ar** (merge `de28389`, deploy conferido; backup
`mostrai-20261010-001425.sql.gz` antes). Smoke somente leitura: a primeira
cobrança real íntegra, migration 120 aplicada. Rodadas de Codex fechadas;
limite aceito pelo dono: estorno total ajusta cobertura por inferência
(`CONSTRAINTS.md`, `docs/PENDENCIAS.md` PG5 — o conserto é gravar janela e
contribuição à fila por ciclo). Próximo: e2e 02 (roteiro desatualizado).

2026-10-09 — **Pagamentos: cancelar ≠ estornar** (migration 120; ADR-046;
RN-73; branch `claude/busy-noether-hheir2`).
- `src/financeiro/estornos.js` é o domínio inteiro:
  - `elegibilidade` é pura e usa o relógio do servidor;
  - `solicitar` trava a cobrança com `FOR UPDATE`, e o índice único decide
    a corrida;
  - `cancelar`;
  - `registrarEstornoDoPsp` é a única porta para `confirmado`; o acumulado
    só anda pra frente;
  - `aplicarEstornoTotal` reverte o lote pela chave `reembolso:<lote>` e
    encolhe a cobertura;
  - `marcarContestada`;
  - `solicitarDevolucoesDaDesistencia`.
- `aplicarCicloPago` grava `charge_id` e `pago_em` (de `ocorridoEm` via
  `pagoEmDoPayload`).
- Webhook:
  - `cobranca_estornada` (e `troca_revertida` sem chargeback) chamam
    `registrarEstornoDoPsp`;
  - `cobranca_contestada` chama `marcarContestada`.
- Rotas do Admin:
  - `GET /admin/cobrancas` traz trilha e elegibilidade;
  - `POST /admin/cobrancas/:id/estornos`;
  - `POST /admin/estornos/:id/cancelar`;
  - `/admin/arrependimentos/:id/estornado` → 410;
  - eventos de estorno/contestação/cancelamento não são "aplicáveis".
- Desistência: um pedido por cobrança; fecha com a confirmação do PSP.
- Receita líquida de `valor_estornado`.
- O cliente vê `situacao` em `/anunciantes/me/financeiro`.
- Cancelar assinatura aparece também para conta suspensa.
- O backfill da 120 casa cada cobrança com o webhook guardado pelo
  significado. Precisa rodar antes de ~08/11 (retenção de 30 dias da
  inbox).
- Testes: `tests/estorno.test.js` (inclui o caso real: pago → cancelado sem
  estorno) e E2E 46.
- Pendências PG1–PG4 em `docs/PENDENCIAS.md`. Procedimento: RUNBOOK §6.3.
- Review-Master segue PAUSADA.

2026-10-08 — **PA2: POP julgado pelo horário da hora congelada** (migration
119; ADR-045; branch `claude/busy-noether-hheir2`). Causa: o POP atrasado
(lote de 60 s, fila offline) era julgado pelo horário em vigor quando
CHEGA — mudar o horário do ponto ou a alocação da tela móvel no meio
recusava minuto aberto ou creditava minuto fechado. A 119 cria
`playlist_hora_congelada.horario_semanal` + `horario_registrado`;
`congelamentoRepo.resolver` grava o horário da tela só na criação da hora
(como a base); `gerador.js#confirmarExecucao` lê a linha
(`horaCongeladaDoItem`) e julga por ela; sem registro, o horário de agora
(`extra.horario`, como antes). Testes: `tests/player-sempre-ativo.test.js`
("POP é julgado pelo horário da hora congelada…"). Review-Master segue
PAUSADA.

2026-10-08 — **"Onde estamos" com o Mostraí Móvel** (ADR-044; branch
`claude/busy-noether-hheir2`). Causa: `src/pontos/repository.js#listarPublicos`
só listava a rede móvel pelas alocações em curso — sem alocação, sumia do
site. Agora UMA linha por rede não arquivada (sem endereço/ramo/status
técnico) e `GET /pontos` anexa `movel` = `src/pontos/movel.js#redePublica`
sobre `situacaoDasRedes` (foto, `agora` = locais em curso com endereço e
nome do evento, `proximo` = {nome, local, inicio}); `status` da rede =
`em_operacao` só com local atual. `public/pontos.page.js` desenha o card da
rede (selo MÓVEL, "Local atual", "Próximo", "Ver no mapa" só no local real).
`locaisAgora` ganhou `evento`. Testes: bloco "Onde estamos" em
`tests/ponto-movel.test.js`; E2E 50 seção D. Sem migration. Pendências OE1
(agenda pública) e OE2 (pin = coordenada) em `docs/PENDENCIAS.md`.
Review-Master segue PAUSADA.

2026-10-08 — **Player sempre ativo fora do horário** (migration 118; ADR-043;
branch `claude/busy-noether-hheir2`). Causa: o APK apaga (cartão local,
`OUT_OF_SCHEDULE`) fora do `config.operacao`, que era o horário do ponto (ou
do compromisso da tela móvel). O backend já respondia playlist válida fora do
horário. Correção só no servidor: `src/player/config.js#montarConfig` manda
`operacao: operacaoDoPonto(null)` (dia inteiro, `feriados: {}`) sempre. A 118
só cria `dispositivos.config_versao_entregue`: `GET /config` grava a versão
servida (`registrarEntrega`) e o heartbeat sobe a desejada em +1 quando a
aplicada = desejada e não foi entregue pelo código novo
(`reenviarSeNaoEntregue`) — subir na migration seria visto pelo contêiner
antigo durante o deploy (revisão Codex do PR #124). O horário continua no
backend: `minutosAbertos`/obrigação/programada só em hora aberta (fora dela a
campanha toca como bônus; POP → `janela_desconhecida`, não credita), e na
hora parcialmente aberta o POP cujo `iniciadoEm` cai em minuto fechado também
→ `janela_desconhecida` (`gerador.js#minutoFechado`, horário do ponto passado
por `confirmarLote` → `confirmarComDedup`); `fora_do_horario` informativo em
`status-tela.js`, atenção sem comunicação só no horário. Testes:
`tests/player-sempre-ativo.test.js`; o teste de config de
`tests/player-mvp.test.js` passou a exigir o dia inteiro. APK não mudou.
No ar: PR #124 (`6ebe9cc`), mergeado sem esperar a 2ª revisão do Codex, por
decisão do dono. Backup `mostrai-20261008-173835.sql.gz`. Smoke somente
leitura OK (gerador em transação `READ ONLY` com a hora congelada em
memória, 0 escritas). PA2 (o POP atrasado julgado pelo horário de quando
chega) resolvido depois, na migration 119 (entrada acima). Review-Master
segue PAUSADA.

2026-10-07 — **Estação focal SV1 + SV2 + SV3** (migration 117; ADR-042; branch
`claude/busy-noether-hheir2`). SV1: `obrigacao-do-ciclo.js#segundosDoBeneficio`
— benefício com `planos_administrativos.origem = 'indicacao'` = cota exata
(`segundosPorMesDoPlano × plano.compromisso_meses`); cortesia admin segue
por dias; `encerrarBeneficio` inalterado (cota × restante ÷ duração). A 117
normaliza lote de benefício por créditos ativo/aberto/sem encerramento.
SV2: `dadosDasContas` agrega a entrega por HORA (`periodoMs`) e
`calcularSaldo` só paga lote com `inicio <= fim da hora` (excedente vai pro
lote vigente). SV3: `marcar_playlists_desatualizadas()` agora insere UMA
linha por transação em `playlist_mudancas` (GUC local `mostrai.playlist_mudou`;
`em` carimbado no COMMIT pelo gatilho adiado `playlist_mudanca_no_commit`),
sem tocar `dispositivos`; `playlist/routes.js` grava `playlist_gerada_desde`;
`player/sinal.js#sinalizarPlaylist` compara a última mudança global com a
cobertura e com a marca direcionada (`playlist_desatualizada_em`, ainda usada
por `fila-entrada.js#pedirAtualizacaoDasTelas`). Testes: "SV1/SV2" em
`tests/obrigacao-do-ciclo.test.js`, `tests/playlist-invalidacao.test.js`.
No ar: PR #122 → `d724f51`, 117 aplicada, smoke somente leitura OK (conta 14 =
97.200 s; backup antes: `/backups/mostrai-20261007-015224.sql.gz`).
Review-Master segue PAUSADA.

2026-10-06 — **Hotfix Saldo de veiculação** (sem migration; ADR-041; branch
`claude/busy-noether-hheir2`). `src/bancohoras/obrigacao-do-ciclo.js#calcularSaldo`:
com o lote ABERTO, saldo = contratado − Proof-of-Play confirmado — a
`indisponibilidade_cliente` (sem criativo / tudo pausado pelo cliente)
continua registrada, mas só no FECHAMENTO (`fim <= agora`) a parcela
proporcional dela (`fracaoIndisponivel` × contratado, fração do período,
nunca horas de relógio) sai do valor do lote; o rollover é só a parte não
entregue da Mostraí. Lote expõe `indisponivelClienteSegundos` (já
descontado, só fechado), `indisponivelClienteAcumuladoSegundos` (registrado
até agora) e `fechado`. O ATRASO (o que o gerador recupera via
`saldosParaRecuperar`) continua medido sobre a parte da Mostraí — scheduler,
pacing e T3 sem mudança. Saldo é derivado: nenhuma correção de dados (a
conta real 14 volta a 98.295 s sozinha). Regressões "SALDO HOTFIX 1–9" em
`tests/obrigacao-do-ciclo.test.js`. Pendências SV1–SV2 em
`docs/PENDENCIAS.md`. Review-Master segue PAUSADA.

2026-10-06 — **Rede Front V3** (sem migration; ADR-040; branch
`claude/busy-noether-hheir2`). ESTADO DA TELA refeito em
`src/lib/status-tela.js#estadoDaTela`: `{administrativo, conectividade,
operacao, resumo, problema, atencao, alertas}` — **sem comunicação ≠
problema** (`sem_comunicacao`, âmbar; atenção só no horário), **com
problema** só com evidência de erro e tela comunicando (`ERRO_PLAYER` com
motivo, `FILA_CRITICA`, `CONFIG_PENDENTE`), tela móvel sem compromisso =
`sem_alocacao` (nunca 24 h; `ponto_tipo`/`movel_alocado` no SELECT_TELA).
Os nomes antigos `sem_sinal`/`erro_do_player`/`SEM_SINAL` saíram de tudo
(owner/anunciante usam `situacaoPublica`). `GET /admin/pontos` traz
`estadoTelas` (`dispositivos/repository.js#resumoDeTelas`) e
`codigosTelas`; `/admin/resumo` separa `telasComProblema` (= `offline`) e
`telasSemComunicacao`. COMPROMISSO: `src/pontos/compromissos.js` (contexto
`conta` → hospedagem, `externo` → evento; endereço da conta/ponto/outro;
`horario_modo` local|personalizado|periodo obrigatório; categoria padrão
do local) + rotas `/admin/compromissos/contas[/:id/locais]` e
`/admin/pontos/:id/compromissos[/:ref[/:acao]]`; `movel.js#editarEvento`
novo; as rotas antigas ficam. Front (`public/admin/index.page.js`): grade
(`montarPontoCard` único, `resumoDaRede`), fichas (`renderPontoFixo`,
`renderRedeMovel`, `renderTelaFicha` com Operação/Player/Configuração/
Ações), modal único `abrirCompromisso` (também do "Agendar compromisso" do
interesse). Selo "Móvel", "Local atual" no card do anunciante. Testes:
`tests/rede-front-v3.test.js`, E2E `tests/e2e/51-rede-front-v3.mjs`.
Pendências RV1–RV2 em `docs/PENDENCIAS.md` (RV3 — teste §31 sensível à hora — corrigido). Review-Master segue PAUSADA.

2026-10-06 — **Rede / Admin V2** (migration 116, ADR-039; branch
`claude/busy-noether-hheir2`; continua o #118 sem mexer na arquitetura da
rede). Admin › Rede só com [Pontos] [Candidaturas]: fixos e redes móveis na
mesma grade (`montarPontoCard` → `montarRedeCard` na rede), filtros por
tipo e status, barra do filtro Móveis com [+ Nova rede móvel] [Agenda
móvel] (`GET /admin/pontos-moveis/agenda`; a central
`GET /admin/pontos-moveis` saiu); Candidaturas com subabas (Interesses em
hospedar + linha do benefício). FOTO CANÔNICA 16:9 em todo card de ponto:
enquadramento no navegador (`enquadrarFoto`, canvas → JPEG 1280×720) e
`POST /admin/pontos/:id/foto` para qualquer ponto (bytes conferidos em
`src/lib/imagem.js`); `foto-contida`/`ajustarFotos`/`candidaturaAjustarFoto`
e `foto-movel` saíram. Contas › conta › [+ Criar ponto]
(`src/conta/ponto-admin.js`, `POST /admin/anunciantes/:id/pontos`): ponto
fixo administrativo pelo mesmo núcleo da candidatura
(`materializar.js#materializarPonto`), `origem='admin'` + `criado_por`, sem
tela, 409 no repetido. Anunciante: card próprio da rede
(`painel.page.js#htmlPontoMovelEscolha` — Atual, Próxima localização, Ver
agenda, Selecionar sempre habilitado) e agenda pública sob demanda
(`GET /anunciantes/me/redes-moveis/:id/agenda`, `movel.js#agendaPublicaDaRede`
— só presente/futuro, sem dado interno); capacidade da hora da rede = 3600 s
× telas ativas (`repository.js#capacidadeDaHoraSql`), então 0 em operação
nunca bloqueia. Nome e cidade/UF independentes (a 116 renomeia o ponto 9
para "Mostraí Móvel", mesmos IDs/tela/credencial). Pendências RA1–RA3 em
`docs/PENDENCIAS.md`. Review-Master segue PAUSADA.

2026-10-05 — **Mostraí Móvel = REDE MÓVEL DA CIDADE** (migration 115,
ADR-038; branch `claude/busy-noether-hheir2`). Substitui o "1 móvel = 1
tela" da 112–114: o ponto `tipo='movel'` é a rede comercial de uma
cidade+UF (única, `ux_pontos_rede_movel_cidade`), com N telas
(`dispositivos`). Alocação POR TELA: hospedagem = 1 tela
(`pontos_moveis_hospedagens.dispositivo_id`), evento = 1..N telas
(`pontos_moveis_evento_telas`); agenda por tela no banco
(`movel_tela_ocupada` + gatilhos com `pg_advisory_xact_lock(115, tela)`;
`src/pontos/agenda.js` só explica o 409). Contexto por tela em
`src/lib/contexto-do-ponto.js` (`telaAlocadaSql`, `horarioDaTelaSql`, …).
Anunciante: a rede é 1 posição, sempre escolhível (0 tela em operação =
sai da conta da hora e volta sozinha). Scheduler: `rede_movel_pool(rede,
hora)` = telas alocadas no início da hora; a parcela da rede se divide
exata (`pacing.js#parcelaNoPool`); quem entra no meio da hora espera a
próxima. Termo de hospedagem agora FÍSICO (`hospedagem-equipamento.js#
marcarTermoFisico`; tabelas do aceite eletrônico removidas; anexo não
construído porque o bucket é público — T13b). Custo/amortização de tela
removidos. Pendências RM1–RM3 em `docs/PENDENCIAS.md`. Não desfazer sem
contexto. Review-Master segue PAUSADA.

2026-10-05 — **Ponto Móvel V1.1: sem base, alocação administrada**
(migration 114). O móvel é equipamento: só tem local, contexto, horário e
inventário enquanto ALOCADO (hospedagem ativa ou evento em andamento);
sem alocação = "Sem alocação", fora do inventário, playlist só
institucional (`src/lib/contexto-do-ponto.js#inventarioSql`,
`gerador.js#playlistSoInstitucional`). Alocação com início/fim (data e
hora, Matão) e horário próprio (`src/pontos/alocacao.js`); benefício =
sessões ∩ período ∩ horário (`hospedagem.js#tempoValido`). Interesse só
de conta com direito ativo (`acesso-painel.js#possuiDireitoAtivoDeVeiculacao`).
`base_*` ficam deprecated (não ler para decidir nada). Pendências V11.x em
`docs/PENDENCIAS.md` (seção T). Não desfazer sem contexto.

2026-10-05 — **Finalização definitiva do Ponto Móvel V1** (pedido do dono;
branch `claude/busy-noether-hheir2`). Sobre a V2: termo de hospedagem
versionado e imutável com aceite eletrônico (`src/pontos/hospedagem-termo.js`;
`iniciar` exige aceite dos dados atuais e a entrega do equipamento; o aceite
amarra os dados que o anfitrião leu — `dadosHash`; prorrogação pede aceite
novo sem travar), entrega/retirada (`hospedagem_movimentacoes`; retirada
avulsa só depois de encerrar), conectividade ≠ operação (§8: Admin vê
cadastro/conexão/operação; anunciante e dono só "Sem comunicação com a
Mostraí", sem horário de sinal), T12 (métrica da Mídia Mostraí desconta o
que a agenda decidiu, `src/midias/metricas.js`). T9 reavaliada: **não bloqueia
o merge** (fica a confirmação do dono). T13 nova: o texto do termo é minuta
sem revisão jurídica. Revisão focal §29 (3 lentes) + re-revisão das
correções: sem HIGH/MEDIUM abertos. LOW aceitos (docs/PENDENCIAS.md T14).
**Atenção para bancos de dev:** as seções 10–11 foram acrescentadas à
migration 113 antes dela ir para produção — banco local que já rodou a 113
antiga precisa ser recriado (`migrate.js` rastreia só pelo nome do arquivo).
Produção estava em 112 (0 pontos/móveis/telas). Review-Master segue PAUSADA.
2026-10-02 — **Ponto Móvel V2: hospedagem temporária, saldo em horas e tempo
operacional real** (pedido do dono; branch `claude/busy-noether-hheir2`,
evolui a 112 com a migration 113). Móvel nasce só pelo Admin
(`POST /admin/pontos-moveis`, Tela 1 junto), tipo imutável, 1 tela;
candidatura sempre fixa; conversão fixo ⇄ móvel removida (410). Hospedagem
(`src/pontos/hospedagem.js`, agenda única em `src/pontos/agenda.js` + gatilho),
percentual global auditado e congelado, tempo operacional
(`src/player/operacao.js`: heartbeat + `POST /player/:id/operacao`),
benefício idempotente no livro `saldo_hospedagem_lancamentos`, camada T3b no
gerador, atribuição posicional das confirmações (`src/lib/partes-da-hora.js`),
contexto do ponto em `src/lib/contexto-do-ponto.js`. Site `/hospedar.html`,
painel `public/hospedagem-conta.js`, Admin Rede › Pontos móveis. RN-71/RN-72,
ADR-037, PENDENCIAS §T (T9 — regra de criativos do saldo, decisão do dono;
05/10: não bloqueia mais o merge; T10: Player em `sancompany/playlist.mostrai` precisa
de PR e OTA). Testes: `tests/hospedagem.test.js`, `tests/ponto-movel.test.js`,
e2e 46 e 47. **A Review-Master continua PAUSADA.**
Revisão §85 em 3 rodadas dos 3 ciclos (regras; segurança/concorrência;
UX/regressões): todos os ALTOS/MÉDIOS corrigidos (apuração tardia do
offline, vaga de saldo da hora congelada, Mídia Mostraí na T3c, sem FK em
`tela_operacao.ponto_id` por deadlock, estado da tela na hora do segmento
com trilha transacional, ajuste idempotente, interesse devolvido no
cancelamento). Ciclo 1 limpo na 3ª rodada; ciclos 2 e 3 ainda acharam
MÉDIOS na 3ª (corrigidos em d09f325) — teto de escalada do `revisar`
atingido, situação reportada ao dono. `npm run check` 856/856 em banco
limpo. Pendências do dono: T9 (bloqueia merge), T12 (métricas da Mídia
Mostraí). Sem PR aberto ainda; nada em produção.
2026-10-02 — **Ponto fixo e ponto móvel** (pedido do dono; branch
`claude/busy-noether-hheir2`). O Admin escolhe Fixo (padrão) ou Móvel ao
aprovar a candidatura; o móvel é da Mostraí (sem `anunciante_id`), com a conta
como BASE e eventos (programado/em andamento/encerrado/cancelado). Local
atual e próximo evento derivados no servidor (`src/pontos/movel.js`); rotas
em `src/pontos/movel-routes.js`; card "Ponto móvel" na escolha de pontos do
anunciante; POP ganha `evento_id` só para auditoria. Migration 112 aditiva
(todo ponto existente fica fixo). RN-71, ADR-036, PENDENCIAS §S (S7 são
decisões para o dono conferir). Testes: `tests/ponto-movel.test.js`,
`tests/e2e/46-ponto-movel.mjs`. Antes, no mesmo dia: excluir ponto pelo Admin
([PR #111](https://github.com/sancompany/MostrAi/pull/111), mergeado e no ar).
**A auditoria Review-Master continua PAUSADA** — só retomar quando o dono
mandar a palavra-chave "Review-Master"; não iniciar outra estação.
2026-10-01 — **Correção estrutural HIGH: a obrigação de veiculação nasce do
ciclo contratado** (achado da auditoria Review-Master; branch
`claude/busy-noether-hheir2`). Livro `obrigacoes_veiculacao` + janelas
`indisponibilidade_cliente` (migration 111, aditiva); saldo por FIFO do livro
+ Proof-of-Play (`src/bancohoras/obrigacao-do-ciclo.js`); gerador T3 lê o
atraso do livro; painel contratado × entregue × a entregar; admin
`/admin/saldo-veiculacao`. SAN Checkout intocado. Produção sem nenhum caso
histórico (0 planos comerciais, 0 ciclos, 0 banco de horas) — sem backfill.
ADR-035; PENDENCIAS §R (R8 é decisão do dono: ritmo da T1 em ponto 24 h).
Testes: `tests/obrigacao-do-ciclo.test.js`, `tests/e2e/44-obrigacao-do-ciclo.mjs`.
**Depois disso: voltar à auditoria Review-Master no ponto do CHECKPOINT** —
não iniciar outra estação.
2026-09-29 — **Integração dos PRs paralelos da estação de finalização**
(pedido do dono: um por vez, cada um reconciliado com a `main` do anterior,
merge + CI + deploy + smoke antes do próximo). #88 Lógica, #89 Mídia e #90
Pontos/Rede mergeados; #91 Indicações fechado como substituído (#102/#105 já
entregavam; PENDENCIAS §V V3); #87 UX global integrado antes do #92, que é
empilhado nele. O checkpoint da estação pausada
(`docs/auditoria-finalizacao-checkpoint.md`, 28/09) fica como registro
histórico — o "RETOMAR DAQUI" dele está cumprido. **Não iniciar outra
estação.**
2026-09-29 — **Estação FINAL PRÉ-LANÇAMENTO: comunicados por e-mail no admin**
([PR #106](https://github.com/sancompany/MostrAi/pull/106), branch
`claude/serene-lovelace-1zx4a0`, **merge autorizado pelo dono** em 29/09,
depois que o #104 entrou na `main`). Reconciliado com a `main` final
(`c1ba708`, #104) por merge, sem escolher lado: na coluna de negócio da
Visão geral ficam os dois blocos — QR institucional e, abaixo, Comunicados
por e-mail (o `<div>` e o `blocoIndependente` de cada um em `renderResumo`);
em `tests/e2e/README.md`, o 38 (Mídia) e o 39 (comunicados). Card compacto
"Comunicados por e-mail" → modal (público com "Destinatários: N contas",
assunto, título, mensagem, botão `https://` opcional → prévia que é o e-mail
real → teste `[TESTE]` → confirmação Mostraí) → histórico com Reenviar
falhas. Envio pela `email_outbox` existente (tipo `comunicado`, um e-mail
por conta, sozinha no "Para", 30/min, fim da fila, teto de 300/24 h); sem
envio em dobro por Idempotency-Key + mesmo conteúdo em 24 h + chave por
destinatário + pergunta `por-chave` quando a resposta se perde. Fora:
excluída, anonimizada, conta própria, suspensa, e-mail não confirmado, quem
revogou "novidades" e e-mail inválido (régua em
`src/comunicados/publicos.js`). Migration 108 (só tabelas novas), aplicada
no arranque do contêiner. UI em `public/admin/comunicados.js`/`.css`.
ADR-032, RN-68, `docs/PENDENCIAS.md` §W, e2e 39. **Depois do merge:** CI no
SHA da `main`, deploy no ar com a 108, e o dono manda um TESTE pra caixa da
equipe antes do primeiro envio real (§W). **Não iniciar outra estação.**
2026-09-29 — **Estação: refino operacional da Mídia Mostraí** (branch
`claude/busy-noether-hheir2-midia-refino`, worktree própria, PR próprio,
**mergeado pelo dono em 29/09 — `c1ba708`**). A página ficou só de conteúdo
próprio: indicadores ativas/agendadas/pausadas/com atraso (o atraso é o
`ATIVA_ENTREGA_ATRASADA` da métrica), vídeo institucional compacto, cards em
pé (preview em cima, ações no rodapé) em 3/2/1 colunas, e **Excluir** só de
pausada/encerrada, com modal. Exclusão **lógica** (migration 107 só amplia o
CHECK de `situacao` com `'excluida'`): DELETE físico cascatearia o
proof-of-play. O QR saiu pra Visão geral (compacto, [Gerenciar] abre os
controles de sempre num modal) e a capacidade pra Rede → Ponto (mesma
`/admin/capacidade-rede`). Formulário ganhou Resumo e capacidade projetada
por ponto ("Cabe normalmente" / "Não há capacidade…"). RN-67; e2e 38 (27,
26, 24 e 19 acompanham). **Atenção:** o PR #91 (pausado) tem a mesma ideia
na migration 101 dele — ao retomar, fica a 107 desta estação. **Não iniciar
outra estação.**
2026-09-29 — **Estação FINAL DO PAINEL DO USUÁRIO**
([PR #105](https://github.com/sancompany/MostrAi/pull/105), branch
`claude/nifty-galileo-rwryqd`, base `93cd724`, merge e deploy autorizados
pelo dono no próprio pedido). Quatro indicadores (horas; exibições com
"de N previstas" e a média diária dentro; custo por exibição — plano por
créditos mostra o custo de REFERÊNCIA do plano equivalente, mesma divisão do
pago, sem gravar nada; saldo de veiculação "Em dia"/"Xh Ymin a entregar" do
banco existente). Performance num card só: filtros 7d/30d/3m/1a/Máx
reagrupando `porDiaPonto` no navegador, cor fixa por ponto (ordem de entrada
na campanha), dica por foco/toque, tabela Ponto/Cidade/Status/Exibições,
comprovante do mesmo período. U2 (número do KPI vazando ao alargar a janela)
reproduzido e corrigido (`cqi`). Meus pontos refinado (só visual).
Indicações: QR do mesmo link (`GET /anunciantes/me/indicacoes/qr.svg`) e
histórico derivado do cadastro + ciclos pagos + ledger
(`GET /anunciantes/me/indicacoes`), sem dado privado. "Indicado por" em
laranja. Sem migration. ADR-031; `docs/PENDENCIAS.md` §V; e2e 37.
**Atenção:** o PR #91 (pausado) tem outro histórico de indicados — ao
retomar, a parte de histórico dele sai (§V, V3). **Não iniciar outra
estação.**
2026-09-29 — **Estação SITE PÚBLICO: indicação no cadastro + regra da senha
na redefinição** (branch `claude/busy-noether-hheir2-site-referral`, PR
próprio, merge autorizado pelo dono). Cadastro com `?ref=PT-…` válido mostra
"Indicado por: <negócio>" no topo do card; o nome vem de `GET
/indicacoes/:codigo`, que usa a MESMA regra do `POST /anunciantes/cadastro`
(`indicacoesRepo.indicadorDoCupom`) — o que aparece é quem fica associado.
Sem ref ou ref inválida: linha não existe. Redefinir senha: a regra saiu de
baixo do 1º campo para depois dos dois, antes do botão (a página traz o
`[data-dica-senha]` na marcação; `formulario.js` respeita e não cria outro —
cadastro e convite intactos). Regra da senha e da indicação intocadas; sem
banco. e2e 36. **Atenção:** o PR #91 (finalização, pausado) também cria
`src/indicacoes/routes.js` e um aviso no cadastro — ao retomar, fica a
versão desta estação. **Não iniciar outra estação.**
2026-09-28 (fechamento) — **Plano Básico: regra final de elegibilidade**
([PR #96](https://github.com/sancompany/MostrAi/pull/96), mergeado com
autorização do dono em 29/09/2026). Ponto sem nenhuma tela
instalada (todas removidas, revogadas ou inativas) encerra o Básico com
motivo `sem_tela_instalada` (migration 106 só amplia a lista fechada do
CHECK; sem dado mexido). Reparo (com credencial), sem sinal, TV/internet fora continuam; revogar
vence o reparo. Régua única em `creditos/ponto.js#SQL_TEM_TELA_INSTALADA`
(encerramento, leitura dos direitos e `situacaoDosPontos`).
Tela instalada de novo reabre (linha nova, um ativo por ponto). Crédito
+1/mês e plano comercial intocados. Depois do deploy, o job diário
(`scripts/conciliar.js`) encerra os Básicos antigos que já estão sem tela
— não é correção manual. **Pendente com o dono:** as contagens de produção
(o SELECT pelo MCP do Supabase pediu aprovação e não rodou) e a validação
visual com conta real de ponto. **Não iniciar outra estação.**
2026-09-28 — **Estação: formulários de ponto ("Tornar-se ponto" e "Novo
estabelecimento")** (branch `claude/nifty-galileo-rwryqd`, worktree própria,
PR próprio, **NÃO mergeado — merge só com o dono**). Os dois pedidos abrem no
topo do painel, na largura da página (`#pontosNovo`): formulário ~65% +
prévia fixa ~35% no desktop, uma coluna no celular. Erro embaixo do campo
(`candidaturaValidar`), segmento obrigatório no campo visível (antes travava
o envio em silêncio — conserta também cadastro e modo anúncios), CEP com
estados e sem apagar o digitado, foto recusada/avisada, clique duplo
protegido. Payload/rotas/regras iguais. ADR-030; `docs/PENDENCIAS.md` §U;
e2e `tests/e2e/31-formularios-ponto.mjs`. **Não iniciar outra estação.**
2026-09-28 (noite) — **Estação isolada: CARDS DE PONTOS DO CLIENTE no padrão
do admin** ([PR #100](https://github.com/sancompany/MostrAi/pull/100), **mergeado com autorização do dono** em 28/09/2026; branch
`claude/serene-lovelace-1zx4a0`, base `c521b25`, atualizada com a `main` `2818f11` — #97 e #98). "Onde seu anúncio aparece"
virou card no molde de Rede > Pontos (`.ponto-card.com-corpo`): foto da
fachada/placeholder, nome + estado, endereço com bairro, segmento, horário,
ocupação, "Ver no mapa" na foto, "Seu ponto" na foto e a seleção escrita no
pé ("Selecionado", "Limite do plano atingido"…). Foto/segmento/bairro pela
vitrine pública `GET /pontos` (ADR-029) — **sem backend, sem banco**.
Seleção, limite, salvamento e contador intocados (e2e 26 passa sem mudar
comportamento; e2e novo `35-cards-pontos-cliente.mjs`, 81 checagens).
**Atenção:** o PR #90 (finalização, pausado) mexe no MESMO card — ao ser
retomado, conflita em `htmlPontoEscolha`/`style.css`/`painel.css`: a parte
visual dele sai, fica a deste (`docs/PENDENCIAS.md` §T, T2). "Meus pontos"
ficou como estava (T4). **Pós-merge:** CI da `main`, SHA no ar e o card
conferido em produção com as fotos reais (T1). **Não iniciar outra estação
sem o dono.**
2026-09-28 — **Estação REFORÇO VISUAL DAS PROMOÇÕES + BARRA NA ÁREA LOGADA**
([PR #98](https://github.com/sancompany/MostrAi/pull/98), branch
`claude/promocoes-reforco-visual` — **mergeado na `main`** em 28/09/2026,
`b5c8a27`). Área pública: a oferta ("ATÉ 30% OFF",
calculada dos itens) é a manchete do componente `public/promocao.js`, com
selo vermelho, blocos de desconto por ciclo, "Melhor desconto", CTA amarelo e
"Tempo limitado"; paleta de campanha só dentro de `.campanha`. Área logada:
o card do painel saiu, entrou a faixa fina com X (`public/barra-promocional.js`,
dispensa em localStorage por id). ADR-028, PENDENCIAS §S, e2e 30 (e 29
atualizado). Sem backend, sem banco, sem regra comercial. **Não iniciar
outra estação.**
2026-09-28 — **Estação 3: promoções — mídia separada do conteúdo**
([PR #95](https://github.com/sancompany/MostrAi/pull/95), mergeado com
autorização do dono em 28/09/2026, depois da `main` com Categorias #94 e Plano Básico #93).
A promoção virou um componente
(`public/promocao.js` + "Componente de promoção" em `style.css`) usado pela
Home, por Planos e pela prévia do admin: arte e texto lado a lado (≥ 840px
de componente, container query) ou empilhados, arte inteira com a proporção
real, carrossel só com 2+ (sem autoplay). Nenhuma regra comercial mudou.
ADR-027 (o 025 é do Plano Básico); pendências do dono em
`docs/PENDENCIAS.md` §R; e2e `tests/e2e/29-promocoes-visual.mjs`.
**Não iniciar outra estação sem o dono.**
2026-09-28 (fim) — **Estação PLANO BÁSICO COMO BENEFÍCIO DE PONTO:
mergeada (#93) com autorização do dono**, depois de atualizada com a `main`
(que já tinha o #94 de categorias). Ponto ativo = Plano Básico (14 h/mês,
peça até 15 s, 1 criativo, só no próprio ponto, sem custo) + 1 crédito/mês.
Migration 103 (`beneficios_basico_ponto` + coluna
`exibicoes_contador.segundos_obrigacao_basico`), `src/pontos/basico.js`,
ADR-025, RN-43.5. Soma com o plano comercial com a origem preservada; nunca
em `plano_id`, nunca no Checkout/vitrine. Revisão independente (1 P2 + 5 P3)
e Codex (2 P2) aplicadas com teste. Conflito com o #94 só em
`entrada-no-ar.js#coberturaDaConta`: o próprio ponto do Básico entra sem
trava; o resto segue a regra de concorrentes diretos. Básico de ponto cujas
telas foram todas removidas/revogadas continuava ativo — resolvido na
entrada acima. A estação de finalização (#87–#92) continua PAUSADA — ver
`docs/auditoria-finalizacao-checkpoint.md` no #87.
**Pós-merge:** CI da `main`, SHA no ar, conferir em produção (só leitura)
quantos pontos o backfill da 103 ativou.
2026-09-28 — **Estação CATEGORIAS E CONCORRENTES DIRETOS** (#94, mergeado
antes do #93). Proteção do dono da tela = categoria do ponto × categoria do
anunciante: mesma categoria bloqueia; par cadastrado em
`categorias_concorrentes` (migration 105, um par por linha, a < b) bloqueia;
resto exibe. Grupo e aliases nunca bloqueiam; sem exclusividade entre
anunciantes. Seed com os 48 pares aprovados + "Terapia capilar" (sem par).
Admin → Categorias → Editar ganhou "Concorrentes diretos". ADR-026, emenda
da RN-57. **Não iniciar outra estação sem o dono.**
2026-09-27 (noite) — **Estação QR CODE INSTITUCIONAL** (PR aberto, NÃO
mergeado, aguardando o dono). Admin → Mídia Mostraí ganhou o bloco "QR Code
institucional": o QR codifica sempre `SITE_URL/q/anuncie` e o admin troca só
o destino (padrão: planos), gravado em `configuracoes_site` (chave
`qr_institucional`, com quem e quando). `/q/anuncie` responde 302 com
`no-store` (nunca 301); qualquer falha leva à página de planos. PNG
1024/2048 px e SVG gerados no servidor pela `qrcode` (passou de dependência
de build a dependência de produção); testes decodificam o QR com `jsqr`
(dev). RN-66, ADR-024, sem migration. De quebra: a espera fixa de 200 ms dos
testes de senha (`tests/email-verificacao.test.js`) virou espera pelo
token/fila — falhou 1 em 3 rodadas com a suíte em paralelo. **Depois do
merge:** CI do commit mergeado, SHA no ar, `/q/anuncie` → 302 em produção e
um QR impresso escaneado de verdade (`.ia/TODO.md`). **Não iniciar** QR por
ponto, de indicação ou com contagem de acessos sem o dono.
2026-09-27 (fechamento) — **ESTAÇÃO SALDO DE VEICULAÇÃO = CONCLUÍDA.** #85
mergeado com autorização do dono, depois de e2e 07/10/26 verdes no estado
final, `npm run check` 599/599 em banco limpo (98 migrations do zero, lint
nos 14 avisos de base) e as 3 revisões do Codex corrigidas com regressão.
Ficam só validações operacionais (`.ia/TODO.md`, seção "SALDO DE
VEICULAÇÃO") e a decisão de produto da Mídia Mostraí × comercial numa hora
cheia (comportamento atual preservado). **Não iniciar a próxima estação sem
o dono.**
2026-09-27 (tarde) — **Estação do SALDO DE VEICULAÇÃO (banco de horas)**
(#85; mergeado no fechamento acima). O saldo passou a ser o tempo
contratado que não foi entregue, em SEGUNDOS: obrigação por hora aberta
(RN-49 sem o teto, só minutos abertos, dividida pelas telas do ponto) −
entrega CONFIRMADA por proof-of-play. Ponto fechado não grava nada (era o
bug: a madrugada virava dívida). Hora de TV sem sinal ganha a obrigação.
Camadas da hora: base de todos (T1) → compensação RN-49 e reposição (T2) →
saldo antigo (T3). Apuração idempotente que se recompõe no prazo do
comprovante. Migration 100 (aditiva), mesmo job `ApuracaoBancoHoras`
(recomposição diária no `Conciliacao`). Mapa/invariantes:
`docs/specs/2026-09-27-saldo-de-veiculacao.md`; regra: RN-53. **Não iniciar
outra estação sem o dono.**
2026-09-27 (fechamento) — **ESTAÇÃO DISTRIBUIÇÃO REAL = CONCLUÍDA.** #83
mergeado (squash `38afc8e`) e no ar; o e-mail de aprovação deixou de dizer
"está no ar" (`enviarCriativoAprovado`: "Seu anúncio foi aprovado", liberado
para a programação, o painel mostra a primeira exibição) num PR próprio,
porque o #83 já estava mergeado. Nenhum e-mail de "primeira exibição" foi
criado. Próxima estação crítica era BANCO DE HORAS — feita logo depois
(entrada acima).
2026-09-27 (noite, depois do #82) — **Estação de distribuição real** (#83,
mergeado depois): escolha de pontos restaurada (com
o próprio ponto destacado e opcional, benefício incluído), dono do mesmo
ramo veicula no próprio ponto quando escolhe, "No ar" só com proof-of-play
(Programado → Aguardando → No ar/Atrasado, janela e prazo do servidor,
indicadores + lista no admin), métricas da Mídia Mostraí (programadas ×
confirmadas × esperadas, por ponto/tela, estado). Migration 099. Regras
RN-63/64/65 e ADR-022; erros em `docs/erros/2026-09-27-*`; pendências na
seção N de `docs/PENDENCIAS.md` (banco de horas: programadas em hora
fechada; e-mail "está no ar"). **Não iniciar** banco de horas, simulador de
frota nem Indicações sem o dono.
2026-09-27 (noite) — **Estação sessão do anunciante + upload confiável**
(PR aberto, NÃO mergeado, aguardando o dono; #80 e #81 já mergeados e no
ar). Sessão: admin e conta tinham UM cookie e o login de um derrubava o
outro — agora `mostrai.admin` (`Path=/admin`) separado (`src/lib/sessao.js`,
ADR-003 complementado); o painel só vai pro login num 401 real. Upload:
processamento real em produção passava dos 100 s da Cloudflare (524 com o
criativo criado) — idempotência por `Idempotency-Key` (migration 098),
reconciliação pela chave, FFmpeg mais rápido com a mesma saída. **Aberto
para o dono:** fila assíncrona de mídia (`docs/PENDENCIAS.md`, seção
"Anunciante — sessão estável…"). Registros em `docs/erros/2026-09-27-*`.
2026-09-27 — **Estação de e-mail (PR A — mergeado depois, #80)**: fila durável de
e-mails (migration 097, `src/email/outbox.js`), código de verificação com
hash e prazo de 10 min do servidor (`src/email/codigos.js`), corrigir/trocar
e-mail, troca pelo admin com trilha, autocomplete dos formulários. Regras em
RN-62 e ADR-021. Nenhum `enviarX` fora da outbox. Em seguida: PR B (admin
loading/erro/retry sem F5), em branch separada da main.
2026-09-26 (noite) — **Estação da conta** (PR aberto, NÃO mergeado, aguardando o
dono): painel por estado (conta nova com um CTA e primeiros passos), créditos
relacionais, indicação só pra ponto, troca crédito → crédito com aviso e sem
estorno. Regras em RN-61 (`docs/funcional.md`) e ADR-020. Antes, no mesmo dia:
#75 (Planos) e #76 (inbox do webhook) mergeados e no ar (`9d7f4e4`).
2026-09-26 — **Player MVP**: reestruturação do backend + admin para o
Player MVP (seção abaixo). Antes, 2026-09-25 — **fechamento pré-gates** (relatório completo em
`docs/FECHAMENTO_PRE_GATES_2026-09-25.md`): PR #60 (main verde, dois bugs
do 299f3e5, heartbeat V2 determinístico), #61 (banco de horas como
obrigação de veiculação — migration 090, válvula removida, job pronto e
NÃO criado no Northflank; `npm audit` 0), #62 (e-mails HTML + texto,
comprovante de pagamento em PDF, backup sem arquivo vazio) e o ensaio de
restauração (RUNBOOK §5). San Checkout em produção. Antes, no mesmo dia:
reconciliação dos vínculos sandbox órfãos (PENDENCIAS L.2).

## Player MVP — reestruturação do backend + admin (26/09/2026, este agente)
Contrato oficial: `docs/player-mvp-contract.md` (substitui o contrato V2 —
`docs/specs/2026-09-23-player-v2-backend.md` e o `player-v2-contract.md` do
repositório do Player ficam como histórico). Uma fase por commit (A–M) na
branch `claude/busy-noether-hheir2`. Migrations 092 (código de instalação),
093 (config: margens + horário do ponto; PIN sobe todas) e 094 (DESTRUTIVA:
`player_releases` e 34 colunas de `dispositivos`). **No ar:** #71 (`50eb0fb`,
código + 092/093) e depois #72 (`34c9f00`, só a 094, com backup antes — nome do
arquivo em RUNBOOK §4 "Reverter"). Dois PRs porque o serviço tem 2 instâncias: o
DROP só entrou com o código que não lê as colunas já servindo. Regras que
não se desfazem sem contexto:
- **ID da tela = `M-0235`** (a PK formatada, `src/lib/codigo-tela.js`); é o
  `dispositivoId` do contrato. Não existe `dispositivo_uid` nem "Tela N".
- **Instalação = ID da tela + código de instalação** (8 chars, 30 min, uma
  vez, 5 erros cancelam; HMAC + cópia cifrada) → `POST /player/provisionar`.
  A instalação conta como primeiro sinal. Tela com Player conectado não gera
  código: revogar antes. Sem **PIN de saída global** (Rede) não gera código.
- **Config** = `{configVersion, margens, operacao (horário do PONTO), pinSaida}`.
  Toda tela segue o horário do ponto (`null` = 24 h, "24:00" aceito). Não há
  rotação, OTA, URL do servidor nem PIN por tela.
- **Heartbeat de 15 s** → `{configVersion, playlist:{atualizar}}`; "Sem
  sinal" com 2 min. Sem limite de frequência nem SSE por batida.
- **Proof-of-play até 7 dias** depois do fim da janela, validado contra a
  playlist congelada; a liquidação do banco de horas espera o MESMO prazo
  (`PRAZO_PROOF_OF_PLAY_MIN`). Evento ruim = `item_invalido`, nunca 500.
- **Uma chave por tela, sem rotação** (`src/player/credencial.js`).
- Saiu: player web, V1 inteiro, `/hello`, OTA + aba Versões, rotação de tela
  e de credencial, `baseUrl`, PIN por tela, horário por tela.
- Próximo: implementar o Player Android contra o contrato (outro repositório,
  outra sessão). O backend não se adapta ao Player antigo.

## Estação final de consolidação (24/09/2026, este agente) — CONCLUÍDA
Estado curto em `docs/CONSOLIDATION_STATE.md` (ler primeiro); relatório de
19 seções em `docs/relatorio-consolidacao-final-2026-09-24.md`. Tudo
mergeado em `main` e no ar (`632d7bf`): C+D (#49, migration 088),
G+E (#50, migration 089), H+F (#51), I-1 (#52), I-2 (#53), J+K (#54), e a
rodada de revisão do Codex (#55, #56 e #57: um link pagável por conta, pagamento
de intenção cancelada vira pendência, dedupe da conciliação solta na falha,
vigência do painel decidida no servidor — PENDENCIAS L.1). Validação online
contra a produção: `tests/e2e/19-online-producao.mjs` (Access fechado de
novo no fim; nenhum service token restante). **Banco NÃO resetado** — o
reset final só depois da auditoria Codex/Jules. Regras novas que não se
desfazem sem contexto: `src/lib/vigencia.js` (RN-32-B), assinatura nasce
`pendente_pagamento`, `dispositivoId` de 5 dígitos + Preparar Player,
`aguardando_primeiro_sinal`, banco de horas: a geração só programa
(`vezes_banco`) e a liquidação abate o confirmado uma vez por hora fechada
(`banco_liquidado_em`, migration 090, 25/09/2026). Detalhe de H abaixo:
- Removidos do código executável (410 com motivo, tabelas ficam como
  histórico): programa de vendedores inteiro (`/vendedor/*`,
  `/admin/comissoes*`, `/admin/vendedores*`, `vendedores-repository.js`,
  `vendedor.html/.page.js`, `registrarComissaoSeHouver`), grade antiga de
  planos (`POST/PATCH /admin/planos*`, `nova-versao`, `planos-arquivados`,
  `/admin/beneficios*`, `beneficios-repository.js`, `planosRepo.criar/
  atualizar/vagaOcupada/definirBeneficios/listarArquivados`),
  `liberar-plano`, `/admin/custos-fixos*`, e ~1.100 linhas de renderers
  mortos do admin (+ CSS). Produção conferida antes: 0 vendedores, 0
  comissões, 0 contas com o papel.
- O que NÃO saiu (decisão do dono pendente): convites (`POST /admin/convites`
  ainda aprova candidatura antiga sem conta), `POST /admin/anunciantes`,
  `plano-administrativo` (ferramenta técnica com teste), textos de
  `beneficios` (só por SQL agora).
- e2e 02/06/07 reescritos pro fluxo atual (assinatura nasce
  `pendente_pagamento`; cortesia via `plano-administrativo`).
- **I parte 1 (polimento)** — `src/lib/vigencia.js` é a régua única de
  vigência (RN-32-B, último dia inclusivo em Matão): NUNCA comparar
  `new Date(data_expiracao)` com o relógio; usar `coberturaVigente`/
  `vigenteSql`. Cotação devolve `acao`; banco de horas: geração só programa,
  liquidação abate o confirmado (migration 090 — `criadaAgora` saiu); heartbeat só emite SSE em
  transição; job de benefícios notifica início/fim.

## Custo por exibição prevista + benefício por ciclo (24/09/2026, este agente)
Última alteração estrutural da rodada no modelo comercial — **ADR-018**;
depois disso, congelado salvo bug real.
- `ciclos_contratados` (migration 087): snapshot por ciclo pago (compra,
  renovação, troca), gravado em `san-checkout.js#aplicarCicloPago`, no
  webhook `plano_trocado`, em `POST /anunciantes/me/trocar-plano` e no pedido
  avulso legado. Leitura: `src/financeiro/ciclo-contratado.js#situacaoDoCusto`
  → `GET /anunciantes/:id/exibicoes` → `custoPrevisto`. Card "Custo por
  exibição prevista" (`painel.page.js#desenharCustoPrevisto`,
  `window.fmtMicroBRL` em config.js).
- Ciclos: `src/lib/ciclos.js` (`nomeDoCiclo`, `comNomeDeCiclo`) e
  `ROTULOS.ciclo` (layout.js). Créditos, resgate, fila da ficha, card Plano
  e Financeiro do cliente dizem "Prime · Semestral".
- Testes: `tests/custo-previsto.test.js`, `tests/ciclos-beneficio.test.js`;
  e2e 17 estendido (card, ciclos, diálogo de resgate), 07/11 atualizados,
  05 adaptado ao endereço em partes (D5).

## Decisões D1–D6 do dono (24/09/2026, este agente)
Continuação da rodada mobile. ADR-017; detalhe e achados classificados
(C1–C4 comerciais abertas, A1–A6) em `docs/PENDENCIAS.md`, "Decisões D1–D6
do dono e auditoria seguinte".
- **Data comercial** — `src/lib/fuso-comercial.js` (servidor) +
  `window.paredeSP`/`window.prazoBR` (`public/config.js`). Promoção e mídia
  própria. Migration 085 relê as janelas de promoção gravadas.
- **Endereço em partes** — `src/lib/endereco.js` (compõe `endereco`,
  valida, exibe) + `window.linhaEndereco`. Migration 086 (colunas +
  separação conservadora do legado). Formulários: cadastro, convite,
  perfil (`public/perfil.js`), `candidaturaCampoEndereco`
  (`public/candidatura-ponto.js`, usado por Meus pontos e modo anúncios).
  Pegadinha: `colunasDoEndereco` só devolve chave pro que veio no corpo;
  PATCH que manda uma parte só recompõe com a linha gravada.
- **Vantagem promocional** — `promocoesRepo.temVantagem/comVantagem`;
  `GET /promocoes/vigentes` devolve `itens[].temVantagem` e
  `ciclosComVantagem`; `cotacao.promocao.temVantagem`;
  `window.condicaoDaPromocao` monta a linha dos banners.
- **Sessão pública** — `GET /conta/sessao` + `window.carregarSessao`.
- **HTML sem transformação** — `src/lib/html-sem-transformacao.js`
  (`express.static` `setHeaders` + 404/500).

## Player V2 — integração definitiva (24/09/2026)
O dono RETOMOU o Player V2 com o pedido "INTEGRAÇÃO DEFINITIVA DO MOSTRAÍ COM
O MOSTRAÍ PLAYER" (77 seções). Fonte de verdade do protocolo: o CÓDIGO do
Player (`sancompany/Playlist.MostrAi`, main), depois `player-v2-contract.md`,
depois o checklist. Plano e tabela de divergências:
`docs/specs/2026-09-23-player-v2-backend.md`. Entregue (branch
`claude/busy-noether-hheir2`): migration 083 (aditiva; 081 e 082 são do ledger de créditos, de outros PRs), `src/player/`
(credencial, sinal, config, releases, tela-eventos), `src/lib/cofre.js`,
`src/lib/operacao-tela.js`, saúde única em `src/lib/status-tela.js`, admin
Rede → Ponto → Tela (ficha em 5 blocos, SSE `admin:true`), visão do dono
simplificada, V1 intacto. Regras em `docs/funcional.md` RN-58/59/60; operação
em `RUNBOOK.md` §6.1; o que falta em `docs/PENDENCIAS.md`, seção "Player V2".
**Não desfazer sem contexto:**
- Credencial só como hash; cofre (AES-GCM, chave do `SESSION_SECRET`) só
  para PIN, chave candidata e janela de repetição do token.
- `aparelho_id` (chave V1 em texto) ficou na 083 de propósito: a 084 zera
  depois de validar produção (rollback seguro).
- Regime `HORAS_24` (não `24_HOURS`): o Player usa esse nome.
- `played` nunca responde 400 por conteúdo (o Player põe em quarentena
  permanente) — status por item.
- Release só ativa com `assinatura_conferida_em` (CHECK no banco).
- Ponto "em operação" exige tela que já deu sinal (`primeiro_sinal_em`).

## Reestruturação do benefício dos pontos (24/09/2026, este agente)
Pedido do dono (69 seções): "SER PONTO DA MOSTRAÍ NÃO É UM PLANO". Decisão
no **ADR-016**. NÃO MEXER respeitado: Player V2, heartbeat, proof-of-play,
Tela API, OTA (só a SQL de elegibilidade LÊ `dispositivos.status/
aparelho_id/ultima_vez_online`).
- **Crédito mensal do ponto** — migration 082 + `src/creditos/ponto.js`:
  tipo `credito_mensal_ponto` no mesmo ledger, `ponto_id` + `competencia`,
  índice único (ponto, competência). Concedido por `scripts/conciliar.js`
  (job diário). Notificação + SSE `credits.updated`.
- **Prioridade pago × benefício** — `plano-administrativo.js`:
  `NIVEL_TIER`, `preverPagamento`, `aplicarPagamentoNaFila` (chamado por
  `san-checkout.js#aplicarCicloPago`), pago guardado em
  `anunciantes.plano_pago_guardado_id/_dias`, devolvido por
  `encerrarBeneficiosVencidos` e por `encerrar`. `/assinar` → 409 com
  `confirmacao` se há benefício em vigor; `confirmar-plano.page.js` mostra o
  diálogo. Resgate abaixo do pago em dia → 409 sem consumir crédito.
  `encerrarCoberturaVencida` deixa benefício com linha 'ativo' pra rotina de
  benefícios (antes apagaria o pago guardado e o programado).
- **Modelo antigo fora do fluxo ativo** (histórico preservado): apagados
  `src/pontos/comodato.js` e `planos-ponto-repository.js`; rotas de
  modalidade/repasse/troca/bônus → 410; `GET /planos-ponto` → 410 (era `[]`); ficha
  sem card Comodato; Contas sem coluna Comodato; Ofertas só 3 tiers;
  Financeiro sem aba Repasses; Visão geral sem custo de pontos; painel sem
  Recebimentos/bônus; convite sem escolha de modalidade; site com o texto
  novo. `/comodato.html` (jurídico) NÃO reescrito — PENDENCIAS §J.
- Testes: `tests/credito-ponto.test.js`, `tests/prioridade-planos.test.js`
  (matriz 3×3 + job diário), e2e `17-modelo-de-creditos.mjs` (varredura de
  texto antigo em admin/painel/site + diálogo de compra). e2e 16/17 precisam
  do servidor com `NODE_ENV=development` (LISTEN/NOTIFY do SSE).

## Rodada de responsividade/mobile do site público (24/09/2026, este agente)
Pedido do dono: rodada final de RESPONSIVIDADE do site público — sem
redesign, sem mexer em regra comercial, admin ou painel da conta. Detalhe
completo (R1–R16 corrigidos, T1–T5 textos/preço corrigidos com evidência,
D1–D5 achados que são decisão do dono) em `docs/PENDENCIAS.md`, seção
"Rodada de responsividade e experiência mobile do site público".
- **Onde mora:** `public/style.css` — o que é só do site público está no
  bloco final "SITE PÚBLICO — camada responsiva", com escopo
  `:where([data-layout="publico"], [data-layout="minimo"])` (especificidade
  zero, painel e admin não mudam). Componentes exclusivos do site (hero,
  banner, planos, FAQ, rede) foram editados no próprio lugar. Réguas: 600 /
  768 / 961 (menu) / 1280. Tokens novos: `--fab`, `--fab-margem`.
- **`public/layout.js`:** hambúrguer só nos layouts `publico` e `conta`
  (mínimo mostra o único botão); véu `#menuVeu` fecha ao tocar fora; Esc
  devolve foco; `body.menu-aberto` esconde o WhatsApp; rodapé virou
  `<nav class="footer-links">` (separador "·" é CSS). "Criar conta"/"Entrar"
  num grupo `.nav-acoes` (`display: contents` no desktop).
- **Achado T1 (preço):** `confirmar-plano.page.js` ignorava a promoção que o
  `POST /assinar` aplica (confirmação dizia R$ 672,30, cobrança R$ 597,60),
  e nunca mostrou crédito de comodato nem desconto de parceiro (ADR-014).
  Agora a tela só desenha a cotação do servidor —
  `GET /anunciantes/me/cotacao/:planoId` (`src/financeiro/cotacao.js`, mesmas
  funções da cobrança; teste em `tests/cotacao.test.js`). Quem mexer na regra
  de preço mexe em `valorMensalDaConta`/`condicaoVigente` e a cotação segue.
- **Como medir de novo:** o medidor e o roteiro de interação desta rodada
  ficaram fora do repositório (descartáveis, como manda o OPERATIONS.md);
  o método está descrito na seção da PENDENCIAS. Pegadinhas: rodar os
  testes com `NODE_ENV=test` (senão o LISTEN do SSE segura cada arquivo de
  teste aberto e o `npm test` "trava"); o Chromium do Playwright não usa o
  proxy do ambiente, então mapa do Google e ViaCEP aparecem quebrados no
  local — não é bug.

## Revisão da ficha de Conta do admin (23/09/2026, noite, este agente)
Pedido do dono (32 seções): revisar, corrigir e refinar Admin → Contas →
ficha da conta, sem reconstruir o admin. NÃO MEXER respeitado: Player,
heartbeat V2, Tela/Player API, OTA, Rede inteira, sidebar, Mídia Mostraí,
Ofertas. Decisão registrada no **ADR-015**.
- **Fonte única**: `GET /admin/anunciantes/:id/situacao`
  (`src/anunciantes/situacao.js`) decide tudo que a ficha mostra — origem do
  plano (`assinatura` / `beneficio_creditos` / `cortesia_legada` /
  `bonus_ponto` / `comodato`, regra em `plano-administrativo.js#
  origemDoDireito`, também usada na lista de Contas via `plano_origem`),
  fila Agora → Próximo → Depois, comodato por ponto + modalidade, pontos
  aprovados (reusa `meusPontosDaConta`) × solicitações em análise, selo
  "Dono de ponto" (≥ 1 ponto aprovado, nunca `papeis`), invariantes.
- **Ficha nova** (`public/admin/index.page.js`, seção "ficha da conta"):
  [Dados][Plano] / [Comodato?][Créditos e benefícios] / Criativos / Pontos? /
  Solicitações? / ações críticas. Conceder/Alterar/Cancelar plano SAÍRAM;
  só "Cancelar assinatura" (paga) ficou. "Definir/Alterar modalidade" no
  card Comodato (mesmo PATCH `/admin/pontos/:id`). Categoria antiga com
  sucessora/sugestões em um clique. Suspensão com confirmação "Entendi".
  Reatividade: `GET /admin/anunciantes/:id/eventos` (mesmo SSE do painel).
- **Créditos**: migration 081 (`creditos_ledger.nota_interna`); motivo
  obrigatório no servidor; 409 pra conta suspensa/excluída.
- **Motor de benefícios — 2 bugs reais corrigidos**: (1)
  `encerrarBeneficiosVencidos` zerava o plano PAGO de quem assinou por cima
  de um benefício (a linha 'ativo' ficava órfã) — agora só limpa a conta se
  ela ainda está naquele benefício; (2) `aplicarCicloPago` agora fecha o
  benefício 'ativo' como `substituido` na mesma transação. Rotas técnicas
  (`plano-administrativo`, `/encerrar`, `liberar-plano`) recusam mexer em
  benefício pago com créditos / benefício aberto.
- **"No ar"** usa `repository.planoVigenteId` (mesmo COALESCE do gerador):
  comercial vencido + Básico continua no ar pelo comodato.
- Testes: `tests/ficha-conta.test.js` (17 invariantes) e
  `tests/e2e/16-ficha-conta.mjs` (perfis A–K, reatividade, fluxos novos,
  celular; limpa o que cria). Suíte: 280/280.
- **Dado de produção NÃO alterado** — ver `docs/PENDENCIAS.md` §I (120
  créditos da conta 5 substituídos pela ficha antiga; ponto "SAntos unio"
  sem modalidade; categoria antiga).

## Auditoria forense + reconstrução do painel único em 6 fatias (23/09/2026, fim do dia)
Depois do dono PARAR a integração do Player V2 e pedir auditoria forense
("produção não corresponde ao escopo"), esta sessão entregou, cada item um
PR com squash-merge, deploy Northflank + purge Cloudflare verificados:
- **#31** bugs: Banco de Horas empilhando, resync chamando a mesma função N
  vezes, mensagem de erro acumulando, ponto duplicado "Bruno H Sanches"
  (migration 080: `pontos.candidatura_id` UNIQUE parcial + arquivamento
  auditável `arquivado_em`/`motivo_arquivamento`/`mesclado_em_ponto_id`).
- **#32 Fatia 1** Créditos e benefícios (`public/creditos.js`), modelo
  antigo de cupom/“3 indicados = grátis” removido.
- **#33 Fatia 2** Meus pontos (`public/meus-pontos.js`,
  `GET /anunciantes/me/meus-pontos`, `src/pontos/meus-pontos.js`); aprovar
  candidatura (/liberar) agora notifica + SSE; admin de telas emite
  `screen.updated`/`point.updated`; 404 com `Cache-Control: no-store`.
- **#34 Fatia 3** Meus criativos (`public/meus-criativos.js`,
  `GET /anunciantes/me/criativos`), substituição pelo cliente (`substitui`).
- **#35 Fatia 4** Financeiro (`public/financeiro-conta.js`,
  `GET /anunciantes/me/financeiro`, `src/conta/financeiro.js`).
- **#36 Fatia 5** grade única + resumo/alertas (`public/painel-resumo.js`),
  card Plano comercial; corrigidos ouvintes acumulados na Cobertura.
- **#37 Fatia 6** `ponto.html` → 301 pro painel; rotas antigas sem
  consumidor removidas.
e2e novos: `tests/e2e/12..15`. Player V2 continua SUSPENSO por ordem do
dono (contrato em sancompany/playlist.mostrai, docs/player-v2-*.md) — não
retomar sem pedido explícito. Pontos 1/2 de produção têm `anunciante_id`
NULL (origem não rastreável): não aparecem em "Meus pontos" de conta
nenhuma até o admin vincular (PATCH /admin/pontos/:id `anunciante_id`).

## Reconstrução do painel único + créditos — atualização 2 (23/09/2026, este agente, mesma sessão)
Continuação direta da seção abaixo ("Fases 1, 2 e 6"), depois do dono
mandar "faça o restante do pedido". Sub-fases fechadas nesta rodada, cada
uma PR própria, squash-merge em `main`, deploy Northflank verificado:

- **Fase 5 (reload → refresh) — PR #27, mergeado.** Dos 7
  `location.reload()` mapeados na auditoria, 4 eram o bug real (estado
  desatualizado até F5 depois de um POST bem-sucedido): `modos.js`
  (ativar modo anúncios, pedir modo ponto), `painel.page.js` (card "Quero
  ser um ponto"), `vendedor.page.js` (salvar Pix). Os outros 3 (logout do
  admin, "usar outra conta" no convite, refresh diário agendado do
  player) são reload LEGÍTIMO — sessão terminando ou manutenção agendada,
  não "estado desatualizado" — e não foram tocados.
- **Fase 3 (SSE entre instâncias) — PR #28, mergeado.** `src/lib/sse.js`
  só alcançava quem estava conectado na MESMA instância. Achado real: o
  serviço roda com `instances: 2` no Northflank (não numa instância só,
  como um comentário meu de uma rodada anterior desta sessão presumia sem
  conferir). Corrigido com Postgres LISTEN/NOTIFY (`src/db/connection-
  config.js`, novo, dividido com `pool.js`) — confirmado por WebSearch
  antes de escrever que a porta 5432 do pooler Supabase é "session mode"
  e suporta LISTEN/NOTIFY. Verificado com dois processos Node simulando
  as 2 instâncias: evento cruza de um pro outro só pelo banco.
  `public/eventos.js` (novo): cliente EventSource compartilhado
  (`window.ligarEventosDaConta`), resincroniza em `visibilitychange` e
  `online`. 3 emissores novos: candidatura aprovada/recusada
  (`application.updated`, `src/candidaturas/routes.js`), criativo
  aprovado/recusado (`creative.updated`, `src/admin/routes.js`), conta
  suspensa/reativada (`account.updated`, `src/anunciantes/routes.js`) —
  cada um também grava notificação. `credits.updated`/
  `plan.updated`/`point.updated`/`screen.updated`/`finance.updated`
  existem no cliente mas ainda sem emissor (fica pra quando o dashboard
  que os consome existir).
- **Hotfix — PR #29, mergeado, achado auditando o deploy da Fase 3.**
  `src/db/pool.js` não tinha `max` explícito — padrão do driver `pg` é
  10, e com `instances: 2` isso já bastava sozinho pra estourar o teto de
  15 conexões do Supavisor de sessão do Supabase de produção (erro FATAL
  real nos logs, `EMAXCONNSESSION`, ANTES até do deploy da Fase 3 — a
  conexão nova do LISTEN só piorava uma folga que já estava apertada).
  Corrigido com `max: 5` (2×5=10, sobra margem pro LISTEN + conciliar.js).
  Lição: `docs/erros/2026-09-23-pool-sem-teto-estourava-limite-do-supavisor.md`.
- **Fase 4, fatia 1 (sino de Atualizações) — PR #30, em revisão no
  momento deste registro.** A conta já recebia notificações desde a Fase
  1 mas não tinha como VER — sino + popover no cabeçalho compartilhado
  (`public/layout.js#navConta`), comportamento em `public/notificacoes.js`
  (novo): lista, marcar lida (otimista), marcar todas, ligado a
  `notification.created` via SSE (badge sobe sem F5). Verificado com
  Playwright real, desktop e mobile.

**Fase 4 (o resto — o dashboard único de verdade) ainda não começou.**
É a fatia grande de verdade: unificar `painel.html`/`.page.js` e
`ponto.html`/`.page.js` num só, com Resumo compacto, o card "Plano
comercial + Créditos e benefícios" (com o preview agora→depois→ao
terminar e o resgate de créditos — hoje só o backend existe, `GET/POST
/anunciantes/me/creditos*`, sem UI nenhuma consumindo), Performance,
Cobertura (reusar o card de ponto do admin), Meus criativos unificado,
Meus pontos unificado (candidatura+ponto+tela na mesma linha do tempo,
nunca duplicado), Financeiro unificado. Cada peça é grande o bastante pra
ser sua própria fatia/PR — não tentar de uma vez.

**Fase 7 (testes obrigatórios) e Fase 8 (checklist manual de 16 cenários +
autorrevisão + relatório final) continuam não iniciadas** — fazem mais
sentido depois que a Fase 4 tiver algo substancial pra testar de ponta a
ponta.

## Reconstrução do painel único + créditos — Fases 1, 2 e 6 mergeadas; 3-5/7/8 em aberto (23/09/2026, este agente)
Pedido gigante do dono (mensagem única, ~40 tópicos): reconstrução estrutural
completa do painel da conta (unificar anunciante+ponto num dashboard só,
modelo de créditos/benefícios por indicação e concessão administrativa, SSE
pra eliminar F5 em todo o site, correção do bug intermitente do admin).
Branch `claude/busy-noether-hheir2` (a designada desta sessão — o trabalho
tinha sido feito por engano em `claude/painel-unico-creditos`, mesmo
conteúdo, replicado pra branch certa antes do PR). PR #25, squash-merge em
`main` (`327881c`), deploy Northflank confirmado (`/health` ok, build+
rollout COMPLETED). **Só as Fases 1, 2 e 6 do pedido foram entregues nesta
sessão — é um pedido grande demais pra uma sessão só sem virar
implementação pela metade; o resto fica documentado abaixo pro próximo
agente continuar.**

**Entregue (mergeado, em produção):**
- **Migration 079**: `creditos_ledger` (ledger imutável, saldo = SOMA,
  idempotente por `cobranca_confirmada_id`, backfill de `indicacoes_pagas`);
  `planos_administrativos` ganha `status` (agendado/ativo/encerrado, trava
  de no-máximo-um-ativo/agendado por conta), `plano_anterior_valido_ate`,
  `origem`, `ledger_id`; tabela `notificacoes` (central de atualizações da
  conta).
- **`src/creditos/`** (novo módulo): `regras.js` (3/7/10 créditos por mês,
  estendido aos 4 ciclos), `repository.js` (ledger), `notificacoes.js`
  (central + emissão SSE), `routes.js` (auto-atendimento + admin),
  `eventos-routes.js` (`GET /conta/eventos`, SSE).
- **`src/lib/sse.js`**: event bus in-memory por conta (`Map<contaId,
  Set<res>>`), `limite:` documentado — upgrade pra Postgres LISTEN/NOTIFY
  se precisar de mais de uma instância (hoje `instances:2` no Northflank,
  **isso é uma limitação real não resolvida** — evento emitido na instância
  A não chega em quem está conectado na B; só funciona hoje por
  coincidência/sorte de roteamento, não por design. Documentar antes de
  built any UI que dependa de tempo real).
- **`src/financeiro/plano-administrativo.js`**: `resgatarOuConcederBeneficio`/
  `ativarBeneficiosAgendados`/`encerrarBeneficiosVencidos` — ciclo pago em
  curso nunca é interrompido nem cobrado 2x; ao terminar sem nada agendado,
  a conta volta pra "sem plano", nunca gera cobrança sozinha. **Limite
  documentado no código**: pausar/retomar a assinatura de VERDADE no San
  Checkout exigiria um contrato que este projeto não tem lido na fonte
  (`docs/erros/2026-09-14-contrato-do-checkout-suposto-em-vez-de-lido.md`)
  — por isso o desenho usa `cancelarAssinatura` (já provado) em vez de
  pausar/resumir. Se o dono confirmar que o Checkout tem um contrato de
  pausa real, vale revisar esse desenho.
- **`src/indicacoes/repository.js`**: `buscarPlanoAtivoDoTier` ganhou
  `ORDER BY id` (bug real, não-determinístico antes).
- **Bug do admin corrigido na raiz**: `pegar()` (`public/admin/index.page.js`)
  não conferia `response.ok` — ver
  `docs/erros/2026-09-23-pegar-nao-conferia-status-http.md`. Ganhou retry
  curto (1x) pra falha transitória (rede/5xx/429), nunca pra 401/403/404.
- **Admin, Central de Contas**: nova seção "Créditos" na ficha (saldo,
  benefício agendado, histórico, botão "Conceder créditos" → modal
  quantidade+motivo → `POST /admin/anunciantes/:id/creditos/conceder`).
  "Alterar/Conceder plano" (a rota antiga, direto) continua existindo como
  caminho técnico — não mais o fluxo comercial normal.
- Testes: `tests/creditos.test.js` (14, novo) + 8 arquivos de teste
  existentes ajustados (limpeza de `notificacoes`/`creditos_ledger` no
  `apagarConta`). Suíte inteira: **249/249**, `npm run check` limpo (16
  avisos de lint, baseline pré-existente).
- **Achado no caminho, não é bug do meu código**: a `DATABASE_URL` não é
  exportada por padrão no shell desta sessão — setar sempre
  (`set -a && source .env && set +a`) antes de `npm test`/`node
  src/server.js`, senão a primeira query de qualquer teste falha com "no
  PostgreSQL user name specified in startup packet" (fácil de confundir
  com bug real — não é, é ambiente).

**NÃO entregue nesta sessão — fica pro próximo agente, na ordem do pedido
original do dono:**
- **Fase 3 (SSE, incompleta)**: só o backend existe (event bus + endpoint +
  3 eventos emitidos: `payment.updated`/`credits.updated`/
  `notification.created`). Faltam: cliente `EventSource` no frontend
  (reconexão com backoff, resync em `visibilitychange`/`online`), e os
  eventos que faltam emitir (`application.updated` na aprovação/recusa de
  candidatura, `point.updated`/`screen.updated` em mudança de status de
  ponto/tela, `plan.updated` em troca/cancelamento de plano, `account.updated`
  em suspensão/reativação). **Antes de emitir mais eventos, resolver a
  limitação de 2 instâncias acima** (ou aceitar e documentar que SSE só
  funciona parcialmente até resolver).
- **Fase 4 (a maior, não iniciada)**: dashboard único da conta — unificar
  `public/anunciante/painel.html`/`.page.js` e `ponto.html`/`.page.js` num
  só, com os módulos condicionais do pedido original (Resumo, Plano
  comercial, Créditos e benefícios — UI de resgate com preview
  agora→depois→ao terminar ainda não existe, só o backend —, Performance,
  Cobertura, Meus criativos, Meus pontos, Financeiro). Esta é a fatia que
  vale abrir com `san-co:construir` (auditoria de verdade antes de
  escrever) e fatiar em várias sessões — não tentar de uma vez.
- **Fase 5**: os 7 `location.reload()` mapeados na auditoria original
  seguem intactos (`public/admin/index.page.js:1050` — logout, provavelmente
  fica; `public/convite.page.js:84`; `public/player.page.js:656`;
  `public/anunciante/vendedor.page.js:35`; `public/anunciante/painel.page.js:236`;
  `public/modos.js:168,202`). Nenhum foi tocado.
- **Fase 7**: faltam os testes de INTERFACE (sem F5), ADMIN (cold start,
  retry seguro — a mudança da Fase 2 não ganhou teste automatizado, só
  smoke manual) e SSE (isolamento entre contas, reconexão) do pedido
  original.
- **Fase 8**: checklist manual de 16 cenários e autorrevisão final do
  pedido original — não rodados (não fazia sentido sem a Fase 4 existir).

**Se o dono perguntar "cadê o resto do pedido gigante"**: está tudo listado
acima, section por section, na ordem que ele mesmo deu. Nada foi abandonado
silenciosamente — foi uma decisão deliberada de entregar uma fatia completa
e testada (backend + admin) em vez de um dashboard pela metade.

## Roteiros e2e de navegador em dia (23/09/2026, este agente)
`tests/e2e/03`, `05` e `06` foram reescritos pro fluxo de hoje (as falhas
eram anteriores ao PR #22: vendedor, custos, "Marcar parceiro", candidaturas
em tabela e o card "Horas entregues no mês" já não existiam). 03 a 09 passam
com `falhas: 0` depois de `tests/e2e/reset-db.sh` — rode o reset antes de
CADA roteiro (repetem e-mails). O 09 ainda sai com código 1 só pelos 2 erros
de console do upload de foto sem Supabase, que ele mesmo espera.
- `reset-db.sh` agora apaga o plano de fixture `plano-teste-e2e-rede` (do
  09): ativo no catálogo, ele fazia `buscarPlanoAtivoDoTier` (`LIMIT 1` sem
  `ORDER BY`) devolver o plano errado nos testes de unidade rodados depois.
- O 05 responde pela ViaCEP (`route.fulfill`) e espera a busca do CEP
  terminar antes de digitar a rua — a resposta sobrescreve rua/bairro.

## Polimento visual final do admin, V1 (23/09/2026, este agente)
Pedido do dono: última rodada universal de acabamento visual do admin antes
da V1 — sem regra comercial, cálculo, permissão, schema ou framework novos.
Detalhe completo em `docs/PENDENCIAS.md`, seção "Polimento visual final do
admin (V1)".

- **Onde mora o sistema:** `public/admin/index.css` foi reescrito inteiro,
  em ordem (tokens → casca → cabeçalho → botões → campos → seleção →
  painéis → tabelas → vazios → modal → páginas). Não redefinir peça
  compartilhada dentro de classe de página. Helpers novos em
  `public/admin/index.page.js`: `cardEntidade`, `fichaCabecalho`,
  `enderecoFicha`, `segmentado`, `alternar`, `migalha`, `vazio`,
  `plural`, `pct`, `humanizarPlanoId`/`nomePlanoOuId` (nunca mostrar slug de
  plano), `ajustarFotos` (logo quadrado vira `contain`).
- **Upload:** todo botão de escolher arquivo é `<button
  data-escolher-arquivo="idDoInput">` (um ouvinte delegado abre o input).
  `<label for>` não recebe foco — não voltar pra ele.
- **Compartilhado com o site:** `.ponto-card.com-corpo` (card com corpo:
  admin + "Meus endereços"), `.foto-contida`, `.form-bloco`, `.btn.mini`,
  `.btn.perigo-sutil` e o widget de horário (`.horario-dia` em grade: dia
  fechado DESABILITA os campos, não esconde) estão em `public/style.css`.
  `candidatura-ponto.js` ganhou `candidaturaBloco` e
  `candidaturaAjustarFoto` (globais no `biome.json`);
  `candidaturaCampoHorario()` não traz mais o título — quem chama põe o bloco.
- **Backend (só correção de dado):** `listarPorPonto` passou a devolver as
  margens da safe area (o admin mostrava 0 depois de recarregar); "Novas
  contas" da Visão geral exclui a conta própria. Um teste novo pra cada, em
  `tests/integridade-admin.test.js`.
- **Pegadinha de teste local:** os 2 testes `ocupacaoPorPonto` e
  `condicaoVigente` falham se o banco local tiver dado de demonstração
  (pontos/promoções semeados); com o banco limpo passam 235/235.
- **Follow-up da revisão independente (PR seguinte ao #22):** divisória
  das tabelas de capacidade marcada por classe (`td.grupo-inicio`), não por
  `nth-child` — as duas tabelas têm colunas diferentes; ordenar/filtrar
  devolve `aria-expanded="false"` ao botão do detalhe; `copiarTexto()` no
  lugar de `navigator.clipboard?.writeText(...).then` (quebrava sem a API);
  `tests/e2e/09-rede-redesenho.mjs` atualizado pra marcação nova (roda com
  `PW_CHROME=/opt/pw-browsers/chromium`; os 2 erros de console do upload de
  foto sem Supabase são esperados e anteriores a esta rodada).

## Correção cirúrgica de Rede: candidatura, CEP/bairro, safe area (23/09/2026, este agente)
Pedido explícito do dono, separado da reconstrução de Contas acima: "NÃO
quero redesenhar Rede... só 3 correções funcionais". Rede está congelada
pra V1 depois deste round — o resto visual fica pra uma rodada universal
futura.

- **Confirmação de candidatura**: `public/anunciante/ponto.page.js`, "+
  Cadastrar outro endereço" — a mensagem de sucesso (`msg`) morava DENTRO do
  form que a linha seguinte escondia (`candidaturaRaiz.hidden = true`);
  ninguém via. Agora um elemento próprio, fora do form
  (`#msgNovoEnderecoConfirma`, `public/anunciante/ponto.html`), mostra a
  confirmação depois do form fechar.
- **"Meus endereços" mostra candidaturas pendentes**: rota nova `GET
  /anunciantes/me/pontos/candidaturas` (`src/pontos/routes.js`, repositório
  `candidaturasRepo.listarAbertasPorConta`) lista as candidaturas em aberto
  da conta; `carregarPontos()` funde com os pontos de verdade, badge "Em
  análise". Sem FK entre candidatura e ponto (como já era) — a candidatura
  só some da lista quando o admin aprova (status sai de 'nova'/'em_contato'),
  sem exibição duplicada.
- **Bloqueio de duplicata corrigido pra ser por ENDEREÇO**: achado real —
  `POST /anunciantes/me/pontos` e `POST /conta/modos/:papel/pedir` bloqueavam
  QUALQUER segundo endereço enquanto o primeiro estivesse em análise, mesmo
  sendo lugares diferentes (dono de duas lojas não conseguia candidatar a
  segunda). Agora compara `endereco`+`cep` (case/espaço insensível) da MESMA
  conta; mensagem `"Já existe uma solicitação em análise para este
  endereço"`.
- **CEP → Rua/Bairro**: `public/formulario.js#ligarCep()` concatenava
  `bairro` dentro do campo Rua (`"Avenida X, Bairro Y"`) mesmo com o campo
  `bairro` dedicado já existindo no formulário canônico de candidatura
  (`public/candidatura-ponto.js`, de uma rodada anterior — nunca tinha sido
  ligado). Agora preenche os dois campos separados; campo que a ViaCEP não
  devolve fica vazio, nunca inventado.
- **Safe area (margens da tela)**: os 4 inputs (`public/admin/index.page.js`,
  card de Telas) só tinham `title=` (tooltip) distinguindo Superior/Direita/
  Inferior/Esquerda — confuso, sem rótulo visível. Agora cada um tem
  `<label>` visível, mais uma linha curta "1 vmin = 1% do menor lado da área
  visível da tela". Unidade (vmin), `step=0.5` (decimais) e `min=0` já
  existiam; mapeamento pro player conferido sem inversão (`superior→top`,
  `direita→right`, `inferior→bottom`, `esquerda→left`,
  `public/player.css`/`player.page.js`).
- Teste novo: `tests/rede-correcao-cirurgica.test.js` (bloqueio por endereço,
  listagem de candidaturas abertas). `tests/e2e/09-rede-redesenho.mjs`
  corrigido: apontava pra elementos aposentados por uma rodada anterior
  (`#cp_fotoNome`/`.campo-foto` → `[data-foto-legenda]`/`[data-campo-foto]`
  do formulário canônico) — achado ao rodar, não causado por este round.
  Suíte 206/206, `npm run check` limpo.

## Correção do modelo de domínio: comodato × plano comercial separados + suspensão só manual (23/09/2026, este agente)
Feedback do dono sobre a reconstrução de Contas acima, em 3 pontos + 1
decisão maior (dele e do GPT, "correção do modelo de domínio, não de Contas").
Branch `claude/wonderful-hypatia-i7y4xx`. Ver `docs/PENDENCIAS.md` (raiz —
sem seção nova, correção direta nas RN existentes de `docs/funcional.md`,
RN-32/RN-35/RN-32-A) e `docs/api.md` (rotas `/anunciantes/me`,
`/admin/anunciantes/:id/plano[-administrativo[/encerrar]]`).

- **Migration 077** (renumerada de 076 — colisão com a `076_horario_operacional_da_tela.sql` de outra rodada, mesmo dia; ver nota de merge em `docs/PENDENCIAS.md`) — `anunciantes.comodato_plano_id` (Inicial/Básico),
  independente de `plano_id` (agora SÓ comercial: Essencial/Pro/Prime, pago
  ou cortesia) de vez. Migração de dado em 3 passos, sem chute: deriva do
  ponto vivo pra todo mundo (via `planos_ponto.plano_incluido_id`, o de
  maior `ordem`); COALESCE pro `plano_id` antigo só nas contas órfãs
  (`cortesia_motivo='comodato'` sem ponto — caso synthetic, não achado em
  produção); limpa o slot comercial dessas órfãs depois. `sincronizarComodato`
  (`src/pontos/comodato.js`) recalcula o campo toda vez que a modalidade de
  um ponto muda — mesmo padrão "melhor, não soma" do `credito_comodato_mensal`.
- **Regra nova, centralizada em `comodato.bloqueiaPlanoComercial(contaId)`**
  (lê `planos_ponto.permite_assinar`, campo que já existia desde a 049):
  Inicial bloqueia comprar/receber plano comercial (o sistema pede pra trocar
  a modalidade pra Básico antes — sem conversão automática escondida); Básico
  libera; sem ponto nenhum não bloqueia. Checado em 5 lugares: `/assinar`
  self-service, concessão administrativa, `liberar-plano` legado, upgrade por
  indicação, resgate de bônus.
- **`plano-administrativo.js#encerrar()`** simplificado: encerra só o slot
  comercial. Comodato NUNCA é tocado — nem por cancelamento de cortesia, nem
  por cancelamento de assinatura paga. ("Não 'volta'; ele nunca deveria ter
  desaparecido" — a frase do dono, literal.)
- **Suspensão automática removida.** `conciliacao.js#encerrarCoberturaVencida`
  (renomeada de `suspenderCoberturaVencida`) agora chama o mesmo `encerrar()`
  do botão manual, com `motivo:'vencido'` (migration 078 amplia o CHECK de
  `encerrado_motivo`) em vez de marcar `suspenso=true`. Suspensão automática
  sobrevive só em `cobranca_contestada` (chargeback, obrigação contratual do
  San Checkout) e no direito de arrependimento (o próprio titular pedindo) —
  os dois não são "cobertura só venceu", são caso à parte, e ficaram como
  estavam.
- **Blast radius do `plano_id` virar só comercial** — corrigido com
  `anunciantesRepo.planoEfetivoId(conta) = plano_id || comodato_plano_id`,
  aplicado em ~15 pontos: elegibilidade de playlist
  (`playlist/gerador.js`), ocupação (`pontos/repository.js` ×4,
  `midias/repository.js`), upload/limite de criativo, pontos-disponíveis,
  dashboard do painel (`public/anunciante/painel.page.js` — **o mais crítico:
  sem esse fix o gate de bloqueio do painel escondia o autoanúncio de quem só
  tem Básico**), exibições.
- **Admin** (`public/admin/index.page.js`): ficha mostra Comodato e Plano
  comercial como blocos de fato independentes (lê `comodato_plano_id` direto,
  sem inferir de `plano_id`); texto do modal de cancelar cortesia não promete
  mais "o comodato volta"; resumo da Visão Geral fala "plano(s) encerrado(s)
  por cobertura vencida" em vez de "suspensa(s)".
- **Texto legal (Termos §6, Política de Privacidade — programa de Vendedor)
  marcado como pendência**, não editado — `docs/PENDENCIAS.md`, seção H. O
  dono decide a redação; é o pedido dele explícito nesta rodada.
- Testes: `tests/contas-reconstrucao.test.js` (+7 novos/reescritos) e
  `tests/indicacoes.test.js` (+1). Suíte 204/204, `npm run check` limpo (15
  avisos pré-existentes, nenhum novo).
- **Próximo, mesma sessão, pedido explícito do dono:** correção cirúrgica em
  Rede (candidatura, CEP/bairro, safe area) — ver seção logo abaixo assim que
  existir, e `docs/PENDENCIAS.md` se ficar algo em aberto.

## Revisão final da Visão geral do admin + fluxos internos (23/09/2026, outro agente, mergeada nesta branch)
Pedido do dono (17 seções): fechar a V1 do ADMIN com revisão estrutural da
Visão geral (2 colunas, muito mais compacta) e dos fluxos que ela abre.
Detalhe completo em `docs/PENDENCIAS.md` (seção "Revisão final da Visão
geral e fluxos internos — 23/09/2026", final do arquivo) — resumo aqui:

- **Régua única de status de tela** (migration 074, `src/lib/status-tela.js`):
  `modo_horario` (`ponto`/`24h`/`personalizado`) por tela, `horario_semanal`
  próprio no modo personalizado (editável na ficha do ponto). Substitui a
  checagem fixa "2h sem heartbeat" nas 2 telas do ADMIN (não tocou as 2
  cópias em `public/anunciante/painel.page.js`, fora de escopo desta
  rodada). Player manda `{erro}` no heartbeat quando algo real falha.
- **MRR corrigido**: `src/admin/routes.js#agregarReceitaPorCiclo` chama
  `valorMensalDaConta()` por conta (a mesma função da cobrança real) em vez
  de somar `planos.valor_mensal` cru — promoção travada, desconto de
  parceiro e crédito de comodato agora entram na conta.
- **Comissão de vendedor saiu** do card financeiro da Visão geral e da aba
  da Central Financeira (fica só Cobranças/Repasses/Trocas/Devoluções) —
  backend/tabela/Contas intactos, só parou de somar/aparecer aqui.
- **Financeiro virou 1 card** (receita recorrente + recebido no mês +
  conciliação discreta + pendências agregadas), Mensagens ganhou abas
  Pendentes/Histórico, Pendências operacionais caiu de 8 pra 4 cards,
  indicadores renomeados (Novas contas / Conversão cadastro → pagamento /
  Alcance estimado), "Pontos por status" virou resumo de uma linha.
  Todo módulo `oculto: true` (Financeiro/Mensagens/Aprovação/Vendedores)
  ganhou link "← Visão geral".
- **Layout final**: `.visao-geral-colunas` (2 colunas >900px, empilha
  sozinho abaixo disso).
- **Bug corrigido** (já reportado antes, ver rodada de integridade abaixo):
  ponto sem tela inflava ocupação comercial — `ocupacaoPorPonto`
  (`src/midias/repository.js`) agora só soma `segundos_por_hora` de ponto
  `em_operacao`.
- `npm run check`: 204/204 testes, lint/format limpos (só os 3 avisos
  antigos). Testado no navegador via Playwright headless (login, Visão
  geral com/sem dado, Mensagens, Central Financeira, editor de horário da
  tela salvando de verdade) — screenshots em desktop 1400px e mobile
  420px, sem overflow, sem erro de console novo.
- **Fora de escopo, de propósito**: `painel.page.js` do anunciante não foi
  tocado; "Recebido no mês" não mudou de nome no backend (`receitaConfirmadaMes`),
  só o rótulo na UI.

## Reconstrução final de Contas + Categorias (23/09/2026, este agente)
Pedido do dono (63 partes): toda conta já pode anunciar; Central de Contas
e ficha única; plano administrativo como benefício; criativos e pontos na
ficha; suspensão que tira acesso; Vendedor/Parceiro fora da experiência;
taxonomia de categorias consolidada. Depois disso o dono faz outra revisão
manual do admin — **não continuar mexendo em outras telas.**

- **Migration 074** (categorias): coluna `canonica_id`; 31 fusões de
  sinônimo/concorrente direto (ex.: Pousada→Hotel / Pousada, Casa de
  carnes→Açougue / Casa de carnes, Sementes/Fertilizantes/Defensivos→Insumos
  agrícolas). A absorvida vira legado + fora do cadastro, contas/pontos são
  reapontados (fecha falso-negativo de concorrência), nome vira alias. 17
  renomes pra clareza, aliases novos. Tudo por NOME e no-op se a linha não
  existir; renome só se o nome novo estiver livre (produção pode ter
  diferido do dev). 229→198 ativas. As 22 legadas da 067 continuam sem
  mapeamento automático (ambíguas — de propósito).
- **Migration 075**: `planos_administrativos` (histórico de benefício;
  estado vigente continua em `anunciantes`) + `criativos.status` aceita
  `retirado` + `criativos.substitui_criativo_id`.
- **Plano administrativo** (`src/financeiro/plano-administrativo.js` +
  rotas em financeiro/routes.js): cortesia, nunca cobrança; assinatura
  paga ativa é cancelada antes pela lógica existente (502 = nada muda);
  encerrar devolve o plano do comodato se houver ponto. `data_expiracao` é
  `date` — a validade trafega como string 'AAAA-MM-DD' (Date do JS às
  23:59 BRT gravava um dia a mais). `liberar-plano` ficou legado.
- **Suspensão**: login recusa conta suspensa (403) e
  `derrubarSessaoSuspensa` (anunciantes/routes.js, montado em server.js)
  derruba sessão aberta. Ponto físico do dono suspenso segue tocando (TV
  autentica por aparelho). Antes, suspensa só não conseguia comprar.
  Efeito colateral consciente: conta auto-suspensa (cobrança falhou /
  cobertura venceu) também não entra mais — já não conseguia assinar antes.
- **Criativos**: teto de cadastro do admin = 3 (`CRIATIVOS_POR_CONTA`);
  quantos rodam = limite do plano (gerador). Substituir sobe B em análise
  apontando pra A; aprovar B retira A (PATCH /admin/criativos/:id, vale
  também pela fila global). Retirar/colocar no ar = status `retirado` ⇄
  `aprovado` (voltar do retirado não reenvia e-mail de "no ar").
- **Vendedor aposentado**: `ativar-vendedor` 410; `liberarPapelNaConta`
  ignora 'vendedor'; convite novo não aceita o papel e o antigo é filtrado;
  cupom de vendedor não vale no cadastro (PT- de ponto segue);
  `registrarComissaoSeHouver` desligado por `COMISSAO_DE_VENDEDOR_ATIVA =
  false` (nenhuma comissão nova, nem de renovação). Tabelas/histórico e a
  fila oculta de Comissões (pagamento do que já existe) intactos.
  `/anunciante/vendedor.html` → 301 pro painel. Card "Vendedor parceiro" e
  "Quer indicar?" saíram da home; FAQ de planos sem "Vendas".
  **Pendente do dono**: termos-de-uso §6 e política de privacidade ainda
  descrevem o programa de vendedores (texto legal — não mexido).
- **Parceiro**: selo/filtro/status saíram de toda UI (admin, painel,
  perfil). O desconto de parceiro em `san-checkout.js` continua valendo
  pra quem já é parceiro (dado preservado, cobrança não mexida).
- **Admin**: `abrirModal`/`confirmarModal` (<dialog> nativo) substituem
  prompt/confirm nos fluxos de Contas/Categorias e no Reprovar da fila
  global. Conta interna (`conta_propria`) fora da Central de Contas.
- Testes: `tests/contas-reconstrucao.test.js` (14). Suíte 198/198.

## Reconstrução de Ofertas/Promoções (23/09/2026, agente anterior)
Pedido do dono: reconstrução visual e funcional completa de Ofertas
(Preços + Promoções), admin e site público. Requisito explícito mais
importante: parar de segmentar promoção por sessão ("logado × deslogado")
e passar a segmentar por ELEGIBILIDADE COMERCIAL (novos usuários / já
assinam / todos), calculada a partir do estado real da conta, não de ter
sessão aberta.

**Em uma linha cada:**
- Migration 073 (aditiva): `promocoes` ganha `publico_elegivel`
  (`novos`/`assinantes`/`todos`), `formato_midia`
  (`horizontal`/`quadrado`/`vertical`) e `status`
  (`rascunho`/`ativa`/`encerrada`, backfill a partir do antigo `ativa`).
  `mostrar_logados`/`mostrar_admin`/`ativa` continuam na tabela (nunca se
  apaga coluna sem permissão explícita), só pararam de ser lidos/escritos.
- **Elegibilidade** (`src/financeiro/promocoes-repository.js`):
  `temPlanoAtivo(conta)` reusa o mesmo predicado já usado em
  `planos-repository.js` (`plano_id` + não suspensa + não excluída + sem
  `data_expiracao` vencida); `jaAssinouAntes` olha
  `cobrancas_confirmadas`. `GET /promocoes/vigentes` (pública) monta o
  estado a partir de `req.session.anuncianteId` quando existir — sem
  sessão = tratado como "novo" (mesma regra de visitante). `condicaoVigente`
  (motor de preço real da assinatura, `POST /anunciantes/:id/assinar`)
  também passou a receber o estado comercial — sem isso, o preço cobrado
  de verdade podia ser mais generoso do que a elegibilidade permitia
  mesmo com a vitrine já filtrando certo. **Achado no caminho**: o resumo
  de promoção ativa da Visão Geral do admin usava a MESMA rota pública —
  como sessão de admin nunca é sessão de anunciante, isso escondia
  promoção "só assinantes" do próprio admin. Corrigido com rota própria
  (`GET /admin/ofertas/promocoes-vigentes`, sem filtro de elegibilidade).
- **Upload de imagem da promoção**: `POST
  /admin/ofertas/promocoes/:id/imagem`, mesmo padrão do avatar
  (`POST /anunciantes/me/foto` — Supabase Storage direto, sem ffmpeg).
  Promoção salva primeiro (JSON), imagem sobe depois num segundo POST
  multipart — mesma convenção de "Ajustar mídia" em Mídia Mostraí.
- **Admin > Preços**: grade 3 colunas fixas (era `auto-fit`/`minmax`, que
  deixava vazio nas laterais em telas largas), ciclos em grade 2×2 dentro
  do card (era 1 coluna de 4 caixas empilhadas), comodato isolado num
  painel com fundo próprio. Textos explicativos redundantes removidos.
- **Admin > Promoções**: formulário reescrito em blocos (Identidade,
  Mídia, Janela de compra, Condições, Produtos e ciclos, Exibição).
  Formato de mídia por 3 botões visuais (proporção de verdade, não
  `<select>`); "Mostrar na página de Planos" fica obrigatório e desabilitado
  quando há produto/ciclo participando; status vira 3 pills
  (Rascunho/Ativa/Encerrada) no lugar do checkbox solto "ativa". Listagem
  virou cards (`.promo-card`) em vez de tabela crua.
- **Achado e corrigido (bug real, não só polimento)**: as pills de rádio
  novas (elegibilidade/status) primeiro saíram completamente sobrepostas —
  `.chip-check input` não tinha o reset de `width`/`padding` que
  `.benef-check input` já tinha (documentado ali: dentro de um
  `<form class="card">`, `.card input { width:100%; padding:11px }`
  global estica qualquer input esquecido). Corrigido com o mesmo reset.
- **Achado e corrigido (bug real de CSP)**: a primeira versão do banner
  com imagem de fundo usava `style="background-image:url(...)"` inline —
  a CSP (`style-src 'self'`, sem `unsafe-inline`) bloqueia isso em
  silêncio (o atributo aparece no DOM, o navegador nunca aplica a regra).
  Corrigido trocando por um `<img>` de verdade, absoluto atrás do texto
  (`img-src` já libera o storage das mídias) — sem tocar a CSP.
- **Site público**: banner da promoção saiu de "card quadrado com imagem
  ao lado" (fora do fluxo, abaixo do hero) pra banner de largura cheia
  ACIMA do hero, com degradê de marca (ou a imagem de fundo, se formato
  horizontal). Planos ganhou o mesmo banner no topo (camada 1) além da
  aplicação por célula que já existia (camada 2). Painel logado: bloco
  simplificado — mostra a primeira promoção vigente (já filtrada por
  elegibilidade no servidor), sem filtro próprio de superfície.
- Achado testando em mobile: `.promo-matriz` (tabela produto × ciclo) sem
  `.rolagem` ao redor causava overflow horizontal da PÁGINA inteira em
  390px — corrigido envolvendo a tabela, mesmo padrão de toda tabela do
  admin.

**Deliberadamente não testado de ponta a ponta**: upload real de imagem
pro Supabase Storage — `SUPABASE_URL` não tem valor real neste ambiente
(mesma limitação já documentada na rodada de Mídia Mostraí). Rota
verificada até o ponto de chamar `supabase.storage.upload` (erro
esperado de credencial ausente, não erro de lógica); o mecanismo é cópia
literal do upload de avatar, que já funciona em produção.

**Verificado:** `npm run check` (184/184, 15 avisos de lint já
conhecidos), 11 testes novos de elegibilidade comercial
(`tests/promocoes-elegibilidade.test.js`), Playwright manual (admin
desktop/tablet/mobile — Preços, criar/editar promoção com todos os
blocos, listagem em cards, Visão Geral; site público Home/Planos
desktop/mobile, sem promoção e com promoção, com/sem imagem de fundo).

## Rodada de integridade do admin (23/09/2026, este agente)
Correção transversal, sem redesign. Próxima etapa definida pelo dono:
revisão manual tela por tela, começando pela Visão geral — NÃO continuar
reorganizando.

**Corrigido:** contador "ponto(s) candidatos aguardando triagem" contava
ponto `a_instalar` (fila `pontos` herdada do status `lead`) — saiu; badge de
Rede agora é só candidatura. Resumo operacional fixo na Visão geral (8
filas, zero neutro, "—" se não carregou). `filas.notas` saiu (contava todo
pagamento). Inicial/Básico voltaram à UI em Ofertas (somente leitura,
`GET /admin/ofertas/comodato`). `% comodato` aposentado (UI + cálculo).
Crédito de R$ 50 do Básico vale também no Essencial. `aplicarCicloPago`
agora limpa `plano_cortesia`/`cortesia_motivo` (paying customer ficava como
cortesia e o pago podia ser sobrescrito pelo Básico). Régua 80/20 única em
`src/lib/capacidade.js`, usada por Mídia Mostraí e Visão geral. Contas separa
comodato de plano comercial. Migration 072: textos das modalidades de
comodato (guardada — só troca texto ainda igual ao semeado).

**Aberto, pra revisão tela a tela (não corrigido de propósito):** Básico +
plano pago não coexistem como direitos separados (um `plano_id` só);
Inicial "só o próprio ponto" não é amarrado pelo motor; alerta de tela sem
sinal ignora horário do ponto (nunca implementado); banco de horas sem tela
no admin (alerta ficou sem link); trocas `pendente_troca` do fluxo novo não
entram em fila nenhuma; sem UI pra editar valores/textos de comodato.

## Limpeza estrutural final da navegação do admin (22/09/2026, este agente)
Pedido do dono, fechamento explícito: "depois desta tarefa não quero mais
reorganizar grandes módulos — a próxima fase é revisão tela a tela". Regra
de leitura: código como fonte, sem auditoria geral, sem ler HANDOFF/
PROJECT_STATE/docs históricas. Detalhe técnico completo só no commit (não
duplicado em `docs/PENDENCIAS.md` de propósito, pra não contrariar a regra
de leitura mínima desta rodada — mudança é só navegação, sem rota/API nova).

**Em uma linha cada:**
- `MODULOS` (`public/admin/index.page.js`) virou lista PLANA — sem `grupo`/
  `itens` aninhado, sem cabeçalhos "MOSTRAÍ"/"OPERAÇÃO"/"COMERCIAL"/
  "SISTEMA". Ordem visível: Visão geral, Rede, Contas, Ofertas, Mídia
  Mostraí (`destaque: true`, estilizada como atalho especial no fim —
  `.nav-item-destaque`, fundo/borda na cor da marca, só separação por
  espaçamento, sem título de seção).
- **Configurações e Pendências saíram do array por completo** (nem
  `oculto`) — hashes antigos (`#configuracoes`, `#configuracoes/comodato`,
  `#configuracoes/diagnostico`, `#pendencias`) caem sozinhos em
  `visaogeral`, mesmo padrão já usado pra "custos" (rodada Financeiro):
  `resolverAlvo()` degrada assim quando `buscarModulo()` não acha o id.
  Categorias (já vivia em Contas) e Comodato (não reimplementado — outra
  frente cuida da versão nova dentro de Ofertas) não têm mais destino em
  Configurações. Diagnóstico (teste SMTP + fila de eventos do San
  Checkout) saiu da UI por completo — sem destino nenhum, nem oculto,
  "recuperável por ferramenta interna se precisar" (pedido explícito do
  dono). `_renderComodato`/`_renderEventos`/`_renderPendencias`
  (prefixo `_`, convenção do lint pra código morto) continuam definidas,
  sem chamador.
- **Achado e corrigido no roteador**: com vários hashes antigos caindo no
  MESMO destino de fallback (`visaogeral`), navegar de um pro outro em
  sequência batia no guard de `hashchange` (comparava só contra
  `ABA_ATUAL`, que já estava em `visaogeral` desde a queda anterior) e
  pulava `irPara` — a tela certa continuava no ar, mas a URL ficava presa
  no hash antigo. Adicionado `location.hash !== canonico` ao guard; sem
  loop (a própria `irPara` só reatribui o hash quando ele ainda não bate).
- Removida a entrada `eventos` de `ALERTAS` (alimentava Visão Geral E a
  extinta Pendências) — apontava pra uma tela que deixou de existir,
  teria virado badge órfão.
- CSS: `.nav-grupo` removida (não é mais emitida por `montarNav`);
  `.nav-item-destaque` nova, com variante mobile (borda esquerda em vez de
  superior, porque a lista vira linha horizontal em telas estreitas).

**Verificado:** `npm run check` (168/168, só os 15 avisos de lint já
conhecidos — 3 pré-existentes de Ofertas + 12 de `candidatura-ponto.js`,
nenhum novo), Playwright cobrindo sidebar (5 itens, ordem, sem
agrupamento, Mídia Mostraí com classe de destaque e por último), navegação
normal pelos 5 itens, os 4 hashes antigos em sequência (a regressão que o
fix do roteador resolve), Categorias só em Contas, sem alerta órfão de
eventos na Visão Geral, responsividade desktop/tablet/mobile (sem overflow
horizontal, Mídia Mostraí visível e clicável nos três, botão Sair
acessível em mobile), screenshots desktop/mobile conferidos visualmente.

## Bloco FINANCEIRO do admin reorganizado (22/09/2026, este agente)
Pedido do dono, spec de 51 seções numa mensagem só: desmontar Receitas/
Repasses/Custos como páginas fixas — "normalidade não ocupa espaço,
pendência aparece pra eu resolver", sem mini-ERP, San Checkout continua
dono da infraestrutura de pagamento. Regra de leitura do prompt: código
como fonte de verdade, sem ler `PROJECT_STATE`/`TODO`/histórico a não ser
que uma dependência financeira não desse pra confirmar só pelo código
(não aconteceu). Detalhe técnico completo em `docs/PENDENCIAS.md` seção N.

**Em uma linha cada:**
- Grupo "Financeiro" sumiu da sidebar. Repasses/Comissões/Trocas/
  Devoluções/Cobranças viraram drill-down oculto (`#financeiro/*`),
  hospedado dentro do grupo "Sistema" (`oculto: true`) pra não deixar um
  cabeçalho "FINANCEIRO" vazio — `montarNav()` imprime o nome do grupo sem
  checar se sobrou item depois do filtro de ocultos.
- Visão geral ganhou `painelFinanceiroResumo()`: dois números sempre
  visíveis (Receita recorrente, Confirmado no mês) + lista de pendências
  que só existe quando tem algo (repasse/comissão/troca/devolução) —
  contador zero nunca aparece.
- **Fila de repasses nova, automática**: `listarPendentesDoMes()`
  (`src/pontos/pagamentos-repository.js`) junta `pontos` com
  `pagamentos_ponto` do mês corrente, só `valor_pago_mensal > 0` — a
  modalidade "troca por tela" (valor zero) nunca aparece, sem recriar
  regra de comodato nenhuma. Rota nova `GET
  /admin/pagamentos-ponto/pendentes`. Marcar como pago some da fila e da
  Visão geral na hora.
- Nota fiscal manual saiu inteira da UI (KPI "Notas por emitir", upload de
  PDF, filtro Sem nota/Com nota) — Cobranças virou histórico só-leitura.
  `PATCH .../nota-fiscal` continua no backend sem chamador, pronta pra
  quando existir emissão automática (não construída agora).
- Custos desapareceu da UI (CRUD de custo fixo, DAS, amortização, "entra
  na margem") — rotas e tabelas intactas no backend. **Conferido antes de
  tirar a tela** (seção 26 do prompt): nenhum indicador da Visão geral
  dependia de `custoPontosMensal`/`amortizacaoMensal`/`custosFixosMensal`/
  `margemMensal` — só a extinta `renderCustos` (agora `_renderCustos`,
  código morto por convenção do lint) os lia. Os quatro continuam
  calculados em `GET /admin/resumo`, sem exposição em UI nenhuma.
- **Achado e corrigido de passagem**: a fila de Devoluções
  (`renderArrependimentos`, agora `renderFilaDevolucoes`) estava com um
  bug pré-existente documentado em `docs/teia.md` — o botão "Registrar
  devolução" chamava o helper `salvar()` (fixo em `PATCH`) contra uma rota
  `POST`. A reescrita da fila passou a chamar `api()` com `method: 'POST'`
  direto — corrigido, não era o objetivo da rodada.
- `TROCA_STATUS` (constante que virou órfã pela reescrita de
  `renderFilaTrocas`) foi apagada, não prefixada com `_` — "deletar vence
  adicionar", sem chamador nenhum no arquivo.
- Migration: nenhuma (dado e rotas de trocas/devoluções/comissões/
  repasses/cobranças já existiam, só ganharam consumidor novo no front).

**Deliberadamente fora desta rodada:** os quatro cards de receita por
ciclo (mensal/trimestral/semestral/anual) saíram da Visão geral pra bater
com o exemplo literal do pedido — o dado continua em
`financeiro.receitaPorCiclo`. Uma tela unificada de "Movimentações" não
foi construída (era opcional no pedido; os drill-downs por domínio já
cobrem a necessidade operacional).

**Verificado:** `npm test` (161/161), `npm run check` (só os 3 avisos de
lint já conhecidos, de antes desta rodada), Playwright cobrindo login,
sidebar sem "Financeiro"/"Receitas"/"Repasses"/"Custos", painel compacto
com as quatro pendências simultâneas, clique até a fila de repasses,
pagar um repasse e ver ele sumir da fila e da Visão geral na hora (com
`pago_em` gravado no banco), trocas/devoluções mostrando só o pendente,
cobranças sem nenhum rastro de nota fiscal manual, hash antigo `#custos`
caindo em Visão geral sem abrir tela nenhuma, sem overflow horizontal em
390px (mobile) na Visão geral nem nas filas. Docs atualizados:
`docs/api.md`, `docs/funcional.md`, `docs/teia.md`, `docs/PENDENCIAS.md`
(seção N).

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em
`main`** (branch reiniciada de `origin/main` no começo desta sessão,
porque a PR anterior nela já tinha sido mergeada).

## Casca da central de Contas + Categorias (22/09/2026, este agente)
Pedido do dono: "Anunciantes" vira conceitualmente "Contas" — a entidade real
é uma conta que pode acumular papéis (anunciante, dono de ponto, vendedor),
não um registro fixo de um tipo só. Só a CASCA desta rodada — organização de
papéis + mover Categorias pro lugar definitivo — nenhuma regra financeira
nova, nenhuma fusão de comodato com plano comercial. Regra de leitura do
prompt: código como fonte de verdade, sem auditoria geral.

**Pré-voo (10 perguntas do prompt, respondidas antes de codar):** conta =
tabela `anunciantes` (nome já não muda, só a UI); papéis = `papeis` text[]
já editável via `PATCH /admin/anunciantes/:id` (nada novo); dono de ponto =
`pontos.anunciante_id`; vendedor = tabela `vendedores` (1:1 por `conta_id`,
cupom automático em `vendedoresRepo.criar`); comissão/cupom/link já vivem em
`src/financeiro/vendedores-repository.js`; parceiro = `anunciantes.status =
'parceiro'` (não é papel, é status — confirmado no código, `PAPEIS` só tem
anunciante/ponto/vendedor); ações hoje na ficha do anunciante: liberar
plano, marcar parceiro, subir anúncio, cancelar assinatura, restaurar;
Categorias já mora em `src/categorias/routes.js` (CRUD completo, nada pra
construir); categoria liga em conta/ponto por `categoria_id`/`categoria_livre`
direto na tabela; mudança mínima de backend: só uma rota nova (ativar papel
vendedor numa conta, reaproveitando `liberarPapelNaConta`).

**Em uma linha cada:**
- `public/admin/index.page.js`: "Anunciantes" virou o módulo `contas` com 2
  abas — "Contas" (`renderContasAba`/`renderContasLista`/`renderContaDetalhe`,
  substituindo `renderAnunciantes*`) e "Categorias" (`renderCategorias`,
  só mudou de módulo pai). "Vendedores" ganhou `oculto: true` (mesmo padrão
  de "mensagens") — página e rota seguem existindo, só sem botão na sidebar.
  Listagem: coluna de papéis mostra TODOS (inclusive "Anunciante", que antes
  ficava escondido por ser assumido), colunas Plano comercial e Comodato
  separadas (nunca fundidas — pedido explícito do dono), filtros novos
  (Anunciantes/Donos de ponto/Vendedores/Parceiras/Inativas).
- Ficha da conta: cabeçalho fixo + abas DINÂMICAS — Resumo sempre, Plano só
  se papel anunciante, Pontos só se dono de ponto (papel ou `pontos.anunciante_id`
  real), Vendedor só se papel vendedor ou perfil já existe. Nenhuma aba vazia
  nasce só pra antecipar trabalho futuro (Conteúdo/Financeiro ficaram de
  fora de propósito). Resumo: dados + ações gerais (marcar parceira, subir
  anúncio, restaurar, **ativar papel Vendedor**). Plano: dados do plano +
  liberar/cancelar (as duas ações que eram do Resumo, movidas pra cá por
  pertencerem ao plano). Pontos: lista somente-leitura dos pontos da conta,
  clique leva pra Rede (Rede não foi mexida). Vendedor: comissão/Pix/cupom,
  mesmos campos e rotas da antiga tabela.
- **Rota nova, única mudança real de backend**: `POST
  /admin/anunciantes/:id/ativar-vendedor` (`src/financeiro/routes.js`) —
  reaproveita `liberarPapelNaConta` (`src/conta/modos.js`, exportada agora
  junto com `emTransacao`) sem `cand`. **Achado e corrigido no caminho**:
  `vendedoresRepo.criar` usa `SAVEPOINT` (retry de colisão de cupom), que só
  funciona dentro de uma transação de verdade — a rota nova por pouco foi ao
  ar chamando `liberarPapelNaConta(conta, 'vendedor', null, pool)` direto
  (sem transação), o que quebra com "SAVEPOINT can only be used in
  transaction blocks"; corrigido envolvendo em `emTransacao`.
- **Achado e corrigido no roteador**: renomear o módulo `anunciantes` pra
  `contas` quebrava links antigos com id (`#anunciantes/42`) — `resolverAlvo`
  só casava o alias contra o hash INTEIRO, não contra o primeiro pedaço
  antes de um `/id`. Generalizado pra tentar o alias pelo primeiro segmento
  também, sobrando o resto — corrige esse caso pra qualquer alias futuro no
  mesmo formato, não só Contas.
- Migration: nenhuma. `papeis`, `vendedores`, `categorias` já tinham tudo.

**Legado mantido de propósito** (pedido explícito: não gastar esta rodada
limpando): `renderAnunciantes*` foram renomeadas/reescritas (não sobrou
código morto ali), mas `renderVendedores` (tabela antiga) e a página
Vendedores continuam intactas, só ocultas.

**Verificado:** `npm run check` 161/161; Playwright cobrindo desktop/tablet/
mobile — listagem com filtros/busca, conta com 1 papel e com 3 papéis
simultâneos (abas corretas em cada caso), ativar papel Vendedor de ponta a
ponta (cupom gerado no banco), Categorias dentro de Contas, hash antigo
`#anunciantes/42` caindo na ficha nova, `#vendedores` ainda funcionando.

## Ofertas + Promoções + formulário canônico de candidatura (22/09/2026, este agente)
Prompt de 41 seções (A–AO) do dono: reformulação estrutural e visual da
área comercial. Instrução explícita de não ler documentação histórica
ampla (código é a fonte de verdade), não limpar código legado nesta
rodada, e prosseguir com a implementação sem esperar nova autorização se
não houver bloqueador real de negócio (nenhum encontrado). "Depois disso
considere OFERTAS + PROMOÇÕES + FORMULÁRIO CANÔNICO DE CANDIDATURA
concluídos nesta rodada" — mesmo padrão de fechamento da rodada final da
Rede, abaixo.

**Em uma linha cada:**
- Migration 070 (única): `pontos`/`candidaturas` ganham `bairro`/
  `complemento` (endereço estava concatenando rua+bairro num campo só —
  ViaCEP já devolvia os dois separados, só faltava a coluna); tabelas
  `promocoes`/`promocoes_itens` novas; `assinaturas` ganha
  `promocao_id`/`promocao_desconto_percentual`/`promocao_valido_ate`
  (snapshot da condição no momento da adesão, mesmo padrão de
  `plano_id` apontando pra uma versão congelada).
- **Ofertas (admin)**: "Planos" virou "Ofertas", só 2 abas (Preços,
  Promoções) — Arquivados/Benefícios saíram da UI (código antigo
  continua morto, não apagado, por instrução explícita do prompt).
  `planos-repository.js#listarProdutos/atualizarProduto` agrupam os 4
  ciclos de cada tier (Essencial/Pro/Prime) num card por produto; editar
  reusa o `novaVersao()` já existente (só cria versão nova quando o valor
  realmente muda — testado idempotente).
- **Promoções**: entidade separada de plano (nunca "Pro Black Friday"
  fake) — matriz tier×ciclo com desconto por célula, Mensal pode ficar de
  fora. `promocoes-repository.js#condicaoVigente` é o motor; **ADR-014**
  (`.ia/DECISIONS.md`) registra a decisão de o desconto promocional
  SUBSTITUIR o de ciclo (nunca somar), com comodato/parceiro continuando
  a somar por cima. Snapshot na assinatura no momento da adesão — preço
  já vendido nunca recalcula se a promoção mudar depois.
- **Site público**: os 3 cards de produto mostram os 4 ciclos com
  geometria idêntica agora (`.price-linha-vazia{visibility:hidden}`
  reserva o espaço da linha de risco/economia/equivalente mesmo quando
  não se aplica) — corrige o bug visual do card Mensal mais baixo que os
  outros (decisão de 19/09 que o prompt reverteu explicitamente, Parte
  J). Bloco de promoção em Home (se `mostrar_home`), Planos (aplicado por
  célula elegível) e painel logado (`mostrar_logados`); Visão Geral do
  admin mostra resumo compacto só quando há promoção ativa.
- **Formulário canônico de candidatura** (`public/candidatura-ponto.js`,
  script global de verdade, sem IIFE — mesma convenção de
  `formulario.js`, porque os 3 pontos de entrada (`modos.js` CARDS.ponto,
  `painel.page.js` card compacto, `ponto.page.js` "+ Cadastrar outro
  endereço") precisam chamar as mesmas funções): endereço com
  rua/bairro/complemento separados, foto com preview real (`FileReader` +
  `readAsDataURL`, não `URL.createObjectURL` — a CSP só libera `data:` em
  `img-src`, não `blob:`; consolida no módulo compartilhado o mesmo padrão
  que a rodada "Reorganização da Entrada" abaixo já tinha aplicado, sem
  módulo, em `modos.js`/`painel.page.js` separadamente), Trocar/Remover,
  horário 7 dias + feriados, preview de card ao vivo ao lado do form
  (`.candidatura-layout`, empilha no mobile <900px) — este último é novo,
  não existia antes desta rodada em nenhum dos 3 lugares.
- **Achado real, corrigido nesta rodada**: `POST /anunciantes/me/pontos`
  ("+ Cadastrar outro endereço") criava o PONTO direto
  (`pontosRepo.criar`), nunca passava pelo admin — apesar do próprio
  comentário no código sempre ter dito "entra como lead". Agora chama
  `criarCandidaturaPonto` (mesma função do outro caminho), vira
  candidatura de verdade, só vira ponto quando o admin aprova. Um segundo
  achado no mesmo raio: `criarPontoDaCandidatura`
  (`src/anunciantes/routes.js`, caminho de convite) não copiava
  `horario_semanal`/`foto_instalacao_url`/`observacoes` da candidatura
  pro ponto — corrigido pra igualar `liberarPapelNaConta`.
- **Bug de duplicação achado testando**: injetar o formulário de "outro
  endereço" via `innerHTML` de forma SÍNCRONA (sem esperar fetch nenhum)
  faz o `DOMContentLoaded` global de `formulario.js` (que já liga
  CEP/categorias em todo o documento) rodar DEPOIS da injeção e religar o
  mesmo campo de novo — dois campos de busca de segmento na tela.
  Corrigido removendo a chamada manual de `ligarCep`/`ligarCategorias`
  nesse caminho (o listener global já cobre, porque a injeção acontece
  antes do documento terminar de carregar) — o padrão do `modos.js`
  (chamada manual dentro de `montarModo`, que é `async` e só injeta DEPOIS
  do `DOMContentLoaded` já ter passado) continua correto e não mudou.
- **Merge com a rodada "Reorganização da Entrada"** (abaixo — mesmo dia,
  outro agente, PR já fundida em `main` antes desta): sobreposição real em
  `public/admin/index.page.js` (nav "Planos"→"Ofertas" nesta rodada,
  Candidaturas virando aba de Rede na outra), `public/modos.js` e
  `public/anunciante/painel.page.js` (os dois mexeram no mesmo formulário
  de candidatura — a outra rodada trocou `URL.createObjectURL` por
  `FileReader` por causa da CSP, sem módulo compartilhado; esta rodada
  criou o módulo compartilhado). Resolvido reaplicando as duas mudanças
  juntas: a base estrutural da outra rodada (nav, grade de candidaturas,
  `FileReader`) mais as camadas desta (Ofertas/Promoções, módulo
  `candidatura-ponto.js` com `FileReader` em vez de `blob:`, preview de
  card ao vivo, bairro/complemento na ficha de candidatura do admin).
- Testado com Playwright (fluxo real via `fetch` + cookie de sessão,
  screenshots desktop/mobile): preview ao vivo atualiza com `input`, foto
  real mostra miniatura nos dois previews (inline + card), "+ Cadastrar
  outro endereço" cria candidatura (confirmado direto no banco, `status
  ='nova'`), bloqueio de pedido duplicado (409) funciona. Achado nesse
  teste (já corrigido acima do merge): antes de trocar pra `FileReader`, a
  primeira versão desta rodada usava `URL.createObjectURL` e abria `blob:`
  na CSP — revertido; a versão final não toca a CSP.
- `npm run check` verde (sintaxe + lint + format + 161 testes) —
  `DATABASE_URL` não estava exportado no shell desta sessão por padrão,
  setar antes de rodar (`postgres://mostrai:mostrai@localhost:5432/mostrai`
  local).
- Pendente ainda dentro desta rodada: polimento visual do card "Meus
  endereços" foi feito (foto/placeholder, segmento), mas a tabela/grade de
  Candidaturas no admin não ganhou redesign além do necessário pra mostrar
  o campo novo (bairro na ficha de detalhe) — fora do escopo explícito do
  prompt, Parte AN.

## Reorganização definitiva da antiga área Entrada (22/09/2026, este agente)
Pedido do dono, spec de 36 partes numa mensagem só + critério de aceite,
autorização direta pra implementar sem pausa por decisão visual pequena.
Objetivo: "Entrada" deixa de existir na navegação do admin. Detalhe técnico
completo no relatório final desta sessão (não duplicado aqui — ver PR/commit
`reorganizar entrada: candidaturas em Rede, mensagens em Visão Geral,
convites fora da UI`).

**Em uma linha cada:**
- Candidaturas virou 2ª aba de `rede` (`public/admin/index.page.js`): grade
  de cards (mesmo idioma visual de Pontos) → ficha somente com
  Aprovar/Recusar, sem funil CRM. Aprovar reaproveita 100% do mecanismo que
  já existia (`liberarPapelNaConta` quando tem `conta_id`, `POST
  /admin/convites` com `candidatura_id` no caminho legado sem conta) — zero
  rota nova.
- Mensagens saiu da navegação, virou alerta condicional na Visão Geral
  (`ALERTAS`) que abre uma rota interna sem item de sidebar — módulo novo
  `oculto: true`, filtrado em `montarNav()`. `GET/PATCH
  /admin/mensagens-contato` já existiam, sem mudança de backend.
- Convites: removido da UI (nav, `ALIASES_ANTIGOS`, `SUBTITULOS`) sem tocar
  backend/DB. `renderConvites` virou `_renderConvites` (prefixo `_`, convenção
  do lint do projeto pra código morto intencional) — mantido como legado, sem
  chamador no router. Hash antigo `#convites` cai sozinho em `visaogeral`
  (`resolverAlvo` já degradava assim; comportamento pré-existente, só
  confirmado).
- Bug real encontrado e corrigido no caminho: preview de foto no formulário
  de candidatura (`public/modos.js` e `public/anunciante/painel.page.js`)
  nunca aparecia — `URL.createObjectURL` gera `blob:`, fora da CSP
  (`img-src 'self' data:`). Trocado por `FileReader.readAsDataURL()` (já
  permitido), sem alterar a CSP.
- `src/admin/routes.js`: contagem de "Em análise" ampliada de `status =
  'nova'` pra `status NOT IN ('aprovada','recusada')` (cobre `em_contato`
  legado também) — única mudança de backend do round.
- Migration: nenhuma. O CHECK de `candidaturas.status` (4 valores) já
  cobria a simplificação — "Em análise" é só `nova`+`em_contato` tratados
  igual na UI.
- Fora do escopo deliberadamente (confirmado no critério de aceite): o
  preview ao vivo do "futuro ponto" ao lado do formulário (era exemplo, não
  obrigatório).

**Verificado:** `npm run check` 161/161; Playwright cobrindo
desktop/tablet/mobile (candidaturas, ficha, Visão Geral, Mensagens, hash
antigo), sem erro de console novo.

**Fundida em `main` (PR #9) no mesmo dia** — nota original desta seção
("sem merge em `main`") corrigida aqui porque ficou desatualizada; ver a
seção de merge acima, no topo deste arquivo.

## Rede, rodada final — status automático, telas em cards, ocupação como tabela (22/09/2026, este agente)
Prompt de 35 seções do dono: "considere este prompt como a especificação
definitiva desta tela... o objetivo é ENCERRAR a revisão da Rede depois
desta rodada." Substitui as decisões de instalação/ACM/status
intermediários das duas rodadas anteriores (seções G/L, abaixo). Autorizado
a implementar tudo sem pausa, exceto decisão de negócio real (nenhuma
encontrada). Detalhe completo em `docs/PENDENCIAS.md` seção M; a decisão
que valia ADR foi pra `.ia/DECISIONS.md` (ADR-009).

**Pré-voo (seção 34 do prompt) — respondido antes de codar:**
1. Consumidores de `pontos.status` mapeados por grep: `src/playlist/gerador.js`
   (elegibilidade), `src/lib/aparelho.js` (gate do player), `listarPublicos`/
   `pontos-disponiveis`/`PUT /anunciantes/me/pontos` (visibilidade e escolha),
   `somaFluxoMensal`/`avaliarBloqueios` (só `em_operacao`), admin
   (`public/admin/index.page.js`).
2. Estratégia: coluna real com 4 valores, escrita só por uma função
   (`sincronizarStatusPonto`), chamada de dentro de `dispositivos/repository.js`
   nos 3 pontos onde uma tela muda (criar/atualizar status/deletar) — nunca
   duas fontes de verdade, nunca computado no SELECT.
3. Regra 80/20: só existe o freio de 80% (`LIMITE_OCUPACAO_BLOQUEIA`,
   G.7) — mesma divergência de nomenclatura já registrada na rodada L
   (ADR-008), não fechada de novo aqui, só reconfirmada.
4. Peso do anunciante por ponto: `planos.segundos_por_hora` — métrica real
   já usada no motor de playlist, sem inventar score novo.
5. Margens/safe area: só existia um `?margem=N` uniforme no player (fallback
   legado mantido); não existia por tela nem por lado.
6. Horário: `horario_semanal` (jsonb, migration 066) já guardava por dia
   individual, apesar do formulário só perguntar 3 grupos — achado que
   evitou migration de dado (só a chave `feriados` nova).
7. Migrations necessárias: uma (069) — 4 valores de status + 4 colunas de
   margem em `dispositivos` + default de `dispositivos.status` pra
   `'inativo'`.
8. Bloqueador real: nenhum. Prosseguiu com a implementação completa.

**Em uma linha cada:**
- Migration 069 (única desta rodada): `pontos_status_check` novo (4
  valores), `dispositivos.status` DEFAULT `'inativo'` (era `'ativo'` —
  tela nova nasce sem confirmar operação; furo pego pelos testes de
  playlist quebrando, corrigido nos próprios testes — ver abaixo), 4
  colunas de margem em `dispositivos` (`numeric NOT NULL DEFAULT 0 CHECK
  (>= 0)`).
- `sincronizarStatusPonto` (`src/pontos/repository.js`) nova, única escrita
  de `pontos.status`. `status` saiu de `CAMPOS_ATUALIZAVEIS` de pontos —
  ninguém mais edita via PATCH.
- **Dois lugares criavam uma "Tela 1" vazia junto com o ponto**
  (`src/conta/modos.js#liberarPapelNaConta`, `src/anunciantes/routes.js#
  criarPontoDaCandidatura`, e `src/pontos/routes.js` — cadastro de outro
  endereço pelo dono de ponto). Com o status automático, essa tela (nascida
  `inativo`) fazia o ponto virar "Inativo" no nascimento em vez de
  "Aguardando instalação" — **achado e corrigido nesta rodada**: os 3
  lugares pararam de criar a tela; o admin cria de verdade (`+ tela`) só na
  instalação real.
- `listarPublicos` (site público) e a lista de pontos disponíveis pro
  anunciante (`GET .../pontos-disponiveis`, `PUT .../pontos`) passaram a
  incluir `em_reparo` junto com `em_operacao`/`a_instalar` — o comentário
  de `listarPublicos` já dizia "ativos + em construção/reparo" desde antes
  (quando só existiam 2 valores possíveis, na prática cobria 100% dos
  pontos); `em_reparo` é estruturalmente igual a `a_instalar` (RN-49 já
  tratava "não veicula agora, mas é real" como escolha válida). Só
  `inativo` ficou de fora dos dois — o caso realmente novo.
- Admin (`public/admin/index.page.js`): `renderPontoInstalacao` (molde ACM
  + botões colocar/voltar de operação) removido de vez; `POST
  /admin/pontos/:id/foto` removido (só a candidatura sobe foto agora).
  Detalhe do ponto virou grid de 2 colunas com breadcrumb. Telas: tabela →
  cards (`montarTelaCard`), colunas Tela/Contrato/Custo/Meses/Amort./Painel
  saíram (o `contrato_playlist` que uma sessão paralela tinha acabado de
  adicionar como select saiu de novo — sem player de terceiro pra
  configurar aqui), 4 inputs de margem por tela entraram. Ocupação da rede:
  painel simples → tabela operacional (`caixaTabela`/`turbinarTabela`,
  expande peso por anunciante em segundos/hora ao clicar).
- Margens chegam no player pelo heartbeat (`GET /player/heartbeat/:id`
  devolve `margens`), aplicadas com `calc()` + inset real (`#quadro`/
  `#stage`, `public/player.css`/`.page.js`) — reaproveita a unidade (vmin)
  do `?margem=N` legado, que continua funcionando como fallback.
- Candidatura: foto subiu pro topo dos 2 formulários
  (`public/modos.js`/`public/anunciante/painel.page.js`), hint padrão que
  não some ao cancelar o seletor de arquivo (bug visto e corrigido no
  caminho), formulário completo organizado em blocos (Estabelecimento/
  Horário/Como você quer ser recompensado/Informações adicionais).
- `telas_instaladas` (coluna computada de `listar()`, base do extinto "TV
  instalada" da rodada L) confirmada sem consumidor e removida.

**Verificado:** `npm run check` 161/161 — `tests/redesenho-rede.test.js`
reescrito (a verificação de `telas_instaladas` virou uma sequência
completa de `sincronizarStatusPonto`: 0 telas → tela nasce inativa → ativa
→ reparo → inativa → 2ª tela ativa → apaga as duas, sem estado residual em
nenhum passo); `tests/categorias-concorrencia.test.js` e
`tests/playlist-contrato-novo.test.js` ajustados pro novo default de
`dispositivos.status` (helpers de teste agora marcam a tela `ativo`
explicitamente em vez de contar com o default antigo).
`tests/e2e/09-rede-redesenho.mjs` reescrito por completo (o da rodada L
testava Instalação/ACM/"TV instalada"/tabela de telas — nada disso existe
mais): 58 checagens, 0 falhas, screenshots em `tests/e2e/saida/v26-*.png`.

**Achado, não é bug, registrado pra não reabrir**: em navegador com locale
en-US, `<input type="time">` nativo pode renderizar em 12h com o AM/PM
cortado pela largura do campo (92px) — "18:00" aparece como "06:00" sem
"PM" visível. Valor salvo confirmado correto (24h, via `inputValue()`);
locale pt-BR (produção) já formata em 24h nativamente. Fora do controle da
página (input nativo do browser).

**Trabalhando na branch `claude/wonderful-hypatia-i7y4xx`, sem merge em
`main`.** Por pedido explícito do prompt: esta é a ÚLTIMA rodada de
redesenho da Rede — próximo trabalho na área é só ajuste pontual que o
dono pedir depois de revisar, não novo redesenho.

## Reauditoria de alinhamento com o app Android (22/09/2026, este agente)
Pedido do dono: o app (`sancompany/playlist.mostrai`) recebeu mais commits
(rotação de tela, PIN travado em 4 dígitos, assets de marca, preparo pro
`margemVmin`), conferir de novo o alinhamento — **sem mexer em
`margemVmin`**, que outro agente já está construindo do lado do app
(`playlist.mostrai` PR #2, branch `claude/festive-goldberg-4gdhqi`) e que
"deve ser ligado ao final". Detalhe completo em `docs/PENDENCIAS.md`,
seção H (segunda adenda, "Reauditoria de 22/09/2026").

**Resultado:** `main` continua alinhado depois de dois merges paralelos
(reforma de categorias + redesenho da Rede) que aconteceram entre a
auditoria anterior e esta — nenhum dos dois tocou playlist/dispositivos, o
select de `contrato_playlist` sobreviveu intacto, `npm run check` 161/161.

**Achado novo, registrado, não construído:** o app ganhou RN-15 — decide
tocar vídeo × tela institucional local só pela presença de `url` no item,
preparando um futuro "vídeo de fundo institucional pelo admin"
(`PARA-O-BACKEND.md`, novo no repo do app). Hoje o item institucional do
backend sempre manda `url: null` — confirmado. Mesma categoria de
`margemVmin`: precisa de decisão do dono (onde o vídeo mora, upload por
tela ou por ponto) antes de virar código — não construído.

**Trabalhando direto em `main`** (mudança é só documentação, nenhum código
tocado nesta rodada).

## Merge com a reforma de categorias (outra sessão, 22/09/2026, este agente)
`main` avançou (PR #5, "reforma da taxonomia de categorias") enquanto esta
sessão trabalhava a Rede — ambas tocaram `src/pontos/repository.js` e
`public/admin/index.page.js` na mesma área (ficha do ponto). Merge
resolvido: minha migration virou 068 (colisão de número com a deles, que já
era 067). Na ficha do ponto, a busca de categoria editável que eles
adicionaram (`categoriaBuscaHtml`/`ligarCategoriaBusca`, com limpeza de
`categoria_livre` ao escolher) **não entrou** — a ficha é somente-leitura
desde o redesenho desta sessão (pedido explícito do dono: só status/molde
ACM ficam editáveis, categoria não estava na lista). O componente de busca
continua ativo e usado normalmente no cadastro, nas outras telas públicas e
no detalhe de Anunciantes — só não em Pontos.
**Dívida real, registrada, não resolvida**: com isso, não existe mais UI
pra corrigir `categoria_id`/`categoria_livre` de um ponto já criado (antes
existia, meio errado, no formulário de cadastro manual removido). Na
prática `liberarPapelNaConta` já propaga a categoria da CONTA pro ponto no
nascimento (fix deles), então o caso só importa se a conta mudar de ramo
DEPOIS do ponto já existir — raro, e sem UI hoje pra corrigir se acontecer
(precisaria de PATCH direto ou uma tela nova, decisão do dono se quiser).
`npm run check` 161/161 depois do merge (153 desta sessão + 8 deles),
`tests/e2e/01-fluxo-api.sh` e `09-rede-redesenho.mjs` reconfirmados verdes.

## Redesenho completo da tela Rede do admin (22/09/2026, este agente)
Pedido do dono, autorização direta pra implementar a rodada inteira ("pode
implementar... não precisa perguntar de novo, só se achar decisão de
negócio nova"). Objetivo: Rede virar centro operacional — grade de cards →
ficha do ponto (somente-leitura) → Telas (única parte editável). Detalhe
técnico completo e as decisões tomadas em `docs/PENDENCIAS.md` seção K;
as duas decisões que valiam ADR foram pra `.ia/DECISIONS.md` (ADR-007
status visual derivado, ADR-008 divergência da regra 80/20).

**Em uma linha cada:**
- `public/admin/index.page.js`: grade de cards nova (`montarPontoCard`,
  `caixaCards` reaproveitado), placeholder de foto oficial
  (`fotoOuPlaceholder`, SVG de pin), status visual derivado
  (`statusVisualPonto`), ficha do ponto somente-leitura
  (`renderPontoInformacoes`) + painel de Instalação
  (`renderPontoInstalacao`, único trecho realmente editável fora de Telas),
  Ocupação virou painel agregado na Visão geral (`renderOcupacaoRede`).
- Removido da UI: bloco de foto-de-exemplo do site público, botão "+Novo
  ponto" (cadastro manual). O endpoint `POST /admin/pontos` foi removido
  de vez (backend) — confirmado sem consumidor real antes (nem teste, nem
  `docs/api.md`); `POST /admin/pontos/foto-exemplo` ficou no backend sem
  gatilho na UI (config ainda é lida pelo site público, só perdeu o jeito
  de trocar pela tela — dívida registrada, seção K).
- Migration 067: `candidaturas.foto_fachada_url` + `pontos.observacoes`,
  fechando os 2 furos do pipeline candidatura→ponto (o resto — endereço,
  segmento, responsável, movimento, horário — já fluía). Upload de foto em
  2 passos, autenticado (`POST /conta/modos/ponto/candidaturas/:id/foto`).
- **Achado real corrigido no caminho**: `segmento` no header da ficha só
  olhava `categoria_nome`/`categoria_livre` — mas `liberarPapelNaConta`
  nunca escreve essas duas colunas, só o `segmento` texto puro. Sem o
  fallback, praticamente todo ponto nascido da candidatura mostrava "Sem
  segmento informado". Corrigido (mesma prioridade do card:
  `categoria_nome || categoria_livre || segmento`).

**Verificado:** `npm run check` 153/153 (5 testes novos,
`tests/redesenho-rede.test.js`); `tests/e2e/01-fluxo-api.sh` e
`08-candidatura-ponto.mjs` sem regressão; `tests/e2e/09-rede-redesenho.mjs`
novo (39 checagens, screenshots desktop+mobile em `tests/e2e/saida/v25-*`).
`03-navegador.mjs` quebra num seletor de tabela de telas que já não existe
desde a reorganização de Rede por entidade de 21/09 — confirmado
pré-existente, não desta mudança.

**Trabalhando na branch `claude/wonderful-hypatia-i7y4xx`, sem merge em
`main`.**

## Current priority
Revisão manual funcional e visual conduzida pelo dono. Ele já está aproximadamente na metade. Não reiniciar auditoria: receber a próxima observação, investigar transversalmente e fazer a menor correção coerente.

## Auditoria pós-atualização do app Android (22/09/2026, este agente)
Pedido do dono: o player nativo (`sancompany/playlist.mostrai`) lançou uma
atualização, ele pediu pra ler o repositório e conferir o que falta no
backend do Mostraí pra suportar. Comparado campo a campo, rota a rota,
status a status contra o código atual do app — detalhe completo em
`docs/PENDENCIAS.md`, seção H (adenda de 22/09/2026).

**Resultado principal: o contrato novo já está pronto** (foi construído
numa sessão anterior, seção H original) — rotas, cabeçalho, envelope, lote
de `/played`, os 6 status de dedup, as duas garantias de imutabilidade que
o app depende. Nada disso precisou de código novo.

**O que faltava de verdade, corrigido nesta sessão:** não existia controle
nenhum na aba Telas do admin pra ligar `contrato_playlist=2` — só dava pra
fazer com um `PATCH` cru (curl/Postman). Adicionado um select "Contrato"
na tabela de Telas (`public/admin/index.page.js`, mesmo padrão do select de
Status já existente), sem migration nem rota nova. Verificado por
Playwright: cria ponto → aba Telas → troca o select → persiste no banco.

**Achados que NÃO são bugs, registrados pra quando o dono decidir:**
- PIN do app (sempre 4 dígitos, local) e PIN do site admin (4-6 dígitos,
  hoje só usado pelo player web) são dois sistemas desconectados — já
  listado como questão aberta no próprio repo do app.
- `margemVmin` por tela/por lado — já era backlog intencional ("não
  construir agora"), confirmado que continua sem campo no backend, como
  esperado.

**Verificado:** `npm run check` (156/156), Playwright manual do select novo.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Reforma da taxonomia de categorias concorrenciais (22/09/2026, este agente)
Pedido do dono, spec completa de 13 itens em uma mensagem, autorização direta
("pode implementar"). Regra imutável reafirmada: categoria existe só pra
impedir dois CONCORRENTES DIRETOS na mesma tela — `categoria_id` igual
bloqueia, grupo nunca bloqueia. Detalhe técnico completo (mapa das 22
categorias antigas → novas, o que ficou fora de propósito, checklist de
verificação) em `docs/PENDENCIAS.md`, seção K; regra formalizada pela
primeira vez em `docs/funcional.md` RN-57.

**O que mudou, em uma linha cada:**
- Migration 067 (aditiva): `categorias` ganha `grupo`, `aliases[]`, `legado`;
  `pontos` ganha `categoria_livre` (paridade com `anunciantes`). As 25
  categorias amplas antigas viram `legado=true` (Barbearia/Odontologia/
  Imobiliária foram upgradadas no lugar, mesmo `id`); ~229 categorias novas
  e específicas entram em 20 grupos. Nada foi apagado nem reatribuído sem
  aviso — correspondência proposta, não aplicada, é decisão do dono.
- `GET /categorias` só devolve ativas e não-legadas (com grupo+aliases);
  contas antigas continuam válidas e continuam bloqueando concorrência
  (legado nunca é excluído do que já está em uso, só do catálogo de opção).
- Todo select de categoria virou busca (nome+alias, sem acento/maiúscula,
  até 40 resultados) sobre um `<select>` escondido — `public/formulario.js`
  (compartilhado pelas 3 telas públicas) e uma cópia equivalente no bundle
  do admin (`public/admin/index.page.js`), mesma convenção do horário
  semanal. "Não encontrei minha categoria" cai em `categoria_livre` (texto
  livre, nunca bloqueia — reaproveita o padrão que `anunciantes` já tinha
  desde a migration 015, só faltava em `pontos`).
- Admin de Categorias: tabela ganhou colunas Grupo/Aliases, chip "Legado",
  filtro por grupo — sem virar tela gigante (busca já existente reaproveitada).
- **Dois furos reais, pré-existentes, corrigidos**: `criarPontoDaCandidatura`
  (`src/anunciantes/routes.js`) e `liberarPapelNaConta` (`src/conta/modos.js`)
  — os dois caminhos reais de nascimento de ponto — nunca copiavam
  `categoria_id`/`categoria_livre` da conta pro ponto novo, então o ponto
  nascia sem proteção de concorrente nenhuma. `POST /anunciantes/cadastro`
  ganhou validação de `categoria_id` (era 500, agora 400 pra id inválido).
- **Bug de infra encontrado no caminho**: `turbinarTabela` (helper de busca
  de tabela do admin) filtrava por `tr.textContent`, que não vê valor de
  `<input>`/`<select>` — a busca da tela de Categorias (e qualquer tabela
  toda feita de campos editáveis) não funcionava pra nada. Corrigido na
  raiz, no helper compartilhado.

**Deliberadamente fora desta rodada** (pedido explícito do dono): scoring,
recomendação automática, targeting, IA, múltiplas categorias por negócio,
hierarquia complexa de bloqueio. Ação pendente do dono: revisar a tabela de
correspondência em `docs/PENDENCIAS.md` seção K e decidir se alguma das 22
categorias legadas deve virar `ativo=false` de vez (hoje só saíram do
catálogo de opção — continuam bloqueando quem já as usa).

**Verificado:** `tests/categorias-concorrencia.test.js` (8 testes novos,
mesma-categoria bloqueia / categoria-diferente não bloqueia / categoria
nula não bloqueia / categoria_livre nunca bloqueia / legado ainda bloqueia
quem já usa / catálogo público exclui inativa e legado / `liberarPapelNaConta`
propaga categoria), `tests/e2e/01-fluxo-api.sh` estendido (categoria_id
inválido → 400), Playwright manual dos três widgets (busca por nome
completo, parcial, sem acento, por alias, "não encontrei", categoria já
legada ainda aparecendo pra quem já usa), `npm run check`.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Horário de funcionamento do ponto, construído (22/09/2026, este agente)
Pedido do dono, funcionalidade que ele lembrava de ter esquecido: cada ponto
precisa dizer seu horário de funcionamento (seg-sex / sáb / dom), e isso
precisa aparecer pro anunciante ao escolher onde o anúncio roda. Investigação
confirmou: `pontos.horario_abertura`/`horario_fechamento` (migration 001)
existiam no banco desde o início e nunca foram ligados a formulário nenhum —
exatamente a lacuna que o dono lembrava. Detalhe técnico completo em
`docs/PENDENCIAS.md`, seção J.

**O que mudou, em uma linha cada:**
- Migration 066: `pontos.horario_semanal` e `candidaturas.horario_semanal`
  (jsonb, um valor por dia da semana), colunas antigas mantidas paradas.
- `src/lib/horario-semanal.js` — `validar()` e `resumo()`, únicos, usados
  nos três lugares que escrevem ou leem o campo.
- `POST /conta/modos/ponto/pedir` (as duas telas públicas de candidatura)
  passou a EXIGIR o horário — único momento em que quem sabe o horário do
  comércio está preenchendo o formulário.
- Widget de 3 grupos (seg-sex/sáb/dom, domingo fechado por padrão)
  duplicado em `public/modos.js`, `public/anunciante/painel.page.js` e
  `public/admin/index.page.js` — sem bundler, é a convenção do projeto.
- Admin (`POST /admin/pontos`, cadastro manual) deixa o campo opcional por
  um checkbox desmarcado — não silenciosamente 09:00-18:00 como se fosse
  real (placeholder virando dado falso).
- `GET /anunciantes/me/pontos-disponiveis` ganhou `horario` (resumo
  textual); o anunciante vê no `title` (tooltip) do nome do ponto, sem
  alargar a lista compacta (`.ponto-escolha`, redesenhada 19/09/2026).
- Achado e corrigido no caminho: o card estreito de "Novo ponto" no admin
  (~420px) espremia os campos de hora até sobrar só o ícone, porque
  reusava o layout de 3 colunas aninhadas do formulário público (640px) —
  virou 2 linhas só na versão do admin.

**Verificado:** `tests/horario-semanal.test.js` (8 testes novos), `npm run
check` (141/141), os e2e que passam pela rota
(`01-fluxo-api.sh`/`02-...comissao.sh`/`04-modos-e-bonus.sh`/
`03-navegador.mjs`/`08-candidatura-ponto.mjs`) e verificação visual manual
por Playwright dos três widgets.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Varredura visual do admin — botões sem CSS e avisos mal coloridos (21/09/2026, este agente)
Pedido do dono: mapear a funcionalidade do admin e corrigir botão mal estilizado, aviso inútil e função em aberto. Login via Playwright em todos os 12 módulos/22 telas (incluindo detalhe de ponto e de anunciante). Achados reais, corrigidos — detalhe técnico em `docs/PENDENCIAS.md`, seção I:
- Crash de verdade ao abrir Conteúdo → Aprovação pelo menu (`renderCriativos` recebia `resto=null` do roteador genérico, não `undefined`, e o parâmetro default nunca entrava).
- 4 `<input type="file">` nativos (cinza, fora do desenho) viraram o padrão já usado em "Subir anúncio": label estilizada escondendo o input de verdade.
- 2 checkboxes virando "barra cinza" cobrindo a linha inteira (Convites "papéis da conta" e Pontos "Molde de ACM") — mesmo bug do `.card input{width:100%}` que `.check-row` já resolvia noutro lugar, agora generalizado.
- Checkboxes de tabela azuis (cor do navegador) em Custos/Categorias/Comodato/Benefícios — regra geral `input[type=checkbox]{accent-color:var(--brand)}` no admin, resolve para sempre.
- Aviso "conciliação nunca rodou" estava verde (`.tudo-em-dia`) e o caso realmente grave (atrasada/abortou) saía SEM cor nenhuma (classe errada, `alertas` plural em vez de `alerta`). Trocados por laranja/vermelho, condizente com a gravidade.
- De brinde: a violação de CSP inline-style em Diagnóstico (já sabida, "não tocada") sumiu ao trocar `style="padding:14px"` por uma classe utilitária que já existia.

Nenhuma função foi removida — a varredura não achou nada sem uso real; o inventário de `docs/specs/2026-09-21-admin-inventario-funcoes.md` continua batendo. `npm run check` 133/133, zero erro de console em todas as 22 telas (desktop + mobile 390×844). Dados de teste acumulados no banco (24 eventos pendentes, um "Contador" duplicado em Custos) não foram apagados — é limpeza de banco, que o dono já disse que vai fazer à parte.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Contrato novo de playlist/played pro app Android nativo (21/09/2026, este agente)
Pedido direto do dono: "leia o repositório do aplicativo e faça o que tiver
que fazer do seu lado" — referência ao app irmão `sancompany/playlist.mostrai`
(Android TV nativo, sideload), cuja estação 5 já estava pronta esperando o
Mostraí publicar o contrato que ele já sabe consumir (envelope com
`versaoContrato`/`janelaId`/`itemProgramacaoId`/`criativoId`, `POST /played`
em lote deduplicado por `execucaoId`). Contrato completo em `docs/api.md`,
"Tela (chave de aparelho)"; resumo técnico em `docs/PENDENCIAS.md` seção H.

**O que mudou, em uma linha cada:**
- `dispositivos.contrato_playlist` (migration 065, padrão `1`) decide POR
  TELA se `/playlist` devolve o array de sempre ou o envelope novo — o app
  não manda cabeçalho de versão, então virou config por dispositivo.
- `itemProgramacaoId` embute índice (posição na hora congelada) + quem
  creditar, pra `/played` não precisar reconstruir a hora.
- `execucoes_confirmadas` (ledger novo) + `execucoes-repository.js` credita
  e deduplica na MESMA transação — sem essa atomicidade, um crash no meio
  perderia o crédito de uma exibição real pra sempre.
- Bug achado e corrigido no caminho: `dispositivosRepo.deletar` não limpava
  `playlist_hora_congelada` (existe desde a migration 064) — apagar tela que
  já gerou playlist falhava com FK, sempre, desde 19/09. Corrigido.

**Deliberadamente intocado:** `public/player.page.js` (player web, contrato
1, não mudou nem uma linha) e o repositório `sancompany/playlist.mostrai`
(o pedido foi só do lado do Mostraí — "do seu lado"). Nenhuma tela em
produção foi migrada pra `contrato_playlist=2`; isso só faz sentido depois
do dono confirmar o app rodando em hardware real (pendência do OUTRO
repositório) e então marcar a tela específica no admin.

**Verificado:** `npm run check` (133/133, 5 testes novos em
`tests/playlist-contrato-novo.test.js`), e fumaça manual pela API HTTP real
(servidor local + Postgres local: tela de teste em contrato 2 recebendo o
envelope, `/played` em lote com item malformado devolvendo `item_invalido`,
tela legada em paralelo sem mudar nada, exclusão da tela de teste pelo
admin funcionando).

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Admin: Rede e Anunciantes reorganizados por entidade (21/09/2026, este agente)
Pedido do dono, spec fechada de 20 itens com screenshots do admin em produção:
o PONTO virou a entidade central de Rede (era 3 telas/abas separadas — Pontos,
Telas, Ocupação — cada uma com sua própria tabela) e a tabela de Anunciantes
foi simplificada (lista enxuta + detalhe por conta, ações saíram da linha).
Só reorganização administrativa/UX — **nenhuma relação de backend, rota, regra
de negócio ou autorização foi tocada**; cada função de render nova chama as
mesmas rotas de sempre.

**Rede:** `renderPontos` virou um dispatcher — grade de cards (`.ponto-card`,
foto grande quando existe, placeholder quando não) sem `pontoId` no hash, ou
`renderPontoDetalhe` com 3 sub-abas (Resumo/Telas/Ocupação) quando tem.
`renderOcupacaoPontos` (tela solta) foi deletada — virou a sub-aba Ocupação,
sempre filtrada a um ponto. Entrega/banco de horas **saiu do menu Rede**
(não existe mais como página administrativa independente) — a lógica de
backend (`src/bancohoras/`) não foi tocada, só a superfície de admin; a regra
"nunca crédito automático em dinheiro" que estava só no texto da tela deletada
já vive independentemente em `src/bancohoras/repository.js:115`.
Roteador do admin (`public/admin/index.page.js`, `resolverAlvo`/`irPara`/
`renderModulo`) ganhou um 3º segmento de hash (`resto`) pra isso — mecanismo
genérico, disponível pra qualquer módulo agora, não só Rede/Anunciantes.
Hashes antigos preservados via `ALIASES_ANTIGOS`: `#telas`→`rede/pontos`,
`#ocupacaopontos`→`rede/pontos`, `#bancohoras`→`rede/pontos` (a rota antiga
de Entrega não tem mais tela própria pra apontar; cai na grade de Pontos).

**Anunciantes:** lista caiu pra 7 colunas (nome/contato/ramo/plano/status/
entrada + badges de papel), sem os botões de ação nem o aviso laranja de
divergência de ciclo (que **continua existindo em Planos**, não foi apagado,
só duplicado — a chamada em Anunciantes foi removida, a de Planos ficou
intacta). Clicar na linha abre `renderAnuncianteDetalhe`: resumo completo +
os mesmos 4 botões de ação de sempre (Subir anúncio/Liberar plano/Marcar
parceiro/Cancelar assinatura), mesmas condições de disponibilidade, mesmas
rotas — só mudou de lugar na tela.

**Documento (CPF/CNPJ) normalizado na gravação, dali pra frente:**
`src/anunciantes/repository.js` (`criar`/`atualizar`) agora passa `cpf_cnpj`
por `limpar()` (`src/br/documento.js` — sem pontuação, maiúsculo, preserva
letra porque CNPJ é alfanumérico desde jul/2024) antes de gravar. Corrigido
na raiz (repository, não nas rotas) — cobre cadastro público, cadastro do
admin e convite de uma vez. **Contas já gravadas antes de hoje não foram
tocadas, nenhuma foi apagada, nenhum merge automático foi feito** — só o
comportamento novo, dali pra frente. Não há constraint `UNIQUE` em
`cpf_cnpj` hoje (confirmado antes de mexer — só `contato_email` é único), e
nenhuma foi criada agora: seria destrutivo sem antes tratar as duplicidades
existentes. Query pronta pra achar duplicidade por documento normalizado está
em `docs/PENDENCIAS.md`, seção G — **rodada contra o banco local não achou
nenhuma (é dado de sandbox); produção ainda não foi checada, fica registrado
como pendência, não resolvido aqui**.

**IDEIA FUTURA, explicitamente NÃO implementada agora** (só registrada, a
pedido do dono): reservar ~20% da capacidade de cada ponto pra conteúdo
institucional/estratégico (hoje é 100% comercial). Fica pra quando o dono
pedir — não mexer em playlist/pacing pra isso sem novo pedido.

**Verificado:** `npm test` (novo `tests/anunciantes-normalizacao-documento.test.js`,
3 casos: pontuação removida, letra de CNPJ alfanumérico preservada, edição
também normaliza), Playwright em desktop e mobile (grade com/sem foto, telas
0/1/muitas, as 3 sub-abas, lista e detalhe de Anunciantes, hashes antigos
redirecionando certo), `npm run lint`/`sintaxe`/`formato`.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`.**

## Troca de plano com acerto agora redireciona pro Checkout aprovar (21/09/2026, este agente)
O San Checkout mudou de contrato NO MESMO DIA (`sancompany/san_checkout` commit
`9c21be1`, "Trocar de plano redireciona o pagador ao Checkout para aprovar o
acerto") — o dono testou o caminho de 17-18/09 (cobrava direto no cartão
salvo, sem o pagador ver nada) e reverteu: quando há diferença a pagar,
`POST /trocar-plano` agora responde `202` com `approvalUrl`, e só cobra depois
que o pagador aprova numa tela do próprio Checkout. Sem diferença
(rebaixamento/absorção < R$5), continua `200` na hora, sem redirect, igual
sempre foi.

**O que mudou no Mostraí**, pra acompanhar:
- `src/financeiro/routes.js` (`POST /anunciantes/me/trocar-plano`): novo
  ramo pro `202` — não aplica nada, só repassa `approvalUrl`/`expiresAt`/`amount`
  pro front. A linha `pendente_troca` fica como está.
- `src/financeiro/san-checkout.js` (`processarWebhookAssinatura`, evento
  `plano_trocado`): deixou de ser no-op. Agora só é no-op quando a
  assinatura já está `ativa` (caso síncrono, sem acerto); quando ainda está
  `pendente_troca`, este webhook é quem aplica a troca de verdade (marca
  trocada/ativa, atualiza `anunciantes.plano_id`, grava
  `cobrancas_confirmadas` se houve cobrança, manda o e-mail) — é o ÚNICO
  sinal de que a troca aconteceu no caso assíncrono.
- `public/anunciante/confirmar-plano.page.js` (`montarConfirmacaoTroca`):
  no `202`, redireciona `window.location.href = approvalUrl` (mesmo padrão
  que `assinar()` já usa pra assinatura nova).
- Docs atualizados: `docs/api.md`, `docs/funcional.md` (RN-52),
  `docs/PENDENCIAS.md` (seção G.9, com o limite conhecido: link nunca
  aprovado deixa uma linha `pendente_troca` órfã, inofensiva, sem
  varredura própria — fora de escopo desta entrega).

**Verificado:** `npm run check` (127/127 testes) contra Postgres local
real — dois testes novos usam linhas reais em `anunciantes`/`assinaturas`
(não um cliente de pool simulado: `pool.query` da dedupe do webhook e
`pool.connect` da transação da troca coexistem na mesma função, e simular
só `connect` trava o `query` por dentro do `pg-pool` — achado construindo
o primeiro teste, documentado no próprio arquivo). Não testado no
navegador contra um Checkout de verdade respondendo 202 (sandbox não tem
acesso de rede pro Checkout real) — só revisão do diff + testes de
unidade do lado do Mostraí.

**Pendência que este item resolveu, mas não a que motivou a pergunta
original:** a pendência 11 (antiga) do `PENDENCIAS.md`, sobre configurar o
San Checkout pra aceitar pedido avulso, segue corretamente marcada como
caída — o pedido avulso continua aposentado como caminho de troca de
plano, o `202` novo não trouxe ele de volta.

## Painel admin reorganizado: 25 telas → 12 módulos (21/09/2026, este agente)
Pedido do dono: reestruturar o admin inteiro (rascunho dele via GPT + pesquisa
de mercado + mapeamento do código real, tudo registrado em
`docs/specs/2026-09-21-redesenho-admin.md` e
`docs/specs/2026-09-21-admin-inventario-funcoes.md`), depois autorização direta
pra construir sem mais discussão item a item ("julgo olhando a tela").

**O que mudou, só isso:** navegação e agrupamento visual. `public/admin/index.page.js`
ganhou `MODULOS` (12 itens em 5 grupos: Mostraí/Operação/Comercial/Financeiro/Sistema)
no lugar do antigo `NAV` (25 itens em 5 grupos), um roteador novo (`irPara`,
`resolverAlvo`, `renderModulo`) e uma fileira de abas por módulo quando ele
agrupa mais de uma tela antiga. **Nenhuma função `render*()` foi reescrita** —
cada aba nova chama exatamente a função de antes, então toda edição inline,
toda regra de negócio e toda rota consumida continuam idênticas. Nova tela
`renderPendencias` (módulo "Pendências") reaproveita a mesma lista `ALERTAS`
e `RESUMO.filas` da Visão geral — nenhum dado novo.

**Compatibilidade:** os 25 hashes antigos (`#pontos`, `#criativos` etc.)
continuam abrindo a tela certa via `ALIASES_ANTIGOS` — nenhum `href="#x"` ou
`irPara('x')` espalhado pelas ~210 funções internas precisou mudar.
Verificado com Playwright: os 25 hashes antigos + os 12 módulos novos + todas
as sub-abas navegam certo, zero erro novo de console (só um CSP de estilo
inline pré-existente em `renderEventos`, não tocado).

**Bug achado e corrigido no caminho** (não estava no escopo, mas a própria
reorganização o expôs): `src/admin/metrica.js` comparava `p.status = 'ativo'`
num status que não existe desde a migration 045 — a amortização da aba
Performance (fundida com a Visão geral em abas) sempre dava zero, divergindo
do número certo da aba ao lado. Corrigido pra `p.status = 'em_operacao'`
(mesmo padrão já usado em `src/admin/routes.js`). `docs/erros/2026-09-21-metrica-amortizacao-status-errado.md`.

**Verificado, não só lido:** `npm run check` (125/125 testes) e toda a
bateria de `tests/e2e/` (01, 02, 03, 05, 06, 07, 08) contra Postgres local de
verdade + Chromium real. Dois ajustes nos próprios scripts de teste — `03-navegador.mjs`
e `05-navegador-modos.mjs` clicavam em `.nav-item[data-aba="x"]` (estrutura
antiga); passaram a navegar pelo hash antigo direto (`location.hash = 'x'`),
o que também serviu de teste real da promessa de compatibilidade.

**Dois achados pré-existentes, confirmados NÃO relacionados a esta mudança**
(já sabidos, não corrigidos, fora de escopo): `#navVendas` (03-navegador.mjs)
e `#navMeuPonto` (05-navegador-modos.mjs) — seletores do painel do
**anunciante**, removidos numa reestruturação de nav anterior (item 77 do
histórico desta sessão), scripts nunca atualizados depois. `tests/e2e/06-painel-bloqueio-plano.mjs`
também falha num rótulo renomeado ("Horas entregues no mês") no mesmo painel
— idem, já sabido, confirmado de novo agora.

**Deliberadamente fora desta rodada** (era o pedido original via GPT, mas o
dono cortou escopo — "tá muita coisa"): mover a edição densa de Pontos/Telas/Anunciantes/Comodato
pra página de detalhe com drawer; desduplicar o aviso de divergência de
ciclos e o texto "produto é do tier" (aparecem 3x: Planos, Anunciantes,
Comodato); o CSP inline-style pré-existente em Eventos/Diagnóstico. Tudo
com risco/decisão mapeado em `docs/specs/2026-09-21-redesenho-admin.md`,
seções 5 e 7, se um dia isso for retomado.

**Trabalhando na branch `claude/busy-noether-hheir2`, sem merge em `main`**
até o dono revisar visualmente — mesma regra que o rascunho do GPT já trazia.

## Advertiser dashboard redesigned
`public/anunciante/painel.html`, `painel.css` e `painel.page.js` agora formam um dashboard SaaS/AdTech responsivo: resumo executivo, KPIs, performance, relatório por ponto, cobertura positiva, biblioteca de criativos, pagamentos e candidatura recolhida sob CTA. Foram preservados endpoints, IDs funcionais, cálculos, filtros, comprovante, upload/exclusão, plano e candidatura. Validado com dados simulados realistas em Chromium nos viewports 1440×1000, 1280×800, 768×1024 e 390×844, sem erro de console nem overflow da página. Screenshots temporárias: `/tmp/painel-{desktop,notebook,tablet,mobile}.png` (não versionadas).

## Card "Faça parte da rede" — movimento obrigatório + segmento resolvido (21/09/2026, este agente)
Pedido direto do dono, depois da rodada de design acima: no card de candidatura a ponto do fim do painel (`montarCardPonto`, `painel.page.js`), "Movimento médio mensal" virou obrigatório (era opcional) — required no HTML e checado de novo no backend (`POST /conta/modos/:papel/pedir`, `src/conta/modos.js`), defesa em profundidade pra quem chamar a rota direto. Layout trocou o `field-row` de duas colunas (desalinhava rótulo/campo por causa do textarea vizinho) por dois campos empilhados. Rótulo alinhado com o mesmo campo em `public/modos.js` ("Média de pessoas que passam por mês"). Achado no caminho: `segmento` só olhava `categoria_livre` — conta que respondeu o ramo pelo catálogo fixo (`categoria_id`) mandava segmento vazio e caía em "outro" no admin sem motivo. Backend agora resolve os dois casos (`categoria_livre` direto, ou busca o nome por `categoria_id`); o front não manda mais esse campo. Teste `tests/e2e/08-candidatura-ponto.mjs` (9 checagens, os dois casos de segmento). Mergeado em `main` e verificado em produção.

**Achado fora de escopo, não corrigido:** `tests/e2e/03-navegador.mjs` quebra num seletor `#navVendas` que não existe desde a remoção da aba Vendas do topo (sessão anterior) — pré-existente, script nunca foi atualizado depois daquela mudança. As outras 17 checagens do script passam.

## Advertiser dashboard — segunda camada de refinamento (21/09/2026, este agente)
Depois de discussão em três pontas (dono, este agente e GPT, com pauta escrita explicitamente proibindo código até o dono autorizar) sobre o que o redesign do Codex deixou solto, o dono autorizou implementar. Mudou:
- **Marca**: as 2 ocorrências de "MostrAi" sem acento que existiam no texto do cliente (só nesta página) viraram "Mostraí", igual ao resto do produto (170 ocorrências).
- **Paleta**: o hero deixou de ser azul-marinho (`#172a46`→`#245b94`, cor que não existe em mais lugar nenhum) e virou laranja queimado escuro dentro da rampa de `--brand` (parado em `#9c4506` por contraste WCAG AA — branco sobre `--brand` puro dá só 2,3:1). Azuis escritos à mão em ícone/aviso/borda viraram tokens do design system.
- **Hero**: a faixa de 4 métricas (Plano/Horas/Exibições/Pontos), que duplicava os cards de "Resumo da campanha" logo abaixo, saiu. No lugar entrou um estado operacional — quantos pontos estão dando sinal agora e, se algum estiver fora do ar, há quanto tempo (mesmo limiar `HORAS_OFFLINE_ALERTA` que a tabela de pontos já usa).
- **Métricas**: "contratado" virou "previstas" (o número é derivado da duração do criativo, não uma promessa fixa); "Custo por exibição" (sempre R$ 0,01, ilegível) virou "Custo por 1.000 exibições" (mesma fórmula ×1000 no front, não é CPM — o Mostraí não mede audiência); média diária passou a dividir pelos dias decorridos desde o início real da campanha no mês, não pelo dia do mês (bug real: campanha nova aparecia com média artificialmente baixa); a barra de "Exibições por ponto" some com 1 ponto só (é sempre 100% por definição).
- Arquivos: `painel.css`, `painel.html`, `painel.page.js`, `src/anunciantes/routes.js` (nova query + cálculo de `mediaDiariaMes`), `docs/api.md`. Teste novo `tests/e2e/07-painel-design.mjs` (17 checagens). `npm run check` 125/125. Mergeado em `main` (fast-forward, sem conflito) e **verificado em produção** (`mostrai.sancocore.com.br`, `/health` 200, CSS/HTML/JS com a versão nova em múltiplas requisições — não numa só, porque a primeira bateu num nó de borda da Cloudflare ainda com cache antigo).
- **O que ficou pra depois, ainda em discussão com o GPT**: retomada de índice do app Android TV não é isso — não confundir; aqui os itens em aberto da PRÓPRIA discussão do painel foram: "1 de 7 escolhidos" (semântica conferida — são contagens diferentes, badge ganhou "· P em operação", mas não houve pedido pra ir além disso); card de "criativos" com métrica por peça (bloqueado — `exibicoes_contador` não tem `criativo_id`, só existe depois que o app de TV mandar o contrato de proof-of-play).

## Functional map
Inventário de site público, conta, anunciante, ponto, vendedor, player, Checkout, 25 seções admin e jobs em `docs/mapa-funcional-completo-2026-09-20.md`.

## Public review synchronized
Termos de Uso agora refletem o produto atual: conta nasce anunciante e vendedor só por convite; cobertura/vigência começam no pagamento sem espera por ponto; cancelamento é feito no painel; tempo é reservado por hora e a projeção mensal usa referência de 12h/dia.

## Infrastructure incident already resolved
Em 20/09/2026 a produção caiu porque a senha do Postgres foi trocada no Supabase sem atualizar `DATABASE_URL` no serviço e nos jobs Northflank. Foi corrigida nos três lugares; site, admin, `Conciliacao` e `Backup` foram confirmados. Detalhe: `docs/erros/2026-09-20-senha-do-postgres-divergente-entre-supabase-e-northflank.md`. Também foi confirmado que `ApuracaoBancoHoras` não existe no Northflank.

## Confirmed finding not fixed
`src/admin/metrica.js` usa o status antigo `p.status = 'ativo'` na amortização histórica. Pontos atuais usam `em_operacao`; a aba Métrica zera amortização e pode inflar margem. Visão geral está correta. Tratar quando o dono chegar nessa tela ou autorizar.

## Paused until explicit request
Player/proof-of-play e troca proporcional. (O banco de horas foi retomado e fechado em 25/09/2026 — decisão MANTER.) A ideia de banco de horas nos dois sentidos está em `docs/proximas-versoes.md`. Manter tudo registrado e não trabalhar espontaneamente. A concorrência da playlist saiu desta lista porque o dono autorizou e ela foi corrigida nesta sessão.

## Existing temporary diagnostic
`?debug=1` no player permanece disponível, mas não retomar teste/correção sem pedido.

## Playlist concurrency fixed
Após o dono confirmar que `&debug=1` funcionou na TV e autorizar retomar o caminho da playlist, as duas corridas do congelamento foram corrigidas. `src/playlist/congelamento-repository.js` agora serializa base e extras com advisory lock transacional por `(dispositivo, hora)`; `gerador.js` sempre monta a resposta a partir da base efetivamente vencedora. As regras da ADR-005 permanecem: base não muda, novos participantes entram no fim, repetições da frequência são legítimas. Testes em `tests/playlist-congelamento.test.js`. Não houve mudança em `/played`, métricas ou banco de horas.

## Do not undo
- Não recolocar cache em memória na playlist.
- Não restaurar Vendas/Meu ponto no topo.
- Não mudar custo por exibição para dividir pelo confirmado.
- Não editar migration aplicada nem versionar segredo.

## Next action
Aguardar a próxima tela/observação do dono. Classificar como bug, inconsistência, melhoria visual, decisão, legado ou não confirmado; checar impactos laterais antes de alterar.

## Plano do dono para os próximos dias (21/09/2026)
Ordem que ele deu: (1) terminar a revisão do painel admin e do painel do anunciante — o redesign do Codex "melhorou muito" mas não bateu 100%, **principalmente a parte visual**; ele pediu explicitamente pra ESTE agente (Claude) corrigir isso, não o Codex — em especial **voltar as cores pra paleta própria do Mostraí** (laranja `#ff7a1a`, ver `theme-color` nos HTMLs e `public/style.css`) onde o redesign tiver se afastado dela; (2) terminar o app Android TV da playlist (`docs/proximas-versoes.md`, "App Android TV nativo..."); (3) ~~trocar o San Checkout de sandbox pra produção~~ — **FEITO** (em produção, Pix e cartão reais homologados; conferido em 25/09/2026); (4) finalizar os testes. Estimativa dele: ~2 dias de trabalho até poder vender; depois disso "só vai sobrar ir atrás do anunciante" (prospecção, fora do escopo de código).

## Item em aberto, agora especificado mas DEFERIDO — não implementar sem novo pedido (21/09/2026)
A "promoção de trazer gente de fora" mencionada antes (e que ficava sem detalhe) foi explicada pelo dono: dá um **crédito pro comodato**, e **quanto mais crédito, mais o plano do ponto sobe de nível**. Ele foi explícito: "**fica pendente também**" — não construir agora. Antes de começar quando ele pedir, checar contra o que já existe (pode ser extensão do `src/indicacoes/` — que já libera upgrade de plano por indicação em 3 limiares — ou algo separado ligado ao comodato/`credito_comodato_mensal`); não assumir qual dos dois sem perguntar, o mecanismo exato (o que conta como "trazer gente de fora", quanto vale cada crédito, a curva de nível) não foi dado.

## Revisão visual/funcional das telas — três ainda faltam (21/09/2026)
Depois do painel do anunciante fechado nesta sessão, o dono listou o que falta revisar: **1) painel admin, 2) painel do ponto/comodato, 3) painel do vendedor**. Sem pedido de começar ainda — só registrado pra não perder a ordem.

**Item já pautado pra quando a revisão do admin começar:** conta própria virar preenchimento elástico do vazio da hora (não frequência fixa) e configuração por criativo (alcance + frequência/"plano" por peça, não por conta) — ver `docs/proximas-versoes.md`, "Conta própria vira preenchimento elástico do vazio, configurada por criativo". Nasceu de uma investigação desta sessão sobre por que o cartão institucional aparece tanto — não era bug, era o desenho atual (RN-40) mesmo, e o dono decidiu mudar. **Correção (21/09/2026, mesma sessão):** este handoff chegou a afirmar que a aba "Meus anúncios" do admin estava quebrada por listar só `pendente`. **Era falso alarme** — só o *default* da rota é `pendente` (`src/admin/routes.js:16`); a aba pede `?status=todos` (`public/admin/index.page.js:718`) e o repositório trata isso (`src/anunciantes/criativos-repository.js:52-56`). O bug real existiu e foi corrigido em `7b4d173` (15/09/2026). Não "consertar" de novo o que já está certo — se a aba estiver vazia, checar se a conta própria existe e se tem criativo enviado.

## margemVmin — reafirmado que precisa ser por lado (4 valores), não só por tela (21/09/2026)
O dono apontou de novo: `margemVmin` tem que vir do admin (por tela), e como
**4 valores independentes** (um por lado — topo/base/esquerda/direita), não
um número só igual nos 4 lados. A ideia já estava registrada em
`docs/proximas-versoes.md` ("Margem e orientação por tela configuráveis no
admin, não só na URL") pensando no player web; esta sessão atualizou essa
entrada pra também cobrir o app Android nativo (que reproduz o mesmo
problema: `ConfigAparelho.margemVmin`/`ConfigExterna.Dados.margemVmin` são
um `Float` único aplicado igual nos 4 lados por
`PlayerActivity.aplicarMargemOverscan()`). Espelhado em
`sancompany/playlist.mostrai` (`docs/pendencias.md` e
`docs/proximas-versoes.md`), reconciliando com um registro concorrente que
outra sessão já tinha feito lá (faltava a nuance dos 4 lados). **Nada
implementado** — só registro, como pedido.

## playlist.mostrai — entrega de provisionamento revisada, nada a mudar aqui (21/09/2026)
A outra sessão entregou `ConfigExterna` (lê `mostrai-config.json` de um pendrive/volume externo montado, mesmos 5 campos do provisionamento por `adb`/build embutido). Conferido: é 100% client-side, nenhuma chamada nova ao backend, nenhum campo que o `sancompany/mostrai` precise passar a aceitar. Build + 53 testes verdes localmente (SDK Android montado em `/opt/android-sdk` nesta sessão pra verificar de verdade, não só ler). PR #1 (`playlist.mostrai`) segue em draft, aguardando o dono testar em hardware real.
