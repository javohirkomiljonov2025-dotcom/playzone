# PlayZone

Free instant mini games (30 games, 5 of them premium 3D/arcade titles) that run in the browser and as a Telegram Mini App.

This folder is the static website, ready for GitHub Pages:
Settings → Pages → Source: "Deploy from a branch" → Branch: `main`, folder `/ (root)`.

Ads are configured in `config.js` (Adsgram, Monetag or Google AdSense).
The global leaderboard needs the full server version (`app.py`); without it the games still work and keep personal bests in the browser.

3D games use three.js (MIT License, see `js/three.LICENSE.txt`).
