"""Validate authored coverage and real translator hooks against cached exports."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('author',ROOT/'tools/content/build_living_club.py')
author=importlib.util.module_from_spec(spec)
spec.loader.exec_module(author)

class LivingContent(unittest.TestCase):
    def test_generated_content_matches_authoring(self):
        self.assertEqual(json.loads((ROOT/'data/living_club.json').read_text()),author.content())
    def test_unique_voices_and_authored_coverage(self):
        c=author.content()
        self.assertEqual(len({p['id'] for p in c['personalities']}),25)
        self.assertEqual(sum(len(b) for p in c['personalities'] for b in p['lines'].values()),900)
        self.assertEqual(sum(len(s[k]) for s in c['stories'] for k in ['opening','return','progress','success','setback','closure']),216)
        self.assertEqual(len({tuple(p['story_weights']) for p in c['personalities']}),25)
        for group in author.GROUPS:
            lines=[s for p in c['personalities'] for s in p['lines'][group]]
            self.assertEqual(len(set(lines)),len(lines),group)
    def test_only_known_events(self):
        events=json.loads((ROOT/'data/tables/thought_events.json').read_text())
        known={str(r['event']) for r in events['x-table']['rows']}
        self.assertLessEqual(set(author.content()['event_groups']),known)
        self.assertNotIn('50',author.content()['event_groups'])
    def test_no_network_or_course_changes(self):
        code=(ROOT/'port/src/mods/living_club.c').read_text()
        for forbidden in ['socket(', 'system(', 'crt_write(', 'grid_translate(', 'FUN_0040e000']:
            self.assertNotIn(forbidden,code)
    def test_guarded_single_event_patch(self):
        config=json.loads((ROOT/'port/tools/translate/golf.living.json').read_text())
        self.assertIn('required_patch_counts',config)
        event=config['patches']['FUN_00467a00'][0]
        self.assertEqual(event[1].count('living_event('),1)
        self.assertNotIn('FUN_00469b00',config['patches'])

if __name__=='__main__': unittest.main()
