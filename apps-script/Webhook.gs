/**
 * Receptor do webhook do Pluggy.
 *
 * O Pluggy visita o banco ~1×/dia sozinho (00h25, medido em dez/2026) e quando
 * o usuário pede "Atualizar" no Passport. Sem webhook, o nosso sync adivinha a
 * hora; com ele, o Pluggy avisa e o sync roda até 5 min depois.
 *
 * Desenho, e por quê:
 *
 *   - NÃO sincroniza aqui dentro. O sync leva dezenas de segundos; o Pluggy
 *     espera resposta rápida e reenviaria. O doPost só deixa um pedido, e o
 *     poller de 5 min (verificarPedidoSync) faz o resto.
 *
 *   - O pedido vai para as PROPRIEDADES do script, não para OF_STATUS.
 *     statusGravar() lê e reescreve a aba inteira; um webhook chegando no meio
 *     de um sync perderia uma das duas escritas. Propriedade é gravada sozinha.
 *
 *   - Token na URL (?k=...). O Apps Script não expõe os cabeçalhos da
 *     requisição, então a assinatura X-Pluggy-Signature não tem como ser
 *     conferida. O token mora em WEBHOOK_TOKEN (propriedade) e só na URL
 *     cadastrada no Dashboard do Pluggy, nunca no repositório. Sem ele, a
 *     chamada é ignorada em silêncio.
 *
 *   - O Web App do Apps Script responde POST com 302. O doPost JÁ rodou quando
 *     o 302 sai, mas o Pluggy pode contar como falha e reenviar. Reenvio é
 *     inofensivo: vira o mesmo pedido. historicoWebhook() mostra se acontece.
 */

var WEBHOOK_LOG_MAX = 30;

function doPost(e) {
  // E3-H8: o mesmo Web App recebe o Telegram, com o token dele (?tg=).
  if (e && e.parameter && e.parameter.tg !== undefined) return telegramWebhook(e);
  var props = _props();
  var token = props.getProperty('WEBHOOK_TOKEN');
  var recebido = e && e.parameter ? e.parameter.k : '';
  if (!token || recebido !== token) return _webhookResposta();

  var corpo = {};
  try { corpo = JSON.parse(e.postData && e.postData.contents || '{}'); } catch (err) { corpo = {}; }

  var evento = String(corpo.event || '?');
  var itemId = String(corpo.itemId || (corpo.item && corpo.item.id) || corpo.id || '');
  var agora = new Date().toISOString();

  // SEM filtro por item. Medido em 22/12/2026: o webhook trouxe o item com o
  // ID do lado do Passport (4c3f71f1…), não o que a nossa aplicação usa no sync
  // (PLUGGY_ITEM_IDS, 3968198b…). Os dois são a MESMA conexão, atualizada no
  // mesmo minuto. Comparar com PLUGGY_ITEM_IDS descartava o aviso certo. O
  // webhook só vem de conexões autorizadas à nossa aplicação, e o token garante
  // que é o Pluggy chamando; qualquer item/updated vale um sync.
  var pede = evento === 'item/updated' || evento === 'transactions/created' ||
             evento === 'transactions/updated';

  if (pede) props.setProperty('WEBHOOK_PEDIDO', agora);

  var log = [];
  try { log = JSON.parse(props.getProperty('WEBHOOK_LOG') || '[]'); } catch (err) { log = []; }
  log.push({ em: agora, evento: evento, item: itemId.slice(0, 8), pediu: pede });
  props.setProperty('WEBHOOK_LOG', JSON.stringify(log.slice(-WEBHOOK_LOG_MAX)));

  return _webhookResposta();
}

function _webhookResposta() {
  return ContentService.createTextOutput('ok').setMimeType(ContentService.MimeType.TEXT);
}

/**
 * Consome o pedido deixado pelo webhook. Chamado pelo poller de 5 min.
 * Devolve true se havia pedido recente (até 30 min, como o pedido do app).
 */
function _consumirPedidoWebhook() {
  var props = _props();
  var pedido = props.getProperty('WEBHOOK_PEDIDO');
  if (!pedido) return false;
  props.deleteProperty('WEBHOOK_PEDIDO');
  var idadeMin = (new Date() - new Date(pedido)) / 60000;
  return !isNaN(idadeMin) && idadeMin <= 30;
}

/**
 * Gera o token (se ainda não houver) e devolve a URL para cadastrar no
 * Dashboard do Pluggy.
 *
 * A URL sai do ID da implantação guardado em WEBHOOK_DEPLOY_ID, não de
 * ScriptApp.getService().getUrl(): chamado pelo `clasp run`, ele devolveu o ID
 * de OUTRA implantação. O ID certo é o de `clasp list-deployments`.
 *
 * ATENÇÃO: `clasp push` só atualiza o HEAD. O Web App roda a versão fixa da
 * implantação; mudou este arquivo, rode `clasp update-deployment <id>`.
 */
function configurarWebhook() {
  var props = _props();
  var token = props.getProperty('WEBHOOK_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('WEBHOOK_TOKEN', token);
  }
  var id = props.getProperty('WEBHOOK_DEPLOY_ID');
  if (!id) return 'Falta a propriedade WEBHOOK_DEPLOY_ID (ID de clasp list-deployments).';
  return 'https://script.google.com/macros/s/' + id + '/exec?k=' + token;
}

/** O que chegou do Pluggy, mais recente por último. */
function historicoWebhook() {
  var log = [];
  try { log = JSON.parse(_props().getProperty('WEBHOOK_LOG') || '[]'); } catch (err) { log = []; }
  if (!log.length) return 'Nenhum webhook recebido ainda.';
  return log.map(function (l) {
    return Utilities.formatDate(new Date(l.em), 'America/Sao_Paulo', 'dd/MM HH:mm:ss') +
      '  ' + l.evento + '  item ' + l.item + (l.pediu ? '  → sync pedido' : '');
  }).join('\n');
}
