#!/usr/bin/env python3
"""One-off launch step for women's football: move the checked shadow fixtures into RAW in index.html.

- Converts _shadow/wsl.txt and _shadow/wcl.txt lines to RAW lines (date time|home|away|comp|channels|note).
- Removes the old pre-trial lines for the same competitions (named "Team (W)"), which the new lines replace.
- Leaves other old women's lines alone (they stay hidden by the WOMENS filter).
After launch the daily update writes women's lines straight into RAW, with the same naming rules.
Run from the repo root: python3 tools/womens_merge.py
"""
import re, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def shadow(fn):
    path = os.path.join(ROOT, '_shadow', fn)
    if not os.path.exists(path):
        path = os.path.join(ROOT, '_shadow', 'archive', fn)
    with open(path, encoding='utf-8') as f:
        return [l.rstrip('\n').split('|') for l in f if l.strip() and not l.startswith('#')]


def note_for(comp, note):
    if comp == 'WCL':
        # League phase games need no note (it would push the competition line onto two lines); knockout rounds keep theirs
        r = note.split(',')[0].strip()
        return '' if r.lower().startswith('league phase') else note
    if 'Provisional' in note:
        # The "TV pick TBC" badge already says the pick isn't announced
        return 'Kick-off time provisional'
    return ''


new = []
for fn in ('wsl.txt', 'wcl.txt'):
    for when, home, away, comp, chans, note, _src in shadow(fn):
        n = note_for(comp, note)
        new.append(f'{when}|{home}|{away}|{comp}|{chans}' + (f'|{n}' if n else ''))

path = os.path.join(ROOT, 'index.html')
html = open(path, encoding='utf-8').read()
m = re.search(r'(const RAW = `)(.*?)(`;)', html, re.S)
lines = m.group(2).split('\n')
kept, dropped = [], 0
for l in lines:
    p = l.split('|')
    if len(p) > 3 and p[3].strip() in ('WSL', 'WCL'):
        dropped += 1
        continue
    kept.append(l)
body = '\n'.join(kept).rstrip('\n') + '\n' + '\n'.join(new) + '\n'
html = html[:m.start(2)] + body + html[m.end(2):]
open(path, 'w', encoding='utf-8').write(html)
print(f'Added {len(new)} women\'s lines to RAW; removed {dropped} old pre-trial WSL/WCL lines.')
