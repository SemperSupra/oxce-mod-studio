// Command native-stage builds a deterministic, rights-declared candidate ZIP.
// It does NOT prove dynamic OXCE VFS closure or successful native gameplay.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

const (
	contract      = "signal-frontier/native-stage/v0.1"
	pinnedEngine  = "MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d"
	masterID      = "signal-frontier"
	masterPrefix  = "user/mods/signal-frontier/"
	profilePrefix = "user/mods/sf-profile-"
)

var shaPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// Windows reserves device aliases regardless of filename extensions.
var reservedDOS = regexp.MustCompile(`(?i)^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$`)

type asset struct {
	Path      string `json:"path"`
	SHA256    string `json:"sha256"`
	Approval  string `json:"approval"`
	SourceRef string `json:"sourceRef"`
}

type manifest struct {
	Format   string  `json:"format"`
	Engine   string  `json:"engine"`
	MasterID string  `json:"masterId"`
	Files    []asset `json:"files"`
}

type receipt struct {
	Format                 string   `json:"format"`
	Engine                 string   `json:"engine"`
	MasterID               string   `json:"masterId"`
	CandidateZIP           string   `json:"candidateZip"`
	SHA256                 string   `json:"sha256"`
	Files                  int      `json:"files"`
	TotalBytes             int64    `json:"totalBytes"`
	StagingGrade           string   `json:"stagingGrade"`
	DynamicVFS             string   `json:"dynamicVfsClosure"`
	NativeGameplay         string   `json:"nativeGameplay"`
	MissionBindingGrade    string   `json:"missionBindingGrade"`
	MissingMissionBindings []string `json:"missingMissionBindings,omitempty"`
}

// rejectDuplicateKeys ensures JSON admission declarations have one meaning
// before normal strict field decoding. Go's JSON decoder otherwise accepts
// duplicate keys and lets the last one silently replace the reviewed value.
func rejectDuplicateKeys(d *json.Decoder) error {
	var walk func() error
	walk = func() error {
		token, err := d.Token()
		if err != nil {
			return err
		}
		delim, ok := token.(json.Delim)
		if !ok {
			return nil
		}
		switch delim {
		case '{':
			seen := make(map[string]struct{})
			for d.More() {
				keyToken, err := d.Token()
				if err != nil {
					return err
				}
				key, ok := keyToken.(string)
				if !ok {
					return errors.New("non-string JSON object key")
				}
				if _, exists := seen[key]; exists {
					return fmt.Errorf("duplicate admission manifest JSON key: %s", key)
				}
				seen[key] = struct{}{}
				if err := walk(); err != nil {
					return err
				}
			}
			_, err := d.Token()
			return err
		case '[':
			for d.More() {
				if err := walk(); err != nil {
					return err
				}
			}
			_, err := d.Token()
			return err
		default:
			return fmt.Errorf("invalid JSON structure delimiter: %q", delim)
		}
	}
	return walk()
}

func loadManifest(p string) (manifest, error) {
	var m manifest
	f, err := os.Open(p)
	if err != nil {
		return m, err
	}
	defer f.Close()
	// Read a single immutable, strictly bounded snapshot so both validation
	// passes see exactly the same bytes. The extra byte detects truncated
	// oversized JSON (including otherwise-valid trailing whitespace).
	raw, err := io.ReadAll(io.LimitReader(f, (8<<20)+1))
	if err != nil {
		return m, err
	}
	if len(raw) > 8<<20 {
		return m, errors.New("admission manifest exceeds 8MiB")
	}
	if err = rejectDuplicateKeys(json.NewDecoder(bytes.NewReader(raw))); err != nil {
		return m, fmt.Errorf("invalid admission manifest: %w", err)
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err = d.Decode(&m); err != nil {
		return m, fmt.Errorf("invalid admission manifest: %w", err)
	}
	var extra any
	if err = d.Decode(&extra); !errors.Is(err, io.EOF) {
		return m, errors.New("admission manifest has trailing data")
	}
	return m, nil
}

func safePath(p string) error {
	if p == "" || strings.ContainsAny(p, "\\\x00\r\n") || strings.HasPrefix(p, "/") || path.Clean(p) != p || p == "." || strings.Contains(p, ":") {
		return fmt.Errorf("unsafe path %q", p)
	}
	for _, part := range strings.Split(p, "/") {
		if part == ".." || part == "." || part == "" || strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") || reservedDOS.MatchString(part) || strings.ContainsAny(part, "<>\\\"|?*") {
			return fmt.Errorf("unsafe/nonportable segment in %q", p)
		}
		for _, ch := range part {
			if ch < 32 || ch == 127 {
				return fmt.Errorf("control character in %q", p)
			}
		}
	}
	return nil
}

// lstatEvery prohibits symlink escape at every existing path component.
func lstatEvery(root, rel string) (os.FileInfo, error) {
	info, err := os.Lstat(root)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("source root is not a real directory")
	}
	p := root
	for _, seg := range strings.Split(rel, "/") {
		p = filepath.Join(p, seg)
		info, err = os.Lstat(p)
		if err != nil {
			return nil, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("symlink not admitted: %s", rel)
		}
	}
	return info, nil
}

func readAndHash(root string, entry asset) ([]byte, error) {
	if err := safePath(entry.Path); err != nil {
		return nil, err
	}
	fi, err := lstatEvery(root, entry.Path)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", entry.Path, err)
	}
	if !fi.Mode().IsRegular() {
		return nil, fmt.Errorf("nonregular input %s", entry.Path)
	}
	if fi.Size() > 256<<20 {
		return nil, fmt.Errorf("file exceeds 256MiB per-file safety budget: %s", entry.Path)
	}
	b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(entry.Path)))
	if err != nil {
		return nil, err
	}
	got := fmt.Sprintf("%x", sha256.Sum256(b))
	if got != entry.SHA256 {
		return nil, fmt.Errorf("sha256 mismatch for %s: expected %s got %s", entry.Path, entry.SHA256, got)
	}
	return b, nil
}

// metadataField deliberately validates only the minimum accepted metadata
// statements; the full YAML interpretation remains the pinned OXCE loader's job.
func metadataField(text, key string) (string, error) {
	var values []string
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, key+":") {
			values = append(values, strings.TrimSpace(strings.TrimPrefix(line, key+":")))
		}
	}
	if len(values) != 1 {
		return "", fmt.Errorf("master metadata needs exactly one %s", key)
	}
	return values[0], nil
}

func verifyMetadata(files map[string][]byte) (string, error) {
	b, ok := files[masterPrefix+"metadata.yml"]
	if !ok {
		return "", errors.New("missing original master metadata.yml")
	}
	meta := string(b)
	id, err := metadataField(meta, "id")
	if err != nil {
		return "", err
	}
	if strings.Trim(id, "\"'") != masterID {
		return "", errors.New("master metadata ID mismatch")
	}
	im, err := metadataField(meta, "isMaster")
	if err != nil {
		return "", err
	}
	if im != "true" {
		return "", errors.New("master must declare isMaster: true")
	}
	parent, err := metadataField(meta, "master")
	if err != nil {
		return "", err
	}
	if parent != "\"\"" && parent != "''" {
		return "", errors.New("original master must have empty master parent")
	}
	lines := strings.Split(meta, "\n")
	var resource string
	for i, line := range lines {
		if strings.TrimSpace(line) != "loadResources:" {
			continue
		}
		if resource != "" {
			return "", errors.New("duplicate loadResources")
		}
		for _, v := range lines[i+1:] {
			if !strings.HasPrefix(v, " ") && !strings.HasPrefix(v, "\t") {
				break
			}
			v = strings.TrimSpace(v)
			if strings.HasPrefix(v, "- ") {
				if resource != "" {
					return "", errors.New("multiple resource roots need separate source review")
				}
				resource = strings.Trim(strings.TrimSpace(strings.TrimPrefix(v, "- ")), "\"'")
			}
		}
	}
	if resource == "" || strings.ContainsAny(resource, "/\\.: ") || resource == "UFO" || resource == "TFTD" {
		return "", errors.New("unadmitted or ambiguous original resource root")
	}
	return resource, nil
}

func requiredKinds(files map[string][]byte, resource string) error {
	roots := map[string]int{"Ruleset/": 0, "Language/": 0, "MAPS/": 0, "ROUTES/": 0, "TERRAIN_MCD": 0, "TERRAIN_PCK": 0, "TERRAIN_TAB": 0, "LOFT": 0}
	data := "data/" + resource + "/"
	for p := range files {
		if strings.HasPrefix(p, masterPrefix+"Ruleset/") && strings.HasSuffix(strings.ToLower(p), ".rul") {
			roots["Ruleset/"]++
		}
		if strings.HasPrefix(p, masterPrefix+"Language/") && strings.HasSuffix(strings.ToLower(p), ".yml") {
			roots["Language/"]++
		}
		if strings.HasPrefix(p, data+"MAPS/") && strings.HasSuffix(strings.ToUpper(p), ".MAP") {
			roots["MAPS/"]++
		}
		if strings.HasPrefix(p, data+"ROUTES/") && strings.HasSuffix(strings.ToUpper(p), ".RMP") {
			roots["ROUTES/"]++
		}
		if strings.HasPrefix(p, data+"TERRAIN/") {
			for _, ext := range []string{"MCD", "PCK", "TAB"} {
				if strings.HasSuffix(strings.ToUpper(p), "."+ext) {
					roots["TERRAIN_"+ext]++
				}
			}
		}
		if p == data+"GEODATA/LOFTEMPS.DAT" {
			roots["LOFT"]++
		}
	}
	for name, n := range roots {
		if n == 0 {
			return fmt.Errorf("missing native candidate resource kind %s", name)
		}
	}
	return nil
}

func validate(root string, m manifest) (map[string][]byte, int64, error) {
	if m.Format != contract || m.Engine != pinnedEngine || m.MasterID != masterID {
		return nil, 0, errors.New("unknown format, engine pin or selected master")
	}
	if len(m.Files) < 8 {
		return nil, 0, errors.New("manifest incomplete")
	}
	files := make(map[string][]byte, len(m.Files))
	folded := make(map[string]string, len(m.Files))
	var total int64
	for _, f := range m.Files {
		if err := safePath(f.Path); err != nil {
			return nil, 0, err
		}
		if _, ok := files[f.Path]; ok {
			return nil, 0, fmt.Errorf("duplicate file: %s", f.Path)
		}
		fold := strings.ToLower(f.Path)
		if prev, ok := folded[fold]; ok {
			return nil, 0, fmt.Errorf("case-insensitive alias: %s vs %s", prev, f.Path)
		}
		folded[fold] = f.Path
		if !shaPattern.MatchString(f.SHA256) || f.Approval != "APPROVED_ORIGINAL" || strings.TrimSpace(f.SourceRef) == "" {
			return nil, 0, fmt.Errorf("unadmitted rights, source or hash: %s", f.Path)
		}
		if !strings.HasPrefix(f.Path, masterPrefix) && !strings.HasPrefix(f.Path, profilePrefix) && !strings.HasPrefix(f.Path, "data/") {
			return nil, 0, fmt.Errorf("out-of-scope source path: %s", f.Path)
		}
		if strings.HasPrefix(f.Path, "data/UFO/") || strings.HasPrefix(f.Path, "data/TFTD/") {
			return nil, 0, fmt.Errorf("retail resource root forbidden: %s", f.Path)
		}
		b, err := readAndHash(root, f)
		if err != nil {
			return nil, 0, err
		}
		files[f.Path] = b
		total += int64(len(b))
		if total > 2<<30 {
			return nil, 0, errors.New("candidate exceeds 2GiB bounded staging budget")
		}
	}
	var actual int
	err := filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p == root {
			return nil
		}
		rel, e := filepath.Rel(root, p)
		if e != nil {
			return e
		}
		rel = filepath.ToSlash(rel)
		if d.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("symlink in source: %s", rel)
		}
		if d.IsDir() {
			return nil
		}
		if !d.Type().IsRegular() {
			return fmt.Errorf("nonregular in source: %s", rel)
		}
		actual++
		if _, ok := files[rel]; !ok {
			return fmt.Errorf("unmanifested source file: %s", rel)
		}
		return nil
	})
	if err != nil {
		return nil, 0, err
	}
	if actual != len(files) {
		return nil, 0, errors.New("manifest count mismatch")
	}
	resource, err := verifyMetadata(files)
	if err != nil {
		return nil, 0, err
	}
	// The manifest is not an authority to embed unrelated data roots.
	// Only the sole resource root declared by the exact master is in scope.
	for name := range files {
		if strings.HasPrefix(name, "data/") && !strings.HasPrefix(name, "data/"+resource+"/") {
			return nil, 0, fmt.Errorf("resource outside declared loadResources: %s", name)
		}
	}
	if err := requiredKinds(files, resource); err != nil {
		return nil, 0, err
	}
	return files, total, nil
}

func createCandidate(files map[string][]byte) ([]byte, error) {
	// The stream is reproducible: sorted paths, fixed epoch, modes and methods.
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	keys := make([]string, 0, len(files))
	for k := range files {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		h := &zip.FileHeader{Name: k, Method: zip.Store}
		h.SetModTime(time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC))
		h.SetMode(0644)
		w, err := zw.CreateHeader(h)
		if err != nil {
			return nil, err
		}
		if _, err = w.Write(files[k]); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func stage(source, admission, out string) (receipt, error) {
	return stageWithMissionGate(source, admission, out, false)
}

func stageWithMissionGate(source, admission, out string, requireMission bool) (receipt, error) {
	var result receipt
	if source == "" || admission == "" || out == "" {
		return result, errors.New("source, manifest and output are required")
	}
	abs, err := filepath.Abs(source)
	if err != nil {
		return result, err
	}
	outAbs, err := filepath.Abs(out)
	if err != nil {
		return result, err
	}
	if rel, e := filepath.Rel(abs, outAbs); e == nil && (rel == "." || (!strings.HasPrefix(rel, ".."+string(filepath.Separator)) && rel != "..")) {
		return result, errors.New("output ZIP must be outside source tree")
	}
	m, err := loadManifest(admission)
	if err != nil {
		return result, err
	}
	files, n, err := validate(abs, m)
	if err != nil {
		return result, fmt.Errorf("STAGING_ADMISSION_FAIL: %w", err)
	}
	// A generic source candidate is still permitted; an MVP candidate must
	// carry minimally complete mission declarations before emitting any ZIP.
	missionDiag := inspectMissionBindings(files)
	if requireMission {
		if _, gateErr := requireMissionBindings(files); gateErr != nil {
			return result, gateErr
		}
		// The named original tactical files must exist and pass bounded
		// structural canaries before an MVP candidate can be published.
		if gateErr := requireMissionResourceClosure(files); gateErr != nil {
			return result, gateErr
		}
	}
	zipBytes, err := createCandidate(files)
	if err != nil {
		return result, err
	}
	if _, statErr := os.Stat(outAbs); statErr == nil {
		return result, errors.New("candidate output already exists; refusing overwrite")
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return result, statErr
	}
	if err = os.MkdirAll(filepath.Dir(outAbs), 0755); err != nil {
		return result, err
	}
	// An output-parent symlink must never route a candidate into the admitted
	// source tree after validation. Compare canonical paths before publication.
	realSource, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return result, err
	}
	realOutParent, err := filepath.EvalSymlinks(filepath.Dir(outAbs))
	if err != nil {
		return result, err
	}
	if rel, e := filepath.Rel(realSource, filepath.Join(realOutParent, filepath.Base(outAbs))); e == nil && (rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)))) {
		return result, errors.New("resolved output ZIP must be outside source tree")
	}
	// Atomic creation after all admissions succeed; no partial misleading ZIP.
	tmp, err := os.CreateTemp(filepath.Dir(outAbs), ".native-stage-*.tmp")
	if err != nil {
		return result, err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(zipBytes); err != nil {
		tmp.Close()
		return result, err
	}
	if err = tmp.Close(); err != nil {
		return result, err
	}
	// Atomic no-clobber publish: hard-link the complete temp file into place.
	// os.Link fails if the destination already exists, even under a race.
	if err = os.Link(tmp.Name(), outAbs); err != nil {
		return result, fmt.Errorf("candidate publish refused (no overwrite): %w", err)
	}
	result = receipt{Format: contract, Engine: pinnedEngine, MasterID: masterID, CandidateZIP: filepath.Base(outAbs), SHA256: "", Files: len(files), TotalBytes: n, StagingGrade: "SOURCE_ADMITTED_CANDIDATE_ONLY", DynamicVFS: "NOT_VERIFIED", NativeGameplay: "NOT_RUN", MissionBindingGrade: missionDiag.Grade, MissingMissionBindings: missionDiag.Missing}
	sum := sha256.Sum256(zipBytes)
	result.SHA256 = hex.EncodeToString(sum[:])
	return result, nil
}

func main() {
	var source, manifestPath, out string
	var requireMission bool
	flag.StringVar(&source, "source", "", "directory containing user/mods and data folders")
	flag.StringVar(&manifestPath, "manifest", "", "independently reviewed per-file rights and hash admission")
	flag.StringVar(&out, "out", "", "destination candidate ZIP (outside source root)")
	flag.BoolVar(&requireMission, "require-mission", false, "fail closed if source is missing minimum original mission declarations (NOT engine verification)")
	flag.Parse()
	if flag.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "unexpected arguments")
		os.Exit(2)
	}
	r, err := stageWithMissionGate(source, manifestPath, out, requireMission)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err = enc.Encode(r); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
