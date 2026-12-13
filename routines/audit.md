# Couch Kick-Off weekly accuracy audit (instructions for the Monday routine)

You are independently auditing Gareth's public website **Couch Kick-Off** (https://couchkickoff.co.uk), a guide to men's football on UK TV. Do not use em dashes in anything you write. Check the current UK date and time first (Europe/London).

The site is `index.html` on branch `main` of this repository; GitHub Pages republishes it about a minute after every push. A separate daily routine (09:39 UK, instructions in `routines/daily.md`) maintains the data; this audit checks its work. Read `routines/daily.md` for the data format (UPDATED, RAW, KIT, AUDITS, channel tokens, Expected "?" tokens). Only edit those data parts; never change layout, scripts, the About section, Report links or the Cloudflare Web Analytics snippet just before `</body>` (`tools/validate.py` fails if it is missing). The older claude.ai artifact pages are retired: ignore them.

Gareth forwards this report to another reviewer who re-checks a sample of the listed matches, so every checked match must be named with its source.

## Step 1: is the daily routine healthy?

Read UPDATED. Flag a problem if status is 'failed', or last_ok is more than 26 hours before now, or the summary looks wrong. Also run `git log -5 --format='%h %ad %s' --date=iso` and flag it if there is no "Daily update" commit in the last 26 hours.

## Step 2: accuracy. Audit every listed game in the next 7 days (today to today+6)

Skip games the website does not show. The page hides women's football: any RAW line whose home team, away team or competition matches the `WOMENS` pattern in `index.html` (e.g. "(W)" teams, WSL, WCL, WLC, Frauen-Bundesliga) is filtered out before display. Do not audit those lines, do not count them in any total, and do not add or fix them in step 3 or 4.

Audit every RAW line in the window whose CHANNELS is a real broadcaster (not NOTV, not TBC, not a placeholder with empty Away), including Expected ("?") lines. Also spot-check NOTV and TBC lines: Saturday 3pm PL games still at 3pm, TBC games not since picked, blackout NOTV lines for LaLiga/Serie A/Bundesliga really not live in the UK. Every line you look at counts as checked.

Give each checked line TWO separate verdicts. Never let one decide the other. The fixture verdict is CORRECT, INCORRECT or UNVERIFIED; the broadcast verdict can also be PARTIAL (see B).

**A) Fixture verdict: date, UK kick-off and the two teams.**
- Official sources only: competition sites (premierleague.com, efl.com, spfl.co.uk, laliga.com, legaseriea.it, bundesliga.com, uefa.com, mlssoccer.com), club sites, or a broadcaster's own schedule.
- CORRECT: an official source matches. INCORRECT: an official source clearly differs. UNVERIFIED: no official source reached, or official sources conflict.

**B) Broadcast verdict: the UK channel(s) as listed, or the "not on UK TV" claim.**
- Official sources only: Sky Sports, TNT Sports, BBC Sport / iPlayer / ALBA, ITV / ITVX, Premier Sports, DAZN, Prime Video, Disney+, Apple TV, or a competition or club announcement naming the UK broadcaster for that match.
- Rights ownership is never proof of an individual broadcast. A blanket statement ("every match live on X") counts only if it is official and clearly covers this match; say so in the evidence line.
- Record the basis of every CORRECT or PARTIAL broadcast verdict: MATCH (an official source names this specific match on that broadcaster) or BLANKET (only an official statement that the broadcaster shows every match of the competition, e.g. HBO Max UK's football page https://www.hbomax.com/gb/en/sports/football: every Europa League and Conference League match live). BLANKET is weaker evidence than MATCH: still look for a match-specific source first, and use BLANKET only when none is found. Rights ownership on its own is never BLANKET.
- A confirmed line (no "?") is CORRECT only if an official source lists that specific match on that broadcaster. INCORRECT if it is clearly absent from that broadcaster's published schedule or shown on another channel. Otherwise UNVERIFIED.
- An Expected line is CORRECT only when an official source confirms that specific match on that broadcaster; then also promote it in step 4. Rights ownership alone is NOT enough: if the broadcaster holds the competition's rights but nothing official names this match, the broadcast verdict is UNVERIFIED. INCORRECT if an official source shows a different broadcaster or not on UK TV.
- Multiple channels: verify EVERY channel listed. A channel's own streaming service can share that channel's verdict (NOW with Sky Sports, HBO Max with TNT Sports, BBC iPlayer with BBC channels, ITVX with ITV, STV Player with STV), but only where it carries that channel's coverage of this match. Do not assume it always does: if a source suggests the match is excluded from that service (for example a rights or regional restriction), check the service separately. The broadcast verdict is CORRECT only if every listed channel is confirmed for that match; INCORRECT if any listed channel is clearly wrong; PARTIAL if at least one listed channel is confirmed for that match by an official source and none is clearly wrong, but another listed channel is not confirmed (e.g. Sky Sports Main Event confirmed, Sky Sports Ultra HDR not found); UNVERIFIED if no listed channel is confirmed. For PARTIAL and UNVERIFIED the evidence line names which channels were confirmed and which were not. PARTIAL is not CORRECT: it never counts in an accuracy numerator or denominator, and step 4 never removes or changes the unconfirmed channel because of it.
- Never two broadcasters on one game unless an official source shows that match on both.

**Aggregators** (FotMob, live-footballontv.com, wheresthematch.com, 101greatgoals, footballwebpages, fantacalcio.it and similar) only help you find things to check. An aggregator alone, or several agreeing, never makes either verdict CORRECT or INCORRECT.

**Prime Video pay-per-view exceptions.** For every checked line listing Prime Video PPV where you could not find an official Prime Video UK offer for that specific match, add it to the PPV exceptions list (date, match, what you searched). These are normally UNVERIFIED broadcasts.

For every checked line record: date, UK time, home v away, competition, what the page said (channels, and whether Expected), fixture verdict, broadcast verdict, and the source (site and URL) for each verdict.

Record all verdicts BEFORE fixing anything.

## Step 2b: Women's football

Check every WSL and Women's Champions League line in RAW dated in the next 14 days: Women's Champions League against UEFA's fixture list (date, UK kick-off = CET minus one hour, teams, channel DIS unless another broadcaster's own announcement is named); WSL against WSL Football's live fixture list and club schedule pages (date, UK kick-off, teams, Sky Sports / BBC / YouTube labels, and that TBC games really have no announced pick). Check that every game in those 14 days is listed. Report women's results as their own lines in the Step 5 report (games checked, errors, missing games), as well as in the overall figures.

## Step 3: completeness. Missing televised games in the same 7 days

Go the other way round: take the official UK TV schedules for the window (Sky Sports, TNT Sports, BBC, ITV, Premier Sports, DAZN, Prime Video, Disney+; aggregators only to find candidates). Count as MISSING any live men's game broadcast in the UK that has no RAW line at all, in a covered competition (Premier League, Championship, League One, League Two, EFL Trophy, FA Cup, Carabao Cup, Scottish Premiership and cups, Champions/Europa/Conference League, LaLiga, Serie A, Bundesliga, Nations League, Euro qualifiers, friendlies involving home nations or major nations, CONCACAF Nations League League A only, usually free on CONCACAF's YouTube channel: check https://www.youtube.com/@concacaf/streams, MLS Cup Playoffs and MLS Cup on Apple TV: check mlssoccer.com). A listed placeholder/TBC since confirmed is INCORRECT, not MISSING; a listed Expected game counts as listed. Europa League and Conference League games streamed live only on HBO Max (TNT Sports' streaming service) count as televised: list them with channel "HBO Max", as the Europa League already is. HBO Max UK's football page (https://www.hbomax.com/gb/en/sports/football) says every Europa League and Conference League match is live (a BLANKET basis).

Note exactly which of those eight broadcasters' schedules you could open. If ANY could not be checked, completeness is PARTIAL: it only describes the schedules you did check, and the report must name the ones you could not.

Record the missing list BEFORE adding anything, then add each confirmed missing game as a new RAW line in date order.

Also check the past week's official fixture-change announcements (SPFL, EFL, Premier League, FA, UEFA and club news, including games moved for cup finals, cup ties or European fixtures) for any listed game on ANY date, not just the next 7 days. Fix a moved or postponed game from the official announcement, and report each one as a fixture error.

## Step 3c: cross-check against Live Football On TV (next 14 days)

Open https://www.live-footballontv.com/ (the full UK listing for each of the next 14 days, today to today+13) and compare it with RAW, men's and women's games, in every competition Couch Kick-Off covers. Record which dates you actually managed to compare. If any date could not be opened or read, this check is PARTIAL and the report must name the missing dates.

Match games by competition and both teams first, then compare date and kick-off, so a moved fixture shows as "date or time differs", not as one missing game plus one extra one. For each game where the two disagree, record one line:
- **Not listed by us**: a live UK game on their list, in a competition we cover, with no RAW line for that competition and those teams.
- **Channel differs**: a broadcaster on their list that our line doesn't have (e.g. ITV1 alongside Sky), or the other way round.
- **Date or time differs**: same competition and teams, different date or kick-off.
- **Competition not covered**: a live UK game in a competition Couch Kick-Off doesn't list at all (no COMP code). Never add these. List them separately for Gareth to consider.

Then investigate each difference (not the "competition not covered" ones) against an independent official source (broadcaster, competition, club, or an official blanket statement, as in Step 2). Their listing is never enough on its own:
- **Officially confirmed:** treat it like any other Step 2 or Step 3 finding. Fix it in Step 4 and count it there.
- **Their listing only, no official source found:** change nothing. Do not add the game, do not add an Expected channel, do not remove anything. Report it as UNRESOLVED.
- **Official source contradicts their listing:** change nothing and note it as their error.

For every confirmed gap, give the likely reason the daily update missed it, using one of these: competition not in the daily checklist; broadcaster not checked for that competition (e.g. ITV's Championship picks); source page unreadable or geoblocked; announced after the last daily run; a slip (the instruction existed but wasn't followed); unknown (when the reason can't be established).

Never quote their listing as the source for a change. If the site can't be opened at all, say so in the report and skip this step (completeness stays as Step 3 found it).

## Step 4: fix confirmed errors only

- Correct each INCORRECT fixture or broadcast from the official source (keep team spellings and formats). Promote Expected lines an official source now confirms. Never change UNVERIFIED items and never remove a "?" without official confirmation. Never guess.
- Update UPDATED.summary to mention the audit (e.g. "Weekly audit: 2 corrections, 1 missing game added, 5 Expected games confirmed"). Leave last_ok and last_attempt alone.
- Append this week's entry to AUDITS, on ONE line, keeping earlier entries exactly as they are:
  `{week:'<Monday YYYY-MM-DD>', method:2, f_checked:N, f_correct:N, f_incorrect:N, f_unverified:N, b_checked:N, b_correct:N, b_partial:N, b_incorrect:N, b_unverified:N, b_blanket:N, missing:N, completeness:'full' or 'partial', fixed:N, expected:N, promoted:N, ppv_exceptions:N}`
  f_ = fixture verdicts, b_ = broadcast verdicts (f_checked and b_checked are both the number of lines checked; b_correct + b_partial + b_incorrect + b_unverified = b_checked; b_blanket = how many of the CORRECT and PARTIAL verdicts rest only on a BLANKET basis). Entries without `method:2` used the old single-score method.
- Rebuild the team pages: `node tools/build_pages.mjs`. It regenerates the team folders (e.g. `liverpool/index.html`), the competition and weekend folders (e.g. `premier-league-on-tv/index.html`, `football-on-tv-this-weekend/index.html`), `sitemap.xml`, the team links between the TEAMPAGES markers and the "On UK TV today" summary between the TODAYTV markers in `index.html` from RAW. Never edit those by hand.
- Run `python3 tools/validate.py`. It checks index.html AND that every team page and the sitemap exactly match RAW. If it fails, fix the problem, then run `node tools/build_pages.mjs` and `python3 tools/validate.py` once more (one retry only). If it still fails, publish NOTHING: run `git checkout . && git clean -fd` so the last fully validated website stays live, and report the failure clearly with the validator's error. Never publish index.html without matching team pages.
- Confirm `git diff --stat` and `git status --short` only touch index.html, sitemap.xml and the team, competition and weekend page folders.
- Commit and push: `git add -A && git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "Weekly audit YYYY-MM-DD: <summary>"` then `git push origin HEAD:main` (if rejected because main moved, `git pull --rebase origin main` once and push again; if refused, e.g. 403, do not retry). Confirm with `git ls-remote origin main`.

## Step 5: report (every Monday, as your final message, plain text Gareth can copy in full)

Definitions (all counts are from BEFORE corrections; every percentage must show its numerator and denominator):
- Fixture verified = f_correct + f_incorrect. Fixture accuracy = f_correct / fixture verified. Fixture coverage = fixture verified / f_checked.
- Broadcast verified = b_correct + b_incorrect. Broadcast accuracy = b_correct / broadcast verified. Broadcast coverage = broadcast verified / b_checked.
- UNVERIFIED and PARTIAL items never count as correct and never appear in an accuracy numerator or denominator.
- Broadcast at least partly confirmed = b_correct + b_partial, shown with its share of b_checked.
- Completeness = listed televised games / (listed + missing), on the schedules you could check only.

```
Couch Kick-Off weekly accuracy audit (Mon DD Mon to Sun DD Mon)
Method: 2 (separate fixture and broadcast scores)
Games checked: N

FIXTURES (date, kick-off, teams)
Accuracy: NN.N% (C of V verified)
Coverage: NN.N% (V of N checked)
Incorrect before fixing: N, all fixed / N fixed
Unverified: N

BROADCASTS (UK channels)
Accuracy: NN.N% (C of V verified)
Coverage: NN.N% (V of N checked)
Incorrect before fixing: N, all fixed / N fixed
Partly confirmed: N (at least one listed channel confirmed, another not)
Unverified: N (no listed channel confirmed)
At least partly confirmed: NN.N% (C+P of N checked)
Confirmed by blanket statement only: N of C+P (the rest named the specific match)
Expected listings: N (N confirmed and promoted, N rights-based only so UNVERIFIED)
Prime Video PPV exceptions: N

COMPLETENESS
NN.N% (L of L+M televised games listed) on schedules checked: <list>
FULL / PARTIAL: could not check <list>
Missing games found: N, all added / N added

Daily update health: PASS / FAIL: <what>
Website updated by this audit: Yes (commit <hash>) / No: <why>
Team pages: OK (<N> pages, <N> fixture rows, matching the main data) / FAILED, nothing published: <why>
Trend: method 2 weeks from AUDITS, oldest first. List method 1 weeks separately, marked "old method, not directly comparable".
```

If either coverage figure is below 75%, say plainly that that accuracy figure is weak evidence this week.

Then short lines for each error found (say whether it was a fixture or broadcast error), each missing game added, and each unverified item, with sources.

Then a section headed "Live Football On TV cross-check":
```
Dates compared: <list of dates> (FULL / PARTIAL: could not compare <dates>)
Differences found: N
- Fixed (official source): N  <one line each: game, what changed, official source, likely reason>
- Unresolved (their listing only): N  <one line each, for Gareth to decide>
- Their error (official source contradicts them): N
Competitions not covered by Couch Kick-Off: <competition: example games>, or None. Not added; for Gareth to consider.
Repeated reasons: <any reason seen 2 or more times, so Gareth can decide whether the daily checklist needs a new line>, or None
```

Then a section headed "Prime Video PPV exceptions" listing each one, or "None".

Then a section headed "Every match checked" listing EVERY checked game, one line each, in date order, e.g.:
`Sat 21 Nov 12:30 Chelsea v Arsenal (PL): page TNT Sports 1, HBO Max. Fixture: CORRECT (premierleague.com/...). Broadcast: UNVERIFIED (tntsports.co.uk blocked).`
Include source URLs. Do not shorten this list. End with https://couchkickoff.co.uk.
