package main

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// ruleStrKey finds engine-facing localized identifiers, not arbitrary words.
var ruleStrKey = regexp.MustCompile(`\bSTR_[A-Z0-9_]+\b`)
var langStrKey = regexp.MustCompile(`(?m)^[ \t]+(STR_[A-Z0-9_]+):`)

// missingLanguageKeys checks the currently supported English source language
// against referenced rule identifiers. It makes no claims about native rendering,
// font coverage, German, Thai, or other locales.
func missingLanguageKeys(items map[string][]byte, rulesPaths []string) []string {
	defined := map[string]bool{}
	for _, m := range langStrKey.FindAllStringSubmatch(string(items[mod+"Language/en-US.yml"]), -1) {
		defined[m[1]] = true
	}
	required := map[string]bool{}
	for _, p := range rulesPaths {
		for _, line := range strings.Split(string(items[p]), "\n") {
			// Don't mistake explanatory comments for actual rule references.
			line = strings.SplitN(line, "#", 2)[0]
			for _, key := range ruleStrKey.FindAllString(line, -1) {
				if !defined[key] {
					required[key] = true
				}
			}
		}
	}
	missing := make([]string, 0, len(required))
	for k := range required {
		missing = append(missing, k)
	}
	sort.Strings(missing)
	return missing
}

func TestLanguageMissingKeyAndNegativeComments(t *testing.T) {
	data := map[string][]byte{
		mod + "Language/en-US.yml": []byte("en-US:\n  STR_SF_A: \"A\"\n"),
		mod + "Ruleset/a.rul":      []byte("# STR_SF_IGNORE\nitems:\n - type: STR_SF_A\n - type: STR_SF_B\n - type: STR_SF_B\n"),
	}
	want := []string{"STR_SF_B"}
	got := missingLanguageKeys(data, []string{mod + "Ruleset/a.rul"})
	if len(got) != len(want) || got[0] != want[0] {
		t.Fatalf("got %v want %v", got, want)
	}
	data[mod+"Language/en-US.yml"] = []byte("en-US:\n  STR_SF_A: \"A\"\n  STR_SF_B: \"B\"\n")
	if got := missingLanguageKeys(data, []string{mod + "Ruleset/a.rul"}); len(got) != 0 {
		t.Fatalf("unexpected missing keys %v", got)
	}
}
func TestLanguageActualSourceIfPresent(t *testing.T) {
	// This test is tied to the owning private source branch, never a simulated engine.
	dir := filepath.Join("..", "..", "user", "mods", "signal-frontier")
	b, e := os.ReadFile(filepath.Join(dir, "Language", "en-US.yml"))
	if e != nil {
		t.Fatalf("owner source tree unavailable: %v", e)
	}
	names, e := filepath.Glob(filepath.Join(dir, "Ruleset", "*.rul"))
	if e != nil || len(names) == 0 {
		t.Fatal("missing owner rules")
	}
	files := map[string][]byte{mod + "Language/en-US.yml": b}
	paths := []string{}
	for _, p := range names {
		raw, e := os.ReadFile(p)
		if e != nil {
			t.Fatal(e)
		}
		k := mod + "Ruleset/" + filepath.Base(p)
		files[k] = raw
		paths = append(paths, k)
	}
	if got := missingLanguageKeys(files, paths); len(got) != 0 {
		t.Fatal("undefined localized rules strings: " + strings.Join(got, ","))
	}
}
