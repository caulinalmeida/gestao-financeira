# Plano: tela Metas (regra 40/30/30)

Status: **decidido, não construído** (2026-12-04). O mockup de referência fica fora
do repositório, porque tem valores reais: `Desktop/Projetos Pessoais/mockups-gestao-financeira/`.

## O que a tela responde

1. Como está a divisão do mês: necessidades ≤ 40%, desejos ≤ 30%, investimento ≥ 30%.
2. Como ela evoluiu mês a mês, comparada com a meta.
3. Quais categorias estão estourando o teto (mercado, comer fora, compras, assinaturas,
   combustível, dia a dia...).
4. A fase do plano de aporte e se o aporte do mês saiu.

A base é a **renda da pessoa**: os salários dela. Valores que outra pessoa devolve, como a
"Parte Luanna", não são renda: são abatimento das despesas.

## Decisões tomadas

1. **Categoria por regra, com correção pelo dicionário.** Uma tabela de regras no código
   (padrão do estabelecimento → categoria) categoriza tudo. O `DICIONARIO` ganha uma
   **coluna E `Categoria`** para corrigir quando a regra errar. A coluna é adicionada no
   fim, então linhas antigas sem ela continuam válidas. Cada categoria pertence a um grupo
   fixo: `NEC`, `DES` ou `INV`.
2. **Uma aba nova `METAS`**, editável pela planilha, com tetos por categoria e as fases do
   aporte (período → valor). O escritor é o app, mas a aba é **criada** pelo Apps Script
   (`garantirAbas()`), como as outras.
3. **O envelope do débito (C6) vira uma linha fixa em Contas** (`DESPESA FIXA`,
   `RECORRENTE`, dono Caulin), para o app enxergar o gasto do dia a dia. Ele conta como
   **desejo** (`DES`), não como necessidade.

> **O `Tipo` não decide o grupo.** `DESPESA FIXA` só quer dizer que o valor se repete todo
> mês. O envelope e as assinaturas são fixos e são desejo; o mercado varia e é necessidade.
> O grupo sai **sempre da categoria**.

## Layout: o mockup ficou "jogado"

O feedback foi que o conteúdo estava certo, mas mal posicionado. Para o app:

- **Hierarquia de uma pergunta por vez.** No topo vem a divisão do mês. Logo abaixo, a
  lista de categorias **em largura cheia**, porque é onde se age. O gráfico mês a mês fica
  por último, como contexto.
- **Nada de duas colunas com alturas desiguais.** No mockup, o card do gráfico ficava com
  um buraco embaixo, ao lado da lista longa de categorias.
- **Fases do aporte junto do card do mês**, como uma linha ("Fase 1 · aporte R$ X, feito ✓"),
  e não como um card solto no rodapé.
- Seguir as regras de layout do `CLAUDE.md`: escala tipográfica, `grid-cols-N`, cartões
  abaixo de 768px.

## Escopo: só o Caulin

O app controla os gastos do Caulin e os gastos compartilhados, e nada além disso (decisão de
2026-12-04). As finanças pessoais da Luanna e o cartão dela **ficam fora do app**. A tela
Metas é só do Caulin: não precisa receber a pessoa como parâmetro.
