package main

// Dictionary lookups for the reader's built-in (tap to look up) popup.
//
// The server loads Yomitan dictionary zips (Jitendex, JMdict, a pitch accent
// dictionary, ...) into memory and answers exact-term lookups. Scanning the text
// and deinflecting it (食べなかった -> 食べる) happens in the reader, which sends
// every candidate in one request, so the server stays a plain index.

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// dictEntry is one term bank row, flattened. body numbers a body in Dictionary.bodyData,
// shared between rows with the same content (Jitendex repeats the full entry for every
// spelling, e.g. 119k "old kanji form" rows); rules and tags number strings in
// Dictionary.strs (there are only a few hundred distinct ones).
type dictEntry struct {
	term, reading string
	score         int32
	body          int32
	rules, tags   uint16
	dict          uint16
}

// indexKey maps a term, reading or their hiragana form to a row. Dictionary.keys is
// sorted by key, then by score (best first), and searched with a binary search: about
// half the memory of a map of slices for a few hundred thousand keys.
type indexKey struct {
	key string
	row int32
}

type pitchRow struct {
	reading   string
	positions []int
}

type Dictionary struct {
	titles []string
	rows   []dictEntry
	keys   []indexKey
	// body i is bodyData[bodyEnd[i-1]:bodyEnd[i]]
	bodyData []byte
	bodyEnd  []uint32
	strs     []string
	strIDs   map[string]uint16
	pitch    map[string][]pitchRow
}

// dictService loads the dictionary in the background so the server starts at once.
type dictService struct {
	mu      sync.RWMutex
	dict    *Dictionary
	loading bool
	err     string
}

func newDictService(paths []string) *dictService {
	s := &dictService{}
	if len(paths) == 0 {
		return s
	}
	s.loading = true
	// Loading parses ~400 MB of JSON; without a limit the Go heap peaks at ~350 MB
	// before settling at ~100 MB. A soft limit makes the GC keep up instead (peak
	// ~170 MB, no slower), which matters on a small VPS. GOMEMLIMIT overrides it.
	if os.Getenv("GOMEMLIMIT") == "" {
		debug.SetMemoryLimit(160 << 20)
	}
	go func() {
		start := time.Now()
		d, err := loadDictionaries(paths)
		s.mu.Lock()
		defer s.mu.Unlock()
		s.loading = false
		if err != nil {
			s.err = err.Error()
			log.Printf("dictionary: %v", err)
			return
		}
		s.dict = d
		// loading parses a few hundred MB of JSON: hand that memory back to the OS
		debug.FreeOSMemory()
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)
		log.Printf("dictionary: %d entries from %s in %s, %d MB in memory",
			len(d.rows), strings.Join(d.titles, ", "), time.Since(start).Round(time.Millisecond), mem.HeapInuse>>20)
	}()
	return s
}

func (s *dictService) get() (*Dictionary, bool, string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.dict, s.loading, s.err
}

// expandDictPaths turns the -dict value (comma separated zips or folders of zips)
// into a sorted list of zip files.
func expandDictPaths(value string) ([]string, error) {
	var out []string
	for _, p := range strings.Split(value, ",") {
		if p = strings.TrimSpace(p); p == "" {
			continue
		}
		info, err := os.Stat(p)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			out = append(out, p)
			continue
		}
		zips, err := filepath.Glob(filepath.Join(p, "*.zip"))
		if err != nil {
			return nil, err
		}
		sort.Strings(zips)
		out = append(out, zips...)
	}
	return out, nil
}

func loadDictionaries(paths []string) (*Dictionary, error) {
	d := &Dictionary{strs: []string{""}, strIDs: map[string]uint16{"": 0}, pitch: map[string][]pitchRow{}}
	bodyIDs := map[string]int32{}
	for _, p := range paths {
		if err := d.loadZip(p, bodyIDs); err != nil {
			return nil, fmt.Errorf("%s: %w", p, err)
		}
	}
	if len(d.rows) == 0 && len(d.pitch) == 0 {
		return nil, fmt.Errorf("no term or pitch banks found in %s", strings.Join(paths, ", "))
	}
	sort.Slice(d.keys, func(a, b int) bool {
		ka, kb := d.keys[a], d.keys[b]
		if ka.key != kb.key {
			return ka.key < kb.key
		}
		if sa, sb := d.rows[ka.row].score, d.rows[kb.row].score; sa != sb {
			return sa > sb
		}
		return ka.row < kb.row
	})
	// drop the spare capacity append left behind
	d.keys = append([]indexKey(nil), d.keys...)
	d.rows = append([]dictEntry(nil), d.rows...)
	d.bodyData = append([]byte(nil), d.bodyData...)
	d.bodyEnd = append([]uint32(nil), d.bodyEnd...)
	return d, nil
}

func (d *Dictionary) loadZip(path string, bodyIDs map[string]int32) error {
	zr, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer zr.Close()

	title := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
	var termBanks, metaBanks []*zip.File
	for _, f := range zr.File {
		base := filepath.Base(f.Name)
		switch {
		case base == "index.json":
			var idx struct {
				Title string `json:"title"`
			}
			if err := readZipJSON(f, &idx); err == nil && idx.Title != "" {
				title = idx.Title
			}
		case strings.HasPrefix(base, "term_bank_") && strings.HasSuffix(base, ".json"):
			termBanks = append(termBanks, f)
		case strings.HasPrefix(base, "term_meta_bank_") && strings.HasSuffix(base, ".json"):
			metaBanks = append(metaBanks, f)
		}
	}
	if len(d.titles) >= 1<<16-1 {
		return fmt.Errorf("too many dictionaries")
	}
	dictID := uint16(len(d.titles))
	d.titles = append(d.titles, title)

	for _, f := range termBanks {
		var rows []json.RawMessage
		if err := readZipJSON(f, &rows); err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
		for _, raw := range rows {
			d.addTerm(raw, dictID, bodyIDs)
		}
	}
	for _, f := range metaBanks {
		var rows [][]json.RawMessage
		if err := readZipJSON(f, &rows); err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
		for _, row := range rows {
			d.addMeta(row)
		}
	}
	return nil
}

func readZipJSON(f *zip.File, v any) error {
	rc, err := f.Open()
	if err != nil {
		return err
	}
	defer rc.Close()
	return json.NewDecoder(rc).Decode(v)
}

// addTerm adds a term bank row: [term, reading, termTags, rules, score, glossary, sequence, tags].
func (d *Dictionary) addTerm(raw json.RawMessage, dictID uint16, bodyIDs map[string]int32) {
	var row []json.RawMessage
	if json.Unmarshal(raw, &row) != nil || len(row) < 6 {
		return
	}
	var term, reading, defTags, rules string
	var score float64
	_ = json.Unmarshal(row[0], &term)
	_ = json.Unmarshal(row[1], &reading)
	_ = json.Unmarshal(row[2], &defTags)
	_ = json.Unmarshal(row[3], &rules)
	_ = json.Unmarshal(row[4], &score)
	if term == "" {
		return
	}
	if reading == "" {
		reading = term
	}
	var glossary []any
	if json.Unmarshal(row[5], &glossary) != nil {
		return
	}
	body := flattenGlossary(glossary)
	if len(body.Groups) == 0 {
		return
	}
	encoded, err := json.Marshal(body)
	if err != nil {
		return
	}
	id, ok := bodyIDs[string(encoded)]
	if !ok {
		id = int32(len(d.bodyEnd))
		d.bodyData = append(d.bodyData, encoded...)
		d.bodyEnd = append(d.bodyEnd, uint32(len(d.bodyData)))
		bodyIDs[string(encoded)] = id
	}
	n := int32(len(d.rows))
	d.rows = append(d.rows, dictEntry{
		term: term, reading: reading, rules: d.intern(rules), tags: d.intern(defTags),
		score: int32(score), body: id, dict: dictID,
	})
	keys := []string{term, reading, toHiragana(term), toHiragana(reading)}
	for i, k := range keys {
		if k == "" || containsString(keys[:i], k) {
			continue
		}
		d.keys = append(d.keys, indexKey{k, n})
	}
}

// addMeta reads pitch rows: [term, "pitch", {reading, pitches: [{position}]}].
func (d *Dictionary) addMeta(row []json.RawMessage) {
	if len(row) < 3 {
		return
	}
	var term, mode string
	_ = json.Unmarshal(row[0], &term)
	_ = json.Unmarshal(row[1], &mode)
	if mode != "pitch" || term == "" {
		return
	}
	var data struct {
		Reading string `json:"reading"`
		Pitches []struct {
			Position any `json:"position"`
		} `json:"pitches"`
	}
	if json.Unmarshal(row[2], &data) != nil {
		return
	}
	pr := pitchRow{reading: data.Reading}
	for _, p := range data.Pitches {
		if f, ok := p.Position.(float64); ok {
			pr.positions = append(pr.positions, int(f))
		}
	}
	if len(pr.positions) > 0 {
		d.pitch[term] = append(d.pitch[term], pr)
	}
}

// --- glossary flattening -------------------------------------------------------------

type entryBody struct {
	Groups  []senseGroup `json:"g"`
	Example *example     `json:"ex,omitempty"`
}

type senseGroup struct {
	POS    []string `json:"pos,omitempty"`
	Senses []sense  `json:"s"`
}

type sense struct {
	Tags  []string `json:"t,omitempty"`
	Gloss []string `json:"g"`
}

type example struct {
	Japanese string `json:"ja"`
	Keyword  string `json:"k,omitempty"`
	English  string `json:"en,omitempty"`
}

// flattenGlossary turns Yomitan glossary items into sense groups. Jitendex-style
// structured content (data-content="sense-group" / "sense" / "glossary") keeps its
// structure; anything else (plain strings, other dictionaries' HTML-like content)
// becomes one sense per item.
func flattenGlossary(items []any) entryBody {
	var body entryBody
	var loose []string
	for _, item := range items {
		switch v := item.(type) {
		case string:
			if s := strings.TrimSpace(v); s != "" {
				loose = append(loose, s)
			}
		case map[string]any:
			switch v["type"] {
			case "text":
				if s, _ := v["text"].(string); strings.TrimSpace(s) != "" {
					loose = append(loose, strings.TrimSpace(s))
				}
			case "structured-content":
				groups, ex := structuredSenses(v["content"])
				if len(groups) > 0 {
					body.Groups = append(body.Groups, groups...)
				} else if s := strings.TrimSpace(nodeText(v["content"])); s != "" {
					loose = append(loose, s)
				}
				if body.Example == nil {
					body.Example = ex
				}
			}
		}
		// arrays are deinflection hints ([uninflected, [rules]]): not definitions
	}
	if len(loose) > 0 {
		group := senseGroup{}
		for _, s := range loose {
			group.Senses = append(group.Senses, sense{Gloss: []string{s}})
		}
		body.Groups = append(body.Groups, group)
	}
	return body
}

func nodeData(n any) map[string]any {
	m, _ := n.(map[string]any)
	if m == nil {
		return nil
	}
	data, _ := m["data"].(map[string]any)
	return data
}

func dataContent(n any) string {
	s, _ := nodeData(n)["content"].(string)
	return s
}

func isTag(n any) bool {
	s, _ := nodeData(n)["class"].(string)
	return s == "tag"
}

func children(n any) []any {
	switch v := n.(type) {
	case []any:
		return v
	case map[string]any:
		switch c := v["content"].(type) {
		case nil:
			return nil
		case []any:
			return c
		default:
			return []any{c}
		}
	}
	return nil
}

// findAll returns the outermost descendants of n (n included) for which match is true.
func findAll(n any, match func(any) bool, out []any) []any {
	if match(n) {
		return append(out, n)
	}
	for _, c := range children(n) {
		out = findAll(c, match, out)
	}
	return out
}

// tagsOutside collects tag labels under n without descending into stop nodes.
func tagsOutside(n any, stop func(any) bool, out []string) []string {
	if stop(n) {
		return out
	}
	if isTag(n) {
		if s := strings.TrimSpace(nodeText(n)); s != "" && !containsString(out, s) {
			out = append(out, s)
		}
		return out
	}
	for _, c := range children(n) {
		out = tagsOutside(c, stop, out)
	}
	return out
}

func structuredSenses(content any) ([]senseGroup, *example) {
	byContent := func(name string) func(any) bool {
		return func(n any) bool { return dataContent(n) == name }
	}
	isSense := byContent("sense")
	isExtra := byContent("extra-info")

	var ex *example
	if found := findAll(content, byContent("example-sentence"), nil); len(found) > 0 {
		ex = &example{}
		if a := findAll(found[0], byContent("example-sentence-a"), nil); len(a) > 0 {
			ex.Japanese = strings.TrimSpace(nodeText(a[0]))
		}
		if k := findAll(found[0], byContent("example-keyword"), nil); len(k) > 0 {
			ex.Keyword = strings.TrimSpace(nodeText(k[0]))
		}
		if b := findAll(found[0], byContent("example-sentence-b"), nil); len(b) > 0 {
			ex.English = strings.TrimSpace(nodeText(b[0]))
		}
		if ex.Japanese == "" {
			ex = nil
		}
	}

	readSense := func(n any) sense {
		s := sense{Tags: tagsOutside(n, isExtra, nil)}
		for _, g := range findAll(n, byContent("glossary"), nil) {
			for _, li := range children(g) {
				if t := strings.TrimSpace(nodeText(li)); t != "" {
					s.Gloss = append(s.Gloss, t)
				}
			}
		}
		return s
	}

	var groups []senseGroup
	for _, g := range findAll(content, byContent("sense-group"), nil) {
		group := senseGroup{POS: tagsOutside(g, isSense, nil)}
		for _, sn := range findAll(g, isSense, nil) {
			if s := readSense(sn); len(s.Gloss) > 0 {
				group.Senses = append(group.Senses, s)
			}
		}
		if len(group.Senses) > 0 {
			groups = append(groups, group)
		}
	}
	if len(groups) == 0 {
		group := senseGroup{}
		for _, sn := range findAll(content, isSense, nil) {
			if s := readSense(sn); len(s.Gloss) > 0 {
				group.Senses = append(group.Senses, s)
			}
		}
		if len(group.Senses) == 0 {
			if s := readSense(content); len(s.Gloss) > 0 {
				group.Senses = append(group.Senses, s)
			}
		}
		if len(group.Senses) > 0 {
			groups = append(groups, group)
		}
	}
	return groups, ex
}

// nodeText is the visible text of structured content, without furigana, footnote
// markers, attributions or images.
func nodeText(n any) string {
	var b strings.Builder
	var walk func(any)
	walk = func(n any) {
		switch v := n.(type) {
		case string:
			b.WriteString(v)
		case []any:
			for _, c := range v {
				walk(c)
			}
		case map[string]any:
			tag, _ := v["tag"].(string)
			switch dataContent(v) {
			case "attribution", "attribution-footnote":
				return
			}
			if tag == "rt" || tag == "rp" || tag == "img" {
				return
			}
			if tag == "br" {
				b.WriteString("\n")
				return
			}
			walk(v["content"])
			if tag == "li" || tag == "div" {
				if s := b.String(); s != "" && !strings.HasSuffix(s, "\n") && !strings.HasSuffix(s, " ") {
					b.WriteString(" ")
				}
			}
		}
	}
	walk(n)
	return strings.Join(strings.Fields(b.String()), " ")
}

// --- lookup --------------------------------------------------------------------------

type lookupEntry struct {
	Term    string          `json:"w"`
	Reading string          `json:"r"`
	Rules   string          `json:"ru,omitempty"`
	Tags    string          `json:"t,omitempty"`
	Score   int32           `json:"s"`
	Dict    string          `json:"d"`
	Pitch   []int           `json:"p,omitempty"`
	Body    json.RawMessage `json:"b"`
}

const maxEntriesPerTerm = 24

func (d *Dictionary) lookup(term string) []lookupEntry {
	var out []lookupEntry
	seen := map[int32]bool{}
	for _, key := range []string{term, toHiragana(term)} {
		i := sort.Search(len(d.keys), func(i int) bool { return d.keys[i].key >= key })
		for ; i < len(d.keys) && d.keys[i].key == key; i++ {
			id := d.keys[i].row
			if seen[id] || len(out) >= maxEntriesPerTerm {
				continue
			}
			seen[id] = true
			e := d.rows[id]
			out = append(out, lookupEntry{
				Term: e.term, Reading: e.reading, Rules: d.strs[e.rules], Tags: d.strs[e.tags],
				Score: e.score, Dict: d.titles[e.dict], Pitch: d.pitchFor(e.term, e.reading),
				Body: d.body(e.body),
			})
		}
	}
	return out
}

func (d *Dictionary) pitchFor(term, reading string) []int {
	for _, p := range d.pitch[term] {
		if p.reading == reading || toHiragana(p.reading) == toHiragana(reading) {
			return p.positions
		}
	}
	return nil
}

// toHiragana converts katakana (ァ-ヶ) to hiragana; everything else is kept.
func toHiragana(s string) string {
	if !strings.ContainsFunc(s, func(r rune) bool { return r >= 'ァ' && r <= 'ヶ' }) {
		return s
	}
	b := make([]byte, 0, len(s))
	for _, r := range s {
		if r >= 'ァ' && r <= 'ヶ' {
			r -= 0x60
		}
		b = utf8.AppendRune(b, r)
	}
	return string(b)
}

func (d *Dictionary) body(id int32) json.RawMessage {
	start := uint32(0)
	if id > 0 {
		start = d.bodyEnd[id-1]
	}
	return d.bodyData[start:d.bodyEnd[id]]
}

// intern numbers the few distinct rule/tag strings ("v5", "★ news1", ...).
func (d *Dictionary) intern(s string) uint16 {
	if id, ok := d.strIDs[s]; ok {
		return id
	}
	if len(d.strs) == 1<<16-1 {
		return 0 // absurdly many distinct tag strings: keep the first ones
	}
	id := uint16(len(d.strs))
	d.strs = append(d.strs, s)
	d.strIDs[s] = id
	return id
}

func containsString(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// --- http ----------------------------------------------------------------------------

const maxLookupTerms = 512

func (s *dictService) serveLookup(w http.ResponseWriter, body io.Reader) {
	d, loading, loadErr := s.get()
	if d == nil {
		switch {
		case loading:
			writeJSON(w, 503, map[string]string{"error": "dictionary is still loading"})
		case loadErr != "":
			writeJSON(w, 500, map[string]string{"error": loadErr})
		default:
			writeJSON(w, 404, map[string]string{"error": "no dictionary configured (start the server with -dict)"})
		}
		return
	}
	var req struct {
		Terms []string `json:"terms"`
	}
	if err := json.NewDecoder(io.LimitReader(body, 64<<10)).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": "expected {\"terms\": [...]}"})
		return
	}
	if len(req.Terms) > maxLookupTerms {
		req.Terms = req.Terms[:maxLookupTerms]
	}
	res := map[string][]lookupEntry{}
	for _, t := range req.Terms {
		if _, done := res[t]; done || t == "" {
			continue
		}
		if found := d.lookup(t); len(found) > 0 {
			res[t] = found
		}
	}
	writeJSON(w, 200, map[string]any{"entries": res})
}
