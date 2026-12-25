// ==UserScript==
// @name         J_Sim Cutpurse
// @namespace    jsim-cutpurse
// @version      1.20.0
// @description  Catch the cash before it's banked. Abroad: every page in one list, new arrivals flagged, FF Scouter stats, rehab counts in Switzerland. Hospital: self-hosp players (Ipecac / blood bag) with countdowns, activity, faction war status and the bazaars you have checked.
// @license      MIT
// @match        https://www.torn.com/index.php*
// @match        https://www.torn.com/hospitalview.php*
// @match        https://www.torn.com/bazaar.php*
// @match        https://www.torn.com/loader.php*
// @match        https://www.torn.com/page.php*
// @match        https://www.torn.com/casino.php*
// @match        https://www.torn.com/profiles.php*
// @grant        GM_xmlhttpRequest
// @connect      ffscouter.com
// @run-at       document-idle
// ==/UserScript==
(function () {
'use strict';
const SCRIPT_VERSION = '1.20.0';   // keep in step with @version above
// Run once the page body exists (some apps inject scripts very early)
// Torn PDA swaps the placeholder below for your key, but only inside the installed script.
// When Cutpurse is started by the auto-updating loader, the loader hands the key over as __cpPdaKey.
/* global __cpPdaKey */
const PDA_KEY_IN = (typeof __cpPdaKey === 'string' && __cpPdaKey && __cpPdaKey.indexOf('###') !== 0) ? __cpPdaKey : '###PDA-APIKEY###';
function start() {
  // Only one copy per page (e.g. the loader and an old installed copy both running)
  try { if (document.documentElement.dataset.cutpurse) return; } catch {}
  try { document.documentElement.dataset.cutpurse = SCRIPT_VERSION; window.JSimCutpurse = { version: SCRIPT_VERSION }; } catch {}
  // Short note after an automatic update
  try {
    const last = lsGet('cp_lastver');
    if (last && last !== SCRIPT_VERSION) {
      const n = document.createElement('div');
      n.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:70px;z-index:2147483647;padding:6px 14px;border-radius:14px;background:#0a3d2c;color:#e6f2ec;font:700 12px Arial;box-shadow:0 2px 8px #0008;pointer-events:none';
      n.textContent = 'J_Sim Cutpurse updated to v' + SCRIPT_VERSION;
      document.body.appendChild(n); setTimeout(() => n.remove(), 4000);
    }
    localStorage.setItem('cp_lastver', SCRIPT_VERSION);
  } catch {}

  // Show a small red message instead of failing silently, so problems can be reported
  function guard(name, fn) {
    try { fn(); } catch (e) {
      try {
        console.error('[Cutpurse] ' + name + ' failed:', e);
        const t = document.createElement('div');
        t.style.cssText = 'position:fixed;left:8px;right:8px;top:70px;z-index:2147483647;padding:8px 10px;border-radius:8px;background:#9b2c2c;color:#fff;font:600 12px Arial;box-shadow:0 2px 8px #0008';
        t.textContent = 'Cutpurse (' + name + ') error: ' + (e && e.message || e) + ' · v' + SCRIPT_VERSION;
        t.onclick = () => t.remove();
        document.body.appendChild(t);
      } catch {}
    }
  }

/* =================== SHARED STORAGE (clears old data when the browser's storage is full) =================== */
// When torn.com's storage is full (other scripts share it), saves fall back to this tab's own storage,
// so the list still survives page changes in this tab.
const FB = 'cpfb_';
function lsGet(k) {
  try { const v = sessionStorage.getItem(FB + k); if (v !== null) return v; } catch {}
  try { return localStorage.getItem(k); } catch { return null; }
}
function lsDel(k) { try { localStorage.removeItem(k); } catch {} try { sessionStorage.removeItem(FB + k); } catch {} }
// Settings > Storage: what is filling torn.com's storage
const CP_KEYS = /^(tal_|ths_|cp_|cpfb_)/;
const CACHE_KEYS = ['tal_ff', 'tal_drugs', 'cp_abhosp', 'ths_baz', 'ths_wars'];
function storageHTML() {
  const rows = [];
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i), n = (k.length + (localStorage.getItem(k) || '').length) * 2;
      total += n; rows.push([k, n]);
    }
  } catch {}
  rows.sort((a, b) => b[1] - a[1]);
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const esc2 = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ours = rows.filter(r => CP_KEYS.test(r[0])).reduce((a, r) => a + r[1], 0);
  let tab = 0; try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k.indexOf(FB) === 0) tab++; } } catch {}
  return `<div class="cp-mug-sum">torn.com storage used: <b>${kb(total)}</b> &middot; Cutpurse: <b>${kb(ours)}</b></div>` +
    (tab ? `<div class="cp-hint" style="color:#fbd38d">Storage is full, so Cutpurse is saving in this tab only.</div>` : '') +
    `<div class="cp-hint">Biggest items (other scripts share this space):</div>` +
    `<div class="cp-hint">Tap a name to peek inside (helps tell which script it belongs to).</div>` +
    rows.slice(0, 8).map(([k, n]) => {
      const mine = CP_KEYS.test(k);
      const open = STORE_PEEK === k;
      let peek = '';
      if (open) { try { peek = (localStorage.getItem(k) || '').slice(0, 220).replace(/[A-Za-z0-9]{16}/g, '****'); } catch {} }
      return `<div class="cp-mug-row"><a class="cp-peek" data-k="${esc2(k)}">${esc2(k.length > 30 ? k.slice(0, 30) + '\u2026' : k)}</a><span>${kb(n)}</span>` +
        (mine ? `<span class="cp-mug-ago">Cutpurse</span>` : `<button class="cp-del" type="button" data-k="${esc2(k)}" style="${STORE_ARM === k ? 'background:#9b2c2c;color:#fff' : ''}">${STORE_ARM === k ? 'Sure?' : 'Clear'}</button>`) + `</div>` +
        (open ? `<div class="cp-hint" style="word-break:break-all;font-family:monospace;background:#1a1a1a;padding:4px 6px;border-radius:4px">${esc2(peek)}${peek.length >= 220 ? '\u2026' : ''}</div>` : '');
    }).join('') +
    `<button class="cp-store-free" type="button">Clear Cutpurse caches</button><span class="cp-hint"> FF scores, rehabs and faction checks reload by themselves. Your list and mug log are kept.</span>`;
}
let STORE_PEEK = '', STORE_ARM = '', STORE_ARM_T;
function wireStorage(container, after) {
  container.addEventListener('click', e => {
    const pk = e.target.closest('.cp-peek');
    if (pk) { STORE_PEEK = STORE_PEEK === pk.dataset.k ? '' : pk.dataset.k; container.innerHTML = storageHTML(); return; }
    const del = e.target.closest('.cp-del');
    if (del) {
      // Two taps: the first arms it ("Sure?"), the second clears. Only ever what you tap.
      const k = del.dataset.k;
      clearTimeout(STORE_ARM_T);
      if (STORE_ARM === k) { try { localStorage.removeItem(k); } catch {} STORE_ARM = ''; if (STORE_PEEK === k) STORE_PEEK = ''; }
      else { STORE_ARM = k; STORE_ARM_T = setTimeout(() => { STORE_ARM = ''; try { container.innerHTML = storageHTML(); } catch {} }, 4000); }
      container.innerHTML = storageHTML();
      return;
    }
    if (!e.target.closest('.cp-store-free')) return;
    CACHE_KEYS.forEach(lsDel);
    after();
  });
}

const TS = (() => {
  const J = k => { try { return JSON.parse(lsGet(k)); } catch { return null; } };
  const H = 3600e3;
  function trimMap(k, maxAge, cap) {
    const o = J(k); if (!o || typeof o !== 'object') return;
    const now = Date.now();
    let ents = Object.entries(o).filter(([, v]) => v && v.t && now - v.t < maxAge).sort((a, b) => b[1].t - a[1].t);
    if (cap) ents = ents.slice(0, cap);
    try { localStorage.setItem(k, JSON.stringify(Object.fromEntries(ents))); } catch { try { localStorage.removeItem(k); } catch {} }
  }
  function prune(hard) {
    trimMap('tal_ff', hard ? 2 * H : 12 * H, hard ? 1500 : 5000);
    trimMap('ths_baz', hard ? H / 2 : 2 * H, 1000);
    trimMap('ths_bazseen', hard ? H / 2 : 2 * H, 1000);
    trimMap('ths_wars', hard ? H / 2 : 2 * H, 500);
    // The mug log is never trimmed: it is kept for good (see KEEP)
    trimMap('cp_abhosp', hard ? H / 2 : 6 * H, 500);
    trimMap('cp_pokerleft', hard ? H / 2 : 6 * H, 200);
    trimMap('cp_names', hard ? 7 * 24 * H : 21 * 24 * H, hard ? 800 : 2000);
    trimMap('tal_drugs', hard ? 6 * H : 24 * H, hard ? 1000 : 3000);
    // The hospital list only ever needs self-hosp players
    for (const hk of ['ths_state', 'ths_state_ab']) {
      const hs = J(hk);
      if (hs && hs.players) {
        for (const id in hs.players) if (!hs.players[id].self) delete hs.players[id];
        try { localStorage.setItem(hk, JSON.stringify(hs)); } catch { try { localStorage.removeItem(hk); } catch {} }
      }
    }
    if (hard) { const ab = J('tal_state'); if (ab && ab.snap) { delete ab.snap; try { localStorage.setItem('tal_state', JSON.stringify(ab)); } catch {} } }
  }
  let err = '';
  // Saved data that can't be rebuilt, versus caches that reload by themselves
  const KEEP = /^(cp_muglog|cp_muggers|cp_session|cp_me|ths_key|tal_ffkey|tal_ffmax|ths_ffmax|cp_hw|cp_pokermin|cp_pokerffmax|cp_mgfly|cp_budget|cp_code)$/;
  function dropCaches() { ['tal_ff', 'tal_drugs', 'ths_baz', 'ths_bazseen', 'ths_wars', 'cp_abhosp', 'cp_hw_seen', 'cp_hw_fired', 'cp_hw_log', 'cp_pokerleft', 'cp_names'].forEach(c => { try { localStorage.removeItem(c); } catch {} }); }
  // raw = store the string exactly as given; otherwise JSON-encode
  function set(k, v, raw) {
    const str = raw ? String(v) : JSON.stringify(v);
    const ok = () => { err = ''; try { sessionStorage.removeItem(FB + k); } catch {} return true; };
    try { localStorage.setItem(k, str); return ok(); } catch {}
    try { prune(false); localStorage.setItem(k, str); return ok(); } catch {}
    try { prune(true); localStorage.setItem(k, str); return ok(); } catch {}
    // Things you can't get back (mug log, muggers, keys...): throw away Cutpurse's own caches completely to make room
    if (KEEP.test(k)) { try { dropCaches(); localStorage.setItem(k, str); return ok(); } catch {} }
    // Last resort for the mug log and muggers: the loader's saved copy of this script (~200 KB). The loader simply downloads it again.
    if (/^(cp_muglog|cp_muggers)$/.test(k)) { try { localStorage.removeItem('cp_code'); localStorage.setItem(k, str); return ok(); } catch {} }
    // Still full (other scripts' data): keep it in this tab too. Never delete the shared copy of something you can't get back.
    if (!KEEP.test(k)) { try { localStorage.removeItem(k); } catch {} }
    try { sessionStorage.setItem(FB + k, str); err = 'torn.com storage is full: saving in this tab only (see Settings > Storage)'; return true; }
    catch (e) { err = 'Can\'t save: browser storage for torn.com is full (' + (e && e.name || e) + ')'; return false; }
  }
  // Anything this tab had to keep to itself goes back to shared storage as soon as there's room
  function flush() {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const sk = sessionStorage.key(i); if (!sk || sk.indexOf(FB) !== 0) continue;
        const k = sk.slice(FB.length), v = sessionStorage.getItem(sk);
        if (k === 'cp_muglog') {   // merge mugs rather than overwrite: other tabs may have logged some too
          let a = {}, b = {}; try { a = JSON.parse(localStorage.getItem(k)) || {}; } catch {} try { b = JSON.parse(v) || {}; } catch {}
          for (const id in b) { const ma = (a[id] && a[id].mugs) || [], seen = new Set(ma.map(m => m.t)); a[id] = { ...(a[id] || {}), ...b[id], mugs: ma.concat((b[id].mugs || []).filter(m => !seen.has(m.t))).sort((x, y) => x.t - y.t) }; }
          if (set(k, a)) {} 
        } else set(k, v, true);
      }
    } catch {}
  }
  return { set, prune, flush, get err() { return err; } };
})();
try { TS.prune(false); TS.flush(); } catch {}
// Xanax box removed (v1.12.0): clear its saved data
try { ['cp_xan', 'cp_xan_chk', 'cp_xan_srv', 'cp_xan_mv', 'cp_xan_open', 'cp_xtab', 'cp_xtab_y'].forEach(k => { localStorage.removeItem(k); sessionStorage.removeItem('cpfb_' + k); }); } catch {}

/* =================== DONATE BUTTON (shared by both panels) =================== */
// Opens your items (drugs) in a new tab and copies the name to paste into "Send". Nothing is sent automatically.
const DONATE_TO = 'J_Sim [3659615]';
const DONATE_CSS = `.cpb-donate{display:block;margin:0;padding:8px 9px;border-top:1px solid #333;background:#0a3d2c;color:#e6f2ec!important;text-align:center;font:600 12px Arial;text-decoration:none;border-radius:0 0 8px 8px}
.cpb-donate:active{background:#006a4e}`;

/* =================== J_SIM BRAND (logo strip at the top of every panel) =================== */
const BRAND_GREEN = '#006a4e';
(function loadBrandFonts() {
  // The logo's two fonts; if they can't load, it falls back to normal fonts and still works
  try {
    if (document.getElementById('jsim-fonts')) return;
    const l = document.createElement('link');
    l.id = 'jsim-fonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Black+Ops+One&family=Permanent+Marker&display=swap';
    (document.head || document.documentElement).appendChild(l);
  } catch {}
})();
const BRAND_CSS = `.cpb-brand{display:flex;align-items:center;gap:8px;padding:5px 9px 5px 8px;background:#dcd8ce;border-radius:8px 8px 0 0;border-bottom:2px solid ${BRAND_GREEN}}
.cpb-brand svg{flex:none;display:block}
.cpb-brand .cpb-title{display:flex;flex-direction:column;line-height:1;min-width:0}
.cpb-brand .cpb-cut{font-family:'Bebas Neue',Impact,'Arial Narrow',sans-serif;font-size:27px;letter-spacing:2px;color:#10251c}
.cpb-brand .cpb-tool{font:italic 700 10px Arial;letter-spacing:.2px;color:${BRAND_GREEN};margin-top:1px;white-space:nowrap}
.cpb-brand .cpb-by{margin-left:auto;display:flex;align-items:center;gap:4px;padding-left:8px;border-left:1px solid #c2bdb1}
.cpb-brand .cpb-words{display:flex;flex-direction:column;line-height:1}
.cpb-brand .cpb-name{font-family:'Permanent Marker','Comic Sans MS',cursive;font-size:14px;color:#10251c;transform:rotate(-4deg);transform-origin:left center}
.cpb-brand .cpb-sub{font-family:'Black Ops One',Impact,sans-serif;font-size:7px;letter-spacing:1.5px;color:${BRAND_GREEN};margin:1px 0 0 2px}`;
const BRAND_SPECKLE = (() => {
  let seed = 7, d = '';
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2, dist = 41 + rnd() * 9, r = 0.6 + rnd() * 1.6;
    const x = 50 + Math.cos(a) * dist, y = 48 + Math.sin(a) * dist;
    d += `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
  }
  return d;
})();
/* =================== KA-CHING ALERT SOUND (shared) =================== */
// "Double ka-ching": drawer clunk + two-note bell, twice. Made on the spot, no sound files.
// Phones only allow sound after you tap the page once, so the first tap anywhere switches audio on.
// The phone can also pause web audio later (screen lock, switching apps, other sounds), so every tap re-wakes it,
// and each alert wakes it before playing.
let KC_AUDIO = null, KC_UNLOCKED = false;
function kcPrime() {
  try {
    KC_AUDIO = KC_AUDIO || new (window.AudioContext || window.webkitAudioContext)();
    if (KC_AUDIO.state !== 'running') KC_AUDIO.resume();
    // iPhones fully switch sound on only when something actually plays inside a tap: play a moment of silence
    const b = KC_AUDIO.createBuffer(1, 1, 22050), src = KC_AUDIO.createBufferSource();
    src.buffer = b; src.connect(KC_AUDIO.destination); src.start(0);
    KC_UNLOCKED = true;
  } catch {}
}
try { ['touchend', 'pointerup', 'click', 'keydown'].forEach(ev => document.addEventListener(ev, kcPrime, true)); } catch {}
// Some app browsers let a page start sound without a tap: try once on load
try {
  const a0 = new (window.AudioContext || window.webkitAudioContext)();
  const r0 = a0.resume();
  setTimeout(() => { if (a0.state === 'running' && !KC_AUDIO) { KC_AUDIO = a0; KC_UNLOCKED = true; } else if (a0 !== KC_AUDIO) { try { a0.close(); } catch {} } }, 600);
  if (r0 && r0.catch) r0.catch(() => {});
} catch {}
// For Settings: is sound ready on this page?
function kcStatus() {
  if (!KC_AUDIO || !KC_UNLOCKED) return 'waiting for a tap on this page';
  return KC_AUDIO.state === 'running' ? 'ready' : 'paused by the phone (tap the page to wake it)';
}
function kaching(single) {   // single = one ring (used for the 30-second warning)
  const a = KC_AUDIO; if (!a) return;
  const go = () => {
    // iPhone can leave audio "running" with its clock frozen (another tab or app took the sound): restart it first
    const t1 = a.currentTime;
    setTimeout(() => {
      if (a.state === 'running' && a.currentTime === t1) {
        try { a.suspend().then(() => a.resume()).then(() => kcPlay(a, single), () => kcPlay(a, single)); } catch { kcPlay(a, single); }
      } else kcPlay(a, single);
    }, 120);
  };
  if (a.state !== 'running') { try { const r = a.resume(); if (r && r.then) { r.then(go, () => {}); return; } } catch {} }
  go();
}
let KC_LAST = null;   // for the alert log: what happened to the last sound
function kcPlay(a, single) {
  KC_LAST = { t: Date.now(), state: a.state, time: a.currentTime };
  try {
    const bell = (t, f, vol, len) => [[1, 1], [2.76, 0.35], [5.4, 0.15]].forEach(([m, g]) => {
      const o = a.createOscillator(), e = a.createGain();
      o.type = 'sine'; o.frequency.value = f * m;
      e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(vol * g, t + 0.005); e.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(e); e.connect(a.destination); o.start(t); o.stop(t + len + 0.05);
    });
    const noise = (t, len, freq, vol, q) => {
      const n = Math.floor(a.sampleRate * len), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(a.destination); src.start(t);
    };
    const ring = t => { noise(t, 0.06, 900, 0.5, 0.8); noise(t + 0.05, 0.04, 2500, 0.25, 2); bell(t + 0.09, 2093, 0.18, 0.5); bell(t + 0.2, 2637, 0.16, 0.9); };
    const t0 = a.currentTime + 0.02;
    ring(t0); if (!single) ring(t0 + 0.38);
    KC_LAST.ok = true;
  } catch (e) { KC_LAST.err = String(e && e.message || e); }
}
// Checked a moment after a sound was asked for: did the phone actually let it run?
function kcReport(cb, asked, t0) {
  setTimeout(() => {
    try {
      const a = KC_AUDIO;
      if (!a) return cb('no sound allowed yet (tap the page)');
      if (!KC_LAST || KC_LAST.t < asked) return cb(`not played (audio was ${a.state}, could not wake it)`);
      if (KC_LAST.err) return cb('failed: ' + KC_LAST.err);
      const moved = a.currentTime - t0;
      cb(a.state === 'running' && moved > 0.3 ? 'played' : `asked, but audio ${a.state === 'running' ? 'clock stuck' : 'is ' + a.state} (phone blocked it)`);
    } catch (e) { cb('?'); }
  }, 1800);
}

/* =================== RANKED WAR CHECK FOR SELF-HOSP ABROAD (shared setting) =================== */
// On by default; turning it off saves API calls
const warCheckOn = () => { try { return lsGet('cp_abwar') !== '0'; } catch { return true; } };

// Fetch helper (used by Check for updates): PDA, Tampermonkey or plain fetch
function httpGetX(url) {
  if (typeof PDA_httpGet === 'function') return PDA_httpGet(url, {});
  if (typeof GM_xmlhttpRequest === 'function') return new Promise((res, rej) => GM_xmlhttpRequest({ method: 'GET', url, timeout: 20000, onload: res, onerror: rej, ontimeout: () => rej(new Error('timeout')) }));
  return fetch(url).then(async r => ({ status: r.status, responseText: await r.text() }));
}

/* =================== CHECK FOR UPDATES (Settings) =================== */
// Fetches the latest copy from GitHub now and hands it to the loader's cache, so a reload starts it
const UPDATE_SRC = 'https://raw.githubusercontent.com/JonSim28/jsim-cutpurse/main/jsim-cutpurse.user.js';
const VIA_LOADER = (() => { try { return typeof __cpPdaKey !== 'undefined' || !!window.__cpLoader; } catch { return !!window.__cpLoader; } })();
const verNum = v => String(v).split('.').map(n => +n || 0).reduce((a, n) => a * 1000 + n, 0);
function updateHTML() {
  return `<div class="cp-h">Updates</div>
    <div class="cp-row"><button class="cp-upd" type="button">Check for updates</button><button class="cp-reload" type="button" style="display:none">Reload now</button></div>
    <div class="cp-hint cp-updmsg">You're on v${SCRIPT_VERSION}. ${VIA_LOADER ? 'Updates also install by themselves (checked every 5 minutes).' : 'This copy was installed directly, so it can\'t update itself: install "J_Sim Cutpurse (auto-updating)" and delete this one.'}</div>`;
}
function wireUpdate(container) {
  if (!container) return;
  container.addEventListener('click', async e => {
    if (e.target.closest('.cp-reload')) { location.reload(); return; }
    const btn = e.target.closest('.cp-upd');
    if (!btn) return;
    const msg = container.querySelector('.cp-updmsg'), rl = container.querySelector('.cp-reload');
    btn.disabled = true; msg.textContent = 'Checking GitHub…';
    try {
      const url = UPDATE_SRC + '?t=' + Date.now();
      let text;
      try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); text = await r.text(); }
      catch { const r = await httpGetX(url); text = r && typeof r === 'object' ? (r.responseText || r.body || r.data || '') : r; }
      const m = /@version\s+([\d.]+)/.exec(text || '');
      if (!m || String(text).indexOf('JSimCutpurse') < 0) throw new Error('the download was not the script');
      const latest = m[1];
      if (verNum(latest) <= verNum(SCRIPT_VERSION)) { msg.textContent = `You're up to date (v${SCRIPT_VERSION}).`; return; }
      if (!VIA_LOADER) { msg.textContent = `v${latest} is out, but this copy was installed directly and can't update itself. Install "J_Sim Cutpurse (auto-updating)" and delete this one.`; return; }
      try { localStorage.setItem('cp_code', text); localStorage.setItem('cp_code_chk', String(Date.now())); try { sessionStorage.removeItem('cp_code'); } catch {} }
      catch { try { localStorage.removeItem('cp_code'); localStorage.setItem('cp_code', text); } catch { try { sessionStorage.setItem('cp_code', text); } catch {} } }
      msg.textContent = `v${latest} downloaded. Reload the page to start it.`;
      rl.style.display = '';
    } catch (err) { msg.textContent = 'Could not check for updates: ' + (err && err.message || err); }
    finally { btn.disabled = false; }
  });
}

/* =================== NAME -> ID BOOK (shared) =================== */
// Learned from profiles you open and from lists that show IDs; lets the poker panel find FF scores and Attack links by name
const NAMES_KEY = 'cp_names';   // lower-case name -> { id, name, t }
const getNames = () => { try { return JSON.parse(lsGet(NAMES_KEY)) || {}; } catch { return {}; } };
function learnName(name, id) {
  if (!name || !id) return;
  const book = getNames(), k = String(name).toLowerCase();
  if (book[k] && book[k].id === +id && Date.now() - book[k].t < 864e5) return;
  book[k] = { id: +id, name: String(name), t: Date.now() };
  TS.set(NAMES_KEY, book);
}

/* =================== MUG LOG (shared) =================== */
// Filled in when YOU open an attack and it ends in a mug: Cutpurse reads the result on that page
const MUG_KEY = 'cp_muglog';   // id -> { name, t: last mug time, mugs: [{ a: amount|null, t }] }
const getMugs = () => { try { return JSON.parse(lsGet(MUG_KEY)) || {}; } catch { return {}; } };
const fmtMoney = n => n == null ? '?' : n >= 1e9 ? '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'b' : n >= 1e6 ? '$' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'm' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'k' : '$' + n;
const agoShort = t => { const m = Math.floor((Date.now() - t) / 60000); return m < 60 ? Math.max(1, m) + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : Math.floor(m / 1440) + 'd'; };
function mugTag(id, mugs) {
  const r = mugs[id];
  if (!r || !r.mugs || !r.mugs.length) return '';
  const last = r.mugs[r.mugs.length - 1];
  const n = r.mugs.length;
  const best = Math.max(0, ...r.mugs.map(m => m.a || 0));
  return `<span class="cp-mug" title="Mugged ${n} time${n === 1 ? '' : 's'}">&#128176; ${fmtMoney(last.a)} &middot; ${agoShort(last.t)} ago${n > 1 ? ' &middot; x' + n : ''}${n > 1 && best > (last.a || 0) ? ' &middot; best ' + fmtMoney(best) : ''}</span>`;
}
/* ---- Trip sessions: from landing in a country until you leave it ---- */
// Torn marks every page: data-abroad / data-traveling / data-country on <body>. Fallbacks: the "Travel Home" button
// (abroad), the flight page (flying) and the out-alert watch's own status check.
const SESSION_KEY = 'cp_session';   // { country, start, end }
const getSession = () => { try { return JSON.parse(lsGet(SESSION_KEY)) || null; } catch { return null; } };
function whereNow(pageOnly) {
  const b = document.body; if (!b) return null;
  const ds = b.dataset || {}, txt = (document.title + ' ' + (b.textContent || '').slice(0, 15000));
  const pretty = c => { c = String(c || '').replace(/[-_]/g, ' ').trim().toLowerCase(); return c === 'uk' ? 'United Kingdom' : c === 'uae' ? 'UAE' : c.replace(/\b\w/g, x => x.toUpperCase()); };
  if (ds.traveling === 'true' || /Remaining Flight Time/i.test(txt)) return { loc: 'flying' };
  if (ds.abroad === 'true' && ds.country && !/^torn$/i.test(ds.country)) return { loc: pretty(ds.country) };
  if (ds.abroad === 'false' || /^torn$/i.test(ds.country || '')) return { loc: 'Torn' };
  if (/Travel Home/.test(txt)) {
    const hm = txt.match(new RegExp('\\b(' + Object.keys(HOSP_ADJ).join('|') + ') Hospital\\b')), pm = txt.match(/People in ([A-Z][A-Za-z ]+?) active/);
    return { loc: hm ? HOSP_ADJ[hm[1]] : pm ? pm[1].trim() : 'abroad' };
  }
  if (pageOnly) return null;
  try { const me = JSON.parse(lsGet('cp_hw_me') || 'null'); if (me && Date.now() - me.t < 120000) return { loc: me.loc === 'abroad' ? 'abroad' : me.loc }; } catch {}
  return null;   // can't tell on this page
}
function trackSession() {
  const w = whereNow(); if (!w) return;
  const s0 = getSession(), now = Date.now();
  if (w.loc === 'Torn' || w.loc === 'flying') {
    if (s0 && !s0.end) TS.set(SESSION_KEY, { ...s0, end: now });          // left the country
  } else if (!s0 || s0.end || (s0.country !== w.loc && w.loc !== 'abroad' && s0.country !== 'abroad')) {
    TS.set(SESSION_KEY, { country: w.loc, start: now, end: 0 });         // landed: a new session
  } else if (s0.country === 'abroad' && w.loc !== 'abroad') TS.set(SESSION_KEY, { ...s0, country: w.loc });
}
setTimeout(() => { try { trackSession(); } catch {} }, 0); setInterval(() => { try { trackSession(); } catch {} }, 30000);   // after the rest of the script has loaded
// Where mugs come from: the Torn API check (and the attack page, when it can be read)
function attackCheckin() {
  try {
    const api = JSON.parse(lsGet('cp_mugapi') || 'null');
    if (api && (api.ok || api.err)) {
      if (api.err16) return '<div class="cp-hint" style="color:#feb2b2">Your API key can\'t see your attacks, so mugs can\'t be logged. Use a Limited (or Full) access key in Settings &rarr; API key.</div>';
      if (api.err && !(api.ok && api.ok > (api.chk || 0) - 300000)) return `<div class="cp-hint" style="color:#feb2b2">Mug check: ${String(api.err).replace(/[<>&]/g, '')}</div>`;
      return `<div class="cp-hint">Mugs are read from your Torn attacks (checked ${agoShort(api.ok)} ago).</div>`;
    }
    const a = JSON.parse(lsGet('cp_atk_seen') || 'null');
    const e = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return !a ? '<div class="cp-hint">Cutpurse hasn\'t run on an attack page on this device yet.</div>'
      : `<div class="cp-hint">Last attack page: ${agoShort(a.t)} ago${a.logged ? ' &middot; mug logged' : a.snip ? ' &middot; result seen but not logged: &ldquo;' + e(a.snip) + '&rdquo;' : ' &middot; no result seen'}</div>`;
  } catch { return ''; }
}
function mugLogHTML(mugs) {
  const all = [];
  for (const id in mugs) for (const m of (mugs[id].mugs || [])) all.push({ id, name: mugs[id].name || '#' + id, a: m.a, t: m.t });
  all.sort((x, y) => y.t - x.t);
  if (!all.length && !(getSession() && getSession().start)) return '<div class="cp-mug-empty">No mugs logged yet. Open an attack from the list; when it ends in a mug, it is logged here.</div>' + attackCheckin();
  const week = all.filter(m => Date.now() - m.t < 7 * 864e5);
  const total = week.reduce((s, m) => s + (m.a || 0), 0);
  const esc2 = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  try { trackSession(); } catch {}
  const ses = getSession();
  let sesLine = '';
  if (ses && ses.start) {
    const inS = all.filter(m => m.t >= ses.start && (!ses.end || m.t <= ses.end)), sTot = inS.reduce((s, m) => s + (m.a || 0), 0);
    const hm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    sesLine = `<div class="cp-mug-sum">${ses.end ? 'Last session' : 'This session'} (${esc2(ses.country)}, ${ses.end ? hm(ses.start) + '–' + hm(ses.end) : 'since ' + hm(ses.start)}): <b>${inS.length}</b> mug${inS.length === 1 ? '' : 's'} &middot; <b>${fmtMoney(sTot)}</b></div>`;
  }
  const atkLine = attackCheckin();
  return sesLine + atkLine + `<div class="cp-mug-sum">Last 7 days: <b>${week.length}</b> mug${week.length === 1 ? '' : 's'} &middot; <b>${fmtMoney(total)}</b></div>` + `<div class="cp-mug-sum">All time: <b>${all.length}</b> mug${all.length === 1 ? '' : 's'} &middot; <b>${fmtMoney(all.reduce((t, m) => t + (m.a || 0), 0))}</b></div>` +
    all.slice(0, 12).map(m => `<div class="cp-mug-row"><a href="/profiles.php?XID=${m.id}" target="_blank" rel="noopener">${esc2(m.name)}</a><span>${fmtMoney(m.a)}</span><span class="cp-mug-ago">${agoShort(m.t)} ago</span></div>`).join('') +
    `<button class="cp-mug-clear" type="button">Clear mug log</button>`;
}
function wireMugClear(container, after) {
  container.addEventListener('click', e => {
    if (!e.target.closest('.cp-mug-clear')) return;
    try { lsDel(MUG_KEY); } catch {}
    after();
  });
}

/* =================== KNOWN MUGGERS (shared) =================== */
// Players seen on the attack page while you're on it (other attackers on the same target).
// Their whereabouts are only checked while you're abroad, each timed by flight times so anyone heading your way is
// seen while still in the air (see mgNextMs). FF scores come from FF Scouter (not the Torn API).
const MUGGER_KEY = 'cp_muggers';   // key -> { id, name, n, first, last, st: { state, desc, t } }
const getMuggers = () => { try { return JSON.parse(lsGet(MUGGER_KEY)) || {}; } catch { return {}; } };
function cpKey() { try { return JSON.parse(lsGet('ths_key') || '""') || lsGet('tal_ffkey') || (PDA_KEY_IN.indexOf('###') === 0 ? '' : PDA_KEY_IN); } catch { return ''; } }
const getMe = () => { try { return JSON.parse(lsGet('cp_me')) || null; } catch { return null; } };
async function loadMe() {
  const me = getMe(); if (me && Date.now() - me.t < 864e5) return me;
  const k = cpKey(); if (!k) return me;
  try { const j = await tornApi(`https://api.torn.com/user/?selections=basic&key=${encodeURIComponent(k)}&comment=CutpurseMe`, 'b'); if (j && j.player_id) { const v = { id: +j.player_id, name: j.name || '', t: Date.now() }; TS.set('cp_me', v); return v; } } catch {}
  return me;
}
function addMugger(id, name, why) {
  if (!id && !name) return;
  const me = getMe(); if (me && ((id && +id === me.id) || (name && me.name && name.toLowerCase() === me.name.toLowerCase()))) return;
  if (!id && name) { const k = getNames()[name.toLowerCase()]; if (k) id = k.id; }
  const all = getMuggers(), key = id ? String(id) : 'n:' + name.toLowerCase(), now = Date.now();
  // a name-only entry becomes an ID entry once we learn the ID
  if (id && name && all['n:' + name.toLowerCase()]) { const old = all['n:' + name.toLowerCase()]; delete all['n:' + name.toLowerCase()]; all[key] = { ...old, ...(all[key] || {}), id: +id }; }
  const m = all[key] || { id: id ? +id : 0, name: name || '#' + id, n: 0, first: now, last: 0 };
  if (name) m.name = name;
  if (now - (m.last || 0) > 10 * 60000) m.n = (m.n || 0) + 1;   // one sighting per 10 minutes
  m.last = now; m.why = why || m.why;
  all[key] = m; TS.set(MUGGER_KEY, all);
}
// Where they are, from a Torn status: "In Japan", "Traveling to Japan", "Returning to Torn from Japan", "Okay" (in Torn)...
function muggerPlace(m) {
  const st = m.st; if (!st) return { text: m.id ? 'not checked yet' : 'no ID yet', where: '' };
  const d = String(st.desc || ''), ago = agoShort(st.t);
  if (st.state === 'Abroad') return { text: d + ' · ' + ago + ' ago', where: d.replace(/^In /, '') };
  if (st.state === 'Traveling') { const to = (d.match(/Traveling to (.+)$/) || [])[1]; return { text: d + ' · ' + ago + ' ago', where: to ? to : '', flying: true }; }
  if (st.state === 'Hospital' && muggerHospCountry(d)) return { text: d + ' · ' + ago + ' ago', where: muggerHospCountry(d) };
  return { text: (st.state === 'Okay' ? 'In Torn' : d || st.state) + ' · ' + ago + ' ago', where: 'Torn' };
}
function muggersHTML(here) {
  const all = Object.entries(getMuggers()).sort((a, b) => b[1].last - a[1].last);
  let ffc = {}; try { ffc = JSON.parse(lsGet('tal_ff')) || {}; } catch {}
  // Online / Idle / Offline as of their last check
  const actDotM = m => {
    const a = String((m.st && m.st.act) || '').toLowerCase();
    const col = a === 'online' ? '#38a169' : a === 'idle' ? '#d69e2e' : a === 'offline' ? '#718096' : '';
    return col ? `<i title="${a[0].toUpperCase() + a.slice(1)} (as of last check)" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${col};margin-right:5px;vertical-align:0"></i>` : '';
  };
  const ffBadge = m => {
    const f = m.id && ffc[m.id];
    if (!m.id) return '<span class="cp-mg-ff" style="background:#3a3a3a">FF ?</span>';
    if (!f) return '<span class="cp-mg-ff" style="background:#3a3a3a">FF &hellip;</span>';
    if (f.ff == null) return '<span class="cp-mg-ff" style="background:#3a3a3a">FF ?</span>';
    const col = f.ff < 2 ? '#2b6cb0' : f.ff < 3.5 ? '#2f855a' : f.ff < 4.5 ? '#c05621' : '#c53030';
    return `<span class="cp-mg-ff" style="background:${col}">FF ${(+f.ff).toFixed(2)}${f.bs ? ' <span style="font-weight:400">' + String(f.bs).replace(/[<>&"]/g, '') + '</span>' : ''}</span>`;
  };
  const esc2 = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (!all.length) return '<div class="cp-mug-empty">None yet. Anyone else seen on the attack page while you are on it is added here.</div>';
  const ab = myAbroad(), cls = FLY_CLASSES[mgFly()];
  const how = `<div class="cp-mug-empty" style="font-style:normal">${ab ? `In ${esc2(ab)}: each is re-checked in time to see them on the way here (timed by ${cls} flights)` : 'Whereabouts are only checked while you\'re abroad'} <button class="cp-mg-fly" type="button" style="padding:1px 7px">Flight: ${cls}</button></div>`;
  return how + all.slice(0, 40).map(([k, m]) => {
    const pl = muggerPlace(m), same = here && pl.where && pl.where.toLowerCase() === String(here).toLowerCase();
    return `<div class="cp-mug-row" style="display:block${same ? ';background:#4a2a10' : ''}"><a ${m.id ? `href="/profiles.php?XID=${m.id}" target="_blank" rel="noopener"` : ''} style="display:inline">${actDotM(m)}${esc2(m.name)}</a> ${ffBadge(m)}${same ? ' <b style="color:#fbd38d">&#9888; same place as you</b>' : ''}<button class="cp-mg-del" data-k="${esc2(k)}" type="button" style="float:right;padding:0 6px" aria-label="Remove">&times;</button><br><span class="cp-mug-ago" style="width:auto;text-align:left">${esc2(pl.text)} &middot; seen ${m.n || 1}x, last ${agoShort(m.last)} ago${m.muggedYou && m.muggedYou.length ? ` &middot; <b style="color:#feb2b2">mugged you ${m.muggedYou.length}x</b>` : ''}</span></div>`;
  }).join('') + '<button class="cp-mg-clear" type="button">Clear muggers list</button>';
}
// Known muggers heading folds the list away (remembered)
document.addEventListener('click', e => {
  const h = e.target.closest && e.target.closest('.cp-mg-head'); if (!h) return;
  let open = true; try { open = lsGet('cp_mg_open') !== '0'; } catch {}
  TS.set('cp_mg_open', open ? '0' : '1', true); mgFold();
}, true);
function mgFold() {
  let open = true; try { open = lsGet('cp_mg_open') !== '0'; } catch {}
  document.querySelectorAll('.cp-mg-head').forEach(h => {
    const box = document.getElementById(h.dataset.for), n = Object.keys(getMuggers()).length;
    if (box) box.style.display = open ? '' : 'none';
    h.innerHTML = `${open ? '&#9662;' : '&#9656;'} Known muggers <span style="color:#9fb3aa;font-weight:400">(${n})</span>`;
  });
}
function wireMuggers(container, after) {
  container.addEventListener('click', e => {
    const d = e.target.closest('.cp-mg-del');
    if (d) { const all = getMuggers(); delete all[d.dataset.k]; TS.set(MUGGER_KEY, all); after(); return; }
    if (e.target.closest('.cp-mg-clear')) { lsDel(MUGGER_KEY); after(); return; }
    if (e.target.closest('.cp-mg-fly')) { TS.set('cp_mgfly', String((mgFly() + 1) % 4), true); after(); }
  });
}
// One-way flight minutes from Torn: Standard, Airstrip, Private (WLT), Business class
const FLIGHT_MIN = { 'mexico': [26, 18, 13, 8], 'cayman islands': [35, 25, 18, 11], 'canada': [41, 29, 20, 12], 'hawaii': [134, 94, 67, 40], 'united kingdom': [159, 111, 80, 48], 'argentina': [167, 117, 83, 50], 'switzerland': [175, 123, 88, 53], 'japan': [225, 158, 113, 68], 'china': [242, 169, 121, 72], 'uae': [271, 190, 135, 81], 'south africa': [297, 208, 149, 89] };
const FLY_CLASSES = ['Standard', 'Airstrip', 'Private', 'Business'];
const mgFly = () => { const v = parseInt(lsGet('cp_mgfly'), 10); return v >= 0 && v <= 3 ? v : 1; };   // default Airstrip
// The country you're in ('' in Torn or flying)
function myAbroad() {
  let c = ''; try { const w = whereNow(); c = w && w.loc; if (c === 'abroad') { const s = getSession(); c = s && !s.end ? s.country : ''; } } catch {}
  return c && FLIGHT_MIN[String(c).toLowerCase()] ? c : '';
}
const flightMs = c => { const r = FLIGHT_MIN[String(c || '').toLowerCase()]; return r ? r[mgFly()] * 60000 : 0; };
// When a mugger next needs checking, from where they were: the earliest they could be in the air to you, plus half
// that flight (so they're seen "Traveling to ..." before they land). In Torn: half the flight to you.
// In another country: their flight home first. Never sooner than 5 minutes.
function mgNextMs(st, here) {
  const half = Math.max(5 * 60000, flightMs(here) / 2), d = String((st && st.desc) || ''), same = c => String(c).toLowerCase() === String(here).toLowerCase();
  if (!st) return half;
  if (st.state === 'Abroad') { const c = d.replace(/^In /, ''); return same(c) ? half : flightMs(c) + half; }
  if (st.state === 'Traveling') { const to = (d.match(/^Traveling to (.+)$/) || [])[1]; return !to || same(to) || /^torn$/i.test(to) ? half : flightMs(to) + half; }   // they land there, then fly home first
  if (st.state === 'Hospital') { const c = muggerHospCountry(d); return c && !same(c) ? flightMs(c) + half : half; }
  return half;
}
// "In a Japanese hospital for 20 mins" -> Japan
function muggerHospCountry(d) { const m = String(d || '').match(/In an? ([A-Z][a-z]+(?: [A-Z][a-z]+)?) hospital/); return m && HOSP_ADJ[m[1]] ? HOSP_ADJ[m[1]] : ''; }
// Warning line for the abroad panels: known muggers here, and on their way here
function muggerBanner(country, esc3) {
  if (!country) return '';
  const all = muggersIn(country), here = all.filter(m => !muggerPlace(m).flying), coming = all.filter(m => muggerPlace(m).flying);
  if (!all.length) return '';
  const names = l => l.slice(0, 5).map(m => esc3(m.name) + (m.id && m.ffv != null ? ' (FF ' + m.ffv.toFixed(2) + ')' : '')).join(', ') + (l.length > 5 ? ' +' + (l.length - 5) : '');
  return `<div class="landed miss" style="background:#4a2a10;color:#fff;font-weight:700;padding:7px 9px">&#9888; ${here.length ? `Known mugger${here.length === 1 ? '' : 's'} here: ${names(here)}` : ''}${here.length && coming.length ? '<br>' : ''}${coming.length ? `&#9992; On the way here: ${names(coming)}` : ''}</div>`;
}
// Known muggers in a country (for the warning line on the People page)
function muggersIn(country) {
  let ffc = {}; try { ffc = JSON.parse(lsGet('tal_ff')) || {}; } catch {}
  return Object.values(getMuggers()).filter(m => { const pl = muggerPlace(m); return pl.where && pl.where.toLowerCase() === String(country).toLowerCase(); })
    .map(m => ({ ...m, ffv: m.id && ffc[m.id] && ffc[m.id].ff != null ? +ffc[m.id].ff : null }));
}

/* =================== JOB CHECK: 7-star clothing store = 75% mug protection (shared) =================== */
// A player's job comes free with every profile call Cutpurse already makes (hospital lists, out-alert watch).
// The company's star rating needs one call per company (cached for a day), and only for clothing store workers.
const CLOTHING_TYPE = 5;                 // Torn company type: Clothing Store
const JOB_TTL = 24 * 3600e3;
const getJobs = () => { try { return JSON.parse(lsGet('cp_jobs')) || {}; } catch { return {}; } };
const getComps = () => { try { return JSON.parse(lsGet('cp_comps')) || {}; } catch { return {}; } };
// Save the job out of a Torn profile reply
function noteJob(id, j) {
  if (!id || !j || typeof j !== 'object') return;
  const jb = j.job || {}, cid = +jb.company_id || 0;
  const jobs = getJobs(), old = jobs[id];
  const v = { cid, ctype: jb.company_type != null ? +jb.company_type : (cid ? null : 0), t: Date.now() };
  if (old && old.cid === v.cid && old.ctype === v.ctype && Date.now() - old.t < 3600e3) return;   // nothing new
  jobs[id] = v;
  for (const k in jobs) if (Date.now() - jobs[k].t > 3 * JOB_TTL) delete jobs[k];
  TS.set('cp_jobs', jobs);
}
const jobFresh = id => { const v = getJobs()[id]; return !!(v && Date.now() - v.t < JOB_TTL); };
// Company star ratings, one call per company, in the background (low priority: leaves room for the out-alert watch)
let compQ = [], compBusy = false;
function wantComp(cid) {
  if (!cid) return;
  const c = getComps()[cid]; if (c && Date.now() - c.t < JOB_TTL) return;
  if (!compQ.includes(cid)) compQ.push(cid);
  if (!compBusy) runComps();
}
async function runComps() {
  compBusy = true;
  try {
    while (compQ.length) {
      const cid = compQ.shift(), k = cpKey(); if (!k) break;
      const c0 = getComps()[cid]; if (c0 && Date.now() - c0.t < JOB_TTL) continue;
      for (let i = 0; i < 120 && !apiRoom(15); i++) await new Promise(r => setTimeout(r, 500));
      try {
        const j = await tornApi(`https://api.torn.com/company/${cid}?selections=profile&key=${encodeURIComponent(k)}&comment=CutpurseJobs`, 's');
        if (j.error) { if ([2, 5, 10, 13, 16].includes(j.error.code)) break; continue; }
        const co = j.company || {}, all = getComps();
        all[cid] = { stars: +co.rating || 0, type: +co.company_type || 0, name: String(co.name || '').slice(0, 40), t: Date.now() };
        for (const x in all) if (Date.now() - all[x].t > 3 * JOB_TTL) delete all[x];
        TS.set('cp_comps', all);
      } catch {}
      await new Promise(r => setTimeout(r, 400));
    }
  } finally { compBusy = false; }
}
// What to show for a player: '' (no protection / not known), or a tag. ask = allowed to look the company up now.
function jobTag(id, ask) {
  const jb = getJobs()[id]; if (!jb || !jb.cid) return '';
  const c = getComps()[jb.cid];
  const type = jb.ctype != null ? jb.ctype : c ? c.type : null;
  if (type != null && type !== CLOTHING_TYPE) return '';
  if (!c || Date.now() - c.t > JOB_TTL) { if (ask) wantComp(jb.cid); return type === CLOTHING_TYPE ? '<span class="cp-job" style="background:#4a4a4a">&#128085; Clothing store &middot; stars&hellip;</span>' : ''; }
  if (c.type !== CLOTHING_TYPE) return '';
  return c.stars >= 7 ? `<span class="cp-job" title="${c.stars}-star clothing store: mugs take 75% less">&#128737; ${c.stars}&#9733; clothing &middot; 75% mug protection</span>` : '';
}

/* =================== SETTINGS MENU STYLES (shared) =================== */
const SETTINGS_CSS = `.cp-gear{background:#2d3b35!important;color:#e6f2ec!important;border:0;border-radius:4px;padding:4px 9px!important;font:700 11px Arial!important}
.cp-gear.on{background:#006a4e!important}
.cp-set{display:none;flex:none;flex-direction:column;gap:7px;padding:8px 9px;border-bottom:1px solid #333;background:#232826;max-height:42vh;overflow-y:auto}
#tal .list,#ths .list{flex:1 1 auto;min-height:60px}
.cpb-brand,#tal header,#ths header,#tal .foot,#ths .foot,.cpb-donate{flex:none}
.cp-set.on{display:flex}
.cp-set .cp-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cp-set .cp-lbl{flex:0 0 74px;color:#9fb3aa;font:700 11px Arial}
.cp-set .cp-hint{color:#8a9a93;font-size:11px}
.cp-set button{background:#444;color:#ddd;border:0;border-radius:4px;padding:4px 9px;font-size:11px}
.cp-set .keyrow{padding:0!important;border:0!important;background:none!important}
.cp-set .cp-h{margin-top:4px;padding-top:7px;border-top:1px solid #333;color:#e6f2ec;font:700 11px Arial;letter-spacing:.5px;text-transform:uppercase}
.cp-mug{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;background:#5f4b0f;color:#fefcbf;font:700 10px Arial;vertical-align:1px}
.cp-mug-sum{color:#ddd;font-size:12px}
.cp-mug-row{display:flex;gap:8px;align-items:center;font-size:12px;padding:3px 0;border-bottom:1px solid #2c2c2c}
.cp-mug-row a{flex:1;min-width:0;color:#7fb3ff!important;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cp-mug-row span{color:#fefcbf;font-weight:700}
.cp-mug-row .cp-mug-ago{color:#999;font-weight:400;width:54px;text-align:right}
.cp-mug-empty{color:#999;font-size:11px;font-style:italic}
.cp-mug-clear,.cp-store-free{align-self:flex-start;margin-top:4px}
.cp-job{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;background:#9b2c2c;color:#fff;font:700 10px Arial;vertical-align:1px;white-space:nowrap}
.cp-mg-ff{display:inline-block;padding:1px 5px;border-radius:3px;color:#fff;font:700 10px Arial;vertical-align:1px}
.cp-set .cp-del{padding:2px 8px;margin-left:4px}
.cp-peek{cursor:pointer;text-decoration:underline dotted!important}`;

function brandHTML(tool) {
  return `<div class="cpb-brand">
    <svg width="30" height="30" viewBox="0 0 100 100" role="img" aria-label="Cutpurse logo: a coin sliced through">
      <circle cx="50" cy="50" r="40" fill="${BRAND_GREEN}"></circle>
      <circle cx="50" cy="50" r="31" fill="none" stroke="#dcd8ce" stroke-width="3" opacity="0.35"></circle>
      <text x="50" y="64" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="40" fill="#dcd8ce">$</text>
      <path d="M10 84 L90 16" stroke="#dcd8ce" stroke-width="9" stroke-linecap="round"></path>
      <path d="M14 82 L86 20" stroke="#10251c" stroke-width="3" stroke-linecap="round"></path>
    </svg>
    <div class="cpb-title"><span class="cpb-cut">CUTPURSE</span><span class="cpb-tool">${tool}</span></div>
    <div class="cpb-by" title="Made by J_Sim [3659615]">
      <svg width="20" height="22" viewBox="0 0 100 108" aria-hidden="true">
        <path d="${BRAND_SPECKLE}" fill="${BRAND_GREEN}" fill-opacity="0.6"></path>
        <circle cx="50" cy="48" r="40" fill="${BRAND_GREEN}"></circle>
        <rect x="30" y="80" width="5" height="18" rx="2.5" fill="${BRAND_GREEN}"></rect>
        <rect x="47" y="84" width="4" height="22" rx="2" fill="${BRAND_GREEN}"></rect>
        <rect x="66" y="78" width="5" height="13" rx="2.5" fill="${BRAND_GREEN}"></rect>
        <text x="50" y="68" text-anchor="middle" font-family="Black Ops One, Impact, sans-serif" font-size="58" fill="#dcd8ce">J</text>
      </svg>
      <div class="cpb-words"><span class="cpb-name">J_Sim</span><span class="cpb-sub">SCRIPTS</span></div>
    </div>
  </div>`;
}
function donateHTML() {
  return `<a class="cpb-donate" href="/item.php#drugs-items" target="_blank" rel="noopener" title="Opens your drugs. Choose Xanax, tap Send, paste the name and send 1.">💊 Support the script: send 1 Xanax to ${DONATE_TO}</a>`;
}
function wireDonate(container) {
  const a = container.querySelector('.cpb-donate');
  if (!a) return;
  a.addEventListener('click', () => {
    try { navigator.clipboard && navigator.clipboard.writeText(DONATE_TO); } catch {}
    const old = a.textContent;
    a.textContent = `Copied "${DONATE_TO}" · choose Xanax → Send → paste`;
    setTimeout(() => { a.textContent = old; }, 5000);
  });
}

/* =================== TORN CHAT ABOVE CUTPURSE =================== */
// Cutpurse's panels sit on layer ~99990. Torn's chat windows are lifted above that, so chat is always in front.
// (Pop-up alerts still show on top of everything.)
guard('ChatFront', function () {
  const lift = () => {
    try {
      document.querySelectorAll('[id*="chat" i], [class*="chat" i]').forEach(el => {
        if (el.closest('#tal, #ths, #cpk')) return;
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
        if ((parseInt(cs.zIndex, 10) || 0) < 99995) el.style.setProperty('z-index', '99995', 'important');
      });
    } catch {}
  };
  lift(); setInterval(lift, 2000);
});

/* =================== SELF-HOSP WATCH (every Torn page) =================== */
// Like the war script's fast checks: once your hospital list is built, Cutpurse rotates through the self-hosp
// players who are Online or Idle, checking one profile at a time (60 a minute by default), and alerts you the
// moment one comes out of hospital, including early (revived or medded out). Runs on any Torn page that is on
// screen, in one tab at a time, so the calls are never doubled. It only reads the API: it never loads a page.
// "Japanese Hospital" -> "Japan"
const HOSP_ADJ = { Mexican: 'Mexico', Caymanian: 'Cayman Islands', Canadian: 'Canada', Hawaiian: 'Hawaii', British: 'United Kingdom', Argentinian: 'Argentina', Argentine: 'Argentina', Swiss: 'Switzerland', Japanese: 'Japan', Chinese: 'China', Emirati: 'UAE', 'South African': 'South Africa' };
const placeOfHospLabel = label => { const m = String(label || '').match(/^(.+?) Hospital$/); return m && HOSP_ADJ[m[1]] ? HOSP_ADJ[m[1]] : ''; };
// Clears both hospital lists (Torn's and abroad), which also stops the out-alert watch
function clearHospLists() { ['ths_state', 'ths_state_ab', 'cp_hw_seen', 'cp_hw_out'].forEach(lsDel); }
// Alert log (Settings): what fired, when, and whether sound could play
function hwLog(text) {
  try {
    const l = JSON.parse(lsGet('cp_hw_log') || '[]');
    l.unshift({ t: Date.now(), text, page: location.pathname.replace(/^\//, '').replace('.php', '') || 'home', v: SCRIPT_VERSION });
    TS.set('cp_hw_log', l.slice(0, 25));
  } catch {}
}
const hwCfg = () => { let c = {}; try { c = JSON.parse(lsGet('cp_hw')) || {}; } catch {} return { on: c.on !== false, soon: c.soon !== false }; };

/* =================== API BUDGET (every Torn API call goes through here) =================== */
// Torn allows 100 calls a minute per player, across all keys. Cutpurse counts its own calls over the last minute
// (all tabs) and stays under your budget (default 85, leaving room for Torn PDA's own calls).
// Scans and background checks go first; the out-alert watch spends whatever is left.
const API_LOG = 'cp_apilog';
const apiBudget = () => { const v = parseInt(lsGet('cp_budget'), 10); return v >= 20 && v <= 100 ? v : 85; };
function apiRecent() { try { const now = Date.now(); return (JSON.parse(localStorage.getItem(API_LOG) || '[]')).filter(e => now - e.t < 60000); } catch { return []; } }
function apiHeld() { try { return +localStorage.getItem('cp_apihold') > Date.now(); } catch { return false; } }
function apiNote(k) { const l = apiRecent(); l.push({ t: Date.now(), k }); try { localStorage.setItem(API_LOG, JSON.stringify(l)); } catch {} }
// Room for one more call now? (reserve = calls to leave free for others)
const apiRoom = reserve => !apiHeld() && apiRecent().length < apiBudget() - (reserve || 0);
// k: 'w' out-alert watch, 's' page scans, 'b' background. Waits (up to 2 minutes) for room in the budget.
async function tornApi(url, k) {
  for (let i = 0; i < 240 && !apiRoom(0); i++) await new Promise(r => setTimeout(r, 500));
  apiNote(k || 'b');
  const j = await (await fetch(url)).json();
  if (j && j.error && j.error.code === 5) { try { localStorage.setItem('cp_apihold', String(Date.now() + 20000)); } catch {} }   // Torn says too many: everyone waits 20s
  return j;
}
// For footers: "API 82/85 a min: watch 74 · scans 6 · background 2"
function apiLine() {
  const l = apiRecent(), n = k => l.filter(e => e.k === k).length;
  return `API ${l.length}/${apiBudget()} a min: watch ${n('w')} \u00b7 scans ${n('s')} \u00b7 background ${n('b')}` + (apiHeld() ? ' \u00b7 Torn said too many, pausing' : '');
}
guard('HospWatch', function () {
  // Same id for this tab across page changes, so the watch carries straight on when you move between pages
  const TAB = (() => { try { let t = sessionStorage.getItem('cp_hw_tab'); if (!t) { t = Math.random().toString(36).slice(2); sessionStorage.setItem('cp_hw_tab', t); } return t; } catch { return Math.random().toString(36).slice(2); } })();
  window.addEventListener('pagehide', () => { try { const l = JSON.parse(localStorage.getItem('cp_hw_lease') || 'null'); if (l && l.tab === TAB) localStorage.setItem('cp_hw_lease', JSON.stringify({ tab: TAB, t: 0 })); } catch {} });
  const J = (k, d) => { try { const v = lsGet(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const key = () => { const k = J('ths_key', ''); if (k) return k; return PDA_KEY_IN.indexOf('###') === 0 ? '' : PDA_KEY_IN; };
  const st = document.createElement('style');
  st.textContent = `#cp-toasts{position:fixed;left:50%;transform:translateX(-50%);top:64px;z-index:2147483647;display:flex;flex-direction:column;gap:6px;width:min(380px,calc(100vw - 24px));pointer-events:none}
  .cp-toast{pointer-events:auto;display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:10px;background:#0a3d2c;color:#e6f2ec;font:700 13px Arial;box-shadow:0 4px 14px #000a;border:2px solid #38a169}
  .cp-toast.early{border-color:#ed8936;background:#4a2a10}
  .cp-toast.soon{border-color:#ecc94b;background:#3d3412}
  .cp-toast .t{flex:1;min-width:0}
  .cp-toast a{background:#9b2c2c;color:#fff!important;border-radius:4px;padding:5px 9px;text-decoration:none;white-space:nowrap}
  .cp-toast button{border:0;background:none;color:#ccc;font:700 15px Arial;padding:0 2px;cursor:pointer}`;
  document.head.appendChild(st);
  const box = Object.assign(document.createElement('div'), { id: 'cp-toasts' });
  box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
  document.body.appendChild(box);
  function toast(text, id, cls, ms) {
    const t = document.createElement('div');
    t.className = 'cp-toast ' + (cls || '');
    t.innerHTML = `<span class="t"></span>${id ? `<a href="/loader.php?sid=attack&user2ID=${id}" target="_blank" rel="noopener">Attack</a>` : ''}<button type="button" aria-label="Close">&times;</button>`;
    t.querySelector('.t').textContent = text;
    t.querySelector('button').onclick = () => t.remove();
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => t.remove(), ms || 15000);
  }
  // Each alert once PER TAB (kept across page changes in that tab), so the tab you're looking at always gets it.
  // PDA keeps background tabs awake, so "first tab wins" could send an alert to a tab you couldn't see or hear.
  function fire(tag, fn) {
    let f = {}; try { f = JSON.parse(sessionStorage.getItem('cp_hw_shown') || '{}'); } catch {}
    const now = Date.now();
    if (f[tag]) return;
    for (const k in f) if (now - f[k] > 10 * 60000) delete f[k];   // the same player can be alerted again after 10 minutes (a new hospital stay)
    if (f[tag]) return;
    f[tag] = now; try { sessionStorage.setItem('cp_hw_shown', JSON.stringify(f)); } catch {}
    fn();
  }
  // Tell every tab that someone is out (the profile checks run in one tab only)
  function markOut(p, early) {
    const o = J('cp_hw_out', {});
    if (!o[p.id] || Date.now() - (o[p.id].t || o[p.id]) > 10 * 60000) { o[p.id] = { t: Date.now(), early: !!early, name: p.name }; TS.set('cp_hw_out', o); }
  }
  function outAlert(p, early) {
    markOut(p, early);
    fire(`out-${p.id}`, () => {
      const before = kcStatus(), asked = Date.now() - 1, t0 = KC_AUDIO ? KC_AUDIO.currentTime : 0;
      try { kaching(); } catch {}
      kcReport(r => hwLog(`${early ? 'OUT EARLY' : 'OUT'} ${p.name} · before: ${before} · sound ${r}`), asked, t0);
      try { navigator.vibrate && navigator.vibrate(early ? [250, 100, 250, 100, 250] : [200, 100, 200]); } catch {}
      toast(early ? `⚡ ${p.name} is out early (revived or medded out)` : `✅ ${p.name} is out of hospital`, p.id, early ? 'early' : '');
    });
  }
  // Where you are: read free from the page (Torn marks every page), otherwise your own status once a minute
  let meBusy = false;
  async function whereAmI(k, now) {
    try { const w = whereNow(true); if (w && w.loc && w.loc !== 'abroad') { const v = { loc: w.loc, t: now }; const o = J('cp_hw_me', null); if (!o || o.loc !== v.loc || now - o.t > 30000) TS.set('cp_hw_me', v); return v; } } catch {}
    const me = J('cp_hw_me', null);
    if ((me && now - me.t < 60000) || meBusy) return me;
    meBusy = true;
    try {
      const j = await tornApi(`https://api.torn.com/user/?selections=profile&key=${encodeURIComponent(k)}&comment=CutpurseWatch`, 'b');
      if (!j.error) {
        const st2 = j.status || {}, d = String(st2.description || '');
        let loc;
        if (st2.state === 'Traveling' || /^Traveling|^Returning/i.test(d)) loc = 'flying';
        else if (st2.state === 'Abroad') loc = (d.match(/^In (.+)$/) || [])[1] || 'abroad';
        else { const hm = d.match(/In an? ([A-Z][a-z]+(?: [A-Z][a-z]+)?) hospital/); loc = hm && HOSP_ADJ[hm[1]] ? HOSP_ADJ[hm[1]] : 'Torn'; }
        if (loc === 'United Arab Emirates') loc = 'UAE';
        const v = { loc, t: now }; TS.set('cp_hw_me', v); return v;
      }
    } catch {} finally { meBusy = false; }
    return me;
  }
  // Which list to watch: Torn's when you're in Torn, the abroad list when you're in that country, none while flying
  function listsFor(me) {
    if (!me) return ['ths_state', 'ths_state_ab'];
    if (me.loc === 'flying') return [];
    if (me.loc === 'Torn') return ['ths_state'];
    const ab = J('ths_state_ab', null), place = ab && ab.place ? placeOfHospLabel(ab.place) : '';
    return !place || place === me.loc || me.loc === 'abroad' ? ['ths_state_ab'] : [];
  }
  // Players to watch: self-hosp on the list for where you are, not over your Max FF, still in hospital
  function pool(now, keys) {
    const ff = J('tal_ff', {}), baz = J('ths_baz', {}), seen = J('cp_hw_seen', {}), outs = J('cp_hw_out', {});
    let maxFF = 3.5; try { const raw = lsGet('ths_ffmax'); if (raw !== null) { const v = parseFloat(raw); maxFF = isNaN(v) ? null : v; } } catch {}
    const all = {};
    // Torn's hospital list: only players in "Bazaar open" (seen open in the last 15 minutes, as the list shows them). Abroad: all self-hosp.
    const bs = J('ths_bazseen', {}), bazOpen = id => { const v = bs[id]; return !!(v && v.open && now - v.t < 15 * 60000); };
    for (const k of keys) { const sObj = J(k, null); if (sObj && sObj.players) for (const id in sObj.players) { const p = sObj.players[id]; if (p && p.self && (k !== 'ths_state' || bazOpen(id))) all[id] = p; } }
    const out = [];
    for (const id in all) {
      const p = all[id], sn = seen[id] || {};
      const until = sn.until ? sn.until * 1000 : p.outAt || 0;
      const ot = outs[id] && (outs[id].t || outs[id]);
      if (ot && ot > (p.seenAt || 0)) continue;                         // already seen leaving
      if (!until || until < now - 60000) continue;                      // timer long gone
      const f = ff[id]; if (maxFF != null && f && f.ff != null && +f.ff > maxFF) continue;
      const newer = sn.t && sn.t > ((baz[id] || {}).t || 0);
      const act = String((newer ? sn.act : (baz[id] || {}).activity) || '').toLowerCase();
      const rv = (newer && sn.rv !== undefined ? sn.rv : (baz[id] || {}).revivable) === 1;
      out.push({ id: +id, name: p.name || '#' + id, until, act, online: act === 'online' || act === 'idle', rv, last: sn.t || 0 });
    }
    return out;
  }
  // One tab at a time does the checks
  function lease(now) {
    const l = J('cp_hw_lease', null);
    if (!l || l.tab === TAB || now - l.t > 5000) { TS.set('cp_hw_lease', { tab: TAB, t: now }); return true; }
    return false;
  }
  let i = 0, busy = false, next = 0, calls = 0, outs = 0, err = '', lastTimer = 0;
  // Countdown alerts (30 seconds left / timer up): every second in whichever tab you're looking at,
  // separate from the profile checks, so an API pause or another tab can't make them miss their moment
  function timerAlerts(c, now) {
    // Everyone on the list (Online, Idle and Offline): a timer running out needs no API call
    const list = pool(now, listsFor(J('cp_hw_me', null)));
    // Outs spotted by the profile checks in another tab
    const outsAll = J('cp_hw_out', {});
    for (const id in outsAll) { const o = outsAll[id]; if (o && typeof o === 'object' && now - o.t < 60000) outAlert({ id: +id, name: o.name || '#' + id, until: 0 }, o.early); }
    for (const p of list) {
      const left = p.until - now;
      if (left > 0 && left <= 30000) fire(`soon-${p.id}`, () => {
        toast(`\u23F0 ${p.name} out in ${Math.ceil(left / 1000)}s`, p.id, 'soon', 12000);
        if (!c.soon) hwLog(`30s WARNING ${p.name} (${Math.ceil(left / 1000)}s left) · sound switched off in Settings`);
        else { const before = kcStatus(), asked = Date.now() - 1, t0 = KC_AUDIO ? KC_AUDIO.currentTime : 0; try { kaching(true); } catch {} kcReport(r => hwLog(`30s WARNING ${p.name} (${Math.ceil(left / 1000)}s left) · before: ${before} · sound ${r}`), asked, t0); }
      });
      if (left <= 0 && left > -60000) {
        outAlert({ id: p.id, name: p.name, until: 0 }, false);
      }
    }
  }
  // Sound needs a tap on each page: when someone is close to coming out and this page isn't armed, say so
  const arm = Object.assign(document.createElement('button'), { id: 'cp-arm', type: 'button' });
  arm.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:64px;z-index:2147483646;display:none;border:2px solid #ecc94b;border-radius:18px;background:#3d3412;color:#fefcbf;font:700 13px Arial;padding:8px 14px;box-shadow:0 3px 10px #000a';
  arm.textContent = '\u{1F507} Tap to switch alert sounds on';
  arm.onclick = () => { kcPrime(); arm.style.display = 'none'; };
  document.body.appendChild(arm);
  function armCheck(c, now) {
    const need = c.on && !(KC_AUDIO && KC_UNLOCKED && KC_AUDIO.state === 'running') && pool(now, listsFor(J('cp_hw_me', null))).some(p => p.until - now > 0 && p.until - now < 5 * 60000);
    arm.style.display = need && !box.children.length ? '' : 'none';
  }
  async function tick() {
    const c = hwCfg(), now = Date.now();
    if (!c.on || document.hidden) { arm.style.display = 'none'; return; }
    if (now - lastTimer >= 1000) { try { armCheck(c, now); } catch {} }
    if (now - lastTimer >= 1000) { lastTimer = now; try { timerAlerts(c, now); } catch {} }
    if (busy || now < next) return;
    const k = key(); if (!k) { next = now + 10000; return; }
    // Anything on either list at all? If not, no calls (not even "where am I")
    if (!pool(now, ['ths_state', 'ths_state_ab']).length) { TS.set('cp_hw_stat', { watch: 0, off: 0, calls, outs, err, t: now, where: '' }); next = now + 3000; return; }
    if (!lease(now)) { next = now + 2000; return; }
    const me = await whereAmI(k, now);
    const keys = listsFor(me);
    const list = pool(now, keys).filter(p => p.until - now > 5000);
    const where = !me ? '' : me.loc === 'flying' ? 'flying: paused' : me.loc === 'Torn' ? "Torn's hospital list" : keys.length ? `${me.loc} hospital list` : `no hospital list for ${me.loc}`;
    // Tiers: Online/Idle as fast as the budget allows; Offline with revives on (someone else can revive them) every 20s;
    // other Offline every 90s (to spot them logging on, which moves them up to the fast tier)
    const t1 = list.filter(p => p.online).sort((a, b) => a.last - b.last);
    const due = list.filter(p => !p.online && now - p.last >= (p.rv ? 20000 : 90000)).sort((a, b) => (b.rv - a.rv) || (a.last - b.last));
    TS.set('cp_hw_stat', { watch: t1.length, off: list.length - t1.length, calls, outs, err, t: now, where });
    if (!t1.length && !due.length) { next = now + 1000; return; }
    // Leftover budget only: always leave 5 calls a minute free for scans and background checks
    if (!apiRoom(5)) { next = now + 500; return; }
    i++;
    const p = due.length && (!t1.length || i % 3 === 0) ? due[0] : t1[0];   // 1 in 3 calls to the slower tiers when both are waiting
    busy = true; next = now + 60000 / apiBudget();
    try {
      apiNote('w');
      const r = await fetch(`https://api.torn.com/user/${p.id}?selections=profile&key=${encodeURIComponent(k)}&comment=CutpurseWatch`);
      const j = await r.json();
      calls++;
      if (j.error) {
        err = `API error ${j.error.code}: ${j.error.error}`;
        if (j.error.code === 5) { next = Date.now() + 20000; try { localStorage.setItem('cp_apihold', String(Date.now() + 20000)); } catch {} }   // too many requests: wait
        else if ([1, 2, 10, 13, 16].includes(j.error.code)) next = Date.now() + 120000;
      } else {
        err = '';
        const s2 = j.status || {}, sn = J('cp_hw_seen', {}), fac = j.faction || {};
        const act = (j.last_action && j.last_action.status) || '', rv = j.revivable === undefined ? undefined : +j.revivable;
        sn[p.id] = { until: +s2.until || 0, state: s2.state || '', act, rv, t: Date.now() };
        for (const id in sn) if (Date.now() - sn[id].t > 6 * 3600e3) delete sn[id];
        TS.set('cp_hw_seen', sn);
        // Share what we learned with the hospital page, so it doesn't look the same player up again
        const bz = J('ths_baz', {});
        bz[p.id] = { ...(bz[p.id] || {}), t: Date.now(), activity: act, lastSeen: (j.last_action && j.last_action.relative) || '', facId: +fac.faction_id || 0, facName: fac.faction_name || '', revivable: rv === undefined ? null : rv };
        TS.set('ths_baz', bz);
        noteJob(p.id, j);
        if (s2.state && s2.state !== 'Hospital') { outs++; outAlert(p, p.until - Date.now() > 20000); }
      }
    } catch (e) { err = 'API: ' + (e.message || e); }
    finally { busy = false; }
  }
  setInterval(() => { tick().catch(() => {}); }, 250);
});

/* =================== MUG LOG FROM THE TORN API (every Torn page) =================== */
// Torn's attack page no longer shows the result in a way scripts can read, so mugs come from your API:
// your recent attacks (result "Mugged") and your "money mugged" total for the amount. Attacks where someone
// mugged YOU add that player to known muggers. Right after each attack page and every 10 minutes, one tab at a time. Needs a Limited (or Full) key.
guard('MugApi', function () {
  const TAB = (() => { try { return sessionStorage.getItem('cp_hw_tab') || ''; } catch { return ''; } })() || Math.random().toString(36).slice(2);
  const J = (k, d) => { try { const v = lsGet(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  let busy = false;
  async function run(force) {
    if (busy || document.hidden) return;
    const st = J('cp_mugapi', {}), now = Date.now();
    if (!force && now - (st.chk || 0) < 10 * 60000) return;          // every 10 minutes; straight away after an attack page
    if (st.err16 && now - st.err16 < 6 * 3600e3) return;              // key can't see attacks: try again in 6 hours
    const l = J('cp_ma_lease', null); if (l && l.tab !== TAB && now - l.t < 30000) return;
    const k = cpKey(); if (!k) return;
    busy = true; TS.set('cp_ma_lease', { tab: TAB, t: now });
    try {
      const me = (await loadMe()) || getMe();
      const from = Math.floor((st.from || now - 24 * 3600e3) / 1000) - 60;
      const j = await tornApi(`https://api.torn.com/user/?selections=attacks,personalstats&from=${from}&key=${encodeURIComponent(k)}&comment=CutpurseMugs`, 'b');
      const st2 = J('cp_mugapi', {}); st2.chk = Date.now();
      if (j.error) { if (j.error.code === 16) st2.err16 = Date.now(); st2.err = j.error.error; TS.set('cp_mugapi', st2); return; }
      st2.err = ''; st2.err16 = 0;
      const mm = j.personalstats && +j.personalstats.moneymugged;
      const atks = Object.values(j.attacks || {}).sort((a, b) => a.timestamp_ended - b.timestamp_ended);
      const done = new Set(st2.codes || []);
      const mine = [], onMe = [];
      for (const a of atks) {
        if (!a || done.has(a.code) || !/mug/i.test(a.result || '')) continue;
        if (me && +a.attacker_id === me.id) mine.push(a);
        else if (me && +a.defender_id === me.id && a.attacker_id) onMe.push(a);
        done.add(a.code);
      }
      // Amounts: the rise in your money-mugged total, shared over the new mugs (usually just one)
      const gained = (mm != null && st2.mm != null && mm > st2.mm) ? mm - st2.mm : null;
      if (mine.length) {
        const log = getMugs();
        mine.forEach((a, i) => {
          const id = +a.defender_id, t = a.timestamp_ended * 1000;
          const rec = log[id] || { name: a.defender_name || '#' + id, mugs: [] };
          if (a.defender_name) rec.name = a.defender_name;
          if (rec.mugs.some(m => Math.abs(m.t - t) < 180000)) return;        // already logged (e.g. read from the attack page)
          const amt = gained != null ? (i === mine.length - 1 ? gained - Math.round(gained / mine.length) * (mine.length - 1) : Math.round(gained / mine.length)) : null;
          rec.mugs.push({ a: amt, t }); rec.mugs.sort((x, y) => x.t - y.t); rec.t = Date.now();
          log[id] = rec;
        });
        TS.set(MUG_KEY, log);
      }
      for (const a of onMe) {
        addMugger(+a.attacker_id, a.attacker_name || '', 'mugged you');
        const all = getMuggers(), mg = all[String(a.attacker_id)];
        if (mg) { mg.muggedYou = (mg.muggedYou || []).concat(['api:' + a.code]).slice(-10); TS.set(MUGGER_KEY, all); }
      }
      if (mm != null) st2.mm = mm;
      st2.from = atks.length ? Math.max(st2.from || 0, atks[atks.length - 1].timestamp_ended * 1000) : (st2.from || Date.now() - 24 * 3600e3);
      st2.codes = [...done].slice(-300);
      st2.ok = Date.now();
      TS.set('cp_mugapi', st2);
    } catch (e) { const st3 = J('cp_mugapi', {}); st3.chk = Date.now(); st3.err = String(e && e.message || e); TS.set('cp_mugapi', st3); }
    finally { busy = false; }
  }
  // Leaving an attack page: check straight away on the next page
  try { const a = JSON.parse(lsGet('cp_atk_seen') || 'null'); if (a && Date.now() - a.t < 15 * 60000 && (J('cp_mugapi', {}).chk || 0) < a.t && !/sid=attack/i.test(location.search)) setTimeout(() => run(true), 2000); } catch {}   // once per attack
  setTimeout(() => run(), 4000);
  setInterval(() => run(), 30000);
});

/* =================== KNOWN MUGGERS: WHEREABOUTS (every Torn page) =================== */
// While you're abroad: checks each known mugger when they could next be heading your way (see mgNextMs), one tab at a time.
guard('MuggerWatch', function () {
  // One check at a time, at most one every 5 seconds
  const TAB = (() => { try { return sessionStorage.getItem('cp_hw_tab') || ''; } catch { return ''; } })() || Math.random().toString(36).slice(2);
  let pause = 0, busy = false;
  async function tick() {
    if (busy || document.hidden || Date.now() < pause) return;
    busy = true;
    try { await tick2(); } finally { busy = false; }
  }
  async function tick2() {
    const k = cpKey(); if (!k) return;
    const here = myAbroad(); if (!here) return;                       // only matters while you're abroad
    const all = getMuggers(), now = Date.now();
    // Due: never checked for this trip's country, or their next check time has come
    const due = Object.entries(all).filter(([, m]) => m.id && (!m.st || m.chkFor !== here || now >= (m.next || 0))).sort((a, b) => (a[1].next || 0) - (b[1].next || 0));
    if (!due.length) return;
    let l = null; try { l = JSON.parse(lsGet('cp_mg_lease') || 'null'); } catch {}
    if (l && l.tab !== TAB && Date.now() - l.t < 20000) return;
    TS.set('cp_mg_lease', { tab: TAB, t: Date.now() });
    const [key, m] = due[0];
    try {
      const j = await tornApi(`https://api.torn.com/user/${m.id}?selections=profile&key=${encodeURIComponent(k)}&comment=CutpurseMuggers`, 'b');
      if (j.error) { pause = Date.now() + (j.error.code === 5 ? 30000 : 600000); return; }
      const st = j.status || {}, now2 = getMuggers();
      if (now2[key]) {
        now2[key].st = { state: st.state || '', desc: String(st.description || '').slice(0, 80), act: (j.last_action && j.last_action.status) || '', t: Date.now() };
        now2[key].chkFor = here; now2[key].next = Date.now() + mgNextMs(now2[key].st, here);
        if (j.name) now2[key].name = j.name; TS.set(MUGGER_KEY, now2);
      }
    } catch {}
  }
  // FF scores for known muggers (shared FF cache; refreshed every 6 hours)
  let ffLast = 0;
  async function ffTick() {
    if (document.hidden || Date.now() - ffLast < 10 * 60000) return;
    const key = (() => { try { return lsGet('tal_ffkey') || cpKey(); } catch { return ''; } })(); if (!key) return;
    let cache = {}; try { cache = JSON.parse(lsGet('tal_ff')) || {}; } catch {}
    const ids = Object.values(getMuggers()).map(m => m.id).filter(id => id && (!cache[id] || Date.now() - cache[id].t > 6 * 3600e3)).slice(0, 200);
    if (!ids.length) return;
    ffLast = Date.now();
    try {
      const r = await httpGetX(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(key)}&targets=${ids.join(',')}`);
      const j = JSON.parse(r && typeof r === 'object' ? (r.responseText || r.body || r.data || '') : r);
      if (!Array.isArray(j)) return;
      let c2 = {}; try { c2 = JSON.parse(lsGet('tal_ff')) || {}; } catch {}
      const got = new Set();
      for (const x of j) { got.add(String(x.player_id)); c2[x.player_id] = { ff: x.fair_fight, bs: x.bs_estimate_human, t: Date.now() }; }
      for (const id of ids) if (!got.has(String(id))) c2[id] = { ff: null, bs: null, t: Date.now() };
      TS.set('tal_ff', c2);
    } catch {}
  }
  setTimeout(() => { ffTick(); }, 5000);
  setInterval(() => { tick(); }, 5000);
  setInterval(() => { ffTick(); }, 60000);
});

/* =================== ABROAD PEOPLE PAGE =================== */
guard('Abroad', function () {
  'use strict';
  if (!/[?&]page=people\b/.test(location.search + location.hash)) return;
  // Never run twice on the same page (some apps inject scripts more than once)
  if (document.documentElement.dataset.tornScannerAbroad && document.getElementById('tal')) return;
  document.documentElement.dataset.tornScannerAbroad = '1';
  // An older copy of this script may still be installed: take over and remove its panel and buttons
  let oldCopy = false;
  for (const id of ['tal', 'tal-next', 'tal-toggle']) {
    const el = document.getElementById(id);
    if (el) { el.remove(); oldCopy = true; }
  }
  const VERSION = '1.20.0';

  /* ---------------- settings ---------------- */
  const TAP_LOCK_MS = 700;     // one page load per tap; blocks accidental double taps
  const KEY = 'tal_state';

  const COUNTRIES = ['Mexico', 'Cayman Islands', 'Canada', 'Hawaii', 'United Kingdom',
    'Argentina', 'Switzerland', 'Japan', 'China', 'UAE', 'United Arab Emirates', 'South Africa'];

  /* ---------------- state ---------------- */
  const load = () => { try { return JSON.parse(lsGet(KEY)) || null; } catch { return null; } };
  const save = () => TS.set(KEY, state);
  const fresh = country => ({ country, cycle: 0, lastPage: 0, open: true, players: {} });

  let state = load() || fresh('');
  let locked = false;

  /* ---------------- FF Scouter stats ---------------- */
  // Uses the FF Scouter API (ffscouter.com). Your Torn API key must be registered at ffscouter.com.
  const PDA_KEY = PDA_KEY_IN;   // Torn PDA's key (from the loader, or swapped in directly)
  const FF_TTL = 60 * 60 * 1000;        // re-check each player at most once an hour
  const FF_BATCH = 200;                 // FF Scouter accepts up to 200 IDs per request
  let ffKey = (() => { try { return lsGet('tal_ffkey') || ''; } catch { return ''; } })();
  if (!ffKey && !PDA_KEY.includes('#')) ffKey = PDA_KEY;
  let ffCache = (() => { try { return JSON.parse(lsGet('tal_ff')) || {}; } catch { return {}; } })();
  const saveFF = () => TS.set('tal_ff', ffCache);
  let ffBusy = false, ffErr = '', ffTimer;

  function httpGet(url) {
    if (typeof PDA_httpGet === 'function') return PDA_httpGet(url, {});
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => GM_xmlhttpRequest({
        method: 'GET', url, timeout: 20000,
        onload: resolve, onerror: reject, ontimeout: () => reject(new Error('timeout')),
      }));
    }
    return fetch(url).then(async r => ({ status: r.status, responseText: await r.text() }));
  }

  async function fetchFF() {
    if (ffBusy || !ffKey) return;
    const now = Date.now();
    const need = Object.keys(state.players).filter(id => !ffCache[id] || now - ffCache[id].t > FF_TTL);
    if (!need.length) return;
    ffBusy = true;
    try {
      for (let i = 0; i < need.length; i += FF_BATCH) {
        const ids = need.slice(i, i + FF_BATCH);
        const r = await httpGet(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(ffKey)}&targets=${ids.join(',')}`);
        const j = JSON.parse(r.responseText);
        if (!Array.isArray(j)) throw new Error(j && j.error ? j.error : `HTTP ${r.status}`);
        const got = new Set();
        for (const s of j) {
          got.add(String(s.player_id));
          ffCache[s.player_id] = { ff: s.fair_fight, bs: s.bs_estimate_human, t: now };
        }
        for (const id of ids) if (!got.has(String(id))) ffCache[id] = { ff: null, bs: null, t: now };
      }
      ffErr = '';
      try { queueDrugs(); } catch {}
      // trim old entries so storage doesn't grow forever
      for (const id in ffCache) if (now - ffCache[id].t > 24 * FF_TTL) delete ffCache[id];
      saveFF();
    } catch (e) {
      ffErr = 'FF Scouter: ' + (e.message || e);
    } finally {
      ffBusy = false;
      render();
    }
  }
  const queueFF = () => { clearTimeout(ffTimer); ffTimer = setTimeout(fetchFF, 400); };

  /* ---------------- Rehab counts (Switzerland only, Torn API) ---------------- */
  const DRUG_TTL = 6 * 60 * 60 * 1000;   // these change slowly; re-check every 6 hours
  const DRUG_GAP_MS = 1500;              // ~40 calls/min, well under Torn's 100/min
  const isSwiss = () => state.country === 'Switzerland';
  const tornKey = () => {
    if (ffKey) return ffKey;
    try { return JSON.parse(lsGet('ths_key')) || ''; } catch { return ''; }
  };
  let drugs = (() => { try { return JSON.parse(lsGet('tal_drugs')) || {}; } catch { return {}; } })();
  const saveDrugs = () => TS.set('tal_drugs', drugs);
  let drugQueue = [], drugRunning = false, drugErr = '';

  function findStat(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    if (Array.isArray(obj)) {                       // v2 style: [{ name, value }]
      const hit = obj.find(s => s && keys.includes(s.name));
      if (hit) return +hit.value;
    }
    for (const k of keys) if (typeof obj[k] === 'number') return obj[k];
    for (const v of Object.values(obj)) {
      const r = findStat(v, keys);
      if (r !== undefined) return r;
    }
    return undefined;
  }

  /* ---------------- Self-hosp abroad (Torn API profile of players shown as In hospital) ---------------- */
  const SELF_HOSP_RE = /Severe emesis following Ipecac Syrup ingestion|Suffering from an acute hemolytic transfusion reaction/i;
  const HOSP_GAP_MS = 1500;
  let abHosp = (() => { try { return JSON.parse(lsGet('cp_abhosp')) || {}; } catch { return {}; } })();   // id -> { reason, self, until, t }
  let hospQueue = [], hospRunning = false, hospErr = '';
  // Older entries saved before the war check have no faction yet: look them up again when the check is on
  // Self-hosp players are re-checked every 10 minutes (revives can be switched on or off); older entries without a revive status straight away
  const hospFresh = id => { const h = abHosp[id]; if (h && h.self && (h.revivable === undefined || (warCheckOn() && h.facId === undefined) || Date.now() - h.t > 10 * 60000)) return false; return h && (h.until ? Date.now() < h.until * 1000 + 60000 : Date.now() - h.t < 10 * 60000); };
  let warsA = (() => { try { return JSON.parse(lsGet('ths_wars')) || {}; } catch { return {}; } })();   // shared with the hospital page
  async function checkWarA(fid) {
    warsA = (() => { try { return JSON.parse(lsGet('ths_wars')) || {}; } catch { return warsA; } })();
    if (warsA[fid] && Date.now() - warsA[fid].t < 10 * 60000) return;
    await new Promise(res => setTimeout(res, HOSP_GAP_MS));
    try {
      const j = await tornApi(`https://api.torn.com/v2/faction/${fid}/wars?key=${encodeURIComponent(tornKey())}&comment=CutpurseAbroad`, 's');
      if (j.error) { hospErr = `API error ${j.error.code}: ${j.error.error}`; return; }
      const w = j.wars || {}, now = Date.now() / 1000;
      const live = x => x && (!x.end || x.end > now) && !x.winner;
      const asList = x => Array.isArray(x) ? x : x ? Object.values(x) : [];
      const enemy = x => { const f = asList(x && x.factions).find(f => +f.id !== +fid); return f && f.name ? ` vs ${f.name}` : ''; };
      let label = '';
      if (live(w.ranked)) label = 'Ranked war' + enemy(w.ranked);
      else if (asList(w.raids).some(live)) label = 'Raid' + enemy(asList(w.raids).find(live));
      else if (asList(w.territory).some(live)) label = 'Territory war';
      warsA[fid] = { war: !!label, label, t: Date.now() };
      TS.set('ths_wars', warsA);
    } catch (e) { hospErr = 'War check: ' + (e.message || e); }
  }
  function queueHosp() {
    return;   // Self-hosp here section removed from the People page (v1.8.6): no lookups
    if (!tornKey() || isSwiss()) return;   // not needed in Switzerland
    for (const p of Object.values(state.players)) {
      if (p.status === 'Hospital' && !hospFresh(p.id) && !hospQueue.includes(p.id)) hospQueue.push(p.id);
    }
    runHospQueue();
  }
  async function runHospQueue() {
    if (hospRunning) return;
    hospRunning = true;
    while (hospQueue.length) {
      const id = hospQueue.shift();
      const p = state.players[id];
      if (!p || p.status !== 'Hospital' || isSwiss()) continue;
      try {
        const j = await tornApi(`https://api.torn.com/user/${id}?selections=profile&key=${encodeURIComponent(tornKey())}&comment=CutpurseAbroad`, 's');
        if (j.error) {
          hospErr = `API error ${j.error.code}: ${j.error.error}`;
          if ([1, 2, 5, 10, 13, 16].includes(j.error.code)) { hospQueue = []; break; }
        } else {
          const st = j.status || {};
          const reason = String(st.details || '').trim() || String(st.description || '').trim();
          const fac = j.faction || {};
          abHosp[id] = { reason: reason.slice(0, 120), self: SELF_HOSP_RE.test(reason), until: +st.until || 0, state: st.state || '', facId: +fac.faction_id || 0, facName: fac.faction_name || '', revivable: j.revivable === undefined ? null : +j.revivable, t: Date.now() };
          hospErr = '';
          TS.set('cp_abhosp', abHosp);
          if (abHosp[id].self && abHosp[id].facId && warCheckOn()) await checkWarA(abHosp[id].facId);
        }
      } catch (e) { hospErr = 'API: ' + (e.message || e); }
      render();
      await new Promise(res => setTimeout(res, HOSP_GAP_MS));
    }
    hospRunning = false;
    render();
  }
  // Live countdowns in the abroad panel
  const fmtLeftA = ms => { if (ms <= 0) return 'OUT'; const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m ${String(x).padStart(2, '0')}s` : `${m}m ${String(x).padStart(2, '0')}s`; };
  setInterval(() => {
    try {
      document.querySelectorAll('#tal [data-out]').forEach(el => {
        const left = +el.dataset.out - Date.now();
        el.textContent = fmtLeftA(left);
        el.classList.toggle('soon', left > 0 && left <= 5 * 60000);
        el.classList.toggle('out', left <= 0);
      });
    } catch {}
  }, 1000);

  // FF limit check for rehab lookups: over the Max FF = skip; no FF score yet = look up last
  const ffBand = id => {
    let max = null; try { const v = parseFloat(lsGet('tal_ffmax')); max = isNaN(v) ? null : v; } catch {}
    const f = ffCache[id];
    if (!f || f.ff == null) return 1;            // unknown: after everyone within the limit
    if (max != null && +f.ff > max) return 2;    // over the limit: ignore
    return 0;                                    // within the limit: first
  };
  /* ---------------- Job check (7-star clothing store = 75% mug protection) ---------------- */
  // One profile call per player (kept for a day), low priority so the out-alert watch keeps its share.
  // Order: players on your mug log, new arrivals, then everyone else. Anyone over your Max FF is skipped.
  let jobQueue = [], jobRunning = false;
  function queueJobs() {
    if (!tornKey()) return;
    const mugs = getMugs(), onLog = id => !!(mugs[id] && mugs[id].mugs && mugs[id].mugs.length);
    const want = Object.values(state.players).filter(p => !jobFresh(p.id) && ffBand(p.id) !== 2).map(p => p.id);
    jobQueue = [...new Set(jobQueue.concat(want))].filter(id => state.players[id] && !jobFresh(id) && ffBand(id) !== 2);
    const pr = id => onLog(id) ? 0 : (state.players[id] && state.players[id].afterBaseline && !state.players[id].seenAgain) ? 1 : 2;
    jobQueue.sort((a, b) => pr(a) - pr(b));
    runJobs();
  }
  async function runJobs() {
    if (jobRunning) return;
    jobRunning = true;
    try {
      while (jobQueue.length) {
        const id = jobQueue.shift();
        if (!state.players[id] || jobFresh(id)) continue;
        for (let i = 0; i < 120 && !apiRoom(15); i++) await new Promise(r => setTimeout(r, 500));
        try {
          const j = await tornApi(`https://api.torn.com/user/${id}?selections=profile&key=${encodeURIComponent(tornKey())}&comment=CutpurseJobs`, 's');
          if (j.error) { if ([1, 2, 5, 10, 13, 16].includes(j.error.code)) { jobQueue = []; break; } continue; }
          noteJob(id, j);
        } catch {}
        render();
        await new Promise(r => setTimeout(r, 500));
      }
    } finally { jobRunning = false; render(); }
  }

  function queueDrugs() {
    if (!isSwiss() || !tornKey()) return;
    const now = Date.now();
    for (const p of Object.values(state.players)) {
      if ((drugs[p.id] && now - drugs[p.id].t <= DRUG_TTL) || ffBand(p.id) === 2) continue;
      if (!drugQueue.includes(p.id)) drugQueue.push(p.id);
    }
    // Within the FF limit first (newest arrivals first), then players with no FF score yet; drop anyone over the limit
    drugQueue = drugQueue.filter(id => state.players[id] && ffBand(id) !== 2);
    drugQueue.sort((a, b) => (ffBand(a) - ffBand(b)) || (((state.players[b] || {}).firstSeen || 0) - ((state.players[a] || {}).firstSeen || 0)));
    runDrugQueue();
  }

  // Torn's API can now return personal stats for a list of players in one call. Try that first (20 at a time);
  // if Torn rejects it or the reply can't be matched to players, fall back to one call each and remember that for a day.
  const PS_BATCH = 20;
  const psMode = () => { try { const m = JSON.parse(localStorage.getItem('cp_psbatch') || 'null'); return m && m.mode === 'single' && Date.now() - m.t > 864e5 ? null : m; } catch { return null; } };
  const setPsMode = mode => { try { localStorage.setItem('cp_psbatch', JSON.stringify({ mode, t: Date.now() })); } catch {} };
  function psFor(j, id) {   // one player's stats out of a batch reply, whatever its shape
    if (!j || typeof j !== 'object') return null;
    if (j[id] && typeof j[id] === 'object') return j[id];
    for (const k of ['personalstats', 'users', 'players', 'data']) {
      const v = j[k]; if (!v || typeof v !== 'object') continue;
      if (Array.isArray(v)) { const hit = v.find(x => x && +(x.player_id ?? x.user_id ?? x.id) === +id); if (hit) return hit; }
      else if (v[id] && typeof v[id] === 'object') return v[id];
    }
    return null;
  }
  async function drugBatch(ids) {   // true = handled
    try {
      const j = await tornApi(`https://api.torn.com/user/${ids.join(',')}?selections=personalstats&stat=rehabs,xantaken&key=${encodeURIComponent(tornKey())}&comment=AbroadDrugs`, 's');
      if (j.error && [2, 5, 10, 13, 16].includes(j.error.code)) { drugErr = `API error ${j.error.code}: ${j.error.error}`; drugQueue = []; return true; }
      if (j.error) { setPsMode('single'); return false; }
      let got = 0;
      for (const id of ids) {
        const ps = psFor(j, id), rehab = ps ? findStat(ps, ['rehabs']) : undefined;
        if (rehab === undefined) continue;
        drugs[id] = { xan: findStat(ps, ['xantaken', 'xanax']), rehab, t: Date.now() }; got++;
      }
      if (!got) { setPsMode('single'); return false; }
      setPsMode('batch'); drugErr = ''; saveDrugs();
      for (const id of ids) if (!drugs[id] || Date.now() - drugs[id].t > 60000) drugQueue.push(id);   // anyone missing from the reply: one by one
      return true;
    } catch (e) { drugErr = 'API: ' + (e.message || e); return true; }
  }
  async function runDrugQueue() {
    if (drugRunning) return;
    drugRunning = true;
    while (drugQueue.length && isSwiss()) {
      if (drugQueue.length > 1 && (!psMode() || psMode().mode === 'batch')) {
        const ids = [], rest = [];
        for (const x of drugQueue) (ids.length < PS_BATCH && state.players[x] && ffBand(x) !== 2 && !(drugs[x] && Date.now() - drugs[x].t < 60000) ? ids : rest).push(x);
        if (ids.length > 1) {
          drugQueue = rest;
          if (!(await drugBatch(ids))) drugQueue = ids.concat(drugQueue);   // not supported: put them back for one-by-one
          render();
          await new Promise(res => setTimeout(res, DRUG_GAP_MS));
          continue;
        }
      }
      const id = drugQueue.shift();
      if (!state.players[id] || ffBand(id) === 2) continue;
      try {
        const j = await tornApi(`https://api.torn.com/user/${id}?selections=personalstats&key=${encodeURIComponent(tornKey())}&comment=AbroadDrugs`, 's');
        if (j.error) {
          drugErr = `API error ${j.error.code}: ${j.error.error}`;
          if ([1, 2, 5, 10, 13, 16].includes(j.error.code)) { drugQueue = []; break; }
        } else {
          const ps = j.personalstats || j;
          drugs[id] = { xan: findStat(ps, ['xantaken', 'xanax']), rehab: findStat(ps, ['rehabs']), t: Date.now() };
          drugErr = '';
          saveDrugs();
        }
      } catch (e) {
        drugErr = 'API: ' + (e.message || e);
      }
      render();
      await new Promise(res => setTimeout(res, DRUG_GAP_MS));
    }
    drugRunning = false;
    render();
  }

  function ffColour(ff) {
    if (ff == null) return '#555';
    if (ff < 2) return '#2b6cb0';      // easy
    if (ff < 3.5) return '#2f855a';    // good
    if (ff < 4.5) return '#c05621';    // tough
    return '#c53030';                  // very tough
  }

  /* ---------------- page reading ---------------- */
  function main() {
    return document.querySelector('#mainContainer .content-wrapper') ||
           document.querySelector('.content-wrapper') ||
           document.querySelector('#mainContainer') || document.body;
  }

  function detectCountry() {
    // Torn tags the page with the country you're in; use that first
    const tag = ((document.body && (document.body.dataset.country || document.body.getAttribute('data-country'))) || '').toLowerCase().replace(/[-_]/g, ' ');
    if (tag) {
      const hit = COUNTRIES.find(c => c.toLowerCase() === tag || c.toLowerCase().replace(/\s/g, '') === tag.replace(/\s/g, ''));
      if (hit) return hit === 'United Arab Emirates' ? 'UAE' : hit;
      if (tag === 'uk') return 'United Kingdom';
      if (tag === 'cayman') return 'Cayman Islands';
    }
    // Fallback: page heading only (not player names or chat text)
    const txt = [...document.querySelectorAll('.content-title, .title-black, h4')].map(e => e.textContent).join(' ');
    let hit = COUNTRIES.find(c => txt.includes(c));
    // Last resort, only before we know the country: scan the top of the page
    if (!hit && !state.country) hit = COUNTRIES.find(c => (main().textContent || '').slice(0, 3000).includes(c));
    return hit === 'United Arab Emirates' ? 'UAE' : (hit || '');
  }

  // Pagination: find numbered page buttons in the main content
  const PER_PAGE = 50;
  let ingestedOnce = false;

  /* ---------------- landing detection ---------------- */
  // "388 People in Japan active in the past week." - goes up when someone lands
  function readHeadCount() {
    const m = (main().textContent || '').replace(/\s+/g, ' ').match(/([\d,]+)\s+People in [^.]{2,40}? active in the past/i);
    return m ? +m[1].replace(/,/g, '') : null;
  }
  // How far the people on this page have moved since you last saw it (+1 = someone landed above it)
  function pageShift(page, ids) {
    const snap = state.snap || {};
    const old = new Map();
    for (const k in snap) (snap[k].ids || []).forEach((id, j) => old.set(id, (+k - 1) * PER_PAGE + j));
    const votes = new Map();
    ids.forEach((id, j) => {
      if (!old.has(id)) return;
      const off = (page - 1) * PER_PAGE + j - old.get(id);
      votes.set(off, (votes.get(off) || 0) + 1);
    });
    let best = null, n = 0;
    for (const [off, c] of votes) if (c > n) { best = off; n = c; }
    return n >= 3 ? best : null;   // need a few matches to be sure
  }

  // Alert: flash and vibrate (no sound abroad)
  let audio;
  function primeAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} }
  function alertLanding() {
    try { navigator.vibrate && navigator.vibrate([150, 80, 150]); } catch {}
    panel.classList.remove('flash'); void panel.offsetWidth; panel.classList.add('flash');
  }
  function pager() {
    const root = main();
    const boxes = root.querySelectorAll('[class*="pagination"], [class*="pager"], [class*="page-number"], .gallery-wrapper-nav');
    const byNum = new Map();
    let current = null;
    boxes.forEach(b => b.querySelectorAll('a, button, li, span').forEach(el => {
      const t = el.textContent.trim();
      if (!/^\d+$/.test(t) || el.children.length) return;
      const n = +t;
      const clickable = el.closest('a, button') || el;
      if (!byNum.has(n)) byNum.set(n, clickable);
      // The current page is marked active/current, or is the one number that isn't a link
      const cls = ((el.className || '') + ' ' + (clickable.className || '') + ' ' + (clickable.parentElement ? clickable.parentElement.className : '')).toLowerCase();
      if (/\b(active|current|selected)\b|-active|-current|-selected/.test(cls) || clickable.getAttribute('aria-current')) current = n;
    }));
    if (!byNum.size) return null;
    const nums = [...byNum.keys()].sort((a, b) => a - b);
    if (current == null) {
      const plain = nums.filter(n => { const el = byNum.get(n); return !(el.tagName === 'A' && el.getAttribute('href')) && el.tagName !== 'BUTTON'; });
      if (plain.length === 1) current = plain[0];
    }
    if (current == null) {
      const m = (location.href.match(/start=(\d+)/) || [])[1];
      if (m != null) current = Math.floor(+m / PER_PAGE) + 1;
      else if (state.expectPage) current = state.expectPage;
    }
    return { byNum, nums, current, last: Math.max(nums[nums.length - 1], current || 1) };
  }


  // Online / Idle / Offline from the status icon in the player's row
  function readActivity(row) {
    for (const el of row.querySelectorAll('[id^="icon"], [title], [aria-label], [class*="status"], [class*="online"], [class*="idle"], [class*="offline"]')) {
      const id = el.id || '';
      if (/^icon62[_-]/.test(id)) return 'Idle';
      if (/^icon1[_-]/.test(id)) return 'Online';
      if (/^icon2[_-]/.test(id)) return 'Offline';
      const t = ((el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
      if (/\bidle\b/.test(t)) return 'Idle';
      if (/\boffline\b/.test(t)) return 'Offline';
      if (/\bonline\b/.test(t)) return 'Online';
    }
    return '';
  }

  function readPlayers() {
    const seen = new Map();
    main().querySelectorAll('a[href*="profiles.php?XID="]').forEach(a => {
      const id = +(a.href.match(/XID=(\d+)/) || [])[1];
      if (!id || seen.has(id)) return;
      const row = a.closest('li, tr, [class*="row"], [class*="item"]') || a.parentElement;
      const img = a.querySelector('img');
      const name = a.textContent.trim() || (img && (img.alt || img.title)) || a.title || `#${id}`;
      const text = (row.textContent || '').replace(/\s+/g, ' ');
      const level = (text.match(/(?:Level|Lvl|LV)\s*:?\s*(\d+)/i) || [])[1] || '';
      const status = /hospital/i.test(text) ? 'Hospital' : /jail/i.test(text) ? 'Jail' : /okay/i.test(text) ? 'Okay' : '';
      seen.set(id, { id, name: name.replace(/\s+/g, ' ').slice(0, 40), level, status, activity: readActivity(row) });
      try { learnName(name.replace(/\s+/g, ' ').trim(), id); } catch {}
    });
    return [...seen.values()];
  }

  /* ---------------- merging ---------------- */
  function ingest() {
    const country = detectCountry();
    // Only start a new list when we're sure you're in a different country (blank = not sure, keep the list)
    if (country && country !== state.country) {
      if (state.country) { const open = state.open, mode = state.mode; state = fresh(country); state.open = open; state.mode = mode; }
      else state.country = country;
    }

    const pg = pager();
    if (pg && pg.current == null) return;          // can't tell which page this is yet: wait
    const page = pg ? pg.current : 1;
    const onPage = readPlayers();
    if (!onPage.length) return;                    // list still loading
    // Page number changed but the names are the same as last time = Torn hasn't swapped the list yet
    const sig = onPage.map(p => p.id).join(',');
    if (page !== state.lastPage && sig === state.lastSig) return;
    // Same page, same people, already handled during this page load: nothing to do
    if (ingestedOnce && page === state.lastPage && sig === state.lastSig) return;
    ingestedOnce = true;
    state.lastSig = sig;
    state.expectPage = 0;

    // Wrapped from the last page back to page 1 = finished a full sweep (only if every page was visited this sweep)
    const prevTotal = state.totalPages || 1;
    const sweepDone = (() => { const c = state.cyclePages || []; for (let n = 1; n <= prevTotal; n++) if (!c.includes(n)) return false; return true; })();
    if (page === 1 && state.lastPage > 1 && state.lastPage >= prevTotal && sweepDone) {
      state.cyclePages = [];
      state.cycle++;
      // drop anyone not seen during the last full sweep (they flew home)
      for (const id in state.players) {
        if (state.players[id].lastCycle < state.cycle - 1) delete state.players[id];
      }
    }
    // Single-page country: every refresh counts as a sweep
    if (pg && pg.last === 1 && state.lastPage === 1) {
      state.cycle++;
      for (const id in state.players) {
        if (state.players[id].lastCycle < state.cycle - 1) delete state.players[id];
      }
    }
    state.lastPage = page;
    state.totalPages = pg ? pg.last : 1;
    const total = state.totalPages;
    state.cyclePages = [...new Set([...(state.cyclePages || []), page])];

    // ---- 1. Head count went up = someone landed (works from any page) ----
    const shift = pageShift(page, onPage.map(p => p.id));
    const newHere = state.baselineDone ? onPage.filter(p => !state.players[p.id]) : [];
    const count = readHeadCount();
    let alerted = false;
    if (count != null) {
      if (state.baselineDone && state.count != null && count > state.count) {
        state.pending = (state.pending || 0) + (count - state.count);
        state.lastAlertAt = Date.now();
        alerted = true;
      }
      state.count = count;
    }

    // ---- 2. Find them: narrow down which page they landed on ----
    if (state.baselineDone && (state.pending || 0) > 0) {
      if (newHere.length) {
        state.pending = Math.max(0, state.pending - newHere.length);
        state.search = state.pending ? { lo: 1, hi: total } : null;
      } else {
        const sr = state.search || { lo: 1, hi: total };
        sr.hi = Math.min(sr.hi, total);
        if (page >= sr.lo && page <= sr.hi) {
          // shift > 0: people here moved down, so the arrival is on an earlier page
          if (shift != null && shift > 0) sr.hi = page - 1;
          else sr.lo = page + 1;
        }
        if (sr.lo > sr.hi) {
          // Couldn't pin it down (they may have moved, or someone just became active): give up quietly
          state.pending = 0; state.search = null; state.searchNote = 'Couldn\'t find the new arrival';
        } else state.search = sr;
      }
    } else if (!(state.pending > 0)) state.search = null;
    if (newHere.length) state.searchNote = '';

    // Remember this page's order for next time
    state.snap = state.snap || {};
    state.snap[page] = { ids: onPage.map(p => p.id), t: Date.now() };
    for (const k in state.snap) if (+k > total) delete state.snap[k];

    // The starting list is only complete once every page has been loaded at least once
    if (!state.baselineDone) {
      state.pagesSeen = [...new Set([...(state.pagesSeen || []), page])];
    }
    const baselineWasDone = !!state.baselineDone;

    const now = Date.now();
    for (const p of onPage) {
      const old = state.players[p.id];
      state.players[p.id] = {
        ...p,
        firstSeen: old ? old.firstSeen : now,
        firstCycle: old ? old.firstCycle : state.cycle,
        // Only someone who first shows up AFTER every page was checked can be a new arrival
        afterBaseline: old ? !!old.afterBaseline : baselineWasDone,
        // Seen again on a later loop = one full cycle since they arrived, so no longer new
        seenAgain: old ? (old.seenAgain || old.firstCycle < state.cycle) : false,
        lastCycle: state.cycle,
      };
    }
    if (!state.baselineDone) {
      const total = state.totalPages || 1;
      let all = true;
      for (let n = 1; n <= total; n++) if (!state.pagesSeen.includes(n)) { all = false; break; }
      if (all) state.baselineDone = true;
    }
    // Start counting from here once the first full loop is done
    if (state.baselineDone && state.count == null) state.count = count;
    save();
    render();
    if (alerted || newHere.length) alertLanding();
    queueFF();
    queueDrugs();
    queueHosp();
    queueJobs();
  }

  /* ---------------- the button ---------------- */
  function nextPage() {
    if (locked) return;
    locked = true;
    setTimeout(() => { locked = false; render(); }, TAP_LOCK_MS);
    render();

    primeAudio();
    const pg = pager();
    if (!pg || pg.last <= 1) { location.reload(); return; }
    // Someone landed: jump towards the page they're on
    const sr = state.search;
    if (sr && state.pending > 0) {
      const cur = pg.current || state.lastPage || 1;
      let target = Math.floor((sr.lo + sr.hi) / 2);
      if (target === cur) target = cur < sr.hi ? cur + 1 : Math.max(sr.lo, cur - 1);
      goToPage(pg, target);
      return;
    }
    // Page 1 mode: just keep reloading page 1
    if (watchMode()) {
      const one = pg.byNum.get(1);
      if (pg.current !== 1 && one) one.click(); else location.reload();
      return;
    }
    const cur = pg.current || state.lastPage || 1;
    const target = cur >= pg.last ? 1 : cur + 1;
    goToPage(pg, target);
  }
  // Click the page link; if that page isn't shown in Torn's pager, use the start= link format, else the nearest shown page
  function goToPage(pg, target) {
    let el = pg.byNum.get(target);
    let dest = target;
    if (!el) {
      const withStart = [...pg.byNum.values()].find(a => a.tagName === 'A' && /start=\d+/.test(a.getAttribute('href') || ''));
      if (withStart) {
        state.expectPage = target; save();
        location.href = withStart.href.replace(/start=\d+/, 'start=' + (target - 1) * PER_PAGE);
        return;
      }
      const cur = pg.current || state.lastPage || 1;
      dest = pg.nums.filter(n => n !== cur).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
      el = pg.byNum.get(dest);
    }
    state.expectPage = dest; save();
    if (el) el.click(); else location.reload();
  }
  // Cycle all pages by default; "Page 1" mode (header button) just keeps reloading page 1
  function watchMode() { return state.baselineDone && state.mode === 'p1'; }

  /* ---------------- UI ---------------- */
  const style = document.createElement('style');
  style.textContent = `
  #tal-next{position:fixed;right:10px;bottom:80px;z-index:99992;width:72px;height:72px;border-radius:50%;border:0;background:#2b6cb0;color:#fff;font:700 13px Arial;box-shadow:0 3px 10px #0008;touch-action:manipulation}
  #tal-next:disabled{background:#4a5568}
  #tal-toggle{position:fixed;right:10px;bottom:160px;z-index:99992;border:0;border-radius:16px;background:#333;color:#fff;font:600 12px Arial;padding:7px 11px;box-shadow:0 2px 6px #0007}
  #tal{position:fixed;left:8px;right:92px;bottom:80px;z-index:99991;max-height:62vh;display:flex;flex-direction:column;background:#1f1f1f;color:#ddd;border:1px solid #0a3d2c;border-radius:8px;font:12px Arial;box-shadow:0 4px 14px #000a}
  #tal header{padding:7px 9px;border-bottom:1px solid #333;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px}
  #tal header b{color:#fff}
  #tal header button{background:#444;color:#ddd;border:0;border-radius:4px;padding:3px 7px;font-size:11px}
  #tal .list{overflow-y:auto}
  #tal .row{display:flex;align-items:center;gap:6px;padding:6px 9px;border-bottom:1px solid #2a2a2a}
  #tal .row.new{background:#1e3a24}
  #tal .row a{color:#7fb3ff;text-decoration:none}
  #tal .grow{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #tal .badge{background:#38a169;color:#fff;border-radius:3px;padding:1px 4px;font-size:10px;font-weight:700}
  #tal .meta{color:#999;font-size:11px}
  #tal .hosp{color:#f56565}
  #tal .atk{background:#9b2c2c;color:#fff!important;border-radius:3px;padding:3px 7px}
  #tal .btns{display:flex;flex-direction:column;gap:4px;align-items:stretch;text-align:center}
  #tal .rev,#ths .rev{background:#2c7a7b;color:#fff!important;border-radius:3px;padding:3px 7px;text-decoration:none}
  #tal .revon,#ths .revon{color:#9ae6b4;font-weight:700}
  #tal .revoff,#ths .revoff{color:#999}
  #tal .foot{padding:5px 9px;border-top:1px solid #333;color:#999;font-size:11px}
  #tal .sec{position:sticky;top:0;z-index:1;padding:6px 9px;font:700 11px Arial;letter-spacing:.4px;text-transform:uppercase;display:flex;justify-content:space-between}
  #tal .sec.new{background:#22543d;color:#c6f6d5;border-bottom:2px solid #38a169;cursor:pointer;user-select:none}
  #tal .sec.rest{background:#2d2d2d;color:#bbb;border-bottom:1px solid #444}
  #tal .sec.mugd{background:#5f4b0f;color:#fefcbf;border-bottom:2px solid #d69e2e;cursor:pointer;user-select:none}
  #tal .empty{padding:8px 9px;color:#777;font-style:italic}
  #tal .row .name{font-weight:700;font-size:13px}
  #tal .row .sub{display:block;margin-top:2px}
  #tal .row.new{border-left:3px solid #38a169}
  #tal .gap{height:6px;background:#181818}
  #tal .ff{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;color:#fff;font:700 11px Arial;vertical-align:1px}
  #tal .ffbs{color:#bbb;font-weight:400}
  #tal .keyrow{display:none;gap:6px;padding:6px 9px;border-bottom:1px solid #333;background:#262626}
  #tal .keyrow.on{display:flex}
  #tal .keyrow input{flex:1;min-width:0;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;padding:4px 6px;font:12px Arial}
  #tal .keyrow button,#tal header .hbtns button{background:#444;color:#ddd;border:0;border-radius:4px;padding:3px 7px;font-size:11px}
  #tal .ffmax{color:#bbb;font-size:11px;white-space:nowrap}
  #tal .ffmax input{width:52px;background:#1a1a1a;color:#fff;border:1px solid #555;border-radius:4px;padding:2px 4px;font:12px Arial}
  ${DONATE_CSS}
  ${BRAND_CSS}
  ${SETTINGS_CSS}
  #tal .err{color:#f56565}
  #tal .drug{color:#d6bcfa}
  #tal .sec.selfh{position:sticky;top:0;z-index:1;padding:6px 9px;font:700 11px Arial;letter-spacing:.4px;text-transform:uppercase;display:flex;justify-content:space-between;background:#4a3b12;color:#fbd38d;border-bottom:1px solid #b7791f}
  #tal .row.selfh{border-left:3px solid #b7791f;background:#2a2412}
  #tal .reason{color:#c9b98f;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #tal .cd{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;background:#2a4365;color:#bee3f8;font:700 11px monospace;vertical-align:1px}
  #tal .cd.soon{background:#744210;color:#fefcbf}
  #tal .cd.out{background:#9b2c2c;color:#fff}
  #tal .landed{position:sticky;top:0;z-index:2;padding:8px 9px;background:#c05621;color:#fff;font:700 12px Arial}
  #tal .landed.miss{background:#4a5568;font-weight:400}
  #tal.flash{animation:talflash .9s ease 2}
  @keyframes talflash{0%,100%{box-shadow:0 4px 14px #000a}50%{box-shadow:0 0 0 4px #ed8936,0 4px 14px #000a}}
  #tal-next.find{background:#c05621}
  #tal .act{color:#ddd}
  #tal .act i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}
  #tal .drug b{color:#fff}
  `;
  document.head.appendChild(style);

  const btn = Object.assign(document.createElement('button'), { id: 'tal-next' });
  const toggle = Object.assign(document.createElement('button'), { id: 'tal-toggle' });
  const panel = Object.assign(document.createElement('div'), { id: 'tal' });
  panel.innerHTML = `${brandHTML('Catch the cash before it&#39;s banked')}<header><b id="tal-title"></b><button class="cp-gear" id="tal-gear" type="button" aria-expanded="false">&#9881; Settings</button></header>
                     <div class="cp-set" id="tal-set">
                       <div class="cp-row"><span class="cp-lbl">Max FF</span><label class="ffmax"><input id="tal-ffmax" type="number" inputmode="decimal" step="0.1" min="0" placeholder="off" aria-label="Max FF"></label><span class="cp-hint">hide anyone above this</span></div>
                       <div class="cp-row" id="tal-rehabrow"><span class="cp-lbl">Min rehabs</span><label class="ffmax"><input id="tal-minrehab" type="number" inputmode="numeric" step="1" min="0" placeholder="off" aria-label="Minimum rehabs"></label><span class="cp-hint">Switzerland only</span></div>
                       <div class="cp-row" id="tal-warrow"><span class="cp-lbl">War check</span><button id="tal-war" type="button"></button><span class="cp-hint">ranked war status of self-hosp players</span></div>
                       <div class="cp-row" id="tal-moderow"><span class="cp-lbl">Pages</span><button id="tal-mode" type="button"></button></div>
                       <div class="cp-row"><span class="cp-lbl">FF key</span><button id="tal-keybtn" type="button">Change key</button></div>
                       <div class="keyrow" id="tal-keyrow"><input id="tal-key" type="password" autocomplete="off" placeholder="API key registered at ffscouter.com"><button id="tal-keysave" type="button">Save</button></div>
                       <div class="cp-row"><span class="cp-lbl">List</span><button id="tal-reset" type="button">Reset list</button></div>
                       <div class="cp-row"><span class="cp-lbl">Hospital</span><button id="tal-hwclear" type="button">Clear hospital lists</button><span class="cp-hint">stops out alerts</span></div>
                       <div class="cp-h cp-mg-head" role="button" tabindex="0" data-for="tal-mg" style="cursor:pointer">Known muggers</div>
                       <div id="tal-mg"></div>
                       <div class="cp-h">Mug log</div>
                       <div id="tal-mugs"></div>
                       <div id="tal-upd">${updateHTML()}</div>
                       <div class="cp-h">Storage</div>
                       <div id="tal-store"></div>
                     </div>
                     <div class="list" id="tal-list"></div><div class="foot" id="tal-foot"></div>${donateHTML()}`;
  document.body.append(panel, toggle, btn);

  btn.onclick = nextPage;
  const keyRow = panel.querySelector('#tal-keyrow');
  // Settings menu (gear)
  const setBox = panel.querySelector('#tal-set'), gear = panel.querySelector('#tal-gear');
  const setOpen = on => { setBox.classList.toggle('on', on); gear.classList.toggle('on', on); gear.setAttribute('aria-expanded', on ? 'true' : 'false'); render(); };
  gear.onclick = () => setOpen(!setBox.classList.contains('on'));
  wireMugClear(panel.querySelector('#tal-mugs'), () => render());
  wireMuggers(panel.querySelector('#tal-mg'), () => render());
  wireUpdate(panel.querySelector('#tal-upd'));
  wireStorage(panel.querySelector('#tal-store'), () => { ffCache = {}; drugs = {}; abHosp = {}; render(); queueFF(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { try { render(); } catch {} } });
  panel.querySelector('#tal-key').value = ffKey;
  if (!ffKey) { keyRow.classList.add('on'); setBox.classList.add('on'); gear.classList.add('on'); }
  panel.querySelector('#tal-keybtn').onclick = () => keyRow.classList.toggle('on');
  panel.querySelector('#tal-keysave').onclick = () => {
    ffKey = panel.querySelector('#tal-key').value.trim();
    TS.set('tal_ffkey', ffKey, true);
    ffCache = {}; saveFF(); ffErr = '';
    keyRow.classList.remove('on');
    fetchFF();
    drugErr = ''; queueDrugs();
  };
  panel.querySelector('#tal-list').addEventListener('click', e => {
    if (e.target.closest('#tal-newhead')) { state.newOpen = state.newOpen === false; save(); render(); }
    if (e.target.closest('#tal-loghead')) { state.logOpen = state.logOpen === false; save(); render(); }
  });
  toggle.onclick = () => { state.open = !state.open; save(); render(); };
  panel.querySelector('#tal-reset').onclick = () => { const o = state.open, m = state.mode; state = fresh(detectCountry()); state.open = o; state.mode = m; ingestedOnce = false; save(); ingest(); };
  panel.querySelector('#tal-hwclear').onclick = e => { clearHospLists(); e.target.textContent = 'Cleared'; setTimeout(() => { e.target.textContent = 'Clear hospital lists'; }, 2000); };
  panel.querySelector('#tal-war').onclick = () => { TS.set('cp_abwar', warCheckOn() ? '0' : '1', true); render(); queueHosp(); };
  panel.querySelector('#tal-mode').onclick = () => { state.mode = state.mode === 'p1' ? 'all' : 'p1'; save(); render(); };
  // Max FF: hide anyone with an FF score above this number (blank = no filter)
  const ffMax = () => { try { const v = parseFloat(lsGet('tal_ffmax')); return isNaN(v) ? null : v; } catch { return null; } };
  const ffInput = panel.querySelector('#tal-ffmax');
  if (ffMax() != null) ffInput.value = ffMax();
  let ffInputT;
  ffInput.addEventListener('input', () => {
    clearTimeout(ffInputT);
    ffInputT = setTimeout(() => { TS.set('tal_ffmax', ffInput.value.trim(), true); render(); queueDrugs(); }, 300);
  });
  // Min rehabs (Switzerland only): hide players whose rehab count is below this
  const minRehab = () => { try { const v = parseInt(lsGet('tal_minrehab'), 10); return isNaN(v) ? null : v; } catch { return null; } };
  const rehabInput = panel.querySelector('#tal-minrehab');
  if (minRehab() != null) rehabInput.value = minRehab();
  let rehabInputT;
  rehabInput.addEventListener('input', () => {
    clearTimeout(rehabInputT);
    rehabInputT = setTimeout(() => { TS.set('tal_minrehab', rehabInput.value.trim(), true); render(); }, 300);
  });
  wireDonate(panel);

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = ms => { const s = Math.floor(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`; };

  function render() {
    const now = Date.now();
    const pg = state.lastPage || 1, total = state.totalPages || 1;
    btn.disabled = locked;
    const searching = state.search && state.pending > 0;
    const sTarget = searching ? Math.floor((state.search.lo + state.search.hi) / 2) : 0;
    btn.classList.toggle('find', !!searching);
    btn.innerHTML = searching
      ? `Find<br><span style="font-weight:400;font-size:11px">p${state.search.lo === state.search.hi ? state.search.lo : state.search.lo + '–' + state.search.hi}</span>`
      : watchMode()
      ? `Refresh<br><span style="font-weight:400;font-size:11px">page 1</span>`
      : `Next<br><span style="font-weight:400;font-size:11px">${pg} / ${total}</span>`;
    const modeBtn = panel.querySelector('#tal-mode');
    modeBtn.style.display = state.baselineDone ? '' : 'none';
    panel.querySelector('#tal-moderow').style.display = state.baselineDone ? '' : 'none';
    panel.querySelector('#tal-rehabrow').style.display = isSwiss() ? '' : 'none';
    panel.querySelector('#tal-warrow').style.display = 'none';
    panel.querySelector('#tal-war').textContent = warCheckOn() ? 'On' : 'Off';
    try { warsA = JSON.parse(lsGet('ths_wars')) || warsA; } catch {}
    const mugs = getMugs();
    if (setBox.classList.contains('on')) { panel.querySelector('#tal-mugs').innerHTML = mugLogHTML(mugs); panel.querySelector('#tal-store').innerHTML = storageHTML(); panel.querySelector('#tal-mg').innerHTML = muggersHTML(state.country); mgFold(); }
    modeBtn.textContent = watchMode() ? 'Mode: Page 1' : 'Mode: All pages';
    toggle.textContent = state.open ? 'Hide list' : 'Show list';
    panel.style.display = state.open ? 'flex' : 'none';

    // FF filter (players with no FF score yet stay visible)
    const maxFF = ffMax();
    const ffHidden = p => {
      if (maxFF == null) return false;
      const f = ffCache[p.id];
      if (!f || f.ff == null) return false;
      return +f.ff > maxFF;
    };
    const hiddenByFF = Object.values(state.players).filter(ffHidden).length;
    // Min rehabs (Switzerland only); players whose count hasn't loaded yet stay visible
    const minR = isSwiss() ? minRehab() : null;
    const rehabHidden = p => minR != null && drugs[p.id] && drugs[p.id].rehab != null && drugs[p.id].rehab < minR;
    const hiddenByRehab = minR != null ? Object.values(state.players).filter(p => !ffHidden(p) && rehabHidden(p)).length : 0;
    const list = Object.values(state.players).filter(p => !ffHidden(p) && !rehabHidden(p)).map(p => ({
      ...p,
      // Mugged in the last 15 minutes = already done, so not shown as a new arrival
      isNew: !!state.baselineDone && !!p.afterBaseline && !p.seenAgain && !(mugs[p.id] && mugs[p.id].t && now - mugs[p.id].t < 15 * 60000),
    })).sort((a, b) => (b.isNew - a.isNew) || (b.isNew ? b.firstSeen - a.firstSeen : 0) || (+b.level || 0) - (+a.level || 0));

    const newCount = list.filter(p => p.isNew).length;
    const mgHere = state.country ? muggersIn(state.country) : [];
    panel.querySelector('#tal-title').textContent = `${state.country || 'Abroad'} · ${list.length} people${newCount ? ` · ${newCount} new` : ''}`;
    const ffTag = id => {
      if (!ffKey) return '';
      const s = ffCache[id];
      if (!s) return '<span class="ff" style="background:#3a3a3a">FF …</span>';
      if (s.ff == null) return '<span class="ff" style="background:#3a3a3a">FF ?</span>';
      return `<span class="ff" style="background:${ffColour(s.ff)}">FF ${(+s.ff).toFixed(2)}${s.bs ? ` <span class="ffbs">${esc(s.bs)}</span>` : ''}</span>`;
    };
    const actDot = a => {
      if (!a) return '';
      const col = a === 'Online' ? '#38a169' : a === 'Idle' ? '#d69e2e' : '#718096';
      return `<span class="act"><i style="background:${col}"></i>${a}</span> · `;
    };
    const fmtN = n => n == null || isNaN(n) ? '?' : Number(n).toLocaleString('en-GB');
    const drugLine = id => {
      if (!isSwiss()) return '';
      if (!tornKey()) return '<span class="meta sub drug">Add your API key to see rehabs</span>';
      const d = drugs[id];
      if (!d) return '<span class="meta sub drug">🏥 Rehabs …</span>';
      return `<span class="meta sub drug">🏥 Rehabs done <b>${fmtN(d.rehab)}</b></span>`;
    };
    const row = p => `
      <div class="row ${p.isNew ? 'new' : ''}">
        <div class="grow">
          <a class="name" href="/profiles.php?XID=${p.id}">${esc(p.name)}</a>${ffTag(p.id)}${mugTag(p.id, mugs)}${jobTag(p.id, true)}
          <span class="meta sub">${actDot(p.activity)}${p.level ? 'Level ' + esc(p.level) : 'Level ?'}${p.status === 'Hospital' ? ' · <span class="hosp">In hospital</span>' : p.status ? ' · ' + esc(p.status) : ''}${p.isNew ? ' · arrived ' + ago(now - p.firstSeen) + ' ago' : ''}</span>
          ${drugLine(p.id)}
        </div>
        <a class="atk" href="/loader.php?sid=attack&user2ID=${p.id}" target="_blank" rel="noopener">Attack</a>
      </div>`;

    // Self-hospitalised players here (still in hospital), shown in their own section
    const isSelfHere = p => { return false; if (isSwiss()) return false; const h = abHosp[p.id]; return p.status === 'Hospital' && h && h.self && (!h.until || Date.now() < h.until * 1000 + 60000); };
    const warLineA = h => {
      if (h.facId === undefined) return '';
      if (!h.facId) return '<span class="meta sub">No faction</span>';
      const fname = esc(h.facName || 'Faction');
      if (!warCheckOn()) return `<span class="meta sub">${fname}</span>`;
      const w = warsA[h.facId];
      if (!w) return `<span class="meta sub">${fname} · war check…</span>`;
      return w.war ? `<span class="meta sub" style="color:#feb2b2;font-weight:700">&#9876; ${fname} · ${esc(w.label)}</span>` : `<span class="meta sub">${fname} · not at war</span>`;
    };
    const revTagA = h => h.revivable === 1 ? ' · <span class="revon">Revives on</span>' : h.revivable === 0 ? ' · <span class="revoff">Revives off</span>' : '';
    const selfRow = p => {
      const h = abHosp[p.id];
      const why = /ipecac/i.test(h.reason) ? 'Ipecac' : 'Blood bag';
      return `
      <div class="row selfh">
        <div class="grow">
          <a class="name" href="/profiles.php?XID=${p.id}">${esc(p.name)}</a>${ffTag(p.id)}${h.until ? `<span class="cd" data-out="${h.until * 1000}">${fmtLeftA(h.until * 1000 - Date.now())}</span>` : ''}${mugTag(p.id, mugs)}
          <span class="meta sub">${actDot(p.activity)}${p.level ? 'Level ' + esc(p.level) : 'Level ?'} · ${why}${revTagA(h)}</span>
          <span class="meta sub reason" title="${esc(h.reason)}">${esc(h.reason)}</span>
          ${warLineA(h)}
          ${drugLine(p.id)}
        </div>
        <div class="btns"><a class="atk" href="/loader.php?sid=attack&user2ID=${p.id}" target="_blank" rel="noopener">Attack</a>${h.revivable === 1 ? `<a class="rev" href="/profiles.php?XID=${p.id}" target="_blank" rel="noopener" title="Opens their profile: tap Revive there">Revive</a>` : ''}</div>
      </div>`;
    };
    // Revives on first (soonest out first), then revives off (soonest out first)
    const revA = id => abHosp[id] && abHosp[id].revivable === 1 ? 1 : 0;
    const selfHere = list.filter(p => !p.isNew && isSelfHere(p)).sort((a, b) => (revA(b.id) - revA(a.id)) || ((abHosp[a.id].until || 9e15) - (abHosp[b.id].until || 9e15)));
    const selfSection = selfHere.length
      ? `<div class="gap"></div><div class="sec selfh"><span>&#127973; Self-hosp here</span><span>${selfHere.length}</span></div>` + selfHere.map(selfRow).join('')
      : '';
    // Players on your mug log: their own section under New arrivals, biggest mug first (a new arrival stays in New arrivals)
    const bestMug = id => Math.max(0, ...((mugs[id] && mugs[id].mugs) || []).map(m => m.a || 0));
    const lastMugT = id => { const l = (mugs[id] && mugs[id].mugs) || []; return l.length ? l[l.length - 1].t : 0; };
    const MUG_SHOW_MIN = 500000;   // only players you've mugged for over $500k get the section
    const onLog = p => bestMug(p.id) > MUG_SHOW_MIN && now - lastMugT(p.id) >= 3 * 3600e3;   // not mugged in the last 3 hours
    const logged = list.filter(p => onLog(p) && !p.isNew).sort((a, b) => (bestMug(b.id) - bestMug(a.id)) || (lastMugT(b.id) - lastMugT(a.id)));
    const logOpen = state.logOpen !== false;
    const logSection = logged.length ? `<div class="sec mugd" id="tal-loghead"><span>${logOpen ? '▾' : '▸'} &#128176; On your mug log · over $500k · not in last 3h</span><span>${logged.length}</span></div>` + (logOpen ? logged.map(row).join('') : '') : '';
    const fresh = list.filter(p => p.isNew);
    const byRehab = (a, b) => ((drugs[b.id] && drugs[b.id].rehab != null ? drugs[b.id].rehab : -1) - (drugs[a.id] && drugs[a.id].rehab != null ? drugs[a.id].rehab : -1));
    const rest = list.filter(p => !p.isNew && !isSelfHere(p) && !onLog(p));   // everyone else
    if (isSwiss()) rest.sort(byRehab);
    const newOpen = state.newOpen !== false;
    let html = '';
    if (!list.length) {
      html = '<div class="empty">Tap Next to start building the list.</div>';
    } else if (!state.baselineDone) {
      // First loop: plain list, nobody highlighted
      html += logSection + selfSection;
      const others = list.filter(p => !isSelfHere(p) && !onLog(p));
      if (isSwiss()) others.sort(byRehab);
      html += `<div class="sec rest"><span>Everyone here</span><span>${others.length}</span></div>`;
      html += others.map(row).join('');
    } else {
      html += `<div class="sec new" id="tal-newhead"><span>${newOpen ? '▾' : '▸'} 🛬 New arrivals</span><span>${fresh.length}</span></div>`;
      if (newOpen) {
        html += fresh.length ? fresh.map(row).join('')
          : `<div class="empty">No new arrivals in the last loop.</div>`;
      }
      html += '<div class="gap"></div>' + logSection + selfSection;
      html += `<div class="gap"></div><div class="sec rest"><span>Everyone else</span><span>${rest.length}</span></div>`;
      html += rest.length ? rest.map(row).join('') : '<div class="empty">Nobody else here.</div>';
    }
    if (mgHere.length) html = muggerBanner(state.country, esc) + html;
    if (searching) {
      html = `<div class="landed">🛬 ${state.pending} just landed · ${state.search.lo === state.search.hi ? 'on page ' + state.search.lo : 'somewhere in pages ' + state.search.lo + '–' + state.search.hi} · tap <b>Find</b></div>` + html;
    } else if (state.searchNote) {
      html = `<div class="landed miss">${esc(state.searchNote)} · carry on with Next</div>` + html;
    }
    panel.querySelector('#tal-list').innerHTML = html;

    const seenN = (state.pagesSeen || []).filter(n => n <= total).length;
    const footText = (!state.baselineDone
      ? `First loop: ${seenN} of ${total} pages checked. New arrivals show once every page has been checked.`
      : watchMode() ? `Watching page 1 only · tap "Mode" to cycle all pages again`
      : `Sweep ${state.cycle + 1} · page ${pg} of ${total}`) + (state.count != null ? ` · ${state.count} here` : '') + (hiddenByFF ? ` · ${hiddenByFF} hidden (FF over ${maxFF})` : '') + (hiddenByRehab ? ` · ${hiddenByRehab} hidden (under ${minR} rehabs)` : '') + ` · v${VERSION}` +
      (oldCopy ? ' · an old copy of this script is still installed, please delete it' : '');
    panel.querySelector('#tal-foot').innerHTML = esc(footText) +
      (ffErr ? `<br><span class="err">${esc(ffErr)}</span>` : !ffKey ? '<br>Add your key under "FF key" to see FF stats.' : '') +
      (jobQueue.length ? `<br>Checking jobs: ${jobQueue.length} left` : '') +
      (isSwiss() && drugQueue.length ? `<br>Loading rehabs: ${drugQueue.length} left${psMode() && psMode().mode === 'batch' ? ` (${PS_BATCH} per call)` : psMode() && psMode().mode === 'single' ? ' (1 per call: Torn did not accept a batch)' : ''}` : '') +
      (hospQueue.length ? `<br>Checking hospital reasons: ${hospQueue.length} left` : '') +
      (hospErr ? `<br><span class="err">${esc(hospErr)}</span>` : '') +
      (isSwiss() && drugErr ? `<br><span class="err">${esc(drugErr)}</span>` : '') +
      (TS.err ? `<br><span class="err">${esc(TS.err)}</span>` : '');
  }

  /* ---------------- watch for page changes ---------------- */
  let t;
  new MutationObserver(muts => {
    if (muts.every(m => panel.contains(m.target) || m.target === btn || m.target === toggle)) return;
    clearTimeout(t);
    t = setTimeout(ingest, 400);
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', () => { clearTimeout(t); t = setTimeout(ingest, 400); });

  try { render(); } catch {}   // draw the panel straight away, even before the list has loaded
  ingest();
});

/* =================== BAZAAR PAGE (records what you see) =================== */
guard('Bazaar', function () {
  'use strict';
  if (!/bazaar\.php/.test(location.pathname)) return;
  const id = +((location.search + location.hash).match(/userId=(\d+)/i) || [])[1];
  if (!id) return;
  const get = () => { try { return JSON.parse(lsGet('ths_bazseen')) || {}; } catch { return {}; } };
  const put = v => TS.set('ths_bazseen', v);
  const root = () => document.querySelector('#mainContainer .content-wrapper') || document.querySelector('.content-wrapper') || document.body;

  let toast, last = '';
  function show(msg, ok) {
    if (!toast) {
      toast = document.createElement('div');
      toast.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:90px;z-index:99999;padding:8px 14px;border-radius:16px;font:600 13px Arial;color:#fff;box-shadow:0 2px 8px #0008';
      document.body.appendChild(toast);
    }
    toast.style.background = ok ? '#2f855a' : '#4a5568';
    toast.textContent = msg;
  }

  function check(final) {
    const r = root();
    // Notices like "This user does not have a bazaar" can sit outside the main box, so read the whole page for those
    const text = (document.body.innerText || document.body.textContent || '').replace(/\s+/g, ' ');
    // "Closed" covers a closed bazaar or no bazaar at all. An EMPTY open bazaar is kept: items may have sold, leaving cash on hand
    const closed = /bazaar (is )?(currently )?closed|closed (their|this|his|her) bazaar|is closed\b|bazaar[^.!]{0,40}\bclosed\b|\bclosed\b[^.!]{0,25}\bbazaar|(does not|doesn't|do not) have a bazaar|no bazaar/i.test(text);
    const empty = !closed && /bazaar is empty|no items (for sale|in (this|the|their) bazaar)|(has|have) nothing (for sale|in)/i.test(text);
    const itemEls = r.querySelectorAll('img[src*="/images/items/"], img[data-src*="/images/items/"], img[srcset*="/images/items/"], [style*="/images/items/"]');
    let items = new Set([...itemEls].map((el, i) => el.closest('li, [class*="item"]') || i)).size;
    // Fallback: item cards that show a price
    if (!items) items = [...r.querySelectorAll('[class*="item"]')].filter(el => /\$[\d,]+/.test(el.textContent) && !el.querySelector('[class*="item"]')).length;
    let rec = null;
    if (closed) rec = { open: false, items: 0 };
    else if (items > 0) rec = { open: true, items };
    else if (empty) rec = { open: true, items: 0, empty: true };
    if (!rec) {
      // Couldn't see items or a "closed" notice: don't guess, leave it as not checked
      if (final && !last) show("Hospital list: couldn't read this bazaar", false);
      return;
    }
    const sig = rec.open + ':' + rec.items;
    if (sig === last) return;
    last = sig;
    const all = get();
    all[id] = { ...rec, t: Date.now() };
    if (!put(all)) { show(TS.err || "Hospital list: couldn't save", false); last = ''; return; }
    show(rec.empty ? 'Hospital list: bazaar open · empty (items sold?)'
      : rec.open ? `Hospital list: bazaar open · ${rec.items} item${rec.items === 1 ? '' : 's'}`
      : /have a bazaar|no bazaar/i.test(text) ? 'Hospital list: no bazaar' : 'Hospital list: bazaar closed', rec.open);
  }

  let t;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => check(false), 500); })
    .observe(document.body, { childList: true, subtree: true });
  show('Hospital list: reading bazaar…', false);   // shows straight away so you know the script is running here
  setTimeout(() => check(false), 1200);
  setTimeout(() => check(true), 6000);
});

/* =================== ATTACK PAGE (logs your mugs) =================== */
guard('Attack', function () {
  // Attack pages can be loader.php?sid=attack or page.php?sid=attack; the attack log is loader.php?sid=attackLog
  if (!/(loader|page)\.php/.test(location.pathname) || !/sid=attack/i.test(location.search + location.hash)) return;
  const isLog = /sid=attackLog/i.test(location.search + location.hash);
  const id = +((location.search + location.hash).match(/user2ID=(\d+)/i) || [])[1];
  if (!id && !isLog) return;
  // ---- Known muggers: anyone else fighting the same target ----
  // Torn's log lines: "X initiated an attack against T", "X joined the fight against T", "X mugged T for $..."
  loadMe();
  const ATTACKER = /^([A-Za-z0-9_-]{2,20})\s+(initiated an attack against|joined the fight against|mugged|hospitali[sz]ed|arrested|attacked)\s+([A-Za-z0-9_-]{2,20})/i;
  function spotOthers() {
    try {
      const me = getMe(), root = document.querySelector('#mainContainer, .content-wrapper, [class*="coreWrap"]') || document.body;
      const targets = new Set(), seen = [];
      root.querySelectorAll('li, div, p, span').forEach(el => {
        if (el.querySelector('li')) return;                            // the smallest element that holds one log line
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length > 220) return;
        const m = t.match(ATTACKER); if (!m) return;
        targets.add(m[3].toLowerCase());
        const link = [...el.querySelectorAll('a[href*="XID="]')].find(a => a.textContent.trim().toLowerCase() === m[1].toLowerCase());
        const pid = link ? +((link.getAttribute('href') || '').match(/XID=(\d+)/i) || [])[1] : 0;
        seen.push([pid, m[1]]);
      });
      for (const [pid, nm] of seen) {
        if (/^you$/i.test(nm) || targets.has(nm.toLowerCase()) || (id && pid === id)) continue;   // never the target
        if (me && (pid === me.id || (me.name && nm.toLowerCase() === me.name.toLowerCase()))) continue;   // never you
        addMugger(pid, nm, isLog ? 'attack log' : 'attack page');
      }
    } catch {}
  }
  // Your own mug on an attack log: "J_Sim mugged Lilybaby for $1,802,645" gives the exact amount
  async function ownMugFromLog() {
    if (!isLog) return;
    try {
      const me = (await loadMe()) || getMe(); if (!me || !me.name) return;
      const root = document.querySelector('#mainContainer, .content-wrapper') || document.body, page = (root.textContent || '').replace(/\s+/g, ' ');
      const dm = page.match(/\bon (\d{2})\/(\d{2})\/(\d{2})(?!\d)/);   // "J_Sim vs Lilybaby on 09/12/26" (Torn time = UTC)
      root.querySelectorAll('li, div, p, span').forEach(el => {
        if (el.querySelector('li')) return;
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length > 220) return;
        const m = t.match(/^([A-Za-z0-9_-]{2,20}) mugged ([A-Za-z0-9_-]{2,20}) for \$\s?([\d,]+)/i);
        if (!m || m[1].toLowerCase() !== me.name.toLowerCase()) return;
        const link = [...el.querySelectorAll('a[href*="XID="]')].find(a => a.textContent.trim().toLowerCase() === m[2].toLowerCase());
        const pid = link ? +((link.getAttribute('href') || '').match(/XID=(\d+)/i) || [])[1] : ((getNames()[m[2].toLowerCase()] || {}).id || 0);
        if (!pid) return;
        const tm = ((el.closest('li') || el).textContent.match(/(\d{2}):(\d{2}):(\d{2})/) || []);
        const when = dm && tm.length ? Date.UTC(2000 + +dm[3], +dm[2] - 1, +dm[1], +tm[1], +tm[2], +tm[3]) : Date.now();
        const amt = +m[3].replace(/,/g, ''), log = getMugs(), rec = log[pid] || { name: m[2], mugs: [] };
        rec.name = m[2];
        const same = rec.mugs.find(x => Math.abs(x.t - when) < 5 * 60000);
        if (same) { if (same.a === amt) return; same.a = amt; }       // fix the amount the API worked out
        else { rec.mugs.push({ a: amt, t: when }); rec.mugs.sort((x, y) => x.t - y.t); }
        rec.t = Date.now(); log[pid] = rec; TS.set(MUG_KEY, log);
      });
    } catch {}
  }
  setTimeout(ownMugFromLog, 1800);
  let spotT; const spotObs = new MutationObserver(() => { clearTimeout(spotT); spotT = setTimeout(() => { spotOthers(); ownMugFromLog(); }, 500); });
  spotObs.observe(document.body, { childList: true, subtree: true, characterData: true });
  setTimeout(() => spotObs.disconnect(), 15 * 60000);
  setTimeout(spotOthers, 1500);
  if (isLog) return;   // the mug log below is only for the live attack page
  // Check-in for the mug log: when Cutpurse last ran on an attack page, and what the fight's result said
  const seenAt = { t: Date.now(), url: (location.pathname + location.search).slice(0, 80), snip: '', logged: false };
  TS.set('cp_atk_seen', seenAt);
  function noteResult(text, logged) {
    const m = text.match(/[^.!]{0,80}\b(mugged|hospitali[sz]ed|left|defeated|lost|stalemate|escaped|took|stole)\b[^.!]{0,100}/i);
    if (!m && !logged) return;
    seenAt.snip = m ? m[0].trim().slice(0, 180) : seenAt.snip; seenAt.logged = seenAt.logged || !!logged; seenAt.t2 = Date.now();
    TS.set('cp_atk_seen', seenAt);
  }
  const PATTERNS = [
    /you\s+mugged\s+(.+?)\s+and\s+(?:stole|took|received|got|gained)\s+\$\s?([\d,]+)/i,
    /mugged\s+(.+?)\s+(?:and|for)\s+\$\s?([\d,]+)/i,
  ];
  const AMOUNT_FIRST = /stole\s+\$\s?([\d,]+)\s+from\s+([^.!\n]+)/i;
  let done = false, obs;
  function toast(msg) {
    const t = document.createElement('div');
    t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:70px;z-index:2147483647;padding:8px 14px;border-radius:16px;background:#0a3d2c;color:#e6f2ec;font:700 13px Arial;box-shadow:0 2px 8px #0008';
    t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 6000);
  }
  function check() {
    if (done) return;
    // textContent keeps names in their real case (Torn shows the result in capitals)
    const raw = (document.body.textContent || '').replace(/\s+/g, ' ');
    const text = /mugged|stole/i.test(raw) ? raw : (document.body.innerText || '').replace(/\s+/g, ' ');
    let name = null, amt = null, hit = false;
    for (const re of PATTERNS) { const m = text.match(re); if (m) { name = m[1]; amt = +m[2].replace(/,/g, ''); hit = true; break; } }
    if (!hit) { const m = text.match(AMOUNT_FIRST); if (m) { amt = +m[1].replace(/,/g, ''); name = m[2]; hit = true; } }
    if (!hit && /\byou\s+mugged\b/i.test(text)) { hit = true; const m = text.match(/you\s+mugged\s+([^.!,]+?)(?:\s+and|[.!,])/i); name = m ? m[1] : null; }
    if (!hit) { noteResult(text, false); return; }
    noteResult(text, true);
    done = true; if (obs) obs.disconnect();
    const log = getMugs();
    const rec = log[id] || { name: name || '#' + id, mugs: [] };
    if (name) {
      name = name.trim();
      // If the name came out in capitals, find its real spelling elsewhere on the page (e.g. the fighters' name bar)
      if (name === name.toUpperCase()) {
        const m = raw.match(new RegExp('\\b(' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')\\b', 'i'));
        const all = raw.match(new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi')) || [];
        const nicer = all.find(n => n !== n.toUpperCase());
        if (nicer) name = nicer; else if (m) name = m[1];
      }
      rec.name = name.slice(0, 30);
    }
    const last = rec.mugs[rec.mugs.length - 1];
    if (last && Date.now() - last.t < 120000 && last.a === amt) return;   // same mug seen twice
    rec.mugs.push({ a: amt, t: Date.now() });
    rec.t = Date.now();
    log[id] = rec;
    TS.set(MUG_KEY, log);
  }
  let t;
  obs = new MutationObserver(() => { clearTimeout(t); t = setTimeout(check, 300); });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  check();
});

/* =================== EVENTS PAGE (who mugged you -> known muggers) =================== */
guard('Events', function () {
  if (!/events/i.test(location.pathname + location.search + location.hash)) return;
  loadMe();
  function scan() {
    try {
      const root = document.querySelector('#mainContainer, .content-wrapper') || document.body;
      root.querySelectorAll('li, div, p, span').forEach(el => {
        if (el.querySelector('li')) return;
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (t.length > 200) return;
        const m = t.match(/^([A-Za-z0-9_-]{2,20}) mugged you and stole \$\s?([\d,]+)/i); if (!m || /^someone$/i.test(m[1])) return;
        const link = [...el.querySelectorAll('a[href*="XID="]')].find(a => a.textContent.trim().toLowerCase() === m[1].toLowerCase());
        const pid = link ? +((link.getAttribute('href') || '').match(/XID=(\d+)/i) || [])[1] : 0;
        const all = getMuggers(), key = pid ? String(pid) : 'n:' + m[1].toLowerCase();
        const row = (el.closest('li') || el).textContent.replace(/\s+/g, ' ').trim().slice(0, 160);   // the whole event line, time included
        if (all[key] && all[key].muggedYou && all[key].muggedYou.indexOf(row) >= 0) return;   // this event already counted
        addMugger(pid, m[1], 'mugged you');
        const a2 = getMuggers(), mm = a2[key] || a2['n:' + m[1].toLowerCase()];
        if (mm) { mm.muggedYou = (mm.muggedYou || []).concat([row]).slice(-10); TS.set(MUGGER_KEY, a2); }
      });
    } catch {}
  }
  let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 600); }).observe(document.body, { childList: true, subtree: true });
  setTimeout(scan, 1500);
});

/* =================== PROFILE PAGE (learns name -> ID) =================== */
guard('Profile', function () {
  if (!/profiles\.php/.test(location.pathname)) return;
  const q = location.search + location.hash;
  const xid = +((q.match(/XID=(\d+)/i) || [])[1]) || null;
  const nid = (() => { const m = q.match(/NID=([^&#]+)/i); try { return m ? decodeURIComponent(m[1]).trim() : null; } catch { return m ? m[1] : null; } })();
  const reEsc = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let tries = 0;
  const t = setInterval(() => {
    tries++;
    const text = (document.title + ' ' + (document.body.textContent || '').slice(0, 60000)).replace(/\s+/g, ' ');
    let done = false;
    if (nid) {
      // Opened by name: find that exact name followed by its [ID] (not your own name in the sidebar)
      const m = text.match(new RegExp('(?:^|[^A-Za-z0-9_-])(' + reEsc(nid) + ')\\s*\\[(\\d{1,9})\\]', 'i'));
      if (m) { learnName(m[1], m[2]); done = true; }
    } else if (xid) {
      // Opened by ID: find the name written next to that ID
      const m = text.match(new RegExp('([A-Za-z0-9_-]{2,20})\\s*\\[' + xid + '\\]'));
      if (m) { learnName(m[1], xid); done = true; }
    }
    if (done || tries > 15) clearInterval(t);
  }, 700);
});


/* =================== POKER (reads the table you are watching) =================== */
guard('Poker', function () {
  const url = location.pathname + location.search + location.hash;
  if (!/(page|loader|casino)\.php/.test(location.pathname)) return;
  if (!(/sid=(holdem|poker)/i.test(url) || /casino\.php/.test(location.pathname) || /poker/i.test(document.title))) return;

  const LEFT_KEY = 'cp_pokerleft';         // name -> { stack, id, t }
  const LEFT_SHOW_MS = 30 * 60 * 1000;     // show leavers for 30 minutes
  const STOP = /^(folded|fold|call|check|bet|raise|all|in|all in|waiting|waiting bb|bb|sb|d|dealer|small|big|blind|small blind|big blind|pot|sit|sit in|starting|next|round|cash|games|tournaments|poker|won|winner)$/i;
  const NAME_RE = /^[A-Za-z0-9_-]{2,20}$/;
  const MONEY_RE = /^\$\s?([\d,]+)$/;
  const money = t => +String(t).replace(/[^\d]/g, '');
  const minStack = () => { try { const v = parseFloat(lsGet('cp_pokermin')); return isNaN(v) ? 10e6 : v * 1e6; } catch { return 10e6; } };
  const getLeft = () => { try { return JSON.parse(lsGet(LEFT_KEY)) || {}; } catch { return {}; } };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let seats = {};          // name -> { stack, id, won, missing }

  // FF Scouter scores (shared cache with the other panels). Needs the player's ID, which comes from the seat's profile link.
  const ffKeyP = () => { try { return lsGet('tal_ffkey') || JSON.parse(lsGet('ths_key') || '""') || (PDA_KEY_IN.indexOf('###') === 0 ? '' : PDA_KEY_IN); } catch { return ''; } };
  const getFF = () => { try { return JSON.parse(lsGet('tal_ff')) || {}; } catch { return {}; } };
  const maxFFP = () => { try { const raw = lsGet('cp_pokerffmax'); if (raw === null) return 3.5; const v = parseFloat(raw); return isNaN(v) ? null : v; } catch { return 3.5; } };
  let ffBusyP = false, ffErrP = '', ffLastTry = 0;
  function httpGetP(url) {
    if (typeof PDA_httpGet === 'function') return PDA_httpGet(url, {});
    if (typeof GM_xmlhttpRequest === 'function') return new Promise((res, rej) => GM_xmlhttpRequest({ method: 'GET', url, timeout: 20000, onload: res, onerror: rej, ontimeout: () => rej(new Error('timeout')) }));
    return fetch(url).then(async r => ({ status: r.status, responseText: await r.text() }));
  }
  async function fetchFFP() {
    const key = ffKeyP();
    if (ffBusyP || !key) return;
    const cache = getFF(), now = Date.now();
    if (now - ffLastTry < (ffErrP ? 60000 : 5000)) return;   // don't hammer FF Scouter (wait a minute after an error)
    ffLastTry = now;
    const ids = [...new Set(Object.values(seats).map(v => v.id).concat(Object.values(getLeft()).map(v => v.id)).filter(id => id && (!cache[id] || now - cache[id].t > 3600e3)))];
    if (!ids.length) return;
    ffBusyP = true;
    try {
      const r = await httpGetP(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(key)}&targets=${ids.slice(0, 200).join(',')}`);
      const j = JSON.parse(r.responseText);
      if (!Array.isArray(j)) throw new Error(j && j.error ? j.error : `HTTP ${r.status}`);
      const c2 = getFF(), got = new Set();
      for (const x of j) { got.add(String(x.player_id)); c2[x.player_id] = { ff: x.fair_fight, bs: x.bs_estimate_human, t: now }; }
      for (const id of ids) if (!got.has(String(id))) c2[id] = { ff: null, bs: null, t: now };
      TS.set('tal_ff', c2);
      ffErrP = '';
    } catch (e) { ffErrP = 'FF Scouter: ' + (e.message || e); }
    ffBusyP = false;
    render();
  }
  let seenLog = new WeakSet();
  let firstScan = true, panel = null, flashT = 0, graceUntil = 0;

  // ---- reading the page ----
  function textNodes(root) {
    const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) { const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t) out.push({ t, n }); }
    return out;
  }
  function tableRoot() {
    const pot = textNodes(document.body).find(x => /^POT:/i.test(x.t));
    if (!pot) return null;
    let el = pot.n.parentElement;
    for (let i = 0; i < 12 && el && el.parentElement; i++) {
      const cnt = textNodes(el).filter(x => MONEY_RE.test(x.t)).length;
      if (cnt >= 4) return el;
      el = el.parentElement;
    }
    return el;
  }
  // Look for a player ID in this seat: profile links, attack links, or data attributes that hold a user ID
  const ID_ATTR = /(?:XID=|user2?ID=|userId=|player_?id=|uid=)(\d{3,9})/i;
  function idIn(el) {
    const all = [el, ...(el.querySelectorAll ? el.querySelectorAll('*') : [])];
    for (const e of all) {
      if (!e.attributes) continue;
      for (const a of e.attributes) {
        const v = a.value || '';
        let m = v.match(ID_ATTR);
        if (m) return +m[1];
        if (/^data-(user|player|uid|id|userid|player-id|user-id)$/i.test(a.name) && /^\d{3,9}$/.test(v)) return +v;
        // Torn's poker seats: <div class="opponent___..." id="player-4213776">
        if (a.name === 'id') { const pm = v.match(/^(?:player|user|opponent)[-_](\d{3,9})$/i); if (pm) return +pm[1]; }
      }
    }
    return null;
  }
  function idNear(node, name) {
    // Climb to the seat's own box (stop before it holds another player's stack too)
    let el = node.parentElement, best = null;
    for (let i = 0; i < 6 && el; i++) {
      const monies = textNodes(el).filter(x => MONEY_RE.test(x.t)).length;
      if (monies > 2) break;
      best = el;
      const id = idIn(el);
      if (id) { learnName(name, id); return id; }
      el = el.parentElement;
    }
    const known = getNames()[String(name).toLowerCase()];
    return known ? known.id : null;
  }
  // For the diagnose button: the HTML of one seat
  function seatHTML(name) {
    const root = tableRoot(); if (!root) return '';
    const hit = textNodes(root).find(x => x.t === name); if (!hit) return '';
    let el = hit.n.parentElement, best = el;
    for (let i = 0; i < 6 && el; i++) { if (textNodes(el).filter(x => MONEY_RE.test(x.t)).length > 2) break; best = el; el = el.parentElement; }
    return best.outerHTML.replace(/\s+/g, ' ').slice(0, 3000);
  }
  function readSeats(root) {
    const toks = textNodes(root).filter(x => !/^POT:/i.test(x.t));
    const found = {};
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i].t;
      if (!NAME_RE.test(t) || !/[A-Za-z]/.test(t) || STOP.test(t) || MONEY_RE.test(t)) continue;
      for (let j = i + 1; j <= i + 2 && j < toks.length; j++) {
        if (MONEY_RE.test(toks[j].t)) { found[t] = { stack: money(toks[j].t), id: idNear(toks[i].n, t) }; break; }
        if (NAME_RE.test(toks[j].t) && !STOP.test(toks[j].t)) break;
      }
    }
    return found;
  }
  function readLog() {
    const events = [];
    for (const x of textNodes(document.body)) {
      if (seenLog.has(x.n)) continue;
      let m;
      if ((m = x.t.match(/^(.+?) left the table/i))) events.push({ type: 'left', name: m[1].trim(), n: x.n });
      else if ((m = x.t.match(/^(.+?) joined the table/i))) events.push({ type: 'joined', name: m[1].trim(), n: x.n });
      else if ((m = x.t.match(/^(.+?)\s+won\s+\$([\d,]+)/i))) events.push({ type: 'won', name: m[1].trim(), amt: money(m[2]), n: x.n });
      else continue;
      seenLog.add(x.n);
    }
    return events;
  }

  // ---- what we do with it ----
  function recordLeaver(name, stack, id) {
    if (!stack) return;
    const left = getLeft();
    left[name] = { stack, id: id || null, t: Date.now() };
    TS.set(LEFT_KEY, left);
    // Only ka-ching for people who will show in the list: big enough stack and not over your Max FF
    const f = id && getFF()[id], mx = maxFFP();
    const tooTough = mx != null && f && f.ff != null && +f.ff > mx;
    if (stack >= minStack() && !tooTough) alertLeaver();
  }
  let audio;
  document.addEventListener('click', () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {} }, true);
  function alertLeaver() {
    kaching();
    flashT = Date.now();
  }
  function scan() {
    const root = tableRoot();
    if (!root) return;
    const now = readSeats(root);
    // Switched to another table? Most of the old seats vanish at once (and new names appear).
    // Start fresh for the new table instead of counting everyone you left behind as "left with cash".
    const prevNames = Object.keys(seats);
    const gone = prevNames.filter(n => !now[n]), fresh = Object.keys(now).filter(n => !seats[n]);
    if (prevNames.length && (gone.length >= 3 || (gone.length >= 2 && fresh.length >= 2) || gone.length >= Math.ceil(prevNames.length * 0.6))) {
      seats = {};
      graceUntil = Date.now() + 5000;                // the new table's old log lines are not new events
    }
    const quiet = firstScan || Date.now() < graceUntil;
    for (const e of readLog()) {
      if (quiet) continue;                           // ignore what was already in the log when you arrived
      if (e.type === 'left') {
        if (!seats[e.name]) continue;                // only players we saw sitting at this table
        const s0 = seats[e.name]; recordLeaver(e.name, s0.stack, s0.id); delete seats[e.name];
      }
      if (e.type === 'won') { (seats[e.name] = seats[e.name] || { stack: 0, won: 0 }).won = (seats[e.name].won || 0) + e.amt; }
    }
    // Seat gone for a few checks without a log line: treat as left
    for (const name in seats) {
      if (now[name]) continue;
      seats[name].missing = (seats[name].missing || 0) + 1;
      if (seats[name].missing === 4) { if (!quiet) recordLeaver(name, seats[name].stack, seats[name].id); delete seats[name]; }
    }
    const book = getNames();
    for (const name in now) {
      if (!now[name].id && book[name.toLowerCase()]) now[name].id = book[name.toLowerCase()].id;
      if (now[name].id) learnName(name, now[name].id);
      seats[name] = { ...(seats[name] || {}), ...now[name], missing: 0 };
    }
    firstScan = false;
    render();
  }

  // ---- panel ----
  function build() {
    const st = document.createElement('style');
    st.textContent = `
    #cpk{position:fixed;left:8px;right:8px;bottom:80px;z-index:99991;max-height:46vh;display:flex;flex-direction:column;background:#1f1f1f;color:#ddd;border:1px solid #0a3d2c;border-radius:8px;font:12px Arial;box-shadow:0 4px 14px #000a}
    #cpk.min .cpk-body{display:none}
    #cpk.flash{animation:cpkflash .9s ease 3}
    @keyframes cpkflash{50%{box-shadow:0 0 0 4px #ed8936,0 4px 14px #000a}}
    #cpk header{display:flex;align-items:center;gap:6px;padding:6px 9px;border-bottom:1px solid #333}
    #cpk header b{flex:1;color:#fff}
    #cpk header button{background:#2d3b35;color:#e6f2ec;border:0;border-radius:4px;padding:4px 8px;font:700 11px Arial}
    #cpk .cpk-body{display:flex;flex-direction:column;min-height:0}
    #cpk .cpk-set{display:none;flex-direction:column;gap:6px;padding:6px 9px;background:#232826;border-bottom:1px solid #333}
    #cpk .cpk-set.on{display:flex}
    #cpk .cpk-hint{color:#8a9a93;font-size:11px}
    #cpk .cpk-set button{background:#444;color:#ddd;border:0;border-radius:4px;padding:4px 9px;font-size:11px}
    #cpk .ff{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;color:#fff;font:700 11px Arial;vertical-align:1px}
    #cpk .foot{padding:4px 9px;color:#999;font-size:11px;border-top:1px solid #333}
    #cpk .cpk-set input{width:64px;background:#1a1a1a;color:#fff;border:1px solid #555;border-radius:4px;padding:3px 5px;font:12px Arial}
    #cpk .cpk-list{overflow-y:auto}
    #cpk .sec{padding:5px 9px;font:700 11px Arial;letter-spacing:.4px;text-transform:uppercase;display:flex;justify-content:space-between}
    #cpk .sec.left{background:#7b341e;color:#feebc8}
    #cpk .sec.seat{background:#2d2d2d;color:#bbb}
    #cpk .r{display:flex;align-items:center;gap:6px;padding:5px 9px;border-bottom:1px solid #2a2a2a}
    #cpk .r.big{background:#3b2414}
    #cpk .r .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #cpk .r .n b{color:#fff;font-size:13px}
    #cpk .r .m{color:#fbd38d;font-weight:700}
    #cpk .r .w{color:#9ae6b4;font-size:11px;margin-left:4px}
    #cpk .r .ago{color:#999;font-size:11px}
    #cpk .r a{border-radius:3px;padding:3px 7px;color:#fff!important;text-decoration:none;white-space:nowrap}
    #cpk .atk{background:#9b2c2c}
    #cpk .pro{background:#2b6cb0}
    #cpk .empty{padding:7px 9px;color:#888;font-style:italic}
    ${BRAND_CSS}
    ${DONATE_CSS}
    ${SETTINGS_CSS}`;
    document.head.appendChild(st);
    panel = document.createElement('div');
    panel.id = 'cpk';
    panel.innerHTML = `${brandHTML('Catch the cash before it&#39;s banked')}
      <header><b id="cpk-title">Poker</b><button id="cpk-gear" type="button">&#9881;</button><button id="cpk-min" type="button">Hide</button></header>
      <div class="cpk-body">
        <div class="cpk-set" id="cpk-set">
          <div><span>Max FF</span> <input id="cpk-maxff" type="number" inputmode="decimal" min="0" step="0.1" placeholder="off" aria-label="Max FF"> <span class="cpk-hint">hide anyone above this</span></div>
          <div><span>Alert when someone leaves with at least $</span><input id="cpk-minstack" type="number" inputmode="decimal" min="0" step="1" aria-label="Minimum stack in millions"><span>m</span></div>
          <div><button id="cpk-clear" type="button">Clear "Left with cash"</button></div>
          <div id="cpk-upd" class="cp-set" style="display:flex;padding:0;border:0;background:none">${updateHTML()}</div>
        </div>
        <div class="cpk-list" id="cpk-list"></div>
        <div class="foot" id="cpk-foot"></div>
        ${donateHTML()}
      </div>`;
    document.body.appendChild(panel);
    wireDonate(panel);
    wireUpdate(panel.querySelector('#cpk-upd'));
    const inp = panel.querySelector('#cpk-minstack');
    inp.value = minStack() / 1e6;
    const ffi = panel.querySelector('#cpk-maxff');
    if (maxFFP() != null) ffi.value = maxFFP();
    ffi.addEventListener('input', () => { TS.set('cp_pokerffmax', ffi.value.trim(), true); render(); });
    inp.addEventListener('input', () => { TS.set('cp_pokermin', inp.value.trim(), true); render(); });
    panel.querySelector('#cpk-clear').onclick = () => { try { lsDel(LEFT_KEY); } catch {} render(); };
    panel.querySelector('#cpk-gear').onclick = () => panel.querySelector('#cpk-set').classList.toggle('on');
    panel.querySelector('#cpk-min').onclick = () => { panel.classList.toggle('min'); panel.querySelector('#cpk-min').textContent = panel.classList.contains('min') ? 'Show' : 'Hide'; };
  }
  const agoTxt = t => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m + 'm ago'; };
  const fmt = n => typeof fmtMoney === 'function' ? fmtMoney(n) : '$' + Number(n).toLocaleString('en-GB');
  function links(name, id) {
    return id ? `<a class="atk" href="/loader.php?sid=attack&user2ID=${id}" target="_blank" rel="noopener">Attack</a>`
              : `<a class="pro" href="/profiles.php?NID=${encodeURIComponent(name)}" target="_blank" rel="noopener">Profile</a>`;
  }
  function render() {
    if (!panel) build();
    const min = minStack();
    const left = getLeft();
    const ffc = getFF(), maxFF = maxFFP();
    const ffOf = v => v.id && ffc[v.id] && ffc[v.id].ff != null ? +ffc[v.id].ff : null;
    const tooTough = v => maxFF != null && ffOf(v) != null && ffOf(v) > maxFF;
    const ffTagP = v => {
      if (!v.id) return '<span class="ff" style="background:#3a3a3a" title="No player ID on this seat">FF ?</span>';
      const f = ffc[v.id];
      if (!f) return ffKeyP() ? '<span class="ff" style="background:#3a3a3a">FF &hellip;</span>' : '';
      if (f.ff == null) return '<span class="ff" style="background:#3a3a3a">FF ?</span>';
      const col = f.ff < 2 ? '#2b6cb0' : f.ff < 3.5 ? '#2f855a' : f.ff < 4.5 ? '#c05621' : '#c53030';
      return `<span class="ff" style="background:${col}">FF ${(+f.ff).toFixed(2)}</span>`;
    };
    const book = getNames();
    for (const n in left) if (!left[n].id && book[n.toLowerCase()]) left[n].id = book[n.toLowerCase()].id;
    const allLeavers = Object.entries(left).filter(([, v]) => Date.now() - v.t < LEFT_SHOW_MS && v.stack >= min);
    const leavers = allLeavers.filter(([, v]) => !tooTough(v)).sort((a, b) => b[1].t - a[1].t);
    const allSeats = Object.entries(seats);
    const list = allSeats.filter(([, v]) => !tooTough(v)).sort((a, b) => b[1].stack - a[1].stack);
    const hidden = (allSeats.length - list.length) + (allLeavers.length - leavers.length);
    const noId = allSeats.filter(([, v]) => !v.id).length;
    panel.querySelector('#cpk-title').textContent = `Poker watch · ${list.length} seated · v${SCRIPT_VERSION}`;
    let html = `<div class="sec left"><span>&#128682; Left with cash</span><span>${leavers.length}</span></div>`;
    html += leavers.length ? leavers.map(([n, v]) => `<div class="r big"><div class="n"><b>${esc(n)}</b>${ffTagP(v)} <span class="m">${fmt(v.stack)}</span><br><span class="ago">left ${agoTxt(v.t)}</span></div>${links(n, v.id)}</div>`).join('')
      : `<div class="empty">Nobody has left with ${fmt(min)}+ yet. Keep this table open.</div>`;
    html += `<div class="sec seat"><span>At the table</span><span>${list.length}</span></div>`;
    html += list.map(([n, v]) => `<div class="r${v.stack >= min ? ' big' : ''}"><div class="n"><b>${esc(n)}</b>${ffTagP(v)} <span class="m">${fmt(v.stack)}</span>${v.won ? `<span class="w">+${fmt(v.won)} won</span>` : ''}</div>${links(n, v.id)}</div>`).join('') || '<div class="empty">Waiting for the table to load.</div>';
    panel.querySelector('#cpk-list').innerHTML = html;
    panel.querySelector('#cpk-foot').innerHTML = esc([
      hidden ? `${hidden} hidden (FF over ${maxFF})` : '',
      noId ? `${noId} with no player ID (FF unknown)` : '',
      !ffKeyP() ? 'Add your FF key on the abroad or hospital panel to see FF' : '',
      ffErrP,
    ].filter(Boolean).join(' \u00b7 ')) || '&nbsp;';
    fetchFFP();
    if (flashT && Date.now() - flashT < 3000) { panel.classList.remove('flash'); void panel.offsetWidth; panel.classList.add('flash'); flashT = 0; }
  }

  let t;
  new MutationObserver(muts => {
    if (panel && muts.every(m => panel.contains(m.target))) return;
    clearTimeout(t); t = setTimeout(scan, 300);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(scan, 2000);
  scan();
});

/* =================== HOSPITAL PAGE =================== */
guard('Hospital', function () {
  'use strict';
  if (!/hospitalview\.php/.test(location.pathname)) return;

  /* ---------------- settings ---------------- */
  // Only these two hospital reasons count as self-hospitalised
  const SELF_HOSP = /Severe emesis following Ipecac Syrup ingestion|Suffering from an acute hemolytic transfusion reaction/i;
  const isSelfHosp = reason => SELF_HOSP.test(reason);
  const TAP_LOCK_MS = 700;            // one page load per tap
  const BAZ_TTL = 10 * 60 * 1000;     // re-check activity / faction / revives every 10 minutes (the out-alert watch keeps them fresher)
  const SEEN_TTL = 15 * 60 * 1000;    // a bazaar you opened counts as checked for 15 minutes
  // Max FF box in the header: hide anyone with an FF score above it (blank = no limit; unknown FF stays visible)
  const maxFF = () => { try { const raw = lsGet('ths_ffmax'); if (raw === null) return 3.5; const v = parseFloat(raw); return isNaN(v) ? null : v; } catch { return 3.5; } };
  const overMax = id => { const m = maxFF(), f = ffCache[id]; return m != null && !!f && f.ff != null && +f.ff > m; };
  const WAR_TTL = 10 * 60 * 1000;     // re-check a faction's wars every 10 minutes
  // Abroad hospitals keep their own list, so it never mixes with Torn's hospital list
  const ABROAD_AT_START = (() => { try { const t = document.title + ' ' + [...document.querySelectorAll('h4, .content-title, .title-black')].map(e => e.textContent).join(' ') + ' ' + (document.body.textContent || '').slice(0, 20000); const m = t.match(new RegExp('\\b(' + Object.keys(HOSP_ADJ).join('|') + ') Hospital\\b')); return /Travel Home/i.test(t) || !!(m && HOSP_ADJ[m[1]]); } catch { return false; } })();
  const KEY = ABROAD_AT_START ? 'ths_state_ab' : 'ths_state';

  /* ---------------- storage ---------------- */
  const ls = {
    get: (k, d) => { try { const v = lsGet(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => TS.set(k, v),
  };
  const fresh = () => ({ cycle: 0, lastPage: 0, totalPages: 1, open: true, restOpen: false, players: {} });
  let state = ls.get(KEY, null) || fresh();
  const save = () => ls.set(KEY, state);
  // Re-check saved players with the current rules (clears earlier false matches)
  for (const id in state.players) state.players[id].self = isSelfHosp(state.players[id].reason || '');

  const PDA_KEY = PDA_KEY_IN;   // Torn PDA's key (from the loader, or swapped in directly)
  let apiKey = ls.get('ths_key', '') || (PDA_KEY.includes('#') ? '' : PDA_KEY);
  let baz = ls.get('ths_baz', {});      // id -> { activity, lastSeen, facId, facName, t }  (Torn API profile)
  // Bazaar open/closed, recorded when YOU open someone's bazaar (Torn made bazaar data private in the API)
  let seen = ls.get('ths_bazseen', {}); // id -> { open, items, t }
  const safeRender = () => { try { render(); } catch {} };   // panel may not exist yet
  window.addEventListener('storage', e => { if (e.key === 'ths_bazseen') safeRender(); });
  // Coming back to this tab: refresh straight away
  document.addEventListener('visibilitychange', () => { if (!document.hidden) safeRender(); });
  window.addEventListener('focus', safeRender);
  window.addEventListener('pageshow', safeRender);
  const bazState = id => { const v = seen[id]; if (!v) return 'unknown'; const ttl = v.open ? SEEN_TTL : 2 * 60 * 60 * 1000; if (Date.now() - v.t > ttl) return 'unknown'; return v.open ? 'open' : 'closed'; };
  let apiErr = '';
  let locked = false;

  /* ---------------- FF Scouter stats (shares key + cache with the abroad page) ---------------- */
  const FF_TTL = 60 * 60 * 1000, FF_BATCH = 200;
  // FF key saved on the abroad page, otherwise the Torn API key saved here (it must be registered at ffscouter.com)
  const ffKeyNow = () => { try { return lsGet('tal_ffkey') || apiKey; } catch { return apiKey; } };
  let ffCache = ls.get('tal_ff', {});
  let ffBusy = false, ffErr = '', ffTimer;

  function httpGet(url) {
    if (typeof PDA_httpGet === 'function') return PDA_httpGet(url, {});
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => GM_xmlhttpRequest({
        method: 'GET', url, timeout: 20000,
        onload: resolve, onerror: reject, ontimeout: () => reject(new Error('timeout')),
      }));
    }
    return fetch(url).then(async r => ({ status: r.status, responseText: await r.text() }));
  }

  async function fetchFF() {
    const key = ffKeyNow();
    if (ffBusy || !key) return;
    const now = Date.now();
    // Only self-hosp players are ever shown, so only look those up
    const need = Object.keys(state.players).filter(id => state.players[id].self && (!ffCache[id] || now - ffCache[id].t > FF_TTL));
    if (!need.length) return;
    ffBusy = true;
    try {
      for (let i = 0; i < need.length; i += FF_BATCH) {
        const ids = need.slice(i, i + FF_BATCH);
        const r = await httpGet(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(key)}&targets=${ids.join(',')}`);
        const j = JSON.parse(r.responseText);
        if (!Array.isArray(j)) throw new Error(j && j.error ? j.error : `HTTP ${r.status}`);
        const got = new Set();
        for (const s of j) { got.add(String(s.player_id)); ffCache[s.player_id] = { ff: s.fair_fight, bs: s.bs_estimate_human, t: now }; }
        for (const id of ids) if (!got.has(String(id))) ffCache[id] = { ff: null, bs: null, t: now };
      }
      ffErr = '';
      for (const id in ffCache) if (now - ffCache[id].t > 24 * FF_TTL) delete ffCache[id];
      ls.set('tal_ff', ffCache);
    } catch (e) {
      ffErr = 'FF Scouter: ' + (e.message || e);
    } finally {
      ffBusy = false;
      render();
    }
  }
  const queueFF = () => { clearTimeout(ffTimer); ffTimer = setTimeout(fetchFF, 400); };
  const ffColour = ff => ff == null ? '#555' : ff < 2 ? '#2b6cb0' : ff < 3.5 ? '#2f855a' : ff < 4.5 ? '#c05621' : '#c53030';

  /* ---------------- hospital countdown ---------------- */
  function parseSecs(str) {
    if (!str) return 0;
    const c = str.match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
    if (c) return (+(c[1] || 0)) * 3600 + (+c[2]) * 60 + (+c[3]);
    let s = 0;
    const units = { d: 86400, h: 3600, m: 60, s: 1 };
    str.replace(/(\d+)\s*(d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)\b/gi, (_, n, u) => { s += (+n) * units[u[0].toLowerCase()]; return _; });
    return s;
  }
  function fmtLeft(ms) {
    if (ms <= 0) return 'OUT';
    const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h ? `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s` : `${m}m ${String(s).padStart(2, '0')}s`;
  }

  /* ---------------- page reading ---------------- */
  function main() {
    return document.querySelector('#mainContainer .content-wrapper') ||
           document.querySelector('.content-wrapper') ||
           document.querySelector('#mainContainer') || document.body;
  }

  function pager() {
    const boxes = main().querySelectorAll('[class*="pagination"], [class*="pager"], [class*="page-number"], .gallery-wrapper-nav');
    const byNum = new Map();
    boxes.forEach(b => b.querySelectorAll('a, button, li, span').forEach(el => {
      const t = el.textContent.trim();
      if (!/^\d+$/.test(t) || el.children.length) return;
      const n = +t;
      if (!byNum.has(n)) byNum.set(n, el.closest('a, button') || el);
    }));
    // Fallback: read page from the URL hash (hospitalview.php#start=50)
    const start = +((location.hash.match(/start=(\d+)/) || [])[1] || 0);
    const hashPage = Math.floor(start / 50) + 1;
    if (!byNum.size) return { byNum, current: hashPage, last: Math.max(hashPage, state.totalPages || 1), hashOnly: true };
    const nums = [...byNum.keys()].sort((a, b) => a - b);
    let current = nums.find(n => {
      const el = byNum.get(n);
      const cls = (el.className + ' ' + (el.parentElement ? el.parentElement.className : '')).toLowerCase();
      return /active|current|selected/.test(cls) || el.getAttribute('aria-current');
    }) || hashPage;
    return { byNum, current, last: Math.max(nums[nums.length - 1], current) };
  }

  function readPlayers() {
    const seen = new Map();
    main().querySelectorAll('a[href*="profiles.php?XID="]').forEach(a => {
      const id = +(a.href.match(/XID=(\d+)/) || [])[1];
      if (!id || seen.has(id)) return;
      const row = a.closest('li, tr, [class*="row"]') || a.parentElement;
      const img = a.querySelector('img');
      const name = (a.textContent.trim() || (img && (img.alt || img.title)) || a.title || `#${id}`).replace(/\s+/g, ' ').slice(0, 40);
      const text = (row.textContent || '').replace(/\s+/g, ' ').trim();
      const reasonEl = row.querySelector('[class*="reason"], [class*="description"]');
      // Strip the player's own name so a name like "BloodyX" can't trigger a match
      const reason = (reasonEl ? reasonEl.textContent : text.split(name).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 120);
      const timeEl = row.querySelector('[class*="time"]');
      const time = timeEl ? timeEl.textContent.replace(/\s+/g, ' ').trim()
                          : ((text.match(/(\d+\s*h\s*)?\d+\s*m(in)?(\s*\d+\s*s)?/i) || [])[0] || '');
      const level = (text.match(/(?:Level|Lvl|LV)\s*:?\s*(\d+)/i) || [])[1] || '';
      seen.set(id, { id, name, reason, time, level, self: isSelfHosp(reason) });
      try { learnName(name, id); } catch {}
    });
    return [...seen.values()];
  }

  /* ---------------- self-hosped again ---------------- */
  // Setting (Settings > Re-hosps, on by default): when someone on the list goes back into hospital for a new stay, take
  // them off the list (and out of the out-alert watch). When you reach their page again they come back as a new entry,
  // with their bazaar check started over (the old one is from before they went back in).
  const rehospRemove = () => { try { return lsGet('cp_rehosp') !== '0'; } catch { return true; } };   // on unless switched off
  function tidyRehosp(now) {
    state.gone = state.gone || {}; state.removed = state.removed || {};
    for (const id in state.gone) if (now - state.gone[id].t > 12 * 3600e3) delete state.gone[id];
    for (const id in state.removed) if (now - state.removed[id] > 12 * 3600e3) delete state.removed[id];
  }
  function markGone(id, outAt) { state.gone = state.gone || {}; if (outAt) state.gone[id] = { t: Date.now(), outAt }; }
  function forgetBazaar(id) { const all = ls.get('ths_bazseen', {}); if (all[id]) { delete all[id]; ls.set('ths_bazseen', all); seen = all; } }
  function removeRehosp(id, now) { forgetBazaar(id);  state.removed = state.removed || {}; state.removed[id] = now; delete state.players[id]; if (state.gone) delete state.gone[id]; }

  /* ---------------- merging ---------------- */
  function ingest() {
    const pg = pager();
    const page = pg.current;
    // Pages are swept last → 1, then back to the last page: that jump completes a loop
    const wrapped = (pg.last > 1 && page === pg.last && state.lastPage === 1) || (pg.last === 1 && state.lastPage === 1);
    if (wrapped) {
      state.cycle++;
      for (const id in state.players) {
        if (state.players[id].lastCycle < state.cycle - 1) delete state.players[id];
      }
    }
    state.lastPage = page;
    state.totalPages = pg.last;

    const now = Date.now();
    const onPage = readPlayers();
    const ids = new Set(onPage.map(p => p.id));
    tidyRehosp(now);
    for (const p of onPage) {
      if (!p.self) { delete state.players[p.id]; continue; }   // only self-hosp players are kept (saves storage)
      let old = state.players[p.id];
      const wasRemoved = !!state.removed[p.id]; delete state.removed[p.id];   // reached their page again: back on the list
      const secs = parseSecs(p.time);
      // The page only shows minutes ("1h 2m"). Keep the exact time from the API once we have it,
      // unless the page time has moved by more than 90s (e.g. they went back into hospital)
      const pageOut = secs > 0 ? now + secs * 1000 : 0;
      // Back in hospital for a new stay: a release time well after the one we knew (while listed, or since they left)
      const knownOut = (old && old.outAt) || (state.gone[p.id] && state.gone[p.id].outAt) || 0;
      if (wasRemoved || (rehospRemove() && knownOut && pageOut > knownOut + 120000)) { forgetBazaar(p.id); delete state.gone[p.id]; old = null; }   // a new stay: start them over
      const keepExact = old && old.outExact && old.outAt && (!pageOut || Math.abs(old.outAt - pageOut) < 90000);
      const outAt = keepExact ? old.outAt : pageOut || (old && old.outAt) || 0;
      state.players[p.id] = { ...p, lastCycle: state.cycle, seenAt: now, outAt, outExact: !!keepExact };
    }
    // Anyone previously listed on this page but missing now has left hospital
    for (const id in state.players) {
      const p = state.players[id];
      if (p.page === page && !ids.has(+id)) { markGone(id, p.outAt); delete state.players[id]; }
    }
    for (const p of onPage) if (state.players[p.id]) state.players[p.id].page = page;

    save();
    render();
    queueBazaars();
    queueFF();
  }

  /* ---------------- bazaar checks (Torn API) ---------------- */
  let bazQueue = [], bazRunning = false, warQueue = [];

  function queueBazaars() {
    const now = Date.now();
    baz = ls.get('ths_baz', baz);   // includes what the out-alert watch has looked up
    // Factions learned by the watch still need their war status
    if (!abroadHosp || warCheckOn()) for (const p of Object.values(state.players)) { const b = baz[p.id]; if (p.self && b && b.facId && !(wars[b.facId] && now - wars[b.facId].t < WAR_TTL) && !warQueue.includes(b.facId)) warQueue.push(b.facId); }
    const want = Object.values(state.players)
      .filter(p => p.self && !overMax(p.id) && (!baz[p.id] || now - baz[p.id].t > BAZ_TTL))
      .map(p => p.id);
    for (const id of want) if (!bazQueue.includes(id)) bazQueue.push(id);
    runBazQueue();
  }

  async function runBazQueue() {
    if (bazRunning || !apiKey) return;
    bazRunning = true;
    while (warQueue.length) { await checkWar(warQueue.shift()); render(); }
    while (bazQueue.length) {
      const id = bazQueue.shift();
      if (!state.players[id]) continue;
      const fresh0 = ls.get('ths_baz', {})[id];
      if (fresh0 && Date.now() - fresh0.t < BAZ_TTL) { baz[id] = fresh0; continue; }   // the watch just looked them up
      try {
        // Activity, faction and exact hospital release time (bazaar data is no longer public in the API)
        const j = await tornApi(`https://api.torn.com/user/${id}?selections=profile&key=${encodeURIComponent(apiKey)}&comment=HospScan`, 's');
        if (j.error) {
          apiErr = `API error ${j.error.code}: ${j.error.error}`;
          if ([1, 2, 5, 10, 13, 16].includes(j.error.code)) { bazQueue = []; break; }  // bad key / rate limit: stop
        } else {
          const fac = j.faction || {};
          baz[id] = {
            t: Date.now(),
            activity: (j.last_action && j.last_action.status) || '',
            lastSeen: (j.last_action && j.last_action.relative) || '',
            facId: +fac.faction_id || 0, facName: fac.faction_name || '',
            revivable: j.revivable === undefined ? null : +j.revivable,
          };
          const until = j.status && +j.status.until;
          if (until && state.players[id]) { state.players[id].outAt = until * 1000; state.players[id].outExact = true; save(); }   // saved so the out-alert watch on other pages sees the exact time
          apiErr = '';
          { const b2 = ls.get('ths_baz', {}); b2[id] = baz[id]; baz = { ...b2 }; ls.set('ths_baz', b2); }   // merge: the watch writes here too
          noteJob(id, j);
          if (baz[id].facId && (!abroadHosp || warCheckOn())) await checkWar(baz[id].facId);
        }
      } catch (e) {
        apiErr = 'API: ' + (e.message || e);
      }
      render();
      await new Promise(res => setTimeout(res, 300));
    }
    bazRunning = false;
    render();
  }

  /* ---------------- faction war check (Torn API v2) ---------------- */
  let wars = ls.get('ths_wars', {});   // facId -> { war: bool, label, t }
  async function checkWar(fid) {
    if (wars[fid] && Date.now() - wars[fid].t < WAR_TTL) return;
    try {
      const j = await tornApi(`https://api.torn.com/v2/faction/${fid}/wars?key=${encodeURIComponent(apiKey)}&comment=HospBazaar`, 's');
      if (j.error) { apiErr = `API error ${j.error.code}: ${j.error.error}`; return; }
      const w = j.wars || {};
      const now = Date.now() / 1000;
      const live = x => x && (!x.end || x.end > now) && !x.winner;
      const asList = x => Array.isArray(x) ? x : x ? Object.values(x) : [];
      const enemy = x => {
        const f = asList(x && x.factions).find(f => +f.id !== +fid);
        return f && f.name ? ` vs ${f.name}` : '';
      };
      let label = '';
      if (live(w.ranked)) label = 'Ranked war' + enemy(w.ranked);
      else if (asList(w.raids).some(live)) label = 'Raid' + enemy(asList(w.raids).find(live));
      else if (asList(w.territory).some(live)) label = 'Territory war';
      wars[fid] = { war: !!label, label, t: Date.now() };
      ls.set('ths_wars', wars);
    } catch (e) {
      apiErr = 'War check: ' + (e.message || e);
    }
  }

  /* ---------------- the button ---------------- */
  function nextPage() {
    if (locked) return;
    locked = true;
    setTimeout(() => { locked = false; render(); }, TAP_LOCK_MS);
    render();
    const pg = pager();
    // Only one page: Next just refreshes it
    if (!pg || pg.last <= 1) { location.reload(); return; }
    // Go backwards: soonest-out players are on the last pages
    const target = pg.current <= 1 ? pg.last : pg.current - 1;
    const el = pg.byNum.get(target);
    if (el) { el.click(); return; }
    if (pg.hashOnly) { location.hash = `#start=${(target - 1) * 50}`; return; }
    location.reload();
  }

  // Back to the last page (where the soonest-out players are) to start going through the list again
  function lastPage() {
    if (locked) return;
    const pg = pager();
    if (!pg || pg.last <= 1 || pg.current === pg.last) return;
    locked = true;
    setTimeout(() => { locked = false; render(); }, TAP_LOCK_MS);
    render();
    const el = pg.byNum.get(pg.last);
    if (el) { el.click(); return; }
    location.hash = `#start=${(pg.last - 1) * 50}`;
  }

  /* ---------------- UI ---------------- */
  const style = document.createElement('style');
  style.textContent = `
  #ths-last{position:fixed;right:10px;bottom:200px;z-index:99992;border:0;border-radius:16px;background:#2b6cb0;color:#fff;font:600 12px Arial;padding:7px 11px;box-shadow:0 2px 6px #0007}
  #ths-next{position:fixed;right:10px;bottom:80px;z-index:99992;width:72px;height:72px;border-radius:50%;border:0;background:#2b6cb0;color:#fff;font:700 13px Arial;box-shadow:0 3px 10px #0008;touch-action:manipulation}
  #ths-next:disabled{background:#4a5568}
  #ths-toggle{position:fixed;right:10px;bottom:160px;z-index:99992;border:0;border-radius:16px;background:#333;color:#fff;font:600 12px Arial;padding:7px 11px;box-shadow:0 2px 6px #0007}
  #ths{position:fixed;left:8px;right:92px;bottom:80px;z-index:99991;max-height:62vh;display:flex;flex-direction:column;background:#1f1f1f;color:#ddd;border:1px solid #0a3d2c;border-radius:8px;font:12px Arial;box-shadow:0 4px 14px #000a}
  #ths header{padding:7px 9px;border-bottom:1px solid #333;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px}
  #ths header b{color:#fff}
  #ths header button,#ths .keyrow button{background:#444;color:#ddd;border:0;border-radius:4px;padding:3px 7px;font-size:11px}
  #ths .keyrow{display:none;gap:6px;padding:6px 9px;border-bottom:1px solid #333;background:#262626}
  #ths .keyrow.on{display:flex}
  #ths .keyrow input{flex:1;min-width:0;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:4px;padding:4px 6px;font:12px Arial}
  #ths .list{overflow-y:auto}
  #ths .sec{position:sticky;top:0;z-index:1;padding:6px 9px;font:700 11px Arial;letter-spacing:.4px;text-transform:uppercase;display:flex;justify-content:space-between;user-select:none}
  #ths .sec.hot{background:#22543d;color:#c6f6d5;border-bottom:2px solid #38a169}
  #ths .sec.self{background:#4a3b12;color:#fbd38d;border-bottom:1px solid #b7791f}
  #ths .sec.rest{background:#2d2d2d;color:#bbb;border-bottom:1px solid #444;cursor:pointer}
  #ths .row{display:flex;align-items:center;gap:6px;padding:6px 9px;border-bottom:1px solid #2a2a2a}
  #ths .row.hot{background:#1e3a24;border-left:3px solid #38a169}
  #ths .row.self{border-left:3px solid #b7791f}
  #ths .row a{color:#7fb3ff;text-decoration:none}
  #ths .grow{flex:1;min-width:0}
  #ths .name{font-weight:700;font-size:13px}
  #ths .meta{color:#999;font-size:11px;display:block;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #ths .tag{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;font:700 10px Arial;color:#fff;vertical-align:1px}
  #ths .btn{border-radius:3px;padding:3px 7px;color:#fff!important;white-space:nowrap}
  #ths .baz{background:#2f855a}
  #ths .atk{background:#9b2c2c}
  #ths .rev{background:#2c7a7b;color:#fff!important;border-radius:3px;padding:3px 7px;text-decoration:none}
  #ths .revon{color:#9ae6b4;font-weight:700}
  #ths .revoff{color:#999}
  #ths .mark{display:flex;gap:4px}
  #ths .mark button{flex:1;border:0;border-radius:3px;padding:3px 0;font:700 12px Arial;color:#fff;background:#2d3748}
  #ths .mark button[data-mark="open"]{background:#276749}
  #ths .mark button[data-mark="none"]{background:#4a5568}
  #ths .act{color:#ddd}
  #ths .act i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:0}
  #ths .war{color:#feb2b2;font-weight:700}
  #ths header button#ths-rw.on{background:#9b2c2c;color:#fff}
  #ths .ffmax{color:#bbb;font-size:11px;white-space:nowrap}
  #ths .ffmax input{width:52px;background:#1a1a1a;color:#fff;border:1px solid #555;border-radius:4px;padding:2px 4px;font:12px Arial}
  #ths .nofac{color:#888}
  #ths .btns{display:flex;flex-direction:column;gap:4px;align-items:stretch;text-align:center}
  #ths .cd{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;background:#2a4365;color:#bee3f8;font:700 11px monospace;vertical-align:1px}
  #ths .cd.soon{background:#744210;color:#fefcbf}
  #ths .cd.out{background:#9b2c2c;color:#fff}
  #ths .ff{display:inline-block;margin-left:5px;padding:1px 5px;border-radius:3px;color:#fff;font:700 11px Arial;vertical-align:1px}
  #ths .ffbs{color:#ddd;font-weight:400}
  #ths .empty{padding:8px 9px;color:#777;font-style:italic}
  #ths .gap{height:6px;background:#181818}
  #ths .foot{padding:5px 9px;border-top:1px solid #333;color:#999;font-size:11px}
  ${DONATE_CSS}
  ${BRAND_CSS}
  ${SETTINGS_CSS}
  #ths .err{color:#f56565}
  `;
  document.head.appendChild(style);

  const btn = Object.assign(document.createElement('button'), { id: 'ths-next' });
  const toggle = Object.assign(document.createElement('button'), { id: 'ths-toggle' });
  const lastBtn = Object.assign(document.createElement('button'), { id: 'ths-last', type: 'button', textContent: '\u23EE Last page' });
  lastBtn.onclick = lastPage;
  const panel = Object.assign(document.createElement('div'), { id: 'ths' });
  panel.innerHTML = `
    ${brandHTML('Catch the cash before it&#39;s banked')}<header><b id="ths-title"></b><button class="cp-gear" id="ths-gear" type="button" aria-expanded="false">&#9881; Settings</button></header>
    <div class="cp-set" id="ths-set">
      <div class="cp-row"><span class="cp-lbl">Max FF</span><label class="ffmax"><input id="ths-ffmax" type="number" inputmode="decimal" step="0.1" min="0" placeholder="off" aria-label="Max FF"></label><span class="cp-hint">hide anyone above this</span></div>
      <div class="cp-row"><span class="cp-lbl">Ranked war</span><button id="ths-rw" type="button"></button></div>
      <div class="cp-row"><span class="cp-lbl">Out alerts</span><button id="ths-hw" type="button"></button><span class="cp-hint">in Torn: only players with an open bazaar; abroad: all self-hosp. Works on any Torn page</span></div>
      <div class="cp-row"><span class="cp-lbl">API budget</span><label class="ffmax"><input id="ths-budget" type="number" inputmode="numeric" min="20" max="100" step="5" aria-label="API calls per minute"> /min</label><span class="cp-hint">all Cutpurse calls; out alerts use what's left. Torn's limit is 100 (PDA uses some)</span></div>
      <div class="cp-row"><span class="cp-lbl">Sound</span><button id="ths-snd" type="button">Test sound</button><span class="cp-hint" id="ths-sndst"></span></div>
      <div class="cp-row"><span class="cp-lbl">30s warning</span><button id="ths-hwsoon" type="button"></button><span class="cp-hint">sound 30 seconds before any self-hosp on the list is out</span></div>
      <div class="cp-row"><span class="cp-lbl">Alert log</span><button id="ths-hwlogbtn" type="button">Show</button><span class="cp-hint">recent alerts and sound status</span></div>
      <div id="ths-hwlog" style="display:none"></div>
      <div class="cp-row"><span class="cp-lbl"></span><button id="ths-hwclear" type="button">Clear hospital lists</button><span class="cp-hint">Torn's and abroad; stops the watch</span></div>
      <div class="cp-row" id="ths-warrow"><span class="cp-lbl">War check</span><button id="ths-war" type="button"></button><span class="cp-hint">abroad only</span></div>
      <div class="cp-row"><span class="cp-lbl">Closed</span><button id="ths-closed" type="button"></button><span class="cp-hint">closed or no bazaar</span></div>
      <div class="cp-row"><span class="cp-lbl">Re-hosps</span><button id="ths-rehosp" type="button"></button><span class="cp-hint">when someone self-hosps again: off the list until you reach their page again (then back, bazaar unchecked)</span></div>
      <div class="cp-row"><span class="cp-lbl">API key</span><button id="ths-keybtn" type="button">Change key</button></div>
      <div class="keyrow" id="ths-keyrow"><input id="ths-key" type="password" autocomplete="off" placeholder="Torn API key (Public is enough)"><button id="ths-keysave" type="button">Save</button></div>
      <div class="cp-row"><span class="cp-lbl">List</span><button id="ths-reset" type="button">Reset list</button></div>
      <div class="cp-h cp-mg-head" role="button" tabindex="0" data-for="ths-mg" style="cursor:pointer">Known muggers</div>
      <div id="ths-mg"></div>
      <div class="cp-h">Mug log</div>
      <div id="ths-mugs"></div>
      <div id="ths-upd">${updateHTML()}</div>
      <div class="cp-h">Storage</div>
      <div id="ths-store"></div>
    </div>
    <div class="list" id="ths-list"></div>
    <div class="foot" id="ths-foot"></div>${donateHTML()}`;
  document.body.append(panel, toggle, btn, lastBtn);

  const $ = id => panel.querySelector('#' + id);
  const keyRow = $('ths-keyrow');
  const setBox = $('ths-set'), gear = $('ths-gear');
  const setOpen = on => { setBox.classList.toggle('on', on); gear.classList.toggle('on', on); gear.setAttribute('aria-expanded', on ? 'true' : 'false'); render(); };
  gear.onclick = () => setOpen(!setBox.classList.contains('on'));
  wireMugClear($('ths-mugs'), () => render());
  wireMuggers($('ths-mg'), () => render());
  wireUpdate($('ths-upd'));
  wireStorage($('ths-store'), () => { ffCache = {}; baz = {}; wars = {}; render(); queueBazaars(); queueFF(); });
  $('ths-key').value = apiKey;
  if (!apiKey) { keyRow.classList.add('on'); setBox.classList.add('on'); gear.classList.add('on'); }

  btn.onclick = nextPage;
  toggle.onclick = () => { state.open = !state.open; save(); render(); };
  $('ths-keybtn').onclick = () => keyRow.classList.toggle('on');
  $('ths-keysave').onclick = () => {
    apiKey = $('ths-key').value.trim(); ls.set('ths_key', apiKey);
    baz = {}; ls.set('ths_baz', baz); apiErr = '';
    keyRow.classList.remove('on');
    queueBazaars();
  };
  $('ths-reset').onclick = () => { const o = state.open, rw = state.hideRW; state = fresh(); state.open = o; state.hideRW = rw; save(); ingest(); };
  $('ths-war').onclick = () => { TS.set('cp_abwar', warCheckOn() ? '0' : '1', true); render(); if (warCheckOn()) { for (const id in baz) if (baz[id].facId && !wars[baz[id].facId]) baz[id].t = 0; queueBazaars(); } };
  $('ths-hw').onclick = () => { const c = hwCfg(); TS.set('cp_hw', { on: !c.on, soon: c.soon }); render(); };
  $('ths-budget').value = apiBudget();
  $('ths-snd').onclick = () => { kcPrime(); kaching(); setTimeout(() => { $('ths-sndst').textContent = 'Sound: ' + kcStatus() + '. Heard nothing? Check the phone isn\'t on silent and the volume is up.'; }, 300); };
  const drawLog = () => {
    let l = []; try { l = JSON.parse(lsGet('cp_hw_log') || '[]'); } catch {}
    const tm = t => { const d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'); };
    $('ths-hwlog').innerHTML = (l.length ? l.map(e => `<div class="cp-mug-row" style="display:block"><b style="color:#fbd38d">${tm(e.t)}</b> ${esc(e.text)} <span class="cp-mug-ago" style="width:auto">· ${esc(e.page)} · v${esc(e.v)}</span></div>`).join('') : '<div class="cp-mug-empty">Nothing yet. Alerts show here as they happen.</div>') + `<div class="cp-hint">Sound right now: ${esc(kcStatus())}</div>`;
  };
  $('ths-hwlogbtn').onclick = () => { const box = $('ths-hwlog'), on = box.style.display === 'none'; box.style.display = on ? '' : 'none'; $('ths-hwlogbtn').textContent = on ? 'Hide' : 'Show'; if (on) drawLog(); };
  window.addEventListener('storage', e => { if (e.key === 'cp_hw_log' && $('ths-hwlog').style.display !== 'none') drawLog(); });
  setInterval(() => { if ($('ths-hwlog').style.display !== 'none') drawLog(); }, 3000);
  $('ths-hwsoon').onclick = () => { const c = hwCfg(); TS.set('cp_hw', { on: c.on, soon: !c.soon }); render(); if (!c.soon) { try { kaching(true); } catch {} } };
  $('ths-hwclear').onclick = () => { const o = state.open, rw = state.hideRW, sc = state.showClosed; clearHospLists(); state = fresh(); state.open = o; state.hideRW = rw; state.showClosed = sc; if (abroadHosp) state.place = abroadHosp; save(); render(); $('ths-hwclear').textContent = 'Cleared'; setTimeout(() => { $('ths-hwclear').textContent = 'Clear hospital lists'; }, 2000); };
  $('ths-budget').addEventListener('change', () => { TS.set('cp_budget', String(Math.min(100, Math.max(20, parseInt($('ths-budget').value, 10) || 85))), true); $('ths-budget').value = apiBudget(); render(); });
  $('ths-rw').onclick = () => { state.hideRW = !state.hideRW; save(); render(); };
  $('ths-rehosp').onclick = () => { TS.set('cp_rehosp', rehospRemove() ? '0' : '1', true); render(); };
  $('ths-closed').onclick = () => { state.showClosed = !state.showClosed; save(); render(); };
  wireDonate(panel);
  const ffIn = $('ths-ffmax');
  if (maxFF() != null) ffIn.value = maxFF();
  let ffInT;
  ffIn.addEventListener('input', () => {
    clearTimeout(ffInT);
    ffInT = setTimeout(() => { TS.set('ths_ffmax', ffIn.value.trim(), true); render(); queueBazaars(); }, 300);
  });
  $('ths-list').addEventListener('click', e => {
    const mk = e.target.closest('[data-mark]');
    if (mk) {
      const all = ls.get('ths_bazseen', {});
      all[mk.dataset.id] = mk.dataset.mark === 'open' ? { open: true, items: 0, manual: true, t: Date.now() } : { open: false, items: 0, manual: true, t: Date.now() };
      ls.set('ths_bazseen', all);
      render();
      return;
    }
    if (e.target.closest('#ths-resthead')) { state.restOpen = !state.restOpen; save(); render(); }
  });

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Travelling: the hospital page is the local one ("Japanese Hospital", with a Travel Home button)
  let abroadHosp = '';
  function detectAbroadHosp() {
    if (abroadHosp) {
      if (ABROAD_AT_START && state.place !== abroadHosp) {
        if (state.place && placeOfHospLabel(state.place) !== placeOfHospLabel(abroadHosp)) { const o = state.open; state = fresh(); state.open = o; }   // different country: start a new list
        state.place = abroadHosp; save();
      }
      return;
    }
    const heads = [...document.querySelectorAll('h4, .content-title, .title-black, [class*="title"]')].map(e => e.textContent.replace(/\s+/g, ' ').trim()).join(' | ');
    const m = (heads + ' | ' + document.title).match(new RegExp('\\b(' + Object.keys(HOSP_ADJ).join('|') + ') Hospital\\b'));
    const away = /Travel Home/i.test((main().textContent || '').slice(0, 20000));
    if (m && HOSP_ADJ[m[1]]) abroadHosp = m[0];
    else if (away) abroadHosp = 'Hospital abroad';
  }
  function render() {
    try { detectAbroadHosp(); } catch {}
    seen = ls.get('ths_bazseen', {});   // pick up bazaars you opened in another tab
    const pg = state.lastPage || 1, total = state.totalPages || 1;
    btn.disabled = locked;
    btn.innerHTML = state.lastPage === 1 && total > 1 && state.cycle === 0 && !Object.keys(state.players).length
      ? 'Start<br><span style="font-weight:400;font-size:11px">from last</span>'
      : total <= 1 ? 'Refresh<br><span style="font-weight:400;font-size:11px">1 / 1</span>'
      : `◀ Next<br><span style="font-weight:400;font-size:11px">${pg} / ${total}</span>`;
    toggle.textContent = state.open ? 'Hide list' : 'Show list';
    panel.style.display = state.open ? 'flex' : 'none';

    // Soonest out first; unknown times last
    // Revives on first (soonest out first), then revives off (soonest out first)
    const revH = p => baz[p.id] && baz[p.id].revivable === 1 ? 1 : 0;
    const byOut = (a, b) => (revH(b) - revH(a)) || ((a.outAt || Infinity) - (b.outAt || Infinity));
    const all = Object.values(state.players);
    const tooTough = p => overMax(p.id);
    const hiddenFF = all.filter(p => p.self && tooTough(p)).length;
    // Players whose faction is in a ranked war (known once their faction has been checked)
    const inRW = p => { if (abroadHosp && !warCheckOn()) return false; const b = baz[p.id], w = b && b.facId && wars[b.facId]; return !!(w && w.war && /^Ranked war/.test(w.label || '')); };
    const hiddenRW = state.hideRW ? all.filter(p => p.self && !tooTough(p) && inRW(p)).length : 0;
    const selfs = all.filter(p => p.self && !tooTough(p) && !(state.hideRW && inRW(p)));
    const mugs = getMugs();
    if (setBox.classList.contains('on')) { $('ths-mugs').innerHTML = mugLogHTML(mugs); $('ths-store').innerHTML = storageHTML(); $('ths-mg').innerHTML = muggersHTML(abroadHosp ? placeOfHospLabel(abroadHosp) : 'Torn'); mgFold(); }
    const rwBtn = $('ths-rw');
    rwBtn.textContent = state.hideRW ? 'Ranked war: hidden' : 'Ranked war: shown';
    rwBtn.classList.toggle('on', !!state.hideRW);
    // Abroad (e.g. "Japanese Hospital" while travelling): just self-hosp, soonest out first, no bazaar checks
    const abroadOf = () => abroadHosp;
    const hot = abroadHosp ? [] : selfs.filter(p => bazState(p.id) === 'open').sort(byOut);
    const unchecked = abroadHosp ? [] : selfs.filter(p => bazState(p.id) === 'unknown').sort(byOut);
    const closed = abroadHosp ? [] : selfs.filter(p => bazState(p.id) === 'closed').sort(byOut);
    const selfCount = selfs.length - (state.showClosed ? 0 : closed.length);
    $('ths-closed').closest('.cp-row').style.display = abroadHosp ? 'none' : '';
    $('ths-warrow').style.display = abroadHosp ? '' : 'none';
    $('ths-war').textContent = warCheckOn() ? 'On' : 'Off';
    $('ths-hw').textContent = hwCfg().on ? 'On' : 'Off';
    $('ths-hwsoon').textContent = hwCfg().soon ? 'Sound on' : 'Sound off';
    if (!/Heard nothing/.test($('ths-sndst').textContent)) $('ths-sndst').textContent = 'Sound: ' + kcStatus();
    $('ths-rw').closest('.cp-row').style.display = abroadHosp && !warCheckOn() ? 'none' : '';
    const cBtn = $('ths-closed');
    cBtn.textContent = state.showClosed ? 'Shown' : 'Hidden';
    $('ths-rehosp').textContent = rehospRemove() ? 'Remove' : 'Keep';
    const nRemoved = Object.keys(state.removed || {}).length;
    lastBtn.style.display = total > 1 && pg !== total ? '' : 'none';

    $('ths-title').textContent = abroadHosp ? `${abroadHosp} · self-hosp · ${selfCount}` : `Self-hosp · ${selfCount} · open: ${hot.length}`;

    const agoMin = t => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m + 'm ago'; };
    const bazTag = p => {
      if (!p.self || abroadOf(p)) return '';
      const st = bazState(p.id), v = seen[p.id];
      if (st === 'open') return `<span class="tag" style="background:#2f855a">${v.empty ? 'open · empty' : v.items ? v.items + ' item' + (v.items === 1 ? '' : 's') : 'open'} · ${agoMin(v.t)}</span>`;
      if (st === 'closed' && v.manual) return `<span class="tag" style="background:#555">marked closed · ${agoMin(v.t)}</span>`;
      if (st === 'closed') return `<span class="tag" style="background:#555">closed · ${agoMin(v.t)}</span>`;
      return '<span class="tag" style="background:#4a5568">not checked</span>';
    };
    const ffTag = id => {
      if (!ffKeyNow()) return '';
      const s = ffCache[id];
      if (!s) return '<span class="ff" style="background:#3a3a3a">FF …</span>';
      if (s.ff == null) return '<span class="ff" style="background:#3a3a3a">FF ?</span>';
      return `<span class="ff" style="background:${ffColour(s.ff)}">FF ${(+s.ff).toFixed(2)}${s.bs ? ` <span class="ffbs">${esc(s.bs)}</span>` : ''}</span>`;
    };
    const actTag = p => {
      const b = baz[p.id];
      if (!b || !b.activity) return '';
      const a = b.activity.toLowerCase();
      const col = a === 'online' ? '#38a169' : a === 'idle' ? '#d69e2e' : '#718096';
      return `<span class="act" title="${esc(b.lastSeen)}"><i style="background:${col}"></i>${esc(b.activity)}</span>`;
    };
    const warTag = p => {
      const b = baz[p.id];
      if (!b || !b.facId) return b ? '<span class="nofac">No faction</span>' : '';
      const w = wars[b.facId];
      const fname = esc(b.facName || 'Faction');
      if (abroadHosp && !warCheckOn()) return `<span class="nofac">${fname}</span>`;
      if (!w) return `<span class="nofac">${fname} · war check…</span>`;
      return w.war ? `<span class="war">⚔ ${fname} · ${esc(w.label)}</span>` : `<span class="nofac">${fname} · not at war</span>`;
    };
    const cdTag = p => p.outAt ? `<span class="cd" data-out="${p.outAt}">${fmtLeft(p.outAt - Date.now())}</span>` : '';
    const row = (p, cls) => `
      <div class="row ${cls}">
        <div class="grow">
          <a class="name" href="/profiles.php?XID=${p.id}" target="_blank" rel="noopener">${esc(p.name)}</a>${ffTag(p.id)}${cdTag(p)}${bazTag(p)}${mugTag(p.id, mugs)}
          <span class="meta">${actTag(p)}${p.level ? ' · Level ' + esc(p.level) : ''} · ${/ipecac/i.test(p.reason) ? 'Ipecac' : 'Blood bag'}${baz[p.id] && baz[p.id].revivable === 1 ? ' · <span class="revon">Revives on</span>' : baz[p.id] && baz[p.id].revivable === 0 ? ' · <span class="revoff">Revives off</span>' : ''}</span>
          <span class="meta">${warTag(p)}</span>
          ${(() => { const jt = jobTag(p.id, !!abroadHosp || bazState(p.id) === 'open'); return jt && (abroadHosp || bazState(p.id) === 'open') ? '<span class="meta" style="white-space:normal">' + jt + '</span>' : ''; })()}
        </div>
        <div class="btns">
          <a class="btn atk" href="/loader.php?sid=attack&user2ID=${p.id}" target="_blank" rel="noopener">Attack</a>
          ${baz[p.id] && baz[p.id].revivable === 1 ? `<a class="btn rev" href="/profiles.php?XID=${p.id}" target="_blank" rel="noopener" title="Opens their profile: tap Revive there">Revive</a>` : ''}
          ${p.self && !abroadOf(p) ? `<a class="btn baz" href="/bazaar.php?userId=${p.id}" target="_blank" rel="noopener">Bazaar</a>
` : ''}
        </div>
      </div>`;

    let html = '';
    if (!all.length) {
      html = '<div class="empty">Tap Next to start building the list.</div>';
    } else if (!selfCount) {
      html = '<div class="empty">No self-hosp players found yet. Keep tapping Next.</div>';
    } else if (abroadHosp) {
      html += `<div class="sec self"><span>Revives on first · soonest out</span><span>${selfs.length}</span></div>`;
      html += selfs.slice().sort(byOut).map(p => row(p, 'self')).join('');
    } else {
      html += `<div class="sec hot"><span>🟢 Bazaar open</span><span>${hot.length}</span></div>`;
      html += hot.length ? hot.map(p => row(p, 'hot')).join('') : '<div class="empty">None confirmed yet. Tap Bazaar on someone below to check.</div>';
      html += `<div class="gap"></div><div class="sec self"><span>Not checked · tap Bazaar</span><span>${unchecked.length}</span></div>`;
      html += unchecked.length ? unchecked.map(p => row(p, 'self')).join('') : '<div class="empty">None.</div>';
      if (closed.length && state.showClosed) {
        html += `<div class="gap"></div><div class="sec rest" id="ths-resthead"><span>${state.restOpen ? '▾' : '▸'} Closed / no bazaar</span><span>${closed.length}</span></div>`;
        if (state.restOpen) html += closed.map(p => row(p, '')).join('');
      }
    }
    if (abroadHosp) html = muggerBanner(placeOfHospLabel(abroadHosp), esc) + html;
    $('ths-list').innerHTML = html;
    tick();

    const pending = ` · ${selfCount} self-hosp shown` + (hiddenFF ? ` · ${hiddenFF} hidden (FF over ${maxFF()})` : '') + (hiddenRW ? ` · ${hiddenRW} hidden (ranked war)` : '') + (!state.showClosed && closed.length ? ` · ${closed.length} closed hidden` : '') + (bazQueue.length ? ` · loading details ${bazQueue.length}` : '') + (nRemoved ? ` · ${nRemoved} self-hosped again (back when you reach their page)` : '');
    let hwLine = '';
    try { const hs = JSON.parse(lsGet('cp_hw_stat') || 'null'), hc = hwCfg(); if (!hc.on) hwLine = 'Out alerts off'; else if (hs && Date.now() - hs.t < 15000) hwLine = `Watching ${hs.watch} online${hs.off ? ' + ' + hs.off + ' offline' : ''} self-hosp${hs.where ? ' (' + hs.where + ')' : ''}` + (hs.outs ? ` · ${hs.outs} out` : '') + (hs.err ? ` · ${hs.err}` : ''); } catch {}
    $('ths-foot').innerHTML = esc(`${state.cycle === 0 ? 'First loop' : 'Loop ' + (state.cycle + 1)} · page ${pg} of ${total}${pending} · v${SCRIPT_VERSION}`) + (hwLine ? '<br>&#128065; ' + esc(hwLine) : '') + '<br>&#128225; ' + esc(apiLine()) +
      (apiErr ? `<br><span class="err">${esc(apiErr)}</span>` : '') +
      (ffErr ? `<br><span class="err">${esc(ffErr)}</span>` : '') +
      (TS.err ? `<br><span class="err">${esc(TS.err)}</span>` : '');
  }

  /* ---------------- live countdown (updates the timers only, every second) ---------------- */
  function tick() {
    const now = Date.now();
    panel.querySelectorAll('[data-out]').forEach(el => {
      const left = +el.dataset.out - now;
      el.textContent = fmtLeft(left);
      el.classList.toggle('soon', left > 0 && left <= 5 * 60000);
      el.classList.toggle('out', left <= 0);
    });
  }
  let seenRaw = '', footN = 0;
  setInterval(() => {
    tick();
    if (++footN % 5 === 0) safeRender();   // keeps the out-alert status line current
    // Pick up bazaar results saved from another tab
    let raw = ''; try { raw = lsGet('ths_bazseen') || ''; } catch {}
    if (raw !== seenRaw) { seenRaw = raw; render(); }
    // Drop people who have been out of hospital for over a minute
    const now = Date.now();
    let changed = false;
    // Exact release times read by the out-alert watch
    try { const snW = JSON.parse(lsGet('cp_hw_seen') || '{}'); for (const id in snW) { const pl = state.players[id], w = snW[id]; if (pl && w.until && w.state === 'Hospital' && w.t > (pl.seenAt || 0) - 600000 && pl.outAt !== w.until * 1000 && (!pl.outAt || Math.abs(pl.outAt - w.until * 1000) < 6 * 3600e3)) { if (rehospRemove() && pl.outAt && w.t > (pl.seenAt || 0) && w.until * 1000 > pl.outAt + 120000) { removeRehosp(id, now); changed = true; continue; } pl.outAt = w.until * 1000; pl.outExact = true; changed = true; } } } catch {}
    // Out early (seen by the out-alert watch): show OUT now
    try { const outsW = JSON.parse(lsGet('cp_hw_out') || '{}'); for (const id in outsW) { const pl = state.players[id], ot = outsW[id] && (outsW[id].t || outsW[id]); if (pl && ot > (pl.seenAt || 0) && (!pl.outAt || pl.outAt > ot)) { pl.outAt = ot; changed = true; } } } catch {}
    for (const id in state.players) {
      const o = state.players[id].outAt;
      if (o && now - o > 60000) { markGone(id, o); delete state.players[id]; changed = true; }
    }
    if (changed) { save(); render(); }
  }, 1000);

  /* ---------------- watch for page changes ---------------- */
  let t;
  new MutationObserver(muts => {
    if (muts.every(m => panel.contains(m.target) || m.target === btn || m.target === toggle || m.target === lastBtn)) return;
    clearTimeout(t);
    t = setTimeout(ingest, 250);
  }).observe(main(), { childList: true, subtree: true });
  window.addEventListener('hashchange', () => { clearTimeout(t); t = setTimeout(ingest, 400); });

  ingest();
});

}
if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
