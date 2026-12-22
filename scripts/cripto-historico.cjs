#!/usr/bin/env node
/**
 * E3-H6 · O histórico de custo da cripto, reconstruído offline.
 *
 * Junta os exports da Binance (transações, depósitos, saques) e o do Delta num
 * ledger único, que o Caulin confere antes de ir para a planilha:
 *
 *   node scripts/cripto-historico.cjs [--fonte <pasta>] [--saida <csv>]
 *   node scripts/cripto-historico.cjs --importar      (manda o ledger para o CR_MOV pelo clasp)
 *
 * A pasta-fonte (padrão: ../cripto-historico, FORA do repositório) tem os
 * arquivos como a Binance e o Delta os exportam, mais um opcional
 * `cripto-ajustes.csv` para o que nenhum export tem. O ledger sai em
 * docs/privado/cripto-ledger.csv (ignorada pelo git). Nenhum endereço, TXID ou
 * valor entra neste arquivo: o repositório é público.
 *
 * As regras, na ordem em que valem:
 *   - Binance é a fonte exata do custo em R$: cada "Binance Convert" vem em duas
 *     pernas (sai uma moeda, entra outra) com até ~2 s de diferença. BRL → X é
 *     COMPRA de X pelo R$ gasto; X → BRL é VENDA. Cripto → cripto vira VENDA +
 *     COMPRA, valorada pela stablecoin da troca (US$ × PTAX do dia).
 *   - Depósito em R$ é APORTE e saque em R$ é RESGATE: o "PIX líquido".
 *   - Saque de cripto para as carteiras próprias é neutro; só a taxa conta
 *     (TAXA: a quantidade cai, o custo fica).
 *   - Delta é o diário manual do Caulin, em US$. Linha que repete uma conversão
 *     da Binance (mesmo ativo, mesmo sentido, quantidade a 0,5%, até 36 h) cai
 *     fora; o resto são as trocas feitas na carteira, valoradas por US$ × PTAX.
 *
 * Por que dá certo mesmo com o diário incompleto: no custo médio ponderado a
 * VENDA não muda o preço médio, só a quantidade. Uma saída que faltou (o USDT
 * gasto num swap que o Delta registrou só pela ponta da compra) só deixa a
 * quantidade do registro maior que a da carteira, e o app limita pela carteira.
 * O que estraga o médio é COMPRA faltando, e essa aparece: a carteira tem mais
 * do que o registro, e a tela mostra a cobertura.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const COLS_LEDGER = ['mov_id', 'data', 'ativo', 'tipo', 'qtd', 'valor_brl', 'valor_usd', 'fonte', 'origem', 'ref', 'obs'];
const TIPOS = ['APORTE', 'RESGATE', 'COMPRA', 'VENDA', 'TAXA', 'ENTRADA', 'SAIDA'];
const STABLES = ['USDT', 'USDC', 'BUSD', 'FDUSD', 'DAI'];
const FIAT = 'BRL';

// ── Leitura ──────────────────────────────────────────────────────────────────

/** CSV com aspas (RFC 4180), sem depender de biblioteca. */
function lerCsv(texto) {
  const s = String(texto).replace(/^\uFEFF/, '');
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspas) {
      if (c === '"' && s[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some(x => x !== '')) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some(x => x !== '')) linhas.push(linha);
  return linhas;
}

/** Os arquivos de um .xlsx (zip), sem biblioteca: só o deflate do zlib. */
function lerZip(buf) {
  const arquivos = {};
  let i = 0;
  while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
    const metodo = buf.readUInt16LE(i + 8);
    let tam = buf.readUInt32LE(i + 18);
    const nLen = buf.readUInt16LE(i + 26), xLen = buf.readUInt16LE(i + 28);
    const nome = buf.toString('utf8', i + 30, i + 30 + nLen);
    const ini = i + 30 + nLen + xLen;
    if (tam === 0 && (buf.readUInt16LE(i + 6) & 8)) {
      // tamanho só no descritor depois dos dados: procura a próxima assinatura
      const prox = buf.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]), ini);
      tam = prox - ini;
    }
    const dados = buf.subarray(ini, ini + tam);
    arquivos[nome] = metodo === 8 ? zlib.inflateRawSync(dados) : dados;
    i = ini + tam;
    if (buf.readUInt32LE(i) === 0x08074b50) i += 16;
  }
  return arquivos;
}

const desxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

/** A primeira planilha de um .xlsx como linhas de texto (células em ordem). */
function lerXlsx(buf) {
  const z = lerZip(buf);
  const compart = [];
  const ss = z['xl/sharedStrings.xml'];
  if (ss) {
    for (const m of ss.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      compart.push(desxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
    }
  }
  const nomePlan = Object.keys(z).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!nomePlan) return [];
  const xml = z[nomePlan].toString('utf8');
  const linhas = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cel = [];
    for (const c of r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], corpo = c[2] || '';
      const v = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const inl = (corpo.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
      if (/t="s"/.test(attrs)) cel.push(compart[+v] ?? '');
      else if (inl != null) cel.push(desxml(inl));
      else cel.push(v != null ? desxml(v) : '');
    }
    linhas.push(cel);
  }
  return linhas;
}

/**
 * O export do Delta vem como .xlsx (mesmo com extensão .csv), uma linha de CSV
 * inteira por célula. Aceita também o CSV de verdade, se um dia vier assim.
 */
function lerDelta(buf) {
  const ehZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  if (!ehZip) return lerCsv(buf.toString('utf8'));
  const linhas = lerXlsx(buf);
  const umaCelula = linhas.every(l => l.filter(x => x !== '').length <= 1);
  return umaCelula ? lerCsv(linhas.map(l => l.join('')).join('\n')) : linhas;
}

// ── Normalização ─────────────────────────────────────────────────────────────

/** "2024-03-28 13:36:04" no fuso do export (UTC−3) → ISO em UTC. */
function binanceParaIso(s, fusoHoras) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return '';
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - (fusoHoras == null ? -3 : fusoHoras) * 3600e3;
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

/** "SOL* (Solana)" → "SOL"; "PONKE (PONKE)" → "PONKE". */
function simboloDelta(s) {
  return String(s || '').replace(/\(.*\)/, '').replace(/\*/g, '').trim().toUpperCase();
}

const num = v => { const n = Number(String(v ?? '').trim()); return isFinite(n) ? n : NaN; };
const ms = iso => new Date(iso).getTime();

/** Um id estável: o mesmo evento gera o mesmo id em toda reexecução. */
function idMov(fonte, m) {
  const h = crypto.createHash('sha1').update([m.data, m.ativo, m.tipo, m.qtd, m.ref].join('|')).digest('hex');
  return fonte.toLowerCase() + ':' + h.slice(0, 12);
}

// ── Binance ──────────────────────────────────────────────────────────────────

/**
 * As pernas de "Binance Convert" juntadas em trocas. Vêm em ordem qualquer e
 * às vezes num segundo diferente: varre em ordem de tempo e fecha a troca
 * quando há uma perna que sai e uma que entra a até `folgaS` segundos.
 */
function parearConverts(pernas, folgaS) {
  const folga = (folgaS == null ? 3 : folgaS) * 1000;
  const ord = [...pernas].sort((a, b) => ms(a.data) - ms(b.data));
  const trocas = [], soltas = [];
  let aberta = [];
  const fechar = () => { aberta.forEach(p => soltas.push(p)); aberta = []; };
  for (const p of ord) {
    if (aberta.length && ms(p.data) - ms(aberta[0].data) > folga) fechar();
    aberta.push(p);
    const sai = aberta.find(x => x.qtd < 0), entra = aberta.find(x => x.qtd > 0);
    if (sai && entra) {
      trocas.push({ data: sai.data < entra.data ? sai.data : entra.data, sai, entra });
      aberta = aberta.filter(x => x !== sai && x !== entra);
    }
  }
  fechar();
  return { trocas, soltas };
}

/**
 * Os movimentos da Binance. `tx` são as linhas do Transaction History, `saques`
 * as do Withdraw History (só pela taxa). Devolve também `fimTx`, a data da
 * última transação: depósito ou saque depois dela tem troca que o export não
 * trouxe, e vira aviso.
 */
function movsBinance(tx, saques, depositos) {
  const movs = [], avisos = [];
  const cab = (tx[0] || []).map(c => c.trim());
  const ix = n => cab.indexOf(n);
  const linhas = tx.slice(1).map(l => ({
    data: binanceParaIso(l[ix('Time')]), op: l[ix('Operation')], moeda: String(l[ix('Coin')] || '').toUpperCase(),
    qtd: num(l[ix('Change')]),
  })).filter(l => l.data && isFinite(l.qtd));
  let fimTx = '';
  linhas.forEach(l => { if (l.data > fimTx) fimTx = l.data; });

  linhas.filter(l => l.op === 'Deposit' && l.moeda === FIAT).forEach(l =>
    movs.push({ data: l.data, ativo: FIAT, tipo: 'APORTE', qtd: '', valor_brl: l.qtd, valor_usd: '', ref: 'binance deposito BRL', obs: '' }));
  linhas.filter(l => l.op === 'Fiat Withdraw').forEach(l =>
    movs.push({ data: l.data, ativo: FIAT, tipo: 'RESGATE', qtd: '', valor_brl: -l.qtd, valor_usd: '', ref: 'binance saque BRL', obs: '' }));
  // Depósito de cripto na corretora é, no caso comum, transferência das
  // carteiras próprias: neutro. Se não for, é um ENTRADA em cripto-ajustes.csv.
  linhas.filter(l => l.op === 'Deposit' && l.moeda !== FIAT).forEach(l =>
    avisos.push(`Depósito de ${l.moeda} ${l.qtd} em ${l.data} tratado como transferência própria (neutro)`));

  const conv = linhas.filter(l => l.op === 'Binance Convert');
  const { trocas, soltas } = parearConverts(conv);
  soltas.forEach(s => avisos.push(`Conversão sem par em ${s.data}: ${s.moeda} ${s.qtd}`));
  trocas.forEach(t => {
    const ref = 'binance convert ' + t.data;
    const { sai, entra } = t;
    if (sai.moeda === FIAT) {
      movs.push({ data: t.data, ativo: entra.moeda, tipo: 'COMPRA', qtd: entra.qtd, valor_brl: -sai.qtd, valor_usd: '', ref, obs: '' });
    } else if (entra.moeda === FIAT) {
      movs.push({ data: t.data, ativo: sai.moeda, tipo: 'VENDA', qtd: -sai.qtd, valor_brl: entra.qtd, valor_usd: '', ref, obs: '' });
    } else {
      // cripto → cripto: o valor sai da stablecoin, se houver uma na troca
      const usd = STABLES.includes(sai.moeda) ? -sai.qtd : STABLES.includes(entra.moeda) ? entra.qtd : '';
      if (usd === '') avisos.push(`Troca ${sai.moeda} → ${entra.moeda} em ${t.data} sem stablecoin: sem valor`);
      movs.push({ data: t.data, ativo: sai.moeda, tipo: 'VENDA', qtd: -sai.qtd, valor_brl: '', valor_usd: usd, ref, obs: 'troca por ' + entra.moeda });
      movs.push({ data: t.data, ativo: entra.moeda, tipo: 'COMPRA', qtd: entra.qtd, valor_brl: '', valor_usd: usd, ref, obs: 'troca de ' + sai.moeda });
    }
  });

  // A taxa do saque: o "Withdraw" do Transaction History já inclui a taxa, e
  // o Withdraw History diz quanto dela foi taxa.
  if (saques && saques.length > 1) {
    const c = saques[0].map(x => x.trim());
    saques.slice(1).forEach(l => {
      const fee = num(l[c.indexOf('Fee')]), moeda = String(l[c.indexOf('Coin')] || '').toUpperCase();
      const data = binanceParaIso(l[c.indexOf('Time')]);
      if (!data || !(fee > 0)) return;
      movs.push({ data, ativo: moeda, tipo: 'TAXA', qtd: fee, valor_brl: '', valor_usd: '', ref: 'binance taxa de saque', obs: '' });
      if (fimTx && data > fimTx) avisos.push(`Saque de ${moeda} em ${data}, depois do fim do Transaction History (${fimTx}): a troca que o precedeu não veio no export`);
    });
  }
  if (depositos && depositos.length > 1) {
    const c = depositos[0].map(x => x.trim());
    depositos.slice(1).forEach(l => {
      const data = binanceParaIso(l[c.indexOf('Time')]);
      const moeda = String(l[c.indexOf('Coin')] || '').toUpperCase();
      if (data && fimTx && data > fimTx) avisos.push(`Depósito de ${moeda} em ${data}, depois do fim do Transaction History (${fimTx}): registre a troca em cripto-ajustes.csv`);
    });
  }
  return { movs, avisos, fimTx };
}

// ── Delta ────────────────────────────────────────────────────────────────────

/**
 * As linhas do Delta que não repetem a Binance. A repetição: mesmo ativo,
 * mesmo sentido (BUY ↔ COMPRA, SELL ↔ VENDA), quantidade a até 0,5% e data a
 * até 36 h (o Delta é digitado à mão, a hora às vezes é a do registro). Cada
 * movimento da Binance casa com uma linha só.
 */
function movsDelta(linhas, binance) {
  const cab = (linhas[0] || []).map(c => c.trim());
  const ix = n => cab.indexOf(n);
  const usados = new Set();
  const movs = [], duplicadas = [], avisos = [];
  linhas.slice(1).forEach((l, i) => {
    const data = String(l[ix('Date')] || '').trim().replace('.000Z', 'Z');
    const way = String(l[ix('Way')] || '').trim().toUpperCase();
    const ativo = simboloDelta(l[ix('Base currency (name)')]);
    const qtd = num(l[ix('Base amount')]), usd = num(l[ix('Quote amount')]);
    const moedaQ = String(l[ix('Quote currency')] || '').trim().toUpperCase();
    if (!data || !ativo || !isFinite(qtd)) return;
    const tipo = way === 'BUY' ? 'COMPRA' : way === 'SELL' ? 'VENDA' : '';
    if (!tipo) { avisos.push(`Delta linha ${i + 2}: sentido "${way}" desconhecido`); return; }
    const par = binance.find(b => !usados.has(b) && b.ativo === ativo && b.tipo === tipo && b.qtd > 0 &&
      Math.abs(b.qtd - qtd) / b.qtd <= 0.005 && Math.abs(ms(b.data) - ms(data)) <= 36 * 3600e3);
    if (par) { usados.add(par); duplicadas.push({ linha: i + 2, ativo, tipo, data }); return; }
    if (moedaQ && moedaQ !== 'USD') avisos.push(`Delta linha ${i + 2}: cotada em ${moedaQ}, tratada como US$`);
    movs.push({ data, ativo, tipo, qtd, valor_brl: '', valor_usd: isFinite(usd) ? usd : '',
      ref: 'delta linha ' + (i + 2), obs: '' });
  });
  return { movs, duplicadas, avisos };
}

// ── Ajustes à mão ────────────────────────────────────────────────────────────

/** cripto-ajustes.csv: data,ativo,tipo,qtd,valor_brl,valor_usd,obs */
function movsAjustes(linhas) {
  if (!linhas.length) return { movs: [], avisos: [] };
  const cab = linhas[0].map(c => c.trim().toLowerCase());
  const ix = n => cab.indexOf(n);
  const movs = [], avisos = [];
  linhas.slice(1).forEach((l, i) => {
    const g = n => String(l[ix(n)] ?? '').trim();
    const tipo = g('tipo').toUpperCase();
    if (!TIPOS.includes(tipo)) { avisos.push(`Ajuste linha ${i + 2}: tipo "${tipo}" desconhecido`); return; }
    let data = g('data');
    if (/^\d{4}-\d{2}-\d{2}$/.test(data)) data += 'T12:00:00Z';
    movs.push({ data, ativo: g('ativo').toUpperCase(), tipo, qtd: g('qtd') === '' ? '' : num(g('qtd')),
      valor_brl: g('valor_brl') === '' ? '' : num(g('valor_brl')), valor_usd: g('valor_usd') === '' ? '' : num(g('valor_usd')),
      ref: 'ajuste linha ' + (i + 2), obs: g('obs') });
  });
  return { movs, avisos };
}

// ── PTAX ─────────────────────────────────────────────────────────────────────

/** A PTAX de venda do dia, ou a do último dia útil antes (fim de semana, feriado). */
function ptaxDoDia(tabela, iso) {
  const dia = String(iso).slice(0, 10);
  let melhor = null;
  for (const d in tabela) if (d <= dia && (!melhor || d > melhor)) melhor = d;
  return melhor ? tabela[melhor] : null;
}

/** Valor em R$ do que veio em US$ (Delta, troca cripto → cripto). Não sobrescreve. */
function valorar(movs, tabela) {
  return movs.map(m => {
    if (m.valor_brl !== '' || m.valor_usd === '' || !['COMPRA', 'VENDA'].includes(m.tipo)) return m;
    const px = ptaxDoDia(tabela, m.data);
    if (!px) return { ...m, obs: [m.obs, 'sem PTAX'].filter(Boolean).join(' · ') };
    return { ...m, valor_brl: Math.round(m.valor_usd * px * 100) / 100,
      obs: [m.obs, `US$ × PTAX ${px.toFixed(4)}`].filter(Boolean).join(' · ') };
  });
}

async function buscarPtax(de, ate, cache) {
  if (cache && fs.existsSync(cache)) {
    const c = JSON.parse(fs.readFileSync(cache, 'utf8'));
    if (c.de <= de && c.ate >= ate) return c.tabela;
  }
  const f = iso => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
  const url = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/' +
    `CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='${f(de)}'` +
    `&@dataFinalCotacao='${f(ate)}'&$top=100000&$format=json&$select=cotacaoVenda,dataHoraCotacao`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('PTAX: HTTP ' + r.status);
  const tabela = {};
  (await r.json()).value.forEach(v => { tabela[v.dataHoraCotacao.slice(0, 10)] = v.cotacaoVenda; });
  if (cache) fs.writeFileSync(cache, JSON.stringify({ de, ate, tabela }));
  return tabela;
}

// ── Ledger e conferência ─────────────────────────────────────────────────────

const fmtQ = v => v === '' || v == null ? '' : String(+v);
const fmtV = v => v === '' || v == null || !isFinite(v) ? '' : (Math.round(v * 100) / 100).toFixed(2);

function paraLinhas(movs) {
  return movs.map(m => [m.mov_id, m.data, m.ativo, m.tipo, fmtQ(m.qtd), fmtV(m.valor_brl), fmtV(m.valor_usd),
    m.fonte, 'HISTORICO', m.ref, m.obs]);
}

const csvCampo = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);

/**
 * O resumo por ativo para a conferência: a quantidade que o registro
 * explica, o custo médio e o que já foi realizado. A mesma regra do app
 * (custoMedioCripto): compra soma, venda tira pelo médio, taxa só tira
 * quantidade.
 */
function resumir(movs) {
  const por = {};
  let aportado = 0, resgatado = 0;
  [...movs].sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0).forEach(m => {
    if (m.tipo === 'APORTE') { aportado += +m.valor_brl || 0; return; }
    if (m.tipo === 'RESGATE') { resgatado += +m.valor_brl || 0; return; }
    const a = por[m.ativo] || (por[m.ativo] = { qtd: 0, custo: 0, realizado: 0, n: 0 });
    const q = +m.qtd > 0 ? +m.qtd : 0;
    a.n++;
    if (m.tipo === 'COMPRA' || m.tipo === 'ENTRADA') { a.qtd += q; a.custo += +m.valor_brl || 0; }
    else if (m.tipo === 'VENDA' || m.tipo === 'SAIDA') {
      const sai = Math.min(q, a.qtd), unit = a.qtd > 0 ? a.custo / a.qtd : 0;
      if (m.tipo === 'VENDA' && m.valor_brl !== '' && q > 0) a.realizado += m.valor_brl * sai / q - sai * unit;
      a.custo -= sai * unit; a.qtd -= sai;
    } else if (m.tipo === 'TAXA') a.qtd = Math.max(0, a.qtd - q);
    if (a.qtd < 1e-12) { a.qtd = 0; a.custo = 0; }
  });
  return { por, aportado, resgatado };
}

// ── Principal ────────────────────────────────────────────────────────────────

function achar(pasta, re) {
  const f = fs.readdirSync(pasta).filter(n => re.test(n)).sort();
  return f.length ? path.join(pasta, f[f.length - 1]) : null;
}

function argumento(nome, padrao) {
  const i = process.argv.indexOf(nome);
  return i > -1 ? process.argv[i + 1] : padrao;
}

async function gerar() {
  const raiz = path.resolve(__dirname, '..');
  const fonte = path.resolve(argumento('--fonte', path.join(raiz, '..', 'cripto-historico')));
  const saida = path.resolve(argumento('--saida', path.join(raiz, 'docs', 'privado', 'cripto-ledger.csv')));
  const ler = re => { const f = achar(fonte, re); return f ? lerCsv(fs.readFileSync(f, 'utf8')) : []; };

  const tx = ler(/^Binance-Transaction-History.*\.csv$/i);
  if (!tx.length) throw new Error('Sem Binance-Transaction-History*.csv em ' + fonte);
  const b = movsBinance(tx, ler(/^Binance-Withdraw-History.*\.csv$/i), ler(/^Binance-Deposit-History.*\.csv$/i));
  const fDelta = achar(fonte, /^delta.*\.(csv|xlsx)$/i);
  const d = fDelta ? movsDelta(lerDelta(fs.readFileSync(fDelta)), b.movs) : { movs: [], duplicadas: [], avisos: ['Sem export do Delta'] };
  const aj = movsAjustes(ler(/^cripto-ajustes\.csv$/i));

  let movs = [
    ...b.movs.map(m => ({ ...m, fonte: 'BINANCE' })),
    ...d.movs.map(m => ({ ...m, fonte: 'DELTA' })),
    ...aj.movs.map(m => ({ ...m, fonte: 'MANUAL' })),
  ];
  const datas = movs.map(m => m.data.slice(0, 10)).sort();
  const de = datas[0], ate = new Date().toISOString().slice(0, 10);
  const tabela = await buscarPtax(de < '2024-01-01' ? de : '2024-01-01', ate, path.join(path.dirname(saida), 'ptax.json'));
  movs = valorar(movs, tabela).map(m => ({ ...m, mov_id: idMov(m.fonte, m) }))
    .sort((a, b2) => a.data < b2.data ? -1 : a.data > b2.data ? 1 : 0);

  const linhas = paraLinhas(movs);
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(saida, [COLS_LEDGER, ...linhas].map(l => l.map(csvCampo).join(',')).join('\n') + '\n');

  const r = resumir(movs);
  const br = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  console.log(`Ledger: ${saida}`);
  console.log(`${movs.length} movimentos · Binance ${b.movs.length} · Delta ${d.movs.length} (${d.duplicadas.length} repetiam a Binance e saíram) · ajustes ${aj.movs.length}`);
  console.log(`Aporte líquido: ${br(r.aportado - r.resgatado)} (${br(r.aportado)} depositados, ${br(r.resgatado)} sacados)`);
  console.log('\nAtivo      qtd no registro      custo   médio (R$)   realizado');
  Object.entries(r.por).sort((a, c) => c[1].custo - a[1].custo).forEach(([k, a]) =>
    console.log(`${k.padEnd(9)} ${String(+a.qtd.toPrecision(6)).padStart(16)} ${br(a.custo).padStart(10)} ${(a.qtd > 0 ? (a.custo / a.qtd).toPrecision(5) : '—').padStart(12)} ${br(a.realizado).padStart(11)}`));
  const avisos = [...b.avisos, ...d.avisos, ...aj.avisos];
  if (avisos.length) { console.log('\nAvisos:'); avisos.forEach(a => console.log(' - ' + a)); }
  return { movs, linhas };
}

/**
 * Manda o ledger para o CR_MOV pelo `importarHistoricoCripto` do Apps Script,
 * em partes: o Windows corta a linha de comando em 32 mil caracteres. A parte
 * 0 apaga o que havia de origem HISTORICO; as outras acrescentam.
 */
function importar() {
  const { execFileSync } = require('child_process');
  const raiz = path.resolve(__dirname, '..');
  const arq = path.resolve(argumento('--saida', path.join(raiz, 'docs', 'privado', 'cripto-ledger.csv')));
  const linhas = lerCsv(fs.readFileSync(arq, 'utf8')).slice(1);
  const claspJs = process.env.CLASP_JS;
  const POR_PARTE = 60;
  for (let p = 0; p * POR_PARTE < linhas.length; p++) {
    const parte = linhas.slice(p * POR_PARTE, (p + 1) * POR_PARTE);
    const args = ['run', 'importarHistoricoCripto', '--params', JSON.stringify([parte, p])];
    const out = claspJs ? execFileSync(process.execPath, [claspJs, ...args], { cwd: path.join(raiz, 'apps-script'), encoding: 'utf8' })
      : execFileSync('clasp', args, { cwd: path.join(raiz, 'apps-script'), encoding: 'utf8', shell: true });
    console.log(`parte ${p}: ${out.trim()}`);
  }
}

if (require.main === module) {
  (process.argv.includes('--importar') ? Promise.resolve().then(importar) : gerar())
    .catch(e => { console.error('❌ ' + e.message); process.exit(1); });
}

module.exports = { lerCsv, lerZip, lerXlsx, lerDelta, binanceParaIso, simboloDelta, parearConverts, movsBinance,
  movsDelta, movsAjustes, ptaxDoDia, valorar, idMov, resumir, paraLinhas, COLS_LEDGER, TIPOS };
