// ==UserScript==
// @name         J_Sim Hold 'Em or Fold 'Em (auto-updating)
// @namespace    jsim-holdem-loader
// @version      1.0
// @description  Loads the latest J_Sim Hold 'Em or Fold 'Em from GitHub, so updates arrive by themselves
// @match        https://www.torn.com/page.php?sid=holdem*
// @match        https://torn.com/page.php?sid=holdem*
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9Ii01IC00IDExNCAxMTQiPjxyZWN0IHg9Ii01IiB5PSItNCIgd2lkdGg9IjExNCIgaGVpZ2h0PSIxMTQiIHJ4PSIyNCIgZmlsbD0iIzFhMTIwYyIvPjxwYXRoIGQ9Ik00NyAxMGE0MCA0MCAwIDAgMCAwIDgweiIgZmlsbD0iI2ZmN2ExYSI+PC9wYXRoPjxwYXRoIGQ9Ik00NCAxOS41MDBhMzEgMzEgMCAwIDAgMCA2MSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utd2lkdGg9IjMiIG9wYWNpdHk9IjAuMzUiPjwvcGF0aD48cGF0aCBkPSJNNTAgNDBjLTMgNy0xMyAxMi0xMyAyMCAwIDUgNCA4IDcuNSA4IDIgMCAzLjUwMC0uOCA0LjUwMC0yLS40IDMtMS41MDAgNS0zLjUwMCA3SDUweiIgZmlsbD0iI2ZmZmZmZiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNDcgNTApIHNjYWxlKDEuNTUpIHRyYW5zbGF0ZSgtNTAgLTU2LjUpIj48L3BhdGg+PGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoMSA2KSByb3RhdGUoNyA1MyA1MCkiPjxwYXRoIGQ9Ik01MyAxMGE0MCA0MCAwIDAgMSAwIDgweiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmY3YTFhIiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjwvcGF0aD48cGF0aCBkPSJNNTAgNDBjLTMgNy0xMyAxMi0xMyAyMCAwIDUgNCA4IDcuNSA4IDIgMCAzLjUwMC0uOCA0LjUwMC0yLS40IDMtMS41MDAgNS0zLjUwMCA3SDUweiIgZmlsbD0iI2ZmN2ExYSIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNTMgNTApIHNjYWxlKC0xLjU1IDEuNTUpIHRyYW5zbGF0ZSgtNTAgLTU2LjUpIj48L3BhdGg+PC9nPjwvc3ZnPg==
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @run-at       document-end
// ==/UserScript==

/*
 * This small script fetches J_Sim Hold 'Em or Fold 'Em from the address below and keeps a copy on your device,
 * so it starts instantly and still works if the address can't be reached.
 * It checks for a newer copy every few minutes; a new version is used from the next page you open.
 * It only runs on the poker page, needs no API key, and sends nothing to Torn.
 */
/* global GM_xmlhttpRequest, PDA_httpGet, PDA_evaluateJavascript */
(function () {
  'use strict';
  if (window.__heLoader) return;
  window.__heLoader = true;
  var SRC = 'https://raw.githubusercontent.com/JonSim28/jsim-cutpurse/main/jsim-holdem.user.js';
  var GM = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : undefined;
  var ran = false, cached = null, errs = [];
  var NAME = "J_Sim Hold 'Em or Fold 'Em";
  function note(m) { errs.push(m); try { console.warn(NAME + ' loader:', m); } catch (e) { /* ignore */ } }
  // A copy kept in this tab wins: it is only made when torn.com's storage was too full to keep the newer download
  try { cached = sessionStorage.getItem('he_code') || localStorage.getItem('he_code'); } catch (e) { /* storage blocked */ }
  // Save a new download. torn.com's storage is shared with other scripts and can fill up:
  // then swap out the old copy to make room, or keep the new one in this tab.
  function keep(t) {
    try { localStorage.setItem('he_code', t); try { sessionStorage.removeItem('he_code'); } catch (e) { /* ignore */ } return; } catch (e) { /* full */ }
    try { localStorage.removeItem('he_code'); localStorage.setItem('he_code', t); try { sessionStorage.removeItem('he_code'); } catch (e) { /* ignore */ } return; } catch (e) { /* still full */ }
    try { sessionStorage.setItem('he_code', t); } catch (e) { note('no room to keep the new version'); }
  }

  function started() { try { return !!document.documentElement.dataset.jsimHoldem; } catch (e) { return false; } }
  function run(code) {
    if (ran || !code) return;
    ran = true;
    // 1) plain eval
    try {
      new Function(code)();
      return;
    } catch (e) {
      var why = String(e && (e.name + ': ' + e.message));
      if (!/unsafe-eval|Content Security|EvalError|call to Function|Refused/i.test(why)) { note('script error: ' + why); return; }
      note('eval blocked');
    }
    // 2) a script tag
    try {
      var s = document.createElement('script');
      s.textContent = code;
      (document.head || document.documentElement).appendChild(s);
      s.remove();
    } catch (e) { note('script tag failed: ' + e.message); }
    if (started()) return;
    // 3) TornPDA's own evaluator (not limited by the page's security rules)
    if (typeof PDA_evaluateJavascript === 'function') {
      note('script tag blocked, using PDA');
      try {
        Promise.resolve(PDA_evaluateJavascript(code)).then(null, function (e) { note('PDA evaluate failed: ' + e); });
      } catch (e) { note('PDA evaluate failed: ' + e.message); }
    } else note('script tag blocked and PDA evaluator missing');
  }

  // If it hasn't started after 12 seconds, say why on screen instead of failing silently
  setTimeout(function () {
    if (started()) return;
    if (!errs.length) note(cached ? 'cached copy did not start' : 'still waiting for the download');
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:80px;z-index:2147483647;background:#7a1010;color:#fff;font:13px/1.4 -apple-system,Arial,sans-serif;padding:10px 12px;border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.5)';
    d.textContent = NAME + ' could not start: ' + errs.join(' | ') + '. Tap to close, and send Claude a screenshot.';
    d.addEventListener('click', function () { d.remove(); });
    (document.body || document.documentElement).appendChild(d);
  }, 12000);

  function got(t) {
    t = String(t || '');
    if (t.indexOf('JSimHoldem') < 0 || t.length < 20000) { note('download was not the script (' + t.length + ' chars: ' + t.slice(0, 40).replace(/\s+/g, ' ') + ')'); return; }
    if (t !== cached) keep(t);
    run(t); // only does anything on the very first install; otherwise the new copy starts on the next page
  }

  run(cached);

  var last = 0;
  try { last = +localStorage.getItem('he_code_chk') || 0; } catch (e) { /* ignore */ }
  if (!cached || Date.now() - last > 5 * 60e3) {
    try { localStorage.setItem('he_code_chk', String(Date.now())); } catch (e) { /* ignore */ }
    var url = SRC + (SRC.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
    var viaPda = function (why) {
      if (typeof PDA_httpGet !== 'function') return;
      PDA_httpGet(url).then(function (r) { got(r && typeof r === 'object' ? (r.responseText || r.body || r.data || '') : r); }, function (e2) { note('PDA download failed (' + e2 + ')'); });
    };
    var viaGm = function (e) {
      note('download failed (' + (e && e.message || e) + ')');
      if (!GM) return viaPda();
      try {
        GM({ method: 'GET', url: url, timeout: 20000,
          onload: function (r) { if (r.status >= 200 && r.status < 300) got(r.responseText); else { note('GM download HTTP ' + r.status); viaPda(); } },
          onerror: function () { note('GM download failed'); viaPda(); },
          ontimeout: function () { note('GM download timed out'); viaPda(); } });
      } catch (e3) { note('GM download failed (' + e3.message + ')'); viaPda(); }
    };
    fetch(url, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(got, viaGm);
  }
})();
