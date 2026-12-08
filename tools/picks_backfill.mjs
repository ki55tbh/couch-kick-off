// One-off: work out when each Premier League game was first listed with a confirmed UK broadcaster,
// by walking the history of index.html. Writes data/pl-picks.json ("home|away" -> UK date; "-" = already listed when the site's history starts, date unknown). The daily build adds new picks after that.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const sh = c => execSync(c, { encoding: 'utf8', maxBuffer: 256 << 20 });
const commits = sh("git log --reverse --format='%H %ad' --date=iso-strict -- index.html").trim().split('\n').map(l => l.split(' '));
const uk = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(iso));
const conf = m => m.ch.filter(c => c !== 'Not on UK TV' && c !== 'TV pick TBC' && !(m.exp || []).includes(c));
const first = {}; let ok = 0, bad = 0, n = 0;
for (const [h, iso] of commits) {
  n++;
  const html = sh(`git show ${h}:index.html`);
  const i = html.indexOf('const CH = {'), j = html.indexOf('const ALLTEAMS', i);
  if (i < 0 || j < 0) { bad++; continue; }
  let data; try { data = new Function(html.slice(i, j) + '; return data;')(); ok++; } catch { bad++; continue; }
  for (const m of data) if (m.c === 'Premier League' && m.a && conf(m).length) { const k = m.h + '|' + m.a; if (!first[k]) first[k] = n === 1 ? '-' : uk(iso); }
}
fs.writeFileSync('data/pl-picks.json', JSON.stringify(Object.fromEntries(Object.entries(first).sort()), null, 0).replace(/,"/g, ',\n"') + '\n');
console.log(`commits parsed ${ok}, skipped ${bad}, games ${Object.keys(first).length}`);
const by = {}; for (const d of Object.values(first)) by[d] = (by[d] || 0) + 1; console.log(by);
