/**
 * Avisos no Telegram (E3-H8).
 *
 * Quatro avisos, todos ligados e desligados em Cadastros › Avisos (aba METAS,
 * tipo AVISO):
 *
 *   1. COMPRA NOVA no cartão, com botões para dizer quem paga. É o que tira o
 *      "o que era isso?" do fim do mês: a mensagem chega no dia seguinte à
 *      compra, quando ainda se lembra. Responder a mensagem com um texto vira a
 *      observação. Por padrão só as que o dicionário não conhece (COMPRAS 1);
 *      COMPRAS 2 avisa todas, 0 desliga.
 *   2. FALHA de sincronização (fatura, cofrinhos, cripto, mercado), uma vez por
 *      erro, e "voltou" quando passa.
 *   3. MUDANÇA DE ZONA de mercado de um ativo (MERCADO, p1), com uma folga de 2
 *      pontos de percentil para um ativo na borda não avisar todo dia.
 *   4. QUEDA FORTE num dia, só de preço, acima de QUEDA % (padrão 10).
 *
 * A REGRA DE UM ESCRITOR POR ABA continua. A decisão tomada no Telegram NÃO vai
 * para o OF_AJUSTES (que é do app): vai para TG_AVISOS, que é deste script. O
 * app lê o TG_AVISOS e aplica a decisão nos ajustes dele (aplicarTelegram, no
 * App.jsx), marcando no ajuste a hora da decisão (coluna tg_em). Daí as regras:
 *   - o Telegram só decide o que o app ainda não decidiu: tocar num botão de
 *     uma compra já classificada no app responde "já está no app como X";
 *   - entre dois toques no Telegram, vale o último (decidido_em mais novo).
 *
 * Recebimento: webhook no mesmo Web App do Pluggy (doPost com ?tg=<token>), e o
 * update_id guardado para um reenvio do Telegram não contar duas vezes. O Web
 * App responde POST com 302, e o Telegram pode tratar isso como falha. Se
 * estadoTelegram() mostrar isso, TG_MODO = POLL troca para getUpdates no
 * poller de 5 min, sem mudar mais nada.
 *
 * Propriedades: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (a H0), TG_WEBHOOK_TOKEN
 * (gerada por configurarTelegram), TG_MODO (WEBHOOK | POLL), TG_INICIO (a data
 * a partir da qual compras são avisadas, gravada na primeira vez).
 */

var ABA_TG_AVISOS  = 'TG_AVISOS';
var COLS_TG_AVISOS = ['tx_id','fingerprint','account_id','mes_ref','data','descricao','valor','parcela',
                      'message_id','enviado_em','dono','obs','ignorada','decidido_em','estado','atualizado_em'];
// estado: ENVIADA (sem decisão), DECIDIDA (pelo Telegram), NO_APP (decidida no app; a mensagem perde os botões)

var TG_PADRAO = { COMPRAS: 1, FALHA: 1, ZONA: 1, QUEDA: 10 };
var TG_CHAVES = ['COMPRAS', 'FALHA', 'ZONA', 'QUEDA'];
var TG_INICIO_DIAS = 3;          // na primeira vez, avisa as compras dos últimos 3 dias
var TG_MAX_POR_SYNC = 15;        // o resto vai no sync seguinte
var TG_MANTER_DIAS = 120;        // TG_AVISOS guarda só isso
var TG_SILENCIO = [22, 7];       // das 22h às 7h a mensagem chega sem som
var TG_ZONA_FOLGA = 2;           // pontos de percentil
var TG_FALHAS = { ultimo_erro: 'Fatura (Pluggy)', invest_erro: 'Cofrinhos', cripto_erro: 'Cripto', mercado_erro: 'Mercado' };
var TG_CASAL = ['Caulin', 'Luanna'];
var TG_DIVIDIDO = 'Dividido';
var TG_APP_URL = 'https://caulinalmeida.github.io/gestao-financeira/';

// ── Formatação (puras) ───────────────────────────────────────────────────────

function _tgEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _tgBRL(v) {
  var n = Number(v) || 0;
  var p = Math.abs(n).toFixed(2).split('.');
  return (n < 0 ? '−' : '') + 'R$ ' + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + p[1];
}

function _tgPct(f) {
  var n = Number(f) * 100;
  return (n < 0 ? '−' : '+') + Math.abs(n).toFixed(1).replace('.', ',') + '%';
}

var TG_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
var TG_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** '2026-12-20' → 'dom 20/12'. */
function _tgDia(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || '');
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return TG_SEMANA[d.getUTCDay()] + ' ' + m[3] + '/' + m[2];
}

/** '2027-01' → 'jan/27'. */
function _tgMes(mes) {
  var m = String(mes || '').match(/^(\d{4})-(\d{2})$/);
  return m ? TG_MESES[+m[2] - 1] + '/' + m[1].slice(2) : '';
}

/** Bytes em UTF-8: o callback_data do Telegram aceita até 64. */
function _tgBytes(s) {
  var n = 0;
  String(s).split('').forEach(function (c) {
    var k = c.charCodeAt(0);
    n += k < 0x80 ? 1 : k < 0x800 ? 2 : (k >= 0xD800 && k <= 0xDFFF) ? 2 : 3;
  });
  return n;
}

/** A mesma limpeza do App.jsx (semSufixoParcela): "LOJA 03/10" → "LOJA". */
function _tgSemSufixo(desc, num, total) {
  var s = String(desc || '').trim();
  num = parseInt(num, 10) || 0; total = parseInt(total, 10) || 0;
  if (!(total > 1) || !(num > 0)) return s;
  return s.replace(new RegExp('\\s*0*' + num + '\\s*/\\s*0*' + total + '\\s*$'), '').trim() || s;
}

// ── Configuração (pura) ──────────────────────────────────────────────────────

/**
 * Os avisos ligados no mês, pela aba METAS (tipo AVISO), com a mesma vigência
 * do app: vale a linha de mes_inicio mais recente que já começou e não terminou.
 */
function _tgConfig(metas, mes) {
  var out = {}, ini = {};
  TG_CHAVES.forEach(function (k) { out[k] = TG_PADRAO[k]; });
  (metas || []).forEach(function (m) {
    if (String(m.tipo || '').trim().toUpperCase() !== 'AVISO') return;
    var k = String(m.chave || '').trim().toUpperCase();
    if (TG_CHAVES.indexOf(k) === -1) return;
    var i = String(m.mes_inicio || '').trim(), f = String(m.mes_fim || '').trim();
    if ((i && i > mes) || (f && f < mes)) return;
    if (ini[k] !== undefined && i < ini[k]) return;
    ini[k] = i;
    out[k] = _numPlanilha(m.valor);
  });
  return out;
}

/** O dicionário que decide dono, como o app (rowToDict + dictDeDono). */
function _tgDictDono(linhas) {
  return (linhas || []).map(function (l) {
    var categoria = String(l[4] || '').trim();
    return { key: _normalizar(l[0]), dono: String(l[1] || '').trim() || (categoria ? '' : 'Caulin') };
  }).filter(function (d) { return d.key && d.dono; });
}

function _tgDonoDoDict(desc, dict) {
  var n = _normalizar(desc);
  for (var i = 0; i < (dict || []).length; i++) if (n.indexOf(dict[i].key) !== -1) return dict[i].dono;
  return '';
}

/** Os botões de dono: o casal, o Dividido e os terceiros da aba PESSOAS. */
function _tgDonos(pessoas) {
  var vistos = {}, out = [];
  ['Caulin', TG_DIVIDIDO, 'Luanna'].concat(pessoas || []).forEach(function (p) {
    p = String(p || '').trim();
    if (!p || vistos[p]) return;
    vistos[p] = true;
    out.push(p);
  });
  return out;
}

function _tgSilencioso(hora) {
  return hora >= TG_SILENCIO[0] || hora < TG_SILENCIO[1];
}

// ── Mensagem da compra (pura) ────────────────────────────────────────────────

function _tgTextoCompra(a, cartao) {
  var linhas = ['💳 <b>' + _tgEsc(a.descricao) + '</b>'];
  var l2 = _tgBRL(a.valor) + ' · ' + _tgDia(a.data);
  if (a.parcela) l2 += ' · ' + _tgEsc(a.parcela);
  linhas.push(l2);
  var l3 = [cartao, a.mes_ref ? 'fatura de ' + _tgMes(a.mes_ref) : ''].filter(Boolean).join(' · ');
  if (l3) linhas.push(_tgEsc(l3));
  linhas.push('');
  if (a.estado === 'NO_APP') linhas.push('✓ classificada no app');
  else if (String(a.ignorada) === 'TRUE') linhas.push('🚫 ignorada' + (a.obs ? ' · 📝 ' + _tgEsc(a.obs) : ''));
  else if (a.dono || a.obs) {
    linhas.push([a.dono ? '✓ <b>' + _tgEsc(a.dono) + '</b>' : '', a.obs ? '📝 ' + _tgEsc(a.obs) : '']
      .filter(Boolean).join(' · '));
  } else linhas.push('<i>Quem paga? Responda esta mensagem para anotar o que é.</i>');
  return linhas.join('\n');
}

/** Teclado da compra. O escolhido ganha ✓. Nome que não cabe no callback fica sem botão. */
function _tgTeclado(a, donos) {
  if (a.estado === 'NO_APP') return { inline_keyboard: [] };
  var ign = String(a.ignorada) === 'TRUE';
  var botoes = [];
  (donos || []).forEach(function (d) {
    var cb = 'd|' + a.tx_id + '|' + d;
    if (_tgBytes(cb) > 64) return;
    botoes.push({ text: (!ign && a.dono === d ? '✓ ' : '') + d, callback_data: cb });
  });
  var linhas = [];
  for (var i = 0; i < botoes.length; i += 3) linhas.push(botoes.slice(i, i + 3));
  linhas.push([{ text: (ign ? '✓ ' : '') + 'Ignorar', callback_data: 'i|' + a.tx_id },
               { text: 'Abrir o app ↗', url: TG_APP_URL }]);
  return { inline_keyboard: linhas };
}

function _tgLerCallback(data) {
  var p = String(data || '').split('|');
  if (p[0] === 'd' && p.length >= 3 && p[1]) return { acao: 'dono', txId: p[1], dono: p.slice(2).join('|') };
  if (p[0] === 'i' && p[1]) return { acao: 'ignorar', txId: p[1] };
  return null;
}

// ── O que avisar (pura) ──────────────────────────────────────────────────────

/** O ajuste do app para uma transação: pelo id, ou pelo fingerprint (o Pluggy troca o id). */
function _tgAjusteDe(ctx, txId, fp) {
  return (ctx.ajustes && ctx.ajustes[txId]) || (fp && ctx.ajustesFp && ctx.ajustesFp[fp]) || null;
}

/** O app já decidiu (dono ou ignorada), e não foi o Telegram? */
function _tgDecididaNoApp(aj) {
  return !!aj && (!!String(aj.dono || '').trim() || String(aj.ignorada).toUpperCase() === 'TRUE') &&
         !String(aj.tg_em || '').trim();
}

/**
 * O plano do sync, sem rede: o que reenviar com id novo, o que limpar (decidida
 * no app) e o que avisar.
 *
 *   ctx.transacoes  as do sync (objetos do _mapearTransacao)
 *   ctx.avisos      as linhas do TG_AVISOS
 *   ctx.ajustes / ajustesFp   OF_AJUSTES tipo TX por ref_id / fingerprint
 *   ctx.dict        _tgDictDono(...)
 *   ctx.modo        COMPRAS: 1 só as que o dicionário não conhece, 2 todas
 *   ctx.inicio / ctx.hoje     'YYYY-MM-DD'
 */
function _tgPlanejarCompras(ctx) {
  var txs = ctx.transacoes || [], avisos = ctx.avisos || [];
  var porId = {}, avisado = {};
  txs.forEach(function (t) { porId[t.pluggy_tx_id] = t; });
  avisos.forEach(function (a) { avisado[a.tx_id] = true; if (a.fingerprint) avisado['fp:' + a.fingerprint] = true; });

  // 1. O Pluggy recriou a transação com outro id (e outra descrição): a mesma
  //    conta, o mesmo valor, até 5 dias de diferença, e ninguém avisado com ela.
  var trocas = [];
  avisos.forEach(function (a) {
    if (porId[a.tx_id] || !a.data || a.data < ctx.inicio) return;
    var ta = new Date(a.data + 'T00:00:00Z').getTime();
    var novo = txs.filter(function (t) {
      return !avisado[t.pluggy_tx_id] && t.account_id === a.account_id &&
             Math.abs(Number(t.valor) - Number(a.valor)) < 0.005 &&
             Math.abs(new Date(t.data + 'T00:00:00Z').getTime() - ta) <= 5 * 86400000;
    })[0];
    if (!novo) return;
    avisado[novo.pluggy_tx_id] = true;
    trocas.push({ aviso: a, tx: novo });
  });

  // 2. Sem decisão no Telegram e já decidida no app (ou pelo dicionário): a mensagem perde os botões.
  var limpar = avisos.filter(function (a) {
    if (a.estado !== 'ENVIADA') return false;
    if (_tgDecididaNoApp(_tgAjusteDe(ctx, a.tx_id, a.fingerprint))) return true;
    return ctx.modo === 1 && !!_tgDonoDoDict(a.descricao, ctx.dict);
  });

  // 3. As novas.
  var novas = txs.filter(function (t) {
    if (t.tipo !== 'COMPRA' || !(Number(t.valor) > 0)) return false;
    if ((parseInt(t.parcela_num, 10) || 0) > 1) return false;          // parcela de compra antiga
    if (!t.data || t.data < ctx.inicio || t.data > ctx.hoje) return false;
    if (avisado[t.pluggy_tx_id] || (t.fingerprint && avisado['fp:' + t.fingerprint])) return false;
    var aj = _tgAjusteDe(ctx, t.pluggy_tx_id, t.fingerprint);
    if (aj && (String(aj.dono || '').trim() || String(aj.ignorada).toUpperCase() === 'TRUE')) return false;
    var desc = _tgSemSufixo(t.descricao, t.parcela_num, t.parcela_total);
    return ctx.modo === 2 || !_tgDonoDoDict(desc, ctx.dict);
  }).sort(function (a, b) { return String(a.data).localeCompare(String(b.data)); });

  return { trocas: trocas, limpar: limpar, novas: novas.slice(0, TG_MAX_POR_SYNC),
           sobra: Math.max(0, novas.length - TG_MAX_POR_SYNC) };
}

/** A linha do TG_AVISOS de uma transação nova (sem message_id ainda). */
function _tgAvisoDe(t) {
  var n = parseInt(t.parcela_num, 10) || 0, tot = parseInt(t.parcela_total, 10) || 0;
  var parcela = tot > 1 ? n + '/' + tot + (t.valor_total ? ' de ' + _tgBRL(t.valor_total) : '') : '';
  return { tx_id: t.pluggy_tx_id, fingerprint: t.fingerprint || '', account_id: t.account_id,
           mes_ref: t.mes_ref || '', data: t.data, descricao: _tgSemSufixo(t.descricao, n, tot),
           valor: String(Number(t.valor) || 0), parcela: parcela, message_id: '', enviado_em: '',
           dono: '', obs: '', ignorada: 'FALSE', decidido_em: '', estado: 'ENVIADA' };
}

// ── O que fazer com um update (pura) ─────────────────────────────────────────

/**
 * Um update do Telegram vira mudanças no TG_AVISOS e chamadas à API.
 *   ctx: { chatId, avisos, ajustes, ajustesFp, donos, cartoes, agora }
 * Devolve { mudou, chamadas: [{metodo, payload}] }. Não toca em rede.
 */
function _tgProcessar(u, ctx) {
  var out = { mudou: false, chamadas: [] };
  var chat = String(ctx.chatId || '');
  var achar = function (f) { for (var i = 0; i < ctx.avisos.length; i++) if (f(ctx.avisos[i])) return ctx.avisos[i]; return null; };
  var editar = function (a) {
    out.chamadas.push({ metodo: 'editMessageText', payload: { chat_id: chat, message_id: Number(a.message_id),
      text: _tgTextoCompra(a, (ctx.cartoes || {})[a.account_id] || ''), parse_mode: 'HTML',
      reply_markup: _tgTeclado(a, ctx.donos) } });
  };

  var cq = u && u.callback_query;
  if (cq) {
    if (!cq.message || String(cq.message.chat.id) !== chat) return out;
    var responder = function (texto) {
      out.chamadas.unshift({ metodo: 'answerCallbackQuery', payload: { callback_query_id: cq.id, text: texto } });
    };
    var c = _tgLerCallback(cq.data);
    var a = c && achar(function (x) { return x.tx_id === c.txId; });
    if (!a) { responder('Não achei essa compra (mais de ' + TG_MANTER_DIAS + ' dias?). Classifique no app.'); return out; }
    var aj = _tgAjusteDe(ctx, a.tx_id, a.fingerprint);
    if (_tgDecididaNoApp(aj)) {
      responder(String(aj.ignorada).toUpperCase() === 'TRUE' ? 'Já está ignorada no app. Mude por lá.'
                                                             : 'Já está no app como ' + aj.dono + '. Mude por lá.');
      if (a.estado !== 'NO_APP') { a.estado = 'NO_APP'; out.mudou = true; editar(a); }
      return out;
    }
    if (c.acao === 'dono') { a.dono = c.dono; a.ignorada = 'FALSE'; responder('✓ ' + c.dono); }
    else { a.ignorada = String(a.ignorada) === 'TRUE' ? 'FALSE' : 'TRUE'; responder(a.ignorada === 'TRUE' ? 'Ignorada' : 'Não ignorada'); }
    a.decidido_em = ctx.agora; a.estado = 'DECIDIDA';
    out.mudou = true;
    editar(a);
    return out;
  }

  var m = u && u.message;
  if (!m || !m.chat || String(m.chat.id) !== chat) return out;
  var texto = String(m.text || '').trim();
  var alvo = m.reply_to_message && achar(function (x) { return String(x.message_id) === String(m.reply_to_message.message_id); });
  if (alvo && texto && texto.charAt(0) !== '/') {
    var ajA = _tgAjusteDe(ctx, alvo.tx_id, alvo.fingerprint);
    if (_tgDecididaNoApp(ajA)) {
      out.chamadas.push({ metodo: 'sendMessage', payload: { chat_id: chat, reply_to_message_id: m.message_id,
        text: 'Essa compra já foi classificada no app. Anote por lá.' } });
      return out;
    }
    alvo.obs = texto.slice(0, 200);
    alvo.decidido_em = ctx.agora; alvo.estado = 'DECIDIDA';
    out.mudou = true;
    editar(alvo);
    out.chamadas.push({ metodo: 'setMessageReaction', payload: { chat_id: chat, message_id: m.message_id,
      reaction: [{ type: 'emoji', emoji: '👌' }] } });
    return out;
  }
  if (/^\/pendentes/.test(texto)) {
    var pend = ctx.avisos.filter(function (x) { return x.estado === 'ENVIADA'; }).slice(-20);
    out.chamadas.push({ metodo: 'sendMessage', payload: { chat_id: chat, parse_mode: 'HTML',
      text: pend.length ? '<b>Sem dono ainda</b>\n' + pend.map(function (x) {
        return _tgDia(x.data) + ' · ' + _tgEsc(x.descricao) + ' · ' + _tgBRL(x.valor);
      }).join('\n') : 'Nada pendente. ✓' } });
    return out;
  }
  out.chamadas.push({ metodo: 'sendMessage', payload: { chat_id: chat,
    text: 'Eu aviso cada compra nova do cartão. Toque em quem paga, ou responda a mensagem da compra ' +
          'com um texto para anotar o que é.\n/pendentes lista as que ainda não têm dono.' } });
  return out;
}

// ── Falhas, zonas e quedas (puras) ───────────────────────────────────────────

/** A assinatura de um erro: sem número, para "3 de 4 carteiras" e a hora não contarem como erro novo. */
function _tgAssinatura(s) {
  return String(s || '').replace(/\d+/g, '#').slice(0, 120);
}

/**
 * Para cada chave de erro presente no status: avisa quando aparece (ou muda) e
 * quando some. `anteriores` é o que já foi avisado ({chave: assinatura}).
 */
function _tgPlanoFalhas(st, anteriores) {
  var estado = {}, msgs = [];
  Object.keys(anteriores || {}).forEach(function (k) { estado[k] = anteriores[k]; });
  Object.keys(TG_FALHAS).forEach(function (k) {
    if (!st || !Object.prototype.hasOwnProperty.call(st, k)) return;
    var erro = String(st[k] || '').trim(), ass = _tgAssinatura(erro), antes = estado[k] || '';
    if (erro && ass !== antes) {
      msgs.push('⚠️ <b>' + TG_FALHAS[k] + '</b> não sincronizou\n' + _tgEsc(erro.slice(0, 300)));
      estado[k] = ass;
    } else if (!erro && antes) {
      msgs.push('✅ <b>' + TG_FALHAS[k] + '</b> voltou a sincronizar');
      delete estado[k];
    }
  });
  return { mensagens: msgs, estado: estado };
}

/** O rótulo da zona de um percentil, igual ao zonaDe do app. */
function _tgZona(p) {
  if (p === null || p === undefined || isNaN(p)) return '';
  if (p >= 90) return 'aquecida';
  if (p <= 10) return 'zona de compra';
  if (p <= 35) return 'barata';
  if (p <= 65) return 'neutra';
  return 'cara';
}

/**
 * Mudança de zona por ativo. Só conta se o percentil estiver a TG_ZONA_FOLGA
 * pontos dentro da zona nova: um ativo em p35/p36 não pode avisar todo dia.
 * Na primeira leitura só guarda.
 */
function _tgPlanoZonas(leituras, anteriores) {
  var estado = {}, msgs = [];
  Object.keys(anteriores || {}).forEach(function (k) { estado[k] = anteriores[k]; });
  (leituras || []).forEach(function (l) {
    var p = l.p1 === '' || l.p1 === null || l.p1 === undefined ? NaN : Number(l.p1);
    var z = _tgZona(p);
    if (!z || !l.ativo) return;
    var antes = estado[l.ativo];
    if (!antes) { estado[l.ativo] = z; return; }
    if (z === antes || _tgZona(p - TG_ZONA_FOLGA) === antes || _tgZona(p + TG_ZONA_FOLGA) === antes) return;
    estado[l.ativo] = z;
    var med = Number(l.mediana);
    msgs.push('🧭 <b>' + _tgEsc(l.ativo) + '</b> mudou de zona: ' + antes + ' → <b>' + z + '</b> (p' + Math.round(p) + ')' +
      (l.mediana !== '' && l.mediana != null && isFinite(med) ? '\nEm dias assim, a mediana em 365 dias foi ' + _tgPct(med) + '.' : ''));
  });
  return { mensagens: msgs, estado: estado };
}

/**
 * A queda do dia, só de preço: a quantidade de agora contra o preço de hoje e
 * o do último dia antes de hoje no CR_PRECOS. Por ativo (símbolo), e só os que
 * pesam ao menos 1% da cripto.
 */
function _tgQuedas(posicoes, precos, hoje, limitePct) {
  var hojeP = {}, antP = {}, antD = {};
  (precos || []).forEach(function (p) {
    if (p.chain === 'fx') return;
    var k = p.chain + ':' + p.token, v = Number(p.preco_brl);
    if (!(v > 0)) return;
    if (p.data === hoje) hojeP[k] = v;
    else if (p.data < hoje && (!antD[k] || p.data > antD[k])) { antD[k] = p.data; antP[k] = v; }
  });
  var porAtivo = {}, total = 0, deltaTotal = 0;
  (posicoes || []).forEach(function (p) {
    var v = _numPlanilha(p.valor_brl), k = p.chain + ':' + p.token;
    if (!(v > 0)) return;
    total += v;
    if (!hojeP[k] || !antP[k]) return;
    var delta = v - v * antP[k] / hojeP[k];
    deltaTotal += delta;
    var s = p.simbolo || '?';
    if (!porAtivo[s]) porAtivo[s] = { simbolo: s, valor: 0, delta: 0 };
    porAtivo[s].valor += v; porAtivo[s].delta += delta;
  });
  var itens = Object.keys(porAtivo).map(function (s) {
    var a = porAtivo[s];
    a.var = a.delta / (a.valor - a.delta);
    return a;
  }).filter(function (a) {
    return a.valor >= total * 0.01 && a.var <= -limitePct / 100;
  }).sort(function (a, b) { return a.var - b.var; });
  return { itens: itens, total: total, delta: deltaTotal, var: total ? deltaTotal / (total - deltaTotal) : 0 };
}

function _tgTextoQuedas(q) {
  return '📉 <b>Queda forte hoje</b>\n' + q.itens.map(function (a) {
    return _tgEsc(a.simbolo) + ' ' + _tgPct(a.var) + ' (' + _tgBRL(a.delta) + ')';
  }).join('\n') + '\nCripto inteira: ' + _tgBRL(q.delta) + ' (' + _tgPct(q.var) + '), só de preço';
}

// ── Rede e planilha ──────────────────────────────────────────────────────────

function _tgPronto() {
  return !!(_prop('TELEGRAM_BOT_TOKEN') && _prop('TELEGRAM_CHAT_ID'));
}

/** Uma chamada à API do bot. O token nunca vai para log nem para retorno. */
function _tgApi(metodo, payload) {
  var r = _crHttp('https://api.telegram.org/bot' + _prop('TELEGRAM_BOT_TOKEN') + '/' + metodo, { payload: payload || {} });
  if (!r.ok) Logger.log('Telegram ' + metodo + ': HTTP ' + r.code + ' ' + JSON.stringify(r.body).slice(0, 200));
  return r;
}

function _tgEnviar(texto, teclado) {
  var hora = Number(Utilities.formatDate(new Date(), FUSO, 'H'));
  var p = { chat_id: _prop('TELEGRAM_CHAT_ID'), text: texto, parse_mode: 'HTML',
            disable_notification: _tgSilencioso(hora), link_preview_options: { is_disabled: true } };
  if (teclado) p.reply_markup = teclado;
  return _tgApi('sendMessage', p);
}

/** Roda um aviso sem deixar o erro dele chegar em quem chamou. */
function _tgSeguro(fn) {
  try { if (_tgPronto()) return fn(); }
  catch (e) { Logger.log('Aviso no Telegram falhou: ' + e); }
  return null;
}

function _tgTrava() {
  var l = LockService.getDocumentLock() || LockService.getUserLock();
  if (!l.tryLock(25 * 1000)) throw new Error('TG_AVISOS ocupado');
  return l;
}

function _tgLerAvisos() { return _lerObjetos(ABA_TG_AVISOS, COLS_TG_AVISOS).filter(function (a) { return a.tx_id; }); }

function _tgGravarAvisos(avisos) {
  _gravarObjetos(ABA_TG_AVISOS, COLS_TG_AVISOS, avisos,
    COLS_TG_AVISOS.filter(function (c) { return c !== 'atualizado_em'; }), []);
}

/** Tudo que o Telegram precisa saber do app: ajustes, dicionário, pessoas, cartões, avisos ligados. */
function _tgConfigAgora() {
  return _tgConfig(_lerObjetos(ABA_METAS, COLS_METAS), Utilities.formatDate(new Date(), FUSO, 'yyyy-MM'));
}

function _tgContexto() {
  var ajustes = {}, ajustesFp = {}, apelidos = {};
  _lerObjetos(ABA_AJUSTES, COLS_AJUSTES).forEach(function (a) {
    var tipo = String(a.tipo || 'TX').toUpperCase();
    if (tipo === 'TX' && a.ref_id) { ajustes[a.ref_id] = a; if (a.fingerprint) ajustesFp[a.fingerprint] = a; }
    if (tipo === 'CARTAO' && a.apelido) apelidos[a.ref_id] = a.apelido;
  });
  var cartoes = {};
  _lerObjetos(ABA_CARTOES, COLS_CARTOES).forEach(function (c) {
    cartoes[c.account_id] = apelidos[c.account_id] || (c.nome + (c.ultimos_digitos ? ' final ' + c.ultimos_digitos : ''));
  });
  var sd = _planilha().getSheetByName('DICIONARIO');
  var dict = sd && sd.getLastRow() > 1 ? _tgDictDono(sd.getRange(2, 1, sd.getLastRow() - 1, 5).getDisplayValues()) : [];
  var pessoas = _lerObjetos(ABA_PESSOAS, COLS_PESSOAS).map(function (p) { return String(p.nome || '').trim(); })
    .filter(function (n) { return n && TG_CASAL.indexOf(n) === -1 && n !== TG_DIVIDIDO; });
  return { ajustes: ajustes, ajustesFp: ajustesFp, cartoes: cartoes, dict: dict, donos: _tgDonos(pessoas),
           config: _tgConfigAgora() };
}

/**
 * Compras novas no Telegram. Chamado pelo sincronizar(), depois de gravar a
 * fatura, num try próprio. Devolve o resumo para o OF_STATUS.
 */
function avisarComprasNovas(transacoes) {
  if (!_tgPronto()) return { telegram_resumo: 'bot não configurado' };
  var ctx = _tgContexto();
  if (!(ctx.config.COMPRAS > 0)) return { telegram_resumo: 'compras: aviso desligado', telegram_erro: '' };

  var props = _props();
  var hoje = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  var inicio = props.getProperty('TG_INICIO');
  if (!inicio) {
    inicio = Utilities.formatDate(new Date(Date.now() - TG_INICIO_DIAS * 86400000), FUSO, 'yyyy-MM-dd');
    props.setProperty('TG_INICIO', inicio);
  }

  var trava = _tgTrava();
  try {
    var avisos = _tgLerAvisos();
    ctx.transacoes = transacoes; ctx.avisos = avisos; ctx.inicio = inicio; ctx.hoje = hoje;
    ctx.modo = ctx.config.COMPRAS >= 2 ? 2 : 1;
    var plano = _tgPlanejarCompras(ctx);

    plano.trocas.forEach(function (t) {
      t.aviso.tx_id = t.tx.pluggy_tx_id; t.aviso.fingerprint = t.tx.fingerprint || '';
      t.aviso.mes_ref = t.tx.mes_ref || t.aviso.mes_ref; t.aviso.data = t.tx.data;
    });
    var chat = _prop('TELEGRAM_CHAT_ID');
    plano.limpar.forEach(function (a) {
      a.estado = 'NO_APP';
      if (a.message_id) _tgApi('editMessageText', { chat_id: chat, message_id: Number(a.message_id),
        text: _tgTextoCompra(a, ctx.cartoes[a.account_id] || ''), parse_mode: 'HTML', reply_markup: _tgTeclado(a, ctx.donos) });
    });

    var enviadas = 0, falhou = '';
    for (var i = 0; i < plano.novas.length; i++) {
      var a = _tgAvisoDe(plano.novas[i]);
      var r = _tgEnviar(_tgTextoCompra(a, ctx.cartoes[a.account_id] || ''), _tgTeclado(a, ctx.donos));
      if (!r.ok) { falhou = _crFalha(r); break; }        // 429 e afins: o resto vai no próximo sync
      a.message_id = String(r.body.result.message_id);
      a.enviado_em = new Date().toISOString();
      avisos.push(a);
      enviadas++;
      Utilities.sleep(350);
    }
    if (!falhou && plano.sobra) _tgEnviar('…e mais ' + plano.sobra + ' compra(s) nova(s). Vão no próximo sync, ou classifique no app.');

    var corte = new Date(Date.now() - TG_MANTER_DIAS * 86400000).toISOString();
    avisos = avisos.filter(function (a) { return !a.enviado_em || a.enviado_em >= corte; });
    if (enviadas || plano.trocas.length || plano.limpar.length || avisos.length !== ctx.avisos.length) _tgGravarAvisos(avisos);

    return { telegram_em: new Date(), telegram_erro: falhou,
             telegram_resumo: enviadas + ' compra(s) avisada(s)' + (plano.limpar.length ? ' · ' + plano.limpar.length + ' resolvida(s) no app' : '') +
                              ' · ' + avisos.filter(function (a) { return a.estado === 'ENVIADA'; }).length + ' sem dono' };
  } finally {
    trava.releaseLock();
  }
}

/** Um update do Telegram (webhook ou getUpdates). Ignora o que já foi visto. */
function _tgAtender(u) {
  if (!u || !u.update_id) return 'vazio';
  var trava = _tgTrava();
  try {
    // Dentro da trava: dois reenvios do mesmo update chegando juntos não passam os dois.
    var props = _props();
    if (!(u.update_id > Number(props.getProperty('TG_ULT_UPDATE') || 0))) return 'repetido';
    props.setProperty('TG_ULT_UPDATE', String(u.update_id));
    var ctx = _tgContexto();
    ctx.chatId = _prop('TELEGRAM_CHAT_ID');
    ctx.avisos = _tgLerAvisos();
    ctx.agora = new Date().toISOString();
    var r = _tgProcessar(u, ctx);
    if (r.mudou) _tgGravarAvisos(ctx.avisos);
    r.chamadas.forEach(function (c) { _tgApi(c.metodo, c.payload); });
    return r.chamadas.length + ' chamada(s)';
  } finally {
    trava.releaseLock();
  }
}

/** O webhook do Telegram: o doPost (Webhook.gs) manda para cá quando a URL tem ?tg=. */
function telegramWebhook(e) {
  var token = _prop('TG_WEBHOOK_TOKEN');
  if (!token || !e || !e.parameter || e.parameter.tg !== token) return _webhookResposta();
  var u = null;
  try { u = JSON.parse(e.postData && e.postData.contents || 'null'); } catch (err) { u = null; }
  try { _tgAtender(u); } catch (err) { Logger.log('Telegram: ' + err); }
  return _webhookResposta();
}

/** TG_MODO = POLL: o poller de 5 min busca os updates em vez do webhook. */
function _tgPoll() {
  if (String(_prop('TG_MODO') || '').toUpperCase() !== 'POLL' || !_tgPronto()) return;
  var offset = Number(_props().getProperty('TG_ULT_UPDATE') || 0) + 1;
  var r = _tgApi('getUpdates', { offset: offset, timeout: 0, allowed_updates: ['message', 'callback_query'] });
  if (!r.ok || !r.body || !r.body.result) return;
  r.body.result.forEach(function (u) { try { _tgAtender(u); } catch (e) { Logger.log('Telegram: ' + e); } });
}

/** Falhas do status que acabou de ser gravado. */
function _tgAvisarFalhas(st) {
  return _tgSeguro(function () {
    if (!(_tgConfigAgora().FALHA > 0)) return;
    var props = _props(), ant = {};
    try { ant = JSON.parse(props.getProperty('TG_FALHAS') || '{}'); } catch (e) { ant = {}; }
    var p = _tgPlanoFalhas(st, ant);
    p.mensagens.forEach(function (m) { _tgEnviar(m); });
    props.setProperty('TG_FALHAS', JSON.stringify(p.estado));
  });
}

/** Zonas de mercado que mudaram. `linhas`: as que o atualizarMercado gravou. */
function _tgAvisarZonas(linhas) {
  return _tgSeguro(function () {
    var props = _props(), ant = {};
    try { ant = JSON.parse(props.getProperty('TG_ZONAS') || '{}'); } catch (e) { ant = {}; }
    var p = _tgPlanoZonas(linhas, ant);
    if (_tgConfigAgora().ZONA > 0) p.mensagens.forEach(function (m) { _tgEnviar(m); });
    props.setProperty('TG_ZONAS', JSON.stringify(p.estado));     // desligado, só acompanha
  });
}

/** A queda do dia, 1× por dia (o gatilho das 23h). */
function _tgAvisarQuedas() {
  return _tgSeguro(function () {
    var limite = _tgConfigAgora().QUEDA;
    var hoje = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd'), props = _props();
    if (!(limite > 0) || props.getProperty('TG_QUEDA_DIA') === hoje) return;
    var q = _tgQuedas(_lerObjetos(ABA_CR_POSICOES, COLS_CR_POSICOES), _lerObjetos(ABA_CR_PRECOS, COLS_CR_PRECOS), hoje, limite);
    if (!q.itens.length) return;
    _tgEnviar(_tgTextoQuedas(q));
    props.setProperty('TG_QUEDA_DIA', hoje);
  });
}

// ── Para rodar pelo clasp ────────────────────────────────────────────────────

/**
 * Liga o recebimento: gera o TG_WEBHOOK_TOKEN e aponta o webhook do bot para o
 * Web App (o mesmo do Pluggy, WEBHOOK_DEPLOY_ID). Com TG_MODO = POLL, desliga o
 * webhook (o getUpdates não funciona com ele ligado).
 */
function configurarTelegram() {
  if (!_tgPronto()) return 'Falta TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID.';
  garantirAbas();
  var props = _props();
  if (String(props.getProperty('TG_MODO') || '').toUpperCase() === 'POLL') {
    var d = _tgApi('deleteWebhook', { drop_pending_updates: false });
    return 'Modo POLL: webhook ' + (d.ok ? 'desligado' : 'NÃO desligado (' + _crFalha(d) + ')') + '. O poller de 5 min lê os toques.';
  }
  var id = props.getProperty('WEBHOOK_DEPLOY_ID');
  if (!id) return 'Falta WEBHOOK_DEPLOY_ID.';
  var token = props.getProperty('TG_WEBHOOK_TOKEN');
  if (!token) { token = Utilities.getUuid().replace(/-/g, ''); props.setProperty('TG_WEBHOOK_TOKEN', token); }
  var r = _tgApi('setWebhook', { url: 'https://script.google.com/macros/s/' + id + '/exec?tg=' + token,
    allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  _tgApi('setMyCommands', { commands: [{ command: 'pendentes', description: 'Compras ainda sem dono' }] });
  return 'setWebhook: ' + (r.ok ? 'ok' : _crFalha(r)) + '\n' + estadoTelegram();
}

/** Como está o bot: o webhook (sem a URL), o último erro de entrega e o TG_AVISOS. */
function estadoTelegram() {
  if (!_tgPronto()) return 'Bot não configurado.';
  var props = _props(), linhas = [];
  linhas.push('modo: ' + (props.getProperty('TG_MODO') || 'WEBHOOK') + ' · avisa compras desde ' + (props.getProperty('TG_INICIO') || '(primeiro sync)'));
  var w = _tgApi('getWebhookInfo', {});
  if (w.ok) {
    var i = w.body.result;
    linhas.push('webhook: ' + (i.url ? 'ligado' : 'desligado') + ' · pendentes ' + i.pending_update_count +
      (i.last_error_message ? ' · último erro ' + Utilities.formatDate(new Date(i.last_error_date * 1000), FUSO, 'dd/MM HH:mm') +
       ': ' + i.last_error_message : ' · sem erro de entrega'));
  }
  var cont = {};
  _tgLerAvisos().forEach(function (a) { cont[a.estado] = (cont[a.estado] || 0) + 1; });
  linhas.push('TG_AVISOS: ' + (Object.keys(cont).map(function (k) { return k + ' ' + cont[k]; }).join(' · ') || 'vazia'));
  return linhas.join('\n');
}

/** Uma mensagem de teste, para conferir que o bot fala. */
function testarTelegram() {
  if (!_tgPronto()) return 'Bot não configurado.';
  var r = _tgEnviar('✅ Gestão Financeira: os avisos estão ligados.');
  return r.ok ? 'enviada' : _crFalha(r);
}
