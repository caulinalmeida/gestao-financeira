# Épico E2 — Análise 360 de UX e coerência do app

> Documento **público**: nenhum valor real aqui. Prints, números e a auditoria com dados reais
> ficam em `docs/privado/` (gitignored).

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
| H1 | Modo local (dados reais, só em dev, sem gravar) e captura de telas | ⬜ |
| H2 | Auditoria 360, checada item a item contra o app real | ⬜ |
| H3+ | Implementação do mockup aprovado, uma história por vez | ⬜ |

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

## Registro de decisões

| Data | Decisão | Por quê |
|---|---|---|
| 18/12/2026 | Mockup do app completo antes de qualquer código | Pedido do Caulin ao aprovar o plano: validar e ajustar o todo antes de desenvolver |
| 18/12/2026 | Cores dos grupos (necessidade, desejo, investimento) separadas da paleta de pessoas e status | O teal, o azul e o roxo do app falham no daltonismo e ficam claros demais para o tema escuro. O trio azul `#338ced`, laranja `#e76624` e água `#00a888` passou nas seis checagens do validador de paleta (dark, superfície `#171A20`, todos os pares). Verde e vermelho continuam reservados para status, sempre com ícone e texto |
| 18/12/2026 | O plano vira um cadastro com vigências ("nova vigência a partir de [mês]") | Requisito herdado da H2.1 do E1: o mesmo cadastro tem que servir daqui a anos, sem fase de vida na tela. O contexto da vida vai como texto livre no motivo |
| 18/12/2026 | Mockup aprovado, e Futuro ganha os **gastos recorrentes** | Pedido do Caulin na aprovação: ver, além das parcelas, as assinaturas, o seguro do carro e as contas fixas. O compromisso futuro tem duas camadas, recorrentes (a base que se repete) e parcelas (que vão acabando), num gráfico empilhado com o par magenta `#e24d8b` e azul `#338ced`, validado. Cada recorrente mostra o valor por mês e por ano |
| 18/12/2026 | Futuro: o gráfico vai em largura cheia, e as duas colunas embaixo ficam com alturas parecidas | Com os recorrentes, a coluna da esquerda ficou com o dobro da altura da direita. Isso é o defeito que o plano da tela Metas (04/12) já mandava evitar |
| 18/12/2026 | **Em aberto, para a implementação:** onde gravar o "Encerrar" de um recorrente | Recorrente = fixo no cartão ou conta fixa. Encerrar precisa durar entre syncs, e o candidato natural é o `OF_AJUSTES` (decisão do usuário), não uma coluna nova. Decidir na história que construir o Futuro |
