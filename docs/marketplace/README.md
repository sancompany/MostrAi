# Marketplace de Lojas — porta de entrada

Lojas de terceiros (empresas de mídia exterior e indoor: outdoor de lona,
placa de beira de pista e de rodovia, frontlight, empena, totem, painel de
LED, tela digital) com vitrine pública dentro da Mostraí.

**Comunicação (regra do dono, 03/12/2026):** o Marketplace é um catálogo
aberto a **qualquer formato de mídia, físico ou digital**, que possa ser
ofertado como ponto — nunca só "painel de LED". Texto novo de tela, e-mail
ou documento cita os formatos físicos junto com os digitais (Home,
`/marketplace`, `/anunciante/criar-loja`, painel da loja, Termos §7.1). O
ponto já tem o que um outdoor estático precisa: `medidas`, localização,
fotos, `duracao_anuncio` (período da veiculação, ex.: 14 dias de lona) e
`horario_exibicao` opcionais, WhatsApp e preço médio opcional. Os tipos do
filtro continuam os 6 da migration 123 (`tela_indoor`, `painel_led`,
`totem`, `outdoor`, `empena`, `outro`); "outdoor" cobre lona, placa de
rodovia e frontlight. **Modelo comercial único desde a
consolidação de 03/12/2026 (migration 129):** três planos mensais — Start
R$29, Essencial R$69, Pro R$99 — só no cartão, pelo San Checkout, com 3 dias
grátis sem cartão a partir da aprovação. "Por taxa" e "Anual+" seguem no
banco só para as lojas que já estavam neles; não há contratação nova neles.

**O funil:**

```
criar conta → candidatura com o PLANO escolhido → aprovação no Admin
  → 3 dias grátis, SEM cartão (loja ativa e na vitrine)
  → configuração da loja → aprovação de CADA ponto → vitrine
  → "Assinar no cartão" no painel (1ª mensalidade cobrada NA HORA)
  → sem assinatura paga no fim do teste: sai da vitrine sozinha
```
Decisão do dono em 26/11/2026; exceção registrada no `CONSTRAINTS.md`
("Exceções registradas"). Auditoria e plano completos: os relatórios de
26/11/2026 (`AUDITORIA-MARKETPLACE-LOJAS-2026-11-26.md`, fora do repositório).

## Estado

| Etapa | Situação |
|---|---|
| 1 — Linha de base | Suíte de `main` em `1f98b56`: 1366/1366 |
| 2 — Filtro central `loja_id IS NULL` nas 15 consultas que vazam | **não feita** — não é necessária enquanto nenhum espaço de loja vira `pontos`/`dispositivos` (modo Completo) |
| 3 — Lojas, planos e assinaturas da loja, vitrine e contato | **feita** (migration 123, `src/lojas/`) — desligada sem `MARKETPLACE_ATIVO=1` |
| Telas e governança do Modo Vitrine | **feita** (migration 124): trava de moderação do Admin, retenção de 12 meses dos contatos, upload de logo/foto, Admin → Lojas (lojas, planos de loja, moderação), painel da dona (`/anunciante/minha-loja`), páginas `/marketplace` e `/loja/<slug>` — tudo desligado sem `MARKETPLACE_ATIVO=1` |
| Refinamentos do Modo Vitrine | **feita** (migration 125): candidatura pela Home ("Criar minha loja") e aprovação no Admin, formatos/pacotes, benefícios, 4 status de disponibilidade, avaliações moderadas (nota inicial 5,0 · Novo), card enxuto e página `/loja/<slug>/<espaco>` — desligado sem `MARKETPLACE_ATIVO=1` |
| Funil completo | **feita** (migration 126): modalidade na candidatura (taxa, Mensal, Anual+), condições comerciais estruturadas para a V2 do San Checkout, gate de pagamento (`aguardando_pagamento`), curadoria individual de cada espaço (fila no Admin, aprovar ou pedir ajuste com motivo, mudança crítica volta à fila), filtros/ordem/busca da vitrine, prévia de link (`og:*`) e compartilhar, anti-spam (campo isca e envio repetido), avisos no painel |
| Pacote da auditoria (01/12/2026) | **feita** (migration 127): e-mails pela fila (`src/lojas/emails.js` — Admin, dona, lead, contrato), imagens regravadas sem EXIF/GPS e redimensionadas com o arquivo antigo fora do bucket, LGPD na exclusão da conta (loja anonimizada na hora, fiscal 5 anos, expurgo), curadoria do perfil público (nome, logo, telefone, e-mail), CPF/CNPJ com dígito verificador, limitador do pedido por destino (CGNAT), filtros longe do botão do WhatsApp no celular, `/sitemap.xml` com as lojas |
| Etapa 1 de refinamento (03/12/2026) | **feita** (migration 128): conta única → "Criar loja" (volta ao formulário depois do login/cadastro, CTAs na Home, no menu público e no painel da conta, formulário preenchido com a conta, CPF ou CNPJ — razão social obrigatória só com CNPJ), planos Start/Essencial/Pro com limite de espaços (3/10/ilimitado) e destaque na vitrine (Pro → Essencial → Start), painel da dona em 5 abas (identidade, comercial, conteúdo e galeria, personalização e SEO, publicação e plano), pré-visualização, página da loja com banner, selo, categoria, horários, endereço e mapa, redes, galeria e "Falar no WhatsApp" |
| Consolidação final (03/12/2026) | **feita** (migration 129): modelo único (3 planos mensais no cartão, San Checkout, `src/lojas/checkout.js`), 3 dias grátis sem cartão a partir da aprovação, bloqueio automático (fim do teste, cartão recusado ou renovação cancelada passada a tolerância), troca de plano antes do 1º pagamento, "assinar de novo", conciliação horária; ponto com duração do anúncio, horários de exibição, WhatsApp próprio e até 4 fotos extras; card e página do ponto com o card da loja; métricas do Pro; seção do Marketplace na Home; Termos §7 e Política atualizados |
| Categorias criadas pela loja (03/12/2026) | **feita** (migration 130, `lojas_categorias` com RLS): a dona cria, renomeia, reordena e exclui as categorias dela na aba "03 Conteúdo & produtos" (até 30), escolhe a categoria de cada ponto (ou "Sem categoria", com atalho para criar sem sair do formulário); a categoria aparece no card, na página da loja (pílulas de filtro), na página do ponto e na vitrine (filtro e busca, com o destaque Pro → Essencial → Start mantido) |
| Telas de loja no player (modo Completo) | não feita — exige a Etapa 2 antes |
| Venda ao comprador, pedido, split | **vetada** até a V2 do San Checkout (conta PJ, subcontas) |
| Cobrança do plano de loja pelo San Checkout | **feita** na consolidação — o Admin ainda pode registrar pagamento combinado por fora |
| Cobrança da taxa por venda | não existe — não há venda pela plataforma até a V2; a loja por taxa fica na vitrine sem pagar nada à Mostraí até lá |

## Modelo comercial único (consolidação, 03/12/2026)

| Plano | Valor | Pontos ativos | Destaque | Extra |
|---|---|---|---|---|
| Start | R$ 29/mês | 3 | nível 1 | vitrine + WhatsApp |
| Essencial | R$ 69/mês | 10 | nível 2 (antes do Start) | selo "Loja Verificada" |
| Pro | R$ 99/mês | ilimitado | nível 3 (topo) | selo "Pro" + métricas |

Decisões do dono (03/12/2026): teste **grátis sem cartão** e o teste
**começa na aprovação do Admin**. O San Checkout não tem carência (API.md
7.6), então a 1ª mensalidade é cobrada quando a dona assina; nenhum texto
promete cobrança automática depois do teste.

- **Teste** (`planos_loja.dias_teste`, 3 nos oficiais; `assinaturas_loja.teste_ate`
  = início + 2). Um só por loja: "assinar de novo" nunca ganha outro.
  Visibilidade (`visivelSql`): sem pagamento e com teste/checkout, a loja
  aparece até `teste_ate`; depois, só com `pago_ate + tolerância >= hoje`.
  `situacao`: `teste_encerrado`; sem teste e sem pagamento,
  `aguardando_pagamento`.
- **Cartão** (`src/lojas/checkout.js`). O id que vai ao Checkout é
  `assinaturas_loja.checkout_id` = `loja-<uuid>` (CHECK no banco). A rota
  `GET /plano/:id` e o processador `assinatura` da inbox de webhooks da Core
  só **desviam pelo prefixo**: UUID puro segue o caminho de sempre da Core.
  Mesma chave, mesmo HMAC, mesmo token de renovação (é o mesmo contratante
  no Checkout).
  - `criada`/`cobranca_confirmada` → `creditarCiclo`: um mês por `chargeId`
    (UNIQUE em `assinaturas_loja_pagamentos.charge_id`), emenda no último dia
    pago se dentro da tolerância, `fim = pago_ate + tolerância`; ativa a loja
    em `aguardando_pagamento`. Valor diferente do plano: evento
    `pagamento_valor_divergente` para o Admin.
  - `cobranca_falhou` → `cobranca_falhou_em` + e-mail com o link de troca de
    cartão (`&renovar=<token>`). A loja segue na tolerância e sai depois.
  - `cancelada` → sem nada pago é só desistência do pop-up; pago, a
    renovação para e `fim = pago_ate` (sem tolerância).
  - `cobranca_estornada` total / `cobranca_contestada` → o ciclo é desfeito
    (`pago_ate` volta ao anterior). Parcial: só histórico.
  - Documento diferente do confirmado: nada é creditado. Aviso de outra
    assinatura da Asaas (trocada pelo link de cartão): só histórico. Os avisos
    sem crédito são deduplicados em `lojas_checkout_eventos`
    (`evento|eventoId`).
  - **Conciliação** (`conciliar`, de hora em hora junto da retenção, 30 por
    volta em ordem aleatória): checkout aberto nos últimos 3 dias sem
    pagamento, e a janela de renovação. Usa `consultarAssinatura` da Core.
- **Dona** (aba 05): assinar (link do Checkout), atualizar cartão, cancelar
  renovação (cancela no Checkout ANTES de marcar aqui), trocar de plano
  antes do 1º pagamento (cabendo os pontos) e assinar de novo depois que o
  mês pago acabou. Depois de pago, a assinatura não muda de valor (§5.6 do
  Checkout): troca = cancelar e assinar de novo.
- **Admin**: aprova só nos planos mensais (taxa e anual: 400), com o plano
  escolhido marcado; encerrar a loja ou cancelar o contrato também cancela
  no Checkout. **Suspender não cancela o cartão** (a loja sai da vitrine; se
  a suspensão for longa, o Admin cancela o contrato).
- **Ponto**: `duracao_anuncio`, `horario_exibicao`, `whatsapp` (vazio = o
  da loja; o botão usa `whatsapp_contato`), `fotos_urls` (até 4, sem EXIF,
  arquivo apagado ao tirar). Mudar fotos ou WhatsApp de ponto aprovado volta
  à curadoria.
- **Métricas do Pro** (`lojas_metricas_dia`): visualizações das páginas da
  loja e do ponto (contadas nas APIs públicas) e cliques no WhatsApp
  (`POST /marketplace/api/lojas/:slug/whatsapp`, beacon). Só contadores, sem
  IP nem cookie; 400 dias.

## Regras (o que o código garante)

- **Isolamento da rede própria.** Tabelas próprias: `planos_loja`,
  `lojas`, `assinaturas_loja`, `assinaturas_loja_pagamentos`,
  `lojas_espacos`, `lojas_espacos_formatos`, `lojas_espacos_avaliacoes`,
  `lojas_contatos`, `lojas_eventos`, `lojas_categorias`.
  - Nada lê ou escreve `planos`, `assinaturas`, `ciclos_contratados`,
    `obrigacoes_veiculacao`, `pontos`, `dispositivos` ou a playlist.
  - A única linha da Core que muda é `anunciantes.papeis`, que ganha o
    rótulo `loja`.
  - Prova: teste "rede própria intacta" em `tests/marketplace-lojas.test.js`
    (caminho no contrato) e em `tests/marketplace-funil.test.js` (caminho
    por taxa e a curadoria inteira). A mesma tela e hora geram a mesma
    playlist antes e depois de existirem lojas, e a conta anunciante que vira
    loja não ganha plano, assinatura, ciclo nem obrigação. As rotas da Core
    passam pelo router do Marketplace sem ser tocadas, ligado ou desligado.
- **Modalidade comercial** (migration 126). A empresa escolhe na
  candidatura (`modalidade_solicitada`); o Admin confirma ou troca na
  aprovação (`modalidade`):
  - **Por taxa** — sem mensalidade. O Admin define na aprovação o
    percentual da Mostraí sobre cada venda feita pela plataforma
    (`lojas.taxa_percentual`, de 0 a 30%). A tarifa do meio de pagamento de
    cada pedido é **sempre da loja**, sem isenção: `isencao_tarifa_gateway`
    é travada em `false` no banco (CHECK) — isentar exige decisão nova e
    migration nova. Como ainda não há venda pela plataforma (V2 do San
    Checkout), nada é cobrado hoje.
  - **Mensal** e **Anual+** — contrato por prazo (`assinaturas_loja`) com o
    plano escolhido pelo Admin; o percentual para vendas futuras é o do
    plano, copiado na assinatura.
  - O banco amarra: percentual na loja só por taxa (CHECK
    `lojas_taxa_da_modalidade`); `aguardando_pagamento` só no contrato.
  - O Admin muda as condições depois ("Alterar condições…" na ficha): o
    percentual, ou a modalidade — para o contrato, com uma assinatura ativa
    daquela modalidade criada antes; para a taxa, com o percentual (a loja
    que esperava o primeiro pagamento fica ativa na hora, sem pagamento
    inventado).
- **Plano de loja** (`planos_loja`):
  - **Mensal**, ou **Anual+** com 12 meses ou mais. Valores definidos no
    Admin; nenhum vem de migration — **o Admin cria os planos antes de
    aprovar a primeira loja no contrato**.
  - `taxa_percentual` é o valor contratado para quando houver venda; nesta
    versão nada é cobrado por ele.
- **Assinatura** (`assinaturas_loja`):
  - copia o plano na hora;
  - o fim é início + prazo − 1 dia (o último dia é inclusivo, no relógio de
    Matão);
  - uma ativa por loja; a renovação só depois de vencer, e a vencida vira
    `encerrada`;
  - pagamento registrado pelo Admin estende `pago_ate` e é imutável.
- **Gate de pagamento** (migration 126). Aprovada no contrato, a loja fica
  em `aguardando_pagamento` até o Admin registrar o primeiro pagamento:
  - fora da vitrine (página, API e busca);
  - o painel da dona abre só para ler, com as instruções (o contrato
    aprovado, "combine o pagamento com a Mostraí" e o botão para o contato);
    tudo o que configura a loja (perfil, logo, espaços, fotos, formatos)
    responde 409 até lá;
  - o botão de status do Admin não ativa (409): quem ativa é o pagamento
    registrado (`registrarPagamento`, na mesma transação). Encerrar continua
    possível.
  - Por taxa não há gate: a aprovação já ativa e a dona configura a loja.
- **Vitrine.** A loja aparece quando:
  - está `ativa`;
  - a conta não está suspensa nem excluída;
  - **por taxa**: só isso; **no contrato**: a assinatura está ativa e
    vigente hoje, e o último dia pago + a tolerância (`dias_tolerancia`) não
    passou.

  Fora disso ela some sozinha, sem tarefa agendada. A `situacao` calculada
  diz o porquê: `na_vitrine`, `rascunho`, `aguardando_pagamento`,
  `suspensa`, `encerrada`, `conta_indisponivel`, `sem_assinatura`,
  `aguardando_inicio`, `vencida`, `inadimplente`.
- **Curadoria de cada espaço** (migration 126). A dona não publica direto:
  - "Enviar para aprovação" põe o espaço em `pendente_aprovacao` (com
    `enviado_em`) e na fila do Admin (**Lojas → Espaços pendentes**, com
    contador), do envio mais antigo para o mais novo, com fotos,
    localização, formatos, benefícios e preços para conferir;
  - o Admin **aprova** (vai a `publicado`, com `aprovado_em` e
    `aprovado_por`) ou **pede ajuste** com motivo (3–500 caracteres; vai a
    `ajuste_solicitado` e a dona vê o motivo no painel e reenvia);
  - **mudança crítica num espaço aprovado** — nome, tipo, endereço, bairro,
    cidade/UF, coordenadas, preço, foto nova, formato criado/editado/
    removido — derruba a aprovação: o espaço na vitrine volta para a fila
    (sai da vitrine até a revisão); a resposta diz `revisao_exigida: true` e
    o painel avisa. Mudança comum (descrição, disponibilidade, benefícios,
    medidas, ordem) e "mudar" para o mesmo valor não mexem na aprovação;
  - pausar e voltar sem mudança crítica volta direto para a vitrine;
    `ultima_aprovacao_em` mostra ao Admin que é reenvio;
  - o banco não deixa `publicado` sem aprovação vigente (CHECK
    `lojas_espacos_publicado_aprovado`), ajuste sem motivo nem fila sem
    envio. Espaços já publicados antes da 126 contam como aprovados
    (`aprovado_por = 'migration 126'`).
- **Vitrine pública** mostra só o que é da vitrine: nunca documento, razão
  social, conta nem contrato.
- **Contato** só para loja visível e espaço publicado dela. Fica com a loja
  e o Admin. Dado de terceiro: fora da exportação da conta da loja
  (`docs/inventario-de-dados.md`).
  - **Retenção: 12 meses** desde o envio, lido ou não. Expurgo de hora em
    hora (`expurgarContatosAntigos`, iniciado em `src/server.js`). O
    formulário avisa o prazo a quem escreve.
- **Moderação** (migration 124). O Admin **bloqueia** um espaço com motivo:
  - o espaço sai da vitrine na hora (`pausado`), perde a aprovação e a dona
    não o reenvia — a rota dá 409 e o banco recusa (CHECK
    `lojas_espacos_bloqueado_fora_da_vitrine`); bloqueado na fila sai da
    fila e não é aprovado;
  - ela continua editando o resto (descrição, foto) e vê o motivo no painel;
  - **liberar** só destrava: o espaço segue pausado e, para voltar, passa de
    novo pela curadoria;
  - bloqueio e liberação ficam no histórico da loja (`lojas_eventos`).
- **Imagens** (logo, foto do espaço) só por upload: tipo pelos bytes, até
  5 MB, no Storage da Mostraí (a CSP só mostra imagem de lá). URL livre no
  JSON é ignorada.
- **Cadastro.** A dona preenche razão social e documento enquanto a loja
  está em `rascunho`; depois de ativa, só o Admin muda. O endereço
  `/loja/<slug>` nunca muda (link divulgado quebraria).

- **Candidatura** (migration 125). A empresa pede a loja pela própria conta
  (`/anunciante/criar-loja`, botão da Home e do menu):
  - nasce em `rascunho`, com `candidatura_em` e endereço sugerido do nome
    fantasia (`-2`, `-3`… se já usado), **sem** o papel `loja` — o painel não
    abre (403) até a aprovação;
  - escolhe a modalidade (obrigatória: por taxa, Mensal ou Anual+);
  - o Admin aprova numa transação só: confirma (ou troca) o endereço e a
    modalidade, define o percentual (taxa) ou vincula o plano (Mensal/
    Anual+, da mesma modalidade — senão 409), dá o papel `loja` e, no
    contrato, cria a assinatura; por taxa a loja fica `ativa`, no contrato
    `aguardando_pagamento`. Qualquer falha desfaz tudo. A loja criada pela
    Mostraí ("Nova loja") passa pela mesma aprovação;
  - ou recusa com motivo (a conta vê); o cadastro da recusada é anonimizado
    em 6 meses. Uma loja por conta: a conta recusada não se candidata de novo
    sozinha (fala com a Mostraí).
- **Disponibilidade** do espaço (`disponivel`, `parcialmente_lotado`,
  `temporariamente_indisponivel`, `indisponivel`) é o selo da vitrine e não
  mexe na publicação: o espaço publicado e indisponível continua na vitrine
  com o selo.
- **Formatos/pacotes** por espaço (até 20): nome, duração (s), exibições por
  hora e preço por período — ou sob consulta. O pedido de orçamento pode
  apontar um formato do espaço; o nome fica copiado no pedido.
- **Benefícios**: até 12 itens por espaço.
- **Avaliações**: qualquer visitante avalia (limitador por IP); entram
  pendentes e só a aprovada pelo Admin aparece e conta na média
  (`nota_media`/`avaliacoes_total`, recalculados na transação da moderação).
  Sem avaliação aprovada, a vitrine mostra **5,0 · Novo** (decisão do dono,
  30/11/2026), e a página do espaço explica que é a nota de partida, não de
  cliente. Recusada sai em 6 meses. O mesmo nome no mesmo espaço em 24 h é
  recusado (409).
- **Vitrine: filtros, busca e ordem** (varredura de 30/11/2026). Cidade/UF
  (só as cidades com espaço hoje, `GET /marketplace/api/filtros`), tipo de
  mídia, disponibilidade (uma das quatro ou "com vaga" = disponível ou
  parcialmente lotado), busca por nome do espaço, bairro, cidade ou loja
  (curinga é texto), e ordem: **mais recentes** (aprovados por último,
  padrão), **melhor avaliados** (média das aprovadas; o "5,0 · Novo" vai
  para o fim) ou por cidade. Tudo no endereço (`?q=&cidade=&uf=&tipo=&
  disponibilidade=&ordem=`): o link compartilhado abre filtrado. Estado
  vazio diz se a vitrine está vazia (com o convite para criar loja) ou se o
  filtro não achou nada (com "Limpar filtros").
- **Compartilhar e prévia de link.** `/loja/<slug>` e
  `/loja/<slug>/<espaco>` saem com `og:title`, `og:description`,
  `og:image` (a foto do espaço, a logo da loja ou a marca da Mostraí — só
  endereço `https`), `twitter:card` e `canonical`; botões "Compartilhar"
  (compartilhamento do aparelho, ou copia) e "Copiar link".
- **Anti-spam** dos formulários públicos (contato e avaliação), além do
  limitador: campo isca `site` escondido (preenchido, a resposta é a de
  sucesso e nada é gravado) e o mesmo pedido (e-mail e mensagem) para a
  mesma loja em 10 minutos é recusado (409, com a mensagem clara de que já
  foi enviado). Nenhum IP é guardado.
- **Avisos.** Painel da dona: situação da candidatura e do pagamento, espaço
  aprovado, em análise ou com ajuste pedido (com o motivo), pedidos não
  lidos (contador). Admin: contadores de candidaturas, espaços pendentes de
  aprovação e avaliações a moderar (`GET /admin/lojas/filas`; o
  `/admin/resumo` da Core não muda).
- **Card enxuto**: a vitrine e a página da loja mostram só foto, logo da
  loja, nome, estrelas e selo; descrição, formatos, benefícios, mapa,
  avaliações e o pedido ficam na página do espaço.
- **Planos e limite de espaços** (migration 128). Start (R$ 29, 3 espaços,
  destaque 1), Essencial (R$ 69, 10, destaque 2, selo "Verificada") e Pro
  (R$ 99, ilimitado, destaque 3, selo "Pro"), mensais; seed idempotente
  (`ON CONFLICT DO NOTHING`: plano que o Admin já criou com o mesmo id fica
  como está). O contrato copia limite e destaque do plano. Espaço ativo =
  fora de `arquivado`; criar ou desarquivar com o limite cheio → 409, com a
  linha da loja travada (dois envios ao mesmo tempo não passam do limite).
  Loja por taxa (sem contrato): limite 3, sem destaque (`LIMITE_SEM_PLANO`,
  decisão provisória). A vitrine ordena pelo destaque antes da ordem
  escolhida.
- **Vitrine institucional** (as 5 abas). O que identifica a loja para quem
  compra — nome, logo, **banner**, telefone, **WhatsApp**, e-mail e o
  **endereço `/loja/<slug>`** — muda só depois da revisão do Admin (loja
  aprovada). Categoria, endereço e mapa, horários, redes, site, cores, SEO e
  a **galeria** (até 8 fotos, CHECK no banco) vão direto; o Admin tira foto
  da galeria pela ficha. Redes e site só `http(s)` e, nas redes, só o
  domínio delas. Banner e galeria passam pelo mesmo FFmpeg da logo (sem
  EXIF/GPS, até 1600 px, JPEG). A pré-visualização mostra a página com o
  que está em revisão e os espaços ainda não publicados, `noindex`.

- **Categorias da loja (migration 130).** Cada loja cria as dela — não há
  lista fixa; o `tipo` do espaço continua sendo do sistema.
  - Até 30 por loja (`LIMITE_CATEGORIAS`, 409 acima disso); nome de 2 a 60
    caracteres, normalizado (espaços e caracteres de controle), sem `<`/`>`
    (400) e sem repetir na loja, sem diferença de maiúscula ou acento (409 —
    o `slug` é único por loja).
  - O espaço só aponta para categoria da MESMA loja: o código recusa (400) e
    o banco também (chave composta `(categoria_id, loja_id)`).
  - Excluir a categoria nunca apaga espaço: `ON DELETE SET NULL
    (categoria_id)` — o ponto fica "Sem categoria" e continua publicado; a
    resposta diz quantos ficaram assim.
  - Trocar a categoria não é campo crítico: o ponto aprovado não volta para
    a curadoria. A categoria não passa pela curadoria (é organização, não
    conteúdo novo); o Admin vê e pode excluir em Admin → Lojas → ficha.
  - Loja aguardando pagamento ou encerrada só lê (409 ao escrever).
  - A exclusão da conta apaga as categorias junto dos espaços.
  - Prova: `tests/marketplace-categorias.test.js`.

## Telas

Mapa completo, tela por tela, com as entradas, as saídas e o estado desligado: `docs/marketplace/telas.md`.

- **Admin → Lojas** (`public/admin/lojas.js`; o item só aparece com a
  chave ligada, via `GET /admin/marketplace/estado`):
  - *Lojas*: lista com situação; ficha com aprovação (modalidade,
    percentual ou plano), condições comerciais ("Alterar condições…"),
    status (suspender, reativar, encerrar, com motivo), cadastro e logo,
    contrato (criar, renovar, cancelar, registrar pagamento manual — o
    primeiro ativa a loja que o aguardava), espaços com bloquear/liberar,
    contatos e histórico de assinaturas, pagamentos e eventos; nova loja
    a partir da busca de conta (põe o papel `loja`).
  - *Candidaturas* (com contador): os dados da empresa e a modalidade
    pedida; "Aprovar…" (endereço, modalidade, percentual ou plano, início)
    ou "Recusar…" com motivo.
  - *Espaços pendentes* (com contador): cada espaço enviado com foto, mapa,
    formatos, benefícios e preço; "Aprovar" ou "Pedir ajuste…" com motivo.
  - *Planos de loja*: Mensal e Anual+ (criar, editar, ativar/desativar).
  - *Moderação*: todos os espaços, publicados primeiro, com bloquear/liberar.
- **Painel da dona** (`/anunciante/minha-loja`, aba "Minha loja" do
  painel da conta para quem tem o papel `loja`): avisos no topo (pagamento
  pendente com as instruções, espaços com ajuste pedido, pedidos não lidos),
  modalidade e condições, situação do contrato (vencido, inadimplente, fora
  da vitrine), espaços (criar, editar, foto, "Enviar para aprovação",
  pausar, arquivar — com o status da curadoria e o motivo do ajuste; enviar
  desligado se bloqueado), pedidos de orçamento (lido, respondido,
  responder por e-mail/WhatsApp) e a **configuração em 5 abas** (01
  Identidade: nome, descrição, logo, banner · 02 Informações comerciais:
  categoria, endereço e mapa, telefone, WhatsApp, e-mail, horários, redes,
  site · 03 Conteúdo & produtos: "Categorias da minha loja" (criar,
  renomear, reordenar, excluir, com a contagem), galeria e "N/M pontos
  ativos" com atalho para os espaços · 04 Personalização & SEO: endereço da página, cores,
  título e descrição · 05 Publicação & plano: status, visibilidade, plano e
  "Pré-visualizar página"). Aguardando pagamento: tudo só para ler (a
  prévia abre).
- **Público**: `/marketplace` (busca, filtros, ordem — com o destaque do
  plano antes — e estados vazios; selo no card), `/loja/<slug>` (banner,
  cores e logo, selo, categoria, onde fica e mapa, horários, redes, galeria,
  "Falar no WhatsApp", espaços, compartilhar, formulário de contato; título
  e descrição do SEO da loja) e `/loja/<slug>/<espaco>`. Sem checkout. `public/vitrine/`,
  páginas em `src/lojas/paginas/`.

## Rotas

`docs/api.md`, seção "Marketplace de Lojas".

Categorias (migration 130): `GET|POST /anunciante/api/minha-loja/categorias`
e `PATCH|DELETE /anunciante/api/minha-loja/categorias/:id` (o mesmo em
`/conta/loja/categorias`, que é o que o painel usa); `categoria_id` no
`POST`/`PATCH` dos espaços; `?categoria=` em `/marketplace/api/espacos`;
Admin em `/admin/lojas/:id/categorias`.

Refinamentos (migration 125):

- **Home e menu**: "Criar minha loja" na Home e "Marketplace" no menu
  público; "Criar loja" no menu da conta sem loja — só com a chave ligada
  (`GET /marketplace/api/estado`, guardado 5 min na aba).
- **Criar minha loja** (`/anunciante/criar-loja`, layout público): sem
  sessão, leva a criar conta ou entrar; com sessão, o formulário ou o
  andamento da candidatura.
- **Admin → Lojas → Candidaturas** (com contador): os dados para conferir e
  o "Aprovar…" (endereço, plano, início). **Avaliações** (com contador):
  aprovar ou recusar.
- **Painel da dona**: disponibilidade no próprio card, benefícios no diálogo
  do espaço e o diálogo **Formatos**.
- **Página do espaço** `/loja/<slug>/<espaco>`: título, descrição e
  `og:image` no HTML; formatos com "Quero este", benefícios, mapa,
  avaliações e o formulário de avaliação.

## San Checkout V2 — de onde ler as condições

A venda ao comprador e o split são vetados até a V2 (`CONSTRAINTS.md`). Quando
ela existir, as condições de cada loja estão num lugar só:
`repository.condicoesComerciais(lojaId)` (e `ficha.condicoes` na API do Admin
e da dona):

| Campo | De onde vem |
|---|---|
| `modalidade` | `lojas.modalidade` — `taxa`, `mensal` ou `anual` (aprovada) |
| `modalidade_solicitada` | `lojas.modalidade_solicitada` — o pedido da candidatura |
| `taxa_percentual` | por taxa: `lojas.taxa_percentual` (0–30%); no contrato: `assinaturas_loja.taxa_percentual` (copiado do plano) |
| `origem_taxa` | `loja` ou `assinatura` |
| `assinatura_id`, `plano_loja_id` | o contrato ativo (só no contrato) |
| `isencao_tarifa_gateway` | `lojas.isencao_tarifa_gateway` — sempre `false` (CHECK): a tarifa do meio de pagamento é da loja |

Cada mudança fica em `lojas_eventos` (`loja_aprovada`,
`condicoes_comerciais`), com quem fez e quando.

## Limites conhecidos desta versão

- **Avaliação.** O limitador da Mostraí (`limiteTentativas`) conta **toda**
  requisição por IP e rota — 10 a cada 15 minutos, no banco. Junto vêm o
  campo isca e a recusa do envio repetido.
- **Pedido de orçamento** (desde 01/12/2026). Baldes por destino além do IP
  (`limitePorBaldes`), para não travar quem divide IP (CGNAT): em 15 min, 5
  do mesmo IP para a mesma loja e espaço, 40 do mesmo IP no total, 30 para a
  mesma loja de qualquer IP. O teto da loja é o preço contra spam
  distribuído: 30 pedidos legítimos em 15 minutos numa loja só barram o 31º.
- **E-mail revisado antes de sair.** Os avisos são remontados do banco na
  hora do envio: se o espaço já foi revisado, o perfil já foi decidido ou o
  lead já saiu, o aviso é descartado (não manda informação velha). Com o
  despacho imediato da fila (produção), isso só acontece se o SMTP estiver
  fora e a fila esperar.
- **Exclusão da conta.** A loja é anonimizada na hora e NÃO volta com a
  recuperação da conta pelo suporte nos 60 dias (decisão do dono de
  01/12/2026). O que sustenta obrigação fiscal (razão social, CPF/CNPJ,
  contrato e pagamentos) fica 5 anos sem nada público; o nome e o documento
  da CONTA seguem a regra da Core (ficam com a conta anonimizada).
- **Modalidade por taxa.** Sem venda pela plataforma até a V2, a loja por
  taxa fica na vitrine sem pagar nada à Mostraí: o percentual está gravado,
  mas não há sobre o que cobrar.
- **Plano de loja no cartão.** Se a dona abrir o Checkout no plano A,
  trocar para o B e pagar o A na janela já aberta, o pagamento entra com o
  valor do A e fica o evento `pagamento_valor_divergente` para o Admin
  conferir. Contrato antigo (mensal de 1 mês, sem `checkout_id`) ganha o id
  na primeira vez que a dona clica em "Assinar".
- **CNPJ alfanumérico no cartão** (revisão do PR #174, 03/12/2026). O
  cadastro aceita o CNPJ com letras (IN RFB 2.229/2024), mas o San Checkout
  só trabalha com o documento em dígitos (a pop-up dele e o token de
  renovação tiram as letras). Até o Checkout aceitar, a loja com letra no
  documento não assina no cartão: "Assinar" e "trocar cartão" respondem 409
  com o motivo, e `GET /plano` não responde. Resolver no Checkout e tirar a
  trava de `src/lojas/checkout.js` (`documentoComLetra`).
- **Troca de cartão fora de ordem** (revisão do PR #174). Se o `cancelada`
  da assinatura antiga chega antes do `criada` da nova, a renovação fica
  marcada cancelada por um instante; o ciclo pago pela assinatura nova
  desfaz a marca (`renovacao_retomada`), e a conciliação reconfere por 3
  dias caso o aviso da nova se perca.
- **Avaliação.** Não exige conta nem prova de contratação: o filtro é a
  moderação do Admin e o limitador por IP.
- **Volta do login** (resolvido em 03/12/2026). O login e o cadastro voltam
  para as páginas `.html` de sempre e, sem extensão, só para
  `/anunciante/criar-loja`, `/anunciante/minha-loja` e
  `/anunciante/minha-loja/previa` (lista fechada em `public/config.js`,
  `destinoDeVolta` — sem redirecionamento aberto).
- **WhatsApp.** O botão abre `wa.me` com o texto pronto (com o nome do ponto)
  no aparelho de quem visita; a Mostraí não manda nada ao WhatsApp — só
  soma o clique no contador do dia (métricas do Pro).
- **Galeria sem revisão prévia.** A foto aparece na hora; o Admin modera
  tirando a foto (decisão provisória, a confirmar com o dono).

## Decisões do dono ainda abertas

1. ~~Ligar `MARKETPLACE_ATIVO=1` em produção~~ — **ligado em 30/11/2026**
   com autorização do dono, depois do funil (PR #170). Desligar = tirar a
   variável no Northflank; nada se apaga.
2. ~~Cobrar o plano de loja pelo San Checkout~~ — **feito** na consolidação
   (03/12/2026), no mesmo contratante da Core. O dono confere no painel do
   Checkout se "assinatura no cartão" está habilitada para o contratante.
3. Modo Completo (tela de loja no player): só depois da Etapa 2.
4. V2 do San Checkout para a venda ao comprador (e, com ela, a cobrança da
   taxa por venda).
5. Termos de Uso e Política de Privacidade: as seções do Marketplace foram
   escritas a pedido do dono em 30/11/2026 (Termos §7, Política §§2, 4, 5,
   6 e 7; versões anteriores em `public/legal/`). **Revisão por advogado
   recomendada** antes de divulgar o Marketplace; quem já tinha conta deve
   ser avisado da mudança.
6. A nota inicial "5,0 · Novo" sem avaliação real: decidida pelo dono em
   30/11/2026; os Termos e a página do espaço dizem que é nota de partida —
   vale o jurídico conferir.
7. Isentar alguma loja da tarifa do meio de pagamento: hoje travado no banco
   (decisão do dono: sem isenção).
8. Termos de Uso §7: a curadoria do perfil (nome, logo, telefone e e-mail da
   loja aprovada só mudam depois da revisão) e a anonimização da loja na
   exclusão da conta estão na Política (dezembro de 2026) mas **não nos
   Termos** — a mudança dos Termos não foi pedida neste pacote; vale incluir
   na próxima revisão jurídica.
9. Etapa 1 (03/12/2026), a confirmar: (a) loja por taxa com o limite do
   Start (3 espaços) e sem destaque; (b) galeria sem revisão prévia; (c)
   banner, WhatsApp e endereço da página passando pela revisão, como nome e
   logo; (d) "30 dias" = contrato de 1 mês; (e) a Política de Privacidade
   não foi mexida — os dados novos (banner, galeria, WhatsApp, endereço e
   mapa da loja, horários, redes, site) estão no inventário e entram na
   próxima revisão da Política.
10. Consolidação (03/12/2026). **Regras definitivas** (confirmadas pelo
    dono em 03/12/2026, não mais provisórias): (a) suspensão pelo Admin
    **não** cancela a cobrança no cartão — cancelar é encerrar ou cancelar o
    contrato; (b) os contratos antigos "Por taxa" e "Anual+" seguem válidos
    até o fim, sem migração automática para os planos novos; (c) depois da
    recusa do cartão vale a tolerância do plano (`dias_tolerancia`). Ainda
    aberto: (d) **revisão por advogado** do Termos §7 (teste, assinatura,
    cancelamento) e da Política antes de divulgar; quem já tem loja deve ser
    avisado da mudança.
11. CNPJ alfanumérico no cartão: travado até o San Checkout aceitar letras
    (ver "Limites conhecidos"). Registrado no backlog do Checkout em
    `docs/proximas-versoes.md` daquele repositório
    (sancompany/san_checkout#76).
