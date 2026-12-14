// Team rankings for /free-football-on-tv/ (Free Football Index, phase 2).
// One function, used twice: tools/build_pages.mjs runs it at build time for the static HTML (default view, every team shown),
// and the page runs the same code in the browser for the filters and when games finish. Plain ES5 so it runs everywhere.
// D (built by build_pages.mjs from RAW and data/free-log.txt, never by hand):
//   up:   upcoming confirmed free games [date, time, home, away, competition (display), women 0/1, free channels, route, end ms]
//   hist: played free games from the log  [date, time, home, away, competition (display), women 0/1, free channels, route]
//   tm:   team -> [short name, team page slug or '', shirt colour, trim colour]
//   b:    channel -> badge HTML (the site's own badge), from:  first logged date, hz: last date of the eight-week guide
// st: {sex: 'all'|'m'|'w', per: 'next'|'week'|'past', tv: true for TV channels only, q: search text, all: show every team}
function ffRank(D, st, now) {
  var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(now));
  function add(d, n) { return new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function fmt(d, o) { var x = { timeZone: 'UTC' }; for (var k in o) x[k] = o[k]; return new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', x); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function num(n, w) { return n + ' ' + (n === 1 ? w : w + 's'); }
  function clean(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ''); }
  function range(a, b) { return a === b ? fmt(a, { day: 'numeric', month: 'short' }) : fmt(a, { day: 'numeric', month: 'short' }) + ' to ' + fmt(b, { day: 'numeric', month: 'short' }); }
  var up = D.up.map(function (g) { return { d: g[0], t: g[1], h: g[2], a: g[3], c: g[4], w: g[5], ch: g[6], r: g[7], e: g[8] }; });
  var hist = D.hist.map(function (g) { return { d: g[0], t: g[1], h: g[2], a: g[3], c: g[4], w: g[5], ch: g[6], r: g[7], e: 0 }; });
  var past = st.per === 'past', from, to, pool;
  if (past) {
    // Recorded games, plus any listed free game that has finished since the last build (the log adds it the next morning).
    pool = hist.concat(up.filter(function (g) { return g.e && g.e <= now; }));
    from = D.from; to = pool.reduce(function (m, g) { return g.d > m ? g.d : m; }, D.from);
  } else {
    to = st.per === 'week' ? add(today, 6) : D.hz; from = today;
    pool = up.filter(function (g) { return (!g.e || g.e > now) && g.d <= to; });
  }
  var set = pool.filter(function (g) { return (!st.tv || g.r === 'tv') && (st.sex === 'all' || (st.sex === 'w') === !!g.w); });
  var T = {}, list = [];
  set.forEach(function (g) {
    [g.h, g.a].forEach(function (n) {
      if (!T[n]) { var m = D.tm[n] || [n, '', '#255471', '#ffffff']; T[n] = { n: n, s: m[0], u: m[1], k1: m[2], k2: m[3], w: g.w, m: [] }; list.push(T[n]); }
      T[n].m.push(g); // once per team per game, however many broadcasters show it
    });
  });
  list.forEach(function (x) { x.m.sort(function (a, b) { return (a.d + a.t).localeCompare(b.d + b.t); }); });
  list.sort(function (a, b) { return b.m.length - a.m.length || a.s.localeCompare(b.s, 'en-GB') || a.w - b.w || a.n.localeCompare(b.n, 'en-GB'); });
  list.forEach(function (x, i) { x.rank = i && x.m.length === list[i - 1].m.length ? list[i - 1].rank : i + 1; });
  var q = clean(st.q || '');
  var hits = q ? list.filter(function (x) { return clean(x.n).indexOf(q) > -1 || clean(x.s).indexOf(q) > -1; }) : list;
  var shown = st.all || q ? hits : hits.slice(0, 5);
  var top = list.length ? list[0].m.length : 1;
  function short(c) { return c === 'BBC iPlayer' ? 'iPlayer' : /YouTube/.test(c) ? 'YouTube' : c; }
  function shirt(x) {
    return '<svg class="frk" viewBox="0 0 24 24" aria-hidden="true"><path fill="' + esc(x.k1) + '" stroke="#0003" d="M9 2 5 3.5.5 8 3 13l3-1.25V22h12V11.75L21 13l2.5-5L19 3.5 15 2Q12 6 9 2Z"/>'
      + '<path d="m2 11 4-1m12 0 4 1" stroke="' + esc(x.k2) + '" stroke-width="1.5"/><path d="M9 2q3 5 6 0" fill="none" stroke="' + esc(x.k2) + '" stroke-width="1.6"/></svg>';
  }
  var arrow = '<svg class="fra" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m4 7 6 6 6-6"/></svg>';
  var rows = shown.map(function (x) {
    var n = x.m.length, key = past ? x.m[n - 1] : x.m[0], first = key.ch[0] || '';
    var games = x.m.map(function (g) {
      return '<div class="fre"><div><b>' + esc((D.tm[g.h] || [g.h])[0]) + ' v ' + esc((D.tm[g.a] || [g.a])[0]) + '</b><span>' + esc(fmt(g.d, { weekday: 'short', day: 'numeric', month: 'short' })) + ' · ' + esc(g.t) + '</span><span>' + esc(g.c) + '</span></div>'
        + '<div class="ch">' + g.ch.map(function (c) { return D.b[c] || '<span class="b">' + esc(c) + '</span>'; }).join('') + '</div></div>';
    }).join('');
    var link = x.u ? '<a class="frl" href="/' + x.u + '/">' + esc(x.s) + (x.w ? ' Women' : '') + ' on TV ›</a>' : '';
    return '<details class="frow" name="ffr" data-k="' + esc(x.n) + '"><summary aria-label="' + esc('Rank ' + x.rank + ', ' + x.n + ', ' + num(n, 'game') + ', ' + (past ? 'last game ' : 'next game ') + fmt(key.d, { day: 'numeric', month: 'short' }) + (first ? ', ' + first : '')) + '">'
      + '<span class="frp' + (x.rank === 1 ? ' fr1' : '') + '">' + x.rank + '</span>'
      + '<span class="frc">' + shirt(x) + '<span>' + esc(x.s) + (x.w ? '<small>Women</small>' : '') + '</span></span>'
      + '<span class="frn">' + n + '<span class="frb"><i style="width:' + (n / top * 100).toFixed(0) + '%"></i></span></span>'
      + '<span class="frw">' + esc(fmt(key.d, { day: 'numeric', month: 'short' })) + '<small>' + esc(short(first)) + '</small></span>' + arrow + '</summary>'
      + '<div class="frd">' + games + link + '</div></details>';
  }).join('');
  if (!rows) rows = '<p class="frempty">' + (set.length ? 'No teams match that search.' : 'No games match these filters.') + ' <button type="button" class="frreset">Reset filters</button></p>';
  var what = past ? 'Recorded free games' : st.tv ? 'Free TV channels' : 'Free TV and streaming';
  return {
    badge: num(list.length, 'team'),
    sub: what + ' · ' + range(from, to) + (past ? ' (our record starts on ' + fmt(D.from, { day: 'numeric', month: 'long', year: 'numeric' }) + ')' : ''),
    head: past ? 'Last game' : 'Next game',
    rows: rows,
    total: q ? num(hits.length, 'result') + ' from ' + num(list.length, 'team') : num(set.length, 'game') + ' · ' + num(list.length, 'team') + ' · UK time',
    more: !q && hits.length > 5, moreTxt: st.all ? 'Show fewer teams ↑' : 'Show all ' + hits.length + ' teams ↓',
    games: set.length, clubs: list.length, list: list
  };
}
