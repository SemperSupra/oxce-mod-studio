// Local, offline file transport. No network access or game-data interpretation.
package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode"
)

const format = "oxce-local-files/v1"
const maxFiles = 100000
const maxBytes int64 = 16 << 30
const maxManifest = 64 << 20

type record struct {
	Path   string `json:"path"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}
type manifest struct {
	Format string   `json:"format"`
	Files  []record `json:"files"`
}

var reserved = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)`)
var digestPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)

func safeName(name string) error {
	if name == "" || len(name) > 1024 || path.Clean(name) != name || strings.HasPrefix(name, "/") ||
		strings.ContainsAny(name, `\:<>"|?*`) {
		return fmt.Errorf("unsafe path %q", name)
	}
	for _, part := range strings.Split(name, "/") {
		if part == "" || part == "." || part == ".." || strings.EqualFold(part, ".git") ||
			strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") || reserved.MatchString(part) {
			return fmt.Errorf("nonportable path %q", name)
		}
		for _, ch := range part {
			if unicode.IsControl(ch) {
				return fmt.Errorf("control character in path")
			}
		}
	}
	return nil
}
func validateNames(files []record) error {
	if len(files) > maxFiles {
		return errors.New("file count exceeds limit")
	}
	names := make(map[string]bool, len(files))
	var total int64
	for _, f := range files {
		if err := safeName(f.Path); err != nil {
			return err
		}
		key := strings.ToLower(f.Path)
		if names[key] {
			return fmt.Errorf("duplicate path %q", f.Path)
		}
		names[key] = true
		if f.Size < 0 || f.Size > maxBytes-total || !digestPattern.MatchString(f.SHA256) {
			return errors.New("invalid file metadata or byte limit exceeded")
		}
		total += f.Size
	}
	for key := range names {
		for parent := path.Dir(key); parent != "."; parent = path.Dir(parent) {
			if names[parent] {
				return fmt.Errorf("file/directory collision %q", key)
			}
		}
	}
	return nil
}
func pack(root, output string) (result error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return err
	}
	root, err = filepath.EvalSymlinks(root)
	if err != nil {
		return err
	}
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return errors.New("input must be a directory")
	}
	output, err = filepath.Abs(output)
	if err != nil {
		return err
	}
	parent, err := filepath.EvalSymlinks(filepath.Dir(output))
	if err != nil {
		return err
	}
	output = filepath.Join(parent, filepath.Base(output))
	rel, err := filepath.Rel(root, output)
	if err != nil {
		return err
	}
	if rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return errors.New("output must be outside input directory")
	}
	out, err := os.OpenFile(output, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer func() {
		out.Close()
		if result != nil {
			os.Remove(output)
		}
	}()
	zw := zip.NewWriter(out)
	m := manifest{Format: format, Files: []record{}}
	var total int64
	err = filepath.WalkDir(root, func(file string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if file == root {
			return nil
		}
		rel, err := filepath.Rel(root, file)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		if err := safeName(name); err != nil {
			return err
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("symbolic link refused: %s", name)
		}
		if entry.IsDir() {
			return nil
		}
		if !entry.Type().IsRegular() {
			return fmt.Errorf("special file refused: %s", name)
		}
		if len(m.Files) >= maxFiles {
			return errors.New("file count exceeds limit")
		}
		input, err := os.Open(file)
		if err != nil {
			return err
		}
		defer input.Close()
		st, err := input.Stat()
		if err != nil {
			return err
		}
		link, err := os.Lstat(file)
		if err != nil || !link.Mode().IsRegular() || !os.SameFile(st, link) {
			return fmt.Errorf("file changed or is a link: %s", name)
		}
		if !st.Mode().IsRegular() || st.Size() < 0 || st.Size() > maxBytes-total {
			return errors.New("byte limit exceeded")
		}
		dst, err := zw.Create("files/" + name)
		if err != nil {
			return err
		}
		h := sha256.New()
		n, err := io.Copy(io.MultiWriter(dst, h), io.LimitReader(input, st.Size()+1))
		if err != nil {
			return err
		}
		if n != st.Size() {
			return fmt.Errorf("file changed while reading: %s", name)
		}
		total += n
		m.Files = append(m.Files, record{name, n, hex.EncodeToString(h.Sum(nil))})
		return nil
	})
	if err != nil {
		return err
	}
	sort.Slice(m.Files, func(i, j int) bool { return m.Files[i].Path < m.Files[j].Path })
	if err := validateNames(m.Files); err != nil {
		return err
	}
	data, err := json.Marshal(m)
	if err != nil {
		return err
	}
	if len(data) > maxManifest {
		return errors.New("manifest exceeds limit")
	}
	dst, err := zw.Create("manifest.json")
	if err != nil {
		return err
	}
	if _, err = dst.Write(data); err != nil {
		return err
	}
	if err = zw.Close(); err != nil {
		return err
	}
	return out.Close()
}
func readArchive(z *zip.Reader) (manifest, map[string]*zip.File, error) {
	var m manifest
	if len(z.File) > maxFiles+1 {
		return m, nil, errors.New("archive entry count exceeds limit")
	}
	entries := map[string]*zip.File{}
	for _, f := range z.File {
		if _, ok := entries[f.Name]; ok {
			return m, nil, errors.New("duplicate archive entry")
		}
		if !f.Mode().IsRegular() {
			return m, nil, errors.New("nonregular archive entry")
		}
		entries[f.Name] = f
	}
	mf := entries["manifest.json"]
	if mf == nil || mf.UncompressedSize64 > maxManifest {
		return m, nil, errors.New("missing or oversized manifest")
	}
	r, err := mf.Open()
	if err != nil {
		return m, nil, err
	}
	data, err := io.ReadAll(io.LimitReader(r, maxManifest+1))
	r.Close()
	if err != nil || len(data) > maxManifest {
		return m, nil, errors.New("invalid manifest")
	}
	if err = json.Unmarshal(data, &m); err != nil || m.Format != format {
		return m, nil, errors.New("unsupported manifest")
	}
	if err = validateNames(m.Files); err != nil {
		return m, nil, err
	}
	if len(entries) != len(m.Files)+1 {
		return m, nil, errors.New("unexpected archive entries")
	}
	for _, f := range m.Files {
		entry := entries["files/"+f.Path]
		if entry == nil || entry.UncompressedSize64 != uint64(f.Size) {
			return m, nil, fmt.Errorf("missing or wrong size: %s", f.Path)
		}
	}
	return m, entries, nil
}
func verify(archive string, destination string) (result error) {
	z, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer z.Close()
	m, entries, err := readArchive(&z.Reader)
	if err != nil {
		return err
	}
	if destination != "" {
		if err := os.Mkdir(destination, 0700); err != nil {
			return fmt.Errorf("destination must be a new directory: %w", err)
		}
		defer func() {
			if result != nil {
				os.RemoveAll(destination)
			}
		}()
	}
	for _, f := range m.Files {
		src, err := entries["files/"+f.Path].Open()
		if err != nil {
			return err
		}
		h := sha256.New()
		var target *os.File
		writer := io.Writer(h)
		if destination != "" {
			name := filepath.Join(destination, filepath.FromSlash(f.Path))
			if err = os.MkdirAll(filepath.Dir(name), 0700); err == nil {
				target, err = os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
			}
			if err != nil {
				src.Close()
				return err
			}
			writer = io.MultiWriter(h, target)
		}
		n, copyErr := io.Copy(writer, io.LimitReader(src, f.Size+1))
		closeErr := src.Close()
		if target != nil {
			if e := target.Close(); copyErr == nil {
				copyErr = e
			}
		}
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
		if n != f.Size || hex.EncodeToString(h.Sum(nil)) != f.SHA256 {
			return fmt.Errorf("integrity mismatch: %s", f.Path)
		}
	}
	fmt.Printf("Verified %d files\n", len(m.Files))
	return nil
}
func main() {
	if len(os.Args) < 3 {
		fmt.Fprintln(os.Stderr, "usage: packer pack DIRECTORY ARCHIVE.zip | verify ARCHIVE.zip | unpack ARCHIVE.zip NEW_DIRECTORY")
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "pack":
		if len(os.Args) != 4 {
			err = errors.New("pack requires directory and new archive")
		} else {
			err = pack(os.Args[2], os.Args[3])
		}
	case "verify":
		if len(os.Args) != 3 {
			err = errors.New("verify requires archive")
		} else {
			err = verify(os.Args[2], "")
		}
	case "unpack":
		if len(os.Args) != 4 {
			err = errors.New("unpack requires archive and new directory")
		} else {
			err = verify(os.Args[2], os.Args[3])
		}
	default:
		err = errors.New("unknown command")
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
