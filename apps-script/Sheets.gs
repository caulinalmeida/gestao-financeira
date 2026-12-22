/**
 * Acesso à planilha.
 *
 * REGRA CENTRAL DO PROJETO: cada aba tem UM único escritor.
 * Este script escreve SOMENTE nas abas OF_* (transações, cartões, faturas,
 * status, log do sync e as três de investimentos) e nas CR_* (cripto), nunca
 * em OF_AJUSTES nem em CRIPTO_CARTEIRAS.
 * Ele nunca toca em CARTAO_CREDITO, RENDA_DESPESAS, INVESTIMENTOS, DICIONARIO
 * nem em OF_AJUSTES — essas são do app (App.jsx), que faz clear+append total.
 * Misturar escritores causaria perda de dados.
 *
 * Exceção controlada: a chave `pedido_sync` em OF_STATUS é escrita pelo app
 * (botão "Atualizar agora") e lida/limpa aqui.
 *
 * Segunda exceção, fora deste arquivo: Limpeza.gs escreve nas abas do app.
 * É operação manual e pontual, com o app fechado — nunca em gatilho.
 */

function _planilha() {
  return SpreadsheetApp.getActive();
}

/** Devolve a aba, criando com cabeçalho se não existir. */
function aba(nome, colunas) {
  var ss = _planilha();
  var s = ss.getSheetByName(nome);
  if (!s) {
    s = ss.insertSheet(nome);
  }
  if (colunas && colunas.length) {
    var atual = s.getRange(1, 1, 1, colunas.length).getValues()[0];
    var precisa = false;
    for (var i = 0; i < colunas.length; i++) {
      if (String(atual[i] || '') !== colunas[i]) { precisa = true; break; }
    }
    if (precisa) {
      s.getRange(1, 1, 1, colunas.length).setValues([colunas]);
      s.getRange(1, 1, 1, colunas.length).setFontWeight('bold');
      s.setFrozenRows(1);
    }
  }
  return s;
}

/**
 * Cria as abas OF_* que ainda não existirem, com cabeçalho.
 *
 * OF_AJUSTES entra aqui apesar de ser escrita pelo app: o app só faz clear e
 * append, não sabe criar aba. E como ele lê as cinco abas OF_* de uma vez, uma
 * única aba faltando derruba a leitura inteira e a camada Open Finance some da
 * tela sem erro visível. Criar o cabeçalho é tudo que fazemos — o conteúdo
 * continua sendo só do app, a regra de um escritor por aba segue intacta.
 */
function garantirAbas() {
  aba(ABA_TRANSACOES, COLS_TRANSACOES);
  aba(ABA_CARTOES,    COLS_CARTOES);
  aba(ABA_FATURAS,    COLS_FATURAS);
  aba(ABA_STATUS,     COLS_STATUS);
  // As três abaixo são escritas pelo APP; aqui só criamos o cabeçalho.
  aba(ABA_AJUSTES,    COLS_AJUSTES);
  aba(ABA_PESSOAS,    COLS_PESSOAS);
  aba(ABA_PAGO,       COLS_PAGO);
  aba(ABA_SYNC_LOG,   COLS_SYNC_LOG);
  // Investimentos (H5): escritas por este script.
  aba(ABA_INVEST,      COLS_INVEST);
  aba(ABA_INVEST_HIST, COLS_INVEST_HIST);
  aba(ABA_INVEST_MOV,  COLS_INVEST_MOV);
  // Cripto (E3-H1): CRIPTO_CARTEIRAS é do APP; as CR_* deste script.
  aba(ABA_CR_CARTEIRAS, COLS_CR_CARTEIRAS)
    .getRange(2, 1, Math.max(1, aba(ABA_CR_CARTEIRAS).getMaxRows() - 1), 1).setNumberFormat('@');
  aba(ABA_CR_POSICOES, COLS_CR_POSICOES);
  aba(ABA_CR_PRECOS,   COLS_CR_PRECOS);
  aba(ABA_CR_HIST,     COLS_CR_HIST);
  aba(ABA_MERCADO,     COLS_MERCADO);   // E3-H5, escrita por este script
  aba(ABA_CR_MOV,      COLS_CR_MOV);    // E3-H6, escrita por este script
  aba(ABA_TG_AVISOS,   COLS_TG_AVISOS); // E3-H8, escrita por este script (Telegram.gs)
  // PATRIMONIO_MANUAL é do APP. A data como texto, pelo mesmo motivo de METAS.
  var pm = aba(ABA_PAT_MANUAL, COLS_PAT_MANUAL);
  pm.getRange(2, col(COLS_PAT_MANUAL, 'atualizado') + 1, Math.max(1, pm.getMaxRows() - 1), 1)
    .setNumberFormat('@');
  // METAS também é do app. As colunas de mês ficam como TEXTO: se o usuário
  // digitar "2027-04" direto na planilha, o Sheets converteria para data e a
  // API devolveria "01/04/2027" — a mesma família do mes_ref virando Date.
  var metas = aba(ABA_METAS, COLS_METAS);
  metas.getRange(2, col(COLS_METAS, 'mes_inicio') + 1, Math.max(1, metas.getMaxRows() - 1), 2)
       .setNumberFormat('@');
  var msg = '✅ Abas prontas: ' + [ABA_TRANSACOES, ABA_CARTOES, ABA_FATURAS,
                                   ABA_STATUS, ABA_AJUSTES, ABA_PESSOAS,
                                   ABA_PAGO, ABA_SYNC_LOG, ABA_METAS, ABA_INVEST,
                                   ABA_INVEST_HIST, ABA_INVEST_MOV, ABA_CR_CARTEIRAS,
                                   ABA_CR_POSICOES, ABA_CR_PRECOS, ABA_CR_HIST, ABA_PAT_MANUAL, ABA_MERCADO, ABA_CR_MOV, ABA_TG_AVISOS].join(', ');
  Logger.log(msg);
  return msg;
}

/** Todas as linhas de dados (sem cabeçalho) como array de arrays. */
function lerLinhas(sheet, numCols) {
  var ultima = sheet.getLastRow();
  if (ultima < 2) return [];
  return sheet.getRange(2, 1, ultima - 1, numCols).getValues();
}

/** Substitui todo o conteúdo de dados da aba (preserva o cabeçalho). */
function escreverLinhas(sheet, linhas, numCols) {
  var ultima = sheet.getLastRow();
  if (ultima >= 2) {
    sheet.getRange(2, 1, ultima - 1, numCols).clearContent();
  }
  if (linhas.length) {
    sheet.getRange(2, 1, linhas.length, numCols).setValues(linhas);
  }
}

// ── OF_STATUS ────────────────────────────────────────────────────────────────

function statusLer() {
  var s = aba(ABA_STATUS, COLS_STATUS);
  var mapa = {};
  lerLinhas(s, 2).forEach(function (l) {
    if (l[0]) mapa[String(l[0])] = l[1];
  });
  return mapa;
}

function statusGravar(patch) {
  var s = aba(ABA_STATUS, COLS_STATUS);
  var mapa = statusLer();
  Object.keys(patch).forEach(function (k) { mapa[k] = patch[k]; });

  var linhas = Object.keys(mapa).sort().map(function (k) {
    var v = mapa[k];
    // Date vira ISO ANTES de gravar. Gravado como objeto Date, o Sheets formata
    // a celula como data e a API devolve "04/09/2026 16:37:58" - que o
    // new Date() do browser le como 9 de ABRIL, mes e dia trocados. Foi o
    // "Sincronizado ha 149d" logo depois de um sync de minutos atras.
    // pluggy_atualizado_em nunca teve o problema porque ja chega em ISO do
    // Pluggy: os dois valores ficam lado a lado na mesma barra, e so um errava.
    if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
      v = v.toISOString();
    }
    return [k, v];
  });

  // Coluna de valor como TEXTO, e antes de escrever: se a celula estiver com
  // formato de data, o Sheets reinterpreta a propria string ISO na escrita e o
  // problema volta pela outra porta.
  if (linhas.length) s.getRange(2, 2, linhas.length, 1).setNumberFormat('@');
  escreverLinhas(s, linhas, 2);
}

// ── OF_CARTOES ───────────────────────────────────────────────────────────────

function gravarCartoes(cartoes) {
  var s = aba(ABA_CARTOES, COLS_CARTOES);
  var agora = new Date();
  var linhas = cartoes.map(function (c) {
    return [
      c.account_id, c.item_id, c.nome, c.ultimos_digitos,
      c.limite, c.fechamento, c.vencimento, agora
    ];
  });
  escreverLinhas(s, linhas, COLS_CARTOES.length);

  // Fechamento e vencimento sao NUMEROS (3, 10). Sem forcar o formato, a
  // celula herda formatacao de data e a API do Sheets devolve "1900-01-02" no
  // lugar de "3" - que e o serial 3 lido como data. O app entao nao consegue o
  // dia, cai no mes do calendario e ninguem fica sabendo.
  // Mesma familia do mes_ref virando Date: numero gravado em celula com
  // formato herdado deixa de ser numero na leitura.
  if (linhas.length) {
    s.getRange(2, col(COLS_CARTOES, 'fechamento') + 1, linhas.length, 1).setNumberFormat('0');
    s.getRange(2, col(COLS_CARTOES, 'vencimento') + 1, linhas.length, 1).setNumberFormat('0');
  }
}

// ── OF_FATURAS ───────────────────────────────────────────────────────────────

function gravarFaturas(faturas) {
  var s = aba(ABA_FATURAS, COLS_FATURAS);
  var agora = new Date();
  var linhas = faturas.filter(function (f) { return !_antesDoPiso(f.mes_ref); })
    .map(function (f) {
      return [f.account_id, f.mes_ref, f.vencimento, f.fechamento, f.total_banco, agora];
    });
  linhas.sort(function (a, b) { return String(b[1]).localeCompare(String(a[1])); });
  escreverLinhas(s, linhas, COLS_FATURAS.length);
}

// ── OF_TRANSACOES ────────────────────────────────────────────────────────────

/**
 * Grava as transações substituindo APENAS a janela sincronizada das contas
 * sincronizadas. Histórico fora da janela fica intacto, e transações que o
 * Pluggy apagou desaparecem corretamente (porque a janela inteira é reescrita).
 */
/** Índice de uma coluna pelo nome — evita depender de posição literal. */
function col(colunas, nome) {
  var i = colunas.indexOf(nome);
  if (i === -1) throw new Error('Coluna "' + nome + '" não existe no contrato.');
  return i;
}

function gravarTransacoes(novas, accountIds, dataDe, dataAte) {
  var s = aba(ABA_TRANSACOES, COLS_TRANSACOES);
  var n = COLS_TRANSACOES.length;
  var iId = col(COLS_TRANSACOES, 'pluggy_tx_id');
  var iConta = col(COLS_TRANSACOES, 'account_id');
  var iData = col(COLS_TRANSACOES, 'data');
  var iMes = col(COLS_TRANSACOES, 'mes_ref');

  var existentes = lerLinhas(s, n);

  var contas = {};
  accountIds.forEach(function (id) { contas[id] = true; });

  var de = new Date(dataDe + 'T00:00:00Z').getTime();
  var ate = new Date(dataAte + 'T23:59:59Z').getTime();

  var preservadas = existentes.filter(function (l) {
    if (!l[iId]) return false;                       // linha vazia
    if (_antesDoPiso(l[iMes])) return false;         // abaixo do piso: descarta
    if (!contas[String(l[iConta])]) return true;     // conta que não sincronizamos
    var t = new Date(l[iData]).getTime();
    if (isNaN(t)) return true;                       // data ilegível: preserva por segurança
    return t < de || t > ate;                        // fora da janela: preserva
  });

  var agora = new Date();
  // Monta cada linha a partir do contrato de colunas, na ordem declarada.
  // O piso é aplicado aqui e não na janela: a janela precisa continuar larga
  // para o mês mais antigo que se mantém nascer completo.
  var linhasNovas = novas.filter(function (t) { return !_antesDoPiso(t.mes_ref); })
    .map(function (t) {
      return COLS_TRANSACOES.map(function (c) {
        return c === 'atualizado_em' ? agora : (t[c] === undefined ? '' : t[c]);
      });
    });

  var todas = preservadas.concat(linhasNovas);
  // Ordena por data desc para a aba ficar legível quando inspecionada na mão.
  todas.sort(function (a, b) { return new Date(b[iData]) - new Date(a[iData]); });

  escreverLinhas(s, todas, n);
  return { preservadas: preservadas.length, gravadas: linhasNovas.length, total: todas.length };
}
