// Ad layer: banner, interstitial (between games), rewarded (to continue a run).
// Every network is wrapped in the same interface:
//   ADS.banner(el)        — renders a banner into an element
//   ADS.afterGame()       — Promise, shows an interstitial every N games
//   ADS.rewarded()        — Promise<boolean>, true if the ad was watched to the end
(function () {
  const C = (window.SITE_CONFIG || {}).ads || { provider: "none" };
  const inTelegram = !!(window.Telegram && Telegram.WebApp && Telegram.WebApp.initData);
  const provider = (inTelegram && C.telegramProvider) || C.provider || "none";

  // The Adsgram SDK reports setup problems (block in moderation, no ads ...) as a
  // Telegram popup titled "AdsgramError". Players should never see those: drop them.
  if (inTelegram) {
    const isAdsErr = (type, data) => /popup/.test(type || "") && /AdsgramError/.test(typeof data === "string" ? data : JSON.stringify(data || ""));
    const px = window.TelegramWebviewProxy;
    if (px && typeof px.postEvent === "function") {
      const orig = px.postEvent.bind(px);
      try { px.postEvent = (type, data) => isAdsErr(type, data) ? undefined : orig(type, data); } catch (e) {}
    }
    if (window.external && typeof window.external.notify === "function") {
      const origN = window.external.notify.bind(window.external);
      try { window.external.notify = (msg) => { try { const m = JSON.parse(msg); if (isAdsErr(m.eventType, m.eventData)) return; } catch (e) {} origN(msg); }; } catch (e) {}
    }
  }

  // Send ad errors to the server log, so problems inside Telegram can be seen
  function report(where, e) {
    try {
      const msg = e && (e.message || e.error || (typeof e === "string" ? e : JSON.stringify(e)));
      fetch((window.SITE_CONFIG || {}).apiBase + "/api/log", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ where, msg: String(msg).slice(0, 300), plat: (window.Telegram && Telegram.WebApp && Telegram.WebApp.platform) || "web" }) }).catch(() => {});
    } catch (x) {}
  }

  function loadScript(src, attrs = {}) {
    return new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = src; s.async = true;
      Object.entries(attrs).forEach(([k, v]) => s.setAttribute(k, v));
      s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
  }

  // ---------------------------------------------------------- demo (placeholders)
  function demoModal(text, seconds) {
    return new Promise((done) => {
      const m = document.createElement("div");
      m.style.cssText = "position:fixed;inset:0;z-index:99;background:#000d;display:flex;align-items:center;justify-content:center;color:#fff;font:600 18px system-ui;flex-direction:column;gap:14px";
      m.innerHTML = `<div style="width:min(80vw,320px);height:260px;border:2px dashed #fff6;border-radius:16px;display:flex;align-items:center;justify-content:center;text-align:center;padding:20px"><div>${text}</div></div><div id="ad-t"></div>`;
      document.body.appendChild(m);
      let s = seconds;
      const t = m.querySelector("#ad-t");
      const iv = setInterval(() => {
        t.textContent = s > 0 ? `Close in ${s}` : "";
        if (s-- <= 0) {
          clearInterval(iv);
          t.innerHTML = '<button style="padding:10px 26px;border-radius:12px;border:0;font:700 16px system-ui">✕ Close</button>';
          t.firstChild.onclick = () => { m.remove(); done(true); };
        }
      }, 1000);
    });
  }

  const providers = {
    none: { banner() {}, interstitial: async () => {}, rewarded: async () => true, hasRewarded: false },

    demo: {
      banner(el) {
        el.innerHTML = '<div style="height:60px;border:2px dashed #ffffff40;border-radius:10px;display:flex;align-items:center;justify-content:center;opacity:.6;font-size:13px">📢 Banner ad slot (demo)</div>';
      },
      interstitial: () => demoModal("📢 Full-screen ad<br><small>(demo mode)</small>", 3),
      rewarded: () => demoModal("🎁 Rewarded ad<br><small>(demo mode)</small>", 5),
      hasRewarded: true,
    },

    // ---------------------------------------------------- Google AdSense
    adsense: (() => {
      const a = C.adsense || {};
      let ready = null;
      function init() {
        if (ready) return ready;
        const attrs = { crossorigin: "anonymous" };
        if (a.testMode) attrs["data-adbreak-test"] = "on";
        ready = loadScript(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${a.client}`, attrs)
          .then(() => {
            window.adsbygoogle = window.adsbygoogle || [];
            window.adBreak = window.adConfig = function (o) { adsbygoogle.push(o); };
            adConfig({ preloadAdBreaks: "on", sound: "on" });
          })
          .catch(() => {});
        return ready;
      }
      return {
        banner(el) {
          init();
          el.innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${a.client}" data-ad-slot="${a.bannerSlot}" data-ad-format="horizontal" data-full-width-responsive="true"></ins>`;
          try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
        },
        interstitial: () => init().then(() => new Promise((done) => {
          if (!window.adBreak) return done();
          adBreak({ type: "next", name: "between-games", afterAd: done, adBreakDone: done });
        })),
        rewarded: () => init().then(() => new Promise((done) => {
          if (!window.adBreak) return done(false);
          let got = false;
          adBreak({
            type: "reward", name: "continue",
            beforeReward: (show) => show(),
            adViewed: () => { got = true; },
            adDismissed: () => {},
            adBreakDone: () => done(got),
          });
        })),
        hasRewarded: true,
      };
    })(),

    // ---------------------------------------------------- Adsgram (Telegram)
    adsgram: (() => {
      const a = C.adsgram || {};
      const sdk = () => window.Adsgram ? Promise.resolve() : loadScript("https://sad.adsgram.ai/js/sad.min.js");
      const show = (blockId) => sdk()
        .then(() => window.Adsgram.init({ blockId }).show())
        .then(() => true)
        .catch(() => false);
      return {
        banner() {},  // Adsgram has no banners — full-screen only
        interstitial: () => a.interstitialBlockId ? show(a.interstitialBlockId) : Promise.resolve(),
        rewarded: () => a.rewardedBlockId ? show(a.rewardedBlockId) : Promise.resolve(false),
        hasRewarded: !!a.rewardedBlockId,
      };
    })(),

    // ---------------------------------------------------- GameDistribution (portal builds)
    gamedistribution: (() => {
      const a = C.gamedistribution || {};
      let rewardedDone = false, ready = null;
      const init = () => ready || (ready = new Promise((ok) => {
        window.GD_OPTIONS = {
          gameId: a.gameId,
          onEvent(ev) {
            if (ev.name === "SDK_GAME_PAUSE") { if (window.MUSIC) MUSIC.duck(true); if (window.GB) { try { GB.pause(); } catch (e) {} } }
            if (ev.name === "SDK_REWARDED_WATCH_COMPLETE") rewardedDone = true;
            if (ev.name === "SDK_READY") ok();
          },
        };
        loadScript("https://html5.api.gamedistribution.com/main.min.js", { id: "gamedistribution-jssdk" }).catch(ok);
        setTimeout(ok, 6000);
      }));
      if (a.gameId) init();
      const sdk = () => window.gdsdk;
      return {
        banner() {},
        interstitial: () => init().then(() => sdk() ? sdk().showAd().catch(() => {}) : null),
        rewarded: () => init().then(async () => {
          if (!sdk()) return false;
          rewardedDone = false;
          try { await sdk().showAd("rewarded"); } catch (e) { return false; }
          return rewardedDone;
        }),
        hasRewarded: !!a.gameId,
      };
    })(),

    // ---------------------------------------------------- GameMonetize (portal builds)
    gamemonetize: (() => {
      const a = C.gamemonetize || {};
      let ready = null, done = null;
      const init = () => ready || (ready = new Promise((ok) => {
        window.SDK_OPTIONS = {
          gameId: a.gameId,
          onEvent(ev) {
            if (ev.name === "SDK_GAME_PAUSE") { if (window.MUSIC) MUSIC.duck(true); if (window.GB) { try { GB.pause(); } catch (e) {} } }
            if (ev.name === "SDK_GAME_START") { if (window.MUSIC) MUSIC.duck(false); if (done) { done(); done = null; } }
            if (ev.name === "SDK_READY") ok();
          },
        };
        loadScript("https://api.gamemonetize.com/sdk.js", { id: "gamemonetize-sdk" }).catch(ok);
        setTimeout(ok, 6000);
      }));
      if (a.gameId) init();
      const show = () => init().then(() => new Promise((res) => {
        const sdk = window.sdk;
        if (!sdk || typeof sdk.showBanner !== "function") return res(false);
        done = () => res(true);
        setTimeout(() => { if (done) { done = null; res(true); } }, 45000);
        try { sdk.showBanner(); } catch (e) { done = null; res(false); }
      }));
      return {
        banner() {},
        interstitial: () => show(),
        rewarded: () => show(),
        hasRewarded: !!a.gameId,
      };
    })(),

    // ---------------------------------------------------- Monetag
    monetag: (() => {
      const a = C.monetag || {};
      let ready = null;
      const init = () => ready || (ready = loadScript("https://libtl.com/sdk.js", { "data-zone": a.zoneId, "data-sdk": a.sdkFunc }).catch(() => {}));
      const fn = () => window[a.sdkFunc];
      return {
        banner() {},
        interstitial: () => init().then(() => fn() ? fn()().catch((e) => report("monetag-int", e)) : report("monetag-int", "no sdk function")).catch(() => {}),
        rewarded: () => init().then(() => {
          if (!fn()) { report("monetag", "no sdk function"); return false; }
          return fn()().then(() => true, (e) => { report("monetag", e); return false; });
        }).catch((e) => { report("monetag", e); return false; }),
        hasRewarded: !!a.sdkFunc,
        // In-App interstitial: Monetag shows a few ads on its own while the app is open (capped)
        inApp: () => init().then(() => fn() && fn()({ type: "inApp", inAppSettings: { frequency: 2, capping: 0.1, interval: 30, timeout: 5, everyPage: false } })).catch((e) => report("monetag-inapp", e)),
        // Rewarded Popup: opens the sponsor page; resolves once it was opened
        popup: () => init().then(() => fn() ? fn()("pop").then(() => true, (e) => { report("monetag-pop", e); return false; }) : false).catch(() => false),
        hasPopup: !!a.sdkFunc,
      };
    })(),
  };

  // Monetag Vignette banner on the website (Telegram players get Adsgram instead)
  const MZ = (C.monetag || {}).vignetteZone;
  if (!inTelegram && MZ && !/localhost|127\.0\.0\.1/.test(location.hostname)) {
    const s = document.createElement("script");
    s.dataset.zone = MZ;
    s.src = "https://n6wxm.com/vignette.min.js";
    ([document.documentElement, document.body].filter(Boolean).pop()).appendChild(s);
  }

  const P = providers[provider] || providers.none;
  let games = +(sessionStorage.getItem("games-played") || 0);

  window.ADS = {
    provider,
    banner: (el) => { try { P.banner(el); } catch (e) {} },
    hasRewarded: () => C.rewarded !== false && P.hasRewarded,
    hasPopup: () => !!P.hasPopup,
    popup: () => (P.popup ? P.popup() : Promise.resolve(false)).catch(() => false),
    inApp: () => { try { P.inApp && P.inApp(); } catch (e) {} },
    rewarded: () => P.rewarded().catch(() => false),
    // Called after every game; shows an interstitial every N games
    async afterGame() {
      games++;
      sessionStorage.setItem("games-played", games);
      if (games % (C.interstitialEvery || 3) === 0) {
        try { await P.interstitial(); } catch (e) {}
      }
    },
  };
})();
