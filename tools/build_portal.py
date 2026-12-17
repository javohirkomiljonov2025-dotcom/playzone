"""Build stand-alone copies of the games for game portals (GameDistribution).

Each game becomes one folder and one zip with index.html at the root, its own
copy of the shared scripts, and a config that turns on portal mode: no links
out of the game, no Telegram, no share button, GameDistribution ads.

Usage:  python tools/build_portal.py OUT_DIR [game ...]
Game IDs from the GameDistribution dashboard go in tools/gd-ids.json:
  { "bamboochop": "abcdef0123456789abcdef0123456789", ... }
"""
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHARED = ["profile.js", "common.js", "ads.js", "music.js", "three.min.js", "three.LICENSE.txt"]


def config_js(game_id: str, site_name: str) -> str:
    cfg = {
        "siteName": site_name,
        "portal": True,
        "apiBase": "",
        "ads": {
            "provider": "gamedistribution",
            "interstitialEvery": 3,
            "rewarded": True,
            "gamedistribution": {"gameId": game_id},
        },
    }
    return "window.SITE_CONFIG = " + json.dumps(cfg, indent=2) + ";\n"


def build(game: str, out_root: Path, ids: dict, site_name: str) -> Path:
    src = ROOT / "games" / game
    out = out_root / game
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(src, out)
    (out / "js").mkdir(exist_ok=True)
    for f in SHARED:
        if (ROOT / "js" / f).exists():
            shutil.copy2(ROOT / "js" / f, out / "js" / f)
    (out / "config.js").write_text(config_js(ids.get(game, ""), site_name), encoding="utf-8")

    page = out / "index.html"
    html = page.read_text(encoding="utf-8")
    html = re.sub(r'\s*<script src="https://telegram\.org/js/telegram-web-app\.js"></script>', "", html)
    html = html.replace('"../../config.js"', '"./config.js"').replace('"../../js/', '"./js/')
    html = html.replace('location.href = "../../"', "location.reload()")
    left = re.findall(r'\.\./\.\./[^"\'\s)]*', html)
    if left:
        raise SystemExit(f"{game}: still links outside the game: {sorted(set(left))}")
    page.write_text(html, encoding="utf-8")

    zip_path = out_root / f"{game}.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(out).as_posix())
    return zip_path


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    out_root = Path(sys.argv[1]).resolve()
    out_root.mkdir(parents=True, exist_ok=True)
    ids_file = ROOT / "tools" / "gd-ids.json"
    ids = json.loads(ids_file.read_text(encoding="utf-8")) if ids_file.exists() else {}
    games = sys.argv[2:] or sorted(p.name for p in (ROOT / "games").iterdir() if (p / "index.html").exists())
    for g in games:
        z = build(g, out_root, ids, "PlayZone")
        print(f"{g:14} {z.stat().st_size // 1024:6} KB  gameId={'yes' if ids.get(g) else 'not set'}")


if __name__ == "__main__":
    main()
