// GPL-3.0-or-later. Synthetic native store controls; no engine or real saves.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace OxceNativeSuite
{
    internal static class StoreContractProbe
    {
        static string root;
        static int failed;
        static void Require(bool ok, string detail) { if (!ok) throw new Exception(detail); }
        static void Case(string name, Action test)
        {
            try { test(); Console.WriteLine("PASS " + name); }
            catch (Exception ex) { failed++; Console.WriteLine("FAIL " + name + " " + ex.GetType().Name + ": " + ex.Message); }
        }
        static void Refuse(Action op)
        {
            try { op(); }
            catch (Exception ex) { if (ex is IOException || ex is InvalidDataException || ex is ArgumentException) return; throw; }
            throw new Exception("operation unexpectedly accepted");
        }
        static string Version(string slot)
        {
            string path = Path.Combine(Store.SlotRoot(slot), "versions", "v1");
            Directory.CreateDirectory(path); return path;
        }
        static FileRecord FileEntry(string dir, string name, long size)
        {
            string path = Path.Combine(dir, name);
            using (var file = File.Create(path)) { file.SetLength(size); }
            return new FileRecord { path = name, bytes = size, sha256 = Store.Hash(path) };
        }
        static void Manifest(string slot, string dir, FileRecord[] records)
        {
            Store.Write(Path.Combine(dir, "manifest.json"), new SaveVersion {
                id = "v1", game_sha256 = Store.GameHash, engine = "stock", files = records });
            Store.Write(Path.Combine(Store.SlotRoot(slot), "current.json"), new SavePointer { version = "v1" });
        }
        static void RefuseRestore(string slot)
        {
            string dest = Path.Combine(root, "restore-" + slot);
            string pointer = Path.Combine(Store.SlotRoot(slot), "current.json");
            string before = Store.Hash(pointer);
            Refuse(delegate { Store.Restore(slot, dest); });
            Require(!Directory.Exists(dest) || !Directory.GetFiles(dest, "*", SearchOption.AllDirectories).Any(), "invalid manifest caused partial restore");
            Require(Store.Hash(pointer) == before, "selected version changed");
        }
        static int Main(string[] args)
        {
            root = Path.GetFullPath(args[0]); Directory.CreateDirectory(root);
            Store.Home = Path.Combine(root, "home"); Store.CheckHome();
            Case("roundtrip", delegate {
                string src = Path.Combine(root, "source"); Directory.CreateDirectory(src);
                var entry = FileEntry(src, "frontier.sav", 41);
                using (Store.Lock("normal")) {
                    string id = Store.Commit("normal", src, null, "fixture", "stock");
                    string dest = Path.Combine(root, "normal-restore");
                    Require(Store.Restore("normal", dest) == id, "version mismatch");
                    Require(Store.Hash(Path.Combine(dest, entry.path)) == entry.sha256, "byte mismatch");
                    Refuse(delegate { using (Store.Lock("normal")) {} });
                }
            });
            Case("ordinary-names", delegate {
                Require(Store.Id("frontier-01") == "frontier-01", "valid slot denied");
                Store.SaveName("Campaign 1.sav"); Store.SaveName("sample.asav");
            });
            Case("slot-device", delegate { Refuse(delegate { Store.Id("con"); }); });
            Case("slot-newline", delegate { Refuse(delegate { Store.Id("frontier\n"); }); });
            Case("save-device", delegate { Refuse(delegate { Store.SaveName("NUL.sav"); }); });
            Case("save-device-alias", delegate { Refuse(delegate { Store.SaveName("COM1.extra.asav"); }); });
            Case("pointer-newline", delegate {
                string slot = "newline";
                Store.Write(Path.Combine(Store.SlotRoot(slot), "current.json"), new SavePointer { version = "v1\n" });
                Refuse(delegate { Store.Current(slot); });
            });
            Case("case-alias-before-copy", delegate {
                string slot = "alias"; string dir = Version(slot);
                var one = FileEntry(dir, "one.sav", 11);
                var two = new FileRecord { path = "ONE.SAV", bytes = one.bytes, sha256 = one.sha256 };
                Manifest(slot, dir, new[] { one, two }); RefuseRestore(slot);
            });
            Case("count-budget", delegate {
                string slot = "count"; string dir = Version(slot);
                var rows = new List<FileRecord>();
                for (int i = 0; i < 101; ++i) rows.Add(FileEntry(dir, "s" + i + ".sav", 1));
                Manifest(slot, dir, rows.ToArray()); RefuseRestore(slot);
            });
            Case("file-budget", delegate {
                string slot = "size"; string dir = Version(slot);
                var entry = FileEntry(dir, "large.sav", 64L * 1024 * 1024 + 1);
                Manifest(slot, dir, new[] { entry }); RefuseRestore(slot);
            });
            Case("bad-hash-before-copy", delegate {
                string slot = "hash"; string dir = Version(slot);
                var first = FileEntry(dir, "one.sav", 1); var second = FileEntry(dir, "two.sav", 2);
                second.sha256 = "not-a-hash";
                Manifest(slot, dir, new[] { first, second }); RefuseRestore(slot);
            });
            Case("bad-path-before-copy", delegate {
                string slot = "path"; string dir = Version(slot);
                var first = FileEntry(dir, "one.sav", 1);
                var second = new FileRecord { path = "../bad.sav", bytes = 1, sha256 = first.sha256 };
                Manifest(slot, dir, new[] { first, second }); RefuseRestore(slot);
            });
            Console.WriteLine("FAILURES " + failed); return failed == 0 ? 0 : 1;
        }
    }
}
