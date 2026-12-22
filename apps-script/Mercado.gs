/**
 * Leituras de mercado (E3-H5).
 *
 * A zona de um ativo é o PERCENTIL do indicador dele na própria série histórica
 * (0 = o mínimo de sempre, 100 = o máximo). Nada de número mágico: o mesmo
 * critério vale para ativos de escalas diferentes. A fonte é a Coin Metrics
 * Community (sem chave): a série diária inteira cabe numa página.
 *
 * Cada leitura traz a estatística dos episódios: o retorno nos 365 dias
 * seguintes a todos os dias em que o indicador esteve tão baixo (ou tão alto)
 * quanto hoje, contra o de um dia qualquer. Zona não é previsão: a estatística
 * está ali para mostrar a dispersão.
 *
 * Escreve só a aba MERCADO. Roda 1× por dia (no primeiro sync do dia e às 23h):
 * a Coin Metrics fecha o dia em UTC, e reler a série a cada sync seria à toa.
 */

var CM_BASE = 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics';
var NOME_INDICADOR = { MVRV: 'MVRV', MM200S: 'preço / MM 200 sem', MM200D: 'preço / MM 200 d', TOPO: 'preço / topo' };

// ── Lógica pura (testada no QA) ─────────────────────────────────────────────

/**
 * O indicador dia a dia. `linhas` é a série da Coin Metrics ({time, PriceUSD,
 * CapMVRVCur}); devolve um array do mesmo tamanho, null onde não há valor
 * (média móvel antes de ter dias suficientes, MVRV ausente).
 */
function _mkIndicador(tipo, linhas, precos) {
  var out = [], topo = 0;
  var n = tipo === 'MM200S' ? 1400 : tipo === 'MM200D' ? 200 : 0;
  var soma = 0;
  for (var i = 0; i < precos.length; i++) {
    var p = precos[i];
    if (tipo === 'MVRV') {
      var raw = linhas[i].CapMVRVCur;
      var v = Number(raw);
      out.push(raw != null && raw !== '' && isFinite(v) ? v : null);
    } else if (tipo === 'TOPO') {
      if (p > topo) topo = p;
      out.push(topo > 0 && p > 0 ? p / topo : null);
    } else {
      soma += p;
      if (i >= n) soma -= precos[i - n];
      out.push(i >= n - 1 && soma > 0 ? p / (soma / n) : null);
    }
  }
  return out;
}

/** % dos valores (não nulos) que são ≤ x. */
function _mkPercentil(valores, x) {
  var n = 0, c = 0;
  for (var i = 0; i < valores.length; i++) {
    var v = valores[i];
    if (v == null) continue;
    n++;
    if (v <= x) c++;
  }
  return n ? c / n * 100 : null;
}

function _mkMediana(a) {
  if (!a.length) return null;
  var s = a.slice().sort(function (x, y) { return x - y; });
  var m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** n, mediana, pior e % positivos de uma lista de retornos. */
function _mkEstat(rets) {
  if (!rets.length) return { n: 0, mediana: null, pior: null, positivos: null };
  var pos = 0, pior = Infinity;
  rets.forEach(function (r) { if (r > 0) pos++; if (r < pior) pior = r; });
  return { n: rets.length, mediana: _mkMediana(rets), pior: pior, positivos: pos / rets.length * 100 };
}

/**
 * A leitura de um ativo a partir da série. Devolve o objeto da linha da aba
 * MERCADO (números; a gravação os põe em texto). `cfg` = {ativo, ind1, ind2}.
 * A condição da estatística segue o lado em que o indicador está: abaixo da
 * mediana (p ≤ 50), "dias com o indicador ≤ hoje"; acima, "≥ hoje".
 */
function _mkLeitura(cfg, linhas, horizonte) {
  var hz = horizonte || MERCADO_HORIZONTE_DIAS;
  var precos = linhas.map(function (l) { return Number(l.PriceUSD); });
  var ok = [];
  for (var k = 0; k < precos.length; k++) if (isFinite(precos[k]) && precos[k] > 0) ok.push(k);
  linhas = ok.map(function (k) { return linhas[k]; });
  precos = ok.map(function (k) { return precos[k]; });
  var L = precos.length - 1;
  if (L < 1) return null;
  var v1 = _mkIndicador(cfg.ind1, linhas, precos);
  var v2 = cfg.ind2 ? _mkIndicador(cfg.ind2, linhas, precos) : null;
  if (v1[L] == null) return null;
  var p1 = _mkPercentil(v1, v1[L]);
  var abaixo = p1 <= 50;
  var cond = [], base = [];
  for (var i = 0; i + hz <= L; i++) {
    var r = precos[i + hz] / precos[i] - 1;
    base.push(r);
    if (v1[i] != null && (abaixo ? v1[i] <= v1[L] : v1[i] >= v1[L])) cond.push(r);
  }
  var e = _mkEstat(cond), b = _mkEstat(base);
  return {
    ativo: cfg.ativo, data: String(linhas[L].time).slice(0, 10), preco_usd: precos[L],
    ind1: cfg.ind1, valor1: v1[L], p1: p1,
    ind2: cfg.ind2 || '', valor2: v2 ? v2[L] : null, p2: v2 && v2[L] != null ? _mkPercentil(v2, v2[L]) : null,
    condicao: NOME_INDICADOR[cfg.ind1] + (abaixo ? ' ≤ ' : ' ≥ ') + 'hoje',
    desde: String(linhas[0].time).slice(0, 10),
    n: e.n, mediana: e.mediana, pior: e.pior, positivos: e.positivos,
    base_mediana: b.mediana, base_positivos: b.positivos
  };
}

/** Número → texto em notação JS, com no máximo 6 casas significativas. */
function _mkTxt(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v !== 'number') return String(v);
  if (!isFinite(v)) return '';
  return String(Number(v.toPrecision(6)));
}

// ── Entrada e saída ─────────────────────────────────────────────────────────

function _mkSerie(cm, metricas) {
  var url = CM_BASE + '?assets=' + cm + '&metrics=' + metricas.join(',') + '&frequency=1d&page_size=10000';
  var linhas = [];
  for (var pg = 0; pg < 3 && url; pg++) {
    var r = _crHttp(url);
    if (!r.ok || !r.body || !r.body.data) throw new Error('Coin Metrics ' + cm + ': ' + _crFalha(r));
    linhas = linhas.concat(r.body.data);
    url = r.body.next_page_url || '';
  }
  return linhas;
}

/**
 * Lê a série de cada ativo e reescreve a aba MERCADO. Um ativo que falhar
 * mantém a linha anterior (a leitura de ontem é melhor que nenhuma).
 * Devolve {resumo, erro}. LANÇA só se todos falharem.
 */
function atualizarMercado() {
  var anteriores = {};
  _lerObjetos(ABA_MERCADO, COLS_MERCADO).forEach(function (o) { if (o.ativo) anteriores[o.ativo] = o; });
  var linhas = [], erros = [], resumo = [];
  MERCADO_ATIVOS.forEach(function (cfg) {
    try {
      var met = ['PriceUSD'];
      if (cfg.ind1 === 'MVRV' || cfg.ind2 === 'MVRV') met.push('CapMVRVCur');
      var l = _mkLeitura(cfg, _mkSerie(cfg.cm, met));
      if (!l) throw new Error('série sem o indicador de hoje');
      var o = {};
      COLS_MERCADO.forEach(function (c) { if (c !== 'atualizado_em') o[c] = _mkTxt(l[c]); });
      linhas.push(o);
      resumo.push(cfg.ativo + ' p' + Math.round(l.p1));
    } catch (e) {
      erros.push(cfg.ativo + ': ' + (e && e.message ? e.message : e));
      if (anteriores[cfg.ativo]) linhas.push(anteriores[cfg.ativo]);
    }
  });
  if (!resumo.length) throw new Error(erros.join(' | '));
  _gravarObjetos(ABA_MERCADO, COLS_MERCADO, linhas, COLS_MERCADO.filter(function (c) { return c !== 'atualizado_em'; }), []);
  _tgAvisarZonas(linhas);   // E3-H8: só avisa o que mudou de zona
  return { resumo: resumo.join(' · '), erro: erros.join(' | ') };
}

/** O status do mercado para o OF_STATUS, isolando o erro (a fatura nunca cai por ele). */
function _mkStatus(fn) {
  try {
    var r = fn();
    return { mercado_sync: new Date(), mercado_resumo: r.resumo, mercado_erro: r.erro || '' };
  } catch (e) {
    Logger.log('Aviso: mercado não atualizou: ' + e);
    return { mercado_erro: String(e && e.message ? e.message : e), mercado_erro_em: new Date() };
  }
}

/**
 * O mercado precisa ser relido? Uma vez por dia basta: a Coin Metrics publica o
 * dia fechado. `ultimo` é o mercado_sync do OF_STATUS (ISO ou vazio).
 */
function _mkPrecisaAtualizar(ultimo, agora) {
  var u = new Date(String(ultimo || ''));
  if (isNaN(u.getTime())) return true;
  return (agora || new Date()) - u > 20 * 3600 * 1000;
}

/** Só o mercado, na hora (gatilho das 23h e `clasp run`). */
function atualizarMercadoAgora() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return 'ocupado';
  try {
    garantirAbas();
    var st = _mkStatus(atualizarMercado);
    statusGravar(st);
    _tgAvisarFalhas(st);
    return st.mercado_resumo ? st.mercado_resumo + (st.mercado_erro ? '\n⚠️ ' + st.mercado_erro : '')
                             : '❌ ' + st.mercado_erro;
  } finally {
    lock.releaseLock();
  }
}
