# Épico E1: Metas e Reserva

**Aberto em 18/12/2026, fechado em 19/12/2026.** É o registro do épico: histórias, status e decisões.
Validado pelo Caulin no app publicado. Os ajustes que saíram da validação estão no E2
([`EPICO-ux-360.md`](EPICO-ux-360.md), "Ajustes da validação"); os seguintes ele vai pontuando conforme usa.

> **Sem valores reais aqui.** O repositório é público. Tetos, metas, saldos e salários moram
> na planilha (aba `METAS`) ou em `docs/privado/`, que o git ignora.

## Objetivo

A compra do apartamento muda o orçamento de 2027: a moradia sobe, a regra de divisão do mês muda
e a reserva de emergência precisa ser reconstruída. O app passa a responder duas perguntas que
hoje não responde:

1. **"Estou dentro do plano este mês?"** A divisão necessidades / desejos / investimento, os tetos
   por categoria e a fase do aporte.
2. **"Quanto falta para a reserva voltar?"** Os cofrinhos entram sozinhos pelo Open Finance,
   agrupados por caixa, com progresso contra a meta.

Fora do escopo: cripto. E as finanças pessoais da Luanna, conforme a decisão de 04/12.

## Ritual de cada história

1. **Implementar** seguindo o `CLAUDE.md`: um escritor por aba, Apps Script grava o que o app lê
   como texto, escala tipográfica, `grid-cols-N`, cartões abaixo de 768px e nenhum valor real no
   código.
2. **Testar:** `npm run qa` com uma seção nova para a história, `npm run lint` e `npm run build`.
   Se a história mexer no Apps Script, também `clasp push` e `clasp run`, lendo o retorno.
3. **Registrar:** decisões no log abaixo, armadilhas e regras técnicas no `CLAUDE.md`.
4. **Entregar** no `npm run dev` (`http://localhost:5173/gestao-financeira/`), com um roteiro curto
   do que testar.
5. **Com o OK do Caulin:** commit, `npm run deploy`, `git push`, status ✅ aqui, e só então a
   próxima história.

## Histórias

| # | História | Status |
|---|---|---|
| H1 | Categoria em cada gasto | ✅ 18/12 |
| H2 | Aba `METAS`: regra, tetos, fases do aporte, meta da reserva | ✅ 18/12 |
| H2.1 | Editor de metas por fase (lado a lado) | ❌ descartada, vai para o E2 |
| H3 | Cálculo do mês contra o plano | ✅ 18/12 |
| H4 | Tela Metas | ✅ 19/12, construída como a tela Plano do E2 (fatia F5) |
| H5 | Cofrinhos entrando pelo sync | ✅ 19/12: os saldos por caixa batem com o app do banco |
| H6 | Caixas e progresso da reserva | ✅ 19/12; a reserva ganhou tela própria (Investimentos) na validação |
| — | Encerramento: `CLAUDE.md`, backlog, memória | ✅ 18/12 (o épico fecha com a validação do Caulin) |

### H1: Categoria em cada gasto
- Uma tabela de regras no código liga o padrão do estabelecimento a uma categoria, e cada categoria
  pertence a um grupo fixo: `NEC`, `DES` ou `INV`. Uma das categorias é **Moradia**.
- O `DICIONARIO` ganha a coluna E `Categoria`, que corrige a regra quando ela errar. Linhas antigas
  sem a coluna continuam válidas.
- `categoriaDe(texto, dict)` é uma função pura, e o dicionário vence a regra.
- O dicionário na Config ganha uma coluna Categoria editável e o contador de gastos sem categoria.
- **Aceite:** ≥ 90% da parte do Caulin em nov e dez categorizada, com testes de regra, de
  precedência do dicionário e de linha legada.

### H2: Aba `METAS`
- Colunas `tipo | chave | valor | mes_inicio | mes_fim | obs`. O escritor é o app, e a aba é criada
  pelo `garantirAbas()`.
- Os tipos são `REGRA` (percentual por grupo), `TETO` (por categoria), `APORTE` (valor por período) e
  `META` (a reserva).
- `metasVigentes(metas, mesRef)` resolve a vigência: sem `mes_fim`, a linha vale até a próxima da
  mesma chave.
- Um editor simples na Config. A carga inicial é feita pelo app, ou pela API com o app fechado.
- **Aceite:** testes de vigência e da troca de fase no mês da mudança.

### H2.1: Editor de metas por fase (descartada)
Tentativa de simplificar o editor da H2 com uma grade item × fase e um campo "mês da mudança".
Recusada no teste: **amarrada ao momento** (aluguel → apartamento). Daqui a um ou dois anos o
"mês da mudança" não significaria nada e o editor precisaria ser refeito.

**Requisito que fica para o E2:** um **cadastro padrão**, genérico, que se mantém ao longo dos anos
só alterando registros. Nada no código ou na tela pode pressupor a fase de vida atual. Enquanto isso,
o editor da H2 (linhas com tipo, chave, valor e vigência) continua valendo.

### H3: Cálculo do mês contra o plano
- `calcMetas({contas, invest, cartao, dict, metas, mesRef, pessoa})` é uma função pura.
  - A renda é a parte da pessoa nas linhas `RENDA`. O que outra pessoa devolve está no nome dela e
    não entra.
  - Os valores são a parte da pessoa, por `valorDe()`.
  - O cartão é a mesma base do checklist: pagamento fora, estorno abate, ignorada fora, sem dono
    contado à parte.
  - Devolve renda, total, sobra, as categorias com teto e uso, os grupos com % da renda contra a
    regra, os estouros, o aporte (planejado × realizado), a meta da reserva e o que ficou sem categoria.
- O envelope do débito (C6) é **dado**: entra como conta fixa lançada por ele, e a regra já o põe
  em desejo.
- **Aceite:** um mês com fixture conferido à mão, a soma das categorias fechando o total, o pagamento
  de fatura fora da conta e a troca de plano só por vigência.

### H4: Tela Metas
- Uma pergunta por vez, conforme o `PLANO-TELA-METAS.md`: no topo a divisão do mês (com a fase do
  aporte), depois as categorias em largura cheia e por último o gráfico mês a mês.
- Desktop e mobile. Onde a tela entra na barra inferior do celular é decidido na própria história.
- **Aceite:** as seções 18 e 19 do QA passam, e o Caulin testa no celular e no desktop.

### H5: Cofrinhos entrando pelo sync
- O Apps Script grava `OF_INVESTIMENTOS` (a foto de cada CDB) e `OF_INVEST_HIST` (a última foto de
  cada mês). O escritor das duas é o Apps Script.
- Uma falha nos investimentos não pode derrubar o sync da fatura.
- **Aceite:** testes de mapeamento, e os ativos batendo com o app do banco.

**Como ficou (18/12, com autonomia do Caulin):**
- `Investimentos.gs` grava **três** abas, não duas: `OF_INVESTIMENTOS` (a foto de agora),
  `OF_INVEST_HIST` (a última foto de cada mês do calendário) e `OF_INVEST_MOV` (aplicações e resgates,
  com IR e IOF). A terceira entrou porque "o aporte do mês saiu?" só se responde de verdade pelo banco.
  O lançamento manual em Investimentos diz o que se planejou, e o movimento diz o que aconteceu.
- Os movimentos de um CDB resgatado são lidos uma vez só. Sem isso, cada sync faria uma chamada por
  CDB morto, numa lista que só cresce.
- `sincronizar()` grava a fatura primeiro e chama os investimentos num `try` próprio. O QA confere a
  ordem e o `try` no próprio fonte.
- `sincronizarInvestimentosAgora()` roda só a parte de investimentos, para testar pelo `clasp run`.
- O QA do Apps Script (seção 12) cobre o mapeamento, a regra de reler os movimentos, a fusão por
  `mov_id`, o histórico (a última foto vence, o resgate no meio do mês sai, o piso) e o número lido de
  volta em pt-BR.
- **No ar desde 18/12 (`clasp push` com o OK do Caulin):** o primeiro `sincronizarInvestimentosAgora()`
  gravou 21 CDBs (4 ativos), a foto de dezembro e 21 movimentos, com os formatos que o app lê (data
  ISO, valor pt-BR, mês `ANO-MÊS`). Falta o Caulin conferir os ativos com o app do banco.
  O texto do resumo no `OF_STATUS` foi corrigido depois ("movimentos gravados") e já foi enviado.

### H6: Caixas e progresso da reserva
- Cada CDB é ligado a uma caixa por `OF_AJUSTES`, com `tipo = INV` e o nome da caixa em `apelido`.
  É o mesmo mecanismo do apelido de cartão.
- CDB sem caixa aparece em âmbar, e CDB resgatado fica escondido.
- Mostra o progresso da reserva contra a meta, a evolução mês a mês e se o aporte do mês saiu.
- **Aceite:** testes de agrupamento, e o total da Reserva batendo com o app do banco.

**Como ficou (18/12):**
- **Cadastros › Caixas** lista as aplicações ativas: saldo, taxa, data e valor aplicado, e vencimento.
  A caixa é um campo livre, com sugestão das que já existem. As aplicações aparecem da mais recente
  para a mais antiga, em ordem estável. Sem caixa, ganha um ícone âmbar. As resgatadas ficam
  escondidas, com um contador.
- **Reserva no Futuro** mostra:
  - a caixa principal contra a meta, com barra e quanto falta;
  - o que entrou no mês do app, com o período escrito;
  - as outras caixas;
  - o valor sem caixa, em âmbar, com "Organizar";
  - o saldo de fim de mês em barras, com a meta tracejada.
- **Reserva na Mês:** a versão compacta, só com a caixa principal e o aporte.
- **Pendência nova na Mês:** "n aplicações sem caixa" leva a Cadastros › Caixas. Erro do sync de
  investimentos também vira pendência.
- O QA do app (seção 29) cobre:
  - a leitura das abas;
  - a caixa pelo ajuste INV, e "Reserva" e " reserva " como a mesma caixa;
  - a meta pelo nome;
  - os totais;
  - o resgatado contado e não somado;
  - a evolução por caixa;
  - o período ancorado no vencimento (fevereiro e dia 31 inclusos);
  - os movimentos no período.
- Visto no modo local com uma versão provisória das três abas no snapshot: os saldos reais do
  diagnóstico, com ids inventados. Os totais das caixas bateram com os que o Caulin informou, a menos
  do rendimento entre as datas (os valores estão em `docs/privado/`). Nenhuma requisição ao Google, e
  a gravação do `OF_AJUSTES` foi barrada pelo modo local.

## Registro de decisões

| Data | Decisão | Por quê |
|---|---|---|
| 18/12/2026 | O escopo é Metas + Reserva; a cripto fica para depois | A reserva é o que mais importa em 2027 e já chega pelo Open Finance. A cripto ainda tem o histórico de preço médio pendente |
| 18/12/2026 | Documentos com valores reais vão em `docs/privado/`, ignorada pelo git | O repositório é público e a publicação usa `git add .` |
| 18/12/2026 | Tetos, regra e metas moram na aba `METAS`, não no código | O repositório é público, e o plano muda com a mudança de casa sem precisar de deploy |
| 18/12/2026 | CDB → caixa via `OF_AJUSTES` (`tipo = INV`) | O Itaú cria um CDB por aplicação, sem o nome do cofrinho. Reaproveitar o mecanismo do apelido de cartão evita coluna nova |
| 18/12/2026 | Cada história é testada local e publicada só depois do OK | Pedido do Caulin: avançar uma história por vez |
| 18/12/2026 | H1: 16 categorias, separando Moradia (aluguel, parcela, condomínio, vaga) de Contas da casa (luz, água, gás, internet) | Moradia é a linha que muda com o apartamento e merece teto próprio. As contas da casa variam com o uso |
| 18/12/2026 | H1: a obs do usuário é o 3º critério, só quando a descrição não casa | Ela resolve o que tem nome opaco (`JIM.COM* TEAM NB` → "Consultoria academia"), sem deixar texto livre mudar o que a descrição já resolveu |
| 18/12/2026 | H1: categorizar uma pendência na Config cria uma entrada de dicionário **só de categoria** | Ensinar a categoria não pode mexer em quem paga. Essas entradas ficam de fora da decisão de dono (`dictDeDono`) |
| 18/12/2026 | H1: a cobertura é medida pelo valor, na parte do Caulin e com a base de cartão do checklist | É o valor que pesa na divisão do mês. A base igual à do checklist evita que as duas telas discordem |
| 18/12/2026 | H2: na REGRA, NEC e DES são teto e INV é piso; a soma pode ficar abaixo de 100 | O plano depois da mudança tem ~10% de folga de propósito. Exigir 100 obrigaria a esconder a folga dentro de um balde |
| 18/12/2026 | H2: vigência por "início mais recente vence"; o `mes_fim` é opcional | Mudar de fase vira uma linha nova, sem editar a anterior. O histórico de fases fica na própria aba |
| 18/12/2026 | H2: o mês da mudança entrou como **2027-04**, provisório | As chaves estão previstas para fev–mar. Quando a data sair, basta trocar o "De" das linhas de abril |
| 18/12/2026 | H2.1 descartada; o editor de metas será redesenhado no E2 | Pedido do Caulin: configuração genérica, que dure anos mudando só o cadastro, e não uma tela adaptada à fase atual |
| 18/12/2026 | Princípio para o resto do épico: nada amarrado ao momento | Fases, regra, tetos e aportes são dados da planilha. Código e tela só sabem ler vigência |
| 18/12/2026 | H3: a renda é a parte da pessoa nas linhas RENDA, pelo mesmo `valorDe()` | A devolução da Luanna está lançada como RENDA no nome dela, então cai fora sozinha. Nenhum nome ou descrição precisa estar no código |
| 18/12/2026 | H3: `calcMetas` recebe a pessoa e não conhece fase nenhuma | Regra, tetos e aporte vêm de `metasVigentes()`. Trocar de plano é uma linha nova na aba, não código novo. O teste prova isso com um segundo plano em abril |
| 18/12/2026 | H3: necessidade e desejo são teto, investimento é piso (`SENTIDO_GRUPO`) | É o sentido do grupo, não uma escolha do momento. Vale para qualquer regra cadastrada |
| 18/12/2026 | H3: a cobertura de categorias (H1) passa a sair das linhas do `calcMetas` | Uma conta só. Duas montagens da mesma base poderiam discordar, como quase aconteceu com o investimento lançado em Contas |
| 18/12/2026 | H3: categoria com teto aparece mesmo sem gasto | "R$ 0 de 700" também é informação, e some a dúvida de "o teto está cadastrado?" |
| 18/12/2026 | H3: o envelope do C6 é dado, não código | O Caulin lança como conta fixa com o valor dele. A regra já põe "Envelope"/"C6" em Dia a dia (desejo) |
| 18/12/2026 | O E2 (análise 360 de UX) entra depois da H3 e antes da H4 | A H3 é só cálculo e não muda com a análise. A tela Metas e o editor de metas são exatamente o que o E2 vai redesenhar: construir antes seria refazer |
| 18/12/2026 | H5: uma terceira aba, `OF_INVEST_MOV`, com aplicações e resgates | "O aporte saiu?" precisa do que aconteceu no banco, e não só do que foi lançado. O Pluggy expõe os movimentos por CDB, com IR e IOF |
| 18/12/2026 | H5: o histórico usa o mês do **calendário** | A pergunta é "quanto a reserva tinha no fim de dezembro". O mês da fatura não tem relação com o saldo de um CDB |
| 18/12/2026 | H5: os movimentos de CDB resgatado são lidos uma vez só | Cada aplicação vira um CDB e o resgatado continua listado. Reler todos a cada sync cresceria sem limite |
| 18/12/2026 | H6: a meta de uma caixa é a `META` com o nome dela | Genérico: `RESERVA` ↔ "Reserva" hoje, e uma caixa "Viagem" com meta amanhã é só uma linha nova na aba. Nenhum nome de caixa no código |
| 18/12/2026 | H6: o aporte do mês é medido no período do mês do app, e o **líquido** decide | O período usa a mesma âncora do app (vencimento), então os salários do dia 15 e do dia 30 caem no mês certo. Líquido porque em dez/26 um valor aplicado saiu de novo dois dias depois, e marcar "aporte feito" seria mentira |
| 18/12/2026 | H6: a lista de Caixas não reordena enquanto se digita | Ordenar por "tem caixa" fazia a linha pular de lugar na primeira letra |
| 18/12/2026 | H2: a carga inicial foi feita pela API, com a aba recém-criada e vazia | O app só reescreve `METAS` quando a própria aba é editada nele. Com a aba vazia, não havia nada a atropelar |

## Próximo épico (E2, entre a H3 e a H4)
Uma análise 360 do app com UI/UX, usabilidade e storytelling, para deixar o conjunto coerente.
Ele vem antes da H4 porque a tela Metas e o editor de metas são justamente o que ele vai redesenhar.
Já entra nele o redesenho do editor de metas como cadastro padrão (ver H2.1).
