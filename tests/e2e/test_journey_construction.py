"""旅程②：构筑缺口报告（全栈）——六类指标的展示与 API 数据一致性。

断言前端渲染的账本行与 analyze 响应里的 construction_report 完全一致
（标签、顺序、actual/target 数值），即「一处定义两处用」的数据正确层。
2026-12-15 B1 改版：指标卡换成账本行（.construction-row），口径说明移进展开态。
"""

import pytest
from playwright.sync_api import expect

from journey_lib import CANONICAL_URL, open_home, submit_analyze, wait_for_results

pytestmark = pytest.mark.ui

# 术语覆盖（config.js copy.labels）：前端按 id 显示改名后的指标名
LABEL_OVERRIDES = {"wincon": "气宗终端", "finisher": "剑宗终端"}


def test_construction_report_journey(page, stubbed_server):
    open_home(page)
    _, payload = submit_analyze(page, url=CANONICAL_URL)
    wait_for_results(page)

    report = payload["construction_report"]
    assert report, "stub 牌组应产出构筑缺口报告"

    section = page.locator("#construction-section")
    expect(section).to_be_visible()

    rows = page.locator("#construction-metrics .construction-metric")
    expect(rows).to_have_count(len(report["metrics"]))

    # 每条账本行的标签与数值必须与 API 响应逐一对齐（顺序即渲染顺序）
    for index, metric in enumerate(report["metrics"]):
        row = rows.nth(index)
        # 名称格里 lands/wincon 还带 split 说明（"其中 36 地"），用包含断言
        expected_label = LABEL_OVERRIDES.get(metric["id"], metric["label"])
        expect(row.locator(".construction-row-label").first).to_contain_text(expected_label)
        expect(row.locator(".construction-row-count")).to_have_text(
            f"{metric['actual']} / {metric['target']}"
        )
        bar = row.locator(".construction-bar i")
        expect(bar).to_have_attribute(
            "data-pct",
            str(min(100, round(metric["actual"] / max(1, metric["target"]) * 100))),
        )
        gap = row.locator(".construction-row-gap")
        if metric["gap"] > 0:
            expect(gap).to_have_text(f"差 {metric['gap']}")
        else:
            expect(gap).to_have_text("已充分")

    # 展开态：口径说明（hint）移进了账本行的展开区
    first_metric = report["metrics"][0]
    if first_metric.get("hint"):
        rows.first.locator("summary").click()
        expect(rows.first.locator(".construction-hint")).to_have_text(first_metric["hint"])

    # stub 牌组的确定性事实：正向法力 = 36 张 Plains（Sol Ring 费用为 1，不计入 0 费快速法力）
    lands = next(m for m in report["metrics"] if m["id"] == "lands")
    assert lands["actual"] == 36
