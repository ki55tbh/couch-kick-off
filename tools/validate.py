#!/usr/bin/env python3
"""Check index.html before it is committed. Exit code 0 = safe to publish.

Usage: python3 tools/validate.py            (compares with the last committed version)
Checks: every fixture line has at least 5 fields; no duplicate fixture lines; the fixture
count has not dropped by more than 10%; the UPDATED, KIT and AUDITS blocks and the About
section and the Cloudflare Web Analytics snippet are present; the page script parses (node --check); women's team names and fixture lines pass tools/women_check.py; no dependent streaming route is confirmed next to an Expected broadcaster.
"""
import re, subprocess, sys, tempfile

def fixtures(html):
    m = re.search(r'const RAW = `(.*?)`;', html, re.S)
    if not m:
        return None
    return [l for l in m.group(1).split('\n') if l.strip()]

def main():
    html = open('index.html', encoding='utf-8').read()
    errors = []
    lines = fixtures(html)
    if lines is None:
        errors.append('RAW block missing')
        lines = []
    bad = [l for l in lines if l.count('|') < 4]
    if bad:
        errors.append(f'{len(bad)} fixture lines have fewer than 5 fields, e.g. {bad[0][:80]!r}')
    dupes = sorted({l for l in lines if lines.count(l) > 1})
    if dupes:
        errors.append(f'{len(dupes)} duplicate fixture lines, e.g. {dupes[0][:80]!r}')
    try:
        prev = subprocess.run(['git', 'show', 'HEAD:index.html'], capture_output=True, text=True, check=True).stdout
        old = fixtures(prev) or []
        if old and len(lines) < len(old) * 0.9:
            errors.append(f'fixture count dropped from {len(old)} to {len(lines)} (more than 10%)')
    except Exception:
        pass
    for name, pat in [('UPDATED', r'const UPDATED = \{.*?\};'), ('KIT', r'const KIT=\{.*?\};'), ('VENUES', r'const VENUES = \{.*?\};'),
                      ('AUDITS', r'const AUDITS = \[.*?\];'), ('About section', r'id="about"')]:
        if len(re.findall(pat, html, re.S)) != 1:
            errors.append(f'{name} missing or duplicated')
    if html.count('static.cloudflareinsights.com/beacon.min.js') != 1 or '1c6cd6949d724fe697ffd4b014f24d91' not in html:
        errors.append('Cloudflare Web Analytics snippet missing or duplicated (it must stay just before </body>)')
    if html.count('<!-- TODAYTV -->') != 1 or html.count('<!-- /TODAYTV -->') != 1:
        errors.append('TODAYTV markers missing or duplicated')
    if html.count('<!-- TEAMPAGES -->') != 1 or html.count('<!-- /TEAMPAGES -->') != 1:
        errors.append('TEAMPAGES markers missing or duplicated (team page links are written between them)')
    js = '\n'.join(re.findall(r'<script>(.*?)</script>', html, re.S))
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False) as f:
        f.write(js)
    r = subprocess.run(['node', '--check', f.name], capture_output=True, text=True)
    if r.returncode != 0:
        errors.append('page script does not parse: ' + r.stderr.strip()[:300])
    team_ok = ''
    r = subprocess.run(['node', 'tools/build_pages.mjs', '--check'], capture_output=True, text=True)
    if r.returncode != 0:
        errors.append((r.stdout + r.stderr).strip()[:1500])
    else:
        team_ok = r.stdout.strip()
    # Women's team names (data/women-teams.txt) and every public women's fixture line
    r = subprocess.run(['python3', 'tools/women_check.py'], capture_output=True, text=True)
    if r.returncode != 0:
        errors.append('women\'s check: ' + r.stdout.strip()[:800])
    # Dependent streaming routes never confirm a game on their own: NOW (Sky), ITVX (ITV), STV Player (STV),
    # BBC iPlayer (a BBC TV channel), Premier Sports Player (Premier Sports). A solid route next to an Expected
    # parent ("Sky Sports+?,NOW") is an error. Allowed: a route on its own (independently confirmed, e.g. "BBC iPlayer"),
    # and a confirmed broadcaster with an Expected route ("BBC Scotland,BBC iPlayer?"). Confirming the broadcaster never
    # confirms the route by itself; that needs an official source or blanket rule (routines/daily.md).
    import re as _re2
    from datetime import datetime as _dt
    try:
        from zoneinfo import ZoneInfo as _Z
        _today = _dt.now(_Z('Europe/London')).strftime('%Y-%m-%d')
    except Exception:
        _today = _dt.now().strftime('%Y-%m-%d')
    _page = open('index.html', encoding='utf-8').read()
    # The free rule and the dependent-route map live only in index.html; read them from there.
    _rd = _re2.search(r"const ROUTE_DEP=\{(.*?)\};", _page)
    ROUTES = dict(_re2.findall(r"'([^']+)':/(.*?)/", _rd.group(1))) if _rd else {}
    if not ROUTES: errors.append('ROUTE_DEP not found in index.html')
    if not _re2.search(r"const freeConf=m=>", _page): errors.append('freeConf not found in index.html')
    # Single source: tools/build_pages.mjs must read FREE and ROUTE_DEP from index.html, never define its own copy.
    _bp = open('tools/build_pages.mjs', encoding='utf-8').read()
    if _re2.search(r"const\s+FREE\s*=\s*/|ROUTE_DEP\s*=\s*\{\s*'NOW'|ROUTE\s*=\s*\{\s*'NOW'", _bp) or "cut('const FREE = '" not in _bp:
        errors.append('tools/build_pages.mjs has its own copy of the free rule; it must read FREE and ROUTE_DEP from index.html')
    # Finished-game timing comes only from index.html (endAt); no separate timing in the build or its page scripts.
    if _re2.search(r"150\s*\*\s*60000|data-ko\]'\)\.forEach", _bp) or "cut('function lastSunUTC'" not in _bp or 'const endAt=m=>' not in _page:
        errors.append('finished-game timing must come from endAt in index.html (no separate timing in tools/build_pages.mjs)')
    _rm = _re2.search(r'const RAW = `(.*?)`;', _page, _re2.S)
    for l in (_rm.group(1).split('\n') if _rm else []):
        p = l.split('|')
        if len(p) < 5 or l[:10] < _today:
            continue
        chans = [c.strip() for c in p[4].split(',') if c.strip()]
        expd = [c[:-1] for c in chans if c.endswith('?')]
        for c in chans:
            if c in ROUTES and any(_re2.search(ROUTES[c], e) for e in expd):
                errors.append(f'streaming route {c} is confirmed but its broadcaster is Expected (mark it {c}?): {l[:90]}')
    # "Confirmed TV picks so far" block in the About section (written by build_pages.mjs from the data)
    import re as _re
    page = open('index.html', encoding='utf-8').read()
    mk = _re.search(r'<!--picks:start-->(.*?)<!--picks:end-->', page, _re.S)
    if not mk:
        errors.append('Confirmed TV picks block: markers missing')
    else:
        blk = mk.group(1); lis = _re.findall(r'<li>(.*?)</li>', blk)
        if len(lis) < 5: errors.append(f'Confirmed TV picks block: only {len(lis)} items')
        if 'Premier League:' not in blk: errors.append('Confirmed TV picks block: Premier League missing')
        if _re.search(r'undefined|NaN|Invalid Date|null', blk): errors.append('Confirmed TV picks block: undefined, NaN or invalid date')
        for li in lis:
            if not _re.fullmatch(r"<b>[^<]+:</b> [A-Z0-9][^<]*\.", li): errors.append('Confirmed TV picks block: badly formed item: ' + li[:80])
            for n in _re.findall(r'(\d+) of (\d+)', li):
                if int(n[0]) > int(n[1]) or int(n[1]) == 0: errors.append('Confirmed TV picks block: bad count: ' + li[:80])
    # Free football log (data/free-log.txt): format, no duplicates, played games only, men's and women's kept apart
    try:
        _fl = [l.rstrip('\n') for l in open('data/free-log.txt', encoding='utf-8') if l.strip() and not l.startswith('#')]
    except FileNotFoundError:
        _fl = None; errors.append('data/free-log.txt missing')
    if _fl is not None:
        _fr = _re2.search(r'const FREE = /(.*?)/;', _page); _free = _re2.compile(_fr.group(1)) if _fr else None
        _wn = set()
        for l in open('data/women-teams.txt', encoding='utf-8'):
            if l.strip() and not l.startswith('#') and len(l.split('|')) == 4: _wn.add(l.split('|')[1])
        _seen = set()
        for l in _fl:
            r = l.split('|')
            if len(r) != 10: errors.append('free log: needs 10 fields: ' + l[:90]); continue
            d, t, h, a, c, w, f, route, other, srcf = r
            if not _re2.fullmatch(r'\d{4}-\d\d-\d\d', d) or d >= _today: errors.append('free log: bad or future date: ' + l[:90])
            k = (d, h, a, c)
            if k in _seen: errors.append('free log: duplicate game: ' + l[:90])
            _seen.add(k)
            if w not in ('y', 'n') or (w == 'y') != (h in _wn or a in _wn): errors.append("free log: women's flag doesn't match the team names: " + l[:90])
            if route not in ('tv', 'online', 'unknown'): errors.append('free log: route must be tv, online or unknown: ' + l[:90])
            if not f or (_free and not all(_free.search(x) for x in f.split(','))): errors.append('free log: free channels missing or not free: ' + l[:90])
            if not _re2.match(r'(auto \d{4}-\d\d-\d\d$|backfill \d{4}-\d\d-\d\d: .+|corrected \d{4}-\d\d-\d\d: .+|void \d{4}-\d\d-\d\d: .+)', srcf): errors.append('free log: source must be auto, backfill, corrected or void with a date (and a reason for corrections): ' + l[:90])
    if errors:
        print('VALIDATION FAILED:\n- ' + '\n- '.join(errors))
        sys.exit(1)
    print(f'OK: {len(lines)} fixtures, script parses' + '. ' + team_ok)

if __name__ == '__main__':
    main()
