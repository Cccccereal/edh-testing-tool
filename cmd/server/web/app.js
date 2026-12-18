// --- API 契约类型（编辑器提示用，不参与运行时） ---------------------------------
// docs/api/openapi.yaml 是接口契约的单一事实源；api-types.d.ts 由 `npm run gen:api`
// 从 spec 生成改接口时先改 spec、重新生成类型，下面这些 JSDoc 标注会自动跟随，
// 编辑器（TS language server）会即时标出字段名/类型对不上的地方
/** @typedef {import('./api-types').components['schemas']['Analysis']} Analysis */
/** @typedef {import('./api-types').components['schemas']['DisplayCard']} DisplayCard */
/** @typedef {import('./api-types').components['schemas']['HealthResult']} HealthResult */
/** @typedef {import('./api-types').components['schemas']['ManabaseReport']} ManabaseReport */
/** @typedef {import('./api-types').components['schemas']['ConstructionReport']} ConstructionReport */
/** @typedef {import('./api-types').components['schemas']['ResolvedCommander']} ResolvedCommander */

const form = document.querySelector('#analyze-form');
const input = document.querySelector('#deck-source');
const composerClear = document.querySelector('#composer-clear');
const submitButton = document.querySelector('#submit-button');
const message = document.querySelector('#form-message');
const loading = document.querySelector('#loading');
const results = document.querySelector('#results');
const warning = document.querySelector('#warning');
const retryButton = document.querySelector('#retry-button');
const inputView = document.querySelector('#input-view');
const resultsView = document.querySelector('#results-view');
const builderView = document.querySelector('#builder-view');
const navBackButton = document.querySelector('#nav-back');
const themeToggle = document.querySelector('#theme-toggle');
let currentDeckText = '';
/** @type {DisplayCard[]} */
let currentDeckCards = [];

// --- light deck editor state (pure front-end, direction A) ---------------------
// The editor works on a mutable copy of the analyzed deck. Every mutating action
// pushes the previous snapshot onto an undo stack (and clears redo); saved versions
// persist to localStorage keyed by the deck's source id.
const EDITOR_VERSIONS_KEY = 'powerlevel.deck.versions.v1';
let editorCards = [];           // mutable deck_cards array under edit
let editorUndo = [];            // snapshots before each applied action
let editorRedo = [];            // snapshots after each undone action
let editorDirty = false;        // true when a local edit has not been re-analyzed
const editorToolbar = document.querySelector('#editor-toolbar');
const editorAddInput = document.querySelector('#editor-add-card');
const editorAddButton = document.querySelector('#editor-add-submit');
const editorAddSuggestions = document.querySelector('#editor-add-suggestions');
const editorUndoButton = document.querySelector('#editor-undo');
const editorRedoButton = document.querySelector('#editor-redo');
const editorSaveVersionButton = document.querySelector('#editor-save-version');
const editorExportButton = document.querySelector('#editor-export');
const editorVersionsButton = document.querySelector('#editor-versions-toggle');
const editorVersionsPanel = document.querySelector('#editor-versions-panel');
const editorVersionsList = document.querySelector('#editor-versions-list');
const editorDirtyNote = document.querySelector('#editor-dirty-note');
const decklistFilterNote = document.querySelector('#decklist-filter-note');
const deckPane = document.querySelector('#deck-pane');
const deckNavToggle = document.querySelector('[data-deck-pane-open]');
const deckPaneTitle = document.querySelector('#deck-pane-title');
// Mana-value bucket currently selected on the curve (null = show the whole deck).
// Clicking the bucket's bar again clears the filter; a re-render resets it.
let curveSelectedMv = null;
let activeSourceId = '';
// 牌表视图：'list' 是「数量 + 牌名 + 费用」的文字行（默认——一屏能扫三十来张，
// 找牌不用翻卡图）；'grid' 是卡图网格。选择记在 localStorage。
const DECK_VIEW_KEY = 'powerlevel.deck.view';
let deckViewMode = readDeckViewMode();
// 收起的类型分组：每次编辑都会重渲染列表，记下来才不会加一张牌就全部展开
const collapsedDeckGroups = new Set();

// --- guided deck builder state ---------------------------------------------
const buildEntryButton = document.querySelector('#build-entry-button');
const builder = document.querySelector('#builder');
const builderClose = document.querySelector('#builder-close');
const builderCommanderInput = document.querySelector('#builder-commander');
const builderCommanderSuggestions = document.querySelector('#builder-commander-suggestions');
const builderStartButton = document.querySelector('#builder-start');
const builderMessage = document.querySelector('#builder-message');
const builderWorkflow = document.querySelector('#builder-workflow');
const builderCandidates = document.querySelector('#builder-candidates');
const builderSkip = document.querySelector('#builder-skip');
const builderLandsButton = document.querySelector('#builder-lands');
const builderLandsPanel = document.querySelector('#builder-lands-panel');
const builderLandsGrid = document.querySelector('#builder-lands-grid');
const builderStaplesButton = document.querySelector('#builder-staples');
const builderStaplesPanel = document.querySelector('#builder-staples-panel');
const builderStaplesCategories = document.querySelector('#builder-staples-categories');
const builderSidebar = document.querySelector('#builder-sidebar');
const builderComplete = document.querySelector('#builder-complete');
const builderBackEdit = document.querySelector('#builder-back-edit');
const builderExport = document.querySelector('#builder-export');
const builderAnalyze = document.querySelector('#builder-analyze');
const builderRandomButton = document.querySelector('#builder-random');
const builderCommanderPreview = document.querySelector('#builder-commander-preview');
const builderPartnerRow = document.querySelector('#builder-partner-row');
const builderPartnerInput = document.querySelector('#builder-partner');
const builderPartnerSuggestions = document.querySelector('#builder-partner-suggestions');
const builderPartnerAddButton = document.querySelector('#builder-partner-add');

// The draft being built: commander name + already-chosen mainboard card names.
let buildCommander = '';
let buildCommanders = [];      // resolved commander objects { name, card?, isPartner }
let buildChosen = [];           // card names (lowercase) already added to the draft
let buildCards = [];            // { name, card? } resolved rows for export/analysis
let buildColors = [];           // commander color identity (for basic-land gating)
let buildCandidates = [];       // currently displayed 3 candidates
let recentShown = [];           // sliding window of names shown (not chosen) in the last two refreshes

const BASIC_LANDS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes'];
const BUILD_TARGET = window.PL_CONFIG.buildTarget;

// Canonical WUBRG order for the color-pip composition and symbol mapping.
const MANA_COLORS = ['W', 'U', 'B', 'R', 'G'];

// --- 法术力符号（内联 SVG） ------------------------------------------------------
// 五色、无色与横置符号都是自绘的内联 SVG，不引第三方字体：镜像同步只管文件、
// 移动端壳也带不上 fonts/，内联 SVG 两边都不用额外照顾。配色沿用站点原有的
// 五色圆（.mana-symbol），图形取各自更深的一档——实体卡上的符号也是这么画的。
const MANA_DISC = { W: '#f9f6e8', U: '#6db7e3', B: '#6a6a74', R: '#e0674f', G: '#7fb06d', C: '#9aa0a6' };
const MANA_INK = { W: '#d3a93a', U: '#1d5a86', B: '#ece8dc', R: '#7c2113', G: '#21481d', C: '#3d4147' };
const MANA_NAMES = { W: '白', U: '蓝', B: '黑', R: '红', G: '绿', C: '无色', T: '横置' };
// 花括号记号认这些写法：数字、五色、无色、X、横置、混血、非瑞克西亚；
// 其余（{E}、{S}…）不在表里，原样保留
const MANA_TOKEN = /\{([0-9]{1,2}|[WUBRGCXT]|[WUBRG]\/[WUBRG2P])\}/gi;
const manaCoord = (value) => Number(value.toFixed(2));

// 白：太阳——中心圆 + 八道尖芒。芒的三个顶点按极坐标算，不手抄坐标
function sunGlyphPath() {
  const point = (radius, angle) => `${manaCoord(12 + radius * Math.cos(angle))} ${manaCoord(12 + radius * Math.sin(angle))}`;
  let path = 'M12 8.9a3.1 3.1 0 1 0 0 6.2a3.1 3.1 0 1 0 0-6.2Z';
  for (let ray = 0; ray < 8; ray++) {
    const angle = (Math.PI / 4) * ray;
    path += `M${point(10.3, angle)}L${point(4.4, angle - 0.31)}L${point(4.4, angle + 0.31)}Z`;
  }
  return path;
}

// 横置：顺时针绕大半圈的箭头，缺口留在正上方，箭头在左上、指向十二点
function tapArrowMarkup() {
  const centerX = 12;
  const centerY = 12.4;
  const radius = 5.6;
  const start = (-62 * Math.PI) / 180;
  const end = (232 * Math.PI) / 180;
  const at = (r, angle) => [centerX + r * Math.cos(angle), centerY + r * Math.sin(angle)];
  const pair = ([x, y]) => `${manaCoord(x)} ${manaCoord(y)}`;
  const [endX, endY] = at(radius, end);
  const tangent = [-Math.sin(end), Math.cos(end)];
  const normal = [Math.cos(end), Math.sin(end)];
  const arc = `M${pair(at(radius, start))}A${radius} ${radius} 0 1 1 ${manaCoord(endX)} ${manaCoord(endY)}`;
  // 箭头比弧线宽出一截——小到 17px 时也认得出是个箭头，而不是电源键
  const head = `M${pair([endX + tangent[0] * 4.2, endY + tangent[1] * 4.2])}` +
    `L${pair([endX + normal[0] * 3.1, endY + normal[1] * 3.1])}L${pair([endX - normal[0] * 3.1, endY - normal[1] * 3.1])}Z`;
  return `<path d="${arc}" fill="none" stroke="#26281f" stroke-width="2.3" stroke-linecap="round"/><path d="${head}" fill="#26281f"/>`;
}

// 图形单独成 symbol（currentColor），圆底在每次使用时现画——非瑞克西亚与
// 混血符号要换底色或半圆裁切，图形与底色分开才拼得出来
function installManaSprite() {
  const glyphs = {
    W: `<path d="${sunGlyphPath()}"/>`,
    U: '<path d="M12 4.3C10.5 7.3 6.9 11.3 6.9 14.3A5.1 5.1 0 0 0 17.1 14.3C17.1 11.3 13.5 7.3 12 4.3Z"/>',
    B: '<path fill-rule="evenodd" d="M12 5.3C8.5 5.3 6.3 7.9 6.3 11C6.3 12.9 7.3 14.1 8.7 14.8L8.7 17.6Q8.7 18.3 9.4 18.3L14.6 18.3Q15.3 18.3 15.3 17.6L15.3 14.8C16.7 14.1 17.7 12.9 17.7 11C17.7 7.9 15.5 5.3 12 5.3ZM9.8 9.6A1.5 1.8 0 1 0 9.8 13.2A1.5 1.8 0 1 0 9.8 9.6ZM14.2 9.6A1.5 1.8 0 1 0 14.2 13.2A1.5 1.8 0 1 0 14.2 9.6ZM12 12.5L12.6 14.3L11.4 14.3ZM10.5 15.9L11.1 15.9L11.1 18.3L10.5 18.3ZM12.9 15.9L13.5 15.9L13.5 18.3L12.9 18.3Z"/>',
    R: '<path fill-rule="evenodd" d="M12 4.3C13.3 6.9 16.7 8.6 16.7 12.9C16.7 15.5 15.1 17.7 12 17.7C8.9 17.7 7.3 15.5 7.3 12.9C7.3 11.3 8 10.2 9.1 9.1C9.2 10.5 9.9 11.2 10.6 11.4C10.2 8.9 10.9 6.3 12 4.3ZM12 12.4C12.9 13.3 13.7 13.9 13.7 14.9C13.7 15.9 12.9 16.5 12 16.5C11.1 16.5 10.3 15.9 10.3 14.9C10.3 13.9 11.1 13.3 12 12.4Z"/>',
    G: '<path d="M12 4.9L15.6 9.7L14.1 9.7L17.2 13.3L15.3 13.3L18.6 17L13.1 17L13.1 19.2L10.9 19.2L10.9 17L5.4 17L8.7 13.3L6.8 13.3L9.9 9.7L8.4 9.7Z"/>',
    C: '<path d="M7.6 7.2L16.4 7.2Q17.3 7.2 16.9 8L14.3 16.2Q14.1 16.8 13.5 16.8L10.5 16.8Q9.9 16.8 9.7 16.2L7.1 8Q6.7 7.2 7.6 7.2Z"/>'
  };
  const sprite = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sprite.setAttribute('aria-hidden', 'true');
  sprite.setAttribute('focusable', 'false');
  sprite.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  sprite.innerHTML = Object.entries(glyphs).map(([letter, glyph]) =>
    `<symbol id="mg-${letter.toLowerCase()}" viewBox="0 0 24 24"><g fill="currentColor">${glyph}</g></symbol>`).join('') +
    `<symbol id="ms-t" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="4.5" fill="#d9dbd2"/>${tapArrowMarkup()}</symbol>`;
  document.body.prepend(sprite);
}
installManaSprite();

// 圆底 + 图形：letter 是五色/无色字母；数字则直接写在灰底上（混血的 {2/W} 用）
function manaDisc(letter, disc, ink) {
  if (/^[0-9]{1,2}$/.test(letter)) {
    return `<circle cx="12" cy="12" r="12" fill="${MANA_DISC.C}"/><text x="12" y="12.4" text-anchor="middle" dominant-baseline="central" font-size="${letter.length > 1 ? 9.5 : 11}" font-weight="800" fill="#10120d">${letter}</text>`;
  }
  return `<circle cx="12" cy="12" r="12" fill="${disc || MANA_DISC[letter]}"/><use href="#mg-${letter.toLowerCase()}" style="color:${ink || MANA_INK[letter]}"/>`;
}

let manaHalfSeq = 0;
// 花括号里的一个记号 → 标记。labelled 为真时给读屏一个名字（规则文本里用）；
// 费用串整个容器已经 aria-hidden，单枚就不再报
function manaSymbolMarkup(body, labelled) {
  const token = String(body || '').toUpperCase();
  const access = (name) => (labelled ? ` role="img" aria-label="${escapeHTML(name)}"` : ' aria-hidden="true"');
  if (/^[0-9]{1,2}$/.test(token) || token === 'X') return `<i class="mana-pip"${access(token)}>${token}</i>`;
  if (token === 'T') return `<svg class="mana-s" viewBox="0 0 24 24"${access(MANA_NAMES.T)}><use href="#ms-t"/></svg>`;
  if (MANA_DISC[token]) return `<svg class="mana-s" viewBox="0 0 24 24"${access(MANA_NAMES[token])}>${manaDisc(token)}</svg>`;
  const phyrexian = token.match(/^([WUBRG])\/P$/);
  if (phyrexian) {
    const [, letter] = phyrexian;
    return `<svg class="mana-s" viewBox="0 0 24 24"${access(`${MANA_NAMES[letter]}（非瑞克西亚）`)}>${manaDisc(letter, '#2c2c35', MANA_DISC[letter])}</svg>`;
  }
  const hybrid = token.match(/^([WUBRG2])\/([WUBRG2])$/);
  if (hybrid) {
    const [, left, right] = hybrid;
    const clip = `mana-half-${++manaHalfSeq}`;
    return `<svg class="mana-s" viewBox="0 0 24 24"${access(`${MANA_NAMES[left] || left}/${MANA_NAMES[right] || right}`)}>` +
      `<defs><clipPath id="${clip}"><path d="M12 0A12 12 0 0 1 12 24L12 0Z"/></clipPath></defs>` +
      `${manaDisc(left)}<g clip-path="url(#${clip})">${manaDisc(right)}</g>` +
      '<path d="M12 0V24" stroke="rgba(16,18,13,.4)" stroke-width=".9"/></svg>';
  }
  return `{${body}}`;
}

function manaSymbolFor(color) {
  return manaSymbolMarkup(color, false);
}

// 把已转义文本里的花括号记号换成符号——规则文本与类型行后面的费用串都走这里
function symbolizeMana(escapedText) {
  return String(escapedText).replace(MANA_TOKEN, (match, body) => manaSymbolMarkup(body, true));
}

function oracleHTML(text) {
  return symbolizeMana(escapeHTML(text));
}

function manaCostMarkup(cost) {
  return String(cost || '').replace(MANA_TOKEN, (match, body) => manaSymbolMarkup(body, false));
}

// 「快速加基本地」的六枚圆钮：颜色字换成对应的法术力符号，全名留给读屏与悬停
const BASIC_LAND_NAMES = { Plains: '平原', Island: '海岛', Swamp: '沼泽', Mountain: '山脉', Forest: '树林', Wastes: '荒地' };
const BASIC_LAND_SYMBOL = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G', Wastes: 'C' };
document.querySelectorAll('[data-basic]').forEach((button) => {
  const land = button.dataset.basic;
  if (!BASIC_LAND_SYMBOL[land]) return;
  button.setAttribute('aria-label', `加一张${BASIC_LAND_NAMES[land]}`);
  button.title = BASIC_LAND_NAMES[land];
  button.innerHTML = manaSymbolMarkup(BASIC_LAND_SYMBOL[land], false);
});

// A card (basic lands excepted) is a singleton: one copy at most in the Commander
// mainboard. We check the authoritative draft list, not the name-only `buildChosen`
// set, so a quick-add can't slip in a second copy that the export would silently
// collapse back down to one.
function isBasicLandName(name) {
  return BASIC_LANDS.includes(String(name || '').trim());
}

// True when the draft may legally receive another copy of `name`.
function canAddBuildCard(name) {
  if (!name) return false;
  if (isBasicLandName(name)) return true;
  return !buildCards.some((card) => normalizeBuildName(card.name) === normalizeBuildName(name));
}

// Surface a transient reason the add was refused, without clobbering the in-flight
// "加载中…" state of a running suggestion request.
let buildRejectTimer = 0;
function noteBuildReject(message) {
  builderMessage.textContent = message;
  if (buildRejectTimer) clearTimeout(buildRejectTimer);
  buildRejectTimer = setTimeout(() => {
    builderMessage.textContent = '';
    buildRejectTimer = 0;
  }, 2800);
}

// Render the resolved-commander thumbnail + name into the preview strip under the
// commander input. Shows the primary plus (for a partner pair) the partner name.
/** @param {ResolvedCommander[]} commanders */
function renderCommanderPreview(commanders) {
  if (!Array.isArray(commanders) || commanders.length === 0) {
    builderCommanderPreview.hidden = true;
    builderCommanderPreview.innerHTML = '';
    return;
  }
  builderCommanderPreview.innerHTML = commanders.map((commander) => {
    const card = commander.card || {};
    // 用大图：预览条里放的是放大到画框的原画，小图会糊
    const previewImage = cardPreviewImage(card) || cardImage(card);
    const image = previewImage;
    const isPartner = commander.is_partner;
    const faces = picturedFacesOf(card);
    const faceData = faces.length > 1 ? ` data-faces="${escapeHTML(JSON.stringify(faces))}"` : '';
    return `
      <div class="builder-commander-preview-entry"${faceData} data-preview-src="${escapeHTML(previewImage)}" data-preview-name="${escapeHTML(commander.name)}" data-card-text="${escapeHTML(previewTextFor(card))}">
        <div class="builder-commander-crop">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(commander.name)}">` : ''}</div>
        <button type="button" class="card-zoom-button" data-zoom-src="${escapeHTML(previewImage)}" data-preview-name="${escapeHTML(commander.name)}" data-card-text="${escapeHTML(previewTextFor(card))}" aria-label="查看 ${escapeHTML(commander.name)} 大图">大</button>
        <div class="builder-commander-preview-body">
          <strong>${escapeHTML(commander.name)}</strong>
          ${isPartner ? '<small>可搭配 Partner / Friends Forever / 选择身世</small>' : ''}
        </div>
      </div>`;
  }).join('');
  builderCommanderPreview.hidden = false;
}

/** @returns {Promise<{error?: string, commanders?: ResolvedCommander[], color_identity?: ResolvedCommander['color_identity']}>} */
async function resolveCommanderPreview(names) {
  if (!names.length) {
    renderCommanderPreview([]);
    return {};
  }
  try {
    const response = await fetch('/api/v1/resolve-commanders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commanders: names })
    });
    const payload = await response.json();
    if (!response.ok) {
      return { error: payload.error?.message || '无法解析主将' };
    }
    return payload;
  } catch {
    return { error: '解析主将失败，请重试' };
  }
}

// After the primary commander is resolved, reveal the partner input only when the
// commander actually carries a partner relationship.
function syncPartnerUI(commanders) {
  const primary = commanders && commanders[0];
  if (primary && primary.is_partner) {
    builderPartnerRow.hidden = false;
  } else {
    builderPartnerRow.hidden = true;
  }
}

async function pickRandomCommander() {
  builderRandomButton.disabled = true;
  builderRandomButton.textContent = '抽取中…';
  builderMessage.textContent = '';
  try {
    const response = await fetch('/api/v1/random-commander', { method: 'POST' });
    const payload = await response.json();
    if (!response.ok) {
      builderMessage.textContent = payload.error?.message || '无法随机抽主将';
      return;
    }
    builderCommanderInput.value = payload.name || '';
    buildCommander = payload.name || '';
    buildCommanders = [{ name: payload.name, card: payload.card, is_partner: payload.is_partner }];
    renderCommanderPreview(buildCommanders);
    syncPartnerUI(buildCommanders);
  } catch {
    builderMessage.textContent = '随机抽主将失败，请重试';
  } finally {
    builderRandomButton.disabled = false;
    builderRandomButton.textContent = '随机抽主将';
  }
}

async function addPartnerCommander() {
  const secondary = builderPartnerInput.value.trim();
  if (!secondary) {
    builderMessage.textContent = '请输入搭档主将名称';
    return;
  }
  if (!buildCommanders.length) {
    builderMessage.textContent = '请先确定主将';
    return;
  }
  builderMessage.textContent = '';
  builderPartnerAddButton.disabled = true;
  try {
    const result = await resolveCommanderPreview([buildCommanders[0].name, secondary]);
    if (result.error) {
      builderMessage.textContent = result.error;
      return;
    }
    const commanders = result.commanders || [];
    buildCommanders = commanders.map((c) => ({ name: c.name, card: c.card, is_partner: c.is_partner }));
    buildColors = (result.color_identity || []).slice();
    buildCommander = buildCommanders.map((c) => c.name).join(' // ');
    renderCommanderPreview(buildCommanders);
    renderBuilderSidebar();
    builderPartnerInput.value = '';
  } catch {
    builderMessage.textContent = '添加搭档失败，请重试';
  } finally {
    builderPartnerAddButton.disabled = false;
  }
}

// 一键出地的地牌分类ID 与后端 service.LandCategories 对齐；点单类后按主将色组
// 过滤，再渲染可加入草稿的地牌小图
const LAND_CATEGORIES = [
  { id: 'shock', label: '电震' },
  { id: 'surveil', label: '刺探' },
  { id: 'original_dual', label: '老圈' },
  { id: 'verge', label: '边陲' },
  { id: 'scry', label: '占卜地' },
  { id: 'multiplayer', label: '多人地' },
  { id: 'fetch', label: '找地' },
  { id: 'triome', label: '三色圈' },
  { id: 'check', label: '检查地' },
  { id: 'reveal', label: '展示地' },
  { id: 'slow', label: '慢地' }
];

// 常见单卡分类ID 与后端 service.StapleCategories 对齐；点单类后按主将色组过滤
const STAPLE_CATEGORIES = [
  { id: 'ramp', label: '常见法术力增长' },
  { id: 'game-changer', label: '可用的 Game Changer' }
];

// construction metric targets (labels mirror the server's construction.Report).
// 目标值/标签在 config.js（window.PL_CONFIG.buildMetrics），与 Go 侧 targets 有镜像测试把关
const BUILD_METRICS = window.PL_CONFIG.buildMetrics;

function openBuilder() {
  builder.hidden = false;
  builderMessage.textContent = '';
  builderWorkflow.hidden = true;
  builderComplete.hidden = true;
  builderCommanderInput.value = '';
  buildCommander = '';
  buildCommanders = [];
  buildChosen = [];
  buildCards = [];
  buildColors = [];
  buildCandidates = [];
  recentShown = [];
  hasShownCompletePulse = false;
  builderCommanderPreview.hidden = true;
  builderCommanderPreview.innerHTML = '';
  builderPartnerRow.hidden = true;
  builderPartnerInput.value = '';
  // 组牌是独立的一层：盖掉输入层与结果层。返回由卡片头部的「返回输入」承担，
  // 导航返回按钮只留给内容很长的结果层，避免同一层两个一样的入口
  inputView.hidden = true;
  resultsView.hidden = true;
  builderView.hidden = false;
  hideDeckSummary();
  closeDeckPane({ focus: false });
  window.scrollTo(0, 0);
  builderCommanderInput.focus();
}

function closeBuilder() {
  builder.hidden = true;
  hideCommanderSuggestions();
  showInputView();
}

// --- commander autocomplete -------------------------------------------------
// Typeahead on the builder's commander field. Each keystroke debounces a query to
// the server, which filters Scryfall autocomplete down to cards legal as a
// Commander. Out-of-order responses are discarded via AbortController, and selected
// suggestions are simply written back into the input for the user to start with.
let commanderAutocompleteController = null;
let commanderAutocompleteTimer = null;
let commanderAutocompleteIndex = -1;

function commanderSuggestionItems() {
  return Array.from(builderCommanderSuggestions.querySelectorAll('[data-suggestion]'));
}

// 建议行：点击/回车填英文名（data-suggestion），展示文本在后面补简中译名
function suggestionLabel(suggestion) {
  if (typeof suggestion === 'string') return suggestion;
  return suggestion.chinese ? `${suggestion.name} · ${suggestion.chinese}` : suggestion.name;
}

function renderCommanderSuggestions(suggestions) {
  commanderAutocompleteIndex = -1;
  if (!suggestions || suggestions.length === 0) {
    hideCommanderSuggestions();
    return;
  }
  builderCommanderSuggestions.innerHTML = suggestions.map((suggestion) =>
    `<li role="option" data-suggestion="${escapeHTML(suggestion.name ?? suggestion)}">${escapeHTML(suggestionLabel(suggestion))}</li>`).join('') +
    '<li class="suggestions-hint" aria-hidden="true"><span class="kbd">↑↓</span> 选中<span class="kbd">↵</span> 采纳</li>';
  builderCommanderSuggestions.hidden = false;
}

function hideCommanderSuggestions() {
  commanderAutocompleteController?.abort();
  builderCommanderSuggestions.hidden = true;
  builderCommanderSuggestions.innerHTML = '';
  commanderAutocompleteIndex = -1;
}

function highlightCommanderSuggestion(index) {
  const items = commanderSuggestionItems();
  items.forEach((item, i) => {
    item.classList.toggle('active', i === index);
    if (i === index) item.scrollIntoView({ block: 'nearest' });
  });
}

async function queryCommanderSuggestions(query) {
  const value = String(query ?? '').trim();
  if (value.length < 2) {
    hideCommanderSuggestions();
    return;
  }
  commanderAutocompleteController?.abort();
  const controller = new AbortController();
  commanderAutocompleteController = controller;
  try {
    const response = await fetch(`/api/v1/commander-autocomplete?q=${encodeURIComponent(value)}`, { signal: controller.signal });
    const payload = await response.json();
    if (response.ok && Array.isArray(payload.suggestions)) {
      renderCommanderSuggestions(payload.suggestions);
    } else {
      hideCommanderSuggestions();
    }
  } catch (error) {
    // Aborted requests land here intentionally; anything else is a transient miss.
    if (error.name !== 'AbortError') hideCommanderSuggestions();
  }
}

function chooseCommanderSuggestion(name) {
  builderCommanderInput.value = name;
  hideCommanderSuggestions();
  builderCommanderInput.focus();
}

builderCommanderInput.addEventListener('input', () => {
  clearTimeout(commanderAutocompleteTimer);
  commanderAutocompleteTimer = setTimeout(() => queryCommanderSuggestions(builderCommanderInput.value), 220);
});

builderCommanderInput.addEventListener('keydown', (event) => {
  const items = commanderSuggestionItems();
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    commanderAutocompleteIndex = Math.min(commanderAutocompleteIndex + 1, items.length - 1);
    highlightCommanderSuggestion(commanderAutocompleteIndex);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    commanderAutocompleteIndex = Math.max(commanderAutocompleteIndex - 1, 0);
    highlightCommanderSuggestion(commanderAutocompleteIndex);
  } else if (event.key === 'Enter') {
    const active = items[commanderAutocompleteIndex];
    if (active) {
      event.preventDefault();
      chooseCommanderSuggestion(active.dataset.suggestion);
    }
  } else if (event.key === 'Escape') {
    hideCommanderSuggestions();
  }
});

builderCommanderInput.addEventListener('blur', () => {
  // Delay so a click on a suggestion lands before we tear the list down.
  setTimeout(hideCommanderSuggestions, 120);
});

builderCommanderSuggestions.addEventListener('mousedown', (event) => {
  const item = event.target.closest('[data-suggestion]');
  if (item) {
    event.preventDefault();
    chooseCommanderSuggestion(item.dataset.suggestion);
  }
});

// --- editor card autocomplete -------------------------------------------------
// Typeahead on the light editor's add-card input, reusing the same debounce +
// AbortController pattern as the commander field but against the (non-Commander
// filtered) card-autocomplete endpoint.
let editorAutocompleteController = null;
let editorAutocompleteTimer = null;
let editorAutocompleteIndex = -1;

function editorSuggestionItems() {
  return Array.from(editorAddSuggestions.querySelectorAll('[data-suggestion]'));
}

function renderEditorSuggestions(suggestions) {
  editorAutocompleteIndex = -1;
  if (!suggestions || suggestions.length === 0) {
    hideEditorSuggestions();
    return;
  }
  editorAddSuggestions.innerHTML = suggestions.map((suggestion) =>
    `<li role="option" data-suggestion="${escapeHTML(suggestion.name ?? suggestion)}">${escapeHTML(suggestionLabel(suggestion))}</li>`).join('') +
    '<li class="editor-add-hint" aria-hidden="true"><span class="kbd">↑↓</span> 选中<span class="kbd">↵</span> 添加</li>';
  editorAddSuggestions.hidden = false;
}

function hideEditorSuggestions() {
  editorAutocompleteController?.abort();
  editorAddSuggestions.hidden = true;
  editorAddSuggestions.innerHTML = '';
  editorAutocompleteIndex = -1;
}

function highlightEditorSuggestion(index) {
  const items = editorSuggestionItems();
  items.forEach((item, i) => {
    item.classList.toggle('active', i === index);
    if (i === index) item.scrollIntoView({ block: 'nearest' });
  });
}

async function queryEditorSuggestions(query) {
  const value = String(query ?? '').trim();
  if (value.length < 2) {
    hideEditorSuggestions();
    return;
  }
  editorAutocompleteController?.abort();
  const controller = new AbortController();
  editorAutocompleteController = controller;
  try {
    const response = await fetch(`/api/v1/card-autocomplete?q=${encodeURIComponent(value)}`, { signal: controller.signal });
    const payload = await response.json();
    if (response.ok && Array.isArray(payload.suggestions)) {
      renderEditorSuggestions(payload.suggestions);
    } else {
      hideEditorSuggestions();
    }
  } catch (error) {
    if (error.name !== 'AbortError') hideEditorSuggestions();
  }
}

function chooseEditorSuggestion(name) {
  editorAddInput.value = name;
  hideEditorSuggestions();
  editorAddInput.focus();
}

editorAddInput.addEventListener('input', () => {
  clearTimeout(editorAutocompleteTimer);
  editorAutocompleteTimer = setTimeout(() => queryEditorSuggestions(editorAddInput.value), 220);
});

editorAddInput.addEventListener('keydown', (event) => {
  const items = editorSuggestionItems();
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    editorAutocompleteIndex = Math.min(editorAutocompleteIndex + 1, items.length - 1);
    highlightEditorSuggestion(editorAutocompleteIndex);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    editorAutocompleteIndex = Math.max(editorAutocompleteIndex - 1, 0);
    highlightEditorSuggestion(editorAutocompleteIndex);
  } else if (event.key === 'Enter') {
    const active = items[editorAutocompleteIndex];
    if (active) {
      event.preventDefault();
      chooseEditorSuggestion(active.dataset.suggestion);
    }
  } else if (event.key === 'Escape') {
    hideEditorSuggestions();
  }
});

editorAddInput.addEventListener('blur', () => {
  setTimeout(hideEditorSuggestions, 120);
});

editorAddSuggestions.addEventListener('mousedown', (event) => {
  const item = event.target.closest('[data-suggestion]');
  if (item) {
    event.preventDefault();
    chooseEditorSuggestion(item.dataset.suggestion);
  }
});


// 一键出地：展开/收起八个地牌分类按钮点击单个分类按主将色组请求可用地牌，
// 渲染成可点选的小图，点某张地把它加入草稿再次点击已打开的分类会收起它
function toggleLandsPanel() {
  const visible = !builderLandsPanel.hidden;
  if (visible) {
    builderLandsPanel.hidden = true;
    return;
  }
  renderCategories(builderLandsGrid, LAND_CATEGORIES, 'data-land-category');
  builderLandsPanel.hidden = false;
}

// 常见单卡：展开/收起分类按钮，点单个分类按主将色组请求可用单卡并渲染成可点选
// 的小图，点某张常见单卡把它加入草稿再次点击已打开的分类会收起它
function toggleStaplesPanel() {
  const visible = !builderStaplesPanel.hidden;
  if (visible) {
    builderStaplesPanel.hidden = true;
    return;
  }
  renderCategories(builderStaplesCategories, STAPLE_CATEGORIES, 'data-staple-category');
  builderStaplesPanel.hidden = false;
}
// Render a grid of category buttons into `grid`, tagging each with `attribute`. Any
// previously rendered result area is left untouched (each category's result is placed
// in its own dedicated result box, so reopening a category does not duplicate it).
function renderCategories(grid, categories, attribute) {
  grid.innerHTML = categories.map((category) => `
    <button type="button" class="builder-land-category" ${attribute}="${category.id}">
      <strong>${category.label}</strong>
    </button>`).join('');
}

function addStapleCard(name, card, gameChanger) {
  if (!name) return;
  const key = normalizeBuildName(name);
  if (buildChosen.includes(key)) return;
  if (!canAddBuildCard(name)) {
    noteBuildReject('"' + name + '" 是重复普通牌，只能放一张（基本地除外）');
    return;
  }
  if (buildCapReached()) return;
  buildChosen.push(key);
  const entry = { name, card: card || { name, type_line: 'Artifact' } };
  if (gameChanger) entry.game_changer = true;
  buildCards.push(entry);
  renderBuilderSidebar();
  if (isBuilderComplete()) {
    noteBuilderComplete();
    // 无上限主将还能继续选：完成横幅之外同时换掉已选中的候选。
    if (buildUnbounded) refreshIfCandidateCollides();
  } else {
    refreshIfCandidateCollides();
  }
}

async function loadStapleCategory(categoryID) {
  const resultBox = document.querySelector('#builder-staples-result');
  if (!resultBox) return;
  if (resultBox.dataset.activeCategory === categoryID && !resultBox.classList.contains('collapsed')) {
    resultBox.classList.add('collapsed');
    resultBox.innerHTML = '';
    delete resultBox.dataset.activeCategory;
    return;
  }
  resultBox.dataset.activeCategory = categoryID;
  const category = STAPLE_CATEGORIES.find((item) => item.id === categoryID);
  resultBox.classList.remove('collapsed');
  resultBox.innerHTML = '<p class="editor-empty">正在加载单卡…</p>';
  try {
    const response = await fetch('/api/v1/build-staples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: categoryID, color_identity: buildColors })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || '无法加载单卡');
    const staples = Array.isArray(payload.staples) ? payload.staples : [];
    if (!staples.length) {
      resultBox.innerHTML = '<p class="editor-empty">该类别在你的主将色组内没有可用单卡</p>';
      return;
    }
    resultBox.innerHTML = `<div class="builder-lands-head"><strong>${escapeHTML(payload.category_label || category?.label || '')}</strong><small>点击加入草稿</small></div>
      <div class="builder-lands-cards">${staples.map((staple) => {
        const image = cardImage(staple.card);
        const card = staple.card || {};
        return `<button type="button" class="builder-land-card" data-staple-name="${escapeHTML(staple.name)}" data-staple-card="${escapeHTML(JSON.stringify(card))}" data-staple-gc="${staple.game_changer ? '1' : '0'}">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(staple.name)}">` : '<div class="builder-candidate-placeholder"></div>'}<span>${escapeHTML(staple.name)}</span></button>`;
      }).join('')}</div>`;
  } catch (error) {
    resultBox.innerHTML = `<p class="form-message">${escapeHTML(error.message || '加载失败')}</p>`;
  }
}

async function loadLandCategory(categoryID) {
  const resultBox = document.querySelector('#builder-lands-result');
  if (!resultBox) return;
  if (resultBox.dataset.activeCategory === categoryID && !resultBox.classList.contains('collapsed')) {
    resultBox.classList.add('collapsed');
    resultBox.innerHTML = '';
    delete resultBox.dataset.activeCategory;
    return;
  }
  resultBox.dataset.activeCategory = categoryID;
  const category = LAND_CATEGORIES.find((item) => item.id === categoryID);
  resultBox.classList.remove('collapsed');
  resultBox.innerHTML = '<p class="editor-empty">正在加载地牌…</p>';
  try {
    const response = await fetch('/api/v1/build-lands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: categoryID, color_identity: buildColors })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || '无法加载地牌');
    const lands = Array.isArray(payload.lands) ? payload.lands : [];
    if (!lands.length) {
      resultBox.innerHTML = '<p class="editor-empty">该类别在你的主将色组内没有可用地牌</p>';
      return;
    }
    resultBox.innerHTML = `<div class="builder-lands-head"><strong>${escapeHTML(payload.category_label || category?.label || '')}</strong><small>点击地牌加入草稿</small></div>
      <div class="builder-lands-cards">${lands.map((land) => {
        const image = cardImage(land.card);
        return `<button type="button" class="builder-land-card" data-land-name="${escapeHTML(land.name)}">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(land.name)}">` : '<div class="builder-candidate-placeholder"></div>'}<span>${escapeHTML(land.name)}</span></button>`;
      }).join('')}</div>`;
  } catch (error) {
    resultBox.innerHTML = `<p class="form-message">${escapeHTML(error.message || '加载失败')}</p>`;
  }
}

function addLandCard(name) {
  if (!name) return;
  if (!canAddBuildCard(name)) {
    noteBuildReject('"' + name + '" 已经在牌组里了，普通地同样受单卡限制');
    return;
  }
  if (buildCapReached()) return;
  buildChosen.push(normalizeBuildName(name));
  buildCards.push({ name, card: { name, type_line: 'Land' } });
  renderBuilderSidebar();
  if (isBuilderComplete()) {
    noteBuilderComplete();
    if (buildUnbounded) refreshIfCandidateCollides();
  } else {
    refreshIfCandidateCollides();
  }
}

function isBuilderComplete() {
  return buildCards.length + (buildCommanders.length || (buildCommander ? 1 : 0)) >= BUILD_TARGET;
}

// Track whether we've shown the 100-card completion animation. Reset when dropping
// below 100 or starting a new build, so users get visual feedback each time they
// complete the deck after editing.
let hasShownCompletePulse = false;
// 无上限主将（Rulebreaker，如 Whtz the Bibliophile 的 "no maximum deck size"）：
// 组牌不受 100 张硬顶约束，达标后仍可继续加牌。普通主将维持原有封顶行为。
let buildUnbounded = false;

function commanderAllowsUnboundedDeck() {
  return buildCommanders.some((c) => {
    const card = c.card || {};
    const text = `${card.oracle_text || ''} ${(card.faces || []).map((face) => face.oracle_text || '').join(' ')}`.toLowerCase();
    return text.includes('no maximum deck size');
  });
}

function buildCardCount() {
  return buildCards.length + (buildCommanders.length || (buildCommander ? 1 : 0));
}

function buildCapReached() {
  if (buildUnbounded) return false;
  return buildCardCount() >= BUILD_TARGET;
}

// 达成 100 张时的完成横幅与脉冲动画；文案随主将是否无上限切换。
function noteBuilderComplete() {
  const heading = builderComplete.querySelector('.builder-complete-head h3');
  const note = builderComplete.querySelector('.builder-complete-head .section-note');
  if (buildUnbounded) {
    if (heading) heading.textContent = '已组满 100 张，主将无上限';
    if (note) note.textContent = '主将允许超过 100 张，可继续加牌，或直接送去做完整分析';
  } else {
    if (heading) heading.textContent = '牌组已组满 100 张';
    if (note) note.textContent = '可继续微调（不会超过 100 张），或直接送去做完整分析';
  }
  builderComplete.hidden = false;
  if (!hasShownCompletePulse) {
    hasShownCompletePulse = true;
    builderSidebar.classList.add('complete-pulse');
    setTimeout(() => builderSidebar.classList.remove('complete-pulse'), 2000);
    builderComplete.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

// After a quick-add (land / basic / staple / candidate) puts a card into the draft,
// refresh the 3-choose-1 hand if any currently shown candidate is now already chosen.
// This keeps the visible hand from lingering on a card the user just added, without
// reordering or de-duplicating the random pool itself (scheme A).
function refreshIfCandidateCollides() {
  if (!buildCandidates.length || !buildCommander) return;
  const collided = buildCandidates.some((candidate) => {
    const key = normalizeBuildName(candidate.name);
    return buildChosen.includes(key) || buildCards.some((card) => normalizeBuildName(card.name) === key);
  });
  if (collided) nextBuildBatch();
}

async function startBuild() {
  const name = builderCommanderInput.value.trim();
  if (!name) {
    builderMessage.textContent = '请输入主将名称';
    return;
  }
  builderMessage.textContent = '';
  builderStartButton.disabled = true;
  builderStartButton.textContent = '加载中…';
  // 先按有上限处理，解析主将成功后再按牌面文本升级；解析失败不会沿用上局状态
  buildUnbounded = false;
  try {
    // Resolve the (single, or already-paired) commander(s) for color identity and
    // display data; the build-suggest call below only seeds the candidate hand.
    // If the user hand-typed a name that differs from the last resolved/random
    // commander, treat the input as a fresh single commandere (dropping any stale
    // partner state) rather than re-resolving the previous selection.
    const inputDiffers = !buildCommanders.length || buildCommanders.map((c) => c.name).join(' // ') !== name;
    const commanders = inputDiffers ? [{ name, card: null, is_partner: false }] : buildCommanders;
    const resolved = await resolveCommanderPreview(commanders.map((c) => c.name));
    if (resolved.error) {
      builderMessage.textContent = resolved.error;
      return;
    }
    buildCommanders = (resolved.commanders || []).map((c) => ({ name: c.name, card: c.card, is_partner: c.is_partner }));
    buildColors = (resolved.color_identity || []).slice();
    buildCommander = buildCommanders.map((c) => c.name).join(' // ');
    buildUnbounded = commanderAllowsUnboundedDeck();
    renderCommanderPreview(buildCommanders);
    syncPartnerUI(buildCommanders);

    const response = await fetch('/api/v1/build-suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commander: buildCommanders[0].name, chosen: [], seen: [], count: 3 })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || '无法加载主将建议');
    buildChosen = [];
    buildCards = [];
    recentShown = [];
    hasShownCompletePulse = false;
    builderWorkflow.hidden = false;
    builderComplete.hidden = true;
    const first = Array.isArray(payload.candidates) ? payload.candidates : [];
    rememberShown(first);
    applyBuildCandidates(first);
    renderBuilderSidebar();
  } catch (error) {
    builderMessage.textContent = error.message || '加载失败，请重试';
  } finally {
    builderStartButton.disabled = false;
    builderStartButton.textContent = '开始';
  }
}

// 组牌候选的异能文本里去掉类型行：类型已经单独列在名字下面，规则文本开头
// 再带一遍是重复。source 是卡（或它的简中印刷），按「\n\n」分块后整块相等的才丢
function dropTypeLines(text, source) {
  const typeLines = new Set([source || {}, ...((source && source.faces) || [])]
    .flatMap((face) => [face.type_line, face.chinese_type_line])
    .map((line) => String(line || '').trim())
    .filter(Boolean));
  return String(text || '').split('\n\n').filter((block) => !typeLines.has(block.trim())).join('\n\n');
}

function applyBuildCandidates(candidates) {
  buildCandidates = Array.isArray(candidates) ? candidates : [];
  builderCandidates.innerHTML = buildCandidates.map((card, index) => {
    // 缩略图直接用大图：宽屏下三张并排时卡图要放大到画框那么大，小图会糊；
    // 悬停预览本来也要加载这张
    const image = cardPreviewImage(card.card);
    const preview = image;
    const cardText = previewTextFor(card.card);
    const faces = picturedFacesOf(card.card);
    const faceSwitch = faceSwitchMarkup(faces);
    const faceData = faces.length > 1 ? ` data-faces="${escapeHTML(JSON.stringify(faces))}"` : '';
    const fills = (card.fills || []).map((id) => buildMetricLabel(id)).filter(Boolean).join(' · ');
    const gcBadge = card.game_changer ? '<span class="builder-gc-tag" title="Game Changer">GC</span>' : '';
    // 类型行看正面（多面牌两行拼起来太长）
    const typeLine = String(faces[0]?.type_line || card.card?.type_line || '').trim();
    return `
      <div role="button" tabindex="0" class="builder-candidate"${faceData} data-candidate="${index}" data-preview-src="${escapeHTML(preview)}" data-preview-name="${escapeHTML(card.name)}" data-card-text="${escapeHTML(cardText)}">
        <div class="builder-candidate-art">
          <div class="builder-candidate-crop">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(card.name)}">` : ''}</div>
          ${faceSwitch}
        </div>
        <div class="builder-candidate-body">
          <div class="builder-candidate-title">${gcBadge}<strong>${escapeHTML(card.name)}</strong></div>
          <div class="builder-candidate-facts"><span class="deck-row-cost" aria-hidden="true">${deckRowCost(card.card || {})}</span>${typeLine ? `<span>${escapeHTML(typeLine)}</span>` : ''}</div>
          <span class="builder-synergy">Synergy ${(Number(card.synergy) || 0).toFixed(2)}%</span>
          ${fills ? `<small>补足：${escapeHTML(fills)}</small>` : ''}
          <p class="builder-oracle">${oracleHTML(dropTypeLines(cardText, card.card))}</p>
        </div>
        <button type="button" class="card-zoom-button" data-zoom-src="${escapeHTML(preview)}" data-preview-name="${escapeHTML(card.name)}" data-card-text="${escapeHTML(cardText)}" aria-label="查看 ${escapeHTML(card.name)} 大图">大</button>
      </div>`;
  }).join('') || '<p class="editor-empty">没有更多建议了——可快速补基本地，或直接完成</p>';
  localizeBuilderCandidates();
}

// 三选一的异能直接铺在卡片行里（手机上缩略图读不了字、每张都点"大"太费劲）
// 中文可用时整段替换英文——与 hover 预览同一口径、共用页面级缓存；无简中的
// 卡保持英文，同时把行内 dataset 一并换成中文，让"大"图层同步
function localizeBuilderCandidates() {
  builderCandidates.querySelectorAll('.builder-candidate').forEach((row) => {
    const name = row.dataset.previewName;
    const oracle = row.querySelector('.builder-oracle');
    if (!name || !oracle) return;
    fetchChineseCard(name).then((zh) => {
      const block = zh ? dropTypeLines(chineseTextBlock(zh), zh) : '';
      if (!block) return;
      oracle.innerHTML = oracleHTML(block);
      row.dataset.cardText = block;
      row.dataset.zhLoaded = '1';
      row.querySelector('.card-zoom-button')?.setAttribute('data-card-text', block);
    });
  });
}

// Route card art through the server's /img cache proxy instead of hitting
// cards.scryfall.io directly: the proxy persists images on disk, retries
// transient failures, and serves stale copies when the CDN is unreachable —
// the same resilience the card JSON already gets. Non-Scryfall URLs and
// empty values pass through untouched.
function proxiedImage(url) {
  if (typeof url !== 'string' || !url.startsWith('https://cards.scryfall.io/')) return url;
  return '/img/' + url.slice('https://cards.scryfall.io/'.length);
}

// Scryfall 的 small(146px) 在 2x 屏上一放大就糊：缩略图一律优先 normal(488px)；
// 只有 small 时按路径段换算出 normal（/small/ → /normal/，每个印张两档都有）
function normalSizedImage(url) {
  if (typeof url !== 'string') return url;
  if (url.includes('/normal/')) return url;
  if (url.includes('/small/')) return url.replace('/small/', '/normal/');
  return url;
}
function cardImage(card) {
  const cardObj = card || {};
  const face = (cardObj.faces || []).find((f) => f.image_normal || f.image_small);
  return proxiedImage(normalSizedImage(cardObj.image_normal || cardObj.image_small || face?.image_normal || face?.image_small) || '');
}

// Prefer the larger face image for hover previews; falls back to the small grid
// image when the card has no normal-size art.
function cardPreviewImage(card) {
  const cardObj = card || {};
  return proxiedImage(cardObj.image_normal || cardObj.image_small || (cardObj.faces || []).find((face) => face.image_normal || face.image_small)?.image_normal || (cardObj.faces || []).find((face) => face.image_normal || face.image_small)?.image_small || '');
}

// 双面卡（MDFC/变身等）取"有独立卡图"的面：背面无图（如分裂卡共用一张图）
// 或单面卡都不产生切换牌表卡、组牌候选与放大层共用这一口径
function picturedFacesOf(card) {
  return Array.isArray(card?.faces) ? card.faces.filter((face) => face.image_small || face.image_normal) : [];
}

// 正/反切换按钮条容器需自带 data-faces（原始 face JSON，图 URL 在切换时
// 才走代理），点击由全局 .card-faces 委托处理；放大层的容器本身就是
// .card-faces，只注入按钮（faceSwitchButtons），避免双层网格
function faceSwitchButtons(faces) {
  if (!Array.isArray(faces) || faces.length < 2) return '';
  return faces.map((face, index) => `<button type="button" data-face="${index}" class="${index === 0 ? 'active' : ''}" aria-pressed="${index === 0}">${index === 0 ? '正面' : '反面'}</button>`).join('');
}

function faceSwitchMarkup(faces) {
  const buttons = faceSwitchButtons(faces);
  return buttons ? `<div class="card-faces">${buttons}</div>` : '';
}

function buildMetricLabel(id) {
  const metric = BUILD_METRICS.find((item) => item.id === id);
  return metric ? metric.label : id;
}

// The full drafted mainboard as card names — buildCards is authoritative and
// includes quick-added lands/staples that buildChosen (a name-only set fed by the
// 3-choose-1 path) misses. The server counts these against the construction
// template to weight the hand toward open gaps, so basic lands matter here.
function draftCardNames() {
  return buildCards.map((card) => card.name);
}

async function nextBuildBatch() {
  if (!buildCommander) return;
  // Every refresh draws a fresh random hand straight from the server. Cards shown
  // (but not chosen) in the last two refreshes are sent as `seen` so the server can
  // avoid bouncing them straight back; chosen cards remain permanently excluded.
  builderCandidates.innerHTML = '<p class="editor-empty">正在换一批…</p>';
  try {
    const response = await fetch('/api/v1/build-suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commander: buildCommander, chosen: draftCardNames(), seen: recentShown, count: 3 })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || '无法加载建议');
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    rememberShown(candidates);
    applyBuildCandidates(candidates);
  } catch (error) {
    builderCandidates.innerHTML = `<p class="form-message">${escapeHTML(error.message || '加载失败')}</p>`;
  }
}

// Record the cards just shown (only the ones not chosen yet) into a two-refresh
// sliding window, so the next two draws avoid re-offering them. We track by the
// normalized name; duplicates are collapsed.
function rememberShown(candidates) {
  const current = candidates.map((c) => normalizeBuildName(c.name)).filter(Boolean);
  recentShown = recentShown.concat(current);
  // Keep only the most recent two refreshes (up to 6 unique-ish entries).
  const windowSize = 6;
  const seen = new Set();
  const next = [];
  for (let i = recentShown.length - 1; i >= 0 && next.length < windowSize; i--) {
    const key = recentShown[i];
    if (key && !seen.has(key)) {
      seen.add(key);
      next.unshift(key);
    }
  }
  recentShown = next;
}

// Normalize a card name to its front-face, lowercased form so split cards
// ("X // Y") dedupe against the same card offered by its front face ("X").
function normalizeBuildName(name) {
  const trimmed = String(name ?? '').trim().toLowerCase();
  const idx = trimmed.indexOf(' // ');
  return idx > 0 ? trimmed.slice(0, idx).trim() : trimmed;
}

function addBuildCard(candidate) {
  if (!candidate?.name) return;
  const key = normalizeBuildName(candidate.name);
  if (buildChosen.includes(key)) return;
  if (!canAddBuildCard(candidate.name)) {
    noteBuildReject('"' + candidate.name + '" 是重复普通牌，只能放一张（基本地除外）');
    return;
  }
  buildChosen.push(key);
  const entry = { name: candidate.name, card: candidate.card || {} };
  if (candidate.game_changer) entry.game_changer = true;
  buildCards.push(entry);
  renderBuilderSidebar();
  if (isBuilderComplete()) {
    noteBuilderComplete();
    // 无上限主将选满 100 后继续三选一：换新一手，选过的候选不再回放。
    if (buildUnbounded) nextBuildBatch();
  } else {
    // Fetch a fresh random hand immediately; the un-picked cards vanish with it.
    nextBuildBatch();
  }
}

function addBasicLand(type) {
  const key = type.toLowerCase();
  const count = buildCards.filter((card) => card.name.toLowerCase() === key).length;
  // Basic lands (including the colorless Wastes) may appear in multiples; still avoid
  // exceeding the 100-card ceiling (unbounded commanders exempt).
  if (buildCapReached()) return;
  buildCards.push({ name: type, card: { name: type, type_line: `Basic Land — ${type}` } });
  renderBuilderSidebar();
  if (isBuilderComplete()) {
    noteBuilderComplete();
    if (buildUnbounded) refreshIfCandidateCollides();
  } else {
    refreshIfCandidateCollides();
  }
}

// Remove one copy of the named card from the draft. When the last copy is removed the
// name also leaves buildChosen, so the 3-choose-1 pool may offer it again on a later
// refresh. Dropping below 100 hides the completion banner again and resets the pulse
// flag so the next completion shows the green border animation once more.
function removeBuildCard(name) {
  if (!name) return;
  const index = buildCards.findIndex((card) => normalizeBuildName(card.name) === normalizeBuildName(name));
  if (index < 0) return;
  buildCards.splice(index, 1);
  const key = normalizeBuildName(name);
  const stillPresent = buildCards.some((card) => normalizeBuildName(card.name) === key);
  if (!stillPresent) {
    buildChosen = buildChosen.filter((chosen) => chosen !== key);
  }
  hasShownCompletePulse = false;
  builderComplete.hidden = true;
  renderBuilderSidebar();
}

// "继续微调" from the completed state: keep the workflow open so the user can keep
// editing the 100-card draft without ever exceeding the target.
function backToBuilderEdit() {
  builderComplete.hidden = true;
  builderWorkflow.hidden = false;
  renderBuilderSidebar();
}

function renderBuilderSidebar() {
  const current = {};
  for (const item of buildCards) {
    const card = item.card || {};
    for (const metric of BUILD_METRICS) {
      if (builderCardMatches(metric.id, card)) {
        current[metric.id] = (current[metric.id] || 0) + 1;
      }
    }
  }
  const total = buildCards.length + (buildCommanders.length || (buildCommander ? 1 : 0));

  // Aggregate the drafted mainboard by name so the list shows "2× Sol Ring" style
  // rows. Card objects are kept so a later hover preview can reuse their art.
  const byName = new Map();
  for (const item of buildCards) {
    const key = normalizeBuildName(item.name);
    const entry = byName.get(key) || { name: item.name, count: 0, card: item.card, game_changer: false };
    entry.count += 1;
    if (!entry.card?.name) entry.card = item.card;
    if (item.game_changer) entry.game_changer = true;
    byName.set(key, entry);
  }
  const chosenList = Array.from(byName.values())
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((entry) => `
      <li class="builder-chosen-item" data-preview-src="${escapeHTML(cardPreviewImage(entry.card) || '')}" data-preview-name="${escapeHTML(entry.name)}" data-card-text="${escapeHTML(previewTextFor(entry.card))}">
        <span class="builder-chosen-name">${entry.game_changer ? '<span class="builder-gc-tag" title="Game Changer">GC</span>' : ''}${escapeHTML(entry.name)}</span>
        <span class="builder-chosen-side">
          <strong class="builder-chosen-count">${entry.count}×</strong>
          <button type="button" class="builder-chosen-remove" data-remove-name="${escapeHTML(entry.name)}" title="移除一张" aria-label="移除 ${escapeHTML(entry.name)}">−</button>
        </span>
      </li>`).join('');

  const commanderBox = buildCommanders.length ? `
    <div class="builder-commander-box">
      <div class="builder-commander-box-head"><strong>主将</strong><span>${buildCommanders.length}</span></div>
      <ul class="builder-commander-box-list">${buildCommanders.map((commander) => {
        const card = commander.card || {};
        const image = cardImage(card) || cardPreviewImage(card);
        return `<li class="builder-commander-box-item" data-preview-src="${escapeHTML(cardPreviewImage(card) || image)}" data-preview-name="${escapeHTML(commander.name)}" data-card-text="${escapeHTML(previewTextFor(card))}">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(commander.name)}">` : '<div class="builder-candidate-placeholder"></div>'}<span>${escapeHTML(commander.name)}</span></li>`;
      }).join('')}</ul>
    </div>` : '';

  builderSidebar.innerHTML = `
    <div class="builder-progress"><strong>${total}</strong><span>/ ${BUILD_TARGET} 张</span></div>
    ${commanderBox}
    ${BUILD_METRICS.map((metric) => {
      const actual = current[metric.id] || 0;
      const pct = Math.min(100, Math.round((actual / Math.max(1, metric.target)) * 100));
      return `<div class="builder-metric"><div class="builder-metric-head"><span>${metric.label}</span><strong>${actual} / ${metric.target}</strong></div><div class="builder-metric-bar"><i style="width:${pct}%"></i></div></div>`;
    }).join('')}
    <div class="builder-color-identity"><span>主将色组</span><strong class="mana-s-row">${(buildColors || []).length ? (buildColors || []).map((color) => manaSymbolFor(color)).join('') : '无色'}</strong></div>
    <div class="builder-chosen">
      <div class="builder-chosen-head"><strong>已选牌</strong><span>${buildCards.length}</span></div>
      ${chosenList ? `<ul class="builder-chosen-list">${chosenList}</ul>` : '<p class="builder-chosen-empty">还没有选择任何牌</p>'}
    </div>`;
}

// A client-side mirror of the server's construction.Classify for live "正向法力"
// and category counts. It intentionally treats "lands" as "net-positive mana": a
// land OR a 0-cost artifact that produces mana (Sol Ring, Mox, Lotus Petal).
function builderCardMatches(id, card) {
  const text = String((card.oracle_text || '') + ' ' + (card.faces || []).map((face) => face.oracle_text || '').join(' ')).toLowerCase();
  const typeLine = String((card.type_line || '') + ' ' + (card.faces || []).map((face) => face.type_line || '').join(' ')).toLowerCase();
  const cmc = Number(card.cmc);
  switch (id) {
    case 'lands': {
      const isLand = typeLine.includes('land');
      const isFastMana = cmc === 0 && typeLine.includes('artifact') && /\badd\b/.test(text);
      return isLand || isFastMana;
    }
    case 'mass_interaction':
      return text.includes('each player') || text.includes('all creatures') || text.includes('destroy all') || text.includes('exile all');
    case 'single_interaction':
      if (text.includes('target') && (text.includes('destroy') || text.includes('exile') || text.includes('counter target') || text.includes('return target'))) return true;
      if (text.includes('damage to any target') && !text.includes('each creature')) return true;
      if (text.includes('enchanted creature') && (text.includes("can't attack") || text.includes("doesn't untap"))) return true;
      if (text.includes('gains control of target')) return true;
      return false;
    case 'draw_discard':
      return text.includes('draw a card') || text.includes('draw cards') || text.includes('draw that many') || text.includes('discard');
    case 'ramp':
      if (typeLine.includes('land')) return false;
      if (text.includes('add {') || text.includes('additional land') || text.includes('search your library for a basic land') || text.includes('costs {')) return true;
      // 无符号写法的产法力（Arcane Signet 等）
      if (text.includes('add one mana of any')) return true;
      // 一换一换地（Crop Rotation 式）是检索不是加速
      if (text.includes('search') && text.includes('land') && text.includes('battlefield') && !text.includes('sacrifice a land')) return true;
      return false;
    case 'plan':
      return text.includes('token') || text.includes('proliferate') || text.includes('infect') || text.includes('poison') || text.includes('whenever');
    default:
      return false;
  }
}

function builderToDeckText() {
  const commanderNames = buildCommanders.length ? buildCommanders.map((c) => c.name) : (buildCommander ? [buildCommander] : []);
  const commanderLines = commanderNames.map((name) => `1 ${name}`);
  const counts = new Map();
  for (const card of buildCards) {
    const key = normalizeBuildName(card.name);
    // Keep the canonical (Scryfall-origin) name for display, but count by key so
    // split/DFC reprints of the same card still aggregate correctly.
    if (!counts.has(key)) counts.set(key, { name: card.name, count: 0 });
    counts.get(key).count += 1;
  }
  // Sort the aggregated entries by name so the exported list is deterministic
  // (insertion order is just click order) and matches the canonical deck text.
  const mainboardLines = Array.from(counts.values())
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((entry) => `${entry.count} ${entry.name}`);
  return `Commander\n${commanderLines.join('\n')}\n\nDeck\n${mainboardLines.join('\n')}`;
}

buildEntryButton.addEventListener('click', openBuilder);
builderClose.addEventListener('click', closeBuilder);
builderStartButton.addEventListener('click', startBuild);
builderSkip.addEventListener('click', nextBuildBatch);
builderLandsButton.addEventListener('click', toggleLandsPanel);
builderStaplesButton.addEventListener('click', toggleStaplesPanel);
builderRandomButton.addEventListener('click', pickRandomCommander);
builderPartnerAddButton.addEventListener('click', addPartnerCommander);
// Collapse/expand the two provider result cards when their top bar is clicked.
document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-card-toggle]');
  if (!toggle) return;
  const card = toggle.closest('.result-card');
  if (!card) return;
  const collapsed = card.classList.toggle('collapsed');
  toggle.setAttribute('aria-expanded', String(!collapsed));
});
// Expand/collapse the CommanderSalt suggestion groups whose contents default to
// collapsed (当前档位原因 / 提高强度建议). Delegated so dynamically-inserted groups work.
document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-suggestion-toggle]');
  if (!toggle) return;
  const group = toggle.closest('[data-suggestion-group]');
  if (!group) return;
  const collapsed = group.classList.toggle('is-collapsed');
  toggle.setAttribute('aria-expanded', String(!collapsed));
});

// Collapse/expand the big result sections (法术力基础 / 构筑概览 / 关联卡牌 / 构筑缺口推荐 /
// 完整牌表). Delegated so clicking the heading or its "收起/展开" chip toggles the whole
// section; the deck-actions inside a heading are NOT toggled by way of being sibling
// content, so the copy/export buttons stay usable regardless.
document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-section-toggle]');
  if (!toggle) return;
  // Ignore clicks on action buttons nested inside the header (copy decklist, etc.),
  // but allow the section-heading-toggle button itself
  if (event.target.closest('[data-section-actions]') && !event.target.closest('.section-heading-toggle')) return;
  const section = toggle.closest('.catalog-section');
  if (!section) return;
  const collapsed = section.classList.toggle('is-collapsed');
  toggle.setAttribute('aria-expanded', String(!collapsed));
  const chip = toggle.querySelector('.section-heading-toggle');
  if (chip) chip.textContent = collapsed ? '展开' : '收起';
});

// Shared state setter for the big result sections: keeps the collapsed class,
// aria-expanded, and the 收起/展开 chip in sync no matter who folds a section.
function setSectionCollapsed(sectionId, collapsed) {
  const section = document.getElementById(sectionId);
  if (!section) return;
  section.classList.toggle('is-collapsed', collapsed);
  const toggle = section.querySelector('[data-section-toggle]');
  if (toggle) toggle.setAttribute('aria-expanded', String(!collapsed));
  const chip = section.querySelector('.section-heading-toggle');
  if (chip) chip.textContent = collapsed ? '展开' : '收起';
}
builderExport.addEventListener('click', () => exportDecklistText(builderExport, builderToDeckText()));
builderAnalyze.addEventListener('click', () => {
  input.value = builderToDeckText();
  autoGrowSource();
  closeBuilder();
  analyze();
});
builderBackEdit.addEventListener('click', backToBuilderEdit);

// 候选卡是 role="button" 的 div，回车 / 空格也要能选（键盘用户的唯一途径）；
// 焦点在卡内嵌的「大」钮或翻面钮上时让位给它们自己的点击行为
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const candidate = event.target.closest?.('[data-candidate]');
  if (!candidate) return;
  if (event.target.closest('.card-zoom-button, .card-faces button')) return;
  event.preventDefault();
  const data = buildCandidates[Number(candidate.dataset.candidate)];
  if (data) addBuildCard(data);
});

// Delegate builder candidate clicks through the global click listener. Basic lands
// are wired here, self-contained and gated to the commander's color identity is
// optional; all five are offered for simplicity.
document.addEventListener('click', (event) => {
  const candidateButton = event.target.closest('[data-candidate]');
  if (candidateButton) {
    // Ignore clicks on the zoom button and the face switch inside a candidate
    if (event.target.closest('.card-zoom-button, .card-faces button')) return;
    const index = Number(candidateButton.dataset.candidate);
    const candidate = buildCandidates[index];
    if (candidate) addBuildCard(candidate);
    return;
  }
  const landCategory = event.target.closest('[data-land-category]');
  if (landCategory) {
    loadLandCategory(landCategory.dataset.landCategory || '');
    return;
  }
  const landCard = event.target.closest('[data-land-name]');
  if (landCard) {
    addLandCard(landCard.dataset.landName || '');
    return;
  }
  const stapleCategory = event.target.closest('[data-staple-category]');
  if (stapleCategory) {
    loadStapleCategory(stapleCategory.dataset.stapleCategory || '');
    return;
  }
  const stapleCard = event.target.closest('[data-staple-name]');
  if (stapleCard) {
    let card = {};
    try {
      card = JSON.parse(stapleCard.dataset.stapleCard || '{}');
    } catch {
      card = {};
    }
    const isGc = stapleCard.dataset.stapleGc === '1';
    addStapleCard(stapleCard.dataset.stapleName || '', card, isGc);
    return;
  }
  const basicButton = event.target.closest('[data-basic]');
  if (basicButton) {
    addBasicLand(basicButton.dataset.basic || '');
    return;
  }
  const removeButton = event.target.closest('[data-remove-name]');
  if (removeButton) {
    removeBuildCard(removeButton.dataset.removeName || '');
    return;
  }
});

retryButton?.addEventListener('click', () => {
  showInputView();
  input.focus();
});

navBackButton?.addEventListener('click', () => {
  // 窄屏牌表整页开着时，返回键先回结果页（标签此时是「返回结果」）
  if (deckPageActive) {
    closeDeckPane();
    return;
  }
  showInputView();
  input.focus();
});

composerClear?.addEventListener('click', () => {
  input.value = '';
  autoGrowSource();
  composerClear.hidden = true;
  input.focus();
});

// Clicking a mana-curve bar switches the drill-down panel next to the curve to the
// cards of that mana value (and filters the deck list in the drawer if it is open);
// clicking the same bar again clears the selection and falls back to the tallest bar.
document.addEventListener('click', (event) => {
  const row = event.target.closest('.manabase-curve-row');
  if (!row) return;
  const mv = row.dataset.manaValue;
  if (mv === undefined || mv === '') return;
  const value = Number(mv);
  curveSelectedMv = curveSelectedMv === value ? null : value;
  document.querySelectorAll('.manabase-curve-row').forEach((r) => {
    r.classList.toggle('is-selected', Number(r.dataset.manaValue) === curveSelectedMv);
  });
  renderManaValueDrill();
  // Re-render from the current editor state so the filter applies to live edits too.
  renderDeckCards(editorCards.length ? editorCards : currentDeckCards);
});

// Theme toggle
themeToggle.addEventListener('click', () => {
  const root = document.documentElement;
  const isLight = root.classList.toggle('light-mode');
  themeToggle.textContent = isLight ? '亮色' : '暗色';
  // 浏览器「屏蔽站点数据」会让这里抛 SecurityError——主题记忆丢了可以接受，
  // 冒泡出去把整个脚本的后续初始化打断不行
  try { localStorage.setItem('theme', isLight ? 'light' : 'dark'); } catch { /* 存储不可用就只在本次会话生效 */ }
});

// Load saved theme preference：默认纸面（印刷概念），head 的内联脚本已先上
// light-mode；只有显式存过 'dark' 才回到暗色
try {
  if (localStorage.getItem('theme') === 'dark') {
    document.documentElement.classList.remove('light-mode');
    themeToggle.textContent = '暗色';
  } else {
    themeToggle.textContent = '亮色';
  }
} catch { themeToggle.textContent = '亮色'; }

// --- 牌表侧栏（宽屏右栏 / 窄屏整页） -------------------------------------------
// 宽屏（≥1200px）：牌表是结果右侧的常驻栏，文档流的一部分——不遮内容、不锁
// 滚动，开合只是布局切换（非模态）。窄屏：与输入页/结果页平级的整页，Esc 或
// 「返回结果」回结果页并还原滚动位置。开合选择记在本机，下次分析宽屏接着开。
const deckWideQuery = window.matchMedia('(min-width: 1200px)');
const DECK_PANE_KEY = 'powerlevel.deck.pane.v1';
let deckPageActive = false; // 窄屏整页态：结果区被换下
let deckPageScrollY = 0;    // 进整页前的滚动位置，回去时还原

function deckPanePref() {
  try { return localStorage.getItem(DECK_PANE_KEY) === 'open' ? 'open' : 'closed'; } catch { return 'closed'; }
}
function rememberDeckPane(open) {
  try { localStorage.setItem(DECK_PANE_KEY, open ? 'open' : 'closed'); } catch { /* 存储不可用就只在本次会话生效 */ }
}

// 焦点落点：开 → 侧栏题头（tabindex=-1）；关 → 导航上的「牌表编辑」钮
function openDeckPane({ focus = true } = {}) {
  if (!deckPane || !deckPane.hidden) return;
  deckPane.hidden = false;
  rememberDeckPane(true);
  syncDeckPaneMode();
  syncDeckPaneToggleState();
  if (focus) deckPaneTitle?.focus();
}
function closeDeckPane({ focus = true } = {}) {
  if (!deckPane || deckPane.hidden) return;
  deckPane.hidden = true;
  rememberDeckPane(false);
  syncDeckPaneMode();
  syncDeckPaneToggleState();
  if (focus) deckNavToggle?.focus();
}
function syncDeckPaneToggleState() {
  deckNavToggle?.setAttribute('aria-expanded', String(Boolean(deckPane && !deckPane.hidden)));
}

// 宽窄切换/开合时的两侧同步：宽屏 → 结果区在左、侧栏在右（body.deck-pane-open
// 决定两列网格）；窄屏 → 结果区换下、侧栏整页，导航链接藏起、返回键改指结果页
function syncDeckPaneMode() {
  const open = Boolean(deckPane && !deckPane.hidden);
  document.body.classList.toggle('deck-pane-open', open && deckWideQuery.matches);
  if (!open || deckWideQuery.matches) {
    // 收起，或宽屏下的常驻栏：整页态在此收场（结果区翻回来、滚动位置还原）
    if (deckPageActive) {
      deckPageActive = false;
      if (!resultsView.hidden) results.hidden = false;
      window.scrollTo(0, deckPageScrollY);
    }
    restoreDeckChrome();
  } else {
    if (!deckPageActive) {
      deckPageActive = true;
      deckPageScrollY = window.scrollY;
    }
    results.hidden = true;
    window.scrollTo(0, 0);
    enterDeckChrome();
  }
  if (deckPane && !deckPane.hidden) {
    const closeButton = document.querySelector('[data-deck-pane-close]');
    if (closeButton) closeButton.textContent = deckWideQuery.matches ? '收起' : '返回结果';
  }
}
deckWideQuery.addEventListener('change', syncDeckPaneMode);

// 整页态的导航外观：链接区（锚点都在结果区里）藏起，返回键改指结果页
function enterDeckChrome() {
  const links = document.querySelector('#sticky-nav-links');
  if (links) links.hidden = true;
  const label = document.querySelector('.nav-back-label');
  if (label) label.textContent = '返回结果';
  navBackButton?.setAttribute('aria-label', '返回结果');
}
function restoreDeckChrome() {
  const links = document.querySelector('#sticky-nav-links');
  if (links) links.hidden = resultsView.hidden; // 输入层没有链接区
  const label = document.querySelector('.nav-back-label');
  if (label) label.textContent = '返回输入';
  navBackButton?.setAttribute('aria-label', '返回输入');
}

// 导航钮是开合开关：开着就收起，收着就展开
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-deck-pane-open]')) {
    if (deckPane && !deckPane.hidden) closeDeckPane();
    else openDeckPane();
    return;
  }
  if (event.target.closest('[data-deck-pane-close]')) {
    closeDeckPane();
  }
});
// Esc 只关最上层：放大层（真模态）压着一切，先让位给它；窄屏整页才轮到 Esc，
// 宽屏侧栏在文档流里，Esc 不关它（非模态层没有「最上层」）
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!zoomModal.hidden) return; // 放大层有自己的监听（zoom 侧），这里让位
  if (deckPageActive) closeDeckPane();
});

// 抽屉面板顶部要贴住吸顶导航下缘（styles.css 的 --nav-h）：导航实际高度随字体
// 度量浮动（安卓 WebView 的 textZoom 也会放大它），写死像素值会出缝或被盖住
const syncNavHeight = () => {
  const nav = document.querySelector('.sticky-nav');
  if (!nav) return;
  document.documentElement.style.setProperty('--nav-h', `${nav.getBoundingClientRect().height}px`);
};
syncNavHeight();
window.addEventListener('load', syncNavHeight);
window.addEventListener('resize', syncNavHeight, { passive: true });
// 链接区显隐（输入层 ↔ 结果层）也会改导航高度，load/resize 两个时机都覆盖不到。
// 直接盯住导航自身的尺寸变化，--nav-h 始终是实测值。
if (typeof ResizeObserver === 'function') {
  const nav = document.querySelector('.sticky-nav');
  if (nav) new ResizeObserver(syncNavHeight).observe(nav);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  await analyze();
});

// 预设示例牌组：浅灰 placeholder 的一部分（空值提交 = 分析它），
// 是「试一试」的邀请而不是填充值——点进框直接打字即覆盖
const PRESET_SOURCE_URL = 'https://moxfield.com/decks/d8xoDMBAcUOKmd8VjkU66w';

async function analyze() {
  const raw = input.value.trim();
  message.textContent = '';
  let url = '';
  let decklist = '';
  if (!raw) {
    url = PRESET_SOURCE_URL;
  } else if (isMoxfieldDeckURL(raw)) {
    url = raw;
  } else if (/moxfield\.com|https?:\/\//i.test(raw)) {
    // 像是网址又不完整：多半是少拷了路径
    message.textContent = '请贴完整的公开 Moxfield 牌组地址（https://moxfield.com/decks/…）';
    input.focus();
    return;
  } else {
    // 其余一律当作牌表文本，解析交给服务端判定
    decklist = raw;
  }

  setLoading(true);
  showResultsView();
  results.hidden = true;
  closeDeckPane({ focus: false }); // 骨架屏旁边不挂着旧牌表
  try {
    const response = await fetch('/api/v1/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, decklist })
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error?.message || '分析失败，请稍后重试');
    }
    render(payload);
  } catch (error) {
    // 表单和错误提示都在输入层，失败时切回去让用户看到报错并修改输入
    showInputView();
    message.textContent = error.message || '网络请求失败，请稍后重试';
  } finally {
    setLoading(false);
  }
}

// 统一输入框的自动增高：一行时是输入框，粘贴整表后长到 CSS 40vh 封顶
// （内部滚动）；清空钮仅在非空时浮出；Enter 只在单行/网址态提交，
// 牌表多行态 Enter 换行（Shift+Enter 永远换行）
function autoGrowSource() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.4)}px`;
}
input?.addEventListener('input', () => {
  autoGrowSource();
  if (composerClear) composerClear.hidden = input.value.length === 0;
});
input?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !input.value.includes('\n')) {
    const raw = input.value.trim();
    if (!raw || isMoxfieldDeckURL(raw) || /moxfield\.com|https?:\/\//i.test(raw)) {
      e.preventDefault();
      analyze();
    }
  }
});
composerClear?.addEventListener('click', () => {
  input.value = '';
  autoGrowSource();
  composerClear.hidden = true;
  input.focus();
});

function isMoxfieldDeckURL(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' &&
      ['moxfield.com', 'www.moxfield.com'].includes(parsed.hostname.toLowerCase()) &&
      /^\/decks\/[A-Za-z0-9_-]{6,64}\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

function setLoading(active) {
  loading.hidden = !active;
  const skeleton = document.querySelector('#skeleton');
  if (skeleton) skeleton.hidden = !active;
  submitButton.disabled = active;
  submitButton.querySelector('.button-label').textContent = active ? '分析中…' : '开始分析';
}

// 两层视图：输入层（链接/牌表/组牌器）与结果层互斥显示。结果层靠导航上的
// 「← 返回输入」或「重新分析」退回；返回不清状态，重新提交即覆盖旧结果
function showResultsView() {
  inputView.hidden = true;
  builderView.hidden = true;
  resultsView.hidden = false;
  if (navBackButton) navBackButton.hidden = false;
  if (retryButton) retryButton.hidden = false;
  window.scrollTo(0, 0);
}

function showInputView() {
  resultsView.hidden = true;
  builderView.hidden = true;
  inputView.hidden = false;
  loading.hidden = true;
  const skeleton = document.querySelector('#skeleton');
  if (skeleton) skeleton.hidden = true;
  results.hidden = true;
  const links = document.querySelector('#sticky-nav-links');
  if (links) links.hidden = true;
  if (navBackButton) navBackButton.hidden = true;
  if (retryButton) retryButton.hidden = true;
  document.body.classList.remove('has-sticky-nav');
  hideDeckSummary();
  resetDeckAccent(); // 回输入页：没有牌组就没有色组，强调色退回墨纸反转
  closeDeckPane({ focus: false });
  window.scrollTo(0, 0);
}

// --- 结果页报头 + 常驻汇总条 -----------------------------------------------------
// 报头右侧的主将原画是从整张卡图上裁出的画框（裁法见 styles.css 的 .deck-cover）。
// 整块是「看大图」按钮，悬停走浮动预览——顺手就能读主将的规则
// 主将原画作为报头的背景图层（学 Moxfield 的牌组横幅）：铺满整条报头，
// 渐变压暗给标题让对比度；不再是右侧的裁切方框。多主将各占一半宽
function renderDeckCovers(commanders) {
  const host = document.querySelector('#deck-covers');
  if (!host) return;
  host.hidden = !commanders.length;
  host.innerHTML = commanders.map((item) => {
    const card = item.card || {};
    const image = proxiedImage(card.image_normal || card.image_small || '');
    if (!image) return `<div class="deck-cover-art" aria-hidden="true"></div>`;
    // 报头用纯画框裁切（art_crop ≈1024px 画心）：normal 是整张卡，拉伸到全宽
    // 会糊；少数卡没有 art_crop，加载失败退回整卡图（CSS 的裁切位与蒙版兜底）。
    // 横幅是首屏主角，不 lazy：lazy 会与结果区的 content-visibility:auto 相互干扰，
    // 浏览器可能一直不触发加载（实测 20s 都不加载）
    const artCrop = image.replace('/normal/', '/art_crop/');
    return `<div class="deck-cover-art"><img src="${escapeHTML(artCrop)}" alt="" onerror="this.onerror=null;this.src='${escapeHTML(image)}'"></div>`;
  }).join('');
}

// 「还需要一些主意」线：EDHREC 上每个主将都有多种典型构筑形态（Auras、
// Voltron、Tokens…）。关键词来自本次分析的 recommendation_keywords，
// 链接指向该主将的 EDHREC 页面——那里是这副牌「多种形态」的完整目录
let deckIdeas = { keywords: [], commander: '' };

function renderDeckIdeaLine() {
  const line = document.querySelector('#deck-idea-line');
  if (!line) return;
  const keywords = deckIdeas.keywords.slice(0, 5);
  const slug = deckIdeas.commander.toLowerCase().replace(/[’'‘]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!keywords.length || !slug) { line.hidden = true; return; }
  line.hidden = false;
  line.innerHTML = `还需要一些主意？<a href="https://edhrec.com/commanders/${escapeHTML(slug)}" target="_blank" rel="noopener noreferrer">去 EDHREC 找找</a>：${keywords.map((kw) => `<span>${escapeHTML(kw)}</span>`).join(' · ')}`;
}

// 色组：主将的 color_identity 去重后按 WUBRG 排
function deckColorIdentity(commanders) {
  const present = new Set();
  for (const item of commanders) {
    for (const color of item.card?.color_identity || []) {
      if (MANA_DISC[color]) present.add(color);
    }
  }
  return [...MANA_COLORS, 'C'].filter((color) => present.has(color));
}

// --- 计血器（EDH 生命计数器，vanilla 实现） ------------------------------------
// 参照开源 Life Trinket / magic-life-wheel 的交互：大命中区左右半屏加减、
// 对面玩家面板旋转 180°、指挥官伤害按对手分列（21 判负）、中毒（10 判负）、
// 屏幕常亮。状态存本机，对局中途刷新不丢。
const counterView = document.querySelector('#counter-view');
const counterGrid = document.querySelector('#counter-grid');
// v2：指挥官伤害数组从「我打出去的」改成「我承受的」，旧存档会被反向解读，升键开新局
const COUNTER_KEY = 'powerlevel.counter.v2';
let counterState = { count: 4, players: [] };
let counterReturnView = 'input';
let counterHoldTimer = null;
let counterRepeatTimer = null;
let wakelockSentinel = null;
let wakelockWanted = false;
let counterResetArmed = false;

function counterDefaults() {
  return Array.from({ length: 4 }, () => ({ life: 40, poison: 0, cmd: [0, 0, 0, 0] }));
}

function counterLoad() {
  try {
    const saved = JSON.parse(localStorage.getItem(COUNTER_KEY) || 'null');
    if (saved && Array.isArray(saved.players) && saved.players.length === 4) {
      counterState = { count: Math.min(Math.max(saved.count, 2), 4), players: saved.players };
      return;
    }
  } catch { /* 存储不可用就开新局 */ }
  counterState = { count: 4, players: counterDefaults() };
}

function counterSave() {
  try { localStorage.setItem(COUNTER_KEY, JSON.stringify(counterState)); } catch { /* 存储不可用只在本次会话生效 */ }
}

// 判负看「承受方」：任一来源（含自己的被夺控指挥官）对我累计 ≥21、中毒 ≥10、
// 或生命 ≤0。指挥官伤害同时计入总生命（分开记只为这条 21 判负）
// 座位几何：每个玩家在桌面网格里的位置（行, 列）——2 人上下相对、
// 3 人我占一整列对面两人共享另一列、4 人四角。特殊计数小窗按它摆成一张桌面小地图：
// 伤害从屏幕上哪个方向来，格子就在哪个方向，文字只写来的人
function counterSeat(idx) {
  if (counterState.count === 2) return idx === 0 ? { row: 1, col: 0 } : { row: 0, col: 0 };
  if (counterState.count === 3) {
    // 与 data-count="3" 的面板 grid-area 一致：我左列通吃，P1 上右、P2 下右
    if (idx === 0) return { row: 1, col: 0 };
    return { row: idx - 1, col: 1 };
  }
  if (idx === 0) return { row: 1, col: 0 };
  if (idx === 3) return { row: 1, col: 1 };
  return { row: 0, col: idx - 1 };
}

function counterIsLost(idx) {
  const p = counterState.players[idx];
  if (!p) return false;
  // 承受方读法：任一来源（含被夺控后自己打自己）对我累计 ≥21
  const cmdTaken = p.cmd.some((v, j) => j < counterState.count && (v || 0) >= 21);
  return p.life <= 0 || p.poison >= 10 || cmdTaken;
}

function counterRender() {
  counterGrid.dataset.count = String(counterState.count);
  // 座位次序：P1 你自己（正对屏幕下缘），对面的玩家转 180°
  const order = counterState.count === 2 ? [1, 0] : [1, 2, 0].concat(counterState.count === 4 ? [3] : []);
  counterGrid.innerHTML = order.map((idx) => {
    const p = counterState.players[idx];
    const isFlipped = idx === 1 || idx === 2; // 对面的玩家：2 人局独坐上排、3 人局整列在右、4 人局上排
    const flipped = isFlipped ? ' is-flipped' : '';
    const lost = counterIsLost(idx) ? ' is-lost' : '';
    // 翻转面板的格子先行列反转，面板转 180° 后屏幕上仍是真实方位；2 人局只有一列
    const spot = (j) => {
      const s = counterSeat(j);
      const row = isFlipped ? 2 - s.row : s.row + 1;
      const col = counterState.count === 2 ? 1 : (isFlipped ? 2 - s.col : s.col + 1);
      return `grid-area:${row} / ${col}`;
    };
    const cmdCells = counterState.players.slice(0, counterState.count).map((_, j) => {
      const from = j === idx ? '自己' : `玩家${j + 1}`;
      return `
      <span class="cp-cmd-cell" style="${spot(j)}">
        <span class="cp-cmd-name">${from}</span>
        <span class="cp-cmd-ctrl">
          <button type="button" class="cp-mini" data-cmd="-1" data-player="${idx}" data-opponent="${j}" aria-label="来自${from}的指挥官伤害 −1">−</button>
          <span class="cp-cmd-num" data-opponent="${j}">${p.cmd[j] || 0}</span>
          <button type="button" class="cp-mini" data-cmd="1" data-player="${idx}" data-opponent="${j}" aria-label="来自${from}的指挥官伤害 +1">＋</button>
        </span>
      </span>`;
    }).join('');
    // ± 半屏同构：翻转面板与面板用同一套 DOM，转 180° 后对面玩家从自己座位看
    // 同样是左减右加（＋落在各自惯用手侧）——此前刻意交换顺序，各人视角反而互为镜像
    return `
    <section class="counter-player${flipped}${lost}" data-player="${idx}">
      <div class="cp-life">
        <button type="button" class="cp-zone" data-life="-1" data-player="${idx}" aria-label="玩家 ${idx + 1} 生命 −1"></button>
        <span class="cp-num" data-num>${p.life}</span>
        <button type="button" class="cp-zone" data-life="1" data-player="${idx}" aria-label="玩家 ${idx + 1} 生命 +1"></button>
      </div>
      <div class="cp-bar">
        <span class="cp-name">玩家 ${idx + 1}</span>
        <span class="cp-poi-chip" data-poi-chip${p.poison ? '' : ' hidden'}>毒 ${p.poison}</span>
        <span class="cp-out" data-out hidden>出局</span>
        <button type="button" class="cp-extra-toggle" data-extra-toggle aria-expanded="false" aria-label="展开特殊计数小窗">⋯</button>
      </div>
      <div class="cp-extra" data-extra hidden>
        <div class="cp-extra-head">
          <span>特殊计数</span>
          <button type="button" class="cp-extra-close" data-extra-close aria-label="关闭特殊计数">✕</button>
        </div>
        <div class="cp-row"><span class="cp-row-label">中毒</span>
          <span class="cp-cmd-cell">
            <button type="button" class="cp-mini" data-poison="-1" data-player="${idx}" aria-label="中毒 −1">−</button>
            <span class="cp-poi-num" data-poi-num>${p.poison}</span>
            <button type="button" class="cp-mini" data-poison="1" data-player="${idx}" aria-label="中毒 +1">＋</button>
            <span class="cp-poi-max">/ 10</span>
          </span>
        </div>
        <div class="cp-cmd-block">
          <span class="cp-row-label">指挥官伤害</span>
          <span class="cp-cmd-cells">${cmdCells}</span>
        </div>
      </div>
    </section>`;
  }).join('');
  counterGrid.querySelectorAll('.counter-player').forEach((panel) => {
    counterUpdatePanel(panel, Number(panel.dataset.player));
  });
  document.querySelectorAll('[data-count-chip]').forEach((chip) => {
    chip.classList.toggle('is-active', Number(chip.dataset.countChip) === counterState.count);
  });
}

function counterUpdatePanel(panel, idx) {
  const player = counterState.players[idx];
  if (!panel || !player) return;
  panel.querySelector('[data-num]').textContent = player.life;
  const poiChip = panel.querySelector('[data-poi-chip]');
  poiChip.hidden = player.poison === 0;
  poiChip.textContent = `毒 ${player.poison}`;
  panel.querySelector('[data-poi-num]').textContent = player.poison;
  panel.querySelectorAll('.cp-cmd-num').forEach((el) => {
    el.textContent = player.cmd[Number(el.dataset.opponent)] || 0;
  });
  panel.classList.toggle('is-lost', counterIsLost(idx));
  const out = panel.querySelector('[data-out]');
  if (out) out.hidden = !counterIsLost(idx);
}

function counterAdjust(playerIdx, field, delta, opponent) {
  const player = counterState.players[playerIdx];
  if (!player) return;
  if (field === 'life') player.life += delta;
  else if (field === 'poison') player.poison = Math.max(0, player.poison + delta);
  else if (field === 'cmd') {
    // 指挥官伤害就是生命伤害：面板主人是承受方，+1 伤 → 自己的格子 +1、自己的总生命 −1
    //（点错减回时生命 +1）；来源方面板的数字一动不动
    const before = player.cmd[opponent] || 0;
    const after = Math.max(0, before + delta);
    const applied = after - before;
    player.cmd[opponent] = after;
    if (applied) player.life -= applied;
  }
  counterSave();
  const panel = counterGrid.querySelector(`.counter-player[data-player="${playerIdx}"]`);
  counterUpdatePanel(panel, playerIdx);
}

function counterStopHold() {
  clearTimeout(counterHoldTimer);
  clearInterval(counterRepeatTimer);
  counterHoldTimer = null;
  counterRepeatTimer = null;
}

// 大命中区与毒/指挥官小钮同款节奏：按下即生效，长按 0.45s 后每 0.16s 连跳。
// 小钮不 preventDefault（它们在可滚动的特殊计数窗里，滚动起手落在钮上也要能滚）；
// click 路径只留给键盘回车/读屏激活（detail===0），指针路径在按下时已生效，别双计
counterGrid.addEventListener('pointerdown', (event) => {
  const zone = event.target.closest('[data-life], [data-poison], [data-cmd]');
  if (!zone) return;
  if (zone.dataset.life !== undefined) event.preventDefault();
  const idx = Number(zone.dataset.player);
  const fire = () => {
    if (zone.dataset.life !== undefined) counterAdjust(idx, 'life', Number(zone.dataset.life));
    else if (zone.dataset.poison !== undefined) counterAdjust(idx, 'poison', Number(zone.dataset.poison));
    else counterAdjust(idx, 'cmd', Number(zone.dataset.cmd), Number(zone.dataset.opponent));
  };
  fire();
  counterStopHold();
  counterHoldTimer = setTimeout(() => {
    counterRepeatTimer = setInterval(fire, 160);
  }, 450);
});
window.addEventListener('pointerup', counterStopHold);
window.addEventListener('pointercancel', counterStopHold);
counterGrid.addEventListener('contextmenu', (event) => {
  if (event.target.closest('[data-life], [data-poison], [data-cmd]')) event.preventDefault();
});
counterGrid.addEventListener('click', (event) => {
  const poison = event.target.closest('[data-poison]');
  if (poison) {
    if (event.detail > 0) return;
    counterAdjust(Number(poison.dataset.player), 'poison', Number(poison.dataset.poison));
    return;
  }
  const cmd = event.target.closest('[data-cmd]');
  if (cmd) {
    if (event.detail > 0) return;
    counterAdjust(Number(cmd.dataset.player), 'cmd', Number(cmd.dataset.cmd), Number(cmd.dataset.opponent));
    return;
  }
  const toggle = event.target.closest('[data-extra-toggle]');
  if (toggle) {
    const extra = toggle.closest('.counter-player').querySelector('[data-extra]');
    const open = extra.hidden;
    extra.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '⌃' : '⋯';
    return;
  }
  const close = event.target.closest('[data-extra-close]');
  if (close) {
    const extra = close.closest('.counter-player').querySelector('[data-extra]');
    extra.hidden = true;
    const toggleButton = close.closest('.counter-player').querySelector('[data-extra-toggle]');
    toggleButton.setAttribute('aria-expanded', 'false');
    toggleButton.textContent = '⋯';
  }
});

document.querySelectorAll('[data-count-chip]').forEach((chip) => {
  chip.addEventListener('click', () => {
    const next = Number(chip.dataset.countChip);
    // 双人局起始 20（Duel Commander）：没动过的血量随人数在 20/40 间换挡，动过的不动
    counterState.players.forEach((p) => {
      if (next === 2 && p.life === 40) p.life = 20;
      else if (next !== 2 && p.life === 20) p.life = 40;
    });
    counterState.count = next;
    counterSave();
    counterRender();
  });
});

// 重置两段确认：第一次点击进入「确认重置？」，2.5 秒内再点才清盘
document.querySelector('#counter-reset')?.addEventListener('click', () => {
  const button = document.querySelector('#counter-reset');
  if (!counterResetArmed) {
    counterResetArmed = true;
    button.textContent = '确认重置？';
    setTimeout(() => { counterResetArmed = false; button.textContent = '重置'; }, 2500);
    return;
  }
  counterResetArmed = false;
  counterState.players = counterDefaults();
  if (counterState.count === 2) counterState.players.forEach((p) => { p.life = 20; });
  counterSave();
  counterRender();
  button.textContent = '重置';
  showToast('计血器已重置');
});

// 屏幕常亮：对局中申请 Wake Lock；切走再回来自动续期
async function counterToggleWakeLock() {
  const button = document.querySelector('#counter-wakelock');
  try {
    if (wakelockSentinel) {
      await wakelockSentinel.release();
      wakelockSentinel = null;
      wakelockWanted = false;
    } else {
      wakelockSentinel = await navigator.wakeLock.request('screen');
      wakelockWanted = true;
      wakelockSentinel.addEventListener('release', () => {
        document.querySelector('#counter-wakelock')?.classList.remove('is-on');
      });
    }
  } catch {
    showToast('此设备不支持屏幕常亮', 'danger');
    wakelockWanted = false;
  }
  button?.classList.toggle('is-on', Boolean(wakelockSentinel));
  if (button) button.textContent = wakelockSentinel ? '常亮 开' : '常亮 关';
}
document.querySelector('#counter-wakelock')?.addEventListener('click', counterToggleWakeLock);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !wakelockWanted || wakelockSentinel || counterView.hidden) return;
  navigator.wakeLock?.request('screen').then((sentinel) => { wakelockSentinel = sentinel; }).catch(() => {});
});

// 视图进出
function showCounterView() {
  counterReturnView = resultsView.hidden ? 'input' : 'results';
  counterLoad();
  counterRender();
  counterView.hidden = false;
  inputView.hidden = true;
  resultsView.hidden = true;
  builderView.hidden = true;
  const links = document.querySelector('#sticky-nav-links');
  if (links) links.hidden = true;
  if (navBackButton) navBackButton.hidden = true;
  if (retryButton) retryButton.hidden = true;
  hideDeckSummary();
  document.body.classList.add('counter-open');
  window.scrollTo(0, 0);
}

function hideCounterView() {
  counterView.hidden = true;
  document.body.classList.remove('counter-open');
  if (wakelockSentinel) {
    wakelockSentinel.release().catch(() => {});
    wakelockSentinel = null;
    wakelockWanted = false;
    document.querySelector('#counter-wakelock')?.classList.remove('is-on');
    const button = document.querySelector('#counter-wakelock');
    if (button) button.textContent = '常亮 关';
  }
  if (counterReturnView === 'results') {
    showResultsView();
    document.body.classList.add('has-summary');
  } else {
    showInputView();
  }
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-counter-open]')) {
    event.preventDefault();
    showCounterView();
  }
});
document.querySelector('#counter-back')?.addEventListener('click', hideCounterView);

counterLoad();

// --- Toast（学 HeroUI：栈式通知、语义变体、悬停暂缓消失） ----------------------
// 用途：导出/快照这类「按钮文字一闪而过」的操作反馈，给它一个不随滚动丢失的出口
const toastRegion = document.querySelector('#toast-region');

function showToast(message, variant = 'success') {
  if (!toastRegion) return;
  const el = document.createElement('div');
  el.className = `toast toast--${variant}`;
  el.setAttribute('role', 'status');
  const dot = document.createElement('span');
  dot.className = 'toast__dot';
  dot.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.className = 'toast__text';
  text.textContent = message;
  el.append(dot, text);
  toastRegion.append(el);
  while (toastRegion.children.length > 3) toastRegion.firstElementChild.remove();
  requestAnimationFrame(() => el.classList.add('is-shown'));
  const dismiss = () => {
    el.classList.remove('is-shown');
    setTimeout(() => el.remove(), 400);
  };
  let timer = setTimeout(dismiss, variant === 'danger' ? 4200 : 2600);
  // 指针悬在通知上时暂缓消失（移开后缩短时限，避免永久驻留）
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 1500); });
}

// --- 牌组色系统 ---------------------------------------------------------------
// 界面 chrome 禁彩：唯一的强调色来自当前牌组的色组。WUBRG 按官方顺序取首个
// 有色的色（无色主将用中性灰），深浅主题各注入一对（--accent-d/--accent-l，
// CSS 按主题取用），--accent-ink 保证强调色上的文字对比度。分析前没有色组，
// 强调色回落墨纸反转（黑按钮/白按钮），组牌器页保持这副面孔。
const ACCENT_PALETTE = {
  W: { dark: '#c9a227', light: '#8a6d1f', ink: '#14150f', inkLight: '#ffffff' },
  U: { dark: '#4d8fd1', light: '#2b62a3', ink: '#10120d', inkLight: '#ffffff' },
  B: { dark: '#a08cc8', light: '#6b5aa8', ink: '#14150f', inkLight: '#ffffff' },
  R: { dark: '#d95f43', light: '#b3402a', ink: '#ffffff', inkLight: '#ffffff' },
  G: { dark: '#79b066', light: '#4d7a3a', ink: '#14150f', inkLight: '#ffffff' },
  C: { dark: '#8a8f85', light: '#5b6058', ink: '#14150f', inkLight: '#ffffff' }
};

function applyDeckAccent(colors) {
  const root = document.documentElement;
  const pick = ACCENT_PALETTE[(colors && colors[0]) || 'C'] || ACCENT_PALETTE.C;
  root.style.setProperty('--accent-d', pick.dark);
  root.style.setProperty('--accent-ink-d', pick.ink);
  root.style.setProperty('--accent-l', pick.light);
  root.style.setProperty('--accent-ink-l', pick.inkLight);
}

function resetDeckAccent() {
  const root = document.documentElement;
  ['--accent-d', '--accent-ink-d', '--accent-l', '--accent-ink-l'].forEach((name) => root.style.removeProperty(name));
}

// 「较上次」：同一副牌（牌表文本一字未改）健康分变了，多半是评分口径更新——
// 口径变化此前在界面上没有任何出口。上次的牌表与分数按牌组 id 记在本机；
// 牌表本身变过的，分数变化是牌变了，不提示
const DECK_HISTORY_KEY = 'powerlevel.deck.history.v1';

function loadDeckHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DECK_HISTORY_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function renderDeckScoreNote(payload) {
  const note = document.querySelector('#deck-score-note');
  if (!note) return;
  note.hidden = true;
  note.textContent = '';
  const deckId = String(payload.deck?.id || '');
  const list = String(payload.canonical_decklist || '');
  const score = Number(payload.health?.score);
  if (!deckId || !list || !Number.isFinite(score)) return;
  const history = loadDeckHistory();
  const previous = Number(history[deckId]?.score);
  if (history[deckId]?.list === list && Number.isFinite(previous) && previous !== score) {
    const delta = score - previous;
    note.textContent = `牌表与上次分析时相同，健康分较上次 ${delta > 0 ? '+' : ''}${formatNumber(delta, 1)}`;
    note.classList.toggle('is-up', delta > 0);
    note.classList.toggle('is-down', delta < 0);
    note.hidden = false;
  }
  // 只留最近的一小把牌组：牌表文本不短，别把本机存储占满
  history[deckId] = { list, score, at: Date.now() };
  const kept = Object.entries(history).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 12);
  try { localStorage.setItem(DECK_HISTORY_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* 存储不可写就只在本次会话生效 */ }
}

// 常驻汇总：长页面里随时知道「这是谁的牌、多强、缺什么」，不用滚回顶部
// （学 Moxfield 牌表页的常驻条，但并进吸顶导航，屏幕同一时刻只有一条）。
// 桌面渲染进导航的第二行（#deck-summary-nav），窄屏渲染进底部薄条
// （#deck-summary-bar）——两份宿主同一份内容，显示哪份由 CSS 断点决定。
function renderDeckSummary(payload) {
  const name = document.querySelector('#deck-name').textContent;

  const health = payload.health;
  const hasHealth = Boolean(health && health.grade && health.grade !== '—');
  const scoreText = hasHealth ? String(Number(health.score) || 0) : '';
  const scoreClass = `deck-summary-score${hasHealth ? ` health-badge health-grade-${String(health.grade).toLowerCase()}` : ''}`;

  const totals = new Map();
  for (const item of payload.deck_cards || []) {
    const key = deckGroupKey(item);
    totals.set(key, (totals.get(key) || 0) + (item.quantity || 1));
  }
  const typesHtml = DECK_GROUPS
    .filter(([id]) => id !== 'commander' && totals.has(id))
    .map(([id, label]) => `<li><span>${label}</span><strong>${totals.get(id)}</strong></li>`).join('');

  // 缺什么只列有偏差的指标；无偏差就说一句构筑偏差为零（语气见宪法）
  const facts = [];
  const bracket = payload.results?.edhpowerlevel?.metrics?.evaluated_bracket ?? payload.results?.commandersalt?.metrics?.evaluated_bracket;
  if (bracket !== undefined && bracket !== null) facts.push(`Bracket ${formatNumber(bracket, 0)}`);
  const metrics = payload.construction_report?.metrics || [];
  for (const metric of metrics) {
    if (Number(metric.gap) > 0) facts.push(`${metricLabel(metric)} ${metric.actual}/${metric.target}`);
  }
  if (metrics.length && !metrics.some((metric) => Number(metric.gap) > 0)) facts.push('构筑偏差为零');
  const factsHtml = facts.map((text) => `<span>${escapeHTML(text)}</span>`).join('');
  const empty = !name || name === '—';

  for (const root of document.querySelectorAll('.deck-summary')) {
    root.hidden = empty;
    root.querySelector('.deck-summary-name').textContent = name;
    const score = root.querySelector('.deck-summary-score');
    score.hidden = !hasHealth;
    score.textContent = scoreText;
    score.className = scoreClass;
    root.querySelector('.deck-summary-types').innerHTML = typesHtml;
    root.querySelector('.deck-summary-facts').innerHTML = factsHtml;
  }
}

// 报头与两张评分卡（首屏的主体）整体滚到吸顶导航之上后，汇总才出现。阈值用
// 导航链接行（.sticky-nav-inner）的高度而不是整条导航：汇总行自己也在导航里，
// 用整条高度会在「刚好滚到边界」时自我反馈抖动
function syncDeckSummary() {
  if (resultsView.hidden) return;
  // 限定在结果区里找：加载骨架屏里也有一份 .result-grid（隐藏着，量出来是 0）
  const navBottom = document.querySelector('.sticky-nav-inner')?.offsetHeight || 0;
  const shown = (document.querySelector('#results .result-grid')?.getBoundingClientRect().bottom ?? 0) < navBottom;
  for (const root of document.querySelectorAll('.deck-summary')) root.classList.toggle('is-shown', shown);
}

function hideDeckSummary() {
  document.body.classList.remove('has-summary');
  for (const root of document.querySelectorAll('.deck-summary')) {
    root.hidden = true;
    root.classList.remove('is-shown');
  }
}
document.querySelectorAll('[data-summary-top]').forEach((button) => {
  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

// 规则下拉防出框：入口行水平并列后，面板可能落在行中段或换行行首——
// 右锚/左锚都可能伸出视口。展开时量一次视口：贴左 12px 内改锚左缘，
// 贴右 12px 内改锚右缘（12px = 版心最小页边）。
const rulesPanel = document.querySelector('.rules-links-panel');
if (rulesPanel) {
  rulesPanel.addEventListener('toggle', () => {
    const list = rulesPanel.querySelector('ul');
    if (!list) return;
    list.style.left = '';
    list.style.right = '';
    if (!rulesPanel.open) return;
    const rect = list.getBoundingClientRect();
    if (rect.left < 12) {
      list.style.left = '12px';
      list.style.right = 'auto';
    } else if (rect.right > window.innerWidth - 12) {
      list.style.right = '12px';
      list.style.left = 'auto';
    }
  });
}

// 刊名口径（四审后与拥有者对齐）：大字 = Moxfield 卡组名，文本录入没有卡组名
// 才退主将名。meta 里的主将信息按「是否已被刊名覆盖」取舍，主将名只保留一个
// 出处：
//   - 无卡组名（大字就是主将名）→ meta 只留张数，不再重复主将
//   - 卡组名已含主将短名（刊名 "Ria Ivor" + 主将 "Ria Ivor, Bane of Bladehold"）
//     → 只补称号（"Bane of Bladehold · 100 张牌"）
//   - 卡组名与主将无关（刊名 "Turbo Naus"）→ meta 给主将全名，主将信息不丢
/** @param {{name: string, commanders: string[], card_count: number}} deck */
function deckMetaText(deck) {
  const commanderMeta = deck.commanders
    .map((name) => {
      if (!deck.name) return '';
      const index = name.indexOf(', ');
      const shortName = index > 0 ? name.slice(0, index) : name;
      if (!deck.name.toLowerCase().includes(shortName.toLowerCase())) return name;
      return index > 0 ? name.slice(index + 2) : '';
    })
    .filter(Boolean)
    .join(' / ');
  return `${commanderMeta ? `${commanderMeta} · ` : ''}${deck.card_count} 张牌`;
}

// 打印（三审后 C4）：打印前展开所有折叠（账本行、类型分组、组合细节），
// 打完恢复原状——否则印出来的报告缺掉收起态里的卡列表
window.addEventListener('beforeprint', () => {
  document.querySelectorAll('details:not([open])').forEach((details) => {
    details.setAttribute('data-print-open', '');
    details.setAttribute('open', '');
  });
});
window.addEventListener('afterprint', () => {
  document.querySelectorAll('details[data-print-open]').forEach((details) => {
    details.removeAttribute('open');
    details.removeAttribute('data-print-open');
  });
});

function renderDeckHeader(commanders, payload) {
  // 报头带：刊号行 = 张数 + 分析日期（本机时钟），像期刊的期号一样标注这一期
  const reportHead = document.querySelector('.deck-report-head');
  const issue = document.querySelector('#deck-issue');
  if (reportHead && issue) {
    const now = new Date();
    const stamp = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
    issue.textContent = `${payload.deck.card_count || 100} CARDS · ${stamp}`;
    reportHead.hidden = false;
  }
  renderDeckCovers(commanders);
  const colors = deckColorIdentity(commanders);
  applyDeckAccent(colors);
  const colorHost = document.querySelector('#deck-colors');
  colorHost.hidden = !colors.length;
  colorHost.innerHTML = colors.map((color) => manaSymbolMarkup(color)).join('');
  colorHost.setAttribute('aria-label', `主将色组：${colors.map((color) => MANA_NAMES[color]).join('、')}`);
  renderDeckScoreNote(payload);
  renderDeckSummary(payload);
}

/** @param {Analysis} payload */
function render(payload) {
  const skeleton = document.querySelector('#skeleton');
  if (skeleton) skeleton.hidden = true;
  baselineSnapshot = extractCompareMetrics(payload);
  // 刷新服务端名 → 覆盖名反查表（labels 覆盖后，推荐卡上的填补理由标签同换）
  serverLabelRenames = new Map(
    (payload.construction_report?.metrics || [])
      .map((metric) => [metric.label, metricLabel(metric)])
      .filter(([from, to]) => from !== to)
  );
  const editorCompare = document.querySelector('#editor-compare');
  if (editorCompare) editorCompare.hidden = false;
  document.querySelector('#deck-name').textContent = payload.deck.name || payload.deck.commanders.join(' / ');
  document.querySelector('#deck-meta').textContent = deckMetaText(payload.deck);
  // 枚举卡名接费用符号用的反查表：限项清单（Game Changers 等）只给卡名，
  // 费用从自己的牌表里查（查不到的回落纯卡名）。键 = 小写卡名
  const costByName = new Map((payload.deck_cards || [])
    .filter((entry) => entry.card && entry.card.name)
    .map((entry) => [String(entry.card.name).toLowerCase().trim(), entry.card]));
  renderProvider('salt', payload.results.commandersalt, [
    ['salt', '盐度'], ['combo', '组合技'], ['synergy', '协同'], ['threat', '威胁']
  ], costByName);
  renderProvider('edh', payload.results.edhpowerlevel, [
    ['efficiency', '效率'], ['impact', '权值'],
    ['score', '总分'],
    ['average_playability', '平均可施放率', 'Playability：按当前法术力基础，估算抽到（费用+7）张牌时，产费颜色与地的数量足以施放每张非地牌的复合概率，再对全牌组取平均偏低说明法术力源偏少或颜色配比有偏差，不代表牌本身弱']
  ], costByName);
  warning.hidden = !payload.warnings?.length;
  warning.textContent = payload.warnings?.join(' ') || '';
  // 新的一副牌从「没点过柱子」开始：上一副留下的档位不能筛这份新牌表
  curveSelectedMv = null;
  renderManabase(payload.manabase);
  renderConstructionReport(payload.construction_report, payload.deck_cards || []);
  renderCardImpacts(payload.results?.edhpowerlevel?.metrics?.card_impacts, payload.deck_cards || []);
  renderCombos(payload.combos || [], payload.combo_suggestions || []);
  renderRecommendations(payload.recommendations || [], payload.gap_recommendations || [], payload.recommendation_keywords || []);
  collapsedDeckGroups.clear(); // 新的一副牌：类型分组的收起状态归零
  renderDeckCards(payload.deck_cards || []);
  currentDeckCards = payload.deck_cards || [];
  renderManaValueDrill(); // 曲线旁的下钻面板读的是这份牌表
  currentDeckText = payload.canonical_decklist || buildDeckText(currentDeckCards);
  renderHealth(payload.health);
  renderVerdict(payload);
  // 刊尾（三审后 C2）：口径版本 + 数据来源 + 生成日期——印刷版权页的最小形态。
  // 口径跟内部实现走：bracket 规则表换规格时记得同步这行
  const colophon = document.querySelector('#report-colophon');
  if (colophon) {
    const now = new Date();
    const stamp = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
    document.querySelector('#report-colophon-text').textContent =
      `评分口径：Commander Brackets Beta（2026-12-14 官方规格） · 数据来源：Scryfall / EDH Power Level / CommanderSalt / Commander Spellbook / EDHREC · 生成于 ${stamp}`;
    colophon.hidden = false;
  }
  renderDeckHeader((payload.deck_cards || []).filter((item) => item.commander), payload);
  deckIdeas = { keywords: payload.recommendation_keywords || [], commander: (payload.deck.commanders || [])[0] || '' };
  renderDeckIdeaLine();
  document.body.classList.add('has-summary');
  beginEditing(payload.deck?.id || '', currentDeckCards);
  results.hidden = false;
  // 上次把侧栏开着的话宽屏接着开（选择记在本机）；窄屏整页不自动进，
  // 结果页先让人看评分
  if (deckPanePref() === 'open' && deckWideQuery.matches) openDeckPane({ focus: false });
  // Fresh analyses start with 关联卡牌与组合 folded: it is the tallest section
  // and its content matters least while the user reads scores first.
  setSectionCollapsed('combo-section', true);
  window.scrollTo(0, 0);
  
  // Show sticky navigation
  showStickyNav();
}

// Deck-health score badge. The badge renders next to the deck name with the
// top deduction reasons on hover. Hidden when the analysis carries no health
// data (partial catalogs, mid-draft builder decks). Only the 0-100 score is
// shown, colored by the grade band — letters are deliberately omitted so the
// badge cannot be misread as Commander bracket terminology.
/** @param {HealthResult} health */
function renderHealth(health) {
  const badge = document.querySelector('#deck-health-badge');
  if (!badge) return;
  if (!health || !health.grade || health.grade === '—') {
    badge.hidden = true;
    return;
  }
  const reasons = Array.isArray(health.reasons) ? health.reasons : [];
  const gradeClass = `health-grade-${String(health.grade).toLowerCase()}`;
  const tip = reasons.length
    ? `<span class="health-badge-tip" role="tooltip">
         <span class="health-tip-title">扣分原因</span>
         ${reasons.map((reason) => `
           <span class="health-tip-reason">
             <span class="health-tip-label">${escapeHTML(reason.label || '')}</span>
             <span class="health-tip-detail">${escapeHTML(reason.detail || '')}</span>
           </span>`).join('')}
       </span>`
    : '';
  badge.hidden = false;
  badge.innerHTML = `<span class="health-badge-wrap" tabindex="0" role="button" aria-expanded="false" title="牌组健康评分">
    <span class="health-badge ${gradeClass}">${Number(health.score) || 0}</span>
    ${tip}
  </span>`;
}

// 健康分徽章点击开合扣分清单（悬停提示的触屏替身，同一份 health.reasons）：
// 点徽章开合、点页面其他地方或 Esc 收起；清单里的文字选中不触发开合
document.addEventListener('click', (event) => {
  const onTip = !!event.target.closest('.health-badge-tip');
  const wrap = onTip ? null : event.target.closest('.health-badge-wrap');
  document.querySelectorAll('.health-badge-wrap.is-open').forEach((open) => {
    if (open !== wrap) {
      open.classList.remove('is-open');
      open.setAttribute('aria-expanded', 'false');
    }
  });
  if (wrap && wrap.querySelector('.health-badge-tip')) {
    wrap.classList.toggle('is-open');
    wrap.setAttribute('aria-expanded', wrap.classList.contains('is-open') ? 'true' : 'false');
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.health-badge-wrap.is-open').forEach((wrap) => {
    wrap.classList.remove('is-open');
    wrap.setAttribute('aria-expanded', 'false');
  });
});

// —— 报告话术：定义处统一在 config.js 的 copy 段（用户随手可改，docs/copywriting.md
// 有逐条说明）——这里只负责取用：{key} 占位符实填、labels 覆盖服务端指标名。
// config 缺某条时回退到传入的内置文案，保证旧缓存/半份配置不至于开天窗
function copyText(path, fallback) {
  const source = (window.PL_CONFIG && window.PL_CONFIG.copy) || {};
  const value = path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), source);
  return typeof value === 'string' && value.length ? value : fallback;
}

function fillTemplate(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (vars && vars[key] !== undefined ? String(vars[key]) : match));
}

// 服务端指标名可被 config 的 copy.labels.{id} 改名（如 wincon: '胜负手' → '赢法'）；
// 留空或缺省时用服务端原名
function metricLabel(metric) {
  return copyText(`labels.${metric.id}`, metric.label);
}

// 服务端指标名 → 改名后的显示名反查表（推荐卡的填补理由标签来自服务端数据，
// 没有 id 可查，只能按原名字符串换名）。render() 每次分析时刷新
let serverLabelRenames = new Map();
function renameServerLabel(label) {
  return serverLabelRenames.get(label) || label;
}

// —— 报告开口说结论：导语与区块副题共用的取数（只陈述，不评价） ——
// 胜负手的口径（拥有者反馈）：牌面胜负 / 制胜组合 / 大直伤三类满足其一即有
// 取胜路线，没有「差几张取胜」这回事——有货就不进「缺」的口吻；三类全空
// （挂零）才是值得开口的真发现
// 收尾三选一的三条路线 id（与 internal/service/health scoreRoleDeficits 的
// winCluster 同口径：文本致胜 / 大威胁收尾 / 打穿阻挡，一条过线即有取胜路线）
const WIN_ROUTE_IDS = ['wincon', 'finisher', 'evasive'];

/** @param {Array<{id?: string, label: string, actual: number, gap: number, status?: string}>} metrics */
function constructionFindings(metrics) {
  const gaps = (Array.isArray(metrics) ? metrics : []).filter((metric) => Number(metric.gap) > 0);
  // 收尾路线判定（旧实现只看胜负手一条挂零，剑宗终端/穿透已充分也会误判
  // 「取胜路线没成型」，与健康分的收尾簇矛盾）：
  //   - winconEmpty（「取胜路线没成型」级真发现）：三条路线 actual 全部挂零；
  //   - winRoutesUnlined（降一级的提醒）：三条都有缺口但没全零（均未过线）。
  // 任何一条过线就闭嘴——有货不叫缺。胜负手仍不进 top 的「缺」池子。
  const byId = new Map((Array.isArray(metrics) ? metrics : []).map((metric) => [metric.id, metric]));
  const routeById = (id) => byId.get(id);
  const winconEmpty = WIN_ROUTE_IDS.every((id) => {
    const metric = routeById(id);
    return !!metric && Number(metric.actual) === 0;
  });
  const winRoutesUnlined = !winconEmpty && WIN_ROUTE_IDS.every((id) => {
    const metric = routeById(id);
    return !!metric && metric.status === 'short' && Number(metric.gap) > 0;
  });
  const top = gaps
    .filter((metric) => metric.id !== 'wincon')
    .sort((a, b) => Number(b.gap) - Number(a.gap))[0] || null;
  return { hasGaps: gaps.length > 0, top, winconEmpty, winRoutesUnlined };
}

// 三条收尾路线的显示名（labels 覆盖改名后跟着换），给副题模板填 {routes}
function winRouteLabels(metrics) {
  const byId = new Map((Array.isArray(metrics) ? metrics : []).map((metric) => [metric.id, metric]));
  return WIN_ROUTE_IDS.map((id) => byId.get(id)).filter(Boolean).map(metricLabel).join('、');
}

// 导语判词（印刷报告的 standfirst）：上文导语段用完整句子陈述「坐哪一档、
// 缺口最深是什么、法术力供给」，句式固定、数字实填，只陈述不评价；下面一行
// 保留原来的定性短句当数据行。数据缺失的子句整段跳过，全部凑不出来时整块隐藏。
/** @param {Analysis} payload */
function renderVerdict(payload) {
  const host = document.querySelector('#verdict');
  const lead = document.querySelector('#verdict-lead');
  const text = document.querySelector('#verdict-text');
  if (!host || !text) return;
  const clauses = [];
  const leadParts = [];
  const edh = payload.results?.edhpowerlevel;
  if (edh?.status === 'success' && edh.metrics
    && edh.metrics.rules_bracket !== undefined && edh.metrics.evaluated_bracket !== undefined) {
    const rules = formatNumber(edh.metrics.rules_bracket, 0);
    const evaluated = formatNumber(edh.metrics.evaluated_bracket, 0);
    clauses.push(`Bracket <strong>${rules} → ${evaluated}</strong>`);
    // 导语的口音（拥有者两轮反馈）：初版「按官方卡牌限制…」「结合整副牌强度…」
    // 每句先报口径再说结论，程序性开场白是最重的 AI 味；第二版「只压到」还是腔。
    // 就说人话：按限制算几档、强度有几档、约对局报几档；只陈述不评价的底线不变
    leadParts.push(Number(edh.metrics.evaluated_bracket) > Number(edh.metrics.rules_bracket)
      ? fillTemplate(copyText('leadBracketHigher', '按卡牌限制算是 {rules} 档的牌，强度其实到了 {evaluated} 档，约对局报 {evaluated} 档就行。'), { rules, evaluated })
      : fillTemplate(copyText('leadBracketSame', '限制和强度都在 {rules} 档，正常约就行。'), { rules }));
  }
  const metrics = Array.isArray(payload.construction_report?.metrics) ? payload.construction_report.metrics : [];
  const gaps = metrics
    .filter((metric) => Number(metric.gap) > 0)
    .sort((a, b) => Number(b.gap) - Number(a.gap))
    .slice(0, 2);
  const finding = constructionFindings(metrics);
  if (gaps.length) {
    // 定性表述：本工具是参考评分不是验收模板——判词说「较少」，具体张数留给
    // 构筑概览的「偏差」数字
    clauses.push(`<strong>${gaps.map((metric) => escapeHTML(metricLabel(metric))).join('</strong>、<strong>')}</strong>较少`);
    if (finding.winconEmpty) {
      leadParts.push(fillTemplate(copyText('leadWinconEmpty', '取胜路线还没成型——气宗终端、剑宗终端、穿透三条收尾路线全部空着。'), {}));
    } else if (finding.top) {
      leadParts.push(fillTemplate(copyText('leadGapTop', '构筑最缺{label}，还差 {gap}。'), { label: escapeHTML(metricLabel(finding.top)), gap: formatNumber(Number(finding.top.gap), 0) }));
    }
  } else if (metrics.length) {
    clauses.push(copyText('dataNoGaps', '六类构筑件无偏差'));
    leadParts.push(copyText('leadNoGaps', '构筑上没有明显缺口。'));
  }
  const mb = payload.manabase;
  if (mb && Number.isFinite(Number(mb.land_delta))) {
    // 判词说用户视角的话：地数用「测算」（Karsten 回归是算出来的），颜色说「够用/偏紧」
    const delta = Number(mb.land_delta);
    const landWord = delta >= -1 ? copyText('dataLandOk', '地数够用')
      : delta >= -2 ? copyText('dataLandSlightly', '地比测算略少')
        : copyText('dataLandShort', '地明显偏少');
    const findings = Array.isArray(mb.color_findings) ? mb.color_findings : [];
    const shortColors = findings
      .filter((finding) => Number(finding.required_sources) - Number(finding.actual_sources) > 0)
      .map((finding) => MANA_NAMES[String(finding.color ?? '').toUpperCase()] || String(finding.color ?? ''))
      .filter(Boolean);
    const colorWord = findings.length ? (shortColors.length ? fillTemplate(copyText('dataColorShort', '{n}色法术力偏紧'), { n: shortColors.length }) : copyText('dataColorOk', '颜色够用')) : '';
    clauses.push([landWord, colorWord].filter(Boolean).join('、'));
    // 数字只在缺地时才报（好消息不长篇），测算值 10–60 之外是回归外推值，不带
    const actual = Number(mb.actual_lands);
    const target = Number(mb.target_lands);
    const saneTarget = Number.isFinite(target) && target >= 10 && target <= 60;
    const bothOk = delta >= -1 && findings.length && !shortColors.length;
    if (bothOk) {
      leadParts.push(fillTemplate(copyText('leadManaBothOk', '地和颜色来源都够用。'), {}));
    } else {
      let landBit;
      if (delta >= -1) {
        landBit = copyText('leadLandOk', '地数比较充盈');
      } else {
        // 数值不合理（玩具牌表的回归外推值）时从模板剥掉（…对…）整段；
        // {word} 是档位词（words.leadLandShort/Slightly），模板可自由挪位置
        const key = delta >= -2 ? 'leadManaSlightly' : 'leadManaShort';
        const word = copyText(delta >= -2 ? 'leadLandSlightly' : 'leadLandShort', delta >= -2 ? '比测算略少' : '明显偏少');
        const fallback = `地${word}（{actual} 对 {target}）`;
        const withNumbers = saneTarget && Number.isFinite(actual);
        landBit = withNumbers
          ? fillTemplate(copyText(key, fallback), { word, actual: formatNumber(actual, 1), target: formatNumber(target, 1) })
          : fillTemplate(copyText(key, fallback).replace(/（[^）]*）/g, ''), { word });
      }
      const colorBit = findings.length && shortColors.length
        ? fillTemplate(copyText('leadColorShort', '{colors}来源偏紧'), { colors: escapeHTML(shortColors.join('、')) })
        : '';
      leadParts.push([landBit, colorBit].filter(Boolean).join('；') + '。');
    }
  }
  if (!clauses.length && !leadParts.length) {
    host.hidden = true;
    return;
  }
  text.innerHTML = `${clauses.join('；')}。`;
  if (lead) {
    lead.innerHTML = leadParts.join('');
    lead.hidden = !leadParts.length;
  }
  host.hidden = false;
}

/** @param {ManabaseReport} manabase */
function renderManabase(manabase) {
  const section = document.querySelector('#manabase-section');
  const container = document.querySelector('#manabase-content');
  // 档位状态先归零：没有法术力报告时上一副牌的档位不能留给下钻面板
  curveDefaultMv = null;
  if (!manabase) {
    section.hidden = true;
    return;
  }
  section.hidden = false;

  const target = Number(manabase.target_lands);
  const actual = Number(manabase.actual_lands);
  const delta = Number(manabase.land_delta);
  const deltaText = delta > 0 ? `+${formatNumber(delta, 1)}` : formatNumber(delta, 1);
  const deltaClass = delta >= -1 ? 'healthy' : delta >= -2 ? 'warn' : 'short';
  const avgMv = formatNumber(manabase.average_mana_value, 2);
  const ramp = Number(manabase.ramp_and_draw_under_three || 0);
  const fastMana = Number(manabase.fast_mana || 0);
  const findings = Array.isArray(manabase.color_findings) ? manabase.color_findings : [];
  // 副题说结论（三审后 A1）：标题下的说明行从「这里有什么」换成「这里发现了什么」
  const note = document.querySelector('#manabase-note');
  if (note) {
    const parts = [];
    // 测算地数 10–60 之外是回归外推值，不带数字（同导语的护栏）
    if (Number.isFinite(actual) && Number.isFinite(target) && target >= 10 && target <= 60) parts.push(fillTemplate(copyText('noteManabaseLand', '地数实测 {actual}，测算 {target}'), { actual: formatNumber(actual, 1), target: formatNumber(target, 1) }));
    const shortColors = findings
      .filter((finding) => Number(finding.required_sources) - Number(finding.actual_sources) > 0)
      .map((finding) => MANA_NAMES[String(finding.color ?? '').toUpperCase()] || String(finding.color ?? ''))
      .filter(Boolean);
    if (findings.length) parts.push(shortColors.length ? fillTemplate(copyText('noteColorShort', '{colors}来源偏紧'), { colors: escapeHTML(shortColors.join('、')) }) : copyText('noteColorOk', '颜色来源够用'));
    if (parts.length) note.textContent = parts.join('；');
  }
  const costCounts = Array.isArray(manabase.cost_counts) ? manabase.cost_counts : [];
  const avgMvAll = Number(manabase.average_mana_value);
  const medianAll = Number(manabase.median_mana_value);
  const avgMvNoLands = Number(manabase.average_mana_value_no_lands);
  const medianNoLands = Number(manabase.median_mana_value_no_lands);
  const totalMv = Number(manabase.total_mana_value);
  const statsKnown = Number.isFinite(avgMvAll) && costCounts.length > 0;

  const landDeltaLabel = {
    healthy: '地数充足',
    warn: '略少于测算',
    short: '地数较少'
  }[deltaClass];

  // 法术力生产（学 Moxfield 的颜色分析）：六色各占一列。大数是该色占「全部符号」
  // 的比例（含地牌上能产出的彩色符号），下面两条分别是它占全部符号、占地牌符号的
  // 比例——两条长短差得多，说明地牌的产色配比和牌组的用色需求对不上。口径同源于
  // 后端 color_pips / land_color_pips；全部符号的基数 = 非地符号 + 地牌符号
  const colorPips = (manabase.color_pips || {});
  const landColorPips = (manabase.land_color_pips || {});
  const colorlessPips = Number(manabase.colorless_pips || 0);
  const symbolCount = (color) => Number(colorPips[color] || 0) + Number(landColorPips[color] || 0);
  let composition = '';
  if (Object.keys(colorPips).length || colorlessPips > 0) {
    // 无色符号也是「全部符号」的一部分，必须计入分母，否则无色行的占比会超过 100%
    const allSymbols = MANA_COLORS.reduce((sum, c) => sum + symbolCount(c), 0) + colorlessPips;
    const landSymbols = MANA_COLORS.reduce((sum, c) => sum + Number(landColorPips[c] || 0), 0);
    const pctOfAll = (n) => (allSymbols > 0 ? Math.round((n / allSymbols) * 100) : 0);
    const pctOfLands = (n) => (landSymbols > 0 ? Math.round((n / landSymbols) * 100) : 0);
    // 牌组里没有的颜色压暗而不是删掉：六列的位置固定，扫一眼就知道缺了哪一色
    const columns = [...MANA_COLORS, 'C'].map((color) => {
      const colorless = color === 'C';
      const count = colorless ? colorlessPips : symbolCount(color);
      const landCount = colorless ? 0 : Number(landColorPips[color] || 0);
      const shareAll = count > 0 ? pctOfAll(count) : 0;
      const shareLand = landCount > 0 ? pctOfLands(landCount) : 0;
      return `<div class="manabase-color-col${count > 0 ? '' : ' is-absent'}" data-color="${color}">
        <span class="mana-symbol">${manaSymbolFor(color)}</span>
        <strong class="manabase-color-share">${count > 0 ? `${shareAll}%` : '—'}</strong>
        <div class="manabase-pip-tracks">
          <div class="manabase-pip-track"><i data-pct="${shareAll}" title="占全部符号 ${shareAll}%（共 ${count} 个）"></i></div>
          <div class="manabase-pip-track is-land"><i data-pct="${shareLand}" title="占地牌符号 ${shareLand}%（共 ${landCount} 个）"></i></div>
        </div>
        <span class="manabase-color-caption">${colorless ? '无地牌符号' : `<b>${shareLand}%</b>`}</span>
      </div>`;
    }).join('');
    // 无色：地牌产出的无色法力不算「彩色符号」，只有占全部符号的比例有意义。
    // 两行比例条的口径以「轴标注」形式在表头出现一次（不逐列重复、也不只是
    // 悬停提示——印刷图表的轴只标一次，但必须标）
    composition = `
      <div class="manabase-table-heading"><span>法术力生产</span><small>实条：全部符号 · 细条：地牌符号</small></div>
      <div class="manabase-color-cols">${columns}</div>`;
  }

  // 下钻面板默认落在张数最多的一档
  const tallest = costCounts.reduce((best, bucket) => ((Number(bucket.count) || 0) > (Number(best?.count) || 0) ? bucket : best), null);
  curveDefaultMv = tallest ? Number(tallest.mana_value) : null;

  const curveHTML = costCounts.length ? (() => {
    const max = Math.max(1, ...costCounts.map((bucket) => Number(bucket.count) || 0));
    // Scale against the maximum, but keep a visible floor so a 0-count bucket still
    // shows a short stub rather than disappearing. The final height is written as a
    // data attribute and animated in via a transition after the container is rendered.
    const rows = costCounts.map((bucket) => {
      const count = Number(bucket.count) || 0;
      const permanent = Number(bucket.permanent_count) || 0;
      const minH = 8;
      const pct = max > 0 ? count / max : 0;
      const barH = minH + pct * (100 - minH);
      const permPct = max > 0 ? permanent / max : 0;
      const permH = Math.min(barH, minH + permPct * (100 - minH));
      return `<div class="manabase-curve-row" data-mana-value="${bucket.mana_value ?? ''}" data-curve-total="${count}">
        <span class="manabase-curve-label">${escapeHTML(bucket.label ?? '')}</span>
        <div class="manabase-curve-track"><i data-height="${barH.toFixed(1)}" title="${count} 张"></i><i class="is-permanent" data-height="${permH.toFixed(1)}" title="${permanent} 张永久物"></i></div>
        <strong class="manabase-curve-count">${count}</strong>
      </div>`;
    }).join('');

    // Moxfield-style one-line stats: average / median mana value with and without
    // lands, plus the deck's total mana value. Values come precomputed from the
    // manabase report so the rendered numbers always match the curve buckets.
    const fmt = (value) => (Number.isFinite(value) ? value.toFixed(2) : '—');
    const statsHTML = `
      <span class="manabase-stat"><span>平均法力值</span><strong>${fmt(avgMvAll)}</strong><small>含地</small></span>
      <span class="manabase-stat"><span>中位数</span><strong>${fmt(medianAll)}</strong><small>含地</small></span>
      <span class="manabase-stat"><span>平均法力值</span><strong>${fmt(avgMvNoLands)}</strong><small>不含地</small></span>
      <span class="manabase-stat"><span>中位数</span><strong>${fmt(medianNoLands)}</strong><small>不含地</small></span>
      <span class="manabase-stat"><span>总法力值</span><strong>${Number.isFinite(totalMv) ? Math.round(totalMv) : '—'}</strong><small>全部非地牌</small></span>`;
    return `
      <div class="manabase-curve-grid">
        <div class="manabase-curve-col">
          <div class="manabase-table-heading"><span>法术力曲线</span></div>
          <div class="manabase-curve-legend">
            <span class="manabase-legend-item is-permanent"><i></i>永久物</span>
            <span class="manabase-legend-item is-all"><i></i>全部法术</span>
          </div>
          <p class="manabase-curve-hint">点击柱子，看这一档的牌（统计非地牌）</p>
          <div class="manabase-curve">${rows}</div>
          <p class="chart-caption">${escapeHTML(copyText('captionCurve', '图 1 · 法术力曲线——每档非地牌的张数，柱色区分永久物与法术'))}</p>
          ${statsKnown ? `<div class="manabase-stats">${statsHTML}</div>` : ''}
        </div>
        <div id="manabase-drill" class="manabase-drill"></div>
      </div>`;
  })() : '';

  container.innerHTML = `
    <div class="manabase-hero">
      <div class="manabase-land-stat"><span>实际地数</span><strong>${Number.isFinite(actual) ? actual : '—'}</strong></div>
      <div class="manabase-land-stat"><span>测算地数</span><strong>${Number.isFinite(target) ? formatNumber(target, 1) : '—'}</strong></div>
      <div class="manabase-land-stat ${deltaClass}"><span>偏差</span><strong>${deltaText}</strong><small>${landDeltaLabel}</small></div>
    </div>
    <p class="manabase-formula">平均法术力值 <strong>${avgMv}</strong> · 地牌/抽牌信用 <strong>${ramp}</strong> · 快法力 <strong>${fastMana}</strong></p>
    ${curveHTML}
    ${composition}
    ${findings.length ? `
      <div class="manabase-colors-heading"><span>颜色来源需求</span><small>需要 vs 当前（加权）</small></div>
      <div class="manabase-color-grid">${findings.map(renderColorFinding).join('')}</div>` : ''}`;

  // Bars start at height 0 (via CSS) and grow to their data-height on the next frame,
  // so the curve animates in rather than jumping to final size.
  // 颜色比例条也在这里用像素宽度着色，而不是依赖内联百分比宽度：某些渲染器（含
  // IAB）会把对内联百分比的解析忽略掉，导致每根都被拉满像素宽度对该选择器内
  // 的元素不会歧义，始终正确
  requestAnimationFrame(() => {
    container.querySelectorAll('.manabase-curve-track i').forEach((bar) => {
      const height = parseFloat(bar.dataset.height) || 0;
      bar.style.height = height + 'px';
    });
    container.querySelectorAll('.manabase-curve-row.is-selected').forEach((row) => {
      row.scrollIntoView({ block: 'nearest' });
    });
    container.querySelectorAll('.manabase-pip-track i').forEach((bar) => {
      const pct = parseFloat(bar.dataset.pct) || 0;
      const track = bar.parentElement;
      const trackW = track ? track.getBoundingClientRect().width : 0;
      bar.style.width = trackW > 0 ? Math.round((pct / 100) * trackW) + 'px' : '0px';
    });
  });
}

function renderColorFinding(finding) {
  const color = escapeHTML(String(finding.color ?? ''));
  const actual = Number(finding.actual_sources);
  const required = Number(finding.required_sources);
  const deficit = required - actual;
  const adequate = !Number.isFinite(deficit) || deficit <= 0;
  const pct = required > 0 ? Math.min(100, Math.round((actual / required) * 100)) : 100;
  const driving = String(finding.driving_spell ?? '').trim();
  const symbol = manaSymbolFor(String(finding.color ?? '').toUpperCase());
  return `
    <div class="manabase-color ${adequate ? 'adequate' : 'short'}">
      <div class="manabase-color-head"><span class="mana-symbol ${color.toLowerCase()}">${symbol}</span><div><strong>${required}</strong> 需求来源 / <strong>${formatNumber(actual, 1)}</strong> 当前</div></div>
      <div class="manabase-color-bar"><i style="width:${pct}%"></i></div>
      <div class="manabase-color-meta">${adequate ? '来源充足' : `来源偏差约 ${formatNumber(deficit, 1)}`}${driving ? ` · 需求由 ${escapeHTML(driving)} 的多色费用驱动` : ''}</div>
    </div>`;
}

/** @param {ConstructionReport} report */
function renderConstructionReport(report, deckCards) {
  const section = document.querySelector('#construction-section');
  const container = document.querySelector('#construction-metrics');
  const metrics = Array.isArray(report?.metrics) ? report.metrics : [];
  section.hidden = !metrics.length;
  // 副题说结论（三审后 A1）：给出缺口最深的一类，替代静态说明。
  // 收尾三选一口径（见 constructionFindings）：三条路线全零才说「取胜路线
  // 还没成型」；三条都没过线但没全零降一级提醒；任何一条过线就回到常规缺口
  const note = document.querySelector('#construction-note');
  if (note) {
    const finding = constructionFindings(metrics);
    const routes = winRouteLabels(metrics);
    note.textContent = finding.winconEmpty
      ? fillTemplate(copyText('noteConstructionWinconEmpty', '取胜路线还没成型（{routes}三条收尾路线全空）'), { routes })
      : finding.winRoutesUnlined
        ? fillTemplate(copyText('noteWinRoutesUnlined', '收尾路线均未过线（{routes}，一条过线即可）'), { routes })
        : finding.top
          ? fillTemplate(copyText('noteConstructionTop', '缺口最深的是{label}，还差 {gap}'), { label: metricLabel(finding.top), gap: formatNumber(Number(finding.top.gap), 0) })
          : copyText('noteNoGaps', '六类构筑件无偏差');
  }
  const winconCombos = Number(report?.wincon_combo_count || 0);
  // 分类条目带缩略图与类型/费用：新玩家不认识英文名，靠图 + 悬停中文规则文本识别。
  // data-* 属性与牌表卡片同一套约定，悬停预览、点开大图、按需中文翻译直接复用。
  const cardByName = new Map((deckCards || []).map((item) => [String(item.card?.name || '').toLowerCase(), item.card || {}]));
  const metricCard = (metric) => {
    const percent = Math.min(100, Math.round((Number(metric.actual) / Math.max(1, Number(metric.target))) * 100));
    const cards = (metric.cards || []).map((card) => {
      const data = cardByName.get(String(card.name || '').toLowerCase()) || null;
      const faces = data ? picturedFacesOf(data) : [];
      const image = data ? proxiedImage(data.image_small || data.image_normal || faces[0]?.image_small || faces[0]?.image_normal) : '';
      const previewImage = data ? proxiedImage(data.image_normal || data.image_small || faces[0]?.image_normal || faces[0]?.image_small) : '';
      const faceData = faces.length > 1 ? ` data-faces="${escapeHTML(JSON.stringify(faces))}"` : '';
      const zoomAttr = previewImage ? ` data-zoom-src="${escapeHTML(previewImage)}"` : '';
      const metaBits = [];
      if (data?.type_line) metaBits.push(escapeHTML(data.type_line));
      else if (faces[0]?.type_line) metaBits.push(escapeHTML(faces[0].type_line));
      if (data && deckRowCost(data)) metaBits.push(deckRowCost(data));
      return `<li class="construction-card-item"${faceData} data-preview-src="${escapeHTML(previewImage || '')}" data-preview-name="${escapeHTML(card.name)}" data-card-text="${escapeHTML(data ? previewTextForCard(data) : '')}"${zoomAttr}>
        ${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(card.name)}">` : '<div class="construction-card-placeholder"></div>'}
        <div class="construction-card-info">
          <strong>${card.quantity}× ${escapeHTML(card.name)}</strong>
          ${metaBits.length ? `<span class="construction-card-meta">${metaBits.join(' · ')}</span>` : ''}
          ${card.reason ? `<span>${escapeHTML(card.reason)}</span>` : ''}
        </div>
      </li>`;
    }).join('');
    // 拆分说明：正向法力 = 地 + 产费神器；胜负手 = 牌面胜负牌 + 制胜组合
    // 两个指标的 actual 都是合计值，不拆开的话数字对不上展开的卡列表
    let split = '';
    if (metric.id === 'lands') {
      const lands = (metric.cards || []).reduce((sum, card) => sum + (card.counts?.land || 0), 0);
      const fast = (metric.cards || []).reduce((sum, card) => sum + (card.counts?.fast_mana || 0), 0);
      split = ` <small class="construction-split">${fast > 0 ? `其中 ${lands} 地 + ${fast} 张产费神器` : `其中 ${lands} 地`}</small>`;
    } else if (metric.id === 'wincon' && winconCombos > 0) {
      split = ` <small class="construction-split">其中 ${Math.max(0, metric.actual - winconCombos)} 张牌 + ${winconCombos} 条制胜组合</small>`;
    }
    // 账本行（三审后 B1）：名称 | 现有 / 参考 | 细条 | 缺口，一行发丝线台账。
    // 口径说明（hint）移进展开态——收起的台账一眼扫完，说明属于「要看的时候」
    return `<details class="construction-metric ${metric.status}">
      <summary class="construction-row">
        <span class="construction-row-label">${escapeHTML(metricLabel(metric))}${split}</span>
        <strong class="construction-row-count">${metric.actual} / ${metric.target}</strong>
        <div class="construction-bar"><i data-pct="${percent}"></i></div>
        <small class="construction-row-gap">${metric.gap > 0 ? `差 ${metric.gap}` : '已充分'}</small>
      </summary>
      <div class="construction-body">
        ${metric.hint ? `<em class="construction-hint">${escapeHTML(metric.hint)}</em>` : ''}
        ${cards ? `<ul>${cards}</ul>` : '<p>没有识别到相关卡牌</p>'}
      </div>
    </details>`;
  };
  // 分组渲染（怎么赢 / 怎么运转 / 怎么应对 / 牌组主线）；旧缓存没有 groups 时平铺兜底
  // 布局由 CSS 控制：#construction-metrics 两列，分组两两并排，组内指标竖向堆叠
  const groups = Array.isArray(report?.groups) && report.groups.length ? report.groups : [{ id: '', label: '', note: '' }];
  container.innerHTML = groups.map((group) => {
    const groupMetrics = metrics.filter((metric) => (metric.group || '') === group.id);
    if (!groupMetrics.length) return '';
    return `<section class="construction-group">
      ${group.label ? `<header class="construction-group-head"><h3>${escapeHTML(group.label)}</h3>${group.note ? `<p>${escapeHTML(group.note)}</p>` : ''}</header>` : ''}
      <div class="construction-grid">${groupMetrics.map(metricCard).join('')}</div>
    </section>`;
  }).join('');

  // Fill bars by pixel width on the next frame instead of inline percent width, for
  // the same reason the manabase pip bars do: some renderers (the IAB included) drop
  // inline percentage widths and stretch every bar full.
  requestAnimationFrame(() => {
    container.querySelectorAll('.construction-bar i').forEach((bar) => {
      const pct = parseFloat(bar.dataset.pct) || 0;
      const track = bar.parentElement;
      const trackW = track ? track.getBoundingClientRect().width : 0;
      bar.style.width = trackW > 0 ? Math.round((pct / 100) * trackW) + 'px' : '0px';
    });
  });
}

function buildDeckText(cards) {
  const commanders = cards.filter((item) => item.commander).map((item) => `${item.quantity || 1} ${item.card?.name || ''}`);
  const mainboard = cards.filter((item) => !item.commander).map((item) => `${item.quantity || 1} ${item.card?.name || ''}`);
  return `Commander\n${commanders.join('\n')}\n\nDeck\n${mainboard.join('\n')}`;
}

// 分类关键词在 config.js（window.PL_CONFIG.comboCategories）
const COMBO_CATEGORIES = window.PL_CONFIG.comboCategories;

function comboCategory(combo) {
  if (combo.category && COMBO_CATEGORIES[combo.category]) return combo.category;
  const result = (combo.result || '').toLowerCase();
  for (const [key, item] of Object.entries(COMBO_CATEGORIES)) {
    if (key !== 'other' && item.fallback.some((needle) => result.includes(needle))) return key;
  }
  return 'other';
}

function comboCategoryBadge(combo) {
  const key = comboCategory(combo);
  const category = COMBO_CATEGORIES[key];
  return `<span class="combo-badge combo-badge-${key}" title="${escapeHTML(combo.result || '')}">${category.label}</span>`;
}

// --- 单卡权值散点（原站 "Impact and CMC by Card" 的本地部署） ------------------
// 每张牌一个点：横轴法术力值、纵轴冲击贡献（含份数）。双色印刷——点是墨灰，
// 超均值的牌（单份权值 ≥ 均值）用牌组色点亮（这是牌组自己的信号，数据语义而非
// chrome 上彩），显著低于均值一半的非地牌用警示橙标出（图例称「低于均值」）；地是基线（单份
// 口径下齐落底部 2.0），不参与强调。虚线是均值 CMC 与均值单卡权值。纯 SVG 无
// 依赖；hover 走全局卡牌预览（与牌表按（小写全名/正面名）联表取卡图与规则文本）。
function impactEmphasis(point, perCopy, avgImpact) {
  if (point.is_land) return '';
  if (perCopy >= avgImpact) return ' is-over';
  if (perCopy < avgImpact * 0.5) return ' is-under';
  return '';
}

function renderCardImpacts(points, deckCards) {
  const section = document.querySelector('#impact-section');
  const container = document.querySelector('#impact-chart');
  if (!Array.isArray(points) || !points.length || !section || !container) {
    if (section) section.hidden = true;
    return;
  }
  section.hidden = false;

  const byName = new Map();
  for (const item of deckCards) {
    const card = item.card || {};
    for (const name of [card.name, ...(card.faces || []).map((face) => face.name)].filter(Boolean)) {
      byName.set(String(name).toLowerCase(), card);
    }
  }

  // 均值线与刻度口径：Y 轴按「单份权值」（总权值 ÷ 份数）作图——总权值会把
  // 40 张基本地顶成全场最大的点（2×40=80）趴在左上，把真信号全部淹没；
  // 单份口径下基本地齐落在底部 2.0，"左上 = 最超值"恢复成立。均值 CMC 与
  // 均值权值都按（非地、含份数）——地是 2.0 的基线，混进权值均值会把参考线
  // 拉低，让一批普通牌平白"超均值"变色（拥有者反馈），着色阈值与虚线同源。
  let cmcNum = 0, cmcDen = 0, impactNum = 0, impactDen = 0, maxCmc = 0, maxPerCopy = 0;
  for (const point of points) {
    const qty = Number(point.quantity) || 1;
    const perCopy = (Number(point.impact) || 0) / qty;
    if (!point.is_land) {
      cmcNum += (Number(point.cmc) || 0) * qty;
      cmcDen += qty;
      impactNum += perCopy * qty;
      impactDen += qty;
    }
    maxCmc = Math.max(maxCmc, Number(point.cmc) || 0);
    maxPerCopy = Math.max(maxPerCopy, perCopy);
  }
  const avgCmc = cmcDen ? cmcNum / cmcDen : 0;
  const avgImpact = impactDen ? impactNum / impactDen : 0;

  const W = 860, H = 470, L = 48, R = 18, T = 16, B = 42;
  // x 轴随数据收（批评家三审指出硬底 10 会让右半幅永远空着）——低费牌表不再
  // 预留到 10 费；下限 4 保证极简牌表仍有可读的横轴。
  const xMax = Math.max(maxCmc + 1, 4);
  const yMax = Math.max(1, maxPerCopy) * 1.06;
  const x = (cmc) => L + (cmc / xMax) * (W - L - R);
  const y = (v) => H - B - (v / yMax) * (H - T - B);
  // 同坐标多点微散：纵 ±9、横 ±3 视图单位（横移相对整个轴宽可忽略，不至于
  // 误读费用），按卡名哈希取偏移——CMC 0 的地墙+零费神器不再叠成一个墨点。
  const jitter = (name) => {
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 997;
    return (h / 997 - 0.5) * 18;
  };
  const jitterX = (name) => {
    let h = 7;
    for (const ch of String(name)) h = (h * 131 + ch.codePointAt(0)) % 991;
    return (h / 991 - 0.5) * 6;
  };

  const parts = [];
  // 刻度取整：从 yMax 推一个整数步长（印刷图表不印 4.8/9.6 这类自动刻度），
  // 网格线与刻度只落在整步长上
  const tickStep = [0.5, 1, 2, 2.5, 4, 5, 8, 10, 20, 25, 50].find((step) => yMax / step <= 4.5)
    || Math.ceil(yMax / 4);
  const tickCount = Math.floor(yMax / tickStep);
  for (let i = 0; i <= tickCount; i++) {
    const v = tickStep * i;
    const yy = y(v);
    parts.push(`<line x1="${L}" y1="${yy.toFixed(1)}" x2="${W - R}" y2="${yy.toFixed(1)}" class="impact-grid"/>`);
    parts.push(`<text x="${L - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end" class="impact-tick">${tickStep < 1 ? v.toFixed(1) : Math.round(v)}</text>`);
  }
  for (let cmc = 0; cmc <= xMax; cmc++) {
    parts.push(`<text x="${x(cmc).toFixed(1)}" y="${H - B + 20}" text-anchor="middle" class="impact-tick">${cmc}</text>`);
  }
  parts.push(`<line x1="${x(avgCmc).toFixed(1)}" y1="${T}" x2="${x(avgCmc).toFixed(1)}" y2="${H - B}" class="impact-avg"/>`);
  parts.push(`<text x="${(x(avgCmc) + 6).toFixed(1)}" y="${T + 12}" class="impact-avg-label">均值 CMC ${formatNumber(avgCmc, 2)}</text>`);
  parts.push(`<line x1="${L}" y1="${y(avgImpact).toFixed(1)}" x2="${W - R}" y2="${y(avgImpact).toFixed(1)}" class="impact-avg"/>`);
  parts.push(`<text x="${W - R - 6}" y="${(y(avgImpact) - 6).toFixed(1)}" text-anchor="end" class="impact-avg-label">非地均值 ${formatNumber(avgImpact, 1)}</text>`);

  // 图上直标（三审后 C1）：单份权值最高的三张非地牌直接写在点旁，报告不再全靠悬停读图
  const labeledNames = new Set(
    points
      .filter((point) => !point.is_land)
      .map((point) => ({ name: point.name, perCopy: (Number(point.impact) || 0) / (Number(point.quantity) || 1) }))
      .sort((a, b) => b.perCopy - a.perCopy)
      .slice(0, 3)
      .map((item) => item.name)
  );

  for (const point of points) {
    const card = byName.get(String(point.name).toLowerCase()) || {};
    const qty = Number(point.quantity) || 1;
    const totalImpact = Number(point.impact) || 0;
    const perCopy = totalImpact / qty;
    const radius = qty >= 3 ? 8 : qty === 2 ? 6.5 : 5;
    const cx = x(Number(point.cmc) || 0) + jitterX(point.name);
    const cy = y(perCopy) + jitter(point.name);
    const previewSrc = cardPreviewImage(card) || '';
    const cardText = previewTextFor(card);
    const label = `${point.name}${qty > 1 ? ` ×${qty}` : ''} — 权值 ${formatNumber(perCopy, 1)}/份${qty > 1 ? `（合计 ${formatNumber(totalImpact, 1)}）` : ''} @ ${point.cmc} 费`;
    const emphasis = impactEmphasis(point, perCopy, avgImpact);
    // 透明度压到 .55：重叠处墨色自然加深（印刷的密度感），散开处单点仍清晰
    parts.push(`<g class="impact-dot${emphasis}" data-preview-src="${escapeHTML(previewSrc)}" data-preview-name="${escapeHTML(point.name)}" data-card-text="${escapeHTML(cardText)}"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius}" opacity=".55"><title>${escapeHTML(label)}</title></circle></g>`);
    if (labeledNames.has(point.name)) {
      parts.push(`<text x="${cx.toFixed(1)}" y="${(cy - radius - 7).toFixed(1)}" text-anchor="middle" class="impact-label">${escapeHTML(point.name)}</text>`);
    }
  }
  parts.push(`<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" class="impact-axis">法术力值 →</text>`);
  parts.push(`<text x="14" y="${(T + H - B) / 2}" text-anchor="middle" class="impact-axis" transform="rotate(-90 14 ${(T + H - B) / 2})">权值 ↑</text>`);

  // 图例只讲强调语义（牌类不再着色）：彩点=超均值，橙点=低于均值，其余为墨灰。
  const legend = `
    <span class="impact-legend-item is-over"><i></i>超均值</span>
    <span class="impact-legend-item is-under"><i></i>低于均值</span>`;

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="单卡权值散点图：横轴法术力值，纵轴单份权值">${parts.join('')}</svg>
    <p class="chart-caption">${escapeHTML(copyText('captionImpact', '图 2 · 单卡权值与费用分布——每点一张牌，横轴法术力值、纵轴单份权值；虚线为非地牌均值。'))}<span class="impact-legend">${legend}</span></p>`;
}

// 组合技排成等式：芯片之间补 "+" 连接符——玩家口述组合技的视觉形式，
// 读作「A + B + C」而不是一排孤立的卡。缺件卡的虚框芯片照常参与等式
function joinComboEquation(parts) {
  return parts.filter(Boolean).join('<span class="combo-plus" aria-hidden="true">+</span>');
}

function renderCombos(combos, suggestions) {
  const section = document.querySelector('#combo-section');
  const container = document.querySelector('#combo-list');
  const suggestionBlock = document.querySelector('#combo-suggestion-block');
  const suggestionList = document.querySelector('#combo-suggestion-list');
  section.hidden = !combos.length && !(suggestions || []).length;
  container.innerHTML = combos.map((combo) => `
    <article class="combo-card">
      <div class="combo-header"><div><span class="source-badge">COMMANDER SPELLBOOK</span>${comboCategoryBadge(combo)}<h3>${escapeHTML(combo.name)}</h3></div>${combo.source_url ? `<a href="${safeExternalHref(combo.source_url, 'https://commanderspellbook.com/')}" target="_blank" rel="noopener noreferrer">查看来源 ↗</a>` : ''}</div>
      <div class="combo-components">${joinComboEquation((combo.components || []).map((item) => renderCard({ ...item, editor: false })))}</div>
      ${combo.result ? `<p class="combo-result"><strong>结果</strong>${escapeHTML(combo.result)}</p>` : ''}
      ${combo.steps?.length ? `<details><summary>执行步骤</summary><ol>${combo.steps.map((step) => `<li>${escapeHTML(step)}</li>`).join('')}</ol></details>` : ''}
    </article>`).join('');
  const nearMisses = suggestions || [];
  suggestionBlock.hidden = !nearMisses.length;
  suggestionList.innerHTML = nearMisses.map((suggestion) => `
    <article class="combo-card combo-suggestion-card">
      <div class="combo-header"><div><span class="source-badge">SPELLBOOK · 组合缺件</span>${comboCategoryBadge(suggestion)}<h3>${escapeHTML(suggestion.name)}</h3></div>${suggestion.source_url ? `<a href="${safeExternalHref(suggestion.source_url, 'https://commanderspellbook.com/')}" target="_blank" rel="noopener noreferrer">查看来源 ↗</a>` : ''}</div>
      <div class="combo-components">${joinComboEquation([
        ...(suggestion.owned || []).map((item) => renderCard({ ...item, editor: false })),
        ...(suggestion.missing || []).map((item) => `<div class="combo-missing-card">${renderCard({ ...item, editor: false })}<span class="combo-missing-pill">＋缺 ${escapeHTML(String(item.quantity || 1))} 张</span></div>`)
      ])}</div>
      ${suggestion.result ? `<p class="combo-result"><strong>成组合后</strong>${escapeHTML(suggestion.result)}</p>` : ''}
    </article>`).join('');
}

// 推荐区双视图：「缺口词条」按构筑指标分桶（回答"我缺什么、补什么"），
// 「常见搭配」保留推荐池的原生分组（回答"这个主将大家都带什么"）
// 缺口桶里混两路来源——推荐池（带 Synergy/Inclusion）和按词条语义检索的
// 兜底（带热度排名，卡面打"词条检索"徽章）旧缓存响应没有 gap_recommendations
// 时回退类别视图单 Tab
let recommendationGroupsData = [];
let gapRecommendationData = [];
let recommendationTab = 'gap';

function renderRecommendations(recommendations, gapRecommendations, keywords) {
  const section = document.querySelector('#recommendation-section');
  recommendationGroupsData = Array.isArray(recommendations) ? recommendations : [];
  gapRecommendationData = Array.isArray(gapRecommendations) ? gapRecommendations : [];
  recommendationTab = gapRecommendationData.length ? 'gap' : 'category';
  section.hidden = !(recommendationGroupsData.length || gapRecommendationData.length);
  document.querySelector('#recommendation-keywords').textContent = keywords.length ? `常见主题：${keywords.join(' · ')}` : '';
  renderRecommendationTabs();
  renderRecommendationView();
}

function renderRecommendationTabs() {
  const bar = document.querySelector('#recommendation-tabs');
  const both = gapRecommendationData.length && recommendationGroupsData.length;
  bar.hidden = !both;
  const tabs = [
    ['gap', `缺口词条 · ${gapRecommendationData.length}`],
    ['category', `常见搭配 · ${recommendationGroupsData.length}`],
  ];
  bar.innerHTML = both ? tabs.map(([id, label]) => `<button type="button" class="recommendation-tab${recommendationTab === id ? ' is-active' : ''}" role="tab" aria-selected="${recommendationTab === id}" data-rec-tab="${id}">${escapeHTML(label)}</button>`).join('') : '';
  bar.querySelectorAll('[data-rec-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      recommendationTab = tab.dataset.recTab;
      renderRecommendationTabs();
      renderRecommendationView();
    });
  });
}

function renderRecommendedCard(item) {
  const fills = (item.fills || []).map((fill) => `<li><strong>${escapeHTML(renameServerLabel(fill.label))} · 偏差 ${Number(fill.gap) || 0}</strong><span>${escapeHTML(fill.reason || '')}</span></li>`).join('');
  const fromScryfall = item.source === 'scryfall';
  const rank = Number(item.card?.edhrec_rank);
  // 用户可见文案不带数据源品牌名：兜底卡用"热度排名/语义检索"表述，
  // 外链统一"查看详情"
  const meta = fromScryfall
    ? `<div><span>热度排名</span><strong>${rank > 0 ? '#' + rank : '—'}</strong></div><div><span>来源</span><strong>语义检索</strong></div>`
    : `<div><span>Synergy</span><strong>${(Number(item.synergy || 0) * 100).toFixed(1)}%</strong></div><div><span>Inclusion</span><strong>${(Number(item.inclusion_rate || 0) * 100).toFixed(1)}%</strong></div>`;
  const link = `<a href="${safeExternalHref(item.source_url, fromScryfall ? 'https://scryfall.com/' : 'https://edhrec.com/')}" target="_blank" rel="noopener noreferrer">查看详情 ↗</a>`;
  return `<article class="recommendation-card${fromScryfall ? ' is-scryfall' : ''}">
    ${renderCard({ card: item.card, quantity: 1, editor: false })}
    ${fromScryfall ? '<span class="recommendation-source">词条检索</span>' : ''}
    <div class="recommendation-meta">${meta}</div>
    ${fills ? `<ul class="recommendation-fills">${fills}</ul>` : ''}
    <button class="recommend-add ghost-button" type="button" data-add-name="${escapeHTML(item.card?.name || '')}">直接加入构筑</button>
    <p>${escapeHTML(item.reason || '')}</p>
    ${link}
  </article>`;
}

function renderRecommendationView() {
  const container = document.querySelector('#recommendation-list');
  if (recommendationTab === 'gap') {
  // 首组默认展开：全折叠时推荐区只剩一墙同色标题，页面像没加载完；
  // 空分组不展开（展开也没内容可看）。
  container.innerHTML = gapRecommendationData.map((metric, index) => {
    const collapsed = index > 0 || !(metric.cards || []).length;
    return `
      <section class="recommendation-group gap-recommendation-group${collapsed ? ' is-collapsed' : ''}" data-gap-id="${escapeHTML(metric.id || '')}" data-group-index="gap-${index}">
        <div class="recommendation-group-heading toggleable" role="button" tabindex="0" data-recommendation-toggle="gap-${index}">
          <div><h3>${escapeHTML(metricLabel(metric))}</h3></div>
          <button type="button" class="section-heading-toggle" aria-label="${collapsed ? '展开' : '收起'}">${collapsed ? '展开' : '收起'}</button>
        </div>
        <div class="recommendation-row">${(metric.cards || []).map(renderRecommendedCard).join('')}</div>
      </section>`;
  }).join('');
  } else {
    container.innerHTML = recommendationGroupsData.map((group, index) => {
      const collapsed = index > 0 || !(group.cards || []).length;
      return `
      <section class="recommendation-group${collapsed ? ' is-collapsed' : ''}" data-tag="${escapeHTML(group.tag || '')}" data-group-index="${index}">
        <div class="recommendation-group-heading toggleable" role="button" tabindex="0" data-recommendation-toggle="${index}">
          <div><h3>${escapeHTML(group.header || 'Recommendations')}</h3><span>${(group.cards || []).length} 张推荐</span></div>
          <button type="button" class="section-heading-toggle" aria-label="${collapsed ? '展开' : '收起'}">${collapsed ? '展开' : '收起'}</button>
        </div>
        <div class="recommendation-row">${(group.cards || []).map(renderRecommendedCard).join('')}</div>
      </section>`;
    }).join('');
  }

  // Attach toggle handlers for each recommendation group (gap and category
  // groups share the data-group-index mechanism, prefixed to stay unique).
  container.querySelectorAll('[data-recommendation-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', handleRecommendationToggle);
    toggle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleRecommendationToggle.call(toggle, e);
      }
    });
  });
}

function renderDeckCards(cards) {
  const container = document.querySelector('#deck-card-list');
  // 完整牌表整个住在牌表侧栏（宽屏右栏/窄屏整页）里，页面底部不再保留独立
  // 区块。侧栏不随渲染自动展开：结果页刚出来先让人看评分，牌表由导航的
  // 「牌表编辑」按需打开。空牌组时连侧栏一起收起。
  if (!cards.length) closeDeckPane({ focus: false });
  let visible = cards;
  if (curveSelectedMv !== null) {
    visible = cards.filter((item) => matchesCurveBucket(item, curveSelectedMv));
  }
  // Filter note stays outside the re-rendered container so it survives re-renders.
  if (decklistFilterNote) {
    decklistFilterNote.hidden = !visible.length || curveSelectedMv === null;
    decklistFilterNote.textContent = curveSelectedMv === null ? '' : `已按法术力值 ${curveSelectedMv} 筛选完整牌表，共 ${visible.length} 张非地牌`;
  }
  const renderItem = deckViewMode === 'grid' ? renderCard : renderDeckRow;
  const listClass = deckViewMode === 'grid' ? 'card-grid' : 'deck-rows';
  container.innerHTML = deckGroupsOf(visible).map((group) => `
    <details class="deck-group" data-deck-group="${group.id}"${collapsedDeckGroups.has(group.id) ? '' : ' open'}>
      <summary><h3>${group.label} <span>${group.items.reduce((sum, item) => sum + item.quantity, 0)}</span></h3></summary>
      <div class="${listClass}">${group.items.map(renderItem).join('')}</div>
    </details>`).join('') || '<p class="decklist-filter-empty">该法术力值下没有匹配的卡牌</p>';
  container.querySelectorAll('details[data-deck-group]').forEach((group) => {
    group.addEventListener('toggle', () => {
      if (group.open) collapsedDeckGroups.delete(group.dataset.deckGroup);
      else collapsedDeckGroups.add(group.dataset.deckGroup);
    });
  });
  // 侧栏题头的实时张数：加减/载入快照都会走到这里
  const total = cards.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const paneCount = document.querySelector('#deck-pane-count');
  if (paneCount) {
    paneCount.hidden = !cards.length;
    paneCount.textContent = `当前 ${total} 张`;
  }
}

function syncDeckViewButtons() {
  document.querySelectorAll('[data-deck-view]').forEach((button) => {
    const active = button.dataset.deckView === deckViewMode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}
syncDeckViewButtons();
document.querySelectorAll('[data-deck-view]').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.deckView === deckViewMode) return;
    deckViewMode = button.dataset.deckView;
    try { localStorage.setItem(DECK_VIEW_KEY, deckViewMode); } catch { /* 存储不可写就只在本次会话生效 */ }
    syncDeckViewButtons();
    renderDeckCards(editorCards.length ? editorCards : currentDeckCards);
  });
});

// --- 牌表抽屉：类型分组与两种视图 ----------------------------------------------
// 分组与顺序学 Moxfield 的牌表分区：主将单列，其后按生物 → 旅法师 → 非永久物 → 地
const DECK_GROUPS = [
  ['commander', '主将'],
  ['creature', '生物'],
  ['planeswalker', '旅法师'],
  ['instant', '瞬间'],
  ['sorcery', '法术'],
  ['artifact', '神器'],
  ['enchantment', '结界'],
  ['land', '地牌'],
  ['other', '其他']
];

// 按类别行归类，生物排在结界/神器前面——「结界生物」归生物。多面牌只看正面：
// 和法力曲线分档的口径一致（见 curveBucketOf），「生物 // 地」算生物不算地
function deckGroupKey(item) {
  if (item.commander) return 'commander';
  const faces = Array.isArray(item.card?.faces) ? item.card.faces : [];
  const type = String(faces[0]?.type_line || item.card?.type_line || '').toLowerCase();
  if (type.includes('land')) return 'land';
  if (type.includes('creature')) return 'creature';
  if (type.includes('planeswalker')) return 'planeswalker';
  if (type.includes('instant')) return 'instant';
  if (type.includes('sorcery')) return 'sorcery';
  if (type.includes('artifact')) return 'artifact';
  if (type.includes('enchantment')) return 'enchantment';
  return 'other';
}

// 组内按费用再按名字排：顺着法力曲线找牌，比接口的 map 顺序好找
const byCostThenName = (a, b) =>
  (Number(a.card?.cmc) || 0) - (Number(b.card?.cmc) || 0) ||
  String(a.card?.name || '').localeCompare(String(b.card?.name || ''));

function deckGroupsOf(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = deckGroupKey(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  return DECK_GROUPS
    .filter(([id]) => buckets.has(id))
    .map(([id, label]) => ({ id, label, items: id === 'commander' ? buckets.get(id) : buckets.get(id).sort(byCostThenName) }));
}

function readDeckViewMode() {
  try {
    const saved = localStorage.getItem(DECK_VIEW_KEY);
    if (saved === 'grid' || saved === 'list') return saved;
  } catch { /* 存储不可用就走默认 */ }
  return 'list';
}

// 多面卡的顶层 mana_cost 为空，费用在各面上；两个面费用不同（分裂牌）时都列出
function deckRowCost(card) {
  const faces = Array.isArray(card.faces) ? card.faces : [];
  const costs = faces.map((face) => face.mana_cost).filter(Boolean);
  if (costs.length > 1) {
    return costs.map((cost) => `<span class="deck-row-cost-part">${manaCostMarkup(cost)}</span>`).join('<span class="deck-row-cost-sep">//</span>');
  }
  return manaCostMarkup(card.mana_cost || costs[0]);
}

function renderEditControls(name) {
  return `<div class="card-edit-controls">
    <button type="button" data-card-subtract="${escapeHTML(name)}" aria-label="减少 ${escapeHTML(name)}"><span aria-hidden="true">−</span></button>
    <button type="button" data-card-add="${escapeHTML(name)}" aria-label="增加 ${escapeHTML(name)}"><span aria-hidden="true">+</span></button>
  </div>`;
}

// 牌表文字行：数量 + 牌名 + 费用，行尾是 +/−。牌名是「看大图」按钮（触屏没有
// 悬停，点名字走放大层）。data-* 与卡图网格同一套约定，悬停预览与中文化直接复用。
// editable 关掉就不带 +/−——法力曲线的下钻面板只看不改
function deckRowMarkup(item, editable = true, extraClass = '') {
  const card = item.card || {};
  const name = card.name || '';
  const faces = picturedFacesOf(card);
  const previewImage = proxiedImage(card.image_normal || card.image_small || faces[0]?.image_normal || faces[0]?.image_small || '');
  const faceData = faces.length > 1 ? ` data-faces="${escapeHTML(JSON.stringify(faces))}"` : '';
  return `<div class="deck-row${extraClass ? ` ${extraClass}` : ''}"${faceData} data-preview-src="${escapeHTML(previewImage)}" data-preview-name="${escapeHTML(name)}" data-card-text="${escapeHTML(previewTextFor(card))}">
    <button type="button" class="deck-row-main"${previewImage ? ` data-zoom-src="${escapeHTML(previewImage)}"` : ''} aria-label="查看 ${escapeHTML(name)} 大图">
      <span class="deck-row-qty">${item.quantity || 1}×</span>
      <span class="deck-row-name">${escapeHTML(name || 'Unknown card')}</span>
      <span class="deck-row-cost" aria-hidden="true">${deckRowCost(card)}</span>
    </button>
    ${editable ? renderEditControls(name) : ''}
  </div>`;
}

function renderDeckRow(item) {
  return deckRowMarkup(item, true);
}

// --- 法力曲线下钻 ---------------------------------------------------------------
// 曲线旁常驻一份「这一档有哪些牌」：没点柱子时是张数最多的那一档，点了柱子
// 换成那一档（学 Moxfield 曲线旁的 Cards with Mana Value）。牌表抽屉开着时，
// 同一筛选也作用到抽屉的牌表上
let curveDefaultMv = null;

// 曲线分档的口径，镜像后端 internal/manabase/classify.go 的 toCardFact 与
// addSpellRequirement——下钻面板里的牌数必须和柱子上的数字对得上：
//   - 是不是地只看正面的类别行（「法术 // 地」的双面牌算法术，进曲线）；
//   - 多面牌的法术力值按正面的费用算：Scryfall 的 cmc 是各面之和，会把分裂牌
//     抬高（Dollmaker's Shop 两面各 2 和 6，Scryfall 给 8，曲线按 2 算）；
//   - 带 X/Y/Z 的牌不进曲线；7 及以上并成一档。
// 返回所属档位，不进曲线的返回 null
function curveBucketOf(item) {
  const card = item.card || {};
  const faces = Array.isArray(card.faces) ? card.faces : [];
  const front = faces[0];
  const typeLine = String(front?.type_line || card.type_line || '');
  if (typeLine.toLowerCase().includes('land')) return null;
  const cost = String(front?.mana_cost || card.mana_cost || '');
  if (/\{[XYZ]\}/i.test(cost)) return null;
  if (!faces.length) return Math.max(0, Math.min(Math.trunc(Number(card.cmc) || 0), 7));
  let value = 0;
  for (const symbol of cost.match(/\{[^}]+\}/g) || []) {
    // 混血符号 {2/W} 斜杠前是数字就按数字算，{G/U} 记 1——与后端一致
    const head = symbol.slice(1, -1).split('/')[0];
    value += /^\d+$/.test(head) ? Number(head) : 1;
  }
  return Math.max(0, Math.min(value, 7));
}

function matchesCurveBucket(item, mv) {
  return curveBucketOf(item) === mv;
}

function renderManaValueDrill() {
  const host = document.querySelector('#manabase-drill');
  if (!host) return;
  const mv = curveSelectedMv ?? curveDefaultMv;
  const items = mv === null ? [] : currentDeckCards.filter((item) => matchesCurveBucket(item, mv));
  const count = (list) => list.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const groups = deckGroupsOf(items);
  host.innerHTML = `
    <div class="manabase-table-heading"><span>法术力值 ${mv ?? '—'} 的牌</span><small>${count(items)} 张${curveSelectedMv === null ? '' : ' · 再点柱子取消'}</small></div>
    ${groups.length ? `<div class="manabase-drill-list scroll-shadow">${groups.map((group) => `
      <section class="mana-value-group">
        <h4>${group.label}<span>${count(group.items)}</span></h4>
        <div class="deck-rows">${group.items.map((item) => deckRowMarkup(item, false)).join('')}</div>
      </section>`).join('')}</div>` : '<p class="editor-empty">这一档没有非地牌</p>'}`;
}

// --- light deck editor --------------------------------------------------------

// Begin editing the given deck. The cards array becomes the mutable editor state;
// invoke at the start of each edit session (after an analysis or a version load).
function beginEditing(sourceId, cards) {
  activeSourceId = String(sourceId || '');
  editorCards = cards.map((item) => ({ ...item }));
  editorUndo = [];
  editorRedo = [];
  editorDirty = false;
  syncEditorUI();
}

// A cheap structural clone sufficient for our flat card objects (card payloads are
// already plain JSON from the API). Keeps a real snapshot, not a shared ref.
function cloneCards(cards) {
  return cards.map((item) => ({ ...item }));
}

function pushUndo() {
  editorUndo.push(cloneCards(editorCards));
  if (editorUndo.length > 100) editorUndo.shift();
  editorRedo = [];
}

function markDirty() {
  editorDirty = true;
  editorDirtyNote.hidden = false;
}

// --- 即时测算对比：原始分析基线 vs 当前编辑牌表 ------------------------------
// 基线在每次完整分析（render）时记录，重新测算只更新“当前”列，
// 反复对比始终相对原始牌表，避免基准漂移

let baselineSnapshot = null;
const editorCompareRunButton = document.querySelector('#editor-compare-run');
const editorCompareResult = document.querySelector('#editor-compare-result');

// 提取可对比的指标快照：双评分 + 构筑指标缺席的（如 CommanderSalt 失败）
// 保持缺省，渲染对比时跳过
function extractCompareMetrics(payload) {
  const edh = payload.results?.edhpowerlevel?.metrics || {};
  const salt = payload.results?.commandersalt?.metrics || {};
  const rows = [];
  const push = (key, label, digits) => {
    const value = edh[key] ?? salt[key];
    if (value === undefined || value === null) return;
    rows.push({ key, label, value: Number(value), digits });
  };
  push('power_level', 'EDH 强度', 2);
  push('score', 'EDH Score', 2);
  push('evaluated_bracket', '评估 Bracket', 0);
  push('salt', 'Salt', 1);
  const construction = (payload.construction_report?.metrics || [])
    .map((metric) => ({ id: metric.id, label: metricLabel(metric), actual: metric.actual, target: metric.target }));
  return { rows, construction };
}

function formatCompareValue(row) {
  return row.digits > 0 ? row.value.toFixed(row.digits) : String(Math.round(row.value));
}

function renderCompareResult(baseline, current) {
  const scoreRows = baseline.rows.map((row) => {
    const fresh = current.rows.find((item) => item.key === row.key);
    const after = fresh ? formatCompareValue(fresh) : '—';
    const delta = fresh ? fresh.value - row.value : null;
    return `<tr><th>${escapeHTML(row.label)}</th><td>${escapeHTML(formatCompareValue(row))}</td><td>${escapeHTML(after)}</td>${renderCompareDelta(delta, row.digits)}</tr>`;
  }).join('');
  const byId = new Map(current.construction.map((metric) => [metric.id, metric]));
  const constructionRows = baseline.construction.map((metric) => {
    const fresh = byId.get(metric.id);
    const after = fresh ? fresh.actual : '—';
    const delta = fresh ? fresh.actual - metric.actual : null;
    return `<tr><th>${escapeHTML(metric.label)}<small>目标 ${metric.target}</small></th><td>${metric.actual}</td><td>${escapeHTML(String(after))}</td>${renderCompareDelta(delta, 0)}</tr>`;
  }).join('');
  editorCompareResult.innerHTML = `
    <table><thead><tr><th>指标</th><th>原始</th><th>当前</th><th>变化</th></tr></thead>
      <tbody>${scoreRows}${constructionRows}</tbody></table>`;
  editorCompareResult.hidden = false;
}

function renderCompareDelta(delta, digits) {
  if (delta === null) return '<td class="swap-delta neutral">—</td>';
  const text = delta === 0 ? '0' : `${delta > 0 ? '+' : ''}${digits > 0 ? delta.toFixed(digits) : Math.round(delta)}`;
  return `<td class="swap-delta ${delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral'}">${escapeHTML(text)}</td>`;
}

async function runEditorCompare() {
  if (!baselineSnapshot || !editorCompareRunButton) return;
  editorCompareRunButton.disabled = true;
  editorCompareRunButton.textContent = '测算中…（约 10–60 秒）';
  editorCompareResult.hidden = true;
  try {
    const response = await fetch('/api/v1/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decklist: editorToDeckText() })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || '测算失败');
    renderCompareResult(baselineSnapshot, extractCompareMetrics(payload));
  } catch (error) {
    editorCompareResult.innerHTML = `<p class="form-message">${escapeHTML(error.message || '测算失败，请稍后重试')}</p>`;
    editorCompareResult.hidden = false;
  } finally {
    editorCompareRunButton.disabled = false;
    editorCompareRunButton.textContent = '重新测算';
  }
}

editorCompareRunButton?.addEventListener('click', runEditorCompare);

function syncEditorUI() {
  editorUndoButton.disabled = editorUndo.length === 0;
  editorRedoButton.disabled = editorRedo.length === 0;
  editorDirtyNote.hidden = !editorDirty;
}

function indexPath(name) {
  return editorCards.findIndex((item) => String(item.card?.name || '').toLowerCase() === name.toLowerCase());
}

function isCommanderByName(name) {
  return editorCards.some((item) => item.commander && String(item.card?.name || '').toLowerCase() === name.toLowerCase());
}

function addCardToEditor(name) {
  const existing = indexPath(name);
  if (existing >= 0) {
    editorCards[existing].quantity += 1;
  } else {
    editorCards.push({ card: { name }, quantity: 1, commander: false, land: false });
  }
}

function removeCardFromEditor(name) {
  const index = indexPath(name);
  if (index < 0) return;
  const item = editorCards[index];
  if (item.quantity > 1) {
    item.quantity -= 1;
  } else {
    editorCards.splice(index, 1);
  }
}

// Apply one mutating operation with undo support, then re-render the deck list.
function applyEdit(mutate) {
  pushUndo();
  mutate(editorCards);
  editorRedo = [];
  markDirty();
  renderDeckCards(editorCards);
  syncEditorUI();
}

function undoEdit() {
  if (!editorUndo.length) return;
  editorRedo.push(cloneCards(editorCards));
  editorCards = editorUndo.pop();
  markDirty();
  renderDeckCards(editorCards);
  syncEditorUI();
}

function redoEdit() {
  if (!editorRedo.length) return;
  editorUndo.push(cloneCards(editorCards));
  editorCards = editorRedo.pop();
  markDirty();
  renderDeckCards(editorCards);
  syncEditorUI();
}

// Add a card by name. Resolves the Scryfall payload via the single-card endpoint so
// the new row gets its art/type/color identity; falls back to a bare name row and a
// message if the lookup fails, rather than blocking the local edit.
async function addCardByName(rawName) {
  const name = (rawName || '').trim();
  if (!name) return;
  let card = { name };
  let lookedUp = false;
  try {
    const response = await fetch(`/api/v1/card?name=${encodeURIComponent(name)}`);
    if (response.ok) {
      const payload = await response.json();
      if (payload?.card?.name) {
        card = payload.card;
        card.land = String(payload.card.type_line || '').toLowerCase().includes('land');
        lookedUp = true;
      }
    }
  } catch {
    // Offline / transient failure: keep the bare name row.
  }
  // 查无此卡 / 查询失败时照常加入裸名行，但用 danger toast 明说后果
  if (!lookedUp) showToast(`没查到「${name}」，已按名称原样加入`, 'danger');
  applyEdit((cards) => {
    const existing = cards.findIndex((item) => String(item.card?.name || '').toLowerCase() === name.toLowerCase());
    if (existing >= 0) {
      cards[existing].quantity += 1;
    } else {
      cards.push({ card, quantity: 1, commander: false, land: Boolean(card.land) });
    }
  });
}

// Serialize the current editor state to the canonical decklist format. Uses the same
// "quantity name" shape PrintPlainText consumes. Entries sort by name so the export
// is deterministic and matches the backend canonical decklist; the editor's working
// order comes from the Moxfield API's map iteration and is effectively random.
function editorToDeckText() {
  const byName = (a, b) => String(a.card?.name || '').localeCompare(String(b.card?.name || ''));
  const commanders = editorCards.filter((item) => item.commander).sort(byName).map((item) => `${item.quantity || 1} ${item.card?.name || ''}`);
  const mainboard = editorCards.filter((item) => !item.commander).sort(byName).map((item) => `${item.quantity || 1} ${item.card?.name || ''}`);
  return `Commander\n${commanders.join('\n')}\n\nDeck\n${mainboard.join('\n')}`;
}

// 导出牌表：剪贴板优先，复制失败再退回文件下载。桌面客户端（Tauri WebView）里
// <a download> 超链导出不可靠，而「复制 → 粘贴进 Moxfield」本来就是主工作流。
async function exportDecklistText(button, text) {
  const original = button.textContent;
  const copied = await copyTextToClipboard(text);
  if (copied) {
    button.textContent = '已复制';
    showToast('牌表已复制到剪贴板');
  } else {
    downloadText('decklist.txt', text);
    button.textContent = '已下载';
    showToast('牌表已下载 decklist.txt');
  }
  setTimeout(() => { button.textContent = original; }, 1600);
}

// Clipboard write with a fallback for Android WebView, where navigator.clipboard
// is often unavailable or rejects without a permission the WebView never grants.
// The document.execCommand path works inside any user-gesture handler, which is
// exactly where every copy button lives.
async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    const selection = document.getSelection();
    const savedRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    if (savedRange && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
    return ok;
  } catch {
    return false;
  }
}

function downloadText(filename, text) {
  // Android WebView has no download handling for blob URLs (and no listener is
  // guaranteed on the shell side); MainActivity recognizes data:text/plain URLs
  // and routes them to the system save-file dialog instead.
  const isWebView = /; wv\)/.test(navigator.userAgent);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.download = filename;
  if (isWebView) {
    const reader = new FileReader();
    reader.onload = () => { link.href = String(reader.result); link.click(); };
    reader.readAsDataURL(blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function exportEditedDeck() {
  await exportDecklistText(editorExportButton, editorToDeckText());
}

function versionsKey() {
  return activeSourceId ? `${EDITOR_VERSIONS_KEY}.${activeSourceId}` : EDITOR_VERSIONS_KEY;
}

function loadVersions() {
  try {
    return JSON.parse(localStorage.getItem(versionsKey()) || '[]');
  } catch {
    return [];
  }
}

function saveVersions(versions) {
  try {
    localStorage.setItem(versionsKey(), JSON.stringify(versions));
  } catch {
    // Quota / disabled storage: versions are best-effort.
  }
}

function saveVersion() {
  const versions = loadVersions();
  versions.unshift({
    name: document.querySelector('#deck-name').textContent || 'Untitled deck',
    savedAt: new Date().toISOString(),
    cards: cloneCards(editorCards)
  });
  if (versions.length > 20) versions.length = 20;
  saveVersions(versions);
  renderVersionsList();
  showToast('快照已保存，可从「版本」面板载回');
}

function renderVersionsList() {
  const versions = loadVersions();
  if (!versions.length) {
    editorVersionsList.innerHTML = '<p class="editor-empty">还没有快照</p>';
    return;
  }
  editorVersionsList.innerHTML = versions.map((version, index) => `
    <div class="editor-version">
      <div><strong>${escapeHTML(version.name || '未命名')}</strong><small>${new Date(version.savedAt).toLocaleString('zh-CN')} · ${(version.cards || []).reduce((sum, item) => sum + (item.quantity || 0), 0)} 张</small></div>
      <div class="editor-version-actions segmented">
        <button type="button" data-load-version="${index}">载入</button>
        <button type="button" data-delete-version="${index}">删除</button>
      </div>
    </div>`).join('');
}

function loadVersion(index) {
  const versions = loadVersions();
  const version = versions[index];
  if (!version?.cards) return;
  beginEditing(activeSourceId, version.cards);
  markDirty();
  renderDeckCards(editorCards);
  editorVersionsPanel.hidden = true;
  showToast('已载入快照，可继续微调');
}

function deleteVersion(index) {
  const versions = loadVersions();
  versions.splice(index, 1);
  saveVersions(versions);
  renderVersionsList();
}

// Wire the editor toolbar and hotkeys. Deck-list card action buttons are delegated
// through the global click listener above; add/remove/undo/redo live here.
editorAddButton.addEventListener('click', () => addCardByName(editorAddInput.value));
editorAddInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addCardByName(editorAddInput.value);
  }
});
editorUndoButton.addEventListener('click', undoEdit);
editorRedoButton.addEventListener('click', redoEdit);
editorSaveVersionButton.addEventListener('click', saveVersion);
editorExportButton.addEventListener('click', exportEditedDeck);
editorVersionsButton.addEventListener('click', () => {
  editorVersionsPanel.hidden = !editorVersionsPanel.hidden;
  renderVersionsList();
});

function renderCard(item) {
  const card = item.card || {};
  const faces = picturedFacesOf(card);
  // 图源与缩略图同口径（缩略图注释见 normalSizedImage）：推荐牌/组合件的卡位
  // 普遍 200-400px 宽，small(146px) 拉伸必糊——normal 优先，只有 small 的印张
  // 按路径段换算出 normal
  const image = proxiedImage(normalSizedImage(card.image_normal || card.image_small || faces[0]?.image_normal || faces[0]?.image_small));
  const previewImage = proxiedImage(card.image_normal || card.image_small || faces[0]?.image_normal || faces[0]?.image_small);
  const faceSwitch = faceSwitchMarkup(faces);
  const faceData = faces.length > 1 ? ` data-faces="${escapeHTML(JSON.stringify(faces))}"` : '';
  const editorControls = item.editor === false ? '' : renderEditControls(card.name || '');
  return `<div class="mtg-card"${faceData} data-preview-src="${escapeHTML(previewImage || '')}" data-preview-name="${escapeHTML(card.name || '')}" data-card-text="${escapeHTML(previewTextForCard(card))}">
    <div class="mtg-card-face" aria-describedby="card-preview">${image ? `<img loading="lazy" src="${escapeHTML(image)}" alt="${escapeHTML(card.name)}">` : '<div class="card-placeholder"></div>'}<span class="card-quantity">${item.quantity || 1}×</span><strong>${escapeHTML(card.name || 'Unknown card')}</strong></div>
    ${faceSwitch}
    ${editorControls}
  </div>`;
}

document.addEventListener('keydown', (event) => {

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    if (event.shiftKey) {
      event.preventDefault();
      redoEdit();
    } else {
      event.preventDefault();
      undoEdit();
    }
  }
});

document.addEventListener('click', (event) => {
  const subtractButton = event.target.closest('[data-card-subtract]');
  if (subtractButton) {
    const name = subtractButton.dataset.cardSubtract || '';
    const item = editorCards.find((entry) => String(entry.card?.name || '').toLowerCase() === name.toLowerCase());
    if (item?.commander) return;
    applyEdit((cards) => removeCardFromEditor(name));
    return;
  }
  const addButton = event.target.closest('[data-card-add]');
  if (addButton) {
    const name = addButton.dataset.cardAdd || '';
    if (addButton.closest('.deck-group') && isCommanderByName(name)) return;
    applyEdit((cards) => addCardToEditor(name));
    return;
  }
  const loadVersionButton = event.target.closest('[data-load-version]');
  if (loadVersionButton) {
    loadVersion(Number(loadVersionButton.dataset.loadVersion));
    return;
  }
  const deleteVersionButton = event.target.closest('[data-delete-version]');
  if (deleteVersionButton) {
    deleteVersion(Number(deleteVersionButton.dataset.deleteVersion));
    return;
  }
  const recommendAdd = event.target.closest('.recommend-add');
  if (recommendAdd) {
    const name = recommendAdd.dataset.addName || '';
    if (name) {
      applyEdit(() => addCardToEditor(name));
      recommendAdd.textContent = '已加入牌表 ✓';
      recommendAdd.classList.add('added');
      recommendAdd.disabled = true;
    }
    return;
  }
  const button = event.target.closest('.card-faces button');
  if (!button) return;
  event.preventDefault();
  // 牌表卡与组牌候选共用这套按钮：容器只要带 data-faces 就能翻面
  const cardElement = button.closest('[data-faces]');
  if (!cardElement) return;
  let faces;
  try { faces = JSON.parse(cardElement.dataset.faces || '[]'); } catch { return; }
  const face = faces[Number(button.dataset.face)];
  if (!face) return;
  const imageElement = cardElement.querySelector('img');
  // 组牌候选的卡图在宽屏下放大到画框那么大，优先换大图；其余位置沿用小图
  const faceImage = cardElement.classList.contains('builder-candidate')
    ? (face.image_normal || face.image_small || '')
    : (face.image_small || face.image_normal || '');
  imageElement?.setAttribute('src', proxiedImage(faceImage));
  imageElement?.setAttribute('alt', face.name || '');
  cardElement.dataset.previewSrc = proxiedImage(face.image_normal || face.image_small || '');
  cardElement.dataset.previewName = face.name || '';
  const titleElement = cardElement.querySelector('.mtg-card-face strong, .builder-candidate-title strong');
  if (titleElement) titleElement.textContent = face.name || '';
  const faceText = previewTextForCard({ name: face.name, mana_cost: face.mana_cost, type_line: face.type_line, oracle_text: face.oracle_text });
  cardElement.dataset.cardText = faceText;
  // 组牌候选里的「大」钮带一份自己的 cardText 副本，翻面后同步，放大层不串面
  cardElement.querySelector('[data-zoom-src]')?.setAttribute('data-card-text', faceText);
  cardElement.querySelectorAll('.card-faces button').forEach((item) => {
    const active = item === button;
    item.classList.toggle('active', active);
    item.setAttribute('aria-pressed', String(active));
  });
  // 切面重建了 cardText，之前拼进去的中文块随之丢失：清掉标记让下次悬停
  // 重新拼接（页面缓存命中，不会再发请求）
  cardElement.dataset.zhLoaded = '';
  if (activePreviewCard === cardElement) showCardPreview(cardElement);
});

const preview = document.querySelector('#card-preview');
const previewImage = document.querySelector('#card-preview-image');
const previewName = document.querySelector('#card-preview-name');
const previewOracle = document.querySelector('#card-preview-oracle');
const zoomModal = document.querySelector('#card-zoom');
const zoomImage = document.querySelector('#card-zoom-image');
const zoomName = document.querySelector('#card-zoom-name');
const zoomOracle = document.querySelector('#card-zoom-oracle');
const zoomFacesBar = document.querySelector('#card-zoom-faces');
const canHover = window.matchMedia('(hover: hover) and (pointer: fine)');
let activePreviewCard = null;
let previewImageCache = new Map(); // url -> resolved element (pre-loaded large art)
let zoomFaceList = []; // 双面卡打开放大层时的面数据（正面优先），单面卡为空
let zoomReturnFocus = null; // 关闭放大层时焦点归还给这个触发元素

// 真模态：给 #card-zoom 以外的全部顶层元素加 inert——Tab 出不去、读屏看不到
// 外面的内容；不支持 inert 的旧内核属性无效果，退化为原来的行为
function setZoomInert(active) {
  for (const child of document.body.children) {
    if (child.id === 'card-zoom' || child.tagName === 'SCRIPT') continue;
    if (active) child.setAttribute('inert', '');
    else child.removeAttribute('inert');
  }
}

// 牌表侧栏已并入文档流（宽屏右栏/窄屏整页），不再有固定预览栏：悬停统一走
// 浮动预览（#card-preview），触屏点牌名走放大层。

// 预览图两级加载：先上页面里已有的小图（已在缓存里，立刻有画面），大图加载完
// 再换。apply 只在「当前仍是这张卡」时才生效，快速扫过一排卡不会被晚到的旧图覆盖。
function loadPreviewArt(card, source, apply) {
  const cached = previewImageCache.get(source);
  if (cached) { apply(cached.src); return; }
  const small = card.querySelector('img')?.src || '';
  if (small) apply(small);
  const img = new Image();
  img.onload = () => { apply(source); previewImageCache.set(source, img); };
  img.onerror = () => previewImageCache.delete(source);
  img.src = source;
}

// Open a large card art view (mobile-friendly tap target). The trigger carries the
// large art URL in data-zoom-src; clicking the backdrop, the × or pressing Escape
// closes it. The layer is a true modal: everything else goes inert while it is open.
function openCardZoom(trigger) {
  const card = trigger.closest('[data-zoom-src], [data-preview-src]');
  if (!card) return;
  const source = card.dataset.zoomSrc || card.dataset.previewSrc;
  if (!source) return;
  // 名称与规则文本认最近的宿主：牌表行的「看大图」按钮把数据都挂在行上，
  // 中文译文只写回行——预览栏与放大层共用一份，不各存一份
  const host = card.closest('[data-card-text]') || card;
  zoomImage.src = source;
  zoomImage.alt = host.dataset.previewName || '';
  zoomName.textContent = host.dataset.previewName || '';
  const oracle = host.dataset.cardText || '';
  if (oracle) {
    zoomOracle.innerHTML = oracleHTML(oracle);
    zoomOracle.hidden = false;
  } else {
    zoomOracle.textContent = '';
    zoomOracle.hidden = true;
  }
  // 双面卡：放大层直接给正/反切换，背面不用回牌表找面数据取自触发元素
  // 所在容器（组牌候选/主将预览条目）的 data-faces；打开放大层总是先回正面
  zoomFaceList = [];
  try {
    const rawFaces = JSON.parse(card.closest('[data-faces]')?.dataset.faces || '[]');
    zoomFaceList = rawFaces.filter((face) => face.image_normal || face.image_small);
  } catch { /* 损坏的 JSON 按单面处理 */ }
  if (zoomFaceList.length > 1) {
    zoomFacesBar.innerHTML = faceSwitchButtons(zoomFaceList);
    zoomFacesBar.hidden = false;
  } else {
    zoomFaceList = [];
    zoomFacesBar.innerHTML = '';
    zoomFacesBar.hidden = true;
  }
  const zoomHint = document.querySelector('#card-zoom-hint');
  if (zoomHint) zoomHint.innerHTML = (zoomFaceList.length > 1 ? '<span class="kbd">←→</span> 切面 · ' : '') + '<span class="kbd">Esc</span> 关闭';
  zoomModal.hidden = false;
  zoomReturnFocus = trigger;
  setZoomInert(true);
  document.body.style.overflow = 'hidden';
  // 焦点进模态：落在关闭钮（Tab 被 inert 圈在层内）；关闭时归还给触发元素
  document.querySelector('#card-zoom-close')?.focus();
  // 放大层同样按需补中文：本次打开仍是英文，译文回来后写进 dataset，
  // 下次打开（或悬停）即带中文
  maybeLoadChinese(host);
}
function closeCardZoom() {
  zoomModal.hidden = true;
  zoomImage.removeAttribute('src');
  zoomOracle.textContent = '';
  zoomOracle.hidden = true;
  zoomFaceList = [];
  zoomFacesBar.innerHTML = '';
  zoomFacesBar.hidden = true;
  setZoomInert(false);
  // 牌表侧栏不再锁页面滚动，滚动锁只有模态自己的一份
  document.body.style.overflow = '';
  if (zoomReturnFocus && document.contains(zoomReturnFocus)) zoomReturnFocus.focus();
  zoomReturnFocus = null;
}
// 放大层翻面：图片/名称/异能都切到所选面（打开时默认正反面全文并列，
// 翻到某一面则聚焦该面的规则文本）
zoomFacesBar.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-face]');
  if (!button) return;
  const face = zoomFaceList[Number(button.dataset.face)];
  if (!face) return;
  zoomImage.src = proxiedImage(face.image_normal || face.image_small || '');
  zoomImage.alt = face.name || '';
  zoomName.textContent = face.name || '';
  const text = previewTextForCard({ name: face.name, mana_cost: face.mana_cost, type_line: face.type_line, oracle_text: face.oracle_text });
  if (text) {
    zoomOracle.innerHTML = oracleHTML(text);
    zoomOracle.hidden = false;
  } else {
    zoomOracle.textContent = '';
    zoomOracle.hidden = true;
  }
  zoomFacesBar.querySelectorAll('button').forEach((item) => {
    const active = item === button;
    item.classList.toggle('active', active);
    item.setAttribute('aria-pressed', String(active));
  });
});
document.addEventListener('click', (event) => {
  const zoomTrigger = event.target.closest('[data-zoom-src]');
  if (zoomTrigger) {
    event.preventDefault();
    event.stopPropagation();
    openCardZoom(zoomTrigger);
    return;
  }
  if (event.target.closest('[data-card-zoom-close]')) {
    closeCardZoom();
    return;
  }
  // 单卡权值散点只挂 data-preview-src（桌面靠 hover 浮层预览），触屏没有
  // hover 可依赖，点散点直接进放大层；桌面点散点原先无响应，行为对齐
  const impactDot = event.target.closest('.impact-dot');
  if (impactDot) {
    event.preventDefault();
    openCardZoom(impactDot);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !zoomModal.hidden) closeCardZoom();
});
// 多面卡：←→ 在放大层里循环切换正/背面（点按面切换钮的同一逻辑）
document.addEventListener('keydown', (event) => {
  if (zoomModal.hidden || !zoomFaceList.length) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const buttons = Array.from(zoomFacesBar.querySelectorAll('button[data-face]'));
  if (!buttons.length) return;
  const current = buttons.findIndex((button) => button.classList.contains('active'));
  const next = event.key === 'ArrowRight' ? (current + 1) % buttons.length : (current - 1 + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[next].click();
});

// Compose the hover preview's text block from a card's type line and rules text.
// For multi-faced cards, each face's type line and oracle are joined so a split/DFC
// card shows both halves. The front-end builds this from the payload already served
// by the API, so no extra lookup happens on hover.
// When a Chinese translation exists (chinese_type_line / chinese_oracle_text), it is
// shown below the English text so the full card list and the builder hover agree.
function previewTextFor(card) {
  const cardObj = card || {};
  const lines = [];
  const addFace = (face) => {
    const type = String(face?.type_line || '').trim();
    const oracle = String(face?.oracle_text || '').trim();
    const zhType = String(face?.chinese_type_line || '').trim();
    const zhOracle = String(face?.chinese_oracle_text || '').trim();
    if (type) lines.push(type);
    if (zhType && zhType !== type) lines.push(zhType);
    if (oracle) lines.push(oracle);
    if (zhOracle && zhOracle !== oracle) lines.push(zhOracle);
  };
  addFace(cardObj);
  for (const face of Array.isArray(cardObj.faces) ? cardObj.faces : []) {
    addFace(face);
  }
  return lines.join('\n\n');
}

// Alias kept for the decklist card renderer, which uses the longer name.
function previewTextForCard(card) {
  return previewTextFor(card);
}

// --- hover 翻译（简中按需加载） ---------------------------------------------
// API 的卡牌 payload 只在极少数情况下带中文字段；hover 预览的中文改为按需补齐：
// 首次悬停某张卡时向 /api/v1/card-zh 要一次 zhs 印刷，把译文回写进该卡 DOM 的
// dataset（同页再悬停零请求），404（无简中印刷）同样打标记不再追问；瞬时失败
// 不记缓存，下次悬停可重试页面级 Map 合并同一卡名的并发请求
const chineseCardCache = new Map();

function fetchChineseCard(name) {
  if (!chineseCardCache.has(name)) {
    const pending = fetch(`/api/v1/card-zh?name=${encodeURIComponent(name)}`)
      .then(async (response) => {
        if (response.ok) return response.json();
        if (response.status === 404) return null;
        throw new Error(`card-zh HTTP ${response.status}`);
      })
      .catch(() => {
        chineseCardCache.delete(name);
        return null;
      });
    chineseCardCache.set(name, pending);
  }
  return chineseCardCache.get(name);
}

function chineseTextBlock(card) {
  const lines = [];
  const push = (type, oracle) => {
    if (type) lines.push(type);
    if (oracle) lines.push(oracle);
  };
  push(card.chinese_type_line, card.chinese_oracle_text);
  for (const face of Array.isArray(card.faces) ? card.faces : []) {
    push(face.chinese_type_line, face.chinese_oracle_text);
  }
  return lines.join('\n\n');
}

function maybeLoadChinese(card) {
  const name = card?.dataset?.previewName;
  if (!name || card.dataset.zhLoaded === '1') return;
  fetchChineseCard(name).then((zh) => {
    card.dataset.zhLoaded = '1';
    if (!zh) return;
    const block = chineseTextBlock(zh);
    // 有中文就整段替换英文（异能本体用中文读）；没有中文的卡保持英文原文
    if (block) card.dataset.cardText = block;
    if (zh.chinese_name) card.dataset.zhName = zh.chinese_name;
    // 译文落在哪块预览上就刷新哪块：当前正跟着鼠标的浮层
    if (activePreviewCard !== card || preview.hidden) return;
    syncFloatingPreviewText(card);
  });
}

// 浮动预览层的文字块：名称（有译名就并排）+ 类型行与规则
function syncFloatingPreviewText(card) {
  previewName.textContent = card.dataset.zhName
    ? `${card.dataset.previewName || ''} · ${card.dataset.zhName}`
    : (card.dataset.previewName || '');
  // Show the oracle text (type line + rules) read from the hovered card's own
  // data, so a hover can answer "what does this card do" without a click.
  previewOracle.innerHTML = oracleHTML(card.dataset.cardText || '');
  previewOracle.hidden = !card.dataset.cardText;
}

function showCardPreview(trigger) {
  const card = trigger?.closest('[data-preview-src]');
  if (!card) return;
  if (!canHover.matches) return;
  const source = card.dataset.previewSrc;
  if (!source) return;
  activePreviewCard = card;
  previewImage.alt = card.dataset.previewName || '';
  syncFloatingPreviewText(card);
  // 先上页面里已有的小图（已在缓存里，立刻有画面），大图加载完再换，预览不会
  // 挂着一片空白；页面里没有小图的（如组牌器的已选列表）直接上大图
  loadPreviewArt(card, source, (src) => { if (activePreviewCard === card) previewImage.src = src; });
  preview.hidden = false;
  requestAnimationFrame(() => positionCardPreview(trigger));
  maybeLoadChinese(card);
}

function positionCardPreview(trigger) {
  if (preview.hidden) return;
  const gap = 12;
  const anchor = trigger.getBoundingClientRect();
  const box = preview.getBoundingClientRect();
  let left = anchor.right + gap;
  if (left + box.width > window.innerWidth - gap) left = anchor.left - box.width - gap;
  left = Math.max(gap, Math.min(left, window.innerWidth - box.width - gap));
  const top = Math.max(gap, Math.min(anchor.top, window.innerHeight - box.height - gap));
  preview.style.left = `${left}px`;
  preview.style.top = `${top}px`;
}

function hideCardPreview() {
  activePreviewCard = null;
  preview.hidden = true;
  previewImage.removeAttribute('src');
  previewOracle.textContent = '';
  previewOracle.hidden = true;
}

document.addEventListener('pointerover', (event) => {
  const trigger = event.target.closest('.mtg-card, .construction-card-item, .builder-candidate, .builder-chosen-item, .builder-commander-box-item, .builder-commander-preview img, .impact-dot, .deck-row, .deck-cover');
  if (trigger && !trigger.contains(event.relatedTarget)) showCardPreview(trigger);
});
document.addEventListener('pointerout', (event) => {
  const trigger = event.target.closest('.mtg-card, .construction-card-item, .builder-candidate, .builder-chosen-item, .builder-commander-box-item, .builder-commander-preview img, .impact-dot, .deck-row, .deck-cover');
  if (trigger && !trigger.contains(event.relatedTarget)) hideCardPreview();
});
document.addEventListener('focusin', (event) => { if (event.target.matches('.mtg-card, .builder-candidate, .builder-chosen-item, .builder-commander-box-item, .builder-commander-preview img, .deck-row-main')) showCardPreview(event.target); });
document.addEventListener('focusout', (event) => { if (event.target.matches('.mtg-card, .builder-candidate, .builder-chosen-item, .builder-commander-box-item, .builder-commander-preview img, .deck-row-main')) hideCardPreview(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hideCardPreview(); });
window.addEventListener('scroll', hideCardPreview, { passive: true });
window.addEventListener('resize', hideCardPreview);

function renderProvider(prefix, provider, secondaryMetrics, costByName) {
  const status = document.querySelector(`#${prefix}-status`);
  const content = document.querySelector(`#${prefix}-content`);
  if (!provider || provider.status !== 'success') {
    const code = provider?.error?.code || '';
    const message = provider?.error?.message || '该评分网站暂时无法返回结果';
    if (!provider || provider.status === 'unavailable') {
      // "unavailable" is a known, expected state (e.g. text input has no Moxfield
      // URL for CommanderSalt), so label it differently from a hard failure.
      status.textContent = '跳过';
      status.className = 'status muted';
      content.innerHTML = `<p class="provider-muted">${escapeHTML(message)}</p>`;
    } else {
      status.textContent = '失败';
      status.className = 'status error';
      content.innerHTML = `<p class="provider-error">${escapeHTML(message)}</p>`;
    }
    return;
  }

  status.textContent = '完成';
  status.className = 'status success';
  const metrics = provider.metrics || {};
  const power = formatNumber(metrics.power_level, 2);
  const list = secondaryMetrics
    .filter(([key]) => metrics[key] !== undefined)
    .map(([key, label, tip]) => `<div class="metric"${tip ? ` title="${escapeHTML(tip)}"` : ''}><small>${label}</small><strong>${formatMetric(key, metrics[key])}</strong></div>`)
    .join('');
  const brackets = renderBrackets(metrics);
  const suggestions = prefix === 'salt'
    ? renderSuggestions(metrics.suggestions, metrics)
    : renderEDHBracketDetails(metrics.bracket_details, costByName);
  // EDH 模型披露：单卡评分 = 牌价轴 + EDHREC 热度轴，这里报出牌价在实际评分
  // 里的占比（旧缓存载荷没有该指标时整行不渲染）——衡量的是牌组含金量，
  // 不是对局强度，让用户自己掂量信不信。超编牌组（如 Whtz 主将）另行注明
  // 评分与冲击已按 100 张等效折算，回应"为什么 130 张不是天然高分"。
  const priceShare = Number(metrics.price_weight_share);
  const deckCards = Number(metrics.deck_cards);
  const sizeNote = metrics.size_normalized && deckCards > 100
    ? `牌组共 ${deckCards} 张，评分与冲击已按 100 张等效折算`
    : '';
  const disclosureBody = [
    priceShare > 0 ? `本评分约 ${priceShare}% 的权重来自牌价，其余来自 EDHREC 热度——衡量牌组含金量，不等于对局强度` : '',
    sizeNote,
  ].filter(Boolean).join('；');
  const disclosure = prefix === 'edh' && disclosureBody
    ? `<p class="provider-disclosure">${disclosureBody}</p>`
    : '';
  // 大分数下的读数行：一句话讲这个数怎么用（口径细节仍归 disclosure，这里只给用法）
  const read = copyText(prefix === 'edh' ? 'readEdh' : 'readSalt', '');
  const readLine = read ? `<p class="provider-read">${escapeHTML(read)}</p>` : '';
  content.innerHTML = `
    <div class="hero-metric"><strong>${power}</strong><span>/ 10 Power Level</span></div>
    ${readLine}
    ${brackets}
    <div class="metric-list">${list}</div>
    ${suggestions}
    ${disclosure}`;
}

function renderEDHBracketDetails(details, costByName) {
  if (!details || typeof details !== 'object') return '';
  const reasons = Array.isArray(details.rules_bracket_reasons)
    ? details.rules_bracket_reasons.map((reason) => String(reason ?? '').trim()).filter(Boolean)
    : [];
  // 评估理由一行直陈（C3：串已在 score.go 落中文，无需再按英文句式拆行）
  const evaluatedReason = String(details.evaluated_bracket_reason ?? '').trim();
  const counters = [
    ['Game Changers', Number(details.game_changers) || 0, details.game_changer_names || []],
    ['Fast Mana Game Changers', Number(details.fast_mana_game_changers) || 0, details.fast_mana_game_changer_names || []],
    ['Early 2-Card Combos', Number(details.early_2_card_combos) || 0, details.early_2_card_combo_names || []],
    ['Extra Turns', Number(details.extra_turns) || 0, details.extra_turn_names || []],
    ['Mass Land Denial', Number(details.mass_land_denial) || 0, details.mass_land_denial_names || []]
  ];
  // 零值不铺陈（三审后 A3）：只印触发的限项；五项全零时一行说明，不再排五个「0」
  const fired = counters.filter(([, value]) => value > 0);
  const counterChips = fired.map(([label, value]) => `<span class="bracket-counter"><strong>${value}</strong><small>${escapeHTML(label)}</small></span>`).join('');
  const cleanLine = !fired.length ? '<p class="bracket-clean">五项限项计数全为零——规则 Bracket 未被限项抬升。</p>' : '';
  // 枚举卡名旁接费用符号：费用从牌表反查（costByName 由 render() 传入），
  // 查不到（双面牌异名等）回落纯卡名，不硬造
  const enumerations = fired
    .filter(([, , names]) => Array.isArray(names) && names.length)
    .map(([label, , names]) => {
      const list = names.map((name) => {
        const card = costByName && costByName.get(String(name).toLowerCase().trim());
        const cost = card ? deckRowCost(card) : '';
        return `<li>${escapeHTML(name)}${cost ? `<span class="enum-cost" aria-hidden="true">${cost}</span>` : ''}</li>`;
      }).join('');
      return `<div class="bracket-enum"><span>${escapeHTML(label)}</span><ul>${list}</ul></div>`;
    }).join('');
  if (!reasons.length && !evaluatedReason && !counterChips && !cleanLine && !enumerations) return '';
  const rows = reasons.map((reason) => {
    const [title, description] = splitEDHReason(reason);
    return `
      <article class="suggestion-item">
        <div class="suggestion-item-title"><strong>${escapeHTML(title)}</strong></div>
        ${description ? `<p>${escapeHTML(description)}</p>` : ''}
      </article>`;
  }).join('');
  return `
    <section class="suggestions edh-bracket-details">
      <div class="suggestions-title"><span>BRACKET DETAILS</span><strong>基础 Bracket 判定依据</strong></div>
      ${counterChips ? `<div class="bracket-counters">${counterChips}</div>` : cleanLine}
      ${enumerations ? `<div class="bracket-enumerations">${enumerations}</div>` : ''}
      ${rows ? `<div class="suggestion-list">${rows}</div>` : ''}
      ${evaluatedReason ? `<p class="suggestions-summary">${escapeHTML(evaluatedReason)}</p>` : ''}
    </section>`;
}

function splitEDHReason(reason) {
  const normalized = String(reason ?? '').replace(/\s+/g, ' ').trim();
  const separator = normalized.indexOf(' - ');
  if (separator < 0) return [normalized, ''];
  return [normalized.slice(0, separator), normalized.slice(separator + 3)];
}

function renderSuggestions(suggestions, metrics) {
  if (!suggestions || typeof suggestions !== 'object') return '';
  // Groups that start collapsed: their contents are long and rarely read up front.
  // The heading stays clickable to expand on demand.
  const collapseByDefault = new Set(['rationale', 'harden']);
  const groups = [
    ['rule_zero', '对局前说明', '在开始游戏前值得与牌桌沟通'],
    ['rationale', '当前档位原因', 'CommanderSalt 对当前强度判断的依据'],
    ['soften', '降低强度建议', '让牌组更适合较低强度环境'],
    ['harden', '提高强度建议', '进一步提升速度、稳定性或威胁']
  ];
  const renderedGroups = groups.map(([key, title, description]) => {
    const items = Array.isArray(suggestions[key]) ? suggestions[key] : [];
    if (!items.length) return '';
    const rows = items.map((item) => renderSuggestionItem(item, metrics)).filter(Boolean).join('');
    if (!rows) return '';
    const collapsed = collapseByDefault.has(key);
    return `
      <section class="suggestion-group suggestion-${key.replace('_', '-')}${collapsed ? ' is-collapsed' : ''}" data-suggestion-group="${key}">
        <button type="button" class="suggestion-heading" data-suggestion-toggle aria-expanded="${!collapsed}">
          <strong>${title}</strong><small>${description}</small><span class="suggestion-heading-chevron">▶</span>
        </button>
        <div class="suggestion-body${collapsed ? '' : ''}">
          <div class="suggestion-list">${rows}</div>
        </div>
      </section>`;
  }).filter(Boolean).join('');
  const summary = translateSaltSummary(String(suggestions.summary ?? '').trim());
  if (!renderedGroups && !summary) return '';
  return `
    <section class="suggestions">
      <div class="suggestions-title"><span>DECK SUGGESTIONS</span><strong>CommanderSalt 建议</strong></div>
      ${summary ? `<p class="suggestions-summary">${escapeHTML(summary)}</p>` : ''}
      ${renderedGroups}
    </section>`;
}

// —— CommanderSalt 建议中文化 ——
// 上游的 label/why 是英文，建议词表封闭（见 config copy.saltSuggestions 的盘点
// 注）。按 item.id 映射翻译；why 里内嵌的数字用正则从原句提取后填模板，
// 提取不到整条回落英文原文——宁可不翻，不硬造数字。未收录的 id 同样回落。
const SALT_WHY_PATTERNS = {
  winconDensity: { re: /(\d+)\s+distinct paths and (\d+)\s+combo wins/, keys: ['n', 'm'] },
  addGameChangers: { re: /Going from (\d+) to (\d+) or more/, keys: ['n', 'm'] }
};

function saltSuggestionCopy(item, metrics) {
  const copy = (window.PL_CONFIG && window.PL_CONFIG.copy) || {};
  const table = copy.saltSuggestions || {};
  const entry = table[item.id];
  if (!entry || typeof entry !== 'object') return null;
  const params = {};
  const pattern = SALT_WHY_PATTERNS[item.id];
  if (pattern) {
    const match = String(item.why ?? '').match(pattern.re);
    if (!match) return null;
    pattern.keys.forEach((key, i) => { params[key] = formatNumber(Number(match[i + 1]), 0); });
  }
  if (item.id === 'powerLevelExceedsWotcBracket') {
    // 优先用自家 metrics 的评估档位；旧载荷缺了再从原句抓
    const bracket = Number(metrics && metrics.evaluated_bracket);
    const fallback = String(item.why ?? '').match(/plays like bracket (\d+)/);
    if (!bracket && !fallback) return null;
    params.n = formatNumber(bracket || Number(fallback[1]), 0);
  }
  const bracketMatch = String(item.why ?? '').match(/bracket (\d+)/);
  if (bracketMatch) params.b = bracketMatch[1];
  const why = fillTemplate(String(entry.why || ''), params);
  if (/\{\w+\}/.test(why)) return null; // 模板缺参：不翻，回落原文
  const label = String(entry.label || '').trim();
  if (!label && !why) return null;
  return { label, why };
}

// CommanderSalt 的 summary 是自由英文句：认识这个句式就翻（模板与原因短语
// 字典在 copy 段），原因短语不认识就整句保留原文。
function translateSaltSummary(raw) {
  if (!raw) return raw;
  const match = raw.match(/^This deck lands at bracket (\d+), driven mainly by (.+?)\.?$/);
  if (!match) return raw;
  const copy = (window.PL_CONFIG && window.PL_CONFIG.copy) || {};
  const cause = ((copy.saltSummaryCauses || {})[match[2].trim().toLowerCase()]) || '';
  if (!cause) return raw;
  return fillTemplate(copyText('saltSummary', 'CommanderSalt 判这套牌落在 {n} 档，主要因为{cause}。'), { n: formatNumber(Number(match[1]), 0), cause });
}

function renderSuggestionItem(item, metrics) {
  if (!item || typeof item !== 'object') return '';
  const translated = saltSuggestionCopy(item, metrics);
  const title = translated ? translated.label : String(item.label || humanizeID(item.id) || '').trim();
  const why = translated ? translated.why : String(item.why ?? '').trim();
  if (!title && !why) return '';
  const sentiment = ['caution', 'warning'].includes(String(item.sentiment).toLowerCase()) ? ' caution' : '';
  const direction = item.direction === 'up' ? '↑' : item.direction === 'down' ? '↓' : '';
  return `
    <article class="suggestion-item${sentiment}">
      <div class="suggestion-item-title"><strong>${escapeHTML(title || '建议')}</strong>${direction ? `<span>${direction}</span>` : ''}</div>
      ${why ? `<p>${escapeHTML(why)}</p>` : ''}
    </article>`;
}

function humanizeID(value) {
  return String(value ?? '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (char) => char.toUpperCase());
}

function renderBrackets(metrics) {
  const rules = metrics.rules_bracket;
  const evaluated = metrics.evaluated_bracket;
  if (rules === undefined && evaluated === undefined) return '';
  // 口径说明退到悬停提示：印刷赛果表里同一行不重复印两遍解释
  return `
    <div class="bracket-pair">
      <div class="bracket-value">
        <span class="bracket-number" title="按官方卡牌限制得到的最低档位">${formatNumber(rules, 0)}</span>
        <div><strong title="按官方卡牌限制得到的最低档位">规则 Bracket</strong></div>
      </div>
      <div class="bracket-value evaluated">
        <span class="bracket-number" title="结合整副牌强度后的建议档位">${formatNumber(evaluated, 0)}</span>
        <div><strong title="结合整副牌强度后的建议档位">评估 Bracket</strong></div>
      </div>
    </div>`;
}

function formatMetric(key, value) {
  if (key === 'average_playability') return `${formatNumber(value, 1)}%`;
  return formatNumber(value, key === 'salt' || key === 'impact' ? 1 : 2);
}

function formatNumber(value, digits) {
  const number = Number(value);
  if (!Number.isFinite(number)) return escapeHTML(String(value ?? '—'));
  return number.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[char]);
}

// 接口给的外链只允许 https：转义防的是注入，防不了 javascript: 协议——
// 上游被篡改时宁可让链接指向兜底站点，也不给脚本执行机会
function safeExternalHref(url, fallback) {
  return /^https:\/\//i.test(String(url || '')) ? escapeHTML(url) : fallback;
}

function handleRecommendationToggle(e) {
  const toggle = e.currentTarget;
  const index = toggle.getAttribute('data-recommendation-toggle');
  const group = document.querySelector(`.recommendation-group[data-group-index="${index}"]`);
  const button = toggle.querySelector('.section-heading-toggle');
  
  if (!group) return;
  
  const isCollapsed = group.classList.contains('is-collapsed');
  
  if (isCollapsed) {
    // Expand and scroll into view with focus
    group.classList.remove('is-collapsed');
    button.textContent = '收起';
    button.setAttribute('aria-label', '收起');
    
    // Scroll the group into center of viewport
    setTimeout(() => {
      const rect = group.getBoundingClientRect();
      const scrollTarget = window.scrollY + rect.top - (window.innerHeight / 2) + (rect.height / 2);
      window.scrollTo({ top: scrollTarget, behavior: 'smooth' });
    }, 100);
  } else {
    // Collapse
    group.classList.add('is-collapsed');
    button.textContent = '展开';
    button.setAttribute('aria-label', '展开');
  }
}

function showStickyNav() {
  const links = document.querySelector('#sticky-nav-links');
  if (links) links.hidden = false;
  document.body.classList.add('has-sticky-nav');
  
  const nav = document.querySelector('#sticky-nav');
  const sections = document.querySelectorAll('#results, #manabase-section, #construction-section, #impact-section, #combo-section, #recommendation-section');
  const navLinks = document.querySelectorAll('.sticky-nav-link');

  // Scroll-spy by section position: the active link is the last section whose
  // top crossed the focus line (a bit under the sticky nav). The previous
  // IntersectionObserver only reacted to sections ENTERING its narrowed root
  // band and required a 0.3 visibility ratio that tall sections (推荐/Combo)
  // could never reach inside it — so scrolling back up left the green
  // underline stranded on the last section that had fired.
  function updateActiveNavLink() {
    const focusLine = window.scrollY + (nav ? nav.offsetHeight : 0) + Math.round(window.innerHeight * 0.2);
    let currentHref = '';
    sections.forEach((section) => {
      // display:none 的区块 rect.top 恒为 0，会假性“越过焦点线”，跳过
      if (section.hidden) return;
      if (section.getBoundingClientRect().top + window.scrollY <= focusLine) currentHref = `#${section.id}`;
    });
    navLinks.forEach((link) => link.classList.toggle('active', link.getAttribute('href') === currentHref));
    // 同一次滚动里顺手判断常驻汇总条该不该出现
    syncDeckSummary();
  }

  // showStickyNav runs again after every analysis; wire the listeners once.
  if (!document.body.dataset.navSpyReady) {
    document.body.dataset.navSpyReady = '1';
    window.addEventListener('scroll', updateActiveNavLink, { passive: true });
    window.addEventListener('resize', updateActiveNavLink, { passive: true });

    // Smooth scroll on nav click
    navLinks.forEach((link) => {
      // 牌表编辑是按钮（无 href），不做平滑滚动，交给 data-deck-pane-open 的委托处理器
      if (link.tagName !== 'A' || !link.getAttribute('href')) return;
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const targetId = link.getAttribute('href').substring(1);
        const target = document.getElementById(targetId);
        if (target) {
          const navHeight = nav ? nav.offsetHeight : 0;
          const targetPosition = target.getBoundingClientRect().top + window.scrollY - navHeight - 20;
          window.scrollTo({ top: targetPosition, behavior: 'smooth' });
        }
      });
    });
  }
  updateActiveNavLink();
}

// ---------------------------------------------------------------------------
// Version footer + update chip (in the sticky nav)
//
// GET /api/v1/version answers with the running build tag and, best-effort, the
// newest GitHub release. Release tags are commit timestamps ("v20260922-1030")
// so a plain string compare decides "newer". Everything is silent on failure:
// an old server without the endpoint, a dead network, or a "dev" build simply
// shows no chip at all.
// ---------------------------------------------------------------------------

const UPDATE_DISMISS_KEY = 'update-dismissed-version';

function looksLikeReleaseTag(value) {
  return typeof value === 'string' && /^v\d{8}-\d{4}$/.test(value);
}

// 发布说明摘要：取第一条有效行，去 markdown 加粗/列表符，超长截断
// "Full Changelog" 对比链接是 generate_release_notes 的噪音，跳过
function summarizeReleaseNotes(notes) {
  if (!notes) return '';
  for (const rawLine of String(notes).split('\n')) {
    const line = rawLine.replace(/\*\*/g, '').replace(/^\s*[-*]\s*/, '').trim();
    if (!line || /^full changelog/i.test(line)) continue;
    return line.length > 140 ? `${line.slice(0, 137)}...` : line;
  }
  return '';
}

function showUpdateBanner(latest, current) {
  // 新版本提示是导航里的一枚小签：点击去发布页，× 忽略并记忆。此前是底部
  // 横幅——又一层「浮着的框」，还和常驻汇总条挤在一起。
  if (document.querySelector('#update-chip')) return;
  const navInner = document.querySelector('.sticky-nav-inner');
  if (!navInner) return;
  const chip = document.createElement('div');
  chip.id = 'update-chip';
  chip.className = 'update-chip';
  chip.setAttribute('role', 'status');
  const link = document.createElement('a');
  link.className = 'update-chip-link';
  link.href = latest.release_url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = `新版本 ${latest.version}`;
  // 发布说明摘要进 title（悬停可读）：让用户知道"这次更新改了什么"——评分
  // 算法类调整直接关系到用户分数为何变化（churn 治理，学 CommanderSalt）
  if (latest.notes) link.title = `${latest.notes}（当前 ${current}）`;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'update-chip-dismiss';
  dismiss.setAttribute('aria-label', '忽略此版本更新');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => {
    try { localStorage.setItem(UPDATE_DISMISS_KEY, latest.version); } catch { /* 私隐模式等场景下不可用，忽略 */ }
    chip.remove();
  });
  chip.append(link, dismiss);
  navInner.insertBefore(chip, document.querySelector('#theme-toggle'));
}

async function initVersionInfo() {
  const el = document.querySelector('#app-version');
  let payload;
  try {
    const resp = await fetch('/api/v1/version');
    if (!resp.ok) return;
    payload = await resp.json();
  } catch {
    return; // 离线或旧版服务端：安静退出
  }
  const current = String(payload.current || '');
  if (el && current && current !== 'dev') {
    el.textContent = `版本 ${current}`;
    el.hidden = false;
  }
  const latest = payload.latest;
  if (!latest || !looksLikeReleaseTag(latest.version) || !looksLikeReleaseTag(current)) return;
  if (latest.version <= current) return;
  try {
    if (localStorage.getItem(UPDATE_DISMISS_KEY) === latest.version) return;
  } catch { /* localStorage 不可用就不做记忆 */ }
  showUpdateBanner(latest, current);
}

initVersionInfo();
