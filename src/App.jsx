import { useState, useRef, useCallback, useEffect, useSyncExternalStore } from "react";
import { CalendarDays, TrendingUp, PiggyBank, CircleCheckBig, List, Target, SlidersHorizontal,
         Check, TriangleAlert, Info, Copy, Plus, Search, ChevronLeft, ChevronRight, ChevronDown, ArrowUp, ArrowDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";

const CLIENT_ID = "551652083809-p6o9ch2bvn8ipg508b7nu2afu5fn1ho1.apps.googleusercontent.com";
const SHEET_ID  = "19qO91TbQQJMLd_ONeP--Gdh7NwliuYuYQ-GuA-PNen8";
const SCOPES    = "https://www.googleapis.com/auth/spreadsheets";
const API_BASE  = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;

const MESES = ["JANEIRO","FEVEREIRO","MARÇO","ABRIL","MAIO","JUNHO","JULHO","AGOSTO","SETEMBRO","OUTUBRO","NOVEMBRO","DEZEMBRO"];
// O casal é fixo por design (ver CLAUDE.md). "Dividido" é o apelido histórico
// de "Caulin+Luanna" e continua sendo gravado assim para não quebrar o legado.
const CASAL = ["Caulin","Luanna"];
const DIVIDIDO = "Dividido";
const DONOS = [...CASAL,DIVIDIDO];
const PARC_OPTS = ["VARIÁVEL","PARCELADO","RECORRENTE"];
const TIPOS_CONTA = ["RENDA","DESPESA FIXA","DESPESA","INVESTIMENTO"];

// Ano assumido para linhas antigas gravadas só com o nome do mês ("MAIO").
// Depois que a migração rodar, nenhuma linha nova usa esse fallback.
const ANO_LEGADO = 2026;

// ── Paleta dark ───────────────────────────────────────────────────────────────
// As chaves *50 (antes fundos pastel claros) viraram fundos escuros translúcidos;
// as *600 (antes texto escuro) viraram tons vivos, legíveis sobre superfície escura.
const C = {
  // superfícies e texto
  bg:"#0F1115", surface:"#171A20", surfaceAlt:"#1E222A",
  border:"#2A2F3A", borderSoft:"#21252D",
  text:"#E7EAF0", textDim:"#98A0AE", textMuted:"#666E7D",

  teal50:"#0E3B31",  teal100:"#1C5C4B", teal600:"#2DD4A7", tealSoft:"rgba(45,212,167,0.10)",
  purple50:"#2A2445",purple100:"#3B3468",purple600:"#A78BFA",
  amber50:"#3A2E14", amber100:"#5A4720", amber600:"#FBBF24",amberSoft:"rgba(251,191,36,0.10)",
  red50:"#3B1F22",   red100:"#5C2E33",  red600:"#F87171",  redSoft:"rgba(248,113,113,0.10)",
  green50:"#16301F", green100:"#22482F",green600:"#4ADE80",
  blue50:"#16283F",  blue100:"#23405F", blue600:"#60A5FA",
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtBRL(v){return"R$ "+Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});}
function parseBRL(s){if(!s&&s!==0)return 0;const str=String(s).replace(/R\$\s*/g,"").trim();if(str.includes(","))return parseFloat(str.replace(/\./g,"").replace(",","."))||0;return parseFloat(str)||0;}
function normalize(s){return(s||"").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^A-Z0-9\s]/g," ").replace(/\s+/g," ").trim();}
function matchDict(t,dict){const n=normalize(t);return dict.find(d=>n.includes(normalize(d.key)));}
function uid(){return Math.random().toString(36).slice(2,9);}

// ── Modelo de mês: chave "ANO-MÊS" (ex.: "2026-08") ───────────────────────────
// Tolerante ao formato legado ("MAIO"), para o app funcionar antes e depois da
// migração da planilha. Só o formato novo é gravado.
function mesKey(ano,mesIdx){return`${ano}-${String(mesIdx+1).padStart(2,"0")}`;}
function parseMesRef(raw){
  const s=String(raw||"").trim().toUpperCase();
  const m=s.match(/^(\d{4})-(\d{1,2})$/);
  if(m){const mi=parseInt(m[2],10);if(mi>=1&&mi<=12)return mesKey(parseInt(m[1],10),mi-1);return null;}
  const idx=MESES.indexOf(s);
  return idx>=0?mesKey(ANO_LEGADO,idx):null;
}
function mesPartes(key){const[a,m]=String(key).split("-");return{ano:parseInt(a,10),mesIdx:parseInt(m,10)-1};}
function mesLabel(key){const{ano,mesIdx}=mesPartes(key);return`${MESES[mesIdx]||"?"} ${ano}`;}
function mesLabelCurto(key){const{ano,mesIdx}=mesPartes(key);return`${(MESES[mesIdx]||"?").substring(0,3)}/${String(ano).slice(2)}`;}
function mesAnterior(key){const{ano,mesIdx}=mesPartes(key);return mesIdx===0?mesKey(ano-1,11):mesKey(ano,mesIdx-1);}
function mesProximo(key){const{ano,mesIdx}=mesPartes(key);return mesIdx===11?mesKey(ano+1,0):mesKey(ano,mesIdx+1);}

/**
 * Dia do mês predominante entre os cartões, num dos campos de ciclo.
 *
 * Predominante e não o primeiro: com dois cartões o valor tem que ser o mesmo,
 * mas se um vier sujo o outro salva. Valor fora de 1..31 é descartado — foi o
 * que evitou estrago quando o Sheets devolvia "1900-01-02" no lugar de "3".
 */
function diaDoCartao(cartoes,campo){
  const cont={};
  (cartoes||[]).forEach(c=>{
    const d=parseInt(c[campo],10);
    if(d>=1&&d<=31) cont[d]=(cont[d]||0)+1;
  });
  const dias=Object.keys(cont).map(Number);
  if(!dias.length) return 0;
  // Empate pelo menor dia: adiantar erra menos que atrasar.
  return dias.sort((a,b)=>cont[b]-cont[a]||a-b)[0];
}

/**
 * O mês que o app abre é o da fatura QUE VOCÊ AINDA VAI PAGAR.
 *
 * A âncora é o VENCIMENTO, não o fechamento — e a diferença não é sutil.
 * Com o Itaú (fecha 3, vence 10):
 *
 *   16/08  passou do vencimento de agosto  -> setembro   (a que se acumula)
 *   04/09  ainda não venceu setembro       -> setembro   (a que se vai pagar)
 *   11/09  setembro já foi pago            -> outubro
 *
 * Ancorar no fechamento respondia outra pergunta — "onde cai uma compra feita
 * hoje" — e jogava o app em outubro no dia 4 de setembro, justamente na semana
 * entre fechar e pagar, que é quando se fecha as contas do mês.
 *
 * Sem cartão sincronizado cai no mês do calendário, o melhor palpite possível.
 */
function mesAtualKey(cartoes){
  const hoje=new Date();
  const venc=diaDoCartao(cartoes,"vencimento");
  let ano=hoje.getFullYear(),mes=hoje.getMonth();
  if(venc>0&&hoje.getDate()>venc) mes+=1;
  while(mes>11){mes-=12;ano+=1;}
  return mesKey(ano,mes);
}

/**
 * Faturas que o banco já fechou mas o Open Finance ainda não entregou.
 *
 * A conciliação só compara quando existe fatura do banco em OF_FATURAS, e
 * descarta o cartão quando ela falta. O efeito é perverso: no momento em que o
 * dado do banco some é justamente quando o aviso deixa de aparecer. Foi assim
 * que uma fatura de setembro incompleta passou por completa — sem fatura do
 * banco não havia o que divergir, então a tela ficou muda.
 *
 * Aqui o silêncio vira aviso: se o dia de fechamento daquele mês já passou e a
 * fatura não chegou, o total exibido é parcial por definição.
 */
function faturasPendentesDoBanco(mesRef,cartoes,faturas,hoje){
  const{ano,mesIdx}=mesPartes(mesRef);
  if(isNaN(ano)||isNaN(mesIdx)) return[];
  const hj=hoje||new Date();
  return(cartoes||[]).filter(c=>{
    const dia=parseInt(c.fechamento,10);
    // Sem ciclo conhecido não dá para saber se já fechou — melhor calar do que
    // acusar falta que talvez não exista.
    if(!(dia>=1&&dia<=31)) return false;
    if(hj<new Date(ano,mesIdx,dia)) return false;   // ainda não fechou: normal faltar
    return!(faturas||[]).some(f=>f.accountId===c.accountId&&f.mesRef===mesRef);
  });
}

// ── Modo local (SÓ em desenvolvimento) ────────────────────────────────────────
// `npm run dev` + `?local` na URL: o app lê uma cópia das abas
// (docs/privado/snapshot.json, fora do git), pula o login e NÃO GRAVA NADA —
// as três funções de escrita saem antes de tocar a rede. Serve para ver e
// fotografar as telas com dados reais sem arriscar a planilha de produção.
//
// `import.meta.env.DEV` é `false` no build: o Vite elimina este ramo inteiro e
// o site publicado não tem como entrar em modo local. O qa-app.cjs (seção 23)
// confere as duas coisas no fonte.
const MODO_LOCAL=import.meta.env.DEV&&new URLSearchParams(window.location.search).has("local");
const parametroLocal=nome=>MODO_LOCAL?new URLSearchParams(window.location.search).get(nome):null;
let snapshotLocal=null;
async function lerSnapshotLocal(){
  if(!snapshotLocal){
    const r=await fetch(`${import.meta.env.BASE_URL}docs/privado/snapshot.json`);
    if(!r.ok) throw new Error("Modo local: falta docs/privado/snapshot.json (ver CLAUDE.md).");
    snapshotLocal=await r.json();
  }
  return snapshotLocal;
}
/** "OF_AJUSTES!A2:J" → as linhas da aba, cortadas nas colunas da faixa. */
function faixaDoSnapshot(snap,range){
  const m=String(range).match(/^([^!]+)!([A-Z]+)(\d+)(?::([A-Z]+))?/);
  if(!m) return [];
  const col=l=>l.split("").reduce((a,c)=>a*26+c.charCodeAt(0)-64,0)-1;
  const c0=col(m[2]),c1=m[4]?col(m[4]):c0;
  // O snapshot já vem sem o cabeçalho (linha 1): a linha N da faixa é o índice N-2.
  return (snap[m[1]]||[]).slice(Math.max(0,Number(m[3])-2)).map(r=>r.slice(c0,c1+1));
}

// ── Google Auth ───────────────────────────────────────────────────────────────
let tokenClient = null;

function getStoredToken(){
  if(MODO_LOCAL) return "local";
  try{
    const t=sessionStorage.getItem("gf_token");
    const exp=sessionStorage.getItem("gf_token_exp");
    if(t&&exp&&Date.now()<parseInt(exp)) return t;
  }catch{
    // sessionStorage bloqueado (aba anônima, cookies de terceiros): sem token.
  }
  return null;
}

function storeToken(token){
  try{
    sessionStorage.setItem("gf_token",token);
    sessionStorage.setItem("gf_token_exp",String(Date.now()+3500*1000));
  }catch{
    // Sem storage, o login vale só enquanto a página estiver aberta.
  }
}

function loadGsiScript(){
  return new Promise(res=>{
    if(window.google?.accounts){res();return;}
    const s=document.createElement("script");
    s.src="https://accounts.google.com/gsi/client";
    s.onload=res;
    document.head.appendChild(s);
  });
}

/**
 * Token de acesso do Google. `novo` ignora o que está guardado (o botão Entrar).
 *
 * O pedido vai com prompt:"" e NÃO "consent": com "consent" o Google mostrava a
 * tela de permissões (e o aviso de app não verificado) a cada login, como se
 * fosse a primeira vez. Vazio, ele só pergunta na primeira autorização; depois
 * o popup abre, reconhece a conta e fecha sozinho.
 */
async function getToken(novo=false){
  if(MODO_LOCAL) return "local";
  await loadGsiScript();
  const stored=getStoredToken();
  if(stored&&!novo) return stored;
  return new Promise((res,rej)=>{
    if(!tokenClient){
      tokenClient=window.google.accounts.oauth2.initTokenClient({
        client_id:CLIENT_ID,scope:SCOPES,
        callback:resp=>{
          if(resp.error){rej(resp.error);return;}
          storeToken(resp.access_token);
          res(resp.access_token);
        }
      });
    }
    tokenClient.requestAccessToken({prompt:""});
  });
}

// ── Sheets API ────────────────────────────────────────────────────────────────
async function sheetsGet(range){
  if(MODO_LOCAL) return faixaDoSnapshot(await lerSnapshotLocal(),range);
  const tok=await getToken();
  const r=await fetch(`${API_BASE}/values/${encodeURIComponent(range)}`,{headers:{Authorization:`Bearer ${tok}`}});
  const d=await r.json();
  return d.values||[];
}

async function sheetsAppend(range,values){
  if(MODO_LOCAL){ console.info("[modo local] não gravado:",range,values.length,"linhas"); return; }
  const tok=await getToken();
  await fetch(`${API_BASE}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,{
    method:"POST",headers:{Authorization:`Bearer ${tok}`,"Content-Type":"application/json"},
    body:JSON.stringify({range,majorDimension:"ROWS",values}),
  });
}

async function sheetsClear(range){
  if(MODO_LOCAL){ console.info("[modo local] não limpo:",range); return; }
  const tok=await getToken();
  await fetch(`${API_BASE}/values/${encodeURIComponent(range)}:clear`,{
    method:"POST",headers:{Authorization:`Bearer ${tok}`},
  });
}

// Atualiza um intervalo pontual, sem apagar o resto da aba. Usado só para a
// célula `pedido_sync` em OF_STATUS — a única coisa que o app escreve numa
// aba que pertence ao Apps Script.
async function sheetsUpdate(range,values){
  if(MODO_LOCAL){ console.info("[modo local] não gravado:",range); return; }
  const tok=await getToken();
  await fetch(`${API_BASE}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,{
    method:"PUT",headers:{Authorization:`Bearer ${tok}`,"Content-Type":"application/json"},
    body:JSON.stringify({range,majorDimension:"ROWS",values}),
  });
}

// ── Row converters ────────────────────────────────────────────────────────────
function contaToRow(mes,r){return[mes,r.data||"",r.transacao,String(parseBRL(r.valor)),r.dono,r.tipo,r.parcelas||"",r.obs||""];}
function rowToConta(row){return{id:uid(),transacao:row[2]||"",valor:String(parseBRL(row[3])),dono:row[4]||"Caulin",tipo:row[5]||"DESPESA",parcelas:row[6]||"",obs:row[7]||""};}
// Coluna K = Origem ("MANUAL" | "LEGADO"). Aditiva: linhas antigas leem vazio = LEGADO.
function faturaToRow(mes,r,origem){return[mes,r.data||"",r.nome,r.parcela||"",String(r.valor),r.dono,r.tipo||"DESPESA",r.parcelas||"VARIÁVEL",r.obs||"",r.cartao||"",origem||"LEGADO"];}
// A data passa por parseDataFlex como a do Open Finance. Sem isso a linha
// legada guardava o formato cru do Sheets ("03/07/2026") enquanto a do OF
// guardava ISO — e a mesma tabela mostra as duas, então ordenar por data
// comparava formatos diferentes como texto. Lançamento manual continua
// aceitando "dd/mm" digitado à mão: parseDataFlex devolve intacto o que não
// reconhece.
function rowToFatura(row){return{id:uid(),data:parseDataFlex(row[1]),nome:row[2]||"",parcela:row[3]||"",valor:parseBRL(row[4]),dono:row[5]||"",tipo:row[6]||"DESPESA",parcelas:row[7]||"VARIÁVEL",obs:row[8]||"",cartao:row[9]||"",isNew:false};}
// Coluna E `Categoria` entrou depois (épico Metas e Reserva). Linha antiga não
// tem a coluna e continua valendo. Entrada SÓ de categoria (dono vazio) é
// legítima: ensina a categoria sem impor dono a ninguém — por isso o dono só
// cai no padrão "Caulin" quando a linha também não tem categoria (legado).
function dictToRow(d){return[d.key,d.dono||"",d.parcelas,d.obs||"",d.categoria||""];}
function rowToDict(row){
  const categoria=String(row[4]||"").trim();
  return{key:row[0]||"",dono:row[1]||(categoria?"":"Caulin"),parcelas:row[2]||"VARIÁVEL",obs:row[3]||"",categoria};
}
/** Só as entradas que decidem dono. Entrada só de categoria não pode virar dono "". */
function dictDeDono(dict){return(dict||[]).filter(d=>d.dono);}

// ── Categorias (épico Metas e Reserva, H1) ───────────────────────────────────
// Cada categoria pertence a um grupo FIXO: necessidade, desejo ou investimento.
// O `Tipo` da conta não decide o grupo — DESPESA FIXA só quer dizer que o valor
// se repete. O envelope do C6 e as assinaturas são fixos e são desejo; o
// mercado varia e é necessidade. O grupo sai sempre da categoria.
const CATEGORIAS={
  "Moradia":"NEC","Contas da casa":"NEC","Mercado":"NEC","Combustível":"NEC",
  "Carro":"NEC","Transporte":"NEC","Saúde":"NEC","Família":"NEC",
  "Comer fora":"DES","Compras":"DES","Assinaturas":"DES","Viagem e lazer":"DES",
  "Cuidados pessoais":"DES","Dia a dia (C6)":"DES","Tarifas e juros":"DES",
  "Investimento":"INV",
};
const GRUPOS={NEC:"Necessidades",DES:"Desejos",INV:"Investimento"};

/**
 * Regra padrão → categoria. A PRIMEIRA que casa vence, então a ordem importa:
 * "PAO DE ACUCAR" (Mercado) antes de "PAO DE" (padaria), "AMAZON PRIME"
 * (Assinaturas) antes de "AMAZON" (Compras), "ESTACIONAMENTO MENSAL" (Moradia)
 * antes de "ESTACIONAMENTO" (Carro).
 *
 * Os padrões são regex sobre o texto JÁ normalizado (maiúsculo, sem acento,
 * pontuação vira espaço). O Pluggy cola a cidade no nome ("BERGAMINSAO PAULO"),
 * então a maioria é trecho solto; `\b` só onde o trecho é curto o bastante para
 * casar dentro de outra palavra (GAS em GASOLINA, RAIA em PRAIA).
 *
 * Nada de valor aqui: o repositório é público. Só padrões de estabelecimento.
 */
function regrasCategoria(){
  return[
    ["Investimento",["CAIXINHA","COFRINHO","\\bAPORTE\\b","\\bCDB\\b","TESOURO","POUPANCA"]],
    ["Moradia",["ALUGUEL","CONDOMINIO","\\bIPTU\\b","\\bVAGA\\b","ESTACIONAMENTO MENSAL",
      "(FINANCIAMENTO|PARCELA) (CAIXA|APTO|APARTAMENTO|IMOVEL|CASA)"]],
    // VIVO, CLARO e ENEL sem \b no fim: o Pluggy entrega "CONTA VIVOSAO PAULO".
    ["Contas da casa",["\\bLUZ\\b","\\bENEL","\\bAGUA\\b","SABESP","COMGAS","\\bGAS\\b","\\bDE GAS",
      "\\bINTERNET\\b","\\bVIVO","\\bCLARO","\\bNET\\b","\\bTIM\\b","OI FIBRA"]],
    ["Saúde",["DROGA","\\bRAIA","FARMA","OTICA","HOSPITAL","LABORAT","CLINICA","ODONTO","UNIMED",
      "DENTIST","PSICOLOG","REMEDIO"]],
    ["Mercado",["SUPERMERCADO","BERGAMIN","\\bASSAI","ATACAD","HIPER","CARREFOUR","PAO DE ACUCAR",
      "HORTIFRUTI","SACOLAO","MUFFATO","OXXO","MERCADINHO","ACOUGUE","\\bMERCADO$"]],
    ["Combustível",["\\bPOSTO","AUTOPOSTO","COMBUSTIV","GASOLINA","ETANOL","SHELL","IPIRANGA",
      "PETROBRAS","REDE PAPA"]],
    ["Carro",["SEGURADORA","SEGURO (AUTO|CARRO)","TAG ?ITAU","SEM PARAR","CONECTCAR","VELOE","PEDAGIO",
      "ESTACIONAMENTO","ESTAPAR","ZONA AZUL","LAVA ?RAPIDO","LAVAGEM","AUTO ?PECAS","\\bPNEU",
      "MECANICA","DETRAN","\\bIPVA\\b","LICENCIAMENTO","\\bCARRO\\b"]],
    ["Família",["GORETTI","\\bESCOLA","CRECHE","MENSALIDADE ESCOLAR","\\bCAUA\\b","PENSAO"]],
    ["Comer fora",["99FOOD","IFOOD","UBER EATS","RESTAURANTE","LANCHONETE","LANCHE","PADARIA",
      "\\bPAO DE","PIZZ","BURGER","BURGUER","FILIALBK","ARCOS DOURADOS","MCDONALD","MADERO",
      "OUTBACK","GRILETTO","OFNER","ACAI","SUBWAY","STARBUCKS","\\bCAFE","CHURRASCARIA",
      "TEMAKERIA","SUSHI","\\bBAR\\b","CERVEJ","CHOPP","TRADICAO","INOVAMACHINES","CORIFEU",
      "COMERCIO DE ALIM","COMERCIO DE BEBI","DOCERIA","SORVET","CACAU SHOW","STARCHICKEN",
      "PICANHA","GASTRO"]],
    ["Transporte",["\\bUBER\\b","99APP","99 APP","99 TAXI","\\bMETRO\\b","SPTRANS","BILHETE UNICO",
      "\\bCPTM\\b"]],
    ["Assinaturas",["SPOTIFY","YOUTUBE","NETFLIX","DISNEY","AMAZONPRIME","AMAZON PRIME","PRIME VIDEO",
      "\\bCLAUDE\\b","ANTHROPIC","OPENAI","CHATGPT","WELLHUB","GYMPASS","\\bHBO","GLOBOPLAY",
      "DEEZER","APPLE COM","ICLOUD","GOOGLE ONE","PARAMOUNT","CRUNCHYROLL","XBOX",
      "PLAYSTATION NETWORK","SMARTFIT","ACADEMIA"]],
    ["Viagem e lazer",["AIRBNB","BOOKING","HOTEL","POUSADA","DECOLAR","\\bLATAM\\b","\\bGOL\\b",
      "\\bAZUL\\b","MILHAS","CINEMA","CINEMARK","INGRESSO","PLAYLAND","PARQUE","TEATRO","SYMPLA",
      "\\bMUSEU","BOLICHE","VIAGEM"]],
    ["Cuidados pessoais",["BARBEARIA","BARBEIRO","\\bSALAO\\b","CABELEIREIR","MANICURE","PERFUMARIA",
      "BOTICARIO","NATURA","SEPHORA","\\bCORTE\\b"]],
    ["Tarifas e juros",["\\bLIS\\b","JUROS","TARIFA","ANUIDADE","ENCARGO","\\bMULTA\\b",
      "CHEQUE ESPECIAL","ROTATIVO","\\bIOF\\b"]],
    ["Dia a dia (C6)",["CARTAO C6","\\bC6\\b","ENVELOPE","DIA A DIA"]],
    ["Compras",["MERCADOLIVRE","MERCADO LIVRE","SHOPEE","SHEIN","AMAZON","ALIEXPRESS","ALIPAY",
      "MAGALU","MAGAZINE","SODIMAC","LEROY","TELHA NORTE","UTILIDADES","TINTAS","SAMSUNG","KABUM",
      "CASAS BAHIA","RENNER","RIACHUELO","DECATHLON","CENTAURO","\\bLOJAS?\\b","PLAYSTATION",
      "\\bPLAY ?5\\b","NOTEBOOK","SHOPPING","\\bSHOP\\b","PAPELARIA","FANTASIA","PRESENTE",
      "MOVEIS","\\bJBL\\b","\\bGTA\\b","CHURRASQUEIRA","ANTECIPA PARCELAS"]],
  ];
}

/** Categoria só pelas regras. As regexes compilam uma vez (cache na função). */
function categoriaPorRegra(texto){
  const n=normalize(texto);
  if(!n) return "";
  if(!categoriaPorRegra._re){
    categoriaPorRegra._re=regrasCategoria().map(([cat,ps])=>[cat,ps.map(p=>new RegExp(p))]);
  }
  for(const[cat,res] of categoriaPorRegra._re){
    if(res.some(re=>re.test(n))) return cat;
  }
  return "";
}

/**
 * A categoria de um gasto, nesta precedência:
 *   1. o dicionário (entrada com coluna Categoria) — a correção do usuário vence;
 *   2. a regra, pela descrição;
 *   3. a regra, pelo texto extra (a obs que o usuário escreveu: "Gasolina",
 *      "Mercado"), só quando a descrição não disse nada.
 * Categoria que não existe em CATEGORIAS (digitada errado na planilha) é
 * ignorada, para não criar um balde fantasma fora dos três grupos.
 */
function categoriaDe(texto,dict,extra){
  const comCat=(dict||[]).filter(d=>d.categoria&&CATEGORIAS[d.categoria]);
  const hit=matchDict(texto,comCat);
  if(hit) return{categoria:hit.categoria,fonte:"dicionario"};
  const r=categoriaPorRegra(texto);
  if(r) return{categoria:r,fonte:"regra"};
  const o=extra?categoriaPorRegra(extra):"";
  if(o) return{categoria:o,fonte:"obs"};
  return{categoria:"",fonte:""};
}

/**
 * Quanto do mês tem categoria, POR VALOR (é o valor que pesa na divisão
 * 40/30/30, não a contagem de linhas).
 *
 * `linhas`: [{texto, extra, valor, categoria?}] já na parte da pessoa.
 * `categoria` preenchida força (investimento lançado na aba Investimentos é
 * investimento, diga o texto o que disser). Estorno conta pelo módulo.
 */
function coberturaCategorias(linhas,dict){
  let total=0,comCategoria=0;
  const sem={};
  (linhas||[]).forEach(l=>{
    const v=Math.abs(Number(l.valor)||0);
    if(!v) return;
    total+=v;
    const c=l.categoria||categoriaDe(l.texto,dict,l.extra).categoria;
    if(c){ comCategoria+=v; return; }
    const k=String(l.texto||"").trim()||"(sem descrição)";
    if(!sem[k]) sem[k]={texto:k,valor:0,n:0};
    sem[k].valor+=v; sem[k].n++;
  });
  return{
    total,comCategoria,
    pct:total?comCategoria/total:1,
    semCategoria:Object.values(sem).sort((a,b)=>b.valor-a.valor),
  };
}

// ── Metas do orçamento (épico Metas e Reserva, H2) ───────────────────────────
// Aba METAS: tipo | chave | valor | mes_inicio | mes_fim | obs. Escrita pelo app,
// criada pelo garantirAbas(). NENHUM valor mora no código (repo público).
//
// Semântica da REGRA: NEC e DES são TETOS (no máximo X% da renda) e INV é PISO
// (no mínimo X%). Por isso a soma não precisa dar 100 — o que sobra é folga.
// Só soma acima de 100 é plano impossível.
const TIPOS_META={
  REGRA:{rotulo:"Regra do mês (%)",chaves:["NEC","DES","INV"]},
  TETO:{rotulo:"Teto por categoria (R$)",chaves:null},   // chave = categoria
  APORTE:{rotulo:"Aporte do mês (R$)",chaves:["MENSAL"]},
  META:{rotulo:"Meta de saldo (R$)",chaves:["RESERVA"]},
  // A política de investimento (E3-H3). Os valores são %, e ZERO vale: "BOLSA 0
  // a partir de março" é uma vigência, assim como "PRIORIDADE 0" desliga a
  // prioridade. Só a BANDA precisa ser maior que zero.
  ALOC:{rotulo:"Alocação alvo (%)",chaves:null},          // chave: chaveAlocValida
  BANDA:{rotulo:"Banda de tolerância (p.p.)",chaves:null}, // chave: a do ALOC, ou PADRAO
  PRIORIDADE:{rotulo:"Prioridade no aporte (%)",chaves:null}, // chave: a de uma META
  PISO:{rotulo:"Piso em zona de compra (%)",chaves:["CRIPTO"]},
  FORA:{rotulo:"Caixa fora da alocação (1 fora, 0 dentro)",chaves:null}, // chave: nome da caixa
  INCLINACAO:{rotulo:"Inclinação pela zona (p.p.)",chaves:["CRIPTO"]},     // E3-H5
  // E3-H8: os avisos no Telegram, editados em Cadastros › Avisos. Zero desliga.
  AVISO:{rotulo:"Aviso no Telegram",chaves:["COMPRAS","FALHA","ZONA","QUEDA"]},
};
/**
 * A soma de cada nível da alocação que tem alguma chave: as classes e o que
 * fica dentro da cripto. MODO/DEFI é uma fatia só (o resto é spot), não soma.
 */
function somasAloc(aloc){
  const out=[];
  const cls=Object.keys(aloc||{}).filter(k=>CLASSES_ALOC.includes(k));
  if(cls.length) out.push({nivel:"por classe",soma:+cls.reduce((s,k)=>s+aloc[k],0).toFixed(2)});
  const atv=Object.keys(aloc||{}).filter(k=>k.startsWith("CRIPTO/"));
  if(atv.length) out.push({nivel:"dentro da cripto",soma:+atv.reduce((s,k)=>s+aloc[k],0).toFixed(2)});
  return out;
}
/** Os tipos da política: percentuais, e não reais. */
const TIPOS_POLITICA=["ALOC","BANDA","PRIORIDADE","PISO","FORA","INCLINACAO"];
const TIPOS_PCT=["REGRA","ALOC","PRIORIDADE","PISO"];

// As classes que a alocação divide (a Reserva fica fora: ela tem META e PRIORIDADE).
const CLASSES_ALOC=["RF","CRIPTO","BOLSA","OUTRO"];
/**
 * Uma chave de ALOC: uma classe (RF, CRIPTO, BOLSA, OUTRO), um ativo dentro da
 * cripto (CRIPTO/BTC, CRIPTO/SOL...; CRIPTO/OUTRAS junta o que não tiver chave
 * própria) ou o modo (MODO/DEFI: quanto da cripto em DeFi; o resto é spot).
 */
function chaveAlocValida(k){
  const s=String(k||"").toUpperCase();
  return CLASSES_ALOC.includes(s)||/^CRIPTO\/[A-Z0-9.]{2,15}$/.test(s)||s==="MODO/DEFI";
}

/**
 * Mês de uma célula de METAS, tolerante ao que o Sheets faz com data digitada à
 * mão: "2027-04", "2027-04-01", "01/04/2027", "04/2027". Vazio é vazio (sem
 * limite). O que não for reconhecido volta INTACTO, para avisosMetas() apontar
 * — virar "" em silêncio transformaria um erro de digitação em "vale sempre".
 */
function parseMesMeta(v){
  const s=String(v==null?"":v).trim();
  if(!s) return "";
  let m=s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if(m) return mesValido(+m[1],+m[2])||s;
  m=s.match(/^(?:\d{1,2}\/)?(\d{1,2})\/(\d{4})$/);
  if(m) return mesValido(+m[2],+m[1])||s;
  return s;
}
function mesValido(ano,mes){return mes>=1&&mes<=12&&ano>=2000?`${ano}-${String(mes).padStart(2,"0")}`:"";}
const ehMesKey=s=>/^\d{4}-\d{2}$/.test(String(s||""));

function rowToMeta(row){
  return{
    id:uid(),
    tipo:String(row[0]||"").trim().toUpperCase(),
    chave:String(row[1]||"").trim(),
    valor:parseBRL(String(row[2]??"").replace("%","")),
    mesInicio:parseMesMeta(row[3]),
    mesFim:parseMesMeta(row[4]),
    obs:String(row[5]||""),
  };
}
function metaToRow(m){return[m.tipo,m.chave,String(Number(m.valor)||0),m.mesInicio||"",m.mesFim||"",m.obs||""];}

/** A linha vale no mês? Vazio = sem limite daquele lado. Mês ilegível = não vale. */
function metaValeEm(m,mesRef){
  if(m.mesInicio&&!ehMesKey(m.mesInicio)) return false;
  if(m.mesFim&&!ehMesKey(m.mesFim)) return false;
  return(!m.mesInicio||m.mesInicio<=mesRef)&&(!m.mesFim||mesRef<=m.mesFim);
}

/**
 * O plano em vigor num mês.
 *
 * Para cada tipo+chave vale a linha de `mes_inicio` MAIS RECENTE que já começou
 * (e não terminou). É o que faz uma fase nova substituir a anterior sem
 * precisar fechar a antiga: "APORTE 2.000 desde jan" e "APORTE 2.500 desde mar"
 * dão 2.000 em fevereiro e 2.500 em março. Empate de início: vence a última
 * linha da aba, que é a mais recente digitada.
 */
function metasVigentes(metas,mesRef){
  const escolhida={};
  (metas||[]).forEach(m=>{
    if(!TIPOS_META[m.tipo]||!m.chave||!metaValeEm(m,mesRef)) return;
    const k=m.tipo+"|"+m.chave;
    const atual=escolhida[k];
    if(!atual||(m.mesInicio||"")>=(atual.mesInicio||"")) escolhida[k]=m;
  });
  const out={regra:{},tetos:{},aporte:null,metas:{},aloc:{},banda:{},prioridade:{},piso:{},fora:[],inclinacao:{}};
  Object.values(escolhida).forEach(m=>{
    const K=m.chave.toUpperCase();
    if(m.tipo==="REGRA") out.regra[m.chave]=m.valor;
    else if(m.tipo==="TETO") out.tetos[m.chave]=m.valor;
    else if(m.tipo==="APORTE") out.aporte={valor:m.valor,desde:m.mesInicio,ate:m.mesFim,obs:m.obs};
    else if(m.tipo==="META") out.metas[m.chave]=m.valor;
    else if(m.tipo==="ALOC") out.aloc[K]=m.valor;
    else if(m.tipo==="BANDA") out.banda[K]=m.valor;
    else if(m.tipo==="PRIORIDADE") out.prioridade[K]=m.valor;
    else if(m.tipo==="PISO") out.piso[K]=m.valor;
    else if(m.tipo==="FORA"&&m.valor>0) out.fora.push(m.chave);
    else if(m.tipo==="INCLINACAO") out.inclinacao[K]=m.valor;
  });
  return out;
}

/**
 * O que está errado na aba, em português, para aparecer no editor. Não bloqueia
 * nada: linha inválida simplesmente não entra no plano (metasVigentes a pula).
 */
function avisosMetas(metas){
  const av=[];
  (metas||[]).forEach((m,i)=>{
    const n=`Linha ${i+1}`;
    const tipo=TIPOS_META[m.tipo];
    if(!tipo){ av.push(`${n}: tipo "${m.tipo||"(vazio)"}" não existe.`); return; }
    if(tipo.chaves&&!tipo.chaves.includes(m.chave)) av.push(`${n}: ${m.tipo} aceita só ${tipo.chaves.join(", ")}.`);
    if(m.tipo==="TETO"&&!CATEGORIAS[m.chave]) av.push(`${n}: categoria "${m.chave||"(vazia)"}" não existe.`);
    if(m.mesInicio&&!ehMesKey(m.mesInicio)) av.push(`${n}: mês inicial "${m.mesInicio}" ilegível (use 2027-04).`);
    if(m.mesFim&&!ehMesKey(m.mesFim)) av.push(`${n}: mês final "${m.mesFim}" ilegível (use 2027-04).`);
    if(ehMesKey(m.mesInicio)&&ehMesKey(m.mesFim)&&m.mesFim<m.mesInicio) av.push(`${n}: termina antes de começar.`);
    const v=Number(m.valor);
    if((TIPOS_POLITICA.includes(m.tipo)&&m.tipo!=="BANDA")||m.tipo==="AVISO"){
      if(!(v>=0)) av.push(`${n}: valor não pode ser negativo.`);
    }else if(!(v>0)) av.push(`${n}: valor precisa ser maior que zero.`);
    if(TIPOS_PCT.includes(m.tipo)&&v>100) av.push(`${n}: ${v}% passa de 100%.`);
    if(m.tipo==="ALOC"&&!chaveAlocValida(m.chave))
      av.push(`${n}: ALOC "${m.chave||"(vazia)"}" não existe (use RF, CRIPTO, BOLSA, OUTRO, CRIPTO/BTC, MODO/DEFI…).`);
    if(m.tipo==="BANDA"&&!(chaveAlocValida(m.chave)||m.chave.toUpperCase()==="PADRAO"))
      av.push(`${n}: BANDA "${m.chave||"(vazia)"}" precisa ser uma chave de ALOC ou PADRAO.`);
    if(m.tipo==="PRIORIDADE"&&!(metas||[]).some(x=>x.tipo==="META"&&normalize(x.chave)===normalize(m.chave)))
      av.push(`${n}: PRIORIDADE "${m.chave||"(vazia)"}" sem META com essa chave: ela só vale enquanto a caixa está abaixo da meta.`);
    if(m.tipo==="FORA"&&!String(m.chave||"").trim()) av.push(`${n}: FORA precisa do nome da caixa.`);
  });
  // A alocação soma 100 em cada nível, conferida nos meses em que ela muda.
  const iniAloc=[...new Set((metas||[]).filter(m=>m.tipo==="ALOC"&&ehMesKey(m.mesInicio)).map(m=>m.mesInicio))].sort();
  iniAloc.forEach(mes=>{
    somasAloc(metasVigentes(metas,mes).aloc).forEach(s=>{
      if(Math.abs(s.soma-100)>0.01) av.push(`Alocação ${s.nivel} a partir de ${mes}: soma ${s.soma}%, e precisa dar 100%.`);
    });
  });
  // A regra só é checada nos meses em que ela muda — é onde um erro aparece.
  const inicios=[...new Set((metas||[]).filter(m=>m.tipo==="REGRA"&&ehMesKey(m.mesInicio)).map(m=>m.mesInicio))].sort();
  inicios.forEach(mes=>{
    const r=metasVigentes(metas,mes).regra;
    const soma=(r.NEC||0)+(r.DES||0)+(r.INV||0);
    if(soma>100) av.push(`Regra a partir de ${mes}: ${soma}% passa de 100%.`);
  });
  return av;
}

/**
 * O histórico de um item do plano (tipo + chave), do mais novo ao mais
 * antigo, cada vigência com o mês em que deixa de valer (`ate`): o fim
 * escrito na linha ou o mês anterior ao começo da seguinte, o que vier antes.
 */
function vigenciasDe(metas,tipo,chave){
  const rows=(metas||[]).filter(m=>m.tipo===tipo&&m.chave===chave)
    .sort((a,b)=>(b.mesInicio||"").localeCompare(a.mesInicio||""));
  return rows.map((m,i)=>{
    const seguinte=i>0&&ehMesKey(rows[i-1].mesInicio)?mesAnterior(rows[i-1].mesInicio):"";
    const ate=[m.mesFim,seguinte].filter(ehMesKey).sort()[0]||"";
    return{...m,ate};
  });
}

/**
 * Grava uma vigência nova. Se já existe uma do mesmo item começando no mesmo
 * mês, ela é corrigida em vez de duplicada: duas linhas iguais na aba
 * deixariam a decisão para "a última linha vence", que ninguém vê na tela.
 */
function gravarVigencia(metas,v,id){
  const lista=metas||[];
  const i=lista.findIndex(m=>m.tipo===v.tipo&&m.chave===v.chave&&m.mesInicio===v.mesInicio);
  if(i>=0) return lista.map((m,j)=>j===i?{...m,valor:v.valor,obs:v.obs||m.obs,mesFim:""}:m);
  return[...lista,{id,tipo:v.tipo,chave:v.chave,valor:v.valor,mesInicio:v.mesInicio,mesFim:"",obs:v.obs||""}];
}

// ── O mês contra o plano (épico Metas e Reserva, H3) ─────────────────────────
// Na regra, necessidade e desejo são TETO e investimento é PISO. É o sentido do
// grupo, não uma fase do plano: vale para qualquer regra que a aba METAS tiver.
const SENTIDO_GRUPO={NEC:"teto",DES:"teto",INV:"piso"};

/**
 * O mês de UMA pessoa contra o plano vigente naquele mês. Pura: recebe as
 * linhas do mês e devolve números — a tela só desenha.
 *
 *   contas  — RENDA_DESPESAS do mês (RENDA e INVESTIMENTO inclusive)
 *   invest  — aba INVESTIMENTOS do mês
 *   cartao  — a MESMA base do checklist: Open Finance (fechada, ou a aberta se o
 *             mês ainda não fechou) + manuais + legado. Pagamento de fatura já
 *             vem fora e estorno vem negativo, abatendo da própria categoria.
 *
 * Tudo entra pela parte da pessoa (`valorDe`), inclusive a renda. Por isso o
 * que outra pessoa devolve — lançado como RENDA no nome dela — não infla a
 * renda de ninguém, e nenhum nome precisa estar escrito aqui.
 *
 * Nada aqui conhece a fase de vida: regra, tetos e aporte vêm de
 * metasVigentes(), e trocar de plano é só uma linha nova na aba METAS.
 */
function calcMetas(entrada){
  const{contas,invest,cartao,dict,metas,mesRef,pessoa}=entrada;
  const num=v=>typeof v==="number"?v:parseBRL(v);
  const linhas=[];
  let renda=0,semDono=0;
  const add=(origem,texto,extra,valor,dono,forcada)=>{
    const v=valorDe(num(valor),dono,pessoa);
    if(!v) return;
    const c=forcada?{categoria:forcada,fonte:"aba"}:categoriaDe(texto,dict,extra);
    linhas.push({origem,texto:String(texto||""),valor:v,categoria:c.categoria,fonte:c.fonte,
      grupo:CATEGORIAS[c.categoria]||""});
  };
  (contas||[]).forEach(r=>{
    if(r.tipo==="RENDA"){ renda+=valorDe(num(r.valor),r.dono,pessoa); return; }
    // O que a aba diz que é investimento é investimento, diga o texto o que disser.
    add("CONTA",r.transacao,r.obs,r.valor,r.dono,r.tipo==="INVESTIMENTO"?"Investimento":"");
  });
  (invest||[]).forEach(r=>add("INVEST",r.descricao,r.obs,r.valor,r.dono,"Investimento"));
  (cartao||[]).forEach(r=>{
    // Defensivo: a base do checklist já vem sem eles, mas a conta não pode
    // depender disso — pagamento de fatura dentro do total já custou caro.
    if(r.ignorada||r.natureza==="PAGAMENTO") return;
    // Sem dono não é de ninguém, como no checklist. Conta para a tela avisar.
    if(!r.dono){ semDono+=num(r.valor); return; }
    add("CARTAO",r.nome,r.obs,r.valor,r.dono,"");
  });

  const vig=metasVigentes(metas,mesRef);
  const porCat={};
  linhas.forEach(l=>{
    const k=l.categoria;
    if(!porCat[k]) porCat[k]={categoria:k,grupo:l.grupo,valor:0,n:0};
    porCat[k].valor+=l.valor; porCat[k].n++;
  });
  // Categoria com teto aparece mesmo sem gasto: "R$ 0 de 700" também informa.
  Object.keys(vig.tetos).forEach(c=>{
    if(CATEGORIAS[c]&&!porCat[c]) porCat[c]={categoria:c,grupo:CATEGORIAS[c],valor:0,n:0};
  });
  const ordemGrupo=Object.keys(GRUPOS);
  const categorias=Object.values(porCat).filter(c=>c.categoria).map(c=>{
    const teto=vig.tetos[c.categoria]??null;
    return{...c,teto,usoTeto:teto?c.valor/teto:null,estourou:teto!=null&&c.valor>teto+0.005};
  }).sort((a,b)=>ordemGrupo.indexOf(a.grupo)-ordemGrupo.indexOf(b.grupo)||b.valor-a.valor);

  const total=linhas.reduce((a,l)=>a+l.valor,0);
  const grupos={};
  ordemGrupo.forEach(g=>{
    const valor=categorias.filter(c=>c.grupo===g).reduce((a,c)=>a+c.valor,0);
    const meta=vig.regra[g]??null;
    const sentido=SENTIDO_GRUPO[g];
    const pct=renda>0?valor/renda*100:null;
    const ok=meta==null||pct==null?null:sentido==="teto"?pct<=meta+1e-9:pct>=meta-1e-9;
    grupos[g]={valor,pct,meta,sentido,ok,limite:meta!=null&&renda>0?renda*meta/100:null};
  });
  const semCategoria=linhas.filter(l=>!l.categoria);
  const aporte=vig.aporte?{
    planejado:vig.aporte.valor,desde:vig.aporte.desde,
    realizado:grupos.INV.valor,feito:grupos.INV.valor>=vig.aporte.valor-0.005,
  }:null;
  return{
    renda,total,sobra:renda-total,linhas,categorias,grupos,aporte,
    semCategoria:{valor:semCategoria.reduce((a,l)=>a+l.valor,0),n:semCategoria.length,linhas:semCategoria},
    estouros:categorias.filter(c=>c.estourou),
    semDono,
    metaReserva:vig.metas.RESERVA??null,
    temPlano:Object.keys(vig.regra).length>0,
  };
}

/**
 * A base do cartão de UM mês, a mesma que o checklist, o plano e o futuro usam:
 * a fatura fechada; ou a aberta, se o mês ainda não tem nenhuma transação
 * fechada; mais os manuais e as linhas antigas do CSV. Sem pagamento de fatura
 * e sem ignorada.
 *
 * Existe como função para o mês aberto e os meses passados (o "mês a mês" do
 * Plano) saírem da MESMA conta. Se o passado fosse calculado por outro
 * caminho, o ponto de dezembro no gráfico poderia discordar de dezembro na tela.
 */
function baseCartaoDoMes(e){
  const{transacoes,ajustes,dict,cartoes,mesRef,manual,fatura}=e;
  const limpo={mesRef,mostrarIgnoradas:false,mostrarPagamentos:false};
  const fechada=mergeFatura(transacoes,ajustes,dict,cartoes,{...limpo,status:"POSTED"});
  const aberta=mergeFatura(transacoes,ajustes,dict,cartoes,{...limpo,status:"PENDING"});
  const emAberto=fechada.length===0&&aberta.length>0;
  const legado=(fatura||[]).map(r=>({...r,origem:"LEGADO",natureza:"COMPRA",ignorada:false,
    cartao:r.cartao||"Outros"}));
  const of=emAberto?aberta:fechada;
  return{fechada,aberta,emAberto,of,legado,linhas:[...of,...(manual||[]),...legado]};
}

/**
 * Os meses do gráfico "mês a mês": os que têm algum dado, até o mês aberto
 * (o futuro não tem gasto para julgar), os `n` mais recentes.
 */
function mesesDaSerie(meses,mesRef,n){
  return[...new Set([...(meses||[]),mesRef])].filter(m=>ehMesKey(m)&&m<=mesRef).sort().slice(-n);
}

/** Um ponto do gráfico: a porcentagem da renda de cada grupo e a meta daquele mês. */
function pontoDoPlano(p,mesRef){
  const o={mesRef,renda:p.renda};
  Object.keys(GRUPOS).forEach(g=>{o[g]=p.grupos[g].pct;o["meta"+g]=p.grupos[g].meta;});
  return o;
}

/**
 * O primeiro mês, depois de `mesRef`, em que uma regra começa. É o que a tela
 * diz quando o mês aberto ainda não tem regra: "a regra cadastrada começa em
 * jan/27" informa; "nenhuma regra" sugeriria que falta cadastrar.
 */
function proximaRegra(metas,mesRef){
  const ini=(metas||[]).filter(m=>m.tipo==="REGRA"&&ehMesKey(m.mesInicio)&&m.mesInicio>mesRef)
    .map(m=>m.mesInicio).sort();
  return ini[0]||null;
}

// ── O mês contado (épico E2) ──────────────────────────────────────────────────
// Funções puras que as telas Mês, Pagar e Futuro leem. Ficam fora do App para
// o qa-app.cjs poder executá-las, e para cada número ter UMA origem só.

/** Real sem centavos, para número grande de leitura rápida ("R$ 2.976"). */
function fmtBRL0(v){
  const n=Math.round(Number(v)||0);
  return(n<0?"−":"")+"R$ "+Math.abs(n).toLocaleString("pt-BR");
}

/** "(÷2)" para quem divide a conta; nada para quem paga sozinho. */
function rotuloRateio(dono){
  const n=participantes(dono).length;
  return n>1?`(÷${n})`:undefined;
}

/**
 * As seções do checklist de uma pessoa: Investimentos → Contas → um bloco por
 * cartão com Fixos, Parcelados e Variáveis agrupados.
 *
 * É a fonte ÚNICA das linhas E do progresso. Se saíssem de lugares diferentes,
 * "8 de 12 pagos" poderia discordar do que está na tela — e agora o progresso
 * aparece também na tela Mês. Recebe o que `calcChecklist` devolve.
 *
 * A chave do grupo leva o mês: sem ele, marcar "Fixos" em agosto deixava
 * setembro já marcado ao trocar de mês.
 */
function secoesDaPessoa(ck,pessoa,mesRef){
  const secs=[];
  const meus=lista=>lista.filter(r=>valorDe(r.valor,r.dono,pessoa)>0);
  const linha=(secao,r,label)=>({chave:chavePago(mesRef,secao,r),label,
    valor:valorDe(r.valor,r.dono,pessoa),sub:rotuloRateio(r.dono)});

  const inv=meus(ck.invList).map(r=>linha("INV",r,r.descricao||r.transacao));
  if(inv.length) secs.push({titulo:"Investimentos",itens:inv});
  const ct=meus(ck.contasList).map(r=>linha("CONTA",r,r.transacao));
  if(ct.length) secs.push({titulo:"Contas",itens:ct});

  ck.totalFaturaCartoes.forEach(({nome,fixos,parcelados,variaveis})=>{
    const grupos=[
      {slug:"fixos",label:"Fixos",rows:fixos},
      {slug:"parc",label:"Parcelados",rows:parcelados},
      {slug:"var",label:"Variáveis",rows:variaveis},
    ].map(g=>{
      const rows=meus(g.rows);
      if(!rows.length) return null;
      return{chave:chaveGrupo(mesRef,nome,pessoa,g.slug),label:g.label,cartao:nome,
        valor:rows.reduce((a,r)=>a+valorDe(r.valor,r.dono,pessoa),0),rows};
    }).filter(Boolean);
    if(grupos.length) secs.push({titulo:nome,cartao:true,itens:grupos});
  });
  return secs;
}

/** Quantos itens já foram pagos e quanto falta, sobre as seções acima. */
function progressoDaPessoa(secs,pagoDoMes){
  const itens=secs.flatMap(s=>s.itens);
  const pendentes=itens.filter(i=>!pagoDoMes[i.chave]);
  const pagos=itens.length-pendentes.length;
  return{total:itens.length,pagos,
    falta:pendentes.reduce((a,i)=>a+i.valor,0),
    valorTotal:itens.reduce((a,i)=>a+i.valor,0),
    pct:itens.length?Math.round(pagos/itens.length*100):0};
}

/** Identidade de um gasto recorrente: a origem e o texto normalizado. */
function chaveRecorrente(origem,texto){
  return `${origem}|${normalize(texto)}`;
}

/**
 * Os recorrentes que o usuário encerrou: {chave: "AAAA-MM"}, o primeiro mês
 * em que deixam de ser projetados.
 *
 * Moram no OF_AJUSTES (tipo REC, ref_id = chaveRecorrente, mês em
 * mes_ref_override) porque são uma DECISÃO do usuário, como o dono de uma
 * transação: têm que durar entre syncs, e a aba já é do app. Nenhuma coluna
 * nova. A limpeza de histórico do Apps Script só poda ajuste TX órfão, então
 * não toca nestes.
 */
function encerradosDe(ajustes){
  const out={};
  Object.values(ajustes||{}).forEach(a=>{
    if(a.tipo==="REC"&&a.refId&&ehMesKey(a.mesRefOverride)) out[a.refId]=a.mesRefOverride;
  });
  return out;
}

// ── A linha do tempo (tela Futuro) ────────────────────────────────────────────
// O que compõe um mês, na ordem em que a tela mostra. "Dia a dia" é o que muda
// todo mês: mercado, combustível, compra avulsa.
const TIPOS_TEMPO=[{id:"CONTA",l:"Contas"},{id:"ASSIN",l:"Assinaturas"},{id:"PARC",l:"Parcelas"},{id:"DIA",l:"Dia a dia"},{id:"INV",l:"Investimento"}];
// Categoria de consumo nunca é assinatura, mesmo classificada como RECORRENTE no
// dicionário: o mercado se repete, mas o valor e o número de idas mudam. Ela é
// prevista pela média, junto com o resto do dia a dia.
const CONSUMO=["Mercado","Combustível","Transporte","Comer fora"];

/** "Playstation 5 (14/21)" → {base:"Playstation 5",num:14,total:21}; sem sufixo, null. */
function parcelaNoTexto(texto){
  const m=String(texto||"").match(/^(.*?)[\s(]*(\d{1,2})\s*\/\s*(\d{1,2})\)?\s*$/);
  if(!m) return null;
  const num=parseInt(m[2],10),total=parseInt(m[3],10);
  if(!(total>1)||!(num>=1)||num>total) return null;
  return{base:m[1].trim(),num,total};
}

/**
 * Quanto do ciclo da fatura de `mesRef` ainda está por vir: 1 antes de abrir, 0
 * depois de fechar. É a fração da média do dia a dia que ainda deve cair.
 */
function cicloRestante(mesRef,diaFech,hojeISO){
  if(!(diaFech>=1&&diaFech<=31)) return hojeISO.slice(0,7)>=mesRef?0:1;
  const ms=k=>{const{ano,mesIdx}=mesPartes(k);
    return Date.UTC(ano,mesIdx,Math.min(diaFech,new Date(Date.UTC(ano,mesIdx+1,0)).getUTCDate()));};
  const ini=ms(mesAnterior(mesRef)),fim=ms(mesRef),hj=Date.parse(hojeISO+"T00:00:00Z");
  return Math.max(0,Math.min(1,(fim-hj)/(fim-ini)));
}

/**
 * Os meses de antes, o de agora e os de depois, na parte da pessoa, com cada
 * linha marcada pelo quanto se pode confiar nela:
 *
 *   real   já caiu: está na fatura, ou a conta já foi marcada como paga
 *   certo  ainda não caiu, mas o valor existe: parcela contratada ou conta já
 *          lançada no mês
 *   est    estimativa: assinatura e conta fixa que se repetem, a média do dia a
 *          dia e o aporte planejado
 *
 * "Agora" é o mês da fatura que ainda se vai pagar (mesAtualKey), NÃO o mês do
 * seletor: a pergunta da tela é sobre hoje. O total de um mês passado é o mesmo
 * do calcMetas, linha por linha, então a tela Mês e esta nunca discordam.
 *
 * entrada: {hojeISO,agora,antes,depois,pessoa,dadosDe(m),transacoes,ajustes,
 *           dict,cartoes,metas,encerrados,pago}
 */
function linhaDoTempo(entrada){
  const{hojeISO,agora,antes,depois,pessoa,dadosDe,transacoes,ajustes,dict,cartoes,metas}=entrada;
  const encerrados=entrada.encerrados||{},pago=entrada.pago||{};
  const num=v=>typeof v==="number"?v:parseBRL(v);
  const diaFech=diaDoCartao(cartoes,"fechamento");
  const chaves=[agora];
  for(let i=0;i<antes;i++) chaves.unshift(mesAnterior(chaves[0]));
  for(let i=0;i<depois;i++) chaves.push(mesProximo(chaves[chaves.length-1]));

  // 1. As linhas que existem em cada mês (lançadas ou vindas do banco).
  const cru={};
  chaves.forEach(m=>{
    const d=dadosDe(m);
    const bc=baseCartaoDoMes({transacoes,ajustes,dict,cartoes,mesRef:m,manual:d.manual,fatura:d.fatura});
    cru[m]={contas:d.contas||[],invest:d.investimentos||[],
      cartao:bc.linhas.filter(r=>!r.ignorada&&r.natureza!=="PAGAMENTO")};
  });
  const ehParcela=r=>r.parcelaTotal>1||r.parcelas==="PARCELADO";

  // 2. Quem é assinatura: recorrente do cartão que não é consumo e que, na
  //    maioria dos meses em que aparece, é UMA cobrança só.
  const vistos={};
  chaves.filter(m=>m<=agora).forEach(m=>cru[m].cartao.forEach(r=>{
    if(!r.dono||ehParcela(r)||r.parcelas!=="RECORRENTE"||num(r.valor)<=0||!valorDe(num(r.valor),r.dono,pessoa)) return;
    const k=chaveRecorrente("CARTAO",r.nome);
    if(!vistos[k]) vistos[k]={chave:k,origem:"CARTAO",texto:r.nome,meses:{},
      categoria:categoriaDe(r.nome,dict,r.obs).categoria};
    const v=vistos[k];
    v.meses[m]=(v.meses[m]||0)+1;
    // O valor que vale é o da cobrança mais recente: assinatura reajusta.
    if(!v.ref||m>v.ref.m||(m===v.ref.m&&chaveData(r.data)>=v.ref.d))
      v.ref={m,d:chaveData(r.data),valor:valorDe(num(r.valor),r.dono,pessoa),dono:r.dono};
  }));
  const recentes=chaves.filter(m=>m<=agora).slice(-4);
  const assin={};
  Object.values(vistos).forEach(v=>{
    if(CONSUMO.includes(v.categoria)) return;
    const ms=Object.keys(v.meses);
    if(ms.filter(m=>v.meses[m]===1).length*2<=ms.length) return;
    const naJanela=ms.filter(m=>recentes.includes(m));
    // Uma vez só, e não foi agora há pouco: gasto avulso, não assinatura.
    if(ms.length<2&&v.ref.m<mesAnterior(agora)) return;
    assin[v.chave]={chave:v.chave,origem:"CARTAO",texto:v.texto,categoria:v.categoria,dono:v.ref.dono,
      valor:v.ref.valor,quando:v.ref.m+v.ref.d,cel:{},
      // Ativa: cobrada agora, no mês anterior, ou em
      // dois dos últimos quatro meses.
      ativa:v.ref.m>=mesAnterior(agora)||naJanela.length>=2};
  });

  const itens={},semDono={};
  chaves.forEach(m=>{itens[m]=[];semDono[m]={n:0,valor:0};});
  const add=(m,tipo,estado,texto,valor,extra)=>{
    if(valor) itens[m].push({tipo,estado,texto:String(texto||"(sem descrição)"),valor,...extra});
  };

  // 3. O que já existe.
  const digitadas={};   // parcelas lançadas à mão, por compra
  const anota=(m,origem,texto,r,cartao,estado)=>{
    const p=parcelaNoTexto(texto);
    if(!p) return;
    const k=`MANUAL|${origem}|${normalize(p.base)}|${p.total}`;
    if(!digitadas[k]) digitadas[k]={chave:k,nome:p.base,cartao,total:p.total,parc:[]};
    digitadas[k].parc.push({num:p.num,mesRef:m,valor:num(r.valor),dono:r.dono,estado});
  };
  chaves.forEach(m=>{
    const pg=pago[m]||{};
    const lancado=(secao,r)=>m<agora||pg[chavePago(m,secao,r)]?"real":"certo";
    cru[m].contas.forEach(r=>{
      if(r.tipo==="RENDA") return;
      const estado=lancado("CONTA",r),parc=r.parcelas==="PARCELADO";
      if(parc) anota(m,"CONTA",r.transacao,r,"Conta",estado);
      add(m,r.tipo==="INVESTIMENTO"?"INV":parc?"PARC":"CONTA",estado,r.transacao,
        valorDe(num(r.valor),r.dono,pessoa),{nota:estado==="real"?"":"a pagar"});
    });
    cru[m].invest.forEach(r=>add(m,"INV",lancado("INV",r),r.descricao,valorDe(num(r.valor),r.dono,pessoa),{}));
    cru[m].cartao.forEach(r=>{
      const v=num(r.valor);
      if(!r.dono){ semDono[m].n++; semDono[m].valor+=v; return; }
      const doBanco=r.origem==="OPEN_FINANCE";
      const estado=m<agora||(doBanco?r.status==="POSTED"||(r.data&&r.data<=hojeISO):m===agora)?"real":"certo";
      const k=chaveRecorrente("CARTAO",r.nome);
      const parc=ehParcela(r);
      const tipo=parc?"PARC":assin[k]?"ASSIN":"DIA";
      if(parc&&!doBanco) anota(m,r.cartao||"Cartão",r.nome,r,r.cartao||"Cartão",estado);
      const parte=valorDe(v,r.dono,pessoa);
      if(tipo==="ASSIN"&&parte){
        const c=assin[k].cel[m]||{valor:0,estado};
        assin[k].cel[m]={valor:c.valor+parte,estado};
        // Esta cobrança pode ser mais nova que a de referência: a do passo 2 só
        // olha as classificadas como RECORRENTE.
        const quando=m+chaveData(r.data);
        if(m<=agora&&v>0&&quando>=assin[k].quando){ assin[k].quando=quando; assin[k].valor=parte; }
      }
      const dig=parc&&!doBanco?parcelaNoTexto(r.nome):null;
      add(m,tipo,estado,dig?dig.base:r.nome,parte,{data:r.data,
        nota:dig?`${String(dig.num).padStart(2,"0")}/${String(dig.total).padStart(2,"0")}`:r.parcela||r.cartao||"",
        categoria:tipo==="DIA"?categoriaDe(r.nome,dict,r.obs).categoria:""});
    });
  });

  // 4. Parcelas que faltam. As do banco saem de projetarParcelas; as digitadas
  //    seguem a mesma ideia, a partir da última que o usuário lançou.
  const proj=projetarParcelas(transacoes,ajustes,dict,cartoes,agora,depois+1);
  const parcItens=proj.itens.map(p=>({...p,
    estado:p.mesRef<agora?"real":!p.projetada&&p.data&&p.data<=hojeISO?"real":"certo"}));
  const manualFuturo=Object.values(digitadas).some(c=>c.parc.some(p=>p.mesRef>=agora));
  Object.values(digitadas).forEach(c=>{
    c.parc.sort((a,b)=>a.num-b.num);
    const ult=c.parc[c.parc.length-1];
    c.parc.forEach(p=>parcItens.push({chave:c.chave,nome:c.nome,cartao:c.cartao,total:c.total,...p,projetada:false}));
    // Parou de ser lançada antes de agora enquanto as outras seguiram: acabou.
    if(ult.mesRef<agora&&(manualFuturo||ult.mesRef<mesAnterior(agora))) return;
    let m=ult.mesRef;
    for(let n=ult.num+1;n<=c.total;n++){
      m=mesProximo(m);
      parcItens.push({chave:c.chave,nome:c.nome,cartao:c.cartao,total:c.total,num:n,mesRef:m,
        valor:ult.valor,dono:ult.dono,estado:"certo",projetada:true});
    }
  });
  const compras={};
  parcItens.forEach(p=>{
    if(p.projetada&&itens[p.mesRef]&&p.dono) add(p.mesRef,"PARC","certo",p.nome,valorDe(p.valor,p.dono,pessoa),
      {nota:`${String(p.num).padStart(2,"0")}/${String(p.total).padStart(2,"0")}`});
    const parte=valorDe(p.valor,p.dono,pessoa);
    if(p.dono&&parte<1) return;           // de outra pessoa, ou lançamento simbólico
    const c=compras[p.chave]||(compras[p.chave]={chave:p.chave,nome:p.nome,cartao:p.cartao,total:p.total,
      semDono:!p.dono,dono:p.dono,falta:0,restantes:0,mesFinal:p.mesRef,cel:{},valor:0});
    const v=p.dono?parte:p.valor;
    c.cel[p.mesRef]={num:p.num,valor:v,estado:p.estado};
    if(p.mesRef>c.mesFinal) c.mesFinal=p.mesRef;
    if(p.mesRef>=agora){ c.falta+=v; c.restantes++; c.valor=v; }
  });
  const parcelas=Object.values(compras).filter(c=>c.restantes>0)
    .sort((a,b)=>a.mesFinal===b.mesFinal?b.falta-a.falta:a.mesFinal<b.mesFinal?-1:1);

  // 5. O que se repete e a média do dia a dia.
  const vale=(chave,m)=>!(encerrados[chave]&&m>=encerrados[chave]);
  const fechados=chaves.filter(m=>m<agora&&cru[m].cartao.length).slice(-3);
  const contaFixa=r=>r.tipo==="DESPESA FIXA"&&r.parcelas!=="PARCELADO"&&valorDe(num(r.valor),r.dono,pessoa)>0;
  // Envelope: uma conta fixa de consumo (o "Envelope C6") já é a previsão da
  // categoria dela. O que se gastou nessa categoria antes de o envelope existir
  // não entra na média, senão seria previsto duas vezes.
  const comContas=chaves.filter(m=>m<=agora&&cru[m].contas.some(contaFixa)).pop();
  const envelopes=[...new Set((comContas?cru[comContas].contas.filter(contaFixa):[])
    .map(r=>categoriaDe(r.transacao,dict,r.obs).categoria)
    .filter(c=>c&&(CONSUMO.includes(c)||CATEGORIAS[c]==="DES")))];
  const somaDia=m=>itens[m].filter(x=>x.tipo==="DIA"&&!envelopes.includes(x.categoria)).reduce((a,x)=>a+x.valor,0);
  const mediaDia=fechados.length?Math.max(0,fechados.reduce((a,m)=>a+somaDia(m),0)/fechados.length):0;
  const fixas={};
  let modelo=[],renda=0;
  const meses=chaves.map(m=>{
    const resta=m<agora?0:cicloRestante(m,diaFech,hojeISO);
    const temContas=cru[m].contas.some(r=>r.tipo!=="RENDA");
    if(temContas) modelo=cru[m].contas.filter(contaFixa);
    if(m>=agora){
      if(!temContas) modelo.forEach(r=>{
        if(vale(chaveRecorrente("CONTA",r.transacao),m))
          add(m,"CONTA","est",r.transacao,valorDe(num(r.valor),r.dono,pessoa),{nota:"repete"});
      });
      if(resta>0) Object.values(assin).forEach(a=>{
        if(!a.ativa||a.cel[m]||!vale(a.chave,m)) return;
        a.cel[m]={valor:a.valor,estado:"est"};
        add(m,"ASSIN","est",a.texto,a.valor,{nota:"repete"});
      });
      if(mediaDia*resta>=1) add(m,"DIA","est",resta<1?"O que ainda deve cair até a fatura fechar":"Mercado, combustível, compras…",
        mediaDia*resta,{nota:"média"});
      const plano=metasVigentes(metas,m).aporte;
      const falta=plano?plano.valor-itens[m].filter(x=>x.tipo==="INV").reduce((a,x)=>a+x.valor,0):0;
      if(falta>=1) add(m,"INV","est","Aporte do plano",falta,{nota:"planejado"});
    }
    // As contas fixas de cada mês, para a grade do que se repete.
    (temContas?cru[m].contas.filter(contaFixa):m>=agora?modelo:[]).forEach(r=>{
      const k=chaveRecorrente("CONTA",r.transacao),est=!temContas;
      const v=valorDe(num(r.valor),r.dono,pessoa);
      const f=fixas[k]||(fixas[k]={chave:k,origem:"CONTA",texto:r.transacao,cel:{},ativa:true,
        categoria:categoriaDe(r.transacao,dict,r.obs).categoria});
      f.valor=v; f.dono=r.dono;
      if(est&&!vale(k,m)) return;
      f.cel[m]={valor:(f.cel[m]?.valor||0)+v,
        estado:est?"est":m<agora||(pago[m]||{})[chavePago(m,"CONTA",r)]?"real":"certo"};
    });
    const rendaMes=cru[m].contas.filter(r=>r.tipo==="RENDA").reduce((a,r)=>a+valorDe(num(r.valor),r.dono,pessoa),0);
    if(rendaMes>0) renda=rendaMes;
    const rendaEst=!(rendaMes>0)&&m>=agora;
    const soma=f=>itens[m].filter(f).reduce((a,x)=>a+x.valor,0);
    const tipos={};
    TIPOS_TEMPO.forEach(t=>{tipos[t.id]={total:soma(x=>x.tipo===t.id),est:soma(x=>x.tipo===t.id&&x.estado==="est")};});
    const total=soma(()=>true),rd=rendaEst?renda:rendaMes;
    return{mesRef:m,fase:m<agora?"antes":m===agora?"agora":"depois",resta,
      itens:[...itens[m]].sort((a,b)=>b.valor-a.valor),tipos,total,
      real:soma(x=>x.estado==="real"),certo:soma(x=>x.estado==="certo"),est:soma(x=>x.estado==="est"),
      renda:rd,rendaEst,sobra:rd-total,semDono:semDono[m]};
  });
  const futuras=chaves.filter(m=>m>=agora);
  return{agora,meses,parcelas,mediaDia,mesesMedia:fechados,envelopes,
    repete:[...Object.values(fixas).filter(f=>futuras.some(m=>f.cel[m])||encerrados[f.chave]),
      ...Object.values(assin).filter(a=>a.ativa)].map(r=>({...r,fim:encerrados[r.chave]||""}))
      .sort((a,b)=>b.valor-a.valor)};
}

// ── Investimentos e caixas (épico Metas e Reserva, H5/H6) ─────────────────────
// Os cofrinhos do Itaú chegam como CDBs, um por aplicação, todos com o mesmo
// nome. As três abas são do Apps Script; qual CDB é de qual CAIXA é decisão do
// usuário e mora no OF_AJUSTES (tipo INV, nome da caixa em `apelido`), o mesmo
// mecanismo do apelido de cartão. Nenhuma caixa existe no código: elas nascem
// do que o usuário digita.

// OF_INVESTIMENTOS: investment_id | item_id | nome | tipo | subtipo | saldo |
//   aplicado | taxa | indexador | data_compra | vencimento | status |
//   data_saldo | movimentos_lidos_em | atualizado_em
function rowToInvest(row){
  return{id:row[0]||"",itemId:row[1]||"",nome:row[2]||"",tipo:row[3]||"",subtipo:row[4]||"",
    saldo:parseBRL(row[5]),aplicado:parseBRL(row[6]),
    taxa:String(row[7]??"").trim()===""?null:parseBRL(row[7]),indexador:row[8]||"",
    dataCompra:parseDataFlex(row[9]),vencimento:parseDataFlex(row[10]),
    status:String(row[11]||"").toUpperCase(),dataSaldo:parseDataFlex(row[12])};
}
// OF_INVEST_HIST: mes | investment_id | saldo | aplicado | status | data_saldo | atualizado_em
function rowToInvestHist(row){
  return{mes:parseMesRef(row[0])||"",id:row[1]||"",saldo:parseBRL(row[2]),aplicado:parseBRL(row[3])};
}
// OF_INVEST_MOV: mov_id | investment_id | data | tipo | valor | valor_liquido | ir | iof | atualizado_em
function rowToInvestMov(row){
  return{id:row[0]||"",investId:row[1]||"",data:parseDataFlex(row[2]),
    tipo:String(row[3]||"").toUpperCase(),valor:parseBRL(row[4]),liquido:parseBRL(row[5]),
    ir:parseBRL(row[6]),iof:parseBRL(row[7])};
}

/**
 * Assinatura do último sync do Apps Script: muda quando há dado novo nas abas
 * OF_*. Vazia quando o OF_STATUS não veio (aba ilegível, token recusado): aí
 * não se sabe nada, e quem chama não deve trocar o que está na tela.
 */
function marcaDoSync(status){
  const s=status||{};
  const u=String(s.ultimo_sync||"").trim();
  if(!u) return "";
  return u+"|"+String(s.invest_sync||"").trim()+"|"+String(s.cripto_sync||"").trim()+"|"+String(s.mercado_sync||"").trim();
}

/** A caixa de um CDB, ou "" se o usuário ainda não disse. */
function caixaDoInvest(id,ajustes){
  return String(ajustes?.[chaveAjuste("INV",id)]?.apelido||"").trim();
}

/** Resgatado não é patrimônio: o banco zera o CDB e continua listando. */
function investAtivo(i){return i.saldo>0.005&&i.status!=="TOTAL_WITHDRAWAL";}

/**
 * A meta de saldo de uma caixa é a META cuja chave é o nome dela, sem caixa
 * nem acento: a meta RESERVA vale para a caixa "Reserva". Uma caixa nova com
 * meta é uma linha nova na aba METAS, não código novo.
 */
function metaDaCaixa(nome,metasVig){
  const k=normalize(nome);
  for(const[ch,v] of Object.entries(metasVig||{})) if(normalize(ch)===k) return v;
  return null;
}

/**
 * Os CDBs ativos agrupados por caixa, cada caixa contra a sua meta. Caixa com
 * meta vem primeiro (é o progresso que se acompanha), depois por saldo. O que
 * não tem caixa vai à parte, para a tela pedir uma decisão.
 */
function caixasDe(invest,ajustes,metasVig){
  const mapa={},semCaixa=[];
  let total=0;
  (invest||[]).filter(investAtivo).forEach(i=>{
    total+=i.saldo;
    const nome=caixaDoInvest(i.id,ajustes);
    if(!nome){semCaixa.push(i);return;}
    const k=normalize(nome);
    const c=mapa[k]||(mapa[k]={chave:k,nome,saldo:0,aplicado:0,cdbs:[]});
    c.saldo+=i.saldo;c.aplicado+=i.aplicado;c.cdbs.push(i);
  });
  const caixas=Object.values(mapa).map(c=>{
    const meta=metaDaCaixa(c.nome,metasVig);
    return{...c,rendimento:c.saldo-c.aplicado,meta,
      pct:meta?c.saldo/meta*100:null,falta:meta?Math.max(0,meta-c.saldo):null};
  }).sort((a,b)=>(b.meta!=null)-(a.meta!=null)||b.saldo-a.saldo);
  return{caixas,semCaixa,total,
    totalSemCaixa:semCaixa.reduce((s,i)=>s+i.saldo,0),
    resgatados:(invest||[]).filter(i=>!investAtivo(i)).length};
}

/**
 * Saldo de fim de mês (do CALENDÁRIO) por caixa, do OF_INVEST_HIST. Os CDBs são
 * agrupados pela caixa de HOJE: mudar um CDB de caixa refaz o passado dela,
 * que é a pergunta ("quanto a Reserva tinha em novembro?").
 */
function evolucaoCaixas(hist,ajustes){
  const porMes={};
  (hist||[]).forEach(h=>{
    if(!h.mes) return;
    const m=porMes[h.mes]||(porMes[h.mes]={mes:h.mes,total:0,caixas:{},semCaixa:0});
    m.total+=h.saldo;
    const nome=caixaDoInvest(h.id,ajustes);
    if(!nome){m.semCaixa+=h.saldo;return;}
    const k=normalize(nome);
    m.caixas[k]=(m.caixas[k]||0)+h.saldo;
  });
  return Object.values(porMes).sort((a,b)=>a.mes.localeCompare(b.mes));
}

/**
 * As datas que um mês do app cobre: do dia seguinte ao vencimento anterior até
 * o vencimento. É a mesma âncora do `mesAtualKey` — o mês que o app abre é o
 * da fatura que ainda se vai pagar —, então o aporte do salário do dia 15 e do
 * dia 30 cai no mesmo mês em que o resto do orçamento está. Sem cartão, o mês
 * do calendário.
 */
function periodoDoMes(mesRef,diaVenc){
  const dia=(a,mi,d)=>{
    const ult=new Date(Date.UTC(a,mi+1,0)).getUTCDate();
    return `${mesKey(a,mi)}-${String(Math.min(d,ult)).padStart(2,"0")}`;
  };
  const{ano,mesIdx}=mesPartes(mesRef);
  if(!(diaVenc>=1&&diaVenc<=31)) return{ini:`${mesRef}-01`,fim:dia(ano,mesIdx,31)};
  const ant=mesPartes(mesAnterior(mesRef));
  const d=new Date(dia(ant.ano,ant.mesIdx,diaVenc)+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()+1);
  return{ini:d.toISOString().slice(0,10),fim:dia(ano,mesIdx,diaVenc)};
}

/**
 * O que entrou e saiu dos cofrinhos no período, no total e por caixa. Valor
 * BRUTO nos dois lados: é o que muda o saldo da caixa (o IR e o IOF do resgate
 * já saíram do rendimento). Chave "" = CDB ainda sem caixa.
 */
function movimentosDoPeriodo(mov,ajustes,ini,fim){
  const out={aplicado:0,resgatado:0,caixas:{},itens:[]};
  (mov||[]).forEach(m=>{
    if(!m.data||m.data<ini||m.data>fim) return;
    const ap=m.tipo==="APLICACAO";
    if(!ap&&m.tipo!=="RESGATE") return;
    const nome=caixaDoInvest(m.investId,ajustes);
    const k=nome?normalize(nome):"";
    const c=out.caixas[k]||(out.caixas[k]={aplicado:0,resgatado:0});
    if(ap){out.aplicado+=m.valor;c.aplicado+=m.valor;}
    else{out.resgatado+=m.valor;c.resgatado+=m.valor;}
    out.itens.push({...m,caixa:nome});
  });
  out.itens.sort((a,b)=>b.data.localeCompare(a.data));
  out.liquido=out.aplicado-out.resgatado;
  return out;
}

// ── Cripto: carteiras e saldos (épico E3, H1) ─────────────────────────────────
// Os ENDEREÇOS moram na aba CRIPTO_CARTEIRAS (escrita pelo app, em Cadastros ›
// Carteiras), nunca no código: o repositório é público. O Apps Script lê cada
// endereço na blockchain e grava CR_POSICOES (a foto de agora), CR_PRECOS e
// CR_HIST (um por dia). Ignorar um token de spam é decisão do usuário:
// OF_AJUSTES, tipo TOKEN, ref_id = a chave do token (vale em todas as carteiras).

// Abaixo disto a posição não entra no total: o spam de airdrop vem com preço de
// centavos. O mesmo número de CR_VALOR_MIN_BRL, no Config.gs.
const CR_VALOR_MIN=1;

/** A rede pelo FORMATO do endereço. O mesmo critério do `_redeDoEndereco` (Cripto.gs). */
function redeDoEndereco(a){
  a=String(a||"").trim();
  if(/^0x[0-9a-fA-F]{40}$/.test(a)) return "EVM";
  if(/^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a)) return "BTC";
  if(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return "SOLANA";
  return "";
}
const ROTULO_REDE={SOLANA:"Solana",EVM:"Ethereum · Base · Arbitrum",BTC:"Bitcoin"};
const ROTULO_CHAIN={solana:"Solana",ethereum:"Ethereum",base:"Base",arbitrum:"Arbitrum",bitcoin:"Bitcoin"};

/**
 * O texto colado parece uma frase de recuperação ou uma chave privada? Isso dá
 * acesso aos fundos e nunca pode ir para a planilha. Frase: 12 palavras ou
 * mais. Chave EVM: 0x + 64 hex (o endereço tem 40). Chave Solana: base58 de
 * 64 a 88 caracteres (o endereço tem até 44).
 */
function pareceSegredo(s){
  const t=String(s||"").trim();
  if(t.split(/\s+/).filter(Boolean).length>=12) return true;
  if(/^(0x)?[0-9a-fA-F]{64}$/.test(t)) return true;
  if(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(t)) return true;
  return false;
}

/** A chave de um token, igual à `_crChave` do Apps Script. */
function chaveToken(chain,token){
  const t=String(token||"nativo");
  return `${chain||""}:${/^0x/i.test(t)?t.toLowerCase():t}`;
}

// CRIPTO_CARTEIRAS: endereco | rede | caixa | rotulo | ativa | modo
// modo (E3-H3) é o padrão das posições da carteira: SPOT ou DEFI. Linha antiga,
// sem a coluna, é SPOT.
const MODOS_CRIPTO=["SPOT","DEFI"];
function rowToCarteira(row){
  const endereco=String(row[0]||"").trim();
  const modo=String(row[5]||"").trim().toUpperCase();
  return{id:uid(),endereco,rede:String(row[1]||"").trim().toUpperCase()||redeDoEndereco(endereco),
    caixa:String(row[2]||"").trim(),rotulo:String(row[3]||"").trim(),
    ativa:String(row[4]||"").trim().toUpperCase()!=="NAO",modo:MODOS_CRIPTO.includes(modo)?modo:"SPOT"};
}
function carteiraToRow(c){
  return[c.endereco,c.rede||redeDoEndereco(c.endereco),c.caixa||"",c.rotulo||"",c.ativa===false?"NAO":"SIM",
    c.modo==="DEFI"?"DEFI":"SPOT"];
}

// CR_POSICOES: endereco | chain | token | simbolo | nome | qtd | preco_usd |
//   valor_usd | valor_brl | fonte | lido_em | atualizado_em
// Quantidade e preço vêm como texto em notação JS ("2.09e-8"): Number, não
// parseBRL. O valor vem formatado pela planilha ("3660,53"): parseBRL.
function rowToCrPosicao(row){
  const num=v=>{const s=String(v??"").trim();if(!s) return null;const n=Number(s);return isFinite(n)?n:null;};
  const vb=String(row[8]??"").trim();
  return{endereco:String(row[0]||"").trim(),chain:row[1]||"",token:row[2]||"",
    chave:chaveToken(row[1],row[2]),simbolo:row[3]||"?",nome:row[4]||"",
    qtd:num(row[5])||0,precoUsd:num(row[6]),valorBrl:vb===""?null:parseBRL(vb),
    lidoEm:row[10]||""};
}

/** O token foi marcado como spam (ou só não interessa)? */
function tokenIgnorado(chave,ajustes){return!!ajustes?.[chaveAjuste("TOKEN",chave)]?.ignorada;}

/**
 * As carteiras com o que se leu de cada uma. Uma posição cai em um de três
 * lugares:
 *   avaliadas   preço conhecido, valor ≥ CR_VALOR_MIN e não ignorada: o total
 *   semValor    sem preço ou abaixo do mínimo (quase sempre spam de airdrop)
 *   ignoradas   o usuário disse que não conta
 * Carteira inativa aparece na lista, mas não soma no total nem na caixa.
 */
function carteirasCripto(carteiras,posicoes,ajustes){
  const porEnd={};
  (posicoes||[]).forEach(p=>{(porEnd[p.endereco]=porEnd[p.endereco]||[]).push(p);});
  const lista=(carteiras||[]).map(c=>{
    const ps=porEnd[c.endereco]||[];
    const avaliadas=[],semValor=[],ignoradas=[];
    ps.forEach(p=>{
      if(tokenIgnorado(p.chave,ajustes)) ignoradas.push(p);
      else if(p.valorBrl!=null&&p.valorBrl>=CR_VALOR_MIN) avaliadas.push(p);
      else semValor.push(p);
    });
    avaliadas.sort((a,b)=>b.valorBrl-a.valorBrl);
    const lidoEm=ps.reduce((m,p)=>p.lidoEm&&p.lidoEm>m?p.lidoEm:m,"");
    return{...c,avaliadas,semValor,ignoradas,lidoEm,lida:ps.length>0,
      total:avaliadas.reduce((s,p)=>s+p.valorBrl,0)};
  });
  const mapa={};
  lista.filter(c=>c.ativa).forEach(c=>{
    const nome=c.caixa||"Sem caixa";
    const k=normalize(nome);
    const x=mapa[k]||(mapa[k]={chave:k,nome,total:0,carteiras:0});
    x.total+=c.total;x.carteiras++;
  });
  return{carteiras:lista,caixas:Object.values(mapa).sort((a,b)=>b.total-a.total),
    total:lista.filter(c=>c.ativa).reduce((s,c)=>s+c.total,0)};
}

// CR_PRECOS: data | chain | token | simbolo | preco_usd | preco_brl | fonte | atualizado_em
function rowToCrPreco(row){
  const n=Number(String(row[5]??"").trim());
  return{data:String(row[0]||"").slice(0,10),chain:row[1]||"",token:row[2]||"",
    chave:chaveToken(row[1],row[2]),simbolo:row[3]||"",precoBrl:isFinite(n)?n:0};
}
// CR_HIST: data | endereco | chain | token | simbolo | qtd | valor_brl | atualizado_em
function rowToCrHist(row){
  return{data:String(row[0]||"").slice(0,10),endereco:String(row[1]||"").trim(),
    chave:chaveToken(row[2],row[3]),simbolo:row[4]||"",valorBrl:parseBRL(row[6])};
}

/** "AAAA-MM-DD" menos N dias, em UTC (a data é só calendário, sem hora). */
function diaMenos(iso,dias){
  const d=new Date(String(iso).slice(0,10)+"T00:00:00Z");
  if(isNaN(d)) return "";
  d.setUTCDate(d.getUTCDate()-dias);
  return d.toISOString().slice(0,10);
}

/**
 * Quanto as posições de HOJE ganharam ou perderam em N dias, só pelo preço:
 * a quantidade é a de agora, comparada com o preço em R$ do CR_PRECOS de N
 * dias atrás (o último dia gravado até lá). Aporte e resgate não entram, que é
 * a pergunta ("valorizou ou desvalorizou?"). O preço em R$ já carrega o câmbio.
 *
 * null se nenhuma posição tem preço tão antigo (o histórico é nosso e começa
 * no primeiro sync). `completo` diz se todas tinham.
 */
function variacaoCripto(posicoes,precos,dias){
  const porChave={};
  let hoje="";
  (precos||[]).forEach(p=>{
    if(!(p.precoBrl>0)||!p.data) return;
    (porChave[p.chave]=porChave[p.chave]||[]).push(p);
    if(p.data>hoje) hoje=p.data;
  });
  if(!hoje) return null;
  const alvo=diaMenos(hoje,dias);
  let delta=0,base=0,n=0,faltou=0;
  (posicoes||[]).forEach(p=>{
    const ant=(porChave[p.chave]||[]).filter(x=>x.data<=alvo)
      .reduce((m,x)=>!m||x.data>m.data?x:m,null);
    if(!ant||!(p.qtd>0)||p.valorBrl==null){faltou++;return;}
    const antes=p.qtd*ant.precoBrl;
    delta+=p.valorBrl-antes;base+=antes;n++;
  });
  if(!n) return null;
  return{delta,pct:base>0?delta/base*100:null,dias,completo:faltou===0};
}

/** O valor da cripto por dia (CR_HIST), só das carteiras ativas e sem token ignorado. */
function serieCriptoDiaria(hist,carteiras,ajustes){
  const ativas=new Set((carteiras||[]).filter(c=>c.ativa).map(c=>c.endereco));
  const dias={};
  (hist||[]).forEach(h=>{
    if(!h.data||!ativas.has(h.endereco)||tokenIgnorado(h.chave,ajustes)) return;
    dias[h.data]=(dias[h.data]||0)+h.valorBrl;
  });
  return Object.keys(dias).sort().map(d=>({data:d,v:dias[d]}));
}

/** As posições que contam (carteira ativa, avaliada) somadas por ativo, maior primeiro. */
function ativosCripto(cr){
  const mapa={};
  (cr.carteiras||[]).filter(c=>c.ativa).forEach(c=>c.avaliadas.forEach(p=>{
    const k=String(p.simbolo).toUpperCase();
    const a=mapa[k]||(mapa[k]={simbolo:p.simbolo,qtd:0,valor:0,posicoes:[],chains:new Set(),caixas:new Set()});
    a.qtd+=p.qtd;a.valor+=p.valorBrl;a.posicoes.push(p);a.chains.add(p.chain);
    if(c.caixa) a.caixas.add(c.caixa);
  }));
  return Object.values(mapa).map(a=>({...a,peso:cr.total>0?a.valor/cr.total*100:0,
    chains:[...a.chains],caixas:[...a.caixas]})).sort((a,b)=>b.valor-a.valor);
}

// ── Custo e resultado (E3-H6) ─────────────────────────────────────────────────
// CR_MOV: mov_id | data | ativo | tipo | qtd | valor_brl | valor_usd | fonte | origem | ref | obs | atualizado_em
// O ledger do histórico (Binance + Delta + ajustes) é montado offline pelo
// scripts/cripto-historico.cjs e gravado pelo Apps Script. O app só lê.
function rowToCrMov(row){
  const n=v=>{const s=String(v??"").trim();if(!s) return null;const x=Number(s);return isFinite(x)?x:null;};
  return{id:String(row[0]||"").trim(),data:String(row[1]||"").trim(),ativo:String(row[2]||"").trim().toUpperCase(),
    tipo:String(row[3]||"").trim().toUpperCase(),qtd:n(row[4]),valorBrl:n(row[5]),valorUsd:n(row[6]),
    fonte:String(row[7]||"").trim(),origem:String(row[8]||"").trim(),obs:String(row[10]||"").trim()};
}

/**
 * O custo médio ponderado em R$ de cada ativo, pelo método da Receita, na
 * ordem das datas:
 *   COMPRA / ENTRADA  a quantidade e o custo somam (entrada sem valor: custo 0)
 *   VENDA / SAIDA     sai pelo médio: o médio não muda, o custo cai na proporção.
 *                     Na VENDA, o realizado é o valor recebido menos esse custo
 *   TAXA              só a quantidade cai: o custo fica, e o médio sobe
 *   APORTE / RESGATE  o R$ que entrou e saiu da corretora (o PIX líquido)
 * Venda maior que a quantidade registrada sai só até o registrado, e o
 * realizado conta só essa parte: a compra que faltou não tem custo a abater.
 * Uma VENDA que faltar não estraga o médio (só deixa a quantidade maior que a
 * da carteira, e o resultado limita pela carteira); uma COMPRA que faltar
 * aparece como cobertura abaixo de 100%.
 */
function custoMedioCripto(movs){
  const ativos={},realizadoPorAno={},vendas=[],externos=[];
  let aportado=0,resgatado=0,n=0;
  [...(movs||[])].sort((a,b)=>a.data<b.data?-1:a.data>b.data?1:0).forEach(m=>{
    n++;
    if(m.tipo==="APORTE"){aportado+=m.valorBrl||0;return;}
    if(m.tipo==="RESGATE"){resgatado+=m.valorBrl||0;return;}
    const k=String(m.ativo||"").toUpperCase();
    if(!k) return;
    const a=ativos[k]||(ativos[k]={ativo:k,qtd:0,custo:0,realizado:0,compras:0,vendas:0});
    const q=m.qtd>0?m.qtd:0;
    if(m.tipo==="ENTRADA"||m.tipo==="SAIDA") externos.push({data:m.data,tipo:m.tipo,ativo:k,qtd:q,valor:m.valorBrl});
    if(m.tipo==="COMPRA"||m.tipo==="ENTRADA"){
      a.qtd+=q;a.custo+=m.valorBrl||0;
      if(m.tipo==="COMPRA") a.compras++;
    }else if(m.tipo==="VENDA"||m.tipo==="SAIDA"){
      const sai=Math.min(q,a.qtd),unit=a.qtd>0?a.custo/a.qtd:0;
      if(m.tipo==="VENDA"){
        a.vendas++;
        let r=null;
        if(m.valorBrl!=null&&q>0){
          const ano=m.data.slice(0,4);
          r=m.valorBrl*sai/q-sai*unit;
          a.realizado+=r;realizadoPorAno[ano]=(realizadoPorAno[ano]||0)+r;
        }
        vendas.push({data:m.data,ativo:k,qtd:q,valor:m.valorBrl,custo:sai*unit,resultado:r,cobre:q>0?sai/q:0,obs:m.obs,origem:m.origem});
      }
      a.custo-=sai*unit;a.qtd-=sai;
    }else if(m.tipo==="TAXA"){
      a.qtd=Math.max(0,a.qtd-q);
    }
    if(a.qtd<1e-12){a.qtd=0;a.custo=0;}
  });
  Object.values(ativos).forEach(a=>{a.medio=a.qtd>0?a.custo/a.qtd:null;});
  return{ativos,aportado,resgatado,liquido:aportado-resgatado,realizadoPorAno,n,vendas,externos,
    realizado:Object.values(ativos).reduce((s,a)=>s+a.realizado,0)};
}

/**
 * O custo e o resultado não realizado das posições de HOJE. A quantidade que
 * tem custo é a de hoje limitada à que o registro explica (`cobertura`); o
 * resto (stake, airdrop, compra sem registro) fica de fora do resultado e
 * aparece como "sem custo".
 *
 * Token derivado sem registro próprio (JitoSOL) usa o do ativo de base, pela
 * quantidade equivalente em valor: stake líquido é SOL convertido. O registro
 * do ativo de base atende primeiro a ele mesmo, e o que sobra, os derivados.
 */
function resultadoCripto(cr,custo){
  const tab=custo?.ativos||{};
  const ativos=ativosCripto(cr);
  const resta={};
  Object.values(tab).forEach(c=>{resta[c.ativo]=c.qtd;});
  const precoUnit={};
  ativos.forEach(a=>{if(a.qtd>0) precoUnit[String(a.simbolo).toUpperCase()]=a.valor/a.qtd;});
  const calc=(a,ref,qtdRef)=>{
    const c=tab[ref];
    const coberta=Math.min(qtdRef,Math.max(0,resta[ref]||0));
    resta[ref]=(resta[ref]||0)-coberta;
    const frac=qtdRef>0?coberta/qtdRef:0;
    const custoC=coberta*c.medio,valorC=a.valor*frac;
    return{cobertura:frac,custo:custoC,valorCoberto:valorC,
      medio:frac>0&&a.qtd>0?custoC/(a.qtd*frac):null,
      resultado:frac>0?valorC-custoC:null,pct:custoC>0?(valorC-custoC)/custoC*100:null};
  };
  const vazio={cobertura:0,custo:0,valorCoberto:0,medio:null,resultado:null,pct:null};
  const res={};
  ativos.forEach(a=>{
    const k=String(a.simbolo).toUpperCase();
    if(tab[k]?.qtd>0) res[k]={...calc(a,k,a.qtd),ref:k};
  });
  ativos.forEach(a=>{
    const k=String(a.simbolo).toUpperCase();
    if(res[k]) return;
    const b=baseDoAtivo(a.simbolo);
    res[k]=b!==k&&tab[b]?.qtd>0&&precoUnit[b]>0?{...calc(a,b,a.valor/precoUnit[b]),ref:b}:{...vazio,ref:null};
  });
  const linhas=ativos.map(a=>({...a,chave:String(a.simbolo).toUpperCase(),...res[String(a.simbolo).toUpperCase()]}));
  const tot=linhas.reduce((t,l)=>({valor:t.valor+l.valor,custo:t.custo+l.custo,valorCoberto:t.valorCoberto+l.valorCoberto}),
    {valor:0,custo:0,valorCoberto:0});
  return{linhas,...tot,resultado:tot.valorCoberto-tot.custo,semCusto:tot.valor-tot.valorCoberto,
    pct:tot.custo>0?(tot.valorCoberto-tot.custo)/tot.custo*100:null};
}

/** O resultado de cada caixa: cada posição leva a fração do custo do ativo na proporção do valor. */
function resultadoPorCaixa(cr,res){
  const porChave={};
  (res?.linhas||[]).forEach(l=>{porChave[l.chave]=l;});
  const mapa={};
  (cr?.carteiras||[]).filter(c=>c.ativa).forEach(c=>c.avaliadas.forEach(p=>{
    const l=porChave[String(p.simbolo).toUpperCase()];
    const nome=c.caixa||SEM_CAIXA,k=normalize(nome);
    const x=mapa[k]||(mapa[k]={chave:k,nome,valor:0,custo:0,valorCoberto:0});
    x.valor+=p.valorBrl;
    if(l&&l.valor>0){const share=p.valorBrl/l.valor;x.custo+=l.custo*share;x.valorCoberto+=l.valorCoberto*share;}
  }));
  return Object.values(mapa).map(x=>({...x,resultado:x.custo>0?x.valorCoberto-x.custo:null,
    pct:x.custo>0?(x.valorCoberto-x.custo)/x.custo*100:null,semCusto:x.valor-x.valorCoberto}))
    .sort((a,b)=>b.valor-a.valor);
}

// ── Patrimônio (E3-H2) ────────────────────────────────────────────────────────
// As classes do patrimônio e as suas cores: o quarteto do mockup aprovado
// (validador de paleta, dark, superfície #171A20, todos os pares), mais cinza
// para o que não é classe nenhuma. "Reserva" não é lançada: é a renda fixa das
// caixas que têm META (metaDaCaixa). Nenhum nome de caixa no código.
const CLASSES_PATRIMONIO={
  RESERVA:{nome:"Reserva",cor:"#338ced"},RF:{nome:"Renda fixa",cor:"#00a888"},
  CRIPTO:{nome:"Cripto",cor:"#d28e05"},BOLSA:{nome:"Bolsa",cor:"#e76624"},OUTRO:{nome:"Outros",cor:"#666E7D"},
};
const CLASSES_MANUAL=["RF","CRIPTO","BOLSA","OUTRO"];
const SEM_CAIXA="Sem caixa";

// PATRIMONIO_MANUAL: descricao | classe | caixa | valor | atualizado | obs
function rowToPatManual(row){
  const cl=String(row[1]||"").trim().toUpperCase();
  return{id:uid(),descricao:String(row[0]||"").trim(),classe:CLASSES_MANUAL.includes(cl)?cl:"OUTRO",
    caixa:String(row[2]||"").trim(),valor:parseBRL(row[3]),atualizado:String(row[4]||"").trim().slice(0,10),
    obs:String(row[5]||"").trim()};
}
function patManualToRow(m){
  return[m.descricao||"",m.classe||"OUTRO",m.caixa||"",String(Number(m.valor)||0),m.atualizado||"",m.obs||""];
}

/**
 * O patrimônio inteiro, por caixa e por classe. Cada caixa junta o que tiver
 * o nome dela: CDBs (caixasDe), carteiras ativas (carteirasCripto) e o que foi
 * lançado à mão. Uma caixa mistura classes (decisão de 22/12).
 *
 * A meta de uma caixa vale contra o total dela, e a renda fixa de caixa com
 * meta é a classe Reserva: hoje só a meta RESERVA existe, e ela é da caixa
 * Reserva. CDB sem caixa entra como "Sem caixa", que nunca tem meta.
 */
function patrimonioDe(rf,cr,manual,metasVig){
  const caixas={};
  const cx=nome=>{
    const n=String(nome||"").trim()||SEM_CAIXA, k=normalize(n);
    return caixas[k]||(caixas[k]={chave:k,nome:n,rf:0,cripto:0,bolsa:0,outro:0,aplicacoes:0,carteiras:0,manuais:0});
  };
  (rf?.caixas||[]).forEach(c=>{const x=cx(c.nome);x.rf+=c.saldo;x.aplicacoes+=c.cdbs.length;});
  if(rf?.totalSemCaixa>0){const x=cx("");x.rf+=rf.totalSemCaixa;x.aplicacoes+=rf.semCaixa.length;}
  (cr?.carteiras||[]).filter(c=>c.ativa).forEach(c=>{const x=cx(c.caixa);x.cripto+=c.total;x.carteiras++;});
  (manual||[]).forEach(m=>{
    if(!(m.valor>0)) return;
    const x=cx(m.caixa);
    x[{RF:"rf",CRIPTO:"cripto",BOLSA:"bolsa"}[m.classe]||"outro"]+=m.valor;x.manuais++;
  });
  const cls={RESERVA:0,RF:0,CRIPTO:0,BOLSA:0,OUTRO:0};
  const lista=Object.values(caixas).map(x=>{
    const total=x.rf+x.cripto+x.bolsa+x.outro;
    const meta=x.nome===SEM_CAIXA?null:metaDaCaixa(x.nome,metasVig);
    return{...x,total,meta,pct:meta?total/meta*100:null,falta:meta?Math.max(0,meta-total):null};
  }).filter(x=>x.total>0.005);
  lista.forEach(x=>{
    if(x.meta!=null) cls.RESERVA+=x.rf; else cls.RF+=x.rf;
    cls.CRIPTO+=x.cripto;cls.BOLSA+=x.bolsa;cls.OUTRO+=x.outro;
  });
  lista.sort((a,b)=>(b.meta!=null)-(a.meta!=null)||(a.nome===SEM_CAIXA)-(b.nome===SEM_CAIXA)||b.total-a.total);
  const total=lista.reduce((s,x)=>s+x.total,0);
  return{total,caixas:lista,
    classes:Object.entries(CLASSES_PATRIMONIO).map(([k,c])=>({k,...c,valor:cls[k],pct:total>0?cls[k]/total*100:0}))};
}

// ── A política de alocação (E3-H3) ───────────────────────────────────────────
// O ativo de base de um token embrulhado ou de stake líquido: é o mesmo risco
// de preço, então conta no alvo do ativo. É fato técnico do token, não plano.
const ATIVO_BASE={WBTC:"BTC",CBBTC:"BTC",TBTC:"BTC",WETH:"ETH",STETH:"ETH",WSTETH:"ETH",CBETH:"ETH",
  WEETH:"ETH",RETH:"ETH",WSOL:"SOL",JITOSOL:"SOL",MSOL:"SOL",BSOL:"SOL",JUPSOL:"SOL",INF:"SOL"};
// Stake líquido é DeFi por natureza: o token só existe porque o SOL/ETH está em stake.
const STAKE_LIQUIDO=new Set(["STETH","WSTETH","CBETH","WEETH","RETH","JITOSOL","MSOL","BSOL","JUPSOL","INF"]);
const baseDoAtivo=s=>{const k=String(s||"").toUpperCase();return ATIVO_BASE[k]||k;};

/**
 * Spot ou DeFi, nesta ordem: o que o usuário disse do token (ajuste TOKEN,
 * `classificacao`), stake líquido, e o padrão da carteira.
 */
function modoDaPosicao(p,carteira,ajustes){
  const cl=ajustes?.[chaveAjuste("TOKEN",p.chave)]?.classificacao;
  if(MODOS_CRIPTO.includes(cl)) return cl;
  if(STAKE_LIQUIDO.has(String(p.simbolo||"").toUpperCase())) return "DEFI";
  return carteira?.modo==="DEFI"?"DEFI":"SPOT";
}

/**
 * Uma linha da comparação: o atual contra o alvo e a banda. A banda é em
 * pontos percentuais em volta do alvo. `falta` é quanto em R$ levaria ao alvo
 * (positivo: comprar; negativo: está acima).
 */
function linhaAloc(chave,nome,valor,base,alvo,banda,cor){
  const pct=base>0?valor/base*100:0;
  const desvio=alvo==null?null:pct-alvo;
  const estado=alvo==null?"sem alvo":banda==null?"sem banda"
    :desvio>banda?"acima":desvio<-banda?"abaixo":"dentro";
  return{chave,nome,valor,base,pct,alvo,banda,desvio,estado,cor,
    falta:alvo==null?null:alvo/100*base-valor};
}

/**
 * A carteira de hoje contra a política vigente (E3-H3).
 *
 * A BASE da alocação é o patrimônio menos (1) a Reserva, que tem META e
 * PRIORIDADE próprias, e (2) as caixas marcadas FORA (uma caixa com dono ou
 * função própria). É sobre ela que valem os % por classe. Dentro da cripto, a
 * base é a cripto dessa mesma carteira; o ativo sem chave própria cai em
 * CRIPTO/OUTRAS. A banda de uma chave sem BANDA própria é a PADRAO.
 *
 * Função pura, sem nome de caixa nem número: tudo vem de `vig`.
 */
function alocacaoDe(pt,cr,ajustes,vig){
  const v=vig||{};
  const aloc=v.aloc||{},bandas=v.banda||{};
  const foraK=new Set((v.fora||[]).map(normalize));
  const banda=k=>bandas[k]??bandas.PADRAO??null;
  const cls={RF:0,CRIPTO:0,BOLSA:0,OUTRO:0};
  const fora=[];let reserva=0;
  (pt?.caixas||[]).forEach(x=>{
    if(foraK.has(normalize(x.nome))){fora.push({nome:x.nome,valor:x.total});return;}
    if(x.meta!=null) reserva+=x.rf; else cls.RF+=x.rf;
    cls.CRIPTO+=x.cripto;cls.BOLSA+=x.bolsa;cls.OUTRO+=x.outro;
  });
  const base=cls.RF+cls.CRIPTO+cls.BOLSA+cls.OUTRO;
  const classes=CLASSES_ALOC.map(k=>linhaAloc(k,CLASSES_PATRIMONIO[k].nome,cls[k],base,aloc[k],banda(k),CLASSES_PATRIMONIO[k].cor))
    .filter(l=>l.valor>0.005||l.alvo!=null);

  // A cripto que conta (carteira ativa, caixa dentro), por ativo de base e por modo.
  const porAtivo={};let defi=0,criptoCarteiras=0;
  (cr?.carteiras||[]).filter(c=>c.ativa&&!foraK.has(normalize(c.caixa||SEM_CAIXA))).forEach(c=>c.avaliadas.forEach(p=>{
    const b=baseDoAtivo(p.simbolo);
    porAtivo[b]=(porAtivo[b]||0)+p.valorBrl;criptoCarteiras+=p.valorBrl;
    if(modoDaPosicao(p,c,ajustes)==="DEFI") defi+=p.valorBrl;
  }));
  // A cripto lançada à mão entra na classe, mas não tem ativo: vai para OUTRAS.
  const baseCripto=cls.CRIPTO;
  const manualCripto=Math.max(0,baseCripto-criptoCarteiras);
  const chavesAtivo=Object.keys(aloc).filter(k=>k.startsWith("CRIPTO/")&&k!=="CRIPTO/OUTRAS").map(k=>k.slice(7));
  let ativos;
  if(chavesAtivo.length||aloc["CRIPTO/OUTRAS"]!=null){
    let outras=manualCripto;
    Object.entries(porAtivo).forEach(([a,val])=>{if(!chavesAtivo.includes(a)) outras+=val;});
    ativos=[...chavesAtivo.map(a=>linhaAloc("CRIPTO/"+a,a,porAtivo[a]||0,baseCripto,aloc["CRIPTO/"+a],banda("CRIPTO/"+a))),
      linhaAloc("CRIPTO/OUTRAS","Outras",outras,baseCripto,aloc["CRIPTO/OUTRAS"],banda("CRIPTO/OUTRAS"))]
      .filter(l=>l.valor>0.005||l.alvo!=null);
  }else{
    // Sem alvo por ativo: mostra o peso de cada um, para a política nascer olhando para ele.
    ativos=Object.entries(porAtivo).sort((a,b)=>b[1]-a[1])
      .map(([a,val])=>linhaAloc("CRIPTO/"+a,a,val,baseCripto,null,null));
    if(manualCripto>0.005) ativos.push(linhaAloc("CRIPTO/OUTRAS","Lançado à mão",manualCripto,baseCripto,null,null));
  }
  const modo=linhaAloc("MODO/DEFI","DeFi",defi,criptoCarteiras,aloc["MODO/DEFI"],banda("MODO/DEFI"));
  const linhas=[...classes,...ativos,modo];
  return{base,reserva,fora,classes,ativos,modo,baseCripto,
    temPolitica:Object.keys(aloc).length>0,
    foraDaBanda:linhas.filter(l=>l.estado==="acima"||l.estado==="abaixo"),
    prioridade:v.prioridade||{},piso:v.piso||{},inclinacao:v.inclinacao||{}};
}

// ── Mercado (E3-H5) ──────────────────────────────────────────────────────────
// MERCADO: ativo | data | preco_usd | ind1 | valor1 | p1 | ind2 | valor2 | p2 |
//   condicao | desde | n | mediana | pior | positivos | base_mediana |
//   base_positivos | atualizado_em. Escrita pelo Apps Script (Mercado.gs), toda
//   em texto de notação JS. A zona é o percentil p1 na série do próprio ativo.
const NOME_IND={MVRV:"MVRV",MM200S:"preço / MM 200 sem",MM200D:"preço / MM 200 d",TOPO:"preço / topo"};
function rowToMercado(row){
  const num=v=>{const t=String(v??"").trim();if(!t) return null;const n=/,/.test(t)?parseBRL(t):Number(t);return isFinite(n)?n:null;};
  return{ativo:String(row[0]||"").trim().toUpperCase(),data:String(row[1]||"").slice(0,10),precoUsd:num(row[2]),
    ind1:row[3]||"",valor1:num(row[4]),p1:num(row[5]),ind2:row[6]||"",valor2:num(row[7]),p2:num(row[8]),
    condicao:row[9]||"",desde:String(row[10]||"").slice(0,4),n:num(row[11]),mediana:num(row[12]),pior:num(row[13]),
    positivos:num(row[14]),baseMediana:num(row[15]),basePositivos:num(row[16])};
}
// Os degraus das zonas, em percentil. A zona de compra do PISO é ≤ ZONA_COMPRA_P.
const ZONAS_P=[[10,"zona de compra","ok"],[35,"barata","ok"],[65,"neutra","info"],[90,"cara","warn"]];
/** O rótulo e o tom de um percentil. ≥ p90 é "aquecida": mede risco, não queda. */
function zonaDe(p){
  if(p==null) return{rotulo:"sem zona",tom:"info"};
  if(p>=90) return{rotulo:"aquecida",tom:"bad"};
  for(const[lim,rotulo,tom] of ZONAS_P) if(p<=lim) return{rotulo,tom};
  return{rotulo:"cara",tom:"warn"};
}
/** As leituras por ativo: {BTC:{p, ...}}. Sem p1 o ativo fica fora. */
function zonasDeMercado(mercado){
  const out={};
  (mercado||[]).forEach(m=>{if(m.ativo&&m.p1!=null) out[m.ativo]={...m,p:m.p1};});
  return out;
}
/**
 * Quantos p.p. a zona soma ao alvo, para uma inclinação I: +I até p10, +I/2 até
 * p35, 0 até p65, −I/2 até p90 e −I acima. Sem zona, nada.
 */
function inclinacaoDe(p,I){
  if(p==null||!(I>0)) return 0;
  return p<=10?I:p<=35?I/2:p<=65?0:p<90?-I/2:-I;
}
/**
 * Os alvos com a inclinação: cada chave de `d` soma os seus p.p. (sem passar de
 * 0 a 100) e as outras linhas com alvo absorvem a diferença na proporção do
 * alvo, para o total continuar o mesmo.
 */
function inclinarAlvos(linhas,d){
  const com=(linhas||[]).filter(l=>l.alvo!=null);
  const total=com.reduce((s,l)=>s+l.alvo,0);
  const novo={};let mexido=0;
  com.forEach(l=>{if(d[l.chave]){novo[l.chave]=Math.min(100,Math.max(0,l.alvo+d[l.chave]));mexido+=novo[l.chave];}});
  const resto=com.filter(l=>novo[l.chave]==null);
  const somaResto=resto.reduce((s,l)=>s+l.alvo,0);
  const alvoResto=Math.max(0,total-mexido);
  resto.forEach(l=>{novo[l.chave]=somaResto>0?l.alvo*alvoResto/somaResto:0;});
  return(linhas||[]).map(l=>l.alvo==null?l:{...l,alvoBase:l.alvo,alvo:novo[l.chave]});
}

// ── Onde coloco este aporte (E3-H4) ──────────────────────────────────────────
// A zona de compra em que o PISO vale: percentil do próprio histórico (H5).
const ZONA_COMPRA_P=35;
const ATIVO_REFERENCIA="BTC";

/**
 * Reparte `valor` entre linhas com alvo, rebalanceando PELO APORTE (nada se
 * vende): cada uma recebe o que falta para chegar ao alvo depois do aporte,
 * `alvo × (base + valor) − atual`. Se a soma das faltas passa do valor, ele
 * é dividido na proporção da falta; se sobra, a sobra segue o alvo. Linha sem
 * alvo não recebe. Devolve {chave: R$} e o que não teve para onde ir.
 */
function repartirPorAlvo(linhas,base,valor){
  const com=(linhas||[]).filter(l=>l.alvo!=null);
  const out={};com.forEach(l=>{out[l.chave]=0;});
  if(!(valor>0)||!com.length) return{partes:out,sobra:Math.max(0,valor||0)};
  const falta={};let somaF=0,somaA=0;
  com.forEach(l=>{falta[l.chave]=Math.max(0,l.alvo/100*(base+valor)-l.valor);somaF+=falta[l.chave];somaA+=l.alvo;});
  if(somaF>=valor){
    com.forEach(l=>{out[l.chave]=valor*falta[l.chave]/somaF;});
    return{partes:out,sobra:0};
  }
  const resto=valor-somaF;
  com.forEach(l=>{out[l.chave]=falta[l.chave]+(somaA>0?resto*l.alvo/somaA:0);});
  return{partes:out,sobra:somaA>0?0:resto};
}

/**
 * O aporte dividido pela política (E3-H4). Função pura, em ordem:
 *   1. PRIORIDADE: a caixa com META recebe o % dela enquanto estiver abaixo da
 *      meta, limitado ao que falta;
 *   2. o resto vai para as classes pelo rebalanceamento do próprio aporte, e a
 *      parte da cripto se reparte pelos ativos do mesmo jeito;
 *   3. PISO: com o ativo de referência em zona de compra (≤ ZONA_COMPRA_P), a
 *      classe recebe pelo menos o % do resto, tirado das outras na proporção;
 *   4. o DeFi sugerido: quanto do que for para a cripto levaria o modo ao alvo.
 * `zonas` é {ATIVO:{p}} das leituras de mercado (H5); sem ela, o piso fica
 * inativo e a tela diz por quê. A inclinação pela zona entra com a H5.
 *
 * Cada destino diz o porquê. A soma dos destinos é sempre o valor.
 */
function sugerirAporte(valor,al,pt,zonas){
  const v=Math.max(0,Number(valor)||0);
  const destinos=[],notas=[];
  let resto=v;
  // 1. Prioridade
  Object.entries(al.prioridade||{}).forEach(([k,pct])=>{
    const cx=(pt?.caixas||[]).find(x=>x.meta!=null&&normalize(x.nome)===normalize(k));
    if(!(pct>0)) return;
    if(!cx){notas.push(`PRIORIDADE ${k}: nenhuma caixa com META com esse nome.`);return;}
    const val=cx.falta>0?Math.min(v*pct/100,cx.falta,resto):0;
    resto-=val;
    destinos.push({tipo:"caixa",chave:"PRIORIDADE/"+k,nome:cx.nome,valor:val,cor:CLASSES_PATRIMONIO.RESERVA.cor,
      porque:cx.falta>0?`PRIORIDADE ${pctBR(pct)} enquanto abaixo da META · faltam ${fmtBRL0(cx.falta)}`
        :"META batida: PRIORIDADE inativa"});
  });
  // 2. Classes pelo rebalanceamento, com o alvo inclinado pela zona (E3-H5)
  const zRef=zonas?.[ATIVO_REFERENCIA]?.p;
  const dCls={};
  Object.entries(al.inclinacao||{}).forEach(([k,I])=>{
    if(!(I>0)) return;
    if(zRef==null){notas.push(`INCLINAÇÃO ${k} ± ${I} p.p.: inativa, sem leitura de mercado do ${ATIVO_REFERENCIA}.`);return;}
    dCls[k]=inclinacaoDe(zRef,I);
  });
  const cls=Object.keys(dCls).length?inclinarAlvos(al.classes,dCls):(al.classes||[]);
  const r=repartirPorAlvo(cls,al.base,resto);
  const partes={...r.partes};
  // 3. Piso em zona de compra
  let peloPiso=null;
  Object.entries(al.piso||{}).forEach(([k,pct])=>{
    if(!(pct>0)||partes[k]==null) return;
    if(zRef==null){notas.push(`PISO ${k} ${pctBR(pct)}: inativo, sem leitura de mercado do ${ATIVO_REFERENCIA}.`);return;}
    if(zRef>ZONA_COMPRA_P){notas.push(`PISO ${k} ${pctBR(pct)}: inativo, ${ATIVO_REFERENCIA} em p${Math.round(zRef)} (vale até p${ZONA_COMPRA_P}).`);return;}
    const min=(resto-r.sobra)*pct/100;
    if(partes[k]>=min) return;
    const tirar=min-partes[k];
    const outros=Object.keys(partes).filter(x=>x!==k);
    const somaO=outros.reduce((s,x)=>s+partes[x],0);
    if(somaO<=0) return;
    outros.forEach(x=>{partes[x]-=tirar*partes[x]/somaO;});
    partes[k]=min;peloPiso={classe:k,pct,p:zRef};
  });
  cls.filter(l=>l.alvo!=null).forEach(l=>{
    const val=partes[l.chave]||0;
    const depois=al.base+resto>0?(l.valor+val)/(al.base+resto)*100:0;
    let porque=l.alvoBase!=null&&Math.abs(l.alvo-l.alvoBase)>0.05
      ?`ALOC ${pctBR(l.alvoBase)} → ${pctBR(l.alvo)} pela zona (${ATIVO_REFERENCIA} p${Math.round(zRef)}) · atual ${pctBR(l.pct)}`
      :`ALOC ${pctBR(l.alvo)} · atual ${pctBR(l.pct)}`;
    if(peloPiso?.classe===l.chave) porque+=` · pelo PISO ${pctBR(peloPiso.pct)} (${ATIVO_REFERENCIA} p${Math.round(peloPiso.p)}, zona de compra)`;
    else if(val<0.5) porque+=l.alvo===0?"":" · acima do alvo: o aporte não compra";
    else porque+=` · ${pctBR(depois)} depois do aporte`;
    const d={tipo:"classe",chave:l.chave,nome:l.nome,valor:val,cor:l.cor,porque,filhos:[]};
    if(l.chave==="CRIPTO"&&val>0.005){
      // Cada ativo com zona inclina metade, pela zona dele.
      const Ic=al.inclinacao?.CRIPTO;
      const dAt={};
      if(Ic>0) (al.ativos||[]).forEach(a=>{const z=zonas?.[a.nome]?.p;if(z!=null) dAt[a.chave]=inclinacaoDe(z,Ic)/2;});
      const ativos=Object.values(dAt).some(x=>x)?inclinarAlvos(al.ativos,dAt):(al.ativos||[]);
      const ra=repartirPorAlvo(ativos,al.baseCripto,val);
      const temAlvo=ativos.some(a=>a.alvo!=null);
      if(temAlvo){
        ativos.filter(a=>a.alvo!=null).forEach(a=>{
          const va=ra.partes[a.chave]||0;
          const z=zonas?.[a.nome];
          const alvoTxt=a.alvoBase!=null&&Math.abs(a.alvo-a.alvoBase)>0.05?`${pctBR(a.alvoBase)} → ${pctBR(a.alvo)}`:pctBR(a.alvo);
          d.filhos.push({chave:a.chave,nome:a.nome,valor:va,
            porque:`alvo ${alvoTxt} da cripto · atual ${pctBR(a.pct)}${z?` · ${zonaDe(z.p).rotulo} (p${Math.round(z.p)})`:""}${va<0.5?" · acima do alvo":""}`});
        });
      }else notas.push("Cripto sem ALOC por ativo: o valor fica na classe.");
      if(al.modo?.alvo!=null){
        const alvoDefi=al.modo.alvo/100*(al.modo.base+val)-al.modo.valor;
        d.defi=Math.max(0,Math.min(val,alvoDefi));
      }
    }
    destinos.push(d);
  });
  if(r.sobra>0.005) destinos.push({tipo:"sobra",chave:"SOBRA",nome:"Sem destino",valor:r.sobra,cor:CLASSES_PATRIMONIO.OUTRO.cor,
    porque:cls.some(l=>l.alvo!=null)?"as classes com alvo somam 0%":"sem ALOC por classe: cadastre a política"});
  return{valor:v,destinos,notas,peloPiso,zRef};
}

/**
 * O que fazer hoje com cada ativo (E3-H5), da política e da zona:
 *   realizar   zona aquecida (≥ p90) E peso acima da banda: swap parcial para
 *              stablecoin, até voltar ao teto da banda. Uma das duas não basta;
 *   comprar    o aporte sugerido leva dinheiro para ele;
 *   segurar    o resto. Acima da banda na zona barata (≤ p35) também é segurar:
 *              o aporte corrige devagar, sem vender no fundo.
 */
function acoesDoDia(al,sug,zonas){
  const comprado={};
  (sug?.destinos||[]).forEach(d=>(d.filhos||[]).forEach(f=>{comprado[f.chave]=f.valor;}));
  const cripto=(sug?.destinos||[]).find(d=>d.chave==="CRIPTO");
  return(al?.ativos||[]).map(l=>{
    const z=zonas?.[l.nome];
    const zona=zonaDe(z?.p);
    const peso=`peso ${pctBR(l.pct)} da cripto${l.alvo!=null?` · alvo ${pctBR(l.alvo)}${l.banda!=null?` ± ${l.banda}`:""}`:""}`;
    const zTxt=z?`${zona.rotulo} (p${Math.round(z.p)})`:"sem zona";
    const acima=l.estado==="acima";
    if(z&&z.p>=90&&acima){
      const teto=(l.alvo+l.banda)/100*l.base;
      return{chave:l.chave,nome:l.nome,acao:"realizar",tom:"bad",valor:Math.max(0,l.valor-teto),
        porque:`swap parcial para stablecoin até o teto da banda · ${zTxt} · ${peso}`};
    }
    const c=comprado[l.chave]||0;
    if(c>=0.5) return{chave:l.chave,nome:l.nome,acao:"comprar pelo aporte",tom:"ok",valor:c,porque:`${zTxt} · ${peso}`};
    if(acima&&z&&z.p<=ZONA_COMPRA_P)
      return{chave:l.chave,nome:l.nome,acao:"segurar",tom:"info",valor:0,porque:`acima da banda, mas ${zTxt}: não realizar no fundo · ${peso}`};
    return{chave:l.chave,nome:l.nome,acao:"segurar",tom:"info",valor:0,
      porque:`${zTxt} · ${peso}${!cripto||cripto.valor<0.5?" · o aporte não vai para a cripto":""}`};
  });
}

/** O mês pela zona do ativo de referência: mais renda variável, neutro ou mais renda fixa. */
function viesDoMes(zonas){
  const p=zonas?.[ATIVO_REFERENCIA]?.p;
  if(p==null) return null;
  return p<=ZONA_COMPRA_P?{rotulo:"mês de mais renda variável",tom:"ok",p}
    :p>=65?{rotulo:"mês de mais renda fixa",tom:"warn",p}:{rotulo:"mês neutro",tom:"info",p};
}

/**
 * O que de fato entrou no período, para conferir contra o sugerido: os
 * cofrinhos pelo OF_INVEST_MOV (líquido, por caixa). A cripto entra quando os
 * movimentos dela forem lidos (H7): até lá, null.
 */
/**
 * O que entrou e saiu da cripto no período do mês do app (E3-H7): ENTRADA e
 * APORTE de um lado, SAIDA e RESGATE do outro, pelo valor em R$. Troca entre
 * moedas não é dinheiro novo e fica fora. null sem nenhum movimento lido.
 */
function criptoNoPeriodo(movs,periodo){
  if(!(movs||[]).length||!periodo) return null;
  let aplicado=0,resgatado=0,n=0;
  movs.forEach(m=>{
    const d=String(m.data).slice(0,10);
    if(d<periodo.ini||d>periodo.fim) return;
    if(m.tipo==="ENTRADA"||m.tipo==="APORTE"){aplicado+=m.valorBrl||0;n++;}
    else if(m.tipo==="SAIDA"||m.tipo==="RESGATE"){resgatado+=m.valorBrl||0;n++;}
  });
  return{aplicado,resgatado,n};
}

function entrouNoAporte(sug,mov,pt,al,cripto){
  const porCaixa=k=>mov?.caixas?.[normalize(k)]||{aplicado:0,resgatado:0};
  const foraK=new Set((al?.fora||[]).map(x=>normalize(x.nome)));
  return(sug?.destinos||[]).map(d=>{
    let cs=null;
    if(d.tipo==="caixa") cs=[porCaixa(d.nome)];
    else if(d.chave==="RF") cs=[...(pt?.caixas||[]).filter(x=>x.meta==null&&!foraK.has(normalize(x.nome))&&x.nome!==SEM_CAIXA)
      .map(x=>porCaixa(x.nome)),porCaixa("")];
    else if(d.chave==="CRIPTO"&&cripto) cs=[cripto];
    // Aplicado e resgatado à parte: um resgate no período (o apartamento, em
    // dez/2026) é outro evento, e somado viraria "entrou negativo".
    const aplicado=cs?cs.reduce((s,c)=>s+c.aplicado,0):null;
    const resgatado=cs?cs.reduce((s,c)=>s+c.resgatado,0):null;
    return{chave:d.chave,nome:d.nome,sugerido:d.valor,aplicado,resgatado,entrou:cs?aplicado-resgatado:null};
  });
}

/**
 * Tudo o que pede atenção no mês, num lugar só. Antes estava espalhado: linha
 * âmbar no meio da fatura, aviso na barra do Open Finance, cartão sem dono no
 * checklist, teto estourado em lugar nenhum.
 *
 * Cada item diz para onde ir resolver (`ir`). Ordem: erro, aviso, informação.
 */
function explicarErroSync(msg){
  // Erro de autorização do Apps Script dito em português, com o que fazer. O
  // projeto GCP do script está em modo de teste, e lá a autorização vence 7 dias
  // depois do consentimento: o gatilho continua rodando e gravando na planilha,
  // mas sem UrlFetchApp nada sai para fora (Pluggy, cripto, mercado e o próprio
  // aviso de falha no Telegram). Visto em 26/12/2026. Outro erro volta intacto.
  const s=String(msg||"");
  if(/do not have permission to call|authorization is required|troubleshooting#authorization|permissão para chamar|autorização é necessária/i.test(s))
    return "A autorização do Apps Script venceu: o sync não consegue mais chamar o Pluggy, nem cripto, mercado e Telegram. "+
      "Na planilha, Extensões › Apps Script, rode testarConexao e aceite todas as permissões.";
  return s;
}

function pendenciasDoMes(e){
  const out=[];
  const p=(nivel,titulo,detalhe,ir,acao)=>out.push({nivel,titulo,detalhe,ir,acao});
  const plural=(n,um,varios)=>n===1?um:varios;

  if(e.erroSync) p("erro","O último sync deu erro",e.erroSync,"conexao","Ver");
  (e.faturasPendentes||[]).forEach(c=>p("aviso",`Fatura do ${c.nome} incompleta`,
    "Já fechou no banco e ainda não chegou pelo Open Finance: o total está menor que o real.","conexao","Ver"));
  (e.divergentes||[]).forEach(c=>p("aviso",`${c.nome} diferente do banco`,
    `Nós ${fmtBRL(c.nosso)} · banco ${fmtBRL(c.banco)}`,"lanc","Conferir"));
  if(e.bancoLido) p("aviso",`O banco foi lido ${e.bancoLido}`,
    "Compras mais novas que isso ainda não chegaram. Atualize pelo Meu Pluggy.","conexao","Ver");
  if(e.revisar>0){
    p("aviso",`${e.revisar} ${plural(e.revisar,"transação nova","transações novas")} para revisar`,
      e.semDonoValor>0.005?`${fmtBRL(e.semDonoValor)} fora da conta até você dizer de quem é`
        :"O app ainda não sabe de quem são","lanc","Revisar");
  }else if(e.semDonoValor>0.005){
    p("aviso","Lançamentos sem dono",`${fmtBRL(e.semDonoValor)} fora da conta`,"lanc","Revisar");
  }
  (e.estouros||[]).forEach(c=>p("erro",`${c.categoria} passou do teto`,
    `${fmtBRL(c.valor)} de ${fmtBRL(c.teto)} · ${fmtBRL(c.valor-c.teto)} acima`,"plano","Ver"));
  if(e.semCategoria&&e.semCategoria.n>0){
    p("aviso",`${e.semCategoria.n} ${plural(e.semCategoria.n,"lançamento","lançamentos")} sem categoria`,
      `${fmtBRL(e.semCategoria.valor)} fora da divisão do plano`,"categorias","Categorizar");
  }
  (e.aReceber||[]).forEach(x=>{
    const nomes=x.itens.map(i=>i.nome||i.transacao||i.descricao).filter(Boolean);
    p("info",`${fmtBRL(x.total)} a receber de ${x.nome}`,
      nomes.slice(0,2).join(", ")+(nomes.length>2?"…":""),"pagar","Ver");
  });
  if(e.semCaixa&&e.semCaixa.n>0){
    p("aviso",`${e.semCaixa.n} ${plural(e.semCaixa.n,"aplicação","aplicações")} sem caixa`,
      `${fmtBRL(e.semCaixa.valor)} nos cofrinhos sem dizer de qual caixa é`,"caixas","Organizar");
  }
  if(e.investErro) p("aviso","Os cofrinhos não sincronizaram",e.investErro,"conexao","Ver");
  if(e.faturaAberta) p("info","A fatura do mês ainda não fechou",
    "O cartão usa a fatura em aberto: os valores podem mudar até o fechamento.","lanc","Ver");

  // sort é estável: dentro do mesmo nível, fica a ordem acima.
  const ordem={erro:0,aviso:1,info:2};
  return out.sort((a,b)=>ordem[a.nivel]-ordem[b.nivel]);
}

/**
 * Lançamentos: tudo o que entrou e saiu no mês, numa lista só.
 *
 * Antes eram quatro abas com tabelas diferentes (Fatura, Contas, Investimentos,
 * Manual), e "quanto gastei com mercado?" exigia somar de cabeça. Cada linha
 * aqui é normalizada para os mesmos campos, com a categoria e a parte da
 * pessoa já calculadas — e guarda em `ref` a linha original, que é o que a
 * edição altera. `k` é única e estável enquanto a sessão durar.
 *
 * A renda (conta do tipo RENDA) vira `origem:"entrada"`: entra e sai são
 * perguntas diferentes, e a tela separa as duas.
 */
function unirLancamentos(e){
  const{fechada,aberta,legado,manual,contas,invest,dict,pessoa}=e;
  const out=[];
  const ROT={cartao:"Cartão",manual:"Manual",conta:"Conta",invest:"Investimento",entrada:"Entrada"};
  const push=o=>{
    const valor=typeof o.valor==="number"?o.valor:parseBRL(o.valor);
    const c=o.origem==="entrada"?{categoria:""}
      :o.forcada?{categoria:o.forcada}:categoriaDe(o.texto,dict,o.obs);
    out.push({...o,valor,parte:valorDe(valor,o.dono,pessoa),
      categoria:c.categoria,grupo:CATEGORIAS[c.categoria]||"",
      origemRotulo:o.origem==="cartao"?(o.cartao||"Cartão"):ROT[o.origem],
      natureza:o.natureza||"COMPRA",ignorada:!!o.ignorada,isNew:!!o.isNew});
  };
  const tx=(status)=>r=>push({k:"TX|"+r.id,origem:"cartao",status,data:r.data,texto:r.nome,
    valor:r.valor,dono:r.dono,obs:r.obs,cartao:r.cartao,parcela:r.parcela,classificacao:r.parcelas,
    natureza:r.natureza,ignorada:r.ignorada,isNew:r.isNew,ref:r});
  (fechada||[]).forEach(tx("fechada"));
  (aberta||[]).forEach(tx("aberta"));
  (legado||[]).forEach(r=>push({k:"LEG|"+r.id,origem:"cartao",status:"fechada",legado:true,data:r.data,
    texto:r.nome,valor:r.valor,dono:r.dono,obs:r.obs,cartao:r.cartao,parcela:r.parcela,
    classificacao:r.parcelas,ref:r}));
  (manual||[]).forEach(r=>push({k:"MAN|"+r.id,origem:"manual",data:r.data,texto:r.nome,valor:r.valor,
    dono:r.dono,obs:r.obs,cartao:r.cartao,parcela:r.parcela,classificacao:r.parcelas,ref:r}));
  (contas||[]).forEach(r=>push({k:"CONTA|"+r.id,origem:r.tipo==="RENDA"?"entrada":"conta",data:r.data,
    texto:r.transacao,valor:r.valor,dono:r.dono,obs:r.obs,tipo:r.tipo,
    forcada:r.tipo==="INVESTIMENTO"?"Investimento":"",ref:r}));
  (invest||[]).forEach(r=>push({k:"INV|"+r.id,origem:"invest",texto:r.descricao,valor:r.valor,
    dono:r.dono,obs:r.obs,forcada:"Investimento",ref:r}));
  return out;
}

/** Transação do cartão que o app não sabe de quem é: vai para "Para revisar". */
function ehRevisao(l){
  return l.isNew&&!l.ignorada&&l.natureza!=="PAGAMENTO";
}
/** O que conta no total: como o banco, sem pagamento de fatura e sem ignorada. */
function contaNoTotal(l){
  return !l.ignorada&&l.natureza!=="PAGAMENTO";
}

/**
 * Os filtros da tela. `saida` separa saídas de entradas; pagamento de fatura
 * e ignorada só aparecem quando pedidos, como antes na Fatura.
 */
function filtrarLancamentos(linhas,f){
  const q=normalize(f.q||"");
  return linhas.filter(l=>{
    if((l.origem==="entrada")!==(f.saida==="entradas")) return false;
    if(!f.ignoradas&&l.ignorada) return false;
    if(!f.pagamentos&&l.natureza==="PAGAMENTO") return false;
    if(f.origem&&f.origem!=="todas"&&l.origem!==f.origem) return false;
    if(f.status&&f.status!=="todos"&&l.status!==f.status) return false;
    if(f.dono&&f.dono!=="todos"&&!participantes(l.dono).includes(f.dono)) return false;
    if(f.cat&&l.categoria!==f.cat) return false;
    if(f.grupo&&l.grupo!==f.grupo) return false;
    if(q&&!normalize(`${l.texto} ${l.obs||""} ${l.cartao||""}`).includes(q)) return false;
    return true;
  });
}

// ── Open Finance ──────────────────────────────────────────────────────────────
// Abas OF_* são escritas SÓ pelo Apps Script; o app apenas lê. As decisões do
// usuário (dono, classificação, obs, ignorada) vivem em OF_AJUSTES, escrita SÓ
// pelo app. Um escritor por aba — é o que evita os dois se atropelarem.

// A API do Sheets devolve valor já formatado, então a data pode vir como
// "2026-07-03" ou "03/07/2026" dependendo de o Sheets ter interpretado a
// célula como texto ou data.
function parseDataFlex(v){
  const s=String(v==null?"":v).trim();
  if(!s) return "";
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return `${m[1]}-${String(m[2]).padStart(2,"0")}-${String(m[3]).padStart(2,"0")}`;
  m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(m) return `${m[3]}-${String(m[2]).padStart(2,"0")}-${String(m[1]).padStart(2,"0")}`;
  return s;
}
function dataCurta(iso){const m=String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}/${m[2]}`:String(iso||"");}

/**
 * Tira o "06/21" que o Itaú carimba no fim da descrição das parceladas.
 *
 * O sufixo é redundante — parcela_num e parcela_total já vêm estruturados do
 * Pluggy — e quebrava tudo que agrupa por descrição: cada parcela virava uma
 * compra diferente na aba Parcelas (SAMSUNG 06/21, 07/21 e 08/21 eram três
 * compras de 21x), e o dicionário nunca conseguia aprender uma parcelada,
 * porque a chave mudava de mês em mês.
 *
 * Só remove quando os números batem exatamente com a parcela conhecida, para
 * não comer um "01/06" que faça parte do nome de verdade do estabelecimento.
 */
function semSufixoParcela(desc,num,total){
  const s=String(desc||"").trim();
  if(!(total>1)||!(num>0)) return s;
  return s.replace(new RegExp(`\\s*0*${num}\\s*/\\s*0*${total}\\s*$`),"").trim()||s;
}

function rowToOfTx(row){
  const parcelaNum=parseInt(row[10],10)||0;
  const parcelaTotal=parseInt(row[11],10)||0;
  return{
    id:row[0]||"",accountId:row[1]||"",mesRef:parseMesRef(row[2])||"",origemMes:row[3]||"",
    natureza:String(row[4]||"COMPRA").toUpperCase(),data:parseDataFlex(row[5]),
    // Nome limpo. O fingerprint vem pronto da planilha e usa a descrição crua,
    // então limpar aqui não desliga nenhum ajuste já gravado.
    nome:semSufixoParcela(row[6],parcelaNum,parcelaTotal),
    valor:parseBRL(row[7]),status:String(row[8]||"").toUpperCase(),
    billId:row[9]||"",parcelaNum,parcelaTotal,
    valorTotal:parseBRL(row[12]),dataCompra:parseDataFlex(row[13]),fingerprint:row[14]||"",
  };
}
function rowToOfCartao(row){
  return{accountId:row[0]||"",itemId:row[1]||"",nome:row[2]||"",ultimos:String(row[3]||""),
    limite:parseBRL(row[4]),fechamento:row[5]||"",vencimento:row[6]||""};
}
function rowToOfFatura(row){
  return{accountId:row[0]||"",mesRef:parseMesRef(row[1])||"",vencimento:parseDataFlex(row[2]),
    fechamento:parseDataFlex(row[3]),totalBanco:parseBRL(row[4])};
}

// OF_AJUSTES: tipo | ref_id | dono | classificacao | obs | ignorada |
//             mes_ref_override | apelido | fingerprint | tg_em
// O fingerprint é guardado junto para religar o ajuste quando o Pluggy troca o
// id da transação (ele deleta e recria quando data/descrição/valor mudam).
const chaveAjuste=(tipo,refId)=>`${tipo}:${refId}`;
function rowToAjuste(row){
  return{tipo:String(row[0]||"TX").toUpperCase(),refId:row[1]||"",dono:row[2]||"",
    classificacao:row[3]||"",obs:row[4]||"",
    ignorada:String(row[5]||"").toUpperCase()==="TRUE",
    mesRefOverride:row[6]?(parseMesRef(row[6])||""):"",apelido:row[7]||"",
    fingerprint:row[8]||"",tgEm:String(row[9]||"").trim()};
}
function ajusteToRow(a){
  return[a.tipo||"TX",a.refId,a.dono||"",a.classificacao||"",a.obs||"",
    a.ignorada?"TRUE":"FALSE",a.mesRefOverride||"",a.apelido||"",a.fingerprint||"",a.tgEm||""];
}
// Ajuste sem nenhuma decisão do usuário não precisa ocupar linha na planilha.
function ajusteVazio(a){
  return !a||(!a.dono&&!a.classificacao&&!a.obs&&!a.ignorada&&!a.mesRefOverride&&!a.apelido);
}

// TG_AVISOS (E3-H8, escrita pelo Apps Script, Telegram.gs): cada compra avisada
// no Telegram e o que foi decidido lá.
//   tx_id | fingerprint | account_id | mes_ref | data | descricao | valor | parcela |
//   message_id | enviado_em | dono | obs | ignorada | decidido_em | estado | atualizado_em
function rowToTgAviso(row){
  return{txId:String(row[0]||""),fingerprint:row[1]||"",accountId:row[2]||"",mesRef:row[3]||"",
    data:String(row[4]||""),descricao:row[5]||"",valor:parseBRL(row[6]),parcela:row[7]||"",
    enviadoEm:String(row[9]||""),dono:String(row[10]||"").trim(),obs:String(row[11]||"").trim(),
    ignorada:String(row[12]||"").toUpperCase()==="TRUE",decididoEm:String(row[13]||"").trim(),
    estado:String(row[14]||"").toUpperCase()};
}

/**
 * Aplica nos ajustes o que foi decidido no Telegram. O TG_AVISOS é do Apps
 * Script e o OF_AJUSTES é do app: a decisão atravessa por aqui, e o app grava.
 *
 *   - o Telegram só decide o que o app ainda não decidiu (ajuste com dono ou
 *     ignorada e sem tgEm fica como está; o bot já respondeu "mude no app");
 *   - entre dois toques, vale o último: tgEm guarda a hora da decisão aplicada,
 *     e só uma decisão mais nova passa por cima.
 *
 * Devolve {mapa, n}: o mesmo objeto quando nada mudou.
 */
function aplicarTelegram(ajustes,avisos){
  let mapa=ajustes||{},n=0;
  (avisos||[]).forEach(a=>{
    if(!a.txId||!a.decididoEm) return;
    const k=chaveAjuste("TX",a.txId);
    const atual=mapa[k];
    if(atual?.tgEm&&atual.tgEm>=a.decididoEm) return;
    if(atual&&(atual.dono||atual.ignorada)&&!atual.tgEm) return;
    const base=atual||{tipo:"TX",refId:a.txId,dono:"",classificacao:"",obs:"",ignorada:false,
      mesRefOverride:"",apelido:"",fingerprint:a.fingerprint||""};
    if(mapa===ajustes) mapa={...ajustes};
    mapa[k]={...base,dono:a.dono||base.dono,obs:a.obs||base.obs,ignorada:!!a.ignorada,
      fingerprint:base.fingerprint||a.fingerprint||"",tgEm:a.decididoEm};
    n++;
  });
  return{mapa,n};
}

/**
 * Os avisos ligados, da aba METAS (tipo AVISO), com o padrão de quando não há
 * linha. O mesmo padrão do Apps Script (TG_PADRAO, Telegram.gs): o QA confere.
 *   COMPRAS 0 desliga, 1 só as que o dicionário não conhece, 2 todas
 *   FALHA e ZONA 1 ligado, 0 desligado · QUEDA em %, 0 desliga
 */
const AVISO_PADRAO={COMPRAS:1,FALHA:1,ZONA:1,QUEDA:10};
function configAvisos(metas,mesRef){
  const out={...AVISO_PADRAO},ini={};
  (metas||[]).forEach(m=>{
    const k=String(m.chave||"").toUpperCase();
    if(m.tipo!=="AVISO"||!(k in AVISO_PADRAO)||!metaValeEm(m,mesRef)) return;
    if(ini[k]!==undefined&&(m.mesInicio||"")<ini[k]) return;
    ini[k]=m.mesInicio||"";
    out[k]=Number(m.valor)||0;
  });
  return out;
}
/** Troca um aviso: uma linha só, sem vigência (é liga e desliga, não fase do plano). */
function definirAviso(metas,chave,valor){
  return[...(metas||[]).filter(m=>!(m.tipo==="AVISO"&&String(m.chave).toUpperCase()===chave)),
    {id:uid(),tipo:"AVISO",chave,valor:Number(valor)||0,mesInicio:"",mesFim:"",obs:""}];
}

/**
 * Quem participa do rateio de um lançamento.
 *
 * O campo Dono guarda os participantes separados por "+", então terceiros
 * cabem sem mudar coluna nenhuma da planilha:
 *
 *   "Caulin"                  → só Caulin
 *   "Dividido"                → Caulin e Luanna (apelido histórico, ÷2)
 *   "Rafael"                  → 100% do Rafael, vira "a receber"
 *   "Caulin+Rafael"           → ÷2 entre os dois
 *   "Caulin+Luanna+Rafael"    → ÷3
 *
 * O valor é sempre dividido igualmente entre os participantes.
 */
function participantes(dono){
  const s=String(dono||"").trim();
  if(!s) return [];
  if(s===DIVIDIDO) return [...CASAL];
  return [...new Set(s.split("+").map(x=>x.trim()).filter(Boolean))];
}
/** Quanto desse lançamento cabe a uma pessoa. */
function valorDe(valor,dono,pessoa){
  const p=participantes(dono);
  return p.includes(pessoa)?(valor||0)/p.length:0;
}
/** Grava a forma canônica: o casal inteiro volta a ser "Dividido". */
function donoCanonico(lista){
  const p=[...new Set(lista.filter(Boolean))];
  if(p.length===2&&CASAL.every(c=>p.includes(c))) return DIVIDIDO;
  return p.join("+");
}
/** Todo mundo que não é do casal — os terceiros a cobrar. */
function terceirosDe(dono){
  return participantes(dono).filter(p=>!CASAL.includes(p));
}
function rotuloDono(dono){
  const p=participantes(dono);
  return p.length>1?p.join(" + "):(p[0]||"");
}

/**
 * Chave estável de uma linha do checklist, para o "pago" sobreviver ao F5.
 *
 * Não dá para usar o id da linha: contas, investimentos e lançamentos manuais
 * recebem um uid() novo a cada carregamento da planilha. A chave é derivada do
 * conteúdo — se você editar o valor ou a descrição, a marcação de pago some, o
 * que é o comportamento certo: virou outro lançamento.
 *
 * Transação do Open Finance usa o id do Pluggy, que é estável, com fallback no
 * fingerprint para quando o Pluggy recria a transação.
 */
function chavePago(mes,secao,r){
  if(r.origem==="OPEN_FINANCE"&&r.id) return `TX|${r.id}`;
  const nome=normalize(r.transacao||r.descricao||r.nome||"");
  return `${secao}|${mes}|${nome}|${Number(r.valor||0).toFixed(2)}`;
}
/**
 * Chave do "recebido" de um terceiro no mês. Leva o total: se entrar mais uma
 * compra no nome dele, o valor muda e a marcação cai, porque o que ele pagou
 * já não cobre o que deve.
 */
function chaveReceber(mes,nome,total){
  return `RECEBER|${mes}|${normalize(nome)}|${Number(total||0).toFixed(2)}`;
}
/** Chave do total agrupado (Fixos/Parcelados/Variáveis) de um cartão. */
function chaveGrupo(mes,cartao,pessoa,grupo){
  return `G|${grupo}|${mes}|${normalize(cartao)}|${pessoa}`;
}

// Nome de exibição do cartão: apelido do usuário vence o nome do banco.
function nomeCartao(accountId,cartoes,ajustes){
  const ap=ajustes[chaveAjuste("CARTAO",accountId)];
  if(ap?.apelido) return ap.apelido;
  const c=cartoes.find(x=>x.accountId===accountId);
  if(!c) return "Outros";
  return c.ultimos?`${c.nome} ·${c.ultimos}`:c.nome;
}

// PARCELADO vem do próprio Pluggy; o resto cai no dicionário.
function classificaAuto(tx,hit){
  if(tx.parcelaTotal>1) return "PARCELADO";
  return hit?.parcelas||"VARIÁVEL";
}

/**
 * Junta o que o Pluggy trouxe com o que o usuário decidiu.
 *
 * Pluggy é dono de: data, descrição, valor, parcela, cartão, status.
 * O usuário é dono de: dono, classificação, obs, ignorada.
 * Ajuste NUNCA é sobrescrito pelo sync — é o que torna a categorização durável.
 *
 * Quando o Pluggy troca o id de uma transação (ele deleta e recria se data,
 * descrição ou valor mudam), o ajuste é religado pelo fingerprint.
 */
function mergeFatura(transacoes,ajustes,dict,cartoes,opts){
  const{mesRef,status,mostrarIgnoradas,mostrarPagamentos}=opts||{};

  // Índice por fingerprint para religar ajuste órfão.
  const porFingerprint={};
  Object.values(ajustes).forEach(a=>{if(a.tipo==="TX"&&a.fingerprint)porFingerprint[a.fingerprint]=a;});

  const linhas=transacoes
    .filter(t=>{
      if(mesRef){
        const ov=ajustes[chaveAjuste("TX",t.id)];
        const mes=ov?.mesRefOverride||t.mesRef;
        if(mes!==mesRef) return false;
      }
      if(status&&t.status!==status) return false;
      return true;
    })
    .map(t=>{
      const ov=ajustes[chaveAjuste("TX",t.id)]||porFingerprint[t.fingerprint];
      const hit=ov?.dono?null:matchDict(t.nome,dictDeDono(dict));
      return{
        ...t,
        cartao:nomeCartao(t.accountId,cartoes,ajustes),
        dono:ov?.dono??hit?.dono??"",
        parcelas:ov?.classificacao||classificaAuto(t,hit),
        obs:ov?.obs??hit?.obs??"",
        ignorada:!!ov?.ignorada,
        // Só é "novo" se o usuário nunca decidiu E o dicionário não conhece.
        isNew:!ov?.dono&&!hit,
        parcela:t.parcelaTotal>1?`${String(t.parcelaNum).padStart(2,"0")}/${String(t.parcelaTotal).padStart(2,"0")}`:"",
        origem:"OPEN_FINANCE",
      };
    })
    .filter(t=>{
      if(!mostrarIgnoradas&&t.ignorada) return false;
      // Pagamento da fatura não é despesa de ninguém: o banco não soma no
      // total e nós também não. Fica escondido por padrão.
      if(!mostrarPagamentos&&t.natureza==="PAGAMENTO") return false;
      return true;
    });

  linhas.sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  return linhas;
}

// Total conforme o banco calcula: sem o pagamento, e sem o que foi ignorado.
function totalFatura(linhas){
  return linhas.filter(t=>t.natureza!=="PAGAMENTO"&&!t.ignorada)
               .reduce((a,t)=>a+(t.valor||0),0);
}

/**
 * Identidade de uma compra parcelada, para juntar as parcelas dela.
 *
 * O valor total é arredondado para reais inteiros DE PROPÓSITO: R$ 100 em 3x
 * vira 33,34 + 33,33 + 33,33, e um centavo de diferença não pode quebrar o
 * agrupamento. Duas compras iguais no mesmo comerciante, mesmo número de
 * parcelas e mesmo valor são indistinguíveis — e tratá-las como uma só seria
 * errado, então o número da parcela é que decide (ver projetarParcelas).
 *
 * Com a DATA DA COMPRA, ela entra no lugar do valor. O arredondamento não
 * bastava: o Pluggy não manda `valor_total` do Itaú, e a primeira parcela
 * carrega os centavos — SHEIN 6x de 12/11/2026 veio 213,63 + 213,58 × 5, que
 * dá 1.282 e 1.281 em reais inteiros. Eram duas "compras", e a projeção da
 * primeira repetia por cima as parcelas da segunda (R$ 213 a mais por mês).
 * A data da compra é a mesma em todas as parcelas e não tem centavo. Duas
 * compras na mesma loja e no mesmo dia continuam separadas pelo valor da
 * parcela, com tolerância de centavos (ver `mesmaCompra`).
 */
function chaveCompra(t){
  if(t.dataCompra) return `${t.accountId}|${normalize(t.nome)}|${t.parcelaTotal}|${t.dataCompra}`;
  const total=t.valorTotal||(t.valor*t.parcelaTotal);
  return `${t.accountId}|${normalize(t.nome)}|${t.parcelaTotal}|${Math.round(total)}`;
}

/**
 * A parcela é desta compra? Mesmo valor, com folga de um centavo por parcela:
 * é o máximo que a primeira parcela carrega a mais (213,63 contra 213,58 numa
 * compra de 6x). Duas compras diferentes na mesma loja e no mesmo dia quase
 * nunca ficam a centavos uma da outra.
 */
function mesmaCompra(c,t){
  return Math.abs(c.valorRef-t.valor)<=0.01*t.parcelaTotal+0.005;
}

/**
 * Projeta as parcelas que ainda vão cair, derivando tudo de OF_TRANSACOES.
 *
 * Não guarda nada: a projeção só preenche os buracos. Alguns bancos lançam
 * todas as parcelas de uma vez — nesse caso as reais já estão na lista e nada
 * é projetado por cima, senão o comprometido contaria dobrado. É o único
 * jeito seguro, porque a janela de sync (−120/+90 dias) materializa só parte
 * das parcelas futuras, e qual parte varia por banco.
 *
 * Devolve, para o mês-base em diante:
 *   compras — uma linha por compra ainda em curso
 *   porMes  — quanto cada mês já tem comprometido
 *   terminando — as que quitam no próprio mês-base
 */
function projetarParcelas(transacoes,ajustes,dict,cartoes,mesBase,horizonte){
  const meses=horizonte||12;
  const porFingerprint={};
  Object.values(ajustes).forEach(a=>{if(a.tipo==="TX"&&a.fingerprint)porFingerprint[a.fingerprint]=a;});

  // 1. Agrupa as parcelas conhecidas por compra.
  const compras=new Map();
  transacoes.forEach(t=>{
    if(t.natureza!=="COMPRA") return;
    if(!(t.parcelaTotal>1)||!(t.parcelaNum>0)) return;
    if(t.parcelaNum>t.parcelaTotal) return;               // dado inconsistente
    const ov=ajustes[chaveAjuste("TX",t.id)]||porFingerprint[t.fingerprint];
    if(ov?.ignorada) return;                              // ignorada não compromete nada
    const mes=ov?.mesRefOverride||t.mesRef;
    if(!mes) return;

    const base=chaveCompra(t);
    // Mesma chave pode ser mais de uma compra (mesma loja, mesmo dia, valores
    // diferentes): o valor da parcela decide entre elas.
    let n=1,k=base,c=compras.get(k);
    while(c&&!mesmaCompra(c,t)){ n++; k=`${base}#${n}`; c=compras.get(k); }
    if(!c){
      const hit=ov?.dono?null:matchDict(t.nome,dictDeDono(dict));
      c={chave:k,nome:t.nome,accountId:t.accountId,
        cartao:nomeCartao(t.accountId,cartoes,ajustes),
        dono:ov?.dono??hit?.dono??"",
        obs:ov?.obs??hit?.obs??"",
        parcelaTotal:t.parcelaTotal,valorTotal:t.valorTotal||0,valorRef:t.valor,
        conhecidas:new Map()};
      compras.set(k,c);
    }
    // Mesmo número de parcela vindo duas vezes: a última lida vence.
    c.conhecidas.set(t.parcelaNum,{mesRef:mes,valor:t.valor,data:t.data});
    if(!c.dono&&ov?.dono) c.dono=ov.dono;
    // A obs vem da parcela que o usuário anotou — pode ser qualquer uma delas.
    if(!c.obs&&ov?.obs) c.obs=ov.obs;
  });

  // 2. O banco agenda as parcelas futuras com antecedência — elas chegam
  // datadas com o vencimento da fatura. Se ele está agendando (existe alguma
  // parcela de mesBase em diante), então uma compra SEM nenhuma parcela daqui
  // para a frente foi quitada: antecipada ou liquidada. Projetar aí inventa
  // parcela que o banco não vai cobrar.
  //
  // Caso real: o SAMSUNG NO ITAU 21x teve as parcelas 09 a 16 lançadas juntas
  // em agosto (com três estornos "DESC ANTECIPA PARCELAS"), e some da fatura
  // de setembro em diante. Sem esta regra o app projetava 17 a 21.
  //
  // A condição de o banco estar agendando é a trava: num conjunto de dados
  // velho, sem nada futuro, ninguém é dado como quitado por engano.
  let bancoAgendando=false;
  compras.forEach(c=>{
    c.conhecidas.forEach(p=>{ if(p.mesRef>=mesBase) bancoAgendando=true; });
  });

  // 3. Completa cada compra com as parcelas que faltam.
  const itens=[];
  const resumo=[];
  compras.forEach(c=>{
    const nums=[...c.conhecidas.keys()].sort((a,b)=>a-b);
    const ultimoNum=nums[nums.length-1];
    const ancora=c.conhecidas.get(ultimoNum);
    const proprias=[];

    nums.forEach(n=>{
      const p=c.conhecidas.get(n);
      proprias.push({chave:c.chave,nome:c.nome,cartao:c.cartao,dono:c.dono,
        num:n,total:c.parcelaTotal,mesRef:p.mesRef,valor:p.valor,data:p.data,projetada:false});
    });

    // Quitada: o banco está agendando parcelas, mas nenhuma é desta compra.
    const temFuturo=proprias.some(p=>p.mesRef>=mesBase);
    const quitada=bancoAgendando&&!temFuturo;

    // A partir da última conhecida, uma parcela por mês, com o mesmo valor.
    if(!quitada){
      let mes=ancora.mesRef;
      for(let n=ultimoNum+1;n<=c.parcelaTotal;n++){
        mes=mesProximo(mes);
        proprias.push({chave:c.chave,nome:c.nome,cartao:c.cartao,dono:c.dono,
          num:n,total:c.parcelaTotal,mesRef:mes,valor:ancora.valor,projetada:true});
      }
    }
    itens.push(...proprias);

    // "Em curso" é relativo ao mês-base: o que já passou não interessa aqui.
    const restantes=proprias.filter(p=>p.mesRef>=mesBase).sort((a,b)=>a.num-b.num);
    if(!restantes.length) return;
    const mesFinal=proprias.reduce((a,p)=>p.mesRef>a?p.mesRef:a,proprias[0].mesRef);
    resumo.push({
      chave:c.chave,nome:c.nome,cartao:c.cartao,dono:c.dono,obs:c.obs,
      parcelaTotal:c.parcelaTotal,valorParcela:ancora.valor,
      proximaNum:restantes[0].num,restantes:restantes.length,
      falta:restantes.reduce((a,p)=>a+p.valor,0),
      mesFinal,terminaEsteMes:mesFinal===mesBase,
      projetadas:restantes.filter(p=>p.projetada).length,
    });
  });

  // 3. Quanto cada mês da janela já tem comprometido.
  const janela=[];
  let m=mesBase;
  for(let i=0;i<meses;i++){ janela.push(m); m=mesProximo(m); }
  const porMes=janela.map(mesJ=>{
    const doMes=itens.filter(x=>x.mesRef===mesJ).sort((a,b)=>b.valor-a.valor);
    return{mesRef:mesJ,qtd:doMes.length,itens:doMes,
      total:doMes.reduce((a,x)=>a+x.valor,0),
      projetado:doMes.filter(x=>x.projetada).reduce((a,x)=>a+x.valor,0)};
  });

  resumo.sort((a,b)=>a.mesFinal===b.mesFinal?b.falta-a.falta:a.mesFinal.localeCompare(b.mesFinal));
  return{
    compras:resumo,
    itens,        // todas as parcelas, passadas inclusive (a linha do tempo)
    porMes,
    terminando:resumo.filter(c=>c.terminaEsteMes),
    totalFalta:resumo.reduce((a,c)=>a+c.falta,0),
    totalMesBase:porMes[0]?porMes[0].total:0,
  };
}

// ── Styles ────────────────────────────────────────────────────────────────────
const inp={fontSize:"var(--fs-body)",padding:"6px 10px",borderRadius:8,border:`1px solid ${C.border}`,background:C.surfaceAlt,color:C.text,width:"100%",boxSizing:"border-box",outline:"none"};
const sel={...inp,cursor:"pointer"};
// Versão mobile dos campos: largura total e 40px de alvo. Nas tabelas os
// campos têm largura fixa em px porque disputam a coluna; no cartão cada um
// tem a linha inteira, e 6px de padding vertical vira alvo pequeno demais.
const inpM={...inp,minHeight:40};
const selM={...sel,minHeight:40};
const card={background:C.surface,border:`1px solid ${C.borderSoft}`,borderRadius:14,padding:"1rem 1.25rem",marginBottom:12,boxShadow:"0 1px 3px rgba(0,0,0,0.35)"};
const th={padding:"9px 10px",textAlign:"left",color:C.textMuted,fontWeight:600,fontSize:"var(--fs-micro)",whiteSpace:"nowrap",borderBottom:`1px solid ${C.border}`,textTransform:"uppercase",letterSpacing:"0.06em"};
const td={padding:"8px 10px",fontSize:"var(--fs-body)",color:C.text,borderBottom:`1px solid ${C.borderSoft}`};

// ── Ordenação das tabelas ─────────────────────────────────────────────────────
// Clicar no cabeçalho alterna asc → desc → sem ordenação. O terceiro estado não
// é enfeite: a ordem natural de várias tabelas carrega informação (a fatura vem
// por data, o manual na ordem em que foi digitado), e sem ele não haveria volta.

/** Compara sem saber o tipo: número como número, o resto como texto pt-BR. */
function cmpValor(a,b){
  if(typeof a==="number"&&typeof b==="number") return a-b;
  // `numeric` faz "10/12" vir depois de "09/12" em vez da ordem lexicográfica.
  return String(a??"").localeCompare(String(b??""),"pt-BR",{numeric:true,sensitivity:"base"});
}

/**
 * `sort` é {col,dir} ou null; `acessores` mapeia nome da coluna → getter.
 * Devolve um array novo — o do state nunca é mutado.
 */
function ordenarLinhas(linhas,sort,acessores){
  if(!sort||!acessores||!acessores[sort.col]) return linhas;
  const get=acessores[sort.col];
  const sinal=sort.dir==="desc"?-1:1;
  const vazio=v=>v===null||v===undefined||v==="";
  return linhas.map((l,i)=>({l,i,v:get(l)})).sort((a,b)=>{
    // Vazio por último nos DOIS sentidos. Quem ordena por Dono quer ver os
    // classificados; jogar os sem dono no topo ao inverter só atrapalharia.
    if(vazio(a.v)!==vazio(b.v)) return vazio(a.v)?1:-1;
    const r=cmpValor(a.v,b.v);
    // Índice como desempate: reordenar por uma coluna não embaralha o que ela
    // não distingue — duas compras do mesmo dia mantêm a ordem que já tinham.
    return r!==0?r*sinal:a.i-b.i;
  }).map(x=>x.l);
}

/**
 * Chave de ordenação para qualquer data que apareça numa tabela.
 *
 * Três formatos convivem: ISO vindo do Open Finance, `dd/mm/aaaa` que o Sheets
 * devolve quando interpretou a célula como data, e `dd/mm` que você digita no
 * lançamento manual. Comparados como texto, os três se embaralham — "02/10"
 * vinha antes de "10/09", e "16/08/2026" antes de "2026-08-16".
 */
function chaveData(v){
  const s=parseDataFlex(v);                       // ISO e dd/mm/aaaa viram ISO
  if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m=s.match(/^(\d{1,2})\/(\d{1,2})$/);
  // "dd/mm" não tem ano. O prefixo 0000 ordena certo dentro do mês e mantém o
  // grupo junto, em vez de intercalar com as datas completas.
  if(m) return `0000-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`;
  return s;
}

function useSort(){
  const [sort,setSort]=useState(null);
  const toggle=useCallback(col=>setSort(s=>
    !s||s.col!==col?{col,dir:"asc"}:s.dir==="asc"?{col,dir:"desc"}:null),[]);
  // `definir` é o que a barra de ordenação do mobile usa. Lá coluna e direção
  // são dois controles separados, então ciclar não serve — precisa poder dizer
  // exatamente o estado desejado. Vem como terceiro item para não quebrar quem
  // já desestrutura `const [sort,toggle]=useSort()`.
  const definir=useCallback((col,dir)=>setSort(col?{col,dir:dir||"asc"}:null),[]);
  return [sort,toggle,definir];
}

// ── UI Components ─────────────────────────────────────────────────────────────
/**
 * Cabeçalho de tabela ordenável. Cada item de `cols` é o rótulo (que também é a
 * chave no mapa de acessores) ou "" para a coluna de ações, que não ordena.
 */
/**
 * As seções do app, organizadas por PERGUNTA e não por fonte de dado.
 *
 * Antes as abas eram Fatura, Parcelas, Contas, Investimentos, Checklist e
 * Config: cada uma uma origem de dado, e "como está o meu mês?" não tinha casa.
 * Cada seção agora diz a pergunta que responde (épico E2, mockup aprovado em
 * 18/12). Cadastros fica fora da lista principal: é onde se configura, não
 * onde se vive o mês.
 */
const SECOES=[
  {id:"mes",   l:"Mês",         curto:"Mês",     q:"Como está o meu mês?",      Icon:CalendarDays},
  {id:"pagar", l:"Pagar",       curto:"Pagar",   q:"O que falta pagar?",        Icon:CircleCheckBig},
  {id:"lanc",  l:"Lançamentos", curto:"Lançam.", q:"Para onde foi o dinheiro?", Icon:List},
  {id:"plano", l:"Plano",       curto:"Plano",   q:"Estou dentro do plano?",    Icon:Target},
  {id:"futuro",l:"Futuro",      curto:"Futuro",  q:"O que vem pela frente?",    Icon:TrendingUp},
  {id:"invest",l:"Investimentos",curto:"Invest.", q:"Como está o patrimônio?",   Icon:PiggyBank},
];
const CADASTROS={id:"cad",l:"Cadastros",q:"Plano, categorias, caixas, carteiras e cartões",Icon:SlidersHorizontal};
const secaoDe=id=>SECOES.find(s=>s.id===id)||CADASTROS;

/**
 * Navegação no celular, fixada embaixo: as seis perguntas, 65px cada em 390px
 * (acima dos 44px de alvo mínimo). Cadastros vira o ícone da barra do topo,
 * porque o sétimo alvo desceria para 56px e o rótulo não caberia.
 *
 * A barra de abas no topo obrigava a esticar o polegar até o alto da tela; aqui
 * cada item tem 56px e rótulo visível.
 */
function BottomNav({tela,onTela,revisar}){
  return(
    <nav aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-gf-border-soft bg-gf-surface/95 backdrop-blur-md md:hidden"
      style={{paddingBottom:"env(safe-area-inset-bottom)"}}>
      <div className="mx-auto grid max-w-lg grid-cols-6">
        {SECOES.map(t=>{
          const ativo=tela===t.id;
          return(
            <button key={t.id} onClick={()=>onTela(t.id)} title={t.q}
              aria-current={ativo?"page":undefined}
              className={cn("relative flex min-h-[56px] flex-col items-center justify-center gap-1 text-micro transition-colors",
                ativo?"font-semibold text-gf-teal-600":"font-medium text-gf-text-muted active:text-gf-text-dim")}>
              <t.Icon className="size-[19px]" strokeWidth={ativo?2.4:1.7}/>
              <span className="leading-none">{t.curto}</span>
              {t.id==="lanc"&&revisar>0&&(
                <span className="absolute top-1.5 right-[22%] rounded-full bg-gf-amber-600 px-1.5 text-micro leading-4 font-bold text-[#241a03] tabular-nums">
                  {revisar}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Navegação no desktop: barra lateral, porque o uso principal é no desktop e
 * cabe o rótulo E a pergunta de cada seção. Embaixo, uma linha de confiança
 * (confere com o banco · atualizado há…) que leva para Cadastros › Conexão.
 */
function BarraLateral({tela,onTela,revisar,confianca,onConexao}){
  const item=t=>{
    const ativo=tela===t.id;
    return(
      <button key={t.id} onClick={()=>onTela(t.id)} aria-current={ativo?"page":undefined}
        className={cn("gf-btn flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-body transition-colors",
          ativo?"bg-gf-teal-50 font-semibold text-gf-teal-600":"text-gf-text-dim hover:bg-gf-surface-alt hover:text-gf-text")}>
        <t.Icon className="size-[18px] shrink-0" strokeWidth={ativo?2.3:1.8}/>
        <span className="min-w-0 flex-1">
          <span className="block">{t.l}</span>
          <span className={cn("block truncate text-micro font-normal",ativo?"text-gf-teal-600/75":"text-gf-text-muted")}>{t.q}</span>
        </span>
        {t.id==="lanc"&&revisar>0&&(
          <span className="grid h-[18px] min-w-5 place-items-center rounded-full bg-gf-amber-50 px-1.5 text-micro font-bold text-gf-amber-600 tabular-nums">
            {revisar}
          </span>
        )}
      </button>
    );
  };
  return(
    <aside className="sticky top-0 hidden h-[100dvh] w-[236px] shrink-0 flex-col border-r border-gf-border-soft bg-gf-surface px-3 py-[18px] md:flex">
      <div className="flex items-center gap-2.5 px-2 pb-[18px]">
        <span className="grid size-[26px] place-items-center rounded-lg bg-gf-teal-50 text-small font-bold text-gf-teal-600">R$</span>
        <div className="leading-tight">
          <div className="text-strong font-bold text-gf-text">Gestão Financeira</div>
          <div className="text-micro text-gf-text-muted">Caulin &amp; Luanna</div>
        </div>
      </div>
      <nav aria-label="Navegação principal" className="flex flex-col gap-0.5">
        {SECOES.map(item)}
        <hr className="mx-1 my-2.5 border-gf-border-soft"/>
        {item(CADASTROS)}
      </nav>
      {confianca&&(
        <div className="mt-auto rounded-[10px] border border-gf-border-soft p-2.5 text-meta leading-relaxed text-gf-text-dim">
          <div className={cn("flex items-center gap-1.5 font-semibold",confianca.ok?"text-gf-green-600":"text-gf-amber-600")}>
            {confianca.ok?<Check className="size-3.5"/>:<TriangleAlert className="size-3.5"/>}{confianca.titulo}
          </div>
          {confianca.linhas.map(l=><div key={l}>{l}</div>)}
          <button onClick={onConexao} className="gf-btn mt-1 rounded text-small text-gf-teal-600">Conexão ›</button>
        </div>
      )}
    </aside>
  );
}

/**
 * Um painel que e' gaveta de baixo no mobile e modal centrado no desktop.
 *
 * Modal centrado no celular nasce longe do polegar e some atras do teclado
 * quando ha' campo de texto. A gaveta sobe do rodape', fecha arrastando e
 * respeita a safe area. No desktop a gaveta seria estranha, entao la' continua
 * o `Modal` de sempre — mesmo conteudo, dois enquadramentos.
 */
function PainelResponsivo({isMobile,onClose,titulo,descricao,children,wide}){
  if(isMobile){
    return(
      <Sheet open onOpenChange={aberto=>{ if(!aberto) onClose(); }}>
        {/* showCloseButton={false}: o X padrao do shadcn tem 16px de alvo, que e'
            justamente o tipo de alvo pequeno que este redesenho veio corrigir.
            O de baixo tem 40px. */}
        <SheetContent side="bottom" showCloseButton={false}
          className="max-h-[88vh] gap-0 rounded-t-2xl border-gf-border bg-gf-surface p-0">
          <SheetHeader className="flex-row items-start justify-between gap-2 space-y-0 px-4 pt-4 pb-2 text-left">
            <div className="min-w-0">
              <SheetTitle className="text-lead font-semibold text-gf-text">{titulo}</SheetTitle>
              {/* Radix exige descricao acessivel; sem texto, fica so' para leitor de tela. */}
              <SheetDescription className={descricao?"mt-1 text-small leading-relaxed text-gf-text-muted":"sr-only"}>
                {descricao||titulo}
              </SheetDescription>
            </div>
            <button onClick={onClose} aria-label="Fechar"
              className="gf-btn -mr-1 grid size-10 shrink-0 place-items-center rounded-lg text-gf-text-muted">
              <X className="size-5"/>
            </button>
          </SheetHeader>
          <div className="min-h-0 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+20px)]">
            {children}
          </div>
        </SheetContent>
      </Sheet>
    );
  }
  return(
    <Modal onClose={onClose} wide={wide}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:descricao?6:14}}>
        <h3 style={{fontSize:"var(--fs-lead)",fontWeight:600,margin:0,color:C.text}}>{titulo}</h3>
        <button onClick={onClose} aria-label="Fechar"
          style={{background:"none",border:"none",cursor:"pointer",color:C.textMuted,fontSize:20}}>✕</button>
      </div>
      {descricao&&<p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 14px",lineHeight:1.6}}>{descricao}</p>}
      {children}
    </Modal>
  );
}

/** Um campo rótulado dentro de um cartão de formulário. `largo` ocupa as duas colunas. */
function CampoCard({label,largo,children}){
  return(
    <div className={largo?"col-span-2":undefined}>
      <span className="mb-1 block text-micro uppercase tracking-wide text-gf-text-muted">{label}</span>
      {children}
    </div>
  );
}

/**
 * Cartão de um lançamento editável no mobile (contas, investimentos, manuais,
 * dicionário).
 *
 * Aqui os campos ficam todos à vista, ao contrário do `CardFatura` que esconde
 * atrás de um toque: estas são telas de digitação, e quem abre já vem para
 * editar. Esconder o campo custaria um toque por lançamento.
 */
function CardForm({children,onRemover,rodape}){
  return(
    <div className="rounded-xl border border-gf-border-soft bg-gf-surface-alt p-3">
      <div className="grid grid-cols-2 gap-2.5">{children}</div>
      {(onRemover||rodape)&&(
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="min-w-0 text-meta text-gf-text-muted">{rodape}</div>
          {onRemover&&<Btn danger small style={{minHeight:40}} onClick={onRemover}>✕ Remover</Btn>}
        </div>
      )}
    </div>
  );
}

/**
 * Ordenação no mobile, onde não existe cabeçalho de tabela para clicar.
 *
 * Sem isso, virar as tabelas em cartões levaria junto a ordenação — que foi
 * pedida explicitamente e some sem aviso. Fala o mesmo protocolo do `Thead`
 * (`sort` = {col,dir}), mas usa `definir` em vez de `toggle`: aqui a coluna e a
 * direção são dois controles, e ciclar asc→desc→nenhum num select confundiria.
 */
function BarraOrdenacao({cols,sort,definir}){
  const opcoes=cols.filter(Boolean);          // a coluna de ações tem rótulo ""
  const col=sort?sort.col:"";
  const desc=!!sort&&sort.dir==="desc";
  return(
    <div className="mb-2.5 flex items-center gap-1.5">
      <select value={col} onChange={e=>definir(e.target.value||null,"asc")}
        aria-label="Ordenar por"
        className="h-10 min-w-0 flex-1 rounded-lg border border-gf-border bg-gf-surface-alt px-2.5 text-small text-gf-text">
        <option value="">Ordem original</option>
        {opcoes.map(c=><option key={c} value={c}>{c}</option>)}
      </select>
      <button onClick={()=>definir(col,desc?"asc":"desc")} disabled={!col}
        title={desc?"Decrescente":"Crescente"} aria-label={desc?"Decrescente":"Crescente"}
        className="gf-btn grid size-10 shrink-0 place-items-center rounded-lg border border-gf-border bg-gf-surface-alt text-gf-text-dim disabled:opacity-40">
        {desc?<ArrowDown className="size-4"/>:<ArrowUp className="size-4"/>}
      </button>
    </div>
  );
}

function Thead({cols,sort,toggle}){
  return(
    <thead><tr style={{background:C.surfaceAlt}}>
      {cols.map((c,i)=>{
        if(!c) return <th key={i} style={th}/>;
        const ativo=sort&&sort.col===c;
        return(
          <th key={i} onClick={()=>toggle(c)}
            title={!ativo?`Ordenar por ${c}`
              :sort.dir==="asc"?"Crescente — clique para inverter"
              :"Decrescente — clique para voltar ao normal"}
            style={{...th,cursor:"pointer",userSelect:"none",color:ativo?C.teal600:C.textMuted}}>
            {c}
            <span style={{marginLeft:4,fontSize:"var(--fs-micro)",opacity:ativo?1:0.3}}>
              {ativo?(sort.dir==="asc"?"▲":"▼"):"⇅"}
            </span>
          </th>
        );
      })}
    </tr></thead>
  );
}

function Btn({active,danger,small,children,onClick,style={},disabled,title}){
  const base={fontSize:small?11:13,padding:small?"5px 10px":"8px 18px",borderRadius:8,border:"1px solid",cursor:disabled?"not-allowed":"pointer",fontWeight:active?600:500,display:"inline-flex",alignItems:"center",gap:5,opacity:disabled?0.45:1,transition:"background .15s,border-color .15s,color .15s",...style};
  const theme=danger
    ?{background:C.redSoft,color:C.red600,borderColor:C.red100}
    :active?{background:C.teal50,color:C.teal600,borderColor:C.teal100}
    :{background:C.surfaceAlt,color:C.textDim,borderColor:C.border};
  return <button className="gf-btn" title={title} onClick={disabled?undefined:onClick} style={{...base,...theme}}>{children}</button>;
}

function Badge({color,children}){
  const t=color==="new"?{bg:C.amber50,c:C.amber600,b:C.amber100}
    :color==="info"?{bg:C.blue50,c:C.blue600,b:C.blue100}
    :{bg:C.green50,c:C.green600,b:C.green100};
  return <span style={{fontSize:"var(--fs-micro)",padding:"3px 8px",borderRadius:10,fontWeight:600,background:t.bg,color:t.c,border:`1px solid ${t.b}`}}>{children}</span>;
}

const ACCENTS={
  teal:{bg:C.teal50,color:C.teal600,border:C.teal100},
  red:{bg:C.red50,color:C.red600,border:C.red100},
  green:{bg:C.green50,color:C.green600,border:C.green100},
  purple:{bg:C.purple50,color:C.purple600,border:C.purple100},
  blue:{bg:C.blue50,color:C.blue600,border:C.blue100},
  amber:{bg:C.amber50,color:C.amber600,border:C.amber100},
  none:{bg:C.surfaceAlt,color:C.textDim,border:C.border},
};

function ProgressBar({pct,color}){
  return(
    <div style={{height:4,borderRadius:4,background:"rgba(255,255,255,0.10)",overflow:"hidden"}}>
      <div style={{height:"100%",borderRadius:4,background:color||C.teal600,width:`${Math.min(100,pct)}%`,transition:"width 0.4s ease"}}/>
    </div>
  );
}

function SectionLabel({children}){
  return <div style={{fontSize:"var(--fs-micro)",fontWeight:700,color:C.textMuted,textTransform:"uppercase",letterSpacing:"0.09em",padding:"14px 0 5px"}}>{children}</div>;
}

function EmptyState({icon,children}){
  return(
    <div style={{textAlign:"center",padding:"2.5rem 0",color:C.textMuted}}>
      <div style={{fontSize:34,marginBottom:10,opacity:0.5}}>{icon}</div>
      <p style={{fontSize:"var(--fs-body)",margin:0}}>{children}</p>
    </div>
  );
}

function Modal({onClose,children,wide,z=1000}){
  useEffect(()=>{
    const onKey=e=>{if(e.key==="Escape")onClose();};
    window.addEventListener("keydown",onKey);
    const prev=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return()=>{window.removeEventListener("keydown",onKey);document.body.style.overflow=prev;};
  },[onClose]);
  return(
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.65)",backdropFilter:"blur(2px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:z,padding:16}} onClick={onClose}>
      <div style={{...card,maxWidth:wide?680:460,width:"100%",maxHeight:"82vh",overflowY:"auto",margin:0,boxShadow:"0 18px 50px rgba(0,0,0,0.6)"}} onClick={e=>e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function tempoRelativo(iso){
  // parseDataHora, nao new Date(): a correcao dos "149d" passou por horasDesde
  // e esqueceu daqui — e e' AQUI que o texto da tela e' escrito. O sintoma
  // voltou como "Sincronizado ha 31d" ao lado de "banco lido ha 3 min", os dois
  // na mesma barra, porque pluggy_atualizado_em chega em ISO e ultimo_sync
  // chega como "08/09/2026 14:02:11" — que o new Date() le como 9 de AGOSTO.
  const d=parseDataHora(iso);
  if(!d) return "";
  const min=Math.round((Date.now()-d.getTime())/60000);
  if(min<1) return "agora";
  if(min<60) return `há ${min} min`;
  const h=Math.round(min/60);
  if(h<24) return `há ${h}h`;
  return `há ${Math.round(h/24)}d`;
}

/** Idade em horas, ou null se a data não der para ler. */
/**
 * Data/hora vinda da planilha, em qualquer das formas em que ela chega.
 *
 * A API do Sheets devolve VALOR FORMATADO: célula com formato de data volta
 * como "04/09/2026 16:37:58", e `new Date()` lê isso como 9 de ABRIL — o
 * construtor assume MM/DD. Foi o "Sincronizado há 149d" logo depois de um sync.
 *
 * Terceira vez que esta família de bug aparece (mes_ref virando Date, dia de
 * fechamento virando 1900-01-02, agora a data do sync). O padrão é sempre o
 * mesmo: valor gravado com tipo, lido de volta como texto localizado.
 */
function parseDataHora(v){
  if(!v) return null;
  const s=String(v).trim();
  const br=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if(br){
    const[,d,m,a,h,mi,se]=br;
    return new Date(+a,+m-1,+d,+(h||0),+(mi||0),+(se||0));
  }
  const t=new Date(s);
  return isNaN(t.getTime())?null:t;
}

function horasDesde(iso){
  const d=parseDataHora(iso);
  return d?(Date.now()-d.getTime())/3600000:null;
}

/**
 * Link para a conexão no Meu Pluggy.
 *
 * É o único caminho para forçar o Pluggy a ir ao banco: o `PATCH /items` é
 * recusado com "MeuPluggy item cant be updated" — restrição de autorização, o
 * item pertence à aplicação Meu Pluggy e nossa clientId só tem leitura. Pelo
 * site deles a mesma atualização roda sem pedir senha. Levar direto ao botão é
 * o melhor que o app pode fazer hoje.
 */
const linkMeuPluggy=itemId=>`https://meu.pluggy.ai/connections/${itemId}`;

/** Faixa de status do Open Finance: frescor do dado e conciliação com o banco. */
function BarraOpenFinance({temOF,ultimoSync,pluggyEm,erroSync,conciliacao,faturasPendentes=[],conexoes,pedindoSync,onAtualizar,onCartoes,isMobile}){
  if(!temOF) return(
    <div style={{...card,borderColor:C.amber100,background:C.amberSoft}}>
      <div style={{fontSize:"var(--fs-body)",color:C.amber600,fontWeight:600,marginBottom:4}}>Open Finance não configurado</div>
      <div style={{fontSize:"var(--fs-small)",color:C.textDim,lineHeight:1.6}}>
        Instale o Apps Script e rode <code>sincronizarAgora()</code>. Passo a passo em <code>docs/SETUP-PLUGGY.md</code>.
      </div>
    </div>
  );
  const divergentes=conciliacao.filter(c=>Math.abs(c.dif)>=0.01);
  // Duas idades diferentes, e confundi-las já custou tempo: `ultimoSync` é
  // quando NÓS lemos o Pluggy; `pluggyEm` é quando o PLUGGY leu o banco. É a
  // segunda que limita o que dá para ver — sincronizar não faz o Pluggy ir ao
  // banco. Acima de 24h, o dado do banco está velho e a fatura vai divergir.
  const itens=conexoes||[];
  const hSync=horasDesde(ultimoSync);
  const hBanco=horasDesde(pluggyEm);
  const syncVelho=hSync!==null&&hSync>=48;
  const bancoVelho=hBanco!==null&&hBanco>=24;
  return(
    <div style={{...card,padding:"0.85rem 1rem"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          <span style={{fontSize:"var(--fs-meta)",color:syncVelho?C.amber600:C.textMuted,
            fontWeight:syncVelho?600:400}}>
            {ultimoSync?`Sincronizado ${tempoRelativo(ultimoSync)}`:"Nunca sincronizado"}
          </span>
          {pluggyEm&&(
            <span style={{fontSize:"var(--fs-meta)",color:bancoVelho?C.amber600:C.textMuted,
              fontWeight:bancoVelho?600:400}}
              title="Quando o Pluggy foi ao banco. Sincronizar relê o Pluggy, não o banco.">
              · banco lido {tempoRelativo(pluggyEm)}
            </span>
          )}
          {conciliacao.length>0&&(divergentes.length===0
            ?<Badge>confere com o banco</Badge>
            :<Badge color="new">{divergentes.length} cartão(ões) divergindo</Badge>)}
        </div>
        {/* `Btn small` tem 11px de fonte e 5px de padding: ~20px de altura, alvo
            pequeno demais no celular. No desktop fica como estava. */}
        <div style={{display:"flex",gap:6}}>
          <Btn small onClick={onCartoes} style={{minHeight:isMobile?40:undefined}}>💳 Cartões</Btn>
          {/* Reserva: o normal é o webhook do Pluggy disparar o sync sozinho.
              Serve para quando um aviso se perder. */}
          <Btn small active onClick={onAtualizar} disabled={pedindoSync}
            title="Relê o Pluggy agora (em até 5 min). Normalmente não é preciso: o Pluggy avisa sozinho."
            style={{minHeight:isMobile?40:undefined}}>
            {pedindoSync?"Pedindo…":"🔄 Atualizar"}
          </Btn>
        </div>
      </div>

      {erroSync&&(
        <div style={{marginTop:10,fontSize:"var(--fs-small)",color:C.red600,background:C.red50,border:`1px solid ${C.red100}`,padding:"8px 10px",borderRadius:8}}>
          ⚠️ {erroSync}
        </div>
      )}

      {bancoVelho&&(
        <div style={{marginTop:10,fontSize:"var(--fs-small)",color:C.amber600,background:C.amberSoft,border:`1px solid ${C.amber100}`,padding:"10px 12px",borderRadius:8,lineHeight:1.6}}>
          <strong>O Pluggy não vai ao banco desde {tempoRelativo(pluggyEm)}.</strong>{" "}
          Compras mais recentes que isso ainda não existem aqui, e o 🔄 acima não
          resolve — ele só relê o Pluggy.
          <div style={{marginTop:8,display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
            {itens.map(it=>(
              <a key={it.itemId} href={linkMeuPluggy(it.itemId)} target="_blank" rel="noreferrer"
                className="gf-btn"
                style={{fontSize:"var(--fs-meta)",padding:"6px 12px",borderRadius:8,fontWeight:700,
                  textDecoration:"none",background:C.amber600,color:"#241A05",
                  border:`1px solid ${C.amber600}`}}>
                ↗ Atualizar {it.nome} no Pluggy Passport
              </a>
            ))}
          </div>
          <div style={{marginTop:8,opacity:0.85}}>
            Lá tem o botão <strong>Atualizar</strong>: não pede senha, coleta
            sozinho em cerca de 1 min. O app recebe o resultado em alguns minutos,
            sem precisar clicar em nada aqui.
          </div>
        </div>
      )}

      {faturasPendentes.length>0&&(
        <div style={{marginTop:10,fontSize:"var(--fs-small)",color:C.amber600,background:C.amber50,border:`1px solid ${C.amber100}`,padding:"9px 11px",borderRadius:8,lineHeight:1.55}}>
          <strong>A fatura já fechou no banco, mas ainda não chegou pelo Open Finance</strong>
          <div style={{color:C.textDim}}>
            {faturasPendentes.map(c=>c.nome).join(" · ")}
          </div>
          <div style={{color:C.textMuted,fontSize:"var(--fs-meta)",marginTop:4}}>
            O total abaixo está <strong>incompleto</strong>: faltam as compras que só
            aparecem quando o Pluggy entrega a fatura fechada. Confira o valor na
            fatura do banco antes de fechar o mês.
          </div>
        </div>
      )}

      {divergentes.length>0&&(
        <div style={{marginTop:10,fontSize:"var(--fs-small)",color:C.amber600,background:C.amber50,border:`1px solid ${C.amber100}`,padding:"9px 11px",borderRadius:8,lineHeight:1.55}}>
          <strong>Total diferente do banco</strong>
          {divergentes.map(c=>(
            <div key={c.accountId} style={{color:C.textDim}}>
              {c.nome}: nós {fmtBRL(c.nosso)} · banco {fmtBRL(c.banco)} ·{" "}
              <strong style={{color:C.amber600}}>{c.dif>0?"+":""}{fmtBRL(c.dif)}</strong>
            </div>
          ))}
          <div style={{color:C.textMuted,fontSize:"var(--fs-meta)",marginTop:4}}>
            Normalmente é lançamento que o Pluggy não entregou. Confira na fatura do banco.
          </div>
        </div>
      )}

      {!isMobile&&conciliacao.length>0&&divergentes.length===0&&(
        <div style={{marginTop:8,fontSize:"var(--fs-meta)",color:C.textMuted}}>
          {conciliacao.map(c=>`${c.nome}: ${fmtBRL(c.nosso)}`).join("  ·  ")}
        </div>
      )}
    </div>
  );
}

// Lançamentos: a lista única do mês (fatura, contas, manuais e investimentos).
const COLS_LANC=["Data","Descrição","Categoria","Dono","Origem","Valor","Sua parte"];
const ACESSORES_LANC={
  // chaveData nivela ISO do Open Finance com o "dd/mm" das linhas manuais.
  "Data":r=>chaveData(r.data),"Descrição":r=>r.texto,"Categoria":r=>r.categoria,
  "Dono":r=>rotuloDono(r.dono),"Origem":r=>r.origemRotulo,"Valor":r=>r.valor,"Sua parte":r=>r.parte,
};


/** Tabela de fatura. Serve tanto para Open Finance quanto para linhas legadas. */
// Modal de confirmação — substitui as deleções instantâneas sem aviso.
/**
 * Acima de qualquer outro modal (z 1100): a confirmação nasce de dentro de um
 * painel aberto, como o editor de um lançamento, e com o mesmo z-index o painel
 * renderizado depois ficava por cima e escondia o botão de confirmar.
 */
function ConfirmModal({titulo,texto,onConfirm,onClose}){
  return(
    <Modal onClose={onClose} z={1100}>
      <h3 style={{fontSize:"var(--fs-lead)",fontWeight:600,margin:"0 0 8px",color:C.text}}>{titulo}</h3>
      <p style={{fontSize:"var(--fs-body)",color:C.textDim,margin:"0 0 18px",lineHeight:1.6}}>{texto}</p>
      <div style={{display:"flex",gap:8}}>
        <Btn danger onClick={()=>{onConfirm();onClose();}}>Confirmar</Btn>
        <Btn onClick={onClose}>Cancelar</Btn>
      </div>
    </Modal>
  );
}




/**
 * Configurações — fica fora das abas de trabalho de propósito.
 *
 * Junta as duas coisas que você configura uma vez e quase não mexe: o
 * dicionário de categorização e o cadastro de pessoas.
 */
const COLS_DICT=["Padrão","Dono","Classificação","Categoria","Obs","Usos",""];

/**
 * Select de categoria, agrupado por necessidade / desejo / investimento.
 * `vazio` é o rótulo da opção sem categoria (no dicionário, "regra" = deixar a
 * regra decidir; na lista de pendentes, "Categorizar…").
 */
function CategoriaSelect({value,onChange,vazio,style}){
  return(
    <select value={value||""} onChange={e=>onChange(e.target.value)} style={style}>
      <option value="">{vazio||"—"}</option>
      {Object.entries(GRUPOS).map(([g,rotulo])=>(
        <optgroup key={g} label={rotulo}>
          {Object.keys(CATEGORIAS).filter(c=>CATEGORIAS[c]===g)
            .map(c=><option key={c} value={c}>{c}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

/**
 * Cartão "Categorias" da Config: quanto do mês já tem categoria e, abaixo, o
 * que falta — cada pendência se resolve ali mesmo, sem ir ao dicionário.
 */
/** Como mostrar o valor de um item do plano: regra em %, o resto em reais. */
const fmtMeta=(tipo,v)=>v==null?"—":TIPOS_PCT.includes(tipo)?`${v}%`:tipo==="BANDA"||tipo==="INCLINACAO"?`± ${v} p.p.`
  :tipo==="FORA"?(v>0?"fora":"dentro"):fmtBRL0(v);
const NOME_CHAVE={NEC:"Necessidades",DES:"Desejos",INV:"Investimento",MENSAL:"Aporte mensal",RESERVA:"Reserva",
  RF:"Renda fixa",CRIPTO:"Cripto",BOLSA:"Bolsa",OUTRO:"Outros","CRIPTO/OUTRAS":"Outras (sem alvo próprio)",
  "MODO/DEFI":"DeFi (stake, LP, carteira DeFi)",PADRAO:"Padrão (chave sem banda própria)"};
/** Nome de exibição de uma chave da METAS. CRIPTO/BTC vira BTC. */
const nomeChave=ch=>NOME_CHAVE[String(ch).toUpperCase()]||NOME_CHAVE[ch]||(/^CRIPTO\//i.test(ch)?String(ch).slice(7).toUpperCase():ch);
const SUGESTOES_ALOC=["CRIPTO/BTC","CRIPTO/ETH","CRIPTO/SOL","CRIPTO/OUTRAS"];

/**
 * Plano como cadastro: cada item com o valor que vale no mês aberto e o
 * histórico de vigências. Mudar é sempre "nova vigência a partir de [mês]" —
 * o passado não é reescrito, e cada mês antigo continua julgado pela regra que
 * valia nele. Nada de fase de vida na tela: daqui a cinco anos é o mesmo
 * cadastro, com mais linhas. Por trás, a mesma aba METAS, sem migração.
 */
function CadPlano({metas,onMetas,mesRef,isMobile,onConfirmar,nomesCaixas}){
  const [aberto,setAberto]=useState({});
  const [modal,setModal]=useState(null);      // {tipo,chave,novaCategoria?}
  const [form,setForm]=useState({mes:"",valor:"",obs:"",chave:""});
  const vig=metasVigentes(metas,mesRef);
  const avisos=avisosMetas(metas);
  const tetos=[...new Set((metas||[]).filter(m=>m.tipo==="TETO"&&m.chave).map(m=>m.chave))]
    .sort((a,b)=>Object.keys(GRUPOS).indexOf(CATEGORIAS[a])-Object.keys(GRUPOS).indexOf(CATEGORIAS[b])||a.localeCompare(b));
  // Política: a linha vigente é a de início mais recente que já começou, a
  // mesma regra do metasVigentes (e vigenciasDe ordena por início, desc).
  const vale=(tipo,chave)=>TIPOS_POLITICA.includes(tipo)?vigenciasDe(metas,tipo,chave).find(m=>metaValeEm(m,mesRef))?.valor
    :tipo==="REGRA"?vig.regra[chave]:tipo==="TETO"?vig.tetos[chave]
    :tipo==="APORTE"?vig.aporte?.valor:vig.metas[chave];
  const chavesDe=(tipo,filtro)=>[...new Set((metas||[]).filter(m=>m.tipo===tipo&&m.chave&&(!filtro||filtro(m.chave))).map(m=>m.chave))].sort();
  const chavesAtivo=chavesDe("ALOC",k=>/^CRIPTO\//i.test(k))
    .sort((x,y)=>(/OUTRAS$/i.test(x)-/OUTRAS$/i.test(y))||((vale("ALOC",y)??-1)-(vale("ALOC",x)??-1))||x.localeCompare(y));
  const chavesMeta=chavesDe("META");
  const somaClasses=CLASSES_ALOC.reduce((s,k)=>s+(vig.aloc[k]||0),0);
  const somaAtivos=Object.entries(vig.aloc).filter(([k])=>k.startsWith("CRIPTO/")).reduce((s,[,v])=>s+v,0);
  const desde=(tipo,chave)=>vigenciasDe(metas,tipo,chave).find(m=>metaValeEm(m,mesRef))?.mesInicio;

  const abrir=(tipo,chave)=>{
    const atual=chave?vale(tipo,chave):null;
    setForm({mes:mesProximo(mesRef),valor:atual!=null?String(atual):tipo==="FORA"?"1":"",obs:"",chave:chave||""});
    setModal({tipo,chave,prefixo:tipo==="ALOC"&&!chave?"CRIPTO/":""});
  };
  // A chave digitada: ativo de cripto vira CRIPTO/<SÍMBOLO>; o resto, maiúscula (menos FORA, que é nome de caixa).
  const chaveForm=modal?.chave||(modal?.prefixo&&form.chave.trim()
    ?modal.prefixo+form.chave.trim().toUpperCase().replace(/^CRIPTO\//,"")
    :modal?.tipo==="FORA"||modal?.tipo==="TETO"?form.chave:form.chave.trim().toUpperCase());
  const valorNum=parseBRL(form.valor);
  const pol=TIPOS_POLITICA.includes(modal?.tipo);
  const erro=!chaveForm?(modal?.tipo==="TETO"?"Escolha a categoria.":modal?.tipo==="FORA"?"Escolha a caixa.":"Escolha a chave.")
    :modal?.tipo==="ALOC"&&!chaveAlocValida(chaveForm)?"Ativo: use o símbolo (BTC, SOL, ETH...).":
    modal?.tipo==="BANDA"&&!(chaveAlocValida(chaveForm)||chaveForm==="PADRAO")?"A banda vale para uma chave de alocação ou PADRAO."
    :!ehMesKey(form.mes)?"Escolha o mês em que começa."
    :pol&&!String(form.valor).trim()?"Digite o valor."
    :pol&&modal.tipo!=="BANDA"?(valorNum<0?"O valor não pode ser negativo.":"")
    :!(valorNum>0)?"O valor precisa ser maior que zero.":"";
  const erroFinal=erro||(TIPOS_PCT.includes(modal?.tipo)&&valorNum>100?"Porcentagem acima de 100.":"");
  const salvar=()=>{
    if(erroFinal) return;
    onMetas(gravarVigencia(metas,{tipo:modal.tipo,chave:chaveForm,valor:valorNum,mesInicio:form.mes,obs:form.obs.trim()},uid()));
    setModal(null);
  };

  const grupo=(titulo,desc,tipo,chaves,extra)=>(
    <div className={cn(CARTAO_E2,"mb-3.5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-strong font-semibold">{titulo}</span>
        {extra?.soma!=null&&(
          <span className={cn("text-meta tabular-nums",Math.abs(extra.soma-100)>0.01?"text-gf-amber-600":"text-gf-text-dim")}>
            soma em {mesLabelCurto(mesRef)}: {+extra.soma.toFixed(2)}%
          </span>
        )}
      </div>
      <div className="text-small text-gf-text-dim">{desc}</div>
      <div className="mt-2">
        {chaves.length===0&&<p className="my-2 text-small text-gf-text-muted">Nenhum cadastrado.</p>}
        {chaves.map(ch=>{
          const hs=vigenciasDe(metas,tipo,ch);
          const k=tipo+"|"+ch;
          const cor=tipo==="REGRA"?COR_GRUPO[ch]:tipo==="TETO"?COR_GRUPO[CATEGORIAS[ch]]
            :tipo==="ALOC"?CLASSES_PATRIMONIO[ch]?.cor:null;
          const d=desde(tipo,ch);
          return(
            <div key={ch} className="border-b border-gf-border-soft py-2.5 last:border-b-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="flex min-w-0 flex-1 basis-40 items-center gap-2 text-body">
                  {cor&&<PontoCor cor={cor}/>}
                  <span className="truncate">{nomeChave(ch)}</span>
                  {tipo==="REGRA"&&<span className="rounded bg-gf-surface-alt px-1.5 text-micro text-gf-text-dim">{SENTIDO_GRUPO[ch]}</span>}
                </span>
                <b className="w-24 text-right text-body tabular-nums">{fmtMeta(tipo,vale(tipo,ch))}</b>
                <span className="w-28 text-meta text-gf-text-dim">
                  {d?`desde ${mesLabelCurto(d)}`
                    :(()=>{const f=hs.map(h=>h.mesInicio).filter(m=>ehMesKey(m)&&m>mesRef).sort()[0];
                      return f?`começa em ${mesLabelCurto(f)}`:"não vale agora";})()}
                </span>
                <button onClick={()=>setAberto(x=>({...x,[k]:!x[k]}))} aria-expanded={!!aberto[k]}
                  className="gf-btn inline-flex w-28 items-center gap-1 rounded text-meta text-gf-teal-600">
                  <ChevronDown className={cn("size-3.5 transition-transform",aberto[k]&&"rotate-180")}/>
                  {hs.length} vigência{hs.length===1?"":"s"}
                </button>
                <button onClick={()=>abrir(tipo,ch)}
                  className="gf-btn rounded-lg border border-gf-border px-2.5 py-1 text-small text-gf-text-dim hover:border-gf-teal-100 hover:text-gf-text">
                  Nova vigência
                </button>
              </div>
              {aberto[k]&&(
                <div className="mt-2 rounded-lg bg-gf-surface-alt px-3 py-1.5">
                  {hs.map((h,i)=>(
                    <div key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1 text-small">
                      <span className={cn("inline-block size-2 shrink-0 rounded-full",metaValeEm(h,mesRef)?"bg-gf-teal-600":"bg-gf-text-muted")}/>
                      <span className="w-44 text-gf-text-dim">
                        {ehMesKey(h.mesInicio)?`de ${mesLabelCurto(h.mesInicio)}`:"desde sempre"} {h.ate?`até ${mesLabelCurto(h.ate)}`:i===0?"em diante":""}
                      </span>
                      <b className="tabular-nums">{fmtMeta(tipo,h.valor)}</b>
                      <span className="min-w-0 flex-1 truncate text-meta text-gf-text-muted">{h.obs}</span>
                      <button title="Apagar esta vigência" aria-label="Apagar esta vigência"
                        onClick={()=>onConfirmar({titulo:"Apagar esta vigência?",
                          texto:`${nomeChave(ch)}: ${fmtMeta(tipo,h.valor)} a partir de ${mesLabelCurto(h.mesInicio)}. Os meses dela passam a seguir a vigência anterior.`,
                          onConfirm:()=>onMetas(metas.filter(m=>m.id!==h.id))})}
                        className="gf-btn rounded p-1 text-gf-text-muted hover:text-gf-red-600"><X className="size-3.5"/></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {extra?.novo&&(
        <button onClick={()=>abrir(tipo,"")}
          className="gf-btn mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-gf-border px-3 text-small text-gf-text-dim hover:border-gf-teal-100 hover:text-gf-text">
          <Plus className="size-4"/>{extra.novo}
        </button>
      )}
    </div>
  );

  return(
    <div>
      <p className="mt-0 mb-3.5 text-small leading-relaxed text-gf-text-dim">
        Cada item mostra o que vale em <b className="text-gf-text">{mesLabel(mesRef).toLowerCase()}</b> e o histórico.
        Mudar é sempre <b className="text-gf-text">nova vigência a partir de um mês</b>: o passado não muda, e cada mês
        antigo continua julgado pelo valor que valia nele.
      </p>
      {avisos.length>0&&(
        <div className="mb-3.5 rounded-xl border border-gf-amber-100 bg-gf-amber-50 px-3 py-2">
          {avisos.map((a,i)=>(
            <div key={i} className="flex items-start gap-1.5 text-small text-gf-amber-600">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0"/>{a}
            </div>
          ))}
        </div>
      )}
      {grupo("Regra do mês","Quanto da renda vai para cada grupo. Necessidade e desejo são teto; investimento é piso.","REGRA",["NEC","DES","INV"])}
      {grupo("Aporte mensal","Quanto investir por mês.","APORTE",["MENSAL"])}
      {grupo("Metas de saldo","O valor alvo da reserva.","META",["RESERVA"])}
      {grupo("Tetos por categoria","O limite de gasto de cada categoria, na sua parte.","TETO",tetos)}
      <button onClick={()=>abrir("TETO","")}
        className="gf-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-gf-border px-3 text-small text-gf-text-dim hover:border-gf-teal-100 hover:text-gf-text">
        <Plus className="size-4"/>Teto para outra categoria
      </button>

      {/* A política de investimento (E3-H3). Vale para a carteira sem a Reserva e
          sem as caixas fora; é o que a seção Risco de Investimentos compara. */}
      <div className="mt-6 mb-2.5">
        <div className="text-lead font-bold">Política de investimento</div>
        <p className="mt-0.5 mb-0 text-small leading-relaxed text-gf-text-dim">
          Como a carteira se divide. A base é o patrimônio sem a Reserva (que tem META e PRIORIDADE) e sem as caixas
          fora da alocação. Investimentos › Risco compara o atual com o alvo e a banda.
        </p>
      </div>
      {grupo("Alocação por classe","% da carteira em cada classe. Soma 100.","ALOC",CLASSES_ALOC,{soma:somaClasses})}
      {grupo("Alocação dentro da cripto","% da cripto em cada ativo. Token embrulhado e stake líquido contam no ativo de base (JitoSOL é SOL); o que não tiver alvo próprio cai em Outras. Soma 100.",
        "ALOC",chavesAtivo,{novo:"Alvo para um ativo",soma:chavesAtivo.length?somaAtivos:null})}
      {grupo("Modo","% da cripto em DeFi; o resto é spot. O modo vem da carteira (Cadastros › Carteiras) e pode ser trocado token a token.","ALOC",["MODO/DEFI"])}
      {grupo("Bandas","Tolerância em pontos percentuais em volta do alvo. Fora dela, a classe ou o ativo aparece como acima ou abaixo.",
        "BANDA",[...new Set(["PADRAO",...chavesDe("BANDA").map(k=>k.toUpperCase())])],{novo:"Banda para uma chave"})}
      {grupo("Prioridade no aporte","% do aporte que vai para a caixa enquanto ela estiver abaixo da META. Batida a meta, o % volta para a alocação.",
        "PRIORIDADE",chavesMeta)}
      {grupo("Piso em zona de compra","% mínimo do aporte (depois da prioridade) para a classe enquanto o BTC estiver em zona de compra (≤p35), mesmo acima do alvo. A zona chega com as leituras de mercado.","PISO",["CRIPTO"])}
      {grupo("Inclinação pela zona","p.p. somados ao alvo da cripto pela zona do BTC: +I até p10, +I/2 até p35, 0 até p65, −I/2 até p90, −I acima. Cada ativo com zona inclina metade, pela zona dele. Só mexe no aporte sugerido; a banda segue o alvo cadastrado.","INCLINACAO",["CRIPTO"])}
      {grupo("Caixas fora da alocação","Caixa com dono ou função própria: aparece no patrimônio, mas não entra na base da alocação.",
        "FORA",chavesDe("FORA"),{novo:"Tirar uma caixa da alocação"})}

      {modal&&(
        <PainelResponsivo isMobile={isMobile} onClose={()=>setModal(null)}
          titulo={`Nova vigência · ${modal.chave?nomeChave(modal.chave):({TETO:"teto",ALOC:"ativo",BANDA:"banda",FORA:"caixa fora"}[modal.tipo]||modal.tipo.toLowerCase())}`}
          descricao={modal.chave&&vale(modal.tipo,modal.chave)!=null
            ?`Hoje vale ${fmtMeta(modal.tipo,vale(modal.tipo,modal.chave))}. O passado não muda: cada mês continua com o valor que valia nele.`
            :"O passado não muda: cada mês continua com o valor que valia nele."}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {!modal.chave&&modal.tipo==="TETO"&&(
              <CampoEditor rot="Categoria">
                <CategoriaSelect value={form.chave} vazio="Escolher…" onChange={v=>setForm(f=>({...f,chave:v}))}
                  style={isMobile?selM:sel}/>
              </CampoEditor>
            )}
            {!modal.chave&&(modal.tipo==="ALOC"||modal.tipo==="BANDA")&&(
              <CampoEditor rot={modal.tipo==="ALOC"?"Ativo (símbolo)":"Chave"}>
                <input value={form.chave} list={"gf-chaves-"+modal.tipo} spellCheck={false} autoComplete="off"
                  placeholder={modal.tipo==="ALOC"?"ex.: BTC":"ex.: CRIPTO"}
                  onChange={e=>setForm(f=>({...f,chave:e.target.value}))} style={isMobile?inpM:inp}/>
                <datalist id={"gf-chaves-"+modal.tipo}>
                  {(modal.tipo==="ALOC"?SUGESTOES_ALOC.map(k=>k.slice(7))
                    :[...CLASSES_ALOC,...SUGESTOES_ALOC,"MODO/DEFI",...chavesAtivo.map(k=>k.toUpperCase())])
                    .filter((k,i,a)=>a.indexOf(k)===i).map(k=><option key={k} value={k}/>)}
                </datalist>
              </CampoEditor>
            )}
            {!modal.chave&&modal.tipo==="FORA"&&(
              <CampoEditor rot="Caixa">
                <select value={form.chave} onChange={e=>setForm(f=>({...f,chave:e.target.value}))} style={isMobile?selM:sel}>
                  <option value="">Escolher…</option>
                  {(nomesCaixas||[]).filter(n=>!chavesDe("FORA").includes(n)).map(n=><option key={n} value={n}>{n}</option>)}
                </select>
              </CampoEditor>
            )}
            <CampoEditor rot="A partir de">
              <input type="month" value={form.mes} onChange={e=>setForm(f=>({...f,mes:e.target.value}))}
                style={isMobile?inpM:inp}/>
            </CampoEditor>
            {modal.tipo==="FORA"?(
              <CampoEditor rot="Na alocação">
                <select value={form.valor} onChange={e=>setForm(f=>({...f,valor:e.target.value}))} style={isMobile?selM:sel}>
                  <option value="1">Fora da alocação</option>
                  <option value="0">Dentro (volta a contar)</option>
                </select>
              </CampoEditor>
            ):(
              <CampoEditor rot={TIPOS_PCT.includes(modal.tipo)?"Valor (%)":modal.tipo==="BANDA"?"Tolerância (p.p.)":modal.tipo==="INCLINACAO"?"Inclinação (p.p.)":"Valor (R$)"}>
                <input value={form.valor} inputMode="decimal" onChange={e=>setForm(f=>({...f,valor:e.target.value}))}
                  style={isMobile?inpM:inp}/>
              </CampoEditor>
            )}
            <CampoEditor rot="Motivo (opcional)">
              <input value={form.obs} placeholder="ex.: aumento do condomínio"
                onChange={e=>setForm(f=>({...f,obs:e.target.value}))} style={isMobile?inpM:inp}/>
            </CampoEditor>
          </div>
          <div className="mt-4 flex items-center justify-end gap-3">
            {erroFinal&&<span className="flex-1 text-small text-gf-amber-600">{erroFinal}</span>}
            <button onClick={()=>setModal(null)} className="gf-btn rounded-lg px-3 py-2 text-small text-gf-text-dim">Cancelar</button>
            <button onClick={salvar} disabled={!!erroFinal}
              className="gf-btn rounded-lg bg-gf-teal-600 px-3.5 py-2 text-small font-bold text-[#06241D] disabled:opacity-40">
              Salvar vigência
            </button>
          </div>
        </PainelResponsivo>
      )}
    </div>
  );
}

function CardCategorias({cobertura,mesRef,onCategorizar,isMobile}){
  const pct=Math.round(cobertura.pct*100);
  const pend=cobertura.semCategoria.slice(0,15);
  return(
    <div style={card}>
      <SectionLabel>Categorias · {mesLabel(mesRef)}</SectionLabel>
      <p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 10px",lineHeight:1.6}}>
        Cada gasto cai numa categoria, e cada categoria em necessidade, desejo ou
        investimento. É a base da tela Metas. Conta só a sua parte, pelo valor.
      </p>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",
        gap:8,flexWrap:"wrap",marginBottom:6}}>
        <span style={{fontSize:"var(--fs-strong)",fontWeight:600,color:pct>=90?C.green600:C.amber600,
          fontVariantNumeric:"tabular-nums"}}>{pct}% categorizado</span>
        <span style={{fontSize:"var(--fs-meta)",color:C.textMuted,fontVariantNumeric:"tabular-nums"}}>
          {fmtBRL(cobertura.comCategoria)} de {fmtBRL(cobertura.total)}
        </span>
      </div>
      <ProgressBar pct={pct} color={pct>=90?C.green600:C.amber600}/>
      {pend.length===0
        ?<div style={{marginTop:12}}><EmptyState icon="🏷️">Tudo categorizado neste mês.</EmptyState></div>
        :<div style={{marginTop:12}}>
          <p style={{fontSize:"var(--fs-meta)",color:C.textMuted,margin:"0 0 6px"}}>
            Sem categoria{cobertura.semCategoria.length>pend.length?` (os ${pend.length} maiores)`:""}:
          </p>
          {pend.map(s=>(
            <div key={s.texto} style={{display:"flex",alignItems:"center",gap:10,flexWrap:isMobile?"wrap":"nowrap",
              padding:"8px 0",borderTop:`1px solid ${C.borderSoft}`}}>
              {/* minWidth:0 deixa o texto encolher: sem ele o flex item tem piso
                  de min-content e a descrição longa empurra a linha para fora. */}
              <div style={{flex:"1 1 200px",minWidth:0}}>
                <div style={{fontSize:"var(--fs-body)",color:C.text,overflow:"hidden",
                  textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={s.texto}>{s.texto}</div>
                <div style={{fontSize:"var(--fs-meta)",color:C.textMuted,fontVariantNumeric:"tabular-nums"}}>
                  {fmtBRL(s.valor)}{s.n>1?` · ${s.n} lançamentos`:""}
                </div>
              </div>
              <CategoriaSelect vazio="Categorizar…" onChange={c=>onCategorizar(s.texto,c)}
                style={isMobile?{...selM,flex:"1 1 100%"}:{...sel,width:"auto",minWidth:170}}/>
            </div>
          ))}
          <p style={{fontSize:"var(--fs-meta)",color:C.textMuted,marginTop:8,lineHeight:1.5}}>
            Escolher aqui ensina o dicionário só a categoria: o dono de cada
            lançamento continua como está.
          </p>
        </div>}
    </div>
  );
}

const COLS_METAS=["Tipo","Chave","Valor","De","Até","Obs",""];
const ACESSORES_METAS={
  "Tipo":m=>m.tipo,"Chave":m=>m.chave,"Valor":m=>Number(m.valor)||0,
  "De":m=>m.mesInicio,"Até":m=>m.mesFim,"Obs":m=>m.obs,
};
const ROTULO_CHAVE={NEC:"Necessidades (teto)",DES:"Desejos (teto)",INV:"Investimento (piso)",
  MENSAL:"Todo mês",RESERVA:"Reserva de emergência"};

/** O select de chave muda conforme o tipo: grupo, categoria ou chave fixa. */
function ChaveMetaSelect({m,onChange,style}){
  if(m.tipo==="TETO") return <CategoriaSelect value={m.chave} vazio="Categoria…" onChange={onChange} style={style}/>;
  // Chave livre (ALOC, BANDA, PRIORIDADE, FORA): texto, conferido pelo avisosMetas.
  if(TIPOS_META[m.tipo]&&!TIPOS_META[m.tipo].chaves)
    return <input value={m.chave} spellCheck={false} placeholder="chave" onChange={e=>onChange(e.target.value)} style={style}/>;
  const chaves=TIPOS_META[m.tipo]?.chaves||[];
  return(
    <select value={m.chave} onChange={e=>onChange(e.target.value)} style={style}>
      {!chaves.includes(m.chave)&&<option value={m.chave}>{m.chave||"—"}</option>}
      {chaves.map(c=><option key={c} value={c}>{ROTULO_CHAVE[c]||c}</option>)}
    </select>
  );
}

/**
 * Editor da aba METAS. Uma tabela só, de linhas tipo/chave/valor/vigência: é a
 * forma que aguenta fases (a regra muda no mês da mudança, o aporte muda três
 * vezes no ano) sem coluna nova. O resumo no topo traduz as linhas no plano que
 * vale no mês selecionado — é ele que diz se a tabela está certa.
 */
function CardMetas({metas,onMetas,mesRef,isMobile}){
  const [sort,toggleSort,definirSort]=useSort();
  const vig=metasVigentes(metas,mesRef);
  const avisos=avisosMetas(metas);
  const visiveis=ordenarLinhas(metas,sort,ACESSORES_METAS);
  const upd=(id,campo,v)=>onMetas(metas.map(m=>{
    if(m.id!==id) return m;
    const n={...m,[campo]:v};
    // Trocar o tipo invalida a chave: começa pela primeira que o tipo aceita.
    if(campo==="tipo") n.chave=TIPOS_META[v]?.chaves?.[0]||"";
    return n;
  }));
  const rm=id=>onMetas(metas.filter(m=>m.id!==id));
  const add=()=>onMetas([...metas,{id:uid(),tipo:"TETO",chave:"",valor:0,mesInicio:mesRef,mesFim:"",obs:""}]);
  const r=vig.regra;
  const somaTetos=Object.values(vig.tetos).reduce((s,v)=>s+v,0);

  const campoTipo=(m,st)=>(
    <select value={m.tipo} onChange={e=>upd(m.id,"tipo",e.target.value)} style={st}>
      {!TIPOS_META[m.tipo]&&<option value={m.tipo}>{m.tipo||"—"}</option>}
      {Object.entries(TIPOS_META).map(([k,t])=><option key={k} value={k}>{t.rotulo}</option>)}
    </select>
  );
  const campoValor=(m,st)=>(
    <input type="number" inputMode="decimal" min="0" step="any" value={m.valor||""}
      onChange={e=>upd(m.id,"valor",parseFloat(e.target.value)||0)} style={st}/>
  );
  // type="month" devolve exatamente "2027-04" — o formato da chave de mês.
  const campoMes=(m,campo,st)=>(
    <input type="month" value={ehMesKey(m[campo])?m[campo]:""} title={m[campo]}
      onChange={e=>upd(m.id,campo,e.target.value)} style={st}/>
  );

  return(
    <div style={card}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",
        gap:8,flexWrap:"wrap",marginBottom:4}}>
        <SectionLabel>Metas do orçamento</SectionLabel>
        <Btn active small onClick={add}>+ Linha</Btn>
      </div>
      <p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 12px",lineHeight:1.6}}>
        A regra do mês, os tetos por categoria, o aporte e a meta da reserva. Cada
        linha vale de “De” até “Até”; sem “Até”, vale até outra linha da mesma
        chave começar. É assim que o plano muda no mês da mudança sem apagar o antigo.
      </p>

      <div style={{background:C.surfaceAlt,borderRadius:10,padding:"10px 12px",marginBottom:12}}>
        <div style={{fontSize:"var(--fs-micro)",color:C.textMuted,textTransform:"uppercase",
          letterSpacing:"0.06em",marginBottom:4}}>Em vigor em {mesLabel(mesRef)}</div>
        <div style={{fontSize:"var(--fs-body)",color:C.text,lineHeight:1.7,fontVariantNumeric:"tabular-nums"}}>
          {r.NEC==null&&r.DES==null&&r.INV==null
            ?<span style={{color:C.amber600}}>Sem regra para este mês.</span>
            :<>Necessidades ≤ {r.NEC??"—"}% · Desejos ≤ {r.DES??"—"}% · Investimento ≥ {r.INV??"—"}%</>}
          <br/>
          Aporte: {vig.aporte?fmtBRL(vig.aporte.valor):"—"}
          {" · "}Reserva: {vig.metas.RESERVA?fmtBRL(vig.metas.RESERVA):"—"}
          {" · "}{Object.keys(vig.tetos).length} tetos ({fmtBRL(somaTetos)})
        </div>
      </div>

      {avisos.length>0&&(
        <div style={{border:`1px solid ${C.amber100}`,background:C.amber50,borderRadius:10,
          padding:"8px 12px",marginBottom:12}}>
          {avisos.map((a,i)=>(
            <div key={i} style={{fontSize:"var(--fs-small)",color:C.amber600,lineHeight:1.6}}>⚠️ {a}</div>
          ))}
        </div>
      )}

      {metas.length===0
        ?<EmptyState icon="🎯">Nenhuma meta ainda. Use “+ Linha”.</EmptyState>
        :isMobile?(
          <>
            <BarraOrdenacao cols={COLS_METAS} sort={sort} definir={definirSort}/>
            <div className="grid grid-cols-1 gap-2">
              {visiveis.map(m=>(
                <CardForm key={m.id} onRemover={()=>rm(m.id)}>
                  <CampoCard label="Tipo" largo>{campoTipo(m,selM)}</CampoCard>
                  <CampoCard label="Chave" largo>
                    <ChaveMetaSelect m={m} onChange={v=>upd(m.id,"chave",v)} style={selM}/>
                  </CampoCard>
                  <CampoCard label={TIPOS_PCT.includes(m.tipo)?"Valor (%)":m.tipo==="BANDA"?"Valor (p.p.)":m.tipo==="FORA"?"1 fora, 0 dentro":"Valor (R$)"}>{campoValor(m,inpM)}</CampoCard>
                  <CampoCard label="De">{campoMes(m,"mesInicio",inpM)}</CampoCard>
                  <CampoCard label="Até">{campoMes(m,"mesFim",inpM)}</CampoCard>
                  <CampoCard label="Obs" largo>
                    <input value={m.obs||""} onChange={e=>upd(m.id,"obs",e.target.value)} style={inpM}/>
                  </CampoCard>
                </CardForm>
              ))}
            </div>
          </>
        ):<div style={{overflowX:"auto"}}>
          <table style={{width:"100%",fontSize:"var(--fs-small)",borderCollapse:"collapse",minWidth:760}}>
            <Thead cols={COLS_METAS} sort={sort} toggle={toggleSort}/>
            <tbody>{visiveis.map(m=>(
              <tr key={m.id}>
                <td style={{...td,minWidth:150}}>{campoTipo(m,{...sel,width:"100%"})}</td>
                <td style={{...td,minWidth:150}}>
                  <ChaveMetaSelect m={m} onChange={v=>upd(m.id,"chave",v)} style={{...sel,width:"100%"}}/>
                </td>
                <td style={{...td,minWidth:90}}>{campoValor(m,{...inp,width:"100%"})}</td>
                <td style={{...td,minWidth:130}}>{campoMes(m,"mesInicio",{...inp,width:"100%"})}</td>
                <td style={{...td,minWidth:130}}>{campoMes(m,"mesFim",{...inp,width:"100%"})}</td>
                <td style={{...td,minWidth:100}}>
                  <input value={m.obs||""} onChange={e=>upd(m.id,"obs",e.target.value)}
                    style={{...inp,width:"100%"}}/>
                </td>
                <td style={td}><Btn danger small title="Remover" onClick={()=>rm(m.id)}>✕</Btn></td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
    </div>
  );
}

/**
 * As partes de Cadastros que vieram da Config: o plano, categorias e
 * dicionário, e pessoas. `secao` diz qual mostrar.
 */
function PainelConfig({secao,dict,onDict,pessoas,onPessoas,usoDoDict,isMobile,cobertura,mesRef,onCategorizar,metas,onMetas,onConfirmar,nomesCaixas}){
  const [nova,setNova]=useState("");
  const [filtroDict,setFiltroDict]=useState("");
  const [sort,toggleSort,definirSort]=useSort();
  // "Usos" depende de usoDoDict, então o mapa se monta aqui e não no módulo.
  const acessoresDict={
    "Padrão":d=>d.key,"Dono":d=>d.dono,"Classificação":d=>d.parcelas,
    "Categoria":d=>d.categoria,"Obs":d=>d.obs,"Usos":d=>usoDoDict[d.key]||0,
  };

  const addPessoa=()=>{
    const n=nova.trim();
    if(!n) return;
    // Nome do casal ou repetido não entra: viraria duplicata nos totais.
    if(CASAL.includes(n)||n===DIVIDIDO||pessoas.some(p=>normalize(p)===normalize(n))){
      setNova(""); return;
    }
    onPessoas([...pessoas,n]); setNova("");
  };
  const visiveis=ordenarLinhas(
    filtroDict?dict.filter(d=>normalize(d.key).includes(normalize(filtroDict))):dict,
    sort,acessoresDict);

  return(
    <div>
      {secao==="plano"&&<>
        <CadPlano metas={metas} onMetas={onMetas} mesRef={mesRef} isMobile={isMobile} onConfirmar={onConfirmar}
          nomesCaixas={nomesCaixas}/>
        {/* A tabela crua continua, recolhida: é por ela que se corrige um "até"
            ou uma linha que a planilha devolveu ilegível. */}
        <details className="mt-5">
          <summary className="mb-3 cursor-pointer text-small text-gf-text-dim">Linhas da aba METAS (avançado)</summary>
          <CardMetas metas={metas} onMetas={onMetas} mesRef={mesRef} isMobile={isMobile}/>
        </details>
      </>}

      {secao==="categorias"&&<>
        {cobertura&&<CardCategorias cobertura={cobertura} mesRef={mesRef}
          onCategorizar={onCategorizar} isMobile={isMobile}/>}
        <div className={cn(CARTAO_E2,"mb-3.5")}>
          <div className="text-strong font-semibold">Categorias</div>
          <div className="text-small text-gf-text-dim">Cada categoria pertence a um grupo fixo. A lista vive no código.</div>
          {Object.keys(GRUPOS).map(g=>(
            <div key={g}>
              <Rotulo className="mt-3.5 mb-1.5 flex items-center gap-1.5"><PontoCor cor={COR_GRUPO[g]}/>{GRUPOS[g]}</Rotulo>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(CATEGORIAS).filter(k=>CATEGORIAS[k]===g).map(k=>(
                  <span key={k} className="rounded-full border border-gf-border px-2.5 py-0.5 text-small text-gf-text-dim">{k}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </>}

      {secao==="pessoas"&&<div style={card}>
        <SectionLabel>Pessoas</SectionLabel>
        <p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 12px",lineHeight:1.6}}>
          Quem mais usa o cartão de vocês. Aparecem no campo Dono e podem entrar
          na divisão de um lançamento. O que for atribuído a elas sai das despesas
          do casal e vira “a receber” no checklist.
        </p>
        <div style={{display:"flex",gap:6,marginBottom:12,flexWrap:"wrap"}}>
          <input value={nova} onChange={e=>setNova(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter")addPessoa();}}
            placeholder="Nome (ex.: Rafael)" style={{...inp,maxWidth:220}}/>
          <Btn active small onClick={addPessoa} disabled={!nova.trim()}>+ Adicionar</Btn>
        </div>
        {pessoas.length===0
          ?<EmptyState icon="👥">Ninguém cadastrado ainda.</EmptyState>
          :pessoas.map(p=>(
            <div key={p} style={{display:"flex",alignItems:"center",justifyContent:"space-between",
              gap:10,padding:"9px 0",borderTop:`1px solid ${C.borderSoft}`}}>
              <span style={{fontSize:"var(--fs-body)",color:C.text}}>{p}</span>
              <Btn danger small title="Remover"
                onClick={()=>onPessoas(pessoas.filter(x=>x!==p))}>✕</Btn>
            </div>
          ))}
        {pessoas.length>0&&(
          <p style={{fontSize:"var(--fs-meta)",color:C.textMuted,marginTop:10,lineHeight:1.5}}>
            Remover alguém daqui não mexe nos lançamentos já classificados —
            eles continuam com o nome gravado.
          </p>
        )}
      </div>}

      {secao==="categorias"&&<div style={card}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",
          gap:8,flexWrap:"wrap",marginBottom:4}}>
          <SectionLabel>Dicionário ({dict.length})</SectionLabel>
          <input value={filtroDict} onChange={e=>setFiltroDict(e.target.value)}
            placeholder="filtrar…" style={{...inp,maxWidth:160,fontSize:"var(--fs-small)"}}/>
        </div>
        <p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 12px",lineHeight:1.6}}>
          Cada padrão casa por trecho da descrição, sem acento e sem
          maiúsculas. É o que faz a fatura chegar classificada sozinha.
        </p>
        {dict.length===0
          ?<EmptyState icon="🧠">Vazio. Use “Aprender” na fatura para ensinar.</EmptyState>
          :isMobile?(
            <>
              <BarraOrdenacao cols={COLS_DICT} sort={sort} definir={definirSort}/>
              <div className="grid grid-cols-1 gap-2">
                {visiveis.map((d,i)=>{
                  const idx=dict.indexOf(d);
                  const upd=(campo,v)=>onDict(dict.map((x,j)=>j===idx?{...x,[campo]:v}:x));
                  const usos=usoDoDict[d.key]||0;
                  return(
                    <CardForm key={d.key+i}
                      onRemover={()=>onDict(dict.filter((_,j)=>j!==idx))}
                      rodape={<span className={usos?undefined:"text-gf-amber-600"}>
                        {usos} uso{usos===1?"":"s"}
                      </span>}>
                      <CampoCard label="Padrão" largo>
                        <input value={d.key} onChange={e=>upd("key",e.target.value)}
                          style={{...inpM,fontFamily:"ui-monospace,monospace"}}/>
                      </CampoCard>
                      <CampoCard label="Dono">
                        <DonoSelect value={d.dono} pessoas={pessoas} width="100%"
                          onChange={v=>upd("dono",v)} style={{minHeight:40}}/>
                      </CampoCard>
                      <CampoCard label="Classificação">
                        <select value={d.parcelas} onChange={e=>upd("parcelas",e.target.value)}
                          style={selM}>{PARC_OPTS.map(o=><option key={o}>{o}</option>)}</select>
                      </CampoCard>
                      <CampoCard label="Categoria">
                        <CategoriaSelect value={d.categoria} vazio="(regra)"
                          onChange={v=>upd("categoria",v)} style={selM}/>
                      </CampoCard>
                      <CampoCard label="Obs" largo>
                        <input value={d.obs||""} onChange={e=>upd("obs",e.target.value)} style={inpM}/>
                      </CampoCard>
                    </CardForm>
                  );
                })}
              </div>
            </>
          ):<div style={{overflowX:"auto"}}>
            <table style={{width:"100%",fontSize:"var(--fs-small)",borderCollapse:"collapse",minWidth:640}}>
              <Thead cols={COLS_DICT} sort={sort} toggle={toggleSort}/>
              <tbody>{visiveis.map((d,i)=>{
                const idx=dict.indexOf(d);
                const upd=(campo,v)=>onDict(dict.map((x,j)=>j===idx?{...x,[campo]:v}:x));
                return(
                  <tr key={d.key+i}>
                    <td style={td}>
                      <input value={d.key} onChange={e=>upd("key",e.target.value)}
                        style={{...inp,width:"100%",minWidth:120,fontFamily:"ui-monospace,monospace"}}/>
                    </td>
                    <td style={td}>
                      <DonoSelect value={d.dono} pessoas={pessoas} width="100%"
                        onChange={v=>upd("dono",v)}/>
                    </td>
                    <td style={td}>
                      <select value={d.parcelas} onChange={e=>upd("parcelas",e.target.value)}
                        style={{...sel,width:"100%",minWidth:96}}>{PARC_OPTS.map(o=><option key={o}>{o}</option>)}</select>
                    </td>
                    <td style={td}>
                      <CategoriaSelect value={d.categoria} vazio="(regra)"
                        onChange={v=>upd("categoria",v)} style={{...sel,width:"100%",minWidth:120}}/>
                    </td>
                    <td style={td}>
                      <input value={d.obs||""} onChange={e=>upd("obs",e.target.value)}
                        style={{...inp,width:"100%",minWidth:80}}/>
                    </td>
                    <td style={{...td,color:usoDoDict[d.key]?C.textDim:C.amber600,
                      whiteSpace:"nowrap"}}>
                      {usoDoDict[d.key]||0}
                    </td>
                    <td style={td}>
                      <Btn danger small title="Remover"
                        onClick={()=>onDict(dict.filter((_,j)=>j!==idx))}>✕</Btn>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>}
        <p style={{fontSize:"var(--fs-meta)",color:C.textMuted,marginTop:10,lineHeight:1.5}}>
          “Usos” conta quantas transações carregadas casam com o padrão. Zero
          costuma ser padrão específico demais — normal em compra parcelada
          antiga, suspeito no resto.
        </p>
      </div>}
    </div>
  );
}

/**
 * Texto do resumo, na ótica de UMA pessoa.
 *
 * Cada valor já vem dividido — quem recebe vê o que precisa pagar, não o total
 * do casal. O saldo é renda menos o que essa pessoa já marcou como pago.
 */
// ── Telas do E2 ───────────────────────────────────────────────────────────────
// Cores dos grupos do plano. NÃO são a paleta do app: o teal, o azul e o roxo
// falham no daltonismo e já significam pessoa e status. Este trio passou nas
// seis checagens do validador de paleta (dark, superfície #171A20, todos os
// pares). Verde e vermelho ficam para status, sempre com ícone e texto.
const COR_GRUPO={NEC:"#338ced",DES:"#e76624",INV:"#00a888"};

const CARTAO_E2="min-w-0 rounded-[14px] border border-gf-border-soft bg-gf-surface p-3.5 md:px-[18px] md:py-4";
/**
 * Duas colunas que terminam na mesma altura. O grid estica as duas colunas
 * (sem `items-start`), cada coluna é uma pilha flex, e o cartão marcado com
 * ESTICA cresce até o fim dela. Sem isso, uma coluna acabava 17px antes da
 * outra, o que parece erro de alinhamento, não respiro.
 */
const DUAS_COLUNAS="grid grid-cols-1 gap-3.5";
const COLUNA="flex min-w-0 flex-col gap-3.5";
const ESTICA="md:flex-1";

function Rotulo({children,className}){
  return <p className={cn("m-0 text-micro font-bold tracking-[0.07em] text-gf-text-muted uppercase",className)}>{children}</p>;
}

/** Cabeçalho de cartão: rótulo de um lado, atalho do outro. */
function TopoCartao({rotulo,acao,onAcao}){
  return(
    <div className="flex items-center gap-2">
      <Rotulo className="flex-1">{rotulo}</Rotulo>
      {acao&&(
        <button onClick={onAcao} className="gf-btn inline-flex items-center gap-0.5 rounded text-small text-gf-teal-600">
          {acao}<ChevronRight className="size-3.5"/>
        </button>
      )}
    </div>
  );
}

function PontoCor({cor,className}){
  return <span className={cn("inline-block size-[9px] shrink-0 rounded-[3px]",className)} style={{background:cor}}/>;
}

/** Barra fina de progresso, com a cor do que ela mede. */
function Trilho({pct,cor,alto}){
  return(
    <div className={cn("overflow-hidden rounded-full bg-gf-surface-alt",alto?"h-2":"h-1.5")}>
      <div className="h-full rounded-full" style={{width:Math.max(0,Math.min(100,pct||0))+"%",background:cor}}/>
    </div>
  );
}

const pctBR=v=>v==null?"—":v.toLocaleString("pt-BR",{maximumFractionDigits:1})+"%";

/** "dentro" / "R$ 120 acima" / "faltam R$ 300", com ícone: status nunca só por cor. */
function StatusGrupo({g}){
  if(g.pct==null) return <span className="text-meta text-gf-text-muted">sem renda lançada</span>;
  if(g.meta==null) return <span className="text-meta text-gf-text-muted">sem meta</span>;
  return(
    <span className={cn("inline-flex items-center gap-1 text-meta font-semibold",g.ok?"text-gf-green-600":"text-gf-red-600")}>
      {g.ok?<Check className="size-3.5"/>:<TriangleAlert className="size-3.5"/>}
      {g.ok?"dentro":g.sentido==="piso"?`faltam ${fmtBRL0(g.limite-g.valor)}`:`${fmtBRL0(g.valor-g.limite)} acima`}
    </span>
  );
}

/**
 * Mês: a tela inicial. Conta o mês em ordem — entrou, saiu, sobrou — e responde
 * em seguida "estou no plano?", "o que falta pagar?", "tem algo errado?",
 * "o que vem pela frente?" e "posso confiar nesses números?".
 *
 * Tudo na parte do Caulin (quem usa o app): é a mesma conta do `calcMetas`, e
 * a Luanna recebe o resumo dela pelo WhatsApp, na tela Pagar.
 */
/**
 * A divisão da renda numa barra: necessidades, desejos, investimento, o que
 * está sem categoria e a sobra. Os valores aparecem ao passar o mouse (ou tocar,
 * no celular) num pedaço: a frase "entraram… saem…" que ficava em cima repetia
 * o que a barra já mostra e poluía o cartão.
 *
 * A dica é um estado do componente e não o `title` nativo, que demora um
 * segundo para aparecer e não existe no toque.
 */
function BarraDivisao({plano}){
  const [foco,setFoco]=useState(null);
  const g=plano.grupos;
  const base=Math.max(plano.renda,plano.total)||1;
  const semCat=plano.semCategoria.valor;
  const daRenda=v=>plano.renda>0?` · ${pctBR(v/plano.renda*100)} da renda`:"";
  const pedacos=[
    ...Object.keys(GRUPOS).map(k=>({k,v:g[k].valor,cor:COR_GRUPO[k],
      txt:`${GRUPOS[k]}: ${fmtBRL(g[k].valor)}${daRenda(g[k].valor)}`})),
    {k:"semCat",v:semCat,cls:"bg-gf-text-muted",txt:`Sem categoria: ${fmtBRL(semCat)}${daRenda(semCat)}`},
    {k:"sobra",v:Math.max(0,plano.sobra),cls:"bg-gf-surface-alt",
      txt:`Sobra: ${fmtBRL(plano.sobra)} · entraram ${fmtBRL(plano.renda)}, saem ${fmtBRL(plano.total)}`},
  ].filter(x=>x.v>0.005);
  let acc=0;
  const comPos=pedacos.map(x=>{const w=x.v/base*100;const meio=acc+w/2;acc+=w;return{...x,w,meio};});
  const atual=comPos.find(x=>x.k===foco);
  return(
    <div className="relative" onMouseLeave={()=>setFoco(null)}>
      {atual&&(
        <div role="tooltip"
          className="pointer-events-none absolute bottom-full z-10 mb-2 w-max max-w-full rounded-lg border border-gf-border bg-gf-surface px-2.5 py-1.5 text-meta text-gf-text shadow-lg tabular-nums"
          // Desloca a dica na mesma proporção em que o pedaço está na barra:
          // no começo ela abre para a direita, no fim para a esquerda, e nunca
          // passa da borda do cartão, qualquer que seja o tamanho do texto.
          style={{left:`${atual.meio}%`,transform:`translateX(-${atual.meio}%)`}}>
          {atual.txt}
        </div>
      )}
      <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-md bg-gf-surface-alt" role="img"
        aria-label={comPos.map(x=>x.txt).join("; ")}>
        {comPos.map(x=>(
          <div key={x.k} className={cn("cursor-default transition-opacity",x.cls,foco&&foco!==x.k&&"opacity-50")}
            onMouseEnter={()=>setFoco(x.k)} onClick={()=>setFoco(f=>f===x.k?null:x.k)}
            style={{width:x.w+"%",background:x.cor}}/>
        ))}
      </div>
    </div>
  );
}

function TelaMes({mesRef,plano,progresso,pendencias,futuros,confianca,reserva,onIr}){
  const g=plano.grupos;
  const faltaInv=g.INV.limite!=null?Math.max(0,g.INV.limite-g.INV.valor):0;
  const prox=futuros.slice(0,4);
  const iconeNivel={erro:"text-gf-red-600",aviso:"text-gf-amber-600",info:"text-gf-text-dim"};
  return(
    <div className={cn(DUAS_COLUNAS,"md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]")}>
      <div className={COLUNA}>

        <div className={CARTAO_E2}>
          <Rotulo className="mb-2">{mesLabel(mesRef)} · a sua parte</Rotulo>
          <div className="flex flex-wrap items-end gap-x-3.5 gap-y-1.5">
            <div className={cn("text-hero leading-none font-bold tracking-tight tabular-nums",
              plano.sobra<0&&"text-gf-red-600")}>{fmtBRL0(plano.sobra)}</div>
            <div className="pb-1 text-body text-gf-text-dim">
              {plano.sobra>=0?"vai sobrar no fim do mês":"vai faltar no fim do mês"}
            </div>
          </div>
          {plano.renda>0
            ?<div className="mt-3.5"/>
            :<p className="mt-3 mb-3.5 text-body text-gf-amber-600">
              Nenhuma renda lançada neste mês: sem ela não dá para saber quanto sobra.
            </p>}
          <BarraDivisao plano={plano}/>
          <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-meta text-gf-text-dim">
            {Object.keys(GRUPOS).map(k=>(
              <span key={k} className="inline-flex items-center gap-1.5">
                <PontoCor cor={COR_GRUPO[k]}/>{GRUPOS[k]} <b className="text-gf-text tabular-nums">{pctBR(g[k].pct)}</b>
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-[9px] rounded-[3px] border border-gf-border bg-gf-surface-alt"/>
              Sobra <b className="text-gf-text tabular-nums">{pctBR(plano.renda>0?plano.sobra/plano.renda*100:null)}</b>
            </span>
          </div>
        </div>

        <div className={CARTAO_E2}>
          <TopoCartao rotulo="Estou no plano?" acao="Ver o plano" onAcao={()=>onIr("plano")}/>
          {plano.temPlano?(
            <>
              <div className="mt-2.5 grid grid-cols-3 gap-2 md:gap-3.5">
                {Object.keys(GRUPOS).map(k=>{
                  const x=g[k];
                  return(
                    <div key={k} className="min-w-0 rounded-[11px] border border-gf-border-soft p-2.5 md:px-3">
                      <div className="flex items-center gap-1.5 text-small text-gf-text-dim">
                        <PontoCor cor={COR_GRUPO[k]}/><span className="truncate">{GRUPOS[k]}</span>
                      </div>
                      <div className="mt-1.5 mb-0.5 text-lead font-bold tabular-nums md:text-title">{pctBR(x.pct)}</div>
                      <div className="text-meta text-gf-text-dim">
                        {x.meta==null?"sem meta":`${x.sentido==="teto"?"até":"pelo menos"} ${x.meta}% da renda`}
                      </div>
                      <div className="mt-1.5"><StatusGrupo g={x}/></div>
                    </div>
                  );
                })}
              </div>
              {faltaInv>0.5&&plano.sobra>faltaInv&&(
                <p className="mt-3 mb-0 flex items-start gap-1.5 text-small text-gf-text-dim">
                  <Info className="mt-0.5 size-3.5 shrink-0"/>
                  <span>Da sobra, investir <b className="text-gf-text tabular-nums">{fmtBRL0(faltaInv)}</b> fecha o
                  piso de investimento deste mês.</span>
                </p>
              )}
            </>
          ):(
            <p className="mt-2.5 mb-0 text-small text-gf-text-dim">
              Nenhuma regra cadastrada que valha em {mesLabel(mesRef).toLowerCase()}.{" "}
              <button onClick={()=>onIr("planoCad")} className="gf-btn rounded text-gf-teal-600">Cadastrar o plano ›</button>
            </p>
          )}
        </div>

        <div className={CARTAO_E2}>
          <TopoCartao rotulo="O que vem pela frente" acao="Linha do tempo" onAcao={()=>onIr("futuro")}/>
          <div className="mt-2.5 grid grid-cols-2 gap-3 md:grid-cols-4">
            {prox.map(p=>(
              <div key={p.mesRef} className="min-w-0">
                <div className="text-meta text-gf-text-dim">{mesLabelCurto(p.mesRef).toLowerCase()}</div>
                <div className="mt-0.5 text-strong font-bold tabular-nums">{fmtBRL0(p.total)}</div>
                <div className="text-micro text-gf-text-muted tabular-nums">
                  {inteiro(p.real+p.certo)} certo · {inteiro(p.est)} estim.
                </div>
              </div>
            ))}
          </div>
        </div>

        <CardReserva reserva={reserva} onIr={onIr} compacto className={ESTICA}/>
      </div>

      <div className={COLUNA}>
        <div className={CARTAO_E2}>
          <TopoCartao rotulo="Falta pagar" acao="Abrir o checklist" onAcao={()=>onIr("pagar")}/>
          {progresso.total===0
            ?<p className="mt-2 mb-0 text-small text-gf-text-dim">Nada a pagar neste mês.</p>
            :<>
              <div className="mt-2 flex items-baseline gap-2.5">
                <div className="text-title font-bold tabular-nums">{fmtBRL0(progresso.falta)}</div>
                <div className="text-small text-gf-text-dim">{progresso.pagos} de {progresso.total} pagos</div>
              </div>
              <div className="mt-2.5"><Trilho pct={progresso.pct} cor={C.teal600} alto/></div>
            </>}
        </div>

        <div className={cn(CARTAO_E2,ESTICA,pendencias.length&&"border-gf-amber-100")}>
          <Rotulo className="mb-1">Precisa da sua atenção</Rotulo>
          {pendencias.length===0
            ?<div className="mt-1.5 flex items-center gap-1.5 text-small text-gf-green-600"><Check className="size-3.5"/>Nada pendente.</div>
            :pendencias.map((p,i)=>(
              <div key={i} className="flex items-start gap-2.5 border-b border-gf-border-soft py-2 last:border-b-0">
                <span className={cn("mt-0.5 shrink-0",iconeNivel[p.nivel])}>
                  {p.nivel==="info"?<Info className="size-4"/>:<TriangleAlert className="size-4"/>}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-body text-gf-text">{p.titulo}</div>
                  {p.detalhe&&<div className="text-meta text-gf-text-dim">{p.detalhe}</div>}
                </div>
                <button onClick={()=>onIr(p.ir)}
                  className="gf-btn shrink-0 rounded-lg border border-gf-border bg-gf-surface-alt px-2.5 py-1 text-meta text-gf-text">
                  {p.acao}
                </button>
              </div>
            ))}
        </div>

        {confianca&&(
          <div className={cn(CARTAO_E2,"md:hidden")}>
            <Rotulo className="mb-2">Dados</Rotulo>
            <div className={cn("flex items-center gap-1.5 text-small font-semibold",
              confianca.ok?"text-gf-green-600":"text-gf-amber-600")}>
              {confianca.ok?<Check className="size-3.5"/>:<TriangleAlert className="size-3.5"/>}{confianca.titulo}
            </div>
            <div className="mt-1 text-small leading-relaxed text-gf-text-dim">{confianca.linhas.join(" · ")}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Um grupo do plano mês a mês: a linha da porcentagem da renda e, tracejada,
 * a meta de cada mês. A meta anda em DEGRAU porque cada mês é julgado pela
 * regra que valia nele: quando uma vigência nova começa, o degrau conta a
 * mudança sem nenhum código saber dela.
 *
 * Um gráfico por grupo em vez de três linhas num só: sem legenda para decifrar
 * e sem as linhas se cruzarem.
 */
function MiniSerie({k,serie}){
  // A largura do desenho é a largura real da coluna (1 unidade = 1px). Com um
  // viewBox fixo, o gráfico escalava inteiro com a coluna, letras incluídas, e
  // na coluna larga os rótulos ficavam com o dobro do tamanho da escala.
  const caixa=useRef(null);
  const [W,setW]=useState(360);
  useEffect(()=>{
    const el=caixa.current; if(!el||typeof ResizeObserver==="undefined") return;
    const ro=new ResizeObserver(([e])=>setW(Math.max(240,Math.round(e.contentRect.width))));
    ro.observe(el);
    return()=>ro.disconnect();
  },[]);
  const H=112,pl=30,pr=46,pt=8,pb=20,n=serie.length;
  const vals=serie.flatMap(p=>[p[k],p["meta"+k]]).filter(v=>v!=null);
  const ymax=Math.max(60,Math.ceil(Math.max(0,...vals)/20)*20);
  const x=i=>n===1?(pl+W-pr)/2:pl+i*(W-pl-pr)/(n-1);
  const y=v=>pt+(1-v/ymax)*(H-pt-pb);
  const meio=i=>i<0?x(0):i>=n-1?x(n-1):(x(i)+x(i+1))/2;
  // Linha da porcentagem, interrompida em mês sem renda: zero ali seria mentira.
  let linha="",aberto=false;
  serie.forEach((p,i)=>{
    if(p[k]==null){aberto=false;return;}
    linha+=`${aberto?"L":"M"}${x(i)},${y(p[k])} `;aberto=true;
  });
  // Meta em degrau: cada mês ocupa do meio com o anterior ao meio com o próximo.
  let degrau="",ant=null;
  serie.forEach((p,i)=>{
    const m=p["meta"+k];
    if(m==null){ant=null;return;}
    const x0=n===1?pl:meio(i-1),x1=n===1?W-pr:meio(i);
    degrau+=`${ant==null?"M":"L"}${x0},${y(m)} L${x1},${y(m)} `;ant=m;
  });
  const ultimo=[...serie].reverse().find(p=>p[k]!=null);
  const iUlt=serie.lastIndexOf(ultimo);
  const ticks=[];for(let v=0;v<=ymax;v+=20) ticks.push(v);
  const metaHoje=serie[n-1]?.["meta"+k];
  return(
    <div ref={caixa} className="mt-2 first:mt-0">
      <div className="flex items-center gap-1.5 text-small">
        <PontoCor cor={COR_GRUPO[k]}/><b>{GRUPOS[k]}</b><span className="flex-1"/>
        <span className="text-meta text-gf-text-dim">
          {metaHoje==null?"sem meta":`meta ${SENTIDO_GRUPO[k]==="piso"?"≥":"≤"} ${metaHoje}%`}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img"
        aria-label={`${GRUPOS[k]}, porcentagem da renda mês a mês`}>
        {ticks.map(v=>(
          <g key={v}>
            <line x1={pl} x2={W-pr} y1={y(v)} y2={y(v)} stroke={C.borderSoft}/>
            <text x={pl-6} y={y(v)+3} textAnchor="end" fill={C.textMuted} style={{fontSize:"var(--fs-micro)"}}>{v}</text>
          </g>
        ))}
        {serie.map((p,i)=>(
          <text key={p.mesRef} x={x(i)} y={H-5} textAnchor="middle" fill={C.textMuted}
            style={{fontSize:"var(--fs-micro)"}}>{mesLabelCurto(p.mesRef).slice(0,3)}</text>
        ))}
        {degrau&&<path d={degrau} fill="none" stroke={C.textDim} strokeWidth="1.5" strokeDasharray="4 3"/>}
        {linha&&<path d={linha} fill="none" stroke={COR_GRUPO[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>}
        {serie.map((p,i)=>p[k]==null?null:(
          <g key={p.mesRef}>
            <circle cx={x(i)} cy={y(p[k])} r="4" fill={COR_GRUPO[k]} stroke={C.surface} strokeWidth="2"/>
            {/* Alvo maior que a marca, para o hover achar o ponto. */}
            <circle cx={x(i)} cy={y(p[k])} r="12" fill="transparent">
              <title>{`${mesLabel(p.mesRef)}: ${pctBR(p[k])} da renda${p["meta"+k]!=null?` · meta ${SENTIDO_GRUPO[k]==="piso"?"≥":"≤"} ${p["meta"+k]}%`:""}`}</title>
            </circle>
          </g>
        ))}
        {ultimo&&(
          <text x={x(iUlt)+8} y={y(ultimo[k])+4} fill={C.text} style={{fontSize:"var(--fs-meta)",fontWeight:600}}>
            {pctBR(ultimo[k])}
          </text>
        )}
      </svg>
    </div>
  );
}

/**
 * Plano: "estou dentro do plano?". Uma pergunta por bloco, na ordem em que se
 * age: a divisão do mês contra a regra (com o aporte), as categorias contra o
 * teto, e por último, como contexto, o mês a mês.
 *
 * Nada aqui sabe de fase de vida. A regra, os tetos e o aporte são os VIGENTES
 * no mês aberto (`calcMetas` → `metasVigentes`): abrir um mês antigo mostra a
 * regra que valia nele.
 */
function TelaPlano({mesRef,plano,serie,metas,onIr,onFiltrar}){
  // Grupo e categoria levam aos lançamentos que os compõem: a pergunta que vem
  // logo depois de "estourei Compras" é "com o quê".
  const abre=(rot,filtro)=>({role:"button",tabIndex:0,title:`Ver os lançamentos de ${rot}`,
    onClick:()=>onFiltrar(filtro),onKeyDown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onFiltrar(filtro);}},
    className:"-mx-2 cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-gf-surface-alt/60 focus-visible:outline-2 focus-visible:outline-gf-teal-600"});
  const g=plano.grupos;
  const ks=Object.keys(GRUPOS);
  const semRenda=!(plano.renda>0);
  const regraDesde=(metas||[]).filter(m=>m.tipo==="REGRA"&&metaValeEm(m,mesRef)).map(m=>m.mesInicio).sort().pop();
  const prox=plano.temPlano?null:proximaRegra(metas,mesRef);
  const esc=Math.max(70,Math.ceil(Math.max(0,...ks.flatMap(k=>[g[k].pct||0,g[k].meta||0]))/10)*10);
  const larg=v=>Math.max(0,Math.min(100,(v||0)/esc*100));

  const cats=plano.categorias.filter(c=>c.grupo!=="INV");
  const comTeto=cats.filter(c=>c.teto!=null)
    .sort((a,b)=>(b.estourou-a.estourou)||(b.usoTeto-a.usoTeto)||(b.valor-a.valor));
  const semTeto=cats.filter(c=>c.teto==null&&c.valor>0).sort((a,b)=>b.valor-a.valor);
  const maxTeto=Math.max(1,...comTeto.map(c=>Math.max(c.valor,c.teto)));
  const maxSem=Math.max(1,...semTeto.map(c=>c.valor));
  const ap=plano.aporte;

  return(
    <div className={cn(DUAS_COLUNAS,"md:grid-cols-[minmax(0,12fr)_minmax(0,8fr)]")}>
      <div className={COLUNA}>
        <div className={CARTAO_E2}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Rotulo className="flex-1">A divisão do mês</Rotulo>
            <span className="text-meta text-gf-text-dim">
              {plano.temPlano
                ?`Regra: ${ks.map(k=>g[k].meta??"—").join(" / ")}${regraDesde?` · desde ${mesLabelCurto(regraDesde)}`:""}`
                :"Sem regra neste mês"}
            </span>
          </div>
          {!plano.temPlano&&(
            <p className="mt-2.5 mb-0 flex items-start gap-1.5 rounded-lg border border-gf-border-soft bg-gf-surface-alt px-3 py-2 text-small text-gf-text-dim">
              <Info className="mt-0.5 size-3.5 shrink-0"/>
              <span>
                {prox
                  ?<>A regra cadastrada começa em <b className="text-gf-text">{mesLabel(prox).toLowerCase()}</b>. Abaixo, a divisão deste mês sem meta para comparar.</>
                  :<>Nenhuma regra cadastrada. </>}
                {" "}<button onClick={()=>onIr("planoCad")} className="gf-btn rounded text-gf-teal-600">Ver o cadastro ›</button>
              </span>
            </p>
          )}
          {semRenda?(
            <p className="mt-3 mb-0 text-small text-gf-text-dim">
              Sem renda lançada em {mesLabel(mesRef).toLowerCase()}: a divisão é em porcentagem da renda.{" "}
              <button onClick={()=>onIr("lanc")} className="gf-btn rounded text-gf-teal-600">Lançar a renda ›</button>
            </p>
          ):ks.map(k=>{
            const x=g[k];
            const ab=abre(GRUPOS[k].toLowerCase(),{grupo:k});
            return(
              <div key={k} {...ab} className={cn("mt-2.5",ab.className)}>
                <div className="flex items-center gap-2 text-body">
                  <PontoCor cor={COR_GRUPO[k]}/><b>{GRUPOS[k]}</b>
                  <span className="text-meta text-gf-text-dim">
                    {x.meta==null?"":x.sentido==="teto"?`até ${x.meta}%`:`pelo menos ${x.meta}%`}
                  </span>
                  <span className="flex-1"/>
                  <b className="tabular-nums">{pctBR(x.pct)}</b>
                </div>
                <div className="relative mt-1.5 h-3 rounded-md bg-gf-surface-alt"
                  title={`${GRUPOS[k]}: ${pctBR(x.pct)} da renda${x.meta!=null?` · meta ${x.sentido==="teto"?"até":"pelo menos"} ${x.meta}%`:""}`}>
                  <div className="absolute inset-y-0 left-0 rounded-md" style={{width:larg(x.pct)+"%",background:COR_GRUPO[k]}}/>
                  {x.meta!=null&&(
                    <div className="absolute -inset-y-1 w-0.5 bg-gf-text" style={{left:`calc(${larg(x.meta)}% - 1px)`}}/>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="flex-1 text-meta text-gf-text-dim tabular-nums">{fmtBRL0(x.valor)} da sua parte</span>
                  {x.meta!=null&&<StatusGrupo g={x}/>}
                </div>
              </div>
            );
          })}
          {!semRenda&&(
            <div className="mt-2 text-micro text-gf-text-muted">
              {plano.temPlano?"traço = meta da regra · ":""}escala até {esc}% da renda
            </div>
          )}
          {ap&&(
            <>
              <hr className="my-3.5 border-gf-border-soft"/>
              <div className="flex items-baseline gap-2 text-body">
                <span className="flex-1">Aporte do mês</span>
                <span className="tabular-nums"><b>{fmtBRL0(ap.realizado)}</b> <span className="text-gf-text-dim">de {fmtBRL0(ap.planejado)}</span></span>
              </div>
              <div className={cn("mt-1 flex items-center justify-end gap-1 text-meta font-semibold",ap.feito?"text-gf-green-600":"text-gf-amber-600")}>
                {ap.feito?<><Check className="size-3.5"/>feito</>:<><TriangleAlert className="size-3.5"/>faltam {fmtBRL0(ap.planejado-ap.realizado)}</>}
              </div>
            </>
          )}
        </div>

        <div className={cn(CARTAO_E2,ESTICA)}>
          <Rotulo className="mb-2">Mês a mês</Rotulo>
          {serie.every(p=>p.renda<=0)
            ?<p className="m-0 text-small text-gf-text-dim">Sem renda lançada nos meses anteriores para comparar.</p>
            :<>
              {ks.map(k=><MiniSerie key={k} k={k} serie={serie}/>)}
              <p className="mt-1 mb-0 text-micro text-gf-text-muted">% da renda · tracejado = meta de cada mês</p>
              <details className="mt-2.5">
                <summary className="cursor-pointer text-small text-gf-text-dim">Ver em tabela</summary>
                <table className="mt-1.5 w-full border-collapse text-small">
                  <thead><tr className="text-meta text-gf-text-muted">
                    <th className="py-1 text-left font-medium">Mês</th>
                    {ks.map(k=><th key={k} className="py-1 text-right font-medium">{GRUPOS[k]}</th>)}
                  </tr></thead>
                  <tbody>{serie.map(p=>(
                    <tr key={p.mesRef} className="border-t border-gf-border-soft">
                      <td className="py-1">{mesLabelCurto(p.mesRef)}</td>
                      {ks.map(k=>(
                        <td key={k} className="py-1 text-right tabular-nums">
                          {pctBR(p[k])}{p["meta"+k]!=null&&<span className="text-gf-text-muted"> / {p["meta"+k]}</span>}
                        </td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
              </details>
            </>}
        </div>
      </div>

      <div className={cn(CARTAO_E2,"md:self-stretch")}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Rotulo className="flex-1">Categorias contra o teto</Rotulo>
          <span className="text-meta text-gf-text-dim">a sua parte · {mesLabelCurto(mesRef)}</span>
        </div>
        {comTeto.length===0&&(
          <p className="mt-2 mb-0 text-small text-gf-text-dim">Nenhum teto vale neste mês. Os gastos por categoria:</p>
        )}
        {comTeto.map(c=>(
          <div key={c.categoria} {...abre(c.categoria,{cat:c.categoria})}
            className={cn("mt-2",abre("",{}).className)}>
            <div className="flex items-center gap-2 text-body">
              <PontoCor cor={COR_GRUPO[c.grupo]}/><span className="min-w-0 flex-1 truncate">{c.categoria}</span>
              <span className="tabular-nums"><b>{fmtBRL0(c.valor)}</b> <span className="text-gf-text-dim">de {fmtBRL0(c.teto)}</span></span>
            </div>
            <div className="relative mt-1.5 h-2 rounded bg-gf-surface-alt"
              title={`${c.categoria}: ${fmtBRL(c.valor)} de ${fmtBRL(c.teto)} (${Math.round(c.usoTeto*100)}%) · ${c.n} lançamento${c.n===1?"":"s"}`}>
              <div className="absolute inset-y-0 left-0 rounded-l"
                style={{width:Math.min(c.valor,c.teto)/maxTeto*100+"%",background:COR_GRUPO[c.grupo]}}/>
              {c.estourou&&(
                <div className="absolute inset-y-0 rounded-r bg-gf-red-600"
                  style={{left:`calc(${c.teto/maxTeto*100}% + 2px)`,width:`calc(${(c.valor-c.teto)/maxTeto*100}% - 2px)`}}/>
              )}
              <div className="absolute -inset-y-[3px] w-0.5 bg-gf-text-dim" style={{left:`calc(${c.teto/maxTeto*100}% - 1px)`}}/>
            </div>
            <div className={cn("mt-1 flex items-center justify-end gap-1 text-meta",c.estourou?"font-semibold text-gf-red-600":"text-gf-text-muted")}>
              {c.estourou?<><TriangleAlert className="size-3.5"/>{fmtBRL0(c.valor-c.teto)} acima do teto</>:`${Math.round(c.usoTeto*100)}% do teto`}
            </div>
          </div>
        ))}
        {semTeto.length>0&&(
          <>
            {comTeto.length>0&&<Rotulo className="mt-5 mb-1">Sem teto cadastrado</Rotulo>}
            {semTeto.map(c=>(
              <div key={c.categoria} {...abre(c.categoria,{cat:c.categoria})}
                className={cn("py-1.5",abre("",{}).className)}>
                <div className="flex items-center gap-2 text-small">
                  <PontoCor cor={COR_GRUPO[c.grupo]}/><span className="min-w-0 flex-1 truncate text-gf-text-dim">{c.categoria}</span>
                  <span className="tabular-nums">{fmtBRL0(c.valor)}</span>
                </div>
                <div className="mt-1 ml-[17px]"><Trilho pct={c.valor/maxSem*100} cor={COR_GRUPO[c.grupo]}/></div>
              </div>
            ))}
          </>
        )}
        {plano.semCategoria.n>0&&(
          <div className="mt-3 flex items-center gap-2 text-small text-gf-amber-600">
            <TriangleAlert className="size-3.5 shrink-0"/>
            <span className="flex-1">Sem categoria · {plano.semCategoria.n} lançamento{plano.semCategoria.n===1?"":"s"}</span>
            <span className="tabular-nums">{fmtBRL0(plano.semCategoria.valor)}</span>
            <button onClick={()=>onIr("categorias")} className="gf-btn rounded text-gf-teal-600">Categorizar ›</button>
          </div>
        )}
        {plano.semDono>0.005&&(
          <div className="mt-2 flex items-center gap-2 text-small text-gf-amber-600">
            <TriangleAlert className="size-3.5 shrink-0"/>
            <span className="flex-1">Cartão sem dono, fora da conta</span>
            <span className="tabular-nums">{fmtBRL0(plano.semDono)}</span>
            <button onClick={()=>onIr("lanc")} className="gf-btn rounded text-gf-teal-600">Revisar ›</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Saldo de fim de mês de uma caixa, em barras, com a meta tracejada. Uma série
 * só: sem legenda, o valor do último mês escrito ao lado da barra.
 */
function SerieSaldo({pontos,meta,cor}){
  const W=360,H=96,pl=8,pr=64,pt=10,pb=18,n=pontos.length;
  const ymax=Math.max(1,meta||0,...pontos.map(p=>p.v))*1.08;
  const passo=(W-pl-pr)/Math.max(n,1);
  const larg=Math.min(28,passo*0.6);
  const y=v=>pt+(1-v/ymax)*(H-pt-pb);
  const ult=pontos[n-1];
  return(
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img"
      aria-label="Saldo no fim de cada mês">
      <line x1={pl} x2={W-pr} y1={y(0)} y2={y(0)} stroke={C.borderSoft}/>
      {meta>0&&(
        <g>
          <line x1={pl} x2={W-pr} y1={y(meta)} y2={y(meta)} stroke={C.textDim} strokeWidth="1.5" strokeDasharray="4 3"/>
          <text x={W-pr+6} y={y(meta)+3} fill={C.textMuted} style={{fontSize:"var(--fs-micro)"}}>meta</text>
        </g>
      )}
      {pontos.map((p,i)=>{
        const cx=pl+passo*(i+0.5),h=Math.max(1,y(0)-y(p.v));
        return(
          <g key={p.mes}>
            <rect x={cx-larg/2} y={y(0)-h} width={larg} height={h} rx="4" fill={cor}>
              <title>{`${mesLabel(p.mes)}: ${fmtBRL(p.v)}`}</title>
            </rect>
            <text x={cx} y={H-5} textAnchor="middle" fill={C.textMuted} style={{fontSize:"var(--fs-micro)"}}>
              {mesLabelCurto(p.mes).slice(0,3).toLowerCase()}
            </text>
          </g>
        );
      })}
      {ult&&(
        <text x={pl+passo*(n-0.5)+larg/2+6} y={y(ult.v)+4} fill={C.text}
          style={{fontSize:"var(--fs-meta)",fontWeight:600}}>{fmtBRL0(ult.v)}</text>
      )}
    </svg>
  );
}

/**
 * A reserva: o saldo dos cofrinhos por caixa, contra a meta, e se o aporte do
 * mês saiu DE FATO (aplicação no banco, não só o lançamento). `compacto` é a
 * versão da tela Mês: só a caixa principal e o aporte.
 *
 * A caixa principal é a primeira com meta (caixasDe já as põe na frente).
 * Nenhum nome de caixa no código: "Reserva" só é especial porque a meta
 * RESERVA tem o nome dela.
 */
function CardReserva({reserva:r,onIr,compacto,className}){
  const princ=r.caixas.find(c=>c.meta!=null)||null;
  const per=`${dataCurta(r.periodo.ini)} a ${dataCurta(r.periodo.fim)}`;
  // O LÍQUIDO decide se o aporte saiu: aplicar e resgatar no mesmo mês não faz
  // a reserva crescer (caso real: dez/26, uma aplicação resgatada 2 dias depois).
  const teveResgate=r.mov.resgatado>0.005;
  const aporteFeito=r.aportePlanejado!=null&&r.mov.liquido>=r.aportePlanejado-0.005;
  const evol=princ?r.evolucao.map(m=>({mes:m.mes,v:m.caixas[princ.chave]||0})):
    r.evolucao.map(m=>({mes:m.mes,v:m.total}));

  if(!r.temDados){
    return(
      <div className={cn(CARTAO_E2,className)}>
        <TopoCartao rotulo="Reserva" acao="Ver o plano" onAcao={()=>onIr("planoCad")}/>
        {r.metaReserva!=null&&(
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-title font-bold tabular-nums">{fmtBRL0(r.metaReserva)}</span>
            <span className="text-small text-gf-text-dim">é a meta</span>
          </div>
        )}
        <p className={cn("mt-1.5 mb-0 text-small",r.investErro?"text-gf-amber-600":"text-gf-text-dim")}>
          {r.investErro
            ?<><TriangleAlert className="mr-1 inline size-3.5 align-[-2px]"/>Os cofrinhos não sincronizaram: {r.investErro}</>
            :"Os cofrinhos ainda não chegaram pelo Open Finance. Eles entram no próximo sync."}
        </p>
      </div>
    );
  }

  return(
    <div className={cn(CARTAO_E2,className)}>
      <TopoCartao rotulo="Reserva" acao={compacto?"Ver investimentos":"Caixas"}
        onAcao={()=>onIr(compacto?"invest":"caixas")}/>
      {princ?(
        <>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="text-title font-bold tabular-nums">{fmtBRL0(princ.saldo)}</span>
            <span className="text-small text-gf-text-dim">
              {princ.nome} · de {fmtBRL0(princ.meta)} ({pctBR(princ.pct)})
            </span>
          </div>
          <div className="mt-2"><Trilho pct={princ.pct} cor={COR_GRUPO.INV} alto/></div>
          <div className={cn("mt-1.5 flex items-center gap-1.5 text-meta",princ.falta>0?"text-gf-text-dim":"text-gf-green-600")}>
            {princ.falta>0?`Faltam ${fmtBRL0(princ.falta)}`:<><Check className="size-3.5"/>Meta batida</>}
          </div>
        </>
      ):(
        <>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-title font-bold tabular-nums">{fmtBRL0(r.total)}</span>
            <span className="text-small text-gf-text-dim">nos cofrinhos</span>
          </div>
          <p className="mt-1 mb-0 text-meta text-gf-text-dim">
            {r.metaReserva!=null
              ?"A meta da reserva vale para a caixa chamada Reserva, e nenhuma tem esse nome ainda."
              :"Sem meta de reserva cadastrada para este mês."}
          </p>
        </>
      )}

      <div className="mt-3 border-t border-gf-border-soft pt-2.5">
        <div className="flex items-center gap-1.5 text-small">
          {r.aportePlanejado!=null&&(aporteFeito
            ?<Check className="size-3.5 shrink-0 text-gf-green-600"/>
            :<TriangleAlert className="size-3.5 shrink-0 text-gf-amber-600"/>)}
          <span className="min-w-0">
            {teveResgate?"Entrou no mês, líquido: ":"Aplicado no mês: "}
            <b className="tabular-nums">{fmtBRL(teveResgate?r.mov.liquido:r.mov.aplicado)}</b>
            {r.aportePlanejado!=null&&<span className="text-gf-text-dim"> de {fmtBRL(r.aportePlanejado)} do plano</span>}
          </span>
        </div>
        <div className="mt-0.5 text-meta text-gf-text-muted">
          {per}{teveResgate?` · aplicado ${fmtBRL(r.mov.aplicado)} · resgatado ${fmtBRL(r.mov.resgatado)}`:""}
        </div>
      </div>

      {!compacto&&(
        <>
          {r.caixas.length>(princ?1:0)&&(
            <div className="mt-3 border-t border-gf-border-soft pt-1">
              {r.caixas.filter(c=>c!==princ).map(c=>(
                <div key={c.chave} className="flex items-center gap-2.5 border-b border-gf-border-soft py-2 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body">{c.nome}</div>
                    <div className="text-meta text-gf-text-dim">
                      {c.cdbs.length} {c.cdbs.length===1?"aplicação":"aplicações"}
                      {c.meta!=null?` · ${pctBR(c.pct)} de ${fmtBRL0(c.meta)}`:""}
                    </div>
                  </div>
                  <b className="shrink-0 text-body tabular-nums">{fmtBRL(c.saldo)}</b>
                </div>
              ))}
            </div>
          )}
          {r.semCaixa.length>0&&(
            <button onClick={()=>onIr("caixas")}
              className="gf-btn mt-2 flex w-full items-center gap-2 rounded-lg border border-gf-amber-100 bg-gf-amber-50 px-3 py-2 text-left text-small text-gf-amber-600">
              <TriangleAlert className="size-3.5 shrink-0"/>
              <span className="min-w-0 flex-1">
                {fmtBRL(r.totalSemCaixa)} em {r.semCaixa.length} {r.semCaixa.length===1?"aplicação":"aplicações"} sem caixa
              </span>
              <span className="shrink-0 font-semibold">Organizar ›</span>
            </button>
          )}
          {evol.length>0&&(
            <div className="mt-3">
              <div className="text-meta text-gf-text-dim">
                {princ?princ.nome:"Cofrinhos"} no fim de cada mês
              </div>
              <SerieSaldo pontos={evol.slice(-12)} meta={princ?.meta} cor={COR_GRUPO.INV}/>
              {evol.length<3&&(
                <p className="mt-1 mb-0 text-meta text-gf-text-muted">
                  O banco só informa o saldo de hoje: a evolução começa em {mesLabelCurto(evol[0].mes)} e cresce um mês por vez.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Cadastros › Caixas: dizer de qual cofrinho é cada CDB. O banco cria um CDB
 * por aplicação e o Open Finance não manda o nome do cofrinho, então essa
 * ligação é do usuário (OF_AJUSTES, tipo INV) e dura entre syncs. A caixa
 * nasce do que se digita: não há lista fixa.
 */
function CadCaixas({invest,ajustes,metasVig,onCaixa,isMobile}){
  const cx=caixasDe(invest,ajustes,metasVig);
  const nomes=cx.caixas.map(c=>c.nome);
  // Ordem estável, pela aplicação mais recente (a que acabou de ser feita é a
  // que falta classificar). Ordenar por "tem caixa" faria a linha pular de
  // lugar na primeira letra digitada.
  const ativos=invest.filter(investAtivo).sort((a,b)=>
    String(b.dataCompra).localeCompare(String(a.dataCompra))||b.saldo-a.saldo||a.id.localeCompare(b.id));
  const vence=v=>{const m=String(v||"").match(/^(\d{4})-(\d{2})/);return m?mesLabelCurto(`${m[1]}-${m[2]}`):"";};
  return(
    <div className={cn(CARTAO_E2,"max-w-[760px]")}>
      <div className="text-strong font-semibold">Caixas</div>
      <div className="text-small text-gf-text-dim">
        Cada aplicação num cofrinho vira um CDB no banco, e o Open Finance não diz de qual cofrinho ele é.
        Diga aqui uma vez: os próximos syncs mantêm. Para achar no app do banco, compare a data e o valor da aplicação.
      </div>

      {cx.caixas.length>0&&(
        <div className="mt-3 flex flex-wrap gap-1.5">
          {cx.caixas.map(c=>(
            <span key={c.chave} className="rounded-full border border-gf-border px-2.5 py-1 text-meta">
              <b>{c.nome}</b> <span className="tabular-nums">{fmtBRL(c.saldo)}</span>
              {c.meta!=null&&<span className="text-gf-text-dim"> · meta {fmtBRL0(c.meta)}</span>}
            </span>
          ))}
        </div>
      )}

      {ativos.length===0&&(
        <p className="mt-3 mb-0 text-small text-gf-text-muted">
          Nenhuma aplicação ativa chegou pelo Open Finance ainda.
        </p>
      )}
      <datalist id="gf-caixas">{nomes.map(n=><option key={n} value={n}/>)}</datalist>
      <div className="mt-2">
        {ativos.map(i=>{
          const caixa=caixaDoInvest(i.id,ajustes);
          return(
            <div key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gf-border-soft py-3 last:border-b-0">
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex items-center gap-1.5 text-body font-medium">
                  {!caixa&&<TriangleAlert className="size-3.5 shrink-0 text-gf-amber-600" aria-label="sem caixa"/>}
                  <span className="tabular-nums">{fmtBRL(i.saldo)}</span>
                  <span className="truncate font-normal text-gf-text-dim">
                    · {i.subtipo||i.tipo||"investimento"}{i.taxa!=null?` ${i.taxa}% ${i.indexador}`:""}
                  </span>
                </div>
                <div className="text-meta text-gf-text-muted">
                  {[i.dataCompra?`aplicado em ${dataCurta(i.dataCompra)}/${i.dataCompra.slice(0,4)}`:"",
                    `${fmtBRL(i.aplicado)} aplicados`,i.vencimento?`vence ${vence(i.vencimento)}`:""].filter(Boolean).join(" · ")}
                </div>
              </div>
              <input value={ajustes[chaveAjuste("INV",i.id)]?.apelido||""} list="gf-caixas"
                onChange={e=>onCaixa(i.id,e.target.value)} aria-label={`Caixa da aplicação de ${fmtBRL(i.aplicado)}`}
                placeholder="Caixa (ex.: Reserva)"
                style={{...(isMobile?inpM:inp),maxWidth:isMobile?undefined:220,
                  borderColor:caixa?C.border:C.amber600}}/>
            </div>
          );
        })}
      </div>
      {cx.resgatados>0&&(
        <p className="mt-3 mb-0 text-meta text-gf-text-muted">
          {cx.resgatados} {cx.resgatados===1?"aplicação resgatada fica escondida":"aplicações resgatadas ficam escondidas"}: o banco zera o CDB e continua listando.
        </p>
      )}
    </div>
  );
}

/**
 * Cadastros › Avisos (E3-H8). O que o bot do Telegram avisa, gravado na aba
 * METAS (tipo AVISO), e as últimas compras avisadas. Quem manda é o Apps Script
 * (Telegram.gs); o que se decide lá chega aqui por aplicarTelegram.
 */
function CadAvisos({metas,onMetas,mesRef,status,avisos,ajustes,isMobile}){
  const cfg=configAvisos(metas,mesRef);
  const def=(k,v)=>onMetas(definirAviso(metas,k,v));
  const [queda,setQueda]=useState(String(cfg.QUEDA));
  const st=status||{};
  const linha=(titulo,nota,controle)=>(
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gf-border-soft py-3 last:border-b-0">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-body font-medium">{titulo}</div>
        <div className="text-meta text-gf-text-muted">{nota}</div>
      </div>
      <div className="flex flex-wrap gap-1.5">{controle}</div>
    </div>
  );
  const liga=k=>[["Desligado",0],["Ligado",1]].map(([l,v])=>(
    <Chip key={l} on={(cfg[k]>0?1:0)===v} onClick={()=>def(k,v)}>{l}</Chip>));
  const ultimos=[...(avisos||[])].sort((a,b)=>String(b.enviadoEm).localeCompare(String(a.enviadoEm))).slice(0,12);
  const semDono=(avisos||[]).filter(a=>a.estado==="ENVIADA").length;
  const situacao=a=>{
    if(a.estado==="NO_APP") return{t:"classificada no app",c:"text-gf-text-muted"};
    if(a.estado==="DECIDIDA"){
      const aj=ajustes?.[chaveAjuste("TX",a.txId)];
      const no=aj?.tgEm&&aj.tgEm>=a.decididoEm;
      return{t:[a.ignorada?"ignorada":a.dono,a.obs&&`“${a.obs}”`].filter(Boolean).join(" · ")+(no?"":" · chegando"),c:"text-gf-teal-600"};
    }
    return{t:"sem dono",c:"text-gf-amber-600"};
  };
  return(
    <div className="grid max-w-[760px] grid-cols-1 gap-3.5">
      <div className={CARTAO_E2}>
        <div className="text-strong font-semibold">Avisos no Telegram</div>
        <div className="text-small text-gf-text-dim">
          O bot manda; o que você decide lá (quem paga, a anotação) vale aqui.
          {st.telegram_em?` Último envio ${tempoRelativo(st.telegram_em)}: ${st.telegram_resumo||""}.`:" Ainda nenhum envio registrado."}
        </div>
        {st.telegram_erro&&(
          <div className="mt-2 flex items-center gap-1.5 text-small text-gf-amber-600">
            <TriangleAlert className="size-3.5 shrink-0"/>{st.telegram_erro}
          </div>
        )}
        <div className="mt-2">
          {linha("Compras novas no cartão",
            "Chega no sync seguinte à compra, com botões de quem paga. Responder a mensagem anota o que é. Parcela de compra antiga não avisa.",
            [["Desligado",0],["Só as que o dicionário não conhece",1],["Todas",2]].map(([l,v])=>(
              <Chip key={l} on={cfg.COMPRAS===v} onClick={()=>def("COMPRAS",v)}>{l}</Chip>)))}
          {linha("Falha de sincronização","Fatura, cofrinhos, cripto e mercado: uma vez quando quebra, outra quando volta.",liga("FALHA"))}
          {linha("Mudança de zona de mercado","Quando um ativo troca de zona (barata, neutra, cara…), com folga de 2 pontos na borda.",liga("ZONA"))}
          {linha("Queda forte num dia","Só de preço, por ativo que pese ao menos 1% da cripto, conferido às 23h. Zero desliga.",
            <label className="flex items-center gap-1.5 text-small">
              <input type="number" min="0" max="90" step="1" value={queda} aria-label="Queda em % que gera aviso"
                onChange={e=>setQueda(e.target.value)}
                onBlur={()=>{const v=Math.max(0,Math.min(90,Number(queda)||0));setQueda(String(v));if(v!==cfg.QUEDA) def("QUEDA",v);}}
                style={{...(isMobile?inpM:inp),width:72,textAlign:"right"}}/>
              % ou mais
            </label>)}
        </div>
        <p className="mt-2 mb-0 text-meta text-gf-text-muted">
          Das 22h às 7h a mensagem chega sem som. No bot, /pendentes lista as compras ainda sem dono.
        </p>
      </div>
      <div className={CARTAO_E2}>
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-strong font-semibold">Últimas compras avisadas</div>
          {semDono>0&&<div className="text-meta text-gf-amber-600">{semDono} sem dono</div>}
        </div>
        {ultimos.length===0&&<p className="mt-2 mb-0 text-small text-gf-text-muted">Nenhuma compra avisada ainda.</p>}
        {ultimos.map(a=>{
          const sit=situacao(a);
          return(
            <div key={a.txId} className="flex items-baseline gap-3 border-b border-gf-border-soft py-2 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="truncate text-body">{a.descricao}</div>
                <div className={cn("truncate text-meta",sit.c)}>{dataCurta(a.data)} · {sit.t}</div>
              </div>
              <div className="shrink-0 text-body tabular-nums">{fmtBRL(a.valor)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Endereço encurtado para exibir: o inteiro vai no title. */
function abrevEnd(a){a=String(a||"");return a.length>14?`${a.slice(0,6)}…${a.slice(-4)}`:a;}
/** Quantidade de token: poucas casas para o que é grande, todas as que importam para o que é pequeno. */
function fmtPrecoBRL(v){
  if(v==null||!isFinite(v)) return "—";
  if(v>=100) return fmtBRL0(v);
  if(v>=1) return fmtBRL(v);
  return "R$ "+v.toLocaleString("pt-BR",{maximumSignificantDigits:3});
}

function fmtQtd(q){
  const n=Number(q)||0;
  return n.toLocaleString("pt-BR",n>=1?{maximumFractionDigits:4}:{maximumSignificantDigits:4});
}

/**
 * Cadastros › Carteiras (E3-H1). O endereço público é tudo o que o sync
 * precisa: o saldo de um endereço é público na blockchain. Frase de
 * recuperação e chave privada são recusadas na hora e apagadas do campo:
 * elas dão acesso aos fundos e nunca podem chegar à planilha.
 *
 * A caixa (Hold, Risco...) é texto livre, como a dos CDBs, e pode repetir o
 * nome de uma caixa de renda fixa: uma caixa mistura classes.
 */
function CadCarteiras({carteiras,posicoes,ajustes,status,nomesCaixas,onCarteiras,onIgnorar,onModoToken,
  onPedirSync,pedindoSync,onConfirmar,isMobile}){
  const [novo,setNovo]=useState({endereco:"",caixa:"",rotulo:""});
  const [aviso,setAviso]=useState("");
  const cr=carteirasCripto(carteiras,posicoes,ajustes);
  const st=status||{};
  const rede=redeDoEndereco(novo.endereco);
  const repetida=!!novo.endereco.trim()&&carteiras.some(c=>c.endereco.toLowerCase()===novo.endereco.trim().toLowerCase());
  const podeAdicionar=!!rede&&!repetida;
  const ativas=cr.carteiras.filter(c=>c.ativa).length;
  const lidas=cr.carteiras.filter(c=>c.ativa&&c.lida).length;
  const nomes=[...new Set([...carteiras.map(c=>c.caixa).filter(Boolean),...(nomesCaixas||[])])];

  const digitar=v=>{
    if(pareceSegredo(v)){
      setNovo(n=>({...n,endereco:""}));
      setAviso("Isto parece uma frase de recuperação ou uma chave privada, e elas dão acesso aos fundos. O campo foi apagado. Aqui vai só o endereço público da carteira.");
      return;
    }
    setAviso("");
    setNovo(n=>({...n,endereco:v}));
  };
  const adicionar=()=>{
    if(!podeAdicionar) return;
    onCarteiras([...carteiras,{id:uid(),endereco:novo.endereco.trim(),rede,caixa:novo.caixa.trim(),
      rotulo:novo.rotulo.trim(),ativa:true,modo:"SPOT"}]);
    setNovo({endereco:"",caixa:novo.caixa,rotulo:""});
  };
  const editar=(id,patch)=>onCarteiras(carteiras.map(c=>c.id===id?{...c,...patch}:c));
  const campo=isMobile?inpM:inp;

  const linhaPos=(p,acao)=>(
    <div key={p.chave} className="flex items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <span className="text-body font-medium">{p.simbolo}</span>
        <span className="text-meta text-gf-text-dim"> · {ROTULO_CHAIN[p.chain]||p.chain}</span>
        {p.nome&&p.nome!==p.simbolo&&<div className="truncate text-meta text-gf-text-muted">{p.nome}</div>}
      </div>
      <div className="shrink-0 text-right">
        <div className="text-body tabular-nums">{p.valorBrl!=null?fmtBRL(p.valorBrl):"sem preço"}</div>
        <div className="text-meta text-gf-text-muted tabular-nums">{fmtQtd(p.qtd)}</div>
      </div>
      {acao}
    </div>
  );
  const botaoTok=(rotulo,titulo,fn)=>(
    <button onClick={fn} title={titulo}
      className="gf-btn shrink-0 rounded-lg border border-gf-border px-2 py-1 text-meta text-gf-text-dim hover:text-gf-text">
      {rotulo}
    </button>
  );

  return(
    <div className={cn(CARTAO_E2,"max-w-[820px]")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <div className="text-strong font-semibold">Carteiras</div>
          <div className="text-small text-gf-text-dim">
            O saldo vem da blockchain pelo endereço público: em todo sync e às 23h, a foto do dia.
            Nenhuma senha, frase de recuperação ou chave privada.
          </div>
        </div>
        <Btn small active onClick={onPedirSync} disabled={pedindoSync}
          title="Pede um sync ao Apps Script. Ele roda em até 5 minutos.">
          {pedindoSync?"Pedindo…":"🔄 Ler agora"}
        </Btn>
      </div>

      <div className="mt-2 text-meta text-gf-text-muted">
        {st.cripto_sync?`Lidas ${tempoRelativo(st.cripto_sync)}`:"Ainda não lidas"}
        {ativas>0?` · ${lidas} de ${ativas} ${ativas===1?"carteira ativa":"carteiras ativas"} com saldo lido`:""}
      </div>
      {st.cripto_erro&&(
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-gf-amber-100 bg-gf-amber-50 px-3 py-2 text-small text-gf-amber-600">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0"/>
          <span className="min-w-0 break-words">{explicarErroSync(st.cripto_erro)}</span>
        </div>
      )}

      {cr.caixas.length>0&&(
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="rounded-full border border-gf-teal-100 bg-gf-teal-50 px-2.5 py-1 text-meta text-gf-teal-600">
            <b>Cripto</b> <span className="tabular-nums">{fmtBRL(cr.total)}</span>
          </span>
          {cr.caixas.map(c=>(
            <span key={c.chave} className="rounded-full border border-gf-border px-2.5 py-1 text-meta">
              <b>{c.nome}</b> <span className="tabular-nums">{fmtBRL(c.total)}</span>
              <span className="text-gf-text-dim"> · {c.carteiras} {c.carteiras===1?"carteira":"carteiras"}</span>
            </span>
          ))}
        </div>
      )}

      <datalist id="gf-caixas-cripto">{nomes.map(n=><option key={n} value={n}/>)}</datalist>
      <div className="mt-3 rounded-xl border border-gf-border-soft bg-gf-surface-alt p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_140px_160px_auto]">
          <input value={novo.endereco} onChange={e=>digitar(e.target.value)} aria-label="Endereço da carteira"
            placeholder="Endereço público (Solana, 0x… ou Bitcoin)" spellCheck={false} autoComplete="off"
            onKeyDown={e=>{if(e.key==="Enter") adicionar();}} style={campo}/>
          <input value={novo.caixa} list="gf-caixas-cripto" onChange={e=>setNovo(n=>({...n,caixa:e.target.value}))}
            aria-label="Caixa" placeholder="Caixa (ex.: Hold)" style={campo}/>
          <input value={novo.rotulo} onChange={e=>setNovo(n=>({...n,rotulo:e.target.value}))}
            aria-label="Rótulo" placeholder="Rótulo (ex.: Phantom 1)" style={campo}/>
          <Btn active onClick={adicionar} disabled={!podeAdicionar} style={isMobile?{minHeight:40,justifyContent:"center"}:undefined}>
            <Plus className="size-3.5"/>Adicionar
          </Btn>
        </div>
        <div className={cn("mt-1.5 text-meta",aviso?"text-gf-red-600":"text-gf-text-muted")}>
          {aviso||(!novo.endereco.trim()?"A rede sai do formato do endereço."
            :repetida?"Esta carteira já está cadastrada."
            :rede?`Rede: ${ROTULO_REDE[rede]}`
            :"Formato não reconhecido. Aceita Solana, Ethereum/Base/Arbitrum (0x…) e Bitcoin.")}
        </div>
      </div>

      {carteiras.length===0&&(
        <p className="mt-3 mb-0 text-small text-gf-text-muted">Nenhuma carteira cadastrada.</p>
      )}
      <div className="mt-2">
        {cr.carteiras.map(c=>(
          <div key={c.id} className={cn("border-b border-gf-border-soft py-3 last:border-b-0",!c.ativa&&"opacity-60")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex items-center gap-1.5 text-body font-medium">
                  <span className="tabular-nums">{c.lida?fmtBRL(c.total):"—"}</span>
                  <span className="truncate font-normal text-gf-text-dim">· {ROTULO_REDE[c.rede]||"rede desconhecida"}</span>
                </div>
                <div className="truncate text-meta text-gf-text-muted" title={c.endereco}>
                  {abrevEnd(c.endereco)} · {!c.ativa?"pausada: não é lida nem soma"
                    :c.lida?`lida ${tempoRelativo(c.lidoEm)}`:"ainda não lida: entra no próximo sync"}
                </div>
              </div>
              <input value={c.rotulo} onChange={e=>editar(c.id,{rotulo:e.target.value})} aria-label="Rótulo"
                placeholder="Rótulo" style={{...campo,maxWidth:isMobile?undefined:170}}/>
              <input value={c.caixa} list="gf-caixas-cripto" onChange={e=>editar(c.id,{caixa:e.target.value})}
                aria-label="Caixa" placeholder="Caixa"
                style={{...campo,maxWidth:isMobile?undefined:130,borderColor:c.caixa?C.border:C.amber600}}/>
              <select value={c.modo==="DEFI"?"DEFI":"SPOT"} onChange={e=>editar(c.id,{modo:e.target.value})}
                aria-label="Modo das posições" title="O modo padrão das posições desta carteira, para a alocação spot × DeFi"
                style={{...(isMobile?selM:sel),width:isMobile?undefined:90}}>
                <option value="SPOT">Spot</option><option value="DEFI">DeFi</option>
              </select>
              <div className="flex shrink-0 gap-1.5">
                {botaoTok(c.ativa?"Pausar":"Retomar",c.ativa?"Parar de ler e de somar, sem apagar":"Voltar a ler",
                  ()=>editar(c.id,{ativa:!c.ativa}))}
                <button aria-label="Remover carteira" title="Remover"
                  onClick={()=>onConfirmar({titulo:"Remover esta carteira?",
                    texto:`${c.rotulo||abrevEnd(c.endereco)}: deixa de ser lida e de somar. O histórico de dias anteriores fica na planilha.`,
                    onConfirm:()=>onCarteiras(carteiras.filter(x=>x.id!==c.id))})}
                  className="gf-btn rounded-lg border border-gf-border p-1.5 text-gf-text-muted hover:text-gf-red-600">
                  <X className="size-3.5"/>
                </button>
              </div>
            </div>
            {c.lida&&(
              <details className="mt-1.5">
                <summary className="cursor-pointer text-meta text-gf-text-dim">
                  {c.avaliadas.length} {c.avaliadas.length===1?"posição":"posições"}
                  {c.semValor.length>0?` · ${c.semValor.length} sem valor`:""}
                  {c.ignoradas.length>0?` · ${c.ignoradas.length} ignorada${c.ignoradas.length>1?"s":""}`:""}
                </summary>
                <div className="mt-1 border-l border-gf-border-soft pl-3">
                  {c.avaliadas.map(p=>{
                    const modo=modoDaPosicao(p,c,ajustes);
                    const proprio=MODOS_CRIPTO.includes(ajustes?.[chaveAjuste("TOKEN",p.chave)]?.classificacao);
                    return linhaPos(p,<>
                      {botaoTok(modo==="DEFI"?"DeFi":"Spot",
                        proprio?"Modo escolhido por você para este token. Clique para trocar"
                          :"Modo que vem da carteira (ou do stake líquido). Clique para fixar o outro neste token",
                        ()=>onModoToken(p.chave,modo==="DEFI"?"SPOT":"DEFI"))}
                      {botaoTok("Ignorar","Não contar este token, em nenhuma carteira",()=>onIgnorar(p.chave,true))}
                    </>);
                  })}
                  {c.ignoradas.length>0&&(
                    <div className="mt-1.5">
                      <div className="text-micro uppercase tracking-wide text-gf-text-muted">Ignoradas</div>
                      {c.ignoradas.map(p=>linhaPos(p,botaoTok("Contar","Voltar a contar este token",()=>onIgnorar(p.chave,false))))}
                    </div>
                  )}
                  {c.semValor.length>0&&(
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-meta text-gf-text-muted">
                        {c.semValor.length} sem preço ou abaixo de {fmtBRL(CR_VALOR_MIN)}: quase sempre spam de airdrop. Não somam.
                      </summary>
                      {c.semValor.map(p=>linhaPos(p,null))}
                    </details>
                  )}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Seção numerada do hub: número, título e a linha técnica do que ela mede. */
function Capitulo({id,n,titulo,sub,children}){
  return(
    <section id={id} className="mt-6 scroll-mt-16 first:mt-0">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="text-meta font-extrabold text-gf-text-muted">{n}</span>
        <span className="text-lead font-bold">{titulo}</span>
        <span className="text-small text-gf-text-dim">{sub}</span>
      </div>
      {children}
    </section>
  );
}

/** "+R$ 120" / "−R$ 80", com a cor do sinal. */
function Delta({v,className}){
  if(v==null) return <span className={cn("text-gf-text-muted",className)}>—</span>;
  const cor=v>0.5?"text-gf-green-600":v<-0.5?"text-gf-red-600":"text-gf-text-dim";
  return <span className={cn(cor,className)}>{v>0.5?"+":""}{fmtBRL0(v)}</span>;
}
function DeltaPct({v,className}){
  if(v==null) return <span className={cn("text-gf-text-muted",className)}>—</span>;
  const cor=v>0.05?"text-gf-green-600":v<-0.05?"text-gf-red-600":"text-gf-text-dim";
  return <span className={cn(cor,className)}>{v>0.05?"+":""}{pctBR(v)}</span>;
}

/** Linha chave → valor dos cartões técnicos. */
function KV({itens}){
  return(
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-small tabular-nums">
      {itens.filter(Boolean).map(([k,v],i)=>(
        <div key={i} className="contents">
          <span className="min-w-0 text-gf-text-dim">{k}</span>
          <span className="text-right font-semibold">{v}</span>
        </div>
      ))}
    </div>
  );
}

function Selo({tom,children}){
  const t={ok:"bg-gf-green-50 text-gf-green-600",warn:"bg-gf-amber-50 text-gf-amber-600",
    bad:"bg-gf-red-50 text-gf-red-600",info:"border border-gf-border bg-gf-surface-alt text-gf-text-dim"}[tom||"info"];
  return <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-meta font-bold whitespace-nowrap",t)}>{children}</span>;
}

/**
 * A cripto dia a dia: uma linha só, sem texto dentro do SVG (o viewBox estica
 * com a coluna e esticaria as letras junto). Rótulos ficam no HTML.
 */
function LinhaDiaria({serie,cor}){
  const n=serie.length;
  const vs=serie.map(p=>p.v),min=Math.min(...vs),max=Math.max(...vs),amp=Math.max(1,max-min);
  const pts=serie.map((p,i)=>`${n===1?50:i/(n-1)*100},${36-(p.v-min)/amp*32}`).join(" ");
  return(
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="block h-16 w-full" role="img"
      aria-label="Valor da cripto por dia">
      <polyline points={pts} fill="none" stroke={cor} strokeWidth="2" vectorEffect="non-scaling-stroke"/>
    </svg>
  );
}

const TOM_ESTADO={dentro:"ok",acima:"warn",abaixo:"warn","sem banda":"info","sem alvo":"info"};
const ROTULO_ESTADO={dentro:"dentro da banda",acima:"acima da banda",abaixo:"abaixo da banda","sem banda":"sem banda","sem alvo":"sem alvo"};

/**
 * Uma linha de atual × alvo × banda. A régua vai de 0 a 100%: a faixa clara é
 * a banda, o traço é o alvo e a barra é o atual.
 */
function LinhaAloc({l,cor}){
  const b=l.alvo!=null&&l.banda!=null?[Math.max(0,l.alvo-l.banda),Math.min(100,l.alvo+l.banda)]:null;
  return(
    <div className="border-b border-gf-border-soft py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        {(l.cor||cor)&&<PontoCor cor={l.cor||cor}/>}
        <span className="min-w-0 flex-1 truncate text-body font-medium">{l.nome}</span>
        <span className="text-body font-bold tabular-nums">{pctBR(l.pct)}</span>
        <Selo tom={TOM_ESTADO[l.estado]}>{ROTULO_ESTADO[l.estado]}</Selo>
      </div>
      <div className="relative mt-1.5 h-2 rounded-full bg-gf-surface-alt" aria-hidden="true">
        {b&&<span className="absolute inset-y-0 rounded-full bg-gf-border" style={{left:b[0]+"%",width:(b[1]-b[0])+"%"}}/>}
        <span className="absolute inset-y-0 left-0 rounded-full" style={{width:Math.min(100,l.pct)+"%",background:l.cor||cor,opacity:.85}}/>
        {l.alvo!=null&&<span className="absolute -inset-y-0.5 w-0.5 rounded bg-gf-text" style={{left:`calc(${Math.min(100,l.alvo)}% - 1px)`}}/>}
      </div>
      <div className="mt-1 text-meta text-gf-text-dim tabular-nums">
        {fmtBRL0(l.valor)}
        {l.alvo!=null?<> · alvo {pctBR(l.alvo)}{l.banda!=null&&<> ± {l.banda} p.p.</>} · {Math.abs(l.falta)<1?"no alvo"
          :l.falta>0?<>faltam {fmtBRL0(l.falta)}</>:<>{fmtBRL0(-l.falta)} acima</>}</>:" · sem ALOC"}
      </div>
    </div>
  );
}

/**
 * A política contra a carteira de hoje (E3-H3): por classe, dentro da cripto e
 * por modo. Sem política, mostra os pesos de hoje e manda cadastrar.
 */
function CardAlocacao({al,pt,onIr}){
  const partes=[["Reserva",al.reserva],...al.fora.map(x=>[x.nome,x.valor])].filter(([,v])=>v>0.005);
  const col=(titulo,sub,linhas,cor)=>(
    <div className="min-w-0">
      <Rotulo>{titulo}</Rotulo>
      <div className="mt-0.5 text-meta text-gf-text-muted tabular-nums">{sub}</div>
      <div className="mt-1">
        {linhas.length?linhas.map(l=><LinhaAloc key={l.chave} l={l} cor={cor}/>)
          :<p className="my-2 text-small text-gf-text-muted">Nada nesta base.</p>}
      </div>
    </div>
  );
  return(
    <div className={cn(CARTAO_E2,"mt-3.5")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-strong font-bold">Alocação · atual × alvo × banda</span>
        {!al.temPolitica?<Selo>sem ALOC cadastrada</Selo>
          :al.foraDaBanda.length?<Selo tom="warn">{al.foraDaBanda.length} fora da banda</Selo>
          :<Selo tom="ok">tudo dentro da banda</Selo>}
      </div>
      <div className="mt-1 text-small text-gf-text-dim tabular-nums">
        Base {fmtBRL0(al.base)} = patrimônio {fmtBRL0(pt.total)}
        {partes.map(([n,v])=><span key={n}> − {n} {fmtBRL0(v)}</span>)}
        {al.fora.length>0&&<span className="text-gf-text-muted"> (fora da alocação)</span>}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-3">
        {col("Por classe","% da base",al.classes)}
        {col("Dentro da cripto",`% de ${fmtBRL0(al.baseCripto)} · embrulhado e stake contam no ativo de base`,al.ativos,CLASSES_PATRIMONIO.CRIPTO.cor)}
        {col("Modo","% da cripto das carteiras · o resto é spot",[al.modo],CLASSES_PATRIMONIO.CRIPTO.cor)}
      </div>
      {(!al.temPolitica||Object.keys(al.prioridade).length>0||Object.keys(al.piso).length>0)&&(
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gf-border-soft pt-2.5 text-meta text-gf-text-dim tabular-nums">
          {Object.entries(al.prioridade).map(([k,v])=><span key={k}>PRIORIDADE {k} <b className="text-gf-text">{pctBR(v)}</b></span>)}
          {Object.entries(al.piso).map(([k,v])=><span key={k}>PISO {k} <b className="text-gf-text">{pctBR(v)}</b> em zona de compra</span>)}
          <button onClick={()=>onIr("planoCad")} className="gf-btn inline-flex items-center gap-0.5 text-small text-gf-teal-600">
            {al.temPolitica?"Política":"Cadastrar a política"}<ChevronRight className="size-3.5"/>
          </button>
        </div>
      )}
    </div>
  );
}

const fmtRet=v=>v==null?"—":(v>=0?"+":"−")+Math.round(Math.abs(v*100)).toLocaleString("pt-BR")+"%";
const fmtInd=v=>v==null?"—":v.toLocaleString("pt-BR",{maximumFractionDigits:v<10?3:1});

/** A régua de 0 a 100 do percentil: barata à esquerda, aquecida à direita. */
function TermoZona({p}){
  return(
    <div className="mt-3" aria-hidden="true">
      <div className="relative h-2 overflow-hidden rounded-full bg-gf-surface-alt">
        <span className="absolute inset-y-0 left-0 bg-gf-green-50" style={{width:ZONA_COMPRA_P+"%"}}/>
        <span className="absolute inset-y-0 bg-gf-amber-50" style={{left:"65%",width:"25%"}}/>
        <span className="absolute inset-y-0 right-0 bg-gf-red-50" style={{width:"10%"}}/>
      </div>
      <div className="relative -mt-2.5 h-3">
        <span className="absolute top-0 h-3 w-1 rounded bg-gf-text" style={{left:`calc(${Math.min(100,Math.max(0,p))}% - 2px)`}}/>
      </div>
      <div className="mt-0.5 flex justify-between text-micro text-gf-text-muted tabular-nums">
        <span>compra ≤p10</span><span>p35</span><span>p65</span><span>aquecida ≥p90</span>
      </div>
    </div>
  );
}

/** Um ativo na seção Mercado: zona, as duas leituras e a estatística dos episódios. */
function CardMercado({m}){
  const z=zonaDe(m.p1);
  return(
    <div className={cn(CARTAO_E2,"flex flex-col")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-strong font-bold">{m.ativo}</span>
        <Selo tom={z.tom}>p{Math.round(m.p1)} · {z.rotulo}</Selo>
      </div>
      <div className="mt-0.5 text-meta text-gf-text-muted tabular-nums">
        US$ {m.precoUsd!=null?m.precoUsd.toLocaleString("pt-BR",{maximumFractionDigits:m.precoUsd<10?4:0}):"—"} · dado de {dataCurta(m.data)}
      </div>
      <KV itens={[
        [NOME_IND[m.ind1]||m.ind1,<>{fmtInd(m.valor1)} <span className="font-normal text-gf-text-dim">p{Math.round(m.p1)}</span></>],
        m.ind2&&[NOME_IND[m.ind2]||m.ind2,<>{fmtInd(m.valor2)} <span className="font-normal text-gf-text-dim">{m.p2!=null?`p${m.p2<1?m.p2.toLocaleString("pt-BR",{maximumFractionDigits:1}):Math.round(m.p2)}`:""}</span></>],
      ]}/>
      <TermoZona p={m.p1}/>
      <div className="flex-1"/>
      <div className="mt-3 text-micro font-bold tracking-[0.07em] text-gf-text-muted uppercase">
        Retorno 365d após dias com {m.condicao} (desde {m.desde})
      </div>
      <div className="mt-1 grid grid-cols-4 gap-2 text-center tabular-nums">
        {[["dias",m.n!=null?Math.round(m.n).toLocaleString("pt-BR"):"—"],["mediana",fmtRet(m.mediana)],["pior",fmtRet(m.pior)],
          ["positivos",m.positivos!=null?Math.round(m.positivos)+"%":"—"]].map(([k,v])=>(
          <div key={k} className="rounded-lg bg-gf-surface-alt px-1 py-1.5">
            <div className="text-micro text-gf-text-muted">{k}</div>
            <div className="text-body font-bold">{v}</div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 text-meta text-gf-text-dim tabular-nums">
        dia qualquer: mediana {fmtRet(m.baseMediana)}, {m.basePositivos!=null?Math.round(m.basePositivos)+"%":"—"} positivos
      </div>
    </div>
  );
}

/** O que fazer hoje com cada ativo cripto, com o APORTE MENSAL e a zona. */
function CardAcoes({acoes,vies,semZona}){
  return(
    <div className={CARTAO_E2}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-strong font-bold">Ações · cripto</span>
        {vies?<Selo tom={vies.tom}>{vies.rotulo} · {ATIVO_REFERENCIA} p{Math.round(vies.p)}</Selo>:<Selo>sem leitura de mercado</Selo>}
      </div>
      <div className="mt-1">
        {acoes.length?acoes.map(a=>(
          <div key={a.chave} className="border-b border-gf-border-soft py-2 last:border-b-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="min-w-12 text-strong font-semibold">{a.nome}</span>
              <Selo tom={a.tom}>{a.acao}</Selo>
              {a.valor>=0.5&&<span className="text-body font-bold tabular-nums">{a.acao==="realizar"?"até ":""}{fmtBRL0(a.valor)}</span>}
            </div>
            <div className="mt-0.5 text-meta text-gf-text-dim tabular-nums">{a.porque}</div>
          </div>
        )):<p className="my-2 text-small text-gf-text-muted">Sem cripto na base da alocação.</p>}
      </div>
      {semZona.length>0&&<p className="mt-2 mb-0 text-meta text-gf-text-muted">Sem zona (sem série longa nem métrica on-chain): {semZona.join(", ")}. Contam em Outras.</p>}
      <div className="mt-3 border-t border-gf-border-soft pt-2.5">
        <KV itens={[["Realizar (swap parcial para stablecoin)","zona ≥p90 e peso > alvo + banda"],
          ["Não realizar",`zona ≤p${ZONA_COMPRA_P}, mesmo acima da banda`],["Rebalancear","só pelo aporte"]]}/>
      </div>
    </div>
  );
}

/**
 * Onde coloco este aporte (E3-H4): o valor (o APORTE MENSAL vigente, editável
 * para simular) dividido pela política, com o porquê de cada destino, e a
 * conferência do que de fato entrou no mês do app.
 */
function CardAporte({al,pt,mov,periodo,aporte,onIr,zonas,movCripto}){
  const [txt,setTxt]=useState("");
  const valor=txt.trim()?parseBRL(txt):(aporte?.valor||0);
  const sug=sugerirAporte(valor,al,pt,zonas);
  const conf=entrouNoAporte(sug,mov,pt,al,criptoNoPeriodo(movCripto,periodo));
  const pctDe=v=>sug.valor>0?v/sug.valor*100:0;
  const linha=(d,filho)=>(
    <div key={d.chave} className={cn("py-2",filho?"pl-5":"border-b border-gf-border-soft last:border-b-0",
      d.valor<0.5&&"opacity-60")}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
        <span className={cn("flex min-w-0 items-center gap-1.5",filho?"text-body":"text-strong font-semibold")}>
          {!filho&&<PontoCor cor={d.cor}/>}<span className="truncate">{d.nome}</span>
        </span>
        <span className={cn("text-right tabular-nums",filho?"text-body":"text-strong font-bold")}>
          {fmtBRL0(d.valor)} <span className="text-meta font-normal text-gf-text-dim">{pctBR(pctDe(d.valor))}</span>
        </span>
      </div>
      {!filho&&(
        <div className="mt-1 h-1.5 rounded-full bg-gf-surface-alt" aria-hidden="true">
          <span className="block h-full rounded-full" style={{width:Math.min(100,pctDe(d.valor))+"%",background:d.cor}}/>
        </div>
      )}
      <div className="mt-0.5 text-meta text-gf-text-dim tabular-nums">{d.porque}</div>
      {d.filhos?.map(x=>linha(x,true))}
      {d.defi>0.5&&<div className="pl-5 text-meta text-gf-text-dim tabular-nums">
        DeFi: {pctBR(al.modo.pct)} da cripto contra alvo {pctBR(al.modo.alvo)} → até {fmtBRL0(d.defi)} do comprado pode ir para stake
      </div>}
    </div>
  );
  return(
    <div className={CARTAO_E2}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Rotulo>Aporte</Rotulo>
            <input value={txt} inputMode="decimal" aria-label="Valor do aporte"
              placeholder={aporte?fmtBRL0(aporte.valor):"R$ 0"} onChange={e=>setTxt(e.target.value)}
              className="w-32 rounded-lg border border-gf-border bg-gf-surface-alt px-2.5 py-1.5 text-body tabular-nums"/>
            <span className="text-meta text-gf-text-muted">
              {txt.trim()?<button onClick={()=>setTxt("")} className="gf-btn text-gf-teal-600">voltar ao APORTE MENSAL</button>
                :aporte?`APORTE MENSAL vigente · digite outro valor para simular`:"sem APORTE MENSAL: digite um valor"}
            </span>
          </div>
          <div className="mt-2">
            {sug.destinos.length?sug.destinos.filter(d=>!(d.tipo==="classe"&&d.valor<0.5&&al.classes.find(l=>l.chave===d.chave)?.alvo===0)).map(d=>linha(d,false))
              :<p className="my-2 text-small text-gf-text-muted">Sem política cadastrada: o aporte não tem para onde ir.</p>}
          </div>
          {sug.notas.length>0&&(
            <div className="mt-2 flex flex-col gap-0.5">
              {sug.notas.map((n,i)=><span key={i} className="text-meta text-gf-text-muted">{n}</span>)}
            </div>
          )}
        </div>
        <div className="min-w-0 border-gf-border-soft max-md:border-t max-md:pt-3 md:border-l md:pl-4">
          <Rotulo>Sugerido × entrou</Rotulo>
          <div className="mt-0.5 text-meta text-gf-text-muted">{dataCurta(periodo.ini)} a {dataCurta(periodo.fim)} · cofrinhos pelo Open Finance · cripto pelas carteiras</div>
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 gap-y-1.5 text-small tabular-nums">
            <span className="text-micro font-bold tracking-wide text-gf-text-muted uppercase">Destino</span>
            <span className="text-right text-micro font-bold tracking-wide text-gf-text-muted uppercase">Sugerido</span>
            <span className="text-right text-micro font-bold tracking-wide text-gf-text-muted uppercase">Aplicado</span>
            {conf.filter(c=>!(c.sugerido<0.5&&!c.aplicado&&al.classes.find(l=>l.chave===c.chave)?.alvo===0)).map(c=>(
              <div key={c.chave} className="contents">
                <span className="min-w-0 truncate text-gf-text-dim">{c.nome}</span>
                <span className="text-right">{fmtBRL0(c.sugerido)}</span>
                <span className="text-right font-semibold">{c.aplicado==null?<span className="font-normal text-gf-text-muted">—</span>:fmtBRL0(c.aplicado)}</span>
                {c.resgatado>0.5&&<span className="col-span-3 -mt-1 text-right text-meta text-gf-text-muted">resgatado no período: {fmtBRL0(c.resgatado)}</span>}
              </div>
            ))}
          </div>
          {conf.some(c=>c.entrou==null)&&(
            <p className="mt-2 mb-0 text-meta text-gf-text-muted">A entrada na cripto aparece quando os movimentos das carteiras forem lidos (CR_MOV).</p>
          )}
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-gf-border-soft pt-2.5 text-meta text-gf-text-dim tabular-nums">
            {Object.entries(al.prioridade).filter(([,v])=>v>0).map(([k,v])=><span key={k}>PRIORIDADE {k} <b className="text-gf-text">{pctBR(v)}</b></span>)}
            {al.classes.filter(l=>l.alvo!=null).map(l=><span key={l.chave}>ALOC {l.chave} <b className="text-gf-text">{pctBR(l.alvo)}</b></span>)}
            {Object.entries(al.piso).filter(([,v])=>v>0).map(([k,v])=><span key={k}>PISO {k} <b className="text-gf-text">{pctBR(v)}</b></span>)}
            {Object.entries(al.inclinacao||{}).filter(([,v])=>v>0).map(([k,v])=><span key={k}>INCLINAÇÃO {k} <b className="text-gf-text">± {v} p.p.</b></span>)}
            <button onClick={()=>onIr("planoCad")} className="gf-btn inline-flex items-center gap-0.5 text-gf-teal-600">
              Política<ChevronRight className="size-3.5"/>
            </button>
          </div>
          <p className="mt-2 mb-0 text-meta text-gf-text-muted">Rebalanceia só pelo aporte: nada é vendido. Realizar é decisão à parte, nas ações acima.</p>
        </div>
      </div>
    </div>
  );
}

/**
 * Investimentos (E3-H2): o hub do patrimônio. Estrutura do mockup v3 aprovado:
 * KPIs no topo, cada um levando à sua seção, e seções numeradas que usam o
 * resultado da anterior. Tom de dashboard técnico. Mercado (H5) e o aporte
 * (H4) entram como seções novas; os alertas (H8) ficam em Cadastros.
 */

/**
 * Custo médio e resultado não realizado por ativo e por caixa (E3-H6). O
 * resultado vale só para a parte da quantidade de hoje que o registro explica
 * (Cobre); o resto fica em "sem custo", sem inventar preço de compra.
 */
function CardCusto({res,resCx,custo,isMobile}){
  const temCusto=res.linhas.some(l=>l.cobertura>0);
  const COLS="grid-cols-[minmax(0,1fr)_96px_88px_88px_96px_64px_56px]";
  const COLS_CX="grid-cols-[minmax(0,1fr)_88px_88px_96px_64px_56px]";
  const pctCobre=v=>v>0?`${Math.round(v*100)}%`:"—";
  return(
    <div className={cn(CARTAO_E2,"mt-3.5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-strong font-bold">Custo e resultado</span>
        {temCusto&&(
          <span className="text-small text-gf-text-dim tabular-nums">
            custo {fmtBRL0(res.custo)} · vale {fmtBRL0(res.valorCoberto)} · <Delta v={res.resultado}/> (<DeltaPct v={res.pct}/>)
          </span>
        )}
      </div>
      {!custo.n?(
        <p className="mt-2 mb-0 text-small text-gf-text-muted">
          Sem histórico de compras no CR_MOV. Ele vem do ledger da Binance e do Delta, montado pelo scripts/cripto-historico.cjs.
        </p>
      ):(
        <>
          {!isMobile&&(
            <div className={cn("mt-2 grid gap-x-2 border-b border-gf-border py-1.5 text-micro font-bold tracking-[0.05em] text-gf-text-muted uppercase",COLS)}>
              <span>Ativo</span><span className="text-right">Médio</span><span className="text-right">Custo</span>
              <span className="text-right">Valor</span><span className="text-right">Resultado</span><span className="text-right">%</span>
              <span className="text-right">Cobre</span>
            </div>
          )}
          {res.linhas.map(l=>{
            const sub=[fmtQtd(l.qtd),l.ref&&l.ref!==l.chave&&`custo pelo ${l.ref}`,!l.ref&&"sem registro de compra"].filter(Boolean).join(" · ");
            return isMobile?(
              <div key={l.chave} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-gf-border-soft py-2.5 last:border-b-0">
                <span className="text-strong font-bold">{l.simbolo}</span>
                <span className="text-right text-strong font-bold tabular-nums"><Delta v={l.resultado}/></span>
                <span className="col-span-2 text-meta text-gf-text-dim tabular-nums">
                  {l.cobertura>0?<>médio {fmtPrecoBRL(l.medio)} · custo {fmtBRL0(l.custo)} · vale {fmtBRL0(l.valor)} · <DeltaPct v={l.pct}/>{l.cobertura<0.995&&` · cobre ${pctCobre(l.cobertura)}`}</>:sub}
                </span>
              </div>
            ):(
              <div key={l.chave} className={cn("grid items-center gap-x-2 border-b border-gf-border-soft py-2 text-small tabular-nums last:border-b-0",COLS)}>
                <span className="min-w-0">
                  <b className="text-body">{l.simbolo}</b>
                  <span className="block truncate text-meta text-gf-text-muted">{sub}</span>
                </span>
                <span className="text-right">{fmtPrecoBRL(l.medio)}</span>
                <span className="text-right text-gf-text-dim">{l.cobertura>0?fmtBRL0(l.custo):"—"}</span>
                <span className="text-right font-semibold">{fmtBRL0(l.valor)}</span>
                <Delta v={l.resultado} className="text-right font-semibold"/>
                <DeltaPct v={l.pct} className="text-right"/>
                <span className={cn("text-right",l.cobertura<0.995?"text-gf-amber-600":"text-gf-text-dim")}>{pctCobre(l.cobertura)}</span>
              </div>
            );
          })}

          {resCx.length>0&&(
            <>
              <div className="mt-4"><Rotulo>Por caixa</Rotulo></div>
              {resCx.map(x=>isMobile?(
                <div key={x.chave} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-gf-border-soft py-2.5 last:border-b-0">
                  <span className="text-strong font-bold">{x.nome}</span>
                  <span className="text-right text-strong font-bold tabular-nums"><Delta v={x.resultado}/></span>
                  <span className="col-span-2 text-meta text-gf-text-dim tabular-nums">
                    custo {fmtBRL0(x.custo)} · vale {fmtBRL0(x.valor)} · <DeltaPct v={x.pct}/>{x.semCusto>=1&&` · ${fmtBRL0(x.semCusto)} sem custo`}
                  </span>
                </div>
              ):(
                <div key={x.chave} className={cn("grid items-center gap-x-2 border-b border-gf-border-soft py-2 text-small tabular-nums last:border-b-0",COLS_CX)}>
                  <b className="min-w-0 truncate text-body">{x.nome}</b>
                  <span className="text-right text-gf-text-dim">{x.custo>0?fmtBRL0(x.custo):"—"}</span>
                  <span className="text-right font-semibold">{fmtBRL0(x.valor)}</span>
                  <Delta v={x.resultado} className="text-right font-semibold"/>
                  <DeltaPct v={x.pct} className="text-right"/>
                  <span className={cn("text-right",x.valor>0&&x.semCusto/x.valor>0.005?"text-gf-amber-600":"text-gf-text-dim")}>{x.valor>0?pctCobre(1-x.semCusto/x.valor):"—"}</span>
                </div>
              ))}
            </>
          )}
          {res.semCusto>=1&&(
            <p className="mt-3 mb-0 text-small text-gf-amber-600 tabular-nums">
              {fmtBRL0(res.semCusto)} de hoje não têm compra no registro (stake, airdrop ou troca que o histórico não trouxe): ficam fora do resultado.
            </p>
          )}
        </>
      )}
      <p className="mt-3 mb-0 text-meta text-gf-text-muted">
        Custo médio ponderado em R$ (o método da Receita): a compra soma, a venda sai pelo médio e a taxa só reduz a quantidade.
        Transferência entre carteiras próprias é neutra. Binance pelo R$ exato; Delta e trocas na carteira por US$ × PTAX do dia.
        Cobre = quanto da quantidade de hoje o registro explica.
      </p>
    </div>
  );
}


/**
 * Vendas e lucro (E3-H7): cada venda (troca por outra moeda, stablecoin
 * inclusive, ou por R$ na corretora) com o custo médio da parte vendida e o
 * resultado, ano a ano. Embaixo, o que entrou e saiu de fora no ano.
 */
function CardVendas({custo,isMobile}){
  const anoAtual=String(new Date().getFullYear());
  const anos=[...new Set([anoAtual,...Object.keys(custo.realizadoPorAno),...custo.externos.map(e=>e.data.slice(0,4))])].sort().reverse();
  const [ano,setAno]=useState(anoAtual);
  const vendas=custo.vendas.filter(v=>v.data.slice(0,4)===ano).reverse();
  const ext=custo.externos.filter(e=>e.data.slice(0,4)===ano);
  const somaExt=t=>ext.filter(e=>e.tipo===t).reduce((s,e)=>s+(e.valor||0),0);
  const nExt=t=>ext.filter(e=>e.tipo===t).length;
  const COLS="grid-cols-[72px_minmax(0,1fr)_96px_88px_88px_96px]";
  return(
    <div className={cn(CARTAO_E2,"mt-3.5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-strong font-bold">Vendas e lucro</span>
        <span className="text-small text-gf-text-dim tabular-nums">realizado em {ano} <b className="text-strong"><Delta v={custo.realizadoPorAno[ano]||0}/></b></span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {anos.map(a=>(
          <button key={a} onClick={()=>setAno(a)}
            className={cn("gf-btn rounded-lg border px-2.5 py-1 text-small tabular-nums",
              a===ano?"border-gf-teal-600 bg-gf-teal-50 text-gf-text":"border-gf-border-soft text-gf-text-dim hover:border-gf-border")}>
            {a} <Delta v={custo.realizadoPorAno[a]||0} className="text-meta"/>
          </button>
        ))}
      </div>
      {!vendas.length?(
        <p className="mt-3 mb-0 text-small text-gf-text-muted">Nenhuma venda em {ano}.</p>
      ):(
        <>
          {!isMobile&&(
            <div className={cn("mt-3 grid gap-x-2 border-b border-gf-border py-1.5 text-micro font-bold tracking-[0.05em] text-gf-text-muted uppercase",COLS)}>
              <span>Data</span><span>Ativo</span><span className="text-right">Recebido</span><span className="text-right">Custo</span>
              <span className="text-right">Resultado</span><span className="text-right">Qtd</span>
            </div>
          )}
          {vendas.map((v,i)=>isMobile?(
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-gf-border-soft py-2.5 last:border-b-0">
              <span className="text-strong font-bold">{v.ativo} <span className="text-meta font-normal text-gf-text-muted">{dataCurta(v.data.slice(0,10))}</span></span>
              <span className="text-right text-strong font-bold tabular-nums"><Delta v={v.resultado}/></span>
              <span className="col-span-2 truncate text-meta text-gf-text-dim tabular-nums">
                {fmtQtd(v.qtd)} · recebido {v.valor==null?"—":fmtBRL0(v.valor)} · custo {fmtBRL0(v.custo)}{v.obs&&` · ${v.obs}`}
              </span>
            </div>
          ):(
            <div key={i} className={cn("grid items-center gap-x-2 border-b border-gf-border-soft py-2 text-small tabular-nums last:border-b-0",COLS)}>
              <span className="text-gf-text-dim">{dataCurta(v.data.slice(0,10))}</span>
              <span className="min-w-0">
                <b className="text-body">{v.ativo}</b>
                <span className="block truncate text-meta text-gf-text-muted">{[v.obs,v.cobre<0.995&&`custo de ${Math.round(v.cobre*100)}% da quantidade`].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="text-right">{v.valor==null?"—":fmtBRL0(v.valor)}</span>
              <span className="text-right text-gf-text-dim">{fmtBRL0(v.custo)}</span>
              <Delta v={v.resultado} className="text-right font-semibold"/>
              <span className="text-right text-gf-text-dim">{fmtQtd(v.qtd)}</span>
            </div>
          ))}
        </>
      )}
      {ext.length>0&&(
        <p className="mt-3 mb-0 text-small text-gf-text-dim tabular-nums">
          De fora em {ano}: entrou {fmtBRL0(somaExt("ENTRADA"))} ({nExt("ENTRADA")}) · saiu {fmtBRL0(somaExt("SAIDA"))} ({nExt("SAIDA")}), pelo valor de mercado do dia.
        </p>
      )}
      <p className="mt-3 mb-0 text-meta text-gf-text-muted">
        Venda = troca por outra moeda (stablecoin inclusive) ou por R$ na corretora. Resultado = recebido − custo médio da parte vendida.
        Daqui para a frente, o sync lê as carteiras: troca vira venda + compra, o que chega de fora entra pelo valor de mercado, e a transferência entre carteiras próprias é neutra.
        Recompensa de stake líquido (JitoSOL) não gera transação: aparece no preço do token.
      </p>
    </div>
  );
}

function TelaInvest({patrimonio:pt,cr,precos,hist,carteiras,ajustes,reserva:r,manual,onManual,status,onIr,isMobile,alocacao:al,aporte,mercado,mov}){
  const st=status||{};
  const posicoes=cr.carteiras.filter(c=>c.ativa).flatMap(c=>c.avaliadas);
  const v1=variacaoCripto(posicoes,precos,1),v7=variacaoCripto(posicoes,precos,7),v30=variacaoCripto(posicoes,precos,30);
  const vKpi=v30||v7||v1;
  const ativos=ativosCripto(cr);
  const serie=serieCriptoDiaria(hist,carteiras,ajustes);
  const evolRF=r.evolucao.map(m=>({mes:m.mes,v:m.total}));
  const princ=pt.caixas.find(c=>c.meta!=null)||null;
  const cripto=pt.classes.find(c=>c.k==="CRIPTO").valor;
  const pctCripto=pt.total>0?cripto/pt.total*100:0;
  const semValor=cr.carteiras.filter(c=>c.ativa).reduce((s,c)=>s+c.semValor.length,0);
  const ignoradas=cr.carteiras.filter(c=>c.ativa).reduce((s,c)=>s+c.ignoradas.length,0);
  const ativas=cr.carteiras.filter(c=>c.ativa).length;
  const top=ativos[0];
  const teveResgate=r.mov.resgatado>0.005;
  const ir=id=>document.getElementById(id)?.scrollIntoView({behavior:"smooth",block:"start"});
  const alCripto=al.classes.find(l=>l.chave==="CRIPTO");
  const zonas=zonasDeMercado(mercado);
  const vies=viesDoMes(zonas);
  const sugKpi=sugerirAporte(aporte?.valor||0,al,pt,zonas);
  const acoes=acoesDoDia(al,sugKpi,zonas);
  const semZona=ativos.filter(a=>!zonas[baseDoAtivo(a.simbolo)]).map(a=>a.simbolo);
  const mBtc=zonas[ATIVO_REFERENCIA];
  const lidos=(mercado||[]).filter(m=>m.p1!=null);
  const kpiAp=sugKpi.destinos.filter(d=>d.valor>=0.5).sort((a,b)=>b.valor-a.valor)
    .map(d=>({n:d.tipo==="caixa"?d.nome:d.chave==="SOBRA"?"sem destino":d.nome,p:Math.round(d.valor/sugKpi.valor*100)}));
  const quando=v=>v?tempoRelativo(v):"nunca";
  const custo=custoMedioCripto(mov);
  const res=resultadoCripto(cr,custo);
  const resCx=resultadoPorCaixa(cr,res);
  const ano=String(new Date().getFullYear());

  const kpis=[
    {id:"inv-1",n:1,k:"Patrimônio",v:fmtBRL0(pt.total),
      d:vKpi?<>cripto {vKpi.dias}d <Delta v={vKpi.delta}/> (<DeltaPct v={vKpi.pct}/>)</>:"variação: a série começa no primeiro sync"},
    {id:"inv-2",n:2,k:princ?princ.nome:"Reserva",v:princ?pctBR(princ.pct):"sem meta",
      d:princ?`${fmtBRL0(princ.total)} de ${fmtBRL0(princ.meta)}`:"cadastre a META da caixa"},
    mBtc?{id:"inv-3",n:3,k:`Mercado · ${ATIVO_REFERENCIA}`,v:`${NOME_IND[mBtc.ind1]||mBtc.ind1} ${fmtInd(mBtc.valor1)}`,
      d:[`p${Math.round(mBtc.p)} · ${zonaDe(mBtc.p).rotulo}`,...lidos.filter(m=>m.ativo!==ATIVO_REFERENCIA).map(m=>`${m.ativo} p${Math.round(m.p1)}`)].join(" · ")}
    :al.temPolitica&&alCripto?.alvo!=null
      ?{id:"inv-2b",n:2,k:"Alocação",v:`${pctBR(alCripto.pct)} cripto`,
        d:<>alvo {pctBR(alCripto.alvo)}{alCripto.banda!=null&&` ± ${alCripto.banda}`} · {al.foraDaBanda.length
          ?<span className="text-gf-amber-600">{al.foraDaBanda.length} fora da banda</span>:"dentro da banda"}</>}
      :{id:"inv-2",n:2,k:"Concentração",v:`${pctBR(pctCripto)} cripto`,
        d:top?`maior ativo: ${top.simbolo} ${pctBR(top.peso)} da cripto`:"sem cripto"},
    {id:"inv-4",n:4,k:aporte?`Aporte ${fmtBRL0(aporte.valor)}`:"Aporte",
      v:kpiAp[0]?`${kpiAp[0].n} ${kpiAp[0].p}%`:"—",
      d:!aporte?"sem APORTE MENSAL vigente":!al.temPolitica?"cadastre a política"
        :kpiAp.length>1?kpiAp.slice(1).map(x=>`${x.n} ${x.p}%`).join(" · "):"pela política"},
  ];

  return(
    <div className="flex flex-col">
      <div className="mb-3 text-meta text-gf-text-muted">
        Carteiras e preços: {quando(st.cripto_sync)} · Cofrinhos: {quando(st.invest_sync)} · Mercado: {lidos.length?`dado de ${dataCurta(lidos[0].data)}`:"ainda não lido"}
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3.5">
        {kpis.map((k,i)=>(
          <button key={i} onClick={()=>ir(k.id)}
            className="gf-btn flex min-w-0 flex-col gap-0.5 rounded-xl border border-gf-border-soft bg-gf-surface px-3.5 py-3 text-left hover:border-gf-border">
            <span className="flex items-center gap-1.5 text-micro font-bold tracking-[0.07em] text-gf-text-muted uppercase">
              <span className="font-extrabold">{k.n}</span><span className="truncate">{k.k}</span>
            </span>
            <span className="truncate text-lead font-bold tabular-nums md:text-title">{k.v}</span>
            <span className="text-meta text-gf-text-dim tabular-nums">{k.d}</span>
          </button>
        ))}
      </div>

      <Capitulo id="inv-1" n={1} titulo="Patrimônio" sub="por classe · variação só de preço (aporte e resgate não entram)">
        <div className={CARTAO_E2}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-title font-bold tabular-nums">{fmtBRL0(pt.total)}</span>
                <span className="text-small text-gf-text-dim">no total</span>
              </div>
              <div className="my-2.5 flex h-4 gap-0.5 overflow-hidden rounded-md">
                {pt.classes.filter(c=>c.valor>0).map(c=>(
                  <span key={c.k} className="block h-full min-w-[3px]" style={{flex:c.valor,background:c.cor}} title={`${c.nome}: ${fmtBRL(c.valor)}`}/>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {pt.classes.filter(c=>c.valor>0||c.k!=="OUTRO").map(c=>(
                  <span key={c.k} className="inline-flex items-center gap-1.5 text-small text-gf-text-dim tabular-nums">
                    <PontoCor cor={c.cor}/>{c.nome} <b className="text-body text-gf-text">{c.valor>0?fmtBRL0(c.valor):"—"}</b>
                    {c.valor>0&&pctBR(c.pct)}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {[["1d",v1],["7d",v7],["30d",v30]].map(([l,v])=>(
                  <span key={l} className="rounded-lg bg-gf-surface-alt px-2.5 py-1.5 text-small text-gf-text-dim tabular-nums">
                    cripto {l} <b className="text-strong"><Delta v={v?.delta}/></b>
                    {v&&<span className="text-meta"> <DeltaPct v={v.pct}/></span>}
                  </span>
                ))}
                <span className="rounded-lg bg-gf-surface-alt px-2.5 py-1.5 text-small text-gf-text-dim">renda fixa: rende todo dia, não oscila</span>
              </div>
              {!(v1&&v7&&v30)&&(
                <p className="mt-1.5 mb-0 text-meta text-gf-text-muted">
                  O preço de cada dia é gravado desde {precos.length?dataCurta(precos.reduce((m,p)=>!m||p.data<m?p.data:m,"")):"o primeiro sync"}:
                  cada janela aparece quando o histórico a alcança.
                </p>
              )}
              <div className="mt-4 border-t border-gf-border-soft pt-3">
                <Rotulo>Cripto · aportado × atual</Rotulo>
                {custo.n?(
                  <KV itens={[
                    ["Aportado (PIX líquido na corretora)",fmtBRL0(custo.liquido)],
                    ["Valor de mercado hoje",fmtBRL0(cripto)],
                    ["Resultado (valor − aportado)",<><Delta v={cripto-custo.liquido}/> <span className="font-normal">(<DeltaPct v={custo.liquido>0?(cripto/custo.liquido-1)*100:null}/>)</span></>],
                    [`Realizado em ${ano}`,<Delta v={custo.realizadoPorAno[ano]||0}/>],
                  ]}/>
                ):(
                  <p className="mt-1 mb-0 text-small text-gf-text-muted">Sem histórico de compras no CR_MOV ainda.</p>
                )}
              </div>
            </div>
            <div className="min-w-0 border-gf-border-soft max-md:border-t max-md:pt-3 md:border-l md:pl-4">
              <Rotulo>Evolução</Rotulo>
              <div className="mt-2 text-meta text-gf-text-dim">Cripto por dia</div>
              {serie.length>=2?(
                <>
                  <LinhaDiaria serie={serie.slice(-90)} cor={CLASSES_PATRIMONIO.CRIPTO.cor}/>
                  <div className="flex justify-between text-meta text-gf-text-muted tabular-nums">
                    <span>{dataCurta(serie[Math.max(0,serie.length-90)].data)}</span>
                    <span className="text-gf-text">{fmtBRL0(serie[serie.length-1].v)}</span>
                  </div>
                </>
              ):(
                <p className="mt-1 mb-0 text-small text-gf-text-muted">
                  {serie.length?`Um ponto só (${dataCurta(serie[0].data)}, ${fmtBRL0(serie[0].v)}): a linha aparece a partir do segundo dia.`
                    :"Sem foto diária ainda: ela é gravada a cada sync e às 23h."}
                </p>
              )}
              <div className="mt-3 text-meta text-gf-text-dim">Cofrinhos no fim de cada mês</div>
              {evolRF.length?<SerieSaldo pontos={evolRF.slice(-12)} cor={CLASSES_PATRIMONIO.RF.cor}/>
                :<p className="mt-1 mb-0 text-small text-gf-text-muted">Sem histórico ainda.</p>}
            </div>
          </div>
        </div>
      </Capitulo>

      <Capitulo id="inv-2" n={2} titulo="Risco" sub="liquidez de emergência, concentração, alocação contra a política e leitura das carteiras">
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className={cn(CARTAO_E2,"flex flex-col")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-strong font-bold">{princ?princ.nome:"Reserva"}</span>
              {princ&&<Selo tom={princ.pct>=100?"ok":princ.pct>=50?"warn":"bad"}>{pctBR(princ.pct)} da META</Selo>}
            </div>
            {princ?(
              <>
                <div className="mt-1 text-title font-bold tabular-nums">{fmtBRL0(princ.total)}</div>
                <KV itens={[["META "+princ.nome.toUpperCase(),fmtBRL0(princ.meta)],["Falta",princ.falta>0?fmtBRL0(princ.falta):"meta batida"],
                  [teveResgate?"Entrou no mês, líquido":"Aplicado no mês",
                    <>{fmtBRL0(teveResgate?r.mov.liquido:r.mov.aplicado)}{r.aportePlanejado!=null&&<span className="font-normal text-gf-text-dim"> / {fmtBRL0(r.aportePlanejado)}</span>}</>]]}/>
                <div className="flex-1"/>
                <div className="mt-3"><Trilho pct={princ.pct} cor={CLASSES_PATRIMONIO.RESERVA.cor} alto/></div>
                <div className="mt-1 text-meta text-gf-text-muted">{dataCurta(r.periodo.ini)} a {dataCurta(r.periodo.fim)}: o mês do app, do vencimento ao vencimento</div>
              </>
            ):(
              <p className="mt-2 mb-0 text-small text-gf-text-dim">
                {r.metaReserva!=null?"A META RESERVA vale para a caixa chamada Reserva, e nenhuma tem esse nome ainda."
                  :"Sem META de reserva cadastrada para este mês (Cadastros › Plano)."}
              </p>
            )}
          </div>

          <div className={cn(CARTAO_E2,"flex flex-col")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-strong font-bold">Concentração</span>
              {alCripto?.alvo!=null?<Selo tom={TOM_ESTADO[alCripto.estado]}>{ROTULO_ESTADO[alCripto.estado]}</Selo>:<Selo>sem ALOC cadastrada</Selo>}
            </div>
            <div className="mt-1 text-title font-bold tabular-nums">{pctBR(pctCripto)} <span className="text-lead font-semibold text-gf-text-dim">cripto</span></div>
            <KV itens={[
              top&&["Maior ativo",`${top.simbolo} ${pctBR(top.peso)} da cripto`],
              ativos.length>1&&["3 maiores",`${pctBR(ativos.slice(0,3).reduce((s,a)=>s+a.peso,0))} da cripto`],
              ["Estresse: cripto −50%",<span key="e" className="text-gf-red-600">{fmtBRL0(-cripto/2)} ({pctBR(pt.total>0?-cripto/2/pt.total*100:0)})</span>],
              alCripto?.alvo!=null&&["Cripto na base da alocação",`${pctBR(alCripto.pct)} · alvo ${pctBR(alCripto.alvo)}`],
            ]}/>
            <div className="flex-1"/>
            <p className="mt-3 mb-0 text-meta text-gf-text-muted">{pctBR(pctCripto)} é sobre o patrimônio inteiro. A alocação, abaixo, é sobre a base sem a Reserva e as caixas fora.</p>
          </div>

          <div className={cn(CARTAO_E2,"flex flex-col")}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-strong font-bold">Carteiras</span>
              {st.cripto_erro?<Selo tom="warn">erro na leitura</Selo>:<Selo tom={ativas?"ok":"info"}>{ativas?"lidas":"nenhuma"}</Selo>}
            </div>
            <div className="mt-1 text-title font-bold tabular-nums">{ativas} <span className="text-lead font-semibold text-gf-text-dim">{ativas===1?"endereço":"endereços"}</span></div>
            <KV itens={[["Última leitura",quando(st.cripto_sync)],["Tokens sem valor",`${semValor} (não somam)`],
              ["Ignorados por você",String(ignoradas)]]}/>
            {st.cripto_erro&&<p className="mt-2 mb-0 text-meta break-words text-gf-amber-600">{explicarErroSync(st.cripto_erro)}</p>}
            <div className="flex-1"/>
            <button onClick={()=>onIr("carteiras")} className="gf-btn mt-3 inline-flex items-center gap-0.5 self-start text-small text-gf-teal-600">
              Carteiras<ChevronRight className="size-3.5"/>
            </button>
          </div>
        </div>
        <div id="inv-2b" className="scroll-mt-16"><CardAlocacao al={al} pt={pt} onIr={onIr}/></div>
      </Capitulo>

      <Capitulo id="inv-3" n={3} titulo="Mercado" sub="zona = percentil do indicador na série do próprio ativo (Coin Metrics, diária)">
        {lidos.length?(
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {lidos.map(m=><CardMercado key={m.ativo} m={m}/>)}
          </div>
        ):(
          <div className={CARTAO_E2}><p className="m-0 text-small text-gf-text-dim">Sem leitura de mercado ainda: o Apps Script lê a Coin Metrics uma vez por dia (no primeiro sync e às 23h).</p></div>
        )}
        {st.mercado_erro&&<p className="mt-2 mb-0 text-meta break-words text-gf-amber-600">Mercado: {explicarErroSync(st.mercado_erro)}</p>}
        <p className="mt-2 mb-0 text-meta text-gf-text-muted">
          Zona não é previsão: a estatística mostra a dispersão do que veio depois de dias parecidos. Por isso a zona aquecida só realiza junto com a banda.
        </p>
      </Capitulo>

      <Capitulo id="inv-4" n={4} titulo="Ações e aporte" sub="a política aplicada às posições e ao aporte · PRIORIDADE → rebalanceamento → inclinação → PISO">
        <CardAcoes acoes={acoes} vies={vies} semZona={semZona}/>
        <div className="mt-3.5"><CardAporte al={al} pt={pt} mov={r.mov} periodo={r.periodo} aporte={aporte} onIr={onIr} zonas={zonas} movCripto={mov}/></div>
      </Capitulo>

      <Capitulo id="inv-5" n={5} titulo="Posições" sub="por caixa e por ativo · custo médio em R$ e resultado">
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <div className={cn(CARTAO_E2,"flex flex-col")}>
            <Rotulo>Caixas</Rotulo>
            <div className="mt-1">
              {pt.caixas.map(c=>{
                const partes=[c.rf>0&&`RF ${fmtBRL0(c.rf)}`,c.cripto>0&&`cripto ${fmtBRL0(c.cripto)}`,
                  c.bolsa>0&&`bolsa ${fmtBRL0(c.bolsa)}`,c.outro>0&&`outros ${fmtBRL0(c.outro)}`].filter(Boolean);
                const de=[c.aplicacoes&&`${c.aplicacoes} ${c.aplicacoes===1?"aplicação":"aplicações"}`,
                  c.carteiras&&`${c.carteiras} ${c.carteiras===1?"carteira":"carteiras"}`,c.manuais&&`${c.manuais} à mão`].filter(Boolean);
                return(
                  <div key={c.chave} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-gf-border-soft py-2.5 last:border-b-0">
                    <span className="flex min-w-0 items-center gap-1.5 text-strong font-bold">
                      {c.nome===SEM_CAIXA&&<TriangleAlert className="size-3.5 shrink-0 text-gf-amber-600" aria-label="sem caixa"/>}
                      <span className="truncate">{c.nome}</span>
                    </span>
                    <span className="text-right text-strong font-bold tabular-nums">{fmtBRL0(c.total)}</span>
                    <span className="col-span-2 text-small text-gf-text-dim tabular-nums">
                      {[partes.join(" + "),de.join(", "),c.meta!=null&&`${pctBR(c.pct)} da META`].filter(Boolean).join(" · ")}
                    </span>
                    {c.nome===SEM_CAIXA&&c.aplicacoes>0&&(
                      <button onClick={()=>onIr("caixas")} className="gf-btn col-span-2 justify-self-start text-small text-gf-amber-600">
                        Dizer de qual caixa é cada aplicação ›
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex-1"/>
            <PatrimonioManual itens={manual} onItens={onManual} caixas={pt.caixas.map(c=>c.nome).filter(n=>n!==SEM_CAIXA)} isMobile={isMobile}/>
          </div>

          <div className={cn(CARTAO_E2,"flex flex-col")}>
            <Rotulo>Cripto por ativo</Rotulo>
            {ativos.length===0&&<p className="mt-2 mb-0 text-small text-gf-text-muted">Nenhuma posição avaliada. Cadastre os endereços em Cadastros › Carteiras.</p>}
            {ativos.length>0&&(
              <div className="mt-1 hidden grid-cols-[minmax(0,1fr)_88px_52px_56px_56px] gap-x-2 border-b border-gf-border py-1.5 text-micro font-bold tracking-[0.05em] text-gf-text-muted uppercase md:grid">
                <span>Ativo</span><span className="text-right">Valor</span><span className="text-right">Peso</span>
                <span className="text-right">7d</span><span className="text-right">30d</span>
              </div>
            )}
            {ativos.map(a=>{
              const p7=variacaoCripto(a.posicoes,precos,7),p30=variacaoCripto(a.posicoes,precos,30);
              const sub=[fmtQtd(a.qtd),a.chains.map(c=>ROTULO_CHAIN[c]||c).join(", "),a.caixas.join(", ")].filter(Boolean).join(" · ");
              return isMobile?(
                <div key={a.simbolo} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-gf-border-soft py-2.5 last:border-b-0">
                  <span className="text-strong font-bold">{a.simbolo}</span>
                  <span className="text-right text-strong font-bold tabular-nums">{fmtBRL0(a.valor)}</span>
                  <span className="col-span-2 truncate text-meta text-gf-text-dim tabular-nums">
                    {pctBR(a.peso)} · 7d <DeltaPct v={p7?.pct}/> · 30d <DeltaPct v={p30?.pct}/> · {sub}
                  </span>
                </div>
              ):(
                <div key={a.simbolo} className="grid grid-cols-[minmax(0,1fr)_88px_52px_56px_56px] items-center gap-x-2 border-b border-gf-border-soft py-2 text-small tabular-nums last:border-b-0">
                  <span className="min-w-0">
                    <b className="text-body">{a.simbolo}</b>
                    <span className="block truncate text-meta text-gf-text-muted">{sub}</span>
                  </span>
                  <span className="text-right font-semibold">{fmtBRL0(a.valor)}</span>
                  <span className="text-right text-gf-text-dim">{pctBR(a.peso)}</span>
                  <DeltaPct v={p7?.pct} className="text-right"/>
                  <DeltaPct v={p30?.pct} className="text-right"/>
                </div>
              );
            })}
            <div className="flex-1"/>
            <p className="mt-3 mb-0 text-meta text-gf-text-muted">
              Variação só de preço, em R$ (o câmbio entra). O custo médio e o resultado estão logo abaixo.
            </p>
          </div>
        </div>
        <CardCusto res={res} resCx={resCx} custo={custo} isMobile={isMobile}/>
        {custo.n>0&&<CardVendas custo={custo} isMobile={isMobile}/>}
      </Capitulo>
    </div>
  );
}

/**
 * O que é pontual e não tem leitura automática (PATRIMONIO_MANUAL): posição de
 * LP, ativo sem preço, bolsa até haver Open Finance. A data de atualização é a
 * do último valor digitado: um número à mão envelhece, e a tela mostra quanto.
 */
function PatrimonioManual({itens,onItens,caixas,isMobile}){
  const hoje=new Date().toISOString().slice(0,10);
  const editar=(id,patch)=>onItens(itens.map(m=>m.id===id?{...m,...patch,
    ...("valor" in patch?{atualizado:hoje}:{})}:m));
  const campo=isMobile?inpM:inp, selCampo=isMobile?selM:sel;
  const rotClasse={RF:"Renda fixa",CRIPTO:"Cripto",BOLSA:"Bolsa",OUTRO:"Outros"};
  return(
    <div className="mt-3 border-t border-gf-border-soft pt-2.5">
      <div className="flex items-center gap-2">
        <Rotulo className="flex-1">Lançado à mão</Rotulo>
        <button onClick={()=>onItens([...itens,{id:uid(),descricao:"",classe:"OUTRO",caixa:"",valor:0,atualizado:hoje,obs:""}])}
          className="gf-btn inline-flex items-center gap-0.5 text-small text-gf-teal-600"><Plus className="size-3.5"/>Lançar</button>
      </div>
      {itens.length===0&&(
        <p className="mt-1 mb-0 text-meta text-gf-text-muted">Para o que não tem leitura automática: posição de LP, ativo sem preço, bolsa.</p>
      )}
      <datalist id="gf-caixas-pat">{caixas.map(n=><option key={n} value={n}/>)}</datalist>
      <div className={cn("mt-1.5 flex flex-col",isMobile?"gap-2":"gap-1.5")}>
        {itens.map(m=>{
          const campos=[
            <input key="d" value={m.descricao} onChange={e=>editar(m.id,{descricao:e.target.value})} aria-label="Descrição"
              placeholder="Descrição (ex.: LP UNI-V2)" style={campo}/>,
            <select key="c" value={m.classe} onChange={e=>editar(m.id,{classe:e.target.value})} aria-label="Classe" style={selCampo}>
              {CLASSES_MANUAL.map(k=><option key={k} value={k}>{rotClasse[k]}</option>)}
            </select>,
            <input key="x" value={m.caixa} list="gf-caixas-pat" onChange={e=>editar(m.id,{caixa:e.target.value})} aria-label="Caixa"
              placeholder="Caixa" style={campo}/>,
            <input key="v" defaultValue={m.valor?String(m.valor).replace(".",","):""} inputMode="decimal" aria-label="Valor em R$"
              placeholder="R$" onBlur={e=>{const v=parseBRL(e.target.value);if(v!==m.valor) editar(m.id,{valor:v});}}
              style={{...campo,textAlign:"right"}}/>,
          ];
          const remover=()=>onItens(itens.filter(x=>x.id!==m.id));
          const quando=m.atualizado?`valor de ${dataCurta(m.atualizado)}/${m.atualizado.slice(2,4)}`:"";
          return isMobile?(
            <CardForm key={m.id} onRemover={remover} rodape={quando}>
              <CampoCard label="Descrição" largo>{campos[0]}</CampoCard>
              <CampoCard label="Classe">{campos[1]}</CampoCard>
              <CampoCard label="Caixa">{campos[2]}</CampoCard>
              <CampoCard label="Valor" largo>{campos[3]}</CampoCard>
            </CardForm>
          ):(
            <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,104px)_minmax(0,104px)_minmax(0,96px)_auto] items-center gap-1.5">
              {campos}
              <button onClick={remover} aria-label="Remover" title={quando}
                className="gf-btn rounded p-1 text-gf-text-muted hover:text-gf-red-600"><X className="size-3.5"/></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// A certeza em três preenchimentos de um matiz só: quanto mais cheio, mais
// certo. Cor nenhuma aqui quer dizer pessoa nem grupo do plano, e o hachurado
// separa a estimativa mesmo sem distinguir cor.
const CERTEZA=[
  {id:"real",l:"Já caiu",      nota:"na fatura ou já pago",                fundo:"#7db8f5",tinta:"#0F1115"},
  {id:"certo",l:"Certo",       nota:"parcela contratada ou conta lançada", fundo:"#2b6cb3",tinta:"#FFFFFF"},
  {id:"est",  l:"Estimativa",  nota:"o que se repete, a média e o plano",
    fundo:"repeating-linear-gradient(135deg,#2b6cb355 0 3px,transparent 3px 7px)",borda:"#4a7fb8",tinta:C.textDim},
];
const certezaDe=id=>CERTEZA.find(c=>c.id===id);
const estiloCerteza=id=>{const c=certezaDe(id);
  return{background:c.fundo,color:c.tinta,boxShadow:c.borda?`inset 0 0 0 1px ${c.borda}`:undefined};};
const inteiro=v=>{const n=Math.round(v);return(n<0?"−":"")+Math.abs(n).toLocaleString("pt-BR");};
const mesMin=m=>mesLabelCurto(m).toLowerCase();

/** O Pluggy cola a cidade e o país no nome da loja; aqui a lista é para ler. */
function nomeLoja(t){
  const s=String(t||"").replace(/\s+/g," ").trim();
  const c=s.replace(/\s*(sao paulo|guarulhos|osasco|curitiba|san francisco)\s*(bra|usa)$/i,"").trim();
  return c||s;
}

function AmostraCerteza({id,className}){
  return <span className={cn("inline-block h-3 w-4 shrink-0 rounded-[3px]",className)} style={estiloCerteza(id)}/>;
}
function LegendaCerteza({renda}){
  return(
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-gf-text-dim">
      {CERTEZA.map(c=>(
        <span key={c.id} className="inline-flex items-center gap-1.5">
          <AmostraCerteza id={c.id}/><b className="font-semibold text-gf-text">{c.l}</b>
          <span className="hidden lg:inline">{c.nota}</span>
        </span>
      ))}
      {renda&&<span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 bg-gf-text"/>Renda</span>}
    </div>
  );
}

/** Seção numerada: número, título e uma linha técnica, como em Investimentos. */
function TopoTempo({n,titulo,nota,children}){
  return(
    <div className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
      <span className="text-strong font-bold text-gf-text-muted tabular-nums">{n}</span>
      <h2 className="m-0 text-lead font-bold">{titulo}</h2>
      <span className="min-w-0 flex-1 text-small text-gf-text-dim">{nota}</span>
      {children}
    </div>
  );
}

/** Em que pé está a fatura do mês, com as datas. */
function situacaoDoMes(m,fech,venc){
  const mm=String(mesPartes(m.mesRef).mesIdx+1).padStart(2,"0");
  const d=x=>x?`${String(x).padStart(2,"0")}/${mm}`:"";
  const v=d(venc),f=d(fech);
  if(m.fase==="antes") return{curto:"passou",longo:v?`Fatura venceu em ${v}`:"Mês encerrado"};
  if(m.resta<=0) return{curto:"a pagar",longo:`Fatura fechada${v?`, vence em ${v}`:""}`};
  if(m.resta<1) return{curto:"aberta",longo:`Fatura aberta${f?`, fecha em ${f}`:""}${v?`, vence em ${v}`:""}`};
  return{curto:"futuro",longo:`Fatura ainda não abriu${v?`, vence em ${v}`:""}`};
}

// Uma coluna por mês, a MESMA na barra, na tabela, nas parcelas e nas
// assinaturas: descer o olho por uma coluna é ler o mesmo mês.
const colunasTempo=n=>({display:"grid",gridTemplateColumns:`230px repeat(${n},minmax(0,1fr))`});

/** Um mês nas grades de parcelas e do que se repete. */
function CelTempo({c,children,titulo}){
  return(
    <div className="px-0.5 py-1.5">
      {c&&<div title={titulo} style={estiloCerteza(c.estado)}
        className="grid h-6 place-items-center overflow-hidden rounded-[5px] text-micro font-semibold tabular-nums">{children}</div>}
    </div>
  );
}

/** Rótulos dos meses no topo de uma grade, com o de agora marcado. */
function CabecaMeses({meses,rotulo}){
  return(
    <div style={colunasTempo(meses.length)} className="border-b border-gf-border">
      <div className="py-1.5 text-micro font-bold tracking-[0.07em] text-gf-text-muted uppercase">{rotulo}</div>
      {meses.map(m=>(
        <div key={m.mesRef} className={cn("rounded-t-md py-1.5 text-center text-meta",
          m.fase==="agora"?"bg-gf-surface-alt font-bold text-gf-teal-600":"text-gf-text-dim")}>{mesMin(m.mesRef)}</div>
      ))}
    </div>
  );
}

/** A linha do tempo no desktop: a barra e a tabela de cada mês, na mesma coluna. */
function GradeTempo({meses,foco,onFoco}){
  const max=Math.max(1,...meses.map(m=>Math.max(m.total,m.renda)));
  const cols=colunasTempo(meses.length);
  const nFase=f=>meses.filter(m=>m.fase===f).length;
  const col=m=>cn("gf-btn min-w-0 px-0.5 text-center tabular-nums",
    m.fase==="agora"&&"bg-gf-surface-alt",m.mesRef===foco&&"bg-gf-teal-50");
  const linha=(rotulo,valor,opc={})=>(
    <div key={rotulo} style={cols} className={cn("text-small",opc.topo&&"border-t border-gf-border",opc.forte&&"font-bold")}>
      <div className={cn("flex items-center py-1.5",opc.forte?"text-gf-text":"text-gf-text-dim")}>{rotulo}</div>
      {meses.map(m=>{
        const{v,est,cor}=valor(m);
        return(
          <button key={m.mesRef} tabIndex={-1} onClick={()=>onFoco(m.mesRef)}
            className={cn(col(m),"py-1.5",cor||(est?"text-gf-text-dim":"text-gf-text"))}>
            {Math.abs(v)<0.5?<span className="text-gf-text-muted">–</span>:<>{est?"~":""}{inteiro(v)}</>}
          </button>
        );
      })}
    </div>
  );
  return(
    <div className="overflow-x-auto">
      <div className="min-w-[900px]">
        <div style={cols} className="mb-1 text-micro font-bold tracking-[0.07em] uppercase">
          <div/>
          {[["antes","Já passou"],["agora","Agora"],["depois","Vem pela frente"]].map(([f,l])=>nFase(f)>0&&(
            <div key={f} style={{gridColumn:`span ${nFase(f)}`}}
              className={cn("mx-0.5 truncate border-b-2 pb-1 text-center",
                f==="agora"?"border-gf-teal-600 text-gf-teal-600":"border-gf-border text-gf-text-muted")}>{l}</div>
          ))}
        </div>
        <div style={cols}>
          <div className="flex flex-col justify-end pb-1 text-meta text-gf-text-muted">Saídas do mês, na sua parte</div>
          {meses.map(m=>(
            <button key={m.mesRef} onClick={()=>onFoco(m.mesRef)} aria-pressed={m.mesRef===foco}
              aria-label={`${mesLabel(m.mesRef)}: ${fmtBRL0(m.total)}`}
              title={`${mesLabel(m.mesRef)}: ${fmtBRL(m.total)}\n`+CERTEZA.filter(c=>m[c.id]>0.5).map(c=>`${c.l}: ${fmtBRL(m[c.id])}`).join("\n")+
                `\nRenda${m.rendaEst?" (repete a última)":""}: ${fmtBRL(m.renda)}`}
              className={cn(col(m),"relative h-[190px] rounded-t-md")}>
              <span className="absolute inset-x-[18%] bottom-0 flex flex-col-reverse gap-0.5" style={{height:"100%"}}>
                {CERTEZA.map(c=>m[c.id]>0.5&&(
                  <span key={c.id} className="block w-full shrink-0 rounded-[3px]"
                    style={{height:`calc(${Math.max(0,m[c.id])/max*92}% - 2px)`,...estiloCerteza(c.id)}}/>
                ))}
              </span>
              {m.renda>0&&<span className="absolute inset-x-[8%] border-t-2 border-gf-text"
                style={{bottom:m.renda/max*92+"%",borderStyle:m.rendaEst?"dashed":"solid"}}/>}
            </button>
          ))}
        </div>
        <div style={cols} className="border-t border-gf-border">
          <div/>
          {meses.map(m=>(
            <button key={m.mesRef} tabIndex={-1} onClick={()=>onFoco(m.mesRef)} className={cn(col(m),"py-1.5")}>
              <span className={cn("block text-small font-bold",m.fase==="agora"?"text-gf-teal-600":"text-gf-text")}>{mesMin(m.mesRef)}</span>
              <span className="block text-micro text-gf-text-muted">{situacaoDoMes(m).curto}</span>
            </button>
          ))}
        </div>
        {TIPOS_TEMPO.map((t,i)=>linha(t.l,m=>({v:m.tipos[t.id].total,est:m.tipos[t.id].est>m.tipos[t.id].total/2}),{topo:i===0}))}
        {linha("Total de saídas",m=>({v:m.total,est:m.est>0.5}),{topo:true,forte:true})}
        {linha("Renda",m=>({v:m.renda,est:m.rendaEst}))}
        {linha("Sobra",m=>({v:m.sobra,est:m.est>0.5||m.rendaEst,cor:m.sobra<0?"text-gf-red-600":"text-gf-green-600"}),{forte:true})}
      </div>
    </div>
  );
}

/** No celular a linha do tempo desce: um mês por linha, a barra deitada. */
function ListaTempo({meses,foco,onFoco}){
  const max=Math.max(1,...meses.map(m=>m.total));
  return(
    <div>
      {meses.map((m,i)=>(
        <div key={m.mesRef}>
          {(i===0||meses[i-1].fase!==m.fase)&&(
            <Rotulo className={cn("mt-3 mb-1",m.fase==="agora"&&"text-gf-teal-600")}>
              {m.fase==="antes"?"Já passou":m.fase==="agora"?"Agora":"Vem pela frente"}</Rotulo>
          )}
          <button onClick={()=>onFoco(m.mesRef)} aria-pressed={m.mesRef===foco}
            className={cn("gf-btn grid min-h-[44px] w-full grid-cols-[52px_minmax(0,1fr)_84px] items-center gap-2 rounded-lg px-1.5 text-left",
              m.mesRef===foco&&"bg-gf-teal-50")}>
            <span className="text-small font-semibold">{mesMin(m.mesRef)}</span>
            <span className="flex h-4 gap-0.5">
              {CERTEZA.map(c=>m[c.id]>0.5&&<span key={c.id} className="block h-full rounded-[3px]"
                style={{width:m[c.id]/max*100+"%",...estiloCerteza(c.id)}}/>)}
            </span>
            <span className="text-right tabular-nums">
              <span className="block text-body font-bold">{m.est>0.5?"~":""}{inteiro(m.total)}</span>
              <span className={cn("block text-micro",m.sobra<0?"text-gf-red-600":"text-gf-text-dim")}>
                {m.sobra<0?"falta":"sobra"} {inteiro(Math.abs(m.sobra))}</span>
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}

/** Um bloco do mês aberto: os itens de uma certeza (ou de um tipo, no passado). */
function BlocoDoMes({titulo,nota,amostra,itens,vazio}){
  const [tudo,setTudo]=useState(false);
  const LIM=5;
  const total=itens.reduce((a,x)=>a+x.valor,0);
  return(
    <div className="flex min-w-0 flex-col rounded-xl border border-gf-border-soft bg-gf-bg p-3">
      <div className="flex items-center gap-2">
        {amostra&&<AmostraCerteza id={amostra}/>}
        <span className="flex-1 text-strong font-bold">{titulo}</span>
        <span className="text-strong font-bold tabular-nums">{fmtBRL0(total)}</span>
      </div>
      <div className="text-meta text-gf-text-dim">{nota}</div>
      {itens.length===0&&<p className="mt-3 mb-0 text-small text-gf-text-muted">{vazio}</p>}
      {TIPOS_TEMPO.map(t=>{
        const l=itens.filter(x=>x.tipo===t.id&&Math.abs(x.valor)>=1);
        if(!l.length) return null;
        const cabeca=titulo!==t.l;   // bloco de um tipo só já diz o nome no título
        // Só corta se esconder pelo menos dois: "mais 1" ocuparia a linha dele.
        const corta=!tudo&&l.length>LIM+1;
        const vis=corta?l.slice(0,LIM):l;
        const resto=l.slice(vis.length);
        return(
          <div key={t.id} className="mt-2.5">
            <div className={cn("flex border-b border-gf-border-soft pb-0.5 text-micro font-bold tracking-[0.07em] text-gf-text-muted uppercase",!cabeca&&"hidden")}>
              <span className="flex-1">{t.l}</span>
              <span className="tabular-nums">{inteiro(l.reduce((a,x)=>a+x.valor,0))}</span>
            </div>
            {vis.map((x,i)=>(
              <div key={i} className="flex items-baseline gap-2 py-1 text-small" title={x.texto}>
                <span className="min-w-0 flex-1 truncate">{nomeLoja(x.texto)}</span>
                {x.tipo==="PARC"&&/^\d+\/\d+$/.test(x.nota)&&<span className="shrink-0 text-meta text-gf-text-muted tabular-nums">{x.nota}</span>}
                <span className="shrink-0 tabular-nums">{fmtBRL(x.valor)}</span>
              </div>
            ))}
            {resto.length>0&&(
              <button onClick={()=>setTudo(true)} className="gf-btn w-full py-1 text-left text-small text-gf-teal-600">
                + {resto.length} lançamentos · {fmtBRL0(resto.reduce((a,x)=>a+x.valor,0))}
              </button>
            )}
          </div>
        );
      })}
      {tudo&&<button onClick={()=>setTudo(false)} className="gf-btn mt-1 py-1 text-left text-small text-gf-teal-600">Mostrar menos</button>}
    </div>
  );
}

/**
 * Futuro: o antes, o agora e o depois numa linha do tempo só, ancorada em HOJE
 * (não no mês do seletor, que some nesta tela). A pergunta que organiza tudo é
 * "isto já aconteceu, vai acontecer com certeza, ou é estimativa?".
 *
 *   1 Linha do tempo   quanto sai em cada mês e com que certeza
 *   2 O mês            o que compõe o mês clicado, separado pela certeza
 *   3 Parcelas         quando cada compra termina
 *   4 O que se repete  assinaturas e contas fixas, com o que já foi cobrado
 */
function TelaFuturo({linha:lt,fech,venc,isMobile,onEncerrar,onIr}){
  // Nulo = agora. Guardar o mês aqui congelaria o de antes de os cartões carregarem.
  const [escolhido,setFoco]=useState(null);
  const foco=escolhido||lt.agora;
  const{meses}=lt;
  const iAgora=meses.findIndex(m=>m.fase==="agora");
  const ag=meses[iAgora],prox=meses[iAgora+1];
  const iFoco=Math.max(0,meses.findIndex(m=>m.mesRef===foco));
  const m=meses[iFoco];
  const sit=situacaoDoMes(m,fech,venc);
  const frente=meses.slice(iAgora);
  const pior=frente.reduce((a,x)=>x.sobra<a.sobra?x:a,frente[0]);
  const faltaParc=lt.parcelas.filter(c=>!c.semDono).reduce((a,c)=>a+c.falta,0);
  const daqui3=frente[Math.min(3,frente.length-1)];
  const vaiPara=id=>document.getElementById(id)?.scrollIntoView({behavior:"smooth",block:"start"});
  const mediaTxt=lt.mesesMedia.length?`média de ${lt.mesesMedia.map(x=>mesMin(x).slice(0,3)).join(", ")}: ${fmtBRL0(lt.mediaDia)}/mês${lt.envelopes.length?`, sem ${lt.envelopes.join(" e ")}, que já é conta fixa`:""}`:"sem meses fechados para a média";
  const pctCerto=x=>x.total>0?Math.round((x.real+x.certo)/x.total*100):0;
  const partes=x=>CERTEZA.filter(c=>x[c.id]>0.5).map(c=>`${fmtBRL0(x[c.id])} ${c.id==="real"?"já caiu":c.id==="certo"?"certo":"estimado"}`).join(" · ");
  const abreMes=k=>{setFoco(k);vaiPara("fut-mes");};
  const kpis=[
    {k:"ag",r:`Agora · ${mesMin(ag.mesRef)}`,v:ag.total,s:partes(ag),ir:()=>abreMes(ag.mesRef)},
    prox&&{k:"px",r:`Próximo mês · ${mesMin(prox.mesRef)}`,v:prox.total,
      s:`${pctCerto(prox)}% já é certo · ${prox.sobra<0?"faltam":"sobram"} ${fmtBRL0(Math.abs(prox.sobra))}`,ir:()=>abreMes(prox.mesRef)},
    {k:"pi",r:`Mês mais apertado · ${mesMin(pior.mesRef)}`,v:pior.sobra,cor:pior.sobra<0?"text-gf-red-600":"",
      s:`${pior.sobra<0?"falta":"sobra"} prevista, com ${fmtBRL0(pior.total)} de saídas`,ir:()=>abreMes(pior.mesRef)},
    {k:"pa",r:"Parcelas a pagar",v:faltaParc,
      s:`${fmtBRL0(ag.tipos.PARC.total)} em ${mesMin(ag.mesRef)} → ${fmtBRL0(daqui3.tipos.PARC.total)} em ${mesMin(daqui3.mesRef)}`,ir:()=>vaiPara("fut-parc")},
  ].filter(Boolean);
  const blocos=m.fase==="antes"
    ?[["Contas e investimento",["CONTA","INV"]],["Assinaturas e parcelas",["ASSIN","PARC"]],["Dia a dia",["DIA"]]].map(([t,ts])=>(
      {k:t,titulo:t,nota:t==="Dia a dia"?"mercado, combustível e compras avulsas":"valores que saíram",
        itens:m.itens.filter(x=>ts.includes(x.tipo)),vazio:"Nada neste mês."}))
    :[
      {k:"real",titulo:"Já caiu",amostra:"real",nota:"na fatura ou já marcado como pago",vazio:"Nada caiu neste mês ainda."},
      {k:"certo",titulo:"Certo, ainda vai cair",amostra:"certo",nota:"parcela contratada ou conta já lançada",vazio:"Nenhuma parcela nem conta lançada."},
      {k:"est",titulo:"Estimativa",amostra:"est",nota:m.resta>0?mediaTxt:"a fatura fechou: nada mais a estimar no cartão",vazio:"Nada estimado."},
    ].map(b=>({...b,itens:m.itens.filter(x=>x.estado===b.k)}));
  const progresso=r=>r.fim?`encerrado a partir de ${mesMin(r.fim)}`:r.categoria||"sem categoria";
  const btEncerrar=r=>(
    <button onClick={()=>onEncerrar(r,r.fim?"":mesProximo(lt.agora))}
      title={r.fim?"Voltar a projetar nos próximos meses":"Cancelei: parar de projetar a partir do mês que vem"}
      className="gf-btn shrink-0 rounded-md border border-gf-border px-1.5 py-0.5 text-meta text-gf-text-dim hover:border-gf-teal-100 hover:text-gf-text">
      {r.fim?"Desfazer":"Encerrar"}
    </button>
  );
  const terminaEm=c=>c.restantes<=1?`última em ${mesMin(c.mesFinal)}`:`até ${mesMin(c.mesFinal)}`;
  const grupos=[["ASSIN","Assinaturas no cartão",lt.repete.filter(r=>r.origem==="CARTAO")],
    ["CONTA","Contas fixas",lt.repete.filter(r=>r.origem==="CONTA")]].filter(g=>g[2].length);

  return(
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-2.5 md:gap-3.5 xl:grid-cols-4">
        {kpis.map(x=>(
          <button key={x.k} onClick={x.ir} className={cn(CARTAO_E2,"gf-btn flex flex-col items-start text-left hover:border-gf-teal-100")}>
            <Rotulo>{x.r}</Rotulo>
            <span className={cn("mt-1.5 block text-title leading-tight font-bold tabular-nums",x.cor)}>{fmtBRL0(x.v)}</span>
            <span className="mt-1 block text-meta text-gf-text-dim tabular-nums">{x.s}</span>
          </button>
        ))}
      </div>

      <div className={CARTAO_E2}>
        <TopoTempo n="1" titulo="Linha do tempo" nota="Clique num mês para abrir a composição dele na seção 2."/>
        <div className="mb-3"><LegendaCerteza renda={!isMobile}/></div>
        {isMobile?<ListaTempo meses={meses} foco={m.mesRef} onFoco={abreMes}/>
          :<GradeTempo meses={meses} foco={m.mesRef} onFoco={setFoco}/>}
        <p className="mt-2.5 mb-0 text-meta text-gf-text-muted">
          ~ é estimado, no todo ou na maior parte. Dia a dia: {mediaTxt}. Investimento: o aporte do plano quando ainda não foi lançado.
          Conta fixa e renda sem lançamento repetem o último mês lançado.
        </p>
      </div>

      <div id="fut-mes" className={cn(CARTAO_E2,"scroll-mt-20")}>
        <TopoTempo n="2" titulo={mesLabel(m.mesRef)} nota={sit.longo}>
          <span className="flex items-center gap-1">
            {[[-1,"Mês anterior",ChevronLeft],[1,"Próximo mês",ChevronRight]].map(([d,l,Icone])=>(
              <button key={d} title={l} aria-label={l} disabled={!meses[iFoco+d]} onClick={()=>setFoco(meses[iFoco+d].mesRef)}
                className="gf-btn grid size-8 place-items-center rounded-lg border border-gf-border text-gf-text-dim disabled:opacity-30">
                <Icone className="size-4"/></button>
            ))}
          </span>
        </TopoTempo>
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-body tabular-nums">
          <span className="text-gf-text-dim">Saídas <b className="text-gf-text">{fmtBRL0(m.total)}</b></span>
          <span className="text-gf-text-dim">Renda{m.rendaEst?" (repete a última)":""} <b className="text-gf-text">{fmtBRL0(m.renda)}</b></span>
          <span className="text-gf-text-dim">{m.sobra<0?"Falta":"Sobra"}{m.fase==="antes"?"":" prevista"} <b className={m.sobra<0?"text-gf-red-600":"text-gf-green-600"}>{fmtBRL0(Math.abs(m.sobra))}</b></span>
          {m.fase==="agora"&&m.est>0.5&&<span className="text-gf-text-muted">sem as estimativas, {fmtBRL0(m.sobra+m.est)}: o número da tela Mês</span>}
        </div>
        {m.semDono.n>0&&(
          <div className="mb-3 flex items-center gap-2 text-small text-gf-amber-600">
            <TriangleAlert className="size-3.5 shrink-0"/>
            <span>{m.semDono.n} {m.semDono.n===1?"compra sem dono":"compras sem dono"} ({fmtBRL0(m.semDono.valor)}), fora da conta.</span>
            <button onClick={()=>onIr("lanc")} className="gf-btn rounded text-gf-teal-600">Revisar ›</button>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {blocos.map(b=><BlocoDoMes key={m.mesRef+b.k} titulo={b.titulo} nota={b.nota} amostra={b.amostra} itens={b.itens} vazio={b.vazio}/>)}
        </div>
      </div>

      <div id="fut-parc" className={cn(CARTAO_E2,"scroll-mt-20")}>
        <TopoTempo n="3" titulo="Parcelas em curso"
          nota={lt.parcelas.length?`${lt.parcelas.length} compras, faltam ${fmtBRL0(faltaParc)}. O número é o da parcela; a ordem é a de término.`:"Nenhuma compra parcelada em curso."}/>
        {lt.parcelas.length>0&&(isMobile?lt.parcelas.map(c=>(
          <div key={c.chave} className="border-b border-gf-border-soft py-2.5 last:border-b-0">
            <div className="flex items-baseline gap-2 text-body">
              <span className="min-w-0 flex-1 truncate">{nomeLoja(c.nome)}</span>
              <b className="tabular-nums">{fmtBRL(c.valor)}</b><span className="text-meta text-gf-text-dim">/mês</span>
            </div>
            <div className="mt-1.5"><Trilho pct={(c.total-c.restantes)/c.total*100} cor="#7db8f5"/></div>
            <div className="mt-1 text-meta text-gf-text-dim tabular-nums">
              {c.semDono&&<b className="text-gf-amber-600">sem dono · </b>}
              {c.total-c.restantes} de {c.total} pagas · {terminaEm(c)} · faltam {fmtBRL0(c.falta)}</div>
          </div>
        )):(
          <div className="overflow-x-auto"><div className="min-w-[900px]">
            <CabecaMeses meses={meses} rotulo="Compra"/>
            {lt.parcelas.map(c=>(
              <div key={c.chave} style={colunasTempo(meses.length)} className="border-b border-gf-border-soft last:border-b-0">
                <div className="min-w-0 py-1.5 pr-3">
                  <div className="truncate text-small" title={c.nome}>{nomeLoja(c.nome)}</div>
                  <div className="truncate text-meta text-gf-text-dim tabular-nums">
                    {c.semDono&&<b className="text-gf-amber-600">sem dono · </b>}
                    {fmtBRL0(c.valor)}/mês · {terminaEm(c)} · faltam {inteiro(c.falta)}</div>
                </div>
                {meses.map(x=>{const p=c.cel[x.mesRef];return(
                  <div key={x.mesRef} className={cn("flex items-center",x.fase==="agora"&&"bg-gf-surface-alt")}>
                    <div className="w-full"><CelTempo c={p} titulo={p?`${mesLabel(x.mesRef)}: parcela ${p.num} de ${c.total}, ${fmtBRL(p.valor)}`:""}>{p&&`${p.num}/${c.total}`}</CelTempo></div>
                  </div>);})}
              </div>
            ))}
          </div></div>
        ))}
      </div>

      <div className={CARTAO_E2}>
        <TopoTempo n="4" titulo="O que se repete"
          nota={`${fmtBRL0(lt.repete.filter(r=>!r.fim).reduce((a,r)=>a+r.valor,0))}/mês. Encerrar não apaga nada: o item deixa de ser previsto a partir do mês que vem.`}/>
        {grupos.length===0&&<p className="m-0 text-small text-gf-text-dim">
          Nada se repetindo. Entra aqui a compra do cartão classificada como RECORRENTE e a conta lançada como DESPESA FIXA.</p>}
        {grupos.map(([id,titulo,linhas],gi)=>(
          <div key={id} className={gi?"mt-4":""}>
            {isMobile?(
              <>
                <Rotulo className="mb-1">{titulo}</Rotulo>
                {linhas.map(r=>(
                  <div key={r.chave} className={cn("flex items-center gap-2.5 border-b border-gf-border-soft py-2",r.fim&&"opacity-60")}>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-body">{nomeLoja(r.texto)}</div>
                      <div className="truncate text-meta text-gf-text-dim">{progresso(r)}</div>
                    </div>
                    <b className="shrink-0 text-body tabular-nums">{fmtBRL(r.valor)}</b>{btEncerrar(r)}
                  </div>
                ))}
              </>
            ):(
              <div className="overflow-x-auto"><div className="min-w-[900px]">
                <CabecaMeses meses={meses} rotulo={titulo}/>
                {linhas.map(r=>(
                  <div key={r.chave} style={colunasTempo(meses.length)} className="border-b border-gf-border-soft last:border-b-0">
                    <div className="flex min-w-0 items-center gap-2 py-1.5 pr-3">
                      <div className="min-w-0 flex-1">
                        <div className={cn("truncate text-small",r.fim&&"text-gf-text-dim line-through")} title={r.texto}>{nomeLoja(r.texto)}</div>
                        <div className="truncate text-meta text-gf-text-dim">{progresso(r)}</div>
                      </div>
                      {btEncerrar(r)}
                    </div>
                    {meses.map(x=>{const p=r.cel[x.mesRef];return(
                      <div key={x.mesRef} className={cn("flex items-center",x.fase==="agora"&&"bg-gf-surface-alt")}>
                        <div className="w-full"><CelTempo c={p} titulo={p?`${mesLabel(x.mesRef)}: ${fmtBRL(p.valor)}, ${certezaDe(p.estado).l.toLowerCase()}`:""}>{p&&inteiro(p.valor)}</CelTempo></div>
                      </div>);})}
                  </div>
                ))}
              </div></div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Chip de filtro, ligado ou desligado. */
function Chip({on,onClick,children,cor}){
  return(
    <button onClick={onClick} aria-pressed={on}
      className={cn("gf-btn min-h-8 shrink-0 rounded-full border px-3 text-meta transition-colors",
        on?(cor==="blue"?"border-gf-blue-100 bg-gf-blue-50 font-semibold text-gf-blue-600"
              :"border-gf-teal-100 bg-gf-teal-50 font-semibold text-gf-teal-600")
          :"border-gf-border font-medium text-gf-text-dim")}>{children}</button>
  );
}

/** Rótulo de onde veio a linha, com o que importa sobre ela (cartão, fixa…). */
function EtiquetaOrigem({l}){
  const txt=l.origem==="cartao"?(l.cartao||"Cartão")+(l.legado?" · antigo":"")
    :l.origem==="conta"?(l.tipo==="DESPESA FIXA"?"Conta fixa":l.tipo==="INVESTIMENTO"?"Conta · investimento":"Conta")
    :l.origemRotulo;
  return(
    <span className={cn("inline-block max-w-full truncate rounded-md px-1.5 py-px align-middle text-micro font-bold",
      l.origem==="cartao"?"bg-gf-blue-50 text-gf-blue-600":"bg-gf-surface-alt text-gf-text-dim")}>{txt}</span>
  );
}

/** Marcas pequenas ao lado da descrição: parcela, estorno, em aberto… */
function MarcasLancamento({l}){
  const tag="rounded-md px-1.5 py-px text-micro font-bold";
  return(
    <>
      {l.parcela&&<span className={cn(tag,"bg-gf-surface-alt text-gf-text-dim")}>{l.parcela}</span>}
      {l.status==="aberta"&&<span className={cn(tag,"bg-gf-amber-50 text-gf-amber-600")}>em aberto</span>}
      {l.natureza==="ESTORNO"&&<span className={cn(tag,"bg-gf-green-50 text-gf-green-600")}>estorno</span>}
      {l.natureza==="PAGAMENTO"&&<span className={cn(tag,"bg-gf-blue-50 text-gf-blue-600")}>pagamento</span>}
      {l.ignorada&&<span className={cn(tag,"bg-gf-surface-alt text-gf-text-muted")}>ignorada</span>}
    </>
  );
}

/**
 * Lançamentos: "para onde foi o dinheiro?". Uma lista só, filtrável, com a
 * parte do Caulin ao lado do valor cheio. O que o app não sabe classificar
 * fica NO TOPO ("Para revisar"), e não em âmbar no meio da fatura.
 *
 * Clicar numa linha abre o editor dela; a lista em si é para ler.
 */
function TelaLancamentos(pp){
  const{linhas,filtro:f,setFiltro,sort,toggleSort,definirSort,isMobile,rascunho,setRascunho,
    pessoas,onAprender,onIgnorar,onAbrir,onLancar,faturas}=pp;
  const muda=(c,v)=>setFiltro(x=>({...x,[c]:v}));
  const entradas=f.saida==="entradas";
  // No celular os filtros ficam atrás de um botão: abertos, empurravam o
  // primeiro lançamento para baixo da metade da tela.
  const [verFiltros,setVerFiltros]=useState(false);
  const ativos=[f.origem!=="todas",f.dono!=="todos",!!f.cat,!!f.grupo,f.status!=="todos",f.ignoradas,f.pagamentos].filter(Boolean).length;
  const mostraFiltros=!isMobile||verFiltros;
  const revisar=entradas?[]:linhas.filter(ehRevisao);
  const vis=ordenarLinhas(filtrarLancamentos(linhas,f).filter(l=>!ehRevisao(l)),sort,ACESSORES_LANC);
  const somados=vis.filter(contaNoTotal);
  const total=somados.reduce((a,l)=>a+l.valor,0);
  const parte=somados.reduce((a,l)=>a+l.parte,0);
  const foraDoTotal=vis.length-somados.length;
  const dono=l=>l.dono?rotuloDono(l.dono):<span className="text-gf-amber-600">sem dono</span>;

  return(
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex gap-1.5">
          <Chip on={!entradas} onClick={()=>muda("saida","saidas")}>Saídas</Chip>
          <Chip on={entradas} onClick={()=>muda("saida","entradas")}>Entradas</Chip>
        </div>
        <span className="flex-1"/>
        {/* O total de cada fatura e se ele bate com o banco: o que antes era a
            barra do Open Finance no topo da Fatura. O diagnóstico completo
            mora em Cadastros › Conexão. */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-small text-gf-text-dim">
          {faturas.map(ft=>(
            <span key={ft.nome} className="inline-flex items-center gap-1.5">
              {ft.nome}: <b className="text-gf-text tabular-nums">{fmtBRL(ft.total)}</b>
              <span className={cn("inline-flex items-center gap-1",ft.ok?"text-gf-green-600":ft.aviso?"text-gf-amber-600":"text-gf-text-muted")}>
                {ft.ok?<Check className="size-3.5"/>:ft.aviso?<TriangleAlert className="size-3.5"/>:null}{ft.status}
              </span>
            </span>
          ))}
        </div>
      </div>

      {revisar.length>0&&(
        <div className={cn(CARTAO_E2,"mb-3.5 border-gf-amber-100")}>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <TriangleAlert className="size-4 text-gf-amber-600"/>
            <b className="text-body">Para revisar · {revisar.length}</b>
            <span className="text-small text-gf-text-dim">Ficam fora da conta até você dizer de quem são</span>
          </div>
          {revisar.map(l=>{
            const r=rascunho[l.k]||{};
            const set=(c,v)=>setRascunho(x=>({...x,[l.k]:{...(x[l.k]||{}),[c]:v}}));
            return(
              <div key={l.k} className="grid grid-cols-1 items-center gap-2 border-t border-gf-border-soft pt-2.5 pb-1 first-of-type:border-t-0 md:grid-cols-[minmax(0,1fr)_150px_170px_96px_auto]">
                <div className="min-w-0">
                  <div className="truncate text-body">{l.texto}</div>
                  <div className="text-meta text-gf-text-dim">
                    {dataCurta(l.data)||l.data} · {l.cartao} · fatura {l.status==="aberta"?"em aberto":"fechada"}
                    {l.parcela?" · "+l.parcela:""}
                  </div>
                </div>
                <DonoSelect value={r.dono||""} pessoas={pessoas} width="100%"
                  onChange={v=>set("dono",v)} style={{minHeight:isMobile?40:undefined,borderColor:C.amber100}}/>
                <CategoriaSelect value={r.categoria??l.categoria} vazio="Categoria…"
                  onChange={v=>set("categoria",v)} style={isMobile?selM:sel}/>
                <b className="text-body tabular-nums md:text-right">{fmtBRL(l.valor)}</b>
                <div className="flex gap-1.5 md:justify-end">
                  <button disabled={!r.dono} onClick={()=>onAprender(l,r.dono,r.categoria)}
                    title={r.dono?"Grava a decisão e ensina o dicionário":"Escolha de quem é primeiro"}
                    className={cn("gf-btn min-h-9 rounded-lg px-3 text-small font-bold",
                      r.dono?"bg-gf-teal-600 text-[#06241D]":"cursor-not-allowed bg-gf-surface-alt text-gf-text-muted")}>
                    Aprender
                  </button>
                  <button onClick={()=>onIgnorar(l)} title="Não é gasto: sai da lista e dos totais"
                    className="gf-btn min-h-9 rounded-lg px-2 text-small text-gf-text-dim">Ignorar</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className={CARTAO_E2}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {/* O grupo só chega pelo Plano (clicar em Necessidades, Desejos ou
              Investimento): não tem controle próprio, então aparece como etiqueta
              que se desfaz no ✕, sempre visível, mesmo com os filtros recolhidos. */}
          {f.grupo&&!entradas&&(
            <button onClick={()=>muda("grupo","")} title="Tirar o filtro de grupo"
              className="gf-btn inline-flex min-h-8 items-center gap-1.5 rounded-full border border-gf-teal-100 bg-gf-teal-50 px-3 text-small font-semibold text-gf-teal-600">
              <PontoCor cor={COR_GRUPO[f.grupo]}/>{GRUPOS[f.grupo]}<X className="size-3.5"/>
            </button>
          )}
          {mostraFiltros&&<>
          {!entradas&&<>
            {[["todas","Tudo"],["cartao","Cartão"],["conta","Contas"],["manual","Manual"],["invest","Investimentos"]].map(([v,t])=>(
              <Chip key={v} on={f.origem===v} onClick={()=>muda("origem",v)}>{t}</Chip>
            ))}
            <span className="w-1"/>
          </>}
          {[["todos","Todos"],...CASAL.map(n=>[n,n])].map(([v,t])=>(
            <Chip key={v} on={f.dono===v} onClick={()=>muda("dono",v)}>{t}</Chip>
          ))}
          {!entradas&&<>
            <CategoriaSelect value={f.cat} vazio="Todas as categorias" onChange={v=>muda("cat",v)}
              style={{...sel,width:"auto",minHeight:32,fontSize:"var(--fs-small)"}}/>
            <select value={f.status} onChange={e=>muda("status",e.target.value)}
              style={{...sel,width:"auto",minHeight:32,fontSize:"var(--fs-small)"}}>
              <option value="todos">Fatura: toda</option>
              <option value="fechada">Fatura fechada</option>
              <option value="aberta">Fatura em aberto</option>
            </select>
          </>}
          </>}
          <span className="inline-flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-gf-border bg-gf-surface-alt px-2 md:flex-none">
            <Search className="size-3.5 shrink-0 text-gf-text-muted"/>
            <input value={f.q} onChange={e=>muda("q",e.target.value)} placeholder="Buscar"
              aria-label="Buscar lançamento"
              className="w-full min-w-0 border-0 bg-transparent py-1 text-small text-gf-text outline-none md:w-28"/>
          </span>
          {isMobile&&(
            <button onClick={()=>setVerFiltros(v=>!v)} aria-expanded={verFiltros}
              className={cn("gf-btn inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-small",
                ativos?"border-gf-teal-100 bg-gf-teal-50 text-gf-teal-600":"border-gf-border text-gf-text-dim")}>
              <SlidersHorizontal className="size-3.5"/>Filtros{ativos?` · ${ativos}`:""}
            </button>
          )}
          {mostraFiltros&&!entradas&&<>
            <Chip cor="blue" on={f.ignoradas} onClick={()=>muda("ignoradas",!f.ignoradas)}>{f.ignoradas?"✓":"+"} ignoradas</Chip>
            <Chip cor="blue" on={f.pagamentos} onClick={()=>muda("pagamentos",!f.pagamentos)}>{f.pagamentos?"✓":"+"} pagamentos</Chip>
          </>}
          <span className="hidden flex-1 md:block"/>
          <button onClick={onLancar}
            className="gf-btn inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-gf-teal-600 px-3.5 text-small font-bold text-[#06241D]">
            <Plus className="size-4"/>Lançar
          </button>
        </div>

        {vis.length===0
          ?<p className="py-8 text-center text-body text-gf-text-muted">Nenhum lançamento com esses filtros.</p>
          :isMobile?(
            <>
              <BarraOrdenacao cols={COLS_LANC} sort={sort} definir={definirSort}/>
              {vis.map(l=>(
                <button key={l.k} onClick={()=>onAbrir(l.k)}
                  className={cn("gf-btn flex w-full items-center gap-2.5 border-b border-gf-border-soft py-2.5 text-left",
                    !contaNoTotal(l)&&"opacity-50")}>
                  <PontoCor cor={COR_GRUPO[l.grupo]||C.textMuted}/>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-body",l.ignorada&&"line-through")}>{l.texto||"(sem descrição)"}</span>
                    <span className="block truncate text-meta text-gf-text-dim">
                      {[dataCurta(l.data)||l.data,l.categoria||"sem categoria",l.dono?rotuloDono(l.dono):"sem dono",
                        l.status==="aberta"?"em aberto":"",l.parcela].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <b className={cn("shrink-0 text-body tabular-nums",l.valor<0&&"text-gf-green-600")}>{fmtBRL(l.parte)}</b>
                </button>
              ))}
              <div className="flex items-center gap-2 pt-2.5 text-small">
                <span className="flex-1 text-gf-text-dim">{somados.length} lançamentos · sua parte</span>
                <b className="tabular-nums">{fmtBRL(parte)}</b>
              </div>
            </>
          ):(
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-body">
                <Thead cols={COLS_LANC} sort={sort} toggle={toggleSort}/>
                <tbody>
                  {vis.map(l=>(
                    <tr key={l.k} onClick={()=>onAbrir(l.k)} tabIndex={0}
                      onKeyDown={e=>{if(e.key==="Enter")onAbrir(l.k);}}
                      className={cn("cursor-pointer hover:bg-gf-surface-alt",!contaNoTotal(l)&&"opacity-50")}>
                      <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{dataCurta(l.data)||l.data||"—"}</td>
                      <td style={td}>
                        <span className={cn("mr-1.5 [overflow-wrap:anywhere]",l.ignorada&&"line-through")}>{l.texto||"(sem descrição)"}</span>
                        <span className="inline-flex flex-wrap gap-1 align-middle"><MarcasLancamento l={l}/></span>
                      </td>
                      {/* Categoria e dono truncam em vez de esticar a tabela: um dono como
                          "Jeh + Caulin + Luanna + Paulo + Day" empurrava "Sua parte" para
                          fora da tela em janela abaixo de ~1260px. O texto inteiro fica no title. */}
                      <td style={td} title={l.categoria||undefined}>
                        <span className="flex max-w-[130px] items-center gap-1.5">
                          <PontoCor cor={COR_GRUPO[l.grupo]||C.textMuted}/><span className="truncate">{l.categoria||"—"}</span>
                        </span>
                      </td>
                      <td style={{...td,color:C.textDim}} title={l.dono?rotuloDono(l.dono):"sem dono"}>
                        <span className="block max-w-[120px] truncate">{dono(l)}</span>
                      </td>
                      <td style={{...td,maxWidth:130}}><EtiquetaOrigem l={l}/></td>
                      <td style={{...td,textAlign:"right",color:C.textDim,whiteSpace:"nowrap"}} className="tabular-nums">{fmtBRL(l.valor)}</td>
                      <td style={{...td,textAlign:"right",fontWeight:700,whiteSpace:"nowrap",color:l.parte<0?C.green600:C.text}}
                        className="tabular-nums">{fmtBRL(l.parte)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5} className="pt-2.5 text-small text-gf-text-dim">
                      {somados.length} lançamentos
                      {foraDoTotal>0&&<> · {foraDoTotal} fora do total (ignorada ou pagamento)</>}
                      {!f.pagamentos&&!entradas&&<> · o pagamento da fatura anterior fica fora da conta</>}
                    </td>
                    <td className="pt-2.5 pr-2.5 text-right text-body text-gf-text-dim tabular-nums">{fmtBRL(total)}</td>
                    <td className="pt-2.5 pr-2.5 text-right text-body font-bold tabular-nums">{fmtBRL(parte)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
      </div>
    </div>
  );
}

/** Um campo do editor: rótulo em cima, controle embaixo. */
function CampoEditor({rot,largo,children}){
  return(
    <div className={cn("min-w-0",largo&&"col-span-2")}>
      <span className="mb-1 block text-micro font-semibold tracking-wide text-gf-text-muted uppercase">{rot}</span>
      {children}
    </div>
  );
}

/**
 * O editor de uma linha de Lançamentos, por origem. Os campos são os mesmos de
 * antes em cada aba: o Pluggy é dono dos fatos (data, descrição, valor), então
 * transação do cartão só edita as DECISÕES (dono, classificação, obs, ignorar).
 * Conta, investimento e lançamento manual são do usuário e editam tudo.
 */
function EditorLancamento({l,pessoas,dict,a,isMobile}){
  const of=l.origem==="cartao"&&!l.legado;
  const pag=l.natureza==="PAGAMENTO";
  const ref=l.ref;
  const campoInp={...(isMobile?inpM:inp)}, campoSel={...(isMobile?selM:sel)};
  // Decisão de uma transação do cartão vai para OF_AJUSTES; a linha antiga do
  // CSV, para CARTAO_CREDITO. Nomes de campo diferentes nos dois.
  const setCartao=(campoOF,campoLeg,v)=>of?a.updOF(ref,campoOF,v):a.updF(ref.id,campoLeg,v);
  const conhecido=of&&!!matchDict(l.texto,dictDeDono(dict));
  const remover=(titulo,fn)=>a.confirmar({titulo,texto:`“${l.texto||"(sem descrição)"}” será removido deste mês.`,onConfirm:fn});

  const dono=onChange=>(
    <CampoEditor rot="Dono">
      <DonoSelect value={l.dono} pessoas={pessoas} width="100%" onChange={onChange}
        style={{minHeight:isMobile?40:undefined,opacity:pag?0.4:1,borderColor:!l.dono&&!pag?C.amber100:C.border}}/>
    </CampoEditor>
  );
  const categoria=l.origem!=="entrada"&&l.origem!=="invest"&&l.tipo!=="INVESTIMENTO"&&(
    <CampoEditor rot="Categoria">
      <CategoriaSelect value={l.categoria} vazio="Sem categoria" style={campoSel}
        onChange={v=>a.categorizar(l.texto,v)}/>
    </CampoEditor>
  );

  return(
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className={cn("text-title font-bold tabular-nums",l.valor<0&&"text-gf-green-600")}>{fmtBRL(l.valor)}</div>
        <div className="text-small text-gf-text-dim">
          {l.dono&&l.parte!==l.valor?<>sua parte {fmtBRL(l.parte)} · </>:null}
          {[dataCurta(l.data)||l.data,l.origem==="cartao"?l.cartao:l.origemRotulo,l.parcela,
            l.status==="aberta"?"fatura em aberto":l.status==="fechada"?"fatura fechada":""].filter(Boolean).join(" · ")}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-1"><MarcasLancamento l={l}/></div>

      <div className="grid grid-cols-2 gap-2.5">
        {l.origem==="cartao"&&<>
          {dono(v=>setCartao("dono","dono",v))}
          <CampoEditor rot="Classificação">
            <select value={l.classificacao} disabled={pag} style={campoSel}
              onChange={e=>setCartao("classificacao","parcelas",e.target.value)}>
              {PARC_OPTS.map(d=><option key={d}>{d}</option>)}
            </select>
          </CampoEditor>
          {categoria}
          <CampoEditor rot="Observação">
            <input value={l.obs||""} disabled={pag} placeholder="—" style={campoInp}
              onChange={e=>setCartao("obs","obs",e.target.value)}/>
          </CampoEditor>
        </>}

        {l.origem==="manual"&&<>
          <CampoEditor rot="Descrição" largo>
            <input value={ref.nome} placeholder="Descrição" style={campoInp} onChange={e=>a.updM(ref.id,"nome",e.target.value)}/>
          </CampoEditor>
          <CampoEditor rot="Data">
            <input value={ref.data} placeholder="dd/mm" inputMode="numeric" style={campoInp} onChange={e=>a.updM(ref.id,"data",e.target.value)}/>
          </CampoEditor>
          <CampoEditor rot="Valor">
            <input value={ref.valor||""} type="number" step="0.01" inputMode="decimal" style={campoInp}
              onChange={e=>a.updM(ref.id,"valor",parseFloat(e.target.value)||0)}/>
          </CampoEditor>
          <CampoEditor rot="Cartão">
            <input value={ref.cartao} placeholder="Nubank…" style={campoInp} onChange={e=>a.updM(ref.id,"cartao",e.target.value)}/>
          </CampoEditor>
          {dono(v=>a.updM(ref.id,"dono",v))}
          <CampoEditor rot="Classificação">
            <select value={ref.parcelas} style={campoSel} onChange={e=>a.updM(ref.id,"parcelas",e.target.value)}>
              {PARC_OPTS.map(d=><option key={d}>{d}</option>)}
            </select>
          </CampoEditor>
          {categoria}
          <CampoEditor rot="Observação" largo>
            <input value={ref.obs} style={campoInp} onChange={e=>a.updM(ref.id,"obs",e.target.value)}/>
          </CampoEditor>
        </>}

        {(l.origem==="conta"||l.origem==="entrada")&&<>
          <CampoEditor rot="Descrição" largo>
            <input value={ref.transacao} style={campoInp} onChange={e=>a.updC(ref.id,"transacao",e.target.value)}/>
          </CampoEditor>
          <CampoEditor rot="Valor (R$)">
            <input value={ref.valor} inputMode="decimal" placeholder="0,00" style={campoInp} onChange={e=>a.updC(ref.id,"valor",e.target.value)}/>
          </CampoEditor>
          {dono(v=>a.updC(ref.id,"dono",v))}
          <CampoEditor rot="Tipo">
            <select value={ref.tipo} style={campoSel} onChange={e=>a.updC(ref.id,"tipo",e.target.value)}>
              {TIPOS_CONTA.map(d=><option key={d}>{d}</option>)}
            </select>
          </CampoEditor>
          {categoria}
          <CampoEditor rot="Observação" largo>
            <input value={ref.obs} style={campoInp} onChange={e=>a.updC(ref.id,"obs",e.target.value)}/>
          </CampoEditor>
        </>}

        {l.origem==="invest"&&<>
          <CampoEditor rot="Descrição" largo>
            <input value={ref.descricao} style={campoInp} onChange={e=>a.updI(ref.id,"descricao",e.target.value)}/>
          </CampoEditor>
          <CampoEditor rot="Valor (R$)">
            <input value={ref.valor} inputMode="decimal" placeholder="0,00" style={campoInp} onChange={e=>a.updI(ref.id,"valor",e.target.value)}/>
          </CampoEditor>
          {dono(v=>a.updI(ref.id,"dono",v))}
          <CampoEditor rot="Onde" largo>
            <input value={ref.obs} placeholder="CDB, Tesouro…" style={campoInp} onChange={e=>a.updI(ref.id,"obs",e.target.value)}/>
          </CampoEditor>
        </>}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {of&&l.dono&&!conhecido&&!pag&&(
          <button onClick={()=>a.aprender(l,l.dono,"")} title="Da próxima vez, o app já sabe de quem é"
            className="gf-btn min-h-9 rounded-lg border border-gf-green-100 bg-gf-green-50 px-3 text-small font-semibold text-gf-green-600">
            Ensinar ao dicionário
          </button>
        )}
        <span className="flex-1"/>
        {of&&(
          <button onClick={()=>a.ignorarOF(ref,!l.ignorada)}
            title={l.ignorada?"Voltar a contar":"Não é gasto: sai dos totais. Não apaga: o sync traria de volta."}
            className={cn("gf-btn min-h-9 rounded-lg border px-3 text-small",
              l.ignorada?"border-gf-border text-gf-text-dim":"border-gf-red-100 bg-gf-red-50 text-gf-red-600")}>
            {l.ignorada?"Voltar a contar":"Ignorar"}
          </button>
        )}
        {l.legado&&<button onClick={()=>remover("Remover lançamento?",()=>a.rmF(ref.id))}
          className="gf-btn min-h-9 rounded-lg border border-gf-red-100 bg-gf-red-50 px-3 text-small text-gf-red-600">Remover</button>}
        {l.origem==="manual"&&<button onClick={()=>remover("Remover lançamento?",()=>a.rmM(ref.id))}
          className="gf-btn min-h-9 rounded-lg border border-gf-red-100 bg-gf-red-50 px-3 text-small text-gf-red-600">Remover</button>}
        {(l.origem==="conta"||l.origem==="entrada")&&<button onClick={()=>remover("Remover conta?",()=>a.rmC(ref.id))}
          className="gf-btn min-h-9 rounded-lg border border-gf-red-100 bg-gf-red-50 px-3 text-small text-gf-red-600">Remover</button>}
        {l.origem==="invest"&&<button onClick={()=>remover("Remover investimento?",()=>a.rmI(ref.id))}
          className="gf-btn min-h-9 rounded-lg border border-gf-red-100 bg-gf-red-50 px-3 text-small text-gf-red-600">Remover</button>}
      </div>
    </div>
  );
}

function resumoWhatsApp(pessoa,calc,mesRef,vPessoa){
  const{contasList,invList,totalFaturaCartoes,aReceber}=calc;
  const renda=pessoa==="Caulin"?calc.rendaCaulin:calc.rendaLuanna;
  const desp =pessoa==="Caulin"?calc.despCaulin :calc.despLuanna;
  const saldo=pessoa==="Caulin"?calc.saldoCaulin:calc.saldoLuanna;
  const meus=lista=>lista.filter(r=>vPessoa(r.valor,r.dono,pessoa)>0);
  const linha=r=>`   ${r.transacao||r.descricao||r.nome}: ${fmtBRL(vPessoa(r.valor,r.dono,pessoa))}`;

  const L=[`📊 ${pessoa.toUpperCase()} — ${mesLabel(mesRef)}`,""];
  L.push(`💰 Renda: ${fmtBRL(renda)}`);
  L.push(`📉 A pagar: ${fmtBRL(desp)}`);
  L.push(`💵 Saldo: ${fmtBRL(saldo)}`,"");

  const inv=meus(invList);
  if(inv.length){ L.push("📈 Investimentos"); inv.forEach(r=>L.push(linha(r))); L.push(""); }

  const ct=meus(contasList);
  if(ct.length){ L.push("🏠 Contas"); ct.forEach(r=>L.push(linha(r))); L.push(""); }

  totalFaturaCartoes.forEach(c=>{
    const grupos=[["Fixos",c.fixos],["Parcelados",c.parcelados],["Variáveis",c.variaveis]]
      .map(([rot,rows])=>[rot,meus(rows).reduce((a,r)=>a+vPessoa(r.valor,r.dono,pessoa),0)])
      .filter(([,v])=>v>0);
    if(!grupos.length) return;
    L.push(`💳 ${c.nome}`);
    grupos.forEach(([rot,v])=>L.push(`   ${rot}: ${fmtBRL(v)}`));
    L.push(`   Total: ${fmtBRL(grupos.reduce((a,[,v])=>a+v,0))}`,"");
  });

  if(pessoa==="Caulin"&&aReceber.length){
    L.push("💰 A receber de terceiros");
    aReceber.forEach(p=>L.push(`   ${p.nome}: ${fmtBRL(p.total)}${p.recebido?" ✓ recebido":""}`));
  }
  return L.join("\n").trim();
}

/**
 * Seletor de Dono, único em todo o app.
 *
 * O caso simples (Caulin / Luanna / Dividido / uma pessoa cadastrada) resolve
 * no próprio select. A divisão customizada abre um modal de caixas de seleção
 * — com N pessoas, listar todas as combinações no select seria inviável.
 */
function DonoSelect({value,onChange,pessoas,width,style}){
  const [abrir,setAbrir]=useState(false);
  const [marcados,setMarcados]=useState([]);
  const atual=String(value||"");
  const simples=[...DONOS,...pessoas];
  // Combinação que não está na lista (ex.: "Caulin+Rafael") precisa aparecer
  // como opção, senão o select mostraria o item errado.
  const extra=atual&&!simples.includes(atual)?[atual]:[];

  const escolher=v=>{
    if(v==="__DIV__"){ setMarcados(participantes(atual)); setAbrir(true); return; }
    onChange(v);
  };
  const alternar=nome=>setMarcados(p=>p.includes(nome)?p.filter(x=>x!==nome):[...p,nome]);
  const confirmar=()=>{ if(marcados.length) onChange(donoCanonico(marcados)); setAbrir(false); };

  return(
    <>
      <select value={atual} onChange={e=>escolher(e.target.value)}
        style={{...sel,width:width||"100%",...style}}>
        {atual===""&&<option value="">—</option>}
        {DONOS.map(d=><option key={d} value={d}>{d}</option>)}
        {pessoas.length>0&&(
          <optgroup label="Outras pessoas">
            {pessoas.map(p=><option key={p} value={p}>{p}</option>)}
          </optgroup>
        )}
        {extra.map(d=><option key={d} value={d}>{rotuloDono(d)}</option>)}
        <option value="__DIV__">Dividir entre…</option>
      </select>

      {abrir&&(
        <Modal onClose={()=>setAbrir(false)}>
          <h3 style={{fontSize:"var(--fs-lead)",fontWeight:600,margin:"0 0 4px",color:C.text}}>Dividir entre</h3>
          <p style={{fontSize:"var(--fs-small)",color:C.textMuted,margin:"0 0 14px",lineHeight:1.6}}>
            O valor é dividido igualmente entre quem estiver marcado.
          </p>
          {[...CASAL,...pessoas].map(nome=>(
            <label key={nome} style={{display:"flex",alignItems:"center",gap:9,padding:"9px 0",
              borderTop:`1px solid ${C.borderSoft}`,cursor:"pointer",fontSize:"var(--fs-body)",color:C.text}}>
              <input type="checkbox" checked={marcados.includes(nome)} onChange={()=>alternar(nome)}
                style={{accentColor:C.teal600,width:15,height:15,cursor:"pointer"}}/>
              {nome}
            </label>
          ))}
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",
            marginTop:16,paddingTop:12,borderTop:`1px solid ${C.border}`,gap:8}}>
            <span style={{fontSize:"var(--fs-small)",color:C.textDim}}>
              {marcados.length?`÷${marcados.length} — ${marcados.join(" + ")}`:"ninguém selecionado"}
            </span>
            <div style={{display:"flex",gap:6}}>
              <Btn small onClick={()=>setAbrir(false)}>Cancelar</Btn>
              <Btn small active disabled={!marcados.length} onClick={confirmar}>Aplicar</Btn>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function CopyMesModal({dadosMes,mesRef,onClose,onImport}){
  // mesAnterior atravessa a virada de ano — antes, JANEIRO nunca achava DEZEMBRO.
  const prevNome=mesAnterior(mesRef);
  const prev=dadosMes[prevNome];
  const [sel2,setSel2]=useState({contas:{},investimentos:{},manual:{}});
  if(!prev) return(
    <div style={{padding:"0.5rem"}}>
      <p style={{fontSize:"var(--fs-body)",marginBottom:14,color:C.textDim}}>Não há dados em {mesLabel(prevNome)}.</p>
      <Btn onClick={onClose}>Fechar</Btn>
    </div>
  );
  const toggle=(sec,id)=>setSel2(p=>({...p,[sec]:{...p[sec],[id]:!p[sec][id]}}));
  const allToggle=(sec,items)=>{const allOn=items.every(i=>sel2[sec][i.id]);const nx={};items.forEach(i=>nx[i.id]=!allOn);setSel2(p=>({...p,[sec]:nx}));};
  const sections=[
    {key:"contas",label:"Contas / Renda",items:prev.contas||[]},
    {key:"investimentos",label:"Investimentos",items:prev.investimentos||[]},
    {key:"manual",label:"Outros cartões",items:prev.manual||[]},
  ].filter(s=>s.items.length>0);
  const doImport=()=>{
    const res={};
    sections.forEach(s=>{res[s.key]=s.items.filter(i=>sel2[s.key][i.id]).map(i=>({...i,id:uid()}));});
    onImport(res);
    onClose();
  };
  return(
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <h3 style={{fontSize:"var(--fs-lead)",fontWeight:600,margin:0,color:C.text}}>Copiar de {mesLabel(prevNome)}</h3>
        <button onClick={onClose} style={{background:"none",border:"none",cursor:"pointer",color:C.textMuted,fontSize:20,lineHeight:1}}>✕</button>
      </div>
      {sections.map(sec=>(
        <div key={sec.key} style={{marginBottom:14}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
            <SectionLabel>{sec.label}</SectionLabel>
            <Btn small onClick={()=>allToggle(sec.key,sec.items)}>Todos</Btn>
          </div>
          {sec.items.map(item=>(
            <label key={item.id} style={{display:"flex",alignItems:"center",gap:10,padding:"7px 0",cursor:"pointer",fontSize:"var(--fs-body)",color:C.text,borderTop:`1px solid ${C.borderSoft}`}}>
              <input type="checkbox" checked={!!sel2[sec.key][item.id]} onChange={()=>toggle(sec.key,item.id)} style={{accentColor:C.teal600,width:15,height:15}}/>
              <span style={{flex:1}}>{item.transacao||item.descricao||item.nome}</span>
              <span style={{color:C.textDim,fontSize:"var(--fs-small)",fontVariantNumeric:"tabular-nums"}}>{fmtBRL(parseBRL(item.valor||0))}</span>
            </label>
          ))}
        </div>
      ))}
      <div style={{display:"flex",gap:8,marginTop:14,paddingTop:12,borderTop:`1px solid ${C.border}`}}>
        <Btn active onClick={doImport}>Importar selecionados</Btn>
        <Btn onClick={onClose}>Cancelar</Btn>
      </div>
    </div>
  );
}

// Hook de media query — necessário porque o app usa inline styles (sem CSS-in-JS
// nem Tailwind), então não há como declarar breakpoint no próprio estilo.
// useSyncExternalStore é a API própria do React para assinar fonte externa:
// evita setState dentro de effect e não perde mudança ocorrida antes do mount.
function useMediaQuery(query){
  const subscribe=useCallback(cb=>{
    const mq=window.matchMedia(query);
    mq.addEventListener("change",cb);
    return()=>mq.removeEventListener("change",cb);
  },[query]);
  const getSnapshot=useCallback(()=>window.matchMedia(query).matches,[query]);
  return useSyncExternalStore(subscribe,getSnapshot,()=>false);
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App(){
  // `?local&tela=pagar&mes=2026-12` abre direto numa seção e num mês (captura de telas).
  const [tela,setTela]=useState(()=>{
    const t=parametroLocal("tela");
    return SECOES.some(x=>x.id===t)||t==="cad"?t:"mes";
  });
  // Lançamentos: filtros, a linha aberta no editor, o "+ Lançar" e o rascunho
  // de quem revisa (dono e categoria escolhidos antes do "Aprender").
  const [lancFiltro,setLancFiltro]=useState({saida:"saidas",origem:"todas",status:"todos",
    dono:"todos",cat:"",grupo:"",q:"",ignoradas:false,pagamentos:false});
  const [lancEdit,setLancEdit]=useState(null);
  const [showLancar,setShowLancar]=useState(false);
  const [rascunho,setRascunho]=useState({});
  const [sortLanc,toggleLanc,definirLanc]=useSort();
  // Subseção de Cadastros (plano, categorias, pessoas, cartões, conexão).
  const [cadVista,setCadVista]=useState(parametroLocal("cad")||"plano");
  // Sem cartão ainda: cai no mês do calendário e loadAllData corrige depois,
  // já com o dia de fechamento em mãos.
  const [mesRef,setMesRef]=useState(()=>mesAtualKey());
  const [dict,setDict]=useState([]);
  const [dadosMes,setDadosMes]=useState({});
  const [copied,setCopied]=useState("");
  const [showCopy,setShowCopy]=useState(false);
  const [showMeses,setShowMeses]=useState(false);
  const [confirmar,setConfirmar]=useState(null);
  // ── Open Finance ──────────────────────────────────────────────────────
  const [ofTransacoes,setOfTransacoes]=useState([]);
  const [ofCartoes,setOfCartoes]=useState([]);
  const [ofFaturas,setOfFaturas]=useState([]);
  const [ofStatus,setOfStatus]=useState({});
  // Investimentos (E1-H5/H6): as três abas do Apps Script. As caixas vêm do OF_AJUSTES.
  const [ofInvest,setOfInvest]=useState([]);
  const [ofInvestHist,setOfInvestHist]=useState([]);
  const [ofInvestMov,setOfInvestMov]=useState([]);
  // Cripto (E3-H1): as carteiras são do app; as posições, do Apps Script.
  const [carteiras,setCarteiras]=useState([]);
  const [crPosicoes,setCrPosicoes]=useState([]);
  const [crPrecos,setCrPrecos]=useState([]);
  const [crHist,setCrHist]=useState([]);
  const [mercado,setMercado]=useState([]);   // E3-H5: aba MERCADO
  const [tgAvisos,setTgAvisos]=useState([]); // E3-H8: aba TG_AVISOS (compras avisadas no Telegram)
  const [crMov,setCrMov]=useState([]);       // E3-H6: aba CR_MOV (o histórico de custo)
  // E3-H2: o que é pontual, lançado à mão na tela Investimentos.
  const [patManual,setPatManual]=useState([]);
  const [ajustes,setAjustes]=useState({});
  const [pedindoSync,setPedindoSync]=useState(false);
  const [modal,setModal]=useState(null);
  // No celular o checklist mostra uma pessoa por vez. Empilhado, achar a sua
  // lista custava rolar a lista inteira da outra pessoa.
  const [checklistPessoa,setChecklistPessoa]=useState(CASAL[0]);
  const [soPendentes,setSoPendentes]=useState(false);
  // Grupos do cartão (Fixos/Parcelados/Variáveis) abertos no checklist.
  const [gruposAbertos,setGruposAbertos]=useState({});
  // Ordenação das tabelas que moram direto no App (as demais têm o hook no
  // próprio componente).
  // Terceiros que usam o cartão. Cadastro reutilizável, para o mesmo nome
  // escrito de duas formas não virar duas pessoas nos totais.
  const [pessoas,setPessoas]=useState([]);
  // Parâmetros do orçamento (aba METAS). Ver metasVigentes.
  const [metas,setMetas]=useState([]);
  // `pago` é por mês: {"2026-08":{chave:true}}. Antes era um mapa plano em
  // memória, então sumia no F5 e vazava entre meses.
  const [pago,setPago]=useState({});
  const [authStatus,setAuthStatus]=useState(()=>getStoredToken()?"ok":"idle");
  const [syncStatus,setSyncStatus]=useState("");
  const syncTimer=useRef(null);
  const ajusteTimer=useRef(null);
  // Tem que ser o complemento exato do breakpoint `md` do Tailwind (min-width:768px),
  // senao a faixa entre os dois discorda: o CSS ja' esta' em modo mobile e o JS
  // ainda acha que e' desktop. O .98 e' para nao abrir buraco em tela fracionaria.
  const isMobile=useMediaQuery("(max-width: 767.98px)");

  // ── State helpers ─────────────────────────────────────────────────────────
  const getMes=useCallback(m=>dadosMes[m]||{fatura:[],manual:[],contas:[],investimentos:[]},[dadosMes]);

  // ── Sync to Sheets ────────────────────────────────────────────────────────
  const syncAll=useCallback((dadosMesAtual,dictAtual,field)=>{
    if(!getStoredToken()) return;
    clearTimeout(syncTimer.current);
    syncTimer.current=setTimeout(async()=>{
      setSyncStatus("salvando...");
      try{
        if(field!=="dict"){
          await sheetsClear("CARTAO_CREDITO!A2:K");
          const ccRows=[];
          Object.entries(dadosMesAtual).forEach(([m,d])=>{
            (d.fatura||[]).forEach(r=>ccRows.push(faturaToRow(m,r,"LEGADO")));
            (d.manual||[]).forEach(r=>ccRows.push(faturaToRow(m,r,"MANUAL")));
          });
          if(ccRows.length) await sheetsAppend("CARTAO_CREDITO!A2",ccRows);

          await sheetsClear("RENDA_DESPESAS!A2:H");
          const rdRows=[];
          Object.entries(dadosMesAtual).forEach(([m,d])=>{
            (d.contas||[]).forEach(r=>rdRows.push(contaToRow(m,r)));
          });
          if(rdRows.length) await sheetsAppend("RENDA_DESPESAS!A2",rdRows);

          await sheetsClear("INVESTIMENTOS!A2:E");
          const invRows=[];
          Object.entries(dadosMesAtual).forEach(([m,d])=>{
            (d.investimentos||[]).forEach(r=>invRows.push([m,r.descricao,String(parseBRL(r.valor)),r.dono,r.obs||""]));
          });
          if(invRows.length) await sheetsAppend("INVESTIMENTOS!A2",invRows);
        }
        if(field==="dict"||field==="all"){
          await sheetsClear("DICIONARIO!A2:E");
          if(dictAtual.length) await sheetsAppend("DICIONARIO!A2",dictAtual.map(dictToRow));
        }
        setSyncStatus("salvo ✓");
        setTimeout(()=>setSyncStatus(""),2500);
      }catch(e){
        console.error("Falha ao gravar na planilha.",e);
        setSyncStatus("⚠️ NÃO salvo");
      }
    },1200);
  },[]);

  // Escritores dedicados das abas pequenas. Cada um limpa e reescreve só a
  // sua, então nunca disputam com syncAll nem com o Apps Script.
  const gravarSimples=useCallback(async(faixaClear,faixaAppend,linhas,rotulo)=>{
    if(!getStoredToken()) return;
    setSyncStatus("salvando...");
    try{
      await sheetsClear(faixaClear);
      if(linhas.length) await sheetsAppend(faixaAppend,linhas);
      setSyncStatus("salvo ✓");
      setTimeout(()=>setSyncStatus(""),2500);
    }catch(e){
      console.error(`Falha ao gravar ${rotulo}. A aba existe? `+
        "Rode garantirAbas() no Apps Script.",e);
      setSyncStatus(`⚠️ ${rotulo} NÃO salvo`);
    }
  },[]);

  const pessoasTimer=useRef(null);
  const syncPessoas=useCallback(lista=>{
    clearTimeout(pessoasTimer.current);
    pessoasTimer.current=setTimeout(()=>{
      gravarSimples("PESSOAS!A2:A","PESSOAS!A2",lista.map(n=>[n]),"pessoas");
    },1200);
  },[gravarSimples]);

  const carteirasTimer=useRef(null);
  const syncCarteiras=useCallback(lista=>{
    clearTimeout(carteirasTimer.current);
    carteirasTimer.current=setTimeout(()=>{
      gravarSimples("CRIPTO_CARTEIRAS!A2:F","CRIPTO_CARTEIRAS!A2",
        lista.filter(c=>c.endereco).map(carteiraToRow),"carteiras");
    },1200);
  },[gravarSimples]);

  const patTimer=useRef(null);
  const syncPatManual=useCallback(lista=>{
    clearTimeout(patTimer.current);
    patTimer.current=setTimeout(()=>{
      gravarSimples("PATRIMONIO_MANUAL!A2:F","PATRIMONIO_MANUAL!A2",
        lista.filter(m=>m.descricao||m.valor).map(patManualToRow),"patrimônio manual");
    },1200);
  },[gravarSimples]);

  const metasTimer=useRef(null);
  const syncMetas=useCallback(lista=>{
    clearTimeout(metasTimer.current);
    metasTimer.current=setTimeout(()=>{
      gravarSimples("METAS!A2:F","METAS!A2",lista.map(metaToRow),"metas");
    },1200);
  },[gravarSimples]);

  const pagoTimer=useRef(null);
  const syncPago=useCallback(mapa=>{
    clearTimeout(pagoTimer.current);
    pagoTimer.current=setTimeout(()=>{
      const linhas=[];
      Object.entries(mapa).forEach(([mes,chaves])=>{
        Object.entries(chaves).forEach(([k,v])=>{ if(v) linhas.push([mes,k]); });
      });
      gravarSimples("CHECKLIST_PAGO!A2:B","CHECKLIST_PAGO!A2",linhas,"pagamentos");
    },1200);
  },[gravarSimples]);

  /** Marca/desmarca uma chave no mês corrente e agenda a gravação. */
  const alternarPago=useCallback((mes,chave,valor)=>{
    setPago(prev=>{
      const doMes={...(prev[mes]||{})};
      if(valor) doMes[chave]=true; else delete doMes[chave];
      const novo={...prev,[mes]:doMes};
      syncPago(novo);
      return novo;
    });
  },[syncPago]);

  // ── Sync dos ajustes (aba própria, escritor único: o app) ─────────────────
  const syncAjustes=useCallback(mapa=>{
    if(!getStoredToken()) return;
    clearTimeout(ajusteTimer.current);
    ajusteTimer.current=setTimeout(async()=>{
      setSyncStatus("salvando...");
      try{
        await sheetsClear("OF_AJUSTES!A2:J");
        const linhas=Object.values(mapa).filter(a=>!ajusteVazio(a)).map(ajusteToRow);
        if(linhas.length) await sheetsAppend("OF_AJUSTES!A2",linhas);
        setSyncStatus("salvo ✓");
        setTimeout(()=>setSyncStatus(""),2500);
      }catch(e){
        console.error("Falha ao gravar OF_AJUSTES. A aba existe? "+
          "Rode garantirAbas() no Apps Script.",e);
        setSyncStatus("⚠️ ajustes NÃO salvos");
      }
    },1200);
  },[]);

  /** Aplica uma alteração de ajuste e agenda a gravação. */
  const setAjuste=(tipo,refId,patch,fingerprint)=>{
    setAjustes(prev=>{
      const k=chaveAjuste(tipo,refId);
      const atual=prev[k]||{tipo,refId,dono:"",classificacao:"",obs:"",ignorada:false,
        mesRefOverride:"",apelido:"",fingerprint:fingerprint||""};
      const novo={...atual,...patch,tipo,refId,
        fingerprint:fingerprint||atual.fingerprint||""};
      const mapa={...prev,[k]:novo};
      syncAjustes(mapa);
      return mapa;
    });
  };

  /**
   * "Atualizar agora" sem endpoint público.
   *
   * O app grava a chave `pedido_sync` em OF_STATUS; um gatilho de 5 min do
   * Apps Script vê o pedido e roda o sync. Evita expor um Web App anônimo e
   * um shared secret no bundle — que é público, o site está no GitHub Pages.
   *
   * Escreve APENAS a célula do valor, para não apagar as chaves que o Apps
   * Script mantém nessa aba.
   */
  const pedirSync=async()=>{
    if(pedindoSync) return;
    setPedindoSync(true);
    setSyncStatus("pedindo atualização...");
    try{
      const linhas=await sheetsGet("OF_STATUS!A2:B");
      const idx=linhas.findIndex(r=>String(r[0]||"").trim()==="pedido_sync");
      const agora=new Date().toISOString();
      if(idx>=0) await sheetsUpdate(`OF_STATUS!B${idx+2}`,[[agora]]);
      else await sheetsAppend("OF_STATUS!A2",[["pedido_sync",agora]]);
      setSyncStatus("atualização pedida ✓");
      setTimeout(()=>setSyncStatus(""),4000);
    }catch(e){
      console.error(e);
      setSyncStatus("erro ao pedir atualização");
    }finally{
      setPedindoSync(false);
    }
  };

  // ── Load all data ─────────────────────────────────────────────────────────
  async function loadAllData(){
    setSyncStatus("carregando...");
    try{
      const dictRows=await sheetsGet("DICIONARIO!A2:E");
      if(dictRows.length) setDict(dictRows.filter(r=>r[0]).map(rowToDict));

      const rdRows=await sheetsGet("RENDA_DESPESAS!A2:H");
      const byMesRD={};
      rdRows.forEach(row=>{
        const mes=parseMesRef(row[0]);
        if(!mes) return;
        if(!byMesRD[mes]) byMesRD[mes]=[];
        byMesRD[mes].push(rowToConta(row));
      });

      const invRows=await sheetsGet("INVESTIMENTOS!A2:E");
      const byMesInv={};
      invRows.forEach(row=>{
        const mes=parseMesRef(row[0]);
        if(!mes) return;
        if(!byMesInv[mes]) byMesInv[mes]=[];
        byMesInv[mes].push({id:uid(),descricao:row[1]||"",valor:String(parseBRL(row[2])),dono:row[3]||"Caulin",obs:row[4]||""});
      });

      // Coluna K "Origem" separa lançamento manual de fatura importada.
      // Linhas antigas não têm a coluna → lidas como LEGADO (ficam em `fatura`).
      const ccRows=await sheetsGet("CARTAO_CREDITO!A2:K");
      const byMesCC={},byMesMan={};
      ccRows.forEach(row=>{
        const mes=parseMesRef(row[0]);
        if(!mes) return;
        const alvo=String(row[10]||"").toUpperCase()==="MANUAL"?byMesMan:byMesCC;
        if(!alvo[mes]) alvo[mes]=[];
        alvo[mes].push(rowToFatura(row));
      });

      // ── Open Finance (abas OF_*) ───────────────────────────────────────
      // Toleram ausência: quem ainda não instalou o Apps Script simplesmente
      // não tem essas abas, e o app segue funcionando com os dados legados.
      // Uma aba por vez: com Promise.all, uma única aba faltando derrubaria a
      // leitura inteira e o Open Finance sumiria da tela sem erro visível.
      let ofTx=[],ofCards=[],ofBills=[],ofAdj={},ofSt={},listaPessoas=[],mapaPago={},listaMetas=[];
      let ofInv=[],ofInvH=[],ofInvM=[],listaCarteiras=[],crPos=[],crPr=[],crH=[],listaPat=[],merc=[],crM=[],tgAv=[];
      const lerAba=async(faixa,fn)=>{
        try{ return fn(await sheetsGet(faixa)); }
        catch(e){ console.warn(`Aba ${faixa.split("!")[0]} ausente ou ilegível.`,e); }
      };
      await Promise.all([
        lerAba("OF_TRANSACOES!A2:P",rows=>{ofTx=rows.filter(r=>r[0]).map(rowToOfTx);}),
        lerAba("OF_CARTOES!A2:H",   rows=>{ofCards=rows.filter(r=>r[0]).map(rowToOfCartao);}),
        lerAba("OF_FATURAS!A2:F",   rows=>{ofBills=rows.filter(r=>r[0]).map(rowToOfFatura);}),
        lerAba("OF_AJUSTES!A2:J",   rows=>{rows.filter(r=>r[1]).map(rowToAjuste)
          .forEach(a=>{ofAdj[chaveAjuste(a.tipo,a.refId)]=a;});}),
        lerAba("OF_STATUS!A2:B",    rows=>{rows.filter(r=>r[0]).forEach(r=>{ofSt[r[0]]=r[1];});}),
        lerAba("PESSOAS!A2:A",      rows=>{
          listaPessoas=[...new Set(rows.map(r=>String(r[0]||"").trim())
            .filter(n=>n&&!CASAL.includes(n)&&n!==DIVIDIDO))];}),
        lerAba("CHECKLIST_PAGO!A2:B",rows=>{rows.forEach(r=>{
          const m=parseMesRef(r[0]),k=String(r[1]||"");
          if(!m||!k) return;
          if(!mapaPago[m]) mapaPago[m]={};
          mapaPago[m][k]=true;});}),
        lerAba("METAS!A2:F",        rows=>{listaMetas=rows.filter(r=>r[0]).map(rowToMeta);}),
        lerAba("OF_INVESTIMENTOS!A2:O",rows=>{ofInv=rows.filter(r=>r[0]).map(rowToInvest);}),
        lerAba("OF_INVEST_HIST!A2:G",  rows=>{ofInvH=rows.filter(r=>r[1]).map(rowToInvestHist);}),
        lerAba("OF_INVEST_MOV!A2:I",   rows=>{ofInvM=rows.filter(r=>r[0]).map(rowToInvestMov);}),
        lerAba("CRIPTO_CARTEIRAS!A2:F",rows=>{listaCarteiras=rows.filter(r=>String(r[0]||"").trim()).map(rowToCarteira);}),
        lerAba("CR_POSICOES!A2:L",     rows=>{crPos=rows.filter(r=>r[0]).map(rowToCrPosicao);}),
        lerAba("CR_PRECOS!A2:H",       rows=>{crPr=rows.filter(r=>r[0]).map(rowToCrPreco);}),
        lerAba("CR_HIST!A2:H",         rows=>{crH=rows.filter(r=>r[0]).map(rowToCrHist);}),
        lerAba("PATRIMONIO_MANUAL!A2:F",rows=>{listaPat=rows.filter(r=>r[0]||r[3]).map(rowToPatManual);}),
        lerAba("MERCADO!A2:R",         rows=>{merc=rows.filter(r=>r[0]).map(rowToMercado);}),
        lerAba("CR_MOV!A2:L",          rows=>{crM=rows.filter(r=>r[0]).map(rowToCrMov);}),
        lerAba("TG_AVISOS!A2:P",       rows=>{tgAv=rows.filter(r=>r[0]).map(rowToTgAviso);}),
      ]);
      setOfTransacoes(ofTx);
      setOfCartoes(ofCards);
      setOfFaturas(ofBills);
      // O que foi decidido no Telegram entra nos ajustes e é gravado no OF_AJUSTES.
      const comTg=aplicarTelegram(ofAdj,tgAv);
      setAjustes(comTg.mapa);
      if(comTg.n) syncAjustes(comTg.mapa);
      setTgAvisos(tgAv);
      setOfStatus(ofSt);
      setPessoas(listaPessoas);
      setPago(mapaPago);
      setMetas(listaMetas);
      setOfInvest(ofInv);
      setOfInvestHist(ofInvH);
      setOfInvestMov(ofInvM);
      setCarteiras(listaCarteiras);
      setCrPosicoes(crPos);
      setCrPrecos(crPr);
      setCrHist(crH);
      setPatManual(listaPat);
      setMercado(merc);
      setCrMov(crM);

      const mesesOF=new Set(ofTx.map(t=>t.mesRef).filter(Boolean));
      const allMeses=new Set([...Object.keys(byMesRD),...Object.keys(byMesInv),
        ...Object.keys(byMesCC),...Object.keys(byMesMan),...mesesOF]);
      const novo={};
      allMeses.forEach(mes=>{
        novo[mes]={contas:byMesRD[mes]||[],investimentos:byMesInv[mes]||[],fatura:byMesCC[mes]||[],manual:byMesMan[mes]||[]};
      });
      setDadosMes(novo);
      if(allMeses.size>0){
        // Chaves ANO-MÊS ordenam corretamente como string. Prefere o mês
        // corrente quando ele já tem dados; senão, o mais recente.
        // `ofCards` (e não o state, ainda não aplicado) para o dia de
        // fechamento valer já neste primeiro cálculo.
        const atual=mesAtualKey(ofCards);
        const ordenados=[...allMeses].sort();
        setMesRef(parametroLocal("mes")||(ordenados.includes(atual)?atual:ordenados[ordenados.length-1]));
      }
      setSyncStatus("salvo ✓");
      setTimeout(()=>setSyncStatus(""),2500);
    }catch(e){
      console.error(e);
      setSyncStatus("erro ao carregar");
    }
  }

  // Sessão ainda válida (token no sessionStorage, ~58 min): carrega direto, sem
  // passar pela tela de login. Fica depois de loadAllData de propósito — antes,
  // o lint do React acusava uso de variável antes da declaração.
  //
  // O disable é consciente: a regra existe para evitar render em cascata, mas
  // aqui é o carregamento inicial acontecendo uma vez só, na montagem. O
  // setSyncStatus("carregando...") de dentro de loadAllData é o alvo dela.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{ if(getStoredToken()) loadAllData(); },[]);

  // ── Dados novos do sincronizador, sem F5 ──────────────────────────────────
  // O webhook do Pluggy faz o Apps Script sincronizar sozinho; sem isto, o app
  // aberto só veria o resultado no F5. Ao voltar para a aba (e a cada 2 min com
  // ela visível) lê o OF_STATUS e, se o sync mudou, relê as abas do Apps Script.
  //
  // SÓ as abas cujo escritor é o Apps Script. As do app (contas, OF_AJUSTES,
  // CHECKLIST_PAGO...) estão em memória e podem ter gravação pendente no
  // debounce; reler a planilha por cima apagaria uma edição de segundos atrás.
  //
  // Sem token válido não faz nada: o getToken() abriria o popup de login
  // sozinho, sem o usuário ter clicado em nada.
  const marcaOF=useRef("");
  useEffect(()=>{ if(ofStatus&&Object.keys(ofStatus).length) marcaOF.current=marcaDoSync(ofStatus); },[ofStatus]);
  useEffect(()=>{
    let lendo=false,ultimaVez=0;
    const conferir=async()=>{
      if(document.visibilityState!=="visible"||lendo||!getStoredToken()) return;
      if(!marcaOF.current||Date.now()-ultimaVez<20000) return;
      lendo=true; ultimaVez=Date.now();
      try{
        const st={};
        (await sheetsGet("OF_STATUS!A2:B")).filter(r=>r[0]).forEach(r=>{st[r[0]]=r[1];});
        // O Telegram não passa pelo OF_STATUS (o webhook não pode disputar a aba com
        // o sync): o TG_AVISOS é relido sempre, e a decisão nova vai para os ajustes.
        const tgRows=await sheetsGet("TG_AVISOS!A2:P");
        if(tgRows.length){
          const av=tgRows.filter(r=>r[0]).map(rowToTgAviso);
          setTgAvisos(av);
          setAjustes(prev=>{const r=aplicarTelegram(prev,av);if(!r.n) return prev;syncAjustes(r.mapa);return r.mapa;});
        }
        const marca=marcaDoSync(st);
        if(!marca||marca===marcaOF.current) return;
        const [tx,cards,bills,inv,invH,invM,crPos,crPr,crH,merc,crM]=await Promise.all([
          sheetsGet("OF_TRANSACOES!A2:P"),sheetsGet("OF_CARTOES!A2:H"),sheetsGet("OF_FATURAS!A2:F"),
          sheetsGet("OF_INVESTIMENTOS!A2:O"),sheetsGet("OF_INVEST_HIST!A2:G"),sheetsGet("OF_INVEST_MOV!A2:I"),
          sheetsGet("CR_POSICOES!A2:L"),sheetsGet("CR_PRECOS!A2:H"),sheetsGet("CR_HIST!A2:H"),
          sheetsGet("MERCADO!A2:R"),sheetsGet("CR_MOV!A2:L"),
        ]);
        const ofTx=tx.filter(r=>r[0]).map(rowToOfTx);
        // Leitura que falhou volta vazia (sheetsGet devolve [] em erro). Trocar a
        // fatura inteira por nada seria pior que ficar com a de antes.
        if(!ofTx.length) return;
        setOfTransacoes(ofTx);
        setOfCartoes(cards.filter(r=>r[0]).map(rowToOfCartao));
        setOfFaturas(bills.filter(r=>r[0]).map(rowToOfFatura));
        setOfInvest(inv.filter(r=>r[0]).map(rowToInvest));
        setOfInvestHist(invH.filter(r=>r[1]).map(rowToInvestHist));
        setOfInvestMov(invM.filter(r=>r[0]).map(rowToInvestMov));
        // Leitura vazia não apaga as posições: igual à fatura acima.
        if(crPos.length) setCrPosicoes(crPos.filter(r=>r[0]).map(rowToCrPosicao));
        if(crPr.length) setCrPrecos(crPr.filter(r=>r[0]).map(rowToCrPreco));
        if(crH.length) setCrHist(crH.filter(r=>r[0]).map(rowToCrHist));
        if(merc.length) setMercado(merc.filter(r=>r[0]).map(rowToMercado));
        if(crM.length) setCrMov(crM.filter(r=>r[0]).map(rowToCrMov));
        setOfStatus(st);
        // Mês que só existe no Open Finance (fatura nova) ganha balde vazio,
        // para aparecer no seletor como no carregamento inicial.
        setDadosMes(prev=>{
          const novos=[...new Set(ofTx.map(t=>t.mesRef).filter(m=>m&&!prev[m]))];
          if(!novos.length) return prev;
          const next={...prev};
          novos.forEach(m=>{next[m]={contas:[],investimentos:[],fatura:[],manual:[]};});
          return next;
        });
        setSyncStatus("dados novos do banco ✓");
        setTimeout(()=>setSyncStatus(""),4000);
      }catch(e){
        console.warn("Não deu para conferir dados novos do sincronizador.",e);
      }finally{
        lendo=false;
      }
    };
    document.addEventListener("visibilitychange",conferir);
    window.addEventListener("focus",conferir);
    const timer=setInterval(conferir,2*60*1000);
    return()=>{
      document.removeEventListener("visibilitychange",conferir);
      window.removeEventListener("focus",conferir);
      clearInterval(timer);
    };
  },[syncAjustes]);

  // ── Login ─────────────────────────────────────────────────────────────────
  const handleLogin=async()=>{
    setAuthStatus("loading");
    try{
      await getToken(true);
      setAuthStatus("ok");
      await loadAllData();
    }catch(e){
      console.error(e);
      setAuthStatus("error");
    }
  };

  // ── Data mutators ─────────────────────────────────────────────────────────
  const withSync=(mesAtual,field,updater)=>{
    setDadosMes(prev=>{
      const cur=prev[mesAtual]||{fatura:[],manual:[],contas:[],investimentos:[]};
      const updated=updater(cur);
      const next={...prev,[mesAtual]:{...cur,...updated}};
      syncAll(next,dict,field);
      return next;
    });
  };

  const cur=getMes(mesRef);
  const fatura=cur.fatura,manual=cur.manual,contas=cur.contas,invest=cur.investimentos;

  // ── Open Finance do mês selecionado ───────────────────────────────────────
  // Tudo do mês, inclusive ignorada e pagamento: a lista de Lançamentos filtra
  // na tela, e o checklist usa os merges limpos mais abaixo.
  const optsTudo={mesRef,mostrarIgnoradas:true,mostrarPagamentos:true};
  const ofFechadaTudo=mergeFatura(ofTransacoes,ajustes,dict,ofCartoes,{...optsTudo,status:"POSTED"});
  const ofAbertaTudo =mergeFatura(ofTransacoes,ajustes,dict,ofCartoes,{...optsTudo,status:"PENDING"});
  const temOF=ofTransacoes.length>0;

  // Cartões que aparecem no mês, para o cadastro e o cabeçalho.
  const cartoesDoMes=[...new Set(
    ofTransacoes.filter(t=>t.mesRef===mesRef).map(t=>t.accountId)
  )].map(id=>ofCartoes.find(c=>c.accountId===id)||{accountId:id,nome:"Desconhecido",ultimos:""});

  // Conciliação: o que calculamos × o que o banco diz. Sem isso, uma lacuna
  // de dados do Pluggy viraria total errado em silêncio.
  const conciliacao=cartoesDoMes.map(c=>{
    const b=ofFaturas.find(f=>f.accountId===c.accountId&&f.mesRef===mesRef);
    const nosso=totalFatura(mergeFatura(ofTransacoes,ajustes,dict,ofCartoes,
      {mesRef,status:"POSTED",mostrarIgnoradas:true,mostrarPagamentos:true})
      .filter(t=>t.accountId===c.accountId));
    return{
      accountId:c.accountId,
      nome:nomeCartao(c.accountId,ofCartoes,ajustes),
      nosso,
      banco:b?b.totalBanco:null,
      dif:b?nosso-b.totalBanco:null,
    };
  }).filter(c=>c.banco!==null);

  // O outro lado da conciliação: cartão cuja fatura do mês JÁ FECHOU no banco
  // e ainda não chegou. A lista acima descarta esses casos, então sem isto a
  // ausência do dado não produz sinal nenhum.
  const faturasPendentes=faturasPendentesDoBanco(mesRef,cartoesDoMes,ofFaturas)
    .map(c=>({accountId:c.accountId,nome:nomeCartao(c.accountId,ofCartoes,ajustes)}));

  // Uma conexão (item do Pluggy) pode ter vários cartões. Para o link de
  // atualização, o que importa é o item — agrupa pelo primeiro cartão de cada.
  const conexoes=[...new Map(ofCartoes.filter(c=>c.itemId)
    .map(c=>[c.itemId,{itemId:c.itemId,nome:c.nome}])).values()];

  const ultimoSync=ofStatus["ultimo_sync"]||"";
  // Quando o Pluggy foi ao banco — diferente de quando nós lemos o Pluggy.
  const pluggyEm=ofStatus["pluggy_atualizado_em"]||"";
  const erroSync=explicarErroSync(ofStatus["ultimo_erro"]);


  // O checklist usa a fatura FECHADA e SEMPRE ignora o que foi marcado como
  // ignorado e os pagamentos — independente dos toggles de exibição da tabela.
  //
  // Exceção: enquanto a fatura do mês não fechou não existe nenhuma POSTED, e
  // o checklist ficava com a seção Cartão vazia — inútil justamente no mês que
  // se está planejando. Nesse caso usa a aberta, avisando na tela que os
  // valores ainda podem mudar. Mês fechado continua exatamente como era.
  //
  // A regra mora em baseCartaoDoMes, para o Plano calcular os meses passados
  // pela mesma conta. Linhas legadas (importadas por CSV antes do Open
  // Finance) entram junto, marcadas como tal.
  const bcMes=baseCartaoDoMes({transacoes:ofTransacoes,ajustes,dict,cartoes:ofCartoes,mesRef,manual,fatura});
  const semPosted=bcMes.fechada, ofAbertaChecklist=bcMes.aberta;
  const checklistEmAberto=bcMes.emAberto, ofParaChecklist=bcMes.of, faturaLegado=bcMes.legado;


  const updF=(id,f,v)=>withSync(mesRef,"fatura",c=>({fatura:c.fatura.map(r=>r.id===id?{...r,[f]:v}:r)}));
  const rmF=id=>withSync(mesRef,"fatura",c=>({fatura:c.fatura.filter(r=>r.id!==id)}));

  // ── Open Finance: as decisões do usuário vão para OF_AJUSTES ──────────────
  const updOF=(tx,campo,valor)=>setAjuste("TX",tx.id,{[campo]:valor},tx.fingerprint);
  const ignorarOF=(tx,val)=>setAjuste("TX",tx.id,{ignorada:val},tx.fingerprint);
  /**
   * "Aprender": grava a decisão desta transação E ensina o dicionário, num
   * passo só. Antes eram dois setDict seguidos (dono, depois categoria), e o
   * segundo partia do dicionário velho e apagava o primeiro.
   *
   * O dono escolhido chega como RASCUNHO: escolher no select não grava nada.
   * Gravar o dono tira a transação de "nova" na hora, e era por isso que o
   * botão Aprender da Fatura antiga nunca aparecia — ele exigia uma transação
   * nova que já tivesse dono.
   */
  const aprender=(l,dono,categoria)=>{
    const tx=l.ref;
    const key=normalize(tx.nome).substring(0,25);
    if(key){
      const existente=dict.find(d=>d.key===key);
      const nd=existente
        ?dict.map(d=>d===existente?{...d,
            dono:d.dono||dono,parcelas:d.dono?d.parcelas:tx.parcelas,obs:d.dono?d.obs:tx.obs,
            categoria:categoria||d.categoria}:d)
        :[...dict,{key,dono,parcelas:tx.parcelas,obs:tx.obs,categoria:categoria||""}];
      salvarDict(nd);
    }
    // A decisão desta transação não deve depender de o dicionário continuar existindo.
    setAjuste("TX",tx.id,{dono,classificacao:tx.parcelas,obs:tx.obs},tx.fingerprint);
    setRascunho(x=>{const n={...x};delete n[l.k];return n;});
  };
  const renomearCartao=(accountId,apelido)=>setAjuste("CARTAO",accountId,{apelido});

  const updM=(id,f,v)=>withSync(mesRef,"manual",c=>({manual:c.manual.map(r=>r.id===id?{...r,[f]:v}:r)}));
  const rmM=id=>withSync(mesRef,"manual",c=>({manual:c.manual.filter(r=>r.id!==id)}));
  const updC=(id,f,v)=>withSync(mesRef,"contas",c=>({contas:c.contas.map(r=>r.id===id?{...r,[f]:v}:r)}));
  const rmC=id=>withSync(mesRef,"contas",c=>({contas:c.contas.filter(r=>r.id!==id)}));

  const updI=(id,f,v)=>withSync(mesRef,"investimentos",c=>({investimentos:c.investimentos.map(r=>r.id===id?{...r,[f]:v}:r)}));
  const rmI=id=>withSync(mesRef,"investimentos",c=>({investimentos:c.investimentos.filter(r=>r.id!==id)}));

  /** Cria um lançamento em branco e já abre o editor nele. */
  const novoLancamento=tipo=>{
    const id=uid();
    const NOVO={
      conta:  ["contas","CONTA",{transacao:"",valor:"",dono:"Dividido",tipo:"DESPESA FIXA",obs:""}],
      entrada:["contas","CONTA",{transacao:"",valor:"",dono:"Caulin",tipo:"RENDA",obs:""}],
      invest: ["investimentos","INV",{descricao:"",valor:"",dono:"Caulin",obs:""}],
      manual: ["manual","MAN",{data:"",nome:"",parcela:"",valor:0,dono:"Caulin",parcelas:"VARIÁVEL",obs:"",cartao:""}],
    }[tipo];
    const[campo,prefixo,item]=NOVO;
    withSync(mesRef,campo,c=>({[campo]:[...c[campo],{...item,id}]}));
    setShowLancar(false);
    if(tipo==="entrada") setLancFiltro(x=>({...x,saida:"entradas"}));
    setLancEdit(prefixo+"|"+id);
  };
  const handleCopyImport=data=>{
    setDadosMes(prev=>{
      const cur=prev[mesRef]||{fatura:[],manual:[],contas:[],investimentos:[]};
      const nc=data.contas?.length?[...cur.contas,...data.contas]:cur.contas;
      const ni=data.investimentos?.length?[...cur.investimentos,...data.investimentos]:cur.investimentos;
      const nm=data.manual?.length?[...cur.manual,...data.manual]:cur.manual;
      const next={...prev,[mesRef]:{...cur,contas:nc,investimentos:ni,manual:nm}};
      syncAll(next,dict,"all");
      return next;
    });
  };


  // ── Checklist calc ────────────────────────────────────────────────────────
  const pagoDoMes=pago[mesRef]||{};
  const estaPago=(secao,r)=>!!pagoDoMes[chavePago(mesRef,secao,r)];

  const calcChecklist=()=>{
    // Fatura fechada do Open Finance + lançamentos manuais + histórico legado.
    const allCartao=[...ofParaChecklist,...manual,...faturaLegado];
    const renda={},desp={},pagoPor={};
    const soma=(mapa,nome,v)=>{mapa[nome]=(mapa[nome]||0)+v;};
    // Distribui um valor entre os participantes. Serve para o casal e para
    // terceiros — a divisão é sempre igual entre quem está no rateio.
    const ratear=(mapa,r)=>{
      const p=participantes(r.dono);
      p.forEach(nome=>soma(mapa,nome,(r.valor||0)/p.length));
    };

    // Baldes por categoria. Cada um guarda o rateio por pessoa e o total, para
    // os cards do topo poderem abrir "Despesas" em Fixas / Despesas / Cartão
    // sem recalcular nada.
    const fixas={},variaveis={},cartaoPor={},investPor={};

    const contasList=[],invList=[],rendaList=[];
    contas.forEach(r=>{
      const v=parseBRL(r.valor);
      if(r.tipo==="RENDA"){
        const linha={...r,valor:v,dono:r.dono||DIVIDIDO,secao:"RENDA"};
        rendaList.push(linha); ratear(renda,linha); return;
      }
      if(r.tipo==="INVESTIMENTO"){invList.push({...r,valor:v,secao:"INV"});return;}
      contasList.push({...r,valor:v,secao:"CONTA",fixa:r.tipo==="DESPESA FIXA"});
    });
    invest.forEach(r=>invList.push({...r,valor:parseBRL(r.valor),secao:"INV"}));

    contasList.forEach(r=>{
      ratear(desp,r);
      ratear(r.fixa?fixas:variaveis,r);
      if(estaPago(r.secao,r)) ratear(pagoPor,r);
    });
    invList.forEach(r=>{
      ratear(desp,r);
      ratear(investPor,r);
      if(estaPago(r.secao,r)) ratear(pagoPor,r);
    });

    const cartoesMap={};
    // Sem dono, a linha não pode ser atribuída a ninguém e fica de fora da
    // conta. Contamos para avisar — antes, sumia em silêncio e o checklist
    // fechava com um valor menor do que a fatura, sem explicação.
    const semDono=allCartao.filter(r=>r.valor&&!r.dono);
    const cartaoList=[];
    allCartao.forEach(r=>{
      if(!r.valor||!r.dono)return;
      const nome=r.cartao||"Outros";
      if(!cartoesMap[nome])cartoesMap[nome]={fixos:[],parcelados:[],variaveis:[]};
      const sub=r.parcelas==="RECORRENTE"?"fixos":r.parcelas==="PARCELADO"?"parcelados":"variaveis";
      cartoesMap[nome][sub].push(r);
      cartaoList.push({...r,secao:"CARTAO"});
      ratear(desp,r);
      ratear(cartaoPor,r);
      if(estaPago("CARTAO",r)) ratear(pagoPor,r);
    });

    const saldoDe=nome=>(renda[nome]||0)-(pagoPor[nome]||0);
    const totalFaturaCartoes=Object.entries(cartoesMap).map(([nome,g])=>{
      const rows=[...g.fixos,...g.parcelados,...g.variaveis];
      return{nome,total:rows.reduce((a,r)=>a+r.valor,0),
        pagos:rows.filter(r=>estaPago("CARTAO",r)).reduce((a,r)=>a+r.valor,0),
        fixos:g.fixos,parcelados:g.parcelados,variaveis:g.variaveis};
    });

    // Terceiros: quem não é do casal. Vira cobrança, não despesa de vocês.
    const nomesTerceiros=[...new Set([...contasList,...invList,...allCartao]
      .flatMap(r=>terceirosDe(r.dono)))].sort();
    const aReceber=nomesTerceiros.map(nome=>{
      const itens=[...contasList,...invList,...allCartao]
        .filter(r=>participantes(r.dono).includes(nome))
        .map(r=>({...r,valorPessoa:valorDe(r.valor,r.dono,nome)}));
      const total=itens.reduce((a,r)=>a+r.valorPessoa,0);
      const chave=chaveReceber(mesRef,nome,total);
      return{nome,total,itens,chave,recebido:!!pagoDoMes[chave]};
    });

    // A renda da Luanna, quando ela não tem nenhuma lançada, é a própria parte
    // dela no mês: o que ela transfere é exatamente o que lhe cabe pagar. Era
    // uma linha "Parte Luanna" digitada à mão todo mês com esse valor. Lançada
    // à mão (maior que zero), continua valendo a lançada.
    const ELA=CASAL[1];
    const rendaAutoEla=!((renda[ELA]||0)>0.005);
    if(rendaAutoEla) renda[ELA]=desp[ELA]||0;

    // Só o casal entra nos totais — terceiro é cobrança, não despesa de vocês.
    const totalDo=mapa=>CASAL.reduce((a,n)=>a+(mapa[n]||0),0);
    const porPessoa=mapa=>({Caulin:mapa.Caulin||0,Luanna:mapa.Luanna||0,total:totalDo(mapa)});

    return{
      renda:porPessoa(renda), despesas:porPessoa(desp),
      fixas:porPessoa(fixas), variaveis:porPessoa(variaveis),
      cartao:porPessoa(cartaoPor), investimentos:porPessoa(investPor),
      saldo:{Caulin:saldoDe("Caulin"),Luanna:saldoDe("Luanna")},
      // Nomes antigos, ainda usados pelo resumo de WhatsApp.
      rendaCaulin:renda.Caulin||0, rendaLuanna:renda.Luanna||0,
      despCaulin:desp.Caulin||0,   despLuanna:desp.Luanna||0,
      saldoCaulin:saldoDe("Caulin"),saldoLuanna:saldoDe("Luanna"),
      contasList,invList,rendaList,cartaoList,totalFaturaCartoes,semDono,
      valorSemDono:semDono.reduce((a,r)=>a+r.valor,0),
      aReceber,totalAReceber:aReceber.reduce((a,x)=>a+x.total,0),
      rendaAutoLuanna:rendaAutoEla,
    };
  };

  const syncFalhou=syncStatus.startsWith("erro")||syncStatus.includes("⚠️");
  const vPessoa=valorDe;
  const mesesComDados=Object.keys(dadosMes);
  // Anos que têm dados + o ano do mês selecionado, para o seletor sempre poder voltar.
  const anosComDados=[...new Set([...mesesComDados.map(k=>mesPartes(k).ano),mesPartes(mesRef).ano])].filter(a=>!isNaN(a)).sort((a,b)=>b-a);
  // Quantas transações carregadas casam com cada padrão do dicionário — mostra
  // na aba Config quais padrões estão pegando de fato.
  const usoDoDict={};
  dict.forEach(d=>{usoDoDict[d.key]=0;});
  ofTransacoes.forEach(t=>{
    const hit=matchDict(t.nome,dict);
    if(hit) usoDoDict[hit.key]=(usoDoDict[hit.key]||0)+1;
  });

  // O mês contra o plano (H3) e quanto dele tem categoria (H1). Na parte do
  // Caulin — a tela Metas é dele — e com a MESMA base de cartão do checklist,
  // para os números das telas não divergirem. A cobertura sai das linhas do
  // próprio cálculo: são uma conta só, não duas que poderiam discordar.
  const EU=CASAL[0];
  // A base de cartão do checklist, do plano e do futuro: UMA lista só.
  const baseCartao=bcMes.linhas;
  const mesPlano=calcMetas({contas,invest,cartao:baseCartao,dict,metas,mesRef,pessoa:EU});
  // O mês a mês do Plano: cada mês passado pela MESMA conta do mês aberto
  // (calcMetas sobre baseCartaoDoMes). Só calcula com a tela aberta: são dois
  // merges da fatura por mês.
  const seriePlano=tela!=="plano"?[]:mesesDaSerie(
    [...mesesComDados,...new Set(ofTransacoes.map(t=>t.mesRef))],mesRef,6
  ).map(m=>{
    if(m===mesRef) return pontoDoPlano(mesPlano,m);
    const d=getMes(m);
    const bc=baseCartaoDoMes({transacoes:ofTransacoes,ajustes,dict,cartoes:ofCartoes,mesRef:m,
      manual:d.manual,fatura:d.fatura});
    return pontoDoPlano(calcMetas({contas:d.contas,invest:d.investimentos,cartao:bc.linhas,
      dict,metas,mesRef:m,pessoa:EU}),m);
  });
  const cobertura=coberturaCategorias(
    mesPlano.linhas.map(l=>({texto:l.texto,valor:l.valor,categoria:l.categoria})),dict);
  // Ensinar só a categoria: entrada sem dono, que não interfere em quem paga.
  const categorizar=(texto,categoria)=>{
    const key=normalize(texto).substring(0,25);
    if(!key||!categoria) return;
    const existe=dict.some(d=>d.key===key);
    const nd=existe
      ?dict.map(d=>d.key===key?{...d,categoria}:d)
      :[...dict,{key,dono:"",parcelas:"VARIÁVEL",obs:"",categoria}];
    salvarDict(nd);
  };

  const salvarDict=nd=>{setDict(nd);syncAll(dadosMes,nd,"dict");};
  const salvarPessoas=lista=>{setPessoas(lista);syncPessoas(lista);};
  const salvarMetas=lista=>{setMetas(lista);syncMetas(lista);};

  // Transações que o app não sabe de quem são: o contador da navegação e a
  // lista "Para revisar". Mesma base do checklist (sem ignorada e sem
  // pagamento), nas duas faturas do mês.
  const paraRevisar=[...semPosted,...ofAbertaChecklist].filter(t=>t.isNew);

  // A linha de confiança da barra lateral: posso acreditar nesses números?
  const divergentesBanco=conciliacao.filter(c=>Math.abs(c.dif)>=0.01);
  const confianca=!temOF?null:{
    ok:!erroSync&&!faturasPendentes.length&&!divergentesBanco.length,
    titulo:erroSync?"Erro no último sync"
      :faturasPendentes.length?"Fatura incompleta"
      :divergentesBanco.length?"Diferente do banco"
      :conciliacao.length?"Confere com o banco":"Fatura ainda aberta",
    linhas:[ultimoSync?`Sincronizado ${tempoRelativo(ultimoSync)}`:"Nunca sincronizado",
      pluggyEm?`Banco lido ${tempoRelativo(pluggyEm)}`:null].filter(Boolean),
  };

  // ── O mês contado: o que as telas Mês, Pagar e Futuro leem ────────────────
  const ck=calcChecklist();
  const progressoEU=progressoDaPessoa(secoesDaPessoa(ck,EU,mesRef),pagoDoMes);
  const encerrados=encerradosDe(ajustes);
  // O antes, o agora e o depois, ancorado em hoje (tela Futuro e o cartão da
  // tela Mês). São 13 meses de conta: só roda nas telas que a mostram.
  const hj=new Date();
  const linhaTempo=tela==="futuro"||tela==="mes"?linhaDoTempo({
    hojeISO:`${mesKey(hj.getFullYear(),hj.getMonth())}-${String(hj.getDate()).padStart(2,"0")}`,
    agora:mesAtualKey(ofCartoes),antes:4,depois:8,pessoa:EU,dadosDe:getMes,transacoes:ofTransacoes,
    ajustes,dict,cartoes:ofCartoes,metas,encerrados,pago}):null;
  const futuros=linhaTempo?linhaTempo.meses.filter(m=>m.fase==="depois"&&m.mesRef>mesRef):[];
  /** Encerrar (ou desfazer, com mês vazio) a projeção de um recorrente. */
  const encerrarRecorrente=(r,mes)=>setAjuste("REC",r.chave,{mesRefOverride:mes});
  // A reserva: cofrinhos por caixa, a evolução e o que foi aplicado no mês do app.
  const periodoMes=periodoDoMes(mesRef,diaDoCartao(ofCartoes,"vencimento"));
  const reserva={
    ...caixasDe(ofInvest,ajustes,metasVigentes(metas,mesRef).metas),
    temDados:ofInvest.length>0,
    evolucao:evolucaoCaixas(ofInvestHist,ajustes),
    mov:movimentosDoPeriodo(ofInvestMov,ajustes,periodoMes.ini,periodoMes.fim),
    periodo:periodoMes,
    aportePlanejado:mesPlano.aporte?mesPlano.aporte.planejado:null,
    metaReserva:mesPlano.metaReserva,
    investErro:String(ofStatus.invest_erro||""),
  };
  const definirCaixa=(id,nome)=>setAjuste("INV",id,{apelido:nome});
  const salvarCarteiras=lista=>{setCarteiras(lista);syncCarteiras(lista);};
  const salvarPatManual=lista=>{setPatManual(lista);syncPatManual(lista);};
  // O patrimônio inteiro (E3-H2): CDBs por caixa + carteiras + o lançado à mão.
  const crInfo=carteirasCripto(carteiras,crPosicoes,ajustes);
  const patrimonio=patrimonioDe(reserva,crInfo,patManual,metasVigentes(metas,mesRef).metas);
  const alocacao=alocacaoDe(patrimonio,crInfo,ajustes,metasVigentes(metas,mesRef));
  const ignorarToken=(chave,val)=>setAjuste("TOKEN",chave,{ignorada:val});
  const modoToken=(chave,modo)=>setAjuste("TOKEN",chave,{classificacao:modo});
  const hBanco=horasDesde(pluggyEm);
  const pendencias=pendenciasDoMes({
    erroSync,faturasPendentes,divergentes:divergentesBanco,
    bancoLido:hBanco!==null&&hBanco>=24?tempoRelativo(pluggyEm):"",
    revisar:paraRevisar.length,semDonoValor:ck.valorSemDono,
    estouros:mesPlano.estouros,semCategoria:mesPlano.semCategoria,
    aReceber:ck.aReceber.filter(x=>!x.recebido),faturaAberta:checklistEmAberto,
    semCaixa:{n:reserva.semCaixa.length,valor:reserva.totalSemCaixa},
    investErro:reserva.investErro,
  });
  const irPara=id=>{setTela(id);window.scrollTo(0,0);};
  // Do Plano para os lançamentos que formam um grupo ou uma categoria: a sua
  // parte, saídas, mês inteiro. Zera o resto do filtro para a lista bater com o
  // número que se clicou.
  const filtrarLanc=x=>{
    setLancFiltro(f=>({...f,saida:"saidas",origem:"todas",status:"todos",dono:EU,
      cat:x.cat||"",grupo:x.grupo||"",q:"",ignoradas:false,pagamentos:false}));
    irPara("lanc");
  };
  /** Ir de uma pendência ou atalho para onde ela se resolve. */
  const irParaAlvo=ir=>{
    if(ir==="conexao"||ir==="categorias"||ir==="cartoes"||ir==="caixas"||ir==="carteiras"||ir==="planoCad"){
      setCadVista(ir==="planoCad"?"plano":ir); irPara("cad"); return;
    }
    irPara(ir);
  };

  // ── Lançamentos: uma lista só do mês ─────────────────────────────────────
  const lancamentos=unirLancamentos({fechada:ofFechadaTudo,aberta:ofAbertaTudo,
    legado:faturaLegado,manual,contas,invest,dict,pessoa:EU});
  const lancAberto=lancEdit?lancamentos.find(l=>l.k===lancEdit)||null:null;
  // Total de cada fatura no topo da lista e se ele bate com o banco: o que antes
  // era a barra do Open Finance em cima da Fatura.
  const faturasResumo=cartoesDoMes.map(c=>{
    const fech=ofFechadaTudo.filter(t=>t.accountId===c.accountId);
    const nome=nomeCartao(c.accountId,ofCartoes,ajustes);
    if(fech.length===0)
      return{nome,total:totalFatura(ofAbertaTudo.filter(t=>t.accountId===c.accountId)),ok:false,aviso:false,status:"em aberto"};
    const conc=conciliacao.find(x=>x.accountId===c.accountId);
    const pend=faturasPendentes.some(x=>x.accountId===c.accountId);
    const ok=!!conc&&Math.abs(conc.dif)<0.01;
    const status=ok?"confere com o banco"
      :conc?`difere ${fmtBRL(Math.abs(conc.dif))} do banco`
      :pend?"incompleta":"fechada";
    return{nome,total:totalFatura(fech),ok,aviso:!ok&&(!!conc||pend),status};
  });

  // ── Tela de login ─────────────────────────────────────────────────────────
  if(authStatus!=="ok"){
    return(
      <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"system-ui,sans-serif",padding:16}}>
        <div style={{background:C.surface,border:`1px solid ${C.border}`,borderRadius:20,padding:"2.5rem 2rem",maxWidth:380,width:"100%",textAlign:"center",boxShadow:"0 18px 50px rgba(0,0,0,0.5)"}}>
          <div style={{width:56,height:56,borderRadius:16,background:C.teal50,border:`1px solid ${C.teal100}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:26,margin:"0 auto 16px"}}>📊</div>
          <h2 style={{fontSize:"var(--fs-title)",fontWeight:700,margin:"0 0 6px",color:C.text}}>Gestão Financeira</h2>
          <p style={{fontSize:"var(--fs-body)",color:C.textMuted,margin:"0 0 24px"}}>Caulin &amp; Luanna</p>
          <p style={{fontSize:"var(--fs-body)",color:C.textDim,marginBottom:24,lineHeight:1.6}}>Conecte sua conta Google para carregar e salvar os dados automaticamente na planilha.</p>
          {authStatus==="error"&&<p style={{fontSize:"var(--fs-small)",color:C.red600,marginBottom:12,background:C.red50,border:`1px solid ${C.red100}`,padding:"8px 12px",borderRadius:8}}>Erro ao conectar. Tente novamente.</p>}
          <button className="gf-btn" onClick={handleLogin} disabled={authStatus==="loading"} style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:C.teal600,color:"#06231C",cursor:authStatus==="loading"?"wait":"pointer",fontSize:"var(--fs-lead)",fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
            {authStatus==="loading"?"Conectando...":"🔑 Entrar com Google"}
          </button>
        </div>
      </div>
    );
  }

  // ── App principal ─────────────────────────────────────────────────────────
  const secao=secaoDe(tela);
  return(
    <div style={{minHeight:"100vh",background:C.bg,fontFamily:"system-ui,sans-serif",color:C.text}}>

      {MODO_LOCAL&&(
        <div className="bg-gf-amber-50 px-3 py-1 text-center text-meta font-bold text-gf-amber-600">
          MODO LOCAL · dados de docs/privado/snapshot.json · nada é gravado na planilha
        </div>
      )}
      <div className="flex">
      <BarraLateral tela={tela} onTela={irPara} revisar={paraRevisar.length}
        confianca={confianca} onConexao={()=>irParaAlvo("conexao")}/>
      <div className="min-w-0 flex-1">
      {/* Topo: no desktop, a seção e a pergunta que ela responde; no celular, a
          marca. Nos dois, o mês e o estado da gravação. */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-gf-border-soft bg-gf-surface/95 px-3 backdrop-blur-md md:h-[68px] md:border-gf-border-soft md:bg-gf-bg/95 md:px-8">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gf-teal-50 text-small font-bold text-gf-teal-600 md:hidden">R$</span>
        <div className="hidden min-w-0 leading-tight md:block">
          <div className="text-lead font-bold text-gf-text">{secao.l}</div>
          <div className="truncate text-small text-gf-text-dim">{secao.q}</div>
        </div>
        {syncStatus&&(
          // syncFalhou cobre "erro ao..." e as mensagens com ⚠️. Antes olhava so'
          // o prefixo "erro" e uma falha de gravação aparecia em verde.
          <span className={cn("min-w-0 truncate rounded-full border px-2.5 py-[3px] text-meta",
            syncFalhou
              ?"border-gf-red-100 bg-gf-red-50 text-gf-red-600"
              :"border-gf-teal-100 bg-gf-teal-50 text-gf-teal-600")}>{syncStatus}</span>
        )}
        <span className="flex-1"/>

        {/* Seletor de mês: setas + rótulo clicável. Some no Futuro, que se ancora
            em hoje e tem a própria escolha de mês. */}
        <div className={cn("flex shrink-0 items-center rounded-xl border border-gf-border bg-gf-surface p-0.5",
          tela==="futuro"&&"hidden")}>
          <button className="gf-btn grid size-8 place-items-center rounded-lg text-gf-text-dim"
            title="Mês anterior" aria-label="Mês anterior" onClick={()=>setMesRef(mesAnterior(mesRef))}>
            <ChevronLeft className="size-4"/>
          </button>
          <button className="gf-btn min-w-[92px] rounded-lg px-1 py-1.5 text-body font-semibold tracking-wide text-gf-text md:min-w-[150px]"
            onClick={()=>setShowMeses(true)} title="Escolher mês">
            {isMobile?mesLabelCurto(mesRef):mesLabel(mesRef)}
          </button>
          <button className="gf-btn grid size-8 place-items-center rounded-lg text-gf-text-dim"
            title="Próximo mês" aria-label="Próximo mês" onClick={()=>setMesRef(mesProximo(mesRef))}>
            <ChevronRight className="size-4"/>
          </button>
        </div>

        {/* Cadastros não cabe na barra de baixo (7 alvos em 390px) e vira ícone. */}
        <button onClick={()=>irPara("cad")} title="Cadastros" aria-label="Cadastros"
          className={cn("gf-btn grid size-9 shrink-0 place-items-center rounded-xl border md:hidden",
            tela==="cad"
              ?"border-gf-teal-100 bg-gf-teal-50 text-gf-teal-600"
              :"border-gf-border bg-gf-surface-alt text-gf-text-dim")}>
          <SlidersHorizontal className="size-[18px]"/>
        </button>
      </header>

      {showMeses&&(
        <PainelResponsivo isMobile={isMobile} titulo="Escolher mês" onClose={()=>setShowMeses(false)}>
          <Btn small onClick={()=>{setMesRef(mesAtualKey(ofCartoes));setShowMeses(false);}}
            style={{marginBottom:12,minHeight:44}}>📅 Ir para o mês atual</Btn>
          {anosComDados.length===0&&<p style={{fontSize:"var(--fs-body)",color:C.textDim}}>Nenhum mês com dados ainda.</p>}
          {anosComDados.map(ano=>(
            <div key={ano} style={{marginBottom:12}}>
              <SectionLabel>{ano}</SectionLabel>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1.5">
                {MESES.map((nome,i)=>{
                  const k=mesKey(ano,i);
                  const tem=mesesComDados.includes(k);
                  const ativo=k===mesRef;
                  if(!tem&&!ativo) return null;
                  return(
                    <button key={k} onClick={()=>{setMesRef(k);setShowMeses(false);}} title={nome}
                      className={cn("gf-btn min-h-[44px] rounded-lg border text-meta uppercase",
                        ativo
                          ?"border-gf-teal-100 bg-gf-teal-50 font-bold text-gf-teal-600"
                          :"border-gf-border bg-gf-surface-alt font-medium text-gf-text-dim")}>
                      {nome.substring(0,3)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </PainelResponsivo>
      )}

      {confirmar&&<ConfirmModal {...confirmar} onClose={()=>setConfirmar(null)}/>}

      {/* O padding inferior no mobile precisa vencer a barra fixa (56px) mais a
          safe area do iPhone, senao a ultima linha de cada tela fica embaixo dela. */}
      <div className="mx-auto max-w-[1160px] px-3 pt-4 pb-[calc(env(safe-area-inset-bottom)+84px)] md:px-8 md:pt-4 md:pb-10">

        {/* No celular o topo não tem espaço para o título: ele vem aqui. */}
        <div className="mb-3 leading-tight md:hidden">
          <div className="text-lead font-bold text-gf-text">{secao.l}</div>
          <div className="text-small text-gf-text-dim">{secao.q}</div>
        </div>

        {tela==="mes"&&(
          <TelaMes mesRef={mesRef} plano={mesPlano} progresso={progressoEU} pendencias={pendencias}
            futuros={futuros} confianca={confianca} reserva={reserva} onIr={irParaAlvo}/>
        )}

        {tela==="plano"&&(
          <TelaPlano mesRef={mesRef} plano={mesPlano} serie={seriePlano} metas={metas} onIr={irParaAlvo}
            onFiltrar={filtrarLanc}/>
        )}

        {/* LANÇAMENTOS — fatura, contas, entradas, investimentos e manuais numa lista só. */}
        {tela==="lanc"&&(
          <TelaLancamentos linhas={lancamentos} filtro={lancFiltro} setFiltro={setLancFiltro}
            sort={sortLanc} toggleSort={toggleLanc} definirSort={definirLanc} isMobile={isMobile}
            rascunho={rascunho} setRascunho={setRascunho} pessoas={pessoas}
            onAprender={aprender} onIgnorar={l=>ignorarOF(l.ref,true)}
            onAbrir={setLancEdit} onLancar={()=>setShowLancar(true)} faturas={faturasResumo}/>
        )}
        {showLancar&&(
          <PainelResponsivo isMobile={isMobile} onClose={()=>setShowLancar(false)}
            titulo="Lançar" descricao={`O que entra em ${mesLabel(mesRef)}`}>
            <div className="grid grid-cols-1 gap-2">
              {[
                ["conta","Conta do mês","Aluguel, luz, internet, mercado… o que não passa no cartão"],
                ["entrada","Entrada","Salário, devolução, qualquer dinheiro que chega"],
                ["invest","Investimento","Aporte do mês"],
                ["manual","Compra em cartão sem conexão","Cartão que não está no Open Finance"],
              ].map(([k,t,d])=>(
                <button key={k} onClick={()=>novoLancamento(k)}
                  className="gf-btn flex min-h-12 flex-col items-start gap-0.5 rounded-xl border border-gf-border bg-gf-surface-alt px-3.5 py-2.5 text-left hover:border-gf-teal-100">
                  <b className="text-body text-gf-text">{t}</b>
                  <span className="text-small text-gf-text-dim">{d}</span>
                </button>
              ))}
              <button onClick={()=>{setShowLancar(false);setShowCopy(true);}}
                className="gf-btn flex min-h-12 flex-col items-start gap-0.5 rounded-xl border border-dashed border-gf-border px-3.5 py-2.5 text-left hover:border-gf-teal-100">
                <b className="text-body text-gf-text">Copiar do mês anterior</b>
                <span className="text-small text-gf-text-dim">Escolhe item a item o que repetir</span>
              </button>
            </div>
          </PainelResponsivo>
        )}
        {showCopy&&<Modal onClose={()=>setShowCopy(false)}><CopyMesModal dadosMes={dadosMes} mesRef={mesRef} onClose={()=>setShowCopy(false)} onImport={handleCopyImport}/></Modal>}
        {lancAberto&&(
          <PainelResponsivo isMobile={isMobile} onClose={()=>setLancEdit(null)}
            titulo={lancAberto.texto||"(sem descrição)"} descricao={lancAberto.origemRotulo}>
            <EditorLancamento l={lancAberto} pessoas={pessoas} dict={dict} isMobile={isMobile}
              a={{updOF,updF,updM,updC,updI,rmF,rmM,rmC,rmI,ignorarOF,aprender,categorizar,
                  // No celular o editor é uma gaveta do Radix, que bloqueia clique fora
                  // dela: a confirmação por cima não receberia o toque. Fecha antes.
                  confirmar:o=>{ if(isMobile) setLancEdit(null);
                    setConfirmar({...o,onConfirm:()=>{o.onConfirm();setLancEdit(null);}}); }}}/>
          </PainelResponsivo>
        )}

        {tela==="futuro"&&(
          <TelaFuturo linha={linhaTempo} isMobile={isMobile} onIr={irParaAlvo}
            fech={diaDoCartao(ofCartoes,"fechamento")} venc={diaDoCartao(ofCartoes,"vencimento")}
            onEncerrar={encerrarRecorrente}/>
        )}

        {/* Investimentos: por enquanto só a reserva (cofrinhos por caixa). O
            resto dos investimentos entra aqui depois. */}
        {tela==="invest"&&(
          <TelaInvest patrimonio={patrimonio} cr={crInfo} precos={crPrecos} hist={crHist} carteiras={carteiras}
            ajustes={ajustes} reserva={reserva} manual={patManual} onManual={salvarPatManual}
            status={ofStatus} onIr={irParaAlvo} isMobile={isMobile} alocacao={alocacao}
            aporte={metasVigentes(metas,mesRef).aporte} mercado={mercado} mov={crMov}/>
        )}

        {/* CADASTROS — o que muda devagar: plano, categorias, pessoas, cartões e a conexão. */}
        {tela==="cad"&&(
          <div className="mb-4 flex flex-wrap gap-1.5">
            {[["plano","Plano"],["categorias","Categorias e dicionário"],["pessoas","Pessoas"],["caixas","Caixas"],["carteiras","Carteiras"],["cartoes","Cartões"],["avisos","Avisos"],["conexao","Conexão"]].map(([k,l])=>(
              <Chip key={k} on={cadVista===k} onClick={()=>setCadVista(k)}>{l}</Chip>
            ))}
          </div>
        )}
        {tela==="cad"&&(cadVista==="plano"||cadVista==="categorias"||cadVista==="pessoas")&&(
          <PainelConfig secao={cadVista} dict={dict} onDict={salvarDict}
            pessoas={pessoas} onPessoas={salvarPessoas}
            usoDoDict={usoDoDict} isMobile={isMobile}
            cobertura={cobertura} mesRef={mesRef} onCategorizar={categorizar}
            metas={metas} onMetas={salvarMetas} onConfirmar={setConfirmar}
            nomesCaixas={patrimonio.caixas.map(c=>c.nome).filter(n=>n!==SEM_CAIXA)}/>
        )}
        {tela==="cad"&&cadVista==="caixas"&&(
          <CadCaixas invest={ofInvest} ajustes={ajustes} metasVig={metasVigentes(metas,mesRef).metas}
            onCaixa={definirCaixa} isMobile={isMobile}/>
        )}
        {tela==="cad"&&cadVista==="carteiras"&&(
          <CadCarteiras carteiras={carteiras} posicoes={crPosicoes} ajustes={ajustes} status={ofStatus}
            nomesCaixas={caixasDe(ofInvest,ajustes,{}).caixas.map(c=>c.nome)}
            onCarteiras={salvarCarteiras} onIgnorar={ignorarToken} onModoToken={modoToken}
            onPedirSync={pedirSync} pedindoSync={pedindoSync} onConfirmar={setConfirmar} isMobile={isMobile}/>
        )}
        {tela==="cad"&&cadVista==="avisos"&&(
          <CadAvisos metas={metas} onMetas={salvarMetas} mesRef={mesRef} status={ofStatus} avisos={tgAvisos}
            ajustes={ajustes} isMobile={isMobile}/>
        )}
        {tela==="cad"&&cadVista==="cartoes"&&(
          <div className={cn(CARTAO_E2,"max-w-[720px]")}>
            <div className="text-strong font-semibold">Cartões</div>
            <div className="text-small text-gf-text-dim">
              Os do Open Finance entram sozinhos. O apelido é seu e aparece no lugar do nome do banco.
            </div>
            {ofCartoes.length===0&&<p className="mt-3 mb-0 text-small text-gf-text-muted">Nenhum cartão sincronizado ainda.</p>}
            {ofCartoes.map(c=>(
              <div key={c.accountId} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gf-border-soft py-3 last:border-b-0">
                <div className="min-w-0 flex-1 basis-52">
                  <div className="text-body font-medium">{c.nome}{c.ultimos&&<span className="font-normal text-gf-text-muted"> · final {c.ultimos}</span>}</div>
                  <div className="text-meta text-gf-text-muted">
                    {[c.limite>0?`limite ${fmtBRL(c.limite)}`:"",c.fechamento?`fecha dia ${c.fechamento}`:"",c.vencimento?`vence dia ${c.vencimento}`:""].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <input value={ajustes[chaveAjuste("CARTAO",c.accountId)]?.apelido||""}
                  onChange={e=>renomearCartao(c.accountId,e.target.value)} aria-label={`Apelido de ${c.nome}`}
                  placeholder="Apelido (ex.: Black do Caulin)" style={{...(isMobile?inpM:inp),maxWidth:isMobile?undefined:260}}/>
              </div>
            ))}
            <p className="mt-3 mb-0 text-meta text-gf-text-muted">
              Cartão sem conexão é lançado à mão: Lançamentos › + Lançar › Compra em cartão sem conexão.
            </p>
          </div>
        )}
        {tela==="cad"&&cadVista==="conexao"&&(
          <>
            <div className={cn(CARTAO_E2,"mb-3.5")}>
              <div className="text-strong font-semibold">Conexão com o banco</div>
              <div className="text-small text-gf-text-dim">Três saltos até o número chegar aqui. Os dois últimos são automáticos.</div>
              <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
                {[
                  {t:"Banco → Pluggy",s:pluggyEm?`O Pluggy leu o banco ${tempoRelativo(pluggyEm)}`:"Sem registro",
                    ok:hBanco!==null&&hBanco<24,nota:"Sozinho, 1× por dia de madrugada. Para forçar: Atualizar no Passport."},
                  {t:"Pluggy → planilha",s:ultimoSync?`Sincronizado ${tempoRelativo(ultimoSync)}`:"Nunca sincronizado",
                    ok:!erroSync&&horasDesde(ultimoSync)!==null&&horasDesde(ultimoSync)<12,nota:"O Pluggy avisa quando lê o banco; o sync roda em até 5 min."},
                  {t:"Planilha → app",s:"Automático",ok:true,nota:"O app relê ao voltar para a aba e a cada 2 min."},
                ].map(p=>(
                  <div key={p.t} className="min-w-0 rounded-[11px] border border-gf-border-soft p-3">
                    <div className={cn("flex items-center gap-1.5 text-small font-semibold",p.ok?"text-gf-green-600":"text-gf-amber-600")}>
                      {p.ok?<Check className="size-3.5"/>:<TriangleAlert className="size-3.5"/>}{p.t}
                    </div>
                    <div className="mt-1 text-small">{p.s}</div>
                    <div className="mt-0.5 text-meta text-gf-text-muted">{p.nota}</div>
                  </div>
                ))}
              </div>
              {conexoes.length>0&&(
                <p className="mt-3 mb-0 text-small text-gf-text-dim">
                  Para buscar as compras de hoje:{" "}
                  {conexoes.map(it=>(
                    <a key={it.itemId} href={linkMeuPluggy(it.itemId)} target="_blank" rel="noreferrer"
                      className="text-gf-teal-600">atualizar {it.nome} no Pluggy Passport ↗</a>
                  ))}. O app recebe sozinho em alguns minutos.
                </p>
              )}
            </div>
            <BarraOpenFinance
              temOF={temOF} ultimoSync={ultimoSync} pluggyEm={pluggyEm} erroSync={erroSync}
              conexoes={conexoes}
              conciliacao={conciliacao} faturasPendentes={faturasPendentes} pedindoSync={pedindoSync}
              onAtualizar={pedirSync} onCartoes={()=>setCadVista("cartoes")}
              isMobile={isMobile}/>
          </>
        )}

        {/* CHECKLIST */}
        {tela==="pagar"&&(()=>{
          const{contasList,invList,cartaoList,semDono,valorSemDono,aReceber,saldo}=ck;
          // Seções e progresso saem das MESMAS funções da tela Mês: o "8 de 12
          // pagos" de lá não pode discordar do daqui.
          const secoesDe=pessoa=>secoesDaPessoa(ck,pessoa,mesRef);
          const progressoDe=pessoa=>progressoDaPessoa(secoesDe(pessoa),pagoDoMes);
          /** Abre o detalhamento. Sem `pessoa`, mostra o valor cheio do casal. */
          const abrir=(title,rows,pessoa)=>setModal({title,rows,pessoa});
          const todosItens=[...contasList,...invList,...cartaoList];
          const pagosDe=pessoa=>todosItens.filter(r=>
            estaPago(r.secao,r)&&vPessoa(r.valor,r.dono,pessoa)>0);
          const corDe=pessoa=>pessoa===CASAL[0]?C.teal600:C.purple600;

          // Marcar o grupo (Fixos/Parcelados/Variáveis) marca cada linha por
          // trás: é o que alimenta `estaPago` e, por ele, o "Na mão".
          const alternarGrupo=i=>{
            const novo=!pagoDoMes[i.chave];
            alternarPago(mesRef,i.chave,novo);
            i.rows.forEach(r=>alternarPago(mesRef,chavePago(mesRef,"CARTAO",r),novo));
          };

          /**
           * Linha do checklist. O <label> envolve o checkbox, então tocar em
           * qualquer ponto do rótulo alterna — o alvo é a faixa inteira, não a
           * caixinha. O grupo do cartão abre os itens NO LUGAR (seta à
           * direita), em vez de um modal por cima.
           */
          const linha=(i,pessoa)=>{
            const isPago=!!pagoDoMes[i.chave];
            const aberto=!!gruposAbertos[i.chave];
            return(
              <div key={i.chave} className="border-t border-gf-border-soft">
                <div className="flex items-center gap-1">
                  <label className="flex min-h-[44px] flex-1 cursor-pointer items-center gap-2.5 py-1.5 select-none">
                    <input type="checkbox" checked={isPago}
                      onChange={i.rows?()=>alternarGrupo(i):()=>alternarPago(mesRef,i.chave,!isPago)}
                      className="size-[18px] shrink-0 cursor-pointer" style={{accentColor:corDe(pessoa)}}/>
                    <span className={cn("min-w-0 flex-1 text-body leading-snug",
                      isPago?"text-gf-text-muted line-through":"text-gf-text")}>
                      {i.label}
                      {i.sub&&<span className="ml-1.5 text-meta text-gf-text-muted">{i.sub}</span>}
                      {i.rows&&<span className="ml-1.5 text-meta text-gf-text-muted">
                        {i.rows.length} {i.rows.length===1?"item":"itens"}</span>}
                    </span>
                    <span className={cn("shrink-0 text-body font-semibold tabular-nums",
                      isPago?"text-gf-text-muted":"text-gf-text")}>{fmtBRL(i.valor)}</span>
                  </label>
                  {i.rows&&(
                    <button onClick={()=>setGruposAbertos(a=>({...a,[i.chave]:!a[i.chave]}))}
                      aria-expanded={aberto} aria-label={(aberto?"Esconder":"Ver")+" os itens de "+i.label}
                      className="gf-btn grid size-9 shrink-0 place-items-center rounded-lg text-gf-text-muted">
                      <ChevronDown className={cn("size-4 transition-transform",aberto&&"rotate-180")}/>
                    </button>
                  )}
                </div>
                {i.rows&&aberto&&(
                  <div className="pb-2 pl-7">
                    {[...i.rows].sort((a,b)=>vPessoa(b.valor,b.dono,pessoa)-vPessoa(a.valor,a.dono,pessoa)).map(r=>(
                      <div key={r.id} className="flex items-center gap-2 py-0.5 text-meta text-gf-text-dim">
                        <span className="min-w-0 flex-1 truncate">
                          {r.nome||r.transacao||r.descricao}{r.parcela?" · "+r.parcela:""}
                        </span>
                        <span className="shrink-0 tabular-nums">{fmtBRL(vPessoa(r.valor,r.dono,pessoa))}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          };

          const painel=pessoa=>{
            const cor=corDe(pessoa);
            const secs=secoesDe(pessoa);
            const pr=progressoDe(pessoa);
            return(
              <div key={pessoa} className={cn(CARTAO_E2,"flex flex-col")}>
                <div className="flex items-center gap-2.5">
                  <span className="inline-block size-[11px] shrink-0 rounded-full" style={{background:cor}}/>
                  <b className="text-strong">{pessoa}</b>
                  <span className="flex-1"/>
                  <span className="text-small text-gf-text-dim">{pr.pagos} de {pr.total} pagos</span>
                </div>
                <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2.5">
                  <div className="text-title font-bold tabular-nums">{fmtBRL(pr.falta)}</div>
                  <div className="text-small text-gf-text-dim">falta pagar de {fmtBRL(pr.valorTotal)}</div>
                </div>
                <div className="mt-2 mb-1"><Trilho pct={pr.pct} cor={cor}/></div>

                {secs.map(sec=>{
                  const visiveis=sec.itens.filter(i=>!soPendentes||!pagoDoMes[i.chave]);
                  if(!visiveis.length) return null;
                  return(
                    <div key={sec.titulo}>
                      <Rotulo className="mt-3.5 mb-0.5">{sec.cartao?"Cartão · "+sec.titulo:sec.titulo}</Rotulo>
                      {visiveis.map(i=>linha(i,pessoa))}
                    </div>
                  );
                })}

                {secs.length===0&&<p className="mt-3 mb-0 text-small text-gf-text-dim">Nada a pagar para {pessoa} neste mês.</p>}
                {secs.length>0&&pr.total===pr.pagos&&(
                  <div className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-gf-green-600/25 bg-gf-green-600/8 px-3 py-2 text-small font-semibold text-gf-green-600">
                    <Check className="size-4"/>Tudo pago
                  </div>
                )}

                <div className="min-h-3 flex-1"/>
                <div className="border-t border-gf-border-soft pt-3">
                  {pessoa===CASAL[0]?(
                    // "Na mão" é pergunta do dia de pagar: renda menos o que já
                    // foi marcado. A SOBRA prevista mora na tela Mês — eram dois
                    // números parecidos lado a lado, e "Saldo" confundia os dois.
                    <button onClick={()=>abrir("Já pago — "+pessoa,pagosDe(pessoa),pessoa)}
                      className="gf-btn flex w-full items-center gap-2 rounded text-left text-small">
                      <span className="flex-1 text-gf-text-dim">Na mão agora <span className="text-gf-text-muted">(renda − o que já pagou)</span></span>
                      <b className={cn("tabular-nums",saldo[pessoa]>=0?"text-gf-green-600":"text-gf-red-600")}>{fmtBRL(saldo[pessoa])}</b>
                    </button>
                  ):(
                    <div className="text-small">
                      <div className="flex items-center gap-2">
                        <span className="flex-1 text-gf-text-dim">Parte dela no mês <span className="text-gf-text-muted">(o que ela transfere)</span></span>
                        <b className="tabular-nums">{fmtBRL(pr.valorTotal)}</b>
                      </div>
                      {ck.rendaAutoLuanna&&(
                        <div className="mt-1 text-meta text-gf-text-muted">Entra como a renda dela no resumo, sem precisar lançar.</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          };

          /**
           * Terceiro não vira coluna: sai da conta do casal e aparece aqui. O
           * checkbox marca que ele já pagou: tira a cobrança das pendências da
           * tela Mês e marca "recebido" no resumo. O nome abre o detalhe.
           */
          const cardReceber=(
            <div className={CARTAO_E2}>
              <div className="mb-1.5 flex items-center gap-2">
                <Rotulo className="flex-1">A receber</Rotulo>
                {aReceber.length>0&&<span className="text-small text-gf-text-dim">
                  {aReceber.filter(x=>x.recebido).length} de {aReceber.length} recebidos</span>}
              </div>
              {aReceber.length===0
                ?<p className="m-0 text-small text-gf-text-dim">Ninguém deve nada neste mês.</p>
                :aReceber.map(pp=>(
                  <div key={pp.nome} className="flex items-center gap-1 border-t border-gf-border-soft first:border-t-0">
                    <label className="flex min-h-[44px] shrink-0 cursor-pointer items-center py-1.5 pr-1.5"
                      title={pp.recebido?"Desmarcar recebido":"Marcar como recebido"}>
                      <input type="checkbox" checked={pp.recebido}
                        onChange={()=>alternarPago(mesRef,pp.chave,!pp.recebido)}
                        aria-label={`${pp.nome} já pagou ${fmtBRL(pp.total)}`}
                        className="size-[18px] cursor-pointer" style={{accentColor:C.teal600}}/>
                    </label>
                    <button onClick={()=>abrir("A receber — "+pp.nome,pp.itens,pp.nome)}
                      className="gf-btn flex min-w-0 flex-1 items-start gap-2 rounded py-2 text-left">
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-body",pp.recebido?"text-gf-text-muted line-through":"text-gf-text")}>{pp.nome}</span>
                        <span className="block truncate text-meta text-gf-text-dim">
                          {pp.recebido?"recebido · ":""}{pp.itens.map(i=>i.nome||i.transacao||i.descricao).filter(Boolean).join(", ")}
                        </span>
                      </span>
                      <b className={cn("shrink-0 text-body tabular-nums",pp.recebido&&"text-gf-text-muted")}>{fmtBRL(pp.total)}</b>
                    </button>
                  </div>
                ))}
            </div>
          );

          // Um resumo por pessoa: cada uma recebe só o que lhe cabe, com os
          // itens já divididos. O resumo conjunto virava um texto que ninguém
          // conseguia usar para pagar as próprias contas.
          const cardResumo=(
            <div className={CARTAO_E2}>
              <Rotulo className="mb-1.5">Mandar o resumo</Rotulo>
              <p className="mt-0 mb-2.5 text-small text-gf-text-dim">Cada pessoa recebe só a parte dela, item por item, pronto para colar no WhatsApp.</p>
              <div className="grid grid-cols-2 gap-2">
                {[...CASAL].reverse().map(pessoa=>{
                  const eu=copied===pessoa;
                  const acc=pessoa===CASAL[0]?ACCENTS.teal:ACCENTS.purple;
                  return(
                    <button key={pessoa}
                      className="gf-btn flex min-h-11 items-center justify-center gap-2 rounded-xl border text-small font-bold"
                      style={eu
                        ?{borderColor:C.green100,background:C.green50,color:C.green600}
                        :{borderColor:acc.border,background:acc.bg,color:acc.color}}
                      onClick={()=>{
                        navigator.clipboard.writeText(
                          resumoWhatsApp(pessoa,ck,mesRef,vPessoa)
                        ).then(()=>{setCopied(pessoa);setTimeout(()=>setCopied(""),2000);});
                      }}>
                      {eu?<><Check className="size-4"/>Copiado</>:<><Copy className="size-4"/>Resumo {pessoa===CASAL[0]?"do":"da"} {pessoa}</>}
                    </button>
                  );
                })}
              </div>
            </div>
          );

          return(
            <div>
              {modal&&(()=>{
                // Sem `pessoa`, o modal é a visão do casal: mostra o valor
                // cheio e de quem é. Com `pessoa`, mostra só a parte dela.
                const parte=r=>modal.pessoa?vPessoa(r.valor,r.dono,modal.pessoa):r.valor;
                const linhas=[...modal.rows].sort((a,b)=>parte(b)-parte(a));
                return(
                  <PainelResponsivo isMobile={isMobile} wide onClose={()=>setModal(null)}
                    titulo={modal.title}
                    descricao={linhas.length+" lançamento"+(linhas.length===1?"":"s")+
                      (modal.pessoa
                        ?" · valores já divididos, só a parte de "+modal.pessoa
                        :" · valor cheio do lançamento")}>
                    {linhas.length===0&&<EmptyState icon="🔍">Nada aqui neste mês.</EmptyState>}
                    {linhas.map(r=>(
                      <div key={r.id} className="flex justify-between gap-2.5 border-t border-gf-border-soft py-2 text-body">
                        <span className="min-w-0 flex-1 text-gf-text">
                          {r.nome||r.transacao||r.descricao}
                          {r.parcela?" "+r.parcela:""}
                          {r.obs&&<span className="ml-1.5 text-gf-text-muted">— {r.obs}</span>}
                          {/* Sem pessoa fixada, quem paga é informação que falta. */}
                          {!modal.pessoa&&r.dono&&(
                            <span className="ml-1.5 text-meta text-gf-text-muted">
                              · {rotuloDono(r.dono)}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-gf-text">{fmtBRL(parte(r))}</span>
                      </div>
                    ))}
                    {linhas.length>0&&(
                      <div className="mt-1.5 flex justify-between border-t-2 border-gf-teal-100 pt-2.5 text-body font-bold text-gf-teal-600">
                        <span>Total</span>
                        <span className="tabular-nums">
                          {fmtBRL(linhas.reduce((a,r)=>a+parte(r),0))}
                        </span>
                      </div>
                    )}
                  </PainelResponsivo>
                );
              })()}

              {semDono.length>0&&(
                <button className="gf-btn mb-3 w-full rounded-xl border border-gf-amber-600/30 bg-gf-amber-600/10 p-3.5 text-left"
                  onClick={()=>irParaAlvo("lanc")}>
                  <div className="flex items-center gap-1.5 text-body font-semibold text-gf-amber-600">
                    <TriangleAlert className="size-4 shrink-0"/>
                    {semDono.length} lançamento{semDono.length===1?"":"s"} sem dono · {fmtBRL(valorSemDono)} fora da conta
                  </div>
                  <div className="mt-1 text-small leading-snug text-gf-amber-600 opacity-80">
                    Sem dono não dá para saber quem paga, então nada disso entra
                    nos valores abaixo. Toque para decidir em Lançamentos.
                  </div>
                </button>
              )}

              {checklistEmAberto&&(
                <div className="mb-3 rounded-xl border border-gf-amber-600/30 bg-gf-amber-600/10 px-3.5 py-3 text-small leading-snug text-gf-amber-600">
                  <strong>A fatura de {mesLabel(mesRef).toLowerCase()} ainda não fechou.</strong>{" "}
                  O cartão abaixo usa a fatura em aberto, então os valores podem
                  mudar até o fechamento. Marcar como pago já funciona.
                </div>
              )}

              <div className="mb-2.5 flex items-center justify-end gap-2">
                <button onClick={()=>setSoPendentes(v=>!v)} aria-pressed={soPendentes}
                  className={cn("gf-btn shrink-0 rounded-full border px-3 py-1.5 text-meta",
                    soPendentes
                      ?"border-gf-teal-100 bg-gf-teal-50 font-semibold text-gf-teal-600"
                      :"border-gf-border font-medium text-gf-text-muted")}>
                  {soPendentes?"✓ ":"+ "}só pendentes
                </button>
              </div>

              {/* No celular, uma pessoa por vez: empilhadas, achar a sua lista
                  custava rolar a lista inteira da outra. O seletor já mostra o
                  progresso das duas, então dá para comparar sem trocar. */}
              {isMobile&&(
                <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl border border-gf-border-soft bg-gf-surface p-1">
                  {CASAL.map(pp=>{
                    const ativo=checklistPessoa===pp;
                    const acc=pp===CASAL[0]?ACCENTS.teal:ACCENTS.purple;
                    const pr=progressoDe(pp);
                    return(
                      <button key={pp} onClick={()=>setChecklistPessoa(pp)}
                        className="gf-btn flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg leading-none"
                        style={ativo?{background:acc.bg,color:acc.color}:{color:C.textDim}}>
                        <span className={cn("text-body",ativo?"font-bold":"font-medium")}>{pp}</span>
                        <span className="text-micro tabular-nums opacity-70">{pr.pagos}/{pr.total} pagos</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* No desktop, uma pilha por pessoa: o "A receber" embaixo do
                  Caulin (é dele que terceiro cobra) e o resumo embaixo da
                  Luanna. Em duas linhas separadas, a coluna mais curta deixava
                  um buraco ao lado da mais comprida. */}
              {isMobile
                ?<div className="grid grid-cols-1 gap-3.5">
                  {painel(checklistPessoa)}{cardReceber}{cardResumo}
                </div>
                :<div className="grid grid-cols-2 gap-3.5">
                  {/* O painel de cada pessoa cresce até a coluna da outra, com o
                      rodapé ("Na mão" / "Parte dela") encostado embaixo: as duas
                      colunas terminam juntas. */}
                  <div className={cn(COLUNA,"[&>:first-child]:flex-1")}>{painel(CASAL[0])}{cardReceber}</div>
                  <div className={cn(COLUNA,"[&>:first-child]:flex-1")}>{painel(CASAL[1])}{cardResumo}</div>
                </div>}
            </div>
          );
        })()}
      </div>

      </div>
      </div>

      <BottomNav tela={tela} onTela={irPara} revisar={paraRevisar.length}/>
    </div>
  );
}