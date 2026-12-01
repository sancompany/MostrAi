# CONSTRAINTS — Mostraí

O que este projeto **não** faz, com o porquê, e os limites que assume.
Item desejado para depois não mora aqui — mora em `docs/proximas-versoes.md`.

## Vetos (não construir)

- **Teto automático de pontos, fila de espera ou limite por bairro/ramo.**
  O equilíbrio entre quantidade de pontos e de anunciantes é julgamento do
  dono na aprovação de cada candidatura. Regra fixa substituiria uma decisão
  que depende de olhar bairro e ramo. (Decisão de 12/09/2026.)
- **Regras de plano em variável de ambiente.** Preço travado, vagas e desconto
  são campos do plano (ou da conta, no caso do desconto de parceiro — antes
  "fundador", migration 033/038), editáveis no admin sem deploy. Não há mais
  nenhuma variável de ambiente pra regra de plano — o `PROGRAMA_FUNDADOR_ATIVO`
  que existia aqui foi removido em 15/09/2026 junto com o plano fundador de
  catálogo (ver RN-14, `docs/funcional.md`).
- **Usuário e senha na TV.** A tela se autentica por chave de aparelho,
  revogável no admin. Credencial de conta em aparelho fisicamente acessível
  num comércio de terceiro é risco sem ganho.
- **Impedir a saída do modo player por código da página.** Navegador sempre
  permite sair da tela cheia; prometer o contrário é teatro. Isso é função
  do aplicativo de quiosque instalado no stick.
- **Autodeclaração de papel `ponto` ou `vendedor`.** Ninguém ganha esses
  papéis só por pedir — sempre passa pelo dono. Ponto: a conta (já criada,
  sempre `anunciante`) pede de dentro do painel, o dono aprova e libera
  direto nela (`POST /admin/candidaturas/:id/liberar`). Vendedor: papel
  APOSENTADO em 23/09/2026 (pedido do dono) — nenhum vendedor, convite,
  cupom ou comissão nova; os registros antigos ficam no banco. Formulário
  público sem conta (`POST /candidaturas`, "Seja um ponto"/"Seja um
  vendedor") foi aposentado em 18/09/2026 — pedido do dono, pra unificar a
  entrada: toda conta nasce igual, e o papel extra vem depois, de dentro
  dela.
- **Integração programática / DSP / leilão / RTB.** Os mínimos de campanha
  dos DSPs superam a receita mensal inteira de uma rede de uma cidade.
- **Câmera contando audiência, medição por geolocalização de celular,
  segmentação com centenas de segmentos, dayparting por minuto, criativo
  dinâmico com feed, app nativo, white-label/multi-tenant, auditoria externa
  (IVC/Kantar), marketplace de telas de terceiros.** Pesquisa de mercado de
  11/09/2026: todos aparecem nos concorrentes grandes e todos seriam prejuízo
  numa operação de 25 telas. Reavaliar só com segunda cidade **contratada**.
  *Exceção parcial (26/11/2026, decisão do dono):* o **Marketplace de Lojas**
  entra como vitrine com contato e plano de loja cobrado pela Mostraí — ver
  "Exceções registradas" e `docs/marketplace/README.md`. Venda ao comprador
  com dinheiro de terceiro (split) continua vetada.
- **Renomear a tabela `anunciantes` para `contas`.** É a tabela de contas;
  o nome é histórico. Renomear tocaria todo o sistema sem ganho funcional.
- **Playlist gerada em Edge Function.** O gerador usa cache em memória por
  processo; Edge Function não tem processo vivo (lição de ecossistema nº 4).
- **Cobrança própria.** Pagamento é sempre pelo San Checkout (estrutura).

## Regras duras

Vieram do `CLAUDE.md` em 14/09/2026, quando ele foi reduzido ao índice que a
Lei 10 pede. São regras, não limites: violar qualquer uma é defeito.

- **`anunciantes` é a tabela de contas.** Papéis em `papeis text[]`. O veto ao
  rename está acima.
- **Tela ≠ ponto.** Playlist, chave de aparelho, margens, sinal e custo vivem
  em `dispositivos`; o horário é do ponto (vale para todas as telas dele) e o
  PIN de saída do Player é um só para a rede. Ajuda de custo e cota de autoanúncio vivem no ponto, e a cota
  é dividida entre as telas dele (`dividirCota`).
- **Webhook do San Checkout: fail-closed, idempotente (`webhooks_processados`)
  e transacional.** Não afrouxar nenhuma das três. O erro que originou a regra
  está em `docs/erros/2026-09-webhook-falhava-aberto.md`.
- **Migrations são aditivas.** Drop de coluna ou tabela só com permissão
  explícita do dono, em migration própria. Migration aplicada nunca é editada;
  corrige-se com migration nova.
- **`.env` nunca entra no git.** `.env.example` documenta as chaves com valores
  fictícios. Segredo que vazou se revoga — apagar do histórico não basta, como
  13/09/2026 provou (`docs/erros/2026-09-13-env-real-em-repositorio-publico.md`).
- **O San Checkout tem dois endereços e eles não são intercambiáveis.**
  `SAN_CHECKOUT_BASE_URL` é a tela que o comprador abre; `SAN_CHECKOUT_API_URL`
  é a que o nosso servidor chama, sob `/api/checkout/<rota>`. Endereço nunca é
  montado à mão fora de `chamarApiCheckout`. Usar um só para os dois deixa um
  dos lados quebrado — foi o que aconteceu até 14/09/2026.
- **O webhook do Checkout é autenticado por assinatura HMAC, não por header
  de segredo.** Ele manda `X-Checkout-Signature: sha256=<hex>` sobre
  `"{timestamp}.{corpo cru}"` e `X-Checkout-Timestamp` em segundos, assinados
  com a **mesma `SAN_CHECKOUT_KEY`** das chamadas de saída — não existe
  `SAN_CHECKOUT_WEBHOOK_SECRET` (API.md 4.3.1). A verificação recusa timestamp
  fora de 300s, usa o corpo **cru** (reserializar o JSON muda a ordem das
  chaves e a assinatura não fecha) e compara em tempo constante. Até
  14/09/2026 conferíamos um `X-Webhook-Secret` que o Checkout nunca mandou:
  todo webhook real tomava 401 (`docs/erros/2026-09-14-webhook-autenticado-por-header-inventado.md`).
- **A primeira cobrança paga chega como `criada`, não `cobranca_confirmada`.**
  Só as renovações usam `cobranca_confirmada` (API.md 4.3.4). Os dois eventos
  creditam um ciclo e passam pela mesma dedupe; tratar só o segundo deixa todo
  assinante novo sem ativação automática.
- **Webhook de assinatura deduplica por `chargeId`, nunca pelo corpo.** O
  payload não carrega id (API.md do Checkout, 4.3.4) e o corpo de uma renovação
  é idêntico ao da anterior; o `chargeId` vem da rota de conciliação 5.3. Sem
  ele, o evento vira pendência e espera a conciliação — nunca é creditado "no
  escuro".
- **Benefício comercial se dá no preço, nunca no tempo.** A assinatura não tem
  carência, mês grátis, pular ciclo nem desconto (API.md 7.5). Desconto e
  promoção entram no `valor` que o nosso `GET /plano/{id}` devolve.
- **Plano assinado é imutável para quem assinou** *(decidido em 14/09/2026,
  ainda não construído — item 9 da spec)*. Edição de plano no admin vale só
  para novos assinantes. Precisa estar de pé antes da primeira assinatura paga.

## Limites assumidos

- **Escala declarada:** até ~30 telas e ~60 contas, só Matão-SP. Nenhuma
  decisão de arquitetura é tomada por carga. O gargalo mais provável é saída
  de dados de vídeo do storage; a mitigação (cache de arquivo no player) está
  na v2. Se ainda assim doer: mover os vídeos para Cloudflare R2 (egress zero).
- **Cache de playlist em memória do processo.** Uma instância só. Se um dia
  houver duas, mover para tabela.
- **Limitador de tentativas no banco** (migration 051 — vale entre instâncias
  e sobrevive ao restart). Teto de 10 por 15 min por IP (IPv6 por /64) e, nos
  dois logins e no esqueci-senha, também por conta (e-mail ou usuário). Dois
  limites assumidos, decisão do dono:
  1. Quem tem muitos endereços (um /48 IPv6 são 65.536 /64; uma botnet)
     multiplica o teto do IP no que mira MUITAS contas: credential stuffing
     no login, varredura de e-mails pelo 409 do cadastro, links de redefinição
     pra muitos e-mails. Cada conta segue com no máximo 10 erros por janela de
     quem não tem o cookie do aparelho dela, e cada e-mail com 10 pedidos de
     link. Fechar pede CAPTCHA ou balde por /48.
  2. O balde da conta trava a dona: enquanto alguém mantiver 10 erros por
     janela contra a conta (um IP basta, repetindo a cada 15 min), o login
     dela de aparelho novo dá 429, até com a senha certa. Do aparelho onde já
     entrou (cookie `mostrai.aparelho`, 90 dias) não trava; redefinir a senha
     zera o balde e marca o aparelho (RUNBOOK §6). Teto da conta acima do do
     IP (ex.: 3×) faria um IP só não bastar, ao preço de 3× mais chutes.
  3. Trocar a senha não revoga os aparelhos conhecidos dos OUTROS navegadores
     (apontado pelo Codex no PR #136). O cookie é assinado e sem estado —
     vence 90 dias depois da emissão, contados no servidor —, e quem o tem
     (alguém que já entrou naquele navegador, ou o roubou de lá) fica só com
     o mesmo teto de 10 erros por janela, no balde do aparelho em vez do da
     conta: não entra sem a senha. Revogar pede estado por conta (lista de
     aparelhos) ou amarrar a assinatura à versão da senha (o limitador
     passaria a ler a conta antes do login). Decisão do dono.
- **Supabase no plano gratuito não tem backup automático.** Enquanto o
  projeto estiver no gratuito, a Lei 6 (backup do que não pode ser perdido)
  está em **exceção registrada**. Sai da exceção no dia em que o primeiro
  anunciante pagar e o plano subir para Pro. Até lá, `scripts/backup.sh`
  existe para dump manual e o dono roda antes de qualquer migration.
- **O repositório é público, por decisão do dono** (a organização depende de
  recursos que só são gratuitos assim). Nada aqui pode supor leitor confiável:
  sem segredo, sem dado de cliente, sem host ou identificador de infraestrutura
  em arquivo versionado. Em 13/09/2026 o `.env` real chegou a ser publicado; o
  histórico foi reescrito no mesmo dia, e até a rotação registrada em
  `docs/PENDENCIAS.md` (A.0) estar marcada como feita, considere em risco a
  senha do Postgres, o `SESSION_SECRET` e o `ADMIN_PASSWORD`.

- **Ponto único de falha:** um serviço no Northflank e um banco no Supabase.
  Aceito para este porte.
- **Este repositório e esta aplicação hospedam a Trimundi** (ticketeira,
  projeto próprio da San & Co.), por decisão do dono em 09/11/2026. Ela
  entra como um item "Eventos" no Admin e tem as rotas `/ticket/*`, com
  marca e login próprios. **Os dados da Trimundi ficam no esquema próprio
  `trimundi` deste banco, nunca no `public`** (decisão do dono, 09/11/2026);
  a conexão dela falha fechado fora do esquema. Custo assumido: um pico de
  ingressos divide o processo (0,5 vCPU, 1 GB) e o deploy com a Mostraí; o
  serviço próprio se decide antes da venda pública. Regras, limites e a
  exceção completa: `docs/trimundi/CONSTRAINTS.md`.
- **PIN de saída do Player é UM para a rede (4 a 8 dígitos).** Só libera
  sair do modo quiosque na própria TV — protege contra o curioso, não contra
  ataque, e não dá acesso a nada no servidor. Um PIN por rede (e não por
  tela) é simplificação deliberada do Player MVP (26/09/2026): quem sabe o PIN
  de uma TV sabe o de todas. limite: vira PIN por ponto se a rede crescer ou
  se um PIN vazar com frequência. Guardado cifrado (AES-256-GCM,
  `src/lib/cofre.js`), porque a config entrega `pinSaida` ao Player; trocar
  sobe a config de todas as telas. Nunca vai para log; o admin só vê o número
  num clique deliberado e registrado. Sem PIN definido não se instala TV.
- **Credencial da tela só existe como hash** (SHA-256 de 256 bits aleatórios;
  nunca aparece no admin). Uma chave por tela, sem rotação: chave suspeita =
  revogar e instalar de novo. O código de instalação (8 caracteres, ~40 bits)
  fica como HMAC e morre em 30 min, no 1º uso ou na 5ª tentativa errada. O
  cofre guarda cifrado só o que precisa voltar: o PIN de saída, o código de
  instalação enquanto vale (para a ficha mostrar) e a credencial durante os
  5 min de repetição da instalação. A chave do cofre deriva do
  `SESSION_SECRET` (HKDF): trocá-lo torna esses três ilegíveis — nada quebra,
  mas o PIN precisa ser definido de novo e os códigos pendentes gerados de
  novo (`RUNBOOK.md` §2).
- **Telemetria do Player é estado do parque, não analytics.** O heartbeat
  (15 s) traz o estado operacional da própria TV (o que toca, versão, fila de
  comprovantes, erro) para o próprio backend — sem dado
  pessoal, sem comportamento de usuário, sem serviço de terceiro. O servidor
  guarda o **último retrato** (sobrescrito) e só **eventos de transição**
  (`tela_eventos`: instalou, primeiro sinal, caiu/voltou, erro
  começou/resolveu, config aplicada, revogou), nunca um log por heartbeat. Mesma categoria do
  proof-of-play.
- **Sessão do admin por usuário/senha continua existindo como segunda camada**
  até o `/admin` estar atrás do Cloudflare Access. Quando o Access entrar, a
  senha vira camada extra, não porta.
- **Hash de senha:** scrypt via `crypto` do Node, N=2^17, r=8, p=1 — o piso
  da Lei 3. ~128 MiB por hash em andamento; 10 logins simultâneos ≈ 1,3 GB.
  Numa instância pequena isso é o teto de logins simultâneos, e é aceito
  porque o volume real é de dezenas de contas. Hashes bcrypt existentes
  migram no primeiro login bem-sucedido (leitura compatível, escrita nova).
- **Comissão de vendedor recorrente pode caracterizar representação comercial
  (Lei 4.886/65).** Não é limite de software; é limite de operação. O contrato
  com o vendedor é decisão do dono e está fora deste repositório.
- **Rede móvel: o lugar de cada tela é administrativo, não posição real**
  (02/10/2026, RN-71; rede da cidade com N telas desde a migration 115).
  Vem da hospedagem ou do evento que o Admin marcou como em andamento PARA
  AQUELA TELA; sem nenhum dos dois a tela está sem alocação e fora do
  inventário — nunca de GPS, e a tela não manda onde está. Se o Admin
  esquecer de iniciar uma alocação, a tela fica fora do inventário até
  alguém corrigir; o fim é automático (o sistema encerra no fim previsto).
  A tela alocada no meio de uma hora só recebe campanha a partir da hora
  seguinte (pool da hora, RN-71b) — limite deliberado para a rede nunca
  valer mais de uma posição. O termo de hospedagem é FÍSICO (papel): o
  sistema só registra Pendente/Assinado; não é plataforma de assinatura. O
  **público estimado** é o número que a organização do evento informou:
  aparece como "~N pessoas", nunca entra no POP, no saldo nem em promessa
  de audiência. limite: GPS e audiência medida estão nas próximas versões
  (`docs/proximas-versoes.md`) e no veto de medição acima.
- **Ponto Móvel V2: o tempo operacional é o que a tela COMPROVA** (02/10/2026,
  RN-72). Online, pelos heartbeats (o Player bate a cada 15 s; um buraco > 2 min
  fecha o intervalo — entre duas batidas exibindo, conta o trecho todo);
  offline, pelos segmentos que o Player conta com o relógio monotônico e
  manda quando volta — o que chegar depois do encerramento, dentro da
  janela, soma por apuração tardia (até 8 dias, lançamento complementar).
  Só tela ATIVA no cadastro mede — no offline, pelo estado de QUANDO
  exibiu; o tempo fica com o ponto em que foi medido (tela excluída não
  apaga). Dois tetos assumidos: (1) um boot que
  nunca recebeu o `servidorAgora` não tem como converter o relógio para o
  do servidor, e esse tempo se perde (nunca é inventado); (2) até o Player
  novo chegar às TVs (OTA), só o tempo online conta.
- **Regra de peça do saldo de hospedagem é provisória** (02/10/2026, RN-72):
  quem veicula só com o saldo usa a regra do Plano Básico (1 peça de até
  15 s, 140 s por hora de tela) — decisão do dono pendente
  (`docs/PENDENCIAS.md`, T9). limite: trocar em `REGRA_DO_SALDO`
  (`src/pontos/hospedagem.js`), um lugar só.
- **Termo de hospedagem: o sistema existe, o texto é minuta** (05/10/2026,
  RN-72). A `minuta-1` da migration 113 não passou por revisão jurídica e
  diz isso no próprio texto; versão, aceite, hashes e imutabilidade estão
  prontos. limite: antes da primeira hospedagem real o Admin publica a
  versão revisada (`docs/PENDENCIAS.md`, T13). O sistema não emite PDF nem
  colhe assinatura digital ICP — o aceite é eletrônico simples, com
  evidência (IP, navegador, data, hash do documento).
- **Estorno total ajusta cobertura por inferência, não por registro**
  (10/10/2026, RN-73, decisão do dono no PR #130). O sistema não guarda a
  janela de cobertura nem a contribuição à fila guardada
  (`plano_pago_guardado_dias`, um total sem origem) de cada ciclo pago; o
  estorno total deduz dos ciclos e da assinatura ativa. Quando não dá pra
  saber com segurança — p.ex. ciclo de uma renovação atrasada de assinatura
  substituída que entrou na fila atrás de um benefício — não ajusta e abre
  pendência "a cobertura NÃO foi ajustada sozinha — revisar" pro Admin
  tirar os dias à mão; nunca adivinha. limite: gravar a janela e a
  contribuição à fila por ciclo no caminho de pagamento resolve
  (`docs/PENDENCIAS.md`, PG5).
- **Crédito de indicação nasce na hora do pagamento, não depois da janela de
  estorno — LIMITE ASSUMIDO PELA AUDITORIA até a decisão do dono**
  (12/10/2026, AUD-009; `docs/PENDENCIAS.md`, PG7). Não é decisão do dono. A
  spec diz o contrário do que o código faz: o crédito só é do ponto depois da
  janela de estorno (R1 nº 14: "daria o ponto somente após o periodo de
  estorno"; R2 §7: "o ponto não recebe imediatamente"); consolidado, nunca é
  estornado (R1 nº 15, R2 §7); saldo negativo por indicação não existe (R2
  §7). A duração da janela é o que falta o dono decidir. Até lá, o paliativo
  da auditoria: estorno total de uma devolução pedida nos 7 dias do
  pagamento tira o crédito daquela cobrança, até o saldo do ponto e nunca
  abaixo de zero; fora dos 7 dias o crédito fica. O que o ponto já gastou
  dentro dos 7 dias não volta sozinho: vira pendência pro Admin, e o
  benefício segue até alguém decidir. limite: crédito pendente até a janela
  passar (concedido só depois de consolidar) fecha este limite —
  `estornos.js#reverterCreditoDeIndicacao` é o lugar que sai.
- **Negócio ou marca por criativo: limites da primeira versão** (10/10/2026,
  RN-74, migration 121).
  - A escolha de pontos e o sorteio automático continuam sem olhar categoria
    (já era assim por conta): a conta pode ficar com um ponto onde parte das
    peças é barrada, e esse ponto segue contando na RN-49. limite: oferecer
    na escolha "nestes pontos a peça X não aparece" quando houver demanda.
  - Numa tela onde só parte das peças da conta passa, a duração média que
    converte os segundos do plano em inserções é a das peças que passam —
    os segundos contratados não mudam.
  - A revenda de vaga pra empresa sem relação é contida pela declaração do
    cliente e pela aprovação da Mostraí, não por documento: não se pede CNPJ
    do negócio adicional. limite: exigir documento por negócio se aparecer
    abuso.
  - Negócio não se apaga nem se arquiva pela tela (o banco recusa apagar
    negócio com criativo); o que ficou sem peça (envio que falhou) some da
    lista e é reaproveitado pelo nome. limite: arquivar pela ficha do Admin.
  - O upload feito pelo próprio Admin valida o negócio mesmo sem categoria
    (é o Admin decidindo, e conta sem categoria nunca foi barrada); a fila de
    aprovação exige categoria antes de aprovar.
  - Criativo do anunciante não tem nome próprio: a fila mostra prévia, tipo,
    duração, data, conta, negócio e categoria.
  - A previsão de entrada no ar de cada peça descarta as horas programadas
    em ponto onde o negócio dela é barrado, mas avalia a trava com o ramo e a
    casa da tela de HOJE: tela móvel realocada (ou ponto reclassificado)
    entre a hora programada e a primeira exibição pode trocar o rótulo
    "programado"/"aguardando" até o comprovante chegar. Só afeta o rótulo,
    nunca o que toca. limite: gravar ramo e casa da tela em
    `exibicoes_contador` na hora programada (mexe no contador do comprovante
    — fora do escopo desta estação).
- ~~`og:image` com caminho relativo~~ — **limite fechado em 14/09/2026**: o
  domínio existe (`mostrai.sancocore.com.br`), e `og:image`, `og:url` e
  `canonical` passaram a ser absolutos nas 26 páginas.

## Exceções registradas

| Lei | Exceção | Sai quando |
|---|---|---|
| 6 (backup) | Supabase gratuito sem backup automático | plano Pro |
| Isolamento de banco (skill `classificar`) | **Banco compartilhado com o San & Co. Core** (decisão do dono, 01/12/2026): o limite de 2 projetos do plano Free é por conta, então o Core mora no projeto Supabase da Mostraí, no schema próprio `sancocore` (migrations no repositório `sancompany/san_core`; aplicadas em 01/12/2026 depois do backup, com a impressão digital de tabelas, funções, políticas e privilégios do `public` e do `trimundi` idêntica antes e depois). O Core usa o Supabase Auth do projeto e publica a chave `anon`: por isso `public` e `trimundi` continuam sem leitura para `anon` (RLS sem política; `trimundi` sem `usage`), e nenhuma migration daqui faz `revoke`/`grant` em lote fora do próprio schema. O San Checkout segue separado | o Core ganhar projeto próprio (plano Pro ou nova conta) |
| 4/seguranca-san (Access) | `/admin` protegido por senha própria, não por Access | domínio no Cloudflare e Access configurado |
| 6 (RLS) | autorização só na aplicação, sem RLS no banco | decisão do dono na Estação 4 — ver `CLAUDE.md` |
| `classificar` / `leis` (um projeto por repositório e serviço; banco próprio por projeto) | a Trimundi mora neste repositório, nesta aplicação e neste banco, no esquema `trimundi` (09/11/2026) | venda pública com volume que peça serviço próprio, ou a Mostraí ser entregue a terceiro — detalhe em `docs/trimundi/CONSTRAINTS.md` |
| Limite "white-label / marketplace de telas de terceiros" (acima) | Marketplace de Lojas (26/11/2026, decisão do dono): lojas de terceiros com vitrine pública, catálogo próprio e captação de contato, em uma de três modalidades (por taxa sobre vendas futuras — sem cobrança até a V2 —, Mensal ou Anual+). Tabelas próprias (migration 123; a 124, a 125 e a 126 só acrescentam colunas, tabelas e regras do Marketplace — moderação, retenção, candidatura, formatos, avaliações, modalidade e condições comerciais, gate de pagamento, curadoria dos espaços); nenhuma tabela da rede própria muda; desligado sem `MARKETPLACE_ATIVO=1`. A tarifa do meio de pagamento é sempre da loja (`lojas.isencao_tarifa_gateway`, travada em falso no banco). **Fora:** venda ao comprador, pedido, cobrança e split de terceiro — vetados pelo San Checkout V1 (`san_checkout/CONSTRAINTS.md`, "Fora da V1") | a V2 do San Checkout (split, CNPJ) aberta pelo dono abre a venda; o restante do veto (white-label completo, telas de terceiros na playlist) segue até nova decisão |
