/**
 * Cripto (épico E3): leitura pública das carteiras e dos preços.
 *
 * Nada aqui precisa de senha de carteira nem de corretora: saldo e histórico de
 * um endereço são públicos na blockchain. O que é privado é QUAIS endereços são
 * do Caulin — por isso eles moram na planilha (aba CRIPTO_CARTEIRAS, escrita
 * pelo app), nunca no repositório, que é público.
 *
 * As chaves das APIs são opcionais e vivem nas Script Properties:
 *   HELIUS_API_KEY     Solana: RPC sem limite apertado, tokens com nome e preço
 *                      (DAS) e transações já interpretadas (swap, stake)
 *   ALCHEMY_API_KEY    Ethereum, Base e Arbitrum: tokens ERC-20 e histórico
 *   COINGECKO_API_KEY  chave "demo": preço em R$ sem cair no limite do público
 *   TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID   os avisos (H8)
 *
 * Sem chave, cada leitura cai num endpoint público equivalente quando existe
 * (RPC público da Solana, publicnode para EVM, mempool.space para BTC). Servem
 * para a sondagem; para o sync diário, o público é instável demais.
 */

var CR_PROGRAMAS_TOKEN = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',   // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'    // Token-2022
];

// Só para EXIBIR na sondagem antes de existir a Helius. A H1 resolve nome e
// preço de qualquer token pela DAS/CoinGecko; isto não é cadastro.
var CR_MINTS_CONHECIDOS = {
  'So11111111111111111111111111111111111111112': 'wSOL',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 'USDC',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 'USDT',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn': 'JitoSOL',
  '5z3EqYQo9HiCEs3R84RCDMu2n7anpDMxRhdK8PSWmrRC': 'PONKE'
};

// As redes EVM que lemos. Um endereço 0x é o mesmo nas três.
var CR_EVM = {
  ethereum: { nativo: 'ETH', alchemy: 'eth-mainnet',  publico: 'https://ethereum-rpc.publicnode.com' },
  base:     { nativo: 'ETH', alchemy: 'base-mainnet', publico: 'https://base-rpc.publicnode.com' },
  arbitrum: { nativo: 'ETH', alchemy: 'arb-mainnet',  publico: 'https://arbitrum-one-rpc.publicnode.com' }
};

/** Endereço encurtado para log: nunca o endereço inteiro numa saída de texto. */
function _abrev(a) {
  a = String(a || '');
  return a.length > 12 ? a.slice(0, 4) + '…' + a.slice(-4) : a;
}

/**
 * Rede pelo FORMATO do endereço. É o que deixa o cadastro pedir só o endereço:
 *   bc1… / 1… / 3…     BTC
 *   0x + 40 hex        EVM (Ethereum, Base, Arbitrum)
 *   base58, 32–44      Solana
 */
function _redeDoEndereco(a) {
  a = String(a || '').trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'EVM';
  if (/^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a)) return 'BTC';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return 'SOLANA';
  return '';
}

/**
 * GET/POST JSON que nunca lança: devolve {ok, code, body, ms, erro}. Uma fonte
 * fora do ar vira uma linha de erro, não derruba a leitura das outras.
 */
function _crHttp(url, opcoes) {
  var t0 = Date.now();
  var o = { muteHttpExceptions: true, followRedirects: true };
  if (opcoes && opcoes.payload !== undefined) {
    o.method = 'post';
    o.contentType = 'application/json';
    o.payload = JSON.stringify(opcoes.payload);
  }
  if (opcoes && opcoes.headers) o.headers = opcoes.headers;
  try {
    var r = UrlFetchApp.fetch(url, o);
    var code = r.getResponseCode();
    var txt = r.getContentText();
    var body = null;
    try { body = JSON.parse(txt); } catch (e) { body = txt.slice(0, 300); }
    return { ok: code >= 200 && code < 300, code: code, body: body, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, code: 0, body: null, ms: Date.now() - t0, erro: String(e.message || e) };
  }
}

/** Resumo de uma resposta que falhou, para log. */
function _crFalha(r) {
  if (r.erro) return r.erro;
  var b = r.body;
  var msg = b;
  if (b && typeof b === 'object') {
    // Cada API embrulha o erro de um jeito: {error:{message}}, {status:{error_message}}, {message}.
    msg = (b.error && (b.error.message || (typeof b.error === 'string' ? b.error : ''))) ||
          (b.status && b.status.error_message) || b.message || JSON.stringify(b);
  }
  return 'HTTP ' + r.code + ' · ' + String(msg).slice(0, 200);
}

/** JSON-RPC: devolve {ok, result, code, erro, ms}. */
function _crRpc(url, metodo, params) {
  var r = _crHttp(url, { payload: { jsonrpc: '2.0', id: 1, method: metodo, params: params || [] } });
  if (r.ok && r.body && r.body.error) {
    return { ok: false, code: r.code, erro: 'RPC ' + (r.body.error.message || JSON.stringify(r.body.error)), ms: r.ms };
  }
  return { ok: r.ok, result: r.ok && r.body ? r.body.result : null, code: r.code,
           erro: r.ok ? null : _crFalha(r), ms: r.ms };
}

function _crUrlSolana() {
  var k = _prop('HELIUS_API_KEY');
  return k ? 'https://mainnet.helius-rpc.com/?api-key=' + k : 'https://api.mainnet-beta.solana.com';
}

function _crUrlEvm(rede) {
  var k = _prop('ALCHEMY_API_KEY');
  var c = CR_EVM[rede];
  return k ? 'https://' + c.alchemy + '.g.alchemy.com/v2/' + k : c.publico;
}

/** Hex de wei (string "0x…") → número em unidades do token. */
function _crHexParaNum(hex, casas) {
  if (!hex || hex === '0x') return 0;
  // parseInt perde precisão acima de 2^53, mas o erro relativo é ~1e-16: para
  // saldo exibido em R$ não importa. Somatório contábil (H6) não passa por aqui.
  return parseInt(hex, 16) / Math.pow(10, casas == null ? 18 : casas);
}

/**
 * Tokens SPL com saldo de um endereço Solana, pelos dois programas de token.
 * Devolve {ok, tokens:[{mint, qtd}], erro}.
 */
function _crSolTokens(endereco) {
  var url = _crUrlSolana();
  var out = [];
  for (var i = 0; i < CR_PROGRAMAS_TOKEN.length; i++) {
    var r = _crRpc(url, 'getTokenAccountsByOwner',
      [endereco, { programId: CR_PROGRAMAS_TOKEN[i] }, { encoding: 'jsonParsed' }]);
    if (!r.ok) return { ok: false, tokens: out, erro: r.erro };
    ((r.result && r.result.value) || []).forEach(function (c) {
      var info = c.account && c.account.data && c.account.data.parsed && c.account.data.parsed.info;
      var qtd = info && info.tokenAmount ? Number(info.tokenAmount.uiAmount || 0) : 0;
      if (qtd > 0) out.push({ mint: info.mint, qtd: qtd });
    });
  }
  return { ok: true, tokens: out };
}

// ═════════════════════════════════════════════════════════════════════════════
// H1 · Saldos das carteiras
// ═════════════════════════════════════════════════════════════════════════════
//
// Uma fonte por rede, escolhida pela sondagem de 22/12/2026:
//   Solana  Helius searchAssets (tokenType fungible + saldo nativo): nome e
//           preço em US$ de cada token numa chamada. O getAssetsByOwner traz NFT
//           de spam na frente e esconde os tokens
//   EVM     Alchemy Portfolio (assets/tokens/by-address): Ethereum, Base e
//           Arbitrum numa chamada, com nome e preço em US$. O spam de airdrop
//           também vem com preço, mas de centavos: CR_VALOR_MIN_BRL o separa
//   BTC     mempool.space, com o preço do CoinGecko
// O câmbio é o implícito do CoinGecko (BTC em R$ ÷ BTC em US$); sem ele, a PTAX.
//
// As funções com _ e sem rede são puras: o QA testa (scripts/qa-apps-script.cjs).

var CR_REDE_ALCHEMY = { 'eth-mainnet': 'ethereum', 'base-mainnet': 'base', 'arb-mainnet': 'arbitrum' };

/** A chave de um token: igual em todas as carteiras. É o ref_id do ajuste TOKEN. */
function _crChave(chain, token) {
  var t = String(token || 'nativo');
  return String(chain || '') + ':' + (/^0x/i.test(t) ? t.toLowerCase() : t);
}

/** Nome de token é texto do autor do token: spam põe link nele. Curto e sem quebra. */
function _crTexto(s, max) {
  return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 40);
}

/** Número finito ou null. */
function _crNum(v) {
  if (v === null || v === undefined || v === '') return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

/**
 * Uma posição. Sem preço, os valores ficam nulos: a posição existe (o app lista
 * em "não avaliados"), só não entra no total.
 */
function _crPosicao(carteira, chain, token, simbolo, nome, qtd, precoUsd, fx, fonte) {
  var p = _crNum(precoUsd);
  var vUsd = p === null ? null : qtd * p;
  return {
    endereco: carteira.endereco, chain: chain, token: /^0x/i.test(token) ? token.toLowerCase() : token,
    simbolo: _crTexto(simbolo, 16) || '?', nome: _crTexto(nome, 40), qtd: qtd,
    preco_usd: p, valor_usd: vUsd === null ? null : Math.round(vUsd * 100) / 100,
    valor_brl: vUsd === null || !fx ? null : Math.round(vUsd * fx * 100) / 100,
    fonte: fonte
  };
}

/** Câmbio US$→R$ implícito no /simple/price do CoinGecko (ids com brl e usd). */
function _crFx(cg) {
  var b = cg && cg.bitcoin;
  return b && b.brl > 0 && b.usd > 0 ? b.brl / b.usd : null;
}

/**
 * Resultado do searchAssets da Helius → posições. `itens` pode juntar páginas;
 * `nativo` é o nativeBalance (lamports e preço do SOL).
 */
function _crPosicoesSolana(carteira, itens, nativo, fx) {
  var out = [];
  if (nativo && nativo.lamports > 0) {
    out.push(_crPosicao(carteira, 'solana', 'nativo', 'SOL', 'Solana', nativo.lamports / 1e9,
      nativo.price_per_sol, fx, 'helius'));
  }
  (itens || []).forEach(function (a) {
    var ti = a && a.token_info;
    if (!ti || !(ti.balance > 0)) return;
    var md = (a.content && a.content.metadata) || {};
    var qtd = ti.balance / Math.pow(10, ti.decimals || 0);
    var pi = ti.price_info;
    out.push(_crPosicao(carteira, 'solana', a.id, ti.symbol || md.symbol, md.name, qtd,
      pi ? pi.price_per_token : null, fx, 'helius'));
  });
  return out;
}

/**
 * Tokens da Portfolio API da Alchemy → posições. Saldo zero sai (a API lista o
 * nativo das três redes mesmo vazio). Token sem `decimals` fica sem preço: sem
 * as casas, a quantidade pode estar errada por ordens de grandeza, e um valor
 * errado no total é pior que um token não avaliado.
 */
function _crPosicoesEvm(carteira, tokens, fx) {
  var out = [];
  (tokens || []).forEach(function (t) {
    var chain = CR_REDE_ALCHEMY[t.network];
    if (!chain || !t.tokenBalance || /^0x0*$/.test(t.tokenBalance)) return;
    var nativo = !t.tokenAddress;
    var md = t.tokenMetadata || {};
    var casas = nativo ? 18 : md.decimals;
    var semCasas = casas === null || casas === undefined;
    var qtd = _crHexParaNum(t.tokenBalance, semCasas ? 18 : casas);
    if (!(qtd > 0)) return;
    var pu = null;
    (t.tokenPrices || []).forEach(function (p) {
      if (String(p.currency).toLowerCase() === 'usd') pu = p.value;
    });
    out.push(_crPosicao(carteira, chain, nativo ? 'nativo' : t.tokenAddress,
      nativo ? 'ETH' : md.symbol, nativo ? 'Ether' : md.name, qtd,
      semCasas ? null : pu, fx, 'alchemy'));
  });
  return out;
}

/** Endereço do mempool.space → posição de BTC (confirmado + mempool). */
function _crPosicaoBtc(carteira, corpo, precoUsd, fx) {
  var cs = (corpo && corpo.chain_stats) || {}, ms = (corpo && corpo.mempool_stats) || {};
  var sats = (cs.funded_txo_sum || 0) - (cs.spent_txo_sum || 0) +
             (ms.funded_txo_sum || 0) - (ms.spent_txo_sum || 0);
  if (!(sats > 0)) return [];
  return [_crPosicao(carteira, 'bitcoin', 'nativo', 'BTC', 'Bitcoin', sats / 1e8, precoUsd, fx, 'coingecko')];
}

/**
 * Substitui as linhas do `dia` de uma aba diária (CR_HIST, CR_PRECOS). Sai do
 * dia o que `substitui(linha)` disser; o resto (outros dias, e as carteiras que
 * falharam hoje) fica. Ordem: dia desc, maior valor primeiro.
 */
function _crMesclarDia(existentes, novas, dia, substitui) {
  var mantidas = (existentes || []).filter(function (l) {
    return l && l.data && !(l.data === dia && substitui(l));
  });
  return mantidas.concat(novas || []).sort(function (a, b) {
    return String(b.data).localeCompare(String(a.data)) ||
           (Number(b.valor_brl || b.preco_brl || 0) - Number(a.valor_brl || a.preco_brl || 0));
  });
}

/** O que vai para o CR_HIST do dia: só posição com valor acima do mínimo. */
function _crLinhasHist(posicoes, dia) {
  return (posicoes || []).filter(function (p) { return p.valor_brl >= CR_VALOR_MIN_BRL; })
    .map(function (p) {
      return { data: dia, endereco: p.endereco, chain: p.chain, token: p.token, simbolo: p.simbolo,
               qtd: p.qtd, valor_brl: p.valor_brl };
    });
}

/**
 * O que vai para o CR_PRECOS do dia: um preço por token que vale alguma coisa
 * em ALGUMA carteira (o mesmo token em duas carteiras é uma linha), mais o
 * câmbio como chain "fx".
 */
function _crLinhasPrecos(posicoes, dia, fx) {
  var vistos = {}, out = [];
  (posicoes || []).forEach(function (p) {
    if (!(p.valor_brl >= CR_VALOR_MIN_BRL) || p.preco_usd === null) return;
    var k = _crChave(p.chain, p.token);
    if (vistos[k]) return;
    vistos[k] = true;
    out.push({ data: dia, chain: p.chain, token: p.token, simbolo: p.simbolo, preco_usd: p.preco_usd,
               preco_brl: fx ? p.preco_usd * fx : null, fonte: p.fonte });
  });
  if (fx) out.push({ data: dia, chain: 'fx', token: 'USDBRL', simbolo: 'USD', preco_usd: 1,
                     preco_brl: fx, fonte: 'coingecko' });
  return out;
}

/** Número em texto para a planilha, sem perder casas: "2.09e-8", "13003.379529415". */
function _crTxtNum(v) {
  return v === null || v === undefined || v === '' ? '' : String(v);
}

// ── Leitura (rede) ───────────────────────────────────────────────────────────

/**
 * Lista passada pelo `clasp run --params` (array ou JSON), para testar antes de
 * a aba existir sem escrever nela: CRIPTO_CARTEIRAS é do app. null = usar a aba.
 */
function _crCarteirasParam(lista) {
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch (e) { lista = null; } }
  if (!lista || !lista.length || !lista[0] || typeof lista[0] !== 'object' || Array.isArray(lista[0])) return null;
  return lista.map(function (c) {
    var e = String(c.endereco || '').trim();
    return { endereco: e, rede: String(c.rede || '').toUpperCase() || _redeDoEndereco(e),
             caixa: c.caixa || '', rotulo: c.rotulo || '' };
  });
}

/** As carteiras ATIVAS da aba CRIPTO_CARTEIRAS, com a rede deduzida se faltar. */
function _carteirasDaAba() {
  var s = SpreadsheetApp.getActive().getSheetByName(ABA_CR_CARTEIRAS);
  if (!s || s.getLastRow() < 2) return [];
  return s.getRange(2, 1, s.getLastRow() - 1, COLS_CR_CARTEIRAS.length).getDisplayValues()
    .filter(function (l) { return String(l[0]).trim() && String(l[4]).trim().toUpperCase() !== 'NAO'; })
    .map(function (l) {
      var e = String(l[0]).trim();
      return { endereco: e, rede: String(l[1]).trim().toUpperCase() || _redeDoEndereco(e),
               caixa: l[2], rotulo: l[3] };
    });
}

function _crLerSolana(carteira, fx) {
  if (!_prop('HELIUS_API_KEY')) throw new Error('sem HELIUS_API_KEY');
  var itens = [], nativo = null;
  for (var pg = 1; pg <= 5; pg++) {
    var r = _crRpc(_crUrlSolana(), 'searchAssets', { ownerAddress: carteira.endereco, tokenType: 'fungible',
      page: pg, limit: 100, displayOptions: { showNativeBalance: true } });
    if (!r.ok) throw new Error('Helius: ' + r.erro);
    var res = r.result || {};
    if (pg === 1) nativo = res.nativeBalance || null;
    itens = itens.concat(res.items || []);
    if ((res.items || []).length < 100) break;
  }
  return _crPosicoesSolana(carteira, itens, nativo, fx);
}

function _crLerEvm(carteira, fx) {
  var k = _prop('ALCHEMY_API_KEY');
  if (!k) throw new Error('sem ALCHEMY_API_KEY');
  var tokens = [], pageKey = null;
  for (var pg = 0; pg < 5; pg++) {
    var corpo = { addresses: [{ address: carteira.endereco, networks: Object.keys(CR_REDE_ALCHEMY) }],
                  withMetadata: true, withPrices: true, includeNativeTokens: true };
    if (pageKey) corpo.pageKey = pageKey;
    var r = _crHttp('https://api.g.alchemy.com/data/v1/' + k + '/assets/tokens/by-address', { payload: corpo });
    if (!r.ok) throw new Error('Alchemy: ' + _crFalha(r));
    var d = (r.body && r.body.data) || {};
    tokens = tokens.concat(d.tokens || []);
    pageKey = d.pageKey;
    if (!pageKey) break;
  }
  return _crPosicoesEvm(carteira, tokens, fx);
}

function _crLerBtc(carteira, precoBtcUsd, fx) {
  var r = _crHttp('https://mempool.space/api/address/' + carteira.endereco);
  if (!r.ok) throw new Error('mempool.space: ' + _crFalha(r));
  return _crPosicaoBtc(carteira, r.body, precoBtcUsd, fx);
}

/** Câmbio e preço do BTC. CoinGecko; sem ele, câmbio pela PTAX e BTC sem preço. */
function _crCotacoes() {
  var k = _prop('COINGECKO_API_KEY');
  var r = _crHttp('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl,usd' +
                  (k ? '&x_cg_demo_api_key=' + k : ''));
  var fx = r.ok ? _crFx(r.body) : null;
  if (fx) return { fx: fx, btcUsd: r.body.bitcoin.usd, aviso: '' };
  var hoje = new Date(), semana = new Date(hoje.getTime() - 7 * 864e5);
  var mdY = function (d) { return Utilities.formatDate(d, FUSO, 'MM-dd-yyyy'); };
  var pt = _crHttp("https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(" +
    "dataInicial=@i,dataFinalCotacao=@f)?@i='" + mdY(semana) + "'&@f='" + mdY(hoje) +
    "'&$format=json&$select=cotacaoVenda");
  var v = pt.ok && pt.body.value && pt.body.value[pt.body.value.length - 1];
  return { fx: v ? Number(v.cotacaoVenda) : null, btcUsd: null,
           aviso: 'CoinGecko ' + _crFalha(r) + (v ? ' · câmbio pela PTAX, BTC sem preço' : ' · sem câmbio') };
}

// ── Gravação ─────────────────────────────────────────────────────────────────

/**
 * Lê todas as carteiras ativas e grava CR_POSICOES, CR_HIST e CR_PRECOS.
 * Devolve {resumo, erro}: uma carteira que falha não derruba as outras, vira
 * texto no erro, e a foto anterior dela fica no CR_POSICOES. LANÇA só se não
 * houver câmbio (sem ele nenhum valor em R$ faz sentido): quem chama isola.
 */
function sincronizarCripto(lista) {
  var carteiras = _crCarteirasParam(lista) || _carteirasDaAba();
  if (!carteiras.length) return { resumo: 'nenhuma carteira ativa em ' + ABA_CR_CARTEIRAS, erro: '' };

  var cot = _crCotacoes();
  if (!cot.fx) throw new Error('sem câmbio US$→R$: ' + cot.aviso);

  var anteriores = {};
  _lerObjetos(ABA_CR_POSICOES, COLS_CR_POSICOES).forEach(function (p) {
    (anteriores[p.endereco] = anteriores[p.endereco] || []).push(p);
  });

  var agora = new Date().toISOString();
  var dia = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  var novas = [], mantidas = [], lidas = {}, falhas = [];
  carteiras.forEach(function (c) {
    try {
      var ps = c.rede === 'SOLANA' ? _crLerSolana(c, cot.fx)
             : c.rede === 'EVM' ? _crLerEvm(c, cot.fx)
             : c.rede === 'BTC' ? _crLerBtc(c, cot.btcUsd, cot.fx)
             : null;
      if (!ps) throw new Error('rede não reconhecida (' + (c.rede || 'vazia') + ')');
      ps.forEach(function (p) { p.lido_em = agora; });
      novas = novas.concat(ps);
      lidas[c.endereco] = true;
    } catch (e) {
      falhas.push((c.rotulo || c.caixa || '') + ' ' + _abrev(c.endereco) + ': ' + (e.message || e));
      mantidas = mantidas.concat(anteriores[c.endereco] || []);
    }
  });

  var linhaPos = function (p) {
    var o = {};
    COLS_CR_POSICOES.forEach(function (k) { o[k] = p[k]; });
    o.qtd = _crTxtNum(p.qtd); o.preco_usd = _crTxtNum(p.preco_usd);
    return o;
  };
  // A foto anterior volta como veio da planilha (texto exibido), já no formato.
  var fotos = novas.map(linhaPos).concat(mantidas.map(function (p) {
    p.valor_usd = _numPlanilha(p.valor_usd) || null;
    p.valor_brl = _numPlanilha(p.valor_brl) || null;
    return p;
  })).sort(function (a, b) {
    return String(a.endereco).localeCompare(String(b.endereco)) || (Number(b.valor_brl) - Number(a.valor_brl));
  });
  _gravarObjetos(ABA_CR_POSICOES, COLS_CR_POSICOES, fotos,
    ['endereco', 'chain', 'token', 'qtd', 'preco_usd', 'lido_em'], ['valor_usd', 'valor_brl']);

  var hist = _lerObjetos(ABA_CR_HIST, COLS_CR_HIST);
  hist.forEach(function (h) { h.valor_brl = _numPlanilha(h.valor_brl); });
  var histNovo = _crMesclarDia(hist, _crLinhasHist(novas, dia).map(function (h) {
    h.qtd = _crTxtNum(h.qtd); return h;
  }), dia, function (l) { return lidas[l.endereco]; });
  _gravarObjetos(ABA_CR_HIST, COLS_CR_HIST, histNovo, ['data', 'endereco', 'chain', 'token', 'qtd'], ['valor_brl']);

  var precosHoje = _crLinhasPrecos(novas, dia, cot.fx).map(function (p) {
    p.preco_usd = _crTxtNum(p.preco_usd); p.preco_brl = _crTxtNum(p.preco_brl); return p;
  });
  var chavesHoje = {};
  precosHoje.forEach(function (p) { chavesHoje[_crChave(p.chain, p.token)] = true; });
  var precos = _lerObjetos(ABA_CR_PRECOS, COLS_CR_PRECOS);
  var precosNovo = _crMesclarDia(precos, precosHoje, dia, function (l) {
    return chavesHoje[_crChave(l.chain, l.token)];
  });
  _gravarObjetos(ABA_CR_PRECOS, COLS_CR_PRECOS, precosNovo,
    ['data', 'chain', 'token', 'preco_usd', 'preco_brl'], []);

  // Os movimentos (H7): num try próprio, como a cripto no sync. Uma falha
  // aqui não perde a foto das posições, que já foi gravada.
  var mov = { resumo: '', erro: '' };
  try {
    mov = sincronizarMovimentos(carteiras, novas, precosNovo, cot.fx);
  } catch (e) {
    mov.erro = String(e.message || e);
  }

  var total = novas.reduce(function (s, p) {
    return s + (p.valor_brl >= CR_VALOR_MIN_BRL ? p.valor_brl : 0);
  }, 0);
  var semPreco = novas.filter(function (p) { return p.valor_brl === null; }).length;
  return {
    resumo: Object.keys(lidas).length + ' de ' + carteiras.length + ' carteira(s) · R$ ' + total.toFixed(2) +
            ' · ' + novas.length + ' posições (' + semPreco + ' sem preço) · US$ 1 = R$ ' + cot.fx.toFixed(4) +
            (mov.resumo ? ' · ' + mov.resumo : ''),
    erro: falhas.concat(cot.aviso ? [cot.aviso] : [], mov.erro ? ['movimentos: ' + mov.erro] : []).join(' | ')
  };
}

/** Grava o resultado (ou o erro) da cripto no OF_STATUS. Para o sync e o gatilho. */
function _crStatus(fn) {
  try {
    var r = fn();
    return { cripto_sync: new Date(), cripto_resumo: r.resumo, cripto_erro: r.erro || '' };
  } catch (e) {
    Logger.log('Aviso: cripto não sincronizou: ' + e);
    return { cripto_erro: String(e && e.message ? e.message : e), cripto_erro_em: new Date() };
  }
}

/**
 * Só a cripto, na hora, sem mexer na fatura. É o que o gatilho das 23h roda
 * (a foto de fim de dia do CR_HIST) e o que se usa pelo `clasp run`.
 */
function sincronizarCriptoAgora(lista) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return 'ocupado';
  try {
    garantirAbas();
    var st = _crStatus(function () { return sincronizarCripto(lista); });
    statusGravar(st);
    _tgAvisarFalhas(st);
    return st.cripto_resumo ? st.cripto_resumo + (st.cripto_erro ? '\n⚠️ ' + st.cripto_erro : '')
                            : '❌ ' + st.cripto_erro;
  } finally {
    lock.releaseLock();
  }
}
