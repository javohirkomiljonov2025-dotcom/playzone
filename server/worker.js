// PlayZone server — a Cloudflare Worker.
//   /api/score, /api/top     leaderboard per game
//   /api/ref, /api/ref/claim  friend invites (coins for the inviter)
//   /api/invoice              Telegram Stars invoice for a coin pack
//   /tg                       Telegram bot webhook (/start, payments)
//   /setup                    points the bot's webhook at this worker
//
// Settings (Cloudflare dashboard or wrangler):
//   BOT_TOKEN   secret — the bot token from @BotFather (never put it in this file)
//   APP_URL     the Mini App link, e.g. https://t.me/Daily_GamesBot/play
//   SITE_URL    the website, e.g. https://javohirkomiljonov2025-dotcom.github.io/playzone/
//   PZ          KV namespace binding

// Must match starsPacks in config.js
const PACKS = {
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
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return r.json();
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
  return json({ ok: true, rank: rank || null });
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
    if (cmd === "/start") {
      const arg = m.text.split(" ")[1] || "";
      const app = (env.APP_URL || DEFAULT_APP_URL) + (arg ? "?startapp=" + encodeURIComponent(arg) : "");
      await bot(env, "sendMessage", {
        chat_id: m.chat.id,
        text: `👋 Hi ${m.from.first_name || ""}! Welcome to PlayZone.\n\n🎮 30 free mini games: arcade, puzzle and reflex.\n🏆 Beat your friends on the leaderboards.\n🎁 Claim a daily reward every day.\n\nTap the button below to start playing!`,
        reply_markup: arg ? { inline_keyboard: [[{ text: "🎮 Play now", url: app }]] } : play,
      });
    } else if (cmd === "/paysupport") {
      await bot(env, "sendMessage", { chat_id: m.chat.id, text: "💬 Payment support: describe the problem in a reply to this message (include the date and the pack you bought). We will check it and refund if something went wrong." });
    } else if (cmd === "/help") {
      await bot(env, "sendMessage", { chat_id: m.chat.id, text: "🎮 Tap «Play» to open the games.\n/start — main menu\n/paysupport — help with a purchase", reply_markup: play });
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
    { command: "help", description: "How to play" },
    { command: "paysupport", description: "Help with a purchase" },
  ] });
  return json({ ok: !!r.ok, webhook: hook, telegram: r.description });
}

export default {
  async fetch(req, env) {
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
        case "/tg": return webhook(req, env);
        case "/setup": return setup(url, env);
        case "/": return json({ ok: true, name: "PlayZone server" });
      }
      return json({ ok: false, error: "not found" }, 404);
    } catch (e) {
      return json({ ok: false, error: "server error" }, 500);
    }
  },
};
