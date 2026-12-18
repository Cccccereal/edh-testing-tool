// =============================================================================
// 手动调参区（tuning surface）
//
// 这里集中了前端所有"按产品判断调整"的数据调完刷新页面即生效（无需构建），
// 但注意与 Go 侧的口径约定：
//   - buildMetrics 的 target 必须与 internal/service/construction 的 targets
//     保持一致——侧栏进度条用这里的值显示，服务端缺口加权用 Go 侧的值计算，
//     两边漂移会让进度条误导（有镜像测试 frontend_mirror_test.go 把关）
//   - 分类口径（builder 的 lands/ramp/single 等）在 app.js 的
//     builderCardMatches，是 Go construction.Classify 的前端镜像，改时两边同步
// 更完整的调参地图见 docs/tuning.md
// =============================================================================
window.PL_CONFIG = Object.freeze({
  // 组牌器目标张数（主将 1 + 主板 99）
  buildTarget: 100,

  // 构筑指标目标值：组牌器侧栏进度条（id 顺序即显示顺序）
  buildMetrics: [
    { id: 'lands', label: '正向法力', target: 38 },
    { id: 'plan', label: '计划相关', target: 30 },
    { id: 'mass_interaction', label: '群体干扰', target: 6 },
    { id: 'single_interaction', label: '单体干扰', target: 12 },
    { id: 'draw_discard', label: '牌差件', target: 12 },
    { id: 'ramp', label: '加速', target: 10 }
  ],

  // Combo 分类：按 Spellbook 结果文本匹配的兜底关键词（fallback 为空时归 other）
  comboCategories: {
    win: { label: '制胜', fallback: ['win the game', 'opponents lose the game', 'target opponent loses the game'] },
    lifeloss: { label: '无限掉血', fallback: ['lifeloss'] },
    mana: { label: '无限法术力', fallback: ['mana'] },
    turns: { label: '额外回合', fallback: ['extra turn', 'infinite turn', 'near-infinite turn', 'additional combat', 'extra combat'] },
    mill: { label: '无限磨牌', fallback: ['mill'] },
    other: { label: '组合产物', fallback: [] }
  },

  // —— 报告话术（docs/copywriting.md 有逐条说明、占位符和示例）——
  // {key} 占位符由 app.js 实填；空串/缺省时回退到内置文案。改完把 index.html
  // 里 config.js?v= 的版本号 +1 再刷新，不然 WebView 用旧缓存
  copy: {
    // 术语覆盖：按指标 id 改服务端指标名（前端全部跟着换；导出数据仍是原名）。
    // 2026-12-15 拍板：胜负手 → 气宗终端，终结者 → 剑宗终端
    labels: {
      wincon: '气宗终端',
      finisher: '剑宗终端'
    },

    // 导语（结果页开头整段）。{rules}/{evaluated}: 规则下限与建议档位
    leadBracketHigher: '按委员会评级算是 {rules} 档的牌，强度预计接近 {evaluated} 档，建议考虑一下对手的强度。',
    leadBracketSame: '委员会评级和预计强度都在 {rules} 档，大大方方玩。',
    leadGapTop: '构筑比较缺{label}，增添 {gap}张左右为宜。',
    leadWinconEmpty: '取胜路线并未成型，有比较明显的终端缺陷。',
    leadNoGaps: '构筑上没有明显缺口。',

    // 导语·法术力句。{word}: 档位词（words.leadLandShort/Slightly），缺地时才带
    // 数字（{actual} 实测 / {target} 测算）；测算值不合理时自动退回不带数字的词
    leadManaBothOk: '配地和法术力来源堪堪够用。',
    leadManaShort: '地{word}（{actual} 对 {target}）',
    leadManaSlightly: '地比测算需求值略少',
    leadLandOk: '地数比较充盈',
    leadColorShort: '{colors}色来源比较紧缩',

    // 数据行（导语下面那行灰色小字）
    dataGapsFew: '{labels}较少',
    dataNoGaps: '六类构筑件无偏差',
    dataColorShort: '{n}色法术力偏紧',
    dataColorOk: '颜色够用',

    // 数据行·地数档位词
    words: {
      dataLandOk: '地数够用',
      dataLandSlightly: '地比测算略少',
      dataLandShort: '地明显偏少',
      leadLandShort: '明显偏少',
      leadLandSlightly: '比测算略少'
    },

    // 区块副题
    noteManabaseLand: '地数实测 {actual}，预估需求 {target}',
    noteColorShort: '{colors}色来源比较紧缩',
    noteColorOk: '法术力来源堪堪够用',
    noteConstructionTop: '缺口最深的是{label}，预期偏差 {gap}',
    // 收尾三选一（与健康分 winCluster 同口径）：{routes} = 三条收尾路线显示名
    noteConstructionWinconEmpty: '取胜路线还没成型（{routes}三条收尾路线全空）',
    noteWinRoutesUnlined: '收尾路线均未过线（{routes}，一条过线即可）',
    noteNoGaps: '构筑件没什么大偏差',

    // 图注
    captionCurve: '法术力曲线——每档非地牌的张数，柱色区分永久物与法术',
    captionImpact: '单卡权值与费用分布——每点一张牌，横轴法术力值、纵轴单份权值；虚线为非地牌均值。',

    // 评分卡读数行（大分数下的一句话，讲这个数怎么用）。口径细节仍归
    // provider-disclosure，这里只给用法
    readEdh: '0–10 的强度估计，量的是整副牌的「含金量」；实际按哪档玩，看评估 Bracket。',
    readSalt: 'CommanderSalt 的强度估计；盐度衡量的是对手面对这套牌的体验——盐度高是「招人厌」，不是「更强」。',

    // CommanderSalt 建议中文化。summary 是上游自由英文句，只翻认识的句式
    // （模板 + 原因短语字典）；原因不认识就整句保留原文，不硬翻。
    saltSummary: 'CommanderSalt 判这套牌落在 {n} 档，主要因为{cause}。',
    saltSummaryCauses: {
      'a power level above its wotc criteria read': '强度高过 WotC 规则口径的判读'
    },

    // 上游 label/why 按 id 映射（词表封闭，2026-12-18 盘点共 10 条）。why 里
    // 内嵌的数字由 app.js 从原句正则提取后填 {n}/{m}/{b}；提取不到整条回落
    // 英文原文——不硬造数字。未收录的 id 同样回落英文
    saltSuggestions: {
      staxPresent: { label: '锁牌成规模', why: '牌表里的锁牌密度不低，对面的出牌空间会被明显压缩。' },
      powerLevelExceedsWotcBracket: { label: '强度超出规则口径', why: '整副牌实际打出来有 {n} 档的强度，比单看 WotC 规则口径要高。' },
      manabaseQuality: { label: '法术力基础讲究', why: '地牌配比优化得当，法术力按曲线如期施放。' },
      winconDensity: { label: '取胜路线不止一条', why: '取胜路线有 {n} 条，其中组合技 {m} 条。' },
      staxDensity: { label: '锁牌与资源压制', why: '成规模的锁牌与资源压制拖慢对手，这套牌同时按自己的节奏推进。' },
      interactionDensity: { label: '干扰配置够量', why: '一套够量的解牌与反制，应对威胁的同时推进自己的计划。' },
      loosenStax: { label: '给锁牌减密度', why: '把过密的锁牌松一松，牌局不容易锁死，档位判读也会降下来。' },
      addTwoCardCombo: { label: '加一套双卡组合技', why: '加入能循环、锁场或取胜的双卡组合技，就会触发 {b} 档的判定条件。' },
      addGameChangers: { label: '加 Game Changer', why: 'Game Changer 从 {n} 张加到 {m} 张以上，牌组就会被推向 {b} 档。' },
      addTutors: { label: '加检索牌（tutor）', why: '牌表目前没有检索牌；补上 tutor 会把稳定性推向 {b} 档。' },
      addFastMana: { label: '加快手段力', why: '加速手段目前偏少；补石头与仪式法术会把牌组提速到 {b} 档。' }
    }
  }
});
