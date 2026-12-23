// ==UserScript==
// @name         J_Sim Hold 'Em or Fold 'Em
// @namespace    torn-poker-advisor
// @version      1.4.0
// @author       J_Sim [3659615]
// @description  Read-only Hold'em advisor: equity, pot odds, suggested action and bet size. Never clicks, never sends requests to Torn.
// @match        https://www.torn.com/page.php?sid=holdem*
// @match        https://torn.com/page.php?sid=holdem*
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9Ii01IC00IDExNCAxMTQiPjxyZWN0IHg9Ii01IiB5PSItNCIgd2lkdGg9IjExNCIgaGVpZ2h0PSIxMTQiIHJ4PSIyNCIgZmlsbD0iIzFhMTIwYyIvPjxwYXRoIGQ9Ik00NyAxMGE0MCA0MCAwIDAgMCAwIDgweiIgZmlsbD0iI2ZmN2ExYSI+PC9wYXRoPjxwYXRoIGQ9Ik00NCAxOS41MDBhMzEgMzEgMCAwIDAgMCA2MSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjMiIG9wYWNpdHk9IjAuMzUiPjwvcGF0aD48cGF0aCBkPSJNNTAgNDBjLTMgNy0xMyAxMi0xMyAyMCAwIDUgNCA4IDcuNSA4IDIgMCAzLjUwMC0uOCA0LjUwMC0yLS40IDMtMS41MDAgNS0zLjUwMCA3SDUweiIgZmlsbD0iI2ZmZmZmZiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNDcgNTApIHNjYWxlKDEuNTUpIHRyYW5zbGF0ZSgtNTAgLTU2LjUpIj48L3BhdGg+PGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMSA2KSByb3RhdGUoNyA1MyA1MCkiPjxwYXRoIGQ9Ik01MyAxMGE0MCA0MCAwIDAgMSAwIDgweiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmY3YTFhIiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjwvcGF0aD48cGF0aCBkPSJNNTAgNDBjLTMgNy0xMyAxMi0xMyAyMCAwIDUgNCA4IDcuNSA4IDIgMCAzLjUwMC0uOCA0LjUwMC0yLS40IDMtMS41MDAgNS0zLjUwMCA3SDUweiIgZmlsbD0iI2ZmN2ExYSIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNTMgNTApIHNjYWxlKC0xLjU1IDEuNTUpIHRyYW5zbGF0ZSgtNTAgLTU2LjUpIj48L3BhdGg+PC9nPjwvc3ZnPg==
// @run-at       document-idle
// @grant        none
// @license      MIT
// ==/UserScript==

/*
 * Reads only the poker table you have open and are looking at (it pauses when the tab is hidden).
 * No requests to Torn, no API key, no automated clicks. You make every action yourself.
 * The only thing it loads is the J_Sim logo fonts from Google Fonts, same as the other J_Sim scripts.
 */
(function () {
  'use strict';

  // ───────────── Selectors: if Torn changes its page, fix them here ─────────────
  const SEL = {
    seat: '[id^="player-"], [class*="opponent___"], [class*="playerMeGateway___"]',
    me: '[class*="playerMeGateway___"]',
    opponent: '[class*="opponent___"]',
    board: '[class*="communityCards___"]',
    cardFace: '[class*="front___"] > div',
    status: '[class*="status"], [class*="state___"]',
    pot: '[class*="pot"], [class*="Pot"]',
    log: '[class*="message___"]',
    buttons: 'button, [role="button"]',
  };

  // ───────────── Tuning ─────────────
  // Share of starting hands opponents are assumed to see a flop with.
  const STYLES = { tight: 0.25, normal: 0.42, loose: 0.65 };
  // Share of hands worth open-raising, by number of opponents still in the hand.
  const OPEN = [0, 0.65, 0.42, 0.32, 0.25, 0.21, 0.18, 0.16, 0.15, 0.14];
  const SIMS = 5000;

  // ───────────── Cards & evaluator ─────────────
  // card = rank*4 + suit, rank 0..12 (2..A)
  const RANKS = '23456789TJQKA', SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
  const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush',
    'Full house', 'Four of a kind', 'Straight flush'];

  function straightHigh(mask) { // high rank of best straight, or -1
    for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
    return (mask & 0x100f) === 0x100f ? 3 : -1;
  }
  const cnt = new Int8Array(13), sMask = new Int32Array(4), sCnt = new Int8Array(4);
  function topBits(mask, n) { // pack top n ranks into base-16 digits
    let v = 0;
    for (let r = 12; r >= 0 && n > 0; r--) if (mask >> r & 1) { v = v * 16 + r; n--; }
    while (n-- > 0) v *= 16;
    return v;
  }
  const C5 = 16 ** 5;
  function evaluate(cards, len) { // best 5-card score from 2..7 cards; higher wins
    cnt.fill(0); sMask.fill(0); sCnt.fill(0);
    let mask = 0;
    for (let i = 0; i < len; i++) {
      const r = cards[i] >> 2, s = cards[i] & 3;
      cnt[r]++; sMask[s] |= 1 << r; sCnt[s]++; mask |= 1 << r;
    }
    let fl = -1;
    for (let s = 0; s < 4; s++) if (sCnt[s] >= 5) fl = s;
    if (fl >= 0) {
      const h = straightHigh(sMask[fl]);
      if (h >= 0) return 8 * C5 + h;
    }
    let q = -1, t = -1, t2 = -1, p = -1, p2 = -1;
    for (let r = 12; r >= 0; r--) {
      if (cnt[r] === 4) { if (q < 0) q = r; }
      else if (cnt[r] === 3) { if (t < 0) t = r; else if (t2 < 0) t2 = r; }
      else if (cnt[r] === 2) { if (p < 0) p = r; else if (p2 < 0) p2 = r; }
    }
    if (q >= 0) return 7 * C5 + q * 16 + topBits(mask & ~(1 << q), 1);
    if (t >= 0 && (t2 >= 0 || p >= 0)) return 6 * C5 + t * 16 + Math.max(t2, p);
    if (fl >= 0) return 5 * C5 + topBits(sMask[fl], 5);
    const st = straightHigh(mask);
    if (st >= 0) return 4 * C5 + st;
    if (t >= 0) return 3 * C5 + t * 256 + topBits(mask & ~(1 << t), 2);
    if (p2 >= 0) return 2 * C5 + p * 256 + p2 * 16 + topBits(mask & ~(1 << p) & ~(1 << p2), 1);
    if (p >= 0) return C5 + p * 4096 + topBits(mask & ~(1 << p), 3);
    return topBits(mask, 5);
  }
  const category = (score) => Math.floor(score / C5);

  // ───────────── Starting-hand ranking (simulated, best → worst) ─────────────
  const ORDER = 'AA KK QQ JJ TT 99 AKs 88 AQs AKo AJs ATs KQs AQo 77 KJs AJo A9s KTs KQo ATo QJs A8s KJo 66 QTs K9s A7s JTs KTo A9o A5s A6s QJo Q9s A4s K8s QTo A8o A3s 55 A7o K7s K9o J9s A2s JTo Q8s K6s A5o T9s A6o Q9o K5s A4o J8s K4s 44 K8o T8s Q7s A3o K3s J9o K7o A2o Q6s 98s T9o Q8o J7s K6o Q5s K2s T7s Q4s J8o K5o 33 97s K4o 87s Q3s J6s T8o Q7o T6s J5s Q2s J4s Q6o 98o K3o J7o 96s K2o 86s 22 Q5o T7o J3s 76s Q4o T5s J2s 97o T4s 95s J6o 87o 85s T3s Q3o 65s J5o 75s Q2o T6o T2s J4o 54s 96o 86o 94s 76o 74s 84s 93s 64s J3o T5o 92s J2o 95o T4o 53s 83s 73s 63s 85o 75o T3o 65o 82s 43s 52s T2o 94o 54o 62s 72s 84o 74o 64o 42s 93o 32s 92o 53o 83o 43o 63o 82o 73o 52o 62o 72o 42o 32o'.split(' ');
  function handKey(a, b) {
    let x = a, y = b;
    if ((y >> 2) > (x >> 2)) { x = b; y = a; }
    const r1 = RANKS[x >> 2], r2 = RANKS[y >> 2];
    return r1 === r2 ? r1 + r2 : r1 + r2 + ((x & 3) === (y & 3) ? 's' : 'o');
  }
  const PCT = new Float32Array(52 * 52); // 0 = best hand, 1 = worst
  (function () {
    const at = {}; let seen = 0;
    for (const k of ORDER) {
      const n = k.length === 2 ? 6 : k[2] === 's' ? 4 : 12;
      at[k] = (seen + n / 2) / 1326; seen += n;
    }
    for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++)
      if (a !== b) PCT[a * 52 + b] = at[handKey(a, b)] ?? 1;
  })();

  // ───────────── Monte Carlo equity ─────────────
  // opps: [{ range: 0..1, strong: 0..1 }]. "strong" is how often that opponent is
  // assumed to hold the better of several plausible hands (i.e. they bet at us).
  function equity(hero, board, opps, sims) {
    const used = new Uint8Array(52);
    for (const c of hero) used[c] = 1;
    for (const c of board) used[c] = 1;
    const deck = [];
    for (let c = 0; c < 52; c++) if (!used[c]) deck.push(c);
    const D = deck.length, buf = new Int8Array(7), hb = new Int8Array(7);
    const full = new Int8Array(5), n0 = board.length;
    for (let i = 0; i < n0; i++) { full[i] = board[i]; buf[i + 2] = board[i]; }
    const oc = new Int8Array(opps.length * 2);
    const taken = new Uint8Array(52);
    const rnd = () => deck[(Math.random() * D) | 0];
    let share = 0, a, b;
    function draw(range) {
      for (let k = 0; ; k++) {
        a = rnd(); if (taken[a]) continue;
        b = rnd(); if (b === a || taken[b]) continue;
        if (k > 300 || PCT[a * 52 + b] <= range) return;
      }
    }
    for (let s = 0; s < sims; s++) {
      taken.fill(0);
      for (let o = 0; o < opps.length; o++) {
        draw(opps[o].range);
        if (n0 >= 3 && Math.random() < opps[o].strong) {
          let ba = a, bb = b; buf[0] = a; buf[1] = b;
          let best = evaluate(buf, n0 + 2);
          for (let k = 0; k < 2; k++) {
            draw(opps[o].range); buf[0] = a; buf[1] = b;
            const v = evaluate(buf, n0 + 2);
            if (v > best) { best = v; ba = a; bb = b; }
          }
          a = ba; b = bb;
        }
        oc[o * 2] = a; oc[o * 2 + 1] = b; taken[a] = taken[b] = 1;
      }
      for (let i = n0; i < 5; i++) {
        let c; do c = rnd(); while (taken[c]);
        taken[c] = 1; full[i] = c;
      }
      for (let i = 0; i < 5; i++) hb[i + 2] = full[i];
      hb[0] = hero[0]; hb[1] = hero[1];
      const mine = evaluate(hb, 7);
      let ties = 1, lost = false;
      for (let o = 0; o < opps.length; o++) {
        hb[0] = oc[o * 2]; hb[1] = oc[o * 2 + 1];
        const v = evaluate(hb, 7);
        if (v > mine) { lost = true; break; }
        if (v === mine) ties++;
      }
      if (!lost) share += 1 / ties;
    }
    return share / sims;
  }

  // Cards that lift us to a straight or flush using at least one hole card.
  function drawOuts(hero, board) {
    if (board.length < 3 || board.length > 4) return 0;
    const all = [...hero, ...board];
    if (category(evaluate(all, all.length)) >= 4) return 0;
    let outs = 0;
    for (let c = 0; c < 52; c++) {
      if (all.includes(c)) continue;
      const v = evaluate([...all, c], all.length + 1);
      const bd = evaluate([...board, c], board.length + 1);
      if (category(v) >= 4 && category(v) !== 6 && category(v) !== 7 && v > bd) outs++;
    }
    return outs;
  }

  function isWet(board) {
    const s = [0, 0, 0, 0], rs = [...new Set(board.map((c) => c >> 2))].sort((x, y) => x - y);
    board.forEach((c) => s[c & 3]++);
    let close = false;
    for (let i = 0; i + 2 < rs.length; i++) if (rs[i + 2] - rs[i] <= 4) close = true;
    return Math.max(...s) >= (board.length === 5 ? 3 : 2) && close || Math.max(...s) >= 3;
  }

  // ───────────── Decision ─────────────
  const clampN = (n) => Math.max(1, Math.min(9, n));
  function roundBet(x) {
    if (!(x > 0)) return 0;
    const m = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1);
    return Math.round(x / m) * m;
  }

  // st: { hero, board, pot, call, stack, bb, opponents, style }; null = unknown.
  function advise(st) {
    const n = clampN(st.opponents || 1), pre = st.board.length < 3;
    const range = STYLES[st.style] || STYLES.normal;
    const pot = st.pot > 0 ? st.pot : null;
    let call = st.call;
    if (call != null && st.stack > 0) call = Math.min(call, st.stack);
    const facing = call > 0;
    const pct = PCT[st.hero[0] * 52 + st.hero[1]];
    const raisedPre = pre && facing && st.bb > 0 && call > st.bb * 1.05;

    // Who are we up against?
    const opps = [];
    if (pre) {
      if (raisedPre) {
        const x = call / st.bb;
        const tight = (x > 15 ? 0.06 : x > 6 ? 0.1 : 0.2) * (range / STYLES.normal);
        const callers = pot ? Math.round(Math.max(0, pot - 1.5 * st.bb - call) / call) : 0;
        opps.push({ range: tight, strong: 0 });
        for (let i = 0; i < Math.min(callers, n - 1); i++) opps.push({ range, strong: 0 });
      } else for (let i = 0; i < n; i++) opps.push({ range: Math.min(1, range * 1.5), strong: 0 });
    } else {
      const size = facing && pot ? call / Math.max(1, pot - call) : 0;
      for (let i = 0; i < n; i++)
        opps.push({ range, strong: i === 0 && facing ? Math.min(0.85, 0.45 + 0.35 * size) : 0.1 });
    }

    const eq = equity(st.hero, st.board, opps, SIMS);
    const m = opps.length, fair = 1 / (m + 1);
    const need = facing && pot ? call / (pot + call) : null;
    const outs = drawOuts(st.hero, st.board);
    const out = {
      eq, need, outs, pct,
      hand: pre ? handKey(st.hero[0], st.hero[1])
        : NAMES[category(evaluate([...st.hero, ...st.board], 2 + st.board.length))],
      ev: facing && pot ? eq * (pot + call) - call : null,
    };
    const done = (action, amount, why) => Object.assign(out, { action, amount, why });
    // Total chips to put in for a bet/raise of `frac` × pot, or all-in when that commits us.
    const wager = (frac, verb, why) => {
      if (!pot) return done(verb, null, why + ' Pot not read, so no size.');
      const c = call || 0, put = roundBet(c + frac * (pot + c));
      if (st.stack > 0 && put >= st.stack * 0.6) {
        // Don't turn a thin bet into a shove.
        if (eq >= fair + (1 - fair) * 0.4) return done('ALL IN', st.stack, why + ' The bet would commit your stack.');
        return facing ? done('CALL', call, 'Good enough to continue, too thin to play for your stack.')
          : done('CHECK', null, 'Stack is short and the hand is too thin to commit.');
      }
      return done(verb, put, why);
    };

    if (call == null) return done('WAIT', null, 'Not your turn, or no Call/Check button found.');
    const top = `Top ${Math.max(1, Math.round(pct * 100))}% starting hand.`;

    if (pre && !raisedPre) {
      if (facing && !(st.bb > 0)) return done(eq >= (need ?? fair) + 0.05 && pct <= OPEN[n] ? 'CALL' : 'FOLD',
        null, top + ' Enter the big blind for proper preflop advice.');
      if (pct <= OPEN[n] * (facing ? 1 : 0.6)) return wager(0.9, 'RAISE', top);
      if (!facing) return done('CHECK', null, top + ' Take the free flop.');
      if (need != null && need < 0.2 && pct <= 0.6) return done('CALL', call, top + ' Cheap price to see a flop.');
      return done('FOLD', null, top + ` Too weak against ${n} opponent${n > 1 ? 's' : ''}.`);
    }

    if (facing) {
      if (need == null) return done('WAIT', null, 'Pot not read. Enter it below.');
      const river = st.board.length === 5;
      let margin = river ? 0.02 : 0.04;                      // equity you rarely realise in full
      if (outs >= 8 && !river && !(st.stack > 0 && st.stack < 3 * call)) margin = -0.03; // implied odds
      const bar = pre ? fair + (1 - fair) * 0.2 : fair + (1 - fair) * (river ? 0.6 : 0.48);
      const allIn = st.stack > 0 && call >= st.stack;
      if (eq >= bar && eq > need + margin) {
        if (allIn) return done('CALL', call, 'You are ahead often enough to call all in.');
        return wager(pre ? 0.9 : 0.75, 'RAISE', 'Strong hand: raise for value.');
      }
      if (eq >= need + margin) return done('CALL', call,
        outs >= 8 && eq < need + 0.04 ? `Drawing with ${outs} outs at a fair price.` : 'Your equity beats the price.');
      return done('FOLD', null, eq >= need ? 'Break-even at best, so not worth it.' : 'Price is too high for your equity.');
    }

    if (eq >= fair + (1 - fair) * 0.55) return wager(isWet(st.board) ? 0.75 : 0.6, 'BET', 'Strong hand: bet for value.');
    if (eq >= fair + (1 - fair) * 0.24) return wager(isWet(st.board) ? 0.55 : 0.33, 'BET', 'Probably ahead: smaller value bet.');
    if (outs >= 8 && n <= 2) return wager(0.5, 'BET', `Semi-bluff with ${outs} outs.`);
    return done('CHECK', null, 'Not strong enough to bet.');
  }

  // ───────────── Page reading ─────────────
  const cls = (el) => el.getAttribute('class') || '';
  function money(text) {
    const m = /\$\s*([\d,]+(?:\.\d+)?)\s*([kmb](?![a-z]))?/i.exec(text || '');
    if (!m) return null;
    return Math.round(parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1));
  }
  function parseCard(el) {
    const m = /(clubs|diamonds|hearts|spades)-(10|[2-9TJQKA])(?![0-9A-Za-z])/.exec(cls(el));
    if (!m) return null;
    return RANKS.indexOf(m[2] === '10' ? 'T' : m[2]) * 4 + SUITS.indexOf(m[1]);
  }
  const cardsIn = (root) => [...new Set([...root.querySelectorAll(SEL.cardFace)].map(parseCard).filter((c) => c != null))];
  const visible = (el) => el.getClientRects().length > 0;

  function readTable() {
    const t = { hero: [], board: [], pot: null, call: null, stack: null, bb: null, opponents: null };
    const me = document.querySelector(SEL.me);
    const boardEl = document.querySelector(SEL.board);
    if (me) t.hero = cardsIn(me).slice(0, 2);
    if (boardEl) t.board = cardsIn(boardEl).slice(0, 5);

    if (me) {
      const amounts = (me.textContent.match(/\$[\d,]+/g) || []).map(money);
      if (amounts.length) t.stack = Math.max(...amounts);
    }
    const opp = [...document.querySelectorAll(SEL.opponent)].filter((o) => !(me && (me.contains(o) || o.contains(me))));
    if (opp.length) t.opponents = opp.filter((o) => {
      const s = [...o.querySelectorAll(SEL.status)].map((e) => e.textContent).join(' ') || o.textContent;
      return !/fold(ed)?\b|sitting out|waiting/i.test(s);
    }).length;

    for (const el of document.querySelectorAll(SEL.pot)) {
      if (/spot/i.test(cls(el)) || el.closest(SEL.seat)) continue;
      const v = money(el.textContent);
      if (v) { t.pot = v; break; }
    }
    for (const b of document.querySelectorAll(SEL.buttons)) {
      if (!visible(b)) continue;
      const s = b.textContent.replace(/\s+/g, ' ').trim();
      if (/^check$/i.test(s)) { t.call = 0; break; }
      const m = /^call\s*(\$.*)/i.exec(s);
      if (m) { t.call = money(m[1]); break; }
    }
    for (const el of document.querySelectorAll(SEL.log)) {
      const m = /big blind\s*(?:of\s*)?(\$[\d,]+)/i.exec(el.textContent);
      if (m) t.bb = money(m[1]);
    }
    return t;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { evaluate, category, equity, advise, drawOuts, handKey, PCT, RANKS };
    return;
  }

  // ───────────── Start-up ─────────────
  const VERSION = '1.4.0'; // keep in step with @version above
  try { window.JSimHoldem = { version: VERSION }; } catch (e) { /* ignore */ }
  // Lets the auto-updating loader see that we started, and stops a second copy adding a second panel
  if (document.documentElement.dataset.jsimHoldem) return;
  document.documentElement.dataset.jsimHoldem = VERSION;

  // ───────────── Panel ─────────────
  const KEY = 'tornPokerAdvisor';
  let cfg = { style: 'normal', x: null, y: null, min: false, bb: null };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* defaults */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ } };

  try { // the logo's fonts; without them it falls back to normal fonts
    if (!document.getElementById('jsim-fonts-poker')) {
      const l = document.createElement('link');
      l.id = 'jsim-fonts-poker'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Black+Ops+One&family=Permanent+Marker&display=swap';
      (document.head || document.documentElement).appendChild(l);
    }
  } catch (e) { /* fine without */ }
  // Same speckled J badge as the other J_Sim scripts
  const SPECKLE = (() => {
    let seed = 7, d = '';
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2, dist = 41 + rnd() * 9, r = 0.6 + rnd() * 1.6;
      const x = 50 + Math.cos(a) * dist, y = 48 + Math.sin(a) * dist;
      d += `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
    }
    return d;
  })();
  const BADGE = `<svg width="20" height="22" viewBox="0 0 100 108" aria-hidden="true"><g fill="#ff7a1a"><path d="${SPECKLE}" fill-opacity="0.6"/><circle cx="50" cy="48" r="40"/>
    <rect x="30" y="80" width="5" height="18" rx="2.5"/><rect x="47" y="84" width="4" height="22" rx="2"/><rect x="66" y="78" width="5" height="13" rx="2.5"/></g>
    <text x="50" y="68" text-anchor="middle" font-family="Black Ops One, Impact, sans-serif" font-size="58" fill="#fff">J</text></svg>`;

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;z-index:999999;right:8px;top:90px;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    *{box-sizing:border-box} .w{position:relative;width:262px;background:#1c1f24;color:#e8eaed;border:1px solid #3b4048;border-radius:8px;
      font:13px/1.35 Arial,sans-serif;box-shadow:0 4px 16px #0008;overflow:hidden}
    .h{display:flex;align-items:center;gap:8px;padding:5px 9px 5px 8px;background:#1a120c;border-bottom:2px solid #ff7a1a;cursor:move;touch-action:none;user-select:none;-webkit-user-select:none}
    .h svg{flex:none;display:block} .cut{display:flex;flex-direction:column;font:400 20px/.95 'Bebas Neue',Impact,'Arial Narrow',sans-serif;letter-spacing:1.5px;color:#fff;white-space:nowrap}
    .cut span+span{color:#ff9447} .cut i{font:italic 700 10px Arial;letter-spacing:.2px;color:#ffd0ab;vertical-align:2px}
    .by{margin-left:auto;display:flex;align-items:center;gap:4px;padding-left:8px;border-left:1px solid #8a4312} .words{display:flex;flex-direction:column;line-height:1}
    .name{font-family:'Permanent Marker','Comic Sans MS',cursive;font-size:14px;color:#fff;transform:rotate(-4deg);transform-origin:left center}
    .sub{font-family:'Black Ops One',Impact,sans-serif;font-size:7px;letter-spacing:1.5px;color:#ff9447;margin:1px 0 0 2px}
    .mn{position:absolute;right:4px;top:50px;background:none;border:0;color:#e8eaed;font-size:18px;width:36px;height:34px;cursor:pointer} .a{padding-right:34px}
    .b{padding:8px 10px} .a{font-size:21px;font-weight:700} .y{color:#b9bfc8;margin:2px 0 8px}
    .s{display:flex;justify-content:space-between;margin:2px 0} .s b{font-variant-numeric:tabular-nums}
    .f{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
    label{color:#b9bfc8;font-size:11px} input,select{width:100%;height:28px;background:#111418;color:#fff;border:1px solid #4a505a;border-radius:4px;padding:2px 6px;font-size:13px}
    .go{color:#5fd38a}.ok{color:#6db3ff}.no{color:#ff8a80}.idle{color:#b9bfc8}
    .min .y,.min .d{display:none}
  </style>
  <div class="w"><div class="h"><svg width="36" height="36" role="img" aria-label="Hold Em or Fold Em logo: a coin and spade split in two" xmlns="http://www.w3.org/2000/svg" viewBox="5 6 94 94"><path d="M47 10a40 40 0 0 0 0 80z" fill="#ff7a1a"></path><path d="M44 19.500a31 31 0 0 0 0 61" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.35"></path><path d="M50 40c-3 7-13 12-13 20 0 5 4 8 7.5 8 2 0 3.500-.8 4.500-2-.4 3-1.500 5-3.500 7H50z" fill="#ffffff" transform="translate(47 50) scale(1.55) translate(-50 -56.5)"></path><g transform="translate(1 6) rotate(7 53 50)"><path d="M53 10a40 40 0 0 1 0 80z" fill="none" stroke="#ff7a1a" stroke-width="4" stroke-linejoin="round"></path><path d="M50 40c-3 7-13 12-13 20 0 5 4 8 7.5 8 2 0 3.500-.8 4.500-2-.4 3-1.500 5-3.500 7H50z" fill="#ff7a1a" transform="translate(53 50) scale(-1.55 1.55) translate(-50 -56.5)"></path></g></svg><div class="cut"><span>HOLD ’EM</span><span><i>OR</i> FOLD ’EM</span></div>
    <div class="by" title="Made by J_Sim [3659615]">${BADGE}<div class="words"><span class="name">J_Sim</span><span class="sub">SCRIPTS</span></div></div></div><button class="mn" aria-label="Collapse or expand">–</button>
  <div class="b"><div class="a idle">Waiting</div><div class="y"></div><div class="d">
    <div class="st"></div>
    <div class="f">
      <label>Pot<input data-k="pot" inputmode="numeric"></label><label>To call<input data-k="call" inputmode="numeric"></label>
      <label>Your stack<input data-k="stack" inputmode="numeric"></label><label>Big blind<input data-k="bb" inputmode="numeric"></label>
      <label>Opponents in<input data-k="opponents" inputmode="numeric"></label>
      <label>They play<select><option>tight</option><option>normal</option><option>loose</option></select></label>
    </div></div></div></div>`;
  document.body.appendChild(host);
  const $ = (q) => root.querySelector(q);
  const inputs = [...root.querySelectorAll('input')], over = {};
  const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const pc = (n) => (n * 100).toFixed(0) + '%';

  function place(x, y) {
    host.style.right = 'auto';
    host.style.left = Math.max(0, Math.min(innerWidth - 120, x)) + 'px';
    host.style.top = Math.max(0, Math.min(innerHeight - 40, y)) + 'px';
  }
  if (cfg.x != null) place(cfg.x, cfg.y);
  $('.w').classList.toggle('min', cfg.min);
  $('select').value = cfg.style;
  $('.mn').onclick = () => { cfg.min = !cfg.min; $('.w').classList.toggle('min', cfg.min); save(); };
  $('select').onchange = (e) => { cfg.style = e.target.value; save(); update(); };
  $('.h').addEventListener('pointerdown', (e) => {
    const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, h = $('.h');
    h.setPointerCapture(e.pointerId);
    h.onpointermove = (m) => place(m.clientX - dx, m.clientY - dy);
    h.onpointerup = h.onpointercancel = () => {
      h.onpointermove = h.onpointerup = h.onpointercancel = null;
      const q = host.getBoundingClientRect(); cfg.x = q.left; cfg.y = q.top; save();
    };
  });
  // Typed values override what was read; they clear on the next street (big blind is kept).
  inputs.forEach((i) => i.addEventListener('input', () => {
    const raw = i.value.replace(/[$,\s]/g, ''), m = /^(\d+(?:\.\d+)?)([kmb])?$/i.exec(raw);
    over[i.dataset.k] = m ? parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1) : null;
    if (i.dataset.k === 'bb') { cfg.bb = over.bb; save(); }
    update();
  }));
  if (cfg.bb) { over.bb = cfg.bb; inputs.find((i) => i.dataset.k === 'bb').value = cfg.bb; }

  let lastKey = '', lastStreet = '';
  function show(action, why, tone, stats) {
    $('.a').textContent = action; $('.a').className = 'a ' + tone; $('.y').textContent = why;
    $('.st').replaceChildren(...stats.map(([k, v]) => {
      const d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('b');
      d.className = 's'; a.textContent = k; b.textContent = v; d.append(a, b); return d;
    }));
  }
  function update() {
    if (document.hidden) return;
    const t = readTable();
    const street = t.hero.join() + '|' + t.board.join();
    if (street !== lastStreet) {
      lastStreet = street;
      inputs.forEach((i) => { if (i.dataset.k !== 'bb') { i.value = ''; over[i.dataset.k] = null; } });
    }
    for (const i of inputs) {
      const k = i.dataset.k;
      i.placeholder = t[k] == null ? 'not read' : k === 'opponents' ? t[k] : Math.round(t[k]).toLocaleString('en-US');
      if (over[k] != null) t[k] = over[k];
    }
    t.style = cfg.style;
    const key = JSON.stringify(t);
    if (key === lastKey) return;
    lastKey = key;
    if (t.hero.length < 2) return show('Waiting', 'No hole cards visible.', 'idle', []);
    if (t.board.length === 1 || t.board.length === 2) return; // flop still being dealt
    if (t.opponents === 0) return show('Waiting', 'No opponents left in the hand.', 'idle', []);
    const r = advise(t);
    const tone = { RAISE: 'go', BET: 'go', 'ALL IN': 'go', CALL: 'ok', CHECK: 'ok', FOLD: 'no' }[r.action] || 'idle';
    const stats = [['Hand', r.hand], ['Win chance', pc(r.eq)]];
    if (r.need != null) stats.push(['Needed to call', pc(r.need)]);
    if (r.ev != null) stats.push(['Value of calling', (r.ev < 0 ? '-' : '+') + fmt(Math.abs(r.ev))]);
    if (r.outs) stats.push(['Straight/flush outs', r.outs]);
    show(r.action + (r.amount ? ' ' + fmt(r.amount) : ''), r.why, tone, stats);
  }

  let timer = null;
  const queue = () => { if (!timer) timer = setTimeout(() => { timer = null; update(); }, 250); };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', queue);
  update();
})();
