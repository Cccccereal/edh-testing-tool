package edhpowerlevel

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"powerlevel/internal/deck"
	"powerlevel/internal/providers/spellbook"
)

// This file reimplements EDH Power Level's scoring without a headless browser.
// The site computes its score entirely client-side: it fetches per-card data from
// a Cloud Function (getcards) and runs a pure-JS formula. We replicate that formula
// here so the aggregator no longer depends on Chrome/Chromium.

const getcardsURL = "https://getcards-4zjvieuafa-uc.a.run.app"

// --- scoring factors (mirror of the site's `factors` object) ---
var (
	powerCurve = []float64{0, 250, 320, 350, 380, 420, 470, 560, 760, 890, 1000}
	priceCurve = []float64{0, 0.5, 1.5, 3.5, 6, 10, 15, 25, 40, 65, 100}
	popCurve   = []float64{0, 8500, 13600, 17100, 19800, 21900, 23700, 25300, 26200, 26700, 27000}

	bracketCurve = []float64{0, 4.7, 6.7, 7.7, 9.25, 10}

	// earlyComboManaThreshold：两张组合牌的总法术力（所需法术力 + 战场牌 CMC）
	// 不超过该值即视为"早二卡组合"（bracket 4 规则的触发条件）。
	earlyComboManaThreshold = 7

	// gameEndingFeatureKeywords：判定一条组合线是否带"终结向量"的关键词表
	//（对 live Spellbook 的 feature 名称校准）。命中任一才允许进入早/晚二卡
	// 组合统计；纯价值引擎（如 Redcap+Mimic 的 ETB/LTB/死亡触发）会被跳过。
	gameEndingFeatureKeywords = []string{
		"win the game", "loses the game", "lose the game", "lifeloss", "damage", "mana", "treasure",
		"turns", "extra turn", "combat", "haste", "mill", "poison",
	}

	landFactor     = 0.6
	reservedFactor = 0.2
	favorPrice     = 0.25
	cmcFloor       = 1.75
	cmcCeiling     = 6.0
	efficiencyLo   = 0.65
	efficiencyHi   = 1.10
)

// Ba — the per-card adjustment table the site hard-codes. It can override price
// (a multiplier), cmc (an absolute value), impact (a multiplier), commanderImpact
// (a multiplier applied only when the card is a commander), or producer (the set of
// mana colors a card can produce).
var adjustTable = []adjust{
	{name: "Cataclysm", impact: fp(1.7)},
	{name: "Jokulhaups", impact: fp(1.7)},
	{name: "Boom // Bust", impact: fp(1.7)},
	{name: "Armageddon", impact: fp(1.4)},
	{name: "Mystic Remora", price: fp(2)},
	{name: "Rest in Peace", price: fp(2.5)},
	{name: "The One Ring", price: fp(0.8)},
	{name: "Sylvan Library", price: fp(0.6)},
	{name: "Ragavan, Nimble Pilferer", price: fp(0.4)},
	{name: "Sol Ring", price: fp(8)},
	{name: "Fierce Guardianship", cmc: ip(0)},
	{name: "Deflecting Swat", cmc: ip(0)},
	{name: "Deadly Rollick", cmc: ip(0)},
	{name: "Flawless Maneuver", cmc: ip(0)},
	{name: "Obscuring Haze", cmc: ip(0)},
	{name: "Flare of Denial", cmc: ip(0)},
	{name: "Flare of Fortitude", cmc: ip(0)},
	{name: "Flare of Duplication", cmc: ip(0)},
	{name: "Flare of Malice", cmc: ip(0)},
	{name: "Flare of Cultivation", cmc: ip(0)},
	{name: "Endurance", cmc: ip(0)},
	{name: "Solitude", cmc: ip(0)},
	{name: "Grief", cmc: ip(0)},
	{name: "Subtlety", cmc: ip(0)},
	{name: "Fury", cmc: ip(0)},
	{name: "Force of Vigor", cmc: ip(0)},
	{name: "Force of Negation", cmc: ip(0)},
	{name: "Force of Despair", cmc: ip(0)},
	{name: "Force of Virtue", cmc: ip(0)},
	{name: "Force of Rage", cmc: ip(0)},
	{name: "Force of Will", cmc: ip(0)},
	{name: "Misdirection", cmc: ip(0)},
	{name: "Submerge", cmc: ip(0)},
	{name: "Snuff Out", cmc: ip(0)},
	{name: "Daze", cmc: ip(0)},
	{name: "Foil", cmc: ip(0)},
	{name: "Gush", cmc: ip(0)},
	{name: "Shriekmaw", cmc: ip(2)},
	{name: "Blasphemous Act", cmc: ip(3)},
	{name: "The Great Henge", cmc: ip(5)},
	{name: "Vandalblast", cmc: ip(3)},
	{name: "Cyclonic Rift", cmc: ip(5)},
	{name: "Everflowing Chalice", cmc: ip(2)},
	{name: "Dig Through Time", cmc: ip(4)},
	{name: "Temporal Trespass", cmc: ip(7)},
	{name: "Treasure Cruise", cmc: ip(3)},
	{name: "Emrakul, the Promised End", cmc: ip(7)},
	{name: "Vivi Ornitier", commanderImpact: fp(3)},
	{name: "Korvold, Fae-Cursed King", commanderImpact: fp(3)},
	{name: "Chulane, Teller of Tales", commanderImpact: fp(3)},
	{name: "Yuriko, the Tiger's Shadow", commanderImpact: fp(3)},
	{name: "Shirei, Shizo's Caretaker", commanderImpact: fp(2.5)},
	{name: "Orvar, the All-Form", commanderImpact: fp(3)},
	{name: "Magda, Brazen Outlaw", commanderImpact: fp(3.5)},
	{name: "Tergrid, God of Fright // Tergrid's Lantern", commanderImpact: fp(2.5)},
	{name: "Winota, Joiner of Forces", commanderImpact: fp(3)},
	{name: "Sisay, Weatherlight Captain", commanderImpact: fp(4)},
	{name: "Urza, Lord High Artificer", commanderImpact: fp(3)},
	{name: "Kinnan, Bonder Prodigy", commanderImpact: fp(4)},
	{name: "Yedora, Grave Gardener", commanderImpact: fp(2)},
	{name: "Kraum, Ludevic's Opus", commanderImpact: fp(2)},
	{name: "Thrasios, Triton Hero", commanderImpact: fp(3.5)},
	{name: "Tymna the Weaver", commanderImpact: fp(2)},
	{name: "Vial Smasher the Fierce", commanderImpact: fp(2)},
}

func fp(v float64) *float64 { return &v }
func ip(v int) *int         { return &v }

// fetch-land producers the site hard-codes for common fetch/filter lands so that a
// land contributing colors is accounted for even when its identity is colorless.
var producerOverrides = map[string][]string{
	"Terramorphic Expanse": {"W", "R", "G", "U", "B"},
	"Evolving Wilds":       {"W", "R", "G", "U", "B"},
	"Ash Barrens":          {"W", "R", "G", "U", "B", "C"},
	"Prismatic Vista":      {"W", "R", "G", "U", "B"},
	"Fabled Passage":       {"W", "R", "G", "U", "B"},
	"Krosan Verge":         {"W", "R", "G", "U", "B", "C"},
	"Myriad Landscape":     {"W", "R", "G", "U", "B", "C"},
}

var basicLands = map[string]bool{
	"Mountain": true, "Forest": true, "Island": true, "Swamp": true, "Plains": true, "Wastes": true,
	"Snow-Covered Mountain": true, "Snow-Covered Forest": true, "Snow-Covered Island": true,
	"Snow-Covered Swamp": true, "Snow-Covered Plains": true, "Snow-Covered Wastes": true,
}

// static rule lists for the Bracket rules computation (mirrors `cardLists`).
var (
	massLandDenialCards = []string{
		"Vorinclex, Voice of Hunger", "Hall of Gemstone", "Contamination", "Cataclysm",
		"Dimensional Breach", "Epicenter", "Global Ruin", "Hokori, Dust Drinker",
		"Razia's Purification", "Rising Waters", "Soulscour", "Sunder", "Apocalypse",
		"Bearer of the Heavens", "Conversion", "Glaciers", "Pox", "Death Cloud",
		"Tangle Wire", "Restore Balance", "Realm Razer", "Spreading Algae",
		"Numot, the Devastator", "Kudzu", "Demonic Hordes", "Urza's Sylex",
		"Infernal Darkness", "Trinisphere", "Worldfire", "Worldslayer",
		"Gilt-Leaf Archdruid", "Worldpurge", "Stasis",
	}
	mldWhitelist = []string{"Charitable Levy"}
	extraTurns   = []string{
		"Time Warp", "Temporal Manipulation", "Walk the Aeons", "Capture of Jingzhou",
		"Expropriate", "Time Stretch", "Nexus of Fate", "Timestream Navigator",
		"Sage of Hours", "Lighthouse Chronologist", "Time Sieve", "Magosi, the Waterveil",
	}
)

// fastManaGameChangers is the official Game Changers category "fast mana
// permanents" from the 2026-12-14 Brackets Beta update. Scryfall carries the
// `game_changer` flag but not the category, so the twelve names are snapshotted
// here; keys are lowercased front faces, matching gameChangerSetHas.
var fastManaGameChangers = func() map[string]struct{} {
	names := []string{
		"Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns",
		"Grim Monolith", "Lion's Eye Diamond", "Mana Vault", "Mishra's Workshop",
		"Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum",
	}
	set := make(map[string]struct{}, len(names))
	for _, name := range names {
		set[strings.ToLower(name)] = struct{}{}
	}
	return set
}()

type adjust struct {
	name            string
	price           *float64
	cmc             *int
	impact          *float64
	commanderImpact *float64
	producer        []string
}

func adjustByName(name string) *adjust {
	for i := range adjustTable {
		if adjustTable[i].name == name {
			return &adjustTable[i]
		}
	}
	return nil
}

// --- getcards wire types ---

type getcardsResponse struct {
	Data    []rawCard `json:"data"`
	Details struct {
		Found     int `json:"found"`
		Requested int `json:"requested"`
	} `json:"details"`
}

type rawCard struct {
	Name         string          `json:"name"`
	FlavorName   json.RawMessage `json:"flavor_name"`
	Price        json.RawMessage `json:"price"`
	CMC          json.Number     `json:"cmc"`
	EDHRecRank   json.RawMessage `json:"edhrec_rank"`
	Colors       []string        `json:"colors"`
	ProducedMana []string        `json:"produced_mana"`
	ManaCost     string          `json:"mana_cost"`
	TypeLine     string          `json:"type_line"`
	Layout       string          `json:"layout"`
	Reserved     bool            `json:"reserved"`
	Legal        string          `json:"legal"`
	GameChanger  bool            `json:"gamechanger"`
	OracleText   []string        `json:"oracle_text"`
}

type card struct {
	name        string
	flavorNames []string
	price       float64
	cmc         int
	rank        float64
	colors      []string
	producer    []string
	manaCost    string
	typeLine    string
	layout      string
	reserved    bool
	gameChanger bool
	oracleText  []string
}

// getcardsClient fetches card data from EDH Power Level's Cloud Function. It is a
// plain HTTP client — no browser involved. A disk cache (keyed per card name)
// means only genuinely new cards hit the upstream, and an upstream outage
// (the function has 500'd for whole evenings before) degrades to slightly-old
// data instead of a failed score.
type getcardsClient struct {
	httpClient *http.Client
	baseURL    string
	disk       *getcardsDiskCache
	mu         sync.Mutex
}

func newGetcardsClient(httpClient *http.Client, baseURL string, diskDir string) *getcardsClient {
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	if baseURL == "" {
		baseURL = getcardsURL
	}
	return &getcardsClient{httpClient: httpClient, baseURL: baseURL, disk: newGetcardsDiskCache(diskDir)}
}

// getcardsTTL is how long a disk-cached card row is trusted without refresh.
// Prices and EDHREC ranks drift slowly; a week keeps scores fresh enough while
// making repeat analyses of the same/overlapping decks fully offline.
const getcardsTTL = 7 * 24 * time.Hour

// fetch returns card data keyed by (lowercased) front-face name. Fresh disk
// rows serve directly; stale and unknown names are re-requested in one batch.
// When the upstream fails, stale rows are served instead and the error only
// surfaces when at least one card has no fallback at all.
func (c *getcardsClient) fetch(ctx context.Context, cards []deck.Card) (map[string]*card, error) {
	if len(cards) == 0 {
		return map[string]*card{}, nil
	}

	// Unique front-face names: card rows do not change with copies, so both the
	// cache lookups and the upstream request deduplicate them.
	unique := make([]string, 0, len(cards))
	seen := make(map[string]struct{}, len(cards))
	for _, deckCard := range cards {
		key := strings.ToLower(frontFace(deckCard.Name))
		if key == "" {
			continue
		}
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		unique = append(unique, key)
	}

	result := make(map[string]*card, len(unique))
	stale := make(map[string]*card)
	request := make([]string, 0, len(unique))
	for _, name := range unique {
		raw, fetchedAt, found := c.disk.get(name)
		if !found {
			request = append(request, name)
			continue
		}
		if time.Since(fetchedAt) < getcardsTTL {
			indexCard(result, raw)
		} else {
			indexCard(stale, raw)
			request = append(request, name)
		}
	}

	if len(request) > 0 {
		fresh, err := c.fetchBatch(ctx, cards, request)
		if err != nil {
			for key, value := range stale {
				result[key] = value
			}
			for _, name := range unique {
				if lookupCard(result, name) == nil {
					return nil, err
				}
			}
			return result, nil
		}
		for name, raw := range fresh {
			indexCard(result, raw)
			c.disk.put(name, raw, time.Now())
		}
	}
	return result, nil
}

// fetchBatch performs one GET against the Cloud Function for the given card
// names and returns the raw rows keyed by their canonical (lowercased) name.
func (c *getcardsClient) fetchBatch(ctx context.Context, cards []deck.Card, names []string) (map[string]rawCard, error) {
	encoded := make([]string, 0, len(names))
	for _, name := range names {
		encoded = append(encoded, encodeCardName(name))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("card-list", strings.Join(encoded, "~"))
	req.Header.Set("combo-list", buildCombo(cards))
	req.Header.Set("User-Agent", "PowerLevelAggregator/0.5")

	c.mu.Lock()
	resp, err := c.httpClient.Do(req)
	c.mu.Unlock()
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("getcards returned HTTP %d", resp.StatusCode)
	}
	var payload getcardsResponse
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, fmt.Errorf("decode getcards: %w", err)
	}
	out := make(map[string]rawCard, len(payload.Data))
	for i := range payload.Data {
		raw := payload.Data[i]
		out[strings.ToLower(strings.TrimSpace(raw.Name))] = raw
	}
	return out, nil
}

// indexCard converts a raw wire row into the scoring shape and keys it by its
// canonical name plus every flavor (alternate-printing) name.
func indexCard(dst map[string]*card, raw rawCard) {
	c := &card{
		name:        raw.Name,
		flavorNames: flavorNames(raw.FlavorName),
		price:       numberOrRaw(raw.Price),
		cmc:         int(numberOrZero(raw.CMC)),
		rank:        numberOrRaw(raw.EDHRecRank),
		colors:      raw.Colors,
		producer:    raw.ProducedMana,
		manaCost:    raw.ManaCost,
		typeLine:    raw.TypeLine,
		layout:      raw.Layout,
		reserved:    raw.Reserved,
		gameChanger: raw.GameChanger,
		oracleText:  raw.OracleText,
	}
	dst[strings.ToLower(strings.TrimSpace(raw.Name))] = c
	for _, flavor := range c.flavorNames {
		dst[strings.ToLower(strings.TrimSpace(flavor))] = c
	}
}

// --- per-card disk cache (same pattern as cardcatalog's) ----------------------
//
// One JSON file per canonical card name under <cacheDir>/getcards/. File names
// are the SHA-256 of the key so unicode, "Fire // Ice" slashes and path limits
// never reach the filesystem. All operations are best-effort: a broken or
// missing cache must never fail a request the network could still serve.

type getcardsDiskEntry struct {
	FetchedAt time.Time `json:"fetched_at"`
	Raw       rawCard   `json:"raw"`
}

type getcardsDiskCache struct {
	dir string
}

func newGetcardsDiskCache(dir string) *getcardsDiskCache {
	if dir == "" {
		return nil
	}
	full := filepath.Join(dir, "getcards")
	if err := os.MkdirAll(full, 0o755); err != nil {
		return nil
	}
	return &getcardsDiskCache{dir: full}
}

func (d *getcardsDiskCache) path(key string) string {
	sum := sha256.Sum256([]byte(key))
	return filepath.Join(d.dir, hex.EncodeToString(sum[:])+".json")
}

// get returns the cached row for key, its fetch time, and whether it was found.
func (d *getcardsDiskCache) get(key string) (rawCard, time.Time, bool) {
	if d == nil {
		return rawCard{}, time.Time{}, false
	}
	data, err := os.ReadFile(d.path(key))
	if err != nil {
		return rawCard{}, time.Time{}, false
	}
	var entry getcardsDiskEntry
	if err := json.Unmarshal(data, &entry); err != nil {
		// Corrupt entry (partial write, format change): drop it so the next
		// successful fetch can rewrite the slot.
		_ = os.Remove(d.path(key))
		return rawCard{}, time.Time{}, false
	}
	if entry.Raw.Name == "" {
		return rawCard{}, time.Time{}, false
	}
	return entry.Raw, entry.FetchedAt, true
}

// put writes the row atomically (temp file + rename) so a crash never leaves a
// half-written entry behind.
func (d *getcardsDiskCache) put(key string, raw rawCard, fetchedAt time.Time) {
	if d == nil {
		return
	}
	data, err := json.Marshal(getcardsDiskEntry{FetchedAt: fetchedAt, Raw: raw})
	if err != nil {
		return
	}
	temp, err := os.CreateTemp(d.dir, "*.tmp")
	if err != nil {
		return
	}
	name := temp.Name()
	if _, err := temp.Write(data); err != nil {
		_ = temp.Close()
		_ = os.Remove(name)
		return
	}
	if err := temp.Close(); err != nil {
		_ = os.Remove(name)
		return
	}
	_ = os.Rename(name, d.path(key))
}

// flavorNames decodes getcards' `flavor_name` field, which is an array of alternate
// (special-printing) names. Some exports — e.g. "Cyclonic Rift" printed as
// "Hope's Aero Magic" — only carry the flavor name, so we index the card by each so a
// flavor-named deck entry still resolves.
func flavorNames(raw json.RawMessage) []string {
	if len(raw) == 0 {
		return nil
	}
	var names []string
	if err := json.Unmarshal(raw, &names); err == nil {
		return names
	}
	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		return []string{single}
	}
	return nil
}

func buildCombo(cards []deck.Card) string {
	main := make([]map[string]any, 0)
	commanders := make([]map[string]any, 0)
	for _, c := range cards {
		entry := map[string]any{"card": url.QueryEscape(frontFace(c.Name)), "quantity": c.Quantity}
		if c.Commander {
			commanders = append(commanders, entry)
		} else {
			main = append(main, entry)
		}
	}
	payload := map[string]any{"main": main, "commanders": commanders}
	out, _ := json.Marshal(payload)
	return string(out)
}

func numberOrZero(n json.Number) float64 {
	f, err := n.Float64()
	if err != nil {
		return 0
	}
	return f
}

// numberOrRaw parses an edhrec_rank that can be a number, "false", "null", or a
// JSON string. A missing/false rank (common for unranked cards) is treated as 0,
// which the site maps to maximum popularity via popCurve[len-1]-0.
func numberOrRaw(raw json.RawMessage) float64 {
	if len(raw) == 0 {
		return 0
	}
	if f, err := strconv.ParseFloat(string(raw), 64); err == nil {
		return f
	}
	// "false", "null", or a quoted number string.
	var s string
	if json.Unmarshal(raw, &s) == nil {
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			return f
		}
	}
	return 0
}

func frontFace(name string) string {
	if idx := strings.Index(name, " // "); idx >= 0 {
		return name[:idx]
	}
	return name
}

// lookupCard resolves a deck card name against the getcards map, matching by exact
// name, front-face (for split cards), or a flavor/alternate-printing name so that
// exports using e.g. "Hope's Aero Magic" resolve to "Cyclonic Rift".
// comboHasGameEndingFeature reports whether a combo's produced feature names
// read as a vector that can actually end the game on an early turn: damage,
// mana (any outlet wins), extra turns/combat, haste tokens, mill, poison, or a
// hard win/loss line. Keyword list is calibrated against live Spellbook feature
// names (see the probes in the 2026-09 changelog work): value engines like
// "Infinite creature ETB/LTB + death triggers" carry none of these.
func comboHasGameEndingFeature(combo spellbook.Combo) bool {
	result := strings.ToLower(combo.Result)
	for _, keyword := range gameEndingFeatureKeywords {
		if strings.Contains(result, keyword) {
			return true
		}
	}
	return false
}

func lookupCard(cards map[string]*card, name string) *card {
	if c := cards[strings.ToLower(strings.TrimSpace(name))]; c != nil {
		return c
	}
	if c := cards[strings.ToLower(strings.TrimSpace(frontFace(name)))]; c != nil {
		return c
	}
	return nil
}

// encodeCardName percent-encodes a card name the way the site's frontend does before
// sending the `card-list` header. QueryEscape would turn spaces into "+"; the site
// uses %20 (RFC 3986 path encoding), so a card like "Yuna, Grand Summoner" must
// become "Yuna%2C%20Grand%20Summoner".
func encodeCardName(name string) string {
	escaped := url.QueryEscape(name)
	return strings.ReplaceAll(escaped, "+", "%20")
}

// --- the curve function (the site's `de`) ---

func curve(value float64, stops []float64, offset float64) float64 {
	if value <= stops[0] {
		return 0
	}
	if value > stops[len(stops)-1] {
		return float64(len(stops)-1) * offset
	}
	for i := 0; i < len(stops)-1; i++ {
		if value < stops[i+1] && value >= stops[i] {
			return float64(i)*offset + (value-stops[i])/(stops[i+1]-stops[i])
		}
	}
	return float64(len(stops)-1) * offset
}

// --- scoring ---

type scoredCard struct {
	card     *card
	quantity int
	isLand   bool
	impact   float64
	cmc      int
	// pips counts, per color, of the mana symbols in this card's mana cost (×quantity).
	pips map[string]int
	// pricePart/popPart mirror impact's computation for the price and popularity
	// axes separately, so the caller can disclose how much of a deck's score is
	// market value versus EDHREC demand. Basic lands (fixed impact 2) count
	// toward neither.
	pricePart float64
	popPart   float64
}

type scoreResult struct {
	powerLevel float64
	metrics    map[string]any
}

// cardImpactPoint 是一张牌在 "Impact and CMC by Card" 散点图上的坐标：
// 法术力值（X 轴）与含份数的总冲击（Y 轴），牌类供前端着色。
type cardImpactPoint struct {
	Name     string  `json:"name"`
	CMC      int     `json:"cmc"`
	Impact   float64 `json:"impact"`
	Quantity int     `json:"quantity"`
	IsLand   bool    `json:"is_land"`
	TypeLine string  `json:"type_line"`
}

// Score runs the full EDH Power Level formula against a deck and returns the metrics
// in the same shape the chromedp pipeline produced, so the rest of the app is unchanged.
// comboCategories, when non-nil, feeds the 2-card-combo bracket rule (early vs late).
func Score(ctx context.Context, target deck.Deck, httpClient *http.Client, diskDir string) (map[string]any, error) {
	return ScoreWithCombos(ctx, target, httpClient, nil, nil, nil, diskDir, "")
}

// ScoreWithCombos is Score plus Commander Spellbook combo results, which the site's
// bracket rules use to detect early 2-card combos (combined mana cost ≤ 7).
// cardCMCByName (catalog CMCs, keyed by lowercased front face) sharpens the
// battlefield-cost sum; getcards CMCs fill any gaps. extraGameChangers carries
// Game Changer names from the app's own sources (Scryfall flag + snapshot) so the
// bracket counter does not depend on getcards' copy of the list alone.
// getcardsEndpoint overrides the Cloud Function base URL (empty keeps the
// production endpoint), which lets test rigs point scoring at a local stub.
func ScoreWithCombos(ctx context.Context, target deck.Deck, httpClient *http.Client, combos []spellbook.Combo, cardCMCByName map[string]int, extraGameChangers map[string]struct{}, diskDir, getcardsEndpoint string) (map[string]any, error) {
	if getcardsEndpoint == "" {
		getcardsEndpoint = getcardsURL
	}
	all := append(append([]deck.Card{}, target.Commanders...), target.Mainboard...)
	cards, err := newGetcardsClient(httpClient, getcardsEndpoint, diskDir).fetch(ctx, all)
	if err != nil {
		return nil, err
	}

	commanderNames := make(map[string]bool, len(target.Commanders))
	for _, c := range target.Commanders {
		commanderNames[frontFace(c.Name)] = true
	}

	scored := make([]*scoredCard, 0, len(all))
	for _, deckCard := range all {
		c := lookupCard(cards, deckCard.Name)
		if c == nil {
			// The site flags these as "not loaded" and refuses to score. We treat a
			// missing card as a hard error so callers surface it instead of a wrong total.
			return nil, fmt.Errorf("getcards did not return data for %q", deckCard.Name)
		}
		scored = append(scored, scoreOne(deckCard, c, commanderNames))
	}

	// totals
	var totalImpact, landImpact float64
	var lands, nonlands int
	var avgCostNumerator float64
	var priceImpact, popImpact float64
	// cardImpacts 收集每张牌的 (法术力值, 冲击值) 与牌类，镜像原站
	// "Impact and CMC by Card" 散点图的数据；冲击含份数与全部乘区。
	cardImpacts := make([]cardImpactPoint, 0, len(scored))
	cmcImpact := make([]float64, 40) // non-land impact indexed by cmc
	cmcImpactColor := map[string][]float64{
		"R": make([]float64, 40), "W": make([]float64, 40), "G": make([]float64, 40),
		"U": make([]float64, 40), "B": make([]float64, 40), "C": make([]float64, 40),
	}

	for _, s := range scored {
		totalImpact += s.impact
		priceImpact += s.pricePart
		popImpact += s.popPart
		cardImpacts = append(cardImpacts, cardImpactPoint{
			Name:     s.card.name,
			CMC:      s.cmc,
			Impact:   roundTo(s.impact, 2),
			Quantity: s.quantity,
			IsLand:   s.isLand,
			TypeLine: s.card.typeLine,
		})
		if s.isLand {
			lands += s.quantity
			landImpact += s.impact
		} else {
			nonlands += s.quantity
			avgCostNumerator += float64(s.cmc * s.quantity)
			idx := clamp(s.cmc, 0, len(cmcImpact)-1)
			cmcImpact[idx] += s.impact
			cols := s.card.colors
			if len(cols) == 0 {
				cmcImpactColor["C"][idx] += s.impact
			} else {
				per := s.impact / float64(len(cols))
				for _, col := range cols {
					if _, ok := cmcImpactColor[col]; ok {
						cmcImpactColor[col][idx] += per
					}
				}
			}
		}
	}

	// p = sum of non-land color impact (R+W+G+U+B+C)
	var p float64
	for _, col := range []string{"R", "W", "G", "U", "B", "C"} {
		for _, v := range cmcImpactColor[col] {
			p += v
		}
	}

	// Per-color producer counts (the site's `Ea`): a card "produces" a color if that
	// letter appears in its produced_mana; lands are treated as producing their colors
	// too. Commanders are excluded because they sit in the command zone, matching the
	// site's `k.length` subtraction.
	producerCount := map[string]int{"R": 0, "W": 0, "G": 0, "U": 0, "B": 0, "C": 0}
	commanderSet := make(map[string]bool, len(target.Commanders))
	for _, c := range target.Commanders {
		commanderSet[frontFace(c.Name)] = true
	}
	for _, s := range scored {
		if commanderSet[frontFace(s.card.name)] {
			continue
		}
		for _, col := range s.card.producer {
			if _, ok := producerCount[col]; ok {
				producerCount[col] += s.quantity
			}
		}
	}

	avgCost := 0.0
	if nonlands > 0 {
		avgCost = math.Round(avgCostNumerator/float64(nonlands)*100) / 100
	}

	// Deck-size normalization (deliberate divergence from the mirrored site).
	// The site's power curve is calibrated for 100-card decks — its methodology
	// page says the sharp start represents "the baseline of any 100 cards having
	// some value" — while totalImpact is a plain sum over every card. A deck
	// above 100 cards (Whtz the Bibliophile decks have no maximum size) therefore
	// inflates the score purely by being thicker until the curve saturates at
	// Power Level 10; the site only relabels that saturation as "10+". Rescale
	// the impact sum to its 100-card equivalent so the score tracks per-card
	// strength instead of deck thickness. Decks at or below 100 cards (including
	// partial builder drafts) are scored exactly as before.
	deckCards := lands + nonlands
	sizeScale := 1.0
	if deckCards > 100 {
		sizeScale = 100.0 / float64(deckCards)
	}

	// Ka = Tipping Point: smallest cmc where cumulative non-land impact > 65% of p.
	ka := 0
	cumulative := 0.0
	for i := 0; i < len(cmcImpact); i++ {
		cumulative += cmcImpact[i]
		if cumulative > p*0.65 {
			ka = i
			break
		}
	}

	g := (avgCost + float64(ka)) / 2
	ce := (cmcCeiling - g) / (cmcCeiling - cmcFloor)
	efficiency := efficiencyLo + (efficiencyHi-efficiencyLo)*ce
	score := totalImpact * efficiency * sizeScale
	powerLevel := curve(score, powerCurve, 1)

	// Bracket rules (minimum bracket) and evaluated bracket.
	rulesBracket, bdetails := computeBracket(scored, powerLevel, combos, effectiveCMCs(scored, cardCMCByName), extraGameChangers)

	metrics := map[string]any{
		"power_level": roundTo(powerLevel, 2),
		"efficiency":  roundTo(ce*10, 2),
		"score":       math.Round(score),
		// impact 与 score 同口径（百张等效）：否则超编牌组会并排出现
		// "冲击 1100+ / 评分 9 分"的自相矛盾，用户无从判断该信哪个。
		"impact": roundTo(totalImpact*sizeScale, 2),
		// 超编牌组的归一化披露：前端据此注明"已按 100 张等效折算"。
		"deck_cards":      deckCards,
		"size_normalized": deckCards > 100,
		// Percentage (0-100), matching the site's display; the frontend appends "%".
		"average_playability": roundTo(averagePlayability(scored, producerCount, lands, nonlands, len(target.Commanders))*100, 1),
		"rules_bracket":       displayRulesBracket(rulesBracket),
		"evaluated_bracket":   evaluatedBracket(powerLevel, rulesBracket),
	}
	// 价格权重披露：该模型的单卡评分 = 价格轴（上限 12.5）+ EDHREC 热度轴（上限 7.5），
	// 实际占比随套牌构成浮动。只报数、不改分——镜像忠实原站，披露交给用户判断。
	if priceImpact+popImpact > 0 {
		metrics["price_weight_share"] = math.Round(priceImpact / (priceImpact + popImpact) * 100)
	}
	// 单卡冲击散点：按冲击降序，全部返回（≤100 张），均值线与着色由前端算。
	sort.SliceStable(cardImpacts, func(i, j int) bool { return cardImpacts[i].Impact > cardImpacts[j].Impact })
	metrics["card_impacts"] = cardImpacts
	if bdetails != nil {
		metrics["bracket_details"] = bdetails
	}
	return metrics, nil
}

func scoreOne(deckCard deck.Card, c *card, commanderNames map[string]bool) *scoredCard {
	name := frontFace(c.name)
	price := c.price
	cmc := c.cmc
	impact := 1.0

	if adj := adjustByName(name); adj != nil {
		if adj.price != nil {
			price *= *adj.price
		}
		if adj.cmc != nil {
			cmc = *adj.cmc
		}
		if adj.impact != nil {
			impact *= *adj.impact
		}
		if adj.commanderImpact != nil && commanderNames[name] {
			impact *= *adj.commanderImpact
		}
	}
	if c.reserved {
		price *= reservedFactor
	}
	if pv, ok := producerOverrides[name]; ok {
		c.producer = pv
	}

	priceRating := curve(price, priceCurve, 1+favorPrice)
	popRating := curve(popCurve[len(popCurve)-1]-c.rank, popCurve, 1-favorPrice)

	baseImpact := (priceRating + popRating) * float64(deckCard.Quantity) * impact

	typeString := strings.TrimSpace(strings.Split(c.typeLine, " — ")[0])
	isLand := strings.Contains(typeString, "Land") || c.layout == "modal_dfc"

	s := &scoredCard{card: c, quantity: deckCard.Quantity, isLand: isLand, cmc: cmc, pips: countPips(c.manaCost, deckCard.Quantity)}
	if isLand {
		s.impact = baseImpact * landFactor
		s.cmc = 0
	} else {
		s.impact = baseImpact
	}
	// 价格/热度分量走与 impact 相同的乘区（数量、调整倍率、地牌系数），
	// 仅供披露口径使用，不参与评分。
	s.pricePart = priceRating * float64(deckCard.Quantity) * impact
	s.popPart = popRating * float64(deckCard.Quantity) * impact
	if isLand {
		s.pricePart *= landFactor
		s.popPart *= landFactor
	}
	if basicLands[name] {
		s.impact = 2 * float64(deckCard.Quantity)
		s.pricePart, s.popPart = 0, 0
	}
	return s
}

// countPips counts each colored pip symbol in a mana cost (e.g. "{1}{G}{W}{U}"
// yields G:1, W:1, U:1) multiplied by the card's quantity. It mirrors the site's
// `ha` regex: R, W, G, U, B are matched individually; C matches "{C}" or "{C/W}"
// style hybrid-cost colorless pips.
func countPips(manaCost string, quantity int) map[string]int {
	result := map[string]int{}
	for _, match := range colorPipRe.FindAllString(manaCost, -1) {
		letter := strings.Trim(match, "{}")
		result[letter] += quantity
	}
	for range colorlessPipRe.FindAllString(manaCost, -1) {
		result["C"] += quantity
	}
	return result
}

var (
	colorPipRe     = regexp.MustCompile(`\{W\}|\{U\}|\{B\}|\{R\}|\{G\}`)
	colorlessPipRe = regexp.MustCompile(`\{C(?:/[WUBRG])?\}`)
)

func averagePlayability(scored []*scoredCard, producerCount map[string]int, lands, nonlands, commanderCount int) float64 {
	// Playability mirrors the site's `oe` function: for each non-land card, the
	// probability it can be cast at (cmc + 7) draws is the product of
	// (1 - hypergeometricCDF(pips[color]-1, deckSize, producerCount[color], cmc+7))
	// over the colors it needs, times the probability of having drawn enough total
	// lands. It's informational only and does not feed the power score.
	deckSize := lands + nonlands - commanderCount
	colors := []string{"R", "W", "G", "U", "B"}
	total := 0.0
	count := 0
	for _, s := range scored {
		if s.isLand {
			continue
		}
		cmc := s.cmc
		draws := cmc + 7
		playability := 1.0
		for _, col := range colors {
			if s.pips[col] <= 0 {
				continue
			}
			// P(X <= pips-1) where X ~ Hypergeometric(N=deckSize, K=producers, n=draws).
			playability *= 1 - hypergeometricCDF(s.pips[col]-1, deckSize, producerCount[col], draws)
		}
		// probability of drawing enough lands for the generic {N} portion.
		if cmc > 0 {
			playability *= 1 - hypergeometricCDF(cmc-1, deckSize, lands, draws)
		}
		total += playability
		count++
	}
	if count == 0 {
		return 0
	}
	return total / float64(count)
}

// hypergeometricCDF returns P(X <= x) for X ~ Hypergeometric(N, K, n): a population
// of N with K "successes", drawing n without replacement. It is the exact CDF used
// by the site's stdlib-backed distribution, matching the pmf-recurrence from below.
func hypergeometricCDF(x, N, K, n int) float64 {
	if x < 0 || N <= 0 || n <= 0 || K <= 0 {
		return 0
	}
	lo := max(0, n+K-N)
	hi := min(n, K)
	if lo > hi {
		return 0
	}
	// pmf(k) = C(K,k) C(N-K,n-k) / C(N,n), computed in log space to avoid overflow.
	logChoose := func(m, k int) float64 {
		if k < 0 || k > m {
			return math.Inf(-1)
		}
		var result float64
		for i := 1; i <= k; i++ {
			result += math.Log(float64(m-k+i)) - math.Log(float64(i))
		}
		return result
	}
	logDenom := logChoose(N, n)
	cdf := 0.0
	for k := lo; k <= x && k <= hi; k++ {
		logPmf := logChoose(K, k) + logChoose(N-K, n-k) - logDenom
		cdf += math.Exp(logPmf)
	}
	if cdf > 1 {
		cdf = 1
	}
	return cdf
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// --- bracket rules ---

// Per-bracket allowances (index 0 = Bracket 1), following the official Commander
// Brackets spec as of the 2026-12-14 Beta update: when a rule's match count
// exceeds maxes[idx], the minimum internal bracket becomes idx+1. The mirrored
// upstream site still runs the pre-2026-12 tables (zero extra-turn cards in
// Bracket 1, unlimited Game Changers in Bracket 4, MLD legal in Bracket 4, late
// combos legal in Bracket 3), so this table set deliberately diverges from it.
var (
	// Extra turns: the spec's intent rule ("do you plan to take more than one
	// extra turn?") reduces to at most one extra-turn card per deck in
	// Brackets 1-3; Brackets 4-5 open up entirely.
	turnsMaxes = []int{1, 1, 1, 100, 100}
	// Mass land denial is banned through the new Bracket 4 ("high power");
	// only the merged Bracket 5 allows it.
	denialMaxes = []int{0, 0, 0, 0, 100}
	// Game Changers: none below Bracket 3, three there, six in Bracket 4.
	gameChangerMaxes = []int{0, 0, 3, 6, 100}
	// Fast-mana Game Changers (the official category) are Bracket 4+ only,
	// three at most in Bracket 4.
	fastManaMaxes = []int{0, 0, 0, 3, 100}
	// Two-card combos: the 2026-12 spec drops the old "before turn 6" wording,
	// so no intentional 2-card combo is allowed below Bracket 4 any more —
	// early or late. The early/late split is kept purely as display detail.
	earlyComboMaxes = []int{0, 0, 0, 100, 100}
	lateComboMaxes  = []int{0, 0, 0, 100, 100}
)

// bracketDetails mirrors the chromedp pipeline's rule-bracket detail blob so the
// frontend keeps rendering bracket breakdowns identically.
type bracketDetails struct {
	RulesBracketReasons      []string `json:"rules_bracket_reasons"`
	EvaluatedBracketReason   string   `json:"evaluated_bracket_reason"`
	GameChangers             int      `json:"game_changers"`
	FastManaGameChangers     int      `json:"fast_mana_game_changers"`
	EarlyTwoCardCombos       int      `json:"early_2_card_combos"`
	ExtraTurns               int      `json:"extra_turns"`
	MassLandDenial           int      `json:"mass_land_denial"`
	GameChangerNames         []string `json:"game_changer_names"`
	FastManaGameChangerNames []string `json:"fast_mana_game_changer_names"`
	EarlyTwoCardComboNames   []string `json:"early_2_card_combo_names"`
	ExtraTurnNames           []string `json:"extra_turn_names"`
	MassLandDenialNames      []string `json:"mass_land_denial_names"`

	lateComboNames []string
}

// computeBracket returns the internal minimum bracket `na` — the site's own
// variable: 0 when no rule is breached, otherwise the highest breached bracket
// index plus one. The user-facing rules bracket is displayRulesBracket(na);
// the evaluated bracket is max(power curve, na+1), exactly like the site's
// `xa = X > na+1 ? X : na+1`.
func computeBracket(scored []*scoredCard, powerLevel float64, combos []spellbook.Combo, cardCMCByName map[string]int, extraGameChangers map[string]struct{}) (int, *bracketDetails) {
	details := &bracketDetails{}

	// The site tracks regex matches and named restricted-list matches separately:
	// regex hits count against the per-bracket maxes, any named hit forces the
	// restricted minimum. Display lists merge both.
	var turnRegex, turnNamed, denialRegex, denialNamed []string
	for _, s := range scored {
		name := frontFace(s.card.name)
		for _, line := range s.card.oracleText {
			text := strings.ToLower(line)
			if extraTurnRe.MatchString(text) && !contains(turnRegex, name) {
				turnRegex = append(turnRegex, name)
			}
			if denialRe.MatchString(text) && !contains(denialRegex, name) && !contains(mldWhitelist, name) {
				denialRegex = append(denialRegex, name)
			}
		}
		if (s.card.gameChanger || gameChangerSetHas(extraGameChangers, name)) && !contains(details.GameChangerNames, name) {
			details.GameChangerNames = append(details.GameChangerNames, name)
			// The official fast-mana category is a subset of the Game Changers
			// list; Scryfall exposes no category field, hence the name snapshot.
			if gameChangerSetHas(fastManaGameChangers, name) {
				details.FastManaGameChangerNames = append(details.FastManaGameChangerNames, name)
			}
		}
		if contains(extraTurns, name) && !contains(turnNamed, name) {
			turnNamed = append(turnNamed, name)
		}
		if contains(massLandDenialCards, name) && !contains(denialNamed, name) {
			denialNamed = append(denialNamed, name)
		}
	}
	details.ExtraTurnNames = mergeNames(turnRegex, turnNamed)
	details.MassLandDenialNames = mergeNames(denialRegex, denialNamed)
	details.ExtraTurns = len(details.ExtraTurnNames)
	details.MassLandDenial = len(details.MassLandDenialNames)
	details.GameChangers = len(details.GameChangerNames)
	details.FastManaGameChangers = len(details.FastManaGameChangerNames)

	// Early/late 2-card combo detection (mirrors the site's `Ke.forEach` block). A
	// combo is "early" when its total mana (mv + battlefield card cmcs + any addenda)
	// is ≤ 7; otherwise it's "late".
	//
	// Deliberate divergence from the mirrored site (adopting CommanderSalt's
	// 2026.4195 calibration): a line whose produced features contain no
	// game-ending vector — Murderous Redcap + Metallic Mimic is the canonical
	// case (infinite ETB/LTB/death triggers only) — is neither early nor late.
	// The pure mana threshold flagged such value engines as early combo wins.
	for _, combo := range combos {
		if len(combo.Components) < 2 {
			continue
		}
		if !comboHasGameEndingFeature(combo) {
			continue
		}
		w := len(combo.Components)
		producesSomething := false
		for _, id := range combo.ProducesFeatureIDs {
			if !containsInt(gameDefiningProducers, id) {
				producesSomething = true
			}
		}
		requiresOK := true
		if len(combo.RequiresTemplates) == 0 {
			requiresOK = true
		} else {
			requiresOK = false
			for _, tid := range combo.RequiresTemplates {
				if !containsInt(acceptableRequirementTemplates, tid) {
					requiresOK = true
				}
			}
			// A combo is still viable if it has a small total card count (< 3); we don't
			// have per-require quantity here, so we treat any acceptable requirement as
			// keeping the combo eligible (the site only disqualifies on the "w < 3" edge).
		}
		ok := producesSomething && requiresOK && w < 3
		if !ok {
			continue
		}
		ya := 0
		for _, comp := range combo.Components {
			if strings.Contains(comp.Zone, "B") {
				if cmc, found := cardCMCByName[strings.ToLower(frontFace(comp.Name))]; found {
					ya += cmc
				}
			}
		}
		combined := combo.ManaValueNeeded + ya
		if combined > earlyComboManaThreshold {
			if !contains(details.lateComboNames, combo.Name) {
				details.lateComboNames = append(details.lateComboNames, combo.Name)
			}
		} else {
			if !contains(details.EarlyTwoCardComboNames, combo.Name) {
				details.EarlyTwoCardComboNames = append(details.EarlyTwoCardComboNames, combo.Name)
			}
		}
	}
	details.EarlyTwoCardCombos = len(details.EarlyTwoCardComboNames)

	// bump mirrors the per-rule minimum: the highest maxes index whose count
	// breaches, plus one. Counts feed in from the merged detection lists (regex
	// hits plus named cards), so a named card without oracle text still counts —
	// the 2026-12 spec's thresholds are card counts, however a card was spotted.
	bump := func(count int, maxes []int) int {
		h := 0
		for idx := len(maxes) - 1; idx >= 0; idx-- {
			if count > maxes[idx] {
				h = idx + 1
				break
			}
		}
		return h
	}
	na := maxOf(
		bump(details.ExtraTurns, turnsMaxes),
		bump(details.MassLandDenial, denialMaxes),
		bump(details.GameChangers, gameChangerMaxes),
		bump(details.FastManaGameChangers, fastManaMaxes),
		bump(details.EarlyTwoCardCombos, earlyComboMaxes),
		bump(len(details.lateComboNames), lateComboMaxes),
	)

	// build reasons — each line fires when a count breaches the tightest
	// restricted allowance it exceeds, mirroring the per-rule minimums above.
	if details.GameChangers > 3 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Game Changers: %d - Your deck contains %d card(s) from the gamechanger list.", details.GameChangers, details.GameChangers))
	}
	if details.GameChangers > 6 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Game Changers: %d - Bracket 4 allows at most 6 Game Changers.", details.GameChangers))
	}
	if details.FastManaGameChangers > 0 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Fast Mana Game Changers: %d - Fast mana permanents from the Game Changers list wait for Bracket 4.", details.FastManaGameChangers))
	}
	if details.FastManaGameChangers > 3 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Fast Mana Game Changers: %d - Bracket 4 allows at most 3 of them.", details.FastManaGameChangers))
	}
	if details.EarlyTwoCardCombos > 0 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Early 2-Card Combos: %d - Your deck contains %d early 2-card combo(s).", details.EarlyTwoCardCombos, details.EarlyTwoCardCombos))
	}
	if len(details.lateComboNames) > 0 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("2-Card Combos: %d - Since the 2026-12 update no 2-card combo is allowed below Bracket 4.", len(details.lateComboNames)))
	}
	if details.ExtraTurns > 1 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Extra Turns: %d - Your deck contains cards that take extra turns.", details.ExtraTurns))
	}
	if details.MassLandDenial > 0 {
		details.RulesBracketReasons = append(details.RulesBracketReasons,
			fmt.Sprintf("Mass Land Denial: %d - Your deck contains mass land denial.", details.MassLandDenial))
	}

	// 评估理由直陈中文（C3：功能层文案落中文，双语法则里数字与 Bracket 术语保留）
	details.EvaluatedBracketReason = fmt.Sprintf("建议档位 %d（结合整副牌强度）；规则下限 %d。", evaluatedBracket(powerLevel, na), displayRulesBracket(na))
	return na, details
}

// displayRulesBracket converts the internal minimum `na` into the 1-based bracket
// shown to users, matching the site's `na>0 ? na+1 : 1`.
func displayRulesBracket(na int) int {
	if na > 0 {
		return na + 1
	}
	return 1
}

// gameChangerSetHas reports whether name (front face, case-insensitive) is in
// the extra Game Changer set handed in by the caller.
func gameChangerSetHas(set map[string]struct{}, name string) bool {
	if len(set) == 0 {
		return false
	}
	_, ok := set[strings.ToLower(name)]
	return ok
}

// mergeNames concatenates two name lists, dropping duplicates (the regex lists
// and the named restricted lists overlap heavily).
func mergeNames(primary, secondary []string) []string {
	merged := append([]string{}, primary...)
	for _, name := range secondary {
		if !contains(merged, name) {
			merged = append(merged, name)
		}
	}
	return merged
}

func maxOf(values ...int) int {
	result := 0
	for _, v := range values {
		if v > result {
			result = v
		}
	}
	return result
}

// effectiveCMCs overlays the getcards CMCs beneath the catalog's: the bracket
// combo detector sums battlefield component costs, and a component the catalog
// lacks (Scryfall down, or the card missing from it) still has a getcards value.
func effectiveCMCs(scored []*scoredCard, catalogCMC map[string]int) map[string]int {
	merged := make(map[string]int, len(catalogCMC)+len(scored))
	for name, cmc := range catalogCMC {
		merged[name] = cmc
	}
	for _, s := range scored {
		key := strings.ToLower(frontFace(s.card.name))
		if _, ok := merged[key]; !ok {
			merged[key] = s.cmc
		}
	}
	return merged
}

// gameDefiningProducers and acceptableRequirementTemplates are the numeric feature /
// template IDs the site's `Ee` object hard-codes. The lists are opaque IDs from
// Commander Spellbook's DB; we reproduce the exact sets so early/late classification
// matches the reference implementation.
var (
	gameDefiningProducers          = []int{7, 4, 3, 6, 17, 77, 60, 79, 325, 110, 505, 1111, 227, 87, 547, 2742, 2617}
	acceptableRequirementTemplates = []int{28}
)

func containsInt(list []int, value int) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

var (
	extraTurnRe = regexp.MustCompile(`(take an extra turn|target player takes an extra turn|target player takes \w* extra turns)`)
	denialRe    = regexp.MustCompile(`(^(noncreature|creature|red|white|blue|black|green) spells|^spells your opponents cast) cost \{\d+\} more to cast|each player sacrifices \w* (lands|land for each)|destroy all (lands|islands|mountains|forests|swamps|plains)|destroy all (\w*, )*and lands|untap (only|more than) \w* (land|permanent|nonbasic)|(islands|mountains|forests|swamps|plains|\w* lands) don't untap|nonbasic lands are (mountains|islands)`)
)

func evaluatedBracket(powerLevel float64, na int) int {
	// X = ceil(de(power, bracketCurve)); recommended = max(X, na+1) capped at 5.
	// The site computes the same thing (`bracketHelper(ie)` with ie = power
	// level): a clean weak deck can be recommended Bracket 1.
	x := 5
	if powerLevel > 0 {
		x = int(math.Ceil(curve(powerLevel, bracketCurve, 1)))
	}
	recommended := x
	if candidate := na + 1; candidate > recommended {
		recommended = candidate
	}
	if recommended > 5 {
		recommended = 5
	}
	if recommended < 1 {
		recommended = 1
	}
	return recommended
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

func clamp(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func roundTo(f float64, places int) float64 {
	shift := math.Pow(10, float64(places))
	return math.Round(f*shift) / shift
}
