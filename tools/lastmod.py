#!/usr/bin/env python3
"""Sitemap <lastmod> dates: the day each page's content last really changed.

Called by tools/build_pages.mjs when it writes sitemap.xml:
  python3 tools/lastmod.py write YYYY-MM-DD   # normal build: update lastmod.json, print the dates
  python3 tools/lastmod.py check YYYY-MM-DD   # build --check (validate.py): print the dates, change nothing
stdin: a JSON list of page files, e.g. ["index.html", "liverpool/index.html"]. stdout: JSON {file: date}.

A page counts as changed when its content differs from the last commit (HEAD), using the same
normalise() as tools/indexnow.py: title, description, visible text and fixture data. Styling, page code
and the "Last updated" stamp are ignored, so design-only publishes and routine builds keep old dates.
Dates are kept in lastmod.json. A page missing from it gets the date of its last real change in git history.
"""
import json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from indexnow import ROOT, content, normalise

STORE = os.path.join(ROOT, 'lastmod.json')
DATE = re.compile(r'\d{4}-\d{2}-\d{2}$')

def git(*args):
    env = dict(os.environ, TZ='Europe/London')
    return subprocess.run(['git', '-C', ROOT, *args], capture_output=True, text=True, env=env).stdout

def from_history(path, limit=120):
    """Date (UK) of the newest commit in which this page's content really changed."""
    log = [l.split() for l in git('log', f'-{limit}', '--format=%H %cd', '--date=format-local:%Y-%m-%d', '--', path).splitlines() if l.strip()]
    if not log: return None
    newer = None
    for sha, day in log:
        c = content(sha, path)
        if newer is not None and c != newer[0]:
            return newer[1]
        newer = (c, day)
    return log[-1][1]  # unchanged as far back as we looked: the oldest date seen

def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ('write', 'check') or not DATE.match(sys.argv[2]):
        sys.exit(__doc__)
    mode, today = sys.argv[1], sys.argv[2]
    paths = json.load(sys.stdin)
    try: stored = json.load(open(STORE, encoding='utf-8'))
    except FileNotFoundError: stored = {}
    dates = {}
    for path in paths:
        try: disk = normalise(open(os.path.join(ROOT, path), encoding='utf-8').read())
        except FileNotFoundError: continue
        head = content('HEAD', path)
        if head is None or head != disk:
            dates[path] = today                      # new page, or its content changed in this build
        elif DATE.match(stored.get(path, '')):
            dates[path] = stored[path]               # unchanged since the last commit: keep its date
        else:
            dates[path] = from_history(path) or today
    if mode == 'write':
        with open(STORE, 'w', encoding='utf-8') as f:
            json.dump(dict(sorted(dates.items())), f, indent=0)
            f.write('\n')
    print(json.dumps(dates))

if __name__ == '__main__':
    main()
