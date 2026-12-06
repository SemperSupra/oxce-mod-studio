"""Independent exact-source Windows native store transaction experiments."""
import difflib
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import qualify

HERE=Path(__file__).resolve().parent
BASE_BLOB="aacf8e18093a4ccecd97eb0f8f8c321e77ec3cb5"
R1_BLOB="28b385323a52d33fd75cc398eaa9180d96af23f3"

def git_blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()

def restore(s):
    s=qualify.one(s, '''            Directory.CreateDirectory(destination); string current = Current(slot);
            if (current == null) return null;''',
'''            destination = Path.GetFullPath(destination); NoLink(destination);
            if (File.Exists(destination) || (Directory.Exists(destination) && Directory.GetFileSystemEntries(destination).Length != 0))
                throw new IOException("Restore requires a fresh or empty destination.");
            string current = Current(slot);
            if (current == null) { Directory.CreateDirectory(destination); return null; }''')
    return qualify.one(s, '''            foreach (FileRecord file in version.files)
                CheckedCopy(Below(root, file.path), Below(destination, file.path), file);
            return current;''',
'''            // The caller holds the selected-slot lock. Stage on the destination
            // volume and expose the directory only after every byte is verified.
            string pending = destination + ".restore-" + Guid.NewGuid().ToString("N");
            bool removedEmpty = false;
            try
            {
                Directory.CreateDirectory(pending);
                foreach (FileRecord file in version.files)
                    CheckedCopy(Below(root, file.path), Below(pending, file.path), file);
                if (Directory.Exists(destination))
                {
                    Directory.Delete(destination, false);
                    removedEmpty = true;
                }
                Directory.Move(pending, destination);
                return current;
            }
            catch (Exception failure)
            {
                try
                {
                    if (Directory.Exists(pending)) Directory.Delete(pending, true);
                }
                catch (Exception cleanup) { failure.Data["restoreScratchCleanup"] = cleanup.Message; }
                try
                {
                    if (removedEmpty && !Directory.Exists(destination) && !File.Exists(destination))
                        Directory.CreateDirectory(destination);
                }
                catch (Exception cleanup) { failure.Data["restoreDestinationCleanup"] = cleanup.Message; }
                throw;
            }''')

def commit(s):
    start=s.index('        public static string Commit(string slot,')
    end=s.index('        public static string Import(string slot,',start)
    return s[:start]+'''        public static string Commit(string slot, string source, string parent, string origin, string variant)
        {
            if (Current(slot) != parent) throw new IOException("Save version changed unexpectedly. The runtime files were retained for recovery.");
            NoLink(source);
            var entries = new List<FileRecord>(); long total = 0;
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string file in Directory.GetFiles(source).OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
            {
                string name = Path.GetFileName(file); string ext = Path.GetExtension(name).ToLowerInvariant();
                if (ext != ".sav" && ext != ".asav") continue;
                SaveName(name); NoLink(file);
                long size = new FileInfo(file).Length; total += size;
                if (!names.Add(name) || size > 64L * 1024 * 1024 || total > 256L * 1024 * 1024 || entries.Count >= 100)
                    throw new IOException("Save snapshot exceeds the supported size or name constraints; runtime files remain available.");
                entries.Add(new FileRecord { path = name, sha256 = Hash(file), bytes = size });
            }
            if (entries.Count == 0 && parent == null) return null;
            string id = Stamp(), versions = Path.Combine(SlotRoot(slot), "versions");
            NoLink(versions);
            string root = Path.Combine(versions, id);
            string pointer = Path.Combine(SlotRoot(slot), "current.json"), pending = pointer + "." + id;
            if (Directory.Exists(root) || File.Exists(root) || Directory.Exists(pending) || File.Exists(pending))
                throw new IOException("Unexpected existing candidate transaction.");
            try
            {
                Directory.CreateDirectory(root);
                foreach (FileRecord entry in entries)
                    CheckedCopy(Below(source, entry.path), Below(root, entry.path), entry);
                var manifest = new SaveVersion { id = id, parent = parent, origin = origin, engine = variant, game_sha256 = GameHash, files = entries.ToArray() };
                Write(Path.Combine(root, "manifest.json"), manifest);
                if (Current(slot) != parent) throw new IOException("Save version changed during preparation.");
                Write(pending, new SavePointer { version = id });
                if (File.Exists(pointer)) File.Replace(pending, pointer, null); else File.Move(pending, pointer);
                return id;
            }
            catch (Exception failure)
            {
                // A failed/uncertain publication must not erase a selected version.
                // Keep the candidate if reading the pointer is itself inconclusive.
                try
                {
                    if (Current(slot) != id && Directory.Exists(root)) Directory.Delete(root, true);
                }
                catch (Exception cleanup) { failure.Data["saveVersionCleanup"] = cleanup.Message; }
                try
                {
                    if (File.Exists(pending)) File.Delete(pending);
                }
                catch (Exception cleanup) { failure.Data["savePointerCleanup"] = cleanup.Message; }
                throw;
            }
        }
'''+s[end:]

def main():
    work=Path(sys.argv[1]).resolve(); work.mkdir()
    leg=sys.argv[2]
    raw=(HERE/"Launcher.cs").read_bytes()
    if git_blob(raw)!=BASE_BLOB or git_blob((HERE/"qualify.py").read_bytes())!=R1_BLOB:
        raise ValueError("unexpected baseline identity")
    baseline=qualify.candidate(raw.decode("utf-8"))
    proposal={"restore":restore,"commit":commit}[leg](baseline)
    (work/"proposed.patch").write_text("".join(difflib.unified_diff(
        baseline.splitlines(keepends=True),proposal.splitlines(keepends=True),
        fromfile="r1/Launcher.cs",tofile="r2-"+leg+"/Launcher.cs")),encoding="utf-8")
    csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    results={}
    for label, src in [("r1",baseline),("r2",proposal)]:
        folder=work/label; folder.mkdir()
        source=folder/"Launcher.cs"; source.write_bytes(src.encode("utf-8")); exe=folder/"probe.exe"
        build=subprocess.run([str(csc),"/nologo","/target:exe","/platform:x64",
            "/main:OxceNativeSuite.StoreTransactionProbe","/reference:System.dll",
            "/reference:System.Core.dll","/reference:System.Drawing.dll",
            "/reference:System.Windows.Forms.dll","/reference:System.Web.Extensions.dll",
            "/out:"+str(exe),str(source),str(HERE/"StoreTransactionProbe.cs")],
            capture_output=True,text=True)
        (work/(label+"-compile.log")).write_text(build.stdout+build.stderr,encoding="utf-8")
        if build.returncode: raise RuntimeError(label+" compile failed: "+build.stdout+build.stderr)
        run=subprocess.run([str(exe),str(work/(label+"-fixtures")),leg],capture_output=True,text=True,timeout=180)
        (work/(label+"-probe.log")).write_text(run.stdout+run.stderr,encoding="utf-8")
        print(label+"\n"+run.stdout)
        results[label]={"exit":run.returncode,
            "pass":[line.split()[1] for line in run.stdout.splitlines() if line.startswith("PASS ")],
            "fail":[line.split()[1] for line in run.stdout.splitlines() if line.startswith("FAIL ")],
            "source_sha256":hashlib.sha256(source.read_bytes()).hexdigest(),
            "binary_sha256":hashlib.sha256(exe.read_bytes()).hexdigest()}
    expected={
        "restore":({"fresh-restore","empty-restore","no-current","aggregate-budget","length-mismatch"},
            {"digest-failure-no-partial","locked-source-no-partial","retry-after-digest-failure","nonempty-destination-preserved"}),
        "commit":({"commit-roundtrip-history","stale-parent","no-new-empty-slot"},
            {"oversize-no-orphan","overcount-no-orphan","locked-source-no-orphan","pointer-replace-failure-no-orphan"})}
    good,red=expected[leg]
    (work/"receipt.json").write_text(json.dumps({"scope":"isolated native Store API transaction fixture",
        "leg":leg,"original_git_blob":BASE_BLOB,"r1_generator_blob":R1_BLOB,
        "results":results,"actual_engine":"NOT_RUN","release":"NOT_QUALIFIED"},indent=2),encoding="utf-8")
    if set(results["r1"]["pass"])!=good or set(results["r1"]["fail"])!=red:
        raise RuntimeError("baseline differed from prediction; retain actual observations")
    if results["r2"]["exit"] or results["r2"]["fail"] or set(results["r2"]["pass"])!=good|red:
        raise RuntimeError("proposed correction did not satisfy controls")

if __name__=="__main__":
    main()
