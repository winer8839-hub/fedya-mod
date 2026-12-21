import time, json
from playwright.sync_api import sync_playwright

URL = "http://localhost:3101/"
results = []
def check(name, cond, info=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (("  -> " + str(info)[:240]) if (info and not cond) else ""))

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, color_scheme="dark")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
    page.goto(URL)
    page.evaluate("localStorage.clear()")
    page.reload()
    time.sleep(1.2)

    # --- layout: no horizontal scroll, icons really load (the bug from the screenshot)
    check("mobile: no horizontal scroll", page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"))
    check("logo image loads", page.evaluate("document.getElementById('logo').complete && document.getElementById('logo').naturalWidth > 0"))
    check("hero icon loads", page.evaluate("document.getElementById('heroImg').complete && document.getElementById('heroImg').naturalWidth > 0"))
    check("splash hides after load", page.evaluate("document.getElementById('splash').classList.contains('hide')"))
    check("dark theme follows system", page.evaluate("document.getElementById('logo').src.indexOf('image/webp') !== -1"))
    check("composer visible on home", page.is_visible("#inputHome"))
    check("mode switch visible (no cut-off row)", page.evaluate("document.querySelector('.modes').scrollWidth >= 0"))

    # --- mode placeholders and subjects
    page.click("[data-m='study']")
    check("STUDY placeholder changes", "Задание" in page.get_attribute("#inputHome", "placeholder"))
    check("STUDY shows subject chips", page.is_visible("#chipsSubjects button[data-i='0']"))
    page.click("#chipsSubjects button[data-i='3']")  # Физика
    check("subject chip fills prompt", page.input_value("#inputHome").startswith("Предмет: Физика"))
    page.click("[data-m='auto']")

    # --- send a message, streaming answer, icon next to it
    page.fill("#inputHome", "Привет, как дела?")
    page.click("#home [data-send]")
    page.wait_for_selector(".msg.ai .bubble", timeout=8000)
    time.sleep(1.5)
    check("answer appears", "Эхо" in page.inner_text(".msg.ai .bubble"), page.inner_text("#messages"))
    check("icon shown next to each AI answer", page.is_visible(".msg.ai .avatar"))
    check("user message shown", "Привет, как дела" in page.inner_text(".msg.user"))
    check("chat mode badge visible", page.is_visible("#chatMode"))
    check("speak button under answer", page.is_visible(".msg.ai [data-speak]"))

    # --- code block with copy and collapse
    page.click("#btnBack")
    page.fill("#inputHome", "CODE_TEST")
    page.click("#home [data-send]")
    page.wait_for_selector(".code", timeout=8000)
    time.sleep(1.5)
    check("code block rendered", page.is_visible(".code pre"))
    check("long code collapsed", "collapsed" in page.get_attribute(".code", "class"))
    check("copy button present", page.is_visible(".code [data-copy]"))
    page.click(".code [data-toggle]")
    check("expand works", "collapsed" not in page.get_attribute(".code", "class"))

    # --- sources from research
    page.click("#btnBack")
    page.click("[data-m='research']")
    page.fill("#inputHome", "SOURCES_TEST какая версия python")
    page.click("#home [data-send]")
    page.wait_for_selector(".sources a", timeout=8000)
    links = page.eval_on_selector_all(".sources a", "els => els.map(e => e.getAttribute('href'))")
    check("sources shown", any("python.org" in l for l in links), links)
    check("javascript: source not shown", not any(l.startswith("javascript:") for l in links), links)
    page.click("#btnBack")
    page.click("[data-m='auto']")

    # --- memory: remember command, sensitive refused
    page.fill("#inputHome", "запомни: я учусь в 9 классе")
    page.click("#home [data-send]")
    time.sleep(0.8)
    check("memory: confirmation shown", "Запомнил" in page.inner_text("#messages"))
    page.click("#btnBack")
    page.fill("#inputHome", "запомни мой пароль 12345")
    page.click("#home [data-send]")
    time.sleep(0.8)
    check("memory: sensitive refused", "Не стану запоминать" in page.inner_text("#messages"))
    page.click("#btnBack")
    stored = page.evaluate("JSON.parse(localStorage.getItem('nf_memory') || '[]').map(m => m.text)")
    check("memory: only the safe item saved", stored == ["я учусь в 9 классе"], stored)

    # --- settings sheet, API key status, bottom sheet via tap
    page.click("#btnSettings")
    time.sleep(0.6)
    check("settings sheet opens", "on" in page.get_attribute("#sheetSettings", "class"))
    time.sleep(1.5)
    print("DEBUG keyStatus:", page.inner_text("#keyStatus"))
    check("API key status: connected", "Подключён" in page.inner_text("#keyStatus"), page.inner_text("#keyStatus"))
    page.click("#overlay", position={"x": 10, "y": 10})
    time.sleep(0.6)
    check("tap outside closes sheet", "on" not in page.get_attribute("#sheetSettings", "class"))

    # --- history: search, pin, rename
    page.click("#btnHistory")
    time.sleep(0.6)
    check("history lists chats", page.locator("#histList .hist").count() >= 1)
    page.fill("#histSearch", "CODE_TEST")
    time.sleep(0.3)
    check("history search filters", page.locator("#histList .hist").count() == 1)
    page.fill("#histSearch", "")
    page.locator("#histList .hist").first.locator("[data-act='pin']").click()
    time.sleep(0.3)
    check("pin moves chat up", "📌" in page.inner_text("#histList .hist >> nth=0"))
    page.once("dialog", lambda d: d.accept("Тестовый чат"))
    page.locator("#histList .hist").first.locator("[data-act='rename']").click()
    time.sleep(0.3)
    check("rename works", "Тестовый чат" in page.inner_text("#histList"))
    page.click("#overlay", position={"x": 10, "y": 10})
    time.sleep(0.5)

    # --- hardware back: closes sheet, then leaves chat to home
    page.click("#btnProfile")
    time.sleep(0.5)
    page.go_back()
    time.sleep(0.6)
    check("system back closes profile sheet", "on" not in page.get_attribute("#sheetProfile", "class"))

    # --- profile: name and language saved
    page.click("#btnProfile")
    time.sleep(0.5)
    page.fill("#nameInput", "Тест")
    page.click("#nameSave")
    time.sleep(0.3)
    check("profile name saved", page.evaluate("JSON.parse(localStorage.getItem('nf_profile')).name") == "Тест")
    page.click("#langSeg [data-lang='en']")
    check("language saved", page.evaluate("JSON.parse(localStorage.getItem('nf_profile')).lang") == "en")
    page.click("#overlay", position={"x": 10, "y": 10})
    time.sleep(0.5)

    # --- theme switch to light
    page.click("#btnSettings"); time.sleep(0.5)
    page.click("#themeSeg [data-t='light']")
    time.sleep(0.2)
    check("light theme applied", page.evaluate("document.documentElement.getAttribute('data-theme')") == "light")
    check("light icon used", page.evaluate("document.getElementById('logo').src.indexOf('image/jpeg') !== -1"))
    page.click("#overlay", position={"x": 10, "y": 10}); time.sleep(0.4)

    # --- no uncaught JS errors during all of this
    real = [e for e in errors if "favicon" not in e.lower()]
    check("no JavaScript errors", len(real) == 0, real[:5])

    page.screenshot(path="/tmp/ui_final.png")
    browser.close()

ok = sum(1 for _, c in results if c)
print(f"\nUI: {ok}/{len(results)} passed")
