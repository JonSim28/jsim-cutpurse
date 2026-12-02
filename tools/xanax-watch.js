// Runs on GitHub every ~5 minutes: reads YATA's public foreign stock export, records Xanax stock
// for each country and learns how long restocks take. Writes xanax.json, which J_Sim Cutpurse reads.
// Same rules as the script: Xanax comes back about 2 hours after it sells out, however long the sell-out
// took. A comeback sooner than 80 minutes after a sell-out (and under 1,000) is a player selling Xanax
// back to the shop, not a restock. Each country's own wait is learned from the restocks seen.
const fs = require('fs');
const FILE = process.argv[2] || 'xanax.json';
const XAN_ID = 206;   // Xanax
const XAN_GAP = 80 * 60, XAN_BIG = 1000;

// Work out sell-outs, restocks and waits from the whole record (so a rule change applies to old readings too)
function rebuild(c) {
  const h = c.hist || [];
  c.emptyAt = 0; c.fullAt = 0; c.waits = []; c.restocks = []; delete c.ratios;
  for (let i = 1; i < h.length; i++) {
    const [t0, q0] = h[i - 1], [t, q] = h[i], mid = Math.round((t0 + t) / 2);
    if (q0 > 0 && q === 0 && (!c.emptyAt || (c.fullAt && c.fullAt > c.emptyAt))) c.emptyAt = mid;
    if (q0 === 0 && q > 0 && (!c.emptyAt || mid - c.emptyAt >= XAN_GAP || q >= XAN_BIG)) {
      if (c.emptyAt && c.fullAt && c.emptyAt > c.fullAt) { const w = mid - c.emptyAt; if (w >= 30 * 60 && w <= 5 * 3600) c.waits.push(w); }
      c.fullAt = mid; c.restocks.push(mid);
    }
  }
  c.waits = c.waits.slice(-20); c.restocks = c.restocks.slice(-50);
}
function observe(c, t, q, cost) {
  const prev = c.hist && c.hist.length ? c.hist[c.hist.length - 1] : null;
  if (prev && prev[0] >= t) return false;
  c.hist = (c.hist || []).concat([[t, q]]).filter(h => t - h[0] < 72 * 3600).slice(-2500);
  c.cost = cost;
  return true;
}

(async () => {
  let data = { c: {} };
  try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  data.c = data.c || {};
  const r = await fetch('https://yata.yt/api/v1/travel/export/', { headers: { 'User-Agent': 'J_Sim Cutpurse stock watcher (github.com/JonSim28/jsim-cutpurse)' } });
  if (!r.ok) throw new Error('YATA HTTP ' + r.status);
  const j = await r.json();
  const countries = (j && j.stocks) || j || {};
  const now = Math.floor(Date.now() / 1000);
  let seen = 0, changed = 0;
  for (const code in countries) {
    const ct = countries[code] || {}, list = Array.isArray(ct.stocks) ? ct.stocks : [];
    const it = list.find(s => +s.id === XAN_ID || /^xanax$/i.test(s.name || ''));
    if (!it) continue;
    seen++;
    const c = data.c[code] = data.c[code] || {};
    if (observe(c, +ct.update || now, +it.quantity || 0, +it.cost || 0)) changed++;
    rebuild(c);
    c.seen = now;
  }
  if (!seen) throw new Error('no Xanax found in the YATA export');
  for (const code in data.c) rebuild(data.c[code]);   // every country, so a rule change applies everywhere at once
  data.t = now; data.v = 1;
  fs.writeFileSync(FILE, JSON.stringify(data));
  console.log(`countries with Xanax: ${seen}, new readings: ${changed}`);
  for (const code in data.c) { const c = data.c[code], l = c.hist[c.hist.length - 1]; console.log(code, 'stock', l && l[1], 'restocks seen', (c.restocks || []).length, 'waits (min)', (c.waits || []).map(w => Math.round(w / 60)).join(',')); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
