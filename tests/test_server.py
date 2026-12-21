import json, urllib.request, urllib.error, time, os

BASE = "http://localhost:3101"
results = []

def req(method, path, body=None, raw=None, headers=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method, headers=headers or {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=20) as res:
            return res.status, res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")

def check(name, cond, info=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (("  -> " + str(info)[:200]) if (info and not cond) else ""))

def upstream_last():
    lines = open("/tmp/nf-upstream.log").read().strip().split("\n")
    return json.loads(lines[-1])

# 1. health never leaks the key
s, b = req("GET", "/api/health")
check("health ok", s == 200 and '"keyConfigured":true' in b.replace(" ", ""))
check("health does not leak key", "test-key-abcdef" not in b)

# 2. validation
s, b = req("POST", "/api/chat", {})
check("chat: empty body rejected", s == 400, (s, b))
s, b = req("POST", "/api/chat", {"messages": [{"role": "assistant", "text": "hi"}]})
check("chat: last message must be user", s == 400, (s, b))
s, b = req("POST", "/api/chat", raw=b"{not json")
check("chat: broken json rejected", s == 400, (s, b))

# 3. oversized request
big = json.dumps({"messages": [{"role": "user", "text": "x" * 20}], "images": [{"mime": "image/png", "data": "A" * 13000000}]}).encode()
s, b = req("POST", "/api/chat", raw=big)
check("chat: >12MB rejected with 413", s == 413, (s, b))

# 4. invalid images are dropped, valid ones reach the provider
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "фото"}], "images": [{"mime": "text/html", "data": "AAAA"}, {"mime": "image/png", "data": "<script>"}]})
u = upstream_last()
parts = u["body"]["contents"][-1]["parts"]
check("images: invalid mime/data dropped", not any("inlineData" in p for p in parts), parts)
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "фото"}], "images": [{"mime": "image/png", "data": "iVBORw0KGgo="}]})
u = upstream_last()
check("images: valid image forwarded", any("inlineData" in p for p in u["body"]["contents"][-1]["parts"]))

# 5. search only in research/auto and never with images
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "вопрос"}], "mode": "research"})
check("research: web search tool enabled", "tools" in upstream_last()["body"])
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "вопрос"}], "mode": "chat"})
check("chat: no web search tool", "tools" not in upstream_last()["body"] or upstream_last()["body"].get("tools") is None)
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "фото"}], "mode": "research", "images": [{"mime": "image/png", "data": "iVBORw0KGgo="}]})
check("images: search disabled even in research", "tools" not in upstream_last()["body"] or upstream_last()["body"].get("tools") is None)

# 6. memory, prefs and autoDetect reach the system prompt
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "вопрос"}], "mode": "auto",
    "memory": ["я учусь в 9 классе"], "prefs": {"lang": "en", "style": "formal", "autoDetect": True}})
sysp = upstream_last()["body"]["systemInstruction"]["parts"][0]["text"]
check("memory: item in system prompt", "я учусь в 9 классе" in sysp)
check("prefs: language rule", "только на языке: английский" in sysp)
check("prefs: formal tone", "официальный" in sysp)
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "вопрос"}], "mode": "auto", "prefs": {"autoDetect": False}})
sysp = upstream_last()["body"]["systemInstruction"]["parts"][0]["text"]
check("autoDetect off: AUTO becomes CHAT", "Режим AUTO" not in sysp and "Режим CHAT" in sysp)
req("POST", "/api/chat", {"messages": [{"role": "user", "text": "вопрос"}], "mode": "study"})
sysp = upstream_last()["body"]["systemInstruction"]["parts"][0]["text"]
check("study: strict solver format present", "Предмет:" in sysp and "Ответ:" in sysp)
check("date in system prompt", "21 декабря 2026" in sysp)

# 7. sources: only http(s), deduplicated
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "SOURCES_TEST"}], "mode": "research"})
check("sources: event sent", '"sources"' in b and "python.org" in b, b[:300])
check("sources: javascript: link removed", "javascript:" not in b)

# 8. code answers stream through
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "CODE_TEST"}], "mode": "code"})
check("code: streamed with fence", "```python" in b and "print(14)" in b)

# 9. verify pipeline
s, b = req("POST", "/api/verify", {"task": "2+2*2", "solution": "2+2=4, 4*2=8"})
check("verify: two-pass verdict returned", s == 200 and "Вердикт: неверно" in b, (s, b[:200]))
check("verify: honest note present", "не независимая проверка" in b)
s, b = req("POST", "/api/verify", {"task": "", "solution": "x"})
check("verify: empty task rejected", s == 400)
s, b = req("POST", "/api/verify", {"task": "x", "solution": ""})
check("verify: empty solution rejected", s == 400)

# 10. provider failure becomes a clear error, not fake text
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "ERROR_TEST"}], "mode": "chat"})
check("provider 500: clear error event", '"error"' in b and "ошибку 500" in b, b[:200])

# 11. key save / delete (localhost only; invalid input rejected)
s, b = req("POST", "/api/key", {"key": "short"})
check("key: short key rejected", s == 400)
s, b = req("POST", "/api/key", {"key": "has spaces in key value here 12345"})
check("key: key with spaces rejected", s == 400)
s, b = req("POST", "/api/key", {"key": "NEWKEY-0123456789-abcdefghij"})
check("key: valid key saved", s == 200 and "NEWKEY" not in b, (s, b))
envtxt = open("/tmp/nf-test/.env").read() if os.path.exists("/tmp/nf-test/.env") else ""
check("key: written to .env", "API_KEY=NEWKEY-0123456789-abcdefghij" in envtxt, envtxt)
s, b = req("POST", "/api/key/delete", {})
check("key delete: removed from .env", s == 200 and '"keyConfigured":false' in b.replace(" ", ""))
envtxt = open("/tmp/nf-test/.env").read() if os.path.exists("/tmp/nf-test/.env") else ""
check("key delete: line gone from .env", "API_KEY" not in envtxt)
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "x"}]})
check("no key: chat refuses with clear message", s == 503)
# restore key for the rest of the tests
req("POST", "/api/key", {"key": "test-key-abcdefghijklmnopqrstuvwxyz"})

# 12. static: no path traversal, sw served
s, _ = req("GET", "/..%2Fserver.js")
check("static: traversal blocked", s == 404)
s, _ = req("GET", "/sw.js")
check("static: service worker served", s == 200)

ok = sum(1 for _, c in results if c)
print(f"\n{ok}/{len(results)} passed")

# 13. key takes effect immediately (no restart) — regression for the bug found in testing
time.sleep(61)  # reset rate limit window
req("POST", "/api/key/delete", {})
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "x"}]})
check("live: after key delete chat refuses (503)", s == 503, (s, b[:120]))
req("POST", "/api/key", {"key": "test-key-abcdefghijklmnopqrstuvwxyz"})
s, b = req("POST", "/api/chat", {"messages": [{"role": "user", "text": "после ключа"}]})
check("live: after saving key chat works without restart", s == 200 and "Эхо" in b, (s, b[:120]))
