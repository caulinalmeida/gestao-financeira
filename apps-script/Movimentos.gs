/**
 * E3-H7 · Os movimentos das carteiras, daqui para a frente, no CR_MOV.
 *
 * O histórico até o começo de dez/2026 veio do ledger offline (H6, origem
 * HISTORICO). Daqui para a frente, cada sync da cripto lê as transações novas
 * de cada carteira e as classifica (origem CHAIN):
 *
 *   sai uma moeda e entra outra   troca: VENDA da que saiu e COMPRA da que entrou,
 *                                 pelo mesmo valor (a stablecoin da troca, se houver;
 *                                 senão o preço de mercado do dia)
 *   só entra, de fora             ENTRADA pelo valor de mercado (o custo dela)
 *   só sai, para fora             SAIDA (sai pelo médio, sem realizar)
 *   entre carteiras próprias      neutro: não grava nada
 *
 * Token sem preço que só entra é spam de airdrop: não grava. Perna abaixo de
 * CR_VALOR_MIN_BRL (a taxa da rede, poeira) também não.
 *
 * Por que ENTRADA vale o preço de mercado: o caso comum é o saque da Binance
 * logo depois da compra, e o mercado daquele dia é o que se pagou. Recompensa
 * de stake líquido (JitoSOL) não gera transação: ela está no câmbio do token.
 */

var MV_STABLES = ['USDC', 'USDT', 'DAI', 'USDS', 'PYUSD', 'FDUSD', 'BUSD', 'USDE'];
var MV_WSOL = 'So11111111111111111111111111111111111111112';

// ── Puro ─────────────────────────────────────────────────────────────────────

/** Hash curto e estável (FNV-1a de 64 bits em duas metades), sem Utilities: o QA roda. */
function _mvHash(s) {
  var h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-4);
}

/**
 * Uma transação Solana (Helius, enhanced) → o que mudou para a carteira.
 * O líquido vem do accountData (inclui a taxa no nativo); wSOL soma no SOL,
 * porque o swap embrulha e desembrulha na mesma transação.
 */
function _mvDeltasSolana(tx, endereco) {
  if (!tx || tx.transactionError) return null;
  var deltas = {};
  var soma = function (k, v) { if (v) deltas[k] = (deltas[k] || 0) + v; };
  (tx.accountData || []).forEach(function (a) {
    if (a.account === endereco) soma('nativo', (a.nativeBalanceChange || 0) / 1e9);
    (a.tokenBalanceChanges || []).forEach(function (b) {
      if (b.userAccount !== endereco || !b.rawTokenAmount) return;
      var q = Number(b.rawTokenAmount.tokenAmount) / Math.pow(10, b.rawTokenAmount.decimals || 0);
      soma(b.mint === MV_WSOL ? 'nativo' : b.mint, q);
    });
  });
  var contra = {};
  (tx.tokenTransfers || []).concat(tx.nativeTransfers || []).forEach(function (t) {
    if (t.fromUserAccount === endereco && t.toUserAccount && t.toUserAccount !== endereco) contra[t.toUserAccount] = true;
    if (t.toUserAccount === endereco && t.fromUserAccount && t.fromUserAccount !== endereco) contra[t.fromUserAccount] = true;
  });
  return { chain: 'solana', hash: tx.signature, data: new Date(tx.timestamp * 1000).toISOString(),
           deltas: deltas, simbolos: {}, contrapartes: Object.keys(contra) };
}

/**
 * Transferências da Alchemy (alchemy_getAssetTransfers, de e para a carteira)
 * → uma entrada por hash. O gás não vem: fica de fora (é taxa, poeira nas L2).
 */
function _mvDeltasEvm(transfers, endereco, rede) {
  var eu = String(endereco).toLowerCase();
  var porHash = {};
  (transfers || []).forEach(function (t) {
    var from = String(t.from || '').toLowerCase(), to = String(t.to || '').toLowerCase();
    var q = Number(t.value);
    if (!isFinite(q) || !q || (from !== eu && to !== eu)) return;
    var contrato = t.rawContract && t.rawContract.address ? String(t.rawContract.address).toLowerCase() : '';
    var token = t.category === 'erc20' && contrato ? contrato : (t.category === 'external' || t.category === 'internal' ? 'nativo' : '');
    if (!token) return;
    var e = porHash[t.hash] || (porHash[t.hash] = { chain: rede, hash: t.hash,
      data: (t.metadata && t.metadata.blockTimestamp) || '', deltas: {}, simbolos: {}, contrapartes: [], bloco: parseInt(t.blockNum, 16) || 0 });
    var sinal = from === eu && to === eu ? 0 : from === eu ? -1 : 1;
    e.deltas[token] = (e.deltas[token] || 0) + sinal * q;
    if (t.asset) e.simbolos[token] = String(t.asset);
    var outro = from === eu ? to : from;
    if (outro && outro !== eu && e.contrapartes.indexOf(outro) === -1) e.contrapartes.push(outro);
  });
  return Object.keys(porHash).map(function (h) { return porHash[h]; });
}

/** Uma transação BTC (mempool.space) → o líquido da carteira, com a taxa dentro. */
function _mvDeltasBtc(tx, endereco) {
  if (!tx || !tx.status || !tx.status.confirmed) return null;
  var ent = 0, sai = 0, contra = {};
  (tx.vin || []).forEach(function (v) {
    var a = v.prevout && v.prevout.scriptpubkey_address;
    if (a === endereco) sai += v.prevout.value; else if (a) contra[a] = 'in';
  });
  (tx.vout || []).forEach(function (v) {
    if (v.scriptpubkey_address === endereco) ent += v.value; else if (v.scriptpubkey_address) contra[v.scriptpubkey_address] = 'out';
  });
  // quem conta como contraparte: na saída, para quem foi; na entrada, de quem veio
  var enviou = sai > ent;
  var cps = Object.keys(contra).filter(function (a) { return enviou ? contra[a] === 'out' : contra[a] === 'in'; });
  return { chain: 'bitcoin', hash: tx.txid, data: new Date(tx.status.block_time * 1000).toISOString(),
           deltas: { nativo: (ent - sai) / 1e8 }, simbolos: { nativo: 'BTC' }, contrapartes: cps };
}

/**
 * O que mudou numa transação → as linhas do CR_MOV. `ctx` traz:
 *   proprios(endereco) → true se é carteira do Caulin
 *   preco(chain, token, dia) → R$ por unidade, ou null
 *   simbolo(chain, token) → o símbolo conhecido, ou ''
 *   fx, minBrl, endereco (da carteira), fonte
 */
function _mvClassificar(ev, ctx) {
  if (!ev) return [];
  var dia = String(ev.data).slice(0, 10);
  var pernas = Object.keys(ev.deltas).map(function (token) {
    var q = ev.deltas[token];
    var sim = String(ev.simbolos[token] || ctx.simbolo(ev.chain, token) || '').trim();
    var p = ctx.preco(ev.chain, token, dia);
    var stable = MV_STABLES.indexOf(sim.toUpperCase()) !== -1 && /^[A-Za-z]+$/.test(sim);
    if (stable && p == null && ctx.fx) p = ctx.fx;
    return { token: token, qtd: q, simbolo: sim.toUpperCase(), preco: p, stable: stable,
             valor: p == null ? null : Math.abs(q) * p };
  }).filter(function (l) {
    return Math.abs(l.qtd) > 0 && l.simbolo && !(l.valor !== null && l.valor < ctx.minBrl);
  });
  var sai = pernas.filter(function (l) { return l.qtd < 0; });
  var entra = pernas.filter(function (l) { return l.qtd > 0; });
  if (!sai.length && !entra.length) return [];

  var cps = ev.contrapartes || [];
  var interno = cps.length > 0 && cps.every(function (a) { return ctx.proprios(a); });
  var troca = sai.length > 0 && entra.length > 0;
  if (interno && !troca) return [];

  var linha = function (l, tipo, valor, obs) {
    var q = Math.abs(l.qtd);
    return { mov_id: 'chain:' + _mvHash([ctx.endereco, ev.hash, l.token, tipo].join('|')), data: ev.data,
             ativo: l.simbolo, tipo: tipo, qtd: String(q), valor_brl: valor == null ? '' : String(Math.round(valor * 100) / 100),
             valor_usd: '', fonte: ctx.fonte, origem: 'CHAIN', ref: ev.hash, obs: obs || '' };
  };
  var soma = function (ls, f) { return ls.reduce(function (s, l) { return s + f(l); }, 0); };
  // reparte V pelas pernas: pelo valor de mercado de cada uma, ou igual se faltar preço
  var repartir = function (ls, V) {
    var base = soma(ls, function (l) { return l.valor || 0; });
    return ls.map(function (l) { return V == null ? null : base > 0 && l.valor != null ? V * l.valor / base : V / ls.length; });
  };

  if (troca) {
    // O nativo que sai junto com outra moeda é a taxa da rede (e o aluguel da
    // conta de token, na Solana): TAXA, não venda.
    var taxas = sai.length > 1 ? sai.filter(function (l) { return l.token === 'nativo'; }) : [];
    sai = sai.filter(function (l) { return taxas.indexOf(l) === -1; });
    var stOut = soma(sai.filter(function (l) { return l.stable; }), function (l) { return -l.qtd; });
    var stIn = soma(entra.filter(function (l) { return l.stable; }), function (l) { return l.qtd; });
    var vIn = soma(entra, function (l) { return l.valor || 0; }), vOut = soma(sai, function (l) { return l.valor || 0; });
    var V = stOut > 0 && ctx.fx ? stOut * ctx.fx : stIn > 0 && ctx.fx ? stIn * ctx.fx : vIn > 0 ? vIn : vOut > 0 ? vOut : null;
    var nomes = function (ls) { return ls.map(function (l) { return l.simbolo; }).join('+'); };
    var vs = repartir(sai, V), ve = repartir(entra, V);
    return sai.map(function (l, i) { return linha(l, 'VENDA', vs[i], 'troca por ' + nomes(entra)); })
      .concat(entra.map(function (l, i) { return linha(l, 'COMPRA', ve[i], 'troca de ' + nomes(sai)); }))
      .concat(taxas.map(function (l) { return linha(l, 'TAXA', null, 'taxa da rede'); }));
  }
  if (sai.length) return sai.map(function (l) { return linha(l, 'SAIDA', l.valor, 'enviado para fora'); });
  return entra.filter(function (l) { return l.valor != null; })
    .map(function (l) { return linha(l, 'ENTRADA', l.valor, 'recebido de fora, pelo valor de mercado'); });
}

/** Junta os movimentos novos aos de agora: o mov_id que já existe fica como está. */
function _mvMesclar(atuais, novos) {
  var ids = {};
  atuais.forEach(function (o) { ids[o.mov_id] = true; });
  var add = novos.filter(function (o) { if (ids[o.mov_id]) return false; ids[o.mov_id] = true; return true; });
  return { todos: atuais.concat(add).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; }),
           novos: add.length };
}

// ── Rede ─────────────────────────────────────────────────────────────────────

function _mvCursorChave(rede, endereco) { return 'CRMOV_' + rede + '_' + _mvHash(endereco); }

/** Transações Solana desde `desde` (ISO), da mais nova para trás, parando no cursor. */
function _mvLerSolana(c, desde, semCursor) {
  var k = _prop('HELIUS_API_KEY');
  if (!k) throw new Error('sem HELIUS_API_KEY');
  var chave = _mvCursorChave('sol', c.endereco), cursor = semCursor ? '' : _props().getProperty(chave);
  var limite = new Date(desde).getTime() / 1000;
  var txs = [], antes = '', novo = '';
  for (var pg = 0; pg < 10; pg++) {
    var url = 'https://api-mainnet.helius-rpc.com/v0/addresses/' + c.endereco + '/transactions?api-key=' + k + '&limit=100' +
              (antes ? '&before=' + antes : '') + (cursor ? '&until=' + cursor : '');
    var r = _crHttp(url);
    if (!r.ok) throw new Error('Helius tx: ' + _crFalha(r));
    var lote = r.body || [];
    if (!lote.length) break;
    if (!novo) novo = lote[0].signature;
    var fim = false;
    lote.forEach(function (t) { if (t.timestamp >= limite) txs.push(t); else fim = true; });
    if (fim || lote.length < 100) break;
    antes = lote[lote.length - 1].signature;
  }
  return { evs: txs.map(function (t) { return _mvDeltasSolana(t, c.endereco); }).filter(Boolean),
           salvar: function () { if (novo) _props().setProperty(chave, novo); } };
}

/** Transferências EVM das três redes desde o último bloco visto (ou desde `desde`). */
function _mvLerEvm(c, desde, semCursor) {
  var evs = [], marcas = {};
  var limite = String(desde);
  Object.keys(CR_EVM).forEach(function (rede) {
    var chave = _mvCursorChave('evm_' + rede, c.endereco);
    var de = semCursor ? 0 : Number(_props().getProperty(chave) || 0);
    var transfers = [], maior = de;
    ['fromAddress', 'toAddress'].forEach(function (lado) {
      var pageKey = null;
      for (var pg = 0; pg < 5; pg++) {
        var p = { fromBlock: '0x' + (de ? de + 1 : 0).toString(16), category: ['external', 'erc20'],
                  withMetadata: true, excludeZeroValue: true, maxCount: '0x3e8', order: 'asc' };
        if (rede === 'ethereum') p.category.push('internal');
        p[lado] = c.endereco;
        if (pageKey) p.pageKey = pageKey;
        var r = _crRpc(_crUrlEvm(rede), 'alchemy_getAssetTransfers', [p]);
        if (!r.ok) throw new Error('Alchemy ' + rede + ': ' + r.erro);
        (r.result.transfers || []).forEach(function (t) {
          var b = parseInt(t.blockNum, 16) || 0;
          if (b > maior) maior = b;
          if (((t.metadata && t.metadata.blockTimestamp) || '') >= limite) transfers.push(t);
        });
        pageKey = r.result.pageKey;
        if (!pageKey) break;
      }
    });
    evs = evs.concat(_mvDeltasEvm(transfers, c.endereco, rede));
    marcas[chave] = maior;
  });
  return { evs: evs, salvar: function () {
    Object.keys(marcas).forEach(function (k) { if (marcas[k]) _props().setProperty(k, String(marcas[k])); });
  } };
}

/** Transações BTC confirmadas desde `desde`, paginando pelo mempool.space. */
function _mvLerBtc(c, desde) {
  var limite = new Date(desde).getTime() / 1000, txs = [], ultimo = '';
  for (var pg = 0; pg < 5; pg++) {
    var r = _crHttp('https://mempool.space/api/address/' + c.endereco + '/txs' + (ultimo ? '/chain/' + ultimo : ''));
    if (!r.ok) throw new Error('mempool.space tx: ' + _crFalha(r));
    var lote = (r.body || []).filter(function (t) { return t.status && t.status.confirmed; });
    if (!lote.length) break;
    var fim = false;
    lote.forEach(function (t) { if (t.status.block_time >= limite) txs.push(t); else fim = true; });
    if (fim || lote.length < 25) break;
    ultimo = lote[lote.length - 1].txid;
  }
  return { evs: txs.map(function (t) { return _mvDeltasBtc(t, c.endereco); }).filter(Boolean), salvar: function () {} };
}

/** Todos os endereços da aba (ativos ou não): o que decide se uma transferência é interna. */
function _mvProprios() {
  var s = SpreadsheetApp.getActive().getSheetByName(ABA_CR_CARTEIRAS);
  var set = {};
  if (s && s.getLastRow() >= 2) {
    s.getRange(2, 1, s.getLastRow() - 1, 1).getDisplayValues().forEach(function (l) {
      var e = String(l[0]).trim();
      if (e) set[/^0x/i.test(e) ? e.toLowerCase() : e] = true;
    });
  }
  return function (a) { a = String(a || ''); return !!set[/^0x/i.test(a) ? a.toLowerCase() : a]; };
}

/** Símbolo de mints que nenhuma aba conhece, pela DAS da Helius (uma chamada). */
function _mvSimbolosSolana(mints) {
  var out = {};
  if (!mints.length || !_prop('HELIUS_API_KEY')) return out;
  var r = _crRpc(_crUrlSolana(), 'getAssetBatch', { ids: mints.slice(0, 1000) });
  (r.ok && r.result || []).forEach(function (a) {
    if (a && a.id) out[a.id] = (a.content && a.content.metadata && a.content.metadata.symbol) || (a.token_info && a.token_info.symbol) || '';
  });
  return out;
}

/**
 * Lê as transações novas das carteiras e acrescenta ao CR_MOV. `posicoes` são
 * as de hoje (preço e símbolo); `precos`, o CR_PRECOS inteiro (o preço do dia
 * da transação, quando já gravado). Devolve o resumo; carteira que falha vira
 * texto no erro, e o cursor dela não anda (a próxima leitura tenta de novo).
 */
function sincronizarMovimentos(carteiras, posicoes, precos, fx, simular) {
  // simular = {desde}: classifica desde outra data sem gravar nem mexer nos
  // cursores (a conferência das regras contra as transações reais).
  var desde = (simular && simular.desde) || _prop('CR_MOV_INICIO') || CR_MOV_INICIO;
  var sim = {}, hoje = {}, porDia = {};
  (posicoes || []).forEach(function (p) {
    var k = _crChave(p.chain, p.token);
    if (p.simbolo && p.simbolo !== '?') sim[k] = p.simbolo;
    if (p.preco_usd != null && fx) hoje[k] = Number(p.preco_usd) * fx;
  });
  (precos || []).forEach(function (p) {
    var k = _crChave(p.chain, p.token), v = _crNum(p.preco_brl);
    if (p.simbolo && !sim[k]) sim[k] = p.simbolo;
    if (v != null) porDia[k + '|' + String(p.data).slice(0, 10)] = v;
  });
  var proprios = _mvProprios();
  var novos = [], falhas = [], salvar = [], lidos = 0;
  carteiras.forEach(function (c) {
    try {
      var r = c.rede === 'SOLANA' ? _mvLerSolana(c, desde, !!simular) : c.rede === 'EVM' ? _mvLerEvm(c, desde, !!simular)
            : c.rede === 'BTC' ? _mvLerBtc(c, desde) : null;
      if (!r) return;
      var faltam = {};
      r.evs.forEach(function (ev) {
        if (ev.chain !== 'solana') return;
        Object.keys(ev.deltas).forEach(function (t) { if (t !== 'nativo' && !sim[_crChave('solana', t)]) faltam[t] = true; });
      });
      var extra = _mvSimbolosSolana(Object.keys(faltam));
      Object.keys(extra).forEach(function (m) { if (extra[m]) sim[_crChave('solana', m)] = extra[m]; });
      var ctx = {
        endereco: c.endereco, fx: fx, minBrl: CR_VALOR_MIN_BRL, proprios: proprios,
        fonte: c.rede === 'EVM' ? 'EVM' : c.rede,
        simbolo: function (chain, token) {
          if (token === 'nativo') return chain === 'solana' ? 'SOL' : chain === 'bitcoin' ? 'BTC' : 'ETH';
          return sim[_crChave(chain, token)] || '';
        },
        preco: function (chain, token, dia) {
          var k = _crChave(chain, token);
          return porDia[k + '|' + dia] != null ? porDia[k + '|' + dia] : hoje[k] != null ? hoje[k] : null;
        }
      };
      r.evs.forEach(function (ev) { novos = novos.concat(_mvClassificar(ev, ctx)); });
      salvar.push(r.salvar);
      lidos += r.evs.length;
    } catch (e) {
      falhas.push(_abrev(c.endereco) + ': ' + (e.message || e));
    }
  });
  if (simular) return { movs: novos, lidos: lidos, erro: falhas.join(' | ') };
  var m = _mvMesclar(_lerObjetos(ABA_CR_MOV, COLS_CR_MOV), novos);
  if (m.novos) _gravarObjetos(ABA_CR_MOV, COLS_CR_MOV, m.todos, COLS_CR_MOV.slice(0, 11), []);
  // O cursor só anda depois de gravar: se a gravação falhar, a próxima leitura pega de novo.
  salvar.forEach(function (f) { f(); });
  return { resumo: lidos + ' transações lidas desde ' + String(desde).slice(0, 10) + ' · ' + m.novos + ' movimentos novos',
           erro: falhas.join(' | ') };
}
