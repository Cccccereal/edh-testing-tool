"""旅程⑦：放大层是真模态——inert 圈住页面其余部分，焦点进出有归还。

此前放大层只是叠在最上面的 hidden 容器：Tab 能跑到背景里、读屏仍「看得到」
页面其余内容，关闭后焦点原地丢失。现在打开时给 #card-zoom 以外的顶层元素
全部加 inert，焦点落在关闭钮；Esc 关闭后焦点归还触发元素。牌表侧栏并入文档
流后不再锁滚动，滚动锁只有模态自己的一份。
"""

import pytest
from playwright.sync_api import expect

from journey_lib import CANONICAL_URL, open_home, submit_analyze, wait_for_results

pytestmark = pytest.mark.ui


def test_zoom_modal_traps_focus_and_restores_it(page, stubbed_server):
    open_home(page)
    submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)

    # 宽视口（默认 1280）：牌表是侧栏，非模态、不锁滚动
    page.click("[data-deck-pane-open]")
    expect(page.locator("#deck-pane")).to_be_visible()
    assert page.evaluate("document.body.style.overflow") == ""

    # 侧栏开着时从一行牌打开放大层：页面其余部分 inert，焦点在关闭钮
    trigger = page.locator("#deck-card-list .deck-row-main").first
    trigger.click()
    expect(page.locator("#card-zoom")).to_be_visible()
    assert page.evaluate("document.querySelector('main').inert"), "放大层打开时主内容应 inert"
    assert page.evaluate("document.activeElement && document.activeElement.id") == "card-zoom-close"
    assert page.evaluate("document.body.style.overflow") == "hidden"

    # Esc：只关放大层（真模态之下没有可关的层），焦点归还触发的那一行
    page.keyboard.press("Escape")
    expect(page.locator("#card-zoom")).to_be_hidden()
    assert not page.evaluate("document.querySelector('main').inert")
    assert page.evaluate("document.body.style.overflow") == ""
    assert page.evaluate("document.activeElement && document.activeElement.classList.contains('deck-row-main')")
    # 侧栏保持打开（非模态层不受 Esc 影响）
    expect(page.locator("#deck-pane")).to_be_visible()


def test_deck_page_esc_returns_to_results(page, stubbed_server):
    # 窄视口：牌表是整页视图，Esc 回结果页并还原结果区
    page.set_viewport_size({"width": 1000, "height": 800})
    open_home(page)
    submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)

    page.click("[data-deck-pane-open]")
    expect(page.locator("#deck-pane")).to_be_visible()
    assert page.evaluate("document.querySelector('#results').hidden"), "整页态结果区应被换下"
    # 导航外观随整页切换：链接区藏起、返回键改指结果页
    assert page.evaluate("document.querySelector('#sticky-nav-links').hidden")
    expect(page.locator(".nav-back-label")).to_have_text("返回结果")

    page.keyboard.press("Escape")
    expect(page.locator("#deck-pane")).to_be_hidden()
    assert not page.evaluate("document.querySelector('#results').hidden")
    expect(page.locator(".nav-back-label")).to_have_text("返回输入")
