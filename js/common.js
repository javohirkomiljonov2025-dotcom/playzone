// Shared game shell: menus, game-over screen, leaderboard, ads, coins, missions, shop,
// pause menu, music hooks and Telegram Mini App support.
//
// Simple games:
//   GB.intro({ id: "snake", title: "🐍 Snake", hint: "...", play: start });
//   GB.gameOver(score, { restart: start, revive: reviveFn /* optional */ });
//
// Bigger games can also use:
//   GB.intro({ ..., music: "runner", coins: true, pause: true, onPause, onResume,
//              missions: [{ id: "coins", stat: "coins", mode: "best", n: [25, 50, 100], text: "Collect {n} coins in one run" }],
//              buttons: [{ label: "🛒 Shop", onClick: openShop }] });
//   GB.stat("coins", 12) / GB.addStat("jumps")        live mission progress during a run
//   GB.gameOver(score, { restart, revive, coins: 34 })  coins collected this run go to the shared wallet
//   GB.shop({ title, tabs: () => [{ name, items }], onBuy, onEquip, onClose })
//   GB.panel({ title, big, sub, html, play, buttons }), GB.toast(title, text), GB.submitScore(n)
(function () {
  const TG = window.Telegram && Telegram.WebApp && Telegram.WebApp.initData ? Telegram.WebApp : null;
  // Build for game portals (GameDistribution ...): no links out of the game, no share
  const PORTAL = !!(window.SITE_CONFIG || {}).portal;
  if (TG) { TG.ready(); TG.expand(); try { TG.disableVerticalSwipes(); } catch (e) {} }

  const COIN = '<i class="gb-coin"></i>';
  const fmt = (n) => Math.floor(n).toLocaleString("en-US");
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------------------------------------------------------------- sound
  // Tiny synthesized sound effects (no audio files needed)
  let actx = null, noiseBuf = null, muted = localStorage.getItem("pz:muted") === "1";
  const lastPlayed = {};
  const SFX = {
    pop:   [["sine", 520, 880, .08, .25]],
    coin:  [["square", 880, 880, .06, .12], ["square", 1320, 1320, .12, .12, .06]],
    hit:   [["sawtooth", 220, 80, .18, .25]],
    jump:  [["sine", 300, 620, .12, .2]],
    tick:  [["triangle", 660, 660, .04, .15]],
    good:  [["sine", 660, 660, .08, .2], ["sine", 990, 990, .14, .2, .08]],
    bad:   [["square", 200, 140, .2, .15]],
    over:  [["triangle", 440, 110, .6, .3]],
    clear: [["sine", 523, 523, .1, .2], ["sine", 659, 659, .1, .2, .09], ["sine", 784, 784, .2, .2, .18]],
    // used by the bigger games
    boom:  [["noise", 2400, 120, .5, .55], ["sine", 120, 40, .35, .4]],
    crash: [["noise", 3200, 200, .4, .5], ["sawtooth", 180, 50, .3, .2]],
    laser: [["square", 1300, 320, .08, .045]],
    power: [["sine", 330, 990, .22, .22], ["sine", 495, 1485, .22, .12, .05]],
    whoosh:[["noise", 500, 3200, .2, .22]],
    slide: [["noise", 1800, 400, .25, .2]],
    land:  [["sine", 170, 70, .1, .3]],
    star:  [["sine", 880, 880, .08, .18], ["sine", 1175, 1175, .08, .18, .07], ["sine", 1568, 1568, .25, .18, .14]],
    swap:  [["triangle", 500, 720, .07, .15]],
    nitro: [["noise", 300, 2500, .35, .25], ["sawtooth", 90, 260, .35, .1]],
  };
  function audio() {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    return actx;
  }
  function sfx(name, vol = 1) {
    if (muted || !SFX[name]) return;
    const now = performance.now();
    if (now - (lastPlayed[name] || 0) < 35) return;               // don't stack the same sound
    lastPlayed[name] = now;
    try {
      const ac = audio(), t0 = ac.currentTime;
      SFX[name].forEach(([type, f1, f2, dur, v, delay = 0]) => {
        const g = ac.createGain(), t = t0 + delay;
        g.gain.setValueAtTime(v * .5 * vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
        g.connect(ac.destination);
        let src;
        if (type === "noise") {
          if (!noiseBuf) {
            noiseBuf = ac.createBuffer(1, ac.sampleRate * .6, ac.sampleRate);
            const d = noiseBuf.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          }
          src = ac.createBufferSource(); src.buffer = noiseBuf;
          const f = ac.createBiquadFilter(); f.type = "lowpass";
          f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + dur);
          src.connect(f).connect(g);
        } else {
          src = ac.createOscillator(); src.type = type;
          src.frequency.setValueAtTime(f1, t); src.frequency.exponentialRampToValueAtTime(f2, t + dur);
          src.connect(g);
        }
        src.start(t); src.stop(t + dur + .02);
      });
    } catch (e) {}
  }
  function setMuted(m) {
    muted = m;
    localStorage.setItem("pz:muted", m ? "1" : "0");
    const b = $("gb-mute"); if (b) b.textContent = m ? "🔇" : "🔊";
    if (window.MUSIC) MUSIC.setMuted(m);
  }

  // Anonymous player id for website visitors
  let pid = localStorage.getItem("pz:pid");
  if (!pid) { pid = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); localStorage.setItem("pz:pid", pid); }

  const css = `
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{margin:0;height:100%;background:#0f1226;color:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
  #gb-hud{position:fixed;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px;font-weight:700;font-size:18px;z-index:5;pointer-events:none;text-shadow:0 2px 6px #0008}
  #gb-hud a,#gb-hud button{pointer-events:auto;color:#fff;text-decoration:none;opacity:.85;font-size:22px}
  .gb-hbtns{display:flex;gap:16px;align-items:center}
  #gb-hud button.gb-hb{background:none;border:0;padding:0;cursor:pointer;font-size:20px;line-height:1}
  .gb-ov{position:fixed;inset:0;background:radial-gradient(120% 80% at 50% 0%,#2a2f6bb0,#0b0e22f2 62%);display:none;align-items:center;justify-content:center;z-index:10;backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);overflow:auto;touch-action:auto;padding:14px 0}
  .gb-ov.on{display:flex}
  #gb-shop{z-index:12}
  .gb-card{position:relative;width:min(92vw,390px);background:linear-gradient(180deg,#242b5e,#1a1f45);border:1px solid #ffffff17;border-radius:22px;padding:18px 20px 20px;text-align:center;box-shadow:0 18px 50px #000a,inset 0 1px 0 #ffffff1f;margin:auto;animation:gbIn .3s cubic-bezier(.2,1.3,.4,1)}
  @keyframes gbIn{from{transform:translateY(14px) scale(.96);opacity:0}}
  .gb-card h1{margin:0 0 4px;font-size:24px;letter-spacing:.2px}
  .gb-big{font-size:56px;font-weight:800;margin:4px 0;line-height:1.15;background:linear-gradient(90deg,#ffd166,#ef476f);-webkit-background-clip:text;background-clip:text;color:transparent}
  .gb-sub{opacity:.78;font-size:14px;min-height:18px;line-height:1.45}
  .gb-top{margin:12px 0 4px;text-align:left;font-size:15px;max-height:160px;overflow:auto}
  .gb-top div{display:flex;justify-content:space-between;padding:5px 10px;border-radius:8px}
  .gb-top div.me{background:#ffffff1a;font-weight:700}
  .gb-btn{display:block;width:100%;border:0;border-radius:14px;padding:14px;font-size:17px;font-weight:700;margin-top:10px;cursor:pointer;color:#fff;background:linear-gradient(90deg,#06d6a0,#118ab2);box-shadow:0 4px 0 #00000040;transition:transform .08s}
  .gb-btn:active{transform:translateY(2px)}
  .gb-btn.alt{background:#ffffff1a;box-shadow:none}
  .gb-btn.gold{background:linear-gradient(90deg,#ffd166,#f78c6b);color:#222}
  .gb-btn:disabled{opacity:.6}
  a.gb-btn{text-decoration:none;text-align:center}
  .gb-row{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}
  .gb-row .gb-btn{font-size:15px;padding:12px 8px}
  .gb-xp{display:inline-block;margin-top:8px;padding:5px 12px;border-radius:20px;background:#ffd16622;color:#ffd166;font-weight:700;font-size:14px}
  .gb-name{display:flex;gap:8px;margin-top:10px}
  .gb-name input{flex:1;min-width:0;border:0;border-radius:12px;padding:12px;font-size:16px;background:#ffffff14;color:#fff}
  .gb-name button{border:0;border-radius:12px;padding:0 16px;font-weight:700;background:#06d6a0;color:#0f1226}
  #gb-banner{margin-top:14px;min-height:0}
  .gb-coin{display:inline-block;width:1em;height:1em;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff7c8 0 14%,#ffd23f 15% 58%,#e09b00 59%);box-shadow:inset 0 0 0 .08em #b97f00;vertical-align:-.14em}
  .gb-wallet{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:20px;background:#0007;border:1px solid #ffd16640;font-weight:800;color:#ffd166;font-size:15px}
  .gb-card>.gb-wallet{margin-bottom:8px}
  .gb-wallet.shake{animation:gbShake .4s}
  @keyframes gbShake{20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}
  .gb-earn{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:10px;font-size:22px;font-weight:800;color:#ffd166}
  .gb-earn small{font-size:13px;color:#fff;opacity:.7;font-weight:600}
  .gb-earn button{border:0;border-radius:12px;padding:8px 12px;font-weight:800;font-size:14px;cursor:pointer;background:linear-gradient(90deg,#ffd166,#f78c6b);color:#222}
  .gb-mis{margin:12px 0 2px;text-align:left}
  .gb-mis>b{font-size:12px;opacity:.75;text-transform:uppercase;letter-spacing:1px}
  .gb-m{display:flex;align-items:center;gap:10px;background:#ffffff0d;border-radius:12px;padding:8px 10px;margin-top:6px;font-size:13px;line-height:1.3}
  .gb-m .t{flex:1;min-width:0}
  .gb-m .bar{height:6px;border-radius:3px;background:#ffffff1a;margin-top:5px;overflow:hidden}
  .gb-m .bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#06d6a0,#4cc9f0)}
  .gb-m .r{text-align:right;font-weight:800;white-space:nowrap;font-size:12px}
  .gb-m .r small{color:#ffd166;font-size:12px}
  .gb-m.done{background:#06d6a01f;box-shadow:inset 0 0 0 1px #06d6a066}
  .gb-new{display:inline-block;background:#ef476f;color:#fff;border-radius:6px;padding:0 5px;font-size:10px;font-weight:800;vertical-align:1px}
  #gb-toast{position:fixed;left:50%;top:62px;transform:translate(-50%,-16px);opacity:0;transition:.3s;z-index:13;pointer-events:none;background:#101433ee;border:1px solid #ffffff26;border-radius:14px;padding:8px 16px;text-align:center;box-shadow:0 8px 30px #0008;max-width:90vw}
  #gb-toast.on{opacity:1;transform:translate(-50%,0)}
  #gb-toast b{display:block;font-size:14px;color:#06d6a0}
  #gb-toast span{font-size:13px;opacity:.85}
  .gb-shopcard{width:min(94vw,480px);max-height:calc(100% - 8px);display:flex;flex-direction:column;text-align:left}
  .gb-shead{display:flex;justify-content:space-between;align-items:center;gap:10px}
  .gb-shead h1{margin:0}
  .gb-tabs{display:flex;gap:6px;margin:12px 0 4px}
  .gb-tabs button{flex:1;border:0;border-radius:10px;padding:9px 6px;font-weight:700;font-size:14px;background:#ffffff12;color:#fff;cursor:pointer}
  .gb-tabs button.on{background:linear-gradient(90deg,#06d6a0,#118ab2)}
  .gb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:10px;overflow:auto;padding:2px;margin-top:8px;touch-action:pan-y;min-height:120px}
  .gb-item{background:#ffffff0d;border-radius:14px;padding:10px;display:flex;flex-direction:column;align-items:center;gap:6px;border:2px solid transparent;text-align:center}
  .gb-item.eq{border-color:#06d6a0;background:#06d6a014}
  .gb-item .ic{width:76px;height:76px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:42px;background:#0004 center/cover no-repeat}
  .gb-item .nm{font-weight:800;font-size:14px}
  .gb-item .ds{font-size:11.5px;opacity:.72;line-height:1.3}
  .gb-item button{width:100%;margin-top:auto;border:0;border-radius:10px;padding:8px;font-weight:800;font-size:14px;cursor:pointer}
  .gb-item button.buy{background:linear-gradient(90deg,#ffd166,#f78c6b);color:#222}
  .gb-item button.buy.no{filter:grayscale(.9);opacity:.55}
  .gb-item button.eqb{background:#06d6a0;color:#0f1226}
  .gb-item button.eqd{background:#ffffff1a;color:#fff;cursor:default}
  .gb-pips{display:flex;gap:3px}
  .gb-pips i{width:13px;height:6px;border-radius:3px;background:#ffffff26}
  .gb-pips i.on{background:#ffd166}
  `;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  const ov = document.createElement("div");
  ov.id = "gb-ov"; ov.className = "gb-ov";
  ov.innerHTML = `<div class="gb-card">
      <div class="gb-wallet" id="gb-wallet" style="display:none"></div>
      <h1 id="gb-title"></h1>
      <div class="gb-big" id="gb-score">0</div>
      <div class="gb-sub" id="gb-sub"></div>
      <div id="gb-earn"></div>
      <div id="gb-xp"></div>
      <div id="gb-custom"></div>
      <div id="gb-mis"></div>
      <div class="gb-name" id="gb-name" style="display:none"><input id="gb-nick" maxlength="20" placeholder="Your name for the leaderboard"><button id="gb-save">Save</button></div>
      <div class="gb-top" id="gb-top"></div>
      <button class="gb-btn gold" id="gb-revive" style="display:none">🎬 Watch an ad to continue</button>
      <button class="gb-btn" id="gb-play">▶ Play</button>
      <div class="gb-row" id="gb-row">
        <a class="gb-btn alt" id="gb-share" target="_blank" rel="noopener" style="display:none">📤 Challenge friends</a>
        <button class="gb-btn alt" id="gb-home">🏠 All games</button>
      </div>
      <div id="gb-banner"></div>
    </div>`;

  const pv = document.createElement("div");
  pv.id = "gb-pause"; pv.className = "gb-ov";
  pv.innerHTML = `<div class="gb-card"><h1>⏸ Paused</h1><div id="gb-pmis"></div>
      <button class="gb-btn" id="gb-resume">▶ Resume</button>
      <div class="gb-row"><button class="gb-btn alt" id="gb-restart">🔄 Restart</button><button class="gb-btn alt" id="gb-phome">🏠 All games</button></div></div>`;

  const shopEl = document.createElement("div");
  shopEl.id = "gb-shop"; shopEl.className = "gb-ov";
  const toastEl = document.createElement("div");
  toastEl.id = "gb-toast";

  let gameId = location.pathname.split("/").filter(Boolean).pop();
  let cfg = {}, lastScore = 0, revived = false, running = false, paused = false;
  let runStats = {}, reported = {}, toasted = new Set(), awarded = 0, MS = null;
  const bestKey = () => "pz:best:" + gameId;

  function nick() {
    if (TG && TG.initDataUnsafe.user) return TG.initDataUnsafe.user.first_name;
    return localStorage.getItem("pz:nick") || "";
  }

  const API = ((window.SITE_CONFIG || {}).apiBase || "").replace(/\/$/, "");
  async function api(path, body) {
    if (!API) return { ok: false };              // no server configured: no leaderboard
    try {
      const r = await fetch(API + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
      return await r.json();
    } catch (e) { return { ok: false }; }
  }

  const submit = (score) => api("/api/score", { game: gameId, score: Math.floor(score), pid, name: nick(), initData: TG ? TG.initData : "" });
  const loadTop = () => api(`/api/top?game=${encodeURIComponent(gameId)}&pid=${encodeURIComponent(pid)}&initData=${encodeURIComponent(TG ? TG.initData : "")}`);

  function renderTop(res) {
    const list = (res && res.top) || [];
    const el = $("gb-top");
    if (!list.length) { el.innerHTML = ""; return; }
    const medal = ["🥇", "🥈", "🥉"];
    let html = "<b>🏆 Leaderboard</b>" + list.map((r) =>
      `<div class="${r.me ? "me" : ""}"><span>${medal[r.pos - 1] || r.pos + "."} ${esc(r.name)}</span><span>${fmt(r.score)}</span></div>`).join("");
    if (res.me && !list.some((r) => r.me)) html += `<div class="me"><span>${res.me.pos}. You</span><span>${fmt(res.me.score)}</span></div>`;
    el.innerHTML = html;
  }

  // ---------------------------------------------------------------- coins
  const wallet = () => (window.PROFILE ? PROFILE.coins() : 0);
  function renderWallet() {
    const w = $("gb-wallet"); if (w) w.innerHTML = `${COIN} ${fmt(wallet())}`;
    const s = $("gb-swallet"); if (s) s.innerHTML = `${COIN} ${fmt(wallet())}`;
  }
  function addCoins(n) { if (window.PROFILE && n > 0) PROFILE.addCoins(n); renderWallet(); }

  function renderEarn(n) {
    const el = $("gb-earn");
    if (!n) { el.innerHTML = ""; return; }
    el.innerHTML = `<span>+${fmt(n)} ${COIN}</span><small>collected</small>`;
    el.className = "gb-earn";
    if (window.ADS && ADS.hasRewarded()) {
      const b = document.createElement("button");
      b.innerHTML = `🎬 ×2`; b.title = "Watch an ad to double your coins";
      b.onclick = async () => {
        b.disabled = true;
        if (await ADS.rewarded()) {
          addCoins(n); sfx("coin");
          el.innerHTML = `<span>+${fmt(n * 2)} ${COIN}</span><small>doubled!</small>`;
        } else b.disabled = false;
      };
      el.appendChild(b);
    }
  }

  // ---------------------------------------------------------------- missions
  // Each game has 3 active missions. "best" = reach N in one run, "total" = N across runs.
  const REWARDS = [20, 35, 60, 90, 130, 180, 250, 330];
  const misKey = () => gameId + ":ms";
  const tplOf = (m) => (cfg.missions || []).find((t) => t.id === m.id);
  function target(t, tier) {
    if (tier < t.n.length) return t.n[tier];
    const v = t.n[t.n.length - 1] * Math.pow(1.6, tier - t.n.length + 1);
    const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1));
    return Math.round(v / mag) * mag;
  }
  function fillMissions() {
    const T = cfg.missions || [];
    while (MS.active.length < Math.min(3, T.length)) {
      const used = MS.active.map((m) => m.id);
      const free = T.filter((t) => !used.includes(t.id));
      if (!free.length) break;
      free.sort((a, b) => (MS.tier[a.id] || 0) - (MS.tier[b.id] || 0) + (Math.random() - .5) * .8);
      MS.active.push({ id: free[0].id, tier: MS.tier[free[0].id] || 0, prog: 0, isNew: true });
    }
  }
  function loadMissions() {
    MS = null;
    if (!cfg.missions || !cfg.missions.length || !window.PROFILE) return;
    MS = PROFILE.data(misKey(), { active: [], tier: {} });
    MS.active = MS.active.filter(tplOf);
    fillMissions();
    PROFILE.saveData(misKey(), MS);
  }
  function misInfo(m) {
    const t = tplOf(m); if (!t) return null;
    const n = target(t, m.tier), run = runStats[t.stat] || 0;
    const live = t.mode === "total" ? m.prog + run - (reported[t.stat] || 0) : Math.max(m.prog, run);
    const reward = Math.round(REWARDS[Math.min(m.tier, REWARDS.length - 1)] * (t.mult || 1));
    return { text: t.text.replace("{n}", fmt(n)).replace("{s}", n === 1 ? "" : "s"), n, val: Math.min(n, Math.floor(live)), done: live >= n, reward };
  }
  function checkLive() {
    if (!MS || !running) return;
    for (const m of MS.active) {
      if (toasted.has(m.id)) continue;
      const i = misInfo(m);
      if (i && i.done) { toasted.add(m.id); toast("✅ Mission complete!", i.text); sfx("star", .8); }
    }
  }
  function finalizeMissions() {
    if (!MS) return [];
    for (const m of MS.active) {
      const t = tplOf(m); if (!t) continue;
      const v = runStats[t.stat] || 0;
      if (t.mode === "total") m.prog += v - (reported[t.stat] || 0); else m.prog = Math.max(m.prog, v);
      m.isNew = false;
    }
    reported = Object.assign({}, runStats);
    const done = [];
    MS.active = MS.active.filter((m) => {
      const i = misInfo(m);
      if (i && i.done) { done.push(i); MS.tier[m.id] = (MS.tier[m.id] || 0) + 1; return false; }
      return !!i;
    });
    fillMissions();
    PROFILE.saveData(misKey(), MS);
    addCoins(done.reduce((s, i) => s + i.reward, 0));
    return done;
  }
  function missionsHTML(done = []) {
    if (!MS || !MS.active.length) return "";
    let h = `<div class="gb-mis"><b>🎯 Missions</b>`;
    done.forEach((i) => { h += `<div class="gb-m done"><div class="t">✅ ${esc(i.text)}</div><div class="r"><small>+${i.reward} ${COIN}</small></div></div>`; });
    MS.active.forEach((m) => {
      const i = misInfo(m); if (!i) return;
      h += `<div class="gb-m${i.done ? " done" : ""}"><div class="t">${m.isNew && done.length ? '<span class="gb-new">NEW</span> ' : ""}${esc(i.text)}` +
        `<div class="bar"><i style="width:${(i.val / i.n * 100).toFixed(1)}%"></i></div></div>` +
        `<div class="r">${fmt(i.val)}/${fmt(i.n)}<br><small>${i.reward} ${COIN}</small></div></div>`;
    });
    return h + "</div>";
  }

  // ---------------------------------------------------------------- toasts
  const toastQ = []; let toastBusy = false;
  function toast(title, text = "") {
    toastQ.push([title, text]);
    if (!toastBusy) nextToast();
  }
  function nextToast() {
    const t = toastQ.shift();
    if (!t) { toastBusy = false; return; }
    toastBusy = true;
    toastEl.innerHTML = `<b>${esc(t[0])}</b>${t[1] ? `<span>${esc(t[1])}</span>` : ""}`;
    toastEl.className = "on";
    setTimeout(() => { toastEl.className = ""; setTimeout(nextToast, 320); }, 2100);
  }

  // ---------------------------------------------------------------- overlay
  function hideOv() { ov.classList.remove("on"); }

  function begin(fn, fresh) {
    if (fresh) { runStats = {}; reported = {}; toasted = new Set(); awarded = 0; revived = false; }
    running = true; paused = false;
    if (window.MUSIC && cfg.music) MUSIC.play(cfg.music);
    if (fn) fn();
  }

  function layoutRow() {
    const vis = [...$("gb-row").children].filter((c) => c.style.display !== "none");
    vis.forEach((c, i) => { c.style.gridColumn = vis.length % 2 && i === vis.length - 1 ? "1 / -1" : ""; });
  }

  function show(o) {
    setup();
    running = false;
    $("gb-wallet").style.display = cfg.coins ? "" : "none";
    renderWallet();
    $("gb-title").textContent = o.title || "";
    const big = $("gb-score");
    big.textContent = o.big != null ? o.big : "";
    big.style.display = o.big != null && o.big !== "" ? "" : "none";
    big.style.fontSize = o.bigSize || "";
    $("gb-sub").textContent = o.sub || "";
    $("gb-earn").innerHTML = ""; $("gb-xp").innerHTML = "";
    $("gb-custom").innerHTML = o.html || "";
    $("gb-mis").innerHTML = MS && o.missions ? missionsHTML(Array.isArray(o.missions) ? o.missions : []) : "";
    const lb = o.leaderboard !== false;
    $("gb-top").innerHTML = ""; $("gb-top").style.display = lb ? "" : "none";
    $("gb-name").style.display = lb && !nick() && API ? "flex" : "none";
    const pl = $("gb-play");
    pl.style.display = o.play ? "" : "none";
    pl.textContent = o.playLabel || "▶ Play";
    pl.onclick = () => { hideOv(); begin(o.play, true); };
    const rv = $("gb-revive");
    rv.style.display = o.revive ? "" : "none";
    rv.textContent = o.reviveLabel || "🎬 Watch an ad to continue";
    rv.disabled = false;
    rv.onclick = async () => {
      rv.disabled = true;
      const ok = await ADS.rewarded();
      rv.disabled = false;
      if (ok) { revived = true; hideOv(); begin(o.revive, false); }
      else $("gb-sub").textContent = "The ad was not finished — no continue this time.";
    };
    // secondary buttons (game extras, share, home) two per row
    const row = $("gb-row");
    row.querySelectorAll(".gb-x").forEach((b) => b.remove());
    (o.buttons || []).slice().reverse().forEach((b) => {
      const el = document.createElement("button");
      el.className = "gb-btn gb-x " + (b.cls || "alt");
      el.textContent = b.label;
      el.onclick = b.onClick;
      row.prepend(el);
    });
    $("gb-share").style.display = "none";
    $("gb-home").style.display = o.home === false || PORTAL ? "none" : "";
    layoutRow();
    ov.classList.add("on");
    ov.scrollTop = 0;
    if (window.MUSIC) MUSIC.duck(true);
  }

  // ---------------------------------------------------------------- pause
  function pause() {
    if (!cfg.pause || !running || paused || ov.classList.contains("on")) return;
    paused = true;
    if (cfg.onPause) cfg.onPause();
    if (window.MUSIC) MUSIC.duck(true);
    $("gb-pmis").innerHTML = missionsHTML();
    pv.classList.add("on");
  }
  function resume() {
    if (!paused) return;
    pv.classList.remove("on");
    paused = false;
    if (window.MUSIC) MUSIC.duck(false);
    if (cfg.onResume) cfg.onResume();
  }
  function addPauseButton() {
    const box = $("gb-hbtns");
    if (!box || $("gb-pbtn")) return;
    const p = document.createElement("button");
    p.className = "gb-hb"; p.id = "gb-pbtn"; p.title = "Pause"; p.textContent = "⏸";
    p.onclick = (e) => { e.stopPropagation(); pause(); };
    box.prepend(p);
  }

  // ---------------------------------------------------------------- shop
  // tabs() returns [{ name, items: [...] }]. Item: { id, name, desc, icon | img | bg,
  //   skins: price, owned, equipped   upgrades: level, max, price (of the next level) }
  let shopCfg = null, shopTab = 0;
  const FREE_COINS = 50, FREE_PER_DAY = 10;
  function freeLeft() {
    try {
      const d = JSON.parse(localStorage.getItem("pz:free") || "{}");
      return d.day === new Date().toDateString() ? FREE_PER_DAY - d.n : FREE_PER_DAY;
    } catch (e) { return FREE_PER_DAY; }
  }
  function useFree() {
    const n = FREE_PER_DAY - freeLeft() + 1;
    localStorage.setItem("pz:free", JSON.stringify({ day: new Date().toDateString(), n }));
  }
  function itemHTML(it, i) {
    const ic = it.img ? `<div class="ic" style="background-image:url('${it.img}')"></div>`
      : `<div class="ic"${it.bg ? ` style="background:${it.bg}"` : ""}>${it.icon || ""}</div>`;
    let btn, pips = "";
    const poor = wallet() < (it.price || 0) ? " no" : "";
    if (it.max != null) {
      pips = `<div class="gb-pips">${Array.from({ length: it.max }, (_, k) => `<i class="${k < it.level ? "on" : ""}"></i>`).join("")}</div>`;
      btn = it.level >= it.max ? `<button class="eqd" disabled>MAX</button>` : `<button class="buy${poor}" data-buy="${i}">${COIN} ${fmt(it.price)}</button>`;
    } else if (it.lock) btn = `<button class="eqd" disabled>🔒 ${esc(it.lock)}</button>`;
    else if (!it.owned) btn = `<button class="buy${poor}" data-buy="${i}">${it.price ? COIN + " " + fmt(it.price) : "Free"}</button>`;
    else if (it.equipped) btn = `<button class="eqd" disabled>✓ Equipped</button>`;
    else btn = `<button class="eqb" data-eq="${i}">Equip</button>`;
    return `<div class="gb-item${it.equipped ? " eq" : ""}">${ic}<div class="nm">${esc(it.name)}</div>${it.desc ? `<div class="ds">${esc(it.desc)}</div>` : ""}${pips}${btn}</div>`;
  }
  function renderShop() {
    const tabs = shopCfg.tabs();
    shopTab = Math.min(shopTab, tabs.length - 1);
    const t = tabs[shopTab], old = shopEl.querySelector(".gb-grid"), scroll = old ? old.scrollTop : 0;
    const left = freeLeft();
    shopEl.innerHTML = `<div class="gb-card gb-shopcard">
      <div class="gb-shead"><h1>${esc(shopCfg.title || "🛒 Shop")}</h1><div class="gb-wallet" id="gb-swallet"></div></div>
      ${tabs.length > 1 ? `<div class="gb-tabs">${tabs.map((x, i) => `<button data-tab="${i}" class="${i === shopTab ? "on" : ""}">${esc(x.name)}</button>`).join("")}</div>` : ""}
      ${t.note ? `<div class="gb-sub" style="margin-top:6px">${esc(t.note)}</div>` : ""}
      <div class="gb-grid">${t.items.map(itemHTML).join("")}</div>
      ${window.ADS && ADS.hasRewarded() && left > 0 ? `<button class="gb-btn gold" id="gb-free">🎬 Free coins: +${FREE_COINS} <small>(${left} left today)</small></button>` : ""}
      <button class="gb-btn alt" id="gb-sclose">✔ Done</button></div>`;
    renderWallet();
    shopEl.querySelector(".gb-grid").scrollTop = scroll;
  }
  function closeShop() {
    shopEl.classList.remove("on");
    renderWallet();
    if (shopCfg && shopCfg.onClose) shopCfg.onClose();
  }
  shopEl.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const t = shopCfg.tabs()[shopTab];
    if (b.dataset.tab != null) { shopTab = +b.dataset.tab; sfx("tick"); renderShop(); }
    else if (b.dataset.buy != null) {
      const it = t.items[+b.dataset.buy];
      if (window.PROFILE && PROFILE.spend(it.price || 0)) {
        sfx("coin");
        if (shopCfg.onBuy) shopCfg.onBuy(it, t);
        renderShop();
      } else {
        sfx("bad");
        const w = $("gb-swallet"); w.classList.remove("shake"); void w.offsetWidth; w.classList.add("shake");
      }
    } else if (b.dataset.eq != null) {
      sfx("tick");
      if (shopCfg.onEquip) shopCfg.onEquip(t.items[+b.dataset.eq], t);
      renderShop();
    } else if (b.id === "gb-free") {
      b.disabled = true;
      if (await ADS.rewarded()) { useFree(); addCoins(FREE_COINS); sfx("coin"); }
      renderShop();
    } else if (b.id === "gb-sclose") closeShop();
  });

  // ---------------------------------------------------------------- setup
  let ready = false;
  function setup() {
    if (ready || !document.body) return;
    ready = true;
    document.body.append(ov, pv, shopEl, toastEl);
    $("gb-home").onclick = $("gb-phome").onclick = () => { location.href = "../../"; };
    if (PORTAL) $("gb-phome").style.display = "none";
    $("gb-save").onclick = async () => {
      const v = $("gb-nick").value.trim().slice(0, 20);
      if (!v) return;
      localStorage.setItem("pz:nick", v);
      $("gb-name").style.display = "none";
      if (lastScore > 0) await submit(lastScore);
      renderTop(await loadTop());
    };
    $("gb-resume").onclick = resume;
    $("gb-restart").onclick = () => { pv.classList.remove("on"); paused = false; begin(cfg.restart || cfg.play, true); };
    if (window.ADS) ADS.banner($("gb-banner"));
    // Back link, pause and sound buttons in the HUD
    const hud = $("gb-hud");
    if (hud) {
      if (!PORTAL) { const a = document.createElement("a"); a.href = "../../"; a.textContent = "←"; a.title = "All games"; hud.prepend(a); }
      const box = document.createElement("div"); box.className = "gb-hbtns"; box.id = "gb-hbtns";
      const m = document.createElement("button"); m.className = "gb-hb"; m.id = "gb-mute"; m.title = "Sound";
      m.textContent = muted ? "🔇" : "🔊";
      m.onclick = (e) => { e.stopPropagation(); setMuted(!muted); };
      box.appendChild(m);
      box.addEventListener("pointerdown", (e) => e.stopPropagation());
      hud.appendChild(box);
    }
    if (TG) { TG.BackButton.show(); TG.BackButton.onClick(() => { location.href = "../../"; }); }
    document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (shopEl.classList.contains("on")) closeShop(); else if (paused) resume(); else pause();
      } else if (e.key === "Enter" && ov.classList.contains("on") && $("gb-play").style.display !== "none") {
        const a = document.activeElement;
        if (a && (a.tagName === "INPUT" || a.tagName === "BUTTON" || a.tagName === "A")) return;
        e.preventDefault(); $("gb-play").click();
      }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup); else setup();

  window.GB = {
    best: () => +(localStorage.getItem(bestKey()) || 0),

    // Start screen
    intro(o) {
      setup();
      cfg = o;
      if (o.id) gameId = o.id;
      if (window.PROFILE) PROFILE.opened(gameId);
      document.title = o.title.replace(/^\W+/, "") + " — " + ((window.SITE_CONFIG || {}).siteName || "PlayZone");
      loadMissions();
      if (o.pause) addPauseButton();
      show({ title: o.title, big: "Best: " + fmt(GB.best()), bigSize: "28px", sub: o.hint, play: o.play, buttons: o.buttons, missions: true });
      loadTop().then(renderTop);
    },

    // End of a run. `revive` (optional) continues the same run after a rewarded ad.
    // Extra options: coins (collected this run), title, sub, big, html, buttons, playLabel,
    // reviveLabel, submit (number for the leaderboard instead of score), win (happy sound).
    async gameOver(score, o = {}) {
      setup();
      score = lastScore = Math.floor(score);
      const lb = o.submit != null ? Math.floor(o.submit) : score;
      const prev = GB.best();
      if (lb > prev) localStorage.setItem(bestKey(), lb);
      running = false; paused = false; pv.classList.remove("on");
      sfx(o.win ? "clear" : "over");
      // settle coins and missions first, so nothing is lost if the page is closed during an ad
      let earned = 0;
      if (o.coins != null) { earned = Math.max(0, Math.floor(o.coins) - awarded); awarded += earned; addCoins(earned); }
      const done = finalizeMissions();
      if (window.MUSIC) MUSIC.duck(true);
      await ADS.afterGame();
      show({
        title: o.title || "Game over",
        big: o.big != null ? o.big : fmt(score),
        sub: o.sub != null ? o.sub : lb > prev ? "🎉 New personal best!" : "Best: " + fmt(Math.max(prev, lb)),
        playLabel: o.playLabel || "🔄 Play again",
        play: o.restart,
        revive: o.revive && (score > 0 || o.alwaysRevive) && !revived && ADS.hasRewarded() ? o.revive : null,
        reviveLabel: o.reviveLabel,
        buttons: o.buttons || cfg.buttons,
        html: o.html,
        missions: done,
      });
      if (o.coins != null) renderEarn(earned);
      // XP, level and streak
      if (window.PROFILE) {
        const r = PROFILE.finished(gameId, lb, lb > prev, prev > 0 && lb > prev);
        $("gb-xp").innerHTML = `<span class="gb-xp">+${r.gain} XP${r.streak > 1 ? ` · 🔥 ${r.streak}-day streak` : ""}</span>` +
          (r.levelUp ? `<div class="gb-xp" style="background:#06d6a033;color:#06d6a0">⬆️ Level ${r.level}!</div>` : "");
        if (r.levelUp) sfx("clear");
      }
      // "Challenge friends" share link
      if (lb > 0 && !PORTAL) {
        const name = document.title.split(" — ")[0];
        const SC = window.SITE_CONFIG || {};
        // Inside Telegram, share a link that opens this game in the Mini App and credits the invite
        const uid = TG && TG.initDataUnsafe.user ? TG.initDataUnsafe.user.id : "";
        const url = SC.telegramBot && SC.telegramApp
          ? `https://t.me/${SC.telegramBot}/${SC.telegramApp}?startapp=g-${gameId}${uid ? "-r" + uid : ""}`
          : location.origin + location.pathname;
        const text = `I scored ${fmt(lb)} in ${name}! 🎮 Can you beat me?`;
        const sh = $("gb-share");
        sh.href = "https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(text);
        sh.onclick = (e) => {
          if (TG) { e.preventDefault(); TG.openTelegramLink(sh.href); }
          else if (navigator.share) { e.preventDefault(); navigator.share({ title: name, text, url }).catch(() => {}); }
        };
        sh.style.display = "";
        layoutRow();
      }
      renderTop(null);
      const res = await submit(lb);
      if (res && res.ok && res.rank) $("gb-sub").textContent += ` · Rank #${res.rank}`;
      if (res && res.ok && res.weekRank) $("gb-sub").textContent += ` · 🏆 Tournament #${res.weekRank}`;
      renderTop(await loadTop());
    },

    // A menu card without a score (level start, chapter select ...)
    panel(o) { show(Object.assign({ leaderboard: false }, o)); },
    hide: hideOv,
    begin(fn) { hideOv(); begin(fn, true); },

    // Submit a score without the game-over screen. Returns the server answer.
    async submitScore(score) {
      score = lastScore = Math.floor(score);
      if (score > GB.best()) localStorage.setItem(bestKey(), score);
      return submit(score);
    },

    shop(o) { setup(); shopCfg = o; shopTab = o.tab || 0; renderShop(); shopEl.classList.add("on"); },
    closeShop,
    toast,

    // live mission progress
    stat(name, v) { runStats[name] = v; checkLive(); },
    addStat(name, d = 1) { runStats[name] = (runStats[name] || 0) + d; checkLive(); },
    getStat: (name) => runStats[name] || 0,

    coins: wallet,
    addCoins,
    coinHTML: COIN,
    fmt,
    pause, resume,
    get paused() { return paused; },
    get running() { return running; },
    get muted() { return muted; },
    setMuted,

    sfx,

    // A musical note (used by Echo Pads). Respects the mute button.
    tone(freq, dur = .3) {
      if (muted) return;
      try {
        const ac = audio(), t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
        o.type = "triangle"; o.frequency.value = freq;
        g.gain.setValueAtTime(.001, t); g.gain.exponentialRampToValueAtTime(.3, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + dur);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + .05);
      } catch (e) {}
    },

    // Full-screen HiDPI canvas helper. Calls onResize(W, H) whenever the size changes.
    fitCanvas(canvas, onResize) {
      const ctx = canvas.getContext("2d");
      function fit() {
        const dpr = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
        canvas.width = W * dpr; canvas.height = H * dpr;
        canvas.style.width = W + "px"; canvas.style.height = H + "px";
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        onResize && onResize(W, H);
      }
      addEventListener("resize", fit); fit();
      return ctx;
    },

    // True when a pointer event came from a menu / HUD button (games should ignore it)
    isUI: (e) => !!(e.target.closest && e.target.closest(".gb-ov, #gb-hud a, #gb-hud button")),

    vibrate(ms) {
      try {
        if (TG && TG.HapticFeedback) TG.HapticFeedback.impactOccurred(ms > 40 ? "heavy" : "light");
        else if (navigator.vibrate) navigator.vibrate(ms);
      } catch (e) {}
    },
  };
})();
