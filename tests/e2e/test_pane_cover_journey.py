"""旅程⑦：牌表侧栏打开态的封面收拾——健康分/法术力标/张数 meta 被右栏截断，
打开侧栏时整体隐藏，关掉侧栏恢复完整封面。"""
import pytest
from playwright.sync_api import expect
from journey_lib import CANONICAL_URL, open_home, submit_analyze, wait_for_results

pytestmark = pytest.mark.ui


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
