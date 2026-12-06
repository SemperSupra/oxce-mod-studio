"""Exact-source synthetic differential for the native Windows save store."""
import difflib
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
BASE_BLOB = "aacf8e18093a4ccecd97eb0f8f8c321e77ec3cb5"

def one(s, old, new):
    if s.count(old) != 1:
        raise ValueError("unexpected source seam: " + old[:80])
    return s.replace(old, new)

def candidate(s):
    s = one(s, '        public static string Id(string value)\n',
r'''        static bool WindowsDeviceName(string name)
        {
            string first = name.Split('.')[0].TrimEnd(' ');
            return Regex.IsMatch(first, @"\A(?:CON|PRN|AUX|NUL|COM[1-9\u00B9\u00B2\u00B3]|LPT[1-9\u00B9\u00B2\u00B3]|CONIN\$|CONOUT\$)\z",
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }
        public static string Id(string value)
''')
    s = one(s, 'if (!Regex.IsMatch(value ?? "", "^[a-z0-9][a-z0-9_-]{0,47}$"))',
        r'if (!Regex.IsMatch(value ?? "", @"\A[a-z0-9][a-z0-9_-]{0,47}\z") || WindowsDeviceName(value))')
    s = one(s, '            string version = Read<SavePointer>(pointer).version;',
        '            NoLink(pointer);\n            string version = Read<SavePointer>(pointer).version;')
    s = one(s, '"^[A-Za-z0-9-]{1,80}$"', r'@"\A[A-Za-z0-9-]{1,80}\z"')
    s = one(s, '''            SaveVersion version = Read<SaveVersion>(Path.Combine(root, "manifest.json"));
            if (version.id != current || version.game_sha256 != GameHash) throw new InvalidDataException("Save version belongs to a different game package.");
            foreach (FileRecord file in version.files)
            {
                SaveName(file.path); CheckedCopy(Below(root, file.path), Below(destination, file.path), file);
            }''',
r'''            string manifestPath = Path.Combine(root, "manifest.json"); NoLink(manifestPath);
            SaveVersion version = Read<SaveVersion>(manifestPath);
            if (version == null || version.id != current || version.game_sha256 != GameHash) throw new InvalidDataException("Save version belongs to a different game package.");
            if (version.files == null || version.files.Length > 100) throw new InvalidDataException("Invalid save snapshot count.");
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            long total = 0;
            foreach (FileRecord file in version.files)
            {
                if (file == null) throw new InvalidDataException("Missing save record.");
                SaveName(file.path);
                if (!names.Add(file.path) || file.bytes < 0 || file.bytes > 64L * 1024 * 1024 ||
                    !Regex.IsMatch(file.sha256 ?? "", @"\A[0-9a-f]{64}\z"))
                    throw new InvalidDataException("Invalid or duplicate save record.");
                total += file.bytes;
                if (total > 256L * 1024 * 1024) throw new InvalidDataException("Save snapshot exceeds budget.");
                string source = Below(root, file.path); NoLink(source);
                if (!File.Exists(source) || new FileInfo(source).Length != file.bytes)
                    throw new InvalidDataException("Save snapshot file length differs.");
            }
            foreach (FileRecord file in version.files)
                CheckedCopy(Below(root, file.path), Below(destination, file.path), file);''')
    s = one(s, r'''            if (Path.GetFileName(name) != name || name.Contains("/") || name.Contains("\\") || name.Contains(":"))''',
r'''            if (String.IsNullOrEmpty(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                Path.GetFileName(name) != name || name.Contains("/") || name.Contains("\\") || name.Contains(":") ||
                name.TrimEnd(' ', '.') != name || WindowsDeviceName(name))''')
    return s

def run():
    work = Path(sys.argv[1]).resolve(); work.mkdir()
    raw = (HERE / "Launcher.cs").read_bytes()
    blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    if blob != BASE_BLOB:
        raise ValueError("unexpected baseline Git blob " + blob)
    src = raw.decode("utf-8")
    corrected = candidate(src).encode("utf-8")
    (work / "proposed.patch").write_text("".join(difflib.unified_diff(
        src.splitlines(keepends=True), corrected.decode().splitlines(keepends=True),
        fromfile="a/Launcher.cs", tofile="b/Launcher.cs")), encoding="utf-8")
    csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    results = {}
    for label, data in [("baseline", raw), ("candidate", corrected)]:
        folder = work / label; folder.mkdir()
        source = folder / "Launcher.cs"; source.write_bytes(data)
        exe = folder / "probe.exe"
        build = subprocess.run([str(csc), "/nologo", "/target:exe", "/platform:x64",
            "/main:OxceNativeSuite.StoreContractProbe", "/reference:System.dll",
            "/reference:System.Core.dll", "/reference:System.Drawing.dll",
            "/reference:System.Windows.Forms.dll", "/reference:System.Web.Extensions.dll",
            "/out:" + str(exe), str(source), str(HERE / "StoreContractProbe.cs")],
            capture_output=True, text=True)
        (work / (label + "-compile.log")).write_text(build.stdout + build.stderr, encoding="utf-8")
        if build.returncode:
            raise RuntimeError(label + " compile failed: " + build.stdout + build.stderr)
        run = subprocess.run([str(exe), str(work / (label + "-fixtures"))], capture_output=True, text=True, timeout=120)
        (work / (label + "-probe.log")).write_text(run.stdout + run.stderr, encoding="utf-8")
        print(label + "\n" + run.stdout)
        passed = [line.split()[1] for line in run.stdout.splitlines() if line.startswith("PASS ")]
        failed = [line.split()[1] for line in run.stdout.splitlines() if line.startswith("FAIL ")]
        results[label] = {"exit": run.returncode, "pass": passed, "fail": failed,
            "source_sha256": hashlib.sha256(data).hexdigest(), "probe_sha256": hashlib.sha256(exe.read_bytes()).hexdigest()}
    expected_positive = {"roundtrip", "ordinary-names"}
    expected_red = {"slot-device", "slot-newline", "save-device", "save-device-alias", "pointer-newline",
        "case-alias-before-copy", "count-budget", "file-budget", "bad-hash-before-copy", "bad-path-before-copy"}
    (work / "receipt.json").write_text(json.dumps({"scope": "synthetic native Store API only", "base_blob": blob,
        "results": results, "actual_engine": "NOT_RUN", "release": "NOT_QUALIFIED"}, indent=2), encoding="utf-8")
    if set(results["baseline"]["pass"]) != expected_positive or set(results["baseline"]["fail"]) != expected_red:
        raise RuntimeError("baseline differed from predicted controls; retain observations")
    if results["candidate"]["exit"] or results["candidate"]["fail"] or set(results["candidate"]["pass"]) != expected_positive | expected_red:
        raise RuntimeError("candidate failed one or more controls")

if __name__ == "__main__":
    run()
