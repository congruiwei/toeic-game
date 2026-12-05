import importlib.util, json, unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('sound_overrides', ROOT / 'scripts/build-sound-overrides.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def g2p(lexicon):
    """A misaki-shaped G2P: (phoneme string, tokens with text/phonemes/whitespace)."""
    def run(text):
        tokens = []
        for word, space in __import__('re').findall(r"([\w']+|[^\w\s])(\s*)", text):
            tokens.append(SimpleNamespace(text=word, whitespace=space, phonemes=lexicon.get(word, word)))
        return ''.join(t.phonemes + t.whitespace for t in tokens), tokens
    return run


class Conversion(unittest.TestCase):
    def test_stress_moves_to_the_vowel_and_symbols_map(self):
        self.assertEqual(mod.ipa_to_misaki('ˈdɪdʒə'), 'dˈɪʤə')
        self.assertEqual(mod.ipa_to_misaki('ˈlɛtʃə ˈnoʊ'), 'lˈɛʧə nˈO')
        self.assertEqual(mod.ipa_to_misaki('ˈtʃɛkɪˈɾaʊt'), 'ʧˈɛkɪTˈWt')
        self.assertEqual(mod.ipa_to_misaki('əˈnaʊər'), 'ənˈWəɹ')
        self.assertEqual(mod.ipa_to_misaki('aɪv ˈgɑɾə'), 'Iv ɡˈɑTə')
        self.assertEqual(mod.ipa_to_misaki('ˌɪnərˈnæʃənl'), 'ˌɪnəɹnˈæʃənl')
        self.assertEqual(mod.ipa_to_misaki('ˈkænʔ'), 'kˈænʔ')
        self.assertEqual(mod.ipa_to_misaki('ˌræˈnaʊɾə'), 'ɹˌænˈWTə')

    def test_bad_input_is_refused(self):
        for bad in ['ˈ', 'dˈ ə', 'kæt!', 'ˈxə']:
            with self.assertRaises(ValueError):
                mod.ipa_to_misaki(bad)

    def test_every_item_converts(self):
        data = json.loads((ROOT / 'data/sounds.json').read_text())
        for item in data['items']:
            with self.subTest(item=item['id']):
                self.assertTrue(mod.ipa_to_misaki(item['ipa']).strip())


class Splice(unittest.TestCase):
    fake = staticmethod(g2p({'Did': 'dˈɪd', 'you': 'jˈu', 'send': 'sˈɛnd', 'it': 'ɪt', '?': '?',
                            'Don': 'dˈOn', "'t": 't', 'The': 'ðə', 'meeting': 'mˈiTɪŋ', 'starts': 'stˈɑɹts',
                            'at': 'æt', 'two': 'tˈu', 'thirty': 'θˈɜɹTi', '.': '.'}))

    def test_only_the_marked_words_change(self):
        item = {'id': 'snd-001', 'focus': 'Did you', 'ipa': 'ˈdɪdʒə'}
        plan = mod.plan_item(item, 'Did you send it?', self.fake)
        self.assertEqual(plan['misaki'], 'dˈɪd jˈu sˈɛnd ɪt?')
        self.assertEqual(plan['span'], 'dˈɪd jˈu')
        self.assertEqual(plan['natural'], 'dˈɪʤə sˈɛnd ɪt?')
        self.assertIsNone(plan['careful'])
        rows = mod.overrides_for(item, plan)
        self.assertEqual(rows['en:sounds:snd-001/careful'], {'reason': '音变 careful model: written text at 0.85', 'speed': 0.85})
        self.assertEqual(rows['en:sounds:snd-001/natural']['phonemes'], 'dˈɪʤə sˈɛnd ɪt?')
        self.assertNotIn('speed', rows['en:sounds:snd-001/natural'])

    def test_split_contractions_and_restored_flap(self):
        def split(text):
            # spaCy splits a contraction into two tokens with no space between.
            tokens = [SimpleNamespace(text='Do', whitespace='', phonemes='dˈO'), SimpleNamespace(text="n't", whitespace=' ', phonemes='nt'),
                      SimpleNamespace(text='you', whitespace='', phonemes='jˈu'), SimpleNamespace(text='?', whitespace='', phonemes='?')]
            return 'dˈOnt jˈu?', tokens
        plan = mod.plan_item({'id': 'x', 'focus': "Don't you", 'ipa': 'ˈdoʊntʃə'}, "Don't you?", split)
        self.assertEqual(plan['natural'], 'dˈOnʧə?')
        flap = mod.plan_item({'id': 'y', 'focus': 'two thirty', 'ipa': 'ˈtu ˈθɜrɾi'}, 'The meeting starts at two thirty.', self.fake)
        self.assertEqual(flap['natural'], 'ðə mˈiTɪŋ stˈɑɹts æt tˈu θˈɜɹTi.')
        self.assertEqual(flap['careful'], 'ðə mˈiTɪŋ stˈɑɹts æt tˈu θˈɜɹti.')
        self.assertEqual(mod.overrides_for({'id': 'y', 'focus': 'two thirty', 'ipa': 'ˈtu ˈθɜrɾi'}, flap)['en:sounds:y/careful']['speed'], 0.85)

    def test_a_retried_take_keeps_its_recorded_speed(self):
        retried = {'phonemes': 'lɑɡˈɪn', 'reason': 'Actual ASR discrepancy: local re-synthesis at slower pace', 'speed': 0.9}
        entries = {'en:sounds:a/natural': dict(retried), 'en:sounds:b/natural': {'phonemes': 'old', 'reason': 'r'},
                   'en:sounds:a/careful': {'reason': 'retry', 'speed': 0.9}}
        planned = {'en:sounds:a/natural': {'phonemes': 'lɑɡˈɪn', 'reason': 'new'}, 'en:sounds:b/natural': {'phonemes': 'new', 'reason': 'r'},
                   'en:sounds:a/careful': {'reason': 'careful', 'speed': 0.85}, 'en:sounds:c/careful': {'reason': 'careful', 'speed': 0.85}}
        self.assertEqual(mod.merge(entries, planned), 2)
        self.assertEqual(entries['en:sounds:a/natural'], retried)
        self.assertEqual(entries['en:sounds:a/careful'], {'reason': 'retry', 'speed': 0.9})
        self.assertEqual(entries['en:sounds:b/natural']['phonemes'], 'new')
        self.assertIn('en:sounds:c/careful', entries)

    def test_a_partial_word_is_not_a_span(self):
        with self.assertRaises(ValueError):
            mod.plan_item({'id': 'z', 'focus': 'Did yo', 'ipa': 'ˈdɪdʒə'}, 'Did you send it?', self.fake)


if __name__ == '__main__':
    unittest.main()
