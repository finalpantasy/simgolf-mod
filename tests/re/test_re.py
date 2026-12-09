"""Unit tests for the RE symbol database builder and query tools (task-113).

They build a tiny synthetic database (no game files, no Ghidra) with
tools/re/build_db.py and query it through tools/re/redb.py and the CLI.
Run: python -m unittest tests/re/test_re.py
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RE = os.path.join(ROOT, "tools", "re")
sys.path.insert(0, RE)
import redb  # noqa: E402

PY = sys.executable


def fn(addr, name, size, calls=(), insns=10):
    return {"k": "fn", "addr": "%08x" % addr, "name": name, "src": "DEFAULT", "size": size, "min": "%08x" % addr, "max": "%08x" % (addr + size - 1),
            "sig": "undefined %s()" % name, "conv": "__stdcall", "params": 0, "purge": 0, "noreturn": False, "insns": insns, "icalls": 0,
            "calls": [["%08x" % (addr + 1), "%08x" % c] for c in calls]}


def ref(f, site, to, kind):
    return {"k": "ref", "fn": "%08x" % f, "from": "%08x" % site, "to": "%08x" % to, "kind": kind, "op": 0}


def data(addr, length, label, typ="int", **kw):
    d = {"k": "data", "addr": "%08x" % addr, "label": label, "src": "DEFAULT", "type": typ, "tpath": "/" + typ, "len": length}
    d.update(kw)
    return d


class Fixture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        t = cls.tmp.name
        facts = [
            {"k": "meta", "program": "test.exe", "base": "00400000", "sha256": "00", "md5": "00", "functions": 4, "language": "x86"},
            {"k": "block", "name": ".text", "start": "00401000", "end": "00401fff", "size": 4096, "r": True, "w": False, "x": True, "init": True},
            {"k": "block", "name": ".data", "start": "00570000", "end": "0057ffff", "size": 65536, "r": True, "w": True, "x": False, "init": True},
            fn(0x401000, "FUN_00401000", 40, calls=[0x401100]),
            fn(0x401100, "FUN_00401100", 30),
            fn(0x401200, "FUN_00401200", 50, calls=[0x401100, 0x401000]),
            fn(0x401300, "FUN_00401300", 20),
            data(0x571000, 4, "DAT_00571000"),
            data(0x572000, 0x400, "DAT_00572000", "byte[1024]", elem="byte", count=1024),
            data(0x572008, 4, "DAT_00572008"),
            data(0x573000, 20, "s_Hello_world_00573000", "string", str="Hello world"),
            ref(0x401000, 0x401010, 0x571000, "W"),
            ref(0x401200, 0x401210, 0x571000, "R"),
            ref(0x401200, 0x401214, 0x571000, "W"),
            ref(0x401000, 0x401018, 0x573000, "A"),
            ref(0x401100, 0x401110, 0x572004, "R"),     # +4 into the record array
            ref(0x401200, 0x401220, 0x572008, "W"),     # a field of the second record
            {"k": "dptr", "from": "00574000", "to": "00401300"},
        ]
        with open(os.path.join(t, "facts.jsonl"), "w", encoding="utf8") as f:
            for r in facts:
                f.write(json.dumps(r) + "\n")
        known = os.path.join(t, "known")
        os.makedirs(known)
        with open(os.path.join(known, "functions.tsv"), "w", encoding="utf8", newline="\n") as f:
            f.write("addr\tname\tsubsystem\tpurpose\tevidence\tsig\n")
            f.write("0x00401000\tupdateThing\tgame\tUpdates the thing each tick and bills the player.\ttest\t\n")
        with open(os.path.join(known, "globals.tsv"), "w", encoding="utf8", newline="\n") as f:
            f.write("addr\tname\ttype\tsize\tsubsystem\tmeaning\tevidence\n")
            f.write("0x00571000\tg_money\tint\t4\teconomy\tPlayer cash in hundreds.\ttest\n")
            f.write("0x00572000\tg_things\tthing[64]\t1024\tgame\tThings, 16 bytes each.\ttest\n")
        with open(os.path.join(known, "structs.json"), "w", encoding="utf8", newline="\n") as f:
            json.dump({"thing": {"size": 16, "base": "0x572000", "stride": 16, "count": 64, "global": "g_things", "summary": "A thing.",
                                 "fields": [{"off": "0x00", "size": 4, "type": "int", "name": "id", "meaning": "id"},
                                            {"off": "0x04", "size": 4, "type": "int", "name": "hp", "meaning": "hit points"},
                                            {"off": "0x08", "size": 4, "type": "int", "name": "mana", "meaning": "mana"}]}}, f)
        with open(os.path.join(known, "synonyms.txt"), "w", encoding="utf8", newline="\n") as f:
            f.write("money: cash funds\n")
        empty = os.path.join(t, "empty")
        os.makedirs(empty)
        out = os.path.join(t, "out")
        r = subprocess.run([PY, os.path.join(RE, "build_db.py"), "--facts", os.path.join(t, "facts.jsonl"), "--out", out, "--src", empty,
                            "--translate", empty, "--known", known, "--symbols", os.path.join(t, "none.json"), "--exe-sha256", "ab"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError("build_db failed:\n" + r.stdout + r.stderr)
        cls.db_path = os.path.join(out, "re.sqlite")
        cls.out = out
        cls.db = redb.connect(cls.db_path)

    @classmethod
    def tearDownClass(cls):
        cls.db.close()
        cls.tmp.cleanup()


class TestBuild(Fixture):
    def test_outputs_exist(self):
        for f in ("re.sqlite", "re.json", "COVERAGE.md", "symbols.tsv"):
            self.assertTrue(os.path.getsize(os.path.join(self.out, f)) > 0, f)

    def test_json_dump(self):
        j = json.load(open(os.path.join(self.out, "re.json"), encoding="utf8"))
        self.assertEqual({f["addr"] for f in j["functions"]}, {"00401000", "00401100", "00401200", "00401300"})
        names = {f["addr"]: f["name"] for f in j["functions"]}
        self.assertEqual(names["00401000"], "updateThing")

    def test_symbols_tsv_has_named_things_only(self):
        rows = open(os.path.join(self.out, "symbols.tsv"), encoding="utf8").read().splitlines()
        self.assertTrue(any("g_money" in r for r in rows))
        self.assertTrue(any("updateThing" in r for r in rows))
        self.assertFalse(any("FUN_00401100" in r for r in rows))

    def test_name_source_recorded(self):
        f = self.db.execute("SELECT name, name_source FROM functions WHERE addr=?", (0x401000,)).fetchone()
        self.assertEqual((f["name"], f["name_source"]), ("updateThing", "curated"))
        f = self.db.execute("SELECT name, name_source FROM functions WHERE addr=?", (0x401100,)).fetchone()
        self.assertEqual(f["name_source"], "default")

    def test_coverage_text(self):
        t = open(os.path.join(self.out, "COVERAGE.md"), encoding="utf8").read()
        self.assertIn("## Functions", t)
        self.assertIn("Biggest unknown areas", t)

    def test_rw_split_in_stats(self):
        g = self.db.execute("SELECT nreaders, nwriters, nrefs FROM globals WHERE addr=?", (0x571000,)).fetchone()
        self.assertEqual((g["nreaders"], g["nwriters"], g["nrefs"]), (1, 2, 3))


class TestQueries(Fixture):
    def test_resolve_by_name_hex_and_funname(self):
        self.assertEqual(redb.resolve(self.db, "updateThing")[0]["addr"], 0x401000)
        self.assertEqual(redb.resolve(self.db, "0x401000")[0]["name"], "updateThing")
        self.assertEqual(redb.resolve(self.db, "FUN_00401100")[0]["addr"], 0x401100)
        self.assertEqual(redb.resolve(self.db, "g_money")[0]["kind"], "global")

    def test_resolve_inside_function(self):
        r = redb.resolve(self.db, "0x401010")
        self.assertEqual(r[0]["name"], "updateThing")
        self.assertEqual(r[0]["inside"], 0x10)

    def test_find_uses_synonyms(self):
        res = redb.find(self.db, "funds")           # funds is a synonym of money, "Player cash" is in the meaning
        self.assertTrue(any(r["name"] == "g_money" for r in res), res)
        res = redb.find(self.db, "money")
        self.assertTrue(any(r["name"] == "g_money" for r in res))

    def test_find_string(self):
        res = redb.find(self.db, "Hello")
        self.assertTrue(any(r["kind"] == "string" for r in res), res)

    def test_fn_card(self):
        d = redb.fn_card(self.db, "updateThing")
        self.assertEqual(d["addr_hex"], "0x00401000")
        self.assertEqual([c["name"] for c in d["callees"]], ["FUN_00401100"])
        self.assertEqual([c["name"] for c in d["callers"]], ["FUN_00401200"])
        self.assertEqual(d["subsystem"], "game")
        kinds = {(g["name"], g["kind"]) for g in d["globals"]}
        self.assertIn(("g_money", "W"), kinds)
        self.assertEqual(d["strings"][0]["value"], "Hello world")

    def test_fn_card_unknown(self):
        self.assertIn("error", redb.fn_card(self.db, "noSuchThing"))

    def test_xrefs_writes_only(self):
        d = redb.xrefs(self.db, "g_money", kinds=("W", "RW"))
        self.assertEqual({r["fn_name"] for r in d["refs"]}, {"updateThing", "FUN_00401200"})
        self.assertTrue(all(r["kind"] == "W" for r in d["refs"]))

    def test_xrefs_reads_only(self):
        d = redb.xrefs(self.db, "0x571000", kinds=("R", "RW"))
        self.assertEqual([r["fn_name"] for r in d["refs"]], ["FUN_00401200"])

    def test_xrefs_function_callers_and_table(self):
        d = redb.xrefs(self.db, "FUN_00401100")
        self.assertEqual({c["name"] for c in d["callers"]}, {"updateThing", "FUN_00401200"})
        d = redb.xrefs(self.db, "0x401300")
        self.assertEqual(len(d["tables"]), 1)

    def test_xrefs_extent_of_array_global(self):
        d = redb.xrefs(self.db, "g_things")
        self.assertEqual(len(d["refs"]), 2)               # +4 and +8 land inside the 1 KiB array
        self.assertEqual(sorted(r["offset"] for r in d["refs"]), [4, 8])

    def test_global_card(self):
        d = redb.global_card(self.db, "g_money")
        self.assertEqual(d["nwriters"], 2)
        self.assertEqual({w["name"] for w in d["writers"]}, {"updateThing", "FUN_00401200"})
        self.assertEqual(d["address_taken"], 0)

    def test_struct_card_field_readers_writers(self):
        d = redb.struct_card(self.db, "thing.hp")
        f = d["fields"][0]
        self.assertEqual(f["name"], "hp")
        self.assertEqual([r["name"] for r in f["readers"]], ["FUN_00401100"])
        d = redb.struct_card(self.db, "thing.mana")
        self.assertEqual([r["name"] for r in d["fields"][0]["writers"]], ["FUN_00401200"])

    def test_struct_card_whole_and_missing(self):
        d = redb.struct_card(self.db, "thing")
        self.assertEqual([f["name"] for f in d["fields"]], ["id", "hp", "mana"])
        self.assertEqual(d["base"], "0x00572000")
        self.assertIn("error", redb.struct_card(self.db, "nothing"))
        self.assertIn("error", redb.struct_card(self.db, "thing.nope"))

    def test_strings_search(self):
        r = redb.strings_search(self.db, "Hello")
        self.assertEqual(r[0]["used_by"][0]["name"], "updateThing")

    def test_graph(self):
        d = redb.graph(self.db, "FUN_00401100", "callers", 2)
        self.assertEqual({n["name"] for n in d["nodes"]}, {"updateThing", "FUN_00401200"})
        d = redb.graph(self.db, "FUN_00401200", "callees", 2)
        self.assertEqual({n["name"] for n in d["nodes"]}, {"updateThing", "FUN_00401100"})

    def test_unknowns_excludes_named(self):
        # the window 4198400..4869904 is the translated range, which the fixture sits in
        names = {redb.name_of(self.db, int(r["addr"], 16)) for r in redb.unknowns(self.db)}
        self.assertNotIn("updateThing", names)
        self.assertIn("FUN_00401100", names)


class TestCli(Fixture):
    def run_cli(self, *args):
        r = subprocess.run([PY, os.path.join(RE, "rekit.py"), "--db", self.db_path] + list(args), capture_output=True, text=True, cwd=ROOT)
        return r.returncode, r.stdout

    def test_find(self):
        rc, out = self.run_cli("find", "cash")
        self.assertEqual(rc, 0)
        self.assertIn("g_money", out)

    def test_fn_json(self):
        rc, out = self.run_cli("fn", "updateThing", "--json")
        self.assertEqual(rc, 0)
        self.assertEqual(json.loads(out)["name"], "updateThing")

    def test_writes(self):
        rc, out = self.run_cli("writes", "g_money")
        self.assertEqual(rc, 0)
        self.assertIn("updateThing", out)

    def test_struct_list_and_card(self):
        rc, out = self.run_cli("struct")
        self.assertIn("thing", out)
        rc, out = self.run_cli("struct", "thing.hp")
        self.assertIn("hp", out)

    def test_missing_function_exit_code(self):
        rc, out = self.run_cli("fn", "doesNotExist")
        self.assertEqual(rc, 1)

    def test_missing_database(self):
        r = subprocess.run([PY, os.path.join(RE, "rekit.py"), "--db", os.path.join(self.tmp.name, "nope.sqlite"), "find", "x"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 3)


class TestAddNames(unittest.TestCase):
    """`re name` and `re field` write the curated files that the next build merges."""

    def test_name_then_rebuild(self):
        with tempfile.TemporaryDirectory() as t:
            known = os.path.join(t, "known")
            os.makedirs(known)
            with open(os.path.join(known, "functions.tsv"), "w", encoding="utf8", newline="\n") as f:
                f.write("addr\tname\tsubsystem\tpurpose\tevidence\tsig\n")
            sys.path.insert(0, RE)
            import rekit
            old = rekit.KNOWN
            rekit.KNOWN = known
            try:
                class A:
                    evidence = "unit test"
                    subsystem = "game"
                    type = None
                    size = None
                rc = rekit.add_known("fn", "0x00401234", "doThing", "Does the thing.", A())
                self.assertEqual(rc, 0)
                txt = open(os.path.join(known, "functions.tsv"), encoding="utf8").read()
                self.assertIn("0x00401234\tdoThing\tgame\tDoes the thing.\tunit test", txt)
                rekit.add_known("fn", "0x00401234", "doThing2", "Renamed.", A())
                txt = open(os.path.join(known, "functions.tsv"), encoding="utf8").read()
                self.assertEqual(txt.count("0x00401234"), 1)       # replaced, not duplicated
                self.assertIn("doThing2", txt)
            finally:
                rekit.KNOWN = old


class TestRealDatabase(unittest.TestCase):
    """Runs only when build/re/re.sqlite exists (tools/re/build.sh)."""

    @classmethod
    def setUpClass(cls):
        p = redb.default_db()
        if not os.path.exists(p):
            raise unittest.SkipTest("no build/re/re.sqlite")
        cls.db = redb.connect(p)
        if cls.db.execute("SELECT COUNT(*) FROM functions").fetchone()[0] < 2000:
            raise unittest.SkipTest("database is not the full golf_nocd.exe export")

    def test_money_has_writers(self):
        d = redb.xrefs(self.db, "0x571fd4", kinds=("W", "RW"))
        self.assertGreater(len({r["fn"] for r in d["refs"]}), 5)
        self.assertIn("hireEmployee", {r["fn_name"] for r in d["refs"]})

    def test_golfer_struct_covers_record(self):
        d = redb.struct_card(self.db, "golfer")
        self.assertEqual(d["stride"], 256)
        self.assertIn("mood", {f["name"] for f in d["fields"]})

    def test_main_loop_is_curated_and_patched(self):
        d = redb.fn_card(self.db, "0x40f5c0")
        self.assertEqual(d["name"], "gameTick")
        self.assertTrue(d["patched"])

    def test_all_functions_have_translation_status(self):
        n = self.db.execute("SELECT COUNT(*) FROM functions WHERE tstatus IS NULL OR tstatus=''").fetchone()[0]
        self.assertEqual(n, 0)
        n = self.db.execute("SELECT COUNT(*) FROM functions WHERE tstatus='no' AND treason=''").fetchone()[0]
        self.assertEqual(n, 0)


if __name__ == "__main__":
    unittest.main()
