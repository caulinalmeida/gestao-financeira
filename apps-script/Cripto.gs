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
