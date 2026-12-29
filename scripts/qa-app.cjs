/* QA da lógica de merge do App.jsx (Open Finance × ajustes do usuário).
   Extrai as funções puras do arquivo e as executa fora do React. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const APP = path.join(__dirname, '..', 'src', 'App.jsx');
const src = fs.readFileSync(APP, 'utf8');

let falhas = 0, passes = 0;
function ok(nome, cond, extra) {
  if (cond) { passes++; console.log('  ✅ ' + nome); }
  else { falhas++; console.log('  ❌ ' + nome + (extra ? '  → ' + extra : '')); }
}
function eq(nome, atual, esperado) {
  const bate = JSON.stringify(atual) === JSON.stringify(esperado);
  ok(nome + ' = ' + JSON.stringify(esperado), bate, 'obteve ' + JSON.stringify(atual));
}

/** Extrai uma declaração equilibrando chaves (regex trunca em corpo aninhado). */
function extrair(assinatura) {
  const i = src.indexOf(assinatura);
  if (i === -1) return null;
  const j = src.indexOf('{', i);
  if (j === -1) return null;
  let nivel = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') nivel++;
    else if (src[k] === '}') { nivel--; if (nivel === 0) return src.slice(i, k + 1); }
  }
  return null;
}
/** Extrai um const de uma linha só. */
function extrairLinha(prefixo) {
  const l = src.split('\n').find(x => x.trim().startsWith(prefixo));
  return l ? l.trim() : null;
}

console.log('\n=== 1. EXTRAÇÃO DAS FUNÇÕES PURAS ===');
const alvos = [
  'function fmtBRL(', 'function parseBRL(', 'function normalize(', 'function matchDict(',
  'function mesKey(', 'function parseMesRef(', 'function mesPartes(',
  'function parseDataFlex(', 'function dataCurta(',
  'function rowToOfTx(', 'function rowToOfCartao(', 'function rowToOfFatura(',
  'function rowToAjuste(', 'function ajusteToRow(', 'function ajusteVazio(',
  'function nomeCartao(', 'function classificaAuto(',
  'function mergeFatura(', 'function totalFatura(',
  'function mesProximo(', 'function chaveCompra(', 'function mesmaCompra(', 'function projetarParcelas(',
  'function semSufixoParcela(',
  'function participantes(', 'function valorDe(', 'function donoCanonico(',
  'function terceirosDe(', 'function chavePago(', 'function chaveGrupo(', 'function chaveReceber(',
  'function cmpValor(', 'function ordenarLinhas(', 'function chaveData(',
  'function diaDoCartao(', 'function mesAtualKey(',
  'function faturasPendentesDoBanco(',
  'function parseDataHora(', 'function horasDesde(', 'function tempoRelativo(',
  // Épico Metas e Reserva — H1 (categorias)
  'function dictToRow(', 'function rowToDict(', 'function dictDeDono(',
  'const CATEGORIAS=', 'function regrasCategoria(', 'function categoriaPorRegra(',
  'function categoriaDe(', 'function coberturaCategorias(',
  // H2 (aba METAS)
  'function uid(', 'const TIPOS_META=', 'function parseMesMeta(', 'function mesValido(',
  'function rowToMeta(', 'function metaToRow(', 'function metaValeEm(',
  'function metasVigentes(', 'function avisosMetas(',
  // H3 (o mês contra o plano)
  'function calcMetas(',
  // E2 (o mês contado)
  'function fmtBRL0(', 'function rotuloRateio(', 'function secoesDaPessoa(', 'function progressoDaPessoa(',
  'function chaveRecorrente(', 'function parcelaNoTexto(', 'function cicloRestante(', 'function linhaDoTempo(',
  'function pendenciasDoMes(',
  'function baseCartaoDoMes(', 'function mesesDaSerie(', 'function pontoDoPlano(', 'function proximaRegra(',
  'function mesAnterior(', 'function vigenciasDe(', 'function gravarVigencia(',
  'function encerradosDe(',
  'function unirLancamentos(', 'function ehRevisao(', 'function contaNoTotal(', 'function filtrarLancamentos(',
  // E1-H6 (caixas e reserva)
  'function rowToInvest(', 'function rowToInvestHist(', 'function rowToInvestMov(',
  'function caixaDoInvest(', 'function investAtivo(', 'function metaDaCaixa(', 'function caixasDe(',
  'function evolucaoCaixas(', 'function periodoDoMes(', 'function movimentosDoPeriodo(',
  // Dados novos do sincronizador sem F5
  'function marcaDoSync(',
  // E3-H1 (carteiras de cripto)
  'function uid(', 'function redeDoEndereco(', 'function pareceSegredo(', 'function chaveToken(',
  'function rowToCarteira(', 'function carteiraToRow(', 'function rowToCrPosicao(',
  'function tokenIgnorado(', 'function carteirasCripto(',
  // E3-H2 (o hub do patrimônio)
  'function rowToCrPreco(', 'function rowToCrHist(', 'function diaMenos(', 'function variacaoCripto(',
  'function serieCriptoDiaria(', 'function ativosCripto(', 'const CLASSES_PATRIMONIO=',
  'function rowToPatManual(', 'function patManualToRow(', 'function patrimonioDe(',
  // E3-H3 (a política de alocação)
  'function chaveAlocValida(', 'function somasAloc(', 'const ATIVO_BASE=', 'function modoDaPosicao(',
  'function linhaAloc(', 'function alocacaoDe(',
  // E3-H4 (onde coloco este aporte)
  'function repartirPorAlvo(', 'function sugerirAporte(', 'function entrouNoAporte(',
  // E3-H5 (mercado)
  'function rowToMercado(', 'function zonaDe(', 'function zonasDeMercado(', 'function inclinacaoDe(',
  'function inclinarAlvos(', 'function acoesDoDia(', 'function viesDoMes(',
  // E3-H6 (custo e resultado)
  'function rowToCrMov(', 'function custoMedioCripto(', 'function resultadoCripto(', 'function resultadoPorCaixa(',
  // E3-H7 (vendas e a cripto no aporte)
  'function criptoNoPeriodo(',
  // E3-H8 (Telegram)
  'function rowToTgAviso(', 'function aplicarTelegram(', 'const AVISO_PADRAO=', 'function configAvisos(', 'function definirAviso(',
  // Autorização do Apps Script vencida (26/12/2026)
  'function explicarErroSync(',
];
const pedacos = [];
let faltou = [];
for (const a of alvos) {
  const c = extrair(a);
  if (c) pedacos.push(c); else faltou.push(a);
}
const linhas = [
  extrairLinha('const MESES ='),
  extrairLinha('const ANO_LEGADO ='),
  extrairLinha('const chaveAjuste='),
  extrairLinha('const CASAL ='),
  extrairLinha('const DIVIDIDO ='),
  extrairLinha('const ehMesKey='),
  extrairLinha('const GRUPOS='),
  extrairLinha('const SENTIDO_GRUPO='),
  extrairLinha('const CR_VALOR_MIN='),
  extrairLinha('const CLASSES_MANUAL='),
  extrairLinha('const SEM_CAIXA='),
  extrairLinha('const TIPOS_POLITICA='),
  extrairLinha('const TIPOS_PCT='),
  extrairLinha('const CLASSES_ALOC='),
  extrairLinha('const MODOS_CRIPTO='),
  extrairLinha('const STAKE_LIQUIDO='),
  extrairLinha('const baseDoAtivo='),
  extrairLinha('const ZONA_COMPRA_P='),
  extrairLinha('const ATIVO_REFERENCIA='),
  extrairLinha('const pctBR='),
  extrairLinha('const ZONAS_P='),
  extrairLinha('const TIPOS_TEMPO='),
  extrairLinha('const CONSUMO='),
].filter(Boolean);
ok('todas as funções alvo foram encontradas', faltou.length === 0, faltou.join(', '));
ok('constantes MESES/ANO_LEGADO/chaveAjuste/CASAL/DIVIDIDO/ehMesKey/GRUPOS/SENTIDO_GRUPO encontradas', linhas.length === 23);

const ctx = {};
vm.createContext(ctx);
try {
  vm.runInContext(linhas.join('\n') + '\n' + pedacos.join('\n'), ctx);
  ok('funções carregam sem erro', true);
} catch (e) {
  ok('funções carregam sem erro', false, e.message);
  process.exit(1);
}

// ── 2. Leitura de dados vindos do Sheets ─────────────────────────────────────
console.log('\n=== 2. parseDataFlex (Sheets devolve valor FORMATADO) ===');
eq('ISO passa direto', ctx.parseDataFlex('2026-08-10'), '2026-08-10');
eq('formato BR é convertido', ctx.parseDataFlex('03/07/2026'), '2026-07-03');
eq('BR com um dígito', ctx.parseDataFlex('3/7/2026'), '2026-07-03');
eq('ISO com hora', ctx.parseDataFlex('2026-08-10T12:00:00Z'), '2026-08-10');
eq('vazio é seguro', ctx.parseDataFlex(''), '');
eq('null é seguro', ctx.parseDataFlex(null), '');

console.log('\n=== 3. parseBRL nos valores do Sheets ===');
eq('formato BR com vírgula', ctx.parseBRL('55,9'), 55.9);
eq('negativo BR', ctx.parseBRL('-94,6'), -94.6);
eq('milhar BR', ctx.parseBRL('1.234,56'), 1234.56);
eq('número puro', ctx.parseBRL('1920.72'), 1920.72);
eq('negativo puro', ctx.parseBRL('-1240'), -1240);
eq('número nativo', ctx.parseBRL(57.9), 57.9);

// ── 4. Merge: a garantia central do módulo ───────────────────────────────────
console.log('\n=== 4. mergeFatura ===');
const cartoes = [{ accountId: 'acc-1', nome: 'Uniclass Black', ultimos: '3216' }];
const dict = [{ key: 'NETFLIX', dono: 'Dividido', parcelas: 'RECORRENTE', obs: 'streaming' }];

const tx = (o) => Object.assign({
  id: 'tx-1', accountId: 'acc-1', mesRef: '2026-08', origemMes: 'BILL', natureza: 'COMPRA',
  data: '2026-08-10', nome: 'LOJA XPTO', valor: 100, status: 'POSTED', billId: 'b1',
  parcelaNum: 0, parcelaTotal: 0, valorTotal: 0, dataCompra: '', fingerprint: 'LOJA XPTO|100|2026-08-10'
}, o);

const M = (txs, ajustes, opts) => ctx.mergeFatura(txs, ajustes || {}, dict, cartoes,
  Object.assign({ mesRef: '2026-08', mostrarIgnoradas: false, mostrarPagamentos: false }, opts));

let r = M([tx({})], {});
eq('transação sem ajuste e sem dicionário fica sem dono', r[0].dono, '');
ok('  e é marcada como NOVA', r[0].isNew === true);
eq('  cartão resolvido pelo accountId', r[0].cartao, 'Uniclass Black ·3216');

r = M([tx({ nome: 'NETFLIX.COM' })], {});
eq('dicionário preenche o dono', r[0].dono, 'Dividido');
eq('  e a classificação', r[0].parcelas, 'RECORRENTE');
ok('  e deixa de ser nova', r[0].isNew === false);

// A garantia nº 1: ajuste do usuário vence o dicionário e sobrevive ao sync.
r = M([tx({ nome: 'NETFLIX.COM' })], { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', dono: 'Caulin' } });
eq('AJUSTE vence o dicionário', r[0].dono, 'Caulin');

r = M([tx({ nome: 'NETFLIX.COM', valor: 999 })],
      { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', dono: 'Luanna' } });
eq('sync muda o VALOR mas o dono do usuário permanece', r[0].dono, 'Luanna');
eq('  e o valor novo do banco é respeitado', r[0].valor, 999);

// A garantia nº 2: ignorar é durável — o sync não ressuscita.
r = M([tx({})], { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', ignorada: true } });
eq('transação ignorada some da lista', r.length, 0);
r = M([tx({})], { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', ignorada: true } }, { mostrarIgnoradas: true });
eq('  mas reaparece com o toggle', r.length, 1);
ok('  marcada como ignorada', r[0].ignorada === true);

// Religação por fingerprint quando o Pluggy troca o id da transação.
r = M([tx({ id: 'tx-NOVO-ID' })],
      { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', dono: 'Caulin', fingerprint: 'LOJA XPTO|100|2026-08-10' } });
eq('id trocado pelo Pluggy: ajuste religa pelo fingerprint', r[0].dono, 'Caulin');

// Pagamento da fatura: escondido por padrão, e fora do total.
const comPagto = [tx({}), tx({ id: 'tx-2', natureza: 'PAGAMENTO', valor: -5000, nome: 'Pagamento recebido' })];
r = M(comPagto, {});
eq('pagamento fica escondido por padrão', r.length, 1);
r = M(comPagto, {}, { mostrarPagamentos: true });
eq('  aparece com o toggle', r.length, 2);

console.log('\n=== 5. totalFatura (tem que bater com o banco) ===');
eq('soma simples', ctx.totalFatura([{ valor: 100, natureza: 'COMPRA' }, { valor: 50, natureza: 'COMPRA' }]), 150);
eq('estorno abate', ctx.totalFatura([{ valor: 100, natureza: 'COMPRA' }, { valor: -30, natureza: 'ESTORNO' }]), 70);
eq('PAGAMENTO fica FORA do total (é assim que o banco calcula)',
   ctx.totalFatura([{ valor: 100, natureza: 'COMPRA' }, { valor: -5000, natureza: 'PAGAMENTO' }]), 100);
eq('ignorada fica fora do total',
   ctx.totalFatura([{ valor: 100, natureza: 'COMPRA' }, { valor: 70, natureza: 'COMPRA', ignorada: true }]), 100);

console.log('\n=== 6. Filtros de mês e status ===');
const multi = [
  tx({ id: 'a', mesRef: '2026-08', status: 'POSTED' }),
  tx({ id: 'b', mesRef: '2026-09', status: 'PENDING' }),
  tx({ id: 'c', mesRef: '2026-08', status: 'PENDING' }),
];
eq('filtra por mês', M(multi, {}, { mesRef: '2026-08' }).length, 2);
eq('filtra por mês + status POSTED', M(multi, {}, { mesRef: '2026-08', status: 'POSTED' }).length, 1);
eq('filtra por mês + status PENDING', M(multi, {}, { mesRef: '2026-08', status: 'PENDING' }).length, 1);
eq('mês sem dados devolve vazio', M(multi, {}, { mesRef: '2026-12' }).length, 0);

r = M([tx({})], { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', mesRefOverride: '2026-09' } }, { mesRef: '2026-08' });
eq('mes_ref_override move a transação de mês', r.length, 0);
r = M([tx({})], { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', mesRefOverride: '2026-09' } }, { mesRef: '2026-09' });
eq('  e ela aparece no mês de destino', r.length, 1);

console.log('\n=== 7. Parcelas e cartões ===');
r = M([tx({ parcelaNum: 3, parcelaTotal: 12 })], {});
eq('parcela formatada', r[0].parcela, '03/12');
eq('parcelada vira PARCELADO automaticamente', r[0].parcelas, 'PARCELADO');
r = M([tx({ parcelaNum: 0, parcelaTotal: 0 })], {});
eq('não parcelada não tem sufixo', r[0].parcela, '');

eq('apelido do usuário vence o nome do banco',
   ctx.nomeCartao('acc-1', cartoes, { 'CARTAO:acc-1': { tipo: 'CARTAO', refId: 'acc-1', apelido: 'Black do Caulin' } }),
   'Black do Caulin');
eq('cartão desconhecido vira "Outros"', ctx.nomeCartao('acc-999', cartoes, {}), 'Outros');

console.log('\n=== 8. ajusteVazio (não sujar a planilha) ===');
ok('ajuste sem decisão é vazio', ctx.ajusteVazio({ tipo: 'TX', refId: 'x' }) === true);
ok('com dono NÃO é vazio', ctx.ajusteVazio({ tipo: 'TX', refId: 'x', dono: 'Caulin' }) === false);
ok('só ignorada NÃO é vazio', ctx.ajusteVazio({ tipo: 'TX', refId: 'x', ignorada: true }) === false);
ok('só apelido NÃO é vazio', ctx.ajusteVazio({ tipo: 'CARTAO', refId: 'x', apelido: 'Black' }) === false);

console.log('\n=== 9. Ida e volta na planilha ===');
const a = { tipo: 'TX', refId: 'tx-9', dono: 'Luanna', classificacao: 'PARCELADO',
            obs: 'viagem', ignorada: true, mesRefOverride: '2026-09', apelido: '',
            fingerprint: 'X|1|2026-01-01', tgEm: '' };
const volta = ctx.rowToAjuste(ctx.ajusteToRow(a));
eq('ajuste sobrevive à ida e volta', volta, a);

const linhaTx = ['tx-1', 'acc-1', '2026-08', 'BILL', 'COMPRA', '2026-08-10', 'IFOOD', '57,9',
                 'POSTED', 'b1', '3', '12', '694,8', '2026-06-08', 'IFOOD|57.9|2026-08-10', ''];
const lido = ctx.rowToOfTx(linhaTx);
eq('linha do Sheets → transação: valor', lido.valor, 57.9);
eq('  mês', lido.mesRef, '2026-08');
eq('  parcela', [lido.parcelaNum, lido.parcelaTotal], [3, 12]);
eq('  natureza', lido.natureza, 'COMPRA');

// ── 10. Projeção de parcelas (Módulo 4) ──────────────────────────────────────
console.log('\n=== 10. projetarParcelas ===');

let seq = 0;
function txP(o) {
  return Object.assign({
    id: 'tx-p' + (++seq), accountId: 'acc-1', mesRef: '2026-08', origemMes: 'BILL',
    natureza: 'COMPRA', data: '2026-08-10', nome: 'MAGALU',
    valor: 100, status: 'POSTED', billId: 'b1',
    parcelaNum: 1, parcelaTotal: 12, valorTotal: 1200,
    dataCompra: '2026-08-01', fingerprint: 'fp-' + seq,
  }, o);
}
const cartoesP = [{ accountId: 'acc-1', nome: 'Black', ultimos: '4417' }];
const projP = (txs, aj, dic, base) =>
  ctx.projetarParcelas(txs, aj || {}, dic || [], cartoesP, base || '2026-08', 12);

// Caso central: uma parcela conhecida, o resto projetado.
{
  const r = projP([txP({ parcelaNum: 3, parcelaTotal: 12, mesRef: '2026-08' })]);
  eq('uma compra em curso', r.compras.length, 1);
  eq('restam 10 parcelas (3..12, a partir do mês-base)', r.compras[0].restantes, 10);
  eq('9 delas são projetadas', r.compras[0].projetadas, 9);
  eq('próxima é a 3ª', r.compras[0].proximaNum, 3);
  eq('termina 9 meses depois de agosto/26', r.compras[0].mesFinal, '2027-05');
  eq('falta = 10 × 100', r.compras[0].falta, 1000);
  eq('mês-base tem 1 parcela', r.totalMesBase, 100);
}

// O RISCO do módulo: banco que lança todas as parcelas de uma vez.
{
  const todas = [];
  let mes = '2026-08';
  for (let n = 1; n <= 12; n++) { todas.push(txP({ parcelaNum: n, mesRef: mes })); mes = ctx.mesProximo(mes); }
  const r = projP(todas);
  eq('nada é projetado quando o banco já lançou tudo', r.compras[0].projetadas, 0);
  eq('  restam as 12 reais', r.compras[0].restantes, 12);
  eq('  falta = 12 × 100, não 24 × 100', r.compras[0].falta, 1200);
  const somaJanela = r.porMes.reduce((a, m) => a + m.total, 0);
  eq('  soma da janela não conta dobrado', somaJanela, 1200);
}

// Dedup parcial: banco lançou 1..6, projetamos só 7..12.
{
  const algumas = [];
  let mes = '2026-08';
  for (let n = 1; n <= 6; n++) { algumas.push(txP({ parcelaNum: n, mesRef: mes })); mes = ctx.mesProximo(mes); }
  const r = projP(algumas);
  eq('projeta só o que falta', r.compras[0].projetadas, 6);
  eq('  total continua 12 parcelas', r.compras[0].restantes, 12);
  eq('  última é jul/27', r.compras[0].mesFinal, '2027-07');
}

// Centavos: R$ 100 em 3x = 33,34 + 33,33 + 33,33 tem que agrupar junto.
{
  const r = projP([
    txP({ nome: 'LOJA X', parcelaNum: 1, parcelaTotal: 3, valor: 33.34, valorTotal: 100, mesRef: '2026-08' }),
    txP({ nome: 'LOJA X', parcelaNum: 2, parcelaTotal: 3, valor: 33.33, valorTotal: 100, mesRef: '2026-09' }),
  ]);
  eq('centavo de arredondamento não quebra o agrupamento', r.compras.length, 1);
  eq('  projeta a 3ª', r.compras[0].projetadas, 1);
}

// Ignorada não compromete nada.
{
  const t = txP({ parcelaNum: 3, mesRef: '2026-08' });
  const r = projP([t], { ['TX:' + t.id]: { tipo: 'TX', refId: t.id, ignorada: true } });
  eq('compra ignorada some da projeção', r.compras.length, 0);
  eq('  e não compromete o mês', r.totalMesBase, 0);
}

// Só compras parceladas entram.
{
  const r = projP([
    txP({ parcelaNum: 0, parcelaTotal: 0 }),                      // avulsa
    txP({ natureza: 'PAGAMENTO', valor: -500, parcelaTotal: 0 }),  // pagamento da fatura
    txP({ natureza: 'ESTORNO', valor: -80, parcelaTotal: 0 }),     // estorno
  ]);
  eq('avulsa, pagamento e estorno ficam de fora', r.compras.length, 0);
}
{
  const r = projP([txP({ parcelaNum: 13, parcelaTotal: 12 })]);
  eq('parcela maior que o total é descartada como inconsistente', r.compras.length, 0);
}

// Virada de ano na projeção.
{
  const r = projP([txP({ parcelaNum: 1, parcelaTotal: 4, mesRef: '2026-11' })], {}, [], '2026-11');
  eq('nov/26 + 3 parcelas = fev/27', r.compras[0].mesFinal, '2027-02');
  eq('  meses da janela seguem em ordem',
     r.porMes.slice(0, 4).map(m => m.mesRef), ['2026-11', '2026-12', '2027-01', '2027-02']);
}

// "Termina neste mês" — o alerta do backlog.
{
  const r = projP([txP({ parcelaNum: 12, parcelaTotal: 12, mesRef: '2026-08' })]);
  eq('última parcela cai no mês-base', r.terminando.length, 1);
  eq('  nada projetado depois dela', r.compras[0].projetadas, 0);
}
{
  const r = projP([txP({ parcelaNum: 1, parcelaTotal: 12, mesRef: '2026-08' })]);
  eq('compra recém-começada não aparece como terminando', r.terminando.length, 0);
}

// Parcelas já quitadas antes do mês-base não aparecem.
{
  const r = projP([txP({ parcelaNum: 12, parcelaTotal: 12, mesRef: '2026-05' })], {}, [], '2026-08');
  eq('compra já quitada some da lista', r.compras.length, 0);
}

// O dono vem do ajuste, senão do dicionário.
{
  const t = txP({ parcelaNum: 2, nome: 'IFOOD DELIVERY', mesRef: '2026-08' });
  const semAjuste = projP([t], {}, [{ key: 'IFOOD', dono: 'Dividido', parcelas: 'VARIÁVEL', obs: '' }]);
  eq('dono herdado do dicionário', semAjuste.compras[0].dono, 'Dividido');
  const comAjuste = projP([t], { ['TX:' + t.id]: { tipo: 'TX', refId: t.id, dono: 'Luanna' } },
                         [{ key: 'IFOOD', dono: 'Dividido', parcelas: 'VARIÁVEL', obs: '' }]);
  eq('ajuste do usuário vence o dicionário', comAjuste.compras[0].dono, 'Luanna');
}

// Compras diferentes não se misturam.
{
  const r = projP([
    txP({ nome: 'MAGALU', parcelaNum: 1, parcelaTotal: 6, valor: 50, valorTotal: 300, mesRef: '2026-08' }),
    txP({ nome: 'AMERICANAS', parcelaNum: 1, parcelaTotal: 6, valor: 50, valorTotal: 300, mesRef: '2026-08' }),
  ]);
  eq('comerciantes diferentes = compras diferentes', r.compras.length, 2);
  const r2 = projP([
    txP({ nome: 'MAGALU', parcelaNum: 1, parcelaTotal: 6, valor: 50, valorTotal: 300, mesRef: '2026-08' }),
    txP({ nome: 'MAGALU', parcelaNum: 1, parcelaTotal: 6, valor: 90, valorTotal: 540, mesRef: '2026-08' }),
  ]);
  eq('mesmo comerciante, valores diferentes = compras diferentes', r2.compras.length, 2);
  const r3 = projP([
    txP({ nome: 'MAGALU', accountId: 'acc-1', parcelaNum: 1, parcelaTotal: 6, valor: 50, valorTotal: 300 }),
    txP({ nome: 'MAGALU', accountId: 'acc-2', parcelaNum: 1, parcelaTotal: 6, valor: 50, valorTotal: 300 }),
  ]);
  eq('cartões diferentes = compras diferentes', r3.compras.length, 2);
}

// mesRefOverride do usuário move a parcela de mês.
{
  const t = txP({ parcelaNum: 1, parcelaTotal: 3, mesRef: '2026-08' });
  const r = projP([t], { ['TX:' + t.id]: { tipo: 'TX', refId: t.id, mesRefOverride: '2026-09' } },
                 [], '2026-08');
  eq('override move a âncora, e a projeção segue dela', r.compras[0].mesFinal, '2026-11');
  eq('  mês-base fica sem essa parcela', r.totalMesBase, 0);
}

// porMes: a soma por mês bate com o detalhe.
{
  const r = projP([
    txP({ nome: 'A', parcelaNum: 1, parcelaTotal: 3, valor: 10, valorTotal: 30, mesRef: '2026-08' }),
    txP({ nome: 'B', parcelaNum: 1, parcelaTotal: 2, valor: 25, valorTotal: 50, mesRef: '2026-08' }),
  ]);
  eq('agosto soma as duas primeiras parcelas', r.porMes[0].total, 35);
  eq('setembro também', r.porMes[1].total, 35);
  eq('outubro só tem a de 3x', r.porMes[2].total, 10);
  eq('novembro em diante, nada', r.porMes[3].total, 0);
  ok('itens do mês somam o total do mês',
     r.porMes.every(m => Math.abs(m.itens.reduce((a, i) => a + i.valor, 0) - m.total) < 0.001));
  eq('falta total = 30 + 50', r.totalFalta, 80);
}

// ── 11. Sufixo de parcela na descrição (bug real do Itaú) ───────────────────
console.log('\n=== 11. semSufixoParcela ===');
{
  const ss = ctx.semSufixoParcela;
  // Descrições exatamente como vieram da fatura real.
  eq('SAMSUNG NO ITAU   06/21', ss('SAMSUNG NO ITAU   06/21', 6, 21), 'SAMSUNG NO ITAU');
  eq('AIRBNB * HMP3QS4Y501/06', ss('AIRBNB * HMP3QS4Y501/06', 1, 6), 'AIRBNB * HMP3QS4Y5');
  eq('MERCADOLIVRE*MAIAR03/04', ss('MERCADOLIVRE*MAIAR03/04', 3, 4), 'MERCADOLIVRE*MAIAR');
  eq('aliexpress        03/05', ss('aliexpress        03/05', 3, 5), 'aliexpress');
  eq('OTICA MAX FRBSAO P01/07', ss('OTICA MAX FRBSAO P01/07', 1, 7), 'OTICA MAX FRBSAO P');
  eq('DL*Alipay MAGAZI  11/12', ss('DL*Alipay MAGAZI  11/12', 11, 12), 'DL*Alipay MAGAZI');

  // Só corta quando os números batem com a parcela conhecida.
  eq('números que não batem ficam', ss('LOJA 03/04', 5, 9), 'LOJA 03/04');
  eq('avulsa não é tocada', ss('POSTO SHELL 01/06', 0, 0), 'POSTO SHELL 01/06');
  eq('descrição que vira vazia é preservada', ss('06/21', 6, 21), '06/21');
  eq('sem sufixo passa direto', ss('NETFLIX.COM', 3, 12), 'NETFLIX.COM');
  eq('null é seguro', ss(null, 1, 2), '');

  // O que o bug causava: parcelas da MESMA compra em compras diferentes.
  const t = (n, tot, valor, desc) => ({
    id: 'x' + n, accountId: 'acc-1', natureza: 'COMPRA', mesRef: '2026-0' + n,
    nome: ctx.semSufixoParcela(desc, n, tot), valor, parcelaNum: n, parcelaTotal: tot,
    valorTotal: 0, fingerprint: 'f' + n, status: 'POSTED',
  });
  const samsung = [
    t(6, 21, 53.8, 'SAMSUNG NO ITAU   06/21'),
    t(7, 21, 53.8, 'SAMSUNG NO ITAU   07/21'),
    t(8, 21, 53.8, 'SAMSUNG NO ITAU   08/21'),
  ];
  const chaves = new Set(samsung.map(ctx.chaveCompra));
  eq('3 parcelas da mesma compra → 1 chave só', chaves.size, 1);
  // SHEIN 6x real: sem valor_total e a 1ª parcela com os centavos.
  const shein = [
    { accountId: 'acc-1', nome: 'SHEIN *DDF SILVA', parcelaTotal: 6, parcelaNum: 1, valor: 213.63, valorTotal: 0, dataCompra: '2026-11-12' },
    { accountId: 'acc-1', nome: 'SHEIN *DDF SILVA', parcelaTotal: 6, parcelaNum: 2, valor: 213.58, valorTotal: 0, dataCompra: '2026-11-12' },
  ];
  eq('1ª parcela com centavos a mais, mesma data de compra → 1 chave', new Set(shein.map(ctx.chaveCompra)).size, 1);
  eq('sem a data, o valor arredondado separa (o defeito que a data resolve)',
    new Set(shein.map(t => ctx.chaveCompra({ ...t, dataCompra: '' }))).size, 2);
  {
    const proj = ctx.projetarParcelas(shein.map((t, i) => ({ ...t, id: 's' + i, natureza: 'COMPRA', status: 'POSTED',
      mesRef: i ? '2027-01' : '2026-12', fingerprint: 'f' + i })), {}, [], [{ accountId: 'acc-1', nome: 'Black' }], '2026-12', 12);
    eq('SHEIN real: uma compra só na projeção', proj.compras.length, 1);
    eq('  e cada mês com UMA parcela dela', proj.porMes.slice(0, 7).map(m => m.qtd), [1, 1, 1, 1, 1, 1, 0]);
  }
  eq('mesma loja, outra data → outra compra',
    new Set([shein[0], { ...shein[0], dataCompra: '2026-12-01' }].map(ctx.chaveCompra)).size, 2);

  const r11 = ctx.projetarParcelas(samsung, {}, [], [{ accountId: 'acc-1', nome: 'Black' }],
                                   '2026-08', 12);
  eq('vira UMA compra, não três', r11.compras.length, 1);
  // A 08 cai no próprio mês-base, então entra no que falta: 08 + as 13 projetadas.
  eq('  âncora é a 08; restam 14 (ela mais 13 projetadas)', r11.compras[0].restantes, 14);
  eq('  projetadas são 13', r11.compras[0].projetadas, 13);
  eq('  termina 13 meses depois de ago/26', r11.compras[0].mesFinal, '2027-09');
  eq('  falta 14 × 53,80 (antes as 3 compras somavam em triplicata)',
     Math.round(r11.compras[0].falta * 100) / 100, Math.round(14 * 53.8 * 100) / 100);
}

// ── 11b. Compra quitada / antecipada ────────────────────────────────────────
console.log('\n=== 11b. antecipação: não projetar parcela que não vem mais ===');
{
  const cartoesQ = [{ accountId: 'acc-1', nome: 'Black', ultimos: '3216' }];
  const parc = (nome, n, tot, mes, valor) => ({
    id: `${nome}-${n}`, accountId: 'acc-1', natureza: 'COMPRA', status: 'POSTED',
    mesRef: mes, nome, valor, parcelaNum: n, parcelaTotal: tot, valorTotal: 0,
    fingerprint: `${nome}|${n}`,
  });

  // Caso real: SAMSUNG 21x com as parcelas 09..16 lançadas juntas em agosto
  // (antecipação) e nada de setembro em diante. O AIRBNB, vivo, prova que o
  // banco está agendando o futuro.
  const samsung = [
    parc('SAMSUNG NO ITAU', 6, 21, '2026-05', 53.8),
    parc('SAMSUNG NO ITAU', 7, 21, '2026-06', 53.8),
    parc('SAMSUNG NO ITAU', 8, 21, '2026-07', 53.8),
  ];
  for (let n = 9; n <= 16; n++) samsung.push(parc('SAMSUNG NO ITAU', n, 21, '2026-08', 53.8));
  const airbnb = [
    parc('AIRBNB * HMP3QS4Y5', 1, 6, '2026-08', 795),
    parc('AIRBNB * HMP3QS4Y5', 2, 6, '2026-09', 795),
    parc('AIRBNB * HMP3QS4Y5', 3, 6, '2026-10', 795),
  ];
  const r = ctx.projetarParcelas([...samsung, ...airbnb], {}, [], cartoesQ, '2026-09', 12);
  const nomes = r.compras.map(c => c.nome);
  ok('SAMSUNG quitado some da lista', !nomes.includes('SAMSUNG NO ITAU'),
     'ficou: ' + nomes.join(' | '));
  ok('AIRBNB vivo continua', nomes.includes('AIRBNB * HMP3QS4Y5'));
  const air = r.compras.find(c => c.nome === 'AIRBNB * HMP3QS4Y5');
  eq('  e projeta as 3 que faltam (04,05,06)', air.projetadas, 3);
  eq('  restam 5 de set/26 em diante', air.restantes, 5);
  ok('nenhuma parcela do SAMSUNG entra no comprometido',
     r.porMes.every(m => m.itens.every(i => i.nome !== 'SAMSUNG NO ITAU')));

  // A trava: sem nada agendado no futuro, ninguém é dado como quitado.
  const soPassado = ctx.projetarParcelas(samsung, {}, [], cartoesQ, '2026-09', 12);
  eq('sem agenda futura nenhuma, o SAMSUNG volta a ser projetado',
     soPassado.compras.length, 1);
  eq('  projetando 17..21', soPassado.compras[0].projetadas, 5);

  // Compra quitada exatamente no mês-base ainda aparece (é o "termina agora").
  const quitaAgora = [
    parc('LOJA Z', 1, 2, '2026-08', 50),
    parc('LOJA Z', 2, 2, '2026-09', 50),
    ...airbnb,
  ];
  const rq = ctx.projetarParcelas(quitaAgora, {}, [], cartoesQ, '2026-09', 12);
  const z = rq.compras.find(c => c.nome === 'LOJA Z');
  ok('última parcela no mês-base não é confundida com quitada', !!z);
  ok('  e é marcada como terminando agora', z && z.terminaEsteMes === true);
}

// ── 12. Rateio com terceiros ────────────────────────────────────────────────
console.log('\n=== 12. participantes / valorDe ===');
{
  const P = ctx.participantes, V = ctx.valorDe;
  eq('uma pessoa', P('Caulin'), ['Caulin']);
  eq('"Dividido" é apelido do casal', P('Dividido'), ['Caulin', 'Luanna']);
  eq('terceiro sozinho', P('Rafael'), ['Rafael']);
  eq('casal + terceiro', P('Caulin+Rafael'), ['Caulin', 'Rafael']);
  eq('os três', P('Caulin+Luanna+Rafael'), ['Caulin', 'Luanna', 'Rafael']);
  eq('espaços em volta são tolerados', P(' Caulin + Rafael '), ['Caulin', 'Rafael']);
  eq('repetido não conta duas vezes', P('Caulin+Caulin'), ['Caulin']);
  eq('vazio', P(''), []);
  eq('null', P(null), []);

  eq('100% de quem é dono', V(100, 'Caulin', 'Caulin'), 100);
  eq('quem não participa recebe 0', V(100, 'Caulin', 'Luanna'), 0);
  eq('dividido entre o casal → metade', V(100, 'Dividido', 'Luanna'), 50);
  eq('dividido entre três → um terço', V(300, 'Caulin+Luanna+Rafael', 'Rafael'), 100);
  eq('casal fora quando é só do terceiro', V(80, 'Rafael', 'Caulin'), 0);
  eq('terceiro no rateio com um do casal', V(80, 'Caulin+Rafael', 'Rafael'), 40);

  // A soma das partes tem que fechar o total — senão dinheiro some do checklist.
  const casos = ['Caulin', 'Luanna', 'Dividido', 'Rafael', 'Caulin+Rafael',
                 'Caulin+Luanna+Rafael'];
  const fecha = casos.every(d => {
    const soma = P(d).reduce((a, n) => a + V(999, d, n), 0);
    return Math.abs(soma - 999) < 0.0001;
  });
  ok('a soma das partes fecha o total em todos os arranjos', fecha);

  console.log('\n=== 12b. donoCanonico / terceirosDe ===');
  const DC = ctx.donoCanonico;
  eq('casal inteiro volta a ser "Dividido"', DC(['Caulin', 'Luanna']), 'Dividido');
  eq('  na ordem inversa também', DC(['Luanna', 'Caulin']), 'Dividido');
  eq('um só fica um só', DC(['Caulin']), 'Caulin');
  eq('três viram lista', DC(['Caulin', 'Luanna', 'Rafael']), 'Caulin+Luanna+Rafael');
  eq('casal + terceiro NÃO vira Dividido', DC(['Caulin', 'Rafael']), 'Caulin+Rafael');
  // Ida e volta: canonizar o que participantes() devolveu não muda nada.
  ok('donoCanonico(participantes(x)) é estável',
     casos.every(d => DC(P(d)) === DC(P(DC(P(d))))));

  const T = ctx.terceirosDe;
  eq('só o casal → nenhum terceiro', T('Dividido'), []);
  eq('terceiro sozinho', T('Rafael'), ['Rafael']);
  eq('mistura', T('Caulin+Luanna+Rafael'), ['Rafael']);
}

// ── 13. Chave estável do "pago" ─────────────────────────────────────────────
console.log('\n=== 13. chavePago (tem que sobreviver ao F5) ===');
{
  const CP = ctx.chavePago;
  // Contas e investimentos ganham id novo a cada load: a chave não pode usá-lo.
  const conta1 = { id: 'abc123', transacao: 'Aluguel', valor: 2500 };
  const conta2 = { id: 'zzz999', transacao: 'Aluguel', valor: 2500 };
  eq('mesmo conteúdo, ids diferentes → mesma chave',
     CP('2026-08', 'CONTA', conta1), CP('2026-08', 'CONTA', conta2));
  ok('  e a chave não contém o id',
     CP('2026-08', 'CONTA', conta1).indexOf('abc123') === -1);

  ok('mês diferente → chave diferente',
     CP('2026-08', 'CONTA', conta1) !== CP('2026-09', 'CONTA', conta1));
  ok('seção diferente → chave diferente',
     CP('2026-08', 'CONTA', conta1) !== CP('2026-08', 'INV', conta1));
  ok('valor diferente → chave diferente',
     CP('2026-08', 'CONTA', conta1) !== CP('2026-08', 'CONTA', { ...conta1, valor: 2600 }));
  ok('acento e caixa não mudam a chave',
     CP('2026-08', 'CONTA', { transacao: 'Água', valor: 90 }) ===
     CP('2026-08', 'CONTA', { transacao: 'AGUA', valor: 90 }));

  // Transação do Open Finance usa o id do Pluggy, que é estável.
  const tx = { id: 'tx-777', origem: 'OPEN_FINANCE', nome: 'IFOOD', valor: 50 };
  eq('transação do OF usa o id do Pluggy', CP('2026-08', 'CARTAO', tx), 'TX|tx-777');
  ok('  e não muda se o mês da tela mudar',
     CP('2026-09', 'CARTAO', tx) === CP('2026-08', 'CARTAO', tx));

  const CG = ctx.chaveGrupo;
  ok('grupo isola por mês',
     CG('2026-08', 'Black', 'Caulin', 'fixos') !== CG('2026-09', 'Black', 'Caulin', 'fixos'));
  ok('grupo isola por pessoa',
     CG('2026-08', 'Black', 'Caulin', 'fixos') !== CG('2026-08', 'Black', 'Luanna', 'fixos'));
  ok('grupo isola por tipo',
     CG('2026-08', 'Black', 'Caulin', 'fixos') !== CG('2026-08', 'Black', 'Caulin', 'var'));
  ok('grupo isola por cartão',
     CG('2026-08', 'Black', 'Caulin', 'fixos') !== CG('2026-08', 'Platinum', 'Caulin', 'fixos'));
  ok('chave de grupo não colide com chave de linha',
     CG('2026-08', 'Black', 'Caulin', 'fixos') !== CP('2026-08', 'CONTA', conta1));
}

// ── 14. Ordenação das tabelas ────────────────────────────────────────────────
console.log('\n=== 14. ordenarLinhas (clique no cabeçalho) ===');
{
  const OL = ctx.ordenarLinhas;
  const AC = { nome: r => r.nome, valor: r => r.valor };
  const linhas = [
    { nome: 'Carrefour', valor: 30 },
    { nome: 'Ifood', valor: 10 },
    { nome: 'Amazon', valor: 20 },
  ];
  const nomes = xs => xs.map(x => x.nome);

  eq('sem sort devolve a ordem original',
     nomes(OL(linhas, null, AC)), ['Carrefour', 'Ifood', 'Amazon']);
  eq('asc por texto', nomes(OL(linhas, { col: 'nome', dir: 'asc' }, AC)),
     ['Amazon', 'Carrefour', 'Ifood']);
  eq('desc por texto', nomes(OL(linhas, { col: 'nome', dir: 'desc' }, AC)),
     ['Ifood', 'Carrefour', 'Amazon']);
  eq('asc por número', nomes(OL(linhas, { col: 'valor', dir: 'asc' }, AC)),
     ['Ifood', 'Amazon', 'Carrefour']);
  eq('coluna desconhecida não quebra',
     nomes(OL(linhas, { col: 'inexistente', dir: 'asc' }, AC)),
     ['Carrefour', 'Ifood', 'Amazon']);

  const antes = linhas.slice();
  OL(linhas, { col: 'nome', dir: 'asc' }, AC);
  eq('não muta o array de entrada (é state do React)', nomes(linhas), nomes(antes));

  // Número como número, não como texto: senão 100 viria antes de 20.
  const nums = [{ nome: 'a', valor: 100 }, { nome: 'b', valor: 20 }];
  eq('ordena numericamente, não lexicograficamente',
     nomes(OL(nums, { col: 'valor', dir: 'asc' }, AC)), ['b', 'a']);

  // Vazio por último NOS DOIS SENTIDOS — quem ordena por Dono quer ver os
  // classificados, não os sem dono.
  const comVazio = [
    { nome: 'sem', dono: '' },
    { nome: 'cau', dono: 'Caulin' },
    { nome: 'lua', dono: 'Luanna' },
  ];
  const AD = { dono: r => r.dono };
  eq('vazio por último no asc',
     nomes(OL(comVazio, { col: 'dono', dir: 'asc' }, AD)), ['cau', 'lua', 'sem']);
  eq('vazio por último no desc também',
     nomes(OL(comVazio, { col: 'dono', dir: 'desc' }, AD)), ['lua', 'cau', 'sem']);

  // Estabilidade: empatar no critério não pode embaralhar o resto.
  const empate = [
    { nome: 'primeiro', dono: 'Caulin' },
    { nome: 'segundo', dono: 'Caulin' },
    { nome: 'terceiro', dono: 'Caulin' },
  ];
  eq('empate mantém a ordem original (asc)',
     nomes(OL(empate, { col: 'dono', dir: 'asc' }, AD)),
     ['primeiro', 'segundo', 'terceiro']);
  eq('empate mantém a ordem original no desc também',
     nomes(OL(empate, { col: 'dono', dir: 'desc' }, AD)),
     ['primeiro', 'segundo', 'terceiro']);

  // Acento não pode jogar "Ática" para depois de "Zebra".
  const acento = [{ nome: 'Zebra' }, { nome: 'Ática' }, { nome: 'Ana' }];
  eq('acento ordena como a letra base',
     nomes(OL(acento, { col: 'nome', dir: 'asc' }, { nome: r => r.nome })),
     ['Ana', 'Ática', 'Zebra']);

  console.log('\n=== 14b. chaveData (três formatos na mesma tabela) ===');
  const CD = ctx.chaveData;
  eq('ISO passa direto', CD('2026-08-16'), '2026-08-16');
  eq('dd/mm/aaaa vira ISO', CD('16/08/2026'), '2026-08-16');
  eq('dd/mm ganha prefixo sem ano', CD('05/09'), '0000-09-05');
  eq('dd/mm com um dígito', CD('5/9'), '0000-09-05');
  eq('texto que não é data passa direto', CD('amanhã'), 'amanhã');
  eq('vazio é seguro', CD(''), '');

  // Os três erros concretos que a ordenação por data cometia.
  ok('02/10 vem depois de 10/09', CD('02/10') > CD('10/09'));
  ok('ISO e dd/mm/aaaa do mesmo dia viram a MESMA chave',
     CD('2026-08-16') === CD('16/08/2026'));
  ok('dd/mm/aaaa de julho vem antes de ISO de agosto',
     CD('03/07/2026') < CD('2026-08-01'));

  // A tabela de fatura fechada mistura Open Finance (ISO) com legado (BR):
  // era exatamente aqui que a ordem saía embaralhada.
  // O dia do legado é ALTO (20) de propósito: com a chave crua, "20/07/2026"
  // compara 20 contra 2026 e vai para o topo por acidente. Um fixture com dia
  // baixo passaria mesmo com o bug — foi o que aconteceu na primeira versão
  // deste teste.
  const mista = [
    { nome: 'of-agosto', data: '2026-08-16' },
    { nome: 'legado-20-jul', data: '20/07/2026' },
    { nome: 'of-03-jul', data: '2026-07-03' },
  ];
  eq('ordena certo mesmo com formatos misturados',
     nomes(OL(mista, { col: 'Data', dir: 'asc' }, { Data: r => CD(r.data) })),
     ['of-03-jul', 'legado-20-jul', 'of-agosto']);
}

// ── 14c. Todo rótulo de coluna tem acessor ───────────────────────────────────
// Uma coluna sem acessor não quebra nada visível: ela só não ordena. É o tipo
// de erro que sobrevive a qualquer teste de comportamento, então é verificado
// confrontando as duas listas direto no fonte.
console.log('\n=== 14c. COLS_* × ACESSORES_* ===');
{
  const pares = [
    ['COLS_LANC', 'ACESSORES_LANC'],
    ['COLS_METAS', 'ACESSORES_METAS'],
  ];

  const ctx2 = {};
  vm.createContext(ctx2);
  vm.runInContext(pedacos.join('\n'), ctx2);   // chaveData, parseBRL, parseDataFlex…

  for (const [nomeCols, nomeAc] of pares) {
    const lCols = extrairLinha('const ' + nomeCols + '=');
    const bAc = extrair('const ' + nomeAc + '=');
    if (!lCols || !bAc) { ok(nomeCols + ' e ' + nomeAc + ' encontrados', false); continue; }

    // `const` no vm fica no escopo léxico e não vira propriedade do contexto;
    // `var` vira. Por isso a troca antes de executar.
    vm.runInContext(lCols.replace(/^const /, 'var ') + '\n' +
                    bAc.replace(/^const /, 'var ') + ';', ctx2);
    const cols = ctx2[nomeCols].filter(Boolean);   // "" = coluna de ações
    const ac = ctx2[nomeAc];

    const semAcessor = cols.filter(c => typeof ac[c] !== 'function');
    ok(nomeCols + ': toda coluna ordena', semAcessor.length === 0,
       'sem acessor: ' + semAcessor.join(', '));

    // O inverso também importa: acessor órfão é rótulo que mudou e ninguém
    // atualizou dos dois lados.
    const orfaos = Object.keys(ac).filter(k => cols.indexOf(k) === -1);
    ok(nomeAc + ': nenhum acessor órfão', orfaos.length === 0,
       'sobrando: ' + orfaos.join(', '));
  }
}

// ── 15. Mês atual = a fatura que ainda se vai pagar ──────────────────────────
console.log('');
console.log('=== 15. diaDoCartao / mesAtualKey ===');
{
  const DC = ctx.diaDoCartao;
  eq('lê o vencimento dos cartões',
     DC([{ vencimento: '10' }, { vencimento: '10' }], 'vencimento'), 10);
  eq('lê o fechamento pelo mesmo caminho',
     DC([{ fechamento: '3' }], 'fechamento'), 3);
  eq('vence o mais frequente',
     DC([{ vencimento: '10' }, { vencimento: '10' }, { vencimento: '5' }], 'vencimento'), 10);
  eq('empate resolve pelo menor',
     DC([{ vencimento: '10' }, { vencimento: '5' }], 'vencimento'), 5);
  eq('sem cartões devolve 0', DC([], 'vencimento'), 0);
  eq('undefined é seguro', DC(undefined, 'vencimento'), 0);
  eq('campo ausente devolve 0', DC([{ fechamento: '3' }], 'vencimento'), 0);

  // O caso real que motivou a defesa: o Sheets devolvia o dia 3 como a data
  // "1900-01-02", parseInt dava 1900, e o valor tinha que ser descartado em
  // vez de virar mês errado.
  eq('valor fora de 1..31 é descartado',
     DC([{ vencimento: '1900-01-09' }, { vencimento: '10' }], 'vencimento'), 10);
  eq('só lixo devolve 0', DC([{ vencimento: '1900-01-09' }], 'vencimento'), 0);

  // mesAtualKey depende de "hoje", então o teste fixa a RELAÇÃO entre a data de
  // hoje e o dia de vencimento, que é o que a regra realmente decide.
  const hoje = new Date();
  const dia = hoje.getDate();
  const mesCal = ctx.mesKey(hoje.getFullYear(), hoje.getMonth());

  eq('sem cartão sincronizado, cai no mês do calendário',
     ctx.mesAtualKey([]), mesCal);
  ok('vencimento no fim do mês mantém o app no mês corrente',
     dia > 31 || ctx.mesAtualKey([{ vencimento: '31' }]) === mesCal);
  ok('vencimento já passado joga para o mês seguinte',
     dia <= 1 || ctx.mesAtualKey([{ vencimento: '1' }]) === ctx.mesProximo(mesCal));

  // A regressão que este desenho conserta: ancorado no FECHAMENTO (3), o dia 4
  // de setembro caía em OUTUBRO. Ancorado no VENCIMENTO (10), fica em setembro
  // — a fatura que se está fechando.
  ok('entre o fechamento e o vencimento, o app fica na fatura a pagar',
     dia < 3 || dia > 10 ||
     ctx.mesAtualKey([{ fechamento: '3', vencimento: '10' }]) === mesCal);
}

// ── 16. Fatura fechada no banco que o Pluggy ainda não entregou ──────────────
// O caso real: a conciliação descarta cartão sem fatura do banco, então
// exatamente quando o dado some é que o aviso deixa de aparecer. Uma fatura de
// setembro incompleta passou por completa por causa disso.
console.log('');
console.log('=== 16. faturasPendentesDoBanco ===');
{
  const FP = ctx.faturasPendentesDoBanco;
  const black = { accountId: 'acc-1', fechamento: '3' };
  const plat = { accountId: 'acc-2', fechamento: '3' };
  const nomes = xs => xs.map(c => c.accountId);

  // Setembro fecha 03/09. Em 04/09 já fechou e a fatura não veio -> avisa.
  eq('fechou ontem e a fatura não veio: avisa',
     nomes(FP('2026-09', [black], [], new Date(2026, 8, 4))), ['acc-1']);
  eq('avisa para cada cartão sem fatura',
     nomes(FP('2026-09', [black, plat], [], new Date(2026, 8, 4))), ['acc-1', 'acc-2']);
  eq('fatura presente: nada a avisar',
     nomes(FP('2026-09', [black],
              [{ accountId: 'acc-1', mesRef: '2026-09' }], new Date(2026, 8, 4))), []);
  eq('avisa só do cartão que falta',
     nomes(FP('2026-09', [black, plat],
              [{ accountId: 'acc-1', mesRef: '2026-09' }], new Date(2026, 8, 4))), ['acc-2']);

  // Antes do fechamento é NORMAL não ter fatura — avisar aqui seria ruído
  // mensal, e ruído mensal é aviso que ninguém mais lê.
  eq('antes do fechamento não avisa',
     nomes(FP('2026-09', [black], [], new Date(2026, 8, 2))), []);
  eq('no dia exato do fechamento já avisa',
     nomes(FP('2026-09', [black], [], new Date(2026, 8, 3))), ['acc-1']);

  // Fatura de outro mês não serve de prova para este.
  eq('fatura de outro mês não conta',
     nomes(FP('2026-09', [black],
              [{ accountId: 'acc-1', mesRef: '2026-08' }], new Date(2026, 8, 4))), ['acc-1']);

  // Sem ciclo conhecido, calar. Foi o "1900-01-02" que ensinou: valor sujo não
  // pode virar acusação de fatura faltando.
  eq('sem dia de fechamento não opina',
     nomes(FP('2026-09', [{ accountId: 'acc-3', fechamento: '' }], [], new Date(2026, 8, 4))), []);
  eq('fechamento inválido não opina',
     nomes(FP('2026-09', [{ accountId: 'acc-3', fechamento: '1900-01-02' }], [],
              new Date(2026, 8, 4))), []);

  eq('sem cartões devolve vazio', nomes(FP('2026-09', [], [], new Date(2026, 8, 4))), []);
  eq('mesRef inválido é seguro', nomes(FP('lixo', [black], [], new Date(2026, 8, 4))), []);
  eq('undefined é seguro', nomes(FP('2026-09', undefined, undefined, new Date(2026, 8, 4))), []);
}

// ── 17. Data/hora da planilha ────────────────────────────────────────────────
// Terceira aparição da mesma família de bug: valor gravado com tipo, lido de
// volta como texto localizado. Aqui o estrago foi "Sincronizado há 149d" logo
// depois de um sync — 04/09 lido como 9 de abril.
console.log('');
console.log('=== 17. parseDataHora / horasDesde ===');
{
  const PD = ctx.parseDataHora;
  const iso = d => d ? d.toISOString().slice(0, 19) : null;

  // O caso real, medido: a célula devolvia isto e o app dizia 149 dias.
  eq('dd/mm/aaaa hh:mm:ss é lido como setembro, não abril',
     iso(PD('04/09/2026 16:37:58')), '2026-09-04T19:37:58');
  eq('sem segundos', iso(PD('04/09/2026 16:37')), '2026-09-04T19:37:00');
  eq('só a data', iso(PD('04/09/2026')), '2026-09-04T03:00:00');
  eq('um dígito no dia e no mês', iso(PD('4/9/2026 16:37:58')), '2026-09-04T19:37:58');

  // ISO continua funcionando — é como pluggy_atualizado_em sempre chegou, e é
  // por isso que aquele valor nunca errou.
  eq('ISO com Z passa direto',
     iso(PD('2026-09-04T19:37:58.000Z')), '2026-09-04T19:37:58');
  eq('ISO só data', iso(PD('2026-09-04')), '2026-09-04T00:00:00');

  eq('vazio devolve null', PD(''), null);
  eq('null devolve null', PD(null), null);
  eq('texto sem data devolve null', PD('nunca'), null);

  // A prova de que os dois formatos concordam: mesmo instante, mesma leitura.
  ok('dd/mm/aaaa e ISO do mesmo instante dão a mesma data',
     iso(PD('04/09/2026 16:37:58')) === iso(PD('2026-09-04T16:37:58')));

  // E a discriminante: sem o tratamento, o dia 04/09 viraria 09/04.
  ok('não confunde dia com mês quando os dois são válidos',
     PD('04/09/2026').getMonth() === 8);

  const HD = ctx.horasDesde;
  eq('sem valor não calcula idade', HD(''), null);
  eq('lixo não calcula idade', HD('nunca'), null);
  const umaHoraAtras = new Date(Date.now() - 3600000);
  ok('ISO de uma hora atrás dá ~1h',
     Math.abs(HD(umaHoraAtras.toISOString()) - 1) < 0.02);
  // A mesma hora escrita à brasileira tem que dar a MESMA idade — era aqui que
  // saíam os 149 dias.
  const br = String(umaHoraAtras.getDate()).padStart(2, '0') + '/' +
             String(umaHoraAtras.getMonth() + 1).padStart(2, '0') + '/' +
             umaHoraAtras.getFullYear() + ' ' +
             String(umaHoraAtras.getHours()).padStart(2, '0') + ':' +
             String(umaHoraAtras.getMinutes()).padStart(2, '0') + ':' +
             String(umaHoraAtras.getSeconds()).padStart(2, '0');
  ok('a mesma hora no formato do Sheets dá a mesma idade',
     Math.abs(HD(br) - 1) < 0.02);

  // tempoRelativo e horasDesde têm que CONCORDAR. Foi exatamente aqui que o
  // bug voltou: a correção dos "149d" passou por horasDesde e esqueceu de
  // tempoRelativo, que é quem escreve o texto da tela. O sintoma reapareceu
  // como "Sincronizado há 31d" ao lado de "banco lido há 3 min".
  const TR = ctx.tempoRelativo;
  eq('tempoRelativo entende o formato do Sheets', TR(br), 'há 1h');
  eq('e concorda com o ISO do mesmo instante', TR(umaHoraAtras.toISOString()), 'há 1h');
  ok('nenhuma das duas funções cai em "dias" para uma hora atrás',
     TR(br).indexOf('d') === -1 && Math.abs(HD(br)) < 2, TR(br));
  eq('lixo vira string vazia, não "NaN"', TR('nunca'), '');
}

// -- 18. Layout: o piso de min-content -----------------------------------
// Analise estatica do fonte, nao execucao: layout nao roda aqui. Mas a CAUSA
// da' para ver no texto, e ela mordeu duas vezes seguidas -- uma descricao
// longa ("IOF INTERNACIONAL - ANTHROPIC* CLAUDE SUBSAN FRANCISCOUSA")
// esticava o cartao para alem da tela e a pagina inteira passava a arrastar
// para o lado no celular.
//
// Um track "1fr" e' "minmax(auto,1fr)", e esse auto tem como MINIMO o
// min-content do item. Nao cabendo, o track cresce em vez de o texto encolher
// -- truncate e overflow:hidden nao salvam, porque o piso e' calculado antes.
// "minmax(0,1fr)" remove o piso, e e' o que "grid-cols-N" do Tailwind gera.
//
// Escrito sem expressao regular de proposito: os scripts deste projeto sao
// colados por heredoc, que come barra invertida.
{
  console.log('');
  console.log('-- 18. Layout: nenhum grid com piso de min-content --');

  // 18a. grids inline. Tira todo minmax(...) e ve se sobrou algum 1fr cru.
  const trechos = src.split('gridTemplateColumns:').slice(1).map(t => t.slice(0, 160));
  const crus = trechos.filter(t => {
    let limpo = t;
    while (limpo.includes('minmax(')) {
      const i = limpo.indexOf('minmax(');
      const j = limpo.indexOf(')', i);
      if (j === -1) break;
      limpo = limpo.slice(0, i) + limpo.slice(j + 1);
    }
    return limpo.includes('1fr');
  });
  ok('nenhum gridTemplateColumns inline usa 1fr sem minmax',
     crus.length === 0, crus.map(t => t.slice(0, 60)).join(' | '));

  // 18b. listas em grid do Tailwind. So' vale quando ha' gap-: um
  // "grid place-items-center" de icone unico nao precisa de coluna.
  const listas = src.split('className="').slice(1)
    .map(t => t.split('"')[0])
    .filter(c => (' ' + c + ' ').includes(' grid ') && c.includes('gap-'));
  const semCols = listas.filter(c => !c.includes('grid-cols-'));
  // 18c. Controles de tabela com largura cravada em px.
  // Mesma familia do 18a/18b: layout que nao sabe encolher. Um <input> de
  // 140px dentro de um <td> nao tem como ceder espaco -- ou a tabela cabe, ou
  // vaza pela direita e leva a ultima coluna (a dos botoes) para fora da tela.
  // Em % ela distribui o que tem; o minWidth no td e' o piso.
  const rigidos = [];
  ['inp,width:', 'sel,width:'].forEach(pref => {
    src.split(pref).slice(1).forEach(t => {
      if (t[0] >= '0' && t[0] <= '9') rigidos.push(pref + parseInt(t, 10));
    });
  });
  src.split('<DonoSelect').slice(1).forEach(t => {
    const m = t.slice(0, 200).match(/width=[{](\d+)[}]/);
    if (m) rigidos.push('DonoSelect width=' + m[1]);
  });
  ok('nenhum controle de tabela com largura cravada em px',
     rigidos.length === 0, rigidos.join(' | '));

  ok('toda lista `grid ... gap-*` declara grid-cols',
     semCols.length === 0, semCols.join(' | '));
  ok('as listas de cartoes existem e foram conferidas', listas.length >= 5,
     'achou ' + listas.length);
}

// -- 19. Tipografia: a escala e' a unica fonte de tamanho ------------------
// Eram onze tamanhos soltos (9,10,11,12,13,14,15,19,20,22,26...), sem regra de
// quando usar qual e sem nenhuma diferenca entre celular e desktop. Viraram
// oito tokens em src/index.css, e so' eles mudam no @media -- e' o que faz o
// mesmo componente encolher no desktop e crescer no celular sem um `isMobile`
// no meio. Um px cravado aqui e' invisivel: nao quebra nada, so' fica fora da
// escala para sempre.
//
// Os tamanhos de GLIFO ficam de fora: o X de fechar (20), o icone do login
// (26) e o emoji do empty state (34) sao desenho, nao tipografia.
{
  console.log('');
  console.log('-- 19. Tipografia: nenhum tamanho fora da escala --');
  const GLIFOS = [20, 26, 34];

  const px = src.split('text-[').slice(1)
    .map(t => t.split(']')[0])
    .filter(t => t.endsWith('px'));
  ok('nenhum text-[Npx] cravado no JSX', px.length === 0, px.join(' | '));

  const inline = src.split('fontSize:').slice(1)
    .map(t => parseInt(t, 10))
    .filter(n => !isNaN(n));
  const fora = inline.filter(n => GLIFOS.indexOf(n) === -1);
  ok('nenhum fontSize numerico fora dos glifos conhecidos',
     fora.length === 0, fora.join(', '));

  // Os nomes padrao do Tailwind convivem com a escala e ninguem sabe qual
  // venceu ao bater o olho. Dentro de src/components/ui valem -- aquilo e'
  // codigo vendorizado -- mas nao no App.jsx.
  const PADRAO = ['text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl',
                  'text-2xl', 'text-3xl', 'text-4xl', 'text-5xl'];
  const usados = [];
  src.split('className=').slice(1).forEach(t => {
    const aspas = t.indexOf('"');
    if (aspas === -1 || aspas > 3) return;
    const valor = t.slice(aspas + 1).split('"')[0];
    valor.split(/[\s]+/).forEach(cls => {
      const puro = cls.indexOf(':') >= 0 ? cls.slice(cls.lastIndexOf(':') + 1) : cls;
      if (PADRAO.indexOf(puro) >= 0 && usados.indexOf(puro) === -1) usados.push(puro);
    });
  });
  ok('nenhum tamanho padrao do Tailwind no App.jsx', usados.length === 0,
     usados.join(', '));

  // A escala so' serve para alguma coisa se estiver em uso.
  const emUso = ['micro', 'meta', 'small', 'body', 'strong', 'lead', 'title', 'hero']
    .filter(t => src.indexOf('text-' + t) >= 0 || src.indexOf('--fs-' + t) >= 0);
  ok('os oito degraus da escala estao todos em uso', emUso.length === 8,
     'em uso: ' + emUso.join(', '));
}

// ── 20. Categorias (épico Metas e Reserva, H1) ──────────────────────────────
// As descrições são as do Pluggy como chegam de verdade: com a cidade colada
// no nome ("BERGAMINSAO PAULOBRA"). É isso que decide onde dá para usar \b.
console.log('\n=== 20. Categorias: regra, dicionário, cobertura ===');
{
  const cat = t => ctx.categoriaPorRegra(t);
  const casos = [
    ['SUPERMERCADOS BERGAMINSAO PAULOBRA', 'Mercado'],
    ['ANDORINHA HIPERSAO PAULOBRA', 'Mercado'],
    ['PAO DE ACUCAR 123', 'Mercado'],
    ['RITA DE SOUSA-PAO DESAO PAULOBRA', 'Comer fora'],
    ['99Food *ARCOS DOURADOSSao PauloBRA', 'Comer fora'],
    ['POSTOJACANALTDASAO PAULOBRA', 'Combustível'],
    ['AutoPostoBrazaoSAO PAULOBRA', 'Combustível'],
    ['P T R COMERCIAL DE GASSAO PAULOBRA', 'Contas da casa'],
    ['CONTA VIVOSAO PAULOBRA', 'Contas da casa'],
    ['Conta de Luz', 'Contas da casa'],
    ['AmazonPrimeBRSAO PAULOBRA', 'Assinaturas'],
    ['AMAZON BR *Amazon BRSao PauloBRA', 'Compras'],
    ['IOF INTERNACIONAL - ANTHROPIC* CLAUDE SUBSAN FRANCISCOUSA', 'Assinaturas'],
    ['Pier SeguradoraSao PauloBRA', 'Carro'],
    ['TagItau *RecargaSAO PAULOBRA', 'Carro'],
    ['DwcEstacionamentoSAO PAULOBRA', 'Carro'],
    ['Estacionamento mensal', 'Moradia'],
    ['Aluguel', 'Moradia'],
    ['Condomínio', 'Moradia'],
    ['Ajuda de Custo Goretti', 'Família'],
    ['RAIA DROGASIL SASAO PAULOBRA', 'Saúde'],
    ['Cartao C6', 'Dia a dia (C6)'],
    ['LIS', 'Tarifas e juros'],
    ['Caixinha do Cauã', 'Investimento'],
    ['AIRBNB * HMP3QS4Y5', 'Viagem e lazer'],
    ['Playstation 5 (13/21)', 'Compras'],
  ];
  casos.forEach(([t, esp]) => eq('regra: ' + t, cat(t), esp));

  // Os curtos com \b não podem casar dentro de outra palavra.
  eq('GASOLINA não vira conta de gás', cat('GASOLINA'), 'Combustível');
  eq('PRAIA não vira farmácia (RAIA)', cat('PRAIA GRANDE HOTEL'), 'Viagem e lazer');
  eq('estabelecimento desconhecido fica sem categoria', cat('JIM.COM* TEAM NB'), '');
  eq('texto vazio fica sem categoria', cat(''), '');

  // Coerência da tabela: toda categoria das regras existe e toda regex compila.
  const vmCat = {};
  vm.createContext(vmCat);
  vm.runInContext(extrair('const CATEGORIAS=').replace(/^const /, 'var ') + ';\n' +
                  extrair('function regrasCategoria('), vmCat);
  const regras = vmCat.regrasCategoria();
  const fantasmas = regras.map(r => r[0]).filter(c => !vmCat.CATEGORIAS[c]);
  ok('toda categoria das regras existe em CATEGORIAS', fantasmas.length === 0, fantasmas.join(', '));
  const grupos = Object.values(vmCat.CATEGORIAS).filter(g => ['NEC', 'DES', 'INV'].indexOf(g) === -1);
  ok('toda categoria cai em NEC, DES ou INV', grupos.length === 0, grupos.join(', '));
  let quebradas = [];
  regras.forEach(([c, ps]) => ps.forEach(p => { try { new RegExp(p); } catch (e) { quebradas.push(c + ': ' + p); } }));
  ok('toda regex das regras compila', quebradas.length === 0, quebradas.join(' | '));

  // Precedência: dicionário > regra pela descrição > regra pela obs.
  const dCat = [{ key: 'BERGAMIN', dono: '', parcelas: 'VARIÁVEL', obs: '', categoria: 'Compras' }];
  const c1 = ctx.categoriaDe('SUPERMERCADOS BERGAMINSAO PAULOBRA', dCat, '');
  eq('o dicionário vence a regra', [c1.categoria, c1.fonte], ['Compras', 'dicionario']);
  const c2 = ctx.categoriaDe('SUPERMERCADOS BERGAMINSAO PAULOBRA',
    [{ key: 'BERGAMIN', dono: '', categoria: 'Categoria Inventada' }], '');
  eq('categoria inexistente no dicionário é ignorada', [c2.categoria, c2.fonte], ['Mercado', 'regra']);
  const c3 = ctx.categoriaDe('JIM.COM* TEAM NB', [], 'Consultoria academia');
  eq('sem regra na descrição, a obs decide', [c3.categoria, c3.fonte], ['Assinaturas', 'obs']);
  const c4 = ctx.categoriaDe('SUPERMERCADOS BERGAMINSAO PAULOBRA', [], 'presente');
  eq('a descrição vence a obs', c4.categoria, 'Mercado');
  const c5 = ctx.categoriaDe('JIM.COM* TEAM NB', [{ key: 'NETFLIX', dono: 'Caulin', categoria: '' }], '');
  eq('entrada de dicionário sem categoria não categoriza', c5.categoria, '');

  // Coluna E nova: linha antiga continua igual; linha só de categoria fica sem dono.
  eq('linha legada (4 colunas) mantém o dono padrão',
     ctx.rowToDict(['NETFLIX', '', 'RECORRENTE', 'x']), { key: 'NETFLIX', dono: 'Caulin', parcelas: 'RECORRENTE', obs: 'x', categoria: '' });
  eq('linha só de categoria fica sem dono',
     ctx.rowToDict(['BERGAMIN', '', 'VARIÁVEL', '', 'Mercado']).dono, '');
  eq('dictToRow grava as 5 colunas',
     ctx.dictToRow({ key: 'K', dono: 'Dividido', parcelas: 'RECORRENTE', obs: 'o', categoria: 'Mercado' }),
     ['K', 'Dividido', 'RECORRENTE', 'o', 'Mercado']);
  eq('ida e volta preservam a categoria',
     ctx.rowToDict(ctx.dictToRow({ key: 'K', dono: '', parcelas: 'VARIÁVEL', obs: '', categoria: 'Saúde' })).categoria, 'Saúde');

  // Entrada só de categoria NÃO pode decidir dono: a transação segue "nova".
  const soCat = [{ key: 'LOJA XPTO', dono: '', parcelas: 'VARIÁVEL', obs: '', categoria: 'Compras' }];
  const rm = ctx.mergeFatura([tx({})], {}, soCat, cartoes,
    { mesRef: '2026-08', mostrarIgnoradas: false, mostrarPagamentos: false });
  eq('entrada só de categoria não atribui dono', rm[0].dono, '');
  eq('e a transação continua destacada como nova', rm[0].isNew, true);
  eq('dictDeDono descarta a entrada só de categoria', ctx.dictDeDono(soCat).length, 0);

  // Cobertura pelo VALOR, não pela contagem.
  const cob = ctx.coberturaCategorias([
    { texto: 'SUPERMERCADOS BERGAMINSAO PAULOBRA', valor: 100 },
    { texto: 'JIM.COM* TEAM NB', valor: 50 },
    { texto: 'JIM.COM* TEAM NB', valor: 50 },
    { texto: 'qualquer coisa', categoria: 'Investimento', valor: 30 },
    { texto: 'DESC ANTECIPA PARCELAS', valor: -20 },
    { texto: 'zerado', valor: 0 },
  ], []);
  eq('cobertura: total pelo módulo (estorno conta)', cob.total, 250);
  eq('cobertura: categorizado', cob.comCategoria, 150);
  eq('cobertura: pendência agrupada por descrição', cob.semCategoria,
     [{ texto: 'JIM.COM* TEAM NB', valor: 100, n: 2 }]);
  eq('mês vazio conta como 100% (nada a categorizar)', ctx.coberturaCategorias([], []).pct, 1);
}

// ── 21. Metas do orçamento (épico Metas e Reserva, H2) ──────────────────────
// Valores de fixture, redondos e inventados: o plano real mora só na planilha.
console.log('\n=== 21. METAS: leitura, vigência das fases, avisos ===');
{
  const pm = ctx.parseMesMeta;
  eq('mês no formato da chave passa direto', pm('2027-04'), '2027-04');
  eq('mês sem zero à esquerda', pm('2027-4'), '2027-04');
  eq('data ISO vira mês', pm('2027-04-01'), '2027-04');
  eq('data que o Sheets formatou (dd/mm/aaaa) vira mês', pm('01/04/2027'), '2027-04');
  eq('mm/aaaa vira mês', pm('04/2027'), '2027-04');
  eq('vazio continua vazio (sem limite)', pm(''), '');
  eq('texto ilegível volta intacto, para o aviso apontar', pm('abril'), 'abril');
  eq('mês 13 não é aceito', pm('2027-13'), '2027-13');

  const lida = ctx.rowToMeta(['regra', 'NEC', '40%', '2027-01', '', 'obs']);
  eq('rowToMeta normaliza tipo e tira o %', [lida.tipo, lida.chave, lida.valor, lida.mesInicio, lida.mesFim],
     ['REGRA', 'NEC', 40, '2027-01', '']);
  eq('rowToMeta lê valor no formato BR', ctx.rowToMeta(['TETO', 'Mercado', '600,50']).valor, 600.5);
  eq('metaToRow grava as 6 colunas, valor como texto',
     ctx.metaToRow({ tipo: 'TETO', chave: 'Mercado', valor: 600, mesInicio: '2027-01', mesFim: '', obs: 'x' }),
     ['TETO', 'Mercado', '600', '2027-01', '', 'x']);

  const L = (tipo, chave, valor, mesInicio, mesFim) => ({ tipo, chave, valor, mesInicio: mesInicio || '', mesFim: mesFim || '', obs: '' });
  const plano = [
    L('REGRA', 'NEC', 40, '2027-01'), L('REGRA', 'DES', 30, '2027-01'), L('REGRA', 'INV', 30, '2027-01'),
    L('REGRA', 'NEC', 50, '2027-04'), L('REGRA', 'DES', 25, '2027-04'), L('REGRA', 'INV', 15, '2027-04'),
    L('APORTE', 'MENSAL', 1000, '2027-01'), L('APORTE', 'MENSAL', 1500, '2027-03'), L('APORTE', 'MENSAL', 500, '2027-04'),
    L('TETO', 'Mercado', 600, '2027-01'),
    L('TETO', 'Moradia', 1000, '2027-01', '2027-03'), L('TETO', 'Moradia', 2000, '2027-04'),
    L('META', 'RESERVA', 20000),
  ];
  const V = mes => ctx.metasVigentes(plano, mes);
  eq('fev: a regra da fase 1', V('2027-02').regra, { NEC: 40, DES: 30, INV: 30 });
  eq('fev: aporte da fase 1', V('2027-02').aporte.valor, 1000);
  eq('mar: a fase nova do aporte substitui a anterior sem fechá-la', V('2027-03').aporte.valor, 1500);
  eq('mar: ainda na regra antiga', V('2027-03').regra.NEC, 40);
  eq('abr (mês da mudança): a regra troca', V('2027-04').regra, { NEC: 50, DES: 25, INV: 15 });
  eq('abr: o aporte cai', V('2027-04').aporte.valor, 500);
  eq('abr: o teto de Moradia troca (o antigo tinha "Até")', V('2027-04').tetos.Moradia, 2000);
  eq('abr: o teto que não mudou continua', V('2027-04').tetos.Mercado, 600);
  eq('antes de tudo começar: sem regra', V('2026-12').regra, {});
  eq('antes de tudo começar: sem aporte', V('2026-12').aporte, null);
  eq('linha sem vigência vale sempre', V('2026-12').metas.RESERVA, 20000);

  const sujos = [
    L('REGRA', 'NEC', 40, '2027-01'), L('XPTO', 'NEC', 99, '2027-01'),
    L('REGRA', 'DES', 30, 'abril'),
  ];
  eq('tipo inexistente e mês ilegível ficam fora do plano', ctx.metasVigentes(sujos, '2027-05').regra, { NEC: 40 });
  const empate = [L('APORTE', 'MENSAL', 100, '2027-01'), L('APORTE', 'MENSAL', 200, '2027-01')];
  eq('empate de início: vence a última linha', ctx.metasVigentes(empate, '2027-01').aporte.valor, 200);

  eq('plano coerente não gera aviso', ctx.avisosMetas(plano), []);
  const ruins = ctx.avisosMetas([
    L('XPTO', 'NEC', 1, '2027-01'),
    L('TETO', 'Categoria Inventada', 100, '2027-01'),
    L('REGRA', 'ABC', 10, '2027-01'),
    L('APORTE', 'MENSAL', 100, 'abril'),
    L('APORTE', 'MENSAL', 100, '2027-05', '2027-02'),
    L('META', 'RESERVA', 0),
    L('REGRA', 'NEC', 60, '2027-06'), L('REGRA', 'DES', 30, '2027-06'), L('REGRA', 'INV', 20, '2027-06'),
  ]);
  const tem = trecho => ruins.some(a => a.indexOf(trecho) >= 0);
  ok('aviso: tipo inexistente', tem('tipo "XPTO"'), ruins.join(' | '));
  ok('aviso: categoria inexistente no teto', tem('categoria "Categoria Inventada"'), ruins.join(' | '));
  ok('aviso: chave inválida para o tipo', tem('REGRA aceita só'), ruins.join(' | '));
  ok('aviso: mês ilegível', tem('"abril" ilegível'), ruins.join(' | '));
  ok('aviso: termina antes de começar', tem('termina antes'), ruins.join(' | '));
  ok('aviso: valor zero', tem('maior que zero'), ruins.join(' | '));
  ok('aviso: regra acima de 100%', tem('110% passa de 100%'), ruins.join(' | '));
  eq('soma abaixo de 100 é folga, não erro',
     ctx.avisosMetas([L('REGRA', 'NEC', 50, '2027-01'), L('REGRA', 'DES', 25, '2027-01'), L('REGRA', 'INV', 15, '2027-01')]), []);
}

// ── 22. O mês contra o plano (épico Metas e Reserva, H3) ─────────────────────
// Mês inventado, conferido à mão. Valores redondos de fixture: o plano real mora
// só na planilha. Pessoa = Caulin; a função não sabe nome nenhum.
console.log('\n=== 22. calcMetas: o mês contra o plano ===');
{
  let n = 0;
  const M = (tipo, chave, valor, ini) => ({ id: 'm' + (++n), tipo, chave, valor, mesInicio: ini, mesFim: '', obs: '' });
  const metas = [
    M('REGRA', 'NEC', 50, '2027-01'), M('REGRA', 'DES', 30, '2027-01'), M('REGRA', 'INV', 20, '2027-01'),
    M('TETO', 'Mercado', 300, '2027-01'), M('TETO', 'Comer fora', 100, '2027-01'), M('TETO', 'Assinaturas', 50, '2027-01'),
    M('APORTE', 'MENSAL', 1000, '2027-01'), M('META', 'RESERVA', 20000, '2027-01'),
    // Plano seguinte: só uma linha nova com início posterior.
    M('REGRA', 'NEC', 60, '2027-04'), M('REGRA', 'DES', 25, '2027-04'), M('REGRA', 'INV', 10, '2027-04'),
  ];
  const C = (transacao, valor, dono, tipo, obs) => ({ transacao, valor, dono, tipo: tipo || 'DESPESA', obs: obs || '' });
  const contas = [
    C('Salário A', '6000', 'Caulin', 'RENDA'),
    C('Salário B', '4000', 'Caulin', 'RENDA'),
    C('Parte Luanna', '3000', 'Luanna', 'RENDA'),               // devolução: não é renda dele
    C('Aluguel', '2000', 'Dividido', 'DESPESA FIXA'),            // Moradia 1000
    C('Conta de Luz', '200', 'Dividido', 'DESPESA FIXA', 'ENEL'), // Contas da casa 100
    C('Ajuda de Custo Goretti', '300', 'Dividido', 'DESPESA FIXA'), // Família 150
    C('Envelope C6', '700', 'Caulin', 'DESPESA FIXA'),           // Dia a dia 700 (DES, apesar de fixa)
    C('Caixa JBL', '195,31', 'Luanna'),                           // só dela: fora
    C('Tesouro', '500', 'Caulin', 'INVESTIMENTO'),                // Investimento 500 (pela aba)
    C('Coisa estranha', '50', 'Caulin', 'DESPESA', 'presente'),   // Compras 50, pela obs
    C('XPTO sem nome', '40', 'Caulin'),                           // sem categoria
  ];
  const invest = [{ descricao: 'Reserva', valor: '600', dono: 'Caulin', obs: '' }]; // Investimento 600
  const T = (nome, valor, dono, extra) => Object.assign({ nome, valor, dono, obs: '', natureza: 'COMPRA', ignorada: false }, extra || {});
  const cartao = [
    T('SUPERMERCADO BERGAMIN', 400, 'Dividido'),                  // Mercado 200
    T('IFOOD *LANCHE', 150, 'Caulin'),                            // Comer fora 150
    T('IFOOD *LANCHE', -30, 'Caulin', { natureza: 'ESTORNO' }),   // abate: Comer fora 120
    T('PAGAMENTO FATURA', 5000, 'Caulin', { natureza: 'PAGAMENTO' }), // fora
    T('AMAZON', 90, 'Caulin', { ignorada: true }),                // fora
    T('SHOPEE', 80, ''),                                          // sem dono: fora, mas contado
    T('SHEIN', 60, 'Luanna'),                                     // só dela: fora
    T('POSTO SHELL', 120, 'Caulin+Rafael'),                       // Combustível 60
  ];
  const base = { contas, invest, cartao, dict: [], metas, mesRef: '2027-02', pessoa: 'Caulin' };
  const r = ctx.calcMetas(base);
  const cat = nome => (r.categorias.find(c => c.categoria === nome) || {}).valor;
  const perto = (a, b) => Math.abs(a - b) < 0.005;

  eq('renda = só a parte dele nas linhas RENDA (devolução fora)', r.renda, 10000);
  eq('Moradia: aluguel dividido entra pela metade', cat('Moradia'), 1000);
  eq('Contas da casa', cat('Contas da casa'), 100);
  eq('Família', cat('Família'), 150);
  eq('Mercado do cartão, dividido', cat('Mercado'), 200);
  eq('Combustível rateado com terceiro: ÷2', cat('Combustível'), 60);
  eq('estorno abate da própria categoria', cat('Comer fora'), 120);
  eq('despesa fixa pode ser desejo: o grupo sai da categoria', [cat('Dia a dia (C6)'), r.categorias.find(c => c.categoria === 'Dia a dia (C6)').grupo], [700, 'DES']);
  eq('categoria pela obs quando a descrição não diz nada', cat('Compras'), 50);
  eq('investimento: o da aba e o tipo INVESTIMENTO das contas', cat('Investimento'), 1100);
  ok('pagamento de fatura fica fora', !r.linhas.some(l => l.texto === 'PAGAMENTO FATURA'));
  ok('transação ignorada fica fora', !r.linhas.some(l => l.texto === 'AMAZON'));
  ok('lançamento só de outra pessoa fica fora', !r.linhas.some(l => l.texto === 'SHEIN' || l.texto === 'Caixa JBL'));
  eq('cartão sem dono é contado à parte, para avisar', r.semDono, 80);
  eq('sem categoria', [r.semCategoria.valor, r.semCategoria.n], [40, 1]);

  eq('grupos', [r.grupos.NEC.valor, r.grupos.DES.valor, r.grupos.INV.valor], [1510, 870, 1100]);
  eq('total', r.total, 3520);
  ok('categorias + sem categoria fecham o total',
     perto(r.categorias.reduce((a, c) => a + c.valor, 0) + r.semCategoria.valor, r.total));
  ok('grupos + sem categoria fecham o total',
     perto(r.grupos.NEC.valor + r.grupos.DES.valor + r.grupos.INV.valor + r.semCategoria.valor, r.total));
  eq('sobra = renda − total', r.sobra, 6480);
  ok('percentual sobre a renda', perto(r.grupos.NEC.pct, 15.1) && perto(r.grupos.DES.pct, 8.7) && perto(r.grupos.INV.pct, 11));
  eq('necessidade abaixo do teto está ok', [r.grupos.NEC.sentido, r.grupos.NEC.ok], ['teto', true]);
  eq('investimento abaixo do piso NÃO está ok', [r.grupos.INV.sentido, r.grupos.INV.ok], ['piso', false]);
  eq('limite em reais do grupo', r.grupos.NEC.limite, 5000);
  eq('estouro de teto', r.estouros.map(c => c.categoria), ['Comer fora']);
  eq('categoria com teto e sem gasto aparece com zero', [cat('Assinaturas'), r.categorias.find(c => c.categoria === 'Assinaturas').teto], [0, 50]);
  eq('uso do teto', r.categorias.find(c => c.categoria === 'Mercado').usoTeto, 200 / 300);
  eq('aporte do mês: planejado × realizado', r.aporte, { planejado: 1000, desde: '2027-01', realizado: 1100, feito: true });
  eq('meta da reserva vigente', r.metaReserva, 20000);
  eq('categorias em ordem de grupo (NEC, DES, INV)', [...new Set(r.categorias.map(c => c.grupo))], ['NEC', 'DES', 'INV']);

  const abril = ctx.calcMetas(Object.assign({}, base, { mesRef: '2027-04' }));
  eq('plano novo vale pela vigência, sem código novo', [abril.grupos.NEC.meta, abril.grupos.INV.meta, abril.grupos.INV.ok], [60, 10, true]);

  const comDict = ctx.calcMetas(Object.assign({}, base, { dict: [{ key: 'XPTO', dono: '', categoria: 'Viagem e lazer' }] }));
  eq('dicionário categoriza o que a regra não pegou', [comDict.semCategoria.valor, comDict.categorias.find(c => c.categoria === 'Viagem e lazer').valor], [0, 40]);

  const semPlano = ctx.calcMetas(Object.assign({}, base, { metas: [] }));
  eq('sem plano: nada a julgar, mas os números existem', [semPlano.temPlano, semPlano.grupos.NEC.ok, semPlano.aporte, semPlano.total], [false, null, null, 3520]);
  const semRenda = ctx.calcMetas(Object.assign({}, base, { contas: contas.filter(c => c.tipo !== 'RENDA') }));
  eq('sem renda: percentual fica indefinido, não infinito', [semRenda.grupos.NEC.pct, semRenda.grupos.NEC.ok], [null, null]);
  const outra = ctx.calcMetas(Object.assign({}, base, { pessoa: 'Luanna' }));
  eq('a mesma função serve para outra pessoa', [outra.renda, outra.grupos.NEC.valor], [3000, 1000 + 100 + 150 + 200]);
}

// ── 23. Modo local (épico UX 360, H1) ────────────────────────────────────────
// O modo local lê um snapshot e não pode gravar NADA na planilha de produção.
// Não dá para executar o React aqui, então a garantia é lida no fonte: cada
// porta de saída para a API do Sheets começa saindo no modo local.
console.log('\n=== 23. Modo local: nunca grava, nunca vai para produção ===');
{
  const linhaModo = extrairLinha('const MODO_LOCAL=');
  ok('MODO_LOCAL depende de import.meta.env.DEV (o build de produção o elimina)',
    !!linhaModo && /=\s*import\.meta\.env\.DEV\s*&&/.test(linhaModo), linhaModo);

  const primeiraLinha = assinatura => {
    const corpo = extrair(assinatura);
    if (!corpo) return null;
    return corpo.slice(corpo.indexOf('{') + 1).split('\n').map(l => l.trim()).find(Boolean);
  };
  for (const f of ['async function sheetsAppend(', 'async function sheetsClear(', 'async function sheetsUpdate(']) {
    const l = primeiraLinha(f);
    ok(f.replace('async function ', '').replace('(', '') + ' sai antes de tocar a rede no modo local',
      !!l && /^if\s*\(\s*MODO_LOCAL\s*\)\s*\{[^}]*return\s*;\s*\}$/.test(l), l);
  }
  ok('sheetsGet lê do snapshot no modo local, antes de pedir token',
    /^if\s*\(\s*MODO_LOCAL\s*\)\s*return\s+faixaDoSnapshot\(/.test(primeiraLinha('async function sheetsGet(') || ''));
  for (const f of ['function getStoredToken(', 'async function getToken(']) {
    ok(f.replace(/async |function /g, '').replace('(', '') + ' não abre o login do Google no modo local',
      /^if\s*\(\s*MODO_LOCAL\s*\)\s*return\s*"local"\s*;$/.test(primeiraLinha(f) || ''));
  }
  // Uma chamada nova à API fora dessas quatro portas escaparia da trava acima.
  const chamadasApi = (src.match(/fetch\(`\$\{API_BASE\}/g) || []).length;
  eq('chamadas à API do Sheets (só as quatro portas)', chamadasApi, 4);

  const corpoFaixa = extrair('function faixaDoSnapshot(');
  ok('faixaDoSnapshot existe', !!corpoFaixa);
  if (corpoFaixa) {
    const faixa = new vm.Script(corpoFaixa + '; faixaDoSnapshot').runInNewContext({});
    // O snapshot vem sem o cabeçalho: o índice 0 é a linha 2 da planilha.
    const snap = { ABA: [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h'], ['i', 'j', 'k', 'l']] };
    eq('faixa A2:B corta as colunas', faixa(snap, 'ABA!A2:B'), [['a', 'b'], ['e', 'f'], ['i', 'j']]);
    eq('faixa B3:C começa na linha 3', faixa(snap, 'ABA!B3:C'), [['f', 'g'], ['j', 'k']]);
    eq('faixa de uma coluna só (A2)', faixa(snap, 'ABA!A2'), [['a'], ['e'], ['i']]);
    eq('aba ausente vira lista vazia, como a API', faixa(snap, 'NAO_EXISTE!A2:I'), []);
    eq('coluna de duas letras (AA)', faixa({ X: [Array.from({ length: 28 }, (_, i) => i)] }, 'X!AA2:AB'), [[26, 27]]);
  }
}

// ── 24. O mês contado (épico UX 360, F2) ─────────────────────────────────────
// Fixtures inventadas e redondas. O que a tela Mês lê: progresso do checklist e
// pendências. Recorrentes e futuro: seções 30 e 41.
console.log('\n=== 24. O mês contado: progresso e pendências ===');
{
  const ck = {
    invList: [{ descricao: 'Aporte', valor: 300, dono: 'Caulin' }],
    contasList: [
      { transacao: 'Aluguel', valor: 2000, dono: 'Dividido' },
      { transacao: 'Academia', valor: 100, dono: 'Luanna' },
    ],
    totalFaturaCartoes: [{ nome: 'Itau', fixos: [{ nome: 'Netflix', valor: 40, dono: 'Dividido' }],
      parcelados: [], variaveis: [{ nome: 'Posto', valor: 200, dono: 'Caulin' }, { nome: 'Show', valor: 90, dono: 'Caulin+Rafael' }] }],
  };
  const secs = ctx.secoesDaPessoa(ck, 'Caulin', '2027-03');
  eq('seções na ordem do checklist', secs.map(x => x.titulo), ['Investimentos', 'Contas', 'Itau']);
  eq('só o que é da pessoa, com a parte dela', secs[1].itens.map(i => [i.label, i.valor, i.sub || '']), [['Aluguel', 1000, '(÷2)']]);
  eq('cartão vira grupos, cada um com a soma da parte', secs[2].itens.map(i => [i.label, i.valor]), [['Fixos', 20], ['Variáveis', 245]]);
  const pagos = { [secs[0].itens[0].chave]: true, [secs[2].itens[0].chave]: true };
  const pr = ctx.progressoDaPessoa(secs, pagos);
  eq('progresso conta grupo do cartão como um item', [pr.total, pr.pagos, pr.pct], [4, 2, 50]);
  eq('falta = o que não foi marcado', pr.falta, 1000 + 245);
  eq('Luanna vê só o dela', ctx.secoesDaPessoa(ck, 'Luanna', '2027-03').flatMap(x => x.itens.map(i => i.label)), ['Aluguel', 'Academia', 'Fixos']);
  eq('chave do grupo muda com o mês (não vaza para o mês seguinte)',
    ctx.secoesDaPessoa(ck, 'Caulin', '2027-04')[2].itens[0].chave !== secs[2].itens[0].chave, true);

  const pend = ctx.pendenciasDoMes({
    revisar: 2, semDonoValor: 50, erroSync: '',
    estouros: [{ categoria: 'Comer fora', valor: 400, teto: 300 }],
    semCategoria: { n: 1, valor: 75 },
    aReceber: [{ nome: 'Rafael', total: 45, itens: [{ nome: 'Show' }] }],
    faturasPendentes: [], divergentes: [], faturaAberta: false, bancoLido: '',
  });
  eq('pendências: erro antes de aviso antes de informação', pend.map(x => x.nivel), ['erro', 'aviso', 'aviso', 'info']);
  eq('cada pendência diz onde se resolve', pend.map(x => x.ir), ['plano', 'lanc', 'categorias', 'pagar']);
  eq('texto do estouro diz quanto passou', pend[0].detalhe, 'R$ 400,00 de R$ 300,00 · R$ 100,00 acima');
  eq('mês sem nada: nenhuma pendência', ctx.pendenciasDoMes({ revisar: 0, semDonoValor: 0 }), []);
  eq('sem dono sem transação nova ainda avisa', ctx.pendenciasDoMes({ revisar: 0, semDonoValor: 80 }).map(x => x.titulo), ['Lançamentos sem dono']);
  eq('fmtBRL0 arredonda e marca negativo', [ctx.fmtBRL0(2976.48), ctx.fmtBRL0(-60)], ['R$ 2.976', '−R$ 60']);
}

// ── 25. Lançamentos: uma lista só (épico UX 360, F4) ─────────────────────────
// Cinco origens numa lista. O que importa: a soma bate com o que cada tela
// antiga somava, pagamento e ignorada ficam fora, entrada não vira saída.
console.log('\n=== 25. Lançamentos: origens, revisão e filtros ===');
{
  const fechada = [
    { id: 't1', data: '05/11/2026', nome: 'MERCADO X', valor: 200, dono: 'Dividido', parcelas: 'VARIÁVEL', cartao: 'Itaú' },
    { id: 't2', data: '06/11/2026', nome: 'PAGAMENTO FATURA', valor: -900, dono: '', natureza: 'PAGAMENTO', cartao: 'Itaú' },
    { id: 't3', data: '07/11/2026', nome: 'LOJA NOVA', valor: 80, dono: '', isNew: true, cartao: 'Itaú' },
    { id: 't4', data: '08/11/2026', nome: 'SHOW', valor: 120, dono: 'Rafael', ignorada: true, cartao: 'Itaú' },
  ];
  const aberta = [{ id: 't5', data: '20/11/2026', nome: 'PADARIA', valor: 30, dono: 'Caulin', cartao: 'Itaú' }];
  const contas = [
    { id: 'c1', transacao: 'Aluguel', valor: '2.000,00', dono: 'Dividido', tipo: 'DESPESA FIXA' },
    { id: 'c2', transacao: 'Salário', valor: '5000', dono: 'Caulin', tipo: 'RENDA' },
  ];
  const invest = [{ id: 'i1', descricao: 'Tesouro', valor: '300', dono: 'Caulin' }];
  const manual = [{ id: 'm1', data: '10/11', nome: 'Nubank X', valor: 50, dono: 'Caulin', cartao: 'Nubank' }];
  const L = ctx.unirLancamentos({ fechada, aberta, legado: [], manual, contas, invest, dict: [], pessoa: 'Caulin' });
  eq('uma linha por lançamento, com chave por origem', L.map(l => l.k),
    ['TX|t1', 'TX|t2', 'TX|t3', 'TX|t4', 'TX|t5', 'MAN|m1', 'CONTA|c1', 'CONTA|c2', 'INV|i1']);
  eq('fechada e aberta viram status legível', L.filter(l => l.origem === 'cartao').map(l => l.status),
    ['fechada', 'fechada', 'fechada', 'fechada', 'aberta']);
  eq('valor BR da conta é lido como número', L.find(l => l.k === 'CONTA|c1').valor, 2000);
  eq('sua parte segue o rateio', L.find(l => l.k === 'CONTA|c1').parte, 1000);
  eq('renda vira entrada, sem categoria de gasto', [L.find(l => l.k === 'CONTA|c2').origem, L.find(l => l.k === 'CONTA|c2').categoria], ['entrada', '']);
  eq('investimento é da categoria Investimento', L.find(l => l.k === 'INV|i1').categoria, 'Investimento');
  eq('só a transação nova e viva vai para revisão', L.filter(ctx.ehRevisao).map(l => l.k), ['TX|t3']);
  eq('pagamento e ignorada não contam', L.filter(l => !ctx.contaNoTotal(l)).map(l => l.k), ['TX|t2', 'TX|t4']);

  const F = { saida: 'saidas', origem: 'todas', status: 'todos', dono: 'todos', cat: '', q: '', ignoradas: false, pagamentos: false };
  const ks = f => ctx.filtrarLancamentos(L, { ...F, ...f }).map(l => l.k);
  eq('saídas: sem entrada, sem pagamento, sem ignorada', ks({}), ['TX|t1', 'TX|t3', 'TX|t5', 'MAN|m1', 'CONTA|c1', 'INV|i1']);
  eq('entradas: só a renda', ks({ saida: 'entradas' }), ['CONTA|c2']);
  eq('mostrar pagamentos e ignoradas traz os dois', ks({ pagamentos: true, ignoradas: true }).length, 8);
  eq('filtro por status', ks({ status: 'aberta' }), ['TX|t5']);
  eq('filtro por dono olha os participantes', ks({ dono: 'Luanna' }), ['TX|t1', 'CONTA|c1']);
  eq('busca ignora acento e caixa', ks({ q: 'aluguél' }), ['CONTA|c1']);
  eq('filtro por origem', ks({ origem: 'manual' }), ['MAN|m1']);
  // O Plano abre a lista filtrada pelo grupo (Necessidades, Desejos, Investimento).
  eq('filtro por grupo: investimento', ks({ grupo: 'INV' }), ['INV|i1']);
  ok('filtro por grupo: só linhas daquele grupo', ctx.filtrarLancamentos(L, { ...F, grupo: 'NEC' }).every(l => l.grupo === 'NEC'));
  eq('grupo vazio não filtra', ks({ grupo: '' }), ks({}));
  const soma = ctx.filtrarLancamentos(L, F).filter(ctx.contaNoTotal).reduce((a, l) => a + l.valor, 0);
  eq('total das saídas = contas + cartão + manual + invest', soma, 200 + 80 + 30 + 50 + 2000 + 300);
}

// ── 26. Plano: a base de qualquer mês e a série (épico UX 360, F5) ────────────
// O mês a mês só é confiável se o passado sair da MESMA conta do mês aberto.
console.log('\n=== 26. Plano: base do cartão por mês, série e próxima regra ===');
{
  const cart = [{ accountId: 'acc-1', nome: 'Black', ultimos: '1' }];
  const t = o => Object.assign({ id: 'x', accountId: 'acc-1', mesRef: '2027-02', origemMes: 'BILL', natureza: 'COMPRA',
    data: '2027-02-05', nome: 'LOJA', valor: 100, status: 'POSTED', billId: 'b', parcelaNum: 0, parcelaTotal: 0,
    valorTotal: 0, dataCompra: '', fingerprint: 'f' }, o);
  const txs = [
    t({ id: 'p1' }),
    t({ id: 'p2', natureza: 'PAGAMENTO', nome: 'PAGAMENTO', valor: -500, fingerprint: 'g' }),
    t({ id: 'a1', status: 'PENDING', billId: '', valor: 40, fingerprint: 'h' }),
    t({ id: 'm3', mesRef: '2027-03', status: 'PENDING', billId: '', valor: 70, fingerprint: 'i' }),
  ];
  const B = (mesRef, extra) => ctx.baseCartaoDoMes(Object.assign({ transacoes: txs, ajustes: {}, dict: [], cartoes: cart, mesRef }, extra));
  const fev = B('2027-02', { manual: [{ id: 'mm', nome: 'Manual', valor: 10 }], fatura: [{ id: 'l', nome: 'CSV', valor: 5 }] });
  eq('mês fechado usa a fechada, sem pagamento', fev.of.map(x => x.id), ['p1']);
  eq('e não está em aberto', fev.emAberto, false);
  eq('a base soma manual e legado', fev.linhas.map(x => x.id), ['p1', 'mm', 'l']);
  eq('legado vem marcado', [fev.legado[0].origem, fev.legado[0].cartao], ['LEGADO', 'Outros']);
  const mar = B('2027-03');
  eq('mês sem nada fechado usa a aberta', [mar.emAberto, mar.of.map(x => x.id)], [true, ['m3']]);
  eq('mês vazio: base vazia', B('2027-09').linhas, []);

  eq('série: só até o mês aberto, os n mais recentes, sem repetir',
    ctx.mesesDaSerie(['2026-08', '2026-09', '2026-10', '2026-11', '2026-11', '2027-02', 'MAIO'], '2026-11', 3),
    ['2026-09', '2026-10', '2026-11']);
  eq('série inclui o mês aberto mesmo sem dado', ctx.mesesDaSerie(['2026-08'], '2026-10', 6), ['2026-08', '2026-10']);

  const p = ctx.pontoDoPlano({ renda: 1000, grupos: {
    NEC: { pct: 50, meta: 40 }, DES: { pct: 20, meta: null }, INV: { pct: null, meta: 30 } } }, '2027-01');
  eq('ponto leva a porcentagem e a meta de cada grupo', [p.NEC, p.metaNEC, p.DES, p.metaDES, p.INV, p.metaINV],
    [50, 40, 20, null, null, 30]);

  const metas = [
    { tipo: 'REGRA', chave: 'NEC', mesInicio: '2027-01' }, { tipo: 'REGRA', chave: 'NEC', mesInicio: '2027-04' },
    { tipo: 'TETO', chave: 'Mercado', mesInicio: '2026-10' }, { tipo: 'REGRA', chave: 'DES', mesInicio: 'lixo' },
  ];
  eq('próxima regra depois do mês aberto', ctx.proximaRegra(metas, '2026-12'), '2027-01');
  eq('entre duas vigências, a seguinte', ctx.proximaRegra(metas, '2027-02'), '2027-04');
  eq('depois da última: nenhuma', ctx.proximaRegra(metas, '2027-05'), null);
  eq('teto não conta como regra', ctx.proximaRegra([{ tipo: 'TETO', chave: 'X', mesInicio: '2027-01' }], '2026-12'), null);
}

// ── 27. Futuro: encerrar recorrente e parcelas da pessoa (UX 360, F6) ─────────
console.log('\n=== 27. Futuro: recorrentes encerrados ===');
{
  const aj = {
    'REC:CARTAO|SEGURO': { tipo: 'REC', refId: 'CARTAO|SEGURO', mesRefOverride: '2027-02' },
    'REC:CONTA|ACADEMIA': { tipo: 'REC', refId: 'CONTA|ACADEMIA', mesRefOverride: '' },
    'TX:1': { tipo: 'TX', refId: '1', mesRefOverride: '2027-03', dono: 'Caulin' },
    'CARTAO:a': { tipo: 'CARTAO', refId: 'a', apelido: 'Black' },
  };
  eq('só REC com mês vira encerramento', ctx.encerradosDe(aj), { 'CARTAO|SEGURO': '2027-02' });
  eq('REC desfeito (mês vazio) não encerra', ctx.encerradosDe({ x: { tipo: 'REC', refId: 'k', mesRefOverride: '' } }), {});
  eq('ajustes vazios', ctx.encerradosDe(undefined), {});
  // Linha REC desfeita é vazia e sai da planilha; com mês, persiste.
  eq('REC desfeito não ocupa linha', ctx.ajusteVazio({ tipo: 'REC', refId: 'k', mesRefOverride: '' }), true);
  eq('REC encerrado ocupa linha', ctx.ajusteVazio({ tipo: 'REC', refId: 'k', mesRefOverride: '2027-02' }), false);
  eq('REC volta da planilha igual', ctx.rowToAjuste(ctx.ajusteToRow({ tipo: 'REC', refId: 'CARTAO|SEGURO', mesRefOverride: '2027-02' })).mesRefOverride, '2027-02');
}

// ── 28. Cadastros: o plano como vigências (UX 360, F7) ───────────────────────
console.log('\n=== 28. Cadastros: vigências do plano ===');
{
  const metas = [
    { id: 'a', tipo: 'REGRA', chave: 'NEC', valor: 50, mesInicio: '2027-01', mesFim: '', obs: '' },
    { id: 'b', tipo: 'REGRA', chave: 'NEC', valor: 40, mesInicio: '2027-04', mesFim: '', obs: 'mudança' },
    { id: 'c', tipo: 'REGRA', chave: 'DES', valor: 30, mesInicio: '2027-01', mesFim: '2027-06', obs: '' },
    { id: 'd', tipo: 'TETO', chave: 'Mercado', valor: 700, mesInicio: '2027-01', mesFim: '', obs: '' },
  ];
  const h = ctx.vigenciasDe(metas, 'REGRA', 'NEC');
  eq('do mais novo ao mais antigo', h.map(x => x.id), ['b', 'a']);
  eq('a antiga vale até o mês antes da nova', h.map(x => x.ate), ['', '2027-03']);
  eq('fim escrito na linha vale', ctx.vigenciasDe(metas, 'REGRA', 'DES')[0].ate, '2027-06');
  eq('item sem nada: lista vazia', ctx.vigenciasDe(metas, 'TETO', 'Carro'), []);

  const nova = ctx.gravarVigencia(metas, { tipo: 'TETO', chave: 'Mercado', valor: 800, mesInicio: '2027-05', obs: 'aumento' }, 'z');
  eq('vigência nova entra como linha nova', nova.length, 5);
  eq('  com o id dado e sem fim', [nova[4].id, nova[4].mesFim, nova[4].valor], ['z', '', 800]);
  eq('  e o mês dela passa a valer o novo valor', ctx.metasVigentes(nova, '2027-05').tetos.Mercado, 800);
  eq('  sem mudar o mês anterior', ctx.metasVigentes(nova, '2027-04').tetos.Mercado, 700);
  const corrigida = ctx.gravarVigencia(metas, { tipo: 'REGRA', chave: 'NEC', valor: 45, mesInicio: '2027-04', obs: '' }, 'y');
  eq('mesmo item no mesmo mês corrige em vez de duplicar', [corrigida.length, corrigida[1].valor, corrigida[1].obs], [4, 45, 'mudança']);
  eq('não mexe na lista original', metas[1].valor, 40);
}

// ── 29. Caixas e reserva (épico Metas e Reserva, H6) ─────────────────────────
// Valores FICTÍCIOS: o repositório é público.
console.log('\n=== 29. Caixas, evolução e aporte do mês ===');
{
  const inv = [
    ctx.rowToInvest(['a', 'item', 'CDB - ITAU', 'FIXED_INCOME', 'CDB', '10.050,00', '10.000,00', '100', 'CDI', '2026-11-10', '2031-11-10', 'ACTIVE', '2026-12-18']),
    ctx.rowToInvest(['b', 'item', 'CDB - ITAU', 'FIXED_INCOME', 'CDB', '200,00', '199,00', '100', 'CDI', '2026-12-15', '2031-12-15', 'ACTIVE', '2026-12-18']),
    ctx.rowToInvest(['c', 'item', 'CDB - ITAU', 'FIXED_INCOME', 'CDB', '300,00', '300,00', '100', 'CDI', '2026-12-01', '2031-12-01', 'ACTIVE', '2026-12-18']),
    ctx.rowToInvest(['d', 'item', 'CDB - ITAU', 'FIXED_INCOME', 'CDB', '0,00', '0,00', '100', 'CDI', '2026-10-01', '2031-10-01', 'TOTAL_WITHDRAWAL', '2026-12-18']),
    ctx.rowToInvest(['e', 'item', 'CDB - ITAU', 'FIXED_INCOME', 'CDB', '80,00', '80,00', '', '', '01/12/2026', '', 'ACTIVE', '']),
  ];
  eq('leitura: saldo pt-BR', inv[0].saldo, 10050);
  eq('leitura: status em maiúscula e datas', [inv[0].status, inv[0].dataCompra], ['ACTIVE', '2026-11-10']);
  eq('leitura: taxa vazia vira null; data BR vira ISO', [inv[4].taxa, inv[4].dataCompra], [null, '2026-12-01']);
  eq('resgatado não é ativo', ctx.investAtivo(inv[3]), false);

  const aj = {
    'INV:a': { tipo: 'INV', refId: 'a', apelido: 'Reserva' },
    'INV:b': { tipo: 'INV', refId: 'b', apelido: ' reserva ' },   // escrita de outro jeito
    'INV:c': { tipo: 'INV', refId: 'c', apelido: 'Viagem' },
    'INV:d': { tipo: 'INV', refId: 'd', apelido: 'Reserva' },     // resgatado: some
    'CARTAO:a': { tipo: 'CARTAO', refId: 'a', apelido: 'Black' },  // mesmo id, outro tipo
  };
  eq('caixa vem do ajuste INV, sem espaço', ctx.caixaDoInvest('b', aj), 'reserva');
  eq('sem ajuste, sem caixa', ctx.caixaDoInvest('e', aj), '');
  eq('ajuste de cartão com o mesmo id não vira caixa', ctx.caixaDoInvest('x', { 'CARTAO:x': { apelido: 'Black' } }), '');
  eq('meta casa pelo nome, sem caixa nem acento', ctx.metaDaCaixa('Reserva', { RESERVA: 20000 }), 20000);
  eq('caixa sem meta', ctx.metaDaCaixa('Viagem', { RESERVA: 20000 }), null);

  const cx = ctx.caixasDe(inv, aj, { RESERVA: 20000 });
  eq('duas caixas, a com meta primeiro', cx.caixas.map(c => c.nome), ['Reserva', 'Viagem']);
  eq('"Reserva" e " reserva " são a mesma caixa', cx.caixas[0].cdbs.map(i => i.id), ['a', 'b']);
  eq('saldo e aplicado da caixa', [cx.caixas[0].saldo, cx.caixas[0].aplicado], [10250, 10199]);
  eq('rendimento = saldo − aplicado', cx.caixas[0].rendimento, 51);
  eq('progresso e o que falta', [Math.round(cx.caixas[0].pct * 100) / 100, cx.caixas[0].falta], [51.25, 9750]);
  eq('caixa sem meta não tem progresso', [cx.caixas[1].pct, cx.caixas[1].falta], [null, null]);
  eq('CDB sem caixa vai à parte', cx.semCaixa.map(i => i.id), ['e']);
  eq('totais: tudo ativo e o sem caixa', [cx.total, cx.totalSemCaixa], [10630, 80]);
  eq('resgatados contados, não somados', cx.resgatados, 1);
  eq('meta batida: falta zero', ctx.caixasDe(inv, aj, { RESERVA: 5000 }).caixas[0].falta, 0);
  eq('sem investimentos', ctx.caixasDe([], aj, {}).caixas.length, 0);

  const hist = [
    ['2026-12', 'a', '10.050,00', '10.000,00'], ['2026-12', 'b', '200,00', '199,00'],
    ['2026-12', 'e', '80,00', '80,00'], ['2026-11', 'a', '10.000,00', '10.000,00'],
  ].map(ctx.rowToInvestHist);
  const ev = ctx.evolucaoCaixas(hist, aj);
  eq('evolução em ordem de mês', ev.map(m => m.mes), ['2026-11', '2026-12']);
  eq('dezembro por caixa e sem caixa', [ev[1].caixas.RESERVA, ev[1].semCaixa, ev[1].total], [10250, 80, 10330]);
  eq('novembro só com a Reserva', ev[0].caixas.RESERVA, 10000);

  // Itaú vence dia 10: o mês 2027-01 vai de 11/12 a 10/01.
  eq('período do mês ancorado no vencimento', ctx.periodoDoMes('2027-01', 10), { ini: '2026-12-11', fim: '2027-01-10' });
  eq('vencimento 31 em fevereiro encosta no último dia', ctx.periodoDoMes('2027-03', 31), { ini: '2027-03-01', fim: '2027-03-31' });
  eq('fevereiro com vencimento 30', ctx.periodoDoMes('2027-02', 30), { ini: '2027-01-31', fim: '2027-02-28' });
  eq('sem cartão: o mês do calendário', ctx.periodoDoMes('2027-02', 0), { ini: '2027-02-01', fim: '2027-02-28' });

  const mov = [
    ['m1', 'a', '2026-12-15', 'APLICACAO', '1.000,00', '1.000,00', '0', '0'],
    ['m2', 'c', '2026-12-30', 'APLICACAO', '300,00', '300,00', '0', '0'],
    ['m3', 'd', '2026-12-17', 'RESGATE', '500,00', '497,00', '0,50', '2,50'],
    ['m4', 'e', '2026-12-20', 'APLICACAO', '80,00', '80,00', '0', '0'],
    ['m5', 'a', '2026-12-10', 'APLICACAO', '999,00', '999,00', '0', '0'],   // mês anterior (vence 10)
    ['m6', 'a', '2027-01-05', 'OUTRO', '1,00', '1,00', '0', '0'],
  ].map(ctx.rowToInvestMov);
  const p = ctx.periodoDoMes('2027-01', 10);
  const mm = ctx.movimentosDoPeriodo(mov, aj, p.ini, p.fim);
  eq('aplicado e resgatado no período (bruto)', [mm.aplicado, mm.resgatado, mm.liquido], [1380, 500, 880]);
  eq('por caixa', [mm.caixas.RESERVA, mm.caixas.VIAGEM], [{ aplicado: 1000, resgatado: 500 }, { aplicado: 300, resgatado: 0 }]);
  eq('sem caixa na chave ""', mm.caixas[''], { aplicado: 80, resgatado: 0 });
  ok('o dia do vencimento anterior fica fora; tipo desconhecido fica fora', !mm.itens.some(i => i.id === 'm5' || i.id === 'm6'));
  eq('itens do mais recente ao mais antigo', mm.itens[0].id, 'm2');
}

// ── 30. Ajustes da validação do E1/E2 ──────────────────────────────────────
console.log('\n=== 30. Recorrentes ativos e "a receber" ===');
{
  const R = (nome, valor, extra) => ({ nome, valor, dono: 'Caulin', parcelas: 'RECORRENTE', ...extra });
  const cartaoPorMes = [
    // A ordem de entrada não importa: a cobrança mais recente vence.
    { mesRef: '2027-01', linhas: [R('STREAMING', 45), R('ACADEMIA', 100, { dono: 'Dividido' })] },
    { mesRef: '2026-11', linhas: [R('STREAMING', 40), R('SEGURO AUTO', 300), R('LOJA', 99, { parcelas: 'VARIÁVEL' }),
      R('POSTO AVULSO', 50), R('SEGURO VIDA', 30)] },
    // Seguro de vida pulou dezembro (cobrado perto do fechamento): duas vezes na janela basta.
    { mesRef: '2026-10', linhas: [R('SEGURO VIDA', 30)] },
    { mesRef: '2026-12', linhas: [R('STREAMING', 40), R('SEGURO AUTO', 310), R('MUSICA', 20)] },
  ];
  const contas = [{ transacao: 'Condomínio', valor: '800', dono: 'Dividido', tipo: 'DESPESA FIXA' }];
  const lt = ctx.linhaDoTempo({ hojeISO: '2026-12-29', agora: '2027-01', antes: 4, depois: 2, pessoa: 'Caulin', transacoes: [], ajustes: {},
    dict: [], cartoes: [], metas: [], pago: {}, encerrados: {},
    dadosDe: m => ({ contas: m === '2027-01' ? contas : [], investimentos: [], fatura: [],
      manual: (cartaoPorMes.find(x => x.mesRef === m) || { linhas: [] }).linhas }) });
  const at = lt.repete;
  const por = Object.fromEntries(at.map(r => [r.texto, r]));
  eq('mês aberto, mês anterior ou duas vezes na janela; variável e avulso não',
    at.map(r => r.texto).sort(), ['ACADEMIA', 'Condomínio', 'MUSICA', 'SEGURO AUTO', 'SEGURO VIDA', 'STREAMING']);
  eq('valor da cobrança mais recente (reajuste)', [por.STREAMING.valor, por['SEGURO AUTO'].valor], [45, 310]);
  eq('último mês de cada um', [por.STREAMING.quando.slice(0, 7), por['SEGURO AUTO'].quando.slice(0, 7), por.MUSICA.quando.slice(0, 7)], ['2027-01', '2026-12', '2026-12']);
  eq('já caiu no mês aberto, ou ainda é estimativa', [por.STREAMING.cel['2027-01'].estado, por['SEGURO AUTO'].cel['2027-01'].estado], ['real', 'est']);
  eq('na parte da pessoa', [por.ACADEMIA.valor, por['Condomínio'].valor], [50, 400]);
  eq('do maior para o menor', at.map(r => r.valor), [...at.map(r => r.valor)].sort((a, b) => b - a));
  ok('cobrado uma vez só, dois meses atrás, não é recorrente ativo', !por['POSTO AVULSO']);

  const k1 = ctx.chaveReceber('2027-01', 'Rafael', 123.4);
  eq('chave do recebido: mês, nome e total', k1, 'RECEBER|2027-01|RAFAEL|123.40');
  ok('outro total, outra chave (uma compra nova derruba o recebido)', ctx.chaveReceber('2027-01', 'Rafael', 150) !== k1);
  ok('não colide com a chave de um pago', !k1.startsWith('TX|') && !k1.startsWith('G|'));
}

// ── 31. Dados novos do sincronizador, sem F5 ────────────────────────────────
console.log('\n=== 31. Recarga das abas do Apps Script ===');
{
  eq('marca: último sync + investimentos + cripto + mercado',
    ctx.marcaDoSync({ ultimo_sync: '2026-12-22T15:46:00Z', invest_sync: '2026-12-22T15:46:30Z', cripto_sync: '2026-12-22T23:05:00Z', mercado_sync: 'm' }),
    '2026-12-22T15:46:00Z|2026-12-22T15:46:30Z|2026-12-22T23:05:00Z|m');
  ok('o mercado sozinho muda a marca', ctx.marcaDoSync({ ultimo_sync: 'a', mercado_sync: 'b' }) !== ctx.marcaDoSync({ ultimo_sync: 'a', mercado_sync: 'c' }));
  ok('cripto sozinha muda a marca (o gatilho das 23h não passa pelo Pluggy)',
    ctx.marcaDoSync({ ultimo_sync: 'a', cripto_sync: 'b' }) !== ctx.marcaDoSync({ ultimo_sync: 'a', cripto_sync: 'c' }));
  eq('sem OF_STATUS não há marca (não troca nada na tela)', ctx.marcaDoSync({}), '');
  eq('status nulo também', ctx.marcaDoSync(null), '');
  ok('investimento sozinho muda a marca',
    ctx.marcaDoSync({ ultimo_sync: 'a', invest_sync: 'b' }) !== ctx.marcaDoSync({ ultimo_sync: 'a', invest_sync: 'c' }));

  // O bloco da recarga só pode reler abas cujo escritor é o Apps Script. Reler
  // uma aba do app por cima da memória apagaria uma edição ainda no debounce.
  const ini = src.indexOf('// ── Dados novos do sincronizador, sem F5');
  const fim = src.indexOf('// ── Login', ini);
  const bloco = ini >= 0 && fim > ini ? src.slice(ini, fim) : '';
  ok('bloco da recarga encontrado', bloco.length > 0);
  const abasLidas = [...bloco.matchAll(/sheetsGet\("([A-Z_]+)!/g)].map(m => m[1]);
  const doApp = ['RENDA_DESPESAS', 'CARTAO_CREDITO', 'INVESTIMENTOS', 'DICIONARIO', 'OF_AJUSTES',
    'PESSOAS', 'CHECKLIST_PAGO', 'METAS'];
  ok('relê só abas do Apps Script', abasLidas.length > 0 && abasLidas.every(a => !doApp.includes(a)),
    abasLidas.filter(a => doApp.includes(a)).join(', '));
  ok('sem token válido não chama a API (o getToken abriria o popup)', /!getStoredToken\(\)\) return/.test(bloco));
  ok('não grava nada na planilha', !/sheets(Append|Clear|Update)\(/.test(bloco));
  ok('leitura vazia não substitui a fatura', /if\(!ofTx\.length\) return/.test(bloco));
}

// ── 32. Cripto: carteiras e saldos (E3-H1) ──────────────────────────────────
// Endereços e valores FICTÍCIOS: o repositório é público.
console.log('\n=== 32. Carteiras de cripto ===');
{
  const SOL = 'Fake1111111111111111111111111111111111111', EVM = '0x' + 'ab'.repeat(20);
  eq('rede: Solana', ctx.redeDoEndereco(SOL), 'SOLANA');
  eq('rede: EVM', ctx.redeDoEndereco(EVM), 'EVM');
  eq('rede: BTC legado', ctx.redeDoEndereco('1' + 'A'.repeat(30)), 'BTC');
  eq('rede: formato desconhecido', ctx.redeDoEndereco('meu endereço'), '');
  // A trava mais importante da tela: segredo não pode chegar à planilha.
  ok('frase de 12 palavras é recusada', ctx.pareceSegredo(Array(12).fill('palavra').join(' ')));
  ok('frase de 24 palavras é recusada', ctx.pareceSegredo(Array(24).fill('abc').join('  ')));
  ok('chave privada EVM (64 hex) é recusada', ctx.pareceSegredo('0x' + 'c'.repeat(64)));
  ok('chave privada EVM sem 0x é recusada', ctx.pareceSegredo('d'.repeat(64)));
  ok('chave privada Solana (base58 de 88) é recusada', ctx.pareceSegredo('5'.repeat(88)));
  ok('endereço Solana passa', !ctx.pareceSegredo(SOL));
  ok('endereço EVM passa', !ctx.pareceSegredo(EVM));
  eq('chave do token igual à do Apps Script', ctx.chaveToken('base', '0xABC'), 'base:0xabc');

  const c1 = ctx.rowToCarteira([SOL, '', 'Hold', 'Phantom', 'SIM']);
  eq('carteira: rede deduzida quando a coluna vem vazia', c1.rede, 'SOLANA');
  eq('carteira: ativa', c1.ativa, true);
  eq('carteira pausada', ctx.rowToCarteira([EVM, 'EVM', 'Risco', '', 'NAO']).ativa, false);
  eq('carteiraToRow segue endereco, rede, caixa, rotulo, ativa, modo (sem modo: SPOT)',
    ctx.carteiraToRow({ endereco: EVM, rede: '', caixa: 'Risco', rotulo: 'MM', ativa: false }),
    [EVM, 'EVM', 'Risco', 'MM', 'NAO', 'SPOT']);

  const pos = [
    ctx.rowToCrPosicao([SOL, 'solana', 'nativo', 'SOL', 'Solana', '2.5', '60', '150', '847,50', 'helius', '2026-12-22T18:00:00Z', '']),
    ctx.rowToCrPosicao([SOL, 'solana', 'MintP', 'PONKE', 'PONKE', '1000', '0.01', '10', '56,50', 'helius', '2026-12-22T18:00:00Z', '']),
    ctx.rowToCrPosicao([SOL, 'solana', 'MintS', 'SPAM', 'spam', '5', '', '', '', 'helius', '2026-12-22T18:00:00Z', '']),
    ctx.rowToCrPosicao([EVM, 'base', '0xdust', 'NATO', '', '740000', '2.09e-8', '0.02', '0,09', 'alchemy', '2026-12-22T18:00:00Z', '']),
    ctx.rowToCrPosicao([EVM, 'ethereum', 'nativo', 'ETH', 'Ether', '0.1', '1500', '150', '1.234,56', 'alchemy', '2026-12-22T18:00:00Z', '']),
  ];
  eq('preço em notação JS', pos[3].precoUsd, 2.09e-8);
  eq('valor formatado pela planilha', pos[4].valorBrl, 1234.56);
  eq('sem preço: valor nulo', pos[2].valorBrl, null);
  const aj = { 'TOKEN:solana:MintP': { ignorada: true } };
  const r = ctx.carteirasCripto([c1, ctx.rowToCarteira([EVM, 'EVM', 'Risco', '', 'SIM'])], pos, aj);
  const sol = r.carteiras[0], evm = r.carteiras[1];
  eq('Solana: só o SOL soma (PONKE ignorado)', sol.total, 847.5);
  eq('ignorado vai para a lista dele', sol.ignoradas.map(p => p.simbolo).join(), 'PONKE');
  eq('sem preço vai para "sem valor"', sol.semValor.map(p => p.simbolo).join(), 'SPAM');
  eq('poeira abaixo de R$ 1 também é "sem valor"', evm.semValor.map(p => p.simbolo).join(), 'NATO');
  eq('total da cripto', Math.round(r.total * 100) / 100, 2082.06);
  eq('total por caixa, maior primeiro', r.caixas.map(c => c.nome), ['Risco', 'Hold']);
  const pausada = ctx.carteirasCripto([{ ...c1, ativa: false }], pos, {});
  eq('carteira pausada não soma', pausada.total, 0);
  eq('carteira nunca lida', ctx.carteirasCripto([{ ...c1, endereco: 'outra' }], pos, {}).carteiras[0].lida, false);

  // O campo do endereço apaga o que parecer segredo antes de entrar no estado.
  const iComp = src.indexOf('function CadCarteiras(');
  const comp = iComp >= 0 ? src.slice(iComp, src.indexOf('function TelaFuturo(', iComp)) : '';
  ok('CadCarteiras: segredo apaga o campo e não entra no estado',
     /if\(pareceSegredo\(v\)\)\{[\s\S]*?endereco:""[\s\S]*?return;/.test(comp));
  ok('CadCarteiras: nome de token é texto, nunca link', !/<a\s|href=/.test(comp));
}

// ── 33. O hub do patrimônio (E3-H2) ─────────────────────────────────────────
// Valores FICTÍCIOS: o repositório é público.
console.log('\n=== 33. Patrimônio, variação e posições ===');
{
  eq('diaMenos atravessa o mês', ctx.diaMenos('2027-01-03', 7), '2026-12-27');
  const precos = [
    ['2026-12-01', 'solana', 'nativo', 'SOL', '50', '250', 'helius', ''],
    ['2026-12-24', 'solana', 'nativo', 'SOL', '58', '300', 'helius', ''],
    ['2026-12-31', 'solana', 'nativo', 'SOL', '60', '330', 'helius', ''],
    ['2026-12-31', 'bitcoin', 'nativo', 'BTC', '1', '500000', 'cg', ''],
  ].map(ctx.rowToCrPreco);
  const pos = [
    { chave: 'solana:nativo', qtd: 10, valorBrl: 3300 },
    { chave: 'bitcoin:nativo', qtd: 0.01, valorBrl: 5000 },
  ];
  const v7 = ctx.variacaoCripto(pos, precos, 7);
  eq('7d: preço do último dia gravado até 31/12 − 7 = 24/12, quantidade de hoje', v7.delta, 300);
  eq('7d: em %', Math.round(v7.pct * 10) / 10, 10);
  eq('7d: BTC sem preço antigo não entra e marca incompleto', v7.completo, false);
  eq('30d usa o preço de 01/12', ctx.variacaoCripto(pos, precos, 30).delta, 800);
  eq('sem histórico tão antigo: null', ctx.variacaoCripto(pos, precos, 60), null);
  eq('sem preço nenhum: null', ctx.variacaoCripto(pos, [], 1), null);

  const ajI = { 'TOKEN:solana:SPAM': { ignorada: true } };
  const hist = [
    ['2026-12-30', 'A', 'solana', 'nativo', 'SOL', '1', '300,00', ''],
    ['2026-12-31', 'A', 'solana', 'nativo', 'SOL', '1', '330,00', ''],
    ['2026-12-31', 'A', 'solana', 'SPAM', 'SPAM', '1', '50,00', ''],
    ['2026-12-31', 'B', 'solana', 'nativo', 'SOL', '1', '999,00', ''],
  ].map(ctx.rowToCrHist);
  eq('série diária: só carteira ativa e sem token ignorado',
    JSON.stringify(ctx.serieCriptoDiaria(hist, [{ endereco: 'A', ativa: true }, { endereco: 'B', ativa: false }], ajI)),
    JSON.stringify([{ data: '2026-12-30', v: 300 }, { data: '2026-12-31', v: 330 }]));

  const cr = {
    total: 1000, carteiras: [
      { ativa: true, caixa: 'Hold', total: 800, avaliadas: [
        { simbolo: 'SOL', qtd: 2, valorBrl: 600, chain: 'solana' }, { simbolo: 'ETH', qtd: 0.1, valorBrl: 200, chain: 'base' }] },
      { ativa: true, caixa: 'Risco', total: 200, avaliadas: [{ simbolo: 'ETH', qtd: 0.1, valorBrl: 200, chain: 'arbitrum' }] },
      { ativa: false, caixa: 'Risco', total: 999, avaliadas: [{ simbolo: 'BTC', qtd: 1, valorBrl: 999, chain: 'bitcoin' }] },
    ]
  };
  const at = ctx.ativosCripto(cr);
  eq('ativos: o mesmo símbolo em duas redes soma, carteira pausada fora', at.map(a => a.simbolo + ' ' + a.valor).join(', '), 'SOL 600, ETH 400');
  eq('ativos: peso sobre a cripto', at[1].peso, 40);
  eq('ativos: redes e caixas', at[1].chains.join() + ' | ' + at[1].caixas.join(), 'base,arbitrum | Hold,Risco');

  const rf = { caixas: [{ nome: 'Reserva', saldo: 15000, cdbs: [1, 2] }, { nome: 'Hold', saldo: 100, cdbs: [3] }],
    totalSemCaixa: 50, semCaixa: [4] };
  const manual = [
    ctx.rowToPatManual(['LP', 'CRIPTO', 'Risco', '120,50', '2026-12-22', '']),
    ctx.rowToPatManual(['Ações', 'BOLSA', '', '1000', '', '']),
    ctx.rowToPatManual(['zerado', 'RF', 'Hold', '0', '', '']),
  ];
  eq('manual: valor BR', manual[0].valor, 120.5);
  eq('manual: classe estranha vira OUTRO', ctx.rowToPatManual(['x', 'IMOVEL', '', '1', '', '']).classe, 'OUTRO');
  eq('manual: grava descricao, classe, caixa, valor, atualizado, obs',
    JSON.stringify(ctx.patManualToRow({ descricao: 'LP', classe: 'CRIPTO', caixa: 'Risco', valor: 120.5, atualizado: '2026-12-22', obs: '' })),
    JSON.stringify(['LP', 'CRIPTO', 'Risco', '120.5', '2026-12-22', '']));
  const pt = ctx.patrimonioDe(rf, cr, manual, { RESERVA: 25000 });
  const cx = Object.fromEntries(pt.caixas.map(c => [c.nome, c]));
  eq('patrimônio: total de CDB + carteiras ativas + manual', pt.total, 15000 + 100 + 50 + 1000 + 120.5 + 1000);
  eq('caixa com META vem primeiro e é a Reserva', pt.caixas[0].nome + ' ' + pt.caixas[0].pct, 'Reserva 60');
  eq('caixa mistura classes (Hold: RF + cripto)', cx.Hold.rf + '+' + cx.Hold.cripto, '100+800');
  eq('manual cai na caixa dele (Risco: cripto + LP)', cx.Risco.cripto, 320.5);
  eq('CDB sem caixa e manual sem caixa: "Sem caixa", por último', pt.caixas[pt.caixas.length - 1].nome, 'Sem caixa');
  ok('"Sem caixa" nunca tem meta', cx['Sem caixa'].meta === null);
  const cls = Object.fromEntries(pt.classes.map(c => [c.k, c.valor]));
  eq('classes: Reserva é a RF da caixa com META', cls.RESERVA, 15000);
  eq('classes: o resto da RF é Renda fixa', cls.RF, 150);
  eq('classes: cripto (carteiras + manual cripto)', cls.CRIPTO, 1120.5);
  eq('classes: bolsa manual', cls.BOLSA, 1000);
  eq('sem META, a reserva é renda fixa', Object.fromEntries(ctx.patrimonioDe(rf, cr, [], {}).classes.map(c => [c.k, c.valor])).RESERVA, 0);
}

// ── 34. A política de alocação (E3-H3) ──────────────────────────────────────
console.log('\n=== 34. Política: ALOC, BANDA, PRIORIDADE, PISO, FORA ===');
{
  const L = (tipo, chave, valor, ini, fim) => ({ id: tipo + chave + ini, tipo, chave, valor, mesInicio: ini || '', mesFim: fim || '', obs: '' });
  const pol = [
    L('ALOC', 'RF', 60, '2027-01'), L('ALOC', 'CRIPTO', 40, '2027-01'), L('ALOC', 'BOLSA', 0, '2027-01'),
    L('ALOC', 'CRIPTO/BTC', 60, '2027-01'), L('ALOC', 'CRIPTO/SOL', 30, '2027-01'), L('ALOC', 'CRIPTO/OUTRAS', 10, '2027-01'),
    L('ALOC', 'MODO/DEFI', 15, '2027-01'),
    L('BANDA', 'PADRAO', 10, '2027-01'), L('BANDA', 'CRIPTO/OUTRAS', 5, '2027-01'),
    L('PRIORIDADE', 'RESERVA', 50, '2027-01'), L('PRIORIDADE', 'RESERVA', 0, '2027-06'),
    L('PISO', 'CRIPTO', 40, '2027-01'),
    L('FORA', 'Cauã', 1, '2027-01'),
    L('META', 'RESERVA', 25000, '2027-01'),
  ];
  const v = ctx.metasVigentes(pol, '2027-02');
  eq('vigentes: ALOC por chave (0 vale)', JSON.stringify(v.aloc), JSON.stringify({ RF: 60, CRIPTO: 40, BOLSA: 0, 'CRIPTO/BTC': 60, 'CRIPTO/SOL': 30, 'CRIPTO/OUTRAS': 10, 'MODO/DEFI': 15 }));
  eq('vigentes: banda, prioridade, piso, fora', JSON.stringify([v.banda, v.prioridade, v.piso, v.fora]),
    JSON.stringify([{ PADRAO: 10, 'CRIPTO/OUTRAS': 5 }, { RESERVA: 50 }, { CRIPTO: 40 }, ['Cauã']]));
  eq('PRIORIDADE 0 numa vigência nova desliga', ctx.metasVigentes(pol, '2027-06').prioridade.RESERVA, 0);
  eq('antes da política, nada', Object.keys(ctx.metasVigentes(pol, '2026-12').aloc).length, 0);
  eq('FORA 0 numa vigência nova põe a caixa de volta',
    ctx.metasVigentes([...pol, L('FORA', 'Cauã', 0, '2028-01')], '2028-01').fora.length, 0);
  eq('política coerente não gera aviso', ctx.avisosMetas(pol), []);

  ok('chave de ALOC: classes, ativo, modo', ['RF', 'CRIPTO', 'BOLSA', 'OUTRO', 'CRIPTO/BTC', 'cripto/sol', 'MODO/DEFI'].every(ctx.chaveAlocValida));
  ok('chave de ALOC: o resto não', !['RESERVA', 'CRIPTO/', 'MODO/SPOT', 'ACOES', ''].some(ctx.chaveAlocValida));
  const ruins = ctx.avisosMetas([
    L('ALOC', 'RF', 70, '2027-01'), L('ALOC', 'CRIPTO', 40, '2027-01'),
    L('ALOC', 'CRIPTO/BTC', 50, '2027-01'),
    L('ALOC', 'ACOES', 10, '2027-02'),
    L('BANDA', 'CRIPTO', 0, '2027-01'), L('BANDA', 'XYZ', 5, '2027-01'),
    L('PRIORIDADE', 'VIAGEM', 30, '2027-01'),
    L('PISO', 'CRIPTO', 140, '2027-01'),
    L('FORA', '', 1, '2027-01'),
  ]).join(' | ');
  ok('aviso: classes somam 110', /por classe a partir de 2027-01: soma 110%/.test(ruins), ruins);
  ok('aviso: dentro da cripto soma 50', /dentro da cripto a partir de 2027-01: soma 50%/.test(ruins), ruins);
  ok('aviso: chave de ALOC inexistente', /ALOC "ACOES" não existe/.test(ruins), ruins);
  ok('aviso: banda zero', /valor precisa ser maior que zero/.test(ruins), ruins);
  ok('aviso: banda de chave estranha', /BANDA "XYZ"/.test(ruins), ruins);
  ok('aviso: prioridade sem META', /PRIORIDADE "VIAGEM" sem META/.test(ruins), ruins);
  ok('aviso: % acima de 100', /140% passa de 100%/.test(ruins), ruins);
  ok('aviso: FORA sem caixa', /FORA precisa do nome da caixa/.test(ruins), ruins);
  eq('ALOC 0 não é erro', ctx.avisosMetas([L('ALOC', 'BOLSA', 0, '2027-01'), L('ALOC', 'RF', 100, '2027-01')]), []);

  // Carteira: modo padrão e linha antiga
  eq('carteira antiga (5 colunas) é SPOT', ctx.rowToCarteira(['End1', 'SOLANA', 'Hold', '', 'SIM']).modo, 'SPOT');
  eq('carteira DEFI lida', ctx.rowToCarteira(['End1', 'SOLANA', 'Risco', '', 'SIM', 'defi']).modo, 'DEFI');
  eq('carteira grava 6 colunas com o modo', ctx.carteiraToRow({ endereco: 'End1', rede: 'SOLANA', caixa: 'Risco', rotulo: '', ativa: true, modo: 'DEFI' }).join('|'),
    'End1|SOLANA|Risco||SIM|DEFI');
  const aj = { 'TOKEN:solana:MintP': { classificacao: 'DEFI' }, 'TOKEN:solana:MintJ': { classificacao: 'SPOT' } };
  eq('modo: ajuste do token vence a carteira', ctx.modoDaPosicao({ chave: 'solana:MintP', simbolo: 'PENDLE' }, { modo: 'SPOT' }, aj), 'DEFI');
  eq('modo: stake líquido é DeFi', ctx.modoDaPosicao({ chave: 'solana:x', simbolo: 'JitoSOL' }, { modo: 'SPOT' }, {}), 'DEFI');
  eq('modo: ajuste SPOT vence o stake líquido', ctx.modoDaPosicao({ chave: 'solana:MintJ', simbolo: 'JitoSOL' }, { modo: 'DEFI' }, aj), 'SPOT');
  eq('modo: o padrão é o da carteira', ctx.modoDaPosicao({ chave: 'a:b', simbolo: 'SOL' }, { modo: 'DEFI' }, {}), 'DEFI');
  eq('ativo de base: embrulhado e stake', ['WBTC', 'cbBTC', 'JitoSOL', 'wstETH', 'PONKE'].map(vm.runInContext('baseDoAtivo', ctx)).join(), 'BTC,BTC,SOL,ETH,PONKE');

  // A carteira de hoje contra a política
  const P = (simbolo, valorBrl, chave) => ({ simbolo, valorBrl, chave: chave || 'x:' + simbolo, qtd: 1 });
  const cr = { carteiras: [
    { ativa: true, caixa: 'Hold', modo: 'SPOT', avaliadas: [P('BTC', 3000), P('SOL', 1500), P('WBTC', 500)] },
    { ativa: true, caixa: 'Risco', modo: 'DEFI', avaliadas: [P('PONKE', 800), P('SOL', 200)] },
    { ativa: true, caixa: 'Cauã', modo: 'SPOT', avaliadas: [P('SOL', 900)] },
    { ativa: false, caixa: 'Hold', modo: 'SPOT', avaliadas: [P('BTC', 99999)] },
  ] };
  const pt = { total: 0, caixas: [
    { chave: 'reserva', nome: 'Reserva', rf: 10000, cripto: 0, bolsa: 0, outro: 0, total: 10000, meta: 25000 },
    { chave: 'hold', nome: 'Hold', rf: 4000, cripto: 5000, bolsa: 0, outro: 0, total: 9000, meta: null },
    { chave: 'risco', nome: 'Risco', rf: 0, cripto: 1000 + 300, bolsa: 0, outro: 0, total: 1300, meta: null }, // 300 de LP à mão
    { chave: 'caua', nome: 'Cauã', rf: 2000, cripto: 900, bolsa: 0, outro: 0, total: 2900, meta: null },
  ] };
  const al = ctx.alocacaoDe(pt, cr, {}, v);
  eq('base: sem a Reserva e sem a caixa FORA', al.base, 4000 + 5000 + 1300);
  eq('reserva e fora à parte', al.reserva + ' | ' + al.fora.map(x => x.nome + ' ' + x.valor).join(), '10000 | Cauã 2900');
  const C = Object.fromEntries(al.classes.map(l => [l.chave, l]));
  eq('classe: cripto 6300 de 10300', +C.CRIPTO.pct.toFixed(2), +(6300 / 10300 * 100).toFixed(2));
  eq('classe: cripto 61% contra 40 ± 10 está acima', C.CRIPTO.estado, 'acima');
  eq('classe: RF abaixo, e falta em R$', C.RF.estado + ' ' + Math.round(C.RF.falta), 'abaixo ' + Math.round(0.6 * 10300 - 4000));
  ok('classe: BOLSA com alvo 0 aparece mesmo zerada', C.BOLSA && C.BOLSA.alvo === 0 && C.BOLSA.estado === 'dentro');
  ok('classe: OUTRO sem alvo e sem valor não aparece', !C.OUTRO);
  const A = Object.fromEntries(al.ativos.map(l => [l.chave, l]));
  eq('ativo: WBTC conta como BTC', A['CRIPTO/BTC'].valor, 3500);
  eq('ativo: SOL de Hold e Risco (Cauã fora)', A['CRIPTO/SOL'].valor, 1700);
  eq('ativo: Outras = PONKE + manual sem ativo', A['CRIPTO/OUTRAS'].valor, 800 + 300);
  eq('ativo: a base é a cripto da classe (com o manual)', al.baseCripto, 6300);
  eq('ativo: banda própria (Outras ± 5) vence a PADRAO', A['CRIPTO/OUTRAS'].banda, 5);
  eq('modo: DeFi da carteira Risco, sobre a cripto das carteiras', +al.modo.pct.toFixed(2), +(1000 / 6000 * 100).toFixed(2));
  ok('fora da banda lista classe e ativo', al.foraDaBanda.some(l => l.chave === 'CRIPTO'));
  eq('prioridade e piso passam adiante', JSON.stringify([al.prioridade, al.piso]), JSON.stringify([{ RESERVA: 50 }, { CRIPTO: 40 }]));

  const sem = ctx.alocacaoDe(pt, cr, {}, ctx.metasVigentes([], '2027-02'));
  ok('sem política: temPolitica falso e tudo "sem alvo"', !sem.temPolitica && sem.classes.every(l => l.estado === 'sem alvo'));
  eq('sem política: base é o patrimônio sem a Reserva', sem.base, 4000 + 5000 + 1300 + 2900);
  eq('sem política: ativos pelo peso, maior primeiro', sem.ativos.map(l => l.nome).join(), 'BTC,SOL,PONKE,Lançado à mão');
  eq('sem banda: estado "sem banda"', ctx.linhaAloc('X', 'X', 50, 100, 40, null).estado, 'sem banda');
  eq('dentro na borda da banda', ctx.linhaAloc('X', 'X', 50, 100, 40, 10).estado, 'dentro');
}

// ── 35. Onde coloco este aporte (E3-H4) ─────────────────────────────────────
console.log('\n=== 35. sugerirAporte ===');
{
  const soma = d => d.reduce((s, x) => s + x.valor, 0);
  const L = (chave, valor, alvo) => ({ chave, valor, alvo });
  let r = ctx.repartirPorAlvo([L('RF', 0, 60), L('CRIPTO', 10000, 40)], 10000, 2000);
  eq('repartir: tudo para quem está abaixo; acima do alvo não compra', JSON.stringify(r), JSON.stringify({ partes: { RF: 2000, CRIPTO: 0 }, sobra: 0 }));
  r = ctx.repartirPorAlvo([L('RF', 6000, 60), L('CRIPTO', 4000, 40)], 10000, 1000);
  eq('repartir: no alvo, o aporte segue o alvo', [Math.round(r.partes.RF), Math.round(r.partes.CRIPTO)].join(), '600,400');
  r = ctx.repartirPorAlvo([L('RF', 5000, 50), L('CRIPTO', 4000, 50)], 9000, 3000);
  eq('repartir: faltas cobertas, a sobra segue o alvo', [r.partes.RF, r.partes.CRIPTO].join(), '1000,2000');
  r = ctx.repartirPorAlvo([L('RF', 0, 70), L('CRIPTO', 0, 30)], 0, 1000);
  eq('repartir: carteira vazia segue o alvo', [r.partes.RF, r.partes.CRIPTO].join(), '700,300');
  eq('repartir: só alvo 0 → sobra', ctx.repartirPorAlvo([L('BOLSA', 0, 0)], 100, 500).sobra, 500);
  eq('repartir: sem linhas com alvo → sobra', ctx.repartirPorAlvo([L('OUTRO', 10, null)], 100, 500).sobra, 500);

  const al = {
    base: 10000, baseCripto: 8000, fora: [],
    classes: [
      { chave: 'RF', nome: 'Renda fixa', valor: 2000, pct: 20, alvo: 60, cor: 'a' },
      { chave: 'CRIPTO', nome: 'Cripto', valor: 8000, pct: 80, alvo: 40, cor: 'b' },
      { chave: 'BOLSA', nome: 'Bolsa', valor: 0, pct: 0, alvo: 0, cor: 'c' },
    ],
    ativos: [
      { chave: 'CRIPTO/BTC', nome: 'BTC', valor: 3000, pct: 37.5, alvo: 60 },
      { chave: 'CRIPTO/SOL', nome: 'SOL', valor: 5000, pct: 62.5, alvo: 40 },
    ],
    modo: { alvo: 15, valor: 0, base: 8000, pct: 0 },
    prioridade: { RESERVA: 50 }, piso: { CRIPTO: 40 },
  };
  const pt = { caixas: [{ nome: 'Reserva', meta: 25000, falta: 9000 }, { nome: 'Hold', meta: null }] };
  let s1 = ctx.sugerirAporte(2000, al, pt, null);
  const D = sg => Object.fromEntries(sg.destinos.map(d => [d.chave, d]));
  eq('prioridade: 50% para a Reserva', D(s1)['PRIORIDADE/RESERVA'].valor, 1000);
  eq('resto pelo rebalanceamento: tudo na RF (cripto acima do alvo)', [D(s1).RF.valor, D(s1).CRIPTO.valor, D(s1).BOLSA.valor].join(), '1000,0,0');
  ok('o porquê da cripto diz que está acima do alvo', /acima do alvo/.test(D(s1).CRIPTO.porque), D(s1).CRIPTO.porque);
  eq('a soma dos destinos é o valor', soma(s1.destinos), 2000);
  ok('sem zona, o piso fica inativo e diz por quê', s1.notas.some(n => /PISO CRIPTO 40%: inativo, sem leitura de mercado do BTC/.test(n)), s1.notas.join(' | '));

  const s2 = ctx.sugerirAporte(2000, al, pt, { BTC: { p: 9 } });
  eq('piso em zona de compra: 40% do resto para a cripto', [D(s2).RF.valor, D(s2).CRIPTO.valor].join(), '600,400');
  ok('o porquê cita o piso e a zona', /pelo PISO 40%.*p9/.test(D(s2).CRIPTO.porque), D(s2).CRIPTO.porque);
  eq('a cripto se reparte pelos ativos abaixo do alvo', D(s2).CRIPTO.filhos.map(f => f.nome + ' ' + f.valor).join(), 'BTC 400,SOL 0');
  eq('DeFi sugerido limitado ao comprado', D(s2).CRIPTO.defi, 400);
  eq('a soma continua o valor', Math.round(soma(s2.destinos)), 2000);
  const s3 = ctx.sugerirAporte(2000, al, pt, { BTC: { p: 62 } });
  ok('fora da zona de compra, piso inativo com o percentil', s3.notas.some(n => /p62/.test(n)) && D(s3).CRIPTO.valor === 0);

  const pt2 = { caixas: [{ nome: 'Reserva', meta: 25000, falta: 300 }] };
  eq('prioridade limitada ao que falta para a META', D(ctx.sugerirAporte(2000, al, pt2, null))['PRIORIDADE/RESERVA'].valor, 300);
  const s4 = ctx.sugerirAporte(2000, al, { caixas: [{ nome: 'Reserva', meta: 25000, falta: 0 }] }, null);
  ok('META batida: prioridade zero e o porquê diz', D(s4)['PRIORIDADE/RESERVA'].valor === 0 && /META batida/.test(D(s4)['PRIORIDADE/RESERVA'].porque));
  eq('  e o aporte inteiro vai para as classes', D(s4).RF.valor, 2000);
  ok('PRIORIDADE sem caixa com META vira nota', ctx.sugerirAporte(100, { ...al, prioridade: { VIAGEM: 30 } }, pt, null).notas.some(n => /VIAGEM/.test(n)));

  const semPol = { ...al, classes: al.classes.map(c => ({ ...c, alvo: null })), prioridade: {}, piso: {} };
  const s5 = ctx.sugerirAporte(1500, semPol, pt, null);
  eq('sem ALOC: tudo "sem destino"', s5.destinos.map(d => d.chave + ' ' + d.valor).join(), 'SOBRA 1500');
  eq('valor inválido é zero', ctx.sugerirAporte('abc', al, pt, null).valor, 0);

  const mov = { caixas: { [ctx.normalize('Reserva')]: { aplicado: 1000, resgatado: 200 }, [ctx.normalize('Hold')]: { aplicado: 50, resgatado: 0 } } };
  const conf = Object.fromEntries(ctx.entrouNoAporte(s1, mov, pt, al).map(c => [c.chave, c]));
  eq('entrou: a caixa da prioridade, aplicado e resgatado à parte', [conf['PRIORIDADE/RESERVA'].aplicado, conf['PRIORIDADE/RESERVA'].resgatado, conf['PRIORIDADE/RESERVA'].entrou].join(), '1000,200,800');
  eq('entrou: RF das caixas sem META', conf.RF.entrou, 50);
  eq('entrou: cripto ainda sem leitura (null)', [conf.CRIPTO.aplicado, conf.CRIPTO.entrou].join(), ',');
}

// ── 36. Mercado, inclinação e ações (E3-H5) ─────────────────────────────────
console.log('\n=== 36. Mercado: zona, inclinação, ações ===');
{
  const m = ctx.rowToMercado(['btc', '2026-12-21', '44962.2', 'MVRV', '0.905148', '9.2', 'MM200S', '0.654', '0.1', 'MVRV ≤ hoje', '2010-07-18', '543', '1.41', '0.29', '100', '0.93', '71', 'x']);
  eq('MERCADO: ativo, p1, estatística', [m.ativo, m.p1, m.valor1, m.n, m.mediana, m.desde].join(), 'BTC,9.2,0.905148,543,1.41,2010');
  eq('MERCADO: número localizado também lê', ctx.rowToMercado(['ETH', '', '', '', '0,787', '12,3']).p1, 12.3);
  eq('MERCADO: vazio é null', ctx.rowToMercado(['SOL', '', '', '', '', '']).p1, null);
  eq('zonas: p10 compra, p35 barata, p65 neutra, p89 cara, p90 aquecida',
    [10, 35, 65, 89, 90, null].map(p => ctx.zonaDe(p).rotulo).join(), 'zona de compra,barata,neutra,cara,aquecida,sem zona');
  const zs = ctx.zonasDeMercado([m, ctx.rowToMercado(['SOL', '', '', '', '', ''])]);
  ok('zonasDeMercado: só quem tem p1, p = p1', zs.BTC.p === 9.2 && !zs.SOL);
  eq('inclinação por zona (I = 10)', [5, 20, 50, 80, 95, null].map(p => ctx.inclinacaoDe(p, 10)).join(), '10,5,0,-5,-10,0');
  eq('inclinação 0 não mexe', ctx.inclinacaoDe(5, 0), 0);
  const inc = ctx.inclinarAlvos([{ chave: 'RF', alvo: 60 }, { chave: 'CRIPTO', alvo: 40 }, { chave: 'BOLSA', alvo: 0 }, { chave: 'OUTRO', alvo: null }], { CRIPTO: 10 });
  eq('inclinar: cripto +10, RF absorve, total igual, sem alvo intacto', inc.map(l => l.chave + ' ' + l.alvo).join(), 'RF 50,CRIPTO 50,BOLSA 0,OUTRO null');
  eq('inclinar: guarda o alvo cadastrado', inc[1].alvoBase, 40);
  eq('inclinar: não passa de 100', ctx.inclinarAlvos([{ chave: 'A', alvo: 95 }, { chave: 'B', alvo: 5 }], { A: 10 }).map(l => l.alvo).join(), '100,0');

  const al = {
    base: 10000, baseCripto: 4000, fora: [],
    classes: [{ chave: 'RF', nome: 'Renda fixa', valor: 6000, pct: 60, alvo: 60, cor: 'a' }, { chave: 'CRIPTO', nome: 'Cripto', valor: 4000, pct: 40, alvo: 40, cor: 'b' }],
    ativos: [
      { chave: 'CRIPTO/BTC', nome: 'BTC', valor: 2000, base: 4000, pct: 50, alvo: 60, banda: 10, estado: 'dentro' },
      { chave: 'CRIPTO/SOL', nome: 'SOL', valor: 1600, base: 4000, pct: 40, alvo: 25, banda: 10, estado: 'acima' },
      { chave: 'CRIPTO/OUTRAS', nome: 'Outras', valor: 400, base: 4000, pct: 10, alvo: 15, banda: 10, estado: 'dentro' },
    ],
    modo: { alvo: null }, prioridade: {}, piso: {}, inclinacao: { CRIPTO: 10 },
  };
  const D = sg => Object.fromEntries(sg.destinos.map(d => [d.chave, d]));
  const s0 = ctx.sugerirAporte(1000, al, { caixas: [] }, null);
  ok('sem zona: inclinação inativa e avisada', s0.notas.some(n => /INCLINAÇÃO CRIPTO ± 10 p.p.: inativa/.test(n)) && Math.round(D(s0).CRIPTO.valor) === 400);
  const s1 = ctx.sugerirAporte(1000, al, { caixas: [] }, { BTC: { p: 9 }, SOL: { p: 95 } });
  eq('BTC p9: cripto 40 → 50 pela zona (a falta vai toda para a cripto)', Math.round(D(s1).CRIPTO.valor), 1000);
  ok('o porquê mostra o alvo inclinado', /ALOC 40% → 50% pela zona \(BTC p9\)/.test(D(s1).CRIPTO.porque), D(s1).CRIPTO.porque);
  const f1 = Object.fromEntries(D(s1).CRIPTO.filhos.map(x => [x.nome, x]));
  ok('dentro da cripto: SOL aquecida não recebe, BTC em compra recebe', f1.SOL.valor < 0.5 && f1.BTC.valor > 0, JSON.stringify(D(s1).CRIPTO.filhos.map(x => [x.nome, Math.round(x.valor)])));
  ok('o porquê do ativo traz a zona', /zona de compra \(p9\)/.test(f1.BTC.porque) && /aquecida \(p95\)/.test(f1.SOL.porque));
  eq('a soma dos filhos é a cripto', Math.round(D(s1).CRIPTO.filhos.reduce((a, x) => a + x.valor, 0)), 1000);
  const s2 = ctx.sugerirAporte(1000, al, { caixas: [] }, { BTC: { p: 95 } });
  eq('BTC p95: cripto 40 → 30, o aporte vai para a RF', [Math.round(D(s2).RF.valor), Math.round(D(s2).CRIPTO.valor)].join(), '1000,0');

  const ac = Object.fromEntries(ctx.acoesDoDia(al, s1, { BTC: { p: 9 }, SOL: { p: 95 } }).map(a => [a.nome, a]));
  eq('ação: SOL aquecida e acima da banda → realizar', ac.SOL.acao, 'realizar');
  eq('  até o teto da banda (40% − 35% de 4000)', Math.round(ac.SOL.valor), 200);
  eq('ação: BTC recebe o aporte → comprar', ac.BTC.acao, 'comprar pelo aporte');
  eq('ação: Outras sem zona, abaixo do alvo, também recebe', ac.Outras.acao, 'comprar pelo aporte');
  eq('ação: sem aporte na cripto, Outras sem zona → segurar', Object.fromEntries(ctx.acoesDoDia(al, s2, { BTC: { p: 95 } }).map(a => [a.nome, a])).Outras.acao, 'segurar');
  const ac2 = Object.fromEntries(ctx.acoesDoDia(al, s0, { SOL: { p: 20 } }).map(a => [a.nome, a]));
  ok('acima da banda na zona barata: segurar, não realizar', ac2.SOL.acao === 'segurar' && /não realizar no fundo/.test(ac2.SOL.porque));
  const ac3 = Object.fromEntries(ctx.acoesDoDia(al, s0, { SOL: { p: 95 } }).map(a => [a.nome, a]));
  ok('aquecida mas dentro da banda não realiza', ac3.SOL.acao === 'realizar' && ctx.acoesDoDia({ ...al, ativos: [{ ...al.ativos[0], estado: 'dentro' }] }, s0, { BTC: { p: 95 } })[0].acao !== 'realizar');
  eq('viés do mês', [ctx.viesDoMes({ BTC: { p: 9 } }).rotulo, ctx.viesDoMes({ BTC: { p: 50 } }).rotulo, ctx.viesDoMes({ BTC: { p: 70 } }).rotulo, ctx.viesDoMes({})].join('|'),
    'mês de mais renda variável|mês neutro|mês de mais renda fixa|');
  eq('INCLINACAO na METAS: vigente e sem aviso', JSON.stringify([ctx.metasVigentes([{ tipo: 'INCLINACAO', chave: 'CRIPTO', valor: 10, mesInicio: '2027-01', mesFim: '' }], '2027-02').inclinacao,
    ctx.avisosMetas([{ tipo: 'INCLINACAO', chave: 'CRIPTO', valor: 10, mesInicio: '2027-01', mesFim: '' }])]), JSON.stringify([{ CRIPTO: 10 }, []]));
}

// ── 37. Custo médio e resultado (E3-H6) ─────────────────────────────────────
console.log('\n=== 37. Custo médio e resultado ===');
{
  const M = (data, ativo, tipo, qtd, brl) => ctx.rowToCrMov(['id' + data + ativo + tipo, data + 'T12:00:00Z', ativo, tipo,
    qtd == null ? '' : String(qtd), brl == null ? '' : String(brl), '', 'TESTE', 'HISTORICO', '', '']);
  eq('rowToCrMov: número em notação JS e vazio', JSON.stringify([M('2024-01-01', 'sol', 'COMPRA', 2.09e-8, null).qtd,
    M('2024-01-01', 'SOL', 'COMPRA', 1, null).valorBrl, M('2024-01-01', 'sol', 'compra', 1, 1).ativo]), JSON.stringify([2.09e-8, null, 'SOL']));
  const movs = [
    M('2024-01-01', 'BRL', 'APORTE', null, 3000), M('2024-01-01', 'SOL', 'COMPRA', 2, 1000),
    M('2024-02-01', 'SOL', 'COMPRA', 2, 3000), // médio 1000
    M('2024-03-01', 'SOL', 'TAXA', 0.5, null), // 3,5 SOL, custo 4000 → médio 1142,86
    M('2025-06-01', 'SOL', 'VENDA', 1.75, 3000), // sai metade pelo médio: custo 2000, realizado 1000
    M('2025-07-01', 'BRL', 'RESGATE', null, 500),
    M('2025-08-01', 'ETH', 'VENDA', 1, 9000), // venda sem compra registrada: nada a abater
    M('2024-01-15', 'BTC', 'COMPRA', 0.01, 3000), M('2024-05-15', 'BTC', 'VENDA', 0.01, 2500), // zera: −500
    M('2024-06-01', 'BTC', 'COMPRA', 0.02, 4000),
  ];
  const c = ctx.custoMedioCripto(movs);
  eq('aporte líquido: depositado − sacado', [c.aportado, c.resgatado, c.liquido].join(), '3000,500,2500');
  eq('taxa: a quantidade cai e o custo fica', Math.round(c.ativos.SOL.custo) + ' ' + c.ativos.SOL.qtd, '2000 1.75');
  eq('venda sai pelo médio: o médio não muda', Math.round(c.ativos.SOL.medio * 100) / 100, 1142.86);
  eq('realizado da venda = recebido − custo da parte vendida', Math.round(c.ativos.SOL.realizado), 1000);
  eq('venda sem compra: realizado 0, quantidade 0', c.ativos.ETH.realizado + ' ' + c.ativos.ETH.qtd, '0 0');
  eq('ativo zerado recomeça o médio do zero', c.ativos.BTC.medio, 200000);
  eq('realizado por ano', JSON.stringify(c.realizadoPorAno), JSON.stringify({ 2024: -500, 2025: 1000 }));
  eq('ordem das datas, não a da lista', ctx.custoMedioCripto([...movs].reverse()).ativos.SOL.medio, c.ativos.SOL.medio);

  const cr = {
    total: 1700, carteiras: [
      { ativa: true, caixa: 'Hold', total: 1400, avaliadas: [
        { simbolo: 'SOL', qtd: 1, valorBrl: 400, chain: 'solana' }, { simbolo: 'BTC', qtd: 0.01, valorBrl: 1000, chain: 'bitcoin' }] },
      { ativa: true, caixa: 'Cauã', total: 300, avaliadas: [
        { simbolo: 'SOL', qtd: 0.5, valorBrl: 200, chain: 'solana' }, { simbolo: 'JitoSOL', qtd: 0.25, valorBrl: 100, chain: 'solana' }] },
      { ativa: true, caixa: 'Risco', total: 50, avaliadas: [{ simbolo: 'PONKE', qtd: 100, valorBrl: 50, chain: 'solana' }] },
    ]
  };
  const r = ctx.resultadoCripto(cr, c);
  const L = Object.fromEntries(r.linhas.map(l => [l.chave, l]));
  eq('SOL: 1,5 hoje, 1,75 no registro → cobre tudo, custo pelo médio', [L.SOL.cobertura, Math.round(L.SOL.custo)].join(), '1,1714');
  eq('SOL: resultado = valor − custo', Math.round(L.SOL.resultado), 600 - 1714);
  eq('BTC: menos na carteira que no registro → cobre 100%', [L.BTC.cobertura, Math.round(L.BTC.custo), Math.round(L.BTC.resultado)].join(), '1,2000,-1000');
  ok('JitoSOL sem registro usa o do SOL, pelo equivalente em valor (100 ÷ 400 = 0,25 SOL), com o que sobrou',
    L.JITOSOL.ref === 'SOL' && Math.abs(L.JITOSOL.cobertura - 1) < 1e-9 && Math.round(L.JITOSOL.custo) === 286, JSON.stringify(L.JITOSOL));
  ok('o médio do JitoSOL é por JitoSOL', Math.round(L.JITOSOL.medio) === 1143);
  eq('PONKE sem registro: sem custo, fora do resultado', [L.PONKE.cobertura, L.PONKE.resultado, L.PONKE.ref].join(), '0,,');
  eq('total: só a parte com custo; o resto em semCusto', [Math.round(r.custo), Math.round(r.valorCoberto), Math.round(r.semCusto)].join(), '4000,1700,50');
  const pouco = ctx.resultadoCripto(cr, ctx.custoMedioCripto([M('2024-01-01', 'SOL', 'COMPRA', 0.75, 750)]));
  const P = Object.fromEntries(pouco.linhas.map(l => [l.chave, l]));
  eq('registro menor que a carteira: cobertura parcial', Math.round(P.SOL.cobertura * 100), 50);
  eq('  e o derivado fica sem o que já foi usado', P.JITOSOL.cobertura, 0);
  eq('  o resultado é só da parte coberta', Math.round(P.SOL.resultado), 300 - 750);
  const cx = Object.fromEntries(ctx.resultadoPorCaixa(cr, r).map(x => [x.nome, x]));
  eq('por caixa: o custo do SOL se divide pelo valor (Hold 2/3, Cauã 1/3)', [Math.round(cx.Hold.custo), Math.round(cx['Cauã'].custo)].join(), [Math.round(1714 * 2 / 3 + 2000), Math.round(1714 / 3 + 286)].join());
  eq('por caixa: Risco só tem o sem custo', [cx.Risco.custo, cx.Risco.resultado, cx.Risco.semCusto].join(), '0,,50');
  eq('sem CR_MOV: nada coberto, nada inventado', ctx.resultadoCripto(cr, ctx.custoMedioCripto([])).custo, 0);
}

// ── 38. Vendas, lucro e a cripto no aporte (E3-H7) ──────────────────────────
console.log('\n=== 38. Vendas, lucro e a cripto no aporte ===');
{
  const M = (data, ativo, tipo, qtd, brl, origem, obs) => ctx.rowToCrMov(['i' + data + ativo + tipo, data + 'T12:00:00Z', ativo, tipo,
    qtd == null ? '' : String(qtd), brl == null ? '' : String(brl), '', 'X', origem || 'CHAIN', '', obs || '']);
  const movs = [
    M('2026-01-01', 'SOL', 'COMPRA', 2, 2000, 'HISTORICO'),
    M('2027-01-10', 'SOL', 'VENDA', 1, 600, 'CHAIN', 'troca por USDC'), M('2027-01-10', 'USDC', 'COMPRA', 120, 600, 'CHAIN', 'troca de SOL'),
    M('2027-01-12', 'BTC', 'ENTRADA', 0.01, 3000), M('2027-01-20', 'SOL', 'SAIDA', 0.5, 150),
    M('2027-01-25', 'PONKE', 'VENDA', 100, 30), // sem compra
  ];
  const c = ctx.custoMedioCripto(movs);
  eq('venda listada com custo da parte vendida e resultado', JSON.stringify(c.vendas.map(v => [v.ativo, v.valor, v.custo, v.resultado, v.obs])),
    JSON.stringify([['SOL', 600, 1000, -400, 'troca por USDC'], ['PONKE', 30, 0, 0, '']]));
  eq('venda sem compra: cobre 0', c.vendas[1].cobre, 0);
  eq('realizado do ano soma as vendas', c.realizadoPorAno['2027'], -400);
  eq('a stablecoin recebida nasce com o valor da troca', c.ativos.USDC.medio, 5);
  eq('ENTRADA vira custo pelo valor de mercado', c.ativos.BTC.medio, 300000);
  eq('SAIDA sai pelo médio, sem realizar', [c.ativos.SOL.qtd, c.ativos.SOL.custo, c.ativos.SOL.realizado].join(), '0.5,500,-400');
  eq('externos: entradas e saídas de fora', c.externos.map(e => e.tipo + ' ' + e.ativo + ' ' + e.valor).join(), 'ENTRADA BTC 3000,SAIDA SOL 150');

  const per = { ini: '2027-01-11', fim: '2027-02-10' };
  eq('cripto no período: ENTRADA/APORTE entram, SAIDA/RESGATE saem, troca fica fora',
    JSON.stringify(ctx.criptoNoPeriodo([...movs, M('2027-02-11', 'BRL', 'APORTE', null, 999)], per)), JSON.stringify({ aplicado: 3000, resgatado: 150, n: 2 }));
  eq('sem movimento lido: null (a tela diz "—")', ctx.criptoNoPeriodo([], per), null);
  const sug = { destinos: [{ chave: 'CRIPTO', nome: 'Cripto', valor: 1000 }] };
  eq('entrou: a cripto pelo CR_MOV', JSON.stringify(ctx.entrouNoAporte(sug, {}, { caixas: [] }, {}, { aplicado: 3000, resgatado: 150 })[0]),
    JSON.stringify({ chave: 'CRIPTO', nome: 'Cripto', sugerido: 1000, aplicado: 3000, resgatado: 150, entrou: 2850 }));
}

// ── 39. Telegram: a decisão chega nos ajustes (E3-H8) ───────────────────────
console.log('\n=== 39. Telegram: a decisão chega nos ajustes ===');
{
  const R = (tx, dono, obs, ign, em, estado) => ['tx-' + tx, 'FP' + tx, 'acc', '2027-01', '2026-12-20', 'LOJA ' + tx, '129.9', '',
    '55', '2026-12-21T03:00:00.000Z', dono || '', obs || '', ign ? 'TRUE' : 'FALSE', em || '', estado || 'ENVIADA', ''];
  const a1 = ctx.rowToTgAviso(R(1, 'Dividido', 'presente', false, '2026-12-21T10:00:00.000Z', 'DECIDIDA'));
  eq('linha do TG_AVISOS lida', JSON.stringify([a1.txId, a1.valor, a1.dono, a1.obs, a1.ignorada, a1.estado]),
    JSON.stringify(['tx-1', 129.9, 'Dividido', 'presente', false, 'DECIDIDA']));
  const sem = ctx.rowToTgAviso(R(2));
  eq('sem decisão: não mexe em nada (mesmo objeto)', ctx.aplicarTelegram({}, [sem]).n, 0);
  const r = ctx.aplicarTelegram({}, [a1]);
  const aj = r.mapa['TX:tx-1'];
  eq('decisão do Telegram vira ajuste com dono, obs e a hora (tgEm)', JSON.stringify([r.n, aj.dono, aj.obs, aj.ignorada, aj.fingerprint, aj.tgEm]),
    JSON.stringify([1, 'Dividido', 'presente', false, 'FP1', '2026-12-21T10:00:00.000Z']));
  eq('aplicada de novo: nada muda', ctx.aplicarTelegram(r.mapa, [a1]).n, 0);
  const a1b = { ...a1, dono: 'Luanna', decididoEm: '2026-12-21T11:00:00.000Z' };
  eq('segundo toque, mais novo: vale o último', ctx.aplicarTelegram(r.mapa, [a1b]).mapa['TX:tx-1'].dono, 'Luanna');
  const doApp = { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', dono: 'Caulin', obs: '', ignorada: false, tgEm: '' } };
  eq('o app decidiu antes: o Telegram não passa por cima', ctx.aplicarTelegram(doApp, [a1]).n, 0);
  const soObs = { 'TX:tx-1': { tipo: 'TX', refId: 'tx-1', dono: '', obs: '', ignorada: false, mesRefOverride: '2027-02', tgEm: '' } };
  eq('ajuste do app sem dono (só o mês): o Telegram completa e o mês fica', (m => m.dono + '|' + m.mesRefOverride)(ctx.aplicarTelegram(soObs, [a1]).mapa['TX:tx-1']), 'Dividido|2027-02');
  const ign = ctx.rowToTgAviso(R(3, '', '', true, '2026-12-21T10:00:00.000Z', 'DECIDIDA'));
  eq('Ignorar no Telegram: ignorada no app', ctx.aplicarTelegram({}, [ign]).mapa['TX:tx-3'].ignorada, true);
  const soAnot = ctx.rowToTgAviso(R(4, '', 'farmácia da mãe', false, '2026-12-21T10:00:00.000Z', 'DECIDIDA'));
  eq('só a anotação: obs sem dono (a compra segue nova para escolher o dono)', (m => [m.dono, m.obs].join('|'))(ctx.aplicarTelegram({}, [soAnot]).mapa['TX:tx-4']), '|farmácia da mãe');
  eq('tgEm vai para a coluna J e volta', ctx.rowToAjuste(ctx.ajusteToRow(aj)).tgEm, '2026-12-21T10:00:00.000Z');
  const lin = ctx.mergeFatura([{ id: 'tx-1', nome: 'LOJA 1', mesRef: '2027-01', valor: 129.9, fingerprint: 'FP1', natureza: 'COMPRA' }], r.mapa, [], [], {});
  eq('na fatura: deixa de ser nova e o dono é o do Telegram', [lin[0].isNew, lin[0].dono].join('|'), 'false|Dividido');

  eq('avisos: o padrão sem nenhuma linha', JSON.stringify(ctx.configAvisos([], '2027-01')), JSON.stringify({ COMPRAS: 1, FALHA: 1, ZONA: 1, QUEDA: 10 }));
  const metas = ctx.definirAviso(ctx.definirAviso([{ tipo: 'AVISO', chave: 'QUEDA', valor: 8, mesInicio: '', mesFim: '' }], 'QUEDA', 12), 'COMPRAS', 0);
  eq('definirAviso troca a linha (uma por chave) e zero desliga', JSON.stringify(ctx.configAvisos(metas, '2027-01')), JSON.stringify({ COMPRAS: 0, FALHA: 1, ZONA: 1, QUEDA: 12 }));
  eq('AVISO com zero não é erro no editor', ctx.avisosMetas(metas).length, 0);
  eq('AVISO com chave desconhecida é aviso', ctx.avisosMetas([{ tipo: 'AVISO', chave: 'XYZ', valor: 1 }]).length, 1);
  ok('o app lê TG_AVISOS no carregamento e na releitura sem F5', (src.match(/TG_AVISOS!A2:P/g) || []).length === 2);
  ok('o app não escreve no TG_AVISOS (é do Apps Script)', !/sheets(Append|Clear|Update)\("TG_AVISOS/.test(src));
}

// ── 40. Autorização do Apps Script vencida ──────────────────────────────────
console.log('\n=== 40. Autorização do Apps Script vencida ===');
{
  const real = 'You do not have permission to call UrlFetchApp.fetch. Required permissions: https://www.googleapis.com/auth/script.external_request. For more information, see https://developers.google.com/apps-script/guides/support/troubleshooting#authorization-is';
  ok('o erro real de 26/12 vira instrução em português', /autorização do Apps Script venceu/.test(ctx.explicarErroSync(real)) && /testarConexao/.test(ctx.explicarErroSync(real)));
  ok('dentro de outro texto (cripto_erro) também', /venceu/.test(ctx.explicarErroSync('sem câmbio US$→R$: CoinGecko ' + real + ' · sem câmbio')));
  ok('a mensagem em português do Apps Script também', /venceu/.test(ctx.explicarErroSync('Você não tem permissão para chamar UrlFetchApp.fetch.')));
  eq('outro erro volta intacto', ctx.explicarErroSync('Pluggy 500: Internal Server Error'), 'Pluggy 500: Internal Server Error');
  eq('vazio continua vazio (o app usa como booleano)', ctx.explicarErroSync(undefined), '');
  ok('os quatro lugares que mostram erro do sync passam pela tradução',
    /const erroSync=explicarErroSync\(/.test(src) && (src.match(/explicarErroSync\(st\.(cripto|mercado)_erro\)/g) || []).length === 3);
}

// ── 41. A linha do tempo (tela Futuro) ──────────────────────────────────────
console.log('\n=== 41. Linha do tempo: já caiu, certo e estimativa ===');
{
  eq('parcela no texto: com parênteses', ctx.parcelaNoTexto('Console (14/21)'), { base: 'Console', num: 14, total: 21 });
  eq('parcela no texto: sem parênteses', ctx.parcelaNoTexto('Caixa 09/10'), { base: 'Caixa', num: 9, total: 10 });
  eq('número maior que o total não é parcela', ctx.parcelaNoTexto('Compra 25/12'), null);
  eq('sem sufixo não é parcela', ctx.parcelaNoTexto('Aluguel'), null);
  eq('ciclo: antes de abrir, 1', ctx.cicloRestante('2027-03', 3, '2027-01-20'), 1);
  eq('ciclo: no dia do fechamento já fechou', ctx.cicloRestante('2027-01', 3, '2027-01-03'), 0);
  ok('ciclo: no meio, a fração dos dias que faltam', Math.abs(ctx.cicloRestante('2027-01', 3, '2026-12-29') - 5 / 31) < 1e-9);

  const cart = [{ accountId: 'c1', nome: 'Black', ultimos: '1', fechamento: '3', vencimento: '10' }];
  const dic = [{ key: 'SPOTIFY', dono: 'Dividido', parcelas: 'RECORRENTE', obs: '' },
    { key: 'SUPERMERCADO', dono: 'Dividido', parcelas: 'RECORRENTE', obs: '' }, { key: 'LOJA', dono: 'Caulin', parcelas: 'VARIÁVEL', obs: '' },
    { key: 'TV', dono: 'Dividido', parcelas: '', obs: '' }];
  let n = 0;
  const T = (mesRef, nome, valor, data, status, o) => ({ id: 't' + (++n), accountId: 'c1', mesRef, nome, valor, data, status: status || 'POSTED',
    natureza: 'COMPRA', parcelaNum: 0, parcelaTotal: 0, valorTotal: 0, dataCompra: '', fingerprint: 'f' + n, ...o });
  const tv = (mesRef, num, data, st) => T(mesRef, 'TV', 200, data, st, { parcelaNum: num, parcelaTotal: 5, dataCompra: '2026-11-01' });
  const transacoes = [];
  ['2026-10', '2026-11', '2026-12'].forEach(m => {
    transacoes.push(T(m, 'SPOTIFY', 40, m + '-01'), T(m, 'SUPERMERCADO X', 600, m + '-01'), T(m, 'LOJA', 100, m + '-02'));
  });
  transacoes.push(tv('2026-12', 1, '2026-12-01'), tv('2027-01', 2, '2027-01-11', 'PENDING'),
    T('2027-01', 'LOJA', 80, '2026-12-20', 'PENDING'), T('2027-01', 'DESCONHECIDA', 70, '2026-12-21', 'PENDING'),
    T('2027-01', 'PAGAMENTO', -900, '2026-12-10', 'PENDING', { natureza: 'PAGAMENTO' }));
  const aluguel = { transacao: 'Aluguel', valor: '1000', dono: 'Dividido', tipo: 'DESPESA FIXA', parcelas: 'RECORRENTE' };
  const agua = { transacao: 'Agua', valor: '100', dono: 'Dividido', tipo: 'DESPESA FIXA', parcelas: 'RECORRENTE' };
  const sal = { transacao: 'Salário', valor: '5000', dono: 'Caulin', tipo: 'RENDA', parcelas: '' };
  const D = { '2026-12': { contas: [aluguel, sal] },
    '2027-01': { contas: [aluguel, agua, sal], manual: [{ nome: 'Console (3/5)', valor: 150, dono: 'Caulin', parcelas: 'PARCELADO', cartao: 'Outro', data: '15/08' }] } };
  const base = { hojeISO: '2026-12-29', agora: '2027-01', antes: 3, depois: 4, pessoa: 'Caulin', transacoes, ajustes: {}, dict: dic,
    cartoes: cart, metas: [{ tipo: 'APORTE', chave: 'MENSAL', valor: 500, mesInicio: '2027-01', mesFim: '' }], encerrados: {},
    dadosDe: m => ({ contas: [], investimentos: [], manual: [], fatura: [], ...(D[m] || {}) }),
    pago: { '2027-01': { [ctx.chavePago('2027-01', 'CONTA', aluguel)]: true } } };
  const lt = ctx.linhaDoTempo(base);
  const mes = (l, k) => l.meses.find(m => m.mesRef === k);
  const item = (m, t) => m.itens.filter(i => i.texto.startsWith(t)).map(i => [i.tipo, i.estado, i.valor]);
  eq('meses: antes, agora e depois', lt.meses.map(m => m.fase[0]).join(''), 'aaaadddd');
  eq('fases', [lt.meses[0].mesRef, mes(lt, '2027-01').fase, lt.meses[7].mesRef], ['2026-10', 'agora', '2027-05']);

  const dez = mes(lt, '2026-12');
  const cm = ctx.calcMetas({ contas: D['2026-12'].contas, invest: [], dict: dic, metas: [], mesRef: '2026-12', pessoa: 'Caulin',
    cartao: ctx.baseCartaoDoMes({ transacoes, ajustes: {}, dict: dic, cartoes: cart, mesRef: '2026-12', manual: [], fatura: [] }).linhas });
  eq('mês passado: o mesmo total da tela Mês', [dez.total, dez.sobra], [cm.total, cm.sobra]);
  eq('mês passado é todo real', [dez.certo, dez.est], [0, 0]);

  const jan = mes(lt, '2027-01');
  eq('compra feita: já caiu', item(jan, 'LOJA'), [['DIA', 'real', 80]]);
  eq('parcela com data futura: certo', item(jan, 'TV'), [['PARC', 'certo', 100]]);
  eq('conta marcada como paga: já caiu', item(jan, 'Aluguel'), [['CONTA', 'real', 500]]);
  eq('conta lançada e não paga: certo', item(jan, 'Agua'), [['CONTA', 'certo', 50]]);
  eq('assinatura ainda não cobrada: estimativa', item(jan, 'SPOTIFY'), [['ASSIN', 'est', 20]]);
  eq('aporte do plano não lançado: estimativa', item(jan, 'Aporte'), [['INV', 'est', 500]]);
  eq('sem dono fica fora e é avisado', [jan.semDono.n, jan.semDono.valor], [1, 70]);
  eq('pagamento da fatura não entra', item(jan, 'PAGAMENTO'), []);
  eq('mercado é dia a dia, mesmo RECORRENTE no dicionário', item(dez, 'SUPERMERCADO'), [['DIA', 'real', 300]]);
  eq('média do dia a dia: 3 meses fechados, na sua parte', lt.mediaDia, 400);
  ok('no mês aberto, só a fração do ciclo que falta', Math.abs(jan.tipos.DIA.est - 400 * 5 / 31) < 1e-6);
  ok('a soma das certezas é o total', lt.meses.every(m => Math.abs(m.real + m.certo + m.est - m.total) < 1e-6));

  const fev = mes(lt, '2027-02');
  eq('mês sem contas repete as fixas', [item(fev, 'Aluguel'), item(fev, 'Agua')], [[['CONTA', 'est', 500]], [['CONTA', 'est', 50]]]);
  eq('renda sem lançamento repete a última, marcada', [fev.renda, fev.rendaEst], [5000, true]);
  eq('parcela do banco projetada até o fim', lt.meses.map(m => m.tipos.PARC.total), [0, 0, 100, 250, 250, 250, 100, 0]);
  const con = lt.parcelas.find(c => c.nome === 'Console');
  eq('parcela digitada à mão também é projetada', [con.restantes, con.mesFinal, con.falta], [3, '2027-03', 450]);
  eq('parcelas na ordem em que terminam', lt.parcelas.map(c => c.nome), ['Console', 'TV']);
  eq('parcela passada aparece como já caiu', lt.parcelas[1].cel['2026-12'], { num: 1, valor: 100, estado: 'real' });

  const kSpot = ctx.chaveRecorrente('CARTAO', 'SPOTIFY'), kAlu = ctx.chaveRecorrente('CONTA', 'Aluguel');
  const enc = ctx.linhaDoTempo({ ...base, encerrados: { [kSpot]: '2027-02', [kAlu]: '2027-03' } });
  eq('encerrada: fica até o mês e some depois', [item(mes(enc, '2027-01'), 'SPOTIFY').length, item(mes(enc, '2027-02'), 'SPOTIFY').length], [1, 0]);
  eq('conta fixa encerrada também', [item(mes(enc, '2027-02'), 'Aluguel').length, item(mes(enc, '2027-03'), 'Aluguel').length], [1, 0]);
  eq('encerrada continua na lista, para desfazer', enc.repete.filter(r => r.fim).map(r => r.texto).sort(), ['Aluguel', 'SPOTIFY']);

  const variavel = { 'TX:x': { tipo: 'TX', refId: 'x', dono: 'Dividido', classificacao: 'VARIÁVEL', obs: '', ignorada: false } };
  const jaVeio = ctx.linhaDoTempo({ ...base, ajustes: variavel,
    transacoes: [...transacoes, T('2027-01', 'SPOTIFY', 44, '2026-12-28', 'PENDING', { id: 'x' })] });
  eq('assinatura já cobrada não é estimada de novo, nem classificada como VARIÁVEL', item(mes(jaVeio, '2027-01'), 'SPOTIFY'), [['ASSIN', 'real', 22]]);
  eq('e o valor dela passa a ser o previsto (reajuste)', item(mes(jaVeio, '2027-02'), 'SPOTIFY'), [['ASSIN', 'est', 22]]);

  const fechou = mes(ctx.linhaDoTempo({ ...base, hojeISO: '2027-01-05' }), '2027-01');
  eq('fatura fechada: nada mais a estimar no cartão', [fechou.tipos.DIA.est, fechou.tipos.ASSIN.est], [0, 0]);

  const c6 = { transacao: 'Envelope C6', valor: '700', dono: 'Caulin', tipo: 'DESPESA FIXA', parcelas: '' };
  const D2 = { ...D, '2027-01': { contas: [aluguel, c6, sal] }, '2026-11': { manual: [{ nome: 'Cartao C6', valor: 300, dono: 'Caulin', parcelas: 'VARIÁVEL', cartao: 'C6', data: '01/11' }] } };
  const env = ctx.linhaDoTempo({ ...base, dadosDe: m => ({ contas: [], investimentos: [], manual: [], fatura: [], ...(D2[m] || {}) }) });
  eq('envelope: o gasto que virou conta fixa sai da média, não do passado', [env.mediaDia, mes(env, '2026-11').tipos.DIA.total], [400, 700]);

  ok('a tela não se ancora no mês do seletor', /<TelaFuturo linha=\{linhaTempo\}/.test(src) && /agora:mesAtualKey\(ofCartoes\),antes:/.test(src));
}

console.log('\n' + '='.repeat(52));
console.log('RESULTADO: ' + passes + ' passaram, ' + falhas + ' falharam');
console.log('='.repeat(52));
process.exit(falhas ? 1 : 0);
