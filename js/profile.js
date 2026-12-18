// Player profile kept in the browser: XP, level, daily streak, recently played games.
// Shared by the home page and every game.
(function () {
  const KEY = "pz:profile";

  function today(offset = 0) {
    const d = new Date(); d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  function load() {
    try { return Object.assign({ xp: 0, games: 0, streak: 0, lastDay: "", recent: [] }, JSON.parse(localStorage.getItem(KEY) || "{}")); }
    catch (e) { return { xp: 0, games: 0, streak: 0, lastDay: "", recent: [] }; }
  }
  function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} }

  // XP needed to reach level L+1 (cumulative): 50, 150, 300, 500, ...
  const need = (L) => 25 * L * (L + 1);
  function levelOf(xp) { let L = 1; while (xp >= need(L)) L++; return L; }

  // Per-game saved data (skins, upgrades, level progress, missions)
  function gameKey(id) { return "pz:data:" + id; }

  window.PROFILE = {
    // ---- shared coin wallet (earned in any game, spent in any shop)
    coins() { return load().coins || 0; },
    addCoins(n) { const p = load(); p.coins = Math.max(0, (p.coins || 0) + Math.floor(n)); save(p); return p.coins; },
    spend(n) { const p = load(); if ((p.coins || 0) < n) return false; p.coins -= n; save(p); return true; },

    data(id, defaults = {}) {
      try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(gameKey(id)) || "{}")); }
      catch (e) { return Object.assign({}, defaults); }
    },
    saveData(id, obj) { try { localStorage.setItem(gameKey(id), JSON.stringify(obj)); } catch (e) {} },

    get() {
      const p = load(), level = levelOf(p.xp);
      const from = level > 1 ? need(level - 1) : 0, to = need(level);
      // a streak only counts if you played today or yesterday
      const streak = p.lastDay === today() || p.lastDay === today(-1) ? p.streak : 0;
      return { ...p, streak, level, progress: (p.xp - from) / (to - from), toNext: to - p.xp };
    },

    // Remember that a game was opened (for "Continue playing")
    opened(gameId) {
      const p = load();
      p.recent = [gameId, ...p.recent.filter((g) => g !== gameId)].slice(0, 6);
      save(p);
    },

    // Daily reward: claim once a day; the amount grows over 7 consecutive days, then the cycle repeats
    DAILY: [50, 75, 100, 150, 200, 300, 500],
    daily() {
      const p = load(), claimedToday = p.dailyDay === today();
      const chain = p.dailyDay === today() || p.dailyDay === today(-1) ? p.dailyChain || 0 : 0;
      const day = claimedToday ? chain : chain + 1;               // 1..7 position of today's reward
      const idx = (day - 1) % 7;
      return { available: !claimedToday, day: idx + 1, amount: this.DAILY[idx], next: this.DAILY[claimedToday ? idx === 6 ? 0 : idx + 1 : idx] };
    },
    claimDaily() {
      const d = this.daily();
      if (!d.available) return 0;
      const p = load();
      p.dailyChain = p.dailyDay === today(-1) ? (p.dailyChain || 0) + 1 : 1;
      p.dailyDay = today();
      p.coins = (p.coins || 0) + d.amount;
      save(p);
      return d.amount;
    },

    // "Watch an ad for coins": a few rewarded ads a day on the home page
    AD_COINS: 100, AD_LIMIT: 10,
    adCoins() {
      const p = load(), n = p.adDay === today() ? p.adN || 0 : 0;
      return { left: Math.max(0, this.AD_LIMIT - n), amount: this.AD_COINS };
    },
    claimAdCoins() {
      const p = load();
      if (p.adDay !== today()) { p.adDay = today(); p.adN = 0; }
      if (p.adN >= this.AD_LIMIT) return 0;
      p.adN++; p.coins = (p.coins || 0) + this.AD_COINS; save(p);
      return this.AD_COINS;
    },
    // "Visit a sponsor" (Monetag Rewarded Popup): a few times a day
    POP_COINS: 50, POP_LIMIT: 5,
    popCoins() {
      const p = load(), n = p.popDay === today() ? p.popN || 0 : 0;
      return { left: Math.max(0, this.POP_LIMIT - n), amount: this.POP_COINS };
    },
    claimPopCoins() {
      const p = load();
      if (p.popDay !== today()) { p.popDay = today(); p.popN = 0; }
      if (p.popN >= this.POP_LIMIT) return 0;
      p.popN++; p.coins = (p.coins || 0) + this.POP_COINS; save(p);
      return this.POP_COINS;
    },
    // Daily reward doubled by a rewarded ad (once a day, after claiming)
    canDoubleDaily() { const p = load(); return p.dailyDay === today() && p.dailyDoubled !== today(); },
    doubleDaily() {
      if (!this.canDoubleDaily()) return 0;
      const p = load(), idx = Math.max(0, ((p.dailyChain || 1) - 1) % 7), got = this.DAILY[idx];
      p.dailyDoubled = today(); p.coins = (p.coins || 0) + got; save(p);
      return got;
    },

    // Daily quests: three small goals that reset every day, plus a bonus for finishing all of them
    QUESTS: [
      { id: "play", text: "Play 3 games", need: 3, reward: 150 },
      { id: "variety", text: "Try 3 different games", need: 3, reward: 150 },
      { id: "best", text: "Beat one of your best scores", need: 1, reward: 200 },
    ],
    QUEST_BONUS: 300,
    questState(p) {
      const q = p.q && p.q.day === today() ? p.q : { day: today(), play: 0, games: [], best: 0, claimed: [], bonus: false };
      p.q = q; return q;
    },
    quests() {
      const q = this.questState(load());
      const prog = { play: q.play, variety: q.games.length, best: q.best };
      const list = this.QUESTS.map((t) => ({ ...t, have: Math.min(prog[t.id], t.need), done: prog[t.id] >= t.need, claimed: q.claimed.includes(t.id) }));
      return { list, allClaimed: list.every((t) => t.claimed), bonusClaimed: q.bonus, bonus: this.QUEST_BONUS };
    },
    claimQuest(id) {
      const p = load(), q = this.questState(p);
      const t = this.QUESTS.find((x) => x.id === id);
      const have = { play: q.play, variety: q.games.length, best: q.best }[id];
      if (!t || q.claimed.includes(id) || have < t.need) return 0;
      q.claimed.push(id);
      let got = t.reward;
      if (!q.bonus && q.claimed.length === this.QUESTS.length) { q.bonus = true; got += this.QUEST_BONUS; }
      p.coins = (p.coins || 0) + got;
      save(p);
      return got;
    },

    // Called when a run ends. Returns what to celebrate.
    // beatBest: a previous best existed and this run beat it (counts for the daily quest)
    finished(gameId, score, isBest, beatBest) {
      const p = load(), before = levelOf(p.xp);
      const q = this.questState(p);
      q.play++;
      if (!q.games.includes(gameId)) q.games.push(gameId);
      if (beatBest) q.best++;
      let gain = 10 + (score > 0 ? 5 : 0) + (isBest && score > 0 ? 15 : 0);
      if (p.lastDay !== today()) {
        p.streak = p.lastDay === today(-1) ? p.streak + 1 : 1;
        p.lastDay = today();
        gain += Math.min(p.streak, 7) * 5;                    // daily bonus grows with the streak
      }
      p.xp += gain; p.games++;
      p.recent = [gameId, ...p.recent.filter((g) => g !== gameId)].slice(0, 6);
      save(p);
      const after = levelOf(p.xp);
      return { gain, level: after, levelUp: after > before, streak: p.streak };
    },
  };
})();
