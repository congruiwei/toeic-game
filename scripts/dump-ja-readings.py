#!/usr/bin/env python3
"""Dump the token readings Kokoro's Japanese G2P uses for every published Japanese clip.

misaki's Japanese G2P (Cutlet) reads each fugashi/UniDic token by its pron
field. The recognition check reads recognized text with the same dictionary,
so a dictionary misreading (営業日 as えいぎょうひ) passes whenever the
recognizer writes the same kanji. This dump lets the readings be reviewed
outside the Mac. Clips synthesized from override phonemes are marked and not
tokenized: their tokens are not what was spoken. Read-only; writes only --out.
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(ROOT):
        parser.error('Write the dump outside the repository')
    from misaki.cutlet import Cutlet
    cutlet = Cutlet()
    manifest = json.loads((ROOT / 'data/audio/manifest.json').read_text())
    overrides = json.loads((ROOT / 'data/audio/overrides.json').read_text())['entries']
    rows = []
    for meta in manifest['packs']:
        if meta.get('language') != 'ja' and '/ja/' not in meta['src']:
            continue
        bank = Path(meta['src']).stem
        pack = json.loads((ROOT / meta['src']).read_text())
        audit_path = ROOT / 'data/audio/audit/ja' / (bank + '.json')
        audit = json.loads(audit_path.read_text())['records'] if audit_path.exists() else {}
        for key, clip in pack['clips'].items():
            token = f'ja:{bank}:{key}'
            row = {'token': token, 'src': clip['src'], 'spoken': clip['spoken'],
                   'status': (audit.get(key) or {}).get('status'),
                   'recognized': (audit.get(key) or {}).get('recognized')}
            if 'phonemes' in overrides.get(token, {}):
                row['phonemeOverride'] = True
            else:
                text = cutlet._normalize_text(clip['spoken'])
                row['words'] = [[w.surface, w.feature.pron or w.feature.kana or w.surface,
                                 w.feature.pos1, w.feature.pos2, w.feature.lemma, bool(w.is_unk)]
                                for w in cutlet.tagger(text)]
            rows.append(row)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({'version': 1, 'clips': rows}, ensure_ascii=False) + '\n')
    print(json.dumps({'clips': len(rows), 'tokenized': sum('words' in r for r in rows),
                      'phonemeOverride': sum('phonemeOverride' in r for r in rows)}))


if __name__ == '__main__':
    main()
