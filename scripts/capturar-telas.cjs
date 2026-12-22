/**
 * Fotografa todas as seções do app no MODO LOCAL, em desktop e celular.
 *
 *   npm run dev                                   (em outro terminal)
 *   node scripts/capturar-telas.cjs [rodada] [mes]
 *
 * Grava em docs/privado/telas/<rodada>/ — fora do git, porque os prints têm
 * valores reais. O modo local nunca grava na planilha (ver App.jsx).
 *
 *   rodada  nome da pasta (padrão: data e hora de agora)
 *   mes     mês a abrir, "2026-12" (padrão: o que o app escolher)
 *
 * Usa o Edge (ou o Chrome) já instalado, sem janela, pelo protocolo do
 * DevTools — sem dependência nova (o WebSocket é nativo do Node 22+).
 * Por que não `--screenshot --window-size`: no Windows a janela headless tem
 * largura mínima (~500px). Pedindo 390, o app se desenha em 500 e a foto sai
 * cortada; o celular nunca aparecia de verdade. A emulação de viewport do
 * DevTools é que faz o `matchMedia` do app enxergar 390.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.env.GF_URL || 'http://localhost:5173/gestao-financeira/';
const NAVEGADORES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
// As seções do App (SECOES + Cadastros); o id vai no parâmetro `tela`.
// GF_TELAS="cad&cad=avisos" fotografa só essas (separadas por vírgula).
const TELAS = process.env.GF_TELAS ? process.env.GF_TELAS.split(',') : ['mes', 'pagar', 'lanc', 'plano', 'futuro', 'invest', 'cad'];
const TAMANHOS = [
  { nome: 'desktop', w: 1440, h: 900 },
  { nome: 'desktop-inteira', w: 1440, h: 900, inteira: true },
  { nome: 'celular', w: 390, h: 844, mobile: true },
  { nome: 'celular-inteira', w: 390, h: 844, mobile: true, inteira: true },
];
const dormir = ms => new Promise(r => setTimeout(r, ms));

/** Cliente mínimo do protocolo do DevTools: send() e a espera de cada resposta. */
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pendentes = new Map();
    this.ws.onmessage = m => {
      const d = JSON.parse(m.data);
      const p = d.id && this.pendentes.get(d.id);
      if (!p) return;
      this.pendentes.delete(d.id);
      d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
    };
  }
  aberto() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pendentes.set(id, { res, rej }));
  }
  async avaliar(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result.value;
  }
}

async function abrirNavegador(exe) {
  const porta = 9300 + Math.floor(Math.random() * 600);
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-captura-'));
  const proc = spawn(exe, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--no-default-browser-check', `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`,
    'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 75; i++) {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json();
      const pag = lista.find(t => t.type === 'page');
      if (pag) return { proc, perfil, ws: pag.webSocketDebuggerUrl };
    } catch { /* ainda subindo */ }
    await dormir(200);
  }
  proc.kill();
  throw new Error('O navegador não abriu a porta de depuração.');
}

/**
 * Espera o app terminar de carregar. O sinal é o "salvo ✓" que o loadAllData
 * mostra ao fim da leitura: contar texto na tela falhava em seção curta.
 */
async function esperarApp(cdp) {
  for (let i = 0; i < 75; i++) {
    const pronto = await cdp.avaliar(
      'document.readyState==="complete" && document.body.innerText.includes("salvo ✓")' +
      ' && !document.body.innerText.includes("carregando")');
    if (pronto) { await dormir(700); return; }
    await dormir(200);
  }
  throw new Error('O app não terminou de carregar (o snapshot existe? ver CLAUDE.md).');
}

async function main() {
  const rodada = process.argv[2] ||
    new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', 'h');
  const mes = process.argv[3] || '';
  const exe = NAVEGADORES.find(p => fs.existsSync(p));
  if (!exe) throw new Error('Edge/Chrome não encontrado em ' + NAVEGADORES.join(', '));
  try {
    const r = await fetch(BASE);
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (e) {
    throw new Error(`Servidor de dev fora do ar em ${BASE} (rode "npm run dev"). ${e.message}`);
  }

  const pasta = path.join(__dirname, '..', 'docs', 'privado', 'telas', rodada);
  fs.mkdirSync(pasta, { recursive: true });
  const nav = await abrirNavegador(exe);
  const cdp = new CDP(nav.ws);
  let n = 0;
  try {
    await cdp.aberto();
    await cdp.send('Page.enable');
    for (const tela of TELAS) {
      for (const t of TAMANHOS) {
        await cdp.send('Emulation.setDeviceMetricsOverride',
          { width: t.w, height: t.h, deviceScaleFactor: 1, mobile: !!t.mobile });
        await cdp.send('Page.navigate', { url: `${BASE}?local&tela=${tela}${mes ? '&mes=' + mes : ''}` });
        await dormir(300);
        await esperarApp(cdp);
        if (t.inteira) {
          // Página inteira: a viewport cresce até a altura do conteúdo.
          const altura = Math.min(8000, Math.ceil(await cdp.avaliar('document.documentElement.scrollHeight')));
          await cdp.send('Emulation.setDeviceMetricsOverride',
            { width: t.w, height: altura, deviceScaleFactor: 1, mobile: !!t.mobile });
          await dormir(400);
        }
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(pasta, `${tela.replace(/[^a-z0-9]+/gi, '-')}-${t.nome}.png`), Buffer.from(data, 'base64'));
        n++;
      }
    }
  } finally {
    try { await cdp.send('Browser.close'); } catch { nav.proc.kill(); }
    await dormir(300);
    fs.rmSync(nav.perfil, { recursive: true, force: true, maxRetries: 3 });
  }
  console.log(`${n} prints em ${path.relative(process.cwd(), pasta)}`);
}

main().catch(e => { console.error('❌ ' + e.message); process.exit(1); });
