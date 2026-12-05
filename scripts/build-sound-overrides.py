#!/usr/bin/env python3
"""Write the synthesis overrides for the 「音变」 drill (data/sounds.json).

Runs on the authoring Mac, which has the pinned misaki G2P. Each item is recorded
twice from the same text and voice:

  <id>/careful  the written text at 0.85, word by word. Where misaki itself flaps a
                t inside the marked words, that t is restored, so the careful take
                is the clear model.
  <id>/natural  the misaki phonemes of the whole line, with only the marked words
                replaced by the reviewed reduced form in item.ipa.

Only the marked words change; the rest of the line keeps misaki's own phonemes and
prosody. The overrides are written to data/audio/overrides.json and a review table
goes to the work directory. Run it again after editing data/sounds.json; an entry
whose phonemes are unchanged is left alone, including a slower speed that the batch
retry step recorded for it.
"""
import argparse
import importlib.util
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CAREFUL_SPEED = 0.85
# Dictionary-style IPA -> misaki US symbols. Pairs first.
PAIRS = (('eɪ', 'A'), ('aɪ', 'I'), ('aʊ', 'W'), ('ɔɪ', 'Y'), ('oʊ', 'O'), ('dʒ', 'ʤ'), ('tʃ', 'ʧ'))
SINGLE = {'ɾ': 'T', 'r': 'ɹ', 'g': 'ɡ'}
VOWELS = set('iuæɑɔəɛɜɪʊʌAIWYO')
# ʔ is in the Kokoro vocabulary though misaki never writes it: an unreleased final t.
MISAKI = set('bdfhijklmnpstuvwzæɑɔəɛɜɪʊʌðŋɡθʃʒʤʧɹAIWYOTᵊʔ ˈˌ')


def ipa_to_misaki(ipa):
    """Dictionary IPA puts stress before the syllable; misaki puts it before the vowel."""
    text = ipa
    for old, new in PAIRS:
        text = text.replace(old, new)
    text = ''.join(SINGLE.get(c, c) for c in text)
    out, pending = [], ''
    for c in text:
        if c in 'ˈˌ':
            pending = c
            continue
        if c in VOWELS and pending:
            out.append(pending)
            pending = ''
        elif c == ' ' and pending:
            raise ValueError('Stress mark without a vowel: ' + ipa)
        out.append(c)
    if pending:
        raise ValueError('Stress mark without a vowel: ' + ipa)
    result = ''.join(out)
    bad = set(result) - MISAKI
    if bad or not result.strip():
        raise ValueError(f'Unsupported symbols {sorted(bad)} in {ipa}')
    return result


def joined(tokens):
    return ''.join((t.phonemes or '') + (t.whitespace or '') for t in tokens)


def find_span(tokens, phrase):
    """The token range whose text, with its inner spacing, is exactly the phrase."""
    for start in range(len(tokens)):
        text = ''
        for end in range(start, len(tokens)):
            text += tokens[end].text
            if text == phrase:
                return start, end + 1
            if not phrase.startswith(text):
                break
            text += tokens[end].whitespace or ''
    raise ValueError(f'"{phrase}" is not a run of whole words in the G2P tokens')


def splice(tokens, span, phonemes):
    start, end = span
    return joined(tokens[:start]) + phonemes + (tokens[end - 1].whitespace or '') + joined(tokens[end:])


def plan_item(item, spoken, g2p):
    result, tokens = g2p(spoken)
    if joined(tokens) != result:
        raise ValueError('Cannot rebuild the G2P output from its tokens: ' + item['id'])
    span = find_span(tokens, item['focus'])
    original = joined(tokens[span[0]:span[1] - 1]) + (tokens[span[1] - 1].phonemes or '')
    natural = ipa_to_misaki(item['ipa'])
    careful = original.replace('T', 't')
    return {'misaki': result, 'span': original, 'natural': splice(tokens, span, natural), 'naturalSpan': natural,
            'careful': splice(tokens, span, careful) if careful != original else None, 'carefulSpan': careful}


def overrides_for(item, plan):
    focus = item['focus']
    careful = {'reason': f'音变 careful model: written text at {CAREFUL_SPEED}', 'speed': CAREFUL_SPEED}
    if plan['careful']:
        careful = {'phonemes': plan['careful'], 'reason': f'音变 careful model at {CAREFUL_SPEED}: misaki phonemes with the clear t restored in "{focus}"', 'speed': CAREFUL_SPEED}
    natural = {'phonemes': plan['natural'], 'reason': f'音变 natural model: misaki phonemes with the reviewed reduced form of "{focus}" ({item["ipa"]})'}
    return {f'en:sounds:{item["id"]}/careful': careful, f'en:sounds:{item["id"]}/natural': natural}


def merge(entries, planned):
    """Write planned entries. An existing entry with the same phonemes stays as it is:
    the batch retry step may have re-recorded that take more slowly and recorded the
    new speed and reason there, and the published clip depends on them."""
    changed = 0
    for token, value in planned.items():
        current = entries.get(token)
        if current is not None and current.get('phonemes') == value.get('phonemes'):
            continue
        entries[token] = value
        changed += 1
    return changed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path,
                        default=Path(os.environ.get('TOEIC_TTS_DIR', Path.home() / '.local/share/toeic-kokoro')) / 'tmp/sound-phonemes.tsv')
    parser.add_argument('--check', action='store_true', help='report only; do not write overrides')
    args = parser.parse_args()
    if args.report.resolve().is_relative_to(ROOT):
        parser.error('Write the report outside the repository')
    spec = importlib.util.spec_from_file_location('sound_bank', ROOT / 'scripts/generate-bank-audio.py')
    bank = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bank)
    engines = {}
    bank.phonemize('ready', 'en', engines)
    g2p = engines['en']
    data = json.loads((ROOT / 'data/sounds.json').read_text())
    path = bank.OUT / 'overrides.json'
    document = bank.read(path, {'version': 1, 'entries': {}})
    entries = document['entries']
    rows, changed = ['id\tfocus\tmisaki\tnatural\tcareful\tline'], 0
    wanted = set()
    for item in data['items']:
        spoken = bank.normalize(item['text'], 'en')
        if item['focus'] not in spoken:
            raise ValueError(f'{item["id"]}: normalization changed "{item["focus"]}" -> {spoken}')
        plan = plan_item(item, spoken, g2p)
        rows.append('\t'.join([item['id'], item['focus'], plan['span'], plan['naturalSpan'], plan['carefulSpan'], plan['natural']]))
        planned = overrides_for(item, plan)
        wanted.update(planned)
        changed += merge(entries, planned)
    stale = [t for t in entries if t.startswith('en:sounds:') and t not in wanted]
    for token in stale:
        del entries[token]
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text('\n'.join(rows) + '\n')
    if not args.check and (changed or stale):
        bank.atomic(path, document)
    print(json.dumps({'items': len(data['items']), 'changed': changed, 'removed': len(stale), 'written': not args.check and bool(changed or stale), 'report': str(args.report)}))


if __name__ == '__main__':
    main()
