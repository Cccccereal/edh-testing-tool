# 报告话术总表

报告里"生成出来的话"全部集中在前端 `cmd/server/web/config.js` 的 **`copy` 段**
（`window.PL_CONFIG.copy`）。改这一处，结果页导语、数据行、区块副题、图注、
指标名全部跟着换；改完 **把 `index.html` 里 `config.js?v=` 的版本号 +1** 再刷新
（不然 WebView 用旧缓存），无需重新构建。

占位符写法：`{key}`，由 app.js 实填。某条留空或删掉时回退到 app.js 内置的同义
文案，不会开天窗。

## 口音三条（写新话术前先读）

1. **不报口径**：「按官方卡牌限制」「结合整副牌强度」「六类构筑件里」这类
   程序性开场白是最重的 AI 味——直接说结论。
2. **结论在前，数字嵌句**：数字写进句子里（「35 对 37.7」），不用规格书括号。
3. **好话短说**：达标的事实一行带过（「地和颜色来源都够用」），篇幅留给问题。

## 导语（结果页开头整段，按顺序拼接）

| key                 | 何时出现        | 占位符                            | 当前文案                                                    |
| ------------------- | ----------- | ------------------------------ | ------------------------------------------------------- |
| `leadBracketHigher` | 强度档 > 限制档   | `{rules}` `{evaluated}`        | 按委员会评级算是 {rules} 档的牌，强度预计接近 {evaluated} 档，建议考虑一下对手的强度。 |
| `leadBracketSame`   | 两者一致        | `{rules}`                      | 委员会评级和预计强度都在 {rules} 档，大大方方玩。                           |
| `leadGapTop`        | 有可数的构筑缺口    | `{label}` `{gap}`              | 构筑比较缺{label}，增添 {gap}张左右为宜。                             |
| `leadWinconEmpty`   | 三条收尾路线全部挂零 | —                              | 取胜路线并未成型，有比较明显的终端缺陷。                                    |
| `leadNoGaps`        | 无任何缺口       | —                              | 构筑上没有明显缺口。                                              |
| `leadManaBothOk`    | 地数、颜色都达标    | —                              | 配地和法术力来源堪堪够用。                                           |
| `leadManaShort`     | 缺地（差 2 张以上） | `{word}` `{actual}` `{target}` | 地{word}（{actual} 对 {target}）                            |
| `leadManaSlightly`  | 缺地（差 1 张）   | 同上                             | 地比测算需求值略少                                               |
| `leadLandOk`        | 地数达标（只缺色）   | —                              | 地数比较充盈                                                  |
| `leadColorShort`    | 有颜色来源偏紧     | `{colors}`（如「蓝、绿」）             | {colors}来源比较紧缩                                          |

注：`leadManaShort`/`leadManaSlightly` 在测算地数不合理（<10 或 >60，玩具牌表
的回归外推值）时自动剥掉括号段，只留「地明显偏少」。

## 数据行（导语下面那行灰色小字）

| key / 词                  | 占位符              | 当前文案       |
| ------------------------ | ---------------- | ---------- |
| `dataGapsFew`            | `{labels}`（顿号连接） | {labels}较少 |
| `dataNoGaps`             | —                | 六类构筑件无偏差   |
| `dataColorShort`         | `{n}`            | {n}色法术力偏紧  |
| `dataColorOk`            | —                | 颜色够用       |
| `words.dataLandOk`       | —                | 地数够用       |
| `words.dataLandSlightly` | —                | 地比测算略少     |
| `words.dataLandShort`    | —                | 地明显偏少      |

Bracket 读写格式（`Bracket 1 → 4`）是刻意保留的英文术语（双语法则），不在话术表内。

## 区块副题

| key                           | 位置                  | 占位符                   | 当前文案                                  |
| ----------------------------- | ------------------- | --------------------- | ------------------------------------- |
| `noteManabaseLand`            | Manabase 副题·地数半句    | `{actual}` `{target}` | 地数实测 {actual}，预估需求 {target}           |
| `noteColorShort`              | Manabase 副题·颜色半句    | `{colors}`            | {colors}来源比较紧缩                        |
| `noteColorOk`                 | 同上（达标时）             | —                     | 法术力来源堪堪够用                             |
| `noteConstructionTop`         | The Build 副题        | `{label}` `{gap}`     | 缺口最深的是{label}，预期偏差 {gap}              |
| `noteConstructionWinconEmpty` | The Build 副题（三条收尾路线全零） | `{routes}`           | 取胜路线还没成型（{routes}三条收尾路线全空）            |
| `noteWinRoutesUnlined`        | The Build 副题（三条都没过线但没全零） | `{routes}`          | 收尾路线均未过线（{routes}，一条过线即可）             |
| `noteNoGaps`                  | The Build 副题（无缺口）   | —                     | 构筑件没什么大偏差 |

**收尾三选一口径（2026-12-18 修正，与 health.go `scoreRoleDeficits` 的 winCluster
同口径）**：气宗终端 / 剑宗终端 / 穿透是三条**替代的**收尾路线（文本致胜、大威胁
收尾、打穿阻挡），一条过线即有取胜路线。旧实现只看气宗终端一条挂零就判「取胜
路线没成型」，剑宗终端 6/5、穿透 7/6 已充分也会误说「三类皆空」。现在：三条
actual 全零才说「取胜路线没成型」（导语 + 副题强档）；三条都有缺口但没全零降为
副题提醒「均未过线」；任何一条过线就闭嘴。`{routes}` 由前端按 labels 覆盖后的
显示名拼接，改名自动跟随。

## 图注

| key             | 当前文案                                     |
| --------------- | ---------------------------------------- |
| `captionCurve`  | 法术力曲线——每档非地牌的张数，柱色区分永久物与法术               |
| `captionImpact` | 单卡权值与费用分布——每点一张牌，横轴法术力值、纵轴单份权值；虚线为非地牌均值。 |

散点图例（● 超均值 ● 低于均值）接在 `captionImpact` 后面，由代码生成、不占模板。

## 评分卡读数行 + CommanderSalt 建议中文化（2026-12-18）

| key        | 何时出现                | 占位符              | 当前文案                                                          |
| ---------- | ------------------- | ----------------- | ------------------------------------------------------------- |
| `readEdh`  | EDH 大分数下的一句读数行    | —                 | 0–10 的强度估计，量的是整副牌的「含金量」；实际按哪档玩，看评估 Bracket。           |
| `readSalt` | Salt 大分数下的一句读数行     | —                 | CommanderSalt 的强度估计；盐度衡量的是对手面对这套牌的体验——盐度高是「招人厌」，不是「更强」。      |
| `saltSummary` | Salt 建议开头（summary 句式可识别时） | `{n}` `{cause}` | CommanderSalt 判这套牌落在 {n} 档，主要因为{cause}。                      |

`saltSummaryCauses`：summary 里原因短语的字典（键 = 英文短语小写），现在只认识
"a power level above its wotc criteria read"；不认识的原因整句保留原文，不硬翻。

**CommanderSalt 建议词表（`saltSuggestions`，按上游 id 映射）**：上游 label/why
是英文，词表封闭（2026-12-18 盘点共 10 条：staxPresent、powerLevelExceedsWotcBracket、
manabaseQuality、winconDensity、staxDensity、interactionDensity、loosenStax、
addTwoCardCombo、addGameChangers、addTutors、addFastMana）。why 里内嵌的数字由
app.js 用正则从原句提取后填 `{n}`/`{m}`/`{b}`（winconDensity 的「N distinct paths
and M combo wins」、addGameChangers 的「from N to M or more」、句中 bracket X →
`{b}`），**提取不到整条回落英文原文，不硬造数字**；未收录的 id 同样回落英文，
排版不变（`.suggestion-item p` 本身是静音引用体）。上游加新词条时在
`saltSuggestions` 补一条即可。

## 术语已定（2026-12-15 拍板）

服务端指标 `wincon`/`finisher` 的名字已在前端改名：**胜负手 → 气宗终端**、
**终结者 → 剑宗终端**（`copy.labels` 覆盖，导语、副题、台账、常驻条、缺口词条、
对比表全部跟着换；导出的牌表与接口数据仍是服务端原名）。想再改措辞，直接编辑
`config.js` 里 `labels` 的两行。

原名「胜负手」是 wincon 的直译（将棋/围棋借词），当时候选与语感对比留档：

| 候选     | 语感                      | 备注                      |
| ------ | ----------------------- | ----------------------- |
| **赢法** | 牌手日常语（"这套牌的赢法是什么"），零翻译腔 | 台账「赢法 0 / 4」也顺       |
| 取胜手段   | 直白                      | 稍长、书面                   |
| 制胜牌    | 顺口                      | 只盖住"牌面写明获胜"，盖不住组合技/直伤路线 |
| 终结手段   | —                       | 与另一指标「终结者」撞车            |

## 不在话术表里的字符串（改它们要动别的文件）

- **服务端指标名与口径说明**（label + hint）：`internal/service/construction/tables.go`
  ——改名要连 fixtures（`tests/fixtures/*.json`）一起改并重编；前端 `copy.labels`
  覆盖只改显示。
- **限项 reason 行**（Game Changers / Fast Mana…的英文判定说明）：
  `internal/providers/edhpowerlevel/score.go` `computeBracket` 末尾。
- **静态说明行**（区块副题的兜底、提示）：`cmd/server/web/index.html`。
- 组牌器的指标名走 `config.js` 的 `buildMetrics`（本来就在本文件）。
