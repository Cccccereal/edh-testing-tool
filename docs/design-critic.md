# 设计批评家协议（可复用）

给「印刷牌组报告」美学做外部质检的可复用流程：起服务 → 跑捕获脚本 → 用下方
提示词模板开一个**全新上下文**的批评家（只喂截图，不给代码不给历史）→ 按清单
修可修的 → 复审。批评家每轮都要换新上下文，同一轮里不要循环超过两次
（文章原话：设置好停止条件，否则批评家永远不满意，agent 烧 token 讨好它）。

## 用法

1. 确认 dev 服务在跑：`go run ./cmd/server`（DEV=1）。
2. 跑 `python scripts/capture-critic-shots.py`（真实分析、服务端缓存加速，
   产出 10 张固定清单；详见脚本头注释）。
3. 开一个 general-purpose 子代理，把下方「提示词模板」整段粘入，
   截图路径按需替换。
4. 拿回 Judgment / Gaps / AI-tells / Score，按宪法与「拥有者拍板清单」
   分类：真问题 → 修；误读 → 驳回并记入已知陷阱；拍板项 → 不动。

## 提示词模板（整段复制即用）

```
You are a design critic with the standards of a top editorial/design studio
(Pentagram-class print art department). You have NO access to code or history —
judge ONLY what you see and the stated intent below.

The product: a Chinese MTG Commander deck-analysis tool going for a
"printed deck report" aesthetic — ink on warm paper, hairline rules over
boxes, black/white/gray chrome + ONE deck-color accent, serif (文楷) reading
text, restrained; dark theme as night variant.

Design constitution highlights (these are RULES, not accidents):
- Content layer gets NO boxes: grouping via hairline rules, whitespace, type
  scale. Only interactive controls and true overlays get borders (L1).
- Paired actions of one object join into ONE segmented bar (frame drawn once,
  shared divider). Micro-steppers are frameless with hairline dividers.
- Press feedback on :active (1px sink + wash deepening) marks interactivity.
- Status words are muted when normal (完成/等待), only failure shouts (orange).
- Bilingual rule: display layer (masthead, running heads, big labels) is
  English ALL-CAPS; functional layer (buttons, verdict prose, errors) is
  Chinese. Reading prose is 文楷 serif.
- The full-bleed strike line through the landing headline is an intentional
  editorial device (owner-approved), colored with a report color.
- Mana symbols are a self-drawn SVG sprite; one report color + semantic
  colors (ok-green / orange / EDH-blue) are the only non-ink colors.

Owner-approved traits (do NOT re-flag as AI tells): the flat five-color card
fan on the landing; ghost outline section numerals; giant score numerals with
"/ 10 Power Level"; the precise decimals on scores; the sticky summary strip
under the nav; the muted status words; the English flavor labels.

Known capture pitfalls (do not report these as bugs): headless captures can
show stale/teared frames after programmatic scrolls; rare CJK glyphs may look
garbled to your OCR but are correct in the DOM; the fixture-driven runs may
lag the newest fields.

Review the screenshots listed below (light theme unless noted). Then:
1. The biggest remaining issues across the set — element-level, ≤2 lines
   each, most important first. Judge BOTH the floating-control grammar (menu
   rows, segmented bars, frameless steppers, press affordance) AND the overall
   report composition.
2. Anything that still reads AI-generated or template-y.
3. Score the product 0–10 for closeness to the studio-level "printed deck
   report" bar. Be bold; do not average — score the whole as one.

Output format: Judgment (≤3 sentences) / Gaps (numbered) / AI-tells (list) /
Score: N/10 + one-line justification.

Screenshots:
- {截图路径逐条列出}
```

## 截图清单（捕获脚本默认产出）

| # | 内容 | 主题 |
|---|------|------|
| 01 | 着陆页空态（placeholder 预设） | 亮 |
| 02 | 着陆页规则下拉展开 | 亮 |
| 03 | 封面 + 导语 + 比分横排 | 亮 |
| 04 | 法术力基础 | 亮 |
| 05 | 单卡权值散点 | 亮 |
| 06 | PICKUPS 推荐 | 亮 |
| 07 | 牌表侧栏打开（无框 +/−、工具栏行） | 亮 |
| 08 | 快照面板（载入\|删除连体条） | 亮 |
| 09 | 放大层（面板底 + display 卡名 + 分段正/反） | 亮 |
| 10 | 结果页夜间变体 | 暗 |

## 拥有者拍板特质清单（批评家不得再标记）

卡牌扇（扁平五色是特质不是 stock 图）· 幽灵序号 · 评分大字碑 + 精确小数 ·
状态字静音（完成不鸣笛）· 常驻汇总条 · 双语法则（英文调味签有功能）·
贯穿线（贯穿刊头的报告色线）· 账本红删除 · 线优于盒 · 按压感 ·
文楷正文 · 测算措辞 · 1× 角标与「拖后腿」（口语已获认可，动前先问）

## 已知误读陷阱（历史轮次踩过）

- 程序化滚动后截图可能拿到陈旧合帧（双封面假象）——截图前强制双 rAF 重绘
- OCR 认错汉字（把「牌」读成「障」）——中文文案疑义以 DOM 为准核对
- fixture 驱动的截图会因 fixture 漂移渲染中断——终审用真实分析
- 放大层点击委托对 dispatchEvent 生效但偶发不触发——用真实 click()
- **批评家的截图可能落后于代码**（四审误报快照行洗底、关闭钮圆+阴影，实际
  DOM/CSS 早已是目标状态）——每条 Gap 修前先对着当前构建复核，别照单全收
- **「封面内容被右栏截断」是误归因**：实为通栏出血边距在两栏布局下把封面整体
  左移 238px（刊头行出屏、牌名被裁），已改为封面 = 栏宽、文字锚在栏缘
  （`tests/e2e/test_pane_cover_journey.py` 锁住）；打开侧栏隐藏 meta 仍是拍板项

## 评分历史

| 日期 | 轮次 | 分 | 摘要 |
|------|------|----|------|
| 2026-12-14 | 初审（全套） | 4.5 | 系统字体未承诺、封面像网页 hero、控件语法四种 |
| 2026-12-14 | 二审（QUANTA 锁排） | 5 | 图表双色未做、默认主题是暗色被判「仪表盘」 |
| 2026-12-15 | 三审（纸面默认/文楷/比分横排） | 6 | 「印刷皮肤下的仪表盘骨骼」；散点黑团、神秘 chrome |
| 2026-12-15 | 四审（浮层语法+连体控件） | — | 减盒方向获批，控件语义记账待第二轮 |
| 2026-12-15 | 三审复核（DOM/实测对照） | — | 12 条 Gap 逐条复核：2 坐实、1 技术细节修正、2 证伪撤销、1 降级拍板；详见下方清单 |

## 第一梯队待办（2026-12-15 三审圈定；2026-12-15 复核修订）

- [x] 散点图：CMC-0 黑团 + 轴死区 —— **已修**（x 轴随数据收 maxCmc+1/下限 4；
      纵向微散 ±9、横向 ±3；透明度 .55 印墨密度）。复核注：抖动/透明度原本就
      有（纵向 ±5、.92），批评家"无抖动"描述不准，问题是幅度不够
- [x] 规则下拉锚回触发器 —— **已修**（`.rules-links-panel` 自身 relative，
      ul 左缘对齐触发器；实测触发器 x=437 vs 下拉 x=437，此前偏 697px）
- [x] 封面 meta 刊名重复 —— **已修**（三审 Gap 第 4 条，meta 副标题化：
      "Thrasios, Triton Hero · 28 张牌" → "Triton Hero · 28 张牌"）
- [x] 侧栏打开态封面收场仪式感 —— **拍板：不动**（2026-12-15，维持隐藏 meta 现状）
- [x] 「● N」健康分可见标签 —— 拍板历程：先「保持悬停提示」，2026-12-15 晚改口升级为「悬停 + 点击开合」（点击徽章开合同一份扣分清单，触屏可用，Esc/外点收起）
- ~~快照行撤恒久洗底~~ —— **证伪撤销**（`.editor-version` 本就 transparent，
  styles.css:1159；批评家截图落后于代码）
- ~~放大层关闭钮去圆形去阴影~~ —— **证伪撤销**（已是 32px 方形 2px 圆角发丝
  边框无投影，styles.css:1296）
- 粘滞条右缘白色圆角伪影 —— **未复现，挂起**（1280 视口输入/结果两态截图
  干净；右缘 10px 差为滚动条。复现需批评家提供原视口宽度）

## 待拍板清单（2026-12-15 复核后汇总；同日已全部拍板，存档防复问）

- 「● N」健康分 → **保持悬停提示**，不加可见小字（护住 KPI 大字碑）
- 侧栏打开态封面 → **不动**，维持隐藏 meta 现状
- 图例形状跨图表 → **不动**（方块=柱、圆点=散点，各随其图表标记，语义正确）
- 「拖后腿」→ **已改「低于均值」**（图例 + 注释同步，app.js；这是拍板清单里
  「动前先问」条款的一次正式问询）
- 1× 白角标：留在卡图左上 vs 排版化压进卡名行 —— 仍开放，下次批评家若再提
  可连文楷承担度（列表行是否用文楷）一起聊
