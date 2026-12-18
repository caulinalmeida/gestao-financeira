/**
 * Investimentos pelo Open Finance (épico Metas e Reserva, H5).
 *
 * Os cofrinhos do Itaú chegam pelo /investments como CDBs. Três fatos do dado
 * real (18/12/2026) moldam tudo aqui:
 *
 *   1. Cada aplicação vira um CDB PRÓPRIO, e todos se chamam "CDB - ITAU
 *      UNIBANCO S.A.". O nome do cofrinho não vem. Qual CDB é de qual caixa é
 *      decisão do usuário, em OF_AJUSTES (tipo INV) — por isso este arquivo
 *      não agrupa nada.
 *   2. O resgate total zera o CDB e marca `TOTAL_WITHDRAWAL`, mas ele continua
 *      sendo listado. A lista só cresce.
 *   3. O /investments sabe o saldo de HOJE e nada do passado. A evolução mês a
 *      mês só existe se a gente fotografar: OF_INVEST_HIST.
 *
 * Uma falha aqui NÃO pode derrubar o sync da fatura: sincronizar() chama
 * sincronizarInvestimentos() dentro de try/catch próprio, e o erro vai para
 * OF_STATUS como `invest_erro`.
 *
 * As funções com _ na frente são puras (sem planilha, sem rede): o QA testa
 * todas em scripts/qa-apps-script.cjs.
 */

/** 'AAAA-MM-DD' de um ISO do Pluggy, ou '' se não der. */
function _diaIso(v) {
  if (!v) return '';
  var s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

function _num(v) {
  var n = Number(v);
  return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Um investimento do Pluggy → um objeto na ordem de COLS_INVEST.
 * `movLidos` é a marca de quando os movimentos dele foram lidos (vem da foto
 * anterior); quem decide se lê de novo é _precisaLerMov.
 */
function _mapearInvestimento(x, itemId, movLidos) {
  return {
    investment_id: x.id,
    item_id: x.itemId || itemId || '',
    nome: String(x.name || '').trim(),
    tipo: x.type || '',
    subtipo: x.subtype || '',
    saldo: _num(x.balance),
    aplicado: _num(x.amountOriginal),
    taxa: x.rate == null ? '' : x.rate,
    indexador: x.rateType || '',
    data_compra: _diaIso(x.purchaseDate || x.issueDate),
    vencimento: _diaIso(x.dueDate),
    status: x.status || '',
    data_saldo: _diaIso(x.date),
    movimentos_lidos_em: movLidos || ''
  };
}

/**
 * Lê os movimentos deste investimento neste sync?
 *
 * Ativo: sempre — ele pode ter recebido aplicação ou resgate desde a última vez.
 * Resgatado: UMA vez depois do resgate, para pegar o movimento de saída. Daí em
 * diante não muda mais, e reler custaria uma chamada por CDB morto a cada sync,
 * numa lista que só cresce (cada aplicação é um CDB novo).
 *
 * `anterior` é a linha da foto anterior (ou null, se o CDB é novo).
 */
function _precisaLerMov(inv, anterior) {
  if (inv.status !== 'TOTAL_WITHDRAWAL') return true;
  if (!anterior) return true;
  // Só conta como "lido depois do resgate" se a foto anterior já o via
  // resgatado E já tinha lido os movimentos.
  return !(anterior.status === 'TOTAL_WITHDRAWAL' && anterior.movimentos_lidos_em);
}

/**
 * Um movimento do Pluggy → objeto na ordem de COLS_INVEST_MOV.
 *
 * O tipo vem pelo `movementType` (CREDIT entra no investimento = aplicação;
 * DEBIT sai = resgate), com o `type` (BUY/SELL) de reserva. No dado real o
 * resgate veio `type: SELL, movementType: DEBIT`.
 */
function _mapearMovInvest(m, investmentId) {
  var mt = String(m.movementType || '').toUpperCase();
  var t = String(m.type || '').toUpperCase();
  var tipo = mt === 'CREDIT' ? 'APLICACAO'
           : mt === 'DEBIT' ? 'RESGATE'
           : t === 'BUY' ? 'APLICACAO'
           : t === 'SELL' ? 'RESGATE'
           : (t || 'OUTRO');
  var ex = m.expenses || {};
  return {
    mov_id: m.id,
    investment_id: investmentId,
    data: _diaIso(m.date || m.tradeDate),
    tipo: tipo,
    valor: _num(m.amount),
    valor_liquido: m.netAmount == null ? _num(m.amount) : _num(m.netAmount),
    ir: _num(ex.incomeTax),
    iof: _num(ex.iof)
  };
}

/**
 * Funde os movimentos novos nos que já estavam gravados, por mov_id.
 * O novo vence (o Pluggy é dono do fato). Movimento antes do piso fica fora.
 * Ordem: data desc, para a aba ficar legível na mão.
 */
function _mesclarMov(existentes, novos) {
  var porId = {};
  (existentes || []).forEach(function (m) { if (m && m.mov_id) porId[m.mov_id] = m; });
  (novos || []).forEach(function (m) { if (m && m.mov_id) porId[m.mov_id] = m; });
  return Object.keys(porId).map(function (k) { return porId[k]; })
    .filter(function (m) { return !_antesDoPiso(String(m.data || '').slice(0, 7)); })
    .sort(function (a, b) {
      return String(b.data).localeCompare(String(a.data)) ||
             String(a.mov_id).localeCompare(String(b.mov_id));
    });
}

/**
 * Atualiza a foto do mês `mes` em OF_INVEST_HIST.
 *
 * Para cada CDB da foto de agora, a linha dele naquele mês é SUBSTITUÍDA: a
 * última foto do mês vence, e é ela que fica quando o mês vira. Os outros
 * meses ficam intactos — são o passado, que o /investments não sabe mais.
 *
 * CDB com saldo zero não ganha linha (resgatado não é patrimônio), mas a
 * linha antiga dele no mês é removida: resgatou no meio do mês, o mês termina
 * sem ele. Mês antes do piso é descartado.
 */
function _mesclarHist(existentes, fotos, mes) {
  var naFoto = {};
  (fotos || []).forEach(function (f) { naFoto[f.investment_id] = true; });

  var mantidas = (existentes || []).filter(function (h) {
    if (!h || !h.investment_id) return false;
    if (_antesDoPiso(h.mes)) return false;
    return !(h.mes === mes && naFoto[h.investment_id]);
  });

  var novas = (fotos || []).filter(function (f) { return f.saldo > 0; }).map(function (f) {
    return {
      mes: mes, investment_id: f.investment_id, saldo: f.saldo, aplicado: f.aplicado,
      status: f.status, data_saldo: f.data_saldo
    };
  });

  return mantidas.concat(novas).sort(function (a, b) {
    return String(b.mes).localeCompare(String(a.mes)) || (b.saldo - a.saldo);
  });
}

// ── Planilha ─────────────────────────────────────────────────────────────────

/** Linhas da aba como objetos, pelo contrato de colunas. Valor exibido (texto). */
function _lerObjetos(nomeAba, colunas) {
  var s = aba(nomeAba, colunas);
  var ultima = s.getLastRow();
  if (ultima < 2) return [];
  return s.getRange(2, 1, ultima - 1, colunas.length).getDisplayValues().map(function (l) {
    var o = {};
    colunas.forEach(function (c, i) { o[c] = l[i]; });
    return o;
  });
}

/** Lido de getDisplayValues, o número vem como texto localizado: "16.025,00". */
function _numPlanilha(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).trim();
  if (!s) return 0;
  if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
  var n = Number(s);
  return isFinite(n) ? n : 0;
}

/**
 * Grava objetos na aba pelo contrato. Formato ANTES de escrever: texto nas
 * colunas de data/mês/id, '0.00' nas de valor. Escrever primeiro deixaria o
 * Sheets reinterpretar "2026-12" como data (a família do mes_ref virando Date).
 */
function _gravarObjetos(nomeAba, colunas, objs, colsTexto, colsValor) {
  var s = aba(nomeAba, colunas);
  var agora = new Date().toISOString();
  var linhas = objs.map(function (o) {
    return colunas.map(function (c) {
      if (c === 'atualizado_em') return agora;
      return o[c] === undefined || o[c] === null ? '' : o[c];
    });
  });
  if (linhas.length) {
    colsTexto.concat(['atualizado_em']).forEach(function (c) {
      s.getRange(2, col(colunas, c) + 1, linhas.length, 1).setNumberFormat('@');
    });
    colsValor.forEach(function (c) {
      s.getRange(2, col(colunas, c) + 1, linhas.length, 1).setNumberFormat('0.00');
    });
  }
  escreverLinhas(s, linhas, colunas.length);
}

/**
 * Busca os investimentos de todos os items e grava as três abas.
 * Devolve um resumo curto para o OF_STATUS. LANÇA em erro: quem chama isola.
 */
function sincronizarInvestimentos(itemIds) {
  var anteriores = {};
  _lerObjetos(ABA_INVEST, COLS_INVEST).forEach(function (o) {
    if (o.investment_id) anteriores[o.investment_id] = o;
  });

  var agoraIso = new Date().toISOString();
  var fotos = [], movsNovos = [], lidos = 0;

  itemIds.forEach(function (itemId) {
    pluggyInvestimentos(itemId).forEach(function (x) {
      var ant = anteriores[x.id] || null;
      var inv = _mapearInvestimento(x, itemId, ant ? ant.movimentos_lidos_em : '');
      if (_precisaLerMov(inv, ant)) {
        pluggyMovInvestimento(x.id).forEach(function (m) {
          movsNovos.push(_mapearMovInvest(m, x.id));
        });
        inv.movimentos_lidos_em = agoraIso;
        lidos++;
      }
      fotos.push(inv);
    });
  });

  // Ativos primeiro e maior saldo no topo: é o que se procura ao abrir a aba.
  fotos.sort(function (a, b) {
    return (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) ||
           b.saldo - a.saldo;
  });

  var colsTxtInv = ['investment_id', 'item_id', 'data_compra', 'vencimento', 'data_saldo',
                    'movimentos_lidos_em'];
  _gravarObjetos(ABA_INVEST, COLS_INVEST, fotos, colsTxtInv, ['saldo', 'aplicado']);

  // Histórico: o mês é o do CALENDÁRIO, no fuso da planilha. "Saldo no fim de
  // dezembro" é a pergunta da reserva; o mês da fatura não tem nada a ver.
  var mes = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM');
  var hist = _lerObjetos(ABA_INVEST_HIST, COLS_INVEST_HIST).map(function (h) {
    h.saldo = _numPlanilha(h.saldo);
    h.aplicado = _numPlanilha(h.aplicado);
    return h;
  });
  var histNovo = _mesclarHist(hist, fotos, mes);
  _gravarObjetos(ABA_INVEST_HIST, COLS_INVEST_HIST, histNovo,
                 ['mes', 'investment_id', 'data_saldo'], ['saldo', 'aplicado']);

  var movs = _lerObjetos(ABA_INVEST_MOV, COLS_INVEST_MOV).map(function (m) {
    ['valor', 'valor_liquido', 'ir', 'iof'].forEach(function (c) { m[c] = _numPlanilha(m[c]); });
    return m;
  });
  var movNovo = _mesclarMov(movs, movsNovos);
  _gravarObjetos(ABA_INVEST_MOV, COLS_INVEST_MOV, movNovo,
                 ['mov_id', 'investment_id', 'data'], ['valor', 'valor_liquido', 'ir', 'iof']);

  var ativos = fotos.filter(function (f) { return f.saldo > 0; });
  var total = ativos.reduce(function (s, f) { return s + f.saldo; }, 0);
  return ativos.length + ' ativo(s) de ' + fotos.length + ' · R$ ' + total.toFixed(2) +
         ' · movimentos relidos de ' + lidos + ' CDB(s) · ' + movNovo.length + ' movimentos gravados';
}

/**
 * Só os investimentos, na hora, sem mexer na fatura. Para testar pelo
 * `clasp run` e para depois de organizar os cofrinhos no app do banco.
 */
function sincronizarInvestimentosAgora() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return 'ocupado';
  try {
    garantirAbas();
    var resumo = sincronizarInvestimentos(pluggyItems().ids);
    statusGravar({ invest_sync: new Date(), invest_resumo: resumo, invest_erro: '' });
    return resumo;
  } catch (e) {
    statusGravar({ invest_erro: String(e && e.message ? e.message : e), invest_erro_em: new Date() });
    throw e;
  } finally {
    lock.releaseLock();
  }
}
