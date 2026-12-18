// PlayZone server — a Cloudflare Worker.
//   /api/score, /api/top     leaderboard per game
//   /api/ref, /api/ref/claim  friend invites (coins for the inviter)
//   /api/invoice              Telegram Stars invoice for a coin pack
//   /api/week                 this week's tournament (game, top 10, my place)
//   /api/hello                app opened: marks the player active, pays out tournament prizes
//   /tg                       Telegram bot webhook (/start, /top, /invite, /stop, payments)
//   /setup                    points the bot's webhook at this worker
//   cron                      daily reminders, weekly tournament prizes
//
// Settings (Cloudflare dashboard or wrangler):
//   BOT_TOKEN   secret — the bot token from @BotFather (never put it in this file)
//   APP_URL     the Mini App link, e.g. https://t.me/Daily_GamesBot/play
//   SITE_URL    the website, e.g. https://javohirkomiljonov2025-dotcom.github.io/playzone/
//   PZ          KV namespace binding

// Must match starsPacks in config.js
const PACKS = {
  coins_xs: { stars: 10, coins: 1000, title: "Starter coin pack" },
  coins_s: { stars: 25, coins: 3000, title: "Small coin pack" },
  coins_m: { stars: 100, coins: 15000, title: "Big coin pack" },
  coins_l: { stars: 250, coins: 45000, title: "Mega coin pack" },
};
const TOP_KEEP = 100;
const DEFAULT_APP_URL = "https://t.me/Daily_GamesBot/play";
const DEFAULT_SITE_URL = "https://javohirkomiljonov2025-dotcom.github.io/playzone/";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...CORS } });

// ------------------------------------------------------------------ crypto helpers
const enc = new TextEncoder();
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

// Checks Telegram Mini App initData; returns the user or null
async function tgUser(initData, token) {
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac("WebAppData", token);
  if (hex(await hmac(secret, check)) !== hash) return null;
  if (Date.now() / 1000 - +p.get("auth_date") > 7 * 86400) return null;
  try { return JSON.parse(p.get("user")); } catch (e) { return null; }
}
const webhookSecret = async (token) => hex(await hmac("pz-webhook", token)).slice(0, 48);

async function bot(env, method, body) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return await r.json();
  } catch (e) {
    return { ok: false, description: "telegram unreachable" };
  }
}

// ------------------------------------------------------------------ leaderboard
const cleanName = (s) => String(s || "").replace(/[<>&"]/g, "").trim().slice(0, 20) || "Player";
const cleanGame = (s) => (/^[a-z0-9]{1,30}$/.test(s || "") ? s : null);

async function who(body, env) {
  const u = await tgUser(body.initData, env.BOT_TOKEN);
  if (u) return { id: "tg" + u.id, name: cleanName(u.first_name) };
  const pid = String(body.pid || "");
  if (!/^[\w-]{6,40}$/.test(pid)) return null;
  return { id: "w" + pid, name: cleanName(body.name) };
}

async function getTop(env, game) {
  return (await env.PZ.get("lb:" + game, "json")) || [];
}

async function score(body, env) {
  const game = cleanGame(body.game), s = Math.floor(+body.score);
  if (!game || !(s > 0) || s > 1e9) return json({ ok: false });
  const me = await who(body, env);
  if (!me) return json({ ok: false });
  const list = await getTop(env, game);
  const i = list.findIndex((r) => r.id === me.id);
  if (i >= 0) { list[i].name = me.name; if (s > list[i].score) list[i].score = s; }
  else list.push({ id: me.id, name: me.name, score: s });
  list.sort((a, b) => b.score - a.score);
  const kept = list.slice(0, TOP_KEEP);
  await env.PZ.put("lb:" + game, JSON.stringify(kept));
  const rank = kept.findIndex((r) => r.id === me.id) + 1;
  // the weekly tournament counts Telegram players only (prizes are paid to their Telegram account)
  let weekRank = null;
  const wk = weekKey();
  if (me.id.startsWith("tg") && game === weekGame(wk)) {
    const wl = (await env.PZ.get("wk:" + wk, "json")) || [];
    const j = wl.findIndex((r) => r.id === me.id);
    if (j >= 0) { wl[j].name = me.name; if (s > wl[j].score) wl[j].score = s; }
    else wl.push({ id: me.id, name: me.name, score: s });
    wl.sort((a, b) => b.score - a.score);
    const wkept = wl.slice(0, TOP_KEEP);
    await env.PZ.put("wk:" + wk, JSON.stringify(wkept));
    weekRank = wkept.findIndex((r) => r.id === me.id) + 1 || null;
  }
  return json({ ok: true, rank: rank || null, weekRank });
}

// ------------------------------------------------------------------ weekly tournament
// One "game of the week", Monday 00:00 UTC to Monday 00:00 UTC. Top 3 Telegram players win coins.
const WEEK_GAMES = ["snake", "stack", "turbohighway", "bubblepop", "neondash", "galaxystrike", "citydash", "brickblast", "orbrush", "laneracer", "skybounce", "gemquest"];
const PRIZES = [5000, 3000, 1500];
const DAY = 86400000;
function weekStart(t = Date.now()) {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7);
}
const weekKey = (t) => new Date(weekStart(t)).toISOString().slice(0, 10);
const weekGame = (wk) => WEEK_GAMES[Math.floor(Date.parse(wk) / (7 * DAY)) % WEEK_GAMES.length];
const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

async function week(url, env, ctx) {
  const wk = weekKey();
  // backup for the Monday cron: pay last week's prizes in the background, never delay the answer
  ctx.waitUntil(settleWeek(env, weekKey(Date.now() - 7 * DAY)));
  const me = await who({ initData: url.searchParams.get("initData") }, env);
  const list = (await env.PZ.get("wk:" + wk, "json")) || [];
  const mi = me ? list.findIndex((r) => r.id === me.id) : -1;
  return json({
    ok: true, week: wk, game: weekGame(wk), endsAt: weekStart() + 7 * DAY, prizes: PRIZES, players: list.length,
    top: list.slice(0, 10).map((r, i) => ({ pos: i + 1, name: r.name, score: r.score, me: !!me && r.id === me.id })),
    me: mi >= 0 ? { pos: mi + 1, score: list[mi].score } : null,
  });
}

// Pays the prizes of a finished week once: coins wait in "prize:<id>" until the winner opens the app
async function settleWeek(env, wk) {
  if (await env.PZ.get("wkdone:" + wk)) return;
  await env.PZ.put("wkdone:" + wk, "1");
  const list = (await env.PZ.get("wk:" + wk, "json")) || [];
  const game = weekGame(wk);
  for (let i = 0; i < Math.min(PRIZES.length, list.length); i++) {
    const uid = list[i].id.slice(2);
    const have = +((await env.PZ.get("prize:" + uid)) || 0);
    await env.PZ.put("prize:" + uid, String(have + PRIZES[i]));
    await bot(env, "sendMessage", {
      chat_id: uid,
      text: `${["🥇", "🥈", "🥉"][i]} You finished #${i + 1} in last week's ${GAME_NAMES[game] || game} tournament!\n\n🪙 ${PRIZES[i].toLocaleString("en-US")} coins are waiting for you. Open PlayZone to collect them.`,
      reply_markup: { inline_keyboard: [[{ text: "🎁 Collect prize", url: env.APP_URL || DEFAULT_APP_URL }]] },
    }).catch(() => {});
  }
}
const GAME_NAMES = { snake: "Snake", stack: "Stack Tower", turbohighway: "Turbo Highway 3D", bubblepop: "Bubble Pop", neondash: "Neon Dash", galaxystrike: "Galaxy Strike", citydash: "City Dash 3D", brickblast: "Brick Blast", orbrush: "Orb Rush 3D", laneracer: "Lane Racer", skybounce: "Sky Bounce", gemquest: "Gem Quest" };

// ------------------------------------------------------------------ active players and reminders
// "u:<chat id>" exists for everyone who pressed /start. Its metadata: o = last day the app was
// opened, r = last day a reminder was sent, s = 0 after /stop.
async function hello(body, env) {
  const u = await tgUser(body.initData, env.BOT_TOKEN);
  if (!u) return json({ ok: false });
  const today = dayKey();
  const cur = await env.PZ.getWithMetadata("u:" + u.id);
  if (cur.value !== null && (cur.metadata || {}).o !== today) {
    await env.PZ.put("u:" + u.id, "", { metadata: { ...(cur.metadata || {}), o: today } });
  }
  const prize = +((await env.PZ.get("prize:" + u.id)) || 0);
  if (prize > 0) await env.PZ.delete("prize:" + u.id);
  return json({ ok: true, prize });
}

async function remember(env, from) {
  const cur = await env.PZ.getWithMetadata("u:" + from.id);
  const meta = { ...(cur.metadata || {}), n: cleanName(from.first_name), s: 1 };
  await env.PZ.put("u:" + from.id, "", { metadata: meta });
}

const REMINDERS = [
  "🎁 Your daily reward is ready! Come back and keep your streak going.",
  "🔥 Don't lose your streak! One quick game keeps it alive.",
  "✅ New daily quests are waiting — finish all three for a bonus.",
  "🏆 The weekly tournament is on. Can you make the top 3?",
];
// Free Workers plans allow 50 outgoing requests per run, so each hourly run sends up to 40
async function remind(env) {
  const today = dayKey();
  const wk = weekKey(), game = weekGame(wk);
  const board = (await env.PZ.get("wk:" + wk, "json")) || [];
  let sent = 0, cursor;
  do {
    const page = await env.PZ.list({ prefix: "u:", cursor });
    for (const k of page.keys) {
      const m = k.metadata || {};
      if (m.s === 0 || m.o === today || m.r === today) continue;
      if (sent >= 40) return sent;
      const id = k.name.slice(2);
      const pos = board.findIndex((r) => r.id === "tg" + id);
      const text = pos >= 0
        ? `🏆 You are #${pos + 1} in this week's ${GAME_NAMES[game] || game} tournament. Play now to stay in front!`
        : REMINDERS[(Date.parse(today) / DAY + +id) % REMINDERS.length];
      const r = await bot(env, "sendMessage", {
        chat_id: id, text: `${m.n ? "Hey " + m.n + "! " : ""}${text}\n\n(Send /stop to turn off reminders.)`,
        reply_markup: { inline_keyboard: [[{ text: "🎮 Play now", url: env.APP_URL || DEFAULT_APP_URL }], ...(env.SPONSOR_URL ? [[{ text: "⭐ Sponsored offer", url: env.SPONSOR_URL }]] : [])] },
      }).catch(() => ({ ok: false }));
      sent++;
      if (r && r.error_code === 403) await env.PZ.delete(k.name);         // the player blocked the bot
      else await env.PZ.put(k.name, "", { metadata: { ...m, r: today } });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return sent;
}

async function top(url, env) {
  const game = cleanGame(url.searchParams.get("game"));
  if (!game) return json({ ok: false, top: [] });
  const me = await who({ initData: url.searchParams.get("initData"), pid: url.searchParams.get("pid") }, env);
  const list = await getTop(env, game);
  const out = list.slice(0, 10).map((r, i) => ({ pos: i + 1, name: r.name, score: r.score, me: !!me && r.id === me.id }));
  const mi = me ? list.findIndex((r) => r.id === me.id) : -1;
  return json({ ok: true, top: out, me: mi >= 0 ? { pos: mi + 1, score: list[mi].score } : null });
}

// ------------------------------------------------------------------ invites
async function ref(body, env) {
  const u = await tgUser(body.initData, env.BOT_TOKEN);
  const from = String(body.ref || "");
  if (!u || !/^\d{1,20}$/.test(from) || from === String(u.id)) return json({ ok: false });
  // only new players count: someone who already opened the app is not "invited"
  if (await env.PZ.get("seen:" + u.id)) return json({ ok: false, reason: "known" });
  await env.PZ.put("seen:" + u.id, "1");
  await env.PZ.put("ref:" + u.id, from);
  const n = +((await env.PZ.get("refc:" + from)) || 0);
  await env.PZ.put("refc:" + from, String(n + 1));
  return json({ ok: true });
}

async function refClaim(body, env) {
  const u = await tgUser(body.initData, env.BOT_TOKEN);
  if (!u) return json({ ok: false });
  await env.PZ.put("seen:" + u.id, "1");
  const n = +((await env.PZ.get("refc:" + u.id)) || 0);
  if (n > 0) await env.PZ.put("refc:" + u.id, "0");
  return json({ ok: true, friends: n });
}

// ------------------------------------------------------------------ Telegram Stars
async function invoice(body, env) {
  const u = await tgUser(body.initData, env.BOT_TOKEN);
  const pack = PACKS[body.pack];
  if (!u || !pack) return json({ ok: false });
  const r = await bot(env, "createInvoiceLink", {
    title: pack.title,
    description: `${pack.coins.toLocaleString("en-US")} coins for PlayZone games`,
    payload: `${body.pack}:${u.id}:${Date.now()}`,
    currency: "XTR",
    prices: [{ label: pack.title, amount: pack.stars }],
  });
  return json({ ok: !!r.ok, link: r.result });
}

// ------------------------------------------------------------------ bot webhook
async function webhook(req, env) {
  if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== await webhookSecret(env.BOT_TOKEN)) return new Response("no", { status: 403 });
  const up = await req.json();

  if (up.pre_checkout_query) {
    const q = up.pre_checkout_query;
    const pack = PACKS[String(q.invoice_payload).split(":")[0]];
    await bot(env, "answerPreCheckoutQuery", pack && q.total_amount === pack.stars
      ? { pre_checkout_query_id: q.id, ok: true }
      : { pre_checkout_query_id: q.id, ok: false, error_message: "This item is no longer available." });
    return new Response("ok");
  }

  const m = up.message;
  if (m && m.successful_payment) {
    const p = m.successful_payment;
    await env.PZ.put("pay:" + p.telegram_payment_charge_id, JSON.stringify({ user: m.from.id, payload: p.invoice_payload, stars: p.total_amount, at: Date.now() }));
    return new Response("ok");
  }
  if (m && typeof m.text === "string") {
    const cmd = m.text.split(/[\s@]/)[0];
    const play = { inline_keyboard: [[{ text: "🎮 Play now", web_app: { url: env.SITE_URL || DEFAULT_SITE_URL } }]] };
    const appUrl = env.APP_URL || DEFAULT_APP_URL;
    const say = (text, markup = play) => bot(env, "sendMessage", { chat_id: m.chat.id, text, reply_markup: markup });
    const isPrivate = m.chat.type === "private";
    if (cmd === "/start") {
      const arg = m.text.split(" ")[1] || "";
      if (isPrivate) await remember(env, m.from);
      const wk = weekKey(), game = weekGame(wk);
      // an invite or game link from /start keeps its parameter when it opens the Mini App
      const app = appUrl + (arg ? "?startapp=" + encodeURIComponent(arg) : "");
      await say(`👋 Hi ${m.from.first_name || ""}! Welcome to PlayZone.\n\n🎮 30 free mini games: arcade, puzzle and reflex.\n🎁 Daily rewards and daily quests.\n🏆 This week's tournament: ${GAME_NAMES[game] || game} — top 3 win up to ${PRIZES[0].toLocaleString("en-US")} coins.\n👥 /invite friends and get coins for each one.\n\nTap the button below to start playing!`,
        arg ? { inline_keyboard: [[{ text: "🎮 Play now", url: app }]] } : play);
    } else if (cmd === "/top") {
      const wk = weekKey(), game = weekGame(wk);
      const list = (await env.PZ.get("wk:" + wk, "json")) || [];
      const left = Math.max(1, Math.ceil((weekStart() + 7 * DAY - Date.now()) / DAY));
      const medal = ["🥇", "🥈", "🥉"];
      const rows = list.slice(0, 10).map((r, i) => `${medal[i] || i + 1 + "."} ${r.name} — ${r.score.toLocaleString("en-US")}`).join("\n");
      const mine = list.findIndex((r) => r.id === "tg" + m.from.id);
      await say(`🏆 Weekly tournament: ${GAME_NAMES[game] || game}\n⏳ ${left} day(s) left · prizes 🪙 ${PRIZES.map((p) => p.toLocaleString("en-US")).join(" / ")}\n\n${rows || "No scores yet — be the first!"}${mine >= 10 ? `\n…\n${mine + 1}. You — ${list[mine].score.toLocaleString("en-US")}` : ""}`,
        { inline_keyboard: [[{ text: `🎮 Play ${GAME_NAMES[game] || game}`, url: appUrl + "?startapp=g-" + game }]] });
    } else if (cmd === "/invite") {
      const link = appUrl + "?startapp=r" + m.from.id;
      await say(`👥 Invite friends to PlayZone!\n\nYou get 🪙 500 coins for every friend who joins, and they get a welcome bonus too.\n\nYour link:\n${link}`,
        { inline_keyboard: [[{ text: "📤 Share with friends", url: "https://t.me/share/url?url=" + encodeURIComponent(link) + "&text=" + encodeURIComponent("🎮 30 free mini games right inside Telegram. Join me on PlayZone!") }]] });
    } else if (cmd === "/stop" && isPrivate) {
      const cur = await env.PZ.getWithMetadata("u:" + m.from.id);
      if (cur.value !== null) await env.PZ.put("u:" + m.from.id, "", { metadata: { ...(cur.metadata || {}), s: 0 } });
      await say("🔕 Reminders are off. Send /notify to turn them back on.");
    } else if (cmd === "/notify" && isPrivate) {
      await remember(env, m.from);
      await say("🔔 Reminders are on. You will get at most one message a day.");
    } else if (cmd === "/paysupport") {
      await say("💬 Payment support: describe the problem in a reply to this message (include the date and the pack you bought). We will check it and refund if something went wrong.", undefined);
    } else if (cmd === "/help") {
      await say("🎮 Tap «Play» to open the games.\n/start — main menu\n/top — weekly tournament\n/invite — invite friends for coins\n/stop — turn off reminders\n/paysupport — help with a purchase");
    }
  }
  return new Response("ok");
}

async function setup(url, env) {
  const hook = url.origin + "/tg";
  const r = await bot(env, "setWebhook", {
    url: hook,
    secret_token: await webhookSecret(env.BOT_TOKEN),
    allowed_updates: ["message", "pre_checkout_query"],
  });
  await bot(env, "setMyCommands", { commands: [
    { command: "start", description: "Play the games" },
    { command: "top", description: "Weekly tournament" },
    { command: "invite", description: "Invite friends for coins" },
    { command: "help", description: "How to play" },
    { command: "stop", description: "Turn off reminders" },
    { command: "paysupport", description: "Help with a purchase" },
  ] });
  const menu = await bot(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "Play", web_app: { url: env.SITE_URL || DEFAULT_SITE_URL } } });
  return json({ ok: !!r.ok, webhook: hook, telegram: r.description, menu: !!menu.ok });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // a pasted token can carry spaces or line breaks
    env = { PZ: env.PZ, APP_URL: env.APP_URL, SITE_URL: env.SITE_URL, BOT_TOKEN: String(env.BOT_TOKEN || "").replace(/\s+/g, "") };
    // token shape check that never reveals the token itself
    if (url.pathname === "/check") return json({ hasToken: !!env.BOT_TOKEN, length: env.BOT_TOKEN.length, looksValid: /^\d+:[\w-]{30,}$/.test(env.BOT_TOKEN), botId: env.BOT_TOKEN.split(":")[0] });
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    try {
      const body = req.method === "POST" && url.pathname !== "/tg" ? await req.json().catch(() => ({})) : {};
      switch (url.pathname) {
        case "/api/score": return score(body, env);
        case "/api/top": return top(url, env);
        case "/api/ref": return ref(body, env);
        case "/api/ref/claim": return refClaim(body, env);
        case "/api/invoice": return invoice(body, env);
        case "/api/week": return week(url, env, ctx);
        case "/api/hello": return hello(body, env);
        case "/api/log": console.log("client", JSON.stringify(body).slice(0, 500)); return json({ ok: true });
        case "/tg": return webhook(req, env);
        case "/setup": return setup(url, env);
        case "/": return json({ ok: true, name: "PlayZone server" });
      }
      return json({ ok: false, error: "not found" }, 404);
    } catch (e) {
      return json({ ok: false, error: "server error" }, 500);
    }
  },

  // Cron (wrangler.toml): hourly in the evening for reminders; Monday morning settles last week
  async scheduled(event, env, ctx) {
    env = { PZ: env.PZ, APP_URL: env.APP_URL, SITE_URL: env.SITE_URL, BOT_TOKEN: String(env.BOT_TOKEN || "").replace(/\s+/g, "") };
    if (new Date(event.scheduledTime).getUTCDay() === 1 && new Date(event.scheduledTime).getUTCHours() < 6) {
      ctx.waitUntil(settleWeek(env, weekKey(event.scheduledTime - 7 * DAY)));
    } else {
      ctx.waitUntil(remind(env));
    }
  },
};
