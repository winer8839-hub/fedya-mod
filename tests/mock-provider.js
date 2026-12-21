// Имитация провайдеров ИИ для тестов (внешних запросов не делает).
const fs = require('fs');
const orig = global.fetch;
const LOG = '/tmp/nf-upstream.log';
function sse(events) {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) { for (const e of events) c.enqueue(enc.encode('data: ' + JSON.stringify(e) + '\n\n')); c.close(); }
  });
}
function chunks(text, n = 3) {
  const out = []; const step = Math.ceil(text.length / n);
  for (let i = 0; i < text.length; i += step) out.push(text.slice(i, i + step));
  return out;
}
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('generativelanguage')) {
    const body = JSON.parse(opts.body || '{}');
    fs.appendFileSync(LOG, JSON.stringify({ kind: 'gemini', url: u, body }) + '\n');
    const sys = (body.systemInstruction && body.systemInstruction.parts[0].text) || '';
    const lastContent = body.contents[body.contents.length - 1];
    const lastText = lastContent.parts.filter(p => p.text).map(p => p.text).join('');
    if (lastText.includes('ERROR_TEST')) return new Response('{"error":"boom"}', { status: 500 });
    let text = 'Эхо: ' + lastText.slice(0, 80);
    let grounding = null;
    if (lastText.includes('CODE_TEST')) {
      text = 'Вот код:\n```python\n' + Array.from({ length: 15 }, (_, i) => 'print(' + i + ')').join('\n') + '\n```\nГотово.';
    }
    if (lastText.includes('SOURCES_TEST')) {
      text = 'По данным поиска, актуальная версия 3.13.';
      grounding = { groundingChunks: [
        { web: { uri: 'https://www.python.org/downloads/', title: 'python.org' } },
        { web: { uri: 'javascript:alert(1)', title: 'bad' } }
      ] };
    }
    if (sys.includes('проверяешь решение')) text = 'Вердикт: неверно\nОшибки: шаг 2, знак\nПравильный вариант: 6\nОценка: правильность 1/5, ход решения 2/5, оформление 4/5\nОбъяснение: ошибка в знаке.';
    else if (opts.method && !u.includes('streamGenerateContent')) text = 'Ответ: 6';
    if (u.includes('streamGenerateContent')) {
      const evts = chunks(text).map(t => ({ candidates: [{ content: { parts: [{ text: t }] } }] }));
      if (grounding) evts[evts.length - 1].candidates[0].groundingMetadata = grounding;
      return new Response(sse(evts), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.includes('api.anthropic.com')) {
    const body = JSON.parse(opts.body || '{}');
    fs.appendFileSync(LOG, JSON.stringify({ kind: 'anthropic', body }) + '\n');
    const text = 'Claude-эхо';
    const evts = [{ type: 'content_block_start', content_block: { type: 'text' } }]
      .concat(chunks(text, 2).map(t => ({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })));
    return new Response(sse(evts), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }
  return orig(url, opts);
};
