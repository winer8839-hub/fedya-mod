import time, base64
from playwright.sync_api import sync_playwright
results = []
def check(name, cond, info=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (("  -> " + str(info)[:240]) if (info and not cond) else ""))

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
open("/tmp/tiny.png", "wb").write(PNG)

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("http://localhost:3101/")
    page.evaluate("localStorage.clear()"); page.reload(); time.sleep(1.2)

    # service worker registers (localhost counts as secure)
    time.sleep(1)
    check("service worker registered", page.evaluate("navigator.serviceWorker.getRegistrations().then(r => r.length)") >= 1)
    check("manifest linked", page.evaluate("!!document.querySelector('link[rel=manifest]')"))

    # save API key from settings (was broken before the fix)
    page.click("#btnSettings"); time.sleep(0.8)
    page.fill("#keyInput", "test-key-abcdefghijklmnopqrstuvwxyz")
    page.click("#keySave"); time.sleep(1.2)
    check("key save button works", "Сохранено" in page.inner_text("#keyMsg"), page.inner_text("#keyMsg"))
    check("key status shows connected", "Подключён" in page.inner_text("#keyStatus"), page.inner_text("#keyStatus"))
    page.click("#overlay", position={"x": 10, "y": 10}); time.sleep(0.5)

    # photo attachment -> thumbnail appears; sending includes it
    page.set_input_files("#fileInput", "/tmp/tiny.png"); time.sleep(1.2)
    check("photo: thumbnail shown", page.locator(".thumb img").count() >= 1)
    page.fill("#inputHome", "Что на фото?")
    page.click("#home [data-send]"); time.sleep(2)
    check("photo: message with thumbnail in history", page.locator(".msg.user img").count() >= 1)
    check("photo: answer received", "Эхо" in page.inner_text("#messages"))
    page.click("#btnBack"); time.sleep(0.4)

    # answer check template (stage 6)
    page.click("#chipsDefault [data-q]:nth-child(2)") if False else None
    page.evaluate("document.querySelector(\"[data-q='Условие: &#10;Моё решение: &#10;'], .chip[data-q^='Условие']\").click()")
    val = page.input_value("#inputHome")
    check("check chip fills template", "Моё решение:" in val, val)
    page.fill("#inputHome", "Условие: 2+2*2\nМоё решение: 2+2=4, 4*2=8")
    page.click("#home [data-send]"); time.sleep(3)
    check("answer check returns verdict", "Вердикт" in page.inner_text("#messages"), page.inner_text("#messages")[:200])
    check("answer check: honest note", "не независимая проверка" in page.inner_text("#messages"))
    page.click("#btnBack"); time.sleep(0.4)

    # voice: unsupported environment shows a clear message instead of failing
    page.click("[data-mic]"); time.sleep(0.6)
    t = page.inner_text("#toast")
    recording = page.evaluate("document.querySelector('[data-mic]').classList.contains('recording')")
    check("mic: starts recording or shows a clear message", recording or len(t) > 0, t)

    # offline notice
    ctx.set_offline(True); time.sleep(0.5)
    check("offline: notice shown", "Нет интернета" in page.inner_text("#toast"), page.inner_text("#toast"))
    ctx.set_offline(False)

    real = [e for e in errors if "favicon" not in e.lower()]
    check("no JavaScript errors", len(real) == 0, real[:5])
    browser.close()

ok = sum(1 for _, c in results if c)
print(f"\nUI-2: {ok}/{len(results)} passed")
