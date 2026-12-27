// Command sf-master-index produces a strictly inventoried admission JSON for
// explicitly classified, owner-directed original files. It does not grant rights.
package main

import (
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
	"sort"
	"strings"
)

const engine = "MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d"
const resource = "data/SF_ORIGINAL/"
const master = "user/mods/signal-frontier/"
const profilePrefix = "user/mods/sf-profile-"

type declared struct {
	Path      string `json:"path"`
	Origin    string `json:"origin"`
	SourceRef string `json:"sourceRef"`
}
type sourceRecord struct {
	Format string     `json:"format"`
	Files  []declared `json:"files"`
}
type admissionFile struct {
	Path      string `json:"path"`
	SHA256    string `json:"sha256"`
	Approval  string `json:"approval"`
	SourceRef string `json:"sourceRef"`
}
type admission struct {
	Format   string          `json:"format"`
	Engine   string          `json:"engine"`
	MasterID string          `json:"masterId"`
	Files    []admissionFile `json:"files"`
}

func safe(p string) bool {
	if p == "" || strings.HasPrefix(p, "/") || path.Clean(p) != p || strings.ContainsAny(p, "\\:\x00\n\r") {
		return false
	}
	for _, x := range strings.Split(p, "/") {
		if x == "." || x == ".." || x == "" {
			return false
		}
	}
	profile := false
	if strings.HasPrefix(p, profilePrefix) {
		rest := strings.TrimPrefix(p, profilePrefix)
		if slash := strings.IndexByte(rest, '/'); slash > 0 {
			id := rest[:slash]
			profile = len(id) <= 128
			for _, c := range id {
				profile = profile && (c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '.' || c == '_' || c == '-')
			}
		}
	}
	return (strings.HasPrefix(p, master) || strings.HasPrefix(p, resource) || profile) && !strings.Contains(strings.ToLower(p), "/ufo/") && !strings.Contains(strings.ToLower(p), "/tftd/")
}
func loadIndex(file string) (sourceRecord, error) {
	var r sourceRecord
	b, err := os.ReadFile(file)
	if err != nil {
		return r, err
	}
	if len(b) > 4<<20 {
		return r, errors.New("owner source declarations exceed 4MiB")
	}
	dec := json.NewDecoder(strings.NewReader(string(b)))
	dec.DisallowUnknownFields()
	if err = dec.Decode(&r); err != nil {
		return r, err
	}
	var extra any
	if err = dec.Decode(&extra); !errors.Is(err, io.EOF) {
		return r, errors.New("source declarations trailing data")
	}
	if r.Format != "signal-frontier/owner-source-ledger/v1" {
		return r, errors.New("unexpected source ledger format")
	}
	return r, nil
}
func buildIndex(root string, source sourceRecord) (admission, error) {
	a := admission{Format: "signal-frontier/native-stage/v0.1", Engine: engine, MasterID: "signal-frontier", Files: []admissionFile{}}
	if root == "" {
		return a, errors.New("source root is required")
	}
	root = filepath.Clean(root)
	info, err := os.Lstat(root)
	if err != nil {
		return a, err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return a, errors.New("source root must be a real directory, not a symlink")
	}
	if len(source.Files) == 0 {
		return a, errors.New("source ledger must declare at least one original file")
	}
	expected := map[string]declared{}
	fold := map[string]bool{}
	for _, e := range source.Files {
		if !safe(e.Path) || e.Origin != "OWNER_DIRECTED_ORIGINAL" || len(strings.TrimSpace(e.SourceRef)) < 8 {
			return a, fmt.Errorf("unadmitted path/origin/source reference: %q", e.Path)
		}
		if _, ok := expected[e.Path]; ok || fold[strings.ToLower(e.Path)] {
			return a, fmt.Errorf("duplicate/aliased asset %q", e.Path)
		}
		expected[e.Path] = e
		fold[strings.ToLower(e.Path)] = true
	}
	found := map[string]bool{}
	err = filepath.WalkDir(root, func(full string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if full == root {
			return nil
		}
		rel, e := filepath.Rel(root, full)
		if e != nil {
			return e
		}
		rel = filepath.ToSlash(rel)
		if d.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("symlink forbidden %s", rel)
		}
		if d.IsDir() {
			return nil
		}
		if !d.Type().IsRegular() {
			return fmt.Errorf("nonregular input %s", rel)
		}
		decl, ok := expected[rel]
		if !ok {
			return fmt.Errorf("unlisted source file %s", rel)
		}
		b, e := os.ReadFile(full)
		if e != nil {
			return e
		}
		if len(b) > 256<<20 {
			return fmt.Errorf("source file over budget: %s", rel)
		}
		digest := sha256.Sum256(b)
		a.Files = append(a.Files, admissionFile{Path: rel, SHA256: hex.EncodeToString(digest[:]), Approval: "APPROVED_ORIGINAL", SourceRef: decl.SourceRef})
		found[rel] = true
		return nil
	})
	if err != nil {
		return a, err
	}
	if len(found) != len(expected) {
		return a, errors.New("missing source file(s) declared in owner ledger")
	}
	sort.Slice(a.Files, func(i, j int) bool { return a.Files[i].Path < a.Files[j].Path })
	return a, nil
}

// Resolve the nearest existing output ancestor before creating directories.
// SameFile avoids case/alias ambiguities on supported filesystems, including
// Windows. Output-parent symlinks outside the source may be used; source aliases
// must never route publication back into the tree that was just inventoried.
func resolveOutputOutsideSource(root, out string) (string, error) {
	sourceInfo, err := os.Stat(root)
	if err != nil {
		return "", err
	}
	parent := filepath.Dir(out)
	var missing []string
	for {
		if _, err = os.Lstat(parent); err == nil {
			break
		} else if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
		next := filepath.Dir(parent)
		if next == parent {
			return "", err
		}
		missing = append(missing, filepath.Base(parent))
		parent = next
	}
	realParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		return "", err
	}
	for p := realParent; ; p = filepath.Dir(p) {
		info, statErr := os.Stat(p)
		if statErr != nil {
			return "", statErr
		}
		if !info.IsDir() {
			return "", errors.New("output parent must be a directory")
		}
		if os.SameFile(sourceInfo, info) {
			return "", errors.New("resolved output must be outside source tree")
		}
		if p == filepath.Dir(p) {
			break
		}
	}
	for i := len(missing) - 1; i >= 0; i-- {
		realParent = filepath.Join(realParent, missing[i])
	}
	return filepath.Join(realParent, filepath.Base(out)), nil
}

func publishIndex(root, out string, data []byte) error {
	dest, err := resolveOutputOutsideSource(root, out)
	if err != nil {
		return err
	}
	if _, err = os.Lstat(dest); err == nil {
		return errors.New("output already exists; refusing overwrite")
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(dest), 0755); err != nil {
		return err
	}
	// Recheck after parent creation and publish through the resolved path.
	dest, err = resolveOutputOutsideSource(root, dest)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dest), ".sf-master-index-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err = tmp.Close(); err != nil {
		return err
	}
	// Match native-stage's no-clobber publication: the completed temporary file
	// becomes visible only if the destination does not exist. No overwrite fallback.
	if err = os.Link(tmp.Name(), dest); err != nil {
		return fmt.Errorf("index publish refused (no overwrite): %w", err)
	}
	return nil
}

func main() {
	root := flag.String("source", "", "source tree containing user/mods and data")
	decl := flag.String("ledger", "", "explicit per-file owner-authored source classifications")
	out := flag.String("out", "", "new admission JSON path outside source root")
	flag.Parse()
	if flag.NArg() != 0 || *root == "" || *decl == "" || *out == "" {
		fmt.Fprintln(os.Stderr, "-source -ledger -out required")
		os.Exit(2)
	}
	o, e := filepath.Abs(*out)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	s, e := filepath.Abs(*root)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	if rel, e := filepath.Rel(s, o); e == nil && (rel == "." || (!strings.HasPrefix(rel, ".."+string(filepath.Separator)) && rel != "..")) {
		fmt.Fprintln(os.Stderr, "output must be outside source tree")
		os.Exit(1)
	}
	r, e := loadIndex(*decl)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	a, e := buildIndex(*root, r)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	b, e := json.MarshalIndent(a, "", "  ")
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	b = append(b, '\n')
	e = publishIndex(s, o, b)
	if e != nil {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
	fmt.Printf("indexed %d explicitly owner-classified source files; native runtime NOT_RUN\n", len(a.Files))
}
