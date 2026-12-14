// "Try the guide" demo on /about/. One function, used twice: tools/build_pages.mjs runs it for the static HTML
// and the page runs the same code in the browser. Plain ES5. Demo choices live only in memory: nothing is saved,
// and the visitor's real favourites and filters (localStorage "fotv2") are never read or changed.
// D (built each morning by build_pages.mjs from the real listings, never by hand):
//   g:  games [day label, time, home short, away short, home, away, competition, competition colour,
//            badge HTML, free 0/1, channel groups (indexes into D.ch), home colour, away colour, free badges only HTML]
//   ch: channel group names (the home page's Channels filter names), tm: [team, short name, colour] for the chips
// st: {mode: 'all'|'favs'|'free'|'channels', favs: [team], chs: [group index], page: 0}
function aboutDemo(D, st) {
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function has(a, x) { return a.indexOf(x) > -1; }
  function fav(g) { return has(st.favs, g[4]) || has(st.favs, g[5]); }
  var list = D.g.filter(function (g) {
    if (st.mode === 'favs') return fav(g);
    if (st.mode === 'free') return !!g[9];
    if (st.mode === 'channels') return !st.chs.length || g[10].some(function (c) { return has(st.chs, c); });
    return true;
  });
  var pages = Math.max(1, Math.ceil(list.length / 3)), page = Math.max(0, Math.min(st.page || 0, pages - 1));
  var star = '<svg class="fs" aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.3l-5.3-5 7.2-.9z"/></svg>';
  // Marked like a favourite on the real guide: gold card with a team-colour edge, a star by the team's name
  // (before the home team, after the away team) and a Favourite pill. Nothing on the card is a button.
  var cards = list.slice(page * 3, page * 3 + 3).map(function (g) {
    var fh = has(st.favs, g[4]), fa = has(st.favs, g[5]), on = fh || fa;
    return '<article class="match' + (on ? ' fav' : '') + '"' + (on ? ' style="--tc:' + (fh ? g[11] : g[12]) + '"' : '') + '>' +
      (on ? '<span class="favtag">' + star + ' Favourite</span>' : '') +
      '<div class="when"><small>' + esc(g[0]) + '</small><b>' + esc(g[1]) + '</b></div><div>' +
      '<div class="teams"><span style="color:' + g[11] + '">' + (fh ? star : '') + esc(g[2]) + '</span> <span class="vs">v</span> <span style="color:' + g[12] + '">' + esc(g[3]) + (fa ? star : '') + '</span></div>' +
      '<div class="comp" style="color:' + g[7] + '">' + esc(g[6]) + '</div><div class="tags">' + (st.mode === 'free' && g[13] ? g[13] : g[8]) + (g[9] ? '<span class="freetag">FREE</span>' : '') + '</div></div></article>';
  }).join('');
  if (!cards) cards = st.mode === 'favs'
    ? '<div class="none"><strong>Choose a favourite team</strong><p>Pick a team to see just their games in this demo.</p><button type="button" data-choose="1">Choose teams</button></div>'
    : '<div class="none"><strong>No sample games match</strong><p>Try another channel, or clear your choice.</p><button type="button" data-mode="all">Show all games</button></div>';
  var shown = st.mode === 'channels' && st.chs.length ? st.chs.length + ' selected' : '';
  return { cards: cards, page: page, pages: pages, count: list.length,
    status: pages > 1 ? (page + 1) + ' of ' + pages : list.length + (list.length === 1 ? ' game' : ' games'), shown: shown };
}
