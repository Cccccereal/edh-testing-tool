"""设计规则的静态闸门：styles.css 不许再长出新的盒子、层级和浮层。

规则全文见 docs/design-rules.md。三条硬约束：
1. border-radius 只允许三档令牌和五个字面值；
2. z-index 只允许三个令牌和局部层叠的 0/1；
3. position: fixed 只允许白名单里的五处。
违反任何一条都会在这里（进而在 CI）挂掉——想让规则松动，先改这里的白名单
和文档，让松动变成一次显式的决定。
"""

import re
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / "cmd" / "server" / "web" / "styles.css"

# 与 docs/design-rules.md 同步维护。
RADIUS_LITERALS = {"0", "4px", "4px 4px 0 0", "50%", "999px"}
ZINDEX_LITERALS = {"0", "1"}
FIXED_ALLOWLIST = {"body::before", ".sticky-nav", "#deck-summary-bar", ".card-preview", ".card-zoom"}


def blocks(css: str):
    """逐条产出 (selector, declarations)——对扁平 CSS 够用（@media 内层规则
    自然成块，媒体头自身不含声明）。"""
    for match in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        selector = match.group(1).strip().splitlines()[-1].strip()
        yield selector, match.group(2)


def declarations(block: str) -> dict:
    out = {}
    for chunk in block.split(";"):
        if ":" not in chunk:
            continue
        prop, value = chunk.split(":", 1)
        out[prop.strip()] = value.strip()
    return out


def test_radius_values_come_from_the_token_set():
    offenders = []
    for selector, body in blocks(CSS.read_text(encoding="utf-8")):
        radius = declarations(body).get("border-radius")
        if not radius:
            continue
        if radius.startswith("var(--r-") or radius in RADIUS_LITERALS:
            continue
        offenders.append(f"{selector}: border-radius: {radius}")
    assert not offenders, "圆角超出租令牌集合：\n" + "\n".join(offenders)


def test_zindex_values_come_from_the_token_set():
    offenders = []
    for selector, body in blocks(CSS.read_text(encoding="utf-8")):
        z = declarations(body).get("z-index")
        if not z:
            continue
        if z.startswith("var(--z-") or z in ZINDEX_LITERALS:
            continue
        offenders.append(f"{selector}: z-index: {z}")
    assert not offenders, "层级超出令牌集合（只许 --z-* 与局部 0/1）：\n" + "\n".join(offenders)


def test_position_fixed_stays_on_the_allowlist():
    offenders = []
    for selector, body in blocks(CSS.read_text(encoding="utf-8")):
        if declarations(body).get("position") != "fixed":
            continue
        if selector in FIXED_ALLOWLIST:
            continue
        offenders.append(f"{selector}: position: fixed")
    assert not offenders, "新的固定定位浮层要先过白名单（docs/design-rules.md）：\n" + "\n".join(offenders)


def test_tokens_exist():
    css = CSS.read_text(encoding="utf-8")
    for token in ("--r-control", "--r-pop", "--r-card", "--z-nav", "--z-pop", "--z-modal", "--z-grain"):
        assert f"{token}:" in css, f"缺少令牌 {token}"
