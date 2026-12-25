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
func toolName(program string) string {
	if program == "" {
		return "local-project-packer"
	}
	return filepath.Base(program)
}

func printHelp(w io.Writer, program string) {
	name := toolName(program)
	fmt.Fprintf(w, `Local project packer — offline file transport

Start with these three steps:
  %s pack <source-folder> <new-archive.zip>
  %s verify <archive.zip>
  %s unpack <archive.zip> <new-folder>

The archive stays on this device. The packer does not upload files or execute
their contents. The archive must be outside the source folder; unpack needs a
folder that does not already exist.

For details, run: %s help <command> (pack, verify, unpack, or limits)
`, name, name, name, name)
}

func printCommandHelp(w io.Writer, program, command string) bool {
	name := toolName(program)
	switch command {
	case "pack":
		fmt.Fprintf(w, `Usage: %s pack <source-folder> <new-archive.zip>

Copies regular files from the source folder into a ZIP with a SHA-256 manifest.
The output archive must be new and outside the source folder. The source is not
modified. Run %s verify <new-archive.zip> before sharing or restoring it.
`, name, name)
	case "verify":
		fmt.Fprintf(w, `Usage: %s verify <archive.zip>

Checks the package format, file list, sizes, safe paths, and SHA-256 hashes.
This command does not extract files or change the archive.
`, name)
	case "unpack":
		fmt.Fprintf(w, `Usage: %s unpack <archive.zip> <new-folder>

Verifies every listed file while extracting it. The destination folder must not
already exist. Files are created with private permissions; existing files are
never replaced.
`, name)
	case "limits":
		fmt.Fprintln(w, `Package limits and refused content

- Up to 100,000 files and 16 GiB of file data.
- Git metadata, symbolic links, special files, unsafe paths, and path collisions
  are refused. Empty directories are not preserved.
- Review the source folder for private or unwanted files before packing. Keep a
  separate backup. This tool does not upload or execute file contents.`)
	default:
		return false
	}
	return true
}

func printUsageError(w io.Writer, program, message, usage string) int {
	fmt.Fprintln(w, message)
	fmt.Fprintf(w, "Usage: %s %s\n", toolName(program), usage)
	fmt.Fprintf(w, "Run '%s help' for the three-step workflow.\n", toolName(program))
	return 2
}

func run(program string, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" || args[0] == "--help" {
		if len(args) > 1 {
			topic := args[len(args)-1]
			if printCommandHelp(stdout, program, topic) {
				return 0
			}
			fmt.Fprintf(stderr, "unknown help topic %q\n", topic)
			printHelp(stderr, program)
			return 2
		}
		printHelp(stdout, program)
		return 0
	}
	if len(args) == 2 && (args[1] == "-h" || args[1] == "--help") {
		if printCommandHelp(stdout, program, args[0]) {
			return 0
		}
		fmt.Fprintf(stderr, "unknown command %q\n", args[0])
		printHelp(stderr, program)
		return 2
	}

	var err error
	switch args[0] {
	case "pack":
		if len(args) != 3 {
			return printUsageError(stderr, program, "pack needs a source folder and a new archive", "pack <source-folder> <new-archive.zip>")
		}
		err = pack(args[1], args[2])
	case "verify":
		if len(args) != 2 {
			return printUsageError(stderr, program, "verify needs one archive", "verify <archive.zip>")
		}
		err = verify(args[1], "")
	case "unpack":
		if len(args) != 3 {
			return printUsageError(stderr, program, "unpack needs an archive and a new folder", "unpack <archive.zip> <new-folder>")
		}
		err = verify(args[1], args[2])
	default:
		fmt.Fprintf(stderr, "unknown command %q\n", args[0])
		printHelp(stderr, program)
		return 2
	}
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", args[0], err)
		return 1
	}
	return 0
}

func main() {
	os.Exit(run(os.Args[0], os.Args[1:], os.Stdout, os.Stderr))
}
