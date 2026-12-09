"""A Windows CRLF header must retain the answer's evidence column."""
import contextlib
import importlib.util
import io
import pathlib
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch


class MergeAnswersTest(unittest.TestCase):
    def test_crlf_header_preserves_evidence_and_existing_rows(self):
        source = pathlib.Path(__file__).resolve().parents[2] / "tools/re/merge_answers.py"
        spec = importlib.util.spec_from_file_location("merge_fixture", source)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            re_dir = root / "build/re"
            re_dir.mkdir(parents=True)
            known = root / "globals.tsv"
            known.write_bytes(b"addr\tname\ttype\tsize\tsubsystem\tmeaning\tevidence\r\n"
                              b"0x00500004\tg_existing\tint\t4\t\told meaning\told evidence\r\n")
            rank = re_dir / "rank.tsv"
            rank.write_text("rank\taddr\n1\t0x00500000\n2\t0x005aaa30\n3\t0x00840000\n", encoding="utf8")
            answer = root / "answer.tsv"
            answer.write_text("addr\tname\ttype\tsize\tconfidence\tmeaning\tevidence\n"
                              "0x00500000\tg_fixture\tint\t4\thigh\tmeaning\tproven at function line 12\n"
                              "0x005aaa30\tg_pool_fixture\tsprite_cell[56640]\t2492160\thigh\tpool\tconstructor extent\n"
                              "0x00840000\tg_invalid_extent\tbyte[]\t2492160\thigh\tinvalid extent\tfixture\n",
                              encoding="utf8")
            with contextlib.closing(sqlite3.connect(re_dir / "re.sqlite")) as db:
                db.execute("CREATE TABLE globals(name TEXT,addr INTEGER,name_source TEXT)")
                db.commit()
            module.ROOT = str(root)
            module.KNOWN = str(known)
            module.RANK = str(rank)
            module.REJ = str(root / "rejected.txt")
            with patch.object(sys, "argv", [str(source), str(answer)]), contextlib.redirect_stdout(io.StringIO()):
                module.main()
            result = known.read_text(encoding="utf8")
            self.assertIn("conf=high; proven at function line 12", result)
            self.assertIn("old evidence", result)
            self.assertNotIn("\r", result)
            self.assertIn("g_pool_fixture", result)
            self.assertNotIn("g_invalid_extent", result)
            self.assertIn("size 2492160 out of range", (root / "rejected.txt").read_text())


if __name__ == "__main__":
    unittest.main()
