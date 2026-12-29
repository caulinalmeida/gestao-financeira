# CLAUDE.md — Contexto do Projeto Gestão Financeira

Este arquivo dá contexto completo ao Claude Code sobre o projeto. Leia antes de fazer qualquer alteração.

## O que é este projeto

App web de controle financeiro doméstico para duas pessoas (Caulin e Luanna) que dividem despesas. Substituiu um fluxo anterior baseado em GPT + planilha Excel manual, que era inconsistente. O objetivo é: **a fatura do cartão entra sozinha pelo Open Finance** + contas do mês lançadas à mão → categorização automática pelo dicionário → checklist mensal mostrando quanto cada pessoa deve pagar.

**Não é** um produto SaaS multi-usuário. É uma ferramenta pessoal para essas duas pessoas específicas, com nomes e regras hardcoded.

## Stack técnica

- **React 18** + **Vite 5** (sem TypeScript)
- **Google Sheets API** como banco de dados (via OAuth2 implicit flow, `gsi/client`)
- **Google Apps Script** como backend do sincronizador Pluggy (vinculado à própria planilha)
- **GitHub Pages** para hospedagem (necessário para OAuth funcionar — não funciona dentro de iframe/artifact do Claude.ai)
- **Tailwind v4 + shadcn/ui** (componentes vendorizados em `src/components/ui/`, JSX puro)
- A UI está **em migração**: tela migrada usa Tailwind, tela não migrada usa inline style. Os dois convivem de propósito e leem a **mesma paleta** — ver "Estilo visual"
- Sem roteador — navegação por state (`tela`, `cadVista`, `mesRef`)
- **Navegação por pergunta (E2)**, não por fonte de dado: **Mês** (como está o meu mês?), **Pagar** (o checklist), **Lançamentos** (para onde foi o dinheiro?), **Plano** (estou dentro do plano?), **Futuro** (o que vem pela frente?), **Investimentos** (como está o patrimônio? O hub do E3: patrimônio por classe, risco e posições; mercado e aporte entram nas próximas histórias) e **Cadastros** (plano, categorias e dicionário, pessoas, caixas, carteiras, cartões, avisos, conexão). Barra lateral no desktop, barra de baixo com as seis primeiras no celular. `SECOES` no topo do `App.jsx` é a lista

## Estrutura de arquivos

```
gestao-financeira/
├── src/
│   ├── App.jsx           ← toda a lógica e UI do app (arquivo único, monolítico por design)
│   ├── index.css         ← tokens da paleta + reset + color-scheme: dark (crítico)
│   ├── lib/utils.js      ← cn(), exigido por todo componente do shadcn
│   ├── components/ui/    ← shadcn VENDORIZADO: não editar à mão, o CLI reescreve
│   └── main.jsx          ← entry point padrão do Vite
├── apps-script/          ← o sincronizador do Pluggy (enviado ao editor pelo clasp)
├── scripts/qa-*.cjs      ← testes; extraem as funções puras e rodam fora do React
├── docs/SETUP-PLUGGY.md  ← configuração externa passo a passo
├── docs/EPICO-*.md       ← épico em andamento: histórias, status, decisões
├── docs/privado/         ← IGNORADA pelo git: documentos com valores reais
├── index.html
├── vite.config.js        ← contém `base: '/gestao-financeira/'` (obrigatório pro GitHub Pages)
├── package.json          ← scripts: dev, build, lint, qa, deploy
└── CLAUDE.md             ← este arquivo
```

> **O repositório é público** (o GitHub Pages exige isso no plano gratuito), e o fluxo de
> publicação usa `git add .`. Salário, saldo, endereço, valor do financiamento, tetos e metas
> do orçamento **nunca** entram no código nem em `docs/`: os documentos vão em `docs/privado/`,
> e os parâmetros do orçamento moram na planilha (aba `METAS`), não em constante no código.

`App.jsx` é intencionalmente um arquivo único grande. Não foi dividido em componentes/arquivos separados ainda — se for refatorar, preservar toda a lógica de negócio abaixo.

## Credenciais e IDs (já configurados, não recriar)

- **Google OAuth Client ID**: `551652083809-p6o9ch2bvn8ipg508b7nu2afu5fn1ho1.apps.googleusercontent.com`
- **Google Sheet ID**: `19qO91TbQQJMLd_ONeP--Gdh7NwliuYuYQ-GuA-PNen8`
- Ambos estão hardcoded no topo do `App.jsx` como constantes `CLIENT_ID` e `SHEET_ID`
- O app está publicado em: `https://caulinalmeida.github.io/gestao-financeira`
- Origens JavaScript autorizadas no Google Cloud Console: `https://claude.ai`, `https://caulinalmeida.github.io` e `http://localhost:5173` (esta última para desenvolvimento)
- O projeto Google Cloud está em modo **de teste** (não verificado) — apenas o email `caulin.almeida08@gmail.com` está na lista de usuários de teste autorizados. Se quiser dar acesso à Luanna, adicionar o email dela em **APIs e serviços → Tela de consentimento OAuth → Usuários de teste**.
- **Credenciais do Pluggy (`clientId`/`clientSecret`) vivem SÓ nas Script Properties do Apps Script.** Nunca no repositório, nunca no bundle — o site é público. Foi essa restrição que ditou toda a arquitetura abaixo.

## Arquitetura do Open Finance (o núcleo do app hoje)

```
Pluggy (Open Finance)          Google Sheets              App (React)
        │                            │                         │
        │  Apps Script, 1×/dia   ┌───┴─────────┐               │
        └───────────────────────►│ OF_*        │◄──────────────┤ lê tudo
                                 │ (abas novas)│               │
                                 └───┬─────────┘               │
                                     │ OF_AJUSTES ◄────────────┘ escreve
                                     │ (decisões do usuário)      decisões
```

**O Pluggy é dono dos fatos** — data, descrição, valor, parcela, cartão, status.
**O usuário é dono das decisões** — dono, classificação, obs, ignorada.
O sincronizador **nunca** sobrescreve uma decisão. É isso que faz a categorização durar entre syncs, e é a garantia central que o `mergeFatura()` implementa.

### REGRA INVIOLÁVEL: cada aba tem UM único escritor

O app faz `clear + append` total do que é dele; o Apps Script faz o mesmo do que é dele. Se os dois escrevessem na mesma aba, haveria perda de dados silenciosa.

| Aba | Escritor |
|---|---|
| `RENDA_DESPESAS`, `CARTAO_CREDITO`, `INVESTIMENTOS`, `DICIONARIO`, `OF_AJUSTES`, `PESSOAS`, `CHECKLIST_PAGO`, `METAS`, `CRIPTO_CARTEIRAS`, `PATRIMONIO_MANUAL` | **o app** |
| `OF_TRANSACOES`, `OF_CARTOES`, `OF_FATURAS`, `OF_STATUS`, `OF_SYNC_LOG`, `OF_INVESTIMENTOS`, `OF_INVEST_HIST`, `OF_INVEST_MOV`, `CR_POSICOES`, `CR_PRECOS`, `CR_HIST`, `MERCADO`, `CR_MOV`, `TG_AVISOS` | **o Apps Script** |

Exceção controlada e única: a chave `pedido_sync` em `OF_STATUS` é escrita pelo app (botão "Atualizar agora") e lida/limpa pelo Apps Script.

`OF_AJUSTES`, `PESSOAS`, `CHECKLIST_PAGO` e `METAS` são escritas pelo app mas **criadas** pelo Apps Script (`garantirAbas()`), porque o app só sabe fazer clear/append — não sabe criar aba.

### Frescor: três saltos, não um

```
BANCO ──①──► PLUGGY ──②──► PLANILHA ──③──► APP
       (o Pluggy visita     (nosso sync)    (recarregar
        no ritmo dele)                       a página)
```

Só o salto ② é nosso. O ① é do Pluggy e no Meu Pluggy **nem dá para forçar**.
Se o ② rodar antes do ① no mesmo dia, o app fica um dia atrasado por
construção — era o caso com um único sync às 5h. Por isso o padrão passou a ser
4 execuções/dia, até o `historicoSync()` mostrar que o Pluggy visita o banco
**uma vez por dia, ~00h25**. Desde 22/12/2026 quem dispara o sync é o **webhook**
(ver abaixo), e sobrou um gatilho às 6h como rede (`HORAS_SYNC_PADRAO`,
ajustável pela propriedade `HORAS_SYNC`). `OF_SYNC_LOG` registra cada observação.

O salto ③ também deixou de depender do F5: com a aba visível, o app confere o
`OF_STATUS` ao ganhar foco e a cada 2 min, e se o sync mudou relê **só as abas do
Apps Script**. As do app estão em memória e podem ter gravação pendente no
debounce; relê-las apagaria uma edição recente (seção 31 do `qa-app.cjs`).

> A API **não expõe `nextAutoSyncAt`** para este item (verificado no dump cru), então
> não há como consultar o agendamento: só observando ao longo dos dias.

### Frescor: duas idades diferentes

`sincronizarAgora()` lê o que o **Pluggy já tem em cache**. Se o Pluggy não foi ao banco hoje, a compra de hoje não existe para nós por mais que se sincronize. `atualizarDoBancoESincronizar()` faz `PATCH /items/{id}`, que é o que manda o Pluggy ao banco — fica manual porque forçar todo dia gasta a conexão, e conector com MFA pode parar em `WAITING_USER_INPUT`. A faixa do app mostra as duas idades separadas.

> **Meu Pluggy recusa o PATCH** com `400 MeuPluggy item cant be updated`. O item vem com `clientUserId: my-pluggy:<email>` e `connector: Itaú #601` — o prefixo `my-pluggy:` é o que o marca como pertencente àquela aplicação. É restrição de **autorização**, não impedimento técnico: o item pertence à aplicação Meu Pluggy e nossa `clientId` é outra aplicação, com leitura mas sem escrita sobre ele. Verificado na prática — pelo site do Meu Pluggy a mesma atualização roda **sem pedir senha**, o widget abre com o CPF preenchido e coleta em ~1 min.
>
> **Caminho manual:** `https://meu.pluggy.ai/connections/<itemId>` → botão **Atualizar**. Desde 22/12/2026 o resto é sozinho: o webhook dispara o sync e o app relê sem F5. O app monta esse link na tela Conexão e na faixa de aviso quando o dado passa de 24h. O Meu Pluggy virou **Pluggy Passport** em dez/2026; o link com o `itemId` da nossa aplicação continua abrindo a conexão (conferido), embora o Passport use outro ID para ela no webhook.
>
> **Widget do Pluggy Connect embutido no app: descartado, medido.** A ideia era `POST /connect_tokens` + widget em modo update, para atualizar sem sair do app.
>
> `testarWidgetUpdate()` (em `Diagnostico.gs`) rodou em 16/08/2026 e devolveu **403 Forbidden nos dois modos — create inclusive**. Com a mesma credencial que sincroniza normalmente, então não é credencial errada: 403 é autenticado sem permissão para o endpoint. **A credencial do Meu Pluggy é somente leitura das suas próprias conexões.** Não emite `connect_token`, não faz PATCH.
>
> Isso encerra o assunto um nível acima da posse do item: a hipótese anterior era que o widget esbarraria no `itemId` do Meu Pluggy ([404 `ITEM_NOT_FOUND` pela doc](https://docs.pluggy.ai/reference/connect-token-create)), mas nem se chega lá. Também torna irrelevante a parte contornável — o Apps Script poderia guardar o segredo e emitir o token pela planilha, como o `pedido_sync` faz; só que não há token a emitir.
>
> **Reconectar o Itaú sob a nossa própria aplicação** é a única coisa que destravaria — aí o item seria nosso, o PATCH bastaria e o widget nem seria preciso. Mas sai do Meu Pluggy, que é o tier gratuito; o [plano pago](https://www.pluggy.ai/en/pricing) começa na casa dos milhares de reais/mês. Para um app doméstico, não fecha.
>
> Por isso o caminho manual (`meu.pluggy.ai` → Atualizar → 🔄 no app) **é o desenho certo**, não uma gambiarra à espera de solução. Só vale reabrir se o Pluggy mudar os termos do Meu Pluggy — rodar `testarWidgetUpdate()` de novo responde em 10 segundos.

### Como o Apps Script deriva o mês da transação

Precedência, verificada contra dados reais do Itaú (fecha dia 3, vence dia 10):

1. **BILL** — transação `POSTED` tem `billId`; o mês vem do `dueDate` da fatura. É a fonte mais confiável.
2. **AGENDADA** — parcela futura. O banco a entrega datada com o **vencimento da fatura** em que vai cair, não com a data da compra; então o mês é o da própria data, sem passar pelo ciclo. Exige três condições: ser parcela, ter data no futuro **e a data cair no vencimento** (`_dataDeVencimento`: até 5 dias depois do dia de vencimento, por causa de fim de semana e feriado). Desde dez/2026 o Itaú data as parcelas de compras **novas** no último dia do mês anterior à fatura (31/12 para a de janeiro); essa data não é vencimento e vai para o CICLO, que acerta (31/12 → janeiro, 31/01 → fevereiro). As de compras antigas seguem no vencimento (11/01) e continuam AGENDADA.
3. **CICLO** — compra normal, calculada pelo dia de fechamento. Compra **no** dia do fechamento já cai na fatura seguinte (`>=`, não `>`).
4. **FORECAST/ESTIMADO** — último recurso.

**Por cima de 2–4, o piso ABERTA.** Se a fatura do mês já **fechou** (está no `/bills`, que só lista fechada) e a transação segue `PENDING` sem `billId`, ela não está naquela fatura — vai para a seguinte, `origem_mes = ABERTA`. Não depende de data: o banco aloca pela data de **processamento**, então perto do fechamento a data da compra mente. Caso real, nov/2026: `99Food` de 02/11 (feriado) e `SHOPEE 02/02` datada 30/11 caíram em dezembro e o CICLO/AGENDADA mandava as duas para novembro. Só vale para `PENDING`: `POSTED` sem `billId` fica onde está, para a conciliação mostrar. Antes de a fatura fechar não há piso, e o ciclo continua sendo a melhor estimativa — por isso compra de 1–2 dias antes do fechamento ainda aparece no mês anterior até o banco fechar, e se corrige sozinha no primeiro sync depois.

`billForecastDate` do Pluggy usa uma convenção de mês **diferente** do `dueDate` — misturar os dois empurra as compras da fatura aberta um mês para trás. Não usar.

### Conciliação contra o banco

`OF_FATURAS` guarda o total oficial da fatura segundo o banco. O app compara com o nosso total e mostra ✅ ou ⚠️ por cartão/mês. Sem isso, uma lacuna de dados do Pluggy viraria total errado em silêncio — e isso já aconteceu: em meses antigos o backfill do Pluggy entrega menos transações do que o total da própria fatura que ele reporta.

> **A conciliação tinha um ponto cego, e ele era o pior possível.** Ela descarta o cartão quando não existe fatura do banco para aquele mês (`.filter(c => c.banco !== null)`) — ou seja, no exato momento em que o dado do banco falta, o aviso some da tela. Em setembro/2026 a fatura fechou dia 03, o Pluggy não a materializou, e o app exibiu um total parcial **sem nenhum sinal**. `faturasPendentesDoBanco()` fecha isso: se o dia de fechamento daquele mês já passou e a fatura não chegou, a barra do Open Finance avisa que o total está incompleto. Antes do fechamento não avisa — faltar fatura ali é normal, e ruído mensal vira aviso que ninguém lê.

### "Atualizar agora" sem endpoint público

O app grava `pedido_sync = <timestamp>` em `OF_STATUS`; um gatilho de 5 min do Apps Script vê e dispara o sync. Evita Web App exposto, CORS e shared secret vazando no bundle público. Latência de até 5 minutos, sinalizada na UI.

### Webhook do Pluggy (no ar desde 22/12/2026)

`historicoSync()` mostrou que o Pluggy vai ao banco **uma vez por dia, ~00h25**, e quando se pede "Atualizar" no Passport (o antigo `meu.pluggy.ai`). Sincronizar mais vezes não traz nada; o que ajuda é saber **quando** ele foi. Daí o webhook (`Webhook.gs`):

- Webhook **não se cadastra por API key** (`WEBHOOKS_WRITE_NOT_ALLOWED`, `testarWebhook()`): só no Dashboard de desenvolvedor, `dashboard.pluggy.ai` → aplicação → Webhooks.
- O receptor é um **Web App do Apps Script** (`doPost`). É o único endpoint público do projeto, e é aceitável porque **quem chama é o Pluggy, não o browser**: nada vai para o bundle. Exige `?k=<WEBHOOK_TOKEN>` na URL; sem ele, ignora. A assinatura `X-Pluggy-Signature` não dá para conferir: o Apps Script não expõe cabeçalhos.
- O `doPost` **não sincroniza**: deixa `WEBHOOK_PEDIDO` nas propriedades do script e o poller de 5 min faz o sync. Não grava em `OF_STATUS` porque `statusGravar()` reescreve a aba inteira e disputaria com um sync em andamento.
- `historicoWebhook()` mostra o que chegou; `configurarWebhook()` devolve a URL (usa a propriedade `WEBHOOK_DEPLOY_ID`).
- **`clasp push` não atualiza o Web App**: ele roda a versão da implantação. Mudou o `doPost`, rode `clasp update-deployment <id>`.
- **Dispara para a conexão do Passport, mas com outro ID.** Medido: o `item/updated` chegou com `4c3f71f1…`, e o item do nosso sync é `3968198b…`. Os dois foram atualizados no mesmo minuto, ou seja, é a mesma conexão. Por isso o `doPost` **não filtra por item**: comparar com `PLUGGY_ITEM_IDS` descartava o aviso certo.

## Regras de negócio (IMPORTANTE — não alterar sem confirmar com o usuário)

### Pessoas e divisão de despesas
- O casal é fixo: **Caulin** e **Luanna** (constante `CASAL`)
- O campo "Dono" guarda os **participantes separados por `+`**, então terceiros cabem sem mudar coluna nenhuma:
  - `Caulin` → 100% dele
  - `Dividido` → apelido histórico de `Caulin+Luanna`, ÷2. **Continua sendo gravado assim**, para o histórico ler igual
  - `Rafael` → 100% do terceiro, vira "a receber"
  - `Caulin+Rafael` → ÷2 · `Caulin+Luanna+Rafael` → ÷3
- `participantes()` e `valorDe()` são o único ponto onde o rateio acontece — a soma das partes sempre fecha o total
- Terceiros vêm da aba `PESSOAS` (cadastro), para o mesmo nome escrito de duas formas não virar duas pessoas nos totais
- No checklist, terceiro **não** vira coluna: sai das despesas do casal e aparece no card "A receber". Cada terceiro tem um checkbox de **recebido** (chave `RECEBER|mês|nome|total` no `CHECKLIST_PAGO`): marcado, sai das pendências da tela Mês e aparece "✓ recebido" no resumo. A chave leva o total, então uma compra nova no nome dele derruba a marcação
- **A renda da Luanna é automática**: sem nenhuma RENDA dela maior que zero no mês, ela vale a parte dela (`desp.Luanna`), que é exatamente o que ela transfere. Era uma linha "Parte Luanna" digitada à mão todo mês. Lançada à mão, vale a lançada

### Categorias de lançamento
- **RENDA** — só aparece no cálculo de renda, nunca em despesas
- **DESPESA FIXA** / **DESPESA** — contas do dia a dia, lançadas manualmente em Lançamentos › + Lançar
- **INVESTIMENTO** — aportes mensais, aba separada

### Cartão de crédito
- Campo "Parcelas/Fixo" pode ser: `RECORRENTE` (assinaturas fixas tipo streaming), `PARCELADO` (compras parceladas, mostrar sufixo tipo `05/12`), `VARIÁVEL` (compras avulsas)
- `PARCELADO` vem estruturado do Pluggy (`creditCardMetadata`), não mais de regex na descrição
- No checklist, o cartão é agrupado por: **Fixos → Parcelados → Variáveis**, mostrando só o TOTAL de cada categoria (não item por item). Clicar no total abre um modal com o detalhamento item a item.
- Os cartões vêm do Open Finance (`OF_CARTOES`). O usuário pode dar um **apelido** a cada um, que vence o nome do banco na exibição. Cartões sem conector são lançados à mão (Lançamentos › + Lançar › Compra em cartão sem conexão). O apelido se edita em Cadastros › Cartões.
- O total de cada fatura, e se ele confere com o banco, aparece no topo de Lançamentos.

### Natureza da transação (COMPRA / PAGAMENTO / ESTORNO)
- **PAGAMENTO** (da fatura anterior) **fica FORA do total** — é assim que o banco calcula. Ignorar isso já causou uma divergência de R$ 5.645,77 num mês.
- **ESTORNO** entra com valor negativo e abate do total.
- Pagamentos ficam escondidos na tabela por padrão, com toggle para exibir.

### Remover transação da fatura
Marcar como **`ignorada`**, nunca deletar — o próximo sync a traria de volta. Some da lista e do total, e é reversível pelo toggle "mostrar ignoradas".

### Checklist (a tela mais importante do app)
Estrutura obrigatória, não simplificar:
- **Desde o E2 (mockup aprovado em 18/12/2026), o resumo do mês mora na tela Mês**, não no topo do checklist: entrou, saiu, sobra prevista, o plano e o "falta pagar". O checklist (tela **Pagar**) começa direto nas duas colunas
- Duas colunas lado a lado: Caulin | Luanna — cada uma mostrando SÓ os itens que dizem respeito àquela pessoa (valor já calculado, ÷2 se dividido)
- Dentro de cada coluna: Investimentos → Contas → Cartão (com fixos/parcelados/variáveis agrupados por total, clicável)
- Todo item tem checkbox de "pago". Marcar/desmarcar atualiza o "Saldo Caulin" em tempo real (Saldo = Renda Caulin − tudo que Caulin marcou como pago)
- Checkboxes de pagamento existem **somente no Checklist (Pagar)**, nunca em Lançamentos, Futuro ou qualquer outra tela (isso já foi pedido explicitamente para ser removido de lá)
- Usa a fatura **FECHADA** — é o que efetivamente se vai pagar. **Exceção:** se o mês ainda não tem nenhuma transação `POSTED`, usa a **aberta**, com aviso na tela. Sem isso a seção Cartão do mês corrente ficava vazia, inútil justamente no mês que se está planejando. Mês já fechado continua idêntico.
- Botão final "Copiar resumo para WhatsApp" — gera um texto formatado e copia pro clipboard

> **"Sobra prevista" e "Na mão" são perguntas diferentes.** O cartão do topo
> mostra `renda − (contas + cartão + investimento)`: quanto vai sobrar no fim do
> mês, independente do que já foi pago. O rodapé do cartão de cada pessoa mostra
> `renda − o que ela já marcou como pago`: quanto ainda está na mão hoje. O
> segundo começa o mês valendo a renda inteira e cai a cada item marcado — por
> isso não se chama mais "Saldo", que dava a entender a primeira coisa. Nenhum
> dos dois é armazenado; são leituras dos baldes que `calcChecklist()` devolve.

> **`secoesDaPessoa()` é a fonte única das linhas E do progresso** ("8 de 12
> pagos · falta R$ 1.240"). Se saíssem de lugares diferentes, o contador poderia
> discordar do que está na tela. Marcar um grupo do cartão (Fixos/Parcelados/
> Variáveis) continua marcando cada linha por trás — é o que alimenta
> `estaPago` e, por ele, o "Na mão".

### A linha do tempo (tela Futuro)
`linhaDoTempo(entrada)` é a função pura; a tela é `TelaFuturo`. Reescrita em 29/12/2026, porque a versão
anterior misturava o que já aconteceu com o que era projeção. Nada é armazenado.
- **Ancorada em hoje, não no seletor de mês** (`mesAtualKey(ofCartoes)`), e o seletor some nesta tela: quatro
  meses antes, o de agora e oito depois. O mês clicado só abre a composição dele.
- **Três certezas, e tudo na tela separa por elas:** `real` (já caiu: compra com data até hoje, mês passado, ou
  conta marcada paga no Pagar), `certo` (parcela contratada, do banco ou digitada à mão como "(14/21)", e conta já
  lançada e não paga) e `est` (assinatura, conta fixa sem lançamento, dia a dia e o aporte do plano).
- **Cinco tipos** (`TIPOS_TEMPO`): contas, assinaturas, parcelas, dia a dia e investimento. O total de mês passado é o
  do `calcMetas`, para não haver dois números para o mesmo mês (conferido nos dados reais e no QA, seção 41).
- **Assinatura** é o RECORRENTE do cartão **fora das categorias de consumo** (`CONSUMO`: mercado, combustível...) e
  com uma cobrança só na maioria dos meses. Está ativa se foi cobrada no mês de agora, no anterior ou em dois dos
  últimos quatro; as duas vezes seguram o gasto avulso marcado como RECORRENTE. Depois de reconhecida, **o nome vence
  a classificação**: a cobrança que o dicionário deixou como VARIÁVEL contava duas vezes, na assinatura e na média.
  O valor previsto é o da cobrança **mais recente** (reajuste). Assinatura **anual** não aparece.
- **Dia a dia** é a média dos três últimos meses fechados. No mês de agora entra só a fração do ciclo que falta até o
  fechamento; fatura fechada não tem mais nada a estimar.
- **Envelope não conta duas vezes:** categoria de consumo que já é conta fixa (o envelope do C6) sai da média.
- **Conta fixa e renda sem lançamento repetem o último mês lançado**; lançado o mês, vale o lançado.
- **Encerrar** tira o item da previsão a partir do mês que vem (`OF_AJUSTES`, tipo `REC`), e é reversível.
- A sobra do mês de agora é **menor** que a da tela Mês, porque desconta as estimativas. A tela diz a diferença.
- O cartão "O que vem pela frente", na tela Mês, sai da mesma função.

### Parcelas (tela Futuro)
`projetarParcelas()` projeta as parcelas futuras a partir de `OF_TRANSACOES`, **sem armazenar nada novo**, e alimenta a linha do tempo.
- **O Itaú carimba o número da parcela na descrição** (`SAMSUNG NO ITAU 06/21`). `semSufixoParcela()` remove antes de qualquer agrupamento — sem isso cada parcela vira uma compra distinta e a projeção multiplica em cascata. Também impedia o dicionário de aprender parcelada, porque a chave mudava todo mês.
- A projeção ancora na parcela conhecida de **maior número** e projeta uma por mês a partir dela
- **Dedup obrigatório:** alguns bancos lançam todas as parcelas de uma vez. Como as reais já estão na lista, a âncora é a última e nada é projetado por cima — senão contaria dobrado.
- **Compra quitada/antecipada não é projetada.** O banco agenda as parcelas futuras com antecedência; se ele está agendando (existe alguma parcela de `mesBase` em diante) e uma compra não tem nenhuma daqui para a frente, ela foi liquidada. Caso real: `SAMSUNG NO ITAU` 21x teve as parcelas 09 a 16 lançadas juntas em agosto, com três estornos `DESC ANTECIPA PARCELAS`, e sumiu da fatura. A condição "o banco está agendando" é a trava: num conjunto de dados sem nada futuro, ninguém é dado como quitado por engano.
- A chave da compra usa a **data da compra** quando o Pluggy a manda (o Itaú não manda `valor_total`, e a 1ª parcela carrega os centavos). Sem ela, arredonda o valor total para reais inteiros: R$ 100 em 3x vira 33,34 + 33,33 + 33,33, e o centavo não pode quebrar o agrupamento. Na mesma chave, `mesmaCompra` separa compras da mesma loja e do mesmo dia pelo valor da parcela
- Transação `ignorada` não compromete nada

### Dicionário de categorização automática
- Cada transação é comparada (case-insensitive, sem acento, normalizada) contra um dicionário de padrões conhecidos (`dict` state)
- Se encontrar match, preenche Dono/Parcelas/Obs automaticamente
- Se não encontrar, marca como `isNew: true` e a linha aparece destacada em âmbar
- Usuário revisa e clica em "Aprender" — salva o padrão no dicionário **e** grava o ajuste daquela transação, para a decisão não depender do dicionário continuar existindo
- O dicionário é compartilhado entre todos os meses (não é por mês)
- `category`/`merchant` do Pluggy são enriquecimento de plano pago e vêm nulos — por isso o dicionário continua sendo o cérebro da categorização

### Categoria de gasto (necessidade / desejo / investimento)
- `CATEGORIAS` liga cada categoria a um grupo **fixo** (`NEC`, `DES` ou `INV`). **O `Tipo` da conta não decide o grupo**: `DESPESA FIXA` só quer dizer que o valor se repete. Envelope do C6 e assinaturas são fixos e são desejo; mercado varia e é necessidade.
- `categoriaDe()` decide nesta ordem: **dicionário** (coluna E) → **regra** pela descrição (`regrasCategoria()`) → **regra pela obs** que o usuário escreveu. A obs só entra quando a descrição não diz nada, porque é texto livre ("presente", "aniversário da Julia").
- **A ordem das regras importa**: vence a primeira que casa. `PAO DE ACUCAR` (Mercado) vem antes de `PAO DE` (padaria), `AMAZON PRIME` antes de `AMAZON`, `ESTACIONAMENTO MENSAL` (Moradia) antes de `ESTACIONAMENTO` (Carro).
- **`\b` só em trecho curto.** O Pluggy cola a cidade no nome (`CONTA VIVOSAO PAULOBRA`), então `\bVIVO\b` não casa. `\b` fica para o que casaria dentro de outra palavra: `GAS` em GASOLINA, `RAIA` em PRAIA.
- **Entrada de dicionário só de categoria** (dono vazio) é legítima. Ela ensina a categoria sem impor dono. `dictDeDono()` a tira de todo lugar que decide dono (`mergeFatura`, `projetarParcelas`), senão ela daria dono `""` e a transação deixaria de aparecer como nova. Por isso `rowToDict` só põe o dono padrão "Caulin" quando a linha também não tem categoria, que é o caso do legado.
- A cobertura (`coberturaCategorias()`) é medida **pelo valor** e na parte do Caulin. A base do cartão é a mesma do checklist (`ofParaChecklist`). Em nov e dez/2026, só as regras cobriam ~96%.

### Meses
- **O mês que o app abre é o da fatura QUE AINDA SE VAI PAGAR** — âncora no **vencimento**, não no fechamento. Com o Itaú (fecha 3, vence 10): dia 16/08 já passou do vencimento de agosto, então setembro; dia 04/09 ainda não venceu setembro, então setembro; dia 11/09 já foi pago, então outubro. `mesAtualKey(ofCartoes)` usa `diaDoCartao(cartoes,"vencimento")`. Ancorar no fechamento responde outra pergunta ("onde cai uma compra feita hoje") e jogava o app em outubro no dia 4 de setembro, bem na semana entre fechar e pagar — que é quando se fecha as contas.
- **Piso de histórico**: `MES_MINIMO` em `Config.gs` (hoje `2026-08`). Nada anterior é gravado ou preservado nas abas `OF_*`. Existe porque a janela de sync alcança 210 dias para trás — sem o piso, todo sync ressuscitaria o que `limparHistorico()` acabou de apagar. O piso **não corta o futuro**: parcelas de 2027 continuam entrando, e são elas que alimentam a tela Futuro.
- A chave é **`ANO-MÊS`** (`"2026-08"`), não mais o nome do mês. O modelo antigo tinha 12 baldes fixos e JANEIRO/2027 sobrescreveria JANEIRO/2026.
- `parseMesRef()` aceita os dois formatos, então dados legados continuam legíveis
- Cada mês tem seu próprio conjunto isolado de: fatura, lançamentos manuais, contas, investimentos
- Trocar de mês no seletor do topo NÃO deve misturar dados entre meses (bug já corrigido antes, cuidado ao mexer no state)
- Existe botão "Copiar do mês anterior" em Contas, Investimentos e Lançamentos manuais — abre modal com checkboxes para selecionar item por item o que replicar pro mês atual

## Integração com Google Sheets — estrutura das abas

Cada aba tem cabeçalho fixo na linha 1. **A ordem das colunas é contrato** — o app lê por posição.

### Abas do app

**RENDA_DESPESAS** (contas, incluindo renda; NÃO investimentos)
```
Mes Ref | Data | Transação | Valor | Dono | Tipo | Parcelas/Fixo | Observações
```

**CARTAO_CREDITO** (hoje só lançamentos manuais + histórico legado do CSV)
```
Mes Ref | Data | Transação | Parcela | Valor | Dono | Tipo | Parcelas/Fixo | Observações | Cartão | Origem
```
A coluna K `Origem` (`MANUAL` | `LEGADO`) separa lançamento manual de fatura importada. Sem ela, lançamentos manuais viravam linhas de fatura semi-ineditáveis a cada reload.

**INVESTIMENTOS**
```
Mes Ref | Descrição | Valor | Dono | Observações
```

**DICIONARIO**
```
Key | Dono | Parcelas | Obs | Categoria
```

**OF_AJUSTES** (as decisões do usuário; só linha que ele efetivamente tocou)
```
tipo | ref_id | dono | classificacao | obs | ignorada | mes_ref_override | apelido | fingerprint | tg_em
```
`tipo` é `TX` (ref_id = id da transação) ou `CARTAO` (ref_id = account_id, usa `apelido`).
O `fingerprint` religa o ajuste quando o Pluggy troca o id da transação — ele deleta e recria quando data, descrição ou valor mudam.
`tg_em` (E3-H8) é a hora da decisão do Telegram que o app aplicou; vazio quer dizer decidido no app.

### Abas do Apps Script

**OF_TRANSACOES**
```
pluggy_tx_id | account_id | mes_ref | origem_mes | tipo | data | descricao | valor |
status | bill_id | parcela_num | parcela_total | valor_total | data_compra |
fingerprint | atualizado_em
```

**OF_CARTOES**
```
account_id | item_id | nome | ultimos_digitos | limite | fechamento | vencimento | atualizado_em
```

**OF_FATURAS**
```
account_id | mes_ref | vencimento | fechamento | total_banco | atualizado_em
```

**OF_STATUS** — chave/valor: `ultimo_sync`, `ultimo_erro`, `item_<id>_status`, `pedido_sync`, `pluggy_atualizado_em`, `item_<id>_pluggy_em`, `invest_sync`, `invest_resumo`, `invest_erro`

**OF_INVESTIMENTOS** (a foto de agora, um CDB por linha, reescrita inteira a cada sync)
```
investment_id | item_id | nome | tipo | subtipo | saldo | aplicado | taxa | indexador |
data_compra | vencimento | status | data_saldo | movimentos_lidos_em | atualizado_em
```

**OF_INVEST_HIST** (a última foto de cada **mês do calendário**, por CDB)
```
mes | investment_id | saldo | aplicado | status | data_saldo | atualizado_em
```

**OF_INVEST_MOV** (aplicações e resgates, fundidos por `mov_id`)
```
mov_id | investment_id | data | tipo | valor | valor_liquido | ir | iof | atualizado_em
```
`tipo` é `APLICACAO` ou `RESGATE`, vindo do `movementType` do Pluggy (CREDIT entra, DEBIT sai).

**CRIPTO_CARTEIRAS** (escrita pelo app em Cadastros › Carteiras; os endereços ficam SÓ aqui)
```
endereco | rede | caixa | rotulo | ativa | modo
```
`rede` é `SOLANA`, `EVM` (Ethereum, Base e Arbitrum, mesmo endereço) ou `BTC`, deduzida do formato. `ativa` é `SIM`/`NAO`. `modo` (E3-H3) é `SPOT`/`DEFI`, o padrão das posições da carteira; linha sem a coluna é `SPOT`.

**CR_POSICOES** (a foto de agora, carteira × token, reescrita a cada sync; carteira que falhou mantém a anterior)
```
endereco | chain | token | simbolo | nome | qtd | preco_usd | valor_usd | valor_brl | fonte | lido_em | atualizado_em
```
**CR_PRECOS** (um preço por token e por dia, mais o câmbio como `chain = fx`)
```
data | chain | token | simbolo | preco_usd | preco_brl | fonte | atualizado_em
```
**CR_HIST** (o valor de cada posição por dia, só acima de R$ 1)
```
data | endereco | chain | token | simbolo | qtd | valor_brl | atualizado_em
```
`token` é o mint (Solana), o contrato em minúsculas (EVM) ou `nativo`. `qtd` e `preco_usd` vão como **texto
em notação JS** (`2.09e-8`): o formato numérico da planilha zeraria o preço de um token de centavo.

**MERCADO** (a leitura de hoje por ativo, reescrita 1× por dia; tudo em texto de notação JS)
```
ativo | data | preco_usd | ind1 | valor1 | p1 | ind2 | valor2 | p2 | condicao | desde | n | mediana | pior | positivos | base_mediana | base_positivos | atualizado_em
```
`p1` é o percentil do indicador principal na série do próprio ativo, e é ele que dá a zona (`zonaDe`, no app). `mediana`/`pior` são retornos em fração (1.41 = +141%) nos 365 dias seguintes aos dias com a mesma condição.

**CR_MOV** (o histórico de custo da cripto: o ledger importado, origem `HISTORICO`, e o que o sync lê das carteiras, origem `CHAIN`)
```
mov_id | data | ativo | tipo | qtd | valor_brl | valor_usd | fonte | origem | ref | obs | atualizado_em
```
`tipo` é `APORTE`/`RESGATE` (o R$ que entrou e saiu da corretora), `COMPRA`, `VENDA`, `TAXA`, `ENTRADA` ou `SAIDA`.
`fonte` é `BINANCE`, `DELTA` ou `MANUAL`. Tudo em texto (notação JS na quantidade).

**TG_AVISOS** (E3-H8: cada compra avisada no Telegram e o que foi decidido lá)
```
tx_id | fingerprint | account_id | mes_ref | data | descricao | valor | parcela | message_id | enviado_em | dono | obs | ignorada | decidido_em | estado | atualizado_em
```
`estado` é `ENVIADA` (sem decisão), `DECIDIDA` (pelo Telegram) ou `NO_APP` (decidida no app, e a mensagem perdeu os botões). Guarda 120 dias.

**PATRIMONIO_MANUAL** (o que é pontual e não tem leitura automática: LP, ativo sem preço, bolsa sem Open Finance)
```
descricao | classe | caixa | valor | atualizado | obs
```
`classe` é `RF`, `CRIPTO`, `BOLSA` ou `OUTRO`. `atualizado` é a data (texto) em que o valor foi digitado: número à mão envelhece.

**PESSOAS** (terceiros que usam o cartão) — uma coluna: `nome`

**CHECKLIST_PAGO** (o que já foi marcado como pago)
```
mes_ref | chave
```
A `chave` vem do **conteúdo** da linha, não do id — contas e investimentos recebem `uid()` novo a cada carregamento, então persistir por id não sobreviveria ao F5. Editar valor ou descrição desmarca o pago, o que é o comportamento certo: virou outro lançamento.

**METAS** (parâmetros do orçamento: regra do mês, tetos, fases do aporte, meta da reserva)
```
tipo | chave | valor | mes_inicio | mes_fim | obs
```
- `tipo`: `REGRA` (chave `NEC`/`DES`/`INV`, valor em %), `TETO` (chave = categoria, R$), `APORTE` (chave `MENSAL`, R$) e `META` (chave `RESERVA`, R$).
- A política de investimento (E3-H3), todos em %: `ALOC` (chave `RF`/`CRIPTO`/`BOLSA`/`OUTRO`, `CRIPTO/<SÍMBOLO>`, `CRIPTO/OUTRAS` ou `MODO/DEFI`), `BANDA` (p.p.; a chave de um ALOC ou `PADRAO`), `PRIORIDADE` (chave = a de uma META), `PISO` (chave `CRIPTO`) e `FORA` (chave = nome da caixa; 1 fora, 0 dentro). Nesses, **zero é valor**: `PRIORIDADE 0` a partir de um mês desliga a prioridade. Só a `BANDA` precisa ser maior que zero.
- **Vigência:** para cada tipo+chave vale a linha de `mes_inicio` mais recente que já começou e não terminou (`metasVigentes()`). Por isso uma fase nova substitui a anterior **sem precisar fechar a antiga**, e a troca no mês da mudança é só uma linha com `mes_inicio` novo.
- **Na REGRA, NEC e DES são TETOS e INV é PISO.** A soma não precisa dar 100, porque o que sobra é folga. Só soma acima de 100 é aviso.
- `mes_inicio`/`mes_fim` são **texto** (`garantirAbas()` formata as colunas como `@`). Se alguém digitar uma data na planilha, `parseMesMeta()` ainda entende `01/04/2027`. O que não der para ler volta intacto e vira aviso no editor, em vez de virar "vale sempre" em silêncio.
- **Os valores moram SÓ aqui**, nunca no código, porque o repositório é público. Editar em Cadastros › Plano ("Nova vigência"); a tabela crua da aba fica recolhida ali, em "avançado". Editar direto na planilha só com o app fechado e F5 depois, porque o app reescreve a aba inteira na próxima edição.
- Fica **fora** da limpeza de histórico (`Limpeza.gs`): é configuração, não dado do mês.

### O mês contra o plano (`calcMetas`)
- Função pura que recebe **a pessoa** e as linhas do mês. Não conhece nome nem fase de vida: regra,
  tetos e aporte vêm de `metasVigentes()`. Plano novo é uma linha nova na aba `METAS`, nunca código novo.
- **Renda = parte da pessoa nas linhas `RENDA`**, pelo `valorDe()`. A devolução da Luanna ("Parte
  Luanna") está no nome dela e cai fora sozinha. Não filtrar por descrição.
- O cartão é a **mesma base do checklist** (`ofParaChecklist + manual + faturaLegado`). Pagamento e
  ignorada ficam fora (também por defesa dentro da função), estorno abate da própria categoria, e
  linha sem dono vira `semDono` para a tela avisar.
- `SENTIDO_GRUPO`: NEC e DES são teto, INV é piso.
- A **cobertura de categorias sai das linhas do `calcMetas`**: uma conta só, para Config e Metas não
  divergirem.
- **Armadilha do QA:** `extrair()` toma o primeiro `{` depois da assinatura como início do corpo.
  Função com parâmetro desestruturado (`f({a,b}){`) é cortada no meio, e o QA quebra com
  `Unexpected end of input`. Desestruture dentro do corpo.

### A reserva: cofrinhos e caixas (E1-H5/H6)
- **Os cofrinhos do Itaú chegam pelo `/investments` como CDBs: um CDB por aplicação, todos com o nome
  `CDB - ITAU UNIBANCO S.A.`.** O nome do cofrinho não vem. Qual CDB é de qual **caixa** é decisão do
  usuário: `OF_AJUSTES` com `tipo = INV`, `ref_id = investment_id` e o nome da caixa em `apelido`, o
  mesmo mecanismo do apelido de cartão. Edita-se em Cadastros › Caixas. Nenhuma caixa existe no código.
- **O resgate total zera o CDB e marca `TOTAL_WITHDRAWAL`, mas o Pluggy continua listando.** A lista
  só cresce. Por isso os movimentos de um CDB resgatado são lidos **uma vez** depois do resgate
  (`_precisaLerMov`, com a marca `movimentos_lidos_em` na própria foto), e o ativo, sempre.
- **O `/investments` só sabe o saldo de hoje.** A evolução existe porque o sync fotografa: cada sync
  substitui a linha do CDB no mês corrente do `OF_INVEST_HIST`, e a última foto do mês fica. O mês é o
  do **calendário** ("saldo no fim de dezembro"), não o da fatura.
- **A meta de uma caixa é a `META` cuja chave é o nome dela** (`metaDaCaixa`, sem caixa nem acento):
  `RESERVA` vale para a caixa "Reserva". Caixa nova com meta é linha nova na aba `METAS`.
- **O aporte do mês** é o que entrou nos cofrinhos no período do mês do app (`periodoDoMes`: do dia
  seguinte ao vencimento anterior até o vencimento, a mesma âncora do `mesAtualKey`). **O líquido decide
  se saiu**: em dez/2026 uma aplicação foi resgatada dois dias depois, e a reserva não cresceu.
- **Uma falha nos investimentos não derruba a fatura.** `sincronizar()` grava a fatura primeiro e chama
  `sincronizarInvestimentos()` num `try` próprio; o erro vai para `invest_erro` no `OF_STATUS` e vira
  pendência na tela Mês.

### Cripto: carteiras e saldos (E3-H1)
- **O endereço público basta**: o saldo é público na blockchain. Cadastros › Carteiras **recusa e apaga** do campo o
  que parecer frase de recuperação (12+ palavras) ou chave privada (64 hex, ou base58 de 64+), antes de entrar no estado.
- **Uma fonte por rede**, escolhidas na sondagem da H0: Helius `searchAssets` (Solana: tokens fungíveis com nome,
  preço e o SOL nativo numa chamada), Alchemy Portfolio `assets/tokens/by-address` (as três redes EVM numa chamada) e
  mempool.space (BTC). Câmbio: o implícito do CoinGecko (BTC em R$ ÷ BTC em US$); sem ele, a PTAX.
- **Spam de airdrop vem com preço**, de centavos. Abaixo de R$ 1 (`CR_VALOR_MIN` no app = `CR_VALOR_MIN_BRL` no
  script) não soma e fica em "sem valor". Para o que passar disso, **Ignorar** grava `OF_AJUSTES` com `tipo = TOKEN`,
  `ref_id` = `chain:token`, e vale em todas as carteiras.
- Roda dentro de todo sync (`_crStatus`, `try` próprio: erro vira `cripto_erro`, a fatura não cai) e num gatilho às
  **23h** (`criptoDiario`), que fixa a foto de fim de dia do `CR_HIST`. `cripto_sync` entra na `marcaDoSync`, então o
  app relê `CR_POSICOES` sem F5.
- Nome de token é texto do autor do token (o spam põe link nele): sai como texto curto, nunca como link.

### O hub do patrimônio (E3-H2)
- **`patrimonioDe()`** junta por **nome de caixa** os CDBs (`caixasDe`), as carteiras ativas (`carteirasCripto`) e o
  `PATRIMONIO_MANUAL`. Uma caixa mistura classes. A **classe Reserva** é a renda fixa das caixas que têm META
  (`metaDaCaixa`): nenhum nome de caixa no código. CDB sem caixa vira "Sem caixa", que nunca tem meta.
- **A meta vale pelo mês do app** (`metasVigentes(metas, mesRef)`): em dez/2026 a reserva aparece "sem meta" porque a
  META RESERVA começa em janeiro. É o mesmo critério do Plano.
- **Variação só de preço** (`variacaoCripto`): a quantidade de HOJE contra o preço em R$ do `CR_PRECOS` de N dias
  atrás (o último dia gravado até lá). Aporte e resgate não entram. Sem histórico tão antigo, a janela fica "—": o
  `CR_PRECOS` começou em 22/12/2026.
- Estrutura do mockup v3 aprovado: KPIs que levam às seções, e seções numeradas (Patrimônio, Risco, Posições) com
  uma linha técnica cada. Mercado (H5) e o aporte (H4) entram como seções novas; os alertas (H8) ficam em Cadastros.

### A política de alocação (E3-H3)
- **A base da alocação** é o patrimônio sem a classe Reserva (tem META e PRIORIDADE) e sem as caixas `FORA`
  (caixa com dono ou função própria). Os % por classe valem sobre ela; dentro da cripto, a base é a cripto dela
  (o lançado à mão entra, e por não ter ativo cai em `CRIPTO/OUTRAS`). `alocacaoDe()` é a função pura; a tela é a
  seção Risco de Investimentos, e o editor é Cadastros › Plano › Política de investimento.
- **Ativo de base:** token embrulhado e stake líquido contam no alvo do ativo de que derivam (`ATIVO_BASE`: JitoSOL
  é SOL, WBTC é BTC). É fato técnico do token, por isso mora no código.
- **Spot × DeFi**, nesta ordem: o ajuste `TOKEN` com `classificacao` `SPOT`/`DEFI` (trocado em Cadastros ›
  Carteiras, token a token), stake líquido é DeFi, e o `modo` da carteira.
- **Avisos:** cada nível do ALOC (classes; dentro da cripto) soma 100, conferido nos meses em que ele muda.
- `PRIORIDADE` e `PISO` são usados pelo `sugerirAporte` (H4); o PISO depende da zona de mercado (H5).

### Onde coloco este aporte (E3-H4)
- `sugerirAporte(valor, al, pt, zonas)` é pura e devolve cada destino com o **porquê**. A ordem: PRIORIDADE (a
  caixa com META recebe o % dela, limitado ao que falta), rebalanceamento **pelo aporte** nas classes e, dentro da
  cripto, nos ativos (`repartirPorAlvo`: cada linha recebe o que falta para o alvo depois do aporte; sobrando, a
  sobra segue o alvo), e o PISO por cima, só com o `ATIVO_REFERENCIA` (BTC) em zona ≤ `ZONA_COMPRA_P`. A soma
  dos destinos é sempre o valor; sem ALOC, o valor vira "Sem destino". Nada é vendido.
- Sem leitura de mercado (`zonas` = null até a H5) o piso fica inativo, e a nota diz por quê.
- O valor padrão é o APORTE MENSAL vigente; o campo da tela simula outro sem gravar nada.
- **Inclinação (E3-H5):** `INCLINACAO CRIPTO` (p.p.) soma ao alvo da classe pela zona do BTC (+I até p10, +I/2 até
  p35, 0 até p65, −I/2 até p90, −I acima), e as outras classes absorvem na proporção (`inclinarAlvos`). Cada ativo
  com zona inclina metade, pela dele. Só mexe no aporte; a banda da seção Risco segue o alvo cadastrado.
- **Sugerido × aplicado** (`entrouNoAporte`): os cofrinhos no período do mês do app, com aplicado e resgatado
  **à parte**. Somados, o resgate do apartamento (dez/2026) aparecia como "entrou negativo". A cripto fica "—"
  até os movimentos das carteiras serem lidos (H7).

### Mercado e ações do dia (E3-H5)
- `Mercado.gs` lê a série diária inteira da Coin Metrics Community (sem chave, uma página) de cada ativo de
  `MERCADO_ATIVOS` (Config.gs): BTC e ETH pelo **MVRV** (e preço / MM 200 semanas), SOL pelo **preço / topo** (e
  preço / MM 200 dias), porque a SOL não tem MVRV na Community. A zona é o percentil do ind1. Bateu número por
  número com o mockup aprovado (BTC p9, +141% mediana, +29% pior).
- Roda no primeiro sync do dia (`_mkPrecisaAtualizar`: 20h) e às 23h (`criptoDiario`), em try próprio: erro vai
  para `mercado_erro`, e `mercado_sync` entra na `marcaDoSync`. Ativo que falhar mantém a linha de ontem.
- Degraus (`zonaDe`): ≤p10 zona de compra, ≤p35 barata, ≤p65 neutra, <p90 cara, ≥p90 aquecida.
- `acoesDoDia`: **realizar** só com zona aquecida **e** peso acima da banda (até o teto da banda); **comprar** quando
  o aporte sugerido leva dinheiro ao ativo; senão **segurar** (acima da banda na zona barata também é segurar).
  `viesDoMes`: o BTC ≤p35 é mês de mais renda variável, ≥p65 de mais renda fixa.
- Ativo sem série longa (memecoin, token de protocolo) fica "sem zona" e conta em Outras.

### Custo médio e resultado (E3-H6)
- **O ledger é montado offline** por `scripts/cripto-historico.cjs`, a partir da pasta `../cripto-historico/` (fora
  do repo): os exports da Binance (transações, depósitos, saques), o do Delta (um .xlsx com extensão .csv, uma linha
  de CSV por célula) e `cripto-ajustes.csv` para o que nenhum export tem. Sai em `docs/privado/cripto-ledger.csv`;
  `--importar` manda para o `CR_MOV` pelo `importarHistoricoCripto` do Apps Script, em partes de 60 linhas (o
  Windows corta a linha de comando em 32 mil caracteres). Precisa de `CLASP_JS` apontando para o clasp.
- **Binance é o custo exato em R$**: cada "Binance Convert" vem em duas pernas com até ~2 s de diferença. Depósito em
  R$ é APORTE, saque em R$ é RESGATE. Saque e depósito de cripto são neutros
  (carteira própria); só a taxa do saque entra.
- **Delta é o diário manual, em US$.** Linha que repete uma conversão da Binance (mesmo ativo e sentido,
  quantidade a 0,5%, até 36 h) sai; o resto vira COMPRA/VENDA por US$ × PTAX de venda do dia (BCB, cache em
  `docs/privado/ptax.json`).
- **Por que um diário incompleto não estraga o médio:** a venda não muda o preço médio, só a quantidade. Uma saída
  que faltou (o Delta anotou só a ponta da compra dos swaps) só deixa o registro com mais quantidade que a
  carteira, e `resultadoCripto` limita pela carteira. Compra faltando aparece como **Cobre** abaixo de 100%.
- `custoMedioCripto` (método da Receita: compra soma, venda sai pelo médio e realiza, taxa só tira quantidade) e
  `resultadoCripto`. Token derivado sem registro próprio (JitoSOL) usa o custo do ativo de base pela quantidade
  equivalente em valor, com o que sobrou do registro do base. `resultadoPorCaixa` reparte pelo valor.
- A troca de 05/12/2026 (USDT/USDC → BTC na Binance) não veio no Transaction History: está em `cripto-ajustes.csv`,
  inferida dos depósitos e do saque. O script avisa quando há depósito/saque depois do fim do export.

### Movimentos das carteiras e lucro realizado (E3-H7)
- `Movimentos.gs` roda dentro de `sincronizarCripto`, depois das posições, num try próprio (erro vai junto do
  `cripto_erro`). Lê as transações a partir de `CR_MOV_INICIO` (Config.gs, o dia seguinte ao ledger da H6): Helius
  enhanced transactions (Solana, o líquido sai do `accountData`, wSOL soma no SOL), Alchemy `alchemy_getAssetTransfers`
  de e para a carteira nas três redes (agrupado por hash; o gás não vem) e mempool.space (BTC, com a taxa).
- **Cursor por carteira** nas propriedades do script (`CRMOV_<rede>_<hash do endereço>`): a última assinatura na
  Solana, o último bloco por rede EVM. Só anda **depois** de gravar. O `mov_id` é determinístico (carteira + hash +
  token + tipo), então reler não duplica.
- `_mvClassificar`: sai uma moeda e entra outra → VENDA + COMPRA pelo mesmo valor (a stablecoin da troca; senão o
  preço do dia do `CR_PRECOS`, senão o de hoje), e o nativo que sai junto é TAXA. Só entra, de fora → ENTRADA pelo
  mercado (o custo: o caso comum é o saque da Binance). Só sai → SAIDA. Contrapartes todas próprias (qualquer
  endereço da `CRIPTO_CARTEIRAS`, ativo ou não) → neutro. Token sem preço que só entra (spam) e perna abaixo de
  R$ 1 não gravam. Stablecoin só vale pelo símbolo em ASCII: o spam usa letra cirílica ("UЅDС").
- `simularMovimentos(desde)` (SondagemMov.gs) roda as regras desde outra data sem gravar nem mexer nos cursores. Em
  22/12 bateu com o Delta troca a troca (USDT → PONKE, ETH → USDT).
- No app: `custoMedioCripto` lista cada venda (`vendas`, com o custo da parte vendida) e o que entrou e saiu de fora
  (`externos`); o card **Vendas e lucro** mostra por ano. `criptoNoPeriodo` preenche a cripto do "Sugerido × entrou"
  do aporte (ENTRADA/APORTE contra SAIDA/RESGATE; troca não é dinheiro novo).
- Recompensa de stake líquido (JitoSOL) não gera transação: está no preço do token. Compra feita na Binance só
  aparece quando sai para a carteira (ENTRADA pelo mercado do dia).

### Avisos no Telegram (E3-H8)
- `Telegram.gs`. Quatro avisos, ligados em **Cadastros › Avisos** (aba `METAS`, tipo `AVISO`; sem linha vale o padrão
  `TG_PADRAO` = `AVISO_PADRAO` do app, conferidos pelo QA): **compra nova** no cartão (`COMPRAS` 1 só as que o dicionário
  não conhece, 2 todas, 0 desliga), **falha** de sync (uma vez por erro, sem contar número, e "voltou"), **mudança de
  zona** (com folga de 2 pontos de percentil na borda) e **queda** do dia só de preço (`QUEDA` %, às 23h). A banda entra
  quando a política estiver cadastrada.
- **A compra nova** sai no sync, depois de gravar a fatura, num try próprio (`telegram_erro`/`telegram_resumo` no
  `OF_STATUS`). Não avisa parcela 2+ (compra antiga), pagamento, estorno, data futura nem anterior a `TG_INICIO`
  (propriedade, gravada no primeiro sync: 3 dias antes). No máximo 15 por sync; das 22h às 7h sem som. Quando o Pluggy
  recria a transação com outro id, o aviso segue para o id novo (mesma conta e valor, até 5 dias).
- **A decisão atravessa sem quebrar a regra de um escritor:** o toque (dono, Ignorar) e a resposta à mensagem (vira
  `obs`) vão para o `TG_AVISOS`, do Apps Script. O app relê o `TG_AVISOS` no carregamento e a cada conferência sem F5,
  e `aplicarTelegram` leva a decisão para o `OF_AJUSTES` com a hora em `tg_em`. O Telegram só decide o que o app não
  decidiu (o bot responde "mude por lá"); entre dois toques, vale o mais novo. Classificada no app, a mensagem perde os
  botões no sync seguinte.
- **Recebimento:** o mesmo Web App do Pluggy, `doPost` com `?tg=<TG_WEBHOOK_TOKEN>`, só do `TELEGRAM_CHAT_ID`, e o
  `update_id` guardado para o reenvio não contar duas vezes. O Web App responde POST com 302; se o `estadoTelegram()`
  mostrar erro de entrega, `TG_MODO = POLL` passa a ler por `getUpdates` no poller de 5 min (e `configurarTelegram()`
  desliga o webhook). Mudou o `Telegram.gs`: `clasp update-deployment`, como no webhook do Pluggy.
  **Medido em 22/12/2026:** o `getWebhookInfo` registra `302 Found` e mantém updates pendentes (o Telegram reenvia),
  mas o `doPost` roda na primeira entrega: o toque e a resposta chegaram na hora e o reenvio caiu no `update_id`. Ficou
  no webhook; só vale ir para POLL se um toque passar a demorar.
- No bot, `/pendentes` lista as compras sem dono.

### Como o sync funciona
- Toda alteração no app dispara `syncAll()` (ou `syncAjustes()`) com debounce de 1200ms
- Ambos fazem **clear + append completo** das abas relevantes — apagam tudo e reescrevem do zero, iterando por todos os meses em memória. Intencional pela simplicidade; pode ficar lento com muito histórico (ok até uns 2-3 anos, considerar otimizar depois)
- O Apps Script reescreve **só a janela sincronizada** (−120/+90 dias) de `OF_TRANSACOES`; histórico fora da janela fica intocado
- O token OAuth fica em `sessionStorage` (~58 minutos) — ao reabrir o navegador depois de muito tempo, pede login de novo. Isso é esperado.

## Funções do Apps Script (rodar pelo seletor no topo do editor)

| Função | O que faz |
|---|---|
| `garantirAbas()` | Cria as abas que faltarem, com cabeçalho |
| `atualizarDoBancoESincronizar()` | Força o Pluggy a ir ao banco e depois sincroniza |
| `investigarParcelas()` | Agrupa as compras parceladas e diagnostica projeção errada |
| `diagnosticoOpenFinance()` | Fotografia dos três saltos + campos crus do item |
| `sincronizarInvestimentosAgora()` | Só os cofrinhos (as três abas `OF_INVEST*`), sem mexer na fatura |
| `testarInvestimentos()` | Os campos crus do `/investments` e dos movimentos, só leitura |
| `historicoSync()` | A que horas o Pluggy visita o banco, pelos dados de `OF_SYNC_LOG` |
| `investigarFaturaSumida()` | Separa lacuna do Pluggy × mês errado × perda na escrita, transação a transação |
| `conferirPaginacao()` | Página a página do `/v2/transactions`, contra o total declarado pela API |
| `sondarLacuna()` | Mesma pergunta em três formas, para saber se o buraco é da API ou da nossa chamada |
| `testarWidgetUpdate()` | Se o widget do Pluggy Connect cabe no app (hoje: não, 403) |
| `testarWebhook()` | Se dá para registrar webhook por API key (22/12/2026: não, `WEBHOOKS_WRITE_NOT_ALLOWED`; só pelo Dashboard) |
| `historicoWebhook()` / `configurarWebhook()` | O que o webhook do Pluggy recebeu / a URL para cadastrar no Dashboard |
| `testarFontesCripto(carteiras?)` | E3-H0: o que cada fonte de cripto entrega nos endereços reais (Solana, EVM, BTC, CoinGecko, Coin Metrics, PTAX, Telegram). Só lê. Sem parâmetro, lê a aba `CRIPTO_CARTEIRAS` |
| `testarConexao()` | Valida credenciais e lista os cartões conectados |
| `sincronizarAgora()` | Sync completo, na hora |
| `conferirFatura()` | Compara nosso total com o do banco, mês a mês |
| `criarGatilhos()` | Liga o sync diário de rede (6h), o poller de 5 min (webhook + botão do app) e a foto da cripto às 23h |
| `atualizarMercadoAgora()` | Só o mercado: relê a Coin Metrics e reescreve `MERCADO` |
| `simularMovimentos(desde)` | As regras da H7 contra as transações reais desde outra data, sem gravar (só tipo, ativo, valor) |
| `configurarTelegram()` / `estadoTelegram()` / `testarTelegram()` | Liga o webhook do bot no Web App / o estado do webhook e do `TG_AVISOS` / uma mensagem de teste |
| `importarHistoricoCripto(linhas, parte)` | Grava o ledger do histórico no `CR_MOV` (chamado por `node scripts/cripto-historico.cjs --importar`) |
| `sincronizarCriptoAgora(carteiras?)` | Só a cripto (`CR_POSICOES`, `CR_PRECOS`, `CR_HIST`). Sem parâmetro, lê `CRIPTO_CARTEIRAS` |
| `simularLimpezaHistorico()` / `limparHistorico()` | Apaga tudo anterior a `MES_MINIMO` (**app fechado**, ver `Limpeza.gs`) |
| `limparSyncLog(n)` | Poda `OF_SYNC_LOG` para as últimas N linhas (padrão 200) |
| `simularMigracaoMeses()` / `migrarMeses()` | Migração `MAIO` → `2026-05` (já rodada) |
| `popularDadosExemplo()` / `limparDadosExemplo()` | Fixtures para desenvolver sem o Pluggy |

O botão Run do Apps Script **não passa parâmetros** — por isso existe `Atalhos.gs` com wrappers sem argumento (`investigarUltimaFatura()`, `detalharMesAlvo()` etc.).

## Problemas já resolvidos (não reintroduzir)

1. **Bug de parse de valor BR/EN**: `parseBRL()` precisa detectar se a string tem vírgula (formato BR "1.234,56") ou não (já é float tipo "1920.72"). Um bug anterior tratava tudo como BR e multiplicava valores por 100.
2. **Erro React #310**: aconteceu porque um `useState` estava sendo chamado dentro de uma IIFE dentro do JSX, e não no nível do componente. Todo hook precisa estar no topo da função `App()`.
3. **OAuth não funciona dentro do Claude.ai artifact/iframe** — por isso o projeto foi movido para GitHub Pages.
4. **Login perdido a cada F5** — resolvido guardando token em `sessionStorage` com expiração de ~58min, e auto-carregando dados no `useEffect` de montagem.
5. **"Copiar do mês anterior" não atualizava a tela** — estado desatualizado por closure; a correção usa a forma funcional do `setDadosMes(prev => ...)`.
6. **Investimentos não sincronizavam** — estavam sendo gravados junto com RENDA_DESPESAS. Corrigido com leitura/escrita dedicada na aba INVESTIMENTOS.
7. **Pagamento da fatura entrava no total** — divergência de R$ 5.645,77 contra o banco. Resolvido com a coluna `tipo` distinguindo COMPRA/PAGAMENTO/ESTORNO.
8. **Regra do dia de fechamento usava `>` em vez de `>=`** — a compra feita NO dia do fechamento vai para a fatura seguinte. Verificado contra dados reais.
9. **`billForecastDate` tem convenção de mês diferente de `dueDate`** — misturar empurrava a fatura aberta um mês para trás. Substituído pela regra CICLO.
10. **`OF_AJUSTES` não era criada por ninguém** — o app não sabe criar aba, e o Apps Script não conhecia o nome dela. Toda decisão do usuário falhava ao gravar. Resolvido com `garantirAbas()`.
11. **Leitura das abas OF_* em `Promise.all`** — uma aba faltando derrubava o lote inteiro e o Open Finance sumia da tela sem erro visível. Agora cada aba é lida isoladamente.
12. **`sessionStorage` bloqueado / falha de gravação eram silenciosas** — hoje aparecem como "⚠️ NÃO salvo" e vão para o console.
13. **Número da parcela dentro da descrição** — quebrava o agrupamento por descrição e o dicionário. Resolvido com `semSufixoParcela()`.
14. **Parcela futura empurrada um mês** — vem datada com o vencimento da fatura, e o CICLO tratava como data de compra. Resolvido com a regra AGENDADA.
15. **"Pago" sumia no F5 e vazava entre meses** — era `useState` puro com chave sem mês. Resolvido com `CHECKLIST_PAGO` e chave derivada do conteúdo.
16. **App abria no mês do calendário** — em 16/08 caía em agosto, uma fatura já fechada, justamente no mês em que se está gastando. O mês certo é o da fatura aberta, derivado do dia de fechamento do cartão.
17. **Limpeza de histórico desfeita pela edição seguinte** — o app guarda todos os meses em memória e reescreve as abas dele por inteiro a cada edição. Limpar a planilha com o app aberto traz tudo de volta no primeiro clique. Por isso `Limpeza.gs` exige o app fechado e um F5 depois.
18. **Dia de fechamento/vencimento voltando como `1900-01-02`** — são números (3, 10) gravados em célula que herdou formato de data; a API do Sheets devolve o serial lido como data. `parseInt` disso dá 1900, falha no teste `1..31`, e o app caía no mês do calendário **em silêncio**. `gravarCartoes()` força formato numérico nas duas colunas. Mesma família do `mes_ref` virando `Date`.
19. **Buraco entre o fechamento e o pagamento da fatura** — a fatura aberta chega ao Pluggy sem as compras feitas entre o dia do fechamento e o dia do pagamento (03 a 09/08, no caso real). Confirmado com três formas de consulta — janela do sync, sem filtro de data e estreita sobre o buraco — e todas concordaram: o dado não existe no Pluggy. Não é paginação (1 página, 117 itens, sem `next`) nem perda na gravação. A hipótese é que o pagamento reinicia a visão de "fatura atual" do banco, e essas compras só aparecem quando a fatura fecha e o Pluggy a materializa como fatura fechada. **Enquanto isso, o total do mês corrente fica subestimado** — usar lançamento manual para fechar o mês. `sondarLacuna()` e `investigarFaturaSumida()` refazem a verificação.

20. **"Sincronizado há 149d" com um sync de minutos atrás** — `ultimo_sync` era gravado como objeto `Date`; o Sheets formatava a célula como data e a API devolvia `"04/09/2026 16:37:58"`, que o `new Date()` do browser lê como **9 de abril** (assume MM/DD). Na mesma barra, `pluggy_atualizado_em` acertava porque já chega em ISO do Pluggy — dois valores lado a lado, só um errado, e a diferença era o tipo gravado. Corrigido nos dois lados: `statusGravar()` converte `Date` para ISO e força a coluna de valor como texto **antes** de escrever (senão o Sheets reinterpreta a própria string ISO); e `parseDataHora()` no app entende `dd/mm/aaaa hh:mm:ss` além de ISO.

21. **Uma descrição longa arrastava a página inteira para o lado no celular.** "IOF INTERNACIONAL - ANTHROPIC* CLAUDE SUBSAN FRANCISCOUSA" esticava o cartão para além da tela; como a barra de navegação é `fixed`, ela saltava junto e o sintoma parecia zoom do navegador. A lista era `<div className="grid gap-2">` — **sem coluna declarada, o track é `auto`, cujo MÍNIMO é o min-content do item**. Não cabendo, o track cresce em vez de o texto encolher, e `truncate`/`overflow:hidden` não salvam: o piso é calculado antes. Vale igual para `1fr` solto, que é `minmax(auto,1fr)`.

    **Irmão do mesmo problema, no desktop: largura cravada em px dentro de `<td>`.**
    Um `<input>` de 140px não tem como ceder espaço — ou a tabela cabe, ou vaza pela
    direita e leva a última coluna (a dos botões de ação) para fora da tela. Os
    controles usam `width:"100%"` com `minWidth` no `<td>` como piso, e o container
    passou de 960 para **1160px**: 960 foi escolhido para *leitura*, mas a Fatura é
    uma tabela de 8 colunas com três controles de formulário dentro. A seção 18c do
    `qa-app.cjs` recusa px nesses controles.

    **Regra:** todo grid que empilha conteúdo de largura imprevisível usa `grid-cols-N` (que o Tailwind gera como `repeat(N,minmax(0,1fr))`) ou `minmax(0,1fr)` escrito à mão. A seção 18 do `qa-app.cjs` é uma análise estática do fonte que cobre os dois casos — layout não dá para executar no QA, mas a causa dá para ler. Ela achou uma ocorrência que eu tinha deixado passar no mesmo commit em que nasceu.

22. **Duas parcelas da mesma compra no mesmo mês** — o Itaú passou a datar a parcela futura de compra nova no fim do mês anterior à fatura, e a AGENDADA lia isso como vencimento: SHEIN 6x de 12/11/2026 teve a 02/06 (31/12) e a 03/06 (31/01) as duas em janeiro. Resolvido exigindo que a data seja a do vencimento para valer como AGENDADA (ver a regra acima).
23. **Compra parcelada partida em duas na projeção** — sem `valor_total` do Pluggy, a chave usava valor × parcelas arredondado, e a primeira parcela carrega os centavos (213,63 contra 213,58 → R$ 1.282 contra R$ 1.281). Viravam duas compras, e a projeção de uma repetia por cima as parcelas da outra. `chaveCompra` usa a **data da compra** quando existe, e `mesmaCompra` separa compras da mesma loja no mesmo dia pelo valor da parcela, com folga de um centavo por parcela.
24. **Fonte de tamanho sumindo e botão ignorando `text-*`** — o `cn()` (twMerge) tratava `text-micro`, `text-body` etc. como **cor** e descartava o tamanho quando havia também uma cor de texto na mesma lista; e o reset `button{font-size:inherit}` sem camada vencia os utilitários do Tailwind. Resolvido com `extendTailwindMerge` (os oito degraus registrados como `font-size`) em `src/lib/utils.js` e o reset movido para `@layer base` no `index.css`.
25. **Tela de permissões do Google a cada login** — o botão Entrar pedia o token com `prompt:"consent"`, que obriga o Google a refazer a autorização (com o aviso de app não verificado) toda vez. Com `prompt:""` ele só pergunta na primeira; depois o popup reconhece a conta e fecha. O aviso de "não verificado" vem do projeto estar em modo de teste com o escopo `spreadsheets` (sensível), e só aparece quando há autorização a dar
26. **Sync parado com `You do not have permission to call UrlFetchApp.fetch`** (26/12/2026). O script está ligado ao projeto GCP `gestao-financeira-498016` (é o que permite o `clasp run`), e o projeto estava em **modo de teste**: lá a autorização de um usuário de teste [vence 7 dias depois do consentimento](https://support.google.com/cloud/answer/15549945). O gatilho continua rodando e gravando na planilha, mas nada sai para fora: Pluggy, cripto, mercado e **o próprio aviso de falha no Telegram**, que também é `UrlFetchApp`. Por isso o erro é silencioso e só aparece ao abrir o app. É a mesma causa do `invalid_grant` semanal do clasp. **Raiz:** publicar o app OAuth (console › Google Auth Platform › Público-alvo › Publicar app; uso pessoal não precisa de verificação, só mostra o aviso de app não verificado) e **reautorizar depois** de publicar, porque a autorização dada em teste continua vencendo. O app traduz o erro (`explicarErroSync`, seção 40 do `qa-app.cjs`).

> **Padrão recorrente, não coincidência.** Esta é a terceira aparição da mesma família — `mes_ref` virando `Date`, dia de fechamento virando `1900-01-02`, agora a data do sync. A causa é sempre a mesma: **valor gravado com tipo, lido de volta como texto localizado**. A API do Sheets devolve VALOR FORMATADO, então tudo que o Apps Script grava tipado volta ao app na localização da planilha. Regra prática: **o que o app vai ler, o Apps Script grava como texto** (ISO para data/hora, número puro com `setNumberFormat('0')` para dia do mês) — e nunca confiar em `new Date(string)` para valor vindo da planilha.

## Estilo visual (design system informal)

Tema **dark**. Paleta no objeto `C` no topo do `App.jsx`:

| Cor | Token 600 | Uso |
|---|---|---|
| Teal | `#2DD4A7` | Cor primária, Caulin, renda, ações principais |
| Purple | `#A78BFA` | Luanna |
| Red | `#F87171` | Despesas, ações destrutivas |
| Green | `#4ADE80` | Saldo positivo, sucesso, quitação |
| Blue | `#60A5FA` | Cards de fatura/cartão, parcelas |
| Amber | `#FBBF24` | Itens novos/pendentes de revisão, avisos |

Superfícies: `bg #0F1115`, `surface #171A20`, `surfaceAlt #1E222A`, bordas `#2A2F3A`.

**`color-scheme: dark` no `index.css` é crítico** — sem essa linha, `<select>`, checkboxes e scrollbars nativos renderizam brancos sobre o tema escuro.

Estilo geral: cards com sombra sutil, bordas arredondadas (8-14px), tipografia do sistema (`system-ui`), `font-variant-numeric: tabular-nums` em valores monetários.

**Ícones:** emoji continua valendo como **conteúdo** (rótulo de botão, empty state, resumo do WhatsApp), mas a **navegação e o chrome usam `lucide-react`**. Emoji em nav renderiza diferente em cada sistema operacional e é colorido demais para um item inativo — era o que mais deixava o app com cara amadora no celular.

### A paleta vive em dois lugares e precisa concordar

O objeto `C` no topo do `App.jsx` (inline styles) e as variáveis `--gf-*` em `index.css` (Tailwind) são **o mesmo valor escrito duas vezes**. Mudou um, muda o outro — senão tela migrada e tela não migrada divergem no meio do app.

Os tokens semânticos do shadcn (`--primary`, `--card`, `--border`…) apontam para os `--gf-*`, então os componentes vendorizados já nascem na paleta certa. Dois detalhes não óbvios:

- **`--primary-foreground` é escuro**, não claro: aqui o primary é o teal vivo.
- **Os utilitários da paleta levam prefixo `gf-`** (`bg-gf-teal-50`, `text-gf-text-dim`). Não é enfeite: nesta paleta o sufixo `*50` é um fundo **escuro** e o `*600` é a cor viva, o inverso da escala do Tailwind. Sem o prefixo, `bg-amber-50` pareceria creme e pintaria marrom.

### A escala tipográfica é a única fonte de tamanho

Oito degraus em `src/index.css`, e **nada de px cravado no `App.jsx`**:

| token | celular | desktop | para quê |
|---|---|---|---|
| `micro` | 11 | 10 | rótulo caixa-alta, legenda, contador |
| `meta` | 12 | 11 | metadado: `data · cartão · parcela` |
| `small` | 13 | 12 | texto secundário, aviso, chip |
| `body` | 14 | 13 | corpo: linha de lista, campo, célula |
| `strong` | 15 | 14 | nome, título de card |
| `lead` | 16 | 15 | título de modal/seção |
| `title` | 22 | 24 | valor de MetricCard |
| `hero` | 30 | 38 | o número que a tela existe para dizer |

Use `text-body` (Tailwind) ou `fontSize:"var(--fs-body)"` (inline) — os dois
leem a **mesma variável**, e é ela que muda no `@media`. É o que faz o mesmo
componente encolher no desktop e crescer no celular **sem nenhum `isMobile`**.

Dois detalhes que parecem erro e não são:

- **A parte de baixo é uma rampa de 1px, não uma escala modular.** Numa tela
  densa de dados é preciso separar rótulo de metadado de corpo em degraus finos;
  uma razão de 1,25 daria 10 → 12,5 → 15,6, saltos grandes demais para caber
  numa linha de tabela. O salto grande fica só no topo, onde significa "isto é
  um título".
- **No celular os degraus de baixo são MAIORES que no desktop.** A tela é lida a
  30cm, em movimento e com reflexo. Nos degraus de cima é o contrário: no
  desktop sobra largura para um número grande respirar.

Ficam fora da escala os tamanhos de **glifo** — o ✕ de fechar (20), o ícone do
login (26) e o emoji do empty state (34). São desenho, não tipografia.

A seção 19 do `qa-app.cjs` recusa `text-[Npx]`, `fontSize:` numérico fora dos
glifos, e os nomes padrão do Tailwind (`text-sm`, `text-lg`…) dentro do
`App.jsx` — eles conviveriam com a escala e ninguém saberia qual venceu ao bater
o olho. Dentro de `src/components/ui` valem, que é código vendorizado.

### Duas colunas terminam na mesma altura

Mês, Pagar e Plano são duas colunas no desktop (o Futuro virou seções em largura cheia). Coluna que acaba 17px antes da outra parece
**erro**, não respiro, e foi o que o Caulin notou na validação. O padrão:

- `DUAS_COLUNAS` no grid, **sem `items-start`**: as colunas esticam até a mais alta;
- cada coluna é `COLUNA` (pilha flex), e o cartão que pode crescer leva `ESTICA` (`md:flex-1`);
- no Pagar quem cresce é o painel da pessoa, com o rodapé ("Na mão" / "Parte dela") empurrado para
  baixo por um espaçador `flex-1`;
- quando uma coluna tem o dobro da outra, esticar não resolve (vira cartão vazio): **redistribuir**.
  Foi assim no Plano (Mês a mês foi para baixo da divisão).

Conferir **medindo**, não no olho: no modo local, `getBoundingClientRect()` de cada cartão
`rounded-[14px]` dá o `bottom` de cada coluna.

> **Gráfico SVG em coluna de largura variável:** `viewBox` fixo com `w-full` escala o desenho
> inteiro, letras junto, e a escala tipográfica deixa de valer. `MiniSerie` mede a largura real com
> `ResizeObserver` e desenha em 1 unidade = 1px.

### Abaixo de 768px, tabela não existe

As sete tabelas do app têm de 420 a 680px de largura mínima — num aparelho de 390px todas rolavam na horizontal, com os controles de edição nascendo fora da tela. Cada uma tem agora duas formas: `isMobile ? cartões : <table>`. São dois tipos de cartão, e a escolha entre eles é sobre o que a tela faz:

- **Lançamentos** vira uma lista de linhas compactas (descrição, `data · categoria · dono`, valor). Editar é tocar na linha: abre o `EditorLancamento` num `PainelResponsivo` (gaveta no celular, modal no desktop), com os campos daquela origem. Os filtros ficam atrás de um botão "Filtros · n".
- **`CardForm`** + `CampoCard` — tudo à vista (dicionário, linhas da aba METAS). São telas de **digitação**: quem abre já vem para editar, e esconder campo custaria um toque por lançamento.
- As telas Mês e Plano não têm tabela: são cartões que empilham numa coluna.
- **Futuro** tem uma grade de meses no desktop (`GradeTempo`, a mesma coluna na barra, na tabela, nas parcelas e nas
  assinaturas: `colunasTempo`) e, no celular, uma linha por mês com a barra deitada (`ListaTempo`).

Use `inpM`/`selM` dentro dos cartões: nas tabelas os campos têm largura fixa em px porque disputam a coluna; no cartão cada um tem a linha inteira, e o padding de 6px vira alvo pequeno demais.

> **Sumiu a tabela, sumiria a ordenação.** Sem cabeçalho não há o que clicar, e ordenar foi pedido explicitamente. `BarraOrdenacao` cobre isso no mobile: fala o mesmo `sort` = `{col,dir}` do `Thead`, mas usa o `definir` do `useSort` — lá coluna e direção são dois controles, e ciclar asc→desc→nenhum num `<select>` confundiria. **Toda tabela nova precisa das duas coisas**, senão a ordenação só existe no desktop.

**O breakpoint mobile é 768px em três lugares e os três têm que concordar:** `md:` do Tailwind (`min-width:768px`), `isMobile` no `App.jsx` (`max-width:767.98px`) e o `@media` do `index.css`. Se divergirem, abre uma faixa de largura em que o CSS já está em modo mobile e o JS ainda acha que é desktop.

## O que NÃO fazer sem perguntar antes

- Não trocar Google Sheets por outro backend sem discutir — escolha deliberada após avaliar alternativas (Supabase, Notion, storage local)
- **Não quebrar a regra de um-escritor-por-aba** — é a única coisa que impede perda de dados entre o app e o sincronizador
- Não adicionar autenticação multi-usuário genérica — o app é hardcoded para duas pessoas específicas por design
- Não reintroduzir checkboxes de pagamento fora da aba Checklist
- Não mudar a estrutura de colunas das abas do Sheets sem migrar os dados existentes
- Não remover o dicionário de aprendizado automático — é o motivo do app funcionar melhor que a versão anterior em GPT
- Não colocar `clientId`/`clientSecret` do Pluggy no repositório ou no bundle
- Não reintroduzir o import de CSV — foi removido de propósito quando o Open Finance passou a funcionar

## Épicos

**Em andamento: E3, Investimentos** ([`docs/EPICO-investimentos.md`](docs/EPICO-investimentos.md)), aberto em 22/12/2026. O
objetivo é transformar a tela Investimentos no hub do patrimônio: renda fixa pelo Open Finance, cripto
pela leitura pública das carteiras, política de alocação na `METAS`, sugestão do aporte, zonas de mercado,
custo médio e lucro, e avisos no Telegram. As chaves das APIs ficam nas Script Properties
([`docs/SETUP-CRIPTO.md`](docs/SETUP-CRIPTO.md)), e os endereços das carteiras ficam na planilha, nunca no repositório.

Antes do E3, **E1: Metas e Reserva** ([`docs/EPICO-metas-reserva.md`](docs/EPICO-metas-reserva.md))
e **E2: Análise 360 de UX** ([`docs/EPICO-ux-360.md`](docs/EPICO-ux-360.md)) foram fechados em 19/12/2026,
validados no app publicado, com os ajustes da validação já no ar. O Caulin está ajustando cadastros e
tetos pelo uso e vai pontuando o que aparecer: isso vira lote pequeno de ajustes, não épico novo.

## Ideias para evoluir (backlog)

- Otimizar sync para update incremental em vez de clear+append total (importante se o histórico crescer muito)
- Gráfico de comparativo mês a mês
- Ambiente de staging — hoje se edita a planilha de produção direto
- Total de gastos com tag "Férias/" separado
- Adicionar a Luanna como segunda usuária de teste no Google Cloud
- Conectar cartões de outros bancos no Meu Pluggy (hoje só Itaú)
- Plano: comparar o investimento lançado à mão com o que de fato entrou nos cofrinhos (`OF_INVEST_MOV`), e sugerir o lançamento quando faltar
- Meta por caixa no Cadastros › Plano: hoje o editor oferece só a chave `RESERVA`, mas `metaDaCaixa` já aceita qualquer nome de caixa
- Cripto (fora do E1): o histórico de preço médio
- Futuro: a mesma assinatura com dois textos no cartão vira duas. Uma chave mais tolerante (sem plural, sem cidade colada) juntaria
- Plano no celular: com o rearranjo das colunas, as categorias vêm depois do mês a mês; antes vinham antes

## Como rodar localmente

```bash
npm install
npm run dev          # http://localhost:5173/gestao-financeira/
npm run qa           # testes do sincronizador + das funções puras do app
npm run lint
npm run build
npm run telas -- <rodada> <mes>   # prints de todas as telas (precisa do dev rodando)
```

### Modo local: ver o app com dados reais sem tocar na planilha

`http://localhost:5173/gestao-financeira/?local&tela=pagar&mes=2026-12` abre o app **sem login**, lendo
`docs/privado/snapshot.json`. `tela` é `mes`, `pagar`, `lanc`, `plano`, `futuro` ou `cad`, e `mes` é o mês a abrir.
Uma faixa âmbar no topo avisa que o app está nesse modo.

- **Nada é gravado.** `sheetsAppend`, `sheetsClear` e `sheetsUpdate` saem na primeira linha quando
  `MODO_LOCAL` está ligado, e o console mostra `[modo local] não gravado`. Dá para editar à vontade:
  some no F5.
- **Não existe em produção.** `MODO_LOCAL` depende de `import.meta.env.DEV`, e o Vite elimina o ramo no
  build. A seção 23 do `qa-app.cjs` confere as travas no fonte e recusa uma chamada nova à API do Sheets
  fora das quatro portas (`sheetsGet`/`Append`/`Clear`/`Update`). **Toda chamada nova à API passa por
  elas**, senão escapa da trava.
- **Snapshot:** de dentro de `apps-script/`, rode `clasp run exportarAbasDoApp > ../docs/privado/snapshot.json`.
  Tem valores reais, por isso fica em `docs/privado/`. É uma fotografia: refaça quando quiser dados novos.
- **`npm run telas`** fotografa as 6 abas em desktop e celular (24 PNGs) para
  `docs/privado/telas/<rodada>/`. Usa o Edge headless pelo **protocolo do DevTools**, não pelo
  `--screenshot`. No Windows, a janela headless não fica abaixo de ~500px, e o print do celular saía em
  500 cortado em 390. A emulação de viewport é o que faz o `matchMedia` do app ver 390.

Depois de qualquer alteração, o fluxo de publicação é sempre:
```bash
git add .
git commit -m "mensagem"
npm run deploy
git push
```
(o `deploy` publica no GitHub Pages via branch `gh-pages`; o `push` mantém o código-fonte sincronizado na branch `main`)

**Alterou o `apps-script/`?** O `deploy` não publica isso. Quem envia é o **clasp**, de dentro de `apps-script/`: `clasp push --force`, e `clasp run <função>` para executar e ler o retorno sem abrir o editor. O `.clasp.json` (com o scriptId) é gitignored, e o `.claspignore` faz o push levar só `.gs` e `appsscript.json`.

Três armadilhas do clasp, todas vistas na prática:
- **`npx @google/clasp` pode travar sem mostrar nada**, até num `show-authorized-user`. Chamando o clasp instalado direto pelo `node` (`node <cache do npx>/@google/clasp/build/src/index.js <comando>`), responde em 2 s.
- **O login vence** (`invalid_grant`) pelo limite de 7 dias de projeto GCP em modo de teste: a mesma causa do problema 26, e some quando o app OAuth é publicado. Para refazer: `clasp login --creds <arquivo> --use-project-scopes --include-clasp-scopes`.
- **O `clasp login` só mostra o link de autorização num terminal interativo.** Num shell sem TTY ele espera calado. Rode numa janela visível do PowerShell.

Antes de um push depois de muito tempo, faça `clasp pull` numa pasta temporária e compare com o repositório: alguém pode ter editado direto no editor.
