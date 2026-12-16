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

    // Called when a run ends. Returns what to celebrate.
    finished(gameId, score, isBest) {
      const p = load(), before = levelOf(p.xp);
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
