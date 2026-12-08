#!/usr/bin/env python3
"""Check the unpublished shadow data in _shadow/ and prove none of it reaches the public site.

Usage: python3 tools/shadow_check.py              (data checks + leak checks, prints a report)
       python3 tools/shadow_check.py --leak-only  (leak checks only; used by tools/validate.py)
Exit code: 0 = all fine, 1 = shadow data problems (nothing public affected), 2 = LEAK: shadow data found
in public output. Jekyll skips folders starting with "_", so _shadow/ itself is never served.
"""
import os, re, sys
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHADOW = os.path.join(ROOT, '_shadow')


def lines(path):
    try:
        with open(path, encoding='utf-8') as f:
            return [l.rstrip('\n') for l in f if l.strip() and not l.startswith('#')]
    except FileNotFoundError:
        return None


def raw_lines(html):
    m = re.search(r'const RAW = `(.*?)`;', html, re.S)
    return [l for l in m.group(1).split('\n') if l.strip()] if m else []


def main():
    leak_only = '--leak-only' in sys.argv
    with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
        html = f.read()
    raw = raw_lines(html)
    men = set()
    for l in raw:
        p = l.split('|')
        if len(p) > 3 and p[3].strip() not in ('WSL', 'WCL'):
            men.update([p[1], p[2]])

    teams = lines(os.path.join(SHADOW, 'women-teams.txt')) or []
    # each shadow fixture file: (file name, competition code, channels allowed without a named confirmation)
    FILES = [('wcl.txt', 'WCL', {'DIS'}), ('wsl.txt', 'WSL', {'S', 'BBC', 'WSL YouTube', 'TBC'})]
    fixtures = [(fn, code, ok, l) for fn, code, ok in FILES for l in (lines(os.path.join(SHADOW, fn)) or [])]
    ours = {}
    problems, leaks = [], []

    # ---- data checks ----
    if not leak_only:
        uefa_seen = set()
        for l in teams:
            p = l.split('|')
            if len(p) != 4 or p[3] not in ('yes', 'no'):
                problems.append(f'women-teams.txt: needs 4 fields, the last yes or no: {l!r}')
                continue
            uefa, name, link, only = p
            if uefa in uefa_seen:
                problems.append(f'women-teams.txt: UEFA name listed twice: {uefa}')
            uefa_seen.add(uefa)
            if name in ours.values():
                problems.append(f'women-teams.txt: our name used twice: {name}')
            ours[uefa] = name
            if only == 'no' and (not name.endswith(' Women') or name.count('Women') != 1):
                problems.append(f'women-teams.txt: our name must end in " Women" exactly once: {name}')
            if only == 'yes' and 'Women' in name:
                problems.append(f'women-teams.txt: a women-only club keeps its own name, no "Women" added: {name}')
            if only == 'yes' and link != '-':
                problems.append(f'women-teams.txt: a women-only club cannot link to a men\'s club: {name}')
            if name in men:
                problems.append(f'women-teams.txt: our name clashes with a men\'s team in RAW: {name}')
            if link != '-' and link not in men:
                problems.append(f'women-teams.txt: linked men\'s club not in RAW: {link}')
            if link != '-' and name != link + ' Women':
                problems.append(f'women-teams.txt: {name} should be "{link} Women" to match our men\'s spelling')
        names = set(ours.values())
        seen, busy = set(), set()
        for fn, code, allowed, l in fixtures:
            p = l.split('|')
            if len(p) != 7:
                problems.append(f'{fn}: needs 7 fields: {l!r}')
                continue
            when, home, away, comp, chans, note, source = p
            try:
                datetime.strptime(when, '%Y-%m-%d %H:%M')
            except ValueError:
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2} TBC', when):
                    problems.append(f'{fn}: bad date or time: {when}')
            if comp != code:
                problems.append(f'{fn}: competition must be {code}: {l!r}')
            for t in (home, away):
                if t not in names:
                    problems.append(f'{fn}: team not in women-teams.txt: {t}')
            if home == away:
                problems.append(f'{fn}: home and away are the same: {l!r}')
            for c in [c.strip() for c in chans.split(',') if c.strip()]:
                if c not in allowed and 'confirmed' not in source.lower():
                    problems.append(f'{fn}: {c} needs its own confirmation named in the source field: {home} v {away}')
            if not source.strip():
                problems.append(f'{fn}: no source: {home} v {away}')
            key = (when[:10], home, away)
            if key in seen:
                problems.append(f'{fn}: duplicate fixture: {home} v {away} on {when[:10]}')
            seen.add(key)
            for t in (home, away):
                if (when[:10], t) in busy:
                    problems.append(f'{fn}: {t} plays twice on {when[:10]}')
                busy.add((when[:10], t))
            cl = [c.strip() for c in chans.split(',') if c.strip()]
            if 'TBC' in cl and len(cl) > 1:
                problems.append(f'{fn}: TBC cannot sit beside a channel: {home} v {away}')
            if not cl:
                problems.append(f'{fn}: no channel: {home} v {away}')
    else:
        for l in teams:
            p = l.split('|')
            if len(p) == 4:
                ours[p[0]] = p[1]

    # ---- leak checks: nothing from _shadow may appear in anything the site serves ----
    # Only teams in fixture files still in _shadow/ are secret. When a competition launches, its file moves to
    # _shadow/archive/ and its games are public on purpose.
    names = sorted({x for f in fixtures for x in f[3].split('|')[1:3]})
    # RAW may hold old women's lines from before the shadow trial (named "Team (W)"). The page's WOMENS
    # filter drops every one of them before anything is shown or built, so they are reported, not failed.
    # A RAW women's line the filter would NOT hide, or any RAW line using a shadow team name, is a leak.
    today = datetime.now().strftime('%Y-%m-%d')
    try:
        from zoneinfo import ZoneInfo
        today = datetime.now(ZoneInfo('Europe/London')).strftime('%Y-%m-%d')
    except Exception:
        pass
    wf = re.search(r'const WOMENS = /(.*?)/;', html)
    womens = re.compile(wf.group(1)) if wf else None
    legacy = 0
    legacy_future = []
    for l in raw:
        p = l.split('|')
        if len(p) < 4:
            continue
        if p[1] in names or p[2] in names:
            leaks.append(f'index.html RAW uses a shadow team name: {l[:90]!r}')
        elif p[3].strip() in [code for fn, code, _ in FILES if os.path.exists(os.path.join(SHADOW, fn))]:
            hidden = womens is not None and (womens.search(p[1]) or womens.search(p[2]))
            if not hidden:
                leaks.append(f'index.html RAW holds a {p[3].strip()} line the WOMENS filter would not hide: {l[:90]!r}')
            else:
                legacy += 1
                if l[:10] >= today:
                    legacy_future.append(l[:90])
    # Public women's lines (launched competitions) must use the agreed names from women-teams.txt: never the old
    # "Team (W)" style, never a men's name, so women's and men's clubs can't merge.
    launched = [code for fn, code, _ in FILES if not os.path.exists(os.path.join(SHADOW, fn))]
    agreed = {l.split('|')[1] for l in teams if len(l.split('|')) == 4}
    for l in raw:
        p = l.split('|')
        if len(p) > 3 and p[3].strip() in launched:
            for t in (p[1], p[2]):
                if t not in agreed:
                    leaks.append(f'index.html RAW women\'s line uses a name not in _shadow/women-teams.txt: {t!r} in {l[:80]!r}')
    full = {'WCL': "Women's Champions League", 'WSL': "Women's Super League"}
    secret_comps = [full[code] for fn, code, _ in FILES if os.path.exists(os.path.join(SHADOW, fn))]
    pattern = re.compile('|'.join(re.escape(n) for n in names)) if names else None
    checked = 0
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if not d.startswith(('.', '_')) and d not in ('node_modules',)]
        for fn in filenames:
            if not fn.endswith(('.html', '.ics', '.xml', '.webmanifest')):
                continue
            path = os.path.join(dirpath, fn)
            rel = os.path.relpath(path, ROOT)
            with open(path, encoding='utf-8', errors='ignore') as f:
                text = f.read()
            checked += 1
            scan = text
            if rel == 'index.html':
                # RAW is checked line by line above; old "(W)" lines there are hidden by the WOMENS filter
                scan = re.sub(r'const RAW = `.*?`;', '', text, flags=re.S)
            if pattern and pattern.search(scan):
                leaks.append(f'{rel} contains a shadow team name ({pattern.search(scan).group(0)})')
            for comp in secret_comps:
                if rel != 'index.html' and comp in text:
                    leaks.append(f'{rel} mentions {comp}, still in a shadow trial')

    if not leak_only:
        counts = ', '.join(f"{sum(1 for f in fixtures if f[1] == code)} {code}" for _, code, _ in FILES)
        print(f'Shadow data: {len(teams)} women\'s teams; fixtures: {counts}.')
        print('Shadow data checks: ' + ('OK' if not problems else f'{len(problems)} problem(s)'))
        for x in problems:
            print('  - ' + x)
    if legacy:
        print(f'Note: {legacy} old women\'s line(s) from before the trial sit in RAW, all hidden by the WOMENS filter; {len(legacy_future)} of them are today or later.')
        for x in legacy_future:
            print('  (hidden, old style) ' + x)
    print(f'Leak check ({checked} public files, {len(names)} team names): ' + ('OK, nothing public' if not leaks else f'LEAK, {len(leaks)} finding(s)'))
    for x in leaks:
        print('  - ' + x)
    sys.exit(2 if leaks else 1 if problems else 0)


if __name__ == '__main__':
    main()
