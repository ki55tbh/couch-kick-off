// Page behaviour for /about/ (D and aboutDemo are added in front of this by build_pages.mjs).
// The demo's favourites and channel choices are kept in memory only: nothing is read from or written to storage.
(function () {
  function $(id) { return document.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  var shirtPath = 'M9 2 5 3.5.5 8 3 13l3-1.25V22h12V11.75L21 13l2.5-5L19 3.5 15 2Q12 6 9 2Z';
  function shirt(c) { return '<svg aria-hidden="true" class="shirt" viewBox="0 0 24 24"><path fill="' + c + '" stroke="#0003" d="' + shirtPath + '"/><path d="M9 2q3 5 6 0" fill="none" stroke="#fff" stroke-width="1.5"/></svg>'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var tick = '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5.3 5.3L20 6.6"/></svg>';
  var st = { mode: 'all', favs: D.fav ? [D.fav] : [], chs: [], page: 0 }, picker = '', active = null, gcSent = {};
  function gc(n) { if (gcSent[n]) return; gcSent[n] = 1; try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: 'tap-' + n, title: n, event: true }); } catch (_) { } }
  function team(n) { for (var i = 0; i < D.tm.length; i++) if (D.tm[i][0] === n) return D.tm[i]; return [n, n, '#255471']; }
  function toggle(a, x) { return a.indexOf(x) > -1 ? a.filter(function (y) { return y !== x; }) : a.concat([x]); }
  function render() {
    var o = aboutDemo(D, st); st.page = o.page;
    $('fixtures').innerHTML = o.cards;
    $('prev').disabled = o.page === 0; $('next').disabled = o.page + 1 >= o.pages;
    $('status').textContent = o.status;
    $('caption').textContent = o.shown ? o.shown + ' · Demo · UK time' : 'From our listings · UK time';
    all('[data-mode]').forEach(function (b) { if (b.closest('.rail')) b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === st.mode)); });
    $('teamChips').innerHTML = D.tm.filter(function (t) { return D.tc.indexOf(t[0]) > -1 || st.favs.indexOf(t[0]) > -1; }).map(function (t) { var on = st.favs.indexOf(t[0]) > -1; return '<button type="button" aria-pressed="' + on + '" data-team="' + esc(t[0]) + '">' + shirt(t[2]) + esc(t[1]) + (on ? tick : '') + '</button>'; }).join('');
    $('channelChips').innerHTML = D.ch.map(function (c, i) { var on = st.chs.indexOf(i) > -1; return '<button type="button" aria-pressed="' + on + '" data-channel="' + i + '">' + esc(c) + (on ? tick : '') + '</button>'; }).join('');
    $('clearFavs').disabled = !st.favs.length; $('clearChannels').disabled = !st.chs.length;
  }
  function setMode(m) { st.mode = m; st.page = 0; render(); }
  function pick(kind, items) {
    picker = kind; var ch = kind === 'channels';
    $('pickerTitle').textContent = ch ? 'Choose channels' : 'Choose favourite teams';
    $('pickText').textContent = (ch ? 'Show games on any of these. Clear them all to see every game.' : 'Star a team to see its games under Favourites.') + ' These choices only affect the demo.';
    $('choices').innerHTML = items.map(function (x) {
      var on = ch ? st.chs.indexOf(x) > -1 : st.favs.indexOf(x) > -1, t = ch ? null : team(x);
      return '<label class="opt">' + (ch ? esc(D.ch[x]) : shirt(t[2]) + esc(t[1])) + '<input type="checkbox" value="' + esc(x) + '"' + (on ? ' checked' : '') + '></label>';
    }).join('');
    var d = $('pick'); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function closePick() { var d = $('pick'); if (d.close) d.close(); else d.removeAttribute('open'); }
  $('pickForm').addEventListener('submit', function (e) {
    e.preventDefault(); var got = all('#choices input:checked').map(function (i) { return i.value; });
    closePick();
    if (picker === 'channels') { st.chs = got.map(Number); setMode(st.chs.length ? 'channels' : 'all'); }
    else { var edited = all('#choices input').map(function (i) { return i.value; });
      st.favs = st.favs.filter(function (t) { return edited.indexOf(t) < 0; }).concat(got); render();
      if (active != null) { var b = document.querySelector('[data-game="' + active + '"]'); if (b) b.focus({ preventScroll: true }); } }
    gc('about-demo');
  });
  $('close').addEventListener('click', closePick);
  $('pick').addEventListener('click', function (e) { if (e.target !== $('pick')) return; var r = $('pick').getBoundingClientRect(); if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) closePick(); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button'); if (!b) return;
    var mode = b.getAttribute('data-mode'), game = b.getAttribute('data-game'), tm = b.getAttribute('data-team'), ch = b.getAttribute('data-channel'), show = b.getAttribute('data-show');
    if (mode) { if (mode === 'channels' && b.closest('.rail')) pick('channels', D.ch.map(function (_, i) { return i; })); else setMode(mode); gc('about-demo'); }
    if (game != null) { active = +game; var g = D.g[active]; pick('team', [g[4], g[5]]); }
    if (b.hasAttribute('data-choose')) { active = null; pick('team', D.tm.map(function (t) { return t[0]; })); }
    if (tm != null || ch != null) {
      if (tm != null) st.favs = toggle(st.favs, tm); else { st.chs = toggle(st.chs, +ch); if (st.mode === 'channels' && !st.chs.length) st.mode = 'all'; }
      render(); var f = document.querySelector(tm != null ? '[data-team="' + tm.replace(/"/g, '\\"') + '"]' : '[data-channel="' + ch + '"]'); if (f) f.focus({ preventScroll: true }); gc('about-demo');
    }
    if (show) { setMode(show === 'channels' && !st.chs.length ? 'all' : show); $('demo').scrollIntoView({ block: 'center' }); }
  });
  $('prev').addEventListener('click', function () { st.page--; render(); });
  $('next').addEventListener('click', function () { st.page++; render(); });
  $('reset').addEventListener('click', function () { st = { mode: 'all', favs: D.fav ? [D.fav] : [], chs: [], page: 0 }; render(); });
  $('clearFavs').addEventListener('click', function () { st.favs = []; render(); });
  $('clearChannels').addEventListener('click', function () { st.chs = []; if (st.mode === 'channels') st.mode = 'all'; render(); });
  // Feature tabs (arrow keys, Home and End move between them)
  var tabs = all('[role=tab]');
  function tab(i) { tabs.forEach(function (b, j) { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; $('pane' + j).hidden = i !== j; }); }
  tabs.forEach(function (b, i) {
    b.addEventListener('click', function () { tab(i); gc('about-tab-' + b.textContent.trim().toLowerCase()); });
    b.addEventListener('keydown', function (e) { var n = { ArrowRight: (i + 1) % 4, ArrowLeft: (i + 3) % 4, Home: 0, End: 3 }[e.key]; if (n != null) { e.preventDefault(); tab(n); tabs[n].focus(); } });
  });
  // Calendar app and phone type choices: every set of steps is in the page; show the chosen one
  function choice(attr, panes) {
    var btns = all('[' + attr + ']');
    function show(k) { btns.forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute(attr) === k)); }); all('[' + panes + ']').forEach(function (p) { p.hidden = p.getAttribute(panes) !== k; }); }
    btns.forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute(attr)); }); }); show('0');
  }
  choice('data-cal', 'data-calp'); choice('data-os', 'data-osp');
  if (/Android/i.test(navigator.userAgent)) { var a = document.querySelector('[data-os="1"]'); if (a) a.click(); }
  // Narrow-screen page menu
  var menuIcons = [$('menu').innerHTML, '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round"><path d="M5 5l14 14M5 19 19 5"/></svg>'];
  function menu(on) { $('menu').setAttribute('aria-expanded', String(on)); $('narrowmenu').hidden = !on; $('menu').innerHTML = menuIcons[on ? 1 : 0]; }
  $('menu').addEventListener('click', function () { menu($('narrowmenu').hidden); });
  $('narrowmenu').addEventListener('click', function () { menu(false); });
  all('.faq details').forEach(function (d) { d.addEventListener('toggle', function () { if (d.open) gc('about-faq'); }); });
  // Back to TV guide: a plain link to the home page (always works, e.g. arriving from Google). When the visitor came here
  // from the guide in this tab, go back instead, so the browser returns the guide as they left it (scroll, date, filters).
  var tg = $('toGuide');
  if (tg) tg.addEventListener('click', function (e) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var r; try { r = new URL(document.referrer); } catch (_) { return; }
    if (r.origin !== location.origin || r.pathname !== '/' || history.length < 2) return;
    e.preventDefault(); var left = false; addEventListener('pagehide', function () { left = true; }, { once: true });
    history.back(); setTimeout(function () { if (!left) location.href = '/'; }, 1200);
  });
  tab(0); render();
})();
