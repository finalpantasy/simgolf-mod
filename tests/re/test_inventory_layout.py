"""Known record endpoints must not acquire aliases from the next object."""
import json
import pathlib
import sys
import unittest

root = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools/re"))
from inventory import layout_anchor


class LayoutAnchorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        known = json.loads((root / "tools/re/known/structs.json").read_text())
        cls.layouts = []
        for name in ("sprite_cell", "employee", "course_slot"):
            record = dict(known[name], name=name)
            record["base"] = int(record["base"], 16)
            fields = [dict(field, off=int(field["off"], 16)) for field in record["fields"]]
            cls.layouts.append((record, fields))

    def test_sprite_pool_last_byte_and_file_list_boundary(self):
        self.assertEqual(layout_anchor(self.layouts, 0x80b12f),
                         ("g_sprite_cells[56639].surface_creation_option", 3))
        self.assertEqual(layout_anchor(self.layouts, 0x80b130), ("", ""))

    def test_employee_opaque_tail_stays_explicit(self):
        self.assertEqual(layout_anchor(self.layouts, 0x586b4f),
                         ("g_staff[63].unknown_tail", 1))
        self.assertEqual(layout_anchor(self.layouts, 0x586b50), ("", ""))

    def test_extra_serialized_course_span_is_not_a_seventeenth_slot(self):
        self.assertEqual(layout_anchor(self.layouts, 0x5722b7),
                         ("g_course_slots[15].cash_snapshot_bytes", 1))
        self.assertEqual(layout_anchor(self.layouts, 0x5722b8), ("", ""))


if __name__ == "__main__":
    unittest.main()
