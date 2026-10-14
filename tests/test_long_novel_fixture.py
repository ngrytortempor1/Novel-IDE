import pathlib
import runpy
import unittest

module = runpy.run_path(str(pathlib.Path(__file__).resolve().parents[1] / 'scripts/prepare-long-novel.py'))
Parser = module['NovelParser']

class LongNovelFixtureTests(unittest.TestCase):
    def test_gaiji_inside_ruby_keeps_base_reading_and_indentation(self):
        parser = Parser()
        parser.feed('　<ruby><rb><img alt="※(「言＋墟のつくり」、第4水準2-88-74)" /></rb><rt>いつ</rt></ruby>わる。<br />')
        self.assertEqual(''.join(parser.parts), '　｜譃《いつ》わる。\n\n')
        self.assertEqual(parser.gaiji[0]['replacement'], '譃')

    def test_unmapped_gaiji_are_explicit_and_never_invented(self):
        parser = Parser(); parser.feed('<img alt="※未同定の字" />')
        self.assertEqual(''.join(parser.parts), '※未同定の字')
