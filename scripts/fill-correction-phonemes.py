#!/usr/bin/env python3
"""Fill override.phonemes for correction-plan entries that carry a reviewed reading.

Runs on the authoring Mac, which has the pinned misaki G2P. A reading is the
spoken text with reviewed kana for words the dictionary misreads (for example
見本市 -> みほんいち). Optional phonemeFixes are exact replacements applied to
the G2P output, such as keeping /s/ in installation. The filled plan is what
scripts/correct-bank-audio.py applies; the plan in the repository stays
phoneme-free so it can be reviewed as text.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plan', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(ROOT):
        parser.error('Write the filled plan outside the repository')
    spec = importlib.util.spec_from_file_location('fill_bank', ROOT / 'scripts/generate-bank-audio.py')
    bank = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bank)
    plan = json.loads(args.plan.read_text())
    retries = json.loads((ROOT / 'data/audio/retries.json').read_text())['records']
    packs = {}
    engines, report = {}, []
    for entry in plan['entries']:
        reading = entry.get('reading')
        if reading is None:
            if entry.get('phonemeFixes'):
                raise ValueError('phonemeFixes need a reading: ' + entry['token'])
            continue
        if not isinstance(reading, str) or not reading.strip():
            raise ValueError('Empty reading: ' + entry['token'])
        language = entry['token'].split(':', 1)[0]
        phonemes = bank.phonemize(reading, language, engines)
        applied = []
        for old, new in entry.get('phonemeFixes', []):
            if old in phonemes:
                phonemes = phonemes.replace(old, new)
                applied.append(old)
        if not phonemes.strip():
            raise ValueError('Empty phonemes for ' + entry['token'])
        # A correction must change the recording. Compare with the take it
        # replaces: the current clip, or the recorded initial take on resume.
        language_, bank_, key = entry['token'].split(':', 2)
        if (language_, bank_) not in packs:
            packs[(language_, bank_)] = json.loads((ROOT / f'data/audio/{language_}/{bank_}.json').read_text())['clips']
        case = retries.get(entry['token']) or {}
        before = case['initial']['clip'] if case.get('kind') == 'confirmed-input-correction' else packs[(language_, bank_)].get(key)
        if (before and before.get('phonemeSha256') == hashlib.sha256(phonemes.encode()).hexdigest()
                and float(before.get('synthesisSpeed', 1)) == float(entry['override'].get('speed', 1))):
            raise ValueError('Same phonemes and speed as the current take; this is not an input correction: ' + entry['token'])
        entry['override']['phonemes'] = phonemes
        report.append({'token': entry['token'], 'phonemes': phonemes, 'fixesApplied': applied})
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
