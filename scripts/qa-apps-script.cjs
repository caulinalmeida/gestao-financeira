/* QA do Módulo 1: sintaxe dos .gs + testes da lógica pura. */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const DIR = path.join(__dirname, '..', 'apps-script');
let falhas = 0, passes = 0;

function ok(nome, cond, extra) {
  if (cond) { passes++; console.log('  ✅ ' + nome); }
  else { falhas++; console.log('  ❌ ' + nome + (extra ? '  → ' + extra : '')); }
}
/** Igualdade estrutural — o eq() usa === e não serve para array. */
function eqArr(nome, atual, esperado) {
  ok(nome + ' = ' + JSON.stringify(esperado),
     JSON.stringify(atual) === JSON.stringify(esperado),
     'obteve ' + JSON.stringify(atual));
}
function eq(nome, atual, esperado) {
  ok(nome + ' = ' + JSON.stringify(esperado), atual === esperado,
     'obteve ' + JSON.stringify(atual));
}

// ── 1. Sintaxe de todos os .gs ───────────────────────────────────────────────
console.log('\n=== 1. SINTAXE ===');
const arquivos = fs.readdirSync(DIR).filter(f => f.endsWith('.gs'));
for (const f of arquivos) {
  const src = fs.readFileSync(path.join(DIR, f), 'utf8');
  try { new vm.Script(src, { filename: f }); ok(f, true); }
  catch (e) { ok(f, false, e.message); }
}

// ── 2. Carrega tudo num sandbox com stubs dos globais do Apps Script ─────────
console.log('\n=== 2. CARGA COM STUBS ===');
const sandbox = {
  console,
  Logger: { log: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {} }) },
  UrlFetchApp: { fetch: () => { throw new Error('rede não deve ser chamada no QA'); } },
  SpreadsheetApp: { getActive: () => { throw new Error('planilha não deve ser tocada no QA'); } },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: () => { throw new Error('no-op'); } },
  Utilities: { sleep: () => {}, formatDate: (d, tz, f) => String(d) },
};
vm.createContext(sandbox);
try {
  for (const f of arquivos) {
    vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), sandbox, { filename: f });
  }
  ok('todos os .gs carregam juntos sem colisão de nomes', true);
} catch (e) {
  ok('carga conjunta', false, e.message);
  console.log('\nAbortando — não dá para testar a lógica.');
  process.exit(1);
}

// ── 3. Migração de mês ───────────────────────────────────────────────────────
console.log('\n=== 3. _converterMes (migração ANO-MÊS) ===');
const cm = s => sandbox._converterMes(s).novo;
eq('MAIO', cm('MAIO'), '2026-05');
eq('JANEIRO', cm('JANEIRO'), '2026-01');
eq('DEZEMBRO', cm('DEZEMBRO'), '2026-12');
eq('SETEMBRO', cm('SETEMBRO'), '2026-09');
eq('OUTUBRO', cm('OUTUBRO'), '2026-10');
eq('MARÇO (com cedilha)', cm('MARÇO'), '2026-03');
eq('MARCO (sem acento)', cm('MARCO'), '2026-03');
eq('maio minúsculo', cm('maio'), '2026-05');
eq('"  MAIO  " com espaços', cm('  MAIO  '), '2026-05');
eq('idempotente: 2026-05', cm('2026-05'), '2026-05');
eq('idempotente: 2027-11', cm('2027-11'), '2027-11');
ok('vazio não converte', sandbox._converterMes('').motivo === 'vazio');
ok('lixo não converte', sandbox._converterMes('XPTO').motivo === 'não reconhecido');
ok('lixo preserva (novo=null)', sandbox._converterMes('XPTO').novo === null);

// ── 4. Normalização (precisa casar com o App.jsx p/ o fingerprint) ──────────
console.log('\n=== 4. _normalizar ===');
eq('acentos', sandbox._normalizar('Café São Paulo'), 'CAFE SAO PAULO');
eq('pontuação vira espaço', sandbox._normalizar('IFOOD*RESTAURANTE'), 'IFOOD RESTAURANTE');
eq('espaços colapsam', sandbox._normalizar('A   B'), 'A B');
eq('null é seguro', sandbox._normalizar(null), '');

// Compara com a implementação real do App.jsx
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8');
const mNorm = appSrc.match(/function normalize\(s\)\{[^}]*\}/);
if (mNorm) {
  const appNorm = vm.runInNewContext('(' + mNorm[0].replace('function normalize', 'function') + ')');
  const amostras = ['Café São Paulo', 'IFOOD*REST', 'AMAZON PRIME BR', 'Uber   *Trip', 'ç~á'];
  const iguais = amostras.every(a => appNorm(a) === sandbox._normalizar(a));
  ok('normalize do App.jsx === _normalizar do Apps Script (fingerprint casa)', iguais,
     iguais ? '' : amostras.map(a => a + ': app=' + appNorm(a) + ' gs=' + sandbox._normalizar(a)).join(' | '));
} else {
  ok('achou normalize() no App.jsx', false);
}

// ── 5. Derivação do mês da fatura ────────────────────────────────────────────
console.log('\n=== 5. _derivarMes ===');
const dm = sandbox._derivarMes;

let r = dm({ date: '2026-08-10T00:00:00Z', creditCardMetadata: { billId: 'b1' } },
           { b1: '2026-09-05T00:00:00Z' }, 15);
ok('billId conhecido → BILL', r.origem === 'BILL', JSON.stringify(r));
eq('  mês vem do vencimento da fatura', r.mes, '2026-09');

// Casos ancorados nos dados REAIS do Itaú: fecha dia 3, vence dia 10.
// Verificado contra a fatura do banco em 15/08/2026.
console.log('     -- ciclo real do Itaú: fecha 3, vence 10 --');
r = dm({ date: '2026-07-02T00:00:00Z', creditCardMetadata: {} }, {}, 3, 10);
eq('compra 02/07 (véspera do fechamento) → fatura de julho', r.mes, '2026-07');
r = dm({ date: '2026-07-03T00:00:00Z', creditCardMetadata: {} }, {}, 3, 10);
eq('compra 03/07 (NO dia do fechamento) → fatura de agosto', r.mes, '2026-08');
r = dm({ date: '2026-08-10T00:00:00Z', creditCardMetadata: {} }, {}, 3, 10);
eq('compra 10/08 (fatura em aberto) → fatura de setembro', r.mes, '2026-09');
ok('sem billId mas com fechamento → CICLO', r.origem === 'CICLO', JSON.stringify(r));

r = dm({ date: '2026-12-05T00:00:00Z', creditCardMetadata: {} }, {}, 3, 10);
eq('virada de ano: 05/12 c/ fech. 3 → jan seguinte', r.mes, '2027-01');

// O billForecastDate usa outra convenção de mês; só entra se não houver ciclo.
r = dm({ date: '2026-08-10T00:00:00Z', creditCardMetadata: { billForecastDate: '2026-08' } }, {}, 3, 10);
eq('ciclo TEM precedência sobre billForecastDate', r.mes, '2026-09');
ok('  e a regra registrada é CICLO', r.origem === 'CICLO');

r = dm({ date: '2026-08-10T00:00:00Z', creditCardMetadata: { billForecastDate: '2026-09' } }, {}, null);
ok('sem dia de fechamento → cai em FORECAST', r.origem === 'FORECAST', JSON.stringify(r));
eq('  e usa a previsão do Pluggy', r.mes, '2026-09');

r = dm({ date: '2026-08-20T00:00:00Z', creditCardMetadata: { billId: 'inexistente' } }, {}, 3, 10);
ok('billId desconhecido cai no ciclo', r.origem === 'CICLO');

r = dm({ date: '2026-08-20T00:00:00Z', creditCardMetadata: { billForecastDate: 'lixo' } }, {}, null);
ok('billForecastDate malformado é rejeitado', r.origem === 'FORECAST');
eq('  e usa o mês da transação', r.mes, '2026-08');

// Banco que vence ANTES de fechar (vencimento no mês seguinte ao fechamento).
r = dm({ date: '2026-08-10T00:00:00Z', creditCardMetadata: {} }, {}, 25, 5);
eq('fecha 25 / vence 5 do mês seguinte: compra 10/08 → set', r.mes, '2026-09');

// Parcela futura vem datada com o VENCIMENTO da fatura, não com a compra.
// Ancorado no Airbnb real: 01/06 caiu em ago (BILL) e 02/06 chegou datada
// 10/09 — o ciclo mandava para outubro e pulava setembro inteiro.
console.log('     -- parcela futura agendada pelo banco --');
// Dia 10 do mês que vem: a data tem que ser a do vencimento (ver o caso de
// dez/2026 mais abaixo, em que o banco passou a datar no fim do mês).
const futuro = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 2); d.setUTCDate(10); return d.toISOString().slice(0, 10); })();
const mesFuturo = futuro.slice(0, 7);
r = dm({ date: futuro + 'T00:00:00Z', creditCardMetadata: { totalInstallments: 6, installmentNumber: 2 } }, {}, 3, 10);
eq('data no futuro → mês da própria data', r.mes, mesFuturo);
ok('  e a regra registrada é AGENDADA', r.origem === 'AGENDADA', JSON.stringify(r));

const passado = new Date(Date.now() - 5 * 86400000);
const diaPassado = passado.getUTCDate();
r = dm({ date: passado.toISOString().slice(0, 10) + 'T00:00:00Z', creditCardMetadata: { totalInstallments: 6, installmentNumber: 1 } }, {}, 3, 10);
ok('data passada continua no CICLO (compra de verdade)', r.origem === 'CICLO',
   JSON.stringify(r) + ' dia=' + diaPassado);

// BILL continua vencendo tudo: transação POSTED tem a fatura certa.
r = dm({ date: futuro + 'T00:00:00Z', creditCardMetadata: { billId: 'b9', totalInstallments: 6 } },
       { b9: '2026-09-10T00:00:00Z' }, 3, 10);
ok('BILL tem precedência sobre AGENDADA', r.origem === 'BILL', JSON.stringify(r));

// Fatura já fechada é piso para tudo que está PENDING sem billId.
// Ancorado no caso real de nov/2026 (Itaú fecha 3): duas compras que o ciclo
// mandava para novembro e o banco lançou em dezembro.
console.log('     -- fatura fechada sem a transação → ela é da aberta --');
const agoraNov = new Date('2026-11-06T12:00:00Z');
const faturasNov = [
  { id: 'out', dueDate: '2026-10-13T00:00:00Z', billClosingDate: '2026-10-03T00:00:00Z' },
  { id: 'nov', dueDate: '2026-11-10T00:00:00Z', billClosingDate: '2026-11-03T00:00:00Z' }
];
const fechada = sandbox._mesUltimaFechada(faturasNov, agoraNov);
eq('última fechada = novembro', fechada, '2026-11');
eq('fatura com fechamento no futuro não conta como fechada',
   sandbox._mesUltimaFechada(faturasNov.concat([{ dueDate: '2026-12-10T00:00:00Z',
     billClosingDate: '2026-12-03T00:00:00Z' }]), agoraNov), '2026-11');
eq('sem faturas não há piso', sandbox._mesUltimaFechada([], agoraNov), null);
eq('virada de ano', sandbox._mesSeguinte('2026-12'), '2027-01');

r = dm({ date: '2026-11-02T00:00:00Z', status: 'PENDING', creditCardMetadata: {} },
       {}, 3, 10, fechada);
eq('99Food 02/11 PENDING, novembro já fechou → dezembro', r.mes, '2026-12');
ok('  e a regra registrada é ABERTA', r.origem === 'ABERTA', JSON.stringify(r));

r = dm({ date: '2026-11-02T00:00:00Z', status: 'PENDING', creditCardMetadata: {} },
       {}, 3, 10, '2026-10');
eq('mesma compra antes de novembro fechar → ciclo (novembro)', r.mes, '2026-11');
ok('  e a regra continua CICLO', r.origem === 'CICLO', JSON.stringify(r));

r = dm({ date: '2026-11-01T00:00:00Z', status: 'POSTED', creditCardMetadata: { billId: 'nov' } },
       { nov: '2026-11-10T00:00:00Z' }, 3, 10, fechada);
eq('POSTED com billId da fatura fechada fica nela', r.mes, '2026-11');

r = dm({ date: '2026-11-01T00:00:00Z', status: 'POSTED', creditCardMetadata: {} },
       {}, 3, 10, fechada);
eq('POSTED sem billId NÃO é empurrada (a conciliação precisa ver)', r.mes, '2026-11');

r = dm({ date: '2026-11-20T00:00:00Z', status: 'PENDING', creditCardMetadata: {} },
       {}, 3, 10, fechada);
ok('compra já acima do piso não muda de regra', r.mes === '2026-12' && r.origem === 'CICLO', JSON.stringify(r));

r = dm({ date: '2027-01-10T00:00:00Z', status: 'PENDING',
         creditCardMetadata: { totalInstallments: 6, installmentNumber: 4 } }, {}, 3, 10, fechada);
eq('parcela futura acima do piso não é tocada', r.mes, '2027-01');

// SHOPEE 02/02 chegou datada 30/11 (não no vencimento) e a AGENDADA a punha
// em novembro. Sem billId e PENDING com novembro fechado, é dezembro.
{
  // O sandbox tem o próprio Date: congelar o "hoje" é lá dentro.
  const DateSb = vm.runInContext('Date', sandbox);
  const real = DateSb.now;
  DateSb.now = () => agoraNov.getTime();
  try {
    r = dm({ date: '2026-11-30T00:00:00Z', status: 'PENDING',
             creditCardMetadata: { totalInstallments: 2, installmentNumber: 2 } }, {}, 3, 10, fechada);
  } finally { DateSb.now = real; }
  ok('  (a data no futuro a fazia AGENDADA antes do piso)', true);
  eq('SHOPEE 02/02 datada 30/11 → dezembro', r.mes, '2026-12');
}

// Dez/2026: o Itaú passou a datar as parcelas de compras novas no ÚLTIMO DIA
// do mês anterior à fatura. SHEIN 6x de 12/11: a 01/06 caiu em dezembro (BILL),
// e as seguintes chegaram datadas 31/12, 31/01 e 28/02. Lidas como vencimento,
// a 02/06 e a 03/06 caíam as duas em janeiro. As de compras antigas (Airbnb de
// julho) seguem datadas no vencimento, 11/01, e continuam AGENDADA.
console.log('     -- parcela datada no fim do mês (dez/2026) --');
{
  const DateSb = vm.runInContext('Date', sandbox);
  const real = DateSb.now;
  DateSb.now = () => new Date('2026-12-18T12:00:00Z').getTime();
  const p = (data, n) => dm({ date: data + 'T00:00:00Z', status: 'PENDING',
    creditCardMetadata: { totalInstallments: 6, installmentNumber: n } }, {}, 3, 10, '2026-12');
  let a, b, c, d;
  try {
    a = p('2026-12-31', 2); b = p('2027-01-31', 3); c = p('2027-02-28', 4);
    d = p('2027-01-11', 6);
  } finally { DateSb.now = real; }
  eq('02/06 datada 31/12 → janeiro', a.mes, '2027-01');
  eq('03/06 datada 31/01 → fevereiro (não janeiro de novo)', b.mes, '2027-02');
  eq('04/06 datada 28/02 → março', c.mes, '2027-03');
  ok('  e vêm pelo CICLO', [a, b, c].every(x => x.origem === 'CICLO'), JSON.stringify([a, b, c]));
  eq('parcela antiga datada no vencimento (11/01) → janeiro', d.mes, '2027-01');
  ok('  e continua AGENDADA', d.origem === 'AGENDADA', JSON.stringify(d));
  eq('vencimento empurrado pelo fim de semana (13/10) ainda é vencimento', sandbox._dataDeVencimento(new Date('2026-10-13T00:00:00Z'), 10), true);
  eq('dia 31 não é vencimento do dia 10', sandbox._dataDeVencimento(new Date('2026-12-31T00:00:00Z'), 10), false);
  eq('sem vencimento conhecido, vale a data', sandbox._dataDeVencimento(new Date('2026-12-31T00:00:00Z'), null), true);
}

// ── 5c. Natureza da transação ───────────────────────────────────────────────
console.log('\n=== 5c. _tipoTransacao (o banco não soma o pagamento) ===');
const tt = sandbox._tipoTransacao;
eq('compra comum', tt({ description: 'IFOOD *REST', amount: 57.9 }), 'COMPRA');
eq('"Pagamento recebido" → PAGAMENTO', tt({ description: 'Pagamento recebido', amount: -5645.77 }), 'PAGAMENTO');
eq('"PGTO FATURA" → PAGAMENTO', tt({ description: 'PGTO FATURA ANTERIOR', amount: -1240 }), 'PAGAMENTO');
eq('estorno → ESTORNO', tt({ description: 'ESTORNO IFOOD', amount: -94.6 }), 'ESTORNO');
eq('crédito sem palavra-chave → ESTORNO', tt({ description: 'DEVOLUCAO LOJA', amount: -30 }), 'ESTORNO');
ok('"PAGAMENTO" positivo NÃO vira pagamento (é compra numa loja com esse nome)',
   tt({ description: 'CASA DE PAGAMENTOS LTDA', amount: 50 }) === 'COMPRA');

// ── 5b. Dia de fechamento (Itaú devolve balanceCloseDate nulo) ──────────────
console.log('\n=== 5b. _diaFechamento ===');
const df = sandbox._diaFechamento;
eq('usa balanceCloseDate quando existe',
   df({ balanceCloseDate: '2026-08-18T00:00:00Z' }, []), 18);
eq('deriva das faturas quando balanceCloseDate é nulo',
   df({ balanceCloseDate: null },
      [{ billClosingDate: '2026-07-12T00:00:00Z' }, { billClosingDate: '2026-08-12T00:00:00Z' }]), 12);
eq('escolhe o dia mais frequente (fechamento cai em fim de semana)',
   df({}, [{ billClosingDate: '2026-06-12T00:00:00Z' },
            { billClosingDate: '2026-07-12T00:00:00Z' },
            { billClosingDate: '2026-08-14T00:00:00Z' }]), 12);
eq('sem nada devolve null', df({}, []), null);
eq('creditData nulo é seguro', df(null, []), null);
eq('ignora billClosingDate inválido',
   df({}, [{ billClosingDate: 'lixo' }, { billClosingDate: '2026-08-09T00:00:00Z' }]), 9);
ok('conta sem fechamento não quebra a derivação do mês',
   sandbox._derivarMes({ date: '2026-08-20T00:00:00Z', creditCardMetadata: {} }, {}, null).mes === '2026-08');

// ── 5d. O dia de fechamento move meses inteiros ─────────────────────────────
// Ele é DERIVADO do billClosingDate das faturas, não configurado. Se o valor
// derivado muda, compras migram de aba sem que nada mais no código tenha
// mudado — e o sintoma é uma fronteira limpa numa data. Estes testes fixam a
// relação para o efeito ser reconhecível quando aparecer.
console.log('');
console.log('=== 5d. sensibilidade ao dia de fechamento ===');
{
  const ciclo = (dia, fech) =>
    sandbox._mesPorCiclo('2026-08-' + String(dia).padStart(2, '0') + 'T12:00:00Z', fech, 10);

  // Com fechamento 3 (o do Itaú), a fatura de setembro começa em 03/08.
  eq('fech=3: compra 02/08 fica em agosto', ciclo(2, 3), '2026-08');
  eq('fech=3: compra 05/08 vai para setembro', ciclo(5, 3), '2026-09');
  eq('fech=3: compra 20/08 vai para setembro', ciclo(20, 3), '2026-09');

  // Com fechamento 10, a MESMA compra de 05/08 cai em agosto. É exatamente o
  // sintoma "some tudo que é anterior ao dia 10": não é perda de dado, é a
  // fronteira do ciclo tendo mudado de lugar.
  eq('fech=10: compra 05/08 cai em AGOSTO', ciclo(5, 10), '2026-08');
  eq('fech=10: compra 20/08 continua em setembro', ciclo(20, 10), '2026-09');
  ok('trocar o fechamento de 3 para 10 move a compra do dia 5 de mês',
     ciclo(5, 3) !== ciclo(5, 10));
  ok('e NÃO move a compra do dia 20 — por isso o corte parece seletivo',
     ciclo(20, 3) === ciclo(20, 10));

  // Sem fechamento a regra CICLO é pulada inteira e cai em FORECAST, que usa
  // outra convenção de mês. Silencioso: nada indica que a regra mudou.
  const semFech = sandbox._derivarMes(
    { date: '2026-08-05T12:00:00Z', creditCardMetadata: { billForecastDate: '2026-07' } },
    {}, null, 10);
  eq('sem dia de fechamento, a regra vira FORECAST', semFech.origem, 'FORECAST');
  eq('e o FORECAST pode discordar do ciclo', semFech.mes, '2026-07');
}

// ── 6. Mapeamento da transação ───────────────────────────────────────────────
console.log('\n=== 6. _mapearTransacao ===');
const tx = {
  id: 'tx-1', date: '2026-08-10T12:00:00Z', description: 'IFOOD *RESTAURANTE',
  amount: 57.9, status: 'POSTED',
  creditCardMetadata: { billId: 'b1', installmentNumber: 3, totalInstallments: 12,
                        totalAmount: 694.8, purchaseDate: '2026-06-08T00:00:00Z' }
};
const m = sandbox._mapearTransacao(tx, { id: 'acc-1' }, { b1: '2026-09-05T00:00:00Z' }, 15);
eq('valor preserva o sinal (sem Math.abs)', m.valor, 57.9);
eq('parcela_num', m.parcela_num, 3);
eq('parcela_total', m.parcela_total, 12);
eq('data em ISO', m.data, '2026-08-10');
eq('data_compra em ISO', m.data_compra, '2026-06-08');
eq('mes_ref', m.mes_ref, '2026-09');
ok('fingerprint tem 3 partes', m.fingerprint.split('|').length === 3, m.fingerprint);

const estorno = sandbox._mapearTransacao(
  { id: 'tx-2', date: '2026-08-11T00:00:00Z', description: 'ESTORNO', amount: -30, status: 'POSTED' },
  { id: 'acc-1' }, {}, 15);
eq('ESTORNO continua negativo', estorno.valor, -30);

// ── 7. Consistência de chave de mês entre app e script ───────────────────────
console.log('\n=== 7. CONSISTÊNCIA App.jsx ↔ Apps Script ===');
// Extrai uma função equilibrando chaves — regex simples trunca em corpo aninhado.
function extrairFuncao(src, assinatura) {
  const i = src.indexOf(assinatura);
  if (i === -1) return null;
  let j = src.indexOf('{', i), nivel = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') nivel++;
    else if (src[k] === '}') { nivel--; if (nivel === 0) return src.slice(i, k + 1); }
  }
  return null;
}
const mParse = extrairFuncao(appSrc, 'function parseMesRef(raw)');
const mKey = extrairFuncao(appSrc, 'function mesKey(ano,mesIdx)');
if (mParse && mKey) {
  const ctx = { MESES: ['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'], ANO_LEGADO: 2026 };
  vm.createContext(ctx);
  vm.runInContext(mKey + '\n' + mParse, ctx);
  const casos = ['MAIO', 'DEZEMBRO', '2026-08', '2027-01'];
  const iguais = casos.every(c => {
    const app = ctx.parseMesRef(c);
    const gs = sandbox._converterMes(c).novo;
    return app === gs;
  });
  ok('parseMesRef(App.jsx) === _converterMes(Apps Script)', iguais,
     iguais ? '' : casos.map(c => c + ': app=' + ctx.parseMesRef(c) + ' gs=' + sandbox._converterMes(c).novo).join(' | '));
} else {
  ok('achou parseMesRef/mesKey no App.jsx', false);
}

// ── 8. Contrato de colunas ───────────────────────────────────────────────────
console.log('\n=== 8. CONTRATO DE COLUNAS ===');
ok('COLS_TRANSACOES sem duplicata',
   new Set(sandbox.COLS_TRANSACOES).size === sandbox.COLS_TRANSACOES.length);
const camposMapeados = Object.keys(m);
const faltando = sandbox.COLS_TRANSACOES.filter(c => c !== 'atualizado_em' && !camposMapeados.includes(c));
ok('toda coluna de OF_TRANSACOES é preenchida por _mapearTransacao',
   faltando.length === 0, 'faltando: ' + faltando.join(', '));

// OF_AJUSTES é escrita pelo app e criada pelo script — dois lados, um contrato.
// Já quebrou uma vez: a aba nem existia no Apps Script, e sem ela a leitura em
// lote do app falhava e toda a camada Open Finance sumia da tela.
ok('Apps Script conhece a aba OF_AJUSTES',
   sandbox.ABA_AJUSTES === 'OF_AJUSTES' && Array.isArray(sandbox.COLS_AJUSTES));
ok('garantirAbas() cria OF_AJUSTES',
   /function garantirAbas\(\)[\s\S]*?ABA_AJUSTES/.test(
     fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Sheets.gs'), 'utf8')));
{
  // Confronta as duas pontas de verdade: a ordem em que ajusteToRow (App.jsx)
  // monta a linha tem que ser a ordem que COLS_AJUSTES (Config.gs) declara.
  // O app usa camelCase e a planilha snake_case, então normaliza os dois.
  const achatar = s => s.toLowerCase().replace(/_/g, '');
  const mAjuste = appSrc.match(/function ajusteToRow\(a\)\{([\s\S]*?)\n\}/);
  const campos = mAjuste ? (mAjuste[1].match(/a\.[a-zA-Z]+/g) || [])
    .map(s => s.slice(2)).filter((v, i, arr) => arr.indexOf(v) === i) : [];
  const gsCols = sandbox.COLS_AJUSTES || [];
  ok('ajusteToRow(App.jsx) escreve na ordem de COLS_AJUSTES(Config.gs)',
     campos.length === gsCols.length &&
     campos.every((c, i) => achatar(c) === achatar(gsCols[i])),
     'app=' + campos.join(',') + ' | gs=' + gsCols.join(','));

  // rowToAjuste lê por índice; se o contrato mudar, ele lê a coluna errada.
  const mRead = appSrc.match(/function rowToAjuste\(row\)\{([\s\S]*?)\n\}/);
  const indices = mRead ? (mRead[1].match(/row\[(\d+)\]/g) || [])
    .map(s => Number(s.match(/\d+/)[0])) : [];
  ok('rowToAjuste lê todos os índices de 0 a ' + (gsCols.length - 1),
     gsCols.every((_, i) => indices.includes(i)),
     'lidos: ' + [...new Set(indices)].sort((a, b) => a - b).join(','));

  // A faixa que o app limpa/lê tem que cobrir exatamente COLS_AJUSTES.
  const mFaixa = appSrc.match(/OF_AJUSTES!A2:([A-Z])/);
  const ultima = mFaixa ? mFaixa[1].charCodeAt(0) - 64 : 0;
  ok('faixa OF_AJUSTES!A2:' + (mFaixa ? mFaixa[1] : '?') +
     ' cobre as ' + gsCols.length + ' colunas',
     ultima === gsCols.length, 'faixa=' + ultima + ' cols=' + gsCols.length);
}

// METAS (épico Metas e Reserva, H2): escrita pelo app, criada pelo script.
// Mesmo contrato de duas pontas do OF_AJUSTES — e as colunas de mês como texto.
{
  ok('Apps Script conhece a aba METAS',
     sandbox.ABA_METAS === 'METAS' && Array.isArray(sandbox.COLS_METAS));
  const sheetsGs = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Sheets.gs'), 'utf8');
  ok('garantirAbas() cria METAS', /function garantirAbas\(\)[\s\S]*?ABA_METAS/.test(sheetsGs));
  ok('garantirAbas() força texto nas colunas de mês de METAS',
     /aba\(ABA_METAS[\s\S]*?setNumberFormat\('@'\)/.test(sheetsGs));
  const limpezaGs = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Limpeza.gs'), 'utf8');
  ok('METAS fica fora da limpeza de histórico (é configuração)', limpezaGs.indexOf('ABA_METAS') === -1);
  const mMeta = appSrc.match(/function metaToRow\(m\)\{return\[([^\]]*)\]/);
  const camposMeta = mMeta ? mMeta[1].split(',').length : 0;
  ok('metaToRow(App.jsx) grava uma célula por coluna de COLS_METAS',
     camposMeta === sandbox.COLS_METAS.length, 'app=' + camposMeta + ' gs=' + sandbox.COLS_METAS.length);
  const mMetaOrdem = mMeta ? mMeta[1] : '';
  ok('metaToRow segue a ordem tipo, chave, valor, mes_inicio, mes_fim, obs',
     /m\.tipo[\s\S]*m\.chave[\s\S]*m\.valor[\s\S]*m\.mesInicio[\s\S]*m\.mesFim[\s\S]*m\.obs/.test(mMetaOrdem));
  const fMeta = appSrc.match(/METAS!A2:([A-Z])/);
  const ultMeta = fMeta ? fMeta[1].charCodeAt(0) - 64 : 0;
  ok('faixa METAS!A2:' + (fMeta ? fMeta[1] : '?') + ' cobre as ' + sandbox.COLS_METAS.length + ' colunas',
     ultMeta === sandbox.COLS_METAS.length);
}

// ── 9. Gerador de dados de exemplo ───────────────────────────────────────────
console.log('\n=== 9. popularDadosExemplo (fixtures do Módulo 2) ===');
const escritas = {};
sandbox.aba = (nome) => ({ __nome: nome });
sandbox.escreverLinhas = (sheet, linhas) => { escritas[sheet.__nome] = linhas; };
sandbox.lerLinhas = () => [];
sandbox.statusGravar = () => {};
try {
  sandbox.popularDadosExemplo();
  const txs = escritas['OF_TRANSACOES'] || [];
  const cards = escritas['OF_CARTOES'] || [];

  ok('gerou transações', txs.length > 20, 'gerou ' + txs.length);
  ok('gerou 2 cartões', cards.length === 2, 'gerou ' + cards.length);
  ok('toda linha tem o nº de colunas do contrato',
     txs.every(l => l.length === sandbox.COLS_TRANSACOES.length));
  ok('ids únicos', new Set(txs.map(l => l[0])).size === txs.length);

  const iMes = sandbox.COLS_TRANSACOES.indexOf('mes_ref');
  const iStatus = sandbox.COLS_TRANSACOES.indexOf('status');
  const iValor = sandbox.COLS_TRANSACOES.indexOf('valor');
  const iData = sandbox.COLS_TRANSACOES.indexOf('data');
  const iOrigem = sandbox.COLS_TRANSACOES.indexOf('origem_mes');

  ok('todo mes_ref no formato ANO-MÊS',
     txs.every(l => /^\d{4}-\d{2}$/.test(l[iMes])),
     txs.filter(l => !/^\d{4}-\d{2}$/.test(l[iMes])).map(l => l[iMes]).join(','));
  ok('toda data no formato ISO',
     txs.every(l => /^\d{4}-\d{2}-\d{2}$/.test(l[iData])),
     txs.filter(l => !/^\d{4}-\d{2}-\d{2}$/.test(l[iData])).map(l => l[iData]).join(','));
  ok('tem POSTED e PENDING (fatura fechada e aberta)',
     txs.some(l => l[iStatus] === 'POSTED') && txs.some(l => l[iStatus] === 'PENDING'));
  ok('tem valor negativo (estorno/pagamento)', txs.some(l => l[iValor] < 0));
  ok('tem compra parcelada em andamento',
     txs.some(l => l[sandbox.COLS_TRANSACOES.indexOf('parcela_total')] > 1));
  ok('cobre as 3 regras de mês',
     new Set(txs.map(l => l[iOrigem])).size === 3,
     [...new Set(txs.map(l => l[iOrigem]))].join(','));
  ok('todo valor é número', txs.every(l => typeof l[iValor] === 'number'));

  const iTipo = sandbox.COLS_TRANSACOES.indexOf('tipo');
  const tipos = new Set(txs.map(l => l[iTipo]));
  ok('fixtures cobrem COMPRA, PAGAMENTO e ESTORNO',
     tipos.has('COMPRA') && tipos.has('PAGAMENTO') && tipos.has('ESTORNO'),
     [...tipos].join(','));
  // O total da fatura ignora o pagamento — é assim que o banco calcula.
  const totalComPagto = txs.reduce((a, l) => a + l[iValor], 0);
  const totalSemPagto = txs.filter(l => l[iTipo] !== 'PAGAMENTO').reduce((a, l) => a + l[iValor], 0);
  ok('excluir PAGAMENTO muda o total (senão o valor não bate com o banco)',
     Math.abs(totalComPagto - totalSemPagto) > 1);

  const meses = [...new Set(txs.map(l => l[iMes]))].sort();
  ok('cobre 3 meses distintos', meses.length === 3, meses.join(','));
  console.log('     meses gerados: ' + meses.join(', '));
} catch (e) {
  ok('popularDadosExemplo executa', false, e.message);
}

// ── 10. Horarios do sync (Triggers) ─────────────────────────────────────────
console.log('');
console.log('=== 10. _horasSync ===');
{
  const props = {};
  sandbox.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null }) };
  eqArr('sem propriedade, usa o padrao', sandbox._horasSync(), sandbox.HORAS_SYNC_PADRAO);
  // Um horario so e aceitavel PORQUE o webhook dispara o sync quando o Pluggy
  // vai ao banco. Se o poller deixar de consumir o pedido do webhook, um sync
  // por dia volta a atrasar o app em ate 24h.
  const srcTrig = fs.readFileSync(path.join(DIR, 'Triggers.gs'), 'utf8');
  ok('ha pelo menos um horario de rede', sandbox.HORAS_SYNC_PADRAO.length >= 1);
  ok('o poller consome o pedido do webhook (senao um horario so atrasa ate 24h)',
     /function verificarPedidoSync\(\)\s*\{[\s\S]*?_consumirPedidoWebhook\(\)/.test(srcTrig));

  props.HORAS_SYNC = '7,13,20';
  eqArr('le a propriedade', sandbox._horasSync(), [7, 13, 20]);
  props.HORAS_SYNC = ' 8 , 20 ';
  eqArr('tolera espacos', sandbox._horasSync(), [8, 20]);
  props.HORAS_SYNC = '25,-1,abc,9';
  eqArr('descarta hora invalida', sandbox._horasSync(), [9]);
  props.HORAS_SYNC = 'lixo';
  eqArr('propriedade so com lixo volta ao padrao', sandbox._horasSync(), sandbox.HORAS_SYNC_PADRAO);
  props.HORAS_SYNC = '0,23';
  eqArr('limites 0 e 23 sao validos', sandbox._horasSync(), [0, 23]);
  delete props.HORAS_SYNC;
}

// ── Piso do histórico ────────────────────────────────────────────────────────
console.log('\n=== _antesDoPiso (MES_MINIMO) ===');
{
  eq('MES_MINIMO está definido', typeof sandbox.MES_MINIMO, 'string');
  const AP = sandbox._antesDoPiso;

  ok('mês anterior ao piso é cortado', AP('2026-05') === true);
  ok('o próprio mês do piso fica', AP(sandbox.MES_MINIMO) === false);
  ok('mês posterior fica', AP('2026-09') === false);
  // O futuro NÃO pode ser cortado: são as parcelas agendadas que fazem a aba
  // Parcelas projetar.
  ok('parcela de 2027 continua entrando', AP('2027-03') === false);
  ok('ano anterior é cortado', AP('2025-12') === true);

  // Preservar o que não se entende é a regra em toda a base: nunca destruir
  // silenciosamente uma linha por não saber lê-la.
  ok('mês vazio é preservado', AP('') === false);
  ok('null é preservado', AP(null) === false);
  ok('formato legado ("MAIO") é preservado aqui', AP('MAIO') === false);
  ok('lixo é preservado', AP('sei lá') === false);

  // Com o piso desligado, nada é cortado — é a saída para voltar atrás.
  const salvo = sandbox.MES_MINIMO;
  sandbox.MES_MINIMO = '';
  ok('piso vazio desliga o corte', sandbox._antesDoPiso('2020-01') === false);
  sandbox.MES_MINIMO = salvo;
}

// ── Célula de mês que o Sheets converteu em data ─────────────────────────────
console.log('\n=== _mesRefTexto (getValues devolve Date, não só texto) ===');
{
  const MT = sandbox._mesRefTexto;
  eq('texto ANO-MÊS passa direto', MT('2026-08'), '2026-08');
  eq('espaços em volta não atrapalham', MT('  2026-08  '), '2026-08');

  // O caso que fez a simulação marcar 100% das linhas como ilegíveis.
  eq('Date de agosto vira 2026-08', MT(new Date(2026, 7, 1)), '2026-08');
  eq('Date de dezembro tem dois dígitos', MT(new Date(2026, 11, 1)), '2026-12');
  eq('Date de janeiro tem zero à esquerda', MT(new Date(2027, 0, 1)), '2027-01');
  // Meia-noite local de 01/08: com getUTCMonth num fuso negativo viraria julho.
  eq('01/08 à meia-noite continua sendo agosto',
     MT(new Date(2026, 7, 1, 0, 0, 0)), '2026-08');
  eq('último dia do mês não vaza para o seguinte',
     MT(new Date(2026, 7, 31, 23, 59, 59)), '2026-08');

  eq('Date inválida é ilegível', MT(new Date('xxx')), '');
  eq('vazio é ilegível', MT(''), '');
  eq('null é ilegível', MT(null), '');
  eq('formato legado não é ANO-MÊS', MT('MAIO'), '');
  eq('data completa não é mês', MT('2026-08-16'), '');

  // O piso precisa enxergar a Date, senão não corta nada — era o efeito real.
  ok('piso corta Date anterior ao mínimo',
     sandbox._antesDoPiso(new Date(2026, 4, 1)) === true);
  ok('piso mantém Date do mês mínimo',
     sandbox._antesDoPiso(new Date(2026, 7, 1)) === false);
  ok('piso mantém Date futura',
     sandbox._antesDoPiso(new Date(2027, 2, 1)) === false);

  // _mesDaLinha some as duas coisas: Date, texto novo e texto legado.
  const ML = sandbox._mesDaLinha;
  eq('_mesDaLinha entende Date', ML(new Date(2026, 7, 1)), '2026-08');
  eq('_mesDaLinha entende ANO-MÊS', ML('2026-09'), '2026-09');
  eq('_mesDaLinha entende o legado', ML('MAIO'), '2026-05');
  eq('_mesDaLinha devolve vazio no que não reconhece', ML('sei lá'), '');
}

// ── 12. Investimentos (E1-H5) ────────────────────────────────────────────────
// Formato do /investments do Itaú via Meu Pluggy, conferido em 18/12/2026.
// Valores FICTÍCIOS: o repositório é público.
console.log('\n=== 12. Investimentos: mapeamento, movimentos e histórico ===');
{
  const S = sandbox;
  const cru = {
    id: 'inv-1', name: 'CDB - ITAU UNIBANCO S.A.  ', balance: 1000.456, amountOriginal: 990,
    type: 'FIXED_INCOME', subtype: 'CDB', rate: 100, rateType: 'CDI', itemId: 'item-1',
    purchaseDate: '2026-12-15T03:00:00.000Z', issueDate: '2026-12-14T03:00:00.000Z',
    dueDate: '2031-11-19T03:00:00.000Z', status: 'ACTIVE', date: '2026-12-18T03:29:22.000Z'
  };
  const inv = S._mapearInvestimento(cru, 'item-x', '');
  eqArr('investimento segue a ordem do contrato (menos atualizado_em)',
        Object.keys(inv), S.COLS_INVEST.filter(c => c !== 'atualizado_em'));
  eq('nome sem espaço sobrando', inv.nome, 'CDB - ITAU UNIBANCO S.A.');
  eq('saldo arredonda em centavos', inv.saldo, 1000.46);
  eq('aplicado = amountOriginal', inv.aplicado, 990);
  eq('data da compra vira AAAA-MM-DD', inv.data_compra, '2026-12-15');
  eq('vencimento vira AAAA-MM-DD', inv.vencimento, '2031-11-19');
  eq('data do saldo vira AAAA-MM-DD', inv.data_saldo, '2026-12-18');
  eq('item do próprio investimento vence o do laço', inv.item_id, 'item-1');
  eq('sem purchaseDate, usa a emissão',
     S._mapearInvestimento({ ...cru, purchaseDate: null }, 'i', '').data_compra, '2026-12-14');
  eq('saldo nulo vira 0', S._mapearInvestimento({ ...cru, balance: null }, 'i', '').saldo, 0);

  // Quando reler os movimentos: ativo sempre; resgatado uma vez só.
  const resg = { status: 'TOTAL_WITHDRAWAL' };
  ok('ativo: relê sempre', S._precisaLerMov({ status: 'ACTIVE' },
     { status: 'ACTIVE', movimentos_lidos_em: '2026-12-01' }) === true);
  ok('resgatado e novo na lista: lê', S._precisaLerMov(resg, null) === true);
  ok('resgatado agora (antes era ativo): lê para pegar o resgate',
     S._precisaLerMov(resg, { status: 'ACTIVE', movimentos_lidos_em: '2026-12-01' }) === true);
  ok('resgatado e já lido depois do resgate: não relê',
     S._precisaLerMov(resg, { status: 'TOTAL_WITHDRAWAL', movimentos_lidos_em: '2026-12-18' }) === false);
  ok('resgatado na foto anterior mas nunca lido: lê',
     S._precisaLerMov(resg, { status: 'TOTAL_WITHDRAWAL', movimentos_lidos_em: '' }) === true);

  // Movimento: o resgate real veio SELL + DEBIT, com IR e IOF.
  const mv = S._mapearMovInvest({
    id: 'm1', amount: 500.5, netAmount: 498, type: 'SELL', movementType: 'DEBIT',
    date: '2026-12-17T00:00:00.000Z', expenses: { incomeTax: 0.5, iof: 2 }
  }, 'inv-1');
  eqArr('movimento segue a ordem do contrato (menos atualizado_em)',
        Object.keys(mv), S.COLS_INVEST_MOV.filter(c => c !== 'atualizado_em'));
  eq('DEBIT é resgate', mv.tipo, 'RESGATE');
  eq('valor bruto', mv.valor, 500.5);
  eq('valor líquido', mv.valor_liquido, 498);
  eq('IR', mv.ir, 0.5);
  eq('IOF', mv.iof, 2);
  eq('data', mv.data, '2026-12-17');
  eq('CREDIT é aplicação', S._mapearMovInvest({ id: 'm', movementType: 'CREDIT', type: 'SELL' }, 'x').tipo, 'APLICACAO');
  eq('sem movementType, BUY é aplicação', S._mapearMovInvest({ id: 'm', type: 'BUY' }, 'x').tipo, 'APLICACAO');
  eq('sem netAmount, líquido = bruto', S._mapearMovInvest({ id: 'm', amount: 10, type: 'BUY' }, 'x').valor_liquido, 10);
  eq('sem expenses, IR 0', S._mapearMovInvest({ id: 'm', amount: 10, type: 'BUY' }, 'x').ir, 0);

  // Fusão dos movimentos: por id, o novo vence, piso fora, data desc.
  const mm = S._mesclarMov(
    [{ mov_id: 'a', data: '2026-09-01', valor: 1 }, { mov_id: 'b', data: '2026-10-01', valor: 2 },
     { mov_id: 'velho', data: '2026-03-01', valor: 9 }],
    [{ mov_id: 'b', data: '2026-10-01', valor: 20 }, { mov_id: 'c', data: '2026-12-01', valor: 3 }]);
  eqArr('movimentos fundidos por id, data desc, sem o anterior ao piso',
        mm.map(m => m.mov_id), ['c', 'b', 'a']);
  eq('o movimento novo vence o gravado', mm.find(m => m.mov_id === 'b').valor, 20);
  eq('reler o mesmo movimento não duplica', S._mesclarMov(mm, mm).length, 3);

  // Histórico: última foto do mês vence; outros meses intactos.
  const hist = [
    { mes: '2026-11', investment_id: 'A', saldo: 900, aplicado: 900 },
    { mes: '2026-12', investment_id: 'A', saldo: 950, aplicado: 940 },
    { mes: '2026-12', investment_id: 'R', saldo: 300, aplicado: 300 },   // resgatado no meio do mês
    { mes: '2026-05', investment_id: 'A', saldo: 1, aplicado: 1 }       // antes do piso
  ];
  const fotos = [
    { investment_id: 'A', saldo: 1000, aplicado: 990, status: 'ACTIVE', data_saldo: '2026-12-18' },
    { investment_id: 'R', saldo: 0, aplicado: 0, status: 'TOTAL_WITHDRAWAL', data_saldo: '2026-12-18' },
    { investment_id: 'N', saldo: 50, aplicado: 50, status: 'ACTIVE', data_saldo: '2026-12-18' }
  ];
  const h2 = S._mesclarHist(hist, fotos, '2026-12');
  const dez = h2.filter(h => h.mes === '2026-12');
  eq('dezembro tem só os CDBs com saldo', dez.length, 2);
  eq('a foto nova substitui a do mês', dez.find(h => h.investment_id === 'A').saldo, 1000);
  ok('o CDB resgatado no mês some do mês', !dez.some(h => h.investment_id === 'R'));
  ok('CDB novo entra no mês', dez.some(h => h.investment_id === 'N'));
  eq('novembro fica intacto', h2.find(h => h.mes === '2026-11').saldo, 900);
  ok('mês antes do piso é descartado', !h2.some(h => h.mes === '2026-05'));
  eq('mês mais recente primeiro', h2[0].mes, '2026-12');
  eq('rodar duas vezes no mesmo mês não duplica', S._mesclarHist(h2, fotos, '2026-12').length, h2.length);
  ok('virar o mês preserva o anterior',
     S._mesclarHist(h2, fotos, '2027-01').filter(h => h.mes === '2026-12').length === 2);

  // Número lido de volta da planilha (getDisplayValues, pt-BR).
  eq('"16.025,07" volta como número', S._numPlanilha('16.025,07'), 16025.07);
  eq('"195,00" volta como número', S._numPlanilha('195,00'), 195);
  eq('"195.5" (sem vírgula) volta como número', S._numPlanilha('195.5'), 195.5);
  eq('vazio volta como 0', S._numPlanilha(''), 0);

  // O sync da fatura não pode depender dos investimentos.
  const srcSync = fs.readFileSync(path.join(DIR, 'Sync.gs'), 'utf8');
  const iFat = srcSync.indexOf('gravarTransacoes(transacoes');
  const iInv = srcSync.indexOf('sincronizarInvestimentos(items.ids)');
  ok('investimentos rodam DEPOIS de gravar a fatura', iFat > 0 && iInv > iFat);
  ok('investimentos ficam num try próprio dentro do sync',
     /try\s*\{[^}]*sincronizarInvestimentos\(items\.ids\)[\s\S]*?catch\s*\(eInv\)/.test(srcSync));
}

// ── Webhook do Pluggy ───────────────────────────────────────────────────────
console.log('');
console.log('=== Webhook (doPost) ===');
{
  const props = { WEBHOOK_TOKEN: 'tok123', PLUGGY_ITEM_IDS: '3968198b-aaaa' };
  const store = {
    getProperty: k => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); },
    deleteProperty: k => { delete props[k]; },
  };
  sandbox.PropertiesService = { getScriptProperties: () => store };
  sandbox.ContentService = { MimeType: { TEXT: 'text' },
    createTextOutput: t => ({ setMimeType: () => ({ texto: t }) }) };
  const post = (k, corpo) => sandbox.doPost({ parameter: k === undefined ? {} : { k },
    postData: { contents: JSON.stringify(corpo) } });

  post(undefined, { event: 'item/updated', itemId: 'x' });
  post('errado', { event: 'item/updated', itemId: 'x' });
  ok('sem o token certo, nada é registrado nem pedido', !props.WEBHOOK_LOG && !props.WEBHOOK_PEDIDO);

  const r = post('tok123', { event: 'item/updated', itemId: '4c3f71f1-bbbb' });
  ok('responde texto (o Pluggy só precisa de 2xx/3xx)', r && r.texto === 'ok');
  ok('item com ID do lado do Passport (outro que o PLUGGY_ITEM_IDS) pede sync', !!props.WEBHOOK_PEDIDO);
  ok('o pedido é consumido uma vez', sandbox._consumirPedidoWebhook() === true && sandbox._consumirPedidoWebhook() === false);

  post('tok123', { event: 'item/error', itemId: 'x' });
  ok('evento que não é dado novo só registra, não pede sync', !props.WEBHOOK_PEDIDO);
  ok('log guarda o que chegou', JSON.parse(props.WEBHOOK_LOG).length === 2);

  props.WEBHOOK_PEDIDO = new Date(Date.now() - 31 * 60000).toISOString();
  ok('pedido com mais de 30 min é descartado', sandbox._consumirPedidoWebhook() === false && !props.WEBHOOK_PEDIDO);

  for (let i = 0; i < 40; i++) post('tok123', { event: 'item/updated', itemId: 'x' });
  ok('log não cresce sem limite', JSON.parse(props.WEBHOOK_LOG).length === sandbox.WEBHOOK_LOG_MAX);

  const srcWh = fs.readFileSync(path.join(DIR, 'Webhook.gs'), 'utf8');
  const corpoPost = (srcWh.match(/function doPost\(e\)\s*\{[\s\S]*?\n\}/) || [''])[0];
  ok('doPost não sincroniza nem grava em OF_STATUS (disputaria com o sync)',
     corpoPost && !/sincronizar|statusGravar|SpreadsheetApp/.test(corpoPost));
  ok('token e ID da implantação não estão no código', !/AKfycb|[0-9a-f]{32}/.test(srcWh));
}

// ── 13. Cripto: saldos das carteiras (E3-H1) ────────────────────────────────
// Formatos da Helius (searchAssets) e da Alchemy (Portfolio), conferidos em
// 22/12/2026. Endereços e valores FICTÍCIOS: o repositório é público.
console.log('\n=== 13. Cripto: posições, dia e contrato ===');
{
  const S = sandbox;
  const SOL = 'Fake1111111111111111111111111111111111111', EVM = '0x' + 'ab'.repeat(20);
  const BTC = 'bc1q' + 'x'.repeat(38);
  eq('rede: Solana', S._redeDoEndereco(SOL), 'SOLANA');
  eq('rede: EVM', S._redeDoEndereco(EVM), 'EVM');
  eq('rede: BTC bech32', S._redeDoEndereco(BTC), 'BTC');
  eq('rede: lixo', S._redeDoEndereco('oi'), '');
  eq('chave: contrato EVM em minúsculas', S._crChave('base', '0xABcd'), 'base:0xabcd');
  eq('chave: mint Solana intacto', S._crChave('solana', 'MintAbC'), 'solana:MintAbC');
  eq('chave: sem token é nativo', S._crChave('bitcoin', ''), 'bitcoin:nativo');
  eq('câmbio implícito', S._crFx({ bitcoin: { brl: 500000, usd: 100000 } }), 5);
  eq('sem câmbio', S._crFx({}), null);

  const cart = { endereco: SOL };
  const sol = S._crPosicoesSolana(cart, [
    { id: 'MintPonke', token_info: { symbol: 'PONKE', balance: 2000000000000, decimals: 9,
      price_info: { price_per_token: 0.01 } }, content: { metadata: { name: 'PONKE' } } },
    { id: 'MintSpam', token_info: { symbol: 'SPAM', balance: 5, decimals: 0 },
      content: { metadata: { name: 'visite t.me/golpe' } } },
    { id: 'MintZero', token_info: { symbol: 'Z', balance: 0, decimals: 6 } }
  ], { lamports: 2500000000, price_per_sol: 60 }, 5);
  eq('Solana: nativo + 2 tokens (saldo zero sai)', sol.length, 3);
  eq('SOL nativo em unidades', sol[0].qtd, 2.5);
  eq('SOL nativo em R$ (2,5 × 60 × 5)', sol[0].valor_brl, 750);
  eq('token pelas casas decimais', sol[1].qtd, 2000);
  eq('token em R$ (2000 × 0,01 × 5)', sol[1].valor_brl, 100);
  eq('sem preço: valor nulo, posição fica', sol[2].valor_brl, null);
  eq('nome de spam é só texto curto', sol[2].nome, 'visite t.me/golpe');

  const evm = S._crPosicoesEvm({ endereco: EVM }, [
    { network: 'eth-mainnet', tokenAddress: null, tokenBalance: '0x' + (2e18).toString(16),
      tokenMetadata: {}, tokenPrices: [{ currency: 'usd', value: '1500' }] },
    { network: 'base-mainnet', tokenAddress: null, tokenBalance: '0x0',
      tokenPrices: [{ currency: 'usd', value: '1500' }] },
    { network: 'arb-mainnet', tokenAddress: '0xABCDEF', tokenBalance: '0x' + (5e6).toString(16),
      tokenMetadata: { symbol: 'PND', name: 'Pendle', decimals: 6 }, tokenPrices: [{ currency: 'usd', value: '2' }] },
    { network: 'base-mainnet', tokenAddress: '0x1234', tokenBalance: '0x10',
      tokenMetadata: { symbol: 'X', decimals: null }, tokenPrices: [{ currency: 'usd', value: '9' }] },
    { network: 'polygon-mainnet', tokenAddress: null, tokenBalance: '0x10' }
  ], 5);
  eq('EVM: saldo zero e rede fora da lista saem', evm.length, 3);
  eq('ETH nativo na Ethereum', evm[0].chain + ' ' + evm[0].simbolo + ' ' + evm[0].qtd, 'ethereum ETH 2');
  eq('ETH em R$ (2 × 1500 × 5)', evm[0].valor_brl, 15000);
  eq('token ERC-20: contrato em minúsculas', evm[1].token, '0xabcdef');
  eq('token ERC-20 em R$ (5 × 2 × 5)', evm[1].valor_brl, 50);
  eq('token sem decimals fica sem preço (a quantidade pode estar errada)', evm[2].valor_brl, null);

  const btc = S._crPosicaoBtc({ endereco: BTC }, { chain_stats: { funded_txo_sum: 3e6, spent_txo_sum: 1e6 },
    mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 } }, 100000, 5);
  eq('BTC: confirmado menos gasto', btc[0].qtd, 0.02);
  eq('BTC em R$ (0,02 × 100000 × 5)', btc[0].valor_brl, 10000);
  eq('BTC zerado não vira posição', S._crPosicaoBtc({ endereco: BTC }, { chain_stats: {} }, 1, 5).length, 0);

  const todas = sol.concat(evm, btc);
  const hist = S._crLinhasHist(todas, '2026-12-22');
  eq('CR_HIST: só o que vale ≥ R$ 1 (spam e sem preço fora)', hist.length, 5);
  const precos = S._crLinhasPrecos(todas.concat([Object.assign({}, sol[1], { endereco: 'outra' })]), '2026-12-22', 5);
  eq('CR_PRECOS: um por token, mesmo em duas carteiras, + câmbio', precos.length, 6);
  ok('CR_PRECOS: câmbio como chain fx', precos.some(p => p.chain === 'fx' && p.preco_brl === 5));

  const exist = [
    { data: '2026-12-21', endereco: SOL, valor_brl: 1 },
    { data: '2026-12-22', endereco: SOL, valor_brl: 2 },
    { data: '2026-12-22', endereco: EVM, valor_brl: 3 }
  ];
  const mesc = S._crMesclarDia(exist, [{ data: '2026-12-22', endereco: SOL, valor_brl: 9 }], '2026-12-22',
    l => l.endereco === SOL);
  eq('dia: troca só a carteira lida hoje', mesc.map(l => l.data + '/' + l.valor_brl).join(' '),
    '2026-12-22/9 2026-12-22/3 2026-12-21/1');

  eq('parâmetro do clasp: rede deduzida', S._crCarteirasParam(JSON.stringify([{ endereco: EVM }]))[0].rede, 'EVM');
  eq('sem parâmetro: usa a aba', S._crCarteirasParam([[]]), null);
  eq('notação JS preserva casas', S._crTxtNum(2.09e-8), '2.09e-8');

  // Contrato com o app: as colunas que o app lê por posição.
  eqArr('COLS_CR_CARTEIRAS', S.COLS_CR_CARTEIRAS, ['endereco', 'rede', 'caixa', 'rotulo', 'ativa', 'modo']);
  ok('posição tem todas as colunas de CR_POSICOES menos lido_em/atualizado_em',
     S.COLS_CR_POSICOES.filter(c => c !== 'lido_em' && c !== 'atualizado_em').every(c => c in sol[0]));
  const mRow = appSrc.match(/function rowToCrPosicao\(row\)\{([\s\S]*?)\n\}/);
  const idx = mRow ? [...new Set((mRow[1].match(/row\[(\d+)\]/g) || []).map(s => Number(s.match(/\d+/)[0])))] : [];
  ok('rowToCrPosicao lê endereco, chain, token, simbolo, nome, qtd, preco, valor_brl e lido_em pelos índices certos',
     [0, 1, 2, 3, 4, 5, 6, 8, 10].every(i => idx.includes(i)) &&
     S.COLS_CR_POSICOES[8] === 'valor_brl' && S.COLS_CR_POSICOES[10] === 'lido_em', 'lidos: ' + idx.join(','));
  const fPos = appSrc.match(/CR_POSICOES!A2:([A-Z])/);
  ok('faixa CR_POSICOES cobre as ' + S.COLS_CR_POSICOES.length + ' colunas',
     fPos && fPos[1].charCodeAt(0) - 64 === S.COLS_CR_POSICOES.length);
  const fCart = appSrc.match(/CRIPTO_CARTEIRAS!A2:([A-Z])/);
  ok('faixa CRIPTO_CARTEIRAS cobre as ' + S.COLS_CR_CARTEIRAS.length + ' colunas',
     fCart && fCart[1].charCodeAt(0) - 64 === S.COLS_CR_CARTEIRAS.length);
  const minApp = (appSrc.match(/const CR_VALOR_MIN=(\d+(?:\.\d+)?)/) || [])[1];
  eq('o mínimo de valor é o mesmo no app e no script', Number(minApp), S.CR_VALOR_MIN_BRL);

  const sheetsGs = fs.readFileSync(path.join(DIR, 'Sheets.gs'), 'utf8');
  ok('garantirAbas() cria CRIPTO_CARTEIRAS e as três CR_*',
     ['ABA_CR_CARTEIRAS', 'ABA_CR_POSICOES', 'ABA_CR_PRECOS', 'ABA_CR_HIST'].every(a =>
       new RegExp('function garantirAbas\\(\\)[\\s\\S]*?' + a).test(sheetsGs)));
  const syncGs = fs.readFileSync(path.join(DIR, 'Sync.gs'), 'utf8');
  ok('a cripto roda no sync dentro do _crStatus (um erro nela não derruba a fatura)',
     /_crStatus\(sincronizarCripto\)/.test(syncGs));
  const criptoGs = fs.readFileSync(path.join(DIR, 'Cripto.gs'), 'utf8');
  ok('o sync da cripto não escreve em CRIPTO_CARTEIRAS (é do app)',
     !/_gravarObjetos\(ABA_CR_CARTEIRAS|escreverLinhas\([^)]*CARTEIRAS/.test(criptoGs));
  // Nenhum endereço de carteira no código: o repositório é público. Contrato de
  // token EVM também tem 40 hex, mas nenhum está escrito no código hoje.
  const gsTudo = arquivos.map(f => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');
  ok('nenhum endereço 0x de 40 hex no App.jsx nem nos .gs',
     !/0x[0-9a-fA-F]{40}\b/.test(appSrc) && !/0x[0-9a-fA-F]{40}\b/.test(gsTudo));
  ok('nenhum endereço bc1 no App.jsx nem nos .gs', !/\bbc1[02-9ac-hj-np-z]{20,}/.test(appSrc + gsTudo));
}

// PATRIMONIO_MANUAL (E3-H2): escrita pelo app, criada pelo script.
{
  eqArr('COLS_PAT_MANUAL', sandbox.COLS_PAT_MANUAL, ['descricao', 'classe', 'caixa', 'valor', 'atualizado', 'obs']);
  const sheetsGs = fs.readFileSync(path.join(DIR, 'Sheets.gs'), 'utf8');
  ok('garantirAbas() cria PATRIMONIO_MANUAL com a data como texto',
     /aba\(ABA_PAT_MANUAL[\s\S]*?setNumberFormat\('@'\)/.test(sheetsGs));
  const f = appSrc.match(/PATRIMONIO_MANUAL!A2:([A-Z])/);
  ok('faixa PATRIMONIO_MANUAL cobre as ' + sandbox.COLS_PAT_MANUAL.length + ' colunas',
     f && f[1].charCodeAt(0) - 64 === sandbox.COLS_PAT_MANUAL.length);
  const fP = appSrc.match(/CR_PRECOS!A2:([A-Z])/), fH = appSrc.match(/CR_HIST!A2:([A-Z])/);
  ok('faixas CR_PRECOS e CR_HIST cobrem as colunas',
     fP && fP[1].charCodeAt(0) - 64 === sandbox.COLS_CR_PRECOS.length &&
     fH && fH[1].charCodeAt(0) - 64 === sandbox.COLS_CR_HIST.length);
  ok('rowToCrPreco lê preco_brl na coluna 5', sandbox.COLS_CR_PRECOS[5] === 'preco_brl' && /function rowToCrPreco\(row\)\{[\s\S]*?row\[5\]/.test(appSrc));
  ok('rowToCrHist lê valor_brl na coluna 6', sandbox.COLS_CR_HIST[6] === 'valor_brl' && /function rowToCrHist\(row\)\{[\s\S]*?row\[6\]/.test(appSrc));
}

// ── 14. Mercado (E3-H5) ─────────────────────────────────────────────────────
console.log('\n=== 14. Mercado: indicador, percentil, estatística ===');
{
  const S = sandbox;
  const lin = (precos, mvrv) => precos.map((p, i) => ({ time: '2020-01-' + String(i + 1).padStart(2, '0') + 'T00:00:00Z', PriceUSD: String(p), CapMVRVCur: mvrv ? String(mvrv[i]) : undefined }));
  eqArr('percentil: % dos valores ≤ x, nulos fora', [S._mkPercentil([1, 2, null, 3, 4], 2), S._mkPercentil([1, 2, 3, 4], 0), S._mkPercentil([null], 1)], [50, 0, null]);
  eqArr('mediana par e ímpar', [S._mkMediana([3, 1, 2]), S._mkMediana([4, 1, 3, 2]), S._mkMediana([])], [2, 2.5, null]);
  eqArr('topo: preço contra o máximo até o dia', S._mkIndicador('TOPO', lin([10, 20, 10, 40]), [10, 20, 10, 40]), [1, 1, 0.5, 1]);
  const p200 = Array.from({ length: 201 }, (_, i) => i < 200 ? 10 : 20);
  const mm = S._mkIndicador('MM200D', lin(p200), p200);
  ok('MM 200 d: nulo antes de 200 dias, depois preço/média', mm[198] === null && mm[199] === 1 && Math.abs(mm[200] - 20 / (10.05)) < 1e-9);
  eqArr('MVRV: o valor da série, vazio vira nulo', S._mkIndicador('MVRV', [{ CapMVRVCur: '0.9' }, { CapMVRVCur: '' }, {}], [1, 1, 1]), [0.9, null, null]);

  // Série sintética: o preço dobra a cada 2 dias, e o MVRV de hoje é o mais baixo.
  const precos = [1, 1, 2, 2, 4, 4, 8, 8, 16, 16];
  const mvrv = [3, 2.5, 2, 1.8, 1.5, 1.2, 1.1, 1.0, 0.9, 0.5];
  const l = S._mkLeitura({ ativo: 'BTC', ind1: 'MVRV', ind2: 'TOPO' }, lin(precos, mvrv), 2);
  eq('leitura: data e preço de hoje', l.data + ' ' + l.preco_usd, '2020-01-10 16');
  eq('leitura: MVRV mais baixo da série = p10', l.p1, 10);
  eq('leitura: condição pelo lado de baixo', l.condicao, 'MVRV ≤ hoje');
  eq('leitura: nenhum dia passado com MVRV ≤ 0,5 tem 2 dias à frente', l.n, 0);
  eq('leitura: base = todos os dias com retorno em 2 dias', [Math.round(l.base_mediana * 100), l.base_positivos].join(), '100,100');
  const l2 = S._mkLeitura({ ativo: 'X', ind1: 'MVRV' }, lin(precos, [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 3]), 2);
  ok('acima da mediana, a condição vira ≥ hoje', l2.p1 === 100 && l2.condicao === 'MVRV ≥ hoje');
  ok('preço inválido sai da série', S._mkLeitura({ ativo: 'X', ind1: 'TOPO' }, lin([1, 'x', 2]), 1).preco_usd === 2);
  eq('sem o indicador de hoje: null', S._mkLeitura({ ativo: 'X', ind1: 'MVRV' }, lin([1, 2], [1, '']), 1), null);
  eqArr('texto em notação JS', [S._mkTxt(0.905148292390103318), S._mkTxt(2.09e-8), S._mkTxt(null), S._mkTxt(NaN), S._mkTxt('a')], ['0.905148', '2.09e-8', '', '', 'a']);
  const agora = new Date('2026-12-22T12:00:00Z');
  eqArr('mercado relido 1× por dia', [S._mkPrecisaAtualizar('', agora), S._mkPrecisaAtualizar('2026-12-22T06:00:00Z', agora),
    S._mkPrecisaAtualizar('2026-12-21T10:00:00Z', agora)], [true, false, true]);

  eqArr('COLS_MERCADO', S.COLS_MERCADO, ['ativo', 'data', 'preco_usd', 'ind1', 'valor1', 'p1', 'ind2', 'valor2', 'p2',
    'condicao', 'desde', 'n', 'mediana', 'pior', 'positivos', 'base_mediana', 'base_positivos', 'atualizado_em']);
  const fM = appSrc.match(/MERCADO!A2:([A-Z])/);
  ok('faixa MERCADO do app cobre as ' + S.COLS_MERCADO.length + ' colunas', fM && fM[1].charCodeAt(0) - 64 === S.COLS_MERCADO.length, fM && fM[1]);
  const gar = fs.readFileSync(path.join(DIR, 'Sheets.gs'), 'utf8');
  ok('garantirAbas() cria MERCADO', /aba\(ABA_MERCADO,\s*COLS_MERCADO\)/.test(gar));
  const sync = fs.readFileSync(path.join(DIR, 'Sync.gs'), 'utf8');
  ok('o sync chama o mercado isolado (_mkStatus) e grava no status', /_mkStatus\(atualizarMercado\)/.test(sync) && /Object\.assign\(invest, cripto, mercado,/.test(sync));
  ok('o mercado só escreve na aba MERCADO', !/_gravarObjetos\((?!ABA_MERCADO)/.test(fs.readFileSync(path.join(DIR, 'Mercado.gs'), 'utf8')));
}

console.log('\n=== 15. Histórico de custo da cripto (CR_MOV, E3-H6) ===');
{
  const S = sandbox;
  eqArr('CR_MOV: contrato de colunas', S.COLS_CR_MOV,
    ['mov_id', 'data', 'ativo', 'tipo', 'qtd', 'valor_brl', 'valor_usd', 'fonte', 'origem', 'ref', 'obs', 'atualizado_em']);
  const L = (id, data, ativo, tipo, qtd, brl, origem) => [id, data, ativo, tipo, qtd, brl, '', 'BINANCE', origem == null ? 'HISTORICO' : origem, '', ''];
  ok('linha válida', S._hcLinha(L('a', '2024-01-01T00:00:00Z', 'SOL', 'COMPRA', '2.09e-8', '10')).obj.qtd === '2.09e-8');
  ok('APORTE não precisa de qtd', !!S._hcLinha(L('a', '2024-01-01T00:00:00Z', 'BRL', 'APORTE', '', '100')).obj);
  ok('recusa tipo desconhecido', /tipo/.test(S._hcLinha(L('a', '2024-01-01T00:00:00Z', 'SOL', 'SWAP', '1', '')).erro));
  ok('recusa data que não é ISO', /ISO/.test(S._hcLinha(L('a', '01/01/2024', 'SOL', 'COMPRA', '1', '')).erro));
  ok('recusa qtd zero em COMPRA', /qtd/.test(S._hcLinha(L('a', '2024-01-01T00:00:00Z', 'SOL', 'COMPRA', '0', '1')).erro));
  ok('recusa número inválido', /número/.test(S._hcLinha(L('a', '2024-01-01T00:00:00Z', 'SOL', 'COMPRA', '1', '1,5')).erro));
  ok('recusa linha curta', /colunas/.test(S._hcLinha(['a', 'b']).erro));
  const o = (id, data, origem) => ({ mov_id: id, data, origem });
  const atuais = [o('h1', '2024-01-01', 'HISTORICO'), o('s1', '2027-01-02', 'SYNC'), o('h2', '2024-02-01', 'HISTORICO')];
  eqArr('parte 0: troca o histórico, mantém as outras origens, ordem por data',
    S._hcMesclar(atuais, [o('h3', '2024-03-01', 'HISTORICO')], 0).map(x => x.mov_id), ['h3', 's1']);
  eqArr('parte > 0: acrescenta; o mesmo mov_id substitui',
    S._hcMesclar(atuais, [o('h2', '2024-02-05', 'HISTORICO'), o('h4', '2023-12-01', 'HISTORICO')], 1).map(x => x.mov_id + x.data.slice(-2)), ['h401', 'h101', 'h205', 's102']);
  const hc = fs.readFileSync(path.join(DIR, 'CriptoHistorico.gs'), 'utf8');
  ok('o import só escreve no CR_MOV, com lock', !/_gravarObjetos\((?!ABA_CR_MOV)/.test(hc) && /LockService/.test(hc));
  ok('garantirAbas cria o CR_MOV', /aba\(ABA_CR_MOV,\s*COLS_CR_MOV\)/.test(fs.readFileSync(path.join(DIR, 'Sheets.gs'), 'utf8')));
  ok('o snapshot do modo local leva o CR_MOV', /'CR_MOV'[,\]]/.test(fs.readFileSync(path.join(DIR, 'Diagnostico.gs'), 'utf8')));
}

console.log('\n=== 16. Ledger offline (scripts/cripto-historico.cjs) ===');
{
  const H = require(path.join(__dirname, 'cripto-historico.cjs'));
  eqArr('CSV com aspas, vírgula e aspas dobradas', H.lerCsv('a,"b,c","d""e"\r\n1,2,3\n'), [['a', 'b,c', 'd"e'], ['1', '2', '3']]);
  eq('Binance (UTC−3) → ISO em UTC', H.binanceParaIso('2024-03-28 13:36:04'), '2024-03-28T16:36:04Z');
  eqArr('símbolo do Delta', ['SOL* (Solana)', 'PONKE (PONKE)', 'VIRTUAL* (Virtuals Protocol)'].map(H.simboloDelta), ['SOL', 'PONKE', 'VIRTUAL']);
  eq('o ledger e o CR_MOV têm as mesmas colunas', H.COLS_LEDGER.join(), sandbox.COLS_CR_MOV.slice(0, 11).join());
  eq('os tipos do ledger são os do CR_MOV', H.TIPOS.join(), sandbox.TIPOS_CR_MOV.join());

  const p = (t, moeda, qtd) => ({ data: t, moeda, qtd });
  const { trocas, soltas } = H.parearConverts([
    p('2024-01-01T10:00:01Z', 'BRL', -100), p('2024-01-01T10:00:00Z', 'SOL', 1),   // pernas fora de ordem
    p('2024-01-01T10:00:30Z', 'ETH', 0.1), p('2024-01-01T10:00:31Z', 'BRL', -200),  // a um segundo
    p('2024-01-01T11:00:00Z', 'BTC', 0.001),                                         // sozinha
  ]);
  eq('converts: pareia pelo tempo, em qualquer ordem', trocas.map(t => t.sai.moeda + '→' + t.entra.moeda).join(), 'BRL→SOL,BRL→ETH');
  eq('converts: perna sem par vira aviso', soltas.length, 1);

  const tx = [['User ID', 'Time', 'Account', 'Operation', 'Coin', 'Change', 'Remark'],
    ['1', '2024-01-01 10:00:00', 'Spot', 'Deposit', 'BRL', '1000', ''],
    ['1', '2024-01-01 10:01:00', 'Spot', 'Binance Convert', 'BRL', '-500', ''],
    ['1', '2024-01-01 10:01:01', 'Spot', 'Binance Convert', 'SOL', '1', ''],
    ['1', '2024-01-02 10:00:00', 'Spot', 'Binance Convert', 'USDT', '-100', ''],
    ['1', '2024-01-02 10:00:00', 'Spot', 'Binance Convert', 'BTC', '0.002', ''],
    ['1', '2024-01-03 10:00:00', 'Spot', 'Binance Convert', 'SOL', '-0.5', ''],
    ['1', '2024-01-03 10:00:00', 'Spot', 'Binance Convert', 'BRL', '300', ''],
    ['1', '2024-01-04 10:00:00', 'Spot', 'Fiat Withdraw', 'BRL', '-300', ''],
    ['1', '2024-01-04 11:00:00', 'Spot', 'Withdraw', 'SOL', '-0.5', ''],
  ];
  const saq = [['Time', 'Coin', 'Network', 'Amount', 'Fee', 'Address', 'TXID', 'Status'], ['2024-01-04 11:00:00', 'SOL', 'SOL', '0.49', '0.01', '', '', 'Completed']];
  const b = H.movsBinance(tx, saq, []);
  const T = b.movs.map(m => m.tipo + ' ' + m.ativo + ' ' + (m.qtd === '' ? '' : m.qtd) + ' ' + m.valor_brl + ' ' + m.valor_usd).sort();
  eqArr('Binance: aporte, resgate, compra em R$, venda em R$, troca por stablecoin, taxa do saque', T, [
    'APORTE BRL  1000 ', 'COMPRA BTC 0.002  100', 'COMPRA SOL 1 500 ', 'RESGATE BRL  300 ', 'TAXA SOL 0.01  ', 'VENDA SOL 0.5 300 ', 'VENDA USDT 100  100']);
  ok('Binance: saque de cripto para carteira própria é neutro (só a taxa)', !b.movs.some(m => m.tipo === 'SAIDA'));

  const delta = [['Date', 'Way', 'Base amount', 'Base currency (name)', 'Base type', 'Quote amount', 'Quote currency'],
    ['2024-01-01T13:01:00.000Z', 'BUY', '1.002', 'SOL* (Solana)', 'CRYPTO', '90', 'USD'],     // repete a Binance (0,2%)
    ['2024-01-05T13:00:00.000Z', 'BUY', '1000', 'PONKE (PONKE)', 'CRYPTO', '50', 'USD'],      // troca na carteira
    ['2024-01-06T13:00:00.000Z', 'BUY', '1.5', 'SOL* (Solana)', 'CRYPTO', '150', 'USD'],      // outra, não é a da Binance
  ];
  const d = H.movsDelta(delta, b.movs);
  eq('Delta: a linha que repete a Binance sai', d.duplicadas.length + ' ' + d.movs.map(m => m.ativo).join(), '1 PONKE,SOL');
  const tabela = { '2024-01-04': 5, '2024-01-05': 5.1 };
  eq('PTAX: fim de semana usa o último dia útil', H.ptaxDoDia(tabela, '2024-01-06T13:00:00Z'), 5.1);
  eq('PTAX: antes da tabela não há', H.ptaxDoDia(tabela, '2024-01-01'), null);
  const v = H.valorar(d.movs, tabela);
  eq('valorar: US$ × PTAX do dia, e diz qual', v[0].valor_brl + ' | ' + v[0].obs, '255 | US$ × PTAX 5.1000');
  eq('valorar: não mexe no que já tem R$', H.valorar([{ tipo: 'COMPRA', valor_brl: 10, valor_usd: 1, data: '2024-01-05', obs: '' }], tabela)[0].valor_brl, 10);
  eq('id estável', H.idMov('BINANCE', b.movs[0]), H.idMov('BINANCE', { ...b.movs[0] }));
  const aj = H.movsAjustes([['data', 'ativo', 'tipo', 'qtd', 'valor_brl', 'valor_usd', 'obs'], ['2026-12-05', 'btc', 'COMPRA', '0.006', '', '271', 'inferido'], ['2026-12-05', 'x', 'SWAP', '1', '', '', '']]);
  eq('ajuste à mão: data só com o dia vira meio-dia UTC; tipo estranho vira aviso', aj.movs[0].data + ' ' + aj.movs[0].ativo + ' ' + aj.avisos.length, '2026-12-05T12:00:00Z BTC 1');
  const r = H.resumir([...b.movs, ...v].map(m => ({ ...m, valor_brl: m.valor_brl === '' && m.valor_usd !== '' ? m.valor_usd * 5 : m.valor_brl })));
  eq('resumo: o PIX líquido', r.aportado - r.resgatado, 700);
  const src = fs.readFileSync(path.join(__dirname, 'cripto-historico.cjs'), 'utf8');
  ok('o script não tem endereço nem TXID', !/0x[0-9a-fA-F]{40}|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b|bc1[0-9a-z]{20,}/.test(src));
  ok('o ledger sai em docs/privado (ignorada pelo git)', /'docs', 'privado', 'cripto-ledger\.csv'/.test(src));
}

console.log('\n=== 17. Movimentos das carteiras (E3-H7) ===');
{
  const S = sandbox;
  const EU = 'EuSoLWa11etXXXXXXXXXXXXXXXXXXXXXXXXXXXX', OUTRA = 'MinhaOutraXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', FORA = 'AlguemDeForaXXXXXXXXXXXXXXXXXXXXXXXXXX';
  const PONKE = 'PonkeMintXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', USDC = 'UsdcMintXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', SPAM = 'SpamMintXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX';
  eq('hash estável e curto', S._mvHash('a|b').length + ' ' + (S._mvHash('a|b') === S._mvHash('a|b')) + ' ' + (S._mvHash('a|b') !== S._mvHash('a|c')), '12 true true');
  const tb = (mint, raw, dec) => ({ userAccount: EU, mint, rawTokenAmount: { tokenAmount: String(raw), decimals: dec } });
  const swap = S._mvDeltasSolana({ signature: 'sig1', timestamp: 1798000000, accountData: [
    { account: EU, nativeBalanceChange: -2005000, tokenBalanceChanges: [tb(USDC, -50000000, 6)] },
    { account: 'x', nativeBalanceChange: 0, tokenBalanceChanges: [tb(PONKE, 1000000000, 6), tb(S.MV_WSOL, 0, 9)] }],
    tokenTransfers: [{ fromUserAccount: EU, toUserAccount: 'Pool' }, { fromUserAccount: 'Pool', toUserAccount: EU }] }, EU);
  eq('Solana: líquido por token (taxa no nativo; wSOL soma no SOL)', JSON.stringify(swap.deltas), JSON.stringify({ nativo: -0.002005, [USDC]: -50, [PONKE]: 1000 }));
  eq('Solana: transação com erro não conta', S._mvDeltasSolana({ transactionError: 'x' }, EU), null);

  const sim = { [USDC]: 'USDC', [PONKE]: 'PONKE', [SPAM]: 'FREE' };
  const ctx = {
    endereco: EU, fx: 5, minBrl: 1, fonte: 'SOLANA',
    proprios: a => a === EU || a === OUTRA,
    simbolo: (c, t) => t === 'nativo' ? 'SOL' : sim[t] || '',
    preco: (c, t, d) => ({ nativo: 1000, [PONKE]: 0.3 })[t] ?? null,
  };
  const L = ls => ls.map(l => l.tipo + ' ' + l.ativo + ' ' + l.qtd + ' ' + l.valor_brl).join(' | ');
  eq('troca: VENDA do que saiu e COMPRA do que entrou pela stablecoin; o SOL que sai junto é TAXA',
    L(S._mvClassificar(swap, ctx)), 'VENDA USDC 50 250 | COMPRA PONKE 1000 250 | TAXA SOL 0.002005 ');
  ok('troca: origem CHAIN, ref = hash, obs diz a troca', (r => r.origem === 'CHAIN' && r.ref === 'sig1' && /troca de USDC/.test(r.obs))(S._mvClassificar(swap, ctx)[1]));
  const ev = (deltas, cps) => ({ chain: 'solana', hash: 'h', data: '2027-01-10T10:00:00.000Z', deltas, simbolos: {}, contrapartes: cps });
  eq('troca sem stablecoin: vale o que entrou, pelo preço do dia', L(S._mvClassificar(ev({ nativo: -0.5, [PONKE]: 2000 }, ['Pool']), ctx)), 'VENDA SOL 0.5 600 | COMPRA PONKE 2000 600');
  eq('entre carteiras próprias: neutro', S._mvClassificar(ev({ nativo: -1 }, [OUTRA]), ctx).length, 0);
  eq('saída para fora: SAIDA pelo mercado', L(S._mvClassificar(ev({ nativo: -1 }, [FORA]), ctx)), 'SAIDA SOL 1 1000');
  eq('entrada de fora: ENTRADA pelo mercado (o custo)', L(S._mvClassificar(ev({ nativo: 2 }, [FORA]), ctx)), 'ENTRADA SOL 2 2000');
  eq('spam sem preço que só entra: nada', S._mvClassificar(ev({ [SPAM]: 1e6 }, [FORA]), ctx).length, 0);
  eq('poeira (1 lamport): nada', S._mvClassificar(ev({ nativo: 1e-9 }, [FORA]), ctx).length, 0);
  eq('stablecoin falsa (letra cirílica) não vale como dólar', S._mvClassificar({ ...ev({ x: 700 }, [FORA]), simbolos: { x: 'UЅDС' } }, ctx).length, 0);
  const ids = S._mvClassificar(swap, ctx).map(l => l.mov_id);
  ok('mov_id: estável e diferente por perna', ids[0] !== ids[1] && ids[0] === S._mvClassificar(swap, ctx)[0].mov_id && /^chain:/.test(ids[0]));

  const evm = S._mvDeltasEvm([
    { hash: '0xa', from: '0xEU', to: '0xrouter', value: 0.05, category: 'external', asset: 'ETH', blockNum: '0x10', metadata: { blockTimestamp: '2027-01-02T00:00:00Z' } },
    { hash: '0xa', from: '0xrouter', to: '0xeu', value: 150, category: 'erc20', asset: 'USDT', rawContract: { address: '0xDAC' }, blockNum: '0x10', metadata: { blockTimestamp: '2027-01-02T00:00:00Z' } },
    { hash: '0xb', from: '0xspam', to: '0xeu', value: 700, category: 'erc20', asset: 'UЅDС', rawContract: { address: '0xbad' }, blockNum: '0x11', metadata: { blockTimestamp: '2027-01-03T00:00:00Z' } },
  ], '0xEu', 'ethereum');
  eq('EVM: agrupa por hash, contrato em minúsculas, símbolo da Alchemy', evm.map(e => e.hash + JSON.stringify(e.deltas) + JSON.stringify(e.simbolos)).join(' '),
    '0xa{"nativo":-0.05,"0xdac":150}{"nativo":"ETH","0xdac":"USDT"} 0xb{"0xbad":700}{"0xbad":"UЅDС"}');
  eq('EVM: troca ETH → USDT', L(S._mvClassificar(evm[0], { ...ctx, preco: () => null })), 'VENDA ETH 0.05 750 | COMPRA USDT 150 750');

  const btc = S._mvDeltasBtc({ txid: 't', status: { confirmed: true, block_time: 1798000000 },
    vin: [{ prevout: { scriptpubkey_address: 'bc1eu', value: 100000 } }],
    vout: [{ scriptpubkey_address: 'bc1fora', value: 60000 }, { scriptpubkey_address: 'bc1eu', value: 39000 }] }, 'bc1eu');
  eq('BTC: líquido com a taxa, contraparte é o destino', JSON.stringify([btc.deltas.nativo, btc.contrapartes]), JSON.stringify([-0.00061, ['bc1fora']]));
  eq('BTC: não confirmada fica para depois', S._mvDeltasBtc({ status: { confirmed: false } }, 'x'), null);

  const m = S._mvMesclar([{ mov_id: 'a', data: '2024' }, { mov_id: 'b', data: '2027-01' }], [{ mov_id: 'b', data: 'X' }, { mov_id: 'c', data: '2026' }]);
  eq('mesclar: o mov_id que já existe fica; ordem por data', m.todos.map(o => o.mov_id + o.data).join() + ' ' + m.novos, 'a2024,c2026,b2027-01 1');
  const cr = fs.readFileSync(path.join(DIR, 'Cripto.gs'), 'utf8');
  ok('o sync da cripto chama os movimentos num try próprio, depois das posições', /try \{\s*mov = sincronizarMovimentos\(/.test(cr) && cr.indexOf('sincronizarMovimentos(') > cr.indexOf('_gravarObjetos(ABA_CR_PRECOS'));
  const mv = fs.readFileSync(path.join(DIR, 'Movimentos.gs'), 'utf8');
  ok('os movimentos só escrevem no CR_MOV e o cursor anda depois de gravar', !/_gravarObjetos\((?!ABA_CR_MOV)/.test(mv) && mv.indexOf('salvar.forEach') > mv.indexOf('_gravarObjetos(ABA_CR_MOV'));
  ok('o início dos movimentos é o dia seguinte ao ledger do histórico', S.CR_MOV_INICIO === '2026-12-06T00:00:00Z');
}

// ── 18. Telegram (E3-H8) ────────────────────────────────────────────────────
// IDs, nomes e valores FICTÍCIOS: o repositório é público.
console.log('\n=== 18. Telegram ===');
{
  const S = sandbox;
  eq('R$ no formato BR', S._tgBRL(1234.5) + ' ' + S._tgBRL(-9.9), 'R$ 1.234,50 −R$ 9,90');
  eq('dia com a semana', S._tgDia('2026-12-20'), 'dom 20/12');
  eq('mês da fatura', S._tgMes('2027-01'), 'jan/27');
  eq('HTML escapado (descrição é texto do banco)', S._tgEsc('A<b>&'), 'A&lt;b&gt;&amp;');
  eq('padrão dos avisos sem linha na METAS', JSON.stringify(S._tgConfig([], '2027-01')), JSON.stringify({ COMPRAS: 1, FALHA: 1, ZONA: 1, QUEDA: 10 }));
  eq('AVISO da METAS: vigência e zero desliga', JSON.stringify(S._tgConfig([
    { tipo: 'AVISO', chave: 'COMPRAS', valor: '2', mes_inicio: '', mes_fim: '' },
    { tipo: 'AVISO', chave: 'COMPRAS', valor: '0', mes_inicio: '2027-03', mes_fim: '' },
    { tipo: 'AVISO', chave: 'QUEDA', valor: '7,5', mes_inicio: '', mes_fim: '' }], '2027-01')), JSON.stringify({ COMPRAS: 2, FALHA: 1, ZONA: 1, QUEDA: 7.5 }));
  const appSrc8 = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8');
  const mPad = appSrc8.match(/const AVISO_PADRAO=(\{[^}]*\})/);
  ok('o padrão do app (AVISO_PADRAO) é o mesmo do Apps Script (TG_PADRAO)',
     mPad && JSON.stringify(eval('(' + mPad[1] + ')')) === JSON.stringify(S.TG_PADRAO), mPad && mPad[1]);

  const dict = S._tgDictDono([['IFOOD', 'Dividido', '', '', ''], ['POSTO', '', '', '', 'Carro'], ['PADARIA', '', '', '', '']]);
  eq('dicionário: entrada só de categoria não decide dono; legado sem nada é Caulin', JSON.stringify(dict.map(d => d.key + '=' + d.dono)), JSON.stringify(['IFOOD=Dividido', 'PADARIA=Caulin']));

  const T = (id, o) => Object.assign({ pluggy_tx_id: id, account_id: 'acc', tipo: 'COMPRA', data: '2026-12-20', descricao: 'LOJA ' + id,
    valor: 50, parcela_num: '', parcela_total: '', mes_ref: '2027-01', fingerprint: 'fp-' + id }, o || {});
  const txs = [T('a'), T('b', { descricao: 'IFOOD *X' }), T('c', { parcela_num: 3, parcela_total: 10, descricao: 'SAMSUNG 03/10' }),
    T('d', { tipo: 'PAGAMENTO', valor: -900 }), T('e', { tipo: 'ESTORNO', valor: -20 }), T('f', { data: '2026-12-01' }),
    T('g', { data: '2027-01-15' }), T('h'), T('i', { parcela_num: 1, parcela_total: 3, valor_total: 150 }), T('j', { fingerprint: 'fp-velho' })];
  const ctx = { transacoes: txs, avisos: [{ tx_id: 'velho', fingerprint: 'fp-velho', estado: 'ENVIADA', data: '2026-12-19', account_id: 'acc', valor: '999' }],
    ajustes: { h: { dono: 'Caulin', tg_em: '' } }, ajustesFp: {}, dict, modo: 1, inicio: '2026-12-17', hoje: '2026-12-22' };
  const p = S._tgPlanejarCompras(ctx);
  eq('avisa só a compra nova: sem parcela antiga, pagamento, estorno, data fora, já decidida no app ou repetida pelo fingerprint',
    p.novas.map(t => t.pluggy_tx_id).join(), 'a,i');
  eq('COMPRAS 2: também a que o dicionário conhece', S._tgPlanejarCompras(Object.assign({}, ctx, { modo: 2 })).novas.map(t => t.pluggy_tx_id).join(), 'a,b,i');
  eq('linha do aviso: descrição sem o sufixo e a parcela', (a => a.descricao + ' · ' + a.parcela)(S._tgAvisoDe(T('k', { descricao: 'LOJA 01/03', parcela_num: 1, parcela_total: 3, valor_total: 150 }))), 'LOJA · 1/3 de R$ 150,00');

  const troca = S._tgPlanejarCompras({ transacoes: [T('novo', { valor: 77, data: '2026-12-21', descricao: 'OUTRA DESCRICAO', fingerprint: 'fp-n' })],
    avisos: [{ tx_id: 'antigo', fingerprint: 'fp-a', account_id: 'acc', valor: '77', data: '2026-12-19', estado: 'DECIDIDA' }],
    ajustes: {}, ajustesFp: {}, dict: [], modo: 1, inicio: '2026-12-01', hoje: '2026-12-22' });
  eq('o Pluggy recriou a transação: o aviso segue para o id novo, sem mensagem nova', troca.trocas.length + ' ' + troca.novas.length, '1 0');

  const limpa = S._tgPlanejarCompras({ transacoes: [], avisos: [
    { tx_id: 'x1', estado: 'ENVIADA', descricao: 'LOJA' }, { tx_id: 'x2', estado: 'ENVIADA', descricao: 'IFOOD' },
    { tx_id: 'x3', estado: 'DECIDIDA', descricao: 'LOJA' }, { tx_id: 'x4', estado: 'ENVIADA', descricao: 'LOJA' }],
    ajustes: { x1: { dono: 'Luanna', tg_em: '' }, x3: { dono: 'Caulin', tg_em: '' } }, ajustesFp: {}, dict, modo: 1, inicio: '2026-12-01', hoje: '2026-12-22' });
  eq('decidida no app (ou o dicionário aprendeu): a mensagem perde os botões', limpa.limpar.map(a => a.tx_id).join(), 'x1,x2');

  const UUID = '0b2c7d1e-1111-4222-8333-944455556666';
  const av = { tx_id: UUID, account_id: 'acc', data: '2026-12-20', descricao: 'LOJA', valor: '50', estado: 'ENVIADA', dono: 'Dividido', ignorada: 'FALSE', message_id: '55' };
  const tec = S._tgTeclado(av, S._tgDonos(['Rafael', 'Um Nome Muito Comprido Demais Pra Caber']));
  const cbs = [].concat.apply([], tec.inline_keyboard).filter(b => b.callback_data);
  ok('callback_data cabe nos 64 bytes do Telegram', cbs.every(b => S._tgBytes(b.callback_data) <= 64));
  eq('botões: casal, Dividido, terceiros; o escolhido com ✓; nome comprido fica fora', cbs.map(b => b.text).join(), 'Caulin,✓ Dividido,Luanna,Rafael,Ignorar');
  eq('callback lido de volta', JSON.stringify(S._tgLerCallback('d|' + UUID + '|Rafael')), JSON.stringify({ acao: 'dono', txId: UUID, dono: 'Rafael' }));
  ok('mensagem diz o que é, quanto, quando e a fatura', /LOJA[\s\S]*R\$ 50,00 · dom 20\/12[\s\S]*fatura de jan\/27/.test(S._tgTextoCompra(Object.assign({}, av, { mes_ref: '2027-01' }), 'Black')));

  const pc = (u, ajs) => {
    const avisos = [Object.assign({}, av, { dono: '' })];
    const r = S._tgProcessar(u, { chatId: '42', avisos, ajustes: ajs || {}, ajustesFp: {}, donos: S._tgDonos([]), cartoes: {}, agora: '2026-12-21T12:00:00.000Z' });
    return { r, a: avisos[0] };
  };
  const cq = (data, chat) => ({ update_id: 1, callback_query: { id: 'q', data, message: { message_id: 55, chat: { id: chat || 42 } } } });
  let x = pc(cq('d|' + UUID + '|Luanna'));
  eq('toque no botão: decide, responde primeiro e edita a mensagem', [x.a.dono, x.a.estado, x.a.decidido_em, x.r.chamadas.map(c => c.metodo).join()].join('|'),
    'Luanna|DECIDIDA|2026-12-21T12:00:00.000Z|answerCallbackQuery,editMessageText');
  x = pc(cq('d|' + UUID + '|Luanna'), { [UUID]: { dono: 'Caulin', tg_em: '' } });
  ok('já decidida no app: não muda e diz onde mudar', x.a.dono === '' && x.a.estado === 'NO_APP' && /no app como Caulin/.test(x.r.chamadas[0].payload.text));
  x = pc(cq('d|' + UUID + '|Luanna'), { [UUID]: { dono: 'Caulin', tg_em: '2026-12-21T10:00:00.000Z' } });
  eq('decidida antes pelo próprio Telegram: o novo toque vale', x.a.dono, 'Luanna');
  x = pc(cq('d|' + UUID + '|Luanna', 999));
  eq('outro chat: ignorado', x.r.chamadas.length + (x.r.mudou ? 1 : 0), 0);
  x = pc(cq('i|' + UUID));
  eq('Ignorar', x.a.ignorada, 'TRUE');
  x = pc({ update_id: 2, message: { message_id: 70, chat: { id: 42 }, text: 'presente da Julia', reply_to_message: { message_id: 55 } } });
  eq('responder a mensagem anota a obs e reage', [x.a.obs, x.a.estado, x.r.chamadas.map(c => c.metodo).join()].join('|'), 'presente da Julia|DECIDIDA|editMessageText,setMessageReaction');
  x = pc({ update_id: 3, message: { message_id: 71, chat: { id: 42 }, text: '/pendentes' } });
  ok('/pendentes lista as sem dono', /LOJA/.test(x.r.chamadas[0].payload.text));
  x = pc({ update_id: 4, message: { message_id: 72, chat: { id: 42 }, text: 'oi' } });
  ok('texto solto: explica como usar, sem mexer em nada', !x.r.mudou && /Toque em quem paga/.test(x.r.chamadas[0].payload.text));

  let f = S._tgPlanoFalhas({ ultimo_erro: '', cripto_erro: '2 de 4 carteiras falharam' }, {});
  eq('falha nova: avisa uma vez', f.mensagens.length, 1);
  const f2 = S._tgPlanoFalhas({ cripto_erro: '3 de 4 carteiras falharam' }, f.estado);
  eq('o mesmo erro com outro número: não repete', f2.mensagens.length, 0);
  const f3 = S._tgPlanoFalhas({ cripto_erro: '', invest_erro: '' }, f.estado);
  ok('passou: avisa que voltou', f3.mensagens.length === 1 && /voltou/.test(f3.mensagens[0]) && !f3.estado.cripto_erro);
  eq('chave ausente do status não conta como voltou', S._tgPlanoFalhas({ ultimo_erro: '' }, f.estado).mensagens.length, 0);

  let z = S._tgPlanoZonas([{ ativo: 'BTC', p1: '30', mediana: '1.41' }], {});
  eq('zona: a primeira leitura só guarda', z.mensagens.length + ' ' + z.estado.BTC, '0 barata');
  eq('zona: p36 com folga de 2 não avisa', S._tgPlanoZonas([{ ativo: 'BTC', p1: '36' }], z.estado).mensagens.length, 0);
  const z2 = S._tgPlanoZonas([{ ativo: 'BTC', p1: '40', mediana: '0.5' }], z.estado);
  ok('zona: p40 avisa barata → neutra, com a mediana', z2.mensagens.length === 1 && /barata → <b>neutra<\/b> \(p40\)/.test(z2.mensagens[0]) && /\+50,0%/.test(z2.mensagens[0]));

  const q = S._tgQuedas(
    [{ chain: 'solana', token: 'nativo', simbolo: 'SOL', valor_brl: '880' }, { chain: 'solana', token: 'jup', simbolo: 'JUP', valor_brl: '5' },
     { chain: 'btc', token: 'nativo', simbolo: 'BTC', valor_brl: '1000' }],
    [{ data: '2026-12-22', chain: 'solana', token: 'nativo', preco_brl: '880' }, { data: '2026-12-21', chain: 'solana', token: 'nativo', preco_brl: '1000' },
     { data: '2026-12-20', chain: 'solana', token: 'nativo', preco_brl: '2000' },
     { data: '2026-12-22', chain: 'solana', token: 'jup', preco_brl: '1' }, { data: '2026-12-21', chain: 'solana', token: 'jup', preco_brl: '2' },
     { data: '2026-12-22', chain: 'btc', token: 'nativo', preco_brl: '99' }, { data: '2026-12-21', chain: 'btc', token: 'nativo', preco_brl: '100' },
     { data: '2026-12-22', chain: 'fx', token: 'USDBRL', preco_brl: '6' }], '2026-12-22', 10);
  eq('queda do dia: contra o último dia antes de hoje; o que pesa menos de 1% fica fora', q.itens.map(a => a.simbolo + ' ' + a.var.toFixed(3) + ' ' + a.delta.toFixed(0)).join(), 'SOL -0.120 -120');

  const wh = fs.readFileSync(path.join(DIR, 'Webhook.gs'), 'utf8');
  ok('o doPost manda o Telegram (?tg=) para o telegramWebhook antes do Pluggy', /e\.parameter\.tg !== undefined\) return telegramWebhook\(e\)/.test(wh));
  const props8 = {};
  sandbox.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props8[k] || null, setProperty: (k, v) => { props8[k] = v; } }) };
  const rTg = S.doPost({ parameter: { tg: 'errado' }, postData: { contents: '{"update_id":9}' } });
  ok('token errado: responde e não processa', rTg && rTg.texto === 'ok' && !props8.TG_ULT_UPDATE);
  const tgSrc = fs.readFileSync(path.join(DIR, 'Telegram.gs'), 'utf8');
  ok('nenhum token de bot no código', !/\d{8,10}:[A-Za-z0-9_-]{30,}/.test(tgSrc));
  ok('só o Telegram.gs escreve no TG_AVISOS', arquivos.filter(a => /_gravarObjetos\(ABA_TG_AVISOS/.test(fs.readFileSync(path.join(DIR, a), 'utf8'))).join() === 'Telegram.gs');
  ok('o Telegram.gs não escreve no OF_AJUSTES (é do app)', !/_gravarObjetos\(ABA_AJUSTES|escreverLinhas\(/.test(tgSrc));
  const sy = fs.readFileSync(path.join(DIR, 'Sync.gs'), 'utf8');
  ok('compras avisadas depois de gravar a fatura, em try próprio', /try \{ tg = avisarComprasNovas\(transacoes\)/.test(sy) && sy.indexOf('avisarComprasNovas(') > sy.indexOf('gravarTransacoes(transacoes'));
  ok('OF_AJUSTES ganhou tg_em no fim (as colunas antigas não mudam)', S.COLS_AJUSTES[9] === 'tg_em' && S.COLS_AJUSTES[8] === 'fingerprint');
}

console.log('\n' + '='.repeat(52));
console.log('RESULTADO: ' + passes + ' passaram, ' + falhas + ' falharam');
console.log('='.repeat(52));
process.exit(falhas ? 1 : 0);
