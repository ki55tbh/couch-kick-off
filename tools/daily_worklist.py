#!/usr/bin/env python3
"""Couch Kick-Off daily worklist and check ledger (used by routines/daily.md).

  python3 tools/daily_worklist.py              Start today's run: build the worklist from RAW plus anything carried over,
                                               print it, write data/check-ledger.txt (editable statuses) and
                                               data/check-ledger.txt.expected (the frozen list of IDs due today).
                                               If today's ledger already exists, it resumes: nothing is reset.
  python3 tools/daily_worklist.py --report     After the run: validate the ledger against the frozen list, then print the
                                               three-part report. Exits 1 (and never prints a review status) if the ledger
                                               is missing, stale, empty, has duplicates, missing or extra IDs, an unknown
                                               status, an unsuccessful item without a reason, or if UPDATED.summary is not
                                               honest about carried-over checks.
  python3 tools/daily_worklist.py --failed-stamp-check
                                               Damaged-ledger procedure only: confirms, against Git HEAD, that RAW is unchanged,
                                               only UPDATED.status ('failed') and last_attempt (today) changed in UPDATED, both
                                               ledger files are untouched, and no routine, tool or data file is changed.
  Options: --date YYYY-MM-DD (UK date; default today in Europe/London), --index FILE, --ledger FILE.

Ledger line: id|status|date|first due|source|note
  status: done (checked; note = outcome, e.g. "no change", "confirmed BBC Scotland", "no official pick yet"),
          unsuccessful (couldn't check; note = reason, e.g. "source unreadable"), not_attempted, or open (= not attempted).
Date ranges are inclusive: "next 10 days" = today to today + 10; Women's Champions League = today to today + 14;
the listing check covers today, today + 1 and today + 2.
Carry-forward: unsuccessful and not-attempted items come back the next run. Fixture items (line:, wcl-bbc:) expire only
when their date has passed; deep checks never expire until done; repeated sweeps and listing checks merge into today's
item, keeping the earlier failure in its note. Carried fixture lines are reconciled with current RAW (moved, removed,
resolved or ambiguous). The script never edits RAW: all confirmation rules stay in routines/daily.md.
"""
import argparse, datetime as dt, os, re, subprocess, sys
from zoneinfo import ZoneInfo

GENERIC = {'S', 'SF', 'SP', 'SPL', 'SME', 'T', 'PS', 'BBC', 'Sky Sports', 'TNT Sports', 'Premier Sports', 'ITV'}
STATUSES = ('done', 'unsuccessful', 'not_attempted', 'open')
SKY = 'Sky Sports schedule https://www.skysports.com/watch/football-on-sky'
PSUK = 'Premier Sports UK https://www.premiersports.com/gb/welcome-ios'
SOURCES = {
    'PL': [SKY, 'premierleague.com broadcast selections news', 'TNT Sports schedule'],
    'CH': [SKY, 'efl.com TV selections news', 'ITV Sport'], 'L1': [SKY, 'efl.com TV selections news'], 'L2': [SKY, 'efl.com TV selections news'],
    'EFLT': ['efl.com EFL Trophy news', SKY], 'CC': ['efl.com Carabao Cup news', SKY],
    'SPL': ['spfl.co.uk/news (TV selections)', PSUK, SKY],
    'SCH': ['spfl.co.uk/news (Championship TV selections, BBC Scotland; search older articles too)', 'BBC Sport Scotland schedule'],
    'Scottish League One': ['spfl.co.uk/news (League 1 selections, BBC ALBA; search older articles too)', 'BBC ALBA schedule'],
    'Scottish League Two': ['spfl.co.uk/news', 'BBC ALBA schedule'],
    'Scottish Cup': ['scottishfa.co.uk news (TV selections)', PSUK, 'BBC Scotland'],
    'FA Cup': ['thefa.com FA Cup fixtures ("Live on" column)', 'TNT Sports schedule', 'BBC Sport'],
    'LL': [PSUK, 'Disney+ UK (Saturday 8pm game)'], 'CDR': [PSUK],
    'SA': ['DAZN blanket rule (kick-off set, outside blackout)', 'BBC ALBA schedule', 'TNT Sports schedule'],
    'BL': ['bundesliga.com UK broadcast news', 'YouTube channels (Overlap Daily, Jamie Vardy, Bundesliga)', SKY],
    'UCL': ['TNT Sports schedule', 'Prime Video (Tuesday pick)'], 'UEL': ['TNT Sports schedule'], 'UECL': ['TNT Sports schedule'],
    'WSL': ['wslfootball.com/fixtures/wsl', 'wslfootball.com broadcast picks news'],
    'WCL': ['BBC Sport TV and live-streams schedule', 'uefa.com match previews', 'club announcements'],
    'WFAC': ["thefa.com Women's FA Cup fixtures", 'TNT Sports / Channel 4'],
}
DEFAULT_SOURCES = ["the broadcaster's own schedule", 'competition or club announcement']
LISTING = 'FotMob UK TV guide https://www.fotmob.com/en-GB/tv-guide/gb (listing: dates, kick-offs, postponements, exact channel names; never removes a "?")'
DAILY_SWEEP = [
    ('sweep:sky', 'Sky Sports football schedule https://www.skysports.com/watch/football-on-sky: new PL, EFL, SPFL, WSL, Bundesliga picks'),
    ('sweep:tnt', 'TNT Sports football schedule: PL 12:30s, FA Cup, UCL/UEL/UECL, Serie A'),
    ('sweep:premiersports', PSUK + ': LaLiga, Copa del Rey, SPFL, Scottish cups'),
    ('sweep:spfl', 'spfl.co.uk/news page 1: Premiership (Sky, Premier Sports), Championship (BBC Scotland), League 1 (BBC ALBA), fixture changes'),
    ('sweep:bbc', "BBC Sport live football on TV and iPlayer: BBC Scotland, BBC ALBA, BBC One/Two/Three, women's games"),
]
DEEP = {
    0: ('deep:pl-efl', 'Premier League and EFL: premierleague.com broadcast selections, efl.com TV selections (Sky, ITV), club fixture-change posts; PL "TV pick TBC" lines whose weekend picks are out'),
    1: ('deep:spfl', 'All SPFL divisions and Scottish cups: spfl.co.uk/news pages 1 and 2, scottishfa.co.uk, BBC Sport Scotland, BBC ALBA'),
    2: ('deep:cups', "Cups: thefa.com FA Cup and Women's FA Cup, Carabao Cup, EFL Trophy (Sky, TNT, BBC, ITV, Channel 4)"),
    3: ('deep:europe-intl', 'European club competitions (TNT, Prime Video Tuesday pick) and internationals (qualifiers, Nations League, friendlies, venues)'),
    4: ('deep:euro-leagues', 'European leagues: LaLiga dates and Disney+ Saturday game, Serie A dates and BBC ALBA pick, Bundesliga dates and YouTube streams'),
    5: ('deep:women', "Women's football: WSL broadcast picks news, Women's Champions League (UEFA, clubs), Women's FA Cup picks"),
    6: ('deep:other', 'Everything else in RAW: MLS, CONCACAF, Coppa Italia and other listed competitions'),
}
GROUPS = {1: 'TODAY AND TOMORROW (retries first)', 2: 'CARRIED OVER (later fixtures and deep checks)', 3: 'NEXT 10 DAYS (to today + 10, inclusive)',
          4: "WOMEN'S CHAMPIONS LEAGUE BBC CHECK (to today + 14, inclusive)", 5: 'DAILY SWEEP FOR NEW SELECTIONS', 6: "TODAY'S DEEP CHECK"}

def uk_today():
    return dt.datetime.now(ZoneInfo('Europe/London')).date()

def read_index(index):
    s = open(index, encoding='utf-8').read()
    i = s.index('const RAW'); a = s.index('`', i) + 1; b = s.index('`', a)
    rows = []
    for line in s[a:b].split('\n'):
        f = line.split('|')
        if len(f) < 5 or not re.match(r'\d{4}-\d{2}-\d{2} ', f[0]):
            continue
        rows.append({'d': f[0][:10], 't': f[0][11:].strip(), 'h': f[1], 'a': f[2], 'c': f[3], 'ch': f[4], 'n': f[5] if len(f) > 5 else ''})
    m = re.search(r"const UPDATED = \{.*?summary:'((?:[^'\\]|\\.)*)'", s)
    return rows, (m.group(1) if m else '')

def needs_check(r):
    toks = [x.strip() for x in r['ch'].split(',') if x.strip()]
    if not toks or r['ch'] == 'NOTV':
        return None
    if 'TBC' in toks:
        return 'TV pick TBC'
    if any(x.endswith('?') for x in toks):
        return 'expected: ' + ','.join(x for x in toks if x.endswith('?'))
    if any(x in GENERIC for x in toks):
        return 'broadcaster confirmed, exact channel unknown'
    if 'May also be free on YouTube' in r['n']:
        return 'YouTube pick not yet known (Overlap Daily, Jamie Vardy, Bundesliga)'
    return None

def line_id(r):
    return f"line:{r['d']}|{r['h']}|{r['a']}|{r['c']}"

def kind(iid):
    return iid.split(':', 1)[0]

def base(iid):
    return ':'.join(iid.split(':')[:2]) if kind(iid) in ('sweep', 'deep', 'listing') else iid

def parse_ledger(path):
    """Returns (run date, items in file order). Raises ValueError on a malformed line."""
    run, items = None, []
    for l in open(path, encoding='utf-8').read().split('\n'):
        if l.startswith('# run '):
            run = l[6:16]
        if not l.strip() or l.startswith('#'):
            continue
        f = l.split('|')
        if l.startswith('line:'):
            f = ['|'.join(f[:4])] + f[4:]
        if len(f) < 6:
            raise ValueError(f'malformed line: {l}')
        items.append({'id': f[0], 'status': f[1], 'date': f[2], 'first': f[3], 'source': f[4], 'note': '|'.join(f[5:])})
    return run, items

def build(today, rows, old_items, old_run):
    T, T1, T2 = today.isoformat(), (today + dt.timedelta(days=1)).isoformat(), (today + dt.timedelta(days=2)).isoformat()
    T10, T14 = (today + dt.timedelta(days=10)).isoformat(), (today + dt.timedelta(days=14)).isoformat()
    work, notes, have = [], [], {}

    def add(group, date, iid, src, why, first=T, carried=False):
        if iid in have:  # keep the earlier (carried) entry, add today's reason to it
            w = have[iid]
            if why not in w['why']:
                w['why'] += '; ' + why
            w['group'] = min(w['group'], group)
            return
        w = {'group': group, 'date': date, 'id': iid, 'src': src, 'why': why, 'first': first, 'carried': carried}
        have[iid] = w
        work.append(w)

    def srcs(c):
        return '; '.join(SOURCES.get(c, DEFAULT_SOURCES))

    def urgent(d):
        return 1 if d <= T1 else 2

    # Carried over from the last run.
    for it in old_items:
        if it['status'] not in ('unsuccessful', 'not_attempted', 'open'):
            continue
        st = 'not_attempted' if it['status'] == 'open' else it['status']
        prev = f"retry from {it['first']} ({st}{': ' + it['note'] if it['note'] else ''})"
        k = kind(it['id'])
        if k in ('sweep', 'listing'):
            notes.append(('merged', it['id'], prev))
            continue
        if k == 'deep':
            add(2, it['date'], it['id'], it['source'], prev, it['first'], True)  # never expires until done
            continue
        if it['date'] < T and k == 'line':
            # The old date has passed, but the fixture may have moved overnight.
            # A later meeting alone cannot prove it is the same round or leg.
            d, h, a, c = it['id'][5:].split('|')
            dates = {r['d'] for r in rows if (r['h'], r['a'], r['c']) == (h, a, c)}
            later = sorted(day for day in dates if day >= T)
            if d not in dates and later:
                warning = 'AMBIGUOUS: original date gone. Check possible move vs separate round or leg on ' + ', '.join(later)
                notes.append(('review', it['id'], warning))
                add(urgent(later[0]), d, it['id'], it['source'], prev + '. ' + warning, it['first'], True)
                continue
        if it['date'] < T:
            notes.append(('expired', it['id'], f"fixture date {it['date']} passed; last {st}{': ' + it['note'] if it['note'] else ''}"))
            continue
        if k == 'line':
            d, h, a, c = it['id'][5:].split('|')
            cur = [r for r in rows if r['h'] == h and r['a'] == a and r['c'] == c]
            same = [r for r in cur if r['d'] == d]
            if same:
                if not needs_check(same[0]) and same[0]['d'] > T1:  # today/tomorrow lines always keep their matchday check
                    notes.append(('resolved', it['id'], f"now '{same[0]['ch']}' in RAW"))
                    continue
            else:
                fut = [r for r in cur if r['d'] >= T]
                if not fut:
                    notes.append(('removed', it['id'], 'no longer in RAW on this date or any later date: check why'))
                    continue
                if len(fut) > 1:
                    add(urgent(d), d, it['id'], it['source'], prev + '; AMBIGUOUS: RAW has this pairing on ' + ', '.join(x['d'] for x in fut) + ' (separate rounds or legs?): review by hand', it['first'], True)
                    continue
                r = fut[0]
                notes.append(('moved', it['id'], f"now dated {r['d']} in RAW"))
                if not needs_check(r):
                    notes.append(('resolved', line_id(r), f"now '{r['ch']}' in RAW"))
                    continue
                add(urgent(r['d']), r['d'], line_id(r), srcs(c), prev + f'; moved from {d}', it['first'], True)
                continue
        add(urgent(it['date']), it['date'], it['id'], it['source'], prev, it['first'], True)
    # Whole days with no run: their deep checks.
    if old_run:
        d = dt.date.fromisoformat(old_run) + dt.timedelta(days=1)
        while d < today:
            gid, gtxt = DEEP[d.weekday()]
            add(2, d.isoformat(), f'{gid}:{d.isoformat()}', gtxt, f'no run on {d.isoformat()}', d.isoformat(), True)
            d += dt.timedelta(days=1)
    # Today and tomorrow (inclusive), every competition, plus the quick listing check through today + 2.
    for r in sorted(rows, key=lambda r: (r['d'], r['t'])):
        if r['d'] in (T, T1) and r['ch'] != 'NOTV':
            add(1, r['d'], line_id(r), srcs(r['c']), 'matchday ' + (needs_check(r) or 'confirmed: look for an extra broadcaster, especially free-to-air'))
    earlier = '; '.join(f'{i} {p}' for k, i, p in notes if k == 'merged' and kind(i) == 'listing')
    add(1, T, f'listing:{T}', LISTING, f'quick check of every listed game on {T}, {T1} and {T2}: dates, kick-offs, postponements' + (f' (earlier: {earlier})' if earlier else ''))
    if today.weekday() in (4, 5):
        add(1, T, f'matchday-checks:{T}', 'routines/daily.md step 0b', 'West Ham and Rangers Saturday check')
    for d in sorted({r['d'] for r in rows if r['c'] == 'WCL' and T <= r['d'] <= T14}):
        add(1 if d <= T1 else 4, d, f'wcl-bbc:{d}', '; '.join(SOURCES['WCL']), "BBC pick for this Women's Champions League matchday")
    # Next 10 days, today + 2 to today + 10 inclusive.
    for r in sorted(rows, key=lambda r: (r['d'], r['t'])):
        if T2 <= r['d'] <= T10:
            why = needs_check(r)
            if why:
                add(3, r['d'], line_id(r), srcs(r['c']), why)
    for iid, src in DAILY_SWEEP:
        earlier = '; '.join(f'{i} {p}' for k, i, p in notes if k == 'merged' and base(i) == iid)
        add(5, T, f'{iid}:{T}', src, 'daily sweep for new official selections' + (f' (earlier: {earlier})' if earlier else ''))
    gid, gtxt = DEEP[today.weekday()]
    add(6, T, f'{gid}:{T}', gtxt, 'deep check (weekly rotation)')
    # Today and tomorrow first; within each group retries first, then by date.
    work.sort(key=lambda w: (w['group'], not w['carried'], w['date']))
    return work, notes

def write(path, today, work, notes):
    T = today.isoformat()
    with open(path + '.expected.tmp', 'w', encoding='utf-8') as f:
        f.write(f'# run {T}\n' + ''.join(w['id'] + '\n' for w in work))
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        f.write(f'# run {T} (Europe/London). Set each status: done (note = outcome), unsuccessful (note = reason) or not_attempted.\n')
        f.write('# id|status|date|first due|source|note\n')
        for k, i, p in notes:
            if k != 'merged':
                f.write(f'# {k}: {i}: {p}\n')
        for w in work:
            f.write(f"{w['id']}|open|{w['date']}|{w['first']}|{w['src']}|\n")
    os.replace(path + '.expected.tmp', path + '.expected')
    os.replace(path + '.tmp', path)

def git(cwd, *args):
    p = subprocess.run(['git', '-C', cwd, *args], capture_output=True, text=True)
    return p.returncode, p.stdout.rstrip('\n')

def ledger_history(ledger):
    """('no-git', None), ('never', None) or ('existed', restore_command): did the ledger ever exist in Git history?"""
    d = os.path.dirname(os.path.abspath(ledger)) or '.'
    if git(d, 'rev-parse', '--is-inside-work-tree')[1] != 'true':
        return 'no-git', None
    names = [os.path.basename(ledger), os.path.basename(ledger) + '.expected']
    rc, last = git(d, 'log', 'HEAD', '-1', '--format=%H', '--', *names)
    if rc or not last:
        return 'never', None
    rc, top = git(d, 'rev-parse', '--show-toplevel')
    rel = [os.path.relpath(os.path.join(d, n), top) for n in names]
    src = last[:12] if git(d, 'cat-file', '-e', f'{last}:{rel[0]}')[0] == 0 else last[:12] + '^'  # deleted there: take its parent
    return 'existed', f"git checkout {src} -- {' '.join(rel)}"

def failed_stamp_check(today, index, ledger):
    T = today.isoformat()
    errors = []
    d = os.path.dirname(os.path.abspath(index)) or '.'
    if git(d, 'rev-parse', '--is-inside-work-tree')[1] != 'true':
        print('FAILED-STAMP CHECK FAILED:\n- not a Git repository: cannot compare with the last published version'); sys.exit(1)
    top = git(d, 'rev-parse', '--show-toplevel')[1]
    rel_index = os.path.relpath(os.path.abspath(index), top)
    rc, head = git(d, 'show', f'HEAD:{rel_index}')
    if rc:
        print(f'FAILED-STAMP CHECK FAILED:\n- {rel_index} is not in Git HEAD'); sys.exit(1)
    cur = open(index, encoding='utf-8').read()
    raw = lambda s: s[s.index('const RAW'):s.index('`', s.index('`', s.index('const RAW')) + 1)]
    if raw(cur) != raw(head):
        errors.append('RAW differs from the last published version: no fixture changes may go out with a failed stamp')
    upd = lambda s: next((l for l in s.split('\n') if l.lstrip().startswith('const UPDATED')), '')
    field = lambda l, k: (re.search(r'\b' + k + r":'([^']*)'", l) or [None, None])[1]
    new_u, old_u = upd(cur), upd(head)
    if field(new_u, 'status') != 'failed':
        errors.append("UPDATED.status must be 'failed'")
    if not (field(new_u, 'last_attempt') or '').startswith(T + 'T'):
        errors.append(f'UPDATED.last_attempt must be today ({T})')
    strip = lambda l: re.sub(r"\b(last_attempt|status):'[^']*'", '', l)
    if strip(new_u) != strip(old_u):
        errors.append('UPDATED changed beyond status and last_attempt (last_ok, summary and changes must stay as published)')
    rel_l = [os.path.relpath(os.path.abspath(x), top) for x in (ledger, ledger + '.expected')]
    if git(top, 'status', '--porcelain', '--', *rel_l)[1]:
        errors.append('the check ledger files differ from Git HEAD: leave the damaged ledger exactly as it is')
    changed = [l[3:] for l in git(top, 'status', '--porcelain')[1].split('\n') if l.strip()]
    bad = [f for f in changed if f.startswith(('routines/', 'tools/', 'data/')) and f != 'data/free-log.txt']
    if bad:
        errors.append('files that must not change in a failed attempt: ' + ', '.join(bad))
    if errors:
        print('FAILED-STAMP CHECK FAILED:\n- ' + '\n- '.join(errors)); sys.exit(1)
    print('FAILED-STAMP CHECK PASSED: RAW, the summary and both ledger files are unchanged. Commit only: ' + (', '.join(changed) or 'nothing changed'))

def start(today, index, ledger):
    rows, _ = read_index(index)
    T = today.isoformat()
    old_run, old_items = None, []
    # Only initialise with both files absent (first ever run). Never rewrite a damaged or partial pair.
    if os.path.exists(ledger) or os.path.exists(ledger + '.expected'):
        old_run, old_items = validated_pair(ledger)
    else:
        state, restore = ledger_history(ledger)
        if state == 'existed':
            print('CHECK LEDGER FAILED: both ledger files are missing, but Git history shows they existed, so this is not a first run. '
                  f'Do not start a new ledger. Treat this run as a failed attempt; Gareth can restore them with: {restore}')
            sys.exit(1)
        print('First run: no check ledger in this folder or in Git history; starting a new one (nothing carried over).'
              if state == 'never' else 'First run: no check ledger yet (not a Git repository, so history was not checked); starting a new one.')
    if old_run == T:
        with open(ledger, encoding='utf-8') as f:
            for line in f:
                if line.startswith('# review: '):
                    print(line.rstrip())
        print(f'Resuming the run already started on {T}: statuses kept, nothing reset. Still open:')
        for it in old_items:
            if it['status'] in ('open', 'not_attempted'):
                print(f"- {it['id']} [{it['date']}]")
        return
    if old_run and old_run > T:
        sys.exit(f'Ledger is from {old_run}, later than {T}; refusing to overwrite.')
    work, notes = build(today, rows, old_items, old_run)
    write(ledger, today, work, notes)
    print(f'Worklist for {T} ({today.strftime("%A")}): {len(work)} items. Ledger: {ledger}')
    for k, i, p in notes:
        if k != 'merged':
            print(f'{k.upper()}: {i}: {p}')
    cur = None
    for w in work:
        if w['group'] != cur:
            cur = w['group']
            print(f"\n== {GROUPS[cur]}")
        print(f"- {w['id']} [{w['date']}]{' RETRY' if w['carried'] else ''} {w['why']}\n    sources: {w['src']}")
    firsts = {w['src'].split(';')[0].split(' http')[0].split(':')[0].strip() for w in work}
    print(f'\nDistinct first sources to open: {len(firsts)}')

def validated_pair(ledger, T=None):
    if not os.path.exists(ledger) or not os.path.exists(ledger + '.expected'):
        print('CHECK LEDGER FAILED (no review status given):\n- ledger or its .expected list is missing. Restore the matching pair before continuing.')
        sys.exit(1)
    try:
        run, items = parse_ledger(ledger)
    except ValueError as e:
        print(f'CHECK LEDGER FAILED (no review status given):\n- {e}')
        sys.exit(1)
    errors = []
    exp_lines = open(ledger + '.expected', encoding='utf-8').read().split('\n')
    exp_run = exp_lines[0][6:16] if exp_lines and exp_lines[0].startswith('# run ') else None
    expected = [l for l in exp_lines[1:] if l.strip()]
    if T is None:
        T = run
    try:
        dt.date.fromisoformat(run or '')
    except ValueError:
        errors.append('ledger run date missing or invalid')
    if len(expected) != len(set(expected)):
        errors.append('duplicate IDs in the frozen list')
    if run != T or exp_run != T:
        errors.append(f'ledger is for {run} (expected list {exp_run}), not {T}: stale')
    if not expected or not items:
        errors.append('ledger or expected list is empty')
    ids = [i['id'] for i in items]
    dups = sorted({i for i in ids if ids.count(i) > 1})
    if dups:
        errors.append('duplicate IDs: ' + ', '.join(dups))
    missing = [i for i in expected if i not in ids]
    extra = [i for i in ids if i not in expected]
    if missing:
        errors.append('IDs missing from the ledger: ' + ', '.join(missing))
    if extra:
        errors.append('IDs not in the expected list: ' + ', '.join(extra))
    bad = [i['id'] for i in items if i['status'] not in STATUSES]
    if bad:
        errors.append('unknown status on: ' + ', '.join(bad))
    nores = [i['id'] for i in items if i['status'] == 'unsuccessful' and not i['note'].strip()]
    if nores:
        errors.append('unsuccessful without a reason: ' + ', '.join(nores))
    if errors:
        print('CHECK LEDGER FAILED (no review status given):\n- ' + '\n- '.join(errors))
        sys.exit(1)
    return run, items

def report(today, index, ledger):
    T = today.isoformat()
    _, items = validated_pair(ledger, T)
    errors = []
    # A failed attempt preserves the last good public summary per daily.md.
    upd = next((l for l in open(index, encoding='utf-8') if l.lstrip().startswith('const UPDATED')), '')
    field = lambda k: (re.search(r'\b' + k + r":'([^']*)'", upd) or [None, None])[1]
    failed = field('status') == 'failed'
    if failed and not (field('last_attempt') or '').startswith(T + 'T'):
        errors.append(f'Failed attempt must be dated today: UPDATED.last_attempt is not {T}')
    done = [i for i in items if i['status'] == 'done']
    fail = [i for i in items if i['status'] == 'unsuccessful']
    skip = [i for i in items if i['status'] in ('not_attempted', 'open')]
    n = len(fail) + len(skip)
    _, summary = read_index(index)
    phrase = f"{n} check{'' if n == 1 else 's'} carried over to the next run"
    if not failed and n and re.search(r'other games checked|all (games|checks) (were )?checked|fully checked', summary, re.I):
        errors.append('UPDATED.summary claims a full check but the review is PARTIAL')
    if not failed and n and not re.search(r'(?<!\d)' + re.escape(phrase) + r'\Z', summary.rstrip('. ')):
        errors.append(f'UPDATED.summary must end with "{phrase}"')
    if not failed and not n and 'carried over' in summary.lower():
        errors.append('UPDATED.summary mentions carried-over checks but none are pending')
    if errors:
        print('CHECK LEDGER FAILED (no review status given):\n- ' + '\n- '.join(errors))
        sys.exit(1)
    hdr = [l[2:] for l in open(ledger, encoding='utf-8').read().split('\n') if re.match(r'# (expired|moved|removed|resolved): ', l)]
    key = lambda i: (i['date'], i['id'])
    out = [f'Checks for {T}: {len(done)} completed, {len(fail)} attempted but unsuccessful, {len(skip)} not attempted.', 'Completed:']
    out += [f"- {i['id']}: {i['note'] or 'no change'}" for i in done] or ['- none']
    out.append('Attempted but unsuccessful (carried to the next run):')
    out += [f"- {i['id']} [{i['date']}]: {i['note']}" for i in sorted(fail, key=key)] or ['- none']
    out.append('Not attempted (carried to the next run):')
    out += [f"- {i['id']} [{i['date']}]" for i in sorted(skip, key=key)] or ['- none']
    out.append('Expired, moved, removed or resolved since the last run:')
    out += [f'- {h}' for h in hdr] or ['- none']
    if failed:
        out.append(f'Review: FAILED ({phrase}). Previous successful summary retained.')
    else:
        out.append('Review: COMPLETE' if not n else f'Review: PARTIAL ({phrase})')
    print('\n'.join(out))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--date')
    ap.add_argument('--index', default='index.html')
    ap.add_argument('--ledger', default='data/check-ledger.txt')
    ap.add_argument('--report', action='store_true')
    ap.add_argument('--failed-stamp-check', action='store_true')
    a = ap.parse_args()
    today = dt.date.fromisoformat(a.date) if a.date else uk_today()
    (failed_stamp_check if a.failed_stamp_check else report if a.report else start)(today, a.index, a.ledger)

if __name__ == '__main__':
    main()
