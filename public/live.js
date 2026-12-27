/* buldee.ai/live: the site exactly as a real customer gets it, for trying it with real cards before launch
 * (Damjan 2026-12-27). It is the same page as buldee.ai. Loaded first, this file does nothing on the normal
 * site; on /live it
 *   1. keeps what the browser saves (login, projects, card, free take offs) apart from the normal site, so
 *      /live starts out like a first visit. /live?new=1 clears it to be a new visitor again;
 *   2. marks every call to the site's API as live: Stripe's live keys (STRIPE_LIVE_*) are used, so cards are
 *      really charged, and no access code is asked for (see lib/live.ts);
 *   3. hides the notes left over from the prototype;
 *   4. shows a bar with the reason when the Stripe live keys are wrong.
 * Stripe sends people back to card-saved.html?live=1, which counts as /live too.
 */
(function () {
  "use strict";
  var q = new URLSearchParams(location.search);
  var live = /^\/live\/?$/.test(location.pathname) || (location.pathname === "/card-saved.html" && q.get("live") === "1");
  window.BULDEE_LIVE = live;
  if (!live) return;

  var PRE = "live:", S = Storage.prototype;
  var get = S.getItem, set = S.setItem, del = S.removeItem;
  // Session storage is left alone.
  function key(store, k) { return store === window.localStorage ? PRE + k : k; }
  S.getItem = function (k) { return get.call(this, key(this, k)); };
  S.setItem = function (k, v) { return set.call(this, key(this, k), v); };
  S.removeItem = function (k) { return del.call(this, key(this, k)); };

  if (q.get("new") === "1") {
    try {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf(PRE) === 0) del.call(localStorage, k); });
    } catch (e) {}
    q.delete("new");
    var rest = q.toString();
    history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }

  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    var url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); } catch (e) {}
    if (!url || url.origin !== location.origin || url.pathname.indexOf("/api/") !== 0) return realFetch.call(window, input, init);
    var h = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    h.set("x-buldee-live", "1");
    return realFetch.call(window, input, Object.assign({}, init, { headers: h }));
  };

  var css = document.createElement("style");
  css.textContent = ".how,#resetDemo2{display:none!important}";
  document.head.appendChild(css);

  // Only when the Stripe live keys are wrong: say why. Customers never see this once cards work.
  if (location.pathname !== "/card-saved.html") addEventListener("load", function () {
    fetch("/api/billing?check=1", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.problem) return;
      var bar = document.createElement("div");
      bar.id = "liveProblem";
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:9998;background:#7a2e0e;color:#fff;padding:12px 16px;font:14px/1.45 system-ui,sans-serif;text-align:center";
      bar.textContent = "Card payments aren't fully set up on /live. " + d.problem + " After changing it, redeploy.";
      document.body.appendChild(bar);
      // Leave room under the page so the bar never covers its last lines.
      var room = function () { document.body.style.paddingBottom = bar.offsetHeight + "px"; };
      room();
      addEventListener("resize", room);
    }).catch(function () {});
  });
})();
