// GPL-3.0-or-later. Independent synthetic store transactions, no game or real saves.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

namespace OxceNativeSuite
{
    internal static class StoreTransactionProbe
    {
        static string home, work;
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
            catch (Exception ex) { if (ex is IOException || ex is InvalidDataException || ex is ArgumentException || ex is UnauthorizedAccessException) return; throw; }
            throw new Exception("operation unexpectedly accepted");
        }
        static string NewDir(string path) { Directory.CreateDirectory(path); return path; }
        static FileRecord Entry(string dir, string name, byte[] bytes)
        {
            string path = Path.Combine(dir, name);
            File.WriteAllBytes(path, bytes);
            return new FileRecord { path = name, bytes = bytes.Length, sha256 = Store.Hash(path) };
        }
        static FileRecord Sized(string dir, string name, long size)
        {
            using (var stream = File.Create(Path.Combine(dir, name))) stream.SetLength(size);
            return new FileRecord { path = name, bytes = size, sha256 = new string('0', 64) };
        }
        static string Version(string slot)
        {
            return NewDir(Path.Combine(Store.SlotRoot(slot), "versions", "v1"));
        }
        static void Manifest(string slot, string dir, FileRecord[] rows)
        {
            Store.Write(Path.Combine(dir, "manifest.json"), new SaveVersion {
                id = "v1", game_sha256 = Store.GameHash, engine = "stock", files = rows });
            Store.Write(Path.Combine(Store.SlotRoot(slot), "current.json"), new SavePointer { version = "v1" });
        }
        static string Pointer(string slot) { return Path.Combine(Store.SlotRoot(slot), "current.json"); }
        static string Dest(string slot) { return Path.Combine(work, "restore-" + slot); }
        static string Tree(string dir)
        {
            if (!Directory.Exists(dir)) return "<missing>";
            var rows = new List<string>();
            foreach (string d in Directory.GetDirectories(dir, "*", SearchOption.AllDirectories))
                rows.Add("D:" + d.Substring(dir.Length));
            foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                if (Path.GetFileName(f) != ".active.lock") rows.Add("F:" + f.Substring(dir.Length) + ":" + Store.Hash(f));
            rows.Sort(StringComparer.Ordinal); return String.Join("\n", rows);
        }
        static void CleanRestore(string slot, string destination, string expectedTree)
        {
            Require(Tree(destination) == expectedTree, "destination was changed by failed restore");
            Require(!Directory.GetDirectories(Path.GetDirectoryName(destination),
                Path.GetFileName(destination) + ".restore-*").Any(), "restore scratch orphan");
            Require(Store.Current(slot) == "v1", "selected version changed");
        }
        static FileRecord[] Pair(string dir)
        {
            return new[] { Entry(dir, "a.sav", new byte[] {1,2,3}), Entry(dir, "z.sav", new byte[] {4,5,6}) };
        }
        static void RestoreCases()
        {
            Case("fresh-restore", delegate {
                string slot = "fresh"; string dir = Version(slot); var rows = Pair(dir); Manifest(slot, dir, rows);
                string dest = Dest(slot);
                Require(Store.Restore(slot, dest) == "v1", "version");
                foreach (var row in rows) Require(Store.Hash(Path.Combine(dest,row.path)) == row.sha256, "bytes");
            });
            Case("empty-restore", delegate {
                string slot = "empty"; string dir = Version(slot); var rows = Pair(dir); Manifest(slot, dir, rows);
                string dest = NewDir(Dest(slot));
                Require(Store.Restore(slot, dest) == "v1", "version");
                Require(Directory.GetFiles(dest).Length == 2, "file count");
            });
            Case("no-current", delegate {
                string dest = Dest("none");
                Require(Store.Restore("none", dest) == null && Directory.Exists(dest) && !Directory.GetFileSystemEntries(dest).Any(), "new empty workspace");
            });
            Case("aggregate-budget", delegate {
                string slot = "aggregate"; string dir = Version(slot);
                var rows = new List<FileRecord>();
                for (int i=0; i<5; i++) rows.Add(Sized(dir, "file"+i+".sav", 52L*1024*1024));
                Manifest(slot, dir, rows.ToArray()); string dest = NewDir(Dest(slot));
                Refuse(delegate { Store.Restore(slot, dest); }); CleanRestore(slot, dest, "");
            });
            Case("length-mismatch", delegate {
                string slot = "length"; string dir = Version(slot); var rows = Pair(dir);
                rows[1].bytes++; Manifest(slot, dir, rows); string dest = NewDir(Dest(slot));
                Refuse(delegate { Store.Restore(slot, dest); }); CleanRestore(slot, dest, "");
            });
            Case("digest-failure-no-partial", delegate {
                string slot = "digest"; string dir = Version(slot); var rows = Pair(dir);
                Manifest(slot, dir, rows); File.WriteAllBytes(Path.Combine(dir,"z.sav"),new byte[]{7,8,9});
                string dest = Dest(slot);
                Refuse(delegate { Store.Restore(slot, dest); }); CleanRestore(slot, dest, "<missing>");
            });
            Case("locked-source-no-partial", delegate {
                string slot = "locked"; string dir = Version(slot); var rows = Pair(dir); Manifest(slot, dir, rows);
                string dest = NewDir(Dest(slot));
                using (var locked = new FileStream(Path.Combine(dir,"z.sav"),FileMode.Open,FileAccess.Read,FileShare.None))
                    Refuse(delegate { Store.Restore(slot, dest); });
                CleanRestore(slot, dest, "");
            });
            Case("retry-after-digest-failure", delegate {
                string slot = "retry"; string dir = Version(slot); var rows = Pair(dir); Manifest(slot, dir, rows);
                string dest = Dest(slot); File.WriteAllBytes(Path.Combine(dir,"z.sav"),new byte[]{7,8,9});
                Refuse(delegate { Store.Restore(slot, dest); });
                File.WriteAllBytes(Path.Combine(dir,"z.sav"),new byte[]{4,5,6});
                Require(Store.Restore(slot, dest) == "v1", "retry failed");
                foreach(var row in rows) Require(Store.Hash(Path.Combine(dest,row.path)) == row.sha256, "retry bytes");
            });
            Case("nonempty-destination-preserved", delegate {
                string slot = "existing"; string dir = Version(slot); var rows = Pair(dir); Manifest(slot, dir, rows);
                string dest = NewDir(Dest(slot)); Entry(dest,"sentinel.sav",new byte[]{11,12});
                string before = Tree(dest);
                Refuse(delegate { Store.Restore(slot, dest); }); CleanRestore(slot,dest,before);
            });
        }
        static string Seed(string slot)
        {
            string src = NewDir(Path.Combine(work,"seed-"+slot)); Entry(src,"base.sav",new byte[]{1,3,5});
            using(Store.Lock(slot)) return Store.Commit(slot,src,null,"seed","stock");
        }
        static void FailedCommit(string slot, Action<string,string> act)
        {
            string parent = Seed(slot), root = Store.SlotRoot(slot), before = Tree(root);
            string src = NewDir(Path.Combine(work,"next-"+slot)); Pair(src);
            using(Store.Lock(slot)) act(parent, src);
            Require(Store.Current(slot)==parent, "selected version changed");
            Require(Tree(root)==before, "orphan or prior save mutation after failed commit");
        }
        static void CommitCases()
        {
            Case("commit-roundtrip-history", delegate {
                string slot = "normal"; string parent = Seed(slot);
                string old = Path.Combine(Store.SlotRoot(slot),"versions",parent); string before = Tree(old);
                string src = NewDir(Path.Combine(work,"new-normal")); var rows=Pair(src);
                using(Store.Lock(slot)) {
                    string next=Store.Commit(slot,src,parent,"next","modlab");
                    Require(next!=parent && Store.Current(slot)==next,"pointer not advanced");
                    string dest=NewDir(Dest(slot)); Require(Store.Restore(slot,dest)==next,"restore");
                    foreach(var row in rows) Require(Store.Hash(Path.Combine(dest,row.path))==row.sha256,"bytes");
                }
                Require(Tree(old)==before,"old version modified");
            });
            Case("stale-parent", delegate {
                FailedCommit("stale",delegate(string parent,string src){
                    Refuse(delegate{Store.Commit("stale",src,"stale-parent","next","stock");});
                });
            });
            Case("oversize-no-orphan", delegate {
                FailedCommit("oversize",delegate(string parent,string src){
                    Sized(src,"zz-large.sav",64L*1024*1024+1);
                    Refuse(delegate{Store.Commit("oversize",src,parent,"next","stock");});
                });
            });
            Case("overcount-no-orphan", delegate {
                FailedCommit("overcount",delegate(string parent,string src){
                    for(int i=0;i<99;i++) Entry(src,"extra"+i+".sav",new byte[]{1});
                    Refuse(delegate{Store.Commit("overcount",src,parent,"next","stock");});
                });
            });
            Case("locked-source-no-orphan", delegate {
                FailedCommit("locked",delegate(string parent,string src){
                    using(var locked=new FileStream(Path.Combine(src,"z.sav"),FileMode.Open,FileAccess.Read,FileShare.None))
                        Refuse(delegate{Store.Commit("locked",src,parent,"next","stock");});
                });
            });
            Case("pointer-replace-failure-no-orphan", delegate {
                FailedCommit("pointer",delegate(string parent,string src){
                    using(var locked=new FileStream(Pointer("pointer"),FileMode.Open,FileAccess.Read,FileShare.Read))
                        Refuse(delegate{Store.Commit("pointer",src,parent,"next","stock");});
                });
            });
            Case("no-new-empty-slot", delegate {
                string slot="blank"; string src=NewDir(Path.Combine(work,"blank-input"));
                using(Store.Lock(slot)) {
                    Require(Store.Commit(slot,src,null,"empty","stock")==null,"created empty version");
                    Require(Store.Current(slot)==null,"published empty pointer");
                    string versions=Path.Combine(Store.SlotRoot(slot),"versions");
                    Require(!Directory.Exists(versions)||!Directory.GetDirectories(versions).Any(),"empty orphan");
                }
            });
        }
        static int Main(string[] args)
        {
            work=Path.GetFullPath(args[0]); NewDir(work);
            home=Path.Combine(work,"home"); Store.Home=home; Store.CheckHome();
            if(args[1]=="restore") RestoreCases();
            else if(args[1]=="commit") CommitCases();
            else throw new ArgumentException("unknown leg");
            Console.WriteLine("FAILURES "+failed); return failed==0?0:1;
        }
    }
}
