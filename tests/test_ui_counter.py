"""计血器 UI 旅程（离线）：指挥官伤害归因、± 半屏同构、移动端特殊计数窗免滚动。

计血器是纯前端模块（状态存 localStorage），不触上游：落地页直接点开即用。
断言三件拥有者点名的事——
1. 「来自玩家X的指挥官伤害 +1」扣的是承受方（面板主人）的生命，来源方不动；
   任一来源累计 21 即出局（承受方读法，counterIsLost）；
2. 翻转面板与面板共用同一套 ± 半屏 DOM：转 180° 后各人视角同构——
   每人从自己座位看都是「左 − 右 +」；
3. 手机竖持（桌面整体转 90°）下展开的特殊计数窗完整可见、不需要滚动
   （scrollHeight <= clientHeight），「指挥官伤害拖不下去」从根上消失。

未安装 playwright 的环境自动跳过；需要被测服务，复用根 conftest 的 base_url。
"""

import pytest

pytestmark = pytest.mark.ui

pw = pytest.importorskip("playwright")
from playwright.sync_api import sync_playwright  # noqa: E402

from test_ui_overflow import inject_font_scale, scaled_stylesheet  # noqa: E402

# 存档键升到 v2 后的合法数据（cmd[j] = 我承受的来自玩家 j 的指挥官伤害）
SEED_V2 = (
    "localStorage.setItem('powerlevel.counter.v2', JSON.stringify({"
    "count: 4, players: ["
    "{life: 30, poison: 0, cmd: [0, 0, 25, 0]},"
    "{life: 40, poison: 0, cmd: [0, 0, 0, 0]},"
    "{life: 40, poison: 0, cmd: [0, 0, 0, 0]},"
    "{life: 40, poison: 0, cmd: [0, 0, 0, 0]}]}))"
)


def open_counter(page, base_url):
    page.goto(base_url)
    # 落地页入口群组里的「开个计血器」——吸顶导航那份在输入视图是 hidden 的
    page.locator('.entry-link[data-counter-open]').click()
    page.wait_for_selector('#counter-view:not([hidden])')


def test_commander_damage_charges_the_receiver(base_url):
    """「来自玩家2 +1」：我的生命 −1、我的格子 +1，玩家2 的生命不动；减回对称。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()
            open_counter(page, base_url)

            mine = page.locator('.counter-player[data-player="0"]')
            source = page.locator('.counter-player[data-player="2"]')
            mine.locator('[data-extra-toggle]').click()

            mine.locator('.cp-mini[data-cmd="1"][data-opponent="2"]').click()
            assert mine.locator('[data-num]').inner_text() == '39'
            assert mine.locator('.cp-cmd-num[data-opponent="2"]').inner_text() == '1'
            assert source.locator('[data-num]').inner_text() == '40'

            mine.locator('.cp-mini[data-cmd="-1"][data-opponent="2"]').click()
            assert mine.locator('[data-num]').inner_text() == '40'
            assert mine.locator('.cp-cmd-num[data-opponent="2"]').inner_text() == '0'
            assert source.locator('[data-num]').inner_text() == '40'
            assert 'is-lost' not in (mine.get_attribute('class') or '')
        finally:
            browser.close()


def test_twentyone_from_one_source_puts_the_receiver_out(base_url):
    """预置存档：玩家1 承受玩家3 的指挥官伤害 25 → 玩家1 出局，玩家3 无事。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            context.add_init_script(SEED_V2)
            page = context.new_page()
            open_counter(page, base_url)

            mine = page.locator('.counter-player[data-player="0"]')
            assert 'is-lost' in (mine.get_attribute('class') or '')
            assert not mine.locator('[data-out]').is_hidden()

            source = page.locator('.counter-player[data-player="2"]')
            assert 'is-lost' not in (source.get_attribute('class') or '')
            assert source.locator('[data-out]').is_hidden()
        finally:
            browser.close()


def test_flip_panels_share_one_zone_layout(base_url):
    """± 半屏同构：我的面板「−在左」；翻转面板转 180° 后「−在屏幕右」=对面玩家同样左减右加。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()
            open_counter(page, base_url)

            def zone_x(panel_sel: str, life: str) -> float:
                box = page.locator(f'{panel_sel} .cp-zone[data-life="{life}"]').bounding_box()
                return box['x'] + box['width'] / 2

            # 我（玩家1，不翻转）：左 − 右 +
            assert zone_x('.counter-player[data-player="0"]', '-1') < zone_x('.counter-player[data-player="0"]', '1')
            # 玩家2（翻转 180°）：− 落在屏幕右半——对面座位的左手边
            assert zone_x('.counter-player[data-player="1"]', '-1') > zone_x('.counter-player[data-player="1"]', '1')
        finally:
            browser.close()


def test_three_player_seat_map_matches_the_layout(base_url):
    """3 人局：小地图格子跟面板真实方位走——我左列通吃、P1 上右、P2 下右。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()
            open_counter(page, base_url)
            page.click('[data-count-chip="3"]')

            # 我窗里的格子落位 = 对方面板在屏幕上的真实方位
            page.locator('.counter-player[data-player="0"] [data-extra-toggle]').click()
            for opponent, area in ((1, 'grid-area:1 / 2'), (2, 'grid-area:2 / 2')):
                cell = page.locator(
                    f'.counter-player[data-player="0"] .cp-cmd-num[data-opponent="{opponent}"]'
                ).locator('xpath=ancestor::span[@class="cp-cmd-cell"]')
                assert cell.get_attribute('style') == area
        finally:
            browser.close()


@pytest.mark.parametrize('vw,vh,scale', [(360, 800, 1.0), (360, 800, 1.3), (320, 700, 1.0), (320, 700, 1.3)])
def test_extra_window_fits_without_scrolling_on_phones(base_url, vw, vh, scale):
    """竖持手机（桌面转 90°）展开 ⋯：毒+指挥官完整可见，不需要任何拖动。"""
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": vw, "height": vh})
            page = context.new_page()
            page.goto(base_url)
            if scale != 1.0:
                inject_font_scale(page, scaled_stylesheet(page, scale))
            open_counter(page, base_url)

            panel = page.locator('.counter-player[data-player="0"]')
            panel.locator('[data-extra-toggle]').click()
            fit = panel.locator('[data-extra]').evaluate(
                'el => ({scroll: el.scrollHeight, client: el.clientHeight})'
            )
            assert fit['scroll'] <= fit['client'], (
                f"{vw}x{vh}@x{scale}: 特殊计数窗内容溢出 {fit['scroll']}>{fit['client']}，还得靠拖动才能看全"
            )
        finally:
            browser.close()
