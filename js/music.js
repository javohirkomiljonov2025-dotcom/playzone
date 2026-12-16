// Procedural background music (WebAudio). No audio files needed.
//   MUSIC.play("runner" | "racer" | "space" | "puzzle" | "dream")
//   MUSIC.stop(), MUSIC.setMuted(bool), MUSIC.duck(bool)  (duck = quieter, e.g. on menus)
// Each song is a 4-bar loop (16 steps per bar) that adds layers as it repeats.
(function () {
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // chord = [root midi, intervals]; melody = 32 eighth-notes (midi number, 0 = rest, -1 = hold)
  const SONGS = {
    runner: {
      bpm: 126, wave: "square",
      chords: [[48, [0, 4, 7]], [43, [0, 4, 7, 11]], [45, [0, 3, 7]], [41, [0, 4, 7, 9]]],
      kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.",
      bass: "R.R.RoR.R.R.RoRo",
      arp: "0102010201020102",
      melody: [76, -1, 79, -1, 81, 79, 76, 0, 74, -1, 79, -1, 83, -1, 81, 79, 72, -1, 76, -1, 81, -1, 84, 83, 81, -1, 79, -1, 77, -1, 76, 74],
    },
    racer: {
      bpm: 112, wave: "sawtooth",
      chords: [[45, [0, 3, 7]], [41, [0, 4, 7]], [48, [0, 4, 7]], [43, [0, 4, 7]]],
      kick: "x.......x.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.",
      bass: "RRRRRRRRRRRRRRRR",
      arp: "0120120120120120",
      melody: [81, -1, -1, 79, 76, -1, -1, 0, 77, -1, -1, 76, 72, -1, 74, 76, 79, -1, -1, 76, 72, -1, -1, 0, 74, -1, 76, -1, 79, -1, 71, -1],
    },
    space: {
      bpm: 140, wave: "square",
      chords: [[50, [0, 3, 7]], [46, [0, 4, 7]], [48, [0, 4, 7]], [45, [0, 3, 7]]],
      kick: "x..x..x.x..x..x.", snare: "....x.......x..x", hat: "xxxxxxxxxxxxxxxx",
      bass: "RoRoRoRoRoRoRoRo",
      arp: "0121012101210121",
      melody: [74, -1, 77, -1, 81, -1, 77, 74, 82, -1, 81, -1, 77, -1, 74, 0, 79, -1, 76, -1, 72, -1, 76, 79, 81, -1, -1, -1, 76, -1, 73, -1],
    },
    puzzle: {
      bpm: 92, wave: "triangle",
      chords: [[41, [0, 4, 7, 11]], [40, [0, 3, 7, 10]], [38, [0, 3, 7, 10]], [36, [0, 4, 7, 11]]],
      kick: "x.........x.....", snare: "....x.......x...", hat: "..x...x...x...x.",
      bass: "R.....R.....5...",
      arp: "0.1.2.3.0.1.2.3.",
      melody: [72, -1, -1, 76, 79, -1, 77, 76, 74, -1, -1, 72, 71, -1, 67, -1, 69, -1, 72, -1, 74, -1, 72, 69, 67, -1, -1, -1, 0, 0, 0, 0],
    },
    dream: {
      bpm: 108, wave: "triangle",
      chords: [[40, [0, 4, 7]], [37, [0, 3, 7]], [45, [0, 4, 7]], [47, [0, 4, 7]]],
      kick: "x.......x.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.",
      bass: "R...R...R...R.o.",
      arp: "0120210120210120",
      melody: [80, -1, 83, -1, 88, -1, 87, 83, 80, -1, -1, 0, 76, -1, 80, 83, 81, -1, 80, -1, 76, -1, 73, -1, 78, -1, 75, -1, 71, -1, -1, 0],
    },
  };

  let ctx = null, master, musicBus, noiseBuf, delay, timer = null, song = null, step = 0, nextTime = 0, loop = 0;
  let muted = localStorage.getItem("pz:muted") === "1", ducked = false, wanted = null;

  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = muted ? 0 : .32;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = 1; musicBus.connect(master);
    // a soft echo for the lead
    delay = ctx.createDelay(1); delay.delayTime.value = .27;
    const fb = ctx.createGain(); fb.gain.value = .28;
    const wet = ctx.createGain(); wet.gain.value = .35;
    delay.connect(fb).connect(delay); delay.connect(wet).connect(musicBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    document.addEventListener("visibilitychange", () => { if (!ctx) return; document.hidden ? ctx.suspend() : (song && ctx.resume()); });
  }

  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(.0001, t + a + dec);
  }

  function tone(type, freq, t, dur, vol, cutoff, dest = musicBus, attack = .005) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    f.type = "lowpass"; f.frequency.setValueAtTime(cutoff, t); f.Q.value = 2;
    o.connect(f).connect(g).connect(dest);
    env(g, t, attack, vol, dur);
    o.start(t); o.stop(t + attack + dur + .05);
    return o;
  }

  function noise(t, dur, vol, type, freq) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    s.connect(f).connect(g).connect(musicBus);
    env(g, t, .002, vol, dur);
    s.start(t); s.stop(t + dur + .05);
  }

  function lead(freq, t, dur) {
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = "square"; o.frequency.setValueAtTime(freq, t);
    const lfo = ctx.createOscillator(), lg = ctx.createGain();          // gentle vibrato
    lfo.frequency.value = 5.5; lg.gain.value = freq * .006;
    lfo.connect(lg).connect(o.frequency); lfo.start(t); lfo.stop(t + dur + .1);
    f.type = "lowpass"; f.frequency.value = 3000;
    o.connect(f).connect(g); g.connect(musicBus); g.connect(delay);
    env(g, t, .01, .07, dur);
    o.start(t); o.stop(t + dur + .06);
  }

  function kick(t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + .12);
    o.connect(g).connect(musicBus); env(g, t, .002, .9, .28);
    o.start(t); o.stop(t + .35);
  }

  function schedule(s, t) {
    const S = SONGS[song], bar = Math.floor(s / 16) % 4, i = s % 16, [root, iv] = S.chords[bar];
    const sixteenth = 60 / S.bpm / 4;
    const full = loop >= 1, withLead = loop >= 2 && loop % 4 !== 3;     // layers build up, then a lighter loop
    const breakdown = loop % 4 === 3 && bar === 3;                      // drop the drums for a bar now and then
    if (!breakdown) {
      if (S.kick[i] === "x") kick(t);
      if (S.snare[i] === "x") { noise(t, .14, .35, "bandpass", 1800); tone("triangle", 190, t, .06, .25, 2000); }
      if (S.hat[i] === "x" && full) noise(t, .035, .12, "highpass", 7500);
    }
    // bass
    const b = S.bass[i];
    if (b !== ".") {
      const n = root - 12 + (b === "o" ? 12 : b === "5" ? 7 : 0);
      tone("sawtooth", mtof(n), t, sixteenth * 1.6, .32, 520);
    }
    // pad at the start of each bar
    if (i === 0) iv.forEach((v) => { tone(S.wave === "triangle" ? "triangle" : "sawtooth", mtof(root + 12 + v) * (1 + (Math.random() - .5) * .004), t, sixteenth * 15, .05, 1100, musicBus, .25); });
    // arpeggio
    const a = S.arp[i];
    if (a !== "." && (full || loop === 0 && bar >= 2)) {
      const k = +a, n = root + 24 + iv[k % iv.length] + (k >= iv.length ? 12 : 0);
      tone(S.wave, mtof(n), t, sixteenth * .9, .07, 2600);
    }
    // lead melody on eighth notes
    if (withLead && i % 2 === 0) {
      const m = S.melody[bar * 8 + i / 2];
      if (m > 0) {
        let len = 1; while (S.melody[bar * 8 + i / 2 + len] === -1) len++;
        lead(mtof(m), t, sixteenth * 2 * len * .9);
      }
    }
  }

  function tick() {
    if (!song || !ctx) return;
    const S = SONGS[song], sixteenth = 60 / S.bpm / 4;
    while (nextTime < ctx.currentTime + .15) {
      schedule(step, nextTime);
      nextTime += sixteenth;
      step++;
      if (step % 64 === 0) loop++;
    }
  }

  function apply() {
    if (!master) return;
    const v = muted ? 0 : ducked ? .12 : .32;
    master.gain.setTargetAtTime(v, ctx.currentTime, .15);
  }

  window.MUSIC = {
    play(name) {
      wanted = name;
      if (!SONGS[name]) return;
      try { init(); } catch (e) { return; }
      if (ctx.state === "suspended") ctx.resume();
      if (song === name && timer) { ducked = false; apply(); return; }
      this.stop();
      song = name; step = 0; loop = 0; nextTime = ctx.currentTime + .08; ducked = false; apply();
      timer = setInterval(tick, 25); tick();
    },
    stop() { clearInterval(timer); timer = null; song = null; },
    duck(on) { ducked = on; apply(); },
    setMuted(m) { muted = m; apply(); },
    get playing() { return song; },
  };
})();
