package main

import (
    "fmt"
    "os"
    "path/filepath"
    "regexp"
    "strings"
    "testing"
)

// The authoritative source of these YAML semantics is the pinned OXCE
// Mod::newGame/Base::load code, not this source-shape guard. Native Q4 NOT_RUN.
func normalizedRuleText(src string) string {
    var lines []string
    for _, line := range strings.Split(src, "\n") {
        line = strings.SplitN(line, "#", 2)[0]
        lines = append(lines, strings.TrimRight(line, " \t\r"))
    }
    return strings.Join(lines, "\n")
}
func section(src, name string) string {
    src = normalizedRuleText(src)
    begin := regexp.MustCompile("(?m)^"+regexp.QuoteMeta(name)+":\\s*$").FindStringIndex(src)
    if begin == nil { return "" }
    tail := src[begin[1]:]
    end := regexp.MustCompile("(?m)^[A-Za-z][A-Za-z0-9]*:\\s*").FindStringIndex(tail)
    if end != nil { tail = tail[:end[0]] }
    return tail
}
func requirePattern(s, name, p string) error {
    if !regexp.MustCompile(p).MatchString(s) { return fmt.Errorf("missing %s",name) }
    return nil
}
func rosterSourceContract(core, personnel, strategy string) error {
    b := section(core,"startingBase")
    crafts := section(strategy, "crafts")
    fuelMax := regexp.MustCompile("(?m)^  - type: STR_SF_RESPONDER[ \t]*\n(\n|    [^\n]*\n)*?    fuelMax: ([1-9][0-9]*)[ \t]*$").FindStringSubmatch(crafts)
    if fuelMax == nil {
        return fmt.Errorf("missing positive Responder fuel capacity")
    }
    for _, entry := range [][2]string{
        // This is a fixed source-layout contract, not a YAML parser. Bind all
        // three properties to the lift entry rather than to ready siblings.
        {"ready lift at origin","(?m)^    - type: STR_SF_ACCESS_LIFT[ \t]*\n      x: 0[ \t]*\n      y: 0[ \t]*\n      buildTime: 0[ \t]*$"},
        {"responder","(?m)^    - type: STR_SF_RESPONDER\\s*$"},
        {"craft id","(?m)^      id: 1\\s*$"},
        {"full fuel","(?m)^    - type: STR_SF_RESPONDER[ \t]*\n(\n|      [^\n]*\n)*?      fuel: "+fuelMax[2]+"[ \t]*$"},
        {"no damage","(?m)^      damage: 0\\s*$"},
        {"tools","(?m)^        STR_SF_SURVEY_TOOL: 4\\s*$"},
        {"cells","(?m)^        STR_SF_CELL: 16\\s*$"},
        {"evidence shells","(?m)^    STR_SF_SURVEY_SHELL: 4\\s*$"},
        {"typed soldiers","(?m)^    STR_SF_SURVEYOR: 4\\s*$"},
    } { if e := requirePattern(b,entry[0],entry[1]); e!=nil {return e} }
    for _, entry := range [][3]string{
        {"lift defined",section(core,"facilities"),"(?m)^  - type: STR_SF_ACCESS_LIFT\\s*$"},
        {"lift enabled",section(core,"facilities"),"(?m)^    lift: true\\s*$"},
        {"surveyor defined",section(personnel,"soldiers"),"(?m)^  - type: STR_SF_SURVEYOR\\s*$"},
        {"responder defined",crafts,"(?m)^  - type: STR_SF_RESPONDER\\s*$"},
        {"landing craft",crafts,"(?m)^    allowLanding: true\\s*$"},
        {"capacity four",crafts,"(?m)^    soldiers: 4\\s*$"},
    } {if e:=requirePattern(entry[1],entry[0],entry[2]);e!=nil{return e}}
    return nil
}
func TestOriginalStartingRosterSource(t *testing.T) {
    root:=filepath.Join("..","..","user","mods","signal-frontier","Ruleset")
    files:=map[string]string{}
    for _,n:=range []string{"10-core.rul","20-personnel.rul","30-strategy.rul"} {
       b,e:=os.ReadFile(filepath.Join(root,n));if e!=nil {t.Fatal(e)}
       files[n]=string(b)
    }
    if e:=rosterSourceContract(files["10-core.rul"],files["20-personnel.rul"],files["30-strategy.rul"]); e!=nil {t.Fatal(e)}
}
func TestRosterSourceNegativeControls(t *testing.T) {
    root:=filepath.Join("..","..","user","mods","signal-frontier","Ruleset")
    read:=func(n string)string{b,e:=os.ReadFile(filepath.Join(root,n));if e!=nil {t.Fatal(e)};return string(b)}
    core,personnel,strategy:=read("10-core.rul"),read("20-personnel.rul"),read("30-strategy.rul")
    startingFuel := regexp.MustCompile("(?m)^      fuel: [1-9][0-9]*[ \t]*$").FindString(section(core, "startingBase"))
    if startingFuel == "" {
        t.Fatal("fixture's starting fuel absent")
    }
    for _,tc:=range []struct{name,old,repl string}{
        {"missing craft","- type: STR_SF_RESPONDER","- type: STR_MISSING"},
        {"no fuel",startingFuel,"      fuel: 0"},
        {"fuel does not match capacity",startingFuel,strings.TrimRight(startingFuel, " \t")+"0"},
        {"no soldiers","STR_SF_SURVEYOR: 4","STR_SF_SURVEYOR: 0"},
        {"no ammo","STR_SF_CELL: 16","STR_SF_CELL: 0"},
        {"lift not ready","- type: STR_SF_ACCESS_LIFT\n      x: 0\n      y: 0\n      buildTime: 0","- type: STR_SF_ACCESS_LIFT\n      x: 0\n      y: 0\n      buildTime: 9"},
        {"lift x moved","- type: STR_SF_ACCESS_LIFT\n      x: 0","- type: STR_SF_ACCESS_LIFT\n      x: 9"},
        {"lift y moved","- type: STR_SF_ACCESS_LIFT\n      x: 0\n      y: 0","- type: STR_SF_ACCESS_LIFT\n      x: 0\n      y: 9"},
    } {
       t.Run(tc.name,func(t *testing.T) {
           if !strings.Contains(core,tc.old) {t.Fatal("fixture's old token absent")}
           bad:=strings.Replace(core,tc.old,tc.repl,1)
           if err:=rosterSourceContract(bad,personnel,strategy);err==nil {t.Fatal("negative control incorrectly passed")}
       })
    }
}
