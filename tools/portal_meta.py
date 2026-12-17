"""Write tools/portal-meta.json: name, categories, tags, description and controls
for every game, for the game portal forms. Text comes from games.json (desc) and
each game's GB.intro hint.

Usage: python tools/portal_meta.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Portal categories (pick 2-3) and tags per game
CATS = {
    "turbohighway": ["Racing", "3D", "Arcade"],
    "orbrush": ["3D", "Arcade", "Hypercasual"],
    "citydash": ["3D", "Arcade", "Action"],
    "galaxystrike": ["Shooting", "Action", "Arcade"],
    "gemquest": ["Puzzle", "Arcade"],
    "bamboochop": ["Hypercasual", "Arcade", "Clicker"],
    "dartorbit": ["Hypercasual", "Arcade"],
    "skykick": ["Sports", "Soccer", "Hypercasual"],
    "hookswing": ["Hypercasual", "Arcade", "Action"],
    "huehop": ["Hypercasual", "Arcade"],
    "snake": ["Arcade", "Hypercasual"],
    "stack": ["Hypercasual", "Arcade"],
    "quicktap": ["Hypercasual", "Clicker", "Arcade"],
    "brickblast": ["Arcade", "Action"],
    "paperglide": ["Hypercasual", "Arcade"],
    "memoryflip": ["Puzzle", "Hypercasual"],
    "bugsmash": ["Hypercasual", "Clicker", "Arcade"],
    "neondash": ["Arcade", "Hypercasual", "Action"],
    "mathrush": ["Puzzle", "Hypercasual"],
    "stardodge": ["Arcade", "Action"],
    "gridblocks": ["Puzzle", "Arcade"],
    "skybounce": ["Arcade", "Hypercasual"],
    "bubblepop": ["Puzzle", "Arcade"],
    "airhockey": ["Sports", "Arcade"],
    "hoopshot": ["Sports", "Hypercasual"],
    "laneracer": ["Racing", "Arcade"],
    "minigolf": ["Sports", "Puzzle"],
    "colorsort": ["Puzzle", "Hypercasual"],
    "bullseye": ["Sports", "Shooting", "Hypercasual"],
    "echopads": ["Puzzle", "Hypercasual"],
}

COMMON_TAGS = ["1 Player", "HTML5", "Mobile", "Highscore", "Casual", "Fun", "Arcade"]
TAGS = {
    "turbohighway": ["Racing", "Car", "Cars", "Driving", "3D", "3D Games", "endless", "Traffic"],
    "orbrush": ["3D", "3D Games", "Ball", "Jump", "Jumping", "endless", "Skill"],
    "citydash": ["3D", "3D Games", "Running", "Runner", "endless", "city", "Jump"],
    "galaxystrike": ["Space", "Shooter", "Shooting", "Alien", "Spaceship", "Boss", "Action"],
    "gemquest": ["Match 3", "Match3", "Jewel", "Gems", "Puzzle", "Levels", "Bejeweled"],
    "bamboochop": ["Panda", "Animal", "Tap", "Timing", "Reflex", "Hypercasual"],
    "dartorbit": ["Darts", "Knife", "Tap", "Timing", "Boss", "Skill"],
    "skykick": ["Soccer", "Football", "Ball", "Tap", "Sports", "Skill"],
    "hookswing": ["Swing", "Rope", "hook", "Physics", "Skill", "endless"],
    "huehop": ["Color", "Ball", "Tap", "Reflex", "Hypercasual"],
    "snake": ["Snake", "Classic", "Retro", "Fruit"],
    "stack": ["Stack", "Tower", "Block", "Timing", "Tap"],
    "quicktap": ["Tap", "Click", "Clicker", "Reflex", "Speed"],
    "brickblast": ["Bricks", "Breakout", "Arkanoid", "Ball", "Classic"],
    "paperglide": ["airplane", "Plane", "Flying", "fly", "Cave", "endless"],
    "memoryflip": ["Memory", "Cards", "Card", "Matching", "Brain", "Logic"],
    "bugsmash": ["Bug", "Insect", "Whack", "Tap", "Reflex"],
    "neondash": ["Neon", "Runner", "Running", "Jump", "Geometry", "dash"],
    "mathrush": ["Math", "Educational", "Brain", "Numbers", "Quiz"],
    "stardodge": ["Space", "Spaceship", "Asteroid", "Avoid", "Stars"],
    "gridblocks": ["Block", "Blocks", "Puzzle", "Logic", "Tetris", "Brain"],
    "skybounce": ["Jump", "Jumping", "Bounce", "Doodle", "Clouds", "endless"],
    "bubblepop": ["Bubble", "Bubble Shooter", "Match 3", "Shooter", "Puzzle"],
    "airhockey": ["Hockey", "Air Hockey", "Sports", "Table", "Duel"],
    "hoopshot": ["Basketball", "Ball", "Sports", "Shooting", "Swipe"],
    "laneracer": ["Racing", "Car", "Cars", "Driving", "Traffic", "endless"],
    "minigolf": ["Golf", "Mini Golf", "Sports", "Ball", "Physics"],
    "colorsort": ["Sort", "Sorting", "Color", "Ball", "Logic", "Brain"],
    "bullseye": ["Archery", "Bow", "arrow", "Target", "Shooting", "Sports"],
    "echopads": ["Memory", "Music", "Simon", "Brain", "Pattern"],
}

EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿️⭐❤♥]")


WORDS = {"🦗 = +5": "A cricket gives +5", "🦗": "a cricket", "🐝": "bee", "🪙": "coins", "⭐": "stars", "🛡️ shields": "shields", "🛡️": "shields", "🛡": "shields",
         "💎": "gems", "💣": "the bomb", "🔥": "on fire for", "♥": "heart"}


def clean(t: str) -> str:
    for k, v in WORDS.items():
        t = t.replace(k, v)
    t = t.replace("←", "left").replace("→", "right").replace("↑", "up").replace("↓", "down")
    t = t.replace("✓", "the tick").replace("✗", "the cross").replace("✕", "X").replace("−", "-").replace("×", "x")
    t = EMOJI.sub("", t)
    t = re.sub(r"\(\s*\)", "", t)
    t = re.sub(r"\s+([,.!?])", r"\1", t)
    return re.sub(r"\s{2,}", " ", t).strip()


def main():
    games = json.loads((ROOT / "games.json").read_text(encoding="utf-8"))
    path = ROOT / "tools" / "portal-meta.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    out = {}
    for g in games:
        gid = g["id"]
        html = (ROOT / "games" / gid / "index.html").read_text(encoding="utf-8")
        m = re.search(r'hint:\s*"([^"]*)"', html)
        hint = clean(m.group(1)) if m else ""
        desc = (
            f"{g['title']}: {clean(g['desc'])} How to play: {hint} "
            "Complete daily missions, earn coins, beat your best score and play again. "
            "Short runs that are easy to learn and hard to master. Works on desktop and mobile."
        )
        controls = "Mouse or touch. " + hint
        tags = list(dict.fromkeys(TAGS.get(gid, []) + COMMON_TAGS))
        out[gid] = {
            "name": g["title"],
            "categories": CATS[gid],
            "tags": tags,
            "desc": desc[:1000],
            "controls": controls,
        }
        # keep the portal IDs written by hand or by earlier runs
        for key in ("gamemonetize",):
            if key in old.get(gid, {}):
                out[gid][key] = old[gid][key]
    path.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(out)} games -> {path.name}")


if __name__ == "__main__":
    main()
