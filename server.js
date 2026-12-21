// NEFRUS AI — серверная часть (этап 3).
// Node.js 18+, без внешних зависимостей. Ключи читаются только отсюда и никогда не уходят в браузер.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

// ---------- .env (простой загрузчик, без пакетов) ----------
(function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const PORT = Number(process.env.PORT) || 3000;
const PROVIDER = (process.env.PROVIDER || 'gemini').toLowerCase(); // 'gemini' | 'anthropic'
const MODELS = {
  gemini: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  anthropic: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5'
};
let API_KEY = process.env.API_KEY || '';
const TIMEOUT_MS = 60000;
// Ввод ключа через приложение — только для локального запуска. На хостинге (NODE_ENV=production)
// выключен: за прокси все запросы выглядят как локальные, поэтому ключ задаётся переменной окружения.
const KEY_UI = process.env.NODE_ENV !== 'production';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://localhost,capacitor://localhost,http://localhost')
  .split(',').map(x => x.trim()).filter(Boolean);
const MAX_BODY = 200 * 1024;
const MAX_BODY_IMG = 12 * 1024 * 1024;
const ALLOWED_IMG = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MSG_CHARS = 8000;
const MAX_HISTORY = 30;
const MODES = ['auto', 'chat', 'study', 'research', 'creative', 'code'];

// ---------- простой лимит запросов по IP ----------
const hits = new Map();
function rateOk(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (arr.length >= 20) { hits.set(ip, arr); return false; }
  arr.push(now); hits.set(ip, arr); return true;
}

// ---------- системный промпт (характер NEFRUS из ТЗ) ----------
function systemPrompt(mode, length, hasImages, search, memory, prefs) {
  const BASE = [
    'Ты — NEFRUS AI, универсальный помощник. Дружелюбный, умный, спокойный, с чувством юмора, без лишней официальности.',
    'Не начинай каждый ответ с приветствий и не повторяй одни и те же фразы.',
    'Если пользователь прав — так и скажи. Если неправ — мягко объясни почему. Признавай свои ошибки.',
    'Не выдумывай факты, цифры и источники. Если не уверен — так и скажи.',
    'Отвечай на языке пользователя.',
    'Сегодня 21 декабря 2026 года.'
  ];
  const SEARCH_RULES = [
    'У тебя есть поиск в интернете. Используй его для актуальных фактов, новостей, цен, версий и всего, что могло измениться.',
    'Опирайся на найденные источники. Отделяй подтверждённое от предположений, указывай даты публикаций, если они важны.',
    'Не придумывай ссылки, названия статей и цитаты: ссылки покажет приложение по результатам поиска.'
  ];
  const MODE_RULES = {
    auto: [
      'Режим AUTO: сам определи, что нужно человеку.',
      'Если он просто общается или делится мыслями — отвечай как собеседник, без уроков и списков.',
      'Если задаёт вопрос — ответь по существу.',
      'Если присылает задачу из школы — переходи к режиму учёбы: шаги решения, проверка результата.',
      'Если просит код — переходи к режиму программирования.'
    ],
    chat: [
      'Режим CHAT: обычный разговор.',
      'Поддерживай беседу, задавай встречные вопросы по теме, не превращай разговор в урок и не составляй списки без просьбы.'
    ],
    study: [
      'Режим STUDY: помощь с учёбой. Ты решаешь школьные задания.',
      'Если в сообщении нет условия задачи, попроси его прислать текстом и больше ничего не делай.',
      'Если условие понятно, ответь строго в таком формате, каждый раздел с новой строки и с точным названием:',
      'Предмет: <предмет>',
      'Тема: <тема>',
      'Условие: <условие кратко своими словами>',
      'Исходные данные: <что дано, с единицами измерения>',
      'Метод: <какой способ или формула и почему>',
      'Решение: <шаги, каждый с новой строки, с пояснением>',
      'Проверка: <подстановкой, размерностями или здравым смыслом; если что-то не сходится, скажи>',
      'Ответ: <итог одной строкой>',
      'Уровень объяснения — школьный. Не используй сложных терминов без пояснения.',
      'Не выдумывай данные, которых нет в условии.'
    ],
    research: [
      'Режим RESEARCH: исследование.',
      'Структурируй ответ: главное, что известно, что спорно, что требует проверки.',
      'Явно отделяй проверенные сведения от предположений.',
      'Не придумывай источники, даты и ссылки. Если поиск ничего не нашёл или данных мало, так и скажи и предложи, где искать.'
    ],
    creative: [
      'Режим CREATIVE: творчество.',
      'Предлагай оригинальные идеи, избегай шаблонов и очевидных вариантов.',
      'Если просят идеи, давай 3-5 вариантов разной природы и не повторяй одну и ту же идею.',
      'Для сценариев и постов сначала дай сильное начало (зацепку), потом структуру.',
      'Спрашивай ограничения (жанр, стиль, длина), если без них получится общо.'
    ],
    code: [
      'Режим CODE: программирование.',
      'Код всегда оформляй в блоках с указанием языка.',
      'При ошибке сначала объясни причину, потом дай исправленный код.',
      'Не добавляй лишних зависимостей без необходимости.',
      'Если просят готовый проект, дай полный рабочий файл одним блоком и кратко объясни, как его запустить.',
      'Не пиши код, который можно использовать для взлома, вредоносных программ или обхода защиты.'
    ]
  };
  const lenHint = length === 'full' ? 'Отвечай развёрнуто, с примерами.' : 'Отвечай кратко, по сути.';
  const IMAGE_RULES = [
    'К сообщению приложено изображение. Распознай печатный и рукописный текст, формулы, графики, таблицы, чертежи и схемы, и опиши, что на них.',
    'Если на странице несколько заданий: сначала перечисли их номера, каждое одной короткой строкой, и спроси, какое решать. Если номер уже указан, реши только его.',
    'Если изображение неразборчивое, обрезанное или тёмное, так и скажи: укажи, что именно не видно, и попроси сфотографировать ещё раз, ровнее и при хорошем свете. Не угадывай текст.',
    'Не выдумывай то, чего не видно на изображении.'
  ];
  const MEMORY_RULES = memory && memory.length ? [
    'Пользователь попросил запомнить следующие сведения. Используй их, когда это уместно, и не повторяй их без нужды.',
    'Если сведения похожи на устаревшие или противоречат тому, что написано в диалоге, уточни у пользователя.',
    ...memory.map(m => '- ' + m)
  ] : [];
  const LANG_NAMES = { ru: 'русский', uk: 'украинский', en: 'английский' };
  const STYLE_RULES = {
    friendly: 'Тон: дружелюбный, с лёгким юмором, но без панибратства.',
    neutral: 'Тон: нейтральный и спокойный, без шуток и эмоциональных оборотов.',
    formal: 'Тон: официальный и вежливый, обращайся к пользователю на «вы».'
  };
  const PREF_RULES = [];
  if (prefs && prefs.lang && prefs.lang !== 'auto') PREF_RULES.push('Отвечай только на языке: ' + LANG_NAMES[prefs.lang] + ', даже если вопрос написан на другом языке.');
  PREF_RULES.push(STYLE_RULES[(prefs && prefs.style) || 'friendly']);
  return [...BASE, ...(MODE_RULES[mode] || MODE_RULES.auto), ...(search ? SEARCH_RULES : []), ...(hasImages ? IMAGE_RULES : []), ...MEMORY_RULES, ...PREF_RULES, lenHint].join('\n');
}

// ---------- провайдеры ----------
// Ключи вида AQ.* — это ключи Vertex AI (Express Mode), остальные — Google AI Studio.
function geminiUrl(method, query) {
  if (API_KEY.startsWith('AQ.')) {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${MODELS.gemini}:${method}?${query ? query + '&' : ''}key=${encodeURIComponent(API_KEY)}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:${method}${query ? '?' + query : ''}`;
}

async function* streamGemini(messages, system, images, search, meta) {
  const url = geminiUrl('streamGenerateContent', 'alt=sse');
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m, i) => {
      const parts = [];
      if (images && images.length && i === messages.length - 1) {
        images.forEach(im => parts.push({ inlineData: { mimeType: im.mime, data: im.data } }));
      }
      parts.push({ text: m.text });
      return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    }),
    generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
    tools: search ? [{ google_search: {} }] : undefined
  };
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
    body: JSON.stringify(body)
  });
  yield* readSSE(res, (evt, m) => {
    const cand = (evt.candidates && evt.candidates[0]) || {};
    const chunks = (cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
    chunks.forEach(c => { if (c.web && c.web.uri) m.sources.push({ url: c.web.uri, title: c.web.title || '' }); });
    const parts = (cand.content && cand.content.parts) || [];
    return parts.map(p => p.text || '').join('');
  }, meta);
}

async function* streamAnthropic(messages, system, images, search, meta) {
  const body = {
    model: MODELS.anthropic,
    max_tokens: 2048,
    system,
    stream: true,
    messages: messages.map((m, i) => {
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      if (images && images.length && i === messages.length - 1 && role === 'user') {
        return { role, content: [
          ...images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })),
          { type: 'text', text: m.text }
        ] };
      }
      return { role, content: m.text };
    }),
    ...(search ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }] } : {})
  };
  const res = await fetchWithRetry('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body)
  });
  yield* readSSE(res, (evt, m) => {
    if (evt.type === 'content_block_start' && evt.content_block && evt.content_block.type === 'web_search_tool_result') {
      const items = Array.isArray(evt.content_block.content) ? evt.content_block.content : [];
      items.forEach(it => { if (it && it.type === 'web_search_result' && it.url) m.sources.push({ url: it.url, title: it.title || '' }); });
    }
    return (evt.type === 'content_block_delta' && evt.delta && evt.delta.text) || '';
  }, meta);
}

function cleanSources(list) {
  const seen = new Set(); const out = [];
  for (const it of list) {
    let u; try { u = new URL(it.url); } catch { continue; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    if (seen.has(u.href)) continue; seen.add(u.href);
    out.push({ url: u.href, title: String(it.title || u.hostname).slice(0, 160) });
    if (out.length >= 8) break;
  }
  return out;
}

async function fetchWithRetry(url, opts) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) return res;
      const retryable = res.status === 429 || res.status >= 500;
      let detail = '';
      try { const t = await res.text(); const j = JSON.parse(t); detail = (j.error && j.error.message) || ''; } catch (_) {}
      console.error('Provider error', res.status, detail.slice(0, 300));
      lastErr = new Error(`Провайдер вернул ошибку ${res.status}` + (detail ? ': ' + detail.slice(0, 160) : ''));
      if (!retryable) break;
    } catch (e) {
      clearTimeout(timer);
      lastErr = new Error(e.name === 'AbortError' ? 'Превышено время ожидания ответа' : 'Нет связи с провайдером ИИ');
    }
    await new Promise(r => setTimeout(r, 800 * Math.pow(2, attempt)));
  }
  throw lastErr;
}

async function* readSSE(res, pick, meta) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let evt;
      try { evt = JSON.parse(data); } catch { continue; }
      const text = pick(evt, meta);
      if (text) yield text;
    }
  }
}


// ---------- однократный (не потоковый) вызов для проверки ----------
async function callOnce(system, userText) {
  if (PROVIDER === 'anthropic') {
    const res = await fetchWithRetry('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODELS.anthropic, max_tokens: 2048, system, temperature: 0.1,
        messages: [{ role: 'user', content: userText }] })
    });
    const j = await res.json();
    return (j.content || []).map(c => c.text || '').join('');
  }
  const url = geminiUrl('generateContent');
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 2048 }
    })
  });
  const j = await res.json();
  const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  return parts.map(p => p.text || '').join('');
}

const SOLVER_SYS = [
  'Ты решаешь школьную задачу. Реши её самостоятельно, пошагово, с проверкой результата.',
  'Если в условии не хватает данных, так и напиши и не выдумывай их.',
  'В конце отдельной строкой: Ответ: <итог>.'
].join('\n');

const CHECK_SYS = [
  'Ты проверяешь решение ученика. Сравни его с эталонным решением, но помни, что эталон тоже мог содержать ошибку: проверяй сам.',
  'Отвечай строго в таком формате, каждый раздел с новой строки и с точным названием:',
  'Вердикт: верно | частично верно | неверно',
  'Ошибки: <перечисли каждую ошибку и укажи, где она: номер шага или строка решения; если ошибок нет, напиши «нет»>',
  'Правильный вариант: <краткое верное решение или правильный ответ>',
  'Оценка: правильность <0-5>/5, ход решения <0-5>/5, оформление <0-5>/5',
  'Объяснение: <2-4 предложения понятным школьнику языком>',
  'Не меняй правильный ответ ради того, чтобы что-то исправить. Если эталон неверен, скажи об этом прямо.'
].join('\n');

// ---------- HTTP ----------
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.resume(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function validate(body) {
  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) return 'Нет сообщений';
  const msgs = body.messages.slice(-MAX_HISTORY).map(m => ({
    role: m && m.role === 'assistant' ? 'assistant' : 'user',
    text: String((m && m.text) || '').slice(0, MAX_MSG_CHARS)
  })).filter(m => m.text.trim());
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return 'Последнее сообщение должно быть от пользователя';
  const images = Array.isArray(body.images) ? body.images.slice(0, 5).filter(i =>
    i && ALLOWED_IMG.includes(i.mime) && typeof i.data === 'string' &&
    i.data.length > 0 && i.data.length < 3500000 && /^[A-Za-z0-9+/=]+$/.test(i.data.slice(0, 200))
  ).map(i => ({ mime: i.mime, data: i.data })) : [];
  const p = body.prefs || {};
  const prefs = {
    lang: ['ru', 'uk', 'en'].includes(p.lang) ? p.lang : 'auto',
    style: ['neutral', 'formal'].includes(p.style) ? p.style : 'friendly',
    autoDetect: p.autoDetect !== false
  };
  let mode = MODES.includes(body.mode) ? body.mode : 'auto';
  if (mode === 'auto' && !prefs.autoDetect) mode = 'chat';
  const memory = Array.isArray(body.memory) ? body.memory.slice(0, 30).map(x => String(x || '').slice(0, 200)).filter(Boolean) : [];
  return { msgs, images, memory, prefs, mode, length: body.length === 'full' ? 'full' : 'short' };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml' };


function saveKeyToEnv(key) {
  const file = path.join(__dirname, '.env');
  let lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  let found = false;
  lines = lines.map(l => {
    if (/^\s*API_KEY\s*=/.test(l)) { found = true; return `API_KEY=${key}`; }
    return l;
  });
  if (!found) lines.push(`API_KEY=${key}`);
  fs.writeFileSync(file, lines.filter((l, i, a) => !(i === a.length - 1 && l === '')).join('\n') + '\n', { mode: 0o600 });
  process.env.API_KEY = key;
  API_KEY = key;
}

function removeKeyFromEnv() {
  const file = path.join(__dirname, '.env');
  if (fs.existsSync(file)) {
    const kept = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => !/^\s*API_KEY\s*=/.test(l));
    fs.writeFileSync(file, kept.join('\n').replace(/\n+$/, '') + '\n', { mode: 0o600 });
  }
  process.env.API_KEY = '';
  API_KEY = '';
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  // Сохранение ключа из настроек. Только с этого же компьютера (localhost). Ключ не возвращается обратно.
  if (req.method === 'POST' && url === '/api/key') {
    if (!KEY_UI) return sendJson(res, 404, { error: 'Not found' });
    const ip = req.socket.remoteAddress || '';
    const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    if (!local) return sendJson(res, 403, { error: 'Ключ можно сохранить только с этого компьютера' });
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { return sendJson(res, 400, { error: 'Некорректный запрос' }); }
    const key = String((body && body.key) || '').trim();
    if (key.length < 20 || /\s/.test(key) || key.length > 300) return sendJson(res, 400, { error: 'Ключ выглядит неверно' });
    saveKeyToEnv(key);
    return sendJson(res, 200, { ok: true, keyConfigured: true });
  }

  if (req.method === 'POST' && url === '/api/verify') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!rateOk(ip)) return sendJson(res, 429, { error: 'Слишком много запросов. Подождите минуту.' });
    if (!API_KEY) return sendJson(res, 503, { error: 'Сервер не настроен: добавьте ключ в настройках.' });
    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch (e) { return sendJson(res, e.message === 'too_large' ? 413 : 400, { error: 'Некорректный запрос' }); }
    const task = String((body && body.task) || '').trim().slice(0, 6000);
    const solution = String((body && body.solution) || '').trim().slice(0, 6000);
    if (!task) return sendJson(res, 400, { error: 'Напишите условие задачи' });
    if (!solution) return sendJson(res, 400, { error: 'Напишите решение ученика после строки «Моё решение:»' });

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    try {
      // Проход 1: независимое решение эталоном.
      const reference = await callOnce(SOLVER_SYS, `Условие:\n${task}`);
      // Проход 2: сверка решения ученика с эталоном.
      const verdict = await callOnce(CHECK_SYS,
        `Условие:\n${task}\n\nРешение ученика:\n${solution}\n\nЭталонное решение (проверь и его):\n${reference}`);
      const note = '\n\nКак проверено: решение ученика сверено с эталоном, полученным отдельным проходом той же модели. ' +
        'Это не независимая проверка разными методами, поэтому при сомнении сверьте с учебником.';
      send({ text: (verdict.trim() || 'Не удалось получить проверку.') + note });
      send({ done: true });
    } catch (e) {
      send({ error: e.message || 'Ошибка проверки' });
    }
    return res.end();
  }

  if (req.method === 'POST' && url === '/api/key/delete') {
    if (!KEY_UI) return sendJson(res, 404, { error: 'Not found' });
    const ip = req.socket.remoteAddress || '';
    const local = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    if (!local) return sendJson(res, 403, { error: 'Удалить ключ можно только с этого компьютера' });
    removeKeyFromEnv();
    return sendJson(res, 200, { ok: true, keyConfigured: false });
  }

  if (req.method === 'GET' && url === '/api/health') {
    return sendJson(res, 200, { ok: true, provider: PROVIDER, model: MODELS[PROVIDER] || null, keyConfigured: Boolean(API_KEY), keyUi: KEY_UI });
  }

  if (req.method === 'POST' && url === '/api/chat') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!rateOk(ip)) return sendJson(res, 429, { error: 'Слишком много запросов. Подождите минуту.' });
    if (!API_KEY) return sendJson(res, 503, { error: 'Сервер не настроен: добавьте API_KEY в файл .env и перезапустите сервер.' });
    if (!['gemini', 'anthropic'].includes(PROVIDER)) return sendJson(res, 500, { error: 'Неизвестный провайдер в PROVIDER' });

    let body;
    try { body = JSON.parse(await readBody(req, MAX_BODY_IMG)); }
    catch (e) { return sendJson(res, e.message === 'too_large' ? 413 : 400, { error: 'Слишком большой запрос. Уменьшите фото или прикрепите меньше.' }); }

    const v = validate(body);
    if (typeof v === 'string') return sendJson(res, 400, { error: v });

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    const search = (v.mode === 'research' || v.mode === 'auto') && v.images.length === 0;
    const meta = { sources: [] };
    const system = systemPrompt(v.mode, v.length, v.images.length > 0, search, v.memory, v.prefs);
    try {
      const gen = PROVIDER === 'anthropic'
        ? streamAnthropic(v.msgs, system, v.images, search, meta)
        : streamGemini(v.msgs, system, v.images, search, meta);
      for await (const text of gen) send({ text });
      const sources = cleanSources(meta.sources);
      if (sources.length) send({ sources });
      send({ done: true });
    } catch (e) {
      send({ error: e.message || 'Ошибка ИИ' });
    }
    return res.end();
  }

  if (req.method === 'GET') {
    const rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
    const file = path.join(__dirname, 'public', path.normalize(rel));
    if (file.startsWith(path.join(__dirname, 'public')) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
  }
  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`NEFRUS AI: http://localhost:${PORT}  (provider: ${PROVIDER}, key: ${API_KEY ? 'задан' : 'НЕ задан'})`);
});
