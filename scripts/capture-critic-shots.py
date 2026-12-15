"""捕获设计批评家的固定截图清单（10 张）。

前置：dev 服务在跑（go run ./cmd/server，DEV=1）；真实分析走外网，
同一副牌组第二次起走服务端缓存（快）。产出清单见 docs/design-critic.md。
用法：python scripts/capture-critic-shots.py [URL]
"""
from playwright.sync_api import sync_playwright
import os, sys

URL = sys.argv[1] if len(sys.argv) > 1 else "https://moxfield.com/decks/d8xoDMBAcUOKmd8VjkU66w"
OUT = os.path.join(os.environ.get("TEMP", os.path.expanduser("~") + "/AppData/Local/Temp"), "critic-shots4")
os.makedirs(OUT, exist_ok=True)

def snap(page, name):
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, name + ".png"), full_page=False)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    page = b.new_page(viewport={"width": 1440, "height": 900})
    page.goto("http://localhost:18781/")
    page.wait_for_timeout(1000)
    snap(page, "01-landing-empty")
    page.evaluate("document.querySelector('.rules-links-panel').open = true")
    snap(page, "02-landing-rules-open")
    page.evaluate("document.querySelector('.rules-links-panel').open = false")
    page.click('button:has-text("开始分析")')
    # 真实分析走外网；等待结果区真正渲染（大字碑出现即完成）
    page.wait_for_selector("#results:not([hidden]) .hero-metric", timeout=120000)
    page.wait_for_timeout(800)
    snap(page, "03-report-top")
    page.evaluate("document.querySelector('#manabase-section').scrollIntoView({block:'start'}); window.scrollBy(0,-40)")
    snap(page, "04-manabase")
    page.evaluate("document.querySelector('#impact-section').scrollIntoView({block:'start'}); window.scrollBy(0,-40)")
    snap(page, "05-impact")
    page.evaluate("document.querySelector('#recommendation-section').scrollIntoView({block:'start'}); window.scrollBy(0,-40)")
    snap(page, "06-pickups")
    # 静态元素用 JS 直点（可见性判定对 mask 内的导航钮不可靠）
    page.evaluate("document.querySelector('[data-deck-pane-open]').click()")
    page.wait_for_timeout(600)
    page.evaluate("window.scrollTo(0,0)")
    snap(page, "07-pane-open")
    page.evaluate("document.querySelector('#editor-save-version').click(); document.querySelector('#editor-versions-toggle').click()")
    page.evaluate("document.querySelector('.editor-versions-panel').scrollIntoView({block:'center'})")
    snap(page, "08-versions")
    page.evaluate("document.querySelector('#editor-versions-toggle').click(); document.querySelector('.editor-versions-panel').style.display='none'")
    page.evaluate("const c=[...document.querySelectorAll('.mtg-card[data-zoom-src]')][0]; c?.scrollIntoView({block:'center'}); c?.dispatchEvent(new MouseEvent('click',{bubbles:true}))")
    page.wait_for_timeout(900)
    snap(page, "09-zoom")
    page.evaluate("document.querySelector('#card-zoom-close')?.click()")
    page.wait_for_timeout(300)
    page.click("#theme-toggle")
    page.wait_for_timeout(400)
    page.evaluate("window.scrollTo(0,0)")
    snap(page, "10-report-dark")
    b.close()

print(sorted(f for f in os.listdir(OUT)))
