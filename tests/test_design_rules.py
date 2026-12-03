"""设计规则的静态闸门：styles.css 不许再长出盒子、层级、硬阴影与彩色 chrome。

规则全文见 docs/design-rules.md。检查项：
1. border-radius 只允许三档令牌（全 2px）和五个字面值；
2. z-index 只允许三个令牌和局部层叠的 0/1；
3. position: fixed 只允许白名单里的四处；
4. 酸绿令牌（--acid*）不存在——强调色只有牌组色 --accent 一套；
5. 牌组色/纸色/语义色令牌存在；
6. 被否决的装饰不存在：胶片颗粒（混合层）、滚动显现动画、硬偏移阴影。
   幽灵序号（描边空心数字）与 display 标题是拥有者认可的「艺术特质」，放行。
违反任何一条都会在这里（进而在 CI）挂掉——想让规则松动，先改这里的白名单
和文档，让松动变成一次显式的决定。
"""

import re
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / "cmd" / "server" / "web" / "styles.css"

# 与 docs/design-rules.md 同步维护。
RADIUS_LITERALS = {"0", "2px", "4px", "50%"}
ZINDEX_LITERALS = {"0", "1"}
FIXED_ALLOWLIST = {".sticky-nav", "#deck-summary-bar", ".card-preview", ".card-zoom", "#toast-region", "#counter-view"}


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
    assert not offenders, "圆角超出令牌集合：\n" + "\n".join(offenders)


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


def test_acid_tokens_are_gone():
    css = CSS.read_text(encoding="utf-8")
    assert "--acid" not in css, "酸绿令牌应已退场（强调色只有牌组色 --accent 一套）"
    assert "rgba(200, 232, 74" not in css and "rgba(200,232,74" not in css, "酸绿字面量残留"
    assert "rgba(107, 138, 0" not in css and "rgba(107,138,0" not in css, "浅色主题酸绿字面量残留"


def test_semantic_tokens_exist():
    css = CSS.read_text(encoding="utf-8")
    for token in ("--r-control", "--r-pop", "--r-card",
                  "--z-nav", "--z-pop", "--z-modal",
                  "--accent:", "--accent-ink:", "--paper:", "--ok:", "--ink:", "--muted:"):
        assert token in css, f"缺少令牌 {token.rstrip(':')}"


def test_rejected_decorations_are_gone():
    css = CSS.read_text(encoding="utf-8")
    assert "scroll-reveal" not in css, "滚动显现动画应已删除"
    assert "mix-blend-mode" not in css, "胶片颗粒混合层应已删除"
    offsets = re.findall(r"box-shadow:\s*\d+px\s+\d+px\s+0", css)
    assert not offsets, f"硬偏移阴影应已删除：{offsets}"


def test_spacing_stays_on_the_4px_grid():
    """margin/padding/gap 的 px 值必须落在 4px 基格（--space-* 令牌天然满足），
    例外：0、≤2px 的发丝缝、百分比/auto，以及 calc()/max()/min() 组合值。"""
    offenders = []
    for selector, body in blocks(CSS.read_text(encoding="utf-8")):
        for dm in re.finditer(r"((?:margin|padding|gap)(?:-(?:top|right|bottom|left))?)\s*:\s*([^;{}]+);", body):
            value = dm.group(2).strip()
            low = value.lower()
            if any(k in low for k in ("var(", "calc(", "max(", "min(", "%", "rem", "auto")):
                continue
            for px in re.finditer(r"(-?\d+)px", value):
                n = abs(int(px.group(1)))
                if n % 4 == 0 or n <= 2:
                    continue
                offenders.append(f"{selector}: {dm.group(1)}: {value}")
                break
    assert not offenders, "间距离开 4px 基格（收进 --space-* 令牌或格点）：\n" + "\n".join(offenders[:10])
