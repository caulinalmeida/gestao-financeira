/**
 * E3-H7 · Sondagem: o que as fontes devolvem de TRANSAÇÕES das carteiras.
 * Só lê. A saída não tem endereço nem assinatura inteira (só abreviados).
 *
 *   clasp run sondarMovimentos
 */
function sondarMovimentos() {
  var out = [];
  var todas = _carteirasDaAba();
  var vistos = {};
  todas.forEach(function (c) {
    if (vistos[c.rede]) return;   // uma carteira por rede basta para ver o formato
    vistos[c.rede] = true;
    try {
      if (c.rede === 'SOLANA') {
        var k = _prop('HELIUS_API_KEY');
        var r = _crHttp('https://api-mainnet.helius-rpc.com/v0/addresses/' + c.endereco + '/transactions?api-key=' + k + '&limit=5');
        if (!r.ok) { out.push('SOL: ' + _crFalha(r)); return; }
        out.push('SOL: ' + r.body.length + ' tx');
        r.body.slice(0, 5).forEach(function (t) {
          var meu = (t.accountData || []).filter(function (a) { return a.account === c.endereco; })[0];
          var tok = [];
          (t.accountData || []).forEach(function (a) {
            (a.tokenBalanceChanges || []).forEach(function (b) {
              if (b.userAccount === c.endereco) tok.push(_abrev(b.mint) + ' ' + b.rawTokenAmount.tokenAmount + 'e-' + b.rawTokenAmount.decimals);
            });
          });
          out.push('  ' + new Date(t.timestamp * 1000).toISOString().slice(0, 16) + ' ' + t.type + ' / ' + t.source +
            ' · fee ' + t.fee + ' · nativo ' + (meu ? meu.nativeBalanceChange : '—') + ' · tokens [' + tok.join(', ') + ']' +
            ' · keys ' + Object.keys(t).join(','));
        });
      } else if (c.rede === 'EVM') {
        Object.keys(CR_EVM).forEach(function (rede) {
          ['fromAddress', 'toAddress'].forEach(function (lado) {
            var p = { fromBlock: '0x0', category: ['external', 'erc20'], withMetadata: true, excludeZeroValue: true,
                      maxCount: '0x3', order: 'desc' };
            p[lado] = c.endereco;
            var r = _crRpc(_crUrlEvm(rede), 'alchemy_getAssetTransfers', [p]);
            if (!r.ok) { out.push('EVM ' + rede + ' ' + lado + ': ' + r.erro); return; }
            (r.result.transfers || []).forEach(function (t) {
              out.push('  EVM ' + rede + ' ' + lado + ' ' + (t.metadata && t.metadata.blockTimestamp || '').slice(0, 16) + ' ' +
                t.category + ' ' + t.asset + ' ' + t.value + ' · contrato ' + _abrev(t.rawContract && t.rawContract.address) +
                ' · hash ' + _abrev(t.hash) + ' · bloco ' + parseInt(t.blockNum, 16));
            });
          });
        });
      } else if (c.rede === 'BTC') {
        var b = _crHttp('https://mempool.space/api/address/' + c.endereco + '/txs');
        if (!b.ok) { out.push('BTC: ' + _crFalha(b)); return; }
        out.push('BTC: ' + b.body.length + ' tx');
        b.body.slice(0, 3).forEach(function (t) {
          var ent = 0, sai = 0;
          t.vout.forEach(function (v) { if (v.scriptpubkey_address === c.endereco) ent += v.value; });
          t.vin.forEach(function (v) { if (v.prevout && v.prevout.scriptpubkey_address === c.endereco) sai += v.prevout.value; });
          out.push('  ' + (t.status.block_time ? new Date(t.status.block_time * 1000).toISOString().slice(0, 16) : 'mempool') +
            ' entra ' + ent + ' sai ' + sai + ' fee ' + t.fee + ' · vin ' + t.vin.length + ' vout ' + t.vout.length);
        });
      }
    } catch (e) {
      out.push(c.rede + ': ' + e);
    }
  });
  return out.join('\n');
}

/**
 * As regras da H7 contra as transações reais, desde outra data, sem gravar.
 * A saída tem tipo, ativo, quantidade, valor e a observação: nada de endereço.
 *   clasp run simularMovimentos --params '["2025-08-01T00:00:00Z"]'
 */
function simularMovimentos(desde) {
  var carteiras = _carteirasDaAba();
  var cot = _crCotacoes();
  var pos = _lerObjetos(ABA_CR_POSICOES, COLS_CR_POSICOES);
  var precos = _lerObjetos(ABA_CR_PRECOS, COLS_CR_PRECOS);
  var r = sincronizarMovimentos(carteiras, pos, precos, cot.fx, { desde: desde || '2025-08-01T00:00:00Z' });
  return [r.lidos + ' transações · ' + r.movs.length + ' movimentos' + (r.erro ? ' · ⚠️ ' + r.erro : '')]
    .concat(r.movs.map(function (m) {
      return m.data.slice(0, 16) + ' ' + m.fonte + ' ' + m.tipo + ' ' + m.ativo + ' ' + Number(m.qtd).toPrecision(5) +
        ' R$ ' + (m.valor_brl || '—') + ' · ' + m.obs;
    })).join('\n');
}
