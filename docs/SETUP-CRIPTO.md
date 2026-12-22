# Setup externo: cripto e avisos (épico E3)

As chaves abaixo são as configurações que **só você pode fazer**. São todas gratuitas. Marque cada item quando
terminar e me avise quando acabar: eu rodo a sondagem de novo e confiro.

> **Nunca cole uma chave no chat nem num arquivo do repositório.** Elas vão direto para as **Propriedades
> do script** do Apps Script, que é onde o código as lê. O repositório é público.

**Onde ficam as Propriedades do script:** abra a planilha, vá em **Extensões → Apps Script**, clique na
**⚙ Configurações do projeto** (barra da esquerda), role até **Propriedades do script** e use **Adicionar
propriedade do script**. O nome tem que ser exatamente o da tabela abaixo.

| Propriedade | Para quê | Obrigatória? |
|---|---|---|
| `COINGECKO_API_KEY` | O preço em R$ de cada token. **O CoinGecko público recusa chamadas vindas do Google** (HTTP 429, medido em 22/12) | **Sim** (H1) |
| `HELIUS_API_KEY` | Solana: nome e preço de qualquer token, inclusive memecoin, e o histórico de transações já interpretado (swap, stake) | Sim (H1). O RPC público funciona para o saldo, mas não interpreta transações |
| `ALCHEMY_API_KEY` | Ethereum, Base e Arbitrum: tokens ERC-20 e o histórico de transferências | Sim (H1). Sem ela, só o ETH nativo aparece |
| `TELEGRAM_BOT_TOKEN` | O bot que manda os avisos | Na H8 (pode fazer já) |
| `TELEGRAM_CHAT_ID` | Para qual conversa o bot manda | Na H8. Eu descubro esse número por você |

---

## 1. CoinGecko (chave "Demo")

1. Acesse `https://www.coingecko.com/en/api/pricing` e escolha o plano **Demo** (grátis). Crie a conta.
2. No **Developer Dashboard**, clique em **+ Add New Key**.
3. Copie a chave e crie a propriedade `COINGECKO_API_KEY`.

O plano Demo dá ~30 chamadas por minuto e 10 mil por mês. O sync diário usa algumas dezenas por dia.

- [x] `COINGECKO_API_KEY` criada

## 2. Helius (Solana)

1. Acesse `https://dashboard.helius.dev` e crie a conta no plano **Free**.
2. Em **API Keys**, copie a chave que já vem criada.
3. Crie a propriedade `HELIUS_API_KEY`.

- [x] `HELIUS_API_KEY` criada

## 3. Alchemy (Ethereum, Base, Arbitrum)

1. Acesse `https://dashboard.alchemy.com` e crie a conta no plano **Free**.
2. Crie um app (**Create new app**) com o nome que quiser e marque as redes **Ethereum**, **Base** e
   **Arbitrum** (as três na Mainnet).
3. Copie a **API Key** do app e crie a propriedade `ALCHEMY_API_KEY`.

> **Se a rede ficar de fora na criação:** abra o app no dashboard, vá na aba **Networks** e ligue **Base
> Mainnet** e **Arbitrum Mainnet**. A chave continua a mesma. Sem isso, a Alchemy responde 403
> (`BASE_MAINNET is not enabled for this app`), e foi isso que aconteceu na rodada de 22/12.

- [x] `ALCHEMY_API_KEY` criada, com as três redes habilitadas no app

## 4. Bot do Telegram (pode deixar para a H8)

1. No Telegram, abra uma conversa com **@BotFather** e mande `/newbot`.
2. Escolha um nome (por exemplo, "Gestão Financeira") e um usuário terminado em `bot`.
3. O BotFather responde com um **token** (`123456:ABC…`). Crie a propriedade `TELEGRAM_BOT_TOKEN`.
4. Abra a conversa com o **seu** bot e mande `/start`. É isso que deixa o bot falar com você.
5. Me avise. A sondagem lista o número da conversa, e aí você cria `TELEGRAM_CHAT_ID` com esse número.

- [x] `TELEGRAM_BOT_TOKEN` criada e uma mensagem enviada ao bot (o `/start` às vezes vai para outro chat: procure o bot pela busca)
- [x] `TELEGRAM_CHAT_ID` criada (depois que eu disser o número)

---

## Quando terminar

Me diga "chaves prontas". Eu rodo `testarFontesCripto()` de novo, e o resumo no fim tem que mostrar ✅ em
CoinGecko, Helius e EVM (com tokens).

O que a sondagem de 22/12 já mostrou, sem chave nenhuma:

- **Funciona:**
  - os saldos de Solana (RPC público), EVM (publicnode) e BTC (mempool.space);
  - o MVRV e o preço da Coin Metrics: BTC desde 2010 e ETH desde 2015. **SOL não tem MVRV**, então a zona
    de SOL e dos outros sai do preço;
  - a PTAX do Banco Central.
- **Não funciona:** o CoinGecko público (429).
