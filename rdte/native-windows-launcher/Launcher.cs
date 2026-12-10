// Copyright 2026 SemperSupra contributors. GPL-3.0-or-later.
// .NET Framework 4.8 / C# 5. The engine is an unmodified native child process.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace OxceNativeSuite
{
    public sealed class FileRecord { public string path; public string sha256; public long bytes; }
    public sealed class PackageManifest
    {
        public string format; public string game_sha256; public string engine_upstream;
        public string mission_source_gate; public FileRecord[] files;
    }
    public sealed class SaveVersion
    {
        public string id; public string parent; public string origin; public string game_sha256;
        public string engine; public FileRecord[] files;
    }
    public sealed class SavePointer { public string version; }

    internal static class Store
    {
        public static readonly string Install = Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
        public static string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SemperSupra", "OXCE");
        public const string GameHash = "fd931ffcadefd7ee148541e319c8085c344aa357dfa92e0ec62d18be9d889bf2";
        public const string Status = "Signal Frontier opening chapter — unsigned test build.";
        public const string BuildScope = "OPENING_CHAPTER_RDTE";
        public static string LastRun;

        static bool WindowsDeviceName(string name)
        {
            string first = name.Split('.')[0].TrimEnd(' ');
            return Regex.IsMatch(first, @"\A(?:CON|PRN|AUX|NUL|COM[1-9\u00B9\u00B2\u00B3]|LPT[1-9\u00B9\u00B2\u00B3]|CONIN\$|CONOUT\$)\z",
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        }
        public static string Id(string value)
        {
            if (!Regex.IsMatch(value ?? "", @"\A[a-z0-9][a-z0-9_-]{0,47}\z") || WindowsDeviceName(value))
                throw new InvalidDataException("Use a save name of 1–48 lowercase letters, digits, hyphens or underscores.");
            return value;
        }
        public static string Stamp() { return DateTime.UtcNow.ToString("yyyyMMddTHHmmssfffZ") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8); }
        public static string Hash(string file)
        {
            using (var stream = File.OpenRead(file)) using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
        public static T Read<T>(string file) { return new JavaScriptSerializer().Deserialize<T>(File.ReadAllText(file, Encoding.UTF8)); }
        public static void Write(string file, object value)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            string pending = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            byte[] data = new UTF8Encoding(false).GetBytes(new JavaScriptSerializer().Serialize(value) + "\n");
            using (var stream = new FileStream(pending, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            { stream.Write(data, 0, data.Length); stream.Flush(true); }
            if (File.Exists(file)) File.Replace(pending, file, null); else File.Move(pending, file);
        }
        public static string Below(string root, string relative)
        {
            if (String.IsNullOrEmpty(relative) || relative.Contains(":") || relative.Contains("\\") || Path.IsPathRooted(relative))
                throw new InvalidDataException("Invalid relative file name.");
            string full = Path.GetFullPath(Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar)));
            string prefix = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!full.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("File escapes its directory.");
            return full;
        }
        public static void NoLink(string path)
        {
            for (string p = Path.GetFullPath(path); !String.IsNullOrEmpty(p); p = Path.GetDirectoryName(p))
                if ((File.Exists(p) || Directory.Exists(p)) && (File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("Linked directories are not supported for runtime or save storage: " + p);
        }
        public static void CheckHome()
        {
            Home = Path.GetFullPath(Home);
            string a = Home.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            string b = Install.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (a.StartsWith(b, StringComparison.OrdinalIgnoreCase) || b.StartsWith(a, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Save storage must be outside the installation directory.");
            NoLink(Home); Directory.CreateDirectory(Home);
        }
        public static void CheckedCopy(string source, string destination, FileRecord record)
        {
            NoLink(source); NoLink(destination);
            Directory.CreateDirectory(Path.GetDirectoryName(destination));
            using (var input = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var hash = SHA256.Create())
            {
                byte[] buffer = new byte[65536]; int count; long total = 0;
                while ((count = input.Read(buffer, 0, buffer.Length)) != 0)
                { hash.TransformBlock(buffer, 0, count, buffer, 0); output.Write(buffer, 0, count); total += count; }
                hash.TransformFinalBlock(new byte[0], 0, 0);
                string actual = BitConverter.ToString(hash.Hash).Replace("-", "").ToLowerInvariant();
                if (total != record.bytes || actual != record.sha256) throw new InvalidDataException("File changed or is damaged: " + record.path);
                output.Flush(true);
            }
        }
        public static PackageManifest VerifyPackage()
        {
            PackageManifest manifest = Read<PackageManifest>(Path.Combine(Install, "package-manifest.json"));
            if (manifest.format != "oxce/native-suite/v1" || manifest.game_sha256 != GameHash || manifest.mission_source_gate != BuildScope)
                throw new InvalidDataException("This launcher requires its matching Signal Frontier package.");
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (FileRecord entry in manifest.files)
            {
                if (!names.Add(entry.path)) throw new InvalidDataException("Duplicate package path.");
                string path = Below(Install, entry.path); NoLink(path);
                if (!File.Exists(path) || new FileInfo(path).Length != entry.bytes || Hash(path) != entry.sha256)
                    throw new InvalidDataException("Package verification failed: " + entry.path);
            }
            foreach (string tree in new[] { "engines", "game" })
                foreach (string file in Directory.GetFiles(Path.Combine(Install, tree), "*", SearchOption.AllDirectories))
                    if (!names.Contains(file.Substring(Install.Length).Replace('\\', '/')))
                        throw new InvalidDataException("Unlisted runtime file: " + file);
            return manifest;
        }
        public static string SlotRoot(string slot) { return Path.Combine(Home, "saves", "signal-frontier", Id(slot)); }
        public static FileStream Lock(string slot)
        {
            string root = SlotRoot(slot); NoLink(root); Directory.CreateDirectory(root);
            try { return new FileStream(Path.Combine(root, ".active.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
            catch (IOException) { throw new IOException("This save is already open in another engine or launcher. Close that game before opening it here."); }
        }
        public static string Current(string slot)
        {
            string pointer = Path.Combine(SlotRoot(slot), "current.json");
            if (!File.Exists(pointer)) return null;
            NoLink(pointer);
            string version = Read<SavePointer>(pointer).version;
            if (!Regex.IsMatch(version ?? "", @"\A[A-Za-z0-9-]{1,80}\z")) throw new InvalidDataException("Invalid save version.");
            return version;
        }
        public static string Restore(string slot, string destination)
        {
            Directory.CreateDirectory(destination); string current = Current(slot);
            if (current == null) return null;
            string root = Path.Combine(SlotRoot(slot), "versions", current); NoLink(root);
            string manifestPath = Path.Combine(root, "manifest.json"); NoLink(manifestPath);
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
                CheckedCopy(Below(root, file.path), Below(destination, file.path), file);
            return current;
        }
        public static void SaveName(string name)
        {
            if (String.IsNullOrEmpty(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                Path.GetFileName(name) != name || name.Contains("/") || name.Contains("\\") || name.Contains(":") ||
                name.TrimEnd(' ', '.') != name || WindowsDeviceName(name)) throw new InvalidDataException("Invalid save filename.");
            string ext = Path.GetExtension(name).ToLowerInvariant();
            if (ext != ".sav" && ext != ".asav") throw new InvalidDataException("Select a native .sav or .asav file.");
        }
        public static string Commit(string slot, string source, string parent, string origin, string variant)
        {
            if (Current(slot) != parent) throw new IOException("Save version changed unexpectedly. The runtime files were retained for recovery.");
            string id = Stamp(); string root = Path.Combine(SlotRoot(slot), "versions", id);
            Directory.CreateDirectory(root); var entries = new List<FileRecord>(); long total = 0;
            foreach (string file in Directory.GetFiles(source).OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
            {
                string name = Path.GetFileName(file); string ext = Path.GetExtension(name).ToLowerInvariant();
                if (ext != ".sav" && ext != ".asav") continue;
                SaveName(name); long size = new FileInfo(file).Length; total += size;
                if (size > 64L * 1024 * 1024 || total > 256L * 1024 * 1024 || entries.Count >= 100)
                    throw new IOException("Save snapshot exceeds the supported size; all runtime files remain available for recovery.");
                var entry = new FileRecord { path = name, sha256 = Hash(file), bytes = size };
                CheckedCopy(file, Path.Combine(root, name), entry); entries.Add(entry);
            }
            if (entries.Count == 0 && parent == null) { Directory.Delete(root); return null; }
            var manifest = new SaveVersion { id = id, parent = parent, origin = origin, engine = variant, game_sha256 = GameHash, files = entries.ToArray() };
            Write(Path.Combine(root, "manifest.json"), manifest);
            string pointer = Path.Combine(SlotRoot(slot), "current.json"), pending = pointer + "." + id;
            Write(pending, new SavePointer { version = id });
            if (File.Exists(pointer)) File.Replace(pending, pointer, null); else File.Move(pending, pointer);
            return id;
        }
        public static string Import(string slot, string file)
        {
            SaveName(Path.GetFileName(file)); CheckHome();
            using (Lock(slot))
            {
                string temp = Path.Combine(Home, "imports", Stamp()); Directory.CreateDirectory(temp);
                string parent = Restore(slot, temp); string target = Path.Combine(temp, Path.GetFileName(file));
                if (File.Exists(target)) File.Delete(target);
                CheckedCopy(file, target, new FileRecord { path = Path.GetFileName(file), bytes = new FileInfo(file).Length, sha256 = Hash(file) });
                string id = Commit(slot, temp, parent, "native-file-import", "unverified-import"); Directory.Delete(temp, true); return id;
            }
        }
        public static Dictionary<string, object> Run(string variant, string slot, string mode, string load, string resultPath)
        {
            if (variant != "stock" && variant != "modlab") throw new ArgumentException("Unknown engine.");
            if (mode != "play" && mode != "validate") throw new ArgumentException("Unknown run mode.");
            if (mode == "validate" && variant != "modlab") throw new ArgumentException("Ruleset validation requires ModLab.");
            if (!String.IsNullOrEmpty(load)) SaveName(load);
            Id(slot); CheckHome(); PackageManifest manifest = VerifyPackage();
            using (Lock(slot))
            {
                string run = Path.Combine(Home, "runs", variant, Stamp()); LastRun = run;
                string profile = Path.Combine(run, "profile"), diagnostics = Path.Combine(run, "diagnostics");
                Directory.CreateDirectory(profile); Directory.CreateDirectory(diagnostics);
                foreach (FileRecord entry in manifest.files)
                {
                    string relative = null;
                    if (entry.path.StartsWith("game/data/") || entry.path.StartsWith("game/user/")) relative = entry.path.Substring(5);
                    string prefix = "engines/" + variant + "/data/";
                    if (entry.path.StartsWith(prefix)) relative = "data/" + entry.path.Substring(prefix.Length);
                    if (relative != null) CheckedCopy(Below(Install, entry.path), Below(profile, relative), entry);
                }
                string saves = Path.Combine(profile, "user", "signal-frontier"); string parent = Restore(slot, saves);
                if (!String.IsNullOrEmpty(load) && !File.Exists(Path.Combine(saves, load))) throw new FileNotFoundException("Selected save is not present in this save set.");
                string config = Path.Combine(profile, "config"); Directory.CreateDirectory(config);
                string settings = Path.Combine(Home, "settings", variant, slot, "options.cfg");
                NoLink(settings);
                if (File.Exists(settings)) File.Copy(settings, Path.Combine(config, "options.cfg"));
                else File.WriteAllText(Path.Combine(config, "options.cfg"), "mods:\n  - id: signal-frontier\n    active: true\noptions:\n  playIntro: false\n  displayWidth: 960\n  displayHeight: 600\n  fullscreen: false\n  borderless: false\n  lazyLoadResources: false\n  language: en-US\n", new UTF8Encoding(false));
                foreach (string dir in new[] { "temp", "appdata", "localappdata" }) Directory.CreateDirectory(Path.Combine(profile, dir));
                string exe = Path.Combine(Install, "engines", variant, "OpenXcom.exe");
                string arguments = "-data " + Quote(Path.Combine(profile, "data")) + " -user " + Quote(Path.Combine(profile, "user")) + " -cfg " + Quote(config) + " -master signal-frontier";
                if (!String.IsNullOrEmpty(load)) arguments += " -load " + Quote(load);
                var psi = new ProcessStartInfo(exe, arguments) { WorkingDirectory = profile, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
                psi.EnvironmentVariables.Remove("OXCE_VALIDATE_RULESETS"); psi.EnvironmentVariables.Remove("OXCE_COMPILE_TRACE"); psi.EnvironmentVariables.Remove("OXCE_CORRELATION_ID");
                psi.EnvironmentVariables["SDL_STDIO_REDIRECT"] = "0";
                psi.EnvironmentVariables["APPDATA"] = Path.Combine(profile, "appdata"); psi.EnvironmentVariables["LOCALAPPDATA"] = Path.Combine(profile, "localappdata");
                psi.EnvironmentVariables["TEMP"] = psi.EnvironmentVariables["TMP"] = Path.Combine(profile, "temp");
                string correlation = "native-" + variant + "-" + Path.GetFileName(run);
                if (variant == "modlab") { psi.EnvironmentVariables["OXCE_COMPILE_TRACE"] = Path.Combine(diagnostics, "compile-trace.jsonl"); psi.EnvironmentVariables["OXCE_CORRELATION_ID"] = correlation; }
                if (mode == "validate") psi.EnvironmentVariables["OXCE_VALIDATE_RULESETS"] = "1";
                var receipt = new Dictionary<string, object> { { "format", "oxce/native-session/v1" }, { "run", run }, { "profile", profile }, { "diagnostics", diagnostics }, { "variant", variant }, { "slot", slot }, { "mode", mode }, { "game_sha256", GameHash }, { "mission_source_gate", BuildScope }, { "engine_sha256", Hash(exe) }, { "arguments", arguments }, { "parent_save_version", parent }, { "correlation_id", correlation }, { "status", "starting" } };
                Write(Path.Combine(diagnostics, "session.json"), receipt);
                int exit;
                using (var job = new ChildJob()) using (var process = new Process { StartInfo = psi })
                {
                    process.Start(); job.Assign(process);
                    var stdout = process.StandardOutput.ReadToEndAsync(); var stderr = process.StandardError.ReadToEndAsync();
                    receipt["pid"] = process.Id; receipt["status"] = "running"; Write(Path.Combine(diagnostics, "session.json"), receipt);
                    if (resultPath != null) Write(resultPath, receipt);
                    if (mode == "validate" && !process.WaitForExit(120000)) { process.Kill(); process.WaitForExit(); throw new TimeoutException("Ruleset validation timed out; diagnostics were retained."); }
                    process.WaitForExit(); exit = process.ExitCode;
                    File.WriteAllText(Path.Combine(diagnostics, "stdout.log"), stdout.Result, new UTF8Encoding(false));
                    File.WriteAllText(Path.Combine(diagnostics, "stderr.log"), stderr.Result, new UTF8Encoding(false));
                }
                string engineLog = Path.Combine(profile, "user", "openxcom.log");
                if (File.Exists(engineLog)) File.Copy(engineLog, Path.Combine(diagnostics, "openxcom.log"));
                string[] engineLines = File.Exists(engineLog) ? File.ReadAllLines(engineLog) : new string[0];
                int warnings = engineLines.Count(x => x.Contains("[WARN]") || x.Contains("[WARNING]"));
                int errors = engineLines.Count(x => x.Contains("[ERROR]") || x.Contains("[FATAL]"));
                receipt["exit_code"] = exit; receipt["engine_warning_error_lines"] = warnings + errors;
                receipt["engine_warning_lines"] = warnings; receipt["engine_error_fatal_lines"] = errors;
                receipt["status"] = exit == 0 ? "exited" : "engine-failed";
                if (exit == 0 && mode == "play")
                {
                    receipt["save_version"] = Commit(slot, saves, parent, correlation, variant);
                    NoLink(settings);
                    Directory.CreateDirectory(Path.GetDirectoryName(settings)); File.Copy(Path.Combine(config, "options.cfg"), settings, true);
                }
                if (exit == 0 && mode == "validate")
                {
                    string text = File.ReadAllText(Path.Combine(diagnostics, "stdout.log"));
                    string[] lines = File.ReadAllLines(Path.Combine(diagnostics, "compile-trace.jsonl"));
                    bool end = false; long expected = 0;
                    foreach (string line in lines)
                    {
                        var row = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(line); expected++;
                        if (Convert.ToInt64(row["sequence"]) != expected || Convert.ToString(row["correlation_id"]) != correlation) throw new InvalidDataException("Incomplete observer trace.");
                        if (Convert.ToString(row["kind"]) == "phase-end" && Convert.ToString(row["phase"]) == "validate-rulesets" && Convert.ToString(row["outcome"]) == "success") end = true;
                    }
                    if (!text.Contains("OXCE ruleset validation succeeded.") || !end) throw new InvalidDataException("Native loader did not confirm success.");
                    receipt["native_loader"] = "PASS"; receipt["trace_events"] = expected;
                    receipt["audio_qualification"] = "NOT_TESTED: headless loader may report audio device unopened";
                }
                Write(Path.Combine(diagnostics, "session.json"), receipt); if (resultPath != null) Write(resultPath, receipt);
                if (exit != 0) throw new IOException("Engine exited with code " + exit + ". Runtime saves and diagnostics were retained at " + run);
                return receipt;
            }
        }
        public static string Quote(string value)
        {
            // CommandLineToArgvW quoting, including trailing backslashes and quotes.
            var result = new StringBuilder("\""); int slashes = 0;
            foreach (char c in value) { if (c == '\\') slashes++; else { result.Append('\\', c == '"' ? slashes * 2 + 1 : slashes); result.Append(c); slashes = 0; } }
            result.Append('\\', slashes * 2); return result.Append('"').ToString();
        }
    }

    internal sealed class ChildJob : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)] struct Basic { public long a, b; public uint flags; public UIntPtr min, max; public uint count; public UIntPtr affinity; public uint priority, scheduling; }
        [StructLayout(LayoutKind.Sequential)] struct Counters { public ulong a, b, c, d, e, f; }
        [StructLayout(LayoutKind.Sequential)] struct Extended { public Basic basic; public Counters io; public UIntPtr a, b, c, d; }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int type, ref Extended data, uint length);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        IntPtr handle;
        public ChildJob()
        {
            handle = CreateJobObject(IntPtr.Zero, null); var limits = new Extended(); limits.basic.flags = 0x2000;
            if (handle == IntPtr.Zero || !SetInformationJobObject(handle, 9, ref limits, (uint)Marshal.SizeOf(limits))) { Dispose(); throw new IOException("Could not create an engine lifecycle job."); }
        }
        public void Assign(Process process) { if (!AssignProcessToJobObject(handle, process.Handle) && !process.HasExited) { process.Kill(); throw new IOException("Could not attach the engine lifecycle job."); } }
        public void Dispose() { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
    }

    internal sealed class LauncherForm : Form
    {
        readonly ComboBox slots = new ComboBox(); readonly Label status = new Label(); readonly List<Button> actions = new List<Button>(); bool busy;
        public LauncherForm(string preferred)
        {
            Text = "Signal Frontier · OXCE"; ClientSize = new Size(690, 390); MinimumSize = new Size(650, 400);
            StartPosition = FormStartPosition.CenterScreen; Font = new Font("Segoe UI", 10); AutoScaleMode = AutoScaleMode.Dpi;
            var table = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(22), ColumnCount = 1, RowCount = 7 };
            Controls.Add(table);
            table.Controls.Add(new Label { Text = "Signal Frontier", AutoSize = true, Font = new Font(Font.FontFamily, 21, FontStyle.Bold) });
            table.Controls.Add(new Label { Text = Store.Status, AutoSize = true, ForeColor = Color.FromArgb(125, 70, 0), MaximumSize = new Size(640, 0), Margin = new Padding(0, 9, 0, 18) });
            var row = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill };
            row.Controls.Add(new Label { Text = "Shared save set", AutoSize = true, Margin = new Padding(0, 6, 12, 0) });
            slots.Width = 290; slots.Text = "frontier"; row.Controls.Add(slots); table.Controls.Add(row);
            var play = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 16, 0, 4) };
            Add(play, "Play opening chapter", delegate { Launch("stock", "play"); });
            Add(play, "Open in ModLab", delegate { Launch("modlab", "play"); });
            Add(play, "Validate rulesets", delegate { Launch("modlab", "validate"); }); table.Controls.Add(play);
            var files = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill };
            Add(files, "Import native save…", delegate { ImportSave(); });
            Add(files, "Save history", delegate { Open(Store.SlotRoot(slots.Text)); });
            Add(files, "Diagnostics", delegate { Open(Store.LastRun ?? Path.Combine(Store.Home, "runs")); }); table.Controls.Add(files);
            table.Controls.Add(new Label { Text = "Stock and ModLab use the selected save set. Saves are copied into a fresh session and versioned when the game closes normally. Close the game before switching engines.", AutoSize = true, MaximumSize = new Size(630, 0), Margin = new Padding(0, 14, 0, 10) });
            status.AutoSize = true; status.MaximumSize = new Size(630, 0); status.Text = "Ready. Create a new game or load a save in the engine."; table.Controls.Add(status);
            AcceptButton = actions[preferred == "modlab" ? 1 : 0];
            RefreshSlots(); FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) { e.Cancel = true; status.Text = "Close the game window first so its saves can be preserved."; } };
        }
        void Add(FlowLayoutPanel row, string text, Action action)
        {
            var button = new Button { Text = text, AutoSize = true, Padding = new Padding(9, 6, 9, 6), Margin = new Padding(0, 0, 8, 8) };
            button.Click += delegate { try { action(); } catch (Exception ex) { MessageBox.Show(this, ex.Message, "Signal Frontier", MessageBoxButtons.OK, MessageBoxIcon.Error); } }; row.Controls.Add(button); actions.Add(button);
        }
        void RefreshSlots()
        {
            string root = Path.Combine(Store.Home, "saves", "signal-frontier"); slots.Items.Clear();
            if (Directory.Exists(root)) foreach (string d in Directory.GetDirectories(root)) slots.Items.Add(Path.GetFileName(d));
        }
        void Open(string path) { Directory.CreateDirectory(path); Process.Start(new ProcessStartInfo("explorer.exe", Store.Quote(path)) { UseShellExecute = true }); }
        void ImportSave()
        {
            using (var dialog = new OpenFileDialog { Filter = "OXCE native saves (*.sav;*.asav)|*.sav;*.asav", Multiselect = false })
                if (dialog.ShowDialog(this) == DialogResult.OK) { Store.Import(slots.Text, dialog.FileName); RefreshSlots(); status.Text = "Native save imported without changing its bytes. Load it in either engine."; }
        }
        async void Launch(string variant, string mode)
        {
            string slot = slots.Text;
            try
            {
                busy = true; actions.ForEach(x => x.Enabled = false); slots.Enabled = false;
                status.Text = mode == "play" ? "Opening the engine. Close its window to return here." : "Checking the rulesets with ModLab…";
                Dictionary<string, object> receipt = await Task.Run(() => Store.Run(variant, slot, mode, null, null));
                status.Text = mode == "play" ? "Game closed. Native save history and diagnostics are preserved." : "Ruleset loading completed. Open Diagnostics for the trace and audio-device qualification.";
                RefreshSlots();
            }
            catch (Exception ex) { status.Text = ex.Message; MessageBox.Show(this, ex.Message, "Signal Frontier", MessageBoxButtons.OK, MessageBoxIcon.Error); }
            finally { busy = false; actions.ForEach(x => x.Enabled = true); slots.Enabled = true; }
        }
    }
    internal static class Program
    {
        [STAThread] static int Main(string[] args)
        {
            var options = new Dictionary<string, string>(StringComparer.Ordinal);
            try
            {
                for (int i = 0; i < args.Length; i += 2) { if (!args[i].StartsWith("--") || i + 1 == args.Length) throw new ArgumentException("Arguments require --name value pairs."); options.Add(args[i], args[i + 1]); }
                string value; if (options.TryGetValue("--data-home", out value)) Store.Home = value; Store.CheckHome();
                if (args.Length == 0 || !options.ContainsKey("--mode")) { Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Application.Run(new LauncherForm(options.ContainsKey("--variant") ? options["--variant"] : "stock")); return 0; }
                string slot = options.ContainsKey("--slot") ? options["--slot"] : "frontier";
                string result = options.ContainsKey("--result") ? Path.GetFullPath(options["--result"]) : null;
                if (options["--mode"] == "import")
                {
                    if (!options.ContainsKey("--file")) throw new ArgumentException("Import requires --file.");
                    string version = Store.Import(slot, options["--file"]); if (result != null) Store.Write(result, new { status = "imported", save_version = version }); return 0;
                }
                Store.Run(options.ContainsKey("--variant") ? options["--variant"] : "stock", slot, options["--mode"], options.ContainsKey("--load") ? options["--load"] : null, result); return 0;
            }
            catch (Exception ex)
            {
                if (options.ContainsKey("--result")) Store.Write(Path.GetFullPath(options["--result"]), new { status = "launcher-failed", error = ex.ToString(), recovery_run = Store.LastRun });
                if (!options.ContainsKey("--mode")) MessageBox.Show(ex.Message, "Signal Frontier", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
