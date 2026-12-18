// ============================================================
//  SITE SETTINGS — put your ad network IDs here
// ============================================================
window.SITE_CONFIG = {
  siteName: "PlayZone",

  // Telegram bot username (without @). The "Play on Telegram" box links to it.
  telegramBot: "Daily_GamesBot",

  // Short name of the bot's Mini App (BotFather /newapp). Share links open it:
  // https://t.me/Daily_GamesBot/play?startapp=...
  telegramApp: "play",

  // Address of the PlayZone server (Cloudflare Worker): leaderboard, Telegram Stars
  // shop and friend invites. Empty = those features stay hidden.
  apiBase: "https://playzone.javohirkomiljonov2025.workers.dev",

  // Coins a player gets for each friend who joins through their invite link
  inviteReward: 500,

  // Welcome bonus for a new player who joins through a friend's invite link
  inviteWelcome: 300,

  // Coin packs sold for Telegram Stars (prices must match server/worker.js)
  starsPacks: [
    { id: "coins_xs", stars: 10, coins: 1000, label: "Starter" },
    { id: "coins_s", stars: 25, coins: 3000, label: "Small pack" },
    { id: "coins_m", stars: 100, coins: 15000, label: "Big pack" },
    { id: "coins_l", stars: 250, coins: 45000, label: "Mega pack" },
  ],

  ads: {
    // Which ad network to use:
    //   "demo"    — grey placeholders show where ads will appear (for testing)
    //   "adsense" — Google AdSense (regular website, needs your own domain)
    //   "adsgram" — Adsgram (Telegram Mini Apps, easiest approval)
    //   "monetag" — Monetag (works on websites and Telegram Mini Apps)
    //   "none"    — no ads
    provider: "none",

    // Use a different network when opened inside Telegram (empty = same as above).
    // Example: "adsense" for the website, "adsgram" inside Telegram.
    telegramProvider: "adsgram",

    // Show a full-screen ad after every N games
    interstitialEvery: 2,

    // "Watch an ad to continue" button (rewarded ad)
    rewarded: true,

    adsense: {
      client: "ca-pub-0000000000000000", // AdSense publisher ID
      bannerSlot: "0000000000",          // Banner ad unit ID
      // Ad Placement API (interstitial/rewarded ads for games). Keep true while testing.
      testMode: true,
    },

    adsgram: {
      interstitialBlockId: "int-65952", // "Interstitial" block ID from the Adsgram dashboard
      rewardedBlockId: "65953",         // "Rewarded" block ID from the Adsgram dashboard
      // "Task" block ID (bonus tasks on the home page). Leave empty until Adsgram
      // shows the block as Active (new Task blocks go through moderation first): task-65957
      taskBlockId: "",
      taskReward: 300,                  // coins for each completed task
    },

    monetag: {
      // Vignette banner zone for the website (not used inside Telegram)
      vignetteZone: "12514299",
      zoneId: "",              // Monetag zone ID (number)
      sdkFunc: "",             // e.g. "show_1234567"
    },
  },
};
