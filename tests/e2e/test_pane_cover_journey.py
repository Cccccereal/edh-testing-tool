"""旅程⑦：牌表侧栏打开态的封面收拾——健康分/法术力标/张数 meta 被右栏截断，
打开侧栏时整体隐藏，关掉侧栏恢复完整封面。

更正（2026-12-15）：当时的「被右栏截断」实为封面整体左移 238px——通栏出血边距
`margin: 0 calc(50% - 50vw)` 假设父容器在视口居中，侧栏打开后分析栏是两栏网格的
左栏。隐藏 meta 是拥有者拍板，保持不变；左移本身见下方两条几何回归。"""
import pytest
from playwright.sync_api import expect
from journey_lib import CANONICAL_URL, open_home, submit_analyze, wait_for_results

pytestmark = pytest.mark.ui


def _cover_geometry(page):
    """封面文字层与分析栏的几何：刊头行、牌名、张数行各自的 [左缘, 右缘]。"""
    return page.evaluate("""() => {
        const box = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left, b.right]; };
        return { column: box('#results'), masthead: box('.deck-masthead'), title: box('#deck-name'), issue: box('#deck-issue') };
    }""")


def _assert_inside_column(geo, label):
    lo, hi = geo['column']
    for name in ('masthead', 'title', 'issue'):
        left, right = geo[name]
        assert lo <= left and right <= hi, (
            f"{label}: {name} [{left:.0f}, {right:.0f}] 越出分析栏 [{lo:.0f}, {hi:.0f}]"
        )


def test_pane_open_keeps_cover_inside_column(page, stubbed_server):
    # 回归：刊头行整行跑到屏幕外、牌名开头被栏缘裁掉
    #（「Thrasios, Triton Hero」只剩「Triton Hero」）
    open_home(page)
    _, payload = submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)
    page.click('[data-deck-pane-open]')
    page.wait_for_timeout(400)
    _assert_inside_column(_cover_geometry(page), "侧栏打开")


def test_cover_stays_inside_column_at_1200(page, stubbed_server):
    # 同一个根因在侧栏关着时的另一面：旧内边距公式按 1280 手调，1264px 以下
    # 刊头/牌名比栏缘还靠左，开头被容器裁掉
    page.set_viewport_size({"width": 1200, "height": 800})
    open_home(page)
    _, payload = submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)
    _assert_inside_column(_cover_geometry(page), "1200px 侧栏关闭")


def test_pane_open_hides_cover_meta(page, stubbed_server):
    open_home(page)
    _, payload = submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)
    page.click('[data-deck-pane-open]')
    page.wait_for_timeout(400)
    state = page.evaluate("""() => ({
        pane: document.body.classList.contains('deck-pane-open'),
        colors: getComputedStyle(document.querySelector('#deck-colors')).display,
        badge: getComputedStyle(document.querySelector('.deck-health-badge')).display,
        meta: getComputedStyle(document.querySelector('#deck-meta')).display,
    })""")
    assert state['pane'] is True
    assert state['colors'] == 'none'
    assert state['badge'] == 'none'
    assert state['meta'] == 'none'
