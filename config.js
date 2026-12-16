// ============================================================
//  SITE SETTINGS — put your ad network IDs here
// ============================================================
window.SITE_CONFIG = {
  siteName: "PlayZone",

  // Telegram bot username (without @). The "Play on Telegram" box links to it.
  telegramBot: "Daily_GamesBot",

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
    interstitialEvery: 3,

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
    },

    monetag: {
      zoneId: "",              // Monetag zone ID (number)
      sdkFunc: "",             // e.g. "show_1234567"
    },
  },
};
