#!/usr/bin/env python3
"""Check women's team names (data/women-teams.txt) and every public women's fixture line in RAW.

Replaces the shadow trial checker (retired 13 Dec 2026, after women's football went live on 8 Dec).
Usage: python3 tools/women_check.py   (used by tools/validate.py)
Exit code: 0 = fine, 2 = a problem that would show wrongly on the site (validation fails).

- data/women-teams.txt: one line per club: official name|our name|our men's club with the same identity, or -|women-only (yes/no).
  Our name = our men's spelling plus " Women" exactly once; a women-only club keeps its own name.
- Every RAW line in a women's competition (WCOMPS in index.html) must use names from that list, never the old
  "Team (W)" style and never a men's name, so women's and men's clubs can't merge.
- Old "Team (W)" lines from before the launch are allowed only while the page's WOMENS filter hides them.
"""
import os, re, sys, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    m = re.search(r'const RAW = `(.*?)`;', html, re.S)
    raw = [l for l in m.group(1).split('\n') if l.strip()] if m else []
    wc = re.search(r'const WCOMPS = (\[.*?\]);', html)
    wcomps = json.loads(wc.group(1)) if wc else []
    # RAW uses competition codes; map the full names in WCOMPS back to codes via CMAP/COMP lookups is fragile,
    # so match either the code or the full name.
    codes = {"Women's Super League": 'WSL', "Women's Champions League": 'WCL', "Women's FA Cup": 'WFAC'}
    wset = set(wcomps) | {codes.get(c, c) for c in wcomps}
    wf = re.search(r'const WOMENS = /(.*?)/;', html)
    womens = re.compile(wf.group(1)) if wf else None
    problems = []
    if not wcomps:
        problems.append('WCOMPS not found in index.html')
    men = set()
    for l in raw:
        p = l.split('|')
        if len(p) > 3 and p[3].strip() not in wset and not (womens and (womens.search(p[1]) or womens.search(p[2]))):
            men.update([p[1], p[2]])
    path = os.path.join(ROOT, 'data', 'women-teams.txt')
    try:
        teams = [l.rstrip('\n') for l in open(path, encoding='utf-8') if l.strip() and not l.startswith('#')]
    except FileNotFoundError:
        teams = []
        problems.append('data/women-teams.txt missing')
    agreed, seen_off = set(), set()
    for l in teams:
        p = l.split('|')
        if len(p) != 4 or p[3] not in ('yes', 'no'):
            problems.append(f'women-teams.txt: needs 4 fields, the last yes or no: {l!r}')
            continue
        off, name, link, only = p
        if off in seen_off:
            problems.append(f'women-teams.txt: official name listed twice: {off}')
        seen_off.add(off)
        if name in agreed:
            problems.append(f'women-teams.txt: our name used twice: {name}')
        agreed.add(name)
        if only == 'no' and (not name.endswith(' Women') or name.count('Women') != 1):
            problems.append(f'women-teams.txt: our name must end in " Women" exactly once: {name}')
        if only == 'yes' and ('Women' in name or link != '-'):
            problems.append(f'women-teams.txt: a women-only club keeps its own name and links to no men\'s club: {name}')
        if name in men:
            problems.append(f'women-teams.txt: our name clashes with a men\'s team in RAW: {name}')
        if link != '-' and name != link + ' Women':
            problems.append(f'women-teams.txt: {name} should be "{link} Women" to match our men\'s spelling')
    legacy = 0
    for l in raw:
        p = l.split('|')
        if len(p) < 4:
            continue
        if p[3].strip() in wset:
            for t in (p[1], p[2]):
                if t in agreed:
                    continue
                if womens and womens.search(t) and '(W)' in t:
                    legacy += 1  # old pre-launch line, hidden by the WOMENS filter
                    continue
                problems.append(f'RAW women\'s line uses a name not in data/women-teams.txt: {t!r} in {l[:80]!r}')
    print(f'Women\'s check: {len(agreed)} teams, ' + ('OK' if not problems else f'{len(problems)} problem(s)') +
          (f'; {legacy} old hidden "(W)" name(s) in RAW' if legacy else ''))
    for x in problems:
        print('  - ' + x)
    sys.exit(2 if problems else 0)


if __name__ == '__main__':
    main()
