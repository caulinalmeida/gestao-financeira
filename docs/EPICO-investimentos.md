# Épico E3: Investimentos (o hub do patrimônio)

**Aberto em 22/12/2026.** Este documento é o registro do épico: as histórias, o status de cada uma e as
decisões tomadas.

> **Aqui não entra nenhum valor real.** O repositório é público. Saldo, endereço de carteira, alocação-alvo
> e meta ficam na planilha (abas `METAS` e `CRIPTO_CARTEIRAS`) ou em `docs/privado/`, que o git ignora. As
> chaves de API e o token do Telegram ficam nas Script Properties.

## Objetivo

Em 2027 a reserva é usada na compra do apartamento e a moradia sobe. Mesmo assim, o plano é reconstruir a
reserva e diversificar ao mesmo tempo, acompanhando de perto. Isso inclui a cripto, que fica parada durante
o bear market. A tela Investimentos passa a responder três perguntas:

1. **No dia a dia:** o que valorizou ou desvalorizou, se o patrimônio está saudável ou em risco, e se é hora
   de comprar, segurar ou realizar.
2. **No aporte:** quanto de R$ X vai para a reserva, para a renda fixa, para cada cripto, para a bolsa (se
   entrar), e quanto vai para spot e quanto para DeFi.
3. **Na venda:** quanto foi o lucro.

Tudo o que der para ler entra sozinho: a renda fixa pelo Open Finance e a cripto pela leitura pública das
carteiras. O cadastro manual fica para o que for pontual.

**O que o app não faz: prever preço.** Ele mostra zonas definidas por regra, cada uma com a estatística de
quanto rendeu, historicamente, entrar naquela zona. E aplica a política que o Caulin cadastrou. No app,
"vender" quer dizer só duas coisas: o ativo passou da banda (rebalancear) ou entrou numa zona aquecida
(realizar para stablecoin).

## Ritual de cada história

O mesmo do E1 e do E2:

1. Implementar.
2. Testar: `npm run qa` com uma seção nova, `npm run lint` e `npm run build`. Quando a história mexer no
   Apps Script, também `clasp push` e `clasp run`.
3. Registrar as decisões aqui e o conhecimento técnico no `CLAUDE.md`.
4. Entregar no `npm run dev` (ou no modo local), com um roteiro do que testar.
5. Com o OK do Caulin: commit, deploy, push e a próxima história.

**O lote de ajustes do primeiro fechamento real com o app novo (30/12 a 10/01) passa na frente de qualquer
história.**

## Histórias

| # | História | Status |
|---|---|---|
| H0 | Mockup do hub, sondagem das fontes e setup das chaves | ✅ 22/12: as 7 fontes respondem e o mockup v3 foi aprovado |
| H1 | Carteiras e saldos (Cadastros › Carteiras, `Cripto.gs`) | ✅ 22/12: publicada e validada (cadastro pelo formulário, leitura e totais por caixa) |
| H2 | O hub do patrimônio (total, classes, variação, saúde, manual) | ✅ 22/12: publicada e validada |
| H3 | A política de alocação (`ALOC`, `BANDA`, `PRIORIDADE`, `PISO` e `FORA` na aba `METAS`) | ✅ 22/12: publicada e validada |
| H4 | "Onde coloco este aporte" (`sugerirAporte`) | ✅ 22/12: publicada e validada |
| H5 | Leituras de mercado e "o que fazer hoje" (`Mercado.gs`) | ✅ 22/12 |
| H6 | Custo e histórico (reconstrução offline, custo médio) | ✅ 22/12 |
| H7 | Movimentos daqui para a frente e lucro realizado | ✅ 22/12 |
| H8 | Avisos no Telegram (compras novas com botões, falha, zona, queda) | 🔄 22/12: publicada, aguardando a validação |
| H9 | Bolsa (só quando houver conta) | — |

### O que cada uma entrega

**H0 · Mockup, sondagem e setup.**
- `testarFontesCripto()` testa cada fonte com os endereços reais e diz o que ela entrega. Só lê.
- O `docs/SETUP-CRIPTO.md` lista as chaves grátis a criar, com checkboxes.
- O mockup HTML do hub fica fora do repositório (`mockups-gestao-financeira/`) e usa valores reais.
- A H2 só começa com o mockup aprovado.

**H1 · Carteiras e saldos.**
- A aba `CRIPTO_CARTEIRAS` guarda endereço, rede, caixa, rótulo e se está ativa. Escritor: o app, em
  Cadastros › Carteiras.
- O `Cripto.gs` lê o saldo nativo e os tokens de cada endereço e o preço em R$, e grava `CR_POSICOES` (a foto
  de agora), `CR_PRECOS` (o preço diário) e `CR_HIST` (o valor por dia).
- O token de spam se ignora com o ajuste `TOKEN` no `OF_AJUSTES`.

**H2 · O hub.**
- O total do patrimônio e o total de cada classe: as caixas de renda fixa pelo `caixasDe()`, a cripto por
  caixa e o que foi lançado à mão.
- A variação em 1, 7 e 30 dias e a evolução.
- A meta de cada caixa (fecha o item do backlog).
- A saúde: a reserva contra a meta, a concentração e o que está fora da banda.
- A aba `PATRIMONIO_MANUAL`, para o pontual.

**H3 · A política.** Quatro tipos novos na aba `METAS`, com a mesma vigência dos outros:
- `ALOC`: o % alvo, com chave hierárquica (`RF`, `CRIPTO`, `BOLSA`, `CRIPTO/BTC`, `MODO/DEFI`…);
- `BANDA`: a tolerância, em pontos percentuais;
- `PRIORIDADE`: o % do aporte que vai para uma caixa enquanto ela estiver abaixo da meta;
- `PISO`: o % mínimo do aporte (depois da prioridade) que vai para uma classe quando ela está barata (zona ≤p35), mesmo acima do alvo. A chave é a classe (`CRIPTO`), e a zona que vale é a do ativo de referência (BTC).

Uma comparação de atual × alvo × banda. Nenhum percentual fica no código.

**H4 · Onde coloco este aporte.** A função pura `sugerirAporte`, que aplica três regras em ordem:
1. a prioridade da reserva;
2. o rebalanceamento pelo próprio aporte;
3. a inclinação pela zona de mercado;
4. o piso em zona de compra, por cima das três.

Ela devolve o R$ de cada destino e o porquê. Depois compara o sugerido com o que de fato entrou (os
cofrinhos pelo `OF_INVEST_MOV`, a cripto pelo `CR_MOV`).

**H5 · Mercado.**
- O `Mercado.gs` grava, por ativo, as zonas por percentil do próprio histórico:
  - BTC e ETH: MVRV e o preço contra a média de 200 semanas;
  - os outros: a distância do topo e o preço contra a média de 200 dias.
- Cada zona traz a estatística dos episódios.
- O painel "hoje" diz, por ativo, comprar, segurar ou realizar.

**H6 · Custo e histórico.**
- Um script offline junta o export da Binance, o do Delta e a blockchain num ledger, que o Caulin confere.
- `importarHistoricoCripto()` grava o ledger no `CR_MOV`.
- Na tela, o custo médio ponderado em R$ e o lucro ou prejuízo não realizado.

**H7 · Lucro realizado.** O sync classifica as transações novas: transferência interna, entrada externa,
swap ou recompensa de stake. A seção "Vendas e lucro" mostra o resultado em R$ de cada swap.

**H8 · Telegram.** Aviso quando:
- um ativo muda de zona;
- um ativo sai da banda;
- um ativo cai forte num dia;
- o sync falha;
- **(pedido na abertura da H8)** chega uma compra nova no cartão. A mensagem traz o que é, o valor, o dia, o cartão
  e a fatura, com botões de quem paga; responder a mensagem com um texto vira a observação. A decisão vale no app.

A mesma mensagem não sai duas vezes. A configuração dos alertas (quais ligar, o limite de queda num dia, o histórico do que foi enviado) fica em **Cadastros**, não na tela Investimentos.

**H9 · Bolsa.** A classe existe desde a H3. A sondagem do Pluggy só acontece quando houver conta. Até lá, a
bolsa entra à mão.

## Abas novas (um escritor por aba)

| Aba | Escritor |
|---|---|
| `CRIPTO_CARTEIRAS`, `PATRIMONIO_MANUAL` | o app (criadas pelo `garantirAbas()`) |
| `CR_POSICOES`, `CR_PRECOS`, `CR_HIST`, `CR_MOV`, `MERCADO` | o Apps Script |

## O que a sondagem mostrou (22/12/2026, sem nenhuma chave)

`testarFontesCripto()` rodou nos 9 endereços reais:

| Fonte | Resultado |
|---|---|
| Solana, RPC público | ✅ saldo e tokens (SPL e Token-2022) de todas as carteiras, chamando a partir do Google |
| EVM, publicnode | ✅ o ETH nativo em Ethereum, Base e Arbitrum. **Token ERC-20 só com a Alchemy** |
| BTC, mempool.space | ✅ saldo e número de transações |
| CoinGecko público | ❌ **429 vindo do Google** (IP compartilhado). A chave demo é obrigatória |
| Coin Metrics Community | ✅ MVRV e preço: BTC desde 2010 e ETH desde 2015. **SOL não tem MVRV**, só preço (desde 2020) |
| PTAX/BCB | ✅ |

Outras coisas que apareceram:
- duas memecoins da carteira de Risco não têm par no DexScreener (valem zero, e o app não pode quebrar com
  isso);
- um token de pool (JLP) só tem preço pelo DexScreener, que fica como fonte de reserva para token sem id no
  CoinGecko.

**O teste das zonas, com a série inteira da Coin Metrics:**
- Comprar BTC com o MVRV nos 10% mais baixos da história deu mediana de +141% em 365 dias, com o pior caso
  ainda positivo.
- A zona dos 10% mais altos **não** previu queda: a mediana seguinte foi de +214%, mas o pior caso foi de
  −84%.

Daí a decisão abaixo: do lado da venda, a zona fala de risco, e quem manda realizar é a banda.

**Com as chaves (22/12/2026, segunda rodada):**

| Fonte | Resultado |
|---|---|
| CoinGecko demo | ✅ preço em R$. O histórico alcança **365 dias** (com 400 dá 401): o histórico mais antigo da H6 sai da Binance, do Delta e da PTAX |
| Helius `searchAssets` (`tokenType: fungible`) | ✅ nome e preço em US$ de cada token Solana, com o SOL nativo, por carteira. É a fonte de preço dos tokens Solana. O `getAssetsByOwner` não serve: a primeira página vem cheia de NFT de spam |
| Helius, transações interpretadas | ✅ `TRANSFER`, `SWAP` e o mint de NFT de spam já chegam classificados (base da H7) |
| Alchemy | Ethereum ✅. Base e Arbitrum ❌ **não habilitadas no app da Alchemy** (403) |
| Memecoins sem mercado (BCT, rola) | Sem preço no CoinGecko nem na Helius: valem zero |
| Alchemy, com Base e Arbitrum ligadas (3ª rodada) | ✅ as três redes. Apareceram ~65 tokens ERC-20, **a maioria spam de airdrop**: `TEST`, `NATO`, `KIBSHI`… e um **falso USDC** com link de Telegram no nome (`UЅDС` com letras cirílicas, golpe clássico de phishing). Entre eles há posições reais (PENDLE, VIRTUAL e veVIRTUAL, SPEC, uma LP `UNI-V2`) |

**O que isso muda na H1:** token sem preço de mercado (nem CoinGecko por contrato, nem Alchemy Prices, nem DEX com liquidez) **fica fora do patrimônio por padrão** e aparece numa lista "não avaliados", que se recolhe. O ajuste `TOKEN` no `OF_AJUSTES` serve para os dois lados: esconder um spam que tenha preço ou incluir um token real sem cotação. Nome de token nunca vira texto clicável no app, porque o spam usa o nome para mandar link.

## Log de decisões

| Data | Decisão | Por quê |
|---|---|---|
| 22/12/2026 | O épico cobre tudo, cripto inclusive | Pedido do Caulin: acompanhar o patrimônio em 2027 mesmo sem aportar, para não perder oportunidade de novo |
| 22/12/2026 | A reserva recebe um % fixo do aporte enquanto estiver abaixo da meta (`PRIORIDADE`) | É reconstruir e diversificar ao mesmo tempo. Ser cadastro com vigência deixa o % mudar sem código |
| 22/12/2026 | O lucro realizado sai da blockchain | O Caulin não vende para real: troca por stablecoin dentro da carteira. Não é preciso API de corretora |
| 22/12/2026 | Os avisos vão por bot de Telegram, enviados pelo Apps Script | É o caminho mais curto até o celular, e o segredo fica nas Script Properties |
| 22/12/2026 | O Open Crypto Thesis (site de um amigo) **fica fora** do épico. As zonas são só as nossas | O Caulin não curtiu (22/12). Ele cobre poucos ativos e não tem API. Se o site evoluir, volta a ser considerado |
| 22/12/2026 | O custo é o médio ponderado em R$ | É o método da Receita. A transferência entre as carteiras dele é neutra |
| 22/12/2026 | Zona de mercado por percentil do próprio histórico | Evita número mágico e vale igual para ativos com escalas diferentes |
| 22/12/2026 | A zona aquecida **não** é sinal de venda sozinha. "Realizar" exige zona aquecida **e** ativo acima da banda | Na série do BTC, a zona dos 10% mais altos teve mediana de +214% em 365 dias (e pior caso de −84%). Ela mede risco, não queda |
| 22/12/2026 | Em zona de compra, a cripto acima da banda **não** se vende: o aporte corrige devagar | É a regra "não vender no fundo" que o Caulin já segue, escrita como política |
| 22/12/2026 | A Reserva e o Cauã ficam fora da divisão do aporte | Cada uma tem função própria (prioridade e dono). A política divide o resto da carteira |
| 22/12/2026 | Uma caixa pode juntar classes diferentes (o Cauã tem renda fixa e cripto) | O patrimônio se pinta por **classe** e se lista por **caixa**. São duas perguntas diferentes |
| 22/12/2026 | A tela conta uma história **pela estrutura**: uma faixa de KPIs (um por seção, com link) e seções numeradas na ordem Patrimônio → Risco → Mercado → Ações e aporte → Posições, cada uma usando o resultado da anterior. O **tom** é de dashboard técnico (MVRV, percentil, banda, ALOC, spot/DeFi), sem frase de impacto | v1: blocos soltos, sem ligação. v2: história em linguagem de leigo, "idiota demais". v3: a estrutura da v2 com o registro técnico (mockup v3, 22/12) |
| 22/12/2026 | A seção de alertas sai da tela Investimentos e vai para Cadastros | É configuração, não leitura do dia. A tela fica com as cinco seções que respondem como está o patrimônio |
| 22/12/2026 | H1: Alchemy Portfolio para as três redes EVM e Helius `searchAssets` para a Solana, uma chamada por carteira | Medido na sonda da H1: as duas trazem nome e preço em US$ junto com o saldo. Nenhuma conta de stake nativo de SOL nas carteiras (a busca de tokens não as veria) |
| 22/12/2026 | Posição abaixo de R$ 1 não soma; Ignorar um token vale em todas as carteiras (`TOKEN` no `OF_AJUSTES`) | O spam de airdrop vem com preço de centavos. Token de spam é spam em qualquer carteira |
| 22/12/2026 | Cadastros › Carteiras recusa e apaga o que parecer frase de recuperação ou chave privada | Elas dão acesso aos fundos; a planilha só pode ter o endereço público |
| 22/12/2026 | H3: a caixa fora da alocação é cadastro (`FORA` na `METAS`, com vigência), não nome no código | O Cauã fica fora da divisão (decisão acima), mas nenhum nome de caixa entra no código. Valor 1 tira, 0 devolve a partir de um mês |
| 22/12/2026 | H3: o modo spot/DeFi é da carteira (coluna `modo` na `CRIPTO_CARTEIRAS`), com troca token a token pelo ajuste `TOKEN`, e stake líquido é DeFi | O plano dizia "o padrão vem da caixa", mas caixa não é cadastro: é só um nome. A carteira é onde a decisão já mora (Risco é a carteira DeFi), e o token resolve a exceção |
| 22/12/2026 | H3: token embrulhado e stake líquido contam no ativo de base (JitoSOL no SOL, WBTC no BTC) | O risco de preço é o do ativo de base. Contar à parte inflaria Outras |
| 22/12/2026 | H3: zero vale como valor nos tipos da política (menos a BANDA) | "BOLSA 0" é um alvo, e "PRIORIDADE 0 a partir de junho" é como se desliga a prioridade sem apagar o passado |
| 22/12/2026 | H4: a inclinação pela zona fica para a H5, e o piso só vale com leitura de mercado | As duas dependem da zona. Sem ela o piso fica inativo e a tela diz por quê; a função já recebe as zonas |
| 22/12/2026 | H4: na conferência, aplicado e resgatado à parte | O resgate do apartamento caía no período de janeiro e aparecia como "entrou negativo" |
| 22/12/2026 | H5: a zona é o percentil do indicador principal só (MVRV no BTC e no ETH, preço / topo na SOL); o segundo indicador aparece para conferir | O mockup misturava (SOL p21 era a média dos dois). Um indicador decide, e a regra fica explicável. A SOL sai p23 |
| 22/12/2026 | H5: a inclinação é cadastro (`INCLINACAO CRIPTO` na `METAS`) e só mexe no aporte | O alvo cadastrado continua sendo a referência da banda; a zona só desloca para onde vai o dinheiro novo |
| 22/12/2026 | H5: o mercado é relido 1× por dia, no primeiro sync e às 23h | A série é diária. Reler a cada sync (webhook, botão) seria à toa |
| 22/12/2026 | H6: as transações passadas da blockchain ficam fora do ledger | Binance (R$ exato) + Delta (US$ × PTAX) já explicam o custo; saída faltando não muda o médio, e compra faltando aparece na cobertura. A leitura da blockchain entra na H7, daqui para a frente |
| 22/12/2026 | H6: JitoSOL usa o custo do SOL, pela quantidade equivalente em valor | Stake líquido é SOL convertido; sem isso a caixa Cauã ficava sem custo |
| 22/12/2026 | H7: o que chega de fora entra pelo valor de mercado do dia | O caso comum é o saque da Binance logo depois da compra; o export da Binance não é lido automaticamente (precisaria de chave de API da corretora) |
| 22/12/2026 | H7: a leitura começa em 06/12/2026, o dia seguinte ao ledger | Antes disso o custo já está no ledger da H6; ler de novo contaria duas vezes |
| 22/12/2026 | H6: a troca de 05/12/2026 entra como ajuste inferido (`cripto-ajustes.csv`) | O Transaction History da Binance parou em fev/2026; depósitos e saque daquele dia dizem quanto entrou e saiu |
| 22/12/2026 | H8: a decisão do Telegram vai para `TG_AVISOS` (do Apps Script) e o app a aplica no `OF_AJUSTES` | O `OF_AJUSTES` é do app; o webhook escrever lá quebraria a regra de um escritor por aba. A coluna `tg_em` do ajuste guarda a hora da decisão aplicada |
| 22/12/2026 | H8: o Telegram só decide o que o app não decidiu; entre dois toques vale o último | Sem hora no ajuste do app, não dá para saber quem veio depois. Classificou no app, o bot responde "mude por lá" |
| 22/12/2026 | H8: por padrão, só as compras que o dicionário não conhece | As conhecidas já se classificam sozinhas. Cadastros › Avisos troca para todas ou desliga |
| 22/12/2026 | H8: o aviso de banda fica para quando a política estiver cadastrada | Sem ALOC não há banda. A política entra no fim do épico |
| 22/12/2026 | Existe um piso em zona de compra (`PISO` na `METAS`), e o valor é cadastro | Com a cripto acima do alvo, o rebalanceamento puro nunca compra, nem na zona mais barata. O piso garante uma parte do aporte nela enquanto estiver barata. Ele escolheu o valor no mockup, que simulava 0, 20 e 40% |
