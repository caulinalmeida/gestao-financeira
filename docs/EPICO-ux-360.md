# Épico E2 — Análise 360 de UX e coerência do app

> Documento **público**: nenhum valor real aqui. Prints, números e a auditoria com dados reais
> ficam em `docs/privado/` (gitignored).

**Fechado em 19/12/2026**, validado pelo Caulin no app publicado. Daqui em diante, ajuste que
aparecer no uso vira lote pequeno (ver "Ajustes da validação"), sem épico novo.

## Objetivo

Deixar o app coerente como um todo antes de construir mais tela, com UI/UX, usabilidade e
storytelling. A navegação passa a ser **por pergunta**, e não por fonte de dado. O app precisa contar
a história do mês: entrou, saiu, estou no plano, o que falta pagar, o que vem pela frente, reserva.

**Premissas (18/12/2026):**
- só o Caulin usa o app, e o uso principal é no desktop. O celular é secundário, mas continua coberto;
- a navegação pode ser repensada, mas toda mudança grande passa por mockup e pelo OK dele;
- nada amarrado ao momento: o que muda com a vida é cadastro, não tela.

## Histórias

| # | História | Status |
|---|---|---|
| M | Mockup HTML do app completo (antes de qualquer código) | ✅ 18/12 |
| H1 | Modo local (dados reais, só em dev, sem gravar) e captura de telas | ✅ 18/12 |
| H2 | Auditoria 360, checada item a item contra o app real | ➖ dispensada (o mockup aprovado é o alvo) |
| F1 | Navegação por pergunta: barra lateral (desktop) e barra de baixo (celular) | ✅ 18/12 |
| F2 | Mês: a tela inicial que conta a história do mês | ✅ 18/12 |
| F3 | Pagar: o checklist reorganizado | ✅ 18/12 |
| F4 | Lançamentos: uma lista só, com "Para revisar" no topo | ✅ 18/12 |
| F5 | Plano: o mês contra a regra, os tetos e a evolução (é a H4 do E1) | ✅ 18/12 |
| F6 | Futuro: recorrentes, parcelas e reserva | ✅ 18/12 |
| F7 | Cadastros: o plano com vigências, categorias, pessoas, cartões e conexão | ✅ 18/12 |

> **Como as fatias foram feitas (18/12):** o Caulin deu autonomia total para construir as sete
> fatias em sequência, cada uma testada (QA, lint, build e prints do modo local com o dezembro real)
> e commitada antes da próxima. Ele valida o conjunto quando voltar; **deploy e push só depois disso**.

### M: mockup do app completo
- Fica fora do repositório: `Desktop/Projetos Pessoais/mockups-gestao-financeira/app-e2.html`.
- É um HTML único, com dados fictícios e alternância entre desktop e celular. O botão "Notas de design"
  diz, bloco a bloco, a pergunta que ele responde e o que mudou em relação a hoje.
- **A navegação proposta tem cinco perguntas e um cadastro:**
  - **Mês:** como está o meu mês? É a nova tela inicial.
  - **Pagar:** o que falta pagar? É o checklist.
  - **Lançamentos:** para onde foi o dinheiro? Junta fatura, contas, manuais e investimentos numa lista
    só.
  - **Plano:** estou dentro do plano? É a tela Metas do E1.
  - **Futuro:** o que vem pela frente? Os gastos recorrentes, as parcelas, a reserva e as caixas.
  - **Cadastros:** o plano com vigências, as categorias e o dicionário, as pessoas, os cartões e a
    conexão.

### H1: modo local e captura de telas
- `npm run dev` e depois `/gestao-financeira/?local&tab=4&mes=2026-12`. O app abre sem login, lê
  `docs/privado/snapshot.json` e tem uma faixa âmbar no topo.
- **Nada é gravado.** As três portas de escrita para a API do Sheets saem antes de tocar a rede.
  - Teste feito: desmarcar um pago no modo local. A tela mudou, o app tentou limpar e regravar
    `CHECKLIST_PAGO`, a trava barrou as duas operações e nenhuma requisição saiu para o Google. A aba
    continuou com as mesmas linhas.
- **O modo local não existe em produção.** Ele depende de `import.meta.env.DEV`, e o `dist/` não tem
  nenhum rastro dele (`grep` vazio).
- A seção 23 do `qa-app.cjs` lê essas travas no fonte e conta as chamadas à API (só as quatro portas).
- `npm run telas -- <rodada> <mes>` grava 24 prints (6 telas × desktop, desktop inteira, celular,
  celular inteira) em `docs/privado/telas/<rodada>/`. A rodada `antes-e2` é a linha de base do épico.

### F4: Lançamentos
- **Uma lista só.** Fatura fechada e em aberto, linhas antigas do CSV, compras manuais, contas, entradas
  e investimentos, por `unirLancamentos()`. Cada linha tem a chave da origem (`TX|`, `LEG|`, `MAN|`,
  `CONTA|`, `INV|`), o que o editor usa para saber onde gravar.
- **Saídas e entradas separadas.** A renda não vira saída nem ganha categoria de gasto.
- **O total confere com as outras telas.** No dezembro real, a soma de "sua parte" na lista (R$ 5.175)
  é o "Saem" do Mês e o "falta pagar" de Pagar. Pagamento de fatura e ignorada aparecem só quando
  pedidos, e mesmo assim ficam fora da soma, como o banco faz.
- **Editar é clicar na linha.** Abre um painel com os campos daquela origem. Decisão do cartão vai para
  `OF_AJUSTES`, linha manual para a aba dela, nada muda de escritor.
- **"Para revisar" no topo, e o botão Aprender que nunca aparecia.** A Fatura antiga só mostrava
  "Aprender" numa transação nova *com* dono, mas escolher o dono gravava o ajuste e a tirava de nova
  na mesma hora. Agora o dono e a categoria escolhidos ficam em rascunho, e "Aprender" grava a
  decisão e ensina o dicionário num passo só (um `setDict`, não dois, que se atropelavam).
- **"+ Lançar"** cria conta, entrada, investimento ou compra manual e já abre o editor nela. "Copiar do
  mês anterior" mora ali também.
- **No celular,** os filtros ficam atrás de um botão "Filtros · n", e a ordenação continua pela
  `BarraOrdenacao`.
- Seção 25 do `qa-app.cjs`: origens, rateio, revisão, o que conta no total e cada filtro.
- Teste de interação no modo local: editar a obs de uma transação tentou regravar `OF_AJUSTES`, criar
  um lançamento tentou regravar as abas do mês. A trava barrou tudo, sem nenhuma requisição ao Google e
  sem exceção.

### F5: Plano (a H4 do E1)
- **Três perguntas, na ordem em que se age:** a divisão do mês contra a regra (com o aporte), as
  categorias contra o teto e, por último, o mês a mês.
- **Na divisão do mês, uma barra por grupo com o traço da meta.** Necessidade e desejo são teto,
  investimento é piso, e a frase embaixo diz o que fazer ("R$ 204 acima", "faltam R$ 1.495"). A
  escala vai até 70% da renda, ou mais, se algum grupo ou meta passar disso.
- **Mês sem regra diz quando ela começa.** Dezembro mostra "a regra cadastrada começa em janeiro
  2027" e a divisão sem meta (`proximaRegra()`). "Nenhuma regra" daria a entender que falta
  cadastrar.
- **Nas categorias, as estouradas vêm primeiro**, com o excesso em vermelho além do traço do teto.
  Depois vêm as que não têm teto, com uma barra proporcional, e os avisos de sem categoria e cartão
  sem dono, cada um com o atalho para resolver.
- **No mês a mês, um gráfico por grupo (small multiples)**, com a meta tracejada em degrau: cada mês
  é julgado pela regra que valia nele. Mês sem renda interrompe a linha em vez de marcar zero, e há
  uma opção "Ver em tabela".
- **O passado sai da mesma conta do mês aberto.** `baseCartaoDoMes()` virou a fonte única da base
  do cartão: o checklist, o plano do mês e cada ponto do gráfico usam ela. O ponto de dezembro no
  gráfico é o mesmo número de dezembro nas barras e na tela Mês (31,5% / 30,8% / 0,7%).
- A série só é calculada com a tela Plano aberta, porque são dois merges da fatura por mês.
- Seção 26 do `qa-app.cjs`: a base fechada ou aberta com manual e legado, a série, o ponto e a
  próxima regra.

### F6: Futuro
- **Em largura cheia, o comprometido nos próximos 12 meses**, em duas camadas: recorrentes (magenta)
  e parcelas (azul). A frase embaixo diz quanto do mês que vem já está gasto antes de qualquer compra
  nova, e quanto isso é da renda. Clicar num mês abre as parcelas dele, no mesmo modal da aba Parcelas
  antiga.
- **Gastos recorrentes** são as compras do cartão classificadas como RECORRENTE mais as contas
  lançadas como DESPESA FIXA, cada uma com o valor por mês e por ano.
- **Encerrar um recorrente** (quando você cancela) o tira da projeção a partir do mês que vem, sem
  apagar nada. "Desfazer" volta a projetar. É gravado no `OF_AJUSTES` com tipo `REC`,
  `ref_id = chaveRecorrente` e o mês em `mes_ref_override`: é decisão do usuário, a aba já é do app e
  nenhuma coluna nova foi criada. A limpeza de histórico do Apps Script só poda ajuste `TX` órfão,
  então não toca nestes.
- **Compras parceladas** mostram a parte por mês, o progresso, quando terminam e quanto falta. Compra
  só de outra pessoa sai da lista; compra sem dono fica, marcada.
- **A reserva mostra só a meta vigente.** O saldo e as caixas dependem da E1-H5/H6, que ainda não
  existem.
- A aba Parcelas antiga (`PainelParcelas`, `CardCompra`, `MetricCard`) saiu: tudo o que ela mostrava
  está aqui.
- Teste no modo local: encerrar o seguro baixou janeiro de R$ 3.343 para R$ 3.018 e tentou gravar
  uma linha a mais no `OF_AJUSTES`; desfazer voltou os dois. Nenhuma requisição ao Google.
- Seção 27 do `qa-app.cjs`.

### F7: Cadastros
- **Cinco sub-abas:** Plano, Categorias e dicionário, Pessoas, Cartões e Conexão. O "Conexão ›" da
  barra lateral e os avisos da tela Mês levam direto para a sub-aba certa.
- **O plano é um cadastro de vigências.** Cada item (regra, aporte, meta da reserva, cada teto) mostra
  o valor que vale no mês aberto, desde quando (ou "começa em jan/27") e o histórico. Mudar é "Nova
  vigência": a partir de um mês, o valor e um motivo opcional. O motivo é o lugar do contexto da vida,
  como texto livre. Vigência no mesmo mês de outra do mesmo item corrige a existente em vez de duplicar
  (`gravarVigencia`). Apagar uma vigência pede confirmação, e os meses dela passam a seguir a anterior.
- **A tabela crua da aba METAS continua**, recolhida em "avançado": é por ela que se corrige um "até"
  ou uma linha que a planilha devolveu ilegível. Os avisos de linha inválida aparecem no topo do
  cadastro.
- **Cartões** saiu do modal escondido atrás de um botão e virou sub-aba. **Conexão** mostra os três
  saltos (banco → Pluggy → planilha → app), cada um com a idade e o estado, e o link do Meu Pluggy, com
  a barra do Open Finance embaixo.
- Seção 28 do `qa-app.cjs`: histórico com o "até" calculado, vigência nova, correção no mesmo mês.
- Teste no modo local: salvar uma vigência tentou regravar `METAS`, e a trava barrou. Nenhuma
  requisição ao Google.

### Ajustes da validação (19/12)
O Caulin usou o app publicado e pediu dez ajustes. Os dez entraram juntos:

| # | Pedido | Como ficou |
|---|---|---|
| 1 | Mês: a frase "Entraram… Saem…" poluía o cartão | A frase saiu. A barra mostra o valor de cada pedaço ao passar o mouse (ou tocar), sobra incluída, com o que entrou e o que sai |
| 2 | Mês: espaço vazio na coluna da esquerda, cartão "Dados" repetido | A reserva foi para a esquerda, embaixo de "O que vem pela frente". "Dados" saiu do desktop (a barra lateral já mostra) e ficou só no celular, onde não há barra lateral |
| 3 | Pagar: marcar o "a receber" como recebido, e o buraco embaixo da Luanna | Checkbox de recebido por terceiro. No desktop, cada coluna é uma pilha: Caulin + A receber, Luanna + Mandar o resumo |
| 4 | Não digitar mais a "Parte Luanna" todo mês | A renda da Luanna vale a parte dela quando nenhuma renda dela é lançada |
| 5 | Lançamentos: "Sua parte" cortada | Dono e categoria truncam (texto inteiro no `title`) e a descrição quebra em qualquer ponto. A tabela cabe a partir de ~1050px de janela |
| 6 | Remover conta: a confirmação abria atrás do painel | A confirmação fica acima de qualquer modal. No celular a gaveta fecha antes, porque o Radix bloqueia toque fora dela |
| 7 | Plano: clicar no grupo ou na categoria | Abre Lançamentos filtrado: a sua parte, saídas, e o grupo (etiqueta com ✕) ou a categoria |
| 8 | Futuro: a barra do mês só mostrava as parcelas | O detalhe mostra os recorrentes daquele mês (na sua parte) e as parcelas |
| 9 | Futuro: só apareciam as assinaturas já cobradas na fatura aberta | Recorrentes ativos pelos quatro últimos meses (regra no `CLAUDE.md`, "Recorrentes") |
| 10 | Reserva não fazia sentido no Futuro | Tela nova **Investimentos**, por enquanto só com a reserva. O cartão da tela Mês leva para ela |
| 11 | "Alguns blocos desalinhados" | Era real: em Mês, Pagar, Plano e Futuro as duas colunas terminavam em alturas diferentes (17px no Mês, centenas de px no Plano e no Futuro). As colunas agora esticam juntas; Plano e Futuro foram reequilibrados (regra no `CLAUDE.md`, "Duas colunas") |
| 12 | Login pedia um monte de confirmações | O Entrar forçava `prompt:"consent"`. Agora o Google só pergunta na primeira autorização (problema 25 do `CLAUDE.md`) |

### O Futuro refeito (29/12)
O Caulin não conseguia dizer, olhando a tela, o que já tinha caído na fatura, o que ainda ia cair e o que era só
previsão. A tela virou **uma linha do tempo única** (antes, agora, depois), com a mesma separação em todas as
seções: já caiu, certo, estimativa.
1. **Linha do tempo:** a barra de cada mês pela certeza, a renda por cima e a tabela por tipo na mesma coluna.
2. **O mês clicado:** o que o compõe, em três blocos (já caiu / certo, ainda vai cair / estimativa).
3. **Parcelas em curso:** cada compra na linha dos meses, com o número da parcela.
4. **O que se repete:** assinaturas e contas fixas, com o que já foi cobrado e o Encerrar.

As regras estão no `CLAUDE.md` ("A linha do tempo"). A parcela digitada à mão em Contas, que a versão anterior não
projetava, passou a entrar.

### Achado durante as fatias: parcelas no mês errado
Validando o Futuro contra os dados reais, duas falhas de dado que não eram de tela:
- **A compra parcelada se partia em duas na projeção.** Agora a chave usa a data da compra. Corrigido
  no app (problema 23 do `CLAUDE.md`).
- **Duas parcelas da mesma compra caíam no mesmo mês.** O Itaú passou a datar a parcela de compra nova
  no fim do mês anterior à fatura. Corrigido no Apps Script (problema 22), **mas ainda não enviado pelo
  clasp**: até o push, a fatura em aberto de janeiro/27 mostra a 02/06 e a 03/06 de três compras de
  novembro (SHEIN ×2, Mercado Livre). Depois do push, o primeiro sync recoloca cada parcela no mês
  certo.

## Registro de decisões

| Data | Decisão | Por quê |
|---|---|---|
| 18/12/2026 | Mockup do app completo antes de qualquer código | Pedido do Caulin ao aprovar o plano: validar e ajustar o todo antes de desenvolver |
| 18/12/2026 | Cores dos grupos (necessidade, desejo, investimento) separadas da paleta de pessoas e status | O teal, o azul e o roxo do app falham no daltonismo e ficam claros demais para o tema escuro. O trio azul `#338ced`, laranja `#e76624` e água `#00a888` passou nas seis checagens do validador de paleta (dark, superfície `#171A20`, todos os pares). Verde e vermelho continuam reservados para status, sempre com ícone e texto |
| 18/12/2026 | O plano vira um cadastro com vigências ("nova vigência a partir de [mês]") | Requisito herdado da H2.1 do E1: o mesmo cadastro tem que servir daqui a anos, sem fase de vida na tela. O contexto da vida vai como texto livre no motivo |
| 18/12/2026 | Mockup aprovado, e Futuro ganha os **gastos recorrentes** | Pedido do Caulin na aprovação: ver, além das parcelas, as assinaturas, o seguro do carro e as contas fixas. O compromisso futuro tem duas camadas, recorrentes (a base que se repete) e parcelas (que vão acabando), num gráfico empilhado com o par magenta `#e24d8b` e azul `#338ced`, validado. Cada recorrente mostra o valor por mês e por ano |
| 18/12/2026 | Futuro: o gráfico vai em largura cheia, e as duas colunas embaixo ficam com alturas parecidas | Com os recorrentes, a coluna da esquerda ficou com o dobro da altura da direita. Isso é o defeito que o plano da tela Metas (04/12) já mandava evitar |
| 18/12/2026 | A captura usa o protocolo do DevTools, não `msedge --screenshot` | No Windows, a janela headless tem largura mínima de ~500px. Pedindo 390, o app se desenhava em 500 e a foto saía cortada, então o celular nunca aparecia de verdade. A emulação de viewport faz o `matchMedia` do app enxergar 390. Não precisa de dependência nova, porque o WebSocket é nativo do Node 22+ |
| 19/12/2026 | Duas colunas sempre terminam na mesma altura, medido antes de publicar | Diferença pequena entre colunas parece erro, não respiro. Desalinhamento se mede (`getBoundingClientRect` dos cartões no modo local), não se estima no print |
| 19/12/2026 | Recorrente ativo = mês aberto ou anterior, ou duas vezes nos últimos quatro meses | O Caulin deixou a escolha comigo entre "usar dezembro como base" e "um cadastro de assinaturas". Um cadastro seria mais uma coisa para manter à mão, e o dicionário já diz o que é RECORRENTE. Um mês fixo como base envelhece. A janela móvel se mantém sozinha. A regra das duas vezes nasceu dos dados: com três meses sem ela, um posto de novembro e um lançamento manual único entravam como assinatura e o comprometido dos meses seguintes inflava |
| 18/12/2026 | O "Encerrar" de um recorrente é gravado no `OF_AJUSTES`, com tipo `REC` | Recorrente = fixo no cartão ou conta fixa. Encerrar precisa durar entre syncs; é decisão do usuário (como o dono de uma transação), a aba já é do app, e nada de coluna nova. Decidido na F6 |
| 29/12/2026 | Futuro ancorado em hoje, com três níveis de certeza, e o dia a dia estimado pela média | A tela anterior partia do mês do seletor e somava só recorrentes e parcelas: o mês seguinte parecia barato porque mercado e combustível não estavam lá. A média dos três últimos meses fechados completa a conta, e fica sempre marcada como estimativa. Substitui a decisão de 19/12 sobre recorrentes na parte de consumo: mercado e posto marcados como RECORRENTE agora são dia a dia |
