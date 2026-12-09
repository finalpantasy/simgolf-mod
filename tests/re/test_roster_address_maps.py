"""Real translator relocation contract, including negative celebrity aliases."""
import ast
import json
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parents[2]
config=json.loads((ROOT/'port/tools/translate/golf.roster.json').read_text())
tree=ast.parse((ROOT/'port/tools/translate/translate.py').read_text())
function=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='relocate_addresses')
namespace={'re':re,'address_maps':[(int(x['start'],16),int(x['end'],16),x['function']) for x in config['address_maps']],
           'address_map_exemptions':{owner:{int(x,16) for x in values} for owner,values in config['address_map_exemptions'].items()}}
exec(compile(ast.Module(body=[function],type_ignores=[]),'production-relocator','exec'),namespace)
relocate=namespace['relocate_addresses']


class Relocation(unittest.TestCase):
    def test_actual_profile_and_quote_bases_move(self):
        self.assertEqual(relocate('*(char *)0x4d6088','FUN_profile'),'*(char *)roster_address(0x4d6088)')
        self.assertEqual(relocate('*(char *)0x543d10','FUN_00469b00'),'*(char *)roster_address(0x543d10)')

    def test_celebrity_aliases_stay_at_the_original_absolute_base(self):
        for base in ['0x55c0cd','0x55c0ce','0x55c0d0']:
            source='*(char *)'+base
            self.assertEqual(relocate(source,'FUN_00462020'),source)
        source='*(char *)0x55d713'
        self.assertEqual(relocate(source,'FUN_0040f5c0'),source)
        for n in [0,1,20,30,99]:
            self.assertEqual(0x55c0cd+37*(156+n),0x55d738+37*n+33)
            self.assertEqual(0x55d713+37*(n+1),0x55d738+37*n)

    def test_exemptions_are_scoped_to_their_original_caller(self):
        self.assertEqual(relocate('0x55c0cd','FUN_quote'),'roster_address(0x55c0cd)')

    def test_adjacent_banks_and_existing_wrappers_stay_intact(self):
        for address in ['0x4e1848','0x55d738','0x585850','0x58f338']:
            self.assertEqual(relocate(address,'FUN_other'),address)
        self.assertEqual(relocate('roster_address(0x58dd50)','FUN_004659a0'),'roster_address(0x58dd50)')


if __name__=='__main__':unittest.main()
