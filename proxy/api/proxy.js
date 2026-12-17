/* ═══════════════════════════════════════════════════════════
   SoulChat Proxy — Vercel Edge Function (plano grátis).
   Chaves ficam nas Environment Variables da Vercel (secretas).
   COTA DIÁRIA ALTA + DEGRADAÇÃO AUTOMÁTICA:
   - uso normal → até 30 req/min por IP
   - dia cheio (>50%) → aperta p/ 12/min · (>80%) → 6/min
   - cota esgotada (100%) → 429 "volta amanhã" pra todo mundo
   A cota zera à meia-noite UTC. Contagem por instância (best-
   effort; instâncias extras da Vercel têm cota própria).
   ═══════════════════════════════════════════════════════════ */
export const config = { runtime: 'edge' };

const SITE = 'https://lucsdevgg.github.io';
/* origem nova (rename 2026-12-16) + antiga durante a transição de páginas em cache;
   'null'/localhost/file = teste local do criador */
const ORIGENS_OK = [SITE, 'https://lucasgabrieldevgg.github.io'];
const MAX_BODY = 300000;
const CAP_DIA = 4000;   /* limite diário alto por instância */
const CAP_IP_DIA = 300; /* teto diário por IP (best-effort, por instância) */
const MAX_TOKENS = 2048; /* teto de saída por resposta, qualquer que seja o pedido */
const MAX_MSGS = 60;
const MAX_MSG_CHARS = 30000;
const MAX_TOTAL_CHARS = 200000;
/* Allowlist: só os modelos free que os apps do criador já usam
   (soulchat + coach + mentalista). Modelo fora da lista = 400,
   nunca repassado com a chave do criador. Pra liberar um modelo
   novo, adicione aqui E na FILA do app que vai usá-lo. */
const MODELOS_OK = {
  openrouter: [
    'google/gemma-4-26b-a4b-it:free',
    'inclusionai/ling-3.0-flash-vl:free',
    'nex-agi/nex-n2.5-mini:free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3-super-120b-a12b:free'
  ],
  nvidia: [
    'openai/gpt-oss-20b',
    'nvidia/nemotron-3-super-120b-a12b'
  ]
};

const UPSTREAM = {
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions'
};

/* contador do dia + anti-abuso por IP (memória da instância) */
let dia = '', usoDia = 0;
const hits = new Map();
const usoIpDia = new Map();
function novoDia(){ const d = new Date().toISOString().slice(0,10); if (d !== dia){ dia = d; usoDia = 0; hits.clear(); usoIpDia.clear(); } }
function limiteMinuto(){
  const p = usoDia / CAP_DIA;
  if (p >= 1) return 0;
  if (p > 0.8) return 6;
  if (p > 0.5) return 12;
  return 30;
}
function estourouMinuto(ip, lim){
  const agora = Date.now();
  const lista = (hits.get(ip) || []).filter(t => agora - t < 60000);
  lista.push(agora);
  hits.set(ip, lista);
  if (hits.size > 5000) hits.clear();
  return lista.length > lim;
}
function origemOk(o){
  if (!o) return false;
  if (o === 'null' || o.startsWith('file://')) return true;
  let u;
  try { u = new URL(o); } catch (e) { return false; }
  /* comparação exata de origem — startsWith aceitaria lucsdevgg.github.io.evil.com */
  if (ORIGENS_OK.includes(u.origin)) return true;
  return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && (u.protocol === 'http:' || u.protocol === 'https:');
}

export default async function handler(request) {
  const origemReq = request.headers.get('Origin') || request.headers.get('Referer') || '';
  const acao = origemOk(origemReq) ? (origemReq === 'null' ? 'null' : (origemReq.startsWith('file://') ? SITE : new URL(origemReq).origin)) : SITE;
  const cors = {
    'Access-Control-Allow-Origin': acao,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'X-Cota-Dia': ''
  };
  const comCota = (resp) => { resp.headers.set('X-Cota-Dia', usoDia + '/' + CAP_DIA); return resp; };
  const j = (o, s) => comCota(new Response(JSON.stringify(o), { status: s, headers: Object.assign({}, cors, { 'Content-Type': 'application/json' }) }));

  if (request.method === 'OPTIONS') return comCota(new Response(null, { status: 204, headers: cors }));
  if (request.method !== 'POST') return j({ erro: 'método não permitido' }, 405);

  novoDia();

  /* só o site do criador (e testes locais dele) usam o proxy */
  const origem = request.headers.get('Origin') || request.headers.get('Referer') || '';
  if (!origemOk(origem)) return j({ erro: 'origem não autorizada' }, 403);

  /* cota diária + degradação automática conforme o dia enche */
  if (usoDia >= CAP_DIA) return j({ erro: 'cota diária do proxy esgotada — volta amanhã (ou use sua própria chave no ⚙️)' }, 429);
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0] || request.headers.get('x-real-ip') || 'anon';
  const lim = limiteMinuto();
  if (estourouMinuto(ip, lim)) return j({ erro: 'muitas requisições — espera um pouco' }, 429);
  if ((usoIpDia.get(ip) || 0) >= CAP_IP_DIA) return j({ erro: 'limite diário por IP atingido — volta amanhã (ou use sua própria chave no ⚙️)' }, 429);
  /* usoDia/usoIpDia só contam depois da validação (pedido recusado não gasta cota) */
  const contarUso = () => { usoDia++; usoIpDia.set(ip, (usoIpDia.get(ip) || 0) + 1); if (usoIpDia.size > 5000) usoIpDia.clear(); };

  /* tamanho conferido no corpo real, não só no header (que pode faltar) */
  const bruto = await request.text();
  if (bruto.length > MAX_BODY) return j({ erro: 'pedido grande demais' }, 413);
  let body;
  try { body = JSON.parse(bruto); } catch (e) { return j({ erro: 'json inválido' }, 400); }
  const { provider, model, messages } = body || {};

  /* ═══ modo busca (grátis, sem chave): OpenAlex — ciência real ═══
     Mesma fila/cota/origem do resto. Resposta: {resultados:[{t,u,s}]} */
  if (body.acao === 'busca') {
    const q = String(body.q || '').slice(0, 300).trim();
    if (!q) return j({ erro: 'sem consulta' }, 400);
    contarUso();
    try {
      const u = 'https://api.openalex.org/works?filter=title.search:' + encodeURIComponent(q) +
        '&per-page=4&select=title,doi,publication_year,cited_by_count,primary_location&mailto=app-semeador@proton.me';
      const r = await fetch(u, { signal: AbortSignal.timeout(9000) });
      const d = await r.json();
      const resultados = (d.results || []).map(w => ({
        t: String(w.title || '').slice(0, 140),
        u: (w.doi && /^https?:/.test(w.doi)) ? w.doi.slice(0, 300) : (w.primary_location && w.primary_location.landing_page_url) || '',
        s: (w.publication_year || '?') + ' · citado ' + (w.cited_by_count || 0) + '×'
      })).filter(x => x.t && x.u);
      return j({ resultados });
    } catch (e) {
      return j({ resultados: [], erro: 'busca indisponível agora' });
    }
  }

  if (!UPSTREAM[provider] || !Array.isArray(messages) || !messages.length || messages.length > MAX_MSGS)
    return j({ erro: 'pedido malformado' }, 400);

  /* allowlist de modelos: sem modelo = padrão free; fora da lista = recusado */
  const modelo = model || MODELOS_OK[provider][0];
  if (!MODELOS_OK[provider].includes(modelo))
    return j({ erro: 'modelo não permitido neste proxy' }, 400);

  /* mensagens validadas e limitadas (papel, tamanho por msg e total) */
  let totalChars = 0;
  for (const m of messages) {
    if (!m || !['system', 'user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || m.content.length > MAX_MSG_CHARS)
      return j({ erro: 'mensagem inválida ou grande demais' }, 400);
    totalChars += m.content.length;
    if (totalChars > MAX_TOTAL_CHARS) return j({ erro: 'conversa grande demais' }, 413);
  }

  /* teto de tokens: pedido pode pedir menos, nunca mais que MAX_TOKENS */
  const pedidos = Math.floor(+body.max_tokens);
  const maxTokens = pedidos > 0 ? Math.min(pedidos, MAX_TOKENS) : MAX_TOKENS;
  contarUso();

  /* a chave NUNCA vem do navegador — vem das env vars da Vercel */
  const key = provider === 'openrouter' ? process.env.OR_KEY : process.env.NV_KEY;
  if (!key) return j({ erro: 'chave do provedor não configurada no proxy' }, 500);

  const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key };
  if (provider === 'openrouter') { headers['HTTP-Referer'] = SITE; headers['X-Title'] = 'SoulChat'; }

  try{
    const r = await fetch(UPSTREAM[provider], { method: 'POST', headers, body: JSON.stringify({ model: modelo, messages, max_tokens: maxTokens }) });
    const texto = await r.text();
    return comCota(new Response(texto, { status: r.status, headers: Object.assign({}, cors, { 'Content-Type': 'application/json' }) }));
  }catch(e){
    return j({ erro: 'provedor indisponível' }, 502);
  }
}
