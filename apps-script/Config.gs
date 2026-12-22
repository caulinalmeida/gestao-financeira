/**
 * Configuração central do sincronizador Pluggy → Google Sheets.
 *
 * As credenciais NUNCA ficam neste arquivo (ele é versionado no Git).
 * Elas vivem em Propriedades do Script:
 *   Extensões → Apps Script → ⚙ Configurações do projeto → Propriedades do script
 *
 *   PLUGGY_CLIENT_ID       (obrigatório)
 *   PLUGGY_CLIENT_SECRET   (obrigatório)
 *   PLUGGY_ITEM_IDS        (opcional — só se a descoberta automática falhar;
 *                           IDs separados por vírgula)
 */

var PLUGGY_API = 'https://api.pluggy.ai';

// Nomes das abas. OF_* são as abas novas do Open Finance.
var ABA_TRANSACOES = 'OF_TRANSACOES';
var ABA_CARTOES    = 'OF_CARTOES';
var ABA_FATURAS    = 'OF_FATURAS';
var ABA_STATUS     = 'OF_STATUS';
var ABA_AJUSTES    = 'OF_AJUSTES';

// Janela de sincronização. Larga de propósito: parcelas futuras e transações
// que passam de PENDING para POSTED aparecem fora dos últimos dias, e é isso
// que nos permite dispensar webhook.
// 210 e não 120: com 120, a janela começava no meio de abril e a fatura de
// maio (que fecha 03/05 e cobre compras desde 03/04) nascia cortada — faltavam
// R$ 3.622 só por causa da borda. Como o mês mais antigo da janela é SEMPRE
// parcial, o jeito de ter meses fechados confiáveis é a janela alcançar mais
// para trás do que os meses que se quer conferir.
var JANELA_DIAS_ATRAS = 210;
var JANELA_DIAS_FRENTE = 90;

/**
 * Piso do histórico: nenhum mês anterior a este é gravado ou preservado.
 *
 * Existe porque a janela de sync alcança 210 dias para trás. Sem o piso, todo
 * sync ressuscitaria os meses que limparHistorico() acabou de apagar — a
 * limpeza duraria até a próxima execução do gatilho.
 *
 * O piso NÃO corta o futuro: parcelas agendadas para 2027 continuam entrando,
 * porque são elas que fazem a aba Parcelas projetar.
 *
 * '' (vazio) desliga o piso e volta a guardar todo o histórico.
 */
var MES_MINIMO = '2026-08';

/**
 * Normaliza o que está na célula de mês para 'ANO-MÊS', ou '' se não der.
 *
 * `getValues()` não devolve só texto: uma célula com "2026-08" pode ter sido
 * interpretada pelo Sheets como DATA, e aí chega como objeto Date. As duas
 * formas viram a mesma string no log, então o bug fica invisível — foi o que
 * fez a primeira simulação de limpeza marcar 100% das linhas como ilegíveis.
 *
 * Nos getters locais e não nos UTC de propósito: o Apps Script constrói a Date
 * no fuso da planilha, então getMonth() já devolve o mês que aparece na tela.
 * Com getUTCMonth(), um fuso negativo como o nosso jogaria 01/08 00:00 para
 * 31/07 e o mês mudaria — justamente numa operação que apaga linhas.
 */
function _mesRefTexto(bruto) {
  // toString e não instanceof: o QA carrega os .gs num sandbox com outro realm,
  // onde `instanceof Date` é falso para uma Date legítima.
  var ehData = Object.prototype.toString.call(bruto) === '[object Date]';
  if (ehData && !isNaN(bruto.getTime())) {
    var mm = bruto.getMonth() + 1;
    return bruto.getFullYear() + '-' + (mm < 10 ? '0' : '') + mm;
  }
  var s = String(bruto == null ? '' : bruto).trim();
  return /^\d{4}-\d{2}$/.test(s) ? s : '';
}

/** true se `mesRef` é anterior ao piso. Formato ANO-MÊS ordena como texto. */
function _antesDoPiso(mesRef) {
  if (!MES_MINIMO) return false;
  var m = _mesRefTexto(mesRef);
  if (!m) return false;                         // não entendeu: preserva
  return m < MES_MINIMO;
}

// Cabeçalhos. A ORDEM É CONTRATO — o App.jsx lê por posição de coluna.
// `tipo`: COMPRA | PAGAMENTO | ESTORNO. O banco não soma o pagamento da fatura
// no total, então o app precisa distinguir para bater o valor.
var COLS_TRANSACOES = [
  'pluggy_tx_id','account_id','mes_ref','origem_mes','tipo','data','descricao','valor',
  'status','bill_id','parcela_num','parcela_total','valor_total','data_compra',
  'fingerprint','atualizado_em'
];

var COLS_CARTOES = [
  'account_id','item_id','nome','ultimos_digitos','limite',
  'fechamento','vencimento','atualizado_em'
];

// Total oficial da fatura segundo o banco. Guardar isso permite ao app mostrar
// "confere ✅" ou "difere R$ X ⚠️" por cartão/mês — descobrimos com dados reais
// que o Pluggy pode entregar menos transações do que o total da fatura em meses
// antigos, e sem esse confronto o erro passaria despercebido.
var COLS_FATURAS = [
  'account_id','mes_ref','vencimento','fechamento','total_banco','atualizado_em'
];

var COLS_STATUS = ['chave','valor'];

// OF_AJUSTES é a ÚNICA aba OF_* escrita pelo app, não por este script. Mas o
// app só sabe fazer clear/append — não sabe criar aba. Se ela não existir, a
// leitura do app falha e as decisões do usuário não têm onde ser gravadas.
// Por isso o script garante o cabeçalho aqui e nunca mais toca no conteúdo.
var COLS_AJUSTES = [
  'tipo','ref_id','dono','classificacao','obs','ignorada',
  'mes_ref_override','apelido','fingerprint',
  // E3-H8: a hora da decisão do Telegram que o app aplicou (TG_AVISOS.decidido_em).
  // Vazio = decidido no app. É o que deixa um segundo toque no Telegram valer.
  'tg_em'
];

// Terceiros que usam o cartão do casal. Cadastro, para o mesmo nome escrito de
// duas formas não virar duas pessoas nos totais. Escrita pelo app.
var ABA_PESSOAS  = 'PESSOAS';
var COLS_PESSOAS = ['nome'];

// O que já foi marcado como pago no checklist. A chave é derivada do conteúdo
// da linha, não do id — contas e investimentos recebem id novo a cada
// carregamento, então persistir por id não sobreviveria ao F5. Escrita pelo app.
var ABA_PAGO  = 'CHECKLIST_PAGO';
var COLS_PAGO = ['mes_ref','chave'];

// Parâmetros do orçamento (épico Metas e Reserva): a regra de divisão do mês,
// os tetos por categoria, as fases do aporte e a meta da reserva. Moram na
// planilha, não no código, porque o repositório é público. Escrita pelo app.
//   tipo  REGRA (chave NEC|DES|INV, valor em %) · TETO (chave = categoria, R$)
//         APORTE (chave MENSAL, R$) · META (chave RESERVA, R$)
//   mes_inicio/mes_fim  'ANO-MÊS'; vazio = sem limite daquele lado
// NÃO entra na limpeza de histórico (Limpeza.gs): é configuração, não dado do
// mês, e uma fase iniciada antes do piso continua valendo.
var ABA_METAS  = 'METAS';
var COLS_METAS = ['tipo','chave','valor','mes_inicio','mes_fim','obs'];

// Investimentos (épico Metas e Reserva, H5). Os cofrinhos do Itaú chegam pelo
// /investments como CDBs: um CDB por aplicação, todos com o nome "CDB - ITAU
// UNIBANCO S.A.", sem o nome do cofrinho. Ligar CDB a caixa é decisão do
// usuário e mora em OF_AJUSTES (tipo INV), não aqui. Escritor das três: este
// script. O app só lê.
//
//   OF_INVESTIMENTOS  a foto de AGORA, um CDB por linha, reescrita inteira
//   OF_INVEST_HIST    a última foto de cada MÊS DO CALENDÁRIO, por CDB. Sem ela
//                     não há evolução: o /investments só sabe o saldo de hoje
//   OF_INVEST_MOV     aplicações e resgates, com IR e IOF. É o que diz se o
//                     aporte do mês saiu DE FATO, e não só se foi lançado
//
// Datas e mês são gravados como TEXTO (ISO / ANO-MÊS), e os valores com
// formato numérico fixo: o que o app lê, o script grava sem deixar o Sheets
// reinterpretar (ver o padrão recorrente no CLAUDE.md).
var ABA_INVEST       = 'OF_INVESTIMENTOS';
var COLS_INVEST      = ['investment_id','item_id','nome','tipo','subtipo','saldo','aplicado',
                        'taxa','indexador','data_compra','vencimento','status','data_saldo',
                        'movimentos_lidos_em','atualizado_em'];
var ABA_INVEST_HIST  = 'OF_INVEST_HIST';
var COLS_INVEST_HIST = ['mes','investment_id','saldo','aplicado','status','data_saldo',
                        'atualizado_em'];
var ABA_INVEST_MOV   = 'OF_INVEST_MOV';
var COLS_INVEST_MOV  = ['mov_id','investment_id','data','tipo','valor','valor_liquido','ir',
                        'iof','atualizado_em'];

// Cripto (épico E3, H1). Os ENDEREÇOS moram na planilha, nunca no repositório
// (que é público). CRIPTO_CARTEIRAS é escrita pelo APP (Cadastros › Carteiras);
// as três CR_* são escritas por este script (Cripto.gs). O app só lê.
//
//   CR_POSICOES  a foto de agora: carteira × token, com e sem preço. Reescrita
//                inteira; carteira que falhou na leitura mantém a foto anterior
//                (lido_em diz de quando é)
//   CR_PRECOS    o preço de cada token que vale alguma coisa, um por DIA (o
//                último do dia vence). O CoinGecko grátis só dá 365 dias de
//                histórico: daqui para a frente o histórico é nosso
//   CR_HIST      o valor de cada posição por dia, para "valorizou ou
//                desvalorizou". Só posição acima de CR_VALOR_MIN_BRL, senão o
//                spam de airdrop enche a aba
//
// `token` é o mint (Solana), o contrato em minúsculas (EVM) ou "nativo".
// Quantidade e preço vão como TEXTO em notação JS ("2.09e-8"): o formato
// numérico da planilha arredondaria o preço de um token de centavo para zero.
var ABA_CR_CARTEIRAS  = 'CRIPTO_CARTEIRAS';
var COLS_CR_CARTEIRAS = ['endereco','rede','caixa','rotulo','ativa','modo']; // modo: SPOT|DEFI (E3-H3), só o app usa
var ABA_CR_POSICOES   = 'CR_POSICOES';
var COLS_CR_POSICOES  = ['endereco','chain','token','simbolo','nome','qtd','preco_usd','valor_usd',
                         'valor_brl','fonte','lido_em','atualizado_em'];
var ABA_CR_PRECOS     = 'CR_PRECOS';
var COLS_CR_PRECOS    = ['data','chain','token','simbolo','preco_usd','preco_brl','fonte','atualizado_em'];
var ABA_CR_HIST       = 'CR_HIST';
var COLS_CR_HIST      = ['data','endereco','chain','token','simbolo','qtd','valor_brl','atualizado_em'];
var CR_VALOR_MIN_BRL  = 1;

// O histórico de custo (E3-H6): compras, vendas, taxas e o PIX que entrou na
// corretora. Escrita por este script (importarHistoricoCripto, a partir do
// ledger que o scripts/cripto-historico.cjs monta offline; na H7, também pelo
// sync). O app lê e calcula o custo médio. `origem` separa o que veio do
// histórico (HISTORICO) do que o sync vai ler da blockchain; `fonte` diz de
// onde (BINANCE, DELTA, MANUAL). qtd e valores vão como texto em notação JS.
var ABA_CR_MOV   = 'CR_MOV';
var COLS_CR_MOV  = ['mov_id','data','ativo','tipo','qtd','valor_brl','valor_usd','fonte','origem','ref','obs','atualizado_em'];
var TIPOS_CR_MOV = ['APORTE','RESGATE','COMPRA','VENDA','TAXA','ENTRADA','SAIDA'];
// Daqui para a frente (H7), o sync lê as transações das carteiras a partir
// desta data: o dia seguinte ao fim do ledger do histórico (H6). Antes dela, o
// que conta é o ledger. A propriedade CR_MOV_INICIO, se existir, vence.
var CR_MOV_INICIO = '2026-12-06T00:00:00Z';

// O que é pontual e não tem leitura automática: posição de LP, ativo sem
// preço, bolsa até haver Open Finance (E3-H2). Escrita pelo APP, na tela
// Investimentos. `classe` é RF, CRIPTO, BOLSA ou OUTRO; `atualizado` é a data
// (AAAA-MM-DD, texto) em que o valor foi digitado.
var ABA_PAT_MANUAL  = 'PATRIMONIO_MANUAL';
var COLS_PAT_MANUAL = ['descricao','classe','caixa','valor','atualizado','obs'];

// Fuso para exibir horários nos diagnósticos. As datas em si são guardadas
// como Date/ISO; isto é só apresentação.
var FUSO = 'America/Sao_Paulo';

// Registro append-only de cada sync: quando NÓS lemos × quando o PLUGGY visitou
// o banco. É o que permite descobrir o horário em que o Pluggy atualiza, em vez
// de supor. Escrita pelo Apps Script.
var ABA_SYNC_LOG  = 'OF_SYNC_LOG';
var COLS_SYNC_LOG = ['observado_em','conector','status','pluggy_visitou_em',
                     'proximo_auto_sync','nosso_sync_em','tx_mais_recente','origem'];

function _props() {
  return PropertiesService.getScriptProperties();
}

function _prop(nome, obrigatorio) {
  var v = _props().getProperty(nome);
  if (!v && obrigatorio) {
    throw new Error(
      'Propriedade do script "' + nome + '" não configurada.\n' +
      'Vá em ⚙ Configurações do projeto → Propriedades do script e adicione.'
    );
  }
  return v;
}

// ── Mercado (E3-H5) ──────────────────────────────────────────────────────────
// MERCADO: a leitura de hoje por ativo, reescrita a cada atualização (1× por dia).
// Escritor: este script. Tudo vai como TEXTO em notação JS ("0.905"): é o app
// quem formata, e o número localizado da planilha voltaria como "0,905".
var ABA_MERCADO  = 'MERCADO';
var COLS_MERCADO = ['ativo','data','preco_usd','ind1','valor1','p1','ind2','valor2','p2',
                    'condicao','desde','n','mediana','pior','positivos',
                    'base_mediana','base_positivos','atualizado_em'];
// Os ativos com série longa na Coin Metrics Community e o indicador de cada um.
// MVRV só existe para BTC e ETH; para a SOL, o preço contra o topo histórico.
// ind1 decide a zona (o percentil p1; o rótulo é do app, zonaDe); ind2 é a segunda leitura.
var MERCADO_ATIVOS = [
  { ativo: 'BTC', cm: 'btc', ind1: 'MVRV', ind2: 'MM200S' },
  { ativo: 'ETH', cm: 'eth', ind1: 'MVRV', ind2: 'MM200S' },
  { ativo: 'SOL', cm: 'sol', ind1: 'TOPO', ind2: 'MM200D' }
];
var MERCADO_HORIZONTE_DIAS = 365;   // o retorno seguinte medido nas estatísticas
