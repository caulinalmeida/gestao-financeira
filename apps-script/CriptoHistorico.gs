/**
 * E3-H6 · O histórico de custo da cripto no CR_MOV.
 *
 * O ledger é montado offline (scripts/cripto-historico.cjs: Binance + Delta +
 * ajustes à mão) e conferido pelo Caulin. Este arquivo só o grava: é por ele
 * que o Apps Script continua sendo o único escritor do CR_MOV.
 *
 *   node scripts/cripto-historico.cjs --importar
 *
 * manda o ledger em partes (o Windows corta a linha de comando em 32 mil
 * caracteres). A parte 0 apaga o que havia de origem HISTORICO; as outras
 * acrescentam. O que tiver outra origem (o sync, na H7) fica intacto.
 */

/** Uma linha do ledger (array na ordem de COLS_CR_MOV, sem atualizado_em) → objeto, ou o erro. */
function _hcLinha(l) {
  if (!l || l.length < 11) return { erro: 'linha com ' + (l ? l.length : 0) + ' colunas (esperava 11)' };
  var o = {};
  COLS_CR_MOV.slice(0, 11).forEach(function (c, i) { o[c] = l[i] == null ? '' : String(l[i]).trim(); });
  if (!o.mov_id) return { erro: 'sem mov_id' };
  if (!/^\d{4}-\d{2}-\d{2}T/.test(o.data)) return { erro: o.mov_id + ': data "' + o.data + '" não é ISO' };
  if (TIPOS_CR_MOV.indexOf(o.tipo) === -1) return { erro: o.mov_id + ': tipo "' + o.tipo + '" desconhecido' };
  if (!o.ativo) return { erro: o.mov_id + ': sem ativo' };
  var numOk = function (v) { return v === '' || isFinite(Number(v)); };
  if (!numOk(o.qtd) || !numOk(o.valor_brl) || !numOk(o.valor_usd)) return { erro: o.mov_id + ': número inválido' };
  if (o.tipo !== 'APORTE' && o.tipo !== 'RESGATE' && !(Number(o.qtd) > 0)) return { erro: o.mov_id + ': qtd precisa ser > 0' };
  if (!o.origem) o.origem = 'HISTORICO';
  return { obj: o };
}

/**
 * Junta as linhas de agora com a parte nova. Puro (o QA roda): parte 0 tira
 * tudo de origem HISTORICO antes; o mesmo mov_id substitui; ordem por data.
 */
function _hcMesclar(atuais, novos, parte) {
  var base = parte === 0 ? atuais.filter(function (o) { return o.origem !== 'HISTORICO'; }) : atuais.slice();
  var ids = {};
  novos.forEach(function (o) { ids[o.mov_id] = true; });
  base = base.filter(function (o) { return !ids[o.mov_id]; }).concat(novos);
  return base.sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
}

function importarHistoricoCripto(linhas, parte) {
  parte = Number(parte) || 0;
  var novos = [], erros = [];
  (linhas || []).forEach(function (l) {
    var r = _hcLinha(l);
    if (r.erro) erros.push(r.erro); else novos.push(r.obj);
  });
  if (erros.length) return '❌ nada gravado: ' + erros.slice(0, 5).join('; ') + (erros.length > 5 ? ' (+' + (erros.length - 5) + ')' : '');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return 'ocupado';
  try {
    garantirAbas();
    var todos = _hcMesclar(_lerObjetos(ABA_CR_MOV, COLS_CR_MOV), novos, parte);
    _gravarObjetos(ABA_CR_MOV, COLS_CR_MOV, todos, COLS_CR_MOV.slice(0, 11), []);
    var hist = todos.filter(function (o) { return o.origem === 'HISTORICO'; }).length;
    return 'CR_MOV: ' + hist + ' do histórico (+' + novos.length + ' nesta parte), ' + (todos.length - hist) + ' de outras origens';
  } finally {
    lock.releaseLock();
  }
}
