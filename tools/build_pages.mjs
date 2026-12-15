// Builds static team pages (e.g. /liverpool/) from the fixture data in index.html.
// Run: node tools/build_pages.mjs           (from the repo root) to write the pages
//      node tools/build_pages.mjs --check   to verify the files on disk match what would be built (used by validate.py)
// The pages are plain HTML so search engines can read them. Never edit them by hand.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Team pages are made for every club in these leagues (taken from the fixture data, so promotions are automatic)
const LEAGUES = ['Premier League', 'Championship', 'League One', 'League Two', 'Scottish Premiership', 'Scottish Championship', 'Scottish League One', 'Scottish League Two', "Women's Super League"];
// Scottish clubs are listed by hand because most lower-league games are never televised, so many clubs never appear in the data.
// Update these lists each summer after promotions and relegations (2026/27 season). English clubs come from the data automatically.
const SCOTTISH = {
  'Scottish Premiership': ['Aberdeen', 'Celtic', 'Dundee', 'Dundee United', 'Falkirk', 'Hearts', 'Hibernian', 'Kilmarnock', 'Motherwell', 'Rangers', 'St Johnstone', 'St Mirren'],
  'Scottish Championship': ['Arbroath', 'Ayr United', 'Dunfermline Athletic', 'Greenock Morton', 'Inverness CT', 'Livingston', 'Partick Thistle', "Queen's Park", 'Raith Rovers', 'Stenhousemuir'],
  'Scottish League One': ['Airdrieonians', 'Alloa Athletic', 'Cove Rangers', 'East Fife', 'East Kilbride', 'Hamilton Academical', 'Montrose', 'Peterhead', 'Queen of the South', 'Ross County'],
  'Scottish League Two': ['Annan Athletic', 'Clyde', 'Dumbarton', 'Edinburgh City', 'Elgin City', 'Forfar Athletic', 'Kelty Hearts', 'Stirling Albion', 'Stranraer', 'The Spartans'],
};

const SITE = 'https://couchkickoff.co.uk';
const CHECK = process.argv.includes('--check');
const problems = [];
// Every output goes through out(): written normally, or compared with the file on disk in --check mode
const ROUND_RX = /^(First|Second|Third|Fourth|Fifth|Sixth) round( replays?)?$|^(Quarter|Semi)-finals?( (first|second) legs?)?$|^Final$|^Play-off (semi-)?finals?$|^Round of (16|32)$|^Group stage$|^League phase$/i;
const isRound = n => !!n && ROUND_RX.test(n.trim());
function out(path, content) {
  if (!CHECK) { fs.writeFileSync(path, content); return; }
  let disk = null; try { disk = fs.readFileSync(path); } catch { }
  if (disk === null) problems.push(`${path} is missing`);
  else if (!disk.equals(Buffer.from(content))) problems.push(`${path} is out of date`);
}
let src = fs.readFileSync('index.html', 'utf8');

// ---- Reuse the site's own data, parsing and badge colours ----
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); if (i < 0 || j < 0) throw new Error('Marker not found: ' + from); return src.slice(i, j); };
const code = cut('const CH = {', 'const ALLTEAMS') + cut('const BRAND=[', 'function cls(') + cut('const CH_URL=', '// Match venues');
const { data, UPDATED, expStyle, brandStyle, chURL } = new Function(code + '; return {data, UPDATED, expStyle, brandStyle, chURL};')();
// ---- "What changed in this morning's update" (opened by tapping the time next to "TV picks updated") ----
// Worked out from the data, not written by hand: when the daily update sets a new UPDATED.last_ok, compare its
// fixture list with the last committed one (HEAD). Otherwise keep the summary already committed, so ordinary
// design publishes never change it.
function dataFrom(html) {
  const c = (from, to) => { const i = html.indexOf(from), j = html.indexOf(to, i); if (i < 0 || j < 0) return null; return html.slice(i, j); };
  const a = c('const CH = {', 'const ALLTEAMS'); if (!a) return null;
  try { return new Function(a + '; return {data, UPDATED};')(); } catch { return null; }
}
function diffData(oldD, newD, today) {
  const NOTTV = new Set(['TV pick TBC', 'Not on UK TV']);
  const tv = m => m.ch.filter(c => !NOTTV.has(c));
  const live = m => m.d !== 'TBC' && m.d >= today;
  const pool = new Map(); for (const m of oldD) { const k = m.h + '|' + m.a + '|' + m.c; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(m); }
  const take = m => { const l = pool.get(m.h + '|' + m.a + '|' + m.c); if (!l || !l.length) return null; let i = l.findIndex(o => o.d === m.d); if (i < 0) i = 0; return l.splice(i, 1)[0]; };
  const cnt = { added: 0, confirmed: 0, exact: 0, channels: 0, times: 0, moved: 0, notv: 0 }, items = [];
  const nice = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0];
  for (const m of newD) {
    if (!m.a || m.w) continue; // the public update panel stays men's-only, like the home page default
    const o = take(m); if (!live(m)) continue;
    const nt = tv(m), game = `${m.h} v ${m.a}`;
    if (!o) { if (nt.length) { cnt.added++; items.push([1, m, game, `added, on ${nice(nt)}`]); } continue; }
    const ot = tv(o);
    if (!ot.length && nt.length) { cnt.added++; items.push([1, m, game, `picked for TV, on ${nice(nt)}`]); }
    else if (ot.length && !nt.length && m.ch.includes('Not on UK TV')) { cnt.notv++; items.push([2, m, game, 'now not on UK TV']); }
    else if (nt.length) {
      const conf = nt.filter(c => o.exp.includes(c) && !m.exp.includes(c) && ot.includes(c));
      const add = nt.filter(c => !ot.includes(c)), gone = ot.filter(c => !nt.includes(c));
      if (conf.length) { cnt.confirmed++; items.push([3, m, game, `confirmed on ${nice(conf)}`]); }
      // A general label (e.g. "TNT Sports") swapped for the actual channel is "exact channel", not an extra broadcaster
      if (add.length && gone.length) { cnt.exact++; items.push([4, m, game, `exact channel: ${nice(add)}`]); }
      else if (add.length) { cnt.channels++; items.push([4, m, game, `now also on ${nice(add)}`]); }
    }
    if (o.t === 'TBC' && m.t !== 'TBC') { cnt.times++; items.push([6, m, game, `kick-off set for ${m.t}`]); }
    else if (o.d !== m.d || o.t !== m.t) { cnt.moved++; items.push([5, m, game, `moved to ${new Date(m.d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${m.t !== 'TBC' ? ' ' + m.t : ''}`]); }
  }
  items.sort((x, y) => x[0] - y[0] || (x[1].d + x[1].t).localeCompare(y[1].d + y[1].t));
  // First 6: a mix (up to 2 of each kind, most important first). Then the rest, so "+ N more" can show them all (80 at most)
  const first = []; for (const k of [1, 2, 3, 4, 5, 6]) first.push(...items.filter(x => x[0] === k).slice(0, 2));
  const head6 = first.slice(0, 6), rest = items.filter(x => !head6.includes(x));
  const all = [...head6, ...rest], kept = all.slice(0, 80);
  return { n: cnt, l: kept.map(x => [x[2], x[3], x[1].d, x[1].t]), more: all.length - kept.length };
}
{
  let head = null; try { head = (await import('node:child_process')).execSync('git show HEAD:index.html', { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { }
  const old = head && dataFrom(head);
  // Keep the summary already in the page (or, if it's been dropped, the committed one)
  let changes = UPDATED.changes || (old && old.UPDATED && old.UPDATED.last_ok === UPDATED.last_ok && old.UPDATED.changes) || null;
  if (old && UPDATED.status === 'ok' && UPDATED.last_ok && UPDATED.last_ok !== old.UPDATED.last_ok) {
    const today = UPDATED.last_ok.slice(0, 10);
    changes = { d: today, ...diffData(old.data, data, today) };
  }
  const line = src.match(/const UPDATED = (\{.*?\});\n/s);
  if (line && changes) {
    const u = new Function('return ' + line[1])(); u.changes = changes;
    const ser = '{' + Object.entries(u).map(([k, v]) => k + ':' + (typeof v === 'string' ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : JSON.stringify(v))).join(', ') + '}';
    src = src.replace(line[0], `const UPDATED = ${ser};\n`);
    UPDATED.changes = changes;
  }
}
// Neutral or moved venues (e.g. a cup final at Hampden): show the venue instead of Home/Away on team pages
const VENUES = (() => { const m = src.match(/const VENUES = (\{[\s\S]*?\n\});/); return m ? new Function('return ' + m[1])() : {}; })();
const ext = c => chURL(c) ? '<span class="ext" aria-hidden="true">↗</span>' : '';
const bWrap = (c, inner) => { const u = chURL(c); return u ? `<a class="bl" href="${u}" target="_blank" rel="noopener" title="Open ${esc(c)} in a new tab">${inner}</a>` : inner; };
const slugify = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const LEAGUE_OF = {};
for (const lg of LEAGUES) for (const m of data) if (m.c === lg && m.a) for (const t of [m.h, m.a]) LEAGUE_OF[t] ??= lg;
for (const [lg, clubs] of Object.entries(SCOTTISH)) for (const t of clubs) LEAGUE_OF[t] = lg;
const TEAMS = Object.keys(LEAGUE_OF).sort((a, b) => a.localeCompare(b)).map(t => [t, slugify(t)]);
const SLUG_OF = Object.fromEntries(TEAMS);
const style = cut('<style>', '</style>') + '</style>';
// When a game counts as finished lives only in index.html (endAt: 2h15 after kick-off, 3h for knockout ties, 3am the next day
// when the kick-off time is TBC, using UK clock rules). Read it from there; validate.py fails if a separate timing appears here.
const { endAt, ukToUtc } = new Function(cut('function lastSunUTC', 'const isPast=') + '\n; return { endAt, ukToUtc };')();
// The free rule lives only in index.html (FREE, ROUTE_DEP and freeConf): read it from there, never copy it here.
// validate.py fails if a copy appears in this file.
const { FREE, ROUTE_DEP, freeConf: freeConfShared } = new Function(cut('const FREE = ', '\nconst BRAND=[') + '\n; return { FREE, ROUTE_DEP, freeConf };')();
const COMPS = ['Premier League', 'Champions League', 'Europa League', 'Conference League', 'Championship', 'League One', 'League Two',
  'Scottish Premiership', 'FA Cup', 'Carabao Cup', 'LaLiga', 'Serie A', 'Bundesliga'];
// Permanent competition descriptions (no fixture dates, so Google's saved snippet never goes stale).
// Broadcasters named only where they hold established UK rights this season.
const CDESC = {
  'Premier League': 'live on Sky Sports and TNT Sports', 'Champions League': 'live on TNT Sports and Prime Video',
  'Europa League': 'live on TNT Sports and HBO Max', 'Conference League': 'live on HBO Max and TNT Sports',
  'Championship': 'live on Sky Sports, with selected games on ITV', 'League One': 'live on Sky Sports', 'League Two': 'live on Sky Sports',
  'Scottish Premiership': 'live on Sky Sports', 'FA Cup': 'live on TNT Sports and the BBC', 'Carabao Cup': 'live on Sky Sports, with selected games on ITV',
  'LaLiga': 'live on Premier Sports and Disney+', 'Serie A': 'live on DAZN, with selected games on TNT Sports and BBC ALBA',
  'Bundesliga': 'live on Sky Sports, Prime Video and BBC iPlayer',
  "Women's Super League": 'on Sky Sports, the BBC and the WSL YouTube channel', "Women's Champions League": 'live on Disney+' };
// Whole descriptions where the standard pattern doesn't fit (approved wording, 13 Dec 2026)
const CFULL = {
  'Scottish Premiership': 'Which Scottish Premiership games are on UK TV? Upcoming games live on Sky Sports and Premier Sports. Channels and kick-off times, updated daily.',
  'Bundesliga': 'Bundesliga on UK TV, with live games on Sky Sports, BBC iPlayer and Prime Video (pay-per-view). Channels and kick-off times, updated daily.',
  "Women's Champions League": "Which Women's Champions League games are on UK TV? Watch live on Disney+, with selected matches free on the BBC. Kick-off times, updated daily." };
// Women's competitions: their own pages, reached from one quiet "Women's football on TV" link (not the men's lists)
const WCOMPS = ["Women's Super League", "Women's Champions League"];
const WCOMP_SLUG = { "Women's Super League": 'wsl-on-tv', "Women's Champions League": 'womens-champions-league-on-tv' };
const WOMENPG = 'womens-football-on-tv';
const compSlug = c => WCOMP_SLUG[c] || slugify(c) + '-on-tv';
const hasCompPage = c => COMPS.includes(c) || !!WCOMP_SLUG[c];
// Internal links: a team name links to its team page, a competition name to its competition page (when one exists)
// Team colours, the same as the home page (KIT, kit, lum and teamColour taken from index.html)
const { teamColour: tColour, lum: tLum } = new Function(cut('const KIT=', 'const SHORTN') + '; return {teamColour, lum};')();
const tStyle = t => { const c = tColour(t); return c && tLum(c) < .9 ? ` style="color:${c}"` : ''; };
const { kit: tKit } = new Function(cut('const KIT=', 'const SHORTN') + '; return {kit};')();
// Club rankings on the free page: one function (tools/ffrank.js) used here for the static HTML and in the browser.
const FFRANK_SRC = fs.readFileSync('tools/ffrank.js', 'utf8');
const ffRank = new Function(FFRANK_SRC + '; return ffRank;')();
// Short names on cards (Tottenham, West Ham, Man Utd), as on the home page, so fixtures stay on one line; full name kept as a hover title
const TSHORT = new Function(src.slice(src.indexOf('const SHORTN='), src.indexOf('const teamHTML=')) + ' return short;')();
const tName = t => TSHORT(t) === t ? esc(t) : `<span title="${esc(t)}">${esc(TSHORT(t))}</span>`;
const teamLink = t => SLUG_OF[t] ? `<a class="tl" href="/${SLUG_OF[t]}/"${tStyle(t)}>${tName(t)}</a>` : `<span${tStyle(t)}>${tName(t)}</span>`;
const teamPlain = t => `<span${tStyle(t)}>${tName(t)}</span>`;
// Competition colours, the same as the home page (COMPCOL in index.html), original colours like the team names
const COMPCOL = new Function(cut('const COMPCOL=', '\n') + '; return COMPCOL;')();
const cStyle = c => COMPCOL[c] ? ` style="color:${COMPCOL[c]}"` : '';
const cBold = c => COMPCOL[c] ? ` style="color:${COMPCOL[c]};font-weight:700"` : '';
const compLink = c => hasCompPage(c) ? `<a class="tl" href="/${compSlug(c)}/">${esc(c)}</a>` : esc(c);
// Fuller names on fixture cards only (same list as CARD_COMP in index.html)
const CARD_COMP = {'Champions League':'UEFA Champions League','Europa League':'UEFA Europa League','Conference League':'UEFA Conference League','Championship':'EFL Championship','League One':'EFL League One','League Two':'EFL League Two'};
const cardCompLink = c => hasCompPage(c) ? `<a class="tl" href="/${compSlug(c)}/"${cBold(c)}>${esc(CARD_COMP[c] || c)}</a>` : `<span${cBold(c)}>${esc(CARD_COMP[c] || c)}</span>`;
const WEEKEND = 'football-on-tv-this-weekend';
const FREEPG = 'free-football-on-tv';
const navLinks = () => `<p class="tfoot"><b>More:</b> <a href="/${WEEKEND}/">This weekend</a> · <a href="/${FREEPG}/">Free football</a> · <a href="/${WOMENPG}/">Women's football</a> · ` + COMPS.map(c => `<a href="/${compSlug(c)}/">${esc(c)}</a>`).join(' · ') + ' · <a href="/premier-league-tv-table/">Premier League TV table</a> · <a href="/premier-league-tv-picks/">Latest Premier League TV picks</a></p>';

// Logo as a shared file rather than base64 in every page
const logoB64 = /<img class="logo" src="data:image\/webp;base64,([^"]+)"/.exec(src)[1];
out('logo.webp', Buffer.from(logoB64, 'base64'));

// ---- Helpers ----
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ukToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const longDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function ukOffset(d, t) { // "+00:00" or "+01:00" for a UK local date/time
  const guess = new Date(`${d}T${t}:00Z`);
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false }).format(guess);
  return ((+h - guess.getUTCHours() + 24) % 24) === 1 ? '+01:00' : '+00:00';
}
const swrap = t => esc(t).replace(/^(Sky )?Sports (?=\S)/, '$1<span class="sw">Sports </span>');
const badges = m => m.ch.map(c => (c === 'Not on UK TV' || c === 'TV pick TBC') ? `<span class="b ${c === 'Not on UK TV' ? 'notv' : 'tbc'}">${esc(c)}</span>` :
  (/^Sky (Sports|Mix)/.test(c) ? bWrap(c, `<span class="b skyb"><span class="s1">${esc(c.split(' ')[0])}</span><span class="s2">${swrap(c.split(' ').slice(1).join(' '))}${ext(c)}</span></span>`) :
  (m.exp.includes(c) ? bWrap(c, `<span class="b exp" style="${expStyle(c)}" title="${esc(c)} holds the rights but hasn't confirmed this match yet">${swrap(c)}${ext(c)}</span>`) + '<button type="button" class="exptag" aria-expanded="false" title="What does Expected mean?">Expected</button>' :
  bWrap(c, `<span class="b" style="${brandStyle(c)}">${swrap(c)}${ext(c)}</span>`)))).join('') + (freeConfShared(m).length ? '<span class="freetag">FREE</span>' : '');
const isTV = m => !m.ch.includes('Not on UK TV') && !m.ch.includes('TV pick TBC');
const chanText = (m, all) => { const c = m.ch.filter(x => x !== 'NOW' && x !== 'HBO Max'); const l = c.length ? c : m.ch; return all ? l.join(', ') : l[0]; };

// Ground for a fixture, same rule as the home page (venueOf in index.html): special venue if listed, else the home club's ground.
const GROUNDS_ = (() => { const m = src.match(/const GROUNDS=(\{.*?\});/); return m ? JSON.parse(m[1]) : {}; })();
const INTL_ = (() => { const m = src.match(/const INTL=(\[.*?\]);/); return m ? JSON.parse(m[1].replace(/'/g, '"')) : []; })();
const venueOf = m => VENUES[`${m.d}|${m.h}|${m.a}`] || (m.a && !INTL_.includes(m.c) && !/Friendly|U21|Women|WSL|\(W\)/.test(m.c) && GROUNDS_[m.h]) || '';

const PIN = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
const venueLine = m => venueOf(m) ? `<div class="venue">${PIN}${esc(venueOf(m))}</div>` : '';

function card(m, team) {
  const notv = m.ch.includes('Not on UK TV'), pending = m.ch.includes('TV pick TBC');
  const opp = m.h === team ? m.a : m.h, ha = m.h === team ? 'H' : 'A';
  const e = endAt(m), ko = (m.t === 'TBC' ? '' : ` data-ko="${m.d}T${m.t}:00${ukOffset(m.d, m.t)}"`) + (e ? ` data-end="${e}"` : '');
  return `<div class="m${pending ? ' tbcm' : ''}${notv ? ' notvm' : ''}"${ko}><div class="ko"><span class="dt">${m.d === 'TBC' ? 'TBC' : longDate(m.d).replace(/^(\S+) /, '<span>$1</span> ')}</span>${m.t}${m.t === 'TBC' ? '' : '<small>UK</small>'}</div><div>
    <div class="teams">${m.h === team ? teamPlain(m.h) : teamLink(m.h)} <span class="vaw"><span class="v">v</span>${m.a === team ? teamPlain(m.a) : teamLink(m.a)}</span></div>${venueLine(m)}
    <div class="comp">${cardCompLink(m.c)}${isRound(m.n) ? ` · ${esc(m.n)}` : ''}${notv ? `<span class="notvtag"> · ${m.c === 'Premier League' ? '3pm, not on UK TV' : 'Not on UK TV'}</span>` : ''}</div>${notv ? '' : `<div class="ch">${badges(m)}</div>`}
    ${m.n && !notv && !isRound(m.n) ? `<div class="note">${esc(m.n)}</div>` : ''}</div></div>`;
}

// Breadcrumb markup only. Match-level Event markup was removed because Google requires a venue for every event,
// which this data doesn't hold, so it flagged every match as invalid.
function jsonLd(team, slug) {
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Couch Kick-Off', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: `${team} on TV`, item: `${SITE}/${slug}/` } ] }).replace(/</g, '\\u003c');
}

// Where-to-watch notes for clubs with no televised games listed (Scottish leagues only for now).
// Checked 22 Nov 2026 (SPFL 2026/27 fixtures Q&A: BBC Scotland Championship on Fridays, BBC ALBA up to 12 League 1 games; SPFL Player UK and Ireland). Re-check each summer with the SCOTTISH lists.
const SPFLP = 'Selected matches may also be available on SPFL Player on eligible dates (pay-per-view, UK and Ireland only).';
const CUP = 'Selected Scottish Cup ties are on Premier Sports or BBC Scotland.';
const WHERE = {
  'Scottish Premiership': `Sky Sports and Premier Sports show selected Scottish Premiership games live. ${CUP}`,
  'Scottish Championship': `BBC Scotland shows selected Scottish Championship games live, mostly on Friday nights. ${SPFLP} ${CUP}`,
  'Scottish League One': `BBC ALBA shows up to 12 Scottish League One games live a season. ${SPFLP} ${CUP}`,
  'Scottish League Two': `Scottish League Two games are rarely on TV. ${SPFLP} ${CUP}`,
};
function whereBox(team) {
  const lg = LEAGUE_OF[team], w = WHERE[lg];
  if (!w) return '';
  const others = (SCOTTISH[lg] || []).filter(t => t !== team && SLUG_OF[t]).map(t => `<a href="/${SLUG_OF[t]}/">${esc(t)}</a>`).join(' · ');
  return `<div class="nextbox wherebox"><b>Where to watch</b>${esc(w)}</div>` +
    (others ? `<p class="tfoot otherclubs"><b>Other ${esc(lg)} clubs:</b> ${others}</p>` : '');
}

// Team page <title>: the next televised game, so the answer shows straight in Google.
// "West Ham United on TV: Sheff Utd (A), Fri 4 Dec 20:00, Sky Sports"
const chFamily = c => /^Sky Sports\+/.test(c) ? 'Sky Sports+' : /^Sky Sports/.test(c) ? 'Sky Sports' : /^TNT Sports/.test(c) ? 'TNT Sports'
  : /Prime Video/.test(c) ? 'Prime Video' : /^BBC/.test(c) ? 'BBC' : /^ITV/.test(c) ? 'ITV' : /^STV/.test(c) ? 'STV'
  : /^Premier Sports/.test(c) ? 'Premier Sports' : /^DAZN/.test(c) ? 'DAZN' : /^YouTube/.test(c) ? 'YouTube' : c;
// Team page <title> and description: permanent wording, so the snippet Google keeps between crawls (often 2 to 4 weeks)
// never shows a game that has already been played. The next game stays in the intro sentence on the page.
// Lead with the short name people search for (West Ham, Man Utd), but the full name where the short one is an abbreviation
// (Nott'm Forest, Sheff Wed, Oxford Utd). Women's clubs keep "Women"; a women-only club (London City Lionesses) keeps its full name.
function teamWho(team) {
  const sn = LEAGUE_OF[team] === "Women's Super League" && !/ Women$/.test(team) ? team : TSHORT(team) + (/ Women$/.test(team) ? ' Women' : '');
  return /'|^Sheff |(?<!^Man) Utd$/.test(sn) ? team : sn;
}
function teamTitle(team) { return `${teamWho(team)} on TV: next match, channel and kick-off time`; }
function teamDesc(team, list) {
  const who = teamWho(team);
  return list.some(m => confChans(m).length)
    ? `Find out when ${who} are next on TV in the UK, with upcoming fixtures, live TV channels, streaming options and kick-off times. Updated daily.`
    : `Find out when ${who} are next on TV in the UK. Live TV channels, streaming options and kick-off times are added as they're confirmed. Updated daily.`;
}
// The first line of a team page answers the search ("West Ham on TV", "what channel is Rangers on") in words.
// Only confirmed broadcasters count: expected (amber) and TV pick TBC games never appear here as confirmed.
const shortDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const confChans = m => m.ch.filter(c => c !== 'TV pick TBC' && c !== 'Not on UK TV' && !m.exp.includes(c));
// A dependent streaming route (NOW for Sky, ITVX for ITV, STV Player for STV, BBC iPlayer for a BBC channel, Premier Sports Player)
// never counts as confirmed while its broadcaster is Expected on the same line ("Sky Sports+?,NOW" = unconfirmed).
const realConf = m => confChans(m).filter(c => !(ROUTE_DEP[c] && m.exp.some(e => ROUTE_DEP[c].test(e))));
function leadText(team, list, sn) {
  const N = sn ? TSHORT : (x => x), T = esc(N(team));
  if (!list.length) return `No ${T} games are listed for UK TV right now. We add televised games as soon as they're announced.`;
  const m = list.find(x => realConf(x).length);
  const when = g => g.t === 'TBC' ? `${shortDay(g.d)} (kick-off time to be confirmed)` : `${shortDay(g.d)} at ${g.t}`;
  const vs = g => { const opp = esc(N(g.h === team ? g.a : g.h)); return VENUES[`${g.d}|${g.h}|${g.a}`] ? `against ${opp}` : g.h === team ? `at home to ${opp}` : `away to ${opp}`; };
  const main = l => (l.filter(x => x !== 'NOW' && x !== 'HBO Max').length ? l.filter(x => x !== 'NOW' && x !== 'HBO Max') : l)[0];
  if (!m) {
    const e = list.find(x => x.ch.some(c => x.exp.includes(c)));
    if (e) return `No ${T} games are confirmed for UK TV yet. The next one expected is ${vs(e)} on ${when(e)}, likely on ${esc(main(e.ch.filter(c => e.exp.includes(c))))}.`;
    return `No ${T} games are confirmed for UK TV yet. Their upcoming fixtures are below, and we add each TV pick as soon as the broadcaster announces it.`;
  }
  const poss = /s$/.test(N(team)) ? `${T}'` : `${T}'s`;
  if (LEAD2.has(team)) return lead2(team, list, m, sn);
  return `${poss} next confirmed TV game is ${vs(m)} on ${when(m)}, live on ${esc(main(realConf(m)))}.`;
}
// Preview only (West Ham): fuller wording for the next confirmed TV game, free options first.
// "West Ham visit Birmingham City on Saturday 19 December at 12:30. Watch free on ITV1 or ITVX, or on Sky Sports."
// Free channels are named exactly; paid ones by broadcaster (the cards keep the exact channels).
const LEAD2 = new Set(['West Ham United']);
function lead2(team, list, m, sn) {
  const who = esc(teamWho(team)), opp = esc(sn ? TSHORT(m.h === team ? m.a : m.h) : m.h === team ? m.a : m.h);
  const verb = VENUES[`${m.d}|${m.h}|${m.a}`] ? 'play' : m.h === team ? 'host' : 'visit';
  const day = new Date(m.d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const dd = sn ? shortDay(m.d) : day, when = m.t === 'TBC' ? `on ${dd} (kick-off time to be confirmed)` : `on ${dd} at ${m.t}`;
  const fam = c => /^Sky Sports/.test(c) ? 'Sky Sports' : /^TNT Sports/.test(c) ? 'TNT Sports' : /^Premier Sports/.test(c) ? 'Premier Sports' : /^Prime Video/.test(c) ? 'Prime Video' : c;
  const free = freeConfShared(m), paid = [...new Set(realConf(m).filter(c => !free.includes(c) && c !== 'NOW').map(fam))];
  const or = l => l.map(esc).join(' or ');
  const watch = free.length ? `Watch free on ${or(free)}${paid.length ? `, or on ${or(paid)}` : ''}.` : `Watch live on ${or(paid)}.`;
  const earlier = list.indexOf(m) > 0 ? 'Next confirmed on TV: ' : '';
  return `${earlier}${who} ${verb} ${opp} ${when}. ${watch}`;
}
// UEFA Saturday blackout 2026/27 (uefa.com "Blocked broadcasting hours defined", Article 48): every Saturday from `from` to
// `to`, kick-offs 14:45 to 17:15 UK (15:45 to 18:15 CET). England (FA), Scotland (SFA) and Northern Ireland (IFA) each have
// the same window and dates but their own excluded Saturdays; Wales has no blocked hours listed. Update every summer.
const BLACKOUT = { from: '2026-08-22', to: '2027-04-24', start: '14:45', end: '17:15', exempt: {
  england: ['2026-09-12', '2026-09-26', '2026-10-03', '2026-11-14', '2026-12-26', '2027-01-02', '2027-01-09', '2027-02-13', '2027-03-06', '2027-03-27', '2027-04-03'],
  scotland: ['2026-09-12', '2026-09-26', '2026-10-03', '2026-11-14', '2026-12-26', '2027-02-06', '2027-03-27'],
  northernIreland: ['2026-09-12', '2026-09-26', '2026-10-03', '2026-11-14', '2026-12-26', '2027-03-27', '2027-04-03'] } };
// True only where the blackout applies in England, Scotland AND Northern Ireland: a Saturday in the season, kick-off inside
// the window, and not excluded by any of the three. Any partly exempt date returns false, so no reason is given there.
function inBlackout(m) {
  const B = BLACKOUT;
  if (m.d === 'TBC' || m.t === 'TBC' || m.d < B.from || m.d > B.to) return false;
  if (new Date(m.d + 'T12:00:00Z').getUTCDay() !== 6) return false;
  if (m.t < B.start || m.t > B.end) return false;
  return !Object.values(B.exempt).some(l => l.includes(m.d));
}
// Matchday sentence (Premier League clubs only, where every fixture is stored). From 00:00 UK the day before a game until
// the game's finish time (endAt): "Today (Sat 19 Dec), Man City v Hull at 15:00 isn't on live UK TV because of the 3pm
// blackout." ("Saturday afternoon blackout" for any other kick-off inside the window.) or "Tomorrow (Sat 19 Dec), Brentford v Newcastle at 12:30 is shown live on TNT Sports 1." The date is always
// written, so a copy kept by a search engine reads as dated rather than wrong. "Isn't on live UK TV" only for a
// "Not on UK TV" line; "shown live" only with a confirmed channel; nothing for TBC, Expected, TV pick TBC or a TBC
// kick-off time. Card-style short names (TSHORT); the H1 keeps the full name.
const ukMidnight = d => ukToUtc(d, '00:00').getTime();
const addDay = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const longDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
// node tools/build_pages.mjs --blackout YYYY-MM-DD: prints "blackout" if a 15:00 kick-off that Saturday is inside the
// blackout in England, Scotland and Northern Ireland (no exemption anywhere), otherwise "no". Builds nothing. Used by the
// daily run on Fridays and Saturdays to decide whether to run the West Ham and Rangers checks at all.
{ const i = process.argv.indexOf('--blackout');
  if (i > -1) { console.log(inBlackout({ d: process.argv[i + 1], t: '15:00' }) ? 'blackout' : 'no'); process.exit(0); } }
// Verified matchday negatives for clubs whose untelevised games aren't in RAW (MATCHDAY_CLUBS: West Ham, Rangers).
// data/matchday-checks.txt, written only by the daily run on Fridays and Saturdays (rewritten from scratch each time, so a
// failed check drops the entry): date|time|home|away|competition|basis|source URL|checked. basis "club" = an official
// match-specific statement that it isn't live in the UK; "blackout" = the fixture's date and time confirmed by an official
// source, inside the Saturday blackout. Used only for the team page intro: never cards, homepage, shares, calendars,
// free counts or the log. An entry counts only if checkProblem() finds nothing wrong.
const MATCHDAY_CLUBS = ['West Ham United', 'Rangers'];
const CHECKS = (() => {
  const f = 'data/matchday-checks.txt';
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
    const [d, t, h, a, c, basis, src, chk] = l.split('|');
    return { line: l, d, t, h, a, c, basis, src, chk, ch: ['Not on UK TV'], exp: [], n: '' };
  });
})();
function checkProblem(m) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.d || '') || !/^\d{2}:\d{2}$/.test(m.t || '') || !/^\d{4}-\d{2}-\d{2}$/.test(m.chk || '')) return 'bad date, time or checked date';
  if (!MATCHDAY_CLUBS.includes(m.h) && !MATCHDAY_CLUBS.includes(m.a)) return 'not a matchday-check club';
  if (!['club', 'blackout'].includes(m.basis)) return 'basis must be club or blackout';
  if (!/^https:\/\//.test(m.src || '')) return 'no https source';
  if (!inBlackout(m)) return 'not inside the Saturday blackout on a date with no exemption';
  if (m.chk < addDay(m.d, -1) || m.chk > m.d) return 'not checked on the day before or the day';
  // Same date: any RAW line for either club that day (a TV pick, a cup tie, a moved game) wins.
  const same = data.find(x => x.d === m.d && [x.h, x.a].some(y => y === m.h || y === m.a));
  if (same) return `RAW has ${same.h} v ${same.a} (${same.c}) on the same date`;
  // Rearranged: the same home and away teams in the same competition on another date within 60 days.
  const moved = data.find(x => x.h === m.h && x.a === m.a && x.c === m.c && x.d !== 'TBC' && x.d !== m.d && Math.abs(Date.parse(x.d) - Date.parse(m.d)) <= 60 * 864e5);
  if (moved) return `RAW has the same fixture on ${moved.d}`;
  return '';
}
// A Friday (day-before) check is good until 10:30 UK on the Saturday; after that only Saturday's own check counts. The cut-off
// is a version switch in the page, so the sentence goes at 10:30 even if Saturday's run fails and nothing is deployed.
const CHECK_CUTOFF = '10:30';
const checkUntil = m => m.chk === m.d ? endAt(m) : Math.min(endAt(m), ukToUtc(m.d, CHECK_CUTOFF).getTime());
const checkGames = team => MATCHDAY_CLUBS.includes(team) ? CHECKS.filter(m => (m.h === team || m.a === team) && !checkProblem(m)).map(m => Object.assign(m, { until: checkUntil(m) })) : [];
function matchdayGame(team, list, t, extra = []) {
  const pool = [...(LEAGUE_OF[team] === 'Premier League' ? list : []), ...extra.filter(m => m.until > t)];
  for (const m of pool) {
    if (m.d === 'TBC' || m.t === 'TBC') continue;
    const e = m.until ?? endAt(m); if (!e) continue;
    if (t >= ukMidnight(addDay(m.d, -1)) && t < e) return { m, today: t >= ukMidnight(m.d) };
  }
  return null;
}
function matchdayText(team, g) {
  const { m, today } = g, when = `${today ? 'Today' : 'Tomorrow'} (${shortDay(m.d)})`, game = `${esc(TSHORT(m.h))} v ${esc(TSHORT(m.a))} at ${m.t}`;
  if (m.ch.includes('Not on UK TV')) return { txt: `${when}, ${game} isn't on live UK TV${inBlackout(m) ? ` because of the ${m.t === '15:00' ? '3pm' : 'Saturday afternoon'} blackout` : ''}.`, tv: false };
  const conf = realConf(m);
  if (conf.length) {
    const main = conf.filter(x => x !== 'NOW' && x !== 'HBO Max'), ch = (main.length ? main : conf)[0];
    return { txt: `${when}, ${game} is shown live on ${esc(ch)}.`, tv: true };
  }
  return null;
}
// The lead names the next game, so it must move on when that game finishes, without waiting for tomorrow's build.
// Build one version per point where it would change (each game's finish time from endAt, and for Premier League clubs
// midnight UK the day before and on the day of each game), newest last; the page shows the version whose time hasn't
// passed, on load, every 5 minutes, at the next change and when the page comes back into view.
function leadAt(team, list, t, extra = []) {
  const left = list.filter(m => { const x = endAt(m); return !x || x > t; });
  const g = matchdayGame(team, left, t, extra), md = g && matchdayText(team, g);
  if (!md) return leadText(team, left);
  // Televised: the matchday sentence alone (the cards show what comes next). Not televised: followed by the next
  // confirmed TV game, with short club names to match.
  return md.tv ? md.txt : `${md.txt} ${leadText(team, left, true)}`;
}
function leadHTML(team, list) {
  const pts = new Set(list.map(endAt).filter(Boolean));
  const extra = checkGames(team);
  for (const m of extra) pts.add(m.until);
  if (LEAGUE_OF[team] === 'Premier League' || extra.length) for (const m of [...(LEAGUE_OF[team] === 'Premier League' ? list : []), ...extra]) if (m.d !== 'TBC' && m.t !== 'TBC') { pts.add(ukMidnight(addDay(m.d, -1))); pts.add(ukMidnight(m.d)); }
  const bps = [...pts].sort((x, y) => x - y);
  const v = []; let prev = -Infinity;
  for (const e of [...bps, 0]) {
    const txt = leadAt(team, list, prev, extra);
    if (v.length && v[v.length - 1][1] === txt) v[v.length - 1][0] = e; else v.push([e, txt]);
    prev = e;
  }
  const now = Date.now(), cur = (v.find(x => x[0] === 0 || x[0] > now) || v[v.length - 1])[1];
  return `<span class="lt"${v.length > 1 ? ` data-v="${esc(JSON.stringify(v))}"` : ''}>${cur}</span>`;
}
// Premier League TV table numbers, worked out once and shared by the table page and the 20 PL team pages.
let PLTV = null;
function plTv() {
  if (PLTV) return PLTV;
  const SHORTP = new Function(src.slice(src.indexOf('const SHORTN='), src.indexOf('const teamHTML=')) + ' return short;')();
  let hist = [];
  try { hist = fs.readFileSync('data/pl-tv-history-2026-27.txt', 'utf8').split('\n').filter(l => /^\d{4}-/.test(l)).map(l => { const [d, h, a, f] = l.split('|'); return { d: d.slice(0, 10), h, a, f: f.trim() === '-' ? null : f.trim() }; }); }
  catch { problems.push('data/pl-tv-history-2026-27.txt is missing'); }
  const conf = m => m.ch.filter(c => c !== 'Not on UK TV' && c !== 'TV pick TBC' && !m.exp.includes(c));
  const pl = data.filter(m => m.c === 'Premier League' && m.a && m.d !== 'TBC');
  const undecided = pl.filter(m => !conf(m).length && !m.ch.includes('Not on UK TV')).map(m => m.d).sort()[0] || '9999';
  const seen = new Set(hist.map(m => m.h + '|' + m.a));
  const live = pl.filter(m => m.d < undecided && !seen.has(m.h + '|' + m.a)).map(m => { const c = conf(m); return { d: m.d, h: m.h, a: m.a, f: !c.length ? null : c.some(x => /Sky/.test(x)) ? 'Sky' : c.some(x => /TNT/.test(x)) ? 'TNT' : 'Other' }; });
  const games = [...hist, ...live], T = {};
  for (const m of games) for (const t of [m.h, m.a]) { const o = T[t] = T[t] || { t, g: 0, tv: 0, Sky: 0, TNT: 0, hg: 0, htv: 0, ag: 0, atv: 0 }; const home = t === m.h; o.g++; o[home ? 'hg' : 'ag']++; if (m.f) { o.tv++; o[home ? 'htv' : 'atv']++; if (o[m.f] !== undefined) o[m.f]++; } }
  const rows = Object.values(T).sort((x, y) => y.tv / y.g - x.tv / x.g || y.tv - x.tv || SHORTP(x.t).localeCompare(SHORTP(y.t)));
  return (PLTV = { rows, games });
}
// One line for a Premier League club's own page: how often they've been live on UK TV, and where that ranks.
function tvLine(team) {
  const { rows } = plTv(), k = rows.findIndex(o => o.t === team);
  if (k < 0 || rows.length < 20) return '';
  const o = rows[k], who = esc(team), n = rows.length;
  const tied = r => rows.filter(x => x.tv * r.g === r.tv * x.g).length > 1;
  const rank = k === 0 ? `${tied(o) ? ', joint ' : ', the '}most` : rows.findIndex(x => x.tv * o.g === o.tv * x.g) + rows.filter(x => x.tv * o.g === o.tv * x.g).length === n ? `${tied(o) ? ', joint ' : ', the '}fewest` : `, ${tied(o) ? 'joint ' : ''}${ord(rows.findIndex(x => x.tv * o.g === o.tv * x.g) + 1)} most`;
  return `<p class="tvline">📺 On TV in <b>${o.tv} of ${o.g}</b> PL games: <a href="/premier-league-tv-table/">${rank.replace(/^, /, '')} →</a></p>`;
}
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// Women's club page heading: scaled by name length (30px down to 25px) so "Arsenal Women on TV" stays on one line
// on phones, and the club name stays together where there's room (natural wrapping below 340px, so nothing overflows).
// Men's pages keep the plain heading above.
// Men's club page heading: 30px wherever "<Club> on TV" fits on one line; on narrower screens it shrinks just enough to fit,
// down to 26px. Longer names then wrap, but "on TV" always stays together (never "TV" alone on a line).
// The width comes from Outfit ExtraBold's own character widths (em, from fonts/outfit-latin-800-normal.woff2; -0.015em
// letter-spacing), so the size only shrinks where it really has to. 28px = the page side padding. Kerning makes real text about 1% narrower than this sum, which is the safety margin.
const OUTFIT800 = {" ":0.185,"!":0.297,"\"":0.471,"#":0.673,"$":0.613,"%":0.698,"&":0.701,"'":0.254,"(":0.315,")":0.315,"*":0.489,"+":0.571,",":0.287,"-":0.463,".":0.304,"/":0.376,"0":0.671,"1":0.39,"2":0.576,"3":0.569,"4":0.613,"5":0.568,"6":0.579,"7":0.53,"8":0.569,"9":0.579,":":0.3,";":0.286,"<":0.571,"=":0.571,">":0.571,"?":0.496,"@":0.766,"A":0.742,"B":0.65,"C":0.692,"D":0.761,"E":0.627,"F":0.602,"G":0.791,"H":0.739,"I":0.305,"J":0.55,"K":0.721,"L":0.567,"M":0.866,"N":0.748,"O":0.812,"P":0.64,"Q":0.819,"R":0.663,"S":0.596,"T":0.649,"U":0.708,"V":0.722,"W":1.012,"X":0.724,"Y":0.694,"Z":0.617,"[":0.352,"\\":0.376,"]":0.352,"^":0.474,"_":0.517,"`":0.338,"a":0.603,"b":0.603,"c":0.501,"d":0.603,"e":0.554,"f":0.452,"g":0.588,"h":0.583,"i":0.275,"j":0.288,"k":0.563,"l":0.276,"m":0.879,"n":0.583,"o":0.582,"p":0.603,"q":0.603,"r":0.453,"s":0.471,"t":0.41,"u":0.55,"v":0.55,"w":0.8,"x":0.55,"y":0.541,"z":0.495,"{":0.349,"|":0.308,"}":0.349,"~":0.571};
function menH1(team) {
  const t = team + ' on TV', em = [...t].reduce((s, ch) => s + (OUTFIT800[ch] ?? 0.62) - 0.015, 0);
  return `<h1 class="th1" style="font-size:clamp(26px,calc((100vw - 28px) / ${em.toFixed(3)}),30px)"><span${tStyle(team)}>${esc(team)}</span> <span style="white-space:nowrap">on TV</span></h1>`;
}
function womenH1(team) {
  const k = ((team + ' on TV').length * 0.53).toFixed(2);
  return `<style>.th1.tw{clear:both}@media (min-width:340px){.th1.tw .tn{white-space:nowrap}}</style>
<h1 class="th1 tw" style="font-size:clamp(25px,calc((100vw - 28px) / ${k}),30px)"><span class="tn"${tStyle(team)}>${esc(team)}</span> on TV</h1>`;
}
function page(team, slug) {
  const SHORTT = new Function(src.slice(src.indexOf('const SHORTN='), src.indexOf('const teamHTML=')) + ' return short;')();
  const list = data.filter(m => (m.h === team || m.a === team) && m.d !== 'TBC' && m.d >= ukToday);
  const next = list.find(isTV);
  const opp = m => m.h === team ? `${m.a} (H)` : `${m.h} (A)`;
  const upd = UPDATED.last_ok ? new Date(UPDATED.last_ok + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const title = teamTitle(team);
  const desc = teamDesc(team, list);
  // Share this club's next TV games (same message format as the weekend page), next to the calendar link
  const tsh = shareBlock(list, { id: 'shareTeam', head: `${LEAGUE_OF[team] === "Women's Super League" && !/ Women$/.test(team) ? team : SHORTT(team) + (/ Women$/.test(team) ? ' Women' : '')} on TV`, url: `${SITE}/${slug}/`, max: 5 });
  let months = '', cur = '';
  for (const m of list) {
    const mn = monthName(m.d);
    if (mn !== cur) { if (cur) months += '</section>'; months += `<section class="day"><div class="dayhead"><h2>${mn}</h2></div>`; cur = mn; }
    months += card(m, team);
  }
  if (cur) months += '</section>';
  const tvCount = list.filter(isTV).length;

  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}/${slug}/">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#f3f6f1">
<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/inter-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/outfit-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Couch Kick-Off">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}/${slug}/">
<meta property="og:image" content="${SITE}/og-image-v2.png">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${jsonLd(team, slug)}</script>
${style}
<style>
.tp{max-width:720px;margin:0 auto;padding:0 14px 40px}
.tlogo{display:block;max-width:300px;margin:12px auto 4px}.tlogo img{width:100%;height:auto;display:block}.tlogo img.xmas{width:95.4%;margin:0 auto}
.crumb{font-size:12.5px;color:var(--muted);margin:10px 2px 6px}.crumb a{color:var(--green);font-weight:700;text-decoration:none}
.th1{font-family:Outfit,'Outfit FbR','Outfit FbA',Inter,'Inter FbR','Inter FbA',sans-serif;font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-.015em;margin:4px 2px 8px}
.lead{margin:0 2px 14px;color:var(--text)}.lead small{display:block;color:var(--muted);margin-top:4px}
.nextbox{background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--green);border-radius:12px;padding:12px 14px;margin:0 0 6px;font-weight:600}
.nextbox b{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--green);margin-bottom:3px}
.wherebox{border-left-color:var(--line);font-weight:400}.wherebox b{color:var(--muted)}.otherclubs{margin-top:14px}
.tvline{margin:-6px 2px 14px;font-size:13px;color:var(--text)}.tvline a{color:var(--green);font-weight:700;white-space:nowrap}
.tfoot{margin:26px 2px 0;font-size:13.5px;color:var(--muted)}.tfoot a{color:var(--green);font-weight:700}
.tl{color:inherit;text-decoration:underline;text-decoration-color:rgba(20,40,30,.22);text-decoration-thickness:1px;text-underline-offset:3px}.tl:hover,.tl:focus-visible{text-decoration-color:currentColor}
.calwrap{position:relative;margin:-4px 2px 16px}
.shl{float:right;display:inline-flex;align-items:baseline;gap:5px;margin-left:6px;font-size:inherit!important;line-height:inherit;padding:0;border:0;background:none;color:var(--green);font:700 inherit;font-weight:700;cursor:pointer;vertical-align:baseline}
.shl svg{width:12px;height:12px;fill:currentColor;align-self:center}
.shl:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:4px}
.calbtn-h{display:inline-flex;align-items:center;gap:4px;border:0;background:none;padding:2px 0;font:700 14px/1.2 Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--green-d,#15803d);cursor:pointer;text-align:left}.calbtn-h svg{display:block;flex:none;transform:translateY(-1.5px)}.calbtn-h:hover{text-decoration:underline;text-underline-offset:3px}.calmenu{position:absolute;left:0;top:100%;margin-top:6px;z-index:5;width:min(300px,100%);background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.14);padding:10px 12px}.calmenu a{display:inline-block;margin:0 6px 6px 0;font:700 12.5px Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--text);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:5px 10px}.calmenu small{display:block;margin-top:4px;color:var(--muted);font-size:11.5px;line-height:1.4}
.cta{display:block;text-align:center;background:var(--green);color:#fff!important;text-decoration:none;border-radius:12px;padding:12px;margin:20px 0 0;font-weight:700}
</style>
</head>
<body>
<main class="tp">
<a class="tlogo" href="/" aria-label="Couch Kick-Off home"><img src="/logo.webp" width="1100" height="355" alt="Couch Kick-Off"><script>if(Date.now()<Date.parse('2027-01-03T00:00:00Z')){var i=document.currentScript.previousElementSibling;i.src='/logo-xmas.webp';i.height=372;i.classList.add('xmas')}</script></a>
<nav class="crumb"><a href="/">Couch Kick-Off</a> › ${esc(team)}${tsh.btn}</nav>
${/ Women$/.test(team) || LEAGUE_OF[team] === "Women's Super League" ? womenH1(team) : menH1(team)}
<p class="lead">${leadHTML(team, list)}<small>Checked every morning. Last updated ${esc(upd)}.</small></p>
${LEAGUE_OF[team] === 'Premier League' ? tvLine(team) : ''}${next ? '' : whereBox(team)}
<div class="calwrap"><button type="button" class="calbtn-h" id="calOpen" aria-expanded="false" data-sl="${slug}" data-t="${esc(team)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>Add ${esc(team)} games to your calendar</button><div class="calmenu" id="calMenu" hidden></div></div>${tsh.js}
${months}
<a class="cta" href="/">See all football on UK TV today</a>
${navLinks()}
<p class="tfoot">A solid badge means the broadcaster has confirmed the match. An outlined badge marked Expected means it holds the rights but hasn't confirmed this game yet. Saturday 3pm games generally aren't shown live in the UK, except on a few dates each season. Spotted a mistake? Email <a href="mailto:hello@couchkickoff.co.uk">hello@couchkickoff.co.uk</a>.<br><br>Couch Kick-Off is independent and not connected to ${esc(team)}, any league or any broadcaster. <a href="/about/">About</a><br><br>© 2026 Couch Kick-Off. All rights reserved.</p>
</main>
<script>(function(){function f(){var n=Date.now();document.querySelectorAll('.m[data-end]').forEach(function(e){if(+e.dataset.end<n)e.remove()});document.querySelectorAll('section.day').forEach(function(s){if(!s.querySelector('.m'))s.remove()});var L=document.querySelector('.lead .lt[data-v]');if(L){var v=JSON.parse(L.dataset.v);for(var i=0;i<v.length;i++){if(v[i][0]===0||v[i][0]>n){if(L.innerHTML!==v[i][1])L.innerHTML=v[i][1];if(v[i][0]&&v[i][0]-n<3e5){clearTimeout(f.t);f.t=setTimeout(f,v[i][0]-n+500)}break}}}}f();setInterval(f,3e5);document.addEventListener('visibilitychange',function(){if(!document.hidden)f()})})();</script>
<script>(function(){var b=document.getElementById('calOpen'),m=document.getElementById('calMenu');if(!b)return;var u=navigator.userAgent,dev=/iPad|iPhone|iPod/.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1)?'apple':/Android/i.test(u)?'google':'';if(/Android/i.test(u)){b.parentNode.hidden=true;return}var sl=b.dataset.sl,t=b.dataset.t,web='webcal://couchkickoff.co.uk/'+sl+'/calendar.ics',L={apple:web,google:'https://calendar.google.com/calendar/render?cid='+encodeURIComponent(web),outlook:'https://outlook.live.com/calendar/0/addfromweb?url='+encodeURIComponent('https://couchkickoff.co.uk/'+sl+'/calendar.ics')+'&name='+encodeURIComponent(t+' on TV')};
b.addEventListener('click',function(e){e.stopPropagation();if(dev==='apple'){location.href=L.apple;return}if(dev==='google'){window.open(L.google,'_blank','noopener');return}if(m.hidden){m.innerHTML='<a href="'+L.apple+'">Apple</a><a href="'+L.google+'" target="_blank" rel="noopener">Google</a><a href="'+L.outlook.replace(/&/g,'&amp;')+'" target="_blank" rel="noopener">Outlook</a><small>Every TV game, with a reminder an hour before. Updates itself as new games are picked. In Google Calendar, turn on notifications for it to get reminders.</small>'}m.hidden=!m.hidden;b.setAttribute('aria-expanded',String(!m.hidden))});document.addEventListener('click',function(e){if(!m.hidden&&!m.contains(e.target)){m.hidden=true;b.setAttribute('aria-expanded','false')}})})();</script>
<!-- Cloudflare Web Analytics -->
<script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "1c6cd6949d724fe697ffd4b014f24d91"}'></script>
<!-- GoatCounter: privacy-friendly counts of page views and taps on a few features (no cookies, no personal data) -->
<script data-goatcounter="https://couchkickoff.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
<script>(function(){var T=[['#updInfo','update-panel'],['#shareWk,.sharebtn','share'],['#shareTeam','share-team'],['.tm','team-name'],['[data-cv]','competition-name'],['#teamPill [data-fav]','banner-favourite'],['#chips [data-g="1"]','favourites-filter'],['#addToggle,#compToggle','add-favourite'],['.exptag','expected-info'],['.instlnk','install-app'],['.aboutlnk','about'],['#calOpen,.calrow a,.calwrap a','calendar'],['.bl','channel-link'],['.rep','report-mistake']];
function c(n){try{if(window.goatcounter&&window.goatcounter.count)window.goatcounter.count({path:'tap-'+n,title:n,event:true})}catch(_){}}
document.addEventListener('click',function(e){if(!e.isTrusted)return;for(var i=0;i<T.length;i++){if(e.target.closest&&e.target.closest(T[i][0])){c(T[i][1]);return}}},true);
try{if((matchMedia('(display-mode: standalone)').matches||navigator.standalone)&&!sessionStorage.getItem('gcApp')){sessionStorage.setItem('gcApp','1');addEventListener('load',function(){setTimeout(function(){try{window.goatcounter.count({path:'opened-in-app',title:'opened in app',event:true})}catch(_){}},1500)})}}catch(_){}})()</script>
<!-- End Cloudflare Web Analytics -->
<script>document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('.exptag');if(!t)return;var ch=t.closest('.ch');if(!ch)return;var n=ch.nextElementSibling;if(n&&n.classList.contains('expnote')){n.remove();t.setAttribute('aria-expanded','false');return}ch.insertAdjacentHTML('afterend','<div class="expnote" role="note">The broadcaster has the rights to this competition but hasn\\'t confirmed this game yet. The badge turns solid once it\\'s confirmed.</div>');t.setAttribute('aria-expanded','true')});</script>
<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))</script>
</body>
</html>
`;
}

const urls = [`${SITE}/`];
let rows = 0;
for (const [team, slug] of TEAMS) {
  const html = page(team, slug);
  rows += (html.match(/<div class="m[ "]/g) || []).length;
  if (!/<h1 class="th1( tw)?"/.test(html) || !html.includes('1c6cd6949d724fe697ffd4b014f24d91')) problems.push(`${slug}/index.html is missing its heading or analytics snippet`);
  if (!CHECK) fs.mkdirSync(slug, { recursive: true });
  out(`${slug}/index.html`, html);
  urls.push(`${SITE}/${slug}/`);
}
// ---- Competition pages and the weekend page (e.g. /premier-league-on-tv/, /football-on-tv-this-weekend/) ----
const isWomen = m => /WSL|Women/.test(m.c) || /\(W\)/.test(m.h + ' ' + m.a);
const byTime = (x, y) => (x.d + (x.t === 'TBC' ? '99' : x.t)).localeCompare(y.d + (y.t === 'TBC' ? '99' : y.t));
const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const HORIZON = addDays(ukToday, 56);
function card2(m, showComp) {
  const e = endAt(m), ko = (m.t === 'TBC' ? '' : ` data-ko="${m.d}T${m.t}:00${ukOffset(m.d, m.t)}"`) + (e ? ` data-end="${e}"` : '');
  return `<div class="m"${ko}><div class="ko">${m.t}${m.t === 'TBC' ? '' : '<small>UK</small>'}</div><div>
    <div class="teams">${teamLink(m.h)} <span class="vaw"><span class="v">v</span>${teamLink(m.a)}</span></div>${venueLine(m)}
    <div class="comp">${showComp ? cardCompLink(m.c) : `<span${cBold(m.c)}>${esc(CARD_COMP[m.c] || m.c)}</span>`}${isRound(m.n) ? ` · ${esc(m.n)}` : ''}</div><div class="ch">${badges(m)}</div>
    ${m.n && !isRound(m.n) ? `<div class="note">${esc(m.n)}</div>` : ''}</div></div>`;
}
// "Share these games" on the weekend page: the same plain-text message as the home page's weekend view
function shareBlock(list, o = {}) {
  const BIG = new Function(src.match(/const BIG = \[.*?\];/)[0] + ' return BIG;')();
  const id = o.id || 'shareWk', HEAD = o.head || 'Football on TV this weekend', URL = o.url || `${SITE}/${WEEKEND}/`, MAXN = o.max || 15;
  const FREE_RX = FREE;
  // Short team names, as on the cards (Newcastle, Man City, Nott'm Forest), so each game fits on one line
  const SHORT = new Function(src.slice(src.indexOf('const SHORTN='), src.indexOf('const teamHTML=')) + ' return short;')();
  const items = list.filter(m => m.ch.some(c => c !== 'TV pick TBC' && c !== 'Not on UK TV')).map(m => ({ d: m.d, t: m.t, h: SHORT(m.h), a: SHORT(m.a), b: BIG.includes(m.c) ? 1 : 0,
    ch: m.ch.filter(c => c !== 'TV pick TBC' && c !== 'Not on UK TV'), x: m.exp.filter(c => m.ch.includes(c)), e: endAt(m) || 0 }));
  if (!items.length) return { btn: '', js: '' };
  const btn = ` <button type="button" class="shl" id="${id}"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="15" cy="4.5" r="2.5"/><circle cx="5" cy="10" r="2.5"/><circle cx="15" cy="15.5" r="2.5"/><path d="M7.2 8.8l5.6-3M7.2 11.2l5.6 3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>Share</button>`;
  const js = `<script>(function(){var G=${JSON.stringify(items).replace(/</g, '\\u003c')},U=${JSON.stringify(URL)};
function txt(){var n=Date.now(),all=G.filter(function(m){return !m.e||m.e>n}),MAX=${MAXN},tv=all;if(all.length>MAX&&${o.max ? 'false' : 'true'}){var b=all.filter(function(m){return m.b});if(b.length)tv=b}
var F=${FREE_RX},o=['\\u{1F4FA} *'+${JSON.stringify(HEAD).replace(/</g, '\\u003c')}+'*'],last='';tv.slice(0,MAX).forEach(function(m){if(m.d!==last){o.push('','*'+new Date(m.d+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',timeZone:'UTC'}).toUpperCase()+'*');last=m.d}else o.push('');
var c=m.ch.filter(function(x){return m.x.indexOf(x)<0}),u=(c.length?c:m.ch).slice(0,2);o.push(m.t+'  *'+m.h+' v '+m.a+'*','_'+u.join(', ')+(c.length?'':' (expected)')+'_'+(c.length&&u.every(function(x){return F.test(x)})?' \\u{1F193}':''))});
var left=all.length-Math.min(tv.length,MAX);o.push('');if(left>0)o.push('+ '+left+' more '+(left===1?'game':'games')+' on TV');o.push(U);return o.join('\\n')}
document.getElementById('${id}').addEventListener('click',function(){var t=txt();if(navigator.share){navigator.share({text:t}).catch(function(e){if(!e||e.name!=='AbortError')window.open('https://wa.me/?text='+encodeURIComponent(t),'_blank','noopener')});return}window.open('https://wa.me/?text='+encodeURIComponent(t),'_blank','noopener')})})();</script>`;
  return { btn, js };
}
function listPage({ slug, title, h1, h1c, desc, lead, crumb, list, showComp, share, extra = '', cardFn = null, empty = '', pre = '', stampExtra = '' }) {
  const sh = share ? shareBlock(list) : { btn: '', js: '' };
  const upd = UPDATED.last_ok ? new Date(UPDATED.last_ok + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  let days = '', cur = '';
  for (const m of list) {
    if (m.d !== cur) { if (cur) days += '</section>'; days += `<section class="day"><div class="dayhead"><h2>${esc(dayName(m.d))}</h2></div>`; cur = m.d; }
    days += cardFn ? cardFn(m) : card2(m, showComp);
  }
  if (cur) days += '</section>';
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Couch Kick-Off', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: crumb, item: `${SITE}/${slug}/` } ] }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}/${slug}/">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#f3f6f1">
<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/inter-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/outfit-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Couch Kick-Off">
<meta property="og:title" content="${esc(h1)} | Couch Kick-Off">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}/${slug}/">
<meta property="og:image" content="${SITE}/og-image-v2.png">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${ld}</script>
${style}
<style>
.tp{max-width:720px;margin:0 auto;padding:0 14px 40px}
.tlogo{display:block;max-width:300px;margin:12px auto 4px}.tlogo img{width:100%;height:auto;display:block}.tlogo img.xmas{width:95.4%;margin:0 auto}
.crumb{font-size:12.5px;color:var(--muted);margin:10px 2px 6px}.crumb a{color:var(--green);font-weight:700;text-decoration:none}
.th1{font-family:Outfit,'Outfit FbR','Outfit FbA',Inter,'Inter FbR','Inter FbA',sans-serif;font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-.015em;margin:4px 2px 8px}
.lead{margin:0 2px 14px;color:var(--text)}.lead small{display:block;color:var(--muted);margin-top:4px}
.empty{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;margin:6px 0}
.tfoot{margin:26px 2px 0;font-size:13.5px;color:var(--muted)}.tfoot a{color:var(--green);font-weight:700}
.tl{color:inherit;text-decoration:underline;text-decoration-color:rgba(20,40,30,.22);text-decoration-thickness:1px;text-underline-offset:3px}.tl:hover,.tl:focus-visible{text-decoration-color:currentColor}
.shl{float:right;display:inline-flex;align-items:center;gap:5px;margin-left:6px;font-size:13px!important;padding:0;border:0;background:none;color:var(--green);font:700 inherit;font-weight:700;cursor:pointer;vertical-align:baseline}.shl svg{width:13px;height:13px;fill:currentColor;transform:translateY(1px)}.shl:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:4px}
.pt{width:100%;border-collapse:collapse;font:14px/1.3 Inter,'Inter FbR','Inter FbA',sans-serif;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.06)}.pt th{font-size:12px;color:var(--muted);text-align:right;padding:9px 8px;font-weight:600}.pt th:nth-child(2){text-align:left}.pt td{padding:7px 8px;border-top:1px solid #eef2ef;vertical-align:middle}.pt .n{color:var(--muted);width:18px;text-align:right}.pt .v{text-align:right;white-space:nowrap}.pt .v span{color:var(--muted);font-size:12px}.bar{height:4px;background:#eef2ef;border-radius:2px;margin-top:4px}.bar i{display:block;height:4px;border-radius:2px}.fnote{font-size:13px;color:var(--muted);margin:10px 2px 0}.tvt{font-size:14px;margin-top:16px}.tvt a{color:var(--green-d,#15803d);font-weight:700;text-decoration:none}
.fw{font-size:12.5px;color:var(--muted);margin:6px 0 0;line-height:1.45}
.fx{font-size:14.5px}.fx h2{font-family:Outfit,'Outfit FbR','Outfit FbA',Inter,'Inter FbR','Inter FbA',sans-serif;font-size:19px;font-weight:800;margin:24px 2px 6px}.fx ul{margin:0 0 0 2px;padding-left:18px}.fx li{margin:5px 0}
.cta{display:block;text-align:center;background:var(--green);color:#fff!important;text-decoration:none;border-radius:12px;padding:12px;margin:20px 0 0;font-weight:700}
</style>
</head>
<body>
<main class="tp">
<a class="tlogo" href="/" aria-label="Couch Kick-Off home"><img src="/logo.webp" width="1100" height="355" alt="Couch Kick-Off"><script>if(Date.now()<Date.parse('2027-01-03T00:00:00Z')){var i=document.currentScript.previousElementSibling;i.src='/logo-xmas.webp';i.height=372;i.classList.add('xmas')}</script></a>
<nav class="crumb"><a href="/">Couch Kick-Off</a> › ${esc(crumb)}${sh.btn}</nav>
<h1 class="th1">${h1c ? `<span${cStyle(h1c)}>${esc(h1c)}</span>${esc(h1.slice(h1c.length))}` : esc(h1)}</h1>
<p class="lead">${lead}<small>Checked every morning. Last updated ${esc(upd)}.${stampExtra}</small></p>
${pre}${days || (empty || '<p class="empty">No televised games are listed right now. Broadcasters announce their picks a few weeks ahead, so check back soon.</p>')}
${extra}<a class="cta" href="/">See all football on UK TV today</a>
${navLinks()}
${sh.js}
<p class="tfoot">A solid badge means the broadcaster has confirmed the match. An outlined badge marked Expected means it holds the rights but hasn't confirmed this game yet. Spotted a mistake? Email <a href="mailto:hello@couchkickoff.co.uk">hello@couchkickoff.co.uk</a>.<br><br>Couch Kick-Off is independent and not connected to any league, club or broadcaster. <a href="/about/">About</a><br><br>© 2026 Couch Kick-Off. All rights reserved.</p>
</main>
<script>(function(){function f(){var n=Date.now();document.querySelectorAll('.m[data-end]').forEach(function(e){if(+e.dataset.end<n)e.remove()});document.querySelectorAll('section.day').forEach(function(s){if(!s.querySelector('.m'))s.remove()})}f();setInterval(f,3e5);document.addEventListener('visibilitychange',function(){if(!document.hidden)f()})})();</script>
<!-- Cloudflare Web Analytics -->
<script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "1c6cd6949d724fe697ffd4b014f24d91"}'></script>
<!-- GoatCounter: privacy-friendly counts of page views and taps on a few features (no cookies, no personal data) -->
<script data-goatcounter="https://couchkickoff.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
<script>(function(){var T=[['#updInfo','update-panel'],['#shareWk,.sharebtn','share'],['#shareTeam','share-team'],['.tm','team-name'],['[data-cv]','competition-name'],['#teamPill [data-fav]','banner-favourite'],['#chips [data-g="1"]','favourites-filter'],['#addToggle,#compToggle','add-favourite'],['.exptag','expected-info'],['.instlnk','install-app'],['.aboutlnk','about'],['#calOpen,.calrow a,.calwrap a','calendar'],['.bl','channel-link'],['.rep','report-mistake'],['.ffn summary','free-stats-open'],['.ffstats','free-view-stats'],['.ffsw [data-f="tv"]','free-tv-only']];
function c(n){try{if(window.goatcounter&&window.goatcounter.count)window.goatcounter.count({path:'tap-'+n,title:n,event:true})}catch(_){}}
document.addEventListener('click',function(e){if(!e.isTrusted)return;for(var i=0;i<T.length;i++){if(e.target.closest&&e.target.closest(T[i][0])){c(T[i][1]);return}}},true);
try{if((matchMedia('(display-mode: standalone)').matches||navigator.standalone)&&!sessionStorage.getItem('gcApp')){sessionStorage.setItem('gcApp','1');addEventListener('load',function(){setTimeout(function(){try{window.goatcounter.count({path:'opened-in-app',title:'opened in app',event:true})}catch(_){}},1500)})}}catch(_){}})()</script>
<!-- End Cloudflare Web Analytics -->
<script>document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('.exptag');if(!t)return;var ch=t.closest('.ch');if(!ch)return;var n=ch.nextElementSibling;if(n&&n.classList.contains('expnote')){n.remove();t.setAttribute('aria-expanded','false');return}ch.insertAdjacentHTML('afterend','<div class="expnote" role="note">The broadcaster has the rights to this competition but hasn\\'t confirmed this game yet. The badge turns solid once it\\'s confirmed.</div>');t.setAttribute('aria-expanded','true')});</script>
<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))</script>
</body>
</html>
`;
}
const extraPages = [];
for (const c of COMPS) {
  const list = data.filter(m => m.c === c && m.a && m.d !== 'TBC' && m.d >= ukToday && m.d <= HORIZON && isTV(m) && !isWomen(m)).sort(byTime);
  const nx = list[0];
  extraPages.push({ slug: compSlug(c), crumb: `${c} on TV`, h1: `${c} on TV`, h1c: c, list, showComp: false,
    extra: c === 'Premier League' ? '<p class="fnote tvt"><a href="/premier-league-tv-picks/">Just announced: the latest Premier League TV picks →</a><br><a href="/premier-league-tv-table/">Which clubs are on TV most? See the Premier League TV table →</a></p>\n' : '',
    title: `${c} on TV: fixtures, UK channels and kick-off times | Couch Kick-Off`,
    desc: CFULL[c] || `Which ${c} games are on UK TV? Upcoming games ${CDESC[c]}. Channels and kick-off times, updated daily.`,
    lead: `Every ${esc(c)} game on UK TV over the next eight weeks, with the channel and kick-off time. ${list.length} televised ${list.length === 1 ? 'game' : 'games'} listed.` });
}
// Women's competition pages: every upcoming game, including ones whose TV pick isn't announced yet (Sky shows
// about 90% of WSL games), so fans can see the whole schedule. Shown whatever the home page's filter says.
const WDESC = { "Women's Super League": 'Sky Sports, BBC and the WSL YouTube channel', "Women's Champions League": 'Disney+', "Women's FA Cup": 'TNT Sports and Channel 4' };
for (const c of WCOMPS) {
  const list = data.filter(m => m.c === c && m.a && m.d !== 'TBC' && m.d >= ukToday && m.d <= HORIZON && !m.ch.includes('Not on UK TV')).sort(byTime);
  const nx = list.find(isTV), short = c === "Women's Super League" ? 'WSL' : c;
  extraPages.push({ slug: compSlug(c), crumb: `${short} on TV`, h1: `${c} on TV`, h1c: c, list, showComp: false,
    extra: `<p class="fnote tvt"><a href="/${WOMENPG}/">All women's football on TV →</a></p>\n`,
    title: c === "Women's Super League" ? 'WSL on TV: Women\'s Super League fixtures, UK channels and kick-off times | Couch Kick-Off' : `${c} on TV: fixtures, UK channels and kick-off times | Couch Kick-Off`,
    desc: CFULL[c] || `Which ${short} games are on UK TV? Upcoming ${c} games ${CDESC[c]}. Kick-off times, updated daily.`,
    lead: `Every ${esc(c)} game over the next eight weeks, with the UK channel and kick-off time. ${list.length} ${list.length === 1 ? 'game' : 'games'} listed.` });
}
{
  const list = data.filter(m => m.w && m.a && m.d !== 'TBC' && m.d >= ukToday && m.d <= HORIZON && !m.ch.includes('Not on UK TV')).sort(byTime);
  const teamsW = TEAMS.filter(([t]) => LEAGUE_OF[t] === "Women's Super League");
  extraPages.push({ slug: WOMENPG, crumb: "Women's football on TV", h1: "Women's football on TV", list, showComp: true,
    extra: `<p class="fnote tvt">${WCOMPS.map(c => `<a href="/${compSlug(c)}/">${esc(c)} on TV →</a>`).join('<br>')}</p>\n<p class="teamlinks"><b>WSL clubs:</b> ${teamsW.map(([t, sl]) => `<a href="/${sl}/">${esc(t)}</a>`).join(' · ')}</p>\n`,
    title: "Women's football on TV: WSL and Women's Champions League UK channels | Couch Kick-Off",
    desc: `Every Women's Super League and Women's Champions League game on UK TV: Sky Sports, BBC, Disney+ and YouTube, with kick-off times. Checked daily.`,
    lead: `Women's Super League and Women's Champions League games over the next eight weeks, with the UK channel and kick-off time. ${list.length} ${list.length === 1 ? 'game' : 'games'} listed.` });
}
{
  const dow = new Date(ukToday + 'T12:00:00Z').getUTCDay();
  const toFri = dow === 0 ? -2 : dow === 6 ? -1 : 5 - dow;
  const wk = [0, 1, 2].map(i => addDays(ukToday, toFri + i)).filter(d => d >= ukToday);
  const list = data.filter(m => wk.includes(m.d) && m.a && isTV(m) && !isWomen(m)).sort(byTime);
  const fri = addDays(ukToday, toFri), sun = addDays(fri, 2);
  const dm = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  const range = fri.slice(0, 7) === sun.slice(0, 7) ? `${dm(fri)} to ${longDate(sun)}` : `${longDate(fri)} to ${longDate(sun)}`;
  const partial = wk.length < 3;
  extraPages.push({ slug: WEEKEND, crumb: 'This weekend', h1: 'Football on TV this weekend', list, showComp: true, share: true,
    title: 'Football on TV this weekend: every UK channel and kick-off time | Couch Kick-Off',
    desc: `Football on UK TV this weekend: Premier League, EFL, Scottish, European and more, with channels and kick-off times. Updated daily.`,
    lead: partial ? `Every televised game still to come this weekend (${esc(range)}), with the UK channel and kick-off time. ${list.length} ${list.length === 1 ? 'game' : 'games'} on TV.`
      : `Every televised game from ${esc(range)}, with the UK channel and kick-off time. ${list.length} ${list.length === 1 ? 'game' : 'games'} on TV.` });
}
// ---- Free football page (/free-football-on-tv/): confirmed free-to-watch games only, from the same data and FREE rule as the badges ----
// Only confirmed free coverage counts: an Expected free channel never qualifies (even next to a confirmed paid one), and a dependent
// stream (ITVX, STV Player, BBC iPlayer) never counts while its broadcaster is Expected (realConf).
// Each game is sorted by how it can be watched, without guessing: "tv" = a confirmed free TV channel; "online" = only confirmed free
// streams; "unknown" = a confirmed free broadcaster named without a channel or stream (e.g. just "BBC").
const FREE_RX = FREE;
const freeConf = freeConfShared; // the same function the home page uses
const FREE_TV = /^(BBC (One|Two|Three|Four)( (Wales|NI|Scotland))?|BBC Scotland|BBC (ALBA|Alba)|ITV[1-4]|STV|Channel [45]|S4C)$/;
const FREE_ONLINE = /YouTube|iPlayer|ITVX|STV Player|BBC Sport (online|website)|England App|S4C Clic/;
const freeRoute = m => { const f = freeConf(m); return f.some(c => FREE_TV.test(c)) ? 'tv' : f.some(c => FREE_ONLINE.test(c)) ? 'online' : 'unknown'; };
const FREE_FAMILY = c => /^BBC/.test(c) ? 'BBC' : /^ITV/.test(c) ? 'ITV' : /^STV/.test(c) ? 'STV' : /^S4C/.test(c) ? 'S4C' : /YouTube/.test(c) ? 'YouTube' : c;
const isFreeGame = m => m.a && m.d !== 'TBC' && !/\(W\)/.test(m.h + ' ' + m.a) && freeConf(m).length > 0;
// ---- Free football log (data/free-log.txt): one line per free game once it has been played, for season statistics ----
// date|time|home|away|competition|women y/n|free channels|route tv/online/unknown|other confirmed channels|source
// The build only appends (never in --check mode); it never rewrites a line. A line can be corrected by hand: change it and set the
// source to "corrected YYYY-MM-DD: reason" (or "void YYYY-MM-DD: reason" to exclude it). validate.py checks the format and duplicates.
const FREE_LOG = 'data/free-log.txt';
const freeLogKey = (d, h, a, c) => [d, h, a, c].join('|');
const freeLog = (() => {
  let txt = ''; try { txt = fs.readFileSync(FREE_LOG, 'utf8'); } catch { problems.push(FREE_LOG + ' is missing'); }
  const head = [], recs = [];
  for (const l of txt.split('\n')) { if (!l.trim()) continue; if (l.startsWith('#')) { head.push(l); continue; } recs.push(l.split('|')); }
  const keys = new Set(recs.map(r => freeLogKey(r[0], r[2], r[3], r[4])));
  const add = [];
  for (const m of data) {
    if (!isFreeGame(m) || m.d >= ukToday) continue;
    const k = freeLogKey(m.d, m.h, m.a, m.c); if (keys.has(k)) continue; keys.add(k);
    const f = freeConf(m), other = realConf(m).filter(c => !f.includes(c));
    add.push([m.d, m.t, m.h, m.a, m.c, m.w ? 'y' : 'n', f.join(','), freeRoute(m), other.join(','), 'auto ' + ukToday]);
  }
  if (add.length) {
    if (CHECK) problems.push(`${FREE_LOG} is missing ${add.length} played free game(s)`);
    else fs.writeFileSync(FREE_LOG, head.concat(recs.concat(add).sort((x, y) => (x[0] + x[1]).localeCompare(y[0] + y[1])).map(r => r.join('|'))).join('\n') + '\n');
  }
  return recs.concat(add).filter(r => !/^void/.test(r[9] || ''));
})();
{
  // One short note per card, only where a channel name alone could mislead (regional channels). Nothing that repeats the badges.
  const NOTE = { 'STV': 'STV is the ITV channel in Scotland.', 'BBC Scotland': 'BBC Scotland is a Scottish channel.',
    'BBC ALBA': 'BBC ALBA is a Scottish channel.', 'BBC Alba': 'BBC ALBA is a Scottish channel.', 'S4C': 'S4C is a Welsh channel.' };
  // Eight weeks = 56 days counting today (today + 55), for the free listings, their numbers and the club rankings alike.
  const FREE_HZ = addDays(ukToday, 55);
  const list = data.filter(m => isFreeGame(m) && m.d >= ukToday && m.d <= FREE_HZ).sort(byTime);
  const cardFn = m => {
    const f = freeConf(m), notes = [...new Set(f.map(c => NOTE[c]).filter(Boolean))];
    let html = card2({ ...m, ch: f, exp: [], n: isRound(m.n) ? m.n : '' }, true);
    html = html.replace(/^<div class="m"/, `<div class="m" data-r="${freeRoute(m)}" data-d="${m.d}" data-c="${esc(m.c)}" data-b="${esc([...new Set(freeConf(m).map(FREE_FAMILY))].join('|'))}"`);
    return notes.length ? html.replace(/<\/div><\/div>$/, `<div class="fw">${notes.join(' ')}</div></div></div>`) : html;
  };
  // Next 7 days (today and the six days after), counted once per game
  const wk = list.filter(m => m.d <= addDays(ukToday, 6));
  const cnt = a => ({ tv: a.filter(m => freeRoute(m) === 'tv').length, online: a.filter(m => freeRoute(m) === 'online').length, unknown: a.filter(m => freeRoute(m) === 'unknown').length });
  const wc = cnt(wk), num = (n, w) => `${n} ${n === 1 ? w : w + 's'}`;
  const parts = [wc.tv && `${wc.tv} on TV channels`, wc.online && `${wc.online} online only`, wc.unknown && `${wc.unknown} with the channel still to be confirmed`].filter(Boolean);
  const wkTxt = wk.length ? `${wk.length} of them in the next 7 days${parts.length ? ` (${parts.join(', ')})` : ''}` : 'none in the next 7 days';
  const FFCSS = `<style>
.ffsw{display:flex;gap:6px;margin:-4px 2px 12px}.ffsw button{font:600 13px/1 Inter,'Inter FbR','Inter FbA',sans-serif;padding:7px 12px;border-radius:999px;border:1px solid var(--line2);background:#fff;color:var(--text);cursor:pointer}.ffsw button.on{background:var(--green);border-color:var(--green);color:#fff}
body.tvonly .m[data-r]:not([data-r="tv"]){display:none}.ffnone{margin:0 2px 12px;color:var(--muted);font-size:14px}
.ffn{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:0 14px;margin:22px 0 0;font-size:14px}.ffn summary{cursor:pointer;font:800 16px/1.2 Outfit,'Outfit FbR','Outfit FbA',Inter,sans-serif;padding:13px 0}.ffn[open]{padding-bottom:12px}
.ffn h3{font:700 14px/1.3 Inter,'Inter FbR','Inter FbA',sans-serif;margin:8px 0 8px}#ff8h{margin-top:22px}.ffn h4{font:700 13px/1.3 Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--muted);margin:4px 0}
.fbr{display:flex;align-items:center;gap:8px;margin:4px 0}.fbd{width:58px;flex:none;font-size:13px;color:var(--muted)}.fbt{flex:1;display:flex;height:12px;background:#eef2ec;border-radius:6px;overflow:hidden}.fbn{width:18px;text-align:right;font-weight:700}
.fbt i,.fkey i{display:inline-block;height:100%}.fkey i{width:10px;height:10px;border-radius:2px;margin:0 4px 0 8px;vertical-align:-1px}.fkey i:first-child{margin-left:0}.tv{background:#15803d}i.on{background:#86c99b}.un{background:#b8c2bb}
.fkey{font-size:12.5px;color:var(--muted);margin:8px 0 4px}.fcols{display:grid;grid-template-columns:1fr 1fr;gap:12px}.fl{list-style:none;margin:0;padding:0}.fl li{display:flex;justify-content:space-between;gap:6px;padding:3px 0;border-bottom:1px solid var(--line)}.fl b{font-weight:700}
.fnote2{font-size:12.5px;color:var(--muted);margin:10px 0 0}
.ffstats{margin-left:auto;align-self:center;color:var(--green);font-weight:700;font-size:13.5px;text-decoration:none;white-space:nowrap}.ffsw{flex-wrap:wrap}
</style>
`;
  const nTV = list.filter(m => freeRoute(m) === 'tv').length;
  const pre = list.length ? FFCSS + `<div class="ffsw" role="group" aria-label="Show"><button type="button" class="on" data-f="all" aria-pressed="true">All (<span class="ffc" data-k="all">${list.length}</span>)</button><button type="button" data-f="tv" aria-pressed="false">TV channels only (<span class="ffc" data-k="tv">${nTV}</span>)</button><a class="ffstats" href="#ffstats">View stats ↓</a></div>
@@RANKING@@<p class="ffnone" hidden>Showing games on free TV channels only. Online-only games, and any whose channel isn't confirmed yet, are hidden.</p>
` : '';
  // Free football in numbers (collapsed): 7-day bars, then competitions and broadcasters over the next eight weeks
  const days7 = [...Array(7)].map((_, i) => addDays(ukToday, i)).map(d => ({ d, ...cnt(list.filter(m => m.d === d)) }));
  const mx = Math.max(1, ...days7.map(x => x.tv + x.online + x.unknown));
  const bar = x => { const t = x.tv + x.online + x.unknown, w = v => (v / mx * 100).toFixed(1) + '%';
    return `<div class="fbr"><span class="fbd">${esc(longDate(x.d).replace(/ \w+$/, ''))}</span><span class="fbt">${x.tv ? `<i class="tv" style="width:${w(x.tv)}"></i>` : ''}${x.online ? `<i class="on" style="width:${w(x.online)}"></i>` : ''}${x.unknown ? `<i class="un" style="width:${w(x.unknown)}"></i>` : ''}</span><span class="fbn">${t}</span></div>`; };
  const tally = (arr, keyFn) => { const o = new Map(); for (const m of arr) for (const k of new Set(keyFn(m))) o.set(k, (o.get(k) || 0) + 1); return [...o].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
  const byComp = tally(list, m => [m.c]), byB = tally(list, m => freeConf(m).map(FREE_FAMILY));
  const rows = t => t.map(([k, n]) => `<li><span>${esc(k)}</span><b>${n}</b></li>`).join('');
  const logged = freeLog.length, logFrom = freeLog.map(r => r[0]).sort()[0];
  const fullDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const numbers = list.length ? `<details class="ffn" id="ffstats"><summary>Free football in numbers</summary>
<h3>Next 7 days</h3><div class="fbars" id="ffBars">${days7.map(bar).join('')}</div>
<p class="fkey"><i class="tv"></i>TV channel <i class="on"></i>Online only<span id="ffKeyUn"${days7.some(x => x.unknown) ? '' : ' hidden'}> <i class="un"></i>Channel to be confirmed</span></p>
<h3 id="ff8h">Next eight weeks: ${num(list.length, 'free game')}</h3>
<div class="fcols"><div><h4>By competition</h4><ul class="fl" id="ffComp">${rows(byComp)}</ul></div><div><h4>By broadcaster</h4><ul class="fl" id="ffB">${rows(byB)}</ul></div></div>
<p class="fnote2">Confirmed games we list. A game counts once, and once for each broadcaster showing it free.${logged ? ` We've recorded ${num(logged, 'free game')} since ${esc(fullDate(logFrom))}.` : ''}</p>
</details>
<script>(function(){
function rc(){
var now=Date.now();document.querySelectorAll('.m[data-end]').forEach(function(e){if(+e.dataset.end<now)e.remove()});
document.querySelectorAll('section.day').forEach(function(s){if(!s.querySelector('.m'))s.remove()});
var today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'}).format(new Date());
function add(d,n){return new Date(Date.parse(d+'T12:00:00Z')+n*864e5).toISOString().slice(0,10)}
function num(n,w){return n+' '+(n===1?w:w+'s')}
var M=[].slice.call(document.querySelectorAll('.m[data-r]')),end=add(today,6);
function c(a,r){return a.filter(function(m){return m.dataset.r===r}).length}
var wk=M.filter(function(m){return m.dataset.d<=end}),tv=c(wk,'tv'),on=c(wk,'online'),un=c(wk,'unknown');
var parts=[tv&&tv+' on TV channels',on&&on+' online only',un&&un+' with the channel still to be confirmed'].filter(Boolean);
var t=function(id,s){var e=document.getElementById(id);if(e)e.textContent=s};
t('ffAll',num(M.length,'confirmed game'));t('ffWk',wk.length?wk.length+' of them in the next 7 days'+(parts.length?' ('+parts.join(', ')+')':''):'none in the next 7 days');
document.querySelectorAll('.ffc').forEach(function(e){e.textContent=e.dataset.k==='tv'?c(M,'tv'):M.length});
t('ff8h','Next eight weeks: '+num(M.length,'free game'));
var days=[],mx=1;for(var i=0;i<7;i++){var d=add(today,i),a=M.filter(function(m){return m.dataset.d===d}),x={d:d,tv:c(a,'tv'),on:c(a,'online'),un:c(a,'unknown')};x.n=x.tv+x.on+x.un;mx=Math.max(mx,x.n);days.push(x)}
var w=function(v){return (v/mx*100).toFixed(1)+'%'},B=document.getElementById('ffBars');
if(B)B.innerHTML=days.map(function(x){var l=new Date(x.d+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',timeZone:'UTC'});return '<div class="fbr"><span class="fbd">'+l+'</span><span class="fbt">'+(x.tv?'<i class="tv" style="width:'+w(x.tv)+'"></i>':'')+(x.on?'<i class="on" style="width:'+w(x.on)+'"></i>':'')+(x.un?'<i class="un" style="width:'+w(x.un)+'"></i>':'')+'</span><span class="fbn">'+x.n+'</span></div>'}).join('');
var K=document.getElementById('ffKeyUn');if(K)K.hidden=!days.some(function(x){return x.un});
function tally(f){var o={};M.forEach(function(m){f(m).forEach(function(k){o[k]=(o[k]||0)+1})});return Object.keys(o).map(function(k){return[k,o[k]]}).sort(function(a,b){return b[1]-a[1]||a[0].localeCompare(b[0])})}
function esc(s){return s.replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function rows(id,t2){var e=document.getElementById(id);if(e)e.innerHTML=t2.map(function(r){return '<li><span>'+esc(r[0])+'</span><b>'+r[1]+'</b></li>'}).join('')}
rows('ffComp',tally(function(m){return[m.dataset.c]}));rows('ffB',tally(function(m){return m.dataset.b.split('|')}));
if(document.body.classList.contains('tvonly'))set('tv');
if(window.ffRankRefresh)window.ffRankRefresh();
}
var sw=document.querySelectorAll('.ffsw button'),none=document.querySelector('.ffnone');
function set(f){document.body.classList.toggle('tvonly',f==='tv');sw.forEach(function(x){var o=x.dataset.f===f;x.classList.toggle('on',o);x.setAttribute('aria-pressed',o)});document.querySelectorAll('section.day').forEach(function(s){s.hidden=f==='tv'&&!s.querySelector('.m[data-r="tv"]')});if(none)none.hidden=f!=='tv';try{localStorage.setItem('ck-free',f)}catch(e){}if(window.ffRankRefresh)window.ffRankRefresh()}
sw.forEach(function(x){x.addEventListener('click',function(){set(x.dataset.f)})});var s0='all';try{s0=localStorage.getItem('ck-free')||'all'}catch(e){}if(s0==='tv')set('tv');
rc();setInterval(rc,3e5);document.addEventListener('visibilitychange',function(){if(!document.hidden)rc()});
var vs=document.querySelector('.ffstats');function fit(){if(!vs)return;vs.hidden=false;var r=document.querySelector('.ffsw');if(vs.getBoundingClientRect().top>=r.firstElementChild.getBoundingClientRect().bottom)vs.hidden=true}fit();addEventListener('resize',fit);if(document.fonts)document.fonts.ready.then(fit);if(vs)vs.addEventListener('click',function(e){e.preventDefault();var d=document.getElementById('ffstats');d.open=true;d.scrollIntoView({behavior:'smooth',block:'start'})});
})();</script>
` : '';
  // ---- Team rankings (Free Football Index, phase 2): every team with a confirmed free game, from the same list and log ----
  const RK = (() => {
    const tm = {}, b = {};
    const team = n => { if (tm[n]) return; const k = tKit(n) || ['#255471', '#ffffff']; tm[n] = [TSHORT(n), SLUG_OF[n] || '', k[0], k[1]]; };
    const badgeOf = (c, m) => { if (!b[c]) b[c] = badges({ ...m, ch: [c], exp: [] }).replace('<span class="freetag">FREE</span>', ''); };
    const up = list.map(m => { team(m.h); team(m.a); const f = freeConf(m); f.forEach(c => badgeOf(c, m));
      return [m.d, m.t, m.h, m.a, CARD_COMP[m.c] || m.c, m.w ? 1 : 0, f, freeRoute(m), endAt(m) || 0]; });
    const hist = freeLog.map(r => { team(r[2]); team(r[3]); const f = r[6].split(',').filter(Boolean); f.forEach(c => badgeOf(c, { d: r[0], t: r[1], h: r[2], a: r[3], c: r[4] }));
      return [r[0], r[1], r[2], r[3], CARD_COMP[r[4]] || r[4], r[5] === 'y' ? 1 : 0, f, r[7]]; });
    return { up, hist, tm, b, from: freeLog.map(r => r[0]).sort()[0] || ukToday, hz: FREE_HZ };
  })();
  const rk0 = ffRank(RK, { sex: 'all', per: 'next', tv: false, q: '', all: true }, Date.now());
  const rkIcon = '<svg class="fri" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2 21V10h6v11m0 0V4h8v17m0 0v-7h6v7ZM2 21h20"/></svg>';
  const rkArrow = '<svg class="fra" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m4 7 6 6 6-6"/></svg>';
  const fromLabel = new Date(RK.from + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const ranking = !list.length && !freeLog.length ? '' : `<style>
.ffr{background:var(--surface);border:1px solid var(--line);border-radius:14px;margin:0 0 16px;overflow:hidden;container-type:inline-size}
.ffr>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:9px;padding:13px 14px;font:800 18px/1.2 Outfit,'Outfit FbR','Outfit FbA',Inter,sans-serif}.ffr>summary::-webkit-details-marker{display:none}
.ffr .fri{width:22px;height:22px;color:var(--green);flex:none}.ffr>summary small{font:700 12px/1 Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--green);background:#edf7eb;border-radius:10px;padding:4px 8px}
.ffr .fra{width:16px;height:16px;color:var(--muted);flex:none;transition:transform .15s}.ffr>summary .fra{margin-left:auto}.ffr[open]>summary .fra,.frow[open]>summary .fra{transform:rotate(180deg)}
.frsub{font-size:13px;color:var(--muted);margin:-6px 14px 11px}
.frf{display:flex;align-items:center;gap:8px;margin:0 12px 11px}.frg{display:flex;background:#edf2eb;border-radius:30px;padding:3px;flex:1 1 auto;min-width:0;max-width:300px}.frf2{display:flex;align-items:center;gap:8px;margin-left:auto;flex:none}
.frg button{flex:1;border:0;background:none;border-radius:22px;font:600 13px/1 Inter,'Inter FbR','Inter FbA',sans-serif;color:#465b4d;padding:8px 10px;cursor:pointer}.frg button[aria-pressed=true]{background:#fff;color:var(--green);box-shadow:0 1px 4px #0b412a2b}
.frsel{position:relative;display:inline-flex}.frsel select{appearance:none;-webkit-appearance:none;background:#fff;border:1px solid var(--line2);border-radius:22px;font:600 13px/1 Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--text);padding:9px 28px 9px 12px;cursor:pointer}.frsel .fra{position:absolute;right:9px;top:50%;transform:translateY(-50%);pointer-events:none;width:13px;height:13px}
.frq{width:34px;height:34px;border-radius:50%;border:1px solid var(--line2);background:#fff;display:grid;place-items:center;cursor:pointer;color:var(--green);padding:0}.frq[aria-expanded=true]{background:#e7f3e6}.frq svg{width:17px;height:17px}
.frsrch{margin:0 12px 11px}.frsrch input{width:100%;box-sizing:border-box;border:1px solid var(--line2);border-radius:9px;font:16px Inter,'Inter FbR','Inter FbA',sans-serif;padding:8px 11px;color:var(--text)}
.frh,.frow>summary{display:grid;grid-template-columns:28px minmax(0,1fr) 80px 92px 16px;gap:8px;align-items:center;padding:9px 14px}
.frh{background:#f5f8f4;border-top:1px solid var(--line);font-size:12px;font-weight:700;color:var(--muted)}.frh>:nth-child(1),.frh>:nth-child(3),.frp,.frn{text-align:center;justify-content:center}.frh>:nth-child(4),.frw{text-align:right}
.frow{border-top:1px solid var(--line)}.frow>summary{list-style:none;cursor:pointer;min-height:36px;font-size:15px}.frow>summary::-webkit-details-marker{display:none}.frow>summary:hover,.frow[open]>summary{background:#f1f8ee}
.frp{font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}.fr1{color:var(--green);font-weight:700}
.frc{display:flex;align-items:center;gap:9px;min-width:0;font-weight:700}.frc>span{min-width:0;overflow-wrap:anywhere}.frc small,.frw small{display:block;font-size:12px;font-weight:400;color:var(--muted);margin-top:1px}
.frk{width:22px;height:22px;flex:none;filter:drop-shadow(0 1px 1px #0b25221f)}
.frn{display:flex;align-items:center;gap:8px;font:800 17px/1 Outfit,'Outfit FbR','Outfit FbA',Inter,sans-serif;color:var(--green)}.frb{height:6px;width:40px;background:#e3eee3;border-radius:6px;overflow:hidden}.frb i{display:block;height:100%;background:#239051;border-radius:6px}
.frw{font-size:14px;font-variant-numeric:tabular-nums}
.frd{background:#f6faf4;border-top:1px solid #dbebda;padding:2px 14px 11px 50px;font-size:13px}.fre{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:8px 0}.fre+.fre{border-top:1px solid #dce9d9}.fre>div:first-child>span{display:block;color:var(--muted)}.fre>div:first-child{min-width:0;flex:1 1 auto}.fre .ch{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:4px;flex:0 1 auto;max-width:58%}.fre .b{white-space:nowrap;margin:0}
.frl{display:inline-block;margin-top:6px;color:var(--green);font-weight:700;text-decoration:none}
.frmore{display:block;width:100%;border:0;border-top:1px solid var(--line);background:none;padding:11px;font:700 14px/1.2 Inter,'Inter FbR','Inter FbA',sans-serif;color:var(--green);cursor:pointer}
.frft{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 10px;border-top:1px solid var(--line);padding:9px 14px;font-size:12px;color:var(--muted)}
.frhow>summary{cursor:pointer;color:var(--green);font-weight:700;list-style:none}.frhow>summary::-webkit-details-marker{display:none}.frhow[open]{flex-basis:100%}.frhow p{margin:6px 0 2px;font-size:13px;line-height:1.45}
.frempty{padding:18px 14px;text-align:center;font-size:14px;margin:0;border-top:1px solid var(--line)}.frreset{border:0;background:none;color:var(--green);font-weight:700;cursor:pointer;padding:0;font-size:14px}
@container (max-width:560px){.frf{gap:6px;margin-inline:10px}.frf2{gap:6px}.frg button{padding:8px 6px}.frsel select{padding-left:10px;padding-right:24px}.frh,.frow>summary{grid-template-columns:22px minmax(0,1fr) 44px 74px 14px;gap:6px;padding-inline:11px}.frb{display:none}.frd{padding-left:39px}.frw{font-size:13px}}
@container (max-width:340px){.frf{flex-wrap:wrap}.frg{flex-basis:100%;max-width:none}.frf2{margin-left:0;flex:1}.frsel{flex:1}.frsel select{width:100%}}
@container (max-width:370px){.frh,.frow>summary{grid-template-columns:18px minmax(0,1fr) 34px 66px 12px;gap:5px;padding-inline:8px}.frc{gap:6px;font-size:14px}.frk{width:18px;height:18px}.frd{padding-left:12px}.frg button{padding:8px 6px}.frh{font-size:11px}}
</style>
<details class="ffr" id="ffrank"><summary>${rkIcon}Team rankings <small id="ffrBadge">${rk0.badge}</small>${rkArrow}</summary>
<p class="frsub" id="ffrSub">${esc(rk0.sub)}</p>
<div class="frf" id="ffrCtl" hidden><div class="frg" role="group" aria-label="Rank teams"><button type="button" data-rs="all" aria-pressed="true">All</button><button type="button" data-rs="m" aria-pressed="false">Men</button><button type="button" data-rs="w" aria-pressed="false">Women</button></div>
<div class="frf2"><label class="frsel"><select id="ffrPer" aria-label="Ranking period"><option value="next">Next 8 weeks</option><option value="week">Next 7 days</option><option value="past">Since ${esc(fromLabel)}</option></select>${rkArrow}</label>
<button type="button" class="frq" id="ffrFind" aria-label="Find a team" aria-expanded="false" aria-controls="ffrSearch"><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/></svg></button></div></div>
<div class="frsrch" id="ffrSearch" hidden><input id="ffrQ" type="search" aria-label="Search teams" placeholder="Find a team" autocomplete="off"></div>
<div class="frh" aria-hidden="true"><span>#</span><span>Team</span><span>Games</span><span id="ffrHead">${rk0.head}</span><span></span></div>
<div id="ffrRows">${rk0.rows}</div>
<button type="button" class="frmore" id="ffrMore" hidden></button>
<div class="frft"><span id="ffrTotal" role="status">${esc(rk0.total)}</span><details class="frhow"><summary>How we count</summary><p>Each game with a confirmed free UK option counts once for each team, however many channels show it. Expected broadcasts don't count. Men's and women's teams are ranked separately. National and youth international teams are included. Teams on the same total share a place and are listed alphabetically. "TV channels only" leaves out stream-only games and games whose free channel isn't named yet. "Since ${esc(fromLabel)}" uses our record of free games played, which starts on ${esc(new Date(RK.from + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))}. The All, Men and Women buttons and the period choice change only these rankings.</p></details></div>
</details>
<script>${FFRANK_SRC.replace(/^\s*\/\/.*\n/gm, '').replace(/<\//g, '<\\/')}
(function(){try{
var D=${JSON.stringify(RK).replace(/</g, '\\u003c')};
function $(i){return document.getElementById(i)}
var P=$('ffrank'),R=$('ffrRows'),Q=$('ffrQ'),S=$('ffrSearch'),F=$('ffrFind'),M=$('ffrMore'),last=null,st={sex:'all',per:'next',tv:false,q:'',all:false},sent={};
function ev(n,once){if(once){if(sent[n])return;sent[n]=1}try{if(window.goatcounter&&window.goatcounter.count)window.goatcounter.count({path:'tap-'+n,title:n,event:true})}catch(_){}}
function render(){st.tv=document.body.classList.contains('tvonly');var o=ffRank(D,st,Date.now());
$('ffrBadge').textContent=o.badge;$('ffrSub').textContent=o.sub;$('ffrHead').textContent=o.head;$('ffrTotal').textContent=o.total;M.hidden=!o.more;M.textContent=o.moreTxt;
if(o.rows!==last){var op=R.querySelector('details[open]'),k=op&&op.getAttribute('data-k');R.innerHTML=o.rows;last=o.rows;if(k){[].forEach.call(R.querySelectorAll('details.frow'),function(d){if(d.getAttribute('data-k')===k)d.open=true})}}}
window.ffRankRefresh=function(){try{render()}catch(_){}};
P.addEventListener('toggle',function(e){if(e.target===P&&P.open)ev('free-rank-open',1)});
R.addEventListener('toggle',function(e){var d=e.target;if(!d.classList||!d.classList.contains('frow')||!d.open)return;[].forEach.call(R.querySelectorAll('details.frow[open]'),function(x){if(x!==d)x.open=false});ev('free-rank-club',1)},true);
[].forEach.call(document.querySelectorAll('[data-rs]'),function(b){b.addEventListener('click',function(){st.sex=b.getAttribute('data-rs');st.all=false;[].forEach.call(document.querySelectorAll('[data-rs]'),function(x){x.setAttribute('aria-pressed',String(x===b))});render();ev('free-rank-'+(st.sex==='m'?'men':st.sex==='w'?'women':'all'))})});
$('ffrPer').addEventListener('change',function(e){st.per=e.target.value;st.all=false;render();ev('free-rank-period-'+st.per)});
F.addEventListener('click',function(){var o=S.hidden;S.hidden=!o;F.setAttribute('aria-expanded',String(o));if(o){Q.focus()}else{Q.value='';st.q='';render()}});
Q.addEventListener('input',function(){st.q=Q.value;render();ev('free-rank-search',1)});
Q.addEventListener('keydown',function(e){if(e.key==='Escape'){F.click();F.focus()}});
M.addEventListener('click',function(){st.all=!st.all;render();if(st.all)ev('free-rank-show-all',1);else P.scrollIntoView({block:'start'})});
R.addEventListener('click',function(e){if(!e.target.closest('.frreset'))return;st={sex:'all',per:'next',tv:st.tv,q:'',all:false};Q.value='';$('ffrPer').value='next';[].forEach.call(document.querySelectorAll('[data-rs]'),function(x){x.setAttribute('aria-pressed',String(x.getAttribute('data-rs')==='all'))});render()});
document.querySelector('.frhow').addEventListener('toggle',function(e){if(e.target.open)ev('free-rank-how',1)});
render();$('ffrCtl').hidden=false;
}catch(e){/* the rankings stay as built; the fixture guide is unaffected */}})();</script>
`;
  extraPages.push({ slug: FREEPG, crumb: 'Free football on TV', h1: 'Free football on TV', list, showComp: true, cardFn, pre: pre.replace('@@RANKING@@', () => ranking),
    title: 'Free football on TV & online: BBC, ITV and STV | Couch Kick-Off',
    desc: `Live football you can watch in the UK without a subscription, on the BBC, ITV, STV, Channel 4 and free official streams. Confirmed games only, updated daily.`,
    lead: list.length ? `Live games you can watch without a subscription over the next eight weeks, on TV or free streaming. <span id="ffAll">${num(list.length, 'confirmed game')}</span>, <span id="ffWk">${wkTxt}</span>.`
      : 'Live games you can watch without a subscription, on TV or free streaming.',
    empty: '<p class="empty">No free live games are confirmed for the next eight weeks yet. Free channels often announce their picks only a week or two ahead, so check back soon.</p>',
    extra: numbers + `<section class="fx"><h2>What counts as free</h2><ul>
<li><b>No subscription:</b> BBC, ITV, STV, S4C, Channel 4 and Channel 5, plus their free apps (BBC iPlayer, ITVX, STV Player) and official YouTube streams.</li>
<li><b>TV Licence:</b> in the UK you need one to watch any live TV, including live streams on any app or website, and to use BBC iPlayer.</li>
<li><b>Confirmed only:</b> games a free channel is expected to show, but hasn't confirmed, appear on the main list and team pages with an Expected tag.</li></ul>
<h2>Where free football usually turns up</h2><ul>
<li>Friday night Bundesliga on BBC iPlayer.</li>
<li>Scottish league games on BBC Scotland and BBC ALBA.</li>
<li>Selected Carabao Cup, FA Cup and EFL games on ITV and the BBC.</li>
<li>England on ITV, Wales on BBC and S4C, in qualifiers and the Nations League.</li>
<li>Women's Super League games on the BBC and the WSL YouTube channel, and Women's FA Cup ties on Channel 4.</li></ul></section>
` });
}
// ---- Premier League TV table (/premier-league-tv-table/): clubs ranked by games live on UK TV this season ----
// Games before our own data starts come from data/pl-tv-history-2026-27.txt (official PL selections, checked by hand, never edited by the routines).
// Only rounds where every TV pick is announced are counted: the table stops before the first Premier League game still to be picked.
const TVTABLE = 'premier-league-tv-table';
{
  const SHORTP = new Function(src.slice(src.indexOf('const SHORTN='), src.indexOf('const teamHTML=')) + ' return short;')();
  const { rows, games } = plTv();
  const first = games.map(m => m.d).sort()[0], last = games.map(m => m.d).sort().pop(), same = rows.every(o => o.g === rows[0].g);
  const fmt = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const tr = rows.map((o, i) => { const c = tColour(o.t) || '#334155', pc = Math.round(o.tv / o.g * 100);
    return `<tr><td class="n">${i + 1}</td><td>${SLUG_OF[o.t] ? `<a class="tl" href="/${SLUG_OF[o.t]}/" style="color:${c};font-weight:800">` : `<span style="color:${c};font-weight:800">`}${esc(SHORTP(o.t))}${SLUG_OF[o.t] ? '</a>' : '</span>'}<div class="bar"><i style="width:${pc}%;background:${c}"></i></div></td><td class="v"><b>${o.tv}</b><span>/${o.g}</span></td><td class="v">${o.Sky}</td><td class="v">${o.TNT}</td></tr>`; }).join('');
  const top = rows[0], bot = rows[rows.length - 1];
  // Home and away: televised games as a share of each club's home and away fixtures in the same window. Sortable in the browser.
  const pct = (a, n) => n ? Math.round(a / n * 100) : 0, nm = o => esc(SHORTP(o.t));
  // Biggest gap in percentage points between home and away coverage (exact fractions, so ties are real ties).
  const gap = o => Math.abs(o.htv * o.ag - o.atv * o.hg) / (o.hg * o.ag);
  const big = Math.max(...rows.map(gap)), gapC = rows.filter(o => Math.abs(gap(o) - big) < 1e-9);
  const allAway = rows.filter(o => o.ag && o.atv === o.ag), allHome = rows.filter(o => o.hg && o.htv === o.hg);
  const list2 = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
  const ha = o => `${o.htv} of ${o.hg} home games on TV but ${o.atv} of ${o.ag} away`;
  const pp = `${Math.round(big * 100)} percentage points`;
  let finding = !gapC.length || !big ? '' : gapC.length === 1 ? `${nm(gapC[0])} have the biggest home and away gap: ${ha(gapC[0])} (${pp}).`
    : `${list2(gapC.map(nm))} share the biggest home and away gap, ${pp}: ${list2(gapC.map(o => `${nm(o)} (${o.htv} of ${o.hg} at home, ${o.atv} of ${o.ag} away)`))}.`;
  if (allAway.length) finding += ` Every away game has been picked for ${list2(allAway.map(o => `${nm(o)} (${o.atv} of ${o.ag})`))}.`;
  if (allHome.length) finding += ` Every home game has been picked for ${list2(allHome.map(o => `${nm(o)} (${o.htv} of ${o.hg})`))}.`;
  const haRows = rows.slice().sort((x, y) => y.atv / y.ag - x.atv / x.ag || y.htv / y.hg - x.htv / x.hg || SHORTP(x.t).localeCompare(SHORTP(y.t)))
    .map(o => { const c = tColour(o.t) || '#334155';
      return `<tr data-h="${(o.htv / o.hg).toFixed(4)}" data-a="${(o.atv / o.ag).toFixed(4)}"><td>${SLUG_OF[o.t] ? `<a class="tl" href="/${SLUG_OF[o.t]}/" style="color:${c};font-weight:800">${nm(o)}</a>` : `<span style="color:${c};font-weight:800">${nm(o)}</span>`}</td><td class="v">${o.htv}/${o.hg} <small>${pct(o.htv, o.hg)}%</small></td><td class="v">${o.atv}/${o.ag} <small>${pct(o.atv, o.ag)}%</small></td></tr>`; }).join('');
  const homeAway = `<h2 class="hah" id="home-away">Home and away TV coverage</h2>
<p class="fnote haf">${finding}</p>
<div class="hasort" role="group" aria-label="Sort by"><span>Sort by</span><button type="button" data-s="a" class="on" aria-pressed="true">Away %</button><button type="button" data-s="h" aria-pressed="false">Home %</button></div>
<table class="pt ha"><thead><tr><th>Club</th><th>Home on TV</th><th>Away on TV</th></tr></thead><tbody>${haRows}</tbody></table>
<p class="fnote">Live UK TV games as a share of each club's home and away Premier League fixtures from ${fmt(first)} to ${fmt(last)}, including future games already confirmed for TV.</p>
<style>.hah{font:800 19px/1.2 Outfit,'Outfit FbR','Outfit FbA',Inter,sans-serif;margin:22px 0 6px}.haf{margin:0 0 10px}.hasort{display:flex;gap:6px;align-items:center;margin:0 0 8px;font-size:13px;color:var(--muted)}.hasort button{font:600 13px/1 Inter,'Inter FbR','Inter FbA',sans-serif;padding:6px 11px;border-radius:999px;border:1px solid var(--line2);background:#fff;color:var(--text);cursor:pointer}.hasort button.on{background:var(--green);border-color:var(--green);color:#fff}.pt.ha td.v{white-space:nowrap;font-weight:700}.pt.ha td.v small{font-weight:500;color:var(--muted)}.pt.ha th:first-child{text-align:left}.pt.ha th:nth-child(n+2),.pt.ha td.v{text-align:right}</style>
<script>(function(){var tb=document.querySelector('.pt.ha tbody'),bs=document.querySelectorAll('.hasort button');bs.forEach(function(b){b.addEventListener('click',function(){var k=b.dataset.s,o=k==='a'?'h':'a';[].slice.call(tb.rows).sort(function(x,y){return y.dataset[k]-x.dataset[k]||y.dataset[o]-x.dataset[o]||x.textContent.localeCompare(y.textContent)}).forEach(function(r){tb.appendChild(r)});bs.forEach(function(x){var on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-pressed',on)})})})})();</script>
`;
  if (rows.length) extraPages.push({ slug: TVTABLE, crumb: 'Premier League TV table', h1: 'Premier League TV\u00a0table', h1c: 'Premier League', list: [], showComp: false,
    title: `Most televised Premier League teams 2026/27: the TV table | Couch Kick-Off`,
    desc: `Which Premier League clubs are on UK TV most this season? Every club's Sky Sports and TNT Sports picks, ranked. Updated daily.`,
    lead: `Which clubs are on UK TV most this season: ${same ? `${rows[0].g} games each` : 'every game'}, from ${fmt(first)} to ${fmt(last)}, with every TV pick announced.`,
    empty: `<table class="pt"><thead><tr><th></th><th>Club</th><th>On TV</th><th>Sky</th><th>TNT</th></tr></thead><tbody>${tr}</tbody></table>
<p class="fnote">The rest are Saturday 3pm kick-offs, which can't be shown live in the UK. Built from the Premier League's official TV selections and our daily-checked listings, so it grows as new picks are announced.</p>
${homeAway}` });
}
// ---- Latest Premier League TV picks (/premier-league-tv-picks/) ----
// data/pl-picks.json records the UK date each PL game was first listed with a confirmed broadcaster ("-" = before our history).
// Started by tools/picks_backfill.mjs; each build adds newly picked games with today's date.
const PICKSPG = 'premier-league-tv-picks';
{
  let picks = {}; try { picks = JSON.parse(fs.readFileSync('data/pl-picks.json', 'utf8')); } catch { problems.push('data/pl-picks.json is missing'); }
  const conf = m => m.ch.filter(c => c !== 'Not on UK TV' && c !== 'TV pick TBC' && !m.exp.includes(c));
  const pl = data.filter(m => m.c === 'Premier League' && m.a && m.d !== 'TBC');
  let added = 0;
  for (const m of pl) { const k = m.h + '|' + m.a; if (!picks[k] && conf(m).length) { picks[k] = ukToday; added++; } }
  if (added && !CHECK) fs.writeFileSync('data/pl-picks.json', JSON.stringify(Object.fromEntries(Object.entries(picks).sort())).replace(/,"/g, ',\n"') + '\n');
  const dated = Object.values(picks).filter(d => d !== '-').sort(), latest = dated[dated.length - 1];
  const from = latest ? new Date(Date.parse(latest + 'T12:00:00Z') - 30 * 864e5).toISOString().slice(0, 10) : '9999';
  const recent = pl.filter(m => { const d = picks[m.h + '|' + m.a]; return d && d !== '-' && d >= from && m.d >= ukToday; });
  const undecided = pl.filter(m => !conf(m).length && !m.ch.includes('Not on UK TV')).map(m => m.d).sort()[0];
  const lastSet = undecided && pl.filter(m => m.d < undecided).map(m => m.d).sort().pop();
  const groups = [...new Set(recent.map(m => picks[m.h + '|' + m.a]))].sort().reverse();
  let body = '';
  for (const g of groups) {
    const l = recent.filter(m => picks[m.h + '|' + m.a] === g).sort((x, y) => (x.d + x.t).localeCompare(y.d + y.t));
    body += `<section class="day"><div class="dayhead"><h2>New ${esc(shortDay(g))}: ${l.length} ${l.length === 1 ? 'game' : 'games'}</h2></div>` + l.map(m => card(m, null)).join('') + '</section>';
  }
  if (!body) body = '<p class="fnote">No new Premier League TV picks in the last few weeks. New picks appear here as soon as they are announced.</p>';
  const n = recent.length, latestTxt = latest ? shortDay(latest) : '';
  extraPages.push({ slug: PICKSPG, crumb: 'Premier League TV picks', h1: 'Premier League TV\u00a0picks', h1c: 'Premier League', list: [], showComp: false,
    title: 'Premier League TV picks: latest Sky Sports and TNT Sports selections | Couch Kick-Off',
    desc: `The newest Premier League games picked for live UK TV on Sky Sports and TNT Sports. Checked every morning.`,
    lead: `${n ? `${n} upcoming ${n === 1 ? 'game' : 'games'} recently picked for live UK TV, newest first.` : 'The newest Premier League games picked for live UK TV.'}${lastSet ? ` TV picks are set for every game up to ${esc(shortDay(lastSet))}; games from ${esc(shortDay(undecided))} haven't been picked yet.` : ''}`,
    empty: body + `<p class="fnote tvt"><a href="/premier-league-on-tv/">See every Premier League game on TV →</a><br><a href="/premier-league-tv-table/">Which clubs are on TV most? The TV table →</a></p>
` });
}
for (const pg of extraPages) {
  const html = listPage(pg);
  if (!html.includes('1c6cd6949d724fe697ffd4b014f24d91')) problems.push(`${pg.slug}/index.html is missing its analytics snippet`);
  if (!CHECK) fs.mkdirSync(pg.slug, { recursive: true });
  out(`${pg.slug}/index.html`, html);
  urls.push(`${SITE}/${pg.slug}/`);
}
// data/matchday-checks.txt: an entry for today or later that breaks a rule fails the build check (the daily run then
// removes it). It is never shown either way.
for (const m of CHECKS) if (!(m.d < ukToday)) { const p = checkProblem(m); if (p) problems.push(`data/matchday-checks.txt: ${m.line}: ${p}`); }
if (TEAMS.length < 40) problems.push(`only ${TEAMS.length} team pages (expected about 55); the fixture data may be damaged`);
// Plain-text "On UK TV today" summary on the main page (between the TODAYTV markers), so search engines
// and AI answers can read today's televised games without running the page's script.
const womens = c => /WSL|Women/.test(c);
const tvList = d => data.filter(m => m.d === d && m.t !== 'TBC' && m.a && isTV(m) && !womens(m.c)).sort((x, y) => x.t.localeCompare(y.t));
const fullDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const chanNames = m => { const c = m.ch.filter(x => x !== 'NOW' && x !== 'HBO Max'); return (c.length ? c : m.ch).map(x => m.exp.includes(x) ? `${x} (expected)` : x).join(', '); };
let sumDay = ukToday, sumList = tvList(ukToday), sumHead = 'On UK TV today';
if (!sumList.length) { const nd = [...new Set(data.filter(m => m.d > ukToday && m.d !== 'TBC').map(m => m.d))].sort().find(d => tvList(d).length); if (nd) { sumDay = nd; sumList = tvList(nd); sumHead = 'Next football on UK TV'; } }
const sumHTML = `<h3 id="today">${sumHead}</h3>\n  <p>${esc(fullDate(sumDay))}${sumHead === 'On UK TV today' ? '' : ' (no televised games today)'}. ${sumList.length} televised ${sumList.length === 1 ? 'match' : 'matches'}, kick-off times UK time:</p>\n  <ul class="todaylist">\n` +
  sumList.map(m => `    <li><b>${m.t}</b> ${esc(m.h)} v ${esc(m.a)} (${esc(m.c)}): ${esc(chanNames(m))}</li>`).join('\n') + '\n  </ul>';
const TA = '<!-- TODAYTV -->', TB = '<!-- /TODAYTV -->';
const ti = src.indexOf(TA), tj = src.indexOf(TB);
if (ti < 0 || tj < 0) throw new Error('TODAYTV markers missing from index.html');
src = src.slice(0, ti + TA.length) + '\n  ' + sumHTML + '\n  ' + src.slice(tj);

// Team page links on the main page, between the TEAMPAGES markers
const links = LEAGUES.map(lg => `<p class="teamlinks"><b>${lg}:</b> ` + TEAMS.filter(([t]) => LEAGUE_OF[t] === lg).map(([t, sl]) => `<a href="/${sl}/">${esc(t)}</a>`).join(' · ') + '</p>').join('\n  ');
const A = '<!-- TEAMPAGES -->', B = '<!-- /TEAMPAGES -->';
const i = src.indexOf(A), j = src.indexOf(B);
if (i < 0 || j < 0) throw new Error('TEAMPAGES markers missing from index.html');
const compLinks = `<p class="teamlinks"><a href="/${WEEKEND}/">Football on TV this weekend</a> · <a href="/${FREEPG}/">Free football on TV</a> · <a href="/${WOMENPG}/">Women's football on TV</a> · ` + COMPS.map(c => `<a href="/${compSlug(c)}/">${esc(c)} on TV</a>`).join(' · ') + ' · <a href="/premier-league-tv-table/">Premier League TV table</a> · <a href="/premier-league-tv-picks/">Latest Premier League TV picks</a></p>';

// ---- "Confirmed TV picks so far" (About section), written from the fixture data on every build ----
// Status of each fixture: confirmed (at least one channel without "?"), resolved but not televised ("Not on UK TV"),
// or unresolved (Expected only, or "TV pick TBC"). A fixture counts once however many broadcasters it has.
// Only rights notes are written by hand (no dates or counts), so the block can't go stale. Review the notes each summer.
const PICK_ORDER = ['Premier League', 'Championship', 'League One', 'League Two', 'EFL Trophy', 'FA Cup', 'Carabao Cup',
  'Scottish Premiership', 'Scottish Cup', 'Champions League', 'Europa League', 'Conference League', 'LaLiga', 'Copa del Rey',
  'Serie A', 'Bundesliga', "Women's Super League", "Women's Champions League", "Women's FA Cup"];
const PICK_NOTE = {
  'Premier League': 'Sky Sports and TNT Sports.',
  'Championship': 'Sky Sports, with selected games on ITV. Every midweek and Bank Holiday game is live, most on Sky Sports+.',
  'League One': 'Sky Sports.', 'League Two': 'Sky Sports.', 'EFL Trophy': 'Sky Sports+.',
  'FA Cup': 'TNT Sports and the BBC.', 'Carabao Cup': 'Sky Sports, with selected games on ITV.',
  'Scottish Premiership': 'Sky Sports and Premier Sports.', 'Scottish Cup': 'BBC Scotland and Premier Sports.',
  'Champions League': 'TNT Sports. Prime Video takes one Tuesday game each week.', 'Europa League': 'TNT Sports and HBO Max.',
  'Conference League': 'HBO Max, some also on TNT Sports.',
  'LaLiga': "Premier Sports, one game a week on Disney+. Saturday 3:15pm games can't be shown live.", 'Copa del Rey': 'Premier Sports.',
  'Serie A': "DAZN, a few on TNT Sports and BBC ALBA. Saturday games in the 2:45pm to 5:15pm blackout can't be shown live.",
  'Bundesliga': 'Fridays free on BBC iPlayer, Saturday 5:30pm on Sky Sports, Sundays on Prime Video pay-per-view. Saturday 2:30pm games have no UK broadcaster.',
  "Women's Super League": 'Sky Sports, the BBC and the WSL YouTube channel.',
  "Women's Champions League": 'Disney+, selected matches free on the BBC.', "Women's FA Cup": 'TNT Sports and Channel 4.' };
const PICK_CUPS = new Set(['FA Cup', 'Carabao Cup', 'EFL Trophy', 'Scottish Cup', 'Copa del Rey', "Women's FA Cup", 'Premier Sports Cup']);
function picksBlock(data, today) {
  const dayN = d => Date.parse(d + 'T12:00:00Z') / 864e5;
  const horizon = addDays(today, 112);
  const fd = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const rng = (a, b) => a === b ? fd(a) : (a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)} to ${fd(b)}` : `${fd(a)} to ${fd(b)}`);
  const WORD = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const big = n => n < WORD.length ? WORD[n] : String(n);
  const pl = (n, w) => n === 1 ? w : w + 's';
  const yr = +today.slice(0, 4), seasonEnd = (+today.slice(5, 7) >= 7 ? yr + 1 : yr) + '-05-01';
  // A streaming route (NOW for Sky, ITVX for ITV, STV Player, BBC iPlayer, Premier Sports Player) never confirms a game on its own
  // when its parent broadcaster is only Expected for that game: "Sky Sports+?,NOW" stays unconfirmed.
  const status = m => m.ch.includes('Not on UK TV') ? 'notv' : realConf(m).length ? 'conf' : 'und';
  const byC = new Map(), allLast = new Map(), seen = new Set();
  for (const m of data) {
    if (!m.a || m.d === 'TBC' || m.d < today) continue;
    const k = m.d + '|' + m.h + '|' + m.a + '|' + m.c; if (seen.has(k)) continue; seen.add(k);
    if (!allLast.has(m.c) || m.d > allLast.get(m.c)) allLast.set(m.c, m.d);
    if (m.d > horizon) continue;
    if (!byC.has(m.c)) byC.set(m.c, []);
    byC.get(m.c).push({ d: m.d, s: status(m), all: m.ch.includes('Not on UK TV') || m.ch.includes('TV pick TBC') });
  }
  const comps = [...byC.keys()].filter(c => PICK_ORDER.includes(c) && byC.get(c).some(x => x.s === 'conf'))
    .sort((a, b) => ((PICK_ORDER.indexOf(a) + 1) || 99) - ((PICK_ORDER.indexOf(b) + 1) || 99) || a.localeCompare(b));
  const items = [];
  for (const c of comps) {
    const v = byC.get(c).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
    const unit = PICK_CUPS.has(c) ? 'tie' : 'game';
    const full = allLast.get(c) >= seasonEnd && v.some(x => x.s !== 'conf');
    // Complete dataset: the competition lists games that aren't televised too (TV pick TBC / Not on UK TV), so a date claim covers every fixture.
    // Partial dataset: only televised games are listed, so more could still be added.
    const complete = v.some(x => x.all);
    // The run of televised or undecided games, ending at a gap of more than four weeks (so a final listed months ahead can't stretch it)
    const tv = v.filter(x => x.s !== 'notv');
    let runEnd = tv[0].d; for (const x of tv.slice(1)) { if (dayN(x.d) - dayN(runEnd) > 28) break; runEnd = x.d; }
    const win = v.filter(x => x.d <= runEnd);
    const firstUnd = win.find(x => x.s === 'und');
    const nConf = win.filter(x => x.s === 'conf').length, nUnd = win.filter(x => x.s === 'und').length;
    if (!nConf) continue; // nothing confirmed in the next run of games (e.g. only a later fixture is confirmed)
    // Complete through a date only if every fixture on that date and every earlier date is resolved
    const before = firstUnd ? win.filter(x => x.d < firstUnd.d) : win;
    const completeEnd = before.some(x => x.s === 'conf') ? before[before.length - 1].d : null;
    let txt;
    const upTo = d => complete ? `TV selections confirmed through ${fd(d)}.` : `Confirmed TV games listed up to ${fd(d)}.`;
    if (!firstUnd) txt = win[0].d === runEnd ? `${nConf} ${pl(nConf, unit)} confirmed for ${fd(runEnd)}.` : upTo(runEnd);
    else if (completeEnd && (full || !win.some(x => x.s === 'conf' && x.d > firstUnd.d))) txt = upTo(completeEnd);
    else if (dayN(runEnd) - dayN(win[0].d) <= 7) txt = `${nConf} of ${win.length} ${pl(win.length, unit)} confirmed for ${rng(win[0].d, runEnd)}.`;
    else txt = `${nConf} confirmed TV ${pl(nConf, unit)} ${complete ? 'through' : 'listed up to'} ${fd(runEnd)}. ${big(nUnd)} awaiting confirmation.`;
    if (full) txt += ' Full season listed.';
    if (PICK_NOTE[c]) txt += ' ' + PICK_NOTE[c];
    items.push({ c, txt, nConf, nUnd });
  }
  const html = `  <p>Broadcasters pick games in batches, usually a few weeks ahead. Confirmed TV selections as of ${longDate(today)}, checked every morning. Where the full season is listed, later games show their date and await a TV pick.</p>\n  <ul>\n` +
    items.map(x => `    <li><b>${esc(x.c)}:</b> ${esc(x.txt)}</li>`).join('\n') +
    `\n  </ul>\n`;
  return { html, items };
}
// Sanity checks before the block replaces the old one; if any fail, keep the committed block and warn.
function picksValid({ html, items }) {
  const bad = [];
  if (items.length < 5) bad.push(`only ${items.length} competitions`);
  if (!items.some(x => x.c === 'Premier League')) bad.push('Premier League missing');
  for (const x of items) {
    if (!(Number.isInteger(x.nConf) && x.nConf > 0 && Number.isInteger(x.nUnd) && x.nUnd >= 0)) bad.push(`bad counts for ${x.c}`);
    if (!/^[A-Z0-9][^<>]*\.$/.test(x.txt)) bad.push(`bad wording for ${x.c}`);
  }
  if (/undefined|NaN|Invalid Date|null/.test(html)) bad.push('undefined, NaN or invalid date in output');
  return bad;
}
let mainHTML = src.slice(0, i + A.length) + '\n  <h3>This weekend and competitions</h3>\n  ' + compLinks + '\n  <h3>Team pages</h3>\n  ' + links + '\n  ' + src.slice(j);
// Build fingerprint: a hash of the page with the daily data stripped out. The page's swipe refresh compares it:
// same fingerprint = only the TV data changed, so it updates in place; different = the design or code changed, so it reloads.
const codeOnly = mainHTML
  .replace(/<meta name="ck-build" content="[^"]*">/, '')
  .replace(/const UPDATED = \{.*?\};\n/s, '')
  .replace(/const AUDITS = [\s\S]*?(?=const RAW = `)/, '')
  .replace(/const RAW = `[\s\S]*?`;/, '')
  .replace(/const VENUES = \{[\s\S]*?\n\};/, '')
  .replace(/const KIT=\{.*?\};/, '')
  .replace(/const GROUNDS=\{.*?\};/, '')
  .replace(/<footer>[\s\S]*?<\/footer>/, '');
const fp = createHash('sha1').update(codeOnly).digest('hex').slice(0, 12);
if (!/<meta name="ck-build" content="[^"]*">/.test(mainHTML)) throw new Error('ck-build meta missing from index.html');
mainHTML = mainHTML.replace(/<meta name="ck-build" content="[^"]*">/, `<meta name="ck-build" content="${fp}">`);
{
  const pk = picksBlock(data, ukToday), bad = picksValid(pk);
  const re = /(<!--picks:start-->\n)[\s\S]*?(  <!--picks:end-->)/;
  if (!re.test(mainHTML)) throw new Error('picks markers missing from index.html');
  if (bad.length) console.warn('WARNING: Confirmed TV picks block not updated (kept the previous one): ' + bad.join('; '));
  else mainHTML = mainHTML.replace(re, (_, s, e) => s + pk.html + e);
}
// ---- /about/: About and features page (template tools/about.html, demo cards tools/aboutdemo.js, page script tools/aboutui.js) ----
// The "Try the guide" demo is filled each morning from the real listings: a mix of free and subscription games, plus a
// women's game when there is one. Nothing here needs updating by hand.
{
  const ABOUT = 'about';
  const aboutDemo = new Function(fs.readFileSync('tools/aboutdemo.js', 'utf8') + '; return aboutDemo;')();
  const GROUPS = new Function('freeConf', 'isFav', 'isFavComp', cut('const GROUPS = [', '\nconst CH_NAMES') + '; return GROUPS;')(freeConf, () => false, () => false);
  const now = Date.now(), from = addDays(ukToday, 1), until = addDays(ukToday, 14);
  const PRI = ['Premier League', 'Champions League', 'FA Cup', 'Carabao Cup', 'Championship', 'Scottish Premiership', "Women's Super League",
    'Europa League', 'Bundesliga', 'LaLiga', 'Serie A', 'Conference League', 'Scottish Cup', "Women's Champions League", "Women's FA Cup"];
  const pri = m => { const i = PRI.indexOf(m.c); return i < 0 ? 99 : i; };
  // from tomorrow, so no demo game has finished before the next morning's build
  const pool = data.filter(m => m.a && m.t !== 'TBC' && m.d !== 'TBC' && m.d >= from && m.d <= until && !/\(W\)/.test(m.h + m.a)
    && realConf(m).length && !m.exp.length && (endAt(m) || 0) > now)
    .sort((x, y) => pri(x) - pri(y) || (x.d + x.t).localeCompare(y.d + y.t));
  const isFreeG = m => freeConf(m).length > 0, pick = [], uses = {};
  const grpOf = m => GROUPS.filter((g, i) => i > 2 && g[1]({ ...m, ch: realConf(m) })).map(g => g[0]);
  const add = m => { if (!m || pick.includes(m) || pick.length >= 6 || (uses[m.h] || 0) + (uses[m.a] || 0) > 1) return false; pick.push(m); uses[m.h] = (uses[m.h] || 0) + 1; uses[m.a] = (uses[m.a] || 0) + 1; return true; };
  // the candidate that brings the most new broadcasters, then a new competition, then the bigger competition and sooner date
  const best = list => { const seen = new Set(pick.flatMap(grpOf)), comps = new Set(pick.map(m => m.c)); let top = null, ts = -1;
    for (const m of list) { if (pick.includes(m) || (uses[m.h] || 0) + (uses[m.a] || 0) > 1) continue;
      const sc = grpOf(m).filter(g => !seen.has(g)).length * 10 + (comps.has(m.c) ? 0 : 5) - pri(m) / 100; if (sc > ts) { ts = sc; top = m; } } return top; };
  const paid = pool.filter(m => !isFreeG(m)), free = pool.filter(isFreeG);
  add(paid[0]);
  // a team with two games in the window makes the Favourites demo worth trying
  let fav = '';
  for (const t of pick.length ? [pick[0].h, pick[0].a] : []) { if (pool.some(m => m !== pick[0] && (m.h === t || m.a === t))) { fav = t; break; } }
  if (fav) add(best(pool.filter(m => m.h === fav || m.a === fav)));
  add(best(free)); add(best(free));
  if (!pick.some(m => m.w)) add(best(pool.filter(m => m.w)));
  while (pick.length < 6 && add(best(pool)));
  if (!fav && pick.length) fav = pick[0].h;
  pick.sort((x, y) => (x.d + x.t).localeCompare(y.d + y.t));
  const chUsed = [], col = t => { const c = tColour(t); return c && tLum(c) < .9 ? c : '#0e1a13'; };
  const games = pick.map(m => {
    const conf = realConf(m), grp = [];
    GROUPS.forEach((g, i) => { if (i > 2 && g[1]({ ...m, ch: conf })) { if (!chUsed.includes(g[0])) chUsed.push(g[0]); grp.push(g[0]); } });
    // main channels only, so a card stays readable: paid channels by broadcaster (Sky Sports, TNT Sports...), free ones by name,
    // no NOW / HBO Max / regional STV duplicates; at most four
    const main = [...new Set(conf.map(c => /^Sky Sports/.test(c) ? 'Sky Sports' : /^TNT Sports/.test(c) ? 'TNT Sports' : /^Premier Sports/.test(c) ? 'Premier Sports' : c)
      .filter(c => !/^(NOW|HBO Max|STV|STV Player)$/.test(c)))].sort((x, y) => (freeConf({ ...m, ch: [y], exp: [] }).length) - (freeConf({ ...m, ch: [x], exp: [] }).length)).slice(0, 4);
    const strip = h => h.replace(/<a [^>]*>|<\/a>/g, '').replace(/<span class="ext"[^>]*>[^<]*<\/span>/g, '').replace('<span class="freetag">FREE</span>', '');
    const freeMain = main.filter(c => freeConf({ ...m, ch: [c], exp: [] }).length);
    const b = badges({ ...m, ch: main.length ? main : conf.slice(0, 4), exp: [] }).replace(/<a [^>]*>|<\/a>/g, '').replace(/<span class="ext"[^>]*>[^<]*<\/span>/g, '').replace('<span class="freetag">FREE</span>', '');
    return [new Date(m.d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }), m.t, TSHORT(m.h), TSHORT(m.a), m.h, m.a,
      CARD_COMP[m.c] || m.c, COMPCOL[m.c] || '#0e1a13', b, isFreeG(m) ? 1 : 0, grp, col(m.h), col(m.a),
      freeMain.length ? strip(badges({ ...m, ch: freeMain, exp: [] })) : ''];
  });
  chUsed.sort((a, b) => GROUPS.findIndex(g => g[0] === a) - GROUPS.findIndex(g => g[0] === b));
  games.forEach(g => { g[10] = g[10].map(n => chUsed.indexOf(n)); });
  const tm = [];
  for (const m of pick) for (const t of [m.h, m.a]) if (!tm.some(x => x[0] === t)) { const k = tKit(t); tm.push([t, TSHORT(t) + (/ Women$/.test(t) ? ' Women' : ''), (k && k[0]) || '#255471']); }
  tm.sort((a, b) => (b[0] === fav) - (a[0] === fav) || a[1].localeCompare(b[1], 'en-GB'));
  // six chips in the Favourites box: the demo favourite, then one team from each other game (any team can still be starred)
  const tc = [fav]; for (const m of pick) { if (tc.length >= 6) break; const t = [m.h, m.a].find(x => !tc.includes(x)); if (t && !(m.h === fav || m.a === fav)) tc.push(t); }
  for (const m of pick) for (const t of [m.h, m.a]) if (tc.length < 6 && !tc.includes(t)) tc.push(t);
  const D = { g: games, ch: chUsed, tm, fav, tc };
  const o = aboutDemo(D, { mode: 'all', favs: [fav], chs: [], page: 0 });
  const IC = p => `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${p}"/></svg>`;
  const I = { MENU: 'M4 6h16M4 12h16M4 18h16', ARROW: 'M5 19 19 5M6 5h13v13', DOWN: 'M12 4v16m-7-7 7 7 7-7', UP: 'M12 20V4m-7 7 7-7 7 7', CHECK: 'm4 12 5.3 5.3L20 6.6',
    RESET: 'M3 4v6h6M3 10a9 9 0 1 1 1 7', STAR: 'M12 2 15 8.4 22 9.3 17 14.3 18.2 21.5 12 18 5.8 21.5 7 14.3 2 9.3 9 8.4Z',
    SLIDERS: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M13 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0', LEFT: 'm15 5-7 7 7 7', RIGHT: 'm9 5 7 7-7 7',
    CAL: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-14 4h1m4 0h1m3 0h1M7 17h1m4 0h1', PHONE: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 18.5h2',
    TV: 'M4 7h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM7 2l5 5 5-5m-7 9 5 3-5 3Z', CHART: 'M3 21h18M4 18v-7h4v7m2 0V3h4v15m2 0V7h4v11',
    MAIL: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM3 6l9 7 9-7', PLUS: 'M4 12h16M12 4v16', CLOSE: 'M5 5l14 14M5 19 19 5' };
  const PITCH = '<svg class="pitch" aria-hidden="true" viewBox="0 0 840 640" fill="none" stroke="#c7fbdd" stroke-width="3"><rect x="20" y="14" width="790" height="600"/><path d="M415 14V614M20 140H155V488H20 M20 234H70V394H20 M810 140H675V488H810 M810 234H760V394H810"/><circle cx="415" cy="314" r="111"/><circle cx="415" cy="314" r="6" fill="#c7fbdd"/></svg>';
  const title = 'About & features | Couch Kick-Off, a free UK football TV guide';
  const desc = 'See how Couch Kick-Off lets you save teams, filter football by UK TV channel, find free games and add fixtures to your calendar. No adverts or account needed.';
  const url = `${SITE}/${ABOUT}/`;
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'AboutPage', '@id': url, url, name: 'About Couch Kick-Off', description: desc, inLanguage: 'en-GB', isPartOf: { '@type': 'WebSite', name: 'Couch Kick-Off', url: `${SITE}/` }, about: { '@id': `${SITE}/#app` } },
    { '@type': 'WebApplication', '@id': `${SITE}/#app`, name: 'Couch Kick-Off', url: `${SITE}/`, applicationCategory: 'SportsApplication', operatingSystem: 'Any (web browser)',
      browserRequirements: 'Requires JavaScript', isAccessibleForFree: true, inLanguage: 'en-GB', offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
      description: 'A free, independent guide to football on UK TV, with saved teams, channel filters, free games and team calendars.',
      featureList: ['UK TV channel and kick-off time for televised football', 'Saved favourite teams and competitions', 'Filter by broadcaster or free-to-watch games', 'Confirmed and expected TV picks shown separately', 'Calendar subscriptions for team TV games', "Men's and women's football"] },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Couch Kick-Off', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'About', item: url }] }] };
  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#f3f6f1">
<link rel="preload" href="/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/inter-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/outfit-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Couch Kick-Off">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og-image-v2.png">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(ld)}</script>`;
  // Shared look from the home page: fonts and their stand-ins, colour variables, channel badges and the FREE tag
  const css = style.replace(/^<style>|<\/style>$/g, '');
  const keep = (css.match(/@font-face\{[^}]*\}/g) || []).join('\n') + '\n' + (css.match(/:root\{[^}]*\}/) || [''])[0] + '\n'
    + (css.match(/(^|\n)\.b(\.[a-z]+)?( \.s[12])?\{[^}]*\}/g) || []).map(x => x.trim()).join('\n') + '\n' + (css.match(/\.freetag\{[^}]*\}/) || [''])[0];
  const sample = page(TEAMS[0][0], TEAMS[0][1]);
  const tail = sample.slice(sample.indexOf('<!-- Cloudflare Web Analytics -->'), sample.indexOf('</body>'));
  const logo = '<a href="/" aria-label="Couch Kick-Off home"><img class="wordmark" src="/logo.webp" width="1100" height="355" alt="Couch Kick-Off"><script>if(Date.now()<Date.parse(\'2027-01-03T00:00:00Z\')){var i=document.currentScript.previousElementSibling;i.src=\'/logo-xmas.webp\';i.height=372;i.classList.add(\'xmas\')}</script></a>';
  const chipT = tm.filter(t => tc.includes(t[0])).map(t => `<button type="button" aria-pressed="${t[0] === fav}" data-team="${esc(t[0])}">${t[1]}</button>`).join('');
  const chipC = chUsed.map((c, i) => `<button type="button" aria-pressed="false" data-channel="${i}">${esc(c)}</button>`).join('');
  const script = `<script>${(fs.readFileSync('tools/aboutdemo.js', 'utf8') + '\nvar D=' + JSON.stringify(D) + ';\n' + fs.readFileSync('tools/aboutui.js', 'utf8')).replace(/^\s*\/\/.*\n/gm, '').replace(/<\//g, '<\\/')}</script>`;
  let html = fs.readFileSync('tools/about.html', 'utf8');
  const fill = { HEAD: head, SHARED: keep, LOGO: logo, PITCH, CARDS: o.cards, STATUS: o.status, TEAMCHIPS: chipT, CHANCHIPS: chipC, SCRIPT: script, TAIL: tail,
    LINKS: navLinks().replace(/^<p class="tfoot">|<\/p>$/g, '') };
  for (const k in I) fill['I_' + k] = IC(I[k]);
  html = html.replace(/@@([A-Z_]+)@@/g, (_, k) => { if (!(k in fill)) throw new Error('about.html: unknown placeholder ' + k); return fill[k]; });
  if (games.length < 4) problems.push(`/about/ demo has only ${games.length} games`);
  fs.mkdirSync(ABOUT, { recursive: true }); out(`${ABOUT}/index.html`, html); urls.push(url);
}
// Page not found: GitHub Pages serves /404.html for any missing address. Same look as the other pages, not in the sitemap, not indexed.
{
  let html = listPage({ slug: '404', crumb: 'Page not found', h1: 'Page not found', list: [], showComp: false,
    title: 'Page not found | Couch Kick-Off', desc: 'This page could not be found on Couch Kick-Off.',
    lead: "Sorry, that page doesn't exist. The link may be wrong, or the page may have moved." });
  html = html.replace(/<link rel="canonical"[^>]*>\n/, '<meta name="robots" content="noindex">\n')
    .replace(/<meta property="og:url"[^>]*>\n/, '')
    .replace(/<script type="application\/ld\+json">.*?<\/script>\n/, '')
    .replace(/<small>Checked every morning\.[^<]*<\/small>/, '')
    .replace(/<p class="empty">[^<]*<\/p>/, `<p class="empty">Looking for a team? Each club has its own page, for example <a class="tl" href="/liverpool/">/liverpool/</a> or <a class="tl" href="/celtic/">/celtic/</a>. Or pick a competition below.</p>`)
    .replace(/<p class="tfoot">A solid badge.*?<\/p>\n/s, '');
  out('404.html', html);
}
out('index.html', mainHTML);
// <lastmod>: the day each page's content last really changed (tools/lastmod.py, which uses the same change test as IndexNow).
// If that step fails, the build carries on with the dates already in lastmod.json, so the daily update never stops over it.
const pageFile = u => u === `${SITE}/` ? 'index.html' : u.slice(SITE.length + 1) + 'index.html';
let LASTMOD = {}, lmOK = true;
try {
  LASTMOD = JSON.parse(execFileSync('python3', ['tools/lastmod.py', CHECK ? 'check' : 'write', ukToday], { input: JSON.stringify(urls.map(pageFile)), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }));
} catch (e) {
  lmOK = false; console.log('Note: sitemap dates not refreshed (' + String(e.message || e).split('\n')[0] + '); keeping the saved ones');
  try { LASTMOD = JSON.parse(fs.readFileSync('lastmod.json', 'utf8')); } catch { }
}
const sitemapXML = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url>\n    <loc>${u}</loc>${LASTMOD[pageFile(u)] ? `\n    <lastmod>${LASTMOD[pageFile(u)]}</lastmod>` : ''}\n    <changefreq>daily</changefreq>\n  </url>`).join('\n')}\n</urlset>\n`;
if (CHECK && !lmOK) { /* can't recompute the dates here: don't fail the daily update's validation over them */ }
else out('sitemap.xml', sitemapXML);
// ---- Team calendar feeds (/<team>/calendar.ics): every upcoming televised game, with a reminder 1 hour before.
// Calendar apps re-download the file every few hours, so new picks and time changes reach subscribers on their own.
const icsEsc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const icsFold = line => { const out = []; let cur = ''; for (const ch of line) { if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; } cur += ch; } out.push(cur); return out.join('\r\n '); };
const icsTime = dt => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const stamp = icsTime(UPDATED.last_ok ? new Date(UPDATED.last_ok + 'Z') : new Date(ukToday + 'T00:00:00Z'));
function calendar(team, slug) {
  const games = data.filter(m => (m.h === team || m.a === team) && m.a && m.d !== 'TBC' && m.d >= ukToday && isTV(m));
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Couch Kick-Off//Team TV calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(team + ' on TV')}`, `X-WR-CALDESC:${icsEsc(`${team} games on UK TV, from couchkickoff.co.uk. Updated daily.`)}`,
    'X-WR-TIMEZONE:Europe/London', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const m of games) {
    const ch = chanNames(m), first = ch.split(', ')[0], venue = VENUES[`${m.d}|${m.h}|${m.a}`];
    const desc = `${CARD_COMP[m.c] || m.c}${isRound(m.n) ? ' · ' + m.n : ''}${venue ? ' · ' + venue : ''}\nOn TV: ${ch}\n${SITE}/${slug}/`;
    L.push('BEGIN:VEVENT', `UID:${slugify(m.h + '-' + m.a + '-' + m.c)}@couchkickoff.co.uk`, `DTSTAMP:${stamp}`);
    if (m.t === 'TBC') { const nx = new Date(m.d + 'T12:00:00Z'); nx.setUTCDate(nx.getUTCDate() + 1); L.push(`DTSTART;VALUE=DATE:${m.d.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${nx.toISOString().slice(0, 10).replace(/-/g, '')}`); }
    else { const s = new Date(`${m.d}T${m.t}:00${ukOffset(m.d, m.t)}`); L.push(`DTSTART:${icsTime(s)}`, `DTEND:${icsTime(new Date(s.getTime() + 2 * 3600e3))}`); }
    L.push(`SUMMARY:${icsEsc(`${m.h} v ${m.a}${m.t === 'TBC' ? ' (kick-off TBC)' : ''} · ${first}`)}`, `LOCATION:${icsEsc(ch)}`, `DESCRIPTION:${icsEsc(desc)}`, `URL:${SITE}/${slug}/`, 'TRANSP:TRANSPARENT');
    if (m.t !== 'TBC') L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(`${m.h} v ${m.a} on ${first} in 1 hour`)}`, 'TRIGGER:-PT1H', 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(icsFold).join('\r\n') + '\r\n';
}
for (const [team, slug] of TEAMS) out(`${slug}/calendar.ics`, calendar(team, slug));

if (problems.length) {

  console.log((CHECK ? 'TEAM PAGES CHECK FAILED' : 'TEAM PAGES BUILD PROBLEM') + ' (run node tools/build_pages.mjs to rebuild):\n- ' + problems.slice(0, 15).join('\n- ') + (problems.length > 15 ? `\n- ...and ${problems.length - 15} more` : ''));
  process.exit(1);
}
console.log(`${CHECK ? 'Team pages OK' : 'Built'}: ${TEAMS.length} team pages, ${extraPages.length} competition/weekend pages, ${rows} fixture rows, sitemap has ${urls.length} URLs`);
