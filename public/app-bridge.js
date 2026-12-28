/* Buldee phone app bridge.
 *
 * On the web this file only registers the service worker (so the site can be
 * installed to a phone's home screen) and does nothing else.
 *
 * Inside the iOS / Android app (the Capacitor shell in app/), a phone web view
 * can't do three things the site relies on, so this file fills them in:
 *   1. Downloads (<a download href="blob:...">): the Excel file is saved to the
 *      app's cache and handed to the phone's share sheet (Save to Files, Excel,
 *      Mail, Drive...).
 *   2. New tabs (window.open): web views of a take off open full screen inside
 *      the app with a Close button; outside pages (Stripe) open in an in-app
 *      browser.
 *   3. Stripe return: Stripe sends the in-app browser to card-saved.html?app=1,
 *      which hands the session id back to the app (buldee://stripe-return),
 *      and the app finishes the step the same way the web page would.
 * The Android back button closes an open view first, then goes back.
 */
(function () {
  "use strict";
  var C = window.Capacitor;
  var native = !!(C && C.isNativePlatform && C.isNativePlatform());

  if (!native) {
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
    }
    return;
  }

  var P = C.Plugins || {};
  document.documentElement.classList.add("native-app");

  /* ---------- 1. Downloads -> share sheet ---------- */
  function toBase64(blob) {
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(",")[1] || ""); };
      r.onerror = function () { bad(r.error); };
      r.readAsDataURL(blob);
    });
  }
  function safeName(n) { return (n || "Buldee.xlsx").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 150); }

  async function shareDownload(href, name) {
    var blob = await (await fetch(href)).blob();
    var data = await toBase64(blob);
    var file = await P.Filesystem.writeFile({ path: safeName(name), data: data, directory: "CACHE" });
    try { await P.Share.share({ title: name, files: [file.uri], dialogTitle: "Save or open " + name }); }
    catch (e) { /* the person closed the share sheet */ }
  }

  function watchDownloads(win) {
    win.document.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (!/^(blob|data):/.test(href)) return;
      e.preventDefault();
      shareDownload(href, a.getAttribute("download") || a.download).catch(function (err) { console.warn("Buldee app: download failed", err); });
    }, true);
  }
  watchDownloads(window);

  /* ---------- 2. window.open -> full-screen view or in-app browser ---------- */
  var css = document.createElement("style");
  css.textContent =
    ".bd-view{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:var(--bg,#f3f5f8)}" +
    ".bd-view[hidden]{display:none}" +
    ".bd-bar{display:flex;align-items:center;gap:12px;padding:10px 14px;padding-top:max(10px,env(safe-area-inset-top));background:var(--surface,#fff);border-bottom:1px solid var(--line,#d9dfe7)}" +
    ".bd-bar b{flex:1;font:600 15px/1.3 'IBM Plex Sans',system-ui,sans-serif;color:var(--ink,#152234);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".bd-bar button{font:600 15px 'IBM Plex Sans',system-ui,sans-serif;padding:8px 18px;border-radius:999px;border:1px solid var(--navy,#1f477b);background:var(--navy,#1f477b);color:var(--navy-ink,#fff)}" +
    ".bd-view iframe{flex:1;width:100%;border:0;background:#fff;padding-bottom:env(safe-area-inset-bottom)}";
  document.head.appendChild(css);

  var view = null;
  function closeView() { if (view) { view.remove(); view = null; } }
  function showView(url) {
    closeView();
    view = document.createElement("div");
    view.className = "bd-view";
    view.innerHTML = '<div class="bd-bar"><b>Buldee</b><button type="button">Close</button></div><iframe title="Buldee view"></iframe>';
    view.querySelector("button").onclick = closeView;
    var f = view.querySelector("iframe");
    f.onload = function () {
      try {
        var w = f.contentWindow;
        w.opener = window; // the sample view calls opener.buldeeSampleXlsx to download
        w.open = window.open;
        watchDownloads(w);
        var t = w.document.title; if (t) view.querySelector("b").textContent = t;
      } catch (e) {}
    };
    f.src = url;
    document.body.appendChild(view);
  }

  function isOutside(url) {
    try { return new URL(url, location.href).origin !== location.origin && !/^(blob|data|about):/.test(url); }
    catch (e) { return false; }
  }
  function go(url) {
    url = String(url || "");
    if (!url || url === "about:blank") return;
    if (isOutside(url)) {
      if (P.Browser) P.Browser.open({ url: url, presentationStyle: "fullscreen" });
      else location.href = url;
    } else {
      showView(url);
    }
  }

  window.open = function (url) {
    // A stand-in for the new tab: the site opens it first, then sets its location.
    var loc = {};
    Object.defineProperty(loc, "href", { get: function () { return ""; }, set: go });
    var fake = {
      closed: false,
      opener: window,
      document: { write: function () {}, close: function () {} },
      close: function () { fake.closed = true; closeView(); },
      focus: function () {},
    };
    Object.defineProperty(fake, "location", { get: function () { return loc; }, set: go });
    go(url);
    return fake;
  };

  // Links that open a new tab (the terms, for one) go the same way, so a half-filled form isn't lost.
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[target="_blank"][href]');
    if (!a || e.defaultPrevented || /^(mailto|tel|sms|blob|data):/i.test(a.href)) return;
    e.preventDefault();
    window.open(a.href);
  });

  /* ---------- 3. Stripe return (buldee://stripe-return?cs=...) ---------- */
  function finishStripe(search) {
    if (P.Browser) P.Browser.close().catch(function () {});
    var q = new URLSearchParams(search);
    if (q.get("cancelled")) return;
    // card-saved.html stores the billing token where this page reads it; run it here, out of sight.
    var f = document.createElement("iframe");
    f.hidden = true;
    f.src = "/card-saved.html?cs=" + encodeURIComponent(q.get("cs") || "");
    document.body.appendChild(f);
    setTimeout(function () { f.remove(); }, 20000);
  }
  if (P.App) {
    P.App.addListener("appUrlOpen", function (ev) {
      var m = /^buldee:\/\/stripe-return(\?.*)?$/.exec(ev && ev.url || "");
      if (m) finishStripe(m[1] || "");
    });
    P.App.addListener("backButton", function (ev) {
      if (view) closeView();
      else if (ev && ev.canGoBack) history.back();
      else P.App.exitApp();
    });
  }
})();
