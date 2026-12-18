# Épico E1: Metas e Reserva

**Aberto em 18/12/2026.** É o registro vivo do épico: histórias, status e decisões.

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
| H2 | Aba `METAS`: regra, tetos, fases do aporte, meta da reserva | ✅ 18/12 (editor a simplificar) |
| H3 | Cálculo do mês contra o plano | ⬜ |
| H4 | Tela Metas | ⬜ |
| H5 | Cofrinhos entrando pelo sync | ⬜ |
| H6 | Caixas e progresso da reserva | ⬜ |
| — | Encerramento: `CLAUDE.md`, backlog, memória | ⬜ |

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

### H3: Cálculo do mês contra o plano
- `calcMetas(...)` é uma função pura.
  - A renda é a das linhas `RENDA` do Caulin, **sem** o que a Luanna devolve.
  - Os valores são a parte dele, por `valorDe()`.
  - O cartão segue a regra do checklist: pagamento fora, estorno abate, ignorada fora.
- O envelope do débito (C6) entra como linha fixa em Contas e conta como desejo.
- **Aceite:** um mês com fixture conferido à mão, a soma das categorias fechando o total e o
  pagamento de fatura fora da conta.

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

### H6: Caixas e progresso da reserva
- Cada CDB é ligado a uma caixa por `OF_AJUSTES`, com `tipo = INV` e o nome da caixa em `apelido`.
  É o mesmo mecanismo do apelido de cartão.
- CDB sem caixa aparece em âmbar, e CDB resgatado fica escondido.
- Mostra o progresso da reserva contra a meta, a evolução mês a mês e se o aporte do mês saiu.
- **Aceite:** testes de agrupamento, e o total da Reserva batendo com o app do banco.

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
| 18/12/2026 | H2: a carga inicial foi feita pela API, com a aba recém-criada e vazia | O app só reescreve `METAS` quando a própria aba é editada nele. Com a aba vazia, não havia nada a atropelar |
