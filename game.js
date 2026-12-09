// ============ Mini RTS on Phaser 3 ============
const WORLD_W = 2400;
const WORLD_H = 1600;

const COST = { worker: 10, warrior: 20 };
const BUILD_COST = { townhall: 150, barracks: 100, tower: 75 };
const BUILD_TIME = { townhall: 12, barracks: 8, tower: 6 };
const KIND_NAMES = { townhall: 'Ратуша', barracks: 'Казарма', tower: 'Башня' };
// tower: hp = 300 (+25%), shoots from far away
const TOWER_RANGE = 260;
const TOWER_DAMAGE = 12;
const TOWER_CD = 1.5;

// ================= Procedural sound effects (WebAudio, no files needed) =================
const SFX = {
  ctx: null,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },
  // schedule a tone at an exact AudioContext time (for sequenced music)
  toneAt(freq, time, dur, type, vol) {
    if (!this.ctx || !freq) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(vol, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(time); o.stop(time + dur + 0.05);
  },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
  },
  noise(dur, vol, cutoff) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff || 800;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.ctx.destination);
    src.start(t);
  },
  // melee hit: short thud + click
  hit() { this.noise(0.1, 0.22, 900); this.tone(130, 0.09, 'square', 0.07, 60); },
  // unit death: falling tone + rumble
  death() { this.tone(280, 0.45, 'sawtooth', 0.12, 45); this.noise(0.3, 0.18, 450); },
  // building destruction: deep boom
  boom() { this.tone(90, 0.7, 'sawtooth', 0.2, 25); this.noise(0.5, 0.3, 300); },
  // construction hammer tap
  build() { this.noise(0.05, 0.28, 2800); this.tone(700, 0.04, 'square', 0.05, 300); },
  // pickaxe on ore
  mine() { this.tone(1300 + Math.random() * 500, 0.07, 'triangle', 0.06, 2200); this.noise(0.04, 0.1, 3500); },
  // temple bell chime for announcements
  bell() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [[1567.98, 0.05], [2093.00, 0.03], [783.99, 0.04]].forEach(([f, v]) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + 1.5);
    });
  },
  // gentle harp glissando — kind, sunny announcement
  harp() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
      const t = t0 + i * 0.09;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + 0.9);
    });
  },
  // mysterious rising "question" — two eerie gliding tones
  mystery() {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const slide = (f1, f2, t, dur, vol) => {
      const o = ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    };
    slide(349.23, 587.33, t0, 0.9, 0.05);       // rising question (Fa -> Re)
    slide(293.66, 220.00, t0 + 1.0, 1.1, 0.04); // eerie falling answer (Re -> A)
  },
  // denied — short low "cancel" buzz
  deny() {
    this.tone(200, 0.18, 'sawtooth', 0.06, 90);
  },
  // gold deposited
  coin() { this.tone(988, 0.08, 'square', 0.06); setTimeout(() => this.tone(1319, 0.12, 'square', 0.06), 70); }
};

// ================= Background music (procedural chiptune loop) =================
const Music = {
  playing: false,
  userOff: false, // player explicitly muted via the button
  timer: null,
  step: 0,
  nextTime: 0,
  master: null,
  // DarkFantasy theme: slow harmonic-minor progression Am - G - F - E
  // (the major E chord adds that medieval / dark-fantasy tension)
  bass:  [55.00, 49.00, 43.65, 41.20],  // A1 G1 F1 E1 deep drone
  chords: [
    [220.00, 261.63, 329.63],  // Am
    [196.00, 246.94, 293.66],  // G
    [174.61, 220.00, 261.63],  // F
    [164.81, 207.65, 246.94],  // E major
  ],
  start() {
    if (this.playing || !SFX.ctx || this.userOff) return;
    this.playing = true;
    this.master = SFX.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(SFX.ctx.destination);
    this.nextTime = SFX.ctx.currentTime + 0.1;
    this.step = 0;
    const stepDur = 60 / 88 / 2; // 88 BPM — slow and ominous
    const pat = [0, 1, 2, 1, 0, 2, 1, 2]; // arpeggio finger pattern
    const schedule = () => {
      const ctx = SFX.ctx;
      if (!ctx) return;
      // lookahead scheduling: keep ~0.5s of notes queued ahead
      while (this.nextTime < ctx.currentTime + 0.5) {
        const bar = Math.floor(this.step / 8) % 4;
        const s = this.step % 8;
        // deep drone sustaining the whole bar
        if (s === 0) this.note(this.bass[bar], this.nextTime, stepDur * 8 * 0.95, 'triangle', 0.12);
        // sparse soft arpeggio (lute-like sine plucks)
        if (s % 2 === 0) {
          this.note(this.chords[bar][pat[s]] * (s === 6 ? 2 : 1), this.nextTime, 0.55, 'sine', 0.045);
        }
        // distant bell an octave up on the bar downbeat
        if (s === 0) this.note(this.chords[bar][2] * 2, this.nextTime, 1.0, 'sine', 0.028);
        // deep war-drum on beats 1 and 5
        if (s === 0 || s === 4) this.thud(this.nextTime);
        this.nextTime += stepDur;
        this.step++;
      }
    };
    schedule();
    this.timer = setInterval(schedule, 100);
  },
  note(freq, time, dur, type, vol) {
    const ctx = SFX.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(vol, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    o.connect(g); g.connect(this.master);
    o.start(time); o.stop(time + dur + 0.05);
  },
  // deep war-drum (sine thump with pitch drop)
  thud(time) {
    const ctx = SFX.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, time);
    o.frequency.exponentialRampToValueAtTime(42, time + 0.22);
    g.gain.setValueAtTime(0.16, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
    o.connect(g); g.connect(this.master);
    o.start(time); o.stop(time + 0.35);
  },
  // schedule a melody (list of [freq|null, dur]) with an octave-lower bass line
  playSeq(seq, type, vol) {
    const ctx = SFX.ensure();
    if (!ctx || this.userOff) return;
    this.stop();
    let t = ctx.currentTime + 0.15;
    for (const [freq, dur] of seq) {
      if (freq) {
        SFX.toneAt(freq, t, dur * 0.92, type, vol);
        SFX.toneAt(freq / 2, t, dur * 0.92, 'triangle', vol * 0.9); // bass
      }
      t += dur;
    }
    return t; // end time of the sequence
  },
  // triumphant victory march (C major fanfare)
  victory() {
    const seq = [
      [392.00, 0.15], [392.00, 0.15], [392.00, 0.15], [523.25, 0.50], [null, 0.12],
      [329.63, 0.15], [392.00, 0.15], [493.88, 0.15], [523.25, 0.65], [null, 0.15],
      [523.25, 0.18], [587.33, 0.18], [659.25, 0.45],
    ];
    const end = this.playSeq(seq, 'square', 0.07);
    if (end) { // big final C-major chord
      const ctx = SFX.ctx;
      [523.25, 659.25, 783.99, 1046.5].forEach(f =>
        SFX.toneAt(f, end, 1.4, 'square', 0.045));
      SFX.toneAt(130.81, end, 1.4, 'triangle', 0.1);
    }
  },
  // mournful defeat dirge (slow, minor, descending)
  defeat() {
    this.playSeq([
      [440.00, 0.60], [415.30, 0.60], [392.00, 0.60], [349.23, 0.95], [null, 0.25],
      [329.63, 0.55], [293.66, 0.55], [261.63, 1.30],
    ], 'triangle', 0.09);
  },
  stop() {
    this.playing = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.master && SFX.ctx) {
      const m = this.master;
      m.gain.linearRampToValueAtTime(0.0001, SFX.ctx.currentTime + 0.3);
      setTimeout(() => m.disconnect(), 400);
      this.master = null;
    }
  }
};
const ORE_CAPACITY = 100;
const CARRY = 5;

const COLOR_PLAYER = 0x2f6fd6;
const COLOR_ENEMY = 0xd63030;
const COLOR_ORE = 0xffd700;

// ================= Texture generation (people & houses) =================
function makePersonTexture(scene, key, team, type) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x2f6fd6 : 0xd63030;
  const skin = 0xffdbac;

  // legs
  g.fillStyle(0x3a3a4a);
  g.fillRect(7, 18, 3, 7);
  g.fillRect(12, 18, 3, 7);
  // body
  g.fillStyle(tc);
  g.fillRoundedRect(5, 9, 12, 10, 2);
  // head
  g.fillStyle(skin);
  g.fillCircle(11, 5, 4);

  if (type === 'worker') {
    // straw hat
    g.fillStyle(0xc9a227);
    g.fillRect(6, 1, 10, 2);
    g.fillRect(8, 0, 6, 2);
    // pickaxe
    g.lineStyle(2, 0x7a5230);
    g.lineBetween(18, 6, 20, 17);
    g.lineStyle(2, 0xb0b0b8);
    g.lineBetween(16, 5, 21, 8);
  } else {
    // helmet
    g.fillStyle(0xb8b8c0);
    g.fillCircle(11, 4, 4.5);
    g.fillStyle(skin);
    g.fillCircle(11, 7, 2.5);
    // plume
    g.fillStyle(tc);
    g.fillRect(10, -0 + 0, 2, 2);
    g.fillCircle(11, 0, 1.5);
    // sword
    g.lineStyle(2, 0xd8d8e0);
    g.lineBetween(19, 3, 19, 15);
    g.lineStyle(2, 0x8a6a30);
    g.lineBetween(17, 13, 21, 13);
  }
  g.generateTexture(key, 24, 26);
  g.destroy();
}

function makeHouseTexture(scene, key, team, kind) {
  const isTH = kind === 'townhall';
  const w = isTH ? 76 : 64;
  const h = isTH ? 76 : 64;
  const g = scene.add.graphics();
  const roofColor = team === 0 ? 0x2f6fd6 : 0xd63030;
  const roofTop = isTH ? 16 : 2; // room for the flag on townhall

  // flag pole + flag (townhall only)
  if (isTH) {
    g.lineStyle(2, 0x333333);
    g.lineBetween(w / 2, 0, w / 2, roofTop + 4);
    g.fillStyle(roofColor);
    g.fillTriangle(w / 2, 1, w / 2 + 16, 6, w / 2, 11);
  }

  // roof
  g.fillStyle(roofColor);
  g.fillTriangle(w * 0.02, h * 0.45, w * 0.98, h * 0.45, w / 2, roofTop);
  // walls
  g.fillStyle(0xe8dcc0);
  g.fillRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  g.lineStyle(2, 0x5a4a30);
  g.strokeRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  // door
  g.fillStyle(0x6b4a2b);
  g.fillRect(w / 2 - 6, h - 17, 12, 17);
  // windows
  g.fillStyle(0x9ad0ff);
  const wy = h * 0.55;
  g.fillRect(w * 0.22, wy, 9, 9);
  g.fillRect(w * 0.78 - 9, wy, 9, 9);
  g.lineStyle(1, 0x5a4a30);
  g.strokeRect(w * 0.22, wy, 9, 9);
  g.strokeRect(w * 0.78 - 9, wy, 9, 9);

  if (!isTH) {
    // barracks: crossed swords sign on the wall
    g.lineStyle(2, 0xdddddd);
    g.lineBetween(w * 0.38, h * 0.52, w * 0.62, h * 0.72);
    g.lineBetween(w * 0.62, h * 0.52, w * 0.38, h * 0.72);
  } else {
    // townhall: golden emblem
    g.fillStyle(0xffd700);
    g.fillCircle(w / 2, h * 0.62, 5);
  }

  g.generateTexture(key, w, h);
  g.destroy();
}

function makeWallTexture(scene, key, team) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x2f6fd6 : 0xd63030;
  // stone body
  g.fillStyle(0x9a9aa2);
  g.fillRect(2, 12, 40, 30);
  // crenellations (team colored)
  g.fillStyle(tc);
  g.fillRect(2, 4, 8, 8);
  g.fillRect(18, 4, 8, 8);
  g.fillRect(34, 4, 8, 8);
  // brick lines
  g.lineStyle(1, 0x6f6f78);
  g.lineBetween(2, 22, 42, 22);
  g.lineBetween(2, 32, 42, 32);
  g.lineBetween(12, 12, 12, 22);
  g.lineBetween(28, 12, 28, 22);
  g.lineBetween(20, 22, 20, 32);
  g.lineBetween(34, 22, 34, 32);
  g.lineBetween(10, 32, 10, 42);
  g.lineBetween(26, 32, 26, 42);
  g.lineStyle(2, 0x55555c);
  g.strokeRect(2, 12, 40, 30);
  g.generateTexture(key, 44, 44);
  g.destroy();
}

function makeTowerTexture(scene, key, team) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x2f6fd6 : 0xd63030;
  // body
  g.fillStyle(0xa8a8b0);
  g.fillRect(12, 16, 24, 44);
  g.lineStyle(2, 0x55555c);
  g.strokeRect(12, 16, 24, 44);
  // top platform (team colored)
  g.fillStyle(tc);
  g.fillRect(8, 12, 32, 8);
  // crenellations
  g.fillStyle(0xa8a8b0);
  g.fillRect(8, 4, 6, 8);
  g.fillRect(21, 4, 6, 8);
  g.fillRect(34, 4, 6, 8);
  g.lineStyle(1, 0x55555c);
  g.strokeRect(8, 4, 6, 8);
  g.strokeRect(21, 4, 6, 8);
  g.strokeRect(34, 4, 6, 8);
  // arrow slits
  g.fillStyle(0x2b2b30);
  g.fillRect(22, 26, 4, 10);
  g.fillRect(22, 44, 4, 10);
  // brick lines
  g.lineStyle(1, 0x80808a);
  g.lineBetween(12, 30, 36, 30);
  g.lineBetween(12, 48, 36, 48);
  g.generateTexture(key, 48, 62);
  g.destroy();
}

class Unit {
  constructor(scene, x, y, type, team) {
    this.scene = scene;
    this.x = x; this.y = y;
    this.type = type; // 'worker' | 'warrior'
    this.team = team; // 0 player, 1 enemy
    this.hp = type === 'worker' ? 40 : 80;
    this.maxHp = this.hp;
    this.damage = type === 'worker' ? 3 : 8;
    this.speed = type === 'worker' ? 90 : 110;
    this.range = type === 'worker' ? 24 : 34;
    this.carrying = 0; // gold carried by worker (always an integer)
    this.mineAcc = 0;  // fractional mining progress accumulator
    this.state = 'idle';
    this.target = null;         // attack target (unit or building)
    this.orderPos = null;       // move order position
    this.attackMove = false;    // auto-attack everything on the way
    this.gathering = null;      // ore this worker is assigned to
    this.buildTarget = null;    // building under construction this worker builds
    this.attackCooldown = 0;
    this.selected = false;

    const texKey = (type === 'worker' ? 'worker_' : 'warrior_') + team;
    this.sprite = scene.add.image(x, y, texKey).setDepth(10);
    this.hpBar = scene.add.graphics().setDepth(11);
    // selection indicator ring under the unit
    this.selRing = scene.add.circle(x, y, 13, 0x00ff00, 0)
      .setStrokeStyle(2, 0x00ff00).setVisible(false).setDepth(9);
    // gold nugget in the worker's hands while carrying
    if (type === 'worker') {
      this.goldBag = scene.add.circle(x, y, 5, COLOR_ORE, 1)
        .setStrokeStyle(1, 0x8a6d00, 1).setVisible(false).setDepth(11);
    }
  }

  get radius() { return this.type === 'worker' ? 9 : 11; }

  updateRing() {
    if (this.selRing) {
      this.selRing.setVisible(this.selected).setStrokeStyle(2, 0x00ff00);
    }
    if (this.goldBag) {
      const show = this.carrying > 0;
      this.goldBag.setVisible(show);
      if (show) {
        // nugget grows as the load fills up
        this.goldBag.setScale(0.7 + 0.5 * Math.min(1, this.carrying / CARRY));
      }
    }
  }

  update(dt) {
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.type === 'worker') this.updateWorker(dt);
    else this.updateWarrior(dt);
    this.drawHp();
  }

  distTo(o) { return Phaser.Math.Distance.Between(this.x, this.y, o.x, o.y); }

  // ---------- movement helpers ----------
  moveToward(x, y, dt, arriveDist = 4) {
    const d = Phaser.Math.Distance.Between(this.x, this.y, x, y);
    if (d <= arriveDist) return true;
    const step = Math.min(this.speed * dt, d);
    this.x += (x - this.x) / d * step;
    this.y += (y - this.y) / d * step;
    this.sprite.setPosition(this.x, this.y);
    if (this.selRing) this.selRing.setPosition(this.x, this.y);
    if (this.goldBag) this.goldBag.setPosition(this.x + this.radius, this.y - 2);
    return false;
  }

  // ---------- worker logic ----------
  updateWorker(dt) {
    const sc = this.scene;

    // 1. building something
    if (this.buildTarget) {
      const b = this.buildTarget;
      if (!b.alive) { this.buildTarget = null; }
      else {
        if (this.distTo(b) > b.size / 2 + 14) {
          this.moveToward(b.x, b.y, dt, b.size / 2 + 12);
        } else {
          sc.sfxBuild();
          b.addProgress(dt * 10); // work points per second
          if (b.isDone()) this.buildTarget = null;
        }
        return;
      }
    }

    // 2. move order (player command) overrides gathering
    if (this.orderPos) {
      const arrived = this.moveToward(this.orderPos.x, this.orderPos.y, dt, 8);
      if (arrived) { this.orderPos = null; this.gathering = null; }
      return;
    }

    // 3. carrying gold -> deliver to townhall (when full or no more ore)
    const noOreLeft = !this.scene.nearestOre(this.x, this.y);
    if (this.carrying >= CARRY || (this.carrying > 0 && noOreLeft)) {
      const th = sc.nearestBuilding(this, 'townhall', this.team);
      if (!th) { this.state = 'idle'; return; }
      if (this.distTo(th) > th.size / 2 + 10) {
        this.moveToward(th.x, th.y, dt, th.size / 2 + 8);
      } else {
        sc.addGold(this.team, this.carrying);
        this.carrying = 0;
        this.updateRing();
        SFX.coin();
      }
      return;
    }

    // 4. gathering: move to ore / mine
    let ore = this.gathering;
    if (!ore || !ore.alive || ore.amount <= 0) {
      ore = sc.nearestOre(this.x, this.y);
      this.gathering = ore;
    }
    if (!ore) { this.state = 'idle'; return; }

    if (this.distTo(ore) > ore.r + 12) {
      this.moveToward(ore.x, ore.y, dt, ore.r + 10);
    } else {
      // mining: integer gold — CARRY nuggets per trip (~2 seconds),
      // fractional progress is accumulated and paid out in whole units
      const rate = CARRY / 2;
      this.mineAcc += rate * dt;
      let want = Math.floor(this.mineAcc);
      if (want > 0) {
        const mine = Math.min(want, CARRY - this.carrying, Math.floor(ore.amount));
        if (mine > 0) {
          this.mineAcc -= mine;
          ore.amount -= mine;
          this.carrying += mine;
          this.updateRing();
          sc.sfxMine(ore.x, ore.y);
          ore.refresh();
        }
      }
      if (ore.amount <= 0) { sc.removeOre(ore); this.gathering = null; }
    }
  }

  // ---------- warrior logic ----------
  updateWarrior(dt) {
    const sc = this.scene;

    // acquire target if idle or attack-moving
    if (!this.target || !this.target.alive) {
      this.target = null;
      if (this.attackMove || this.state === 'idle' && !this.orderPos) {
        this.target = sc.findEnemyNear(this, this.attackMove ? 220 : 150);
      }
    }

    if (this.target) {
      const t = this.target;
      const tr = t.radius !== undefined ? t.radius : t.size / 2;
      if (this.distTo(t) > this.range + tr) {
        this.moveToward(t.x, t.y, dt, this.range + tr - 4);
      } else if (this.attackCooldown <= 0) {
        this.attackCooldown = 0.8;
        t.takeDamage(this.damage);
        this.scene.tweens.add({ targets: this.sprite, scale: 1.35, duration: 80, yoyo: true });
      }
      // if attack-moving and target died -> keep attack-moving to order pos
      if (!t.alive && this.attackMove) this.target = sc.findEnemyNear(this, 220);
      return;
    }

    // no target: follow move order
    if (this.orderPos) {
      const arrived = this.moveToward(this.orderPos.x, this.orderPos.y, dt, 8);
      if (arrived) { this.orderPos = null; this.attackMove = false; }
    }
  }

  takeDamage(dmg) {
    this.hp -= dmg;
    this.scene.spawnBlood(this.x, this.y);
    SFX.hit();
    if (this.hp <= 0) this.scene.removeUnit(this);
  }

  drawHp() {
    const g = this.scene.unitHpGfx;
    if (this.hp >= this.maxHp) return;
    const w = 22, ratio = Math.max(0, this.hp / this.maxHp);
    g.lineStyle(1, 0x000000).lineBetween(this.x - w / 2, this.y - this.radius - 8, this.x + w / 2, this.y - this.radius - 8);
    g.lineStyle(3, ratio > 0.5 ? 0x2ecc40 : 0xe67e22)
     .lineBetween(this.x - w / 2, this.y - this.radius - 8, this.x - w / 2 + w * ratio, this.y - this.radius - 8);
  }

  destroy() {
    this.sprite.destroy();
    if (this.selRing) this.selRing.destroy();
    if (this.goldBag) this.goldBag.destroy();
  }
}

class Building {
  constructor(scene, x, y, kind, team, done = true) {
    this.scene = scene;
    this.x = x; this.y = y;
    this.kind = kind; // 'townhall' | 'barracks' | 'wall' | 'tower'
    this.team = team;
    this.kindName = KIND_NAMES[kind];
    this.size = kind === 'townhall' ? 70 : kind === 'barracks' ? 56 : kind === 'wall' ? 44 : 48;
    // wall hp = 5 warriors (5*80), tower hp = 3 warriors (3*80)
    this.maxHp = kind === 'townhall' ? 500 : kind === 'barracks' ? 350 : kind === 'wall' ? 400 : 300;
    this.hp = this.maxHp;
    this.alive = true;
    this.shotCd = 0;
    this.buildWork = done ? BUILD_TIME[kind] : 0; // progress work points
    this.buildTotal = BUILD_TIME[kind];
    this.trainQueue = []; // {type, timeLeft}

    this.sprite = scene.add.image(x, y, 'bld_' + kind + '_' + team).setDepth(5);
    if (!done) this.sprite.setAlpha(0.55);
    this.label = scene.add.text(x, y, this.kindName, { fontSize: '11px', color: '#fff', fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(6);
    this.trainLabel = scene.add.text(x, y + this.size / 2 + 10, '', { fontSize: '10px', color: '#ffd700' })
      .setOrigin(0.5, 0).setDepth(6);
  }

  get radius() { return this.size / 2; }

  isDone() {
    if (this.buildWork < this.buildTotal) return false;
    this.sprite.setAlpha(1);
    this.label.setText(this.kindName);
    return true;
  }

  addProgress(wp) {
    this.buildWork = Math.min(this.buildTotal, this.buildWork + wp);
    const p = Math.floor(this.buildWork / this.buildTotal * 100);
    if (p < 100) this.label.setText(this.kindName + ' ' + p + '%');
    if (this.isDone()) {
      this.scene.onBuildingDone(this);
    }
  }

  isBuilt() { return this.buildWork >= this.buildTotal; }

  update(dt) {
    // tower attacks enemies from far away
    if (this.kind === 'tower' && this.isBuilt()) this.updateTower(dt);

    // training
    if (this.trainQueue.length > 0 && this.isBuilt()) {
      const item = this.trainQueue[0];
      item.timeLeft -= dt;
      this.trainLabel.setText('Обучение: ' + Math.ceil(item.timeLeft) + 'с');
      if (item.timeLeft <= 0) {
        this.trainQueue.shift();
        this.trainLabel.setText('');
        const off = this.size / 2 + 18;
        const u = this.scene.spawnUnit(this.team, item.type, this.x + off, this.y + off);
        // player's warriors head to the global rally point
        if (this.team === 0 && item.type === 'warrior' && this.scene.rallyPoint) {
          u.orderPos = { x: this.scene.rallyPoint.x, y: this.scene.rallyPoint.y };
        }
      }
    }
    // hp bar
    if (this.hp < this.maxHp) {
      const g = this.scene.buildHpGfx;
      const w = this.size, ratio = Math.max(0, this.hp / this.maxHp);
      const bx = this.x - w / 2, by = this.y - this.size / 2 - 8;
      g.lineStyle(1, 0x000000).lineBetween(bx, by, bx + w, by);
      g.lineStyle(3, 0x2ecc40).lineBetween(bx, by, bx + w * ratio, by);
    }
    // training queue dots above the building
    if (this.trainQueue.length > 0 && this.isBuilt()) {
      const g = this.scene.queueGfx;
      const n = this.trainQueue.length;
      const cy = this.y - this.size / 2 - 16;
      const startX = this.x - (n - 1) * 5;
      this.trainQueue.forEach((item, i) => {
        const cx = startX + i * 10;
        const color = item.type === 'worker' ? 0xffd700 : 0x9cc4ff;
        g.fillStyle(0x000000, 0.55);
        g.fillCircle(cx, cy, 5);
        if (i === 0 && item.total > 0) {
          // first dot = live progress ring
          const prog = Phaser.Math.Clamp(1 - item.timeLeft / item.total, 0, 1);
          if (prog > 0.02) {
            g.fillStyle(color, 1);
            g.slice(cx, cy, 4, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2, false, true).fillPath();
          }
        } else {
          g.fillStyle(color, 0.9);
          g.fillCircle(cx, cy, 3.5);
        }
        g.lineStyle(1, 0xffffff, 0.5);
        g.strokeCircle(cx, cy, 5);
      });
    }
  }

  updateTower(dt) {
    this.shotCd -= dt;
    if (this.shotCd > 0) return;
    const target = this.scene.findEnemyNear(this, TOWER_RANGE);
    if (target) {
      this.shotCd = TOWER_CD;
      this.scene.showShot(this.x, this.y - this.size / 2, target.x, target.y);
      target.takeDamage(TOWER_DAMAGE);
    }
  }

  train(type, time) {
    this.trainQueue.push({ type, timeLeft: time, total: time });
  }

  takeDamage(dmg) {
    this.hp -= dmg;
    if (this.hp <= 0) this.scene.removeBuilding(this);
  }

  destroy() {
    this.sprite.destroy();
    this.label.destroy();
    this.trainLabel.destroy();
  }
}

class Ore {
  constructor(scene, x, y, capacity, big) {
    this.scene = scene;
    this.x = x; this.y = y;
    this.capacity = capacity || ORE_CAPACITY;
    this.amount = this.capacity;
    this.r = big ? 22 : 14;
    this.alive = true;
    this.sprite = scene.add.circle(x, y, this.r, big ? 0xffc21e : COLOR_ORE)
      .setStrokeStyle(big ? 3 : 2, big ? 0x7a5c00 : 0x8a6d00).setDepth(3);
    this.text = scene.add.text(x, y, String(this.amount), {
      fontSize: big ? '13px' : '10px', color: '#5a4500', fontStyle: 'bold'
    }).setOrigin(0.5).setDepth(4);
  }
  refresh() {
    this.text.setText(String(Math.max(0, this.amount)));
    const s = 0.5 + 0.5 * (this.amount / this.capacity);
    this.sprite.setScale(s).setStrokeStyle(this.r > 20 ? 3 : 2, this.r > 20 ? 0x7a5c00 : 0x8a6d00);
  }
  destroy() { this.sprite.destroy(); this.text.destroy(); }
}

function makeTreeTexture(scene) {
  const g = scene.add.graphics();
  g.fillStyle(0x5a3d20);
  g.fillRect(10, 15, 4, 9);          // trunk
  g.fillStyle(0x2d5f2d);
  g.fillCircle(12, 10, 9);           // canopy
  g.fillStyle(0x3a743a);
  g.fillCircle(8, 12, 5);
  g.fillCircle(16, 12, 5);
  g.fillCircle(12, 5, 5);
  g.generateTexture('tree', 24, 26);
  g.destroy();
}

// ---------------- Main Scene ----------------
class GameScene extends Phaser.Scene {
  constructor() { super('game'); }

  create() {
    // generate unit & building textures (people / houses) for both teams
    for (const team of [0, 1]) {
      makePersonTexture(this, 'worker_' + team, team, 'worker');
      makePersonTexture(this, 'warrior_' + team, team, 'warrior');
      makeHouseTexture(this, 'bld_townhall_' + team, team, 'townhall');
      makeHouseTexture(this, 'bld_barracks_' + team, team, 'barracks');
      makeWallTexture(this, 'bld_wall_' + team, team);
      makeTowerTexture(this, 'bld_tower_' + team, team);
    }

    // blood / spark textures
    let g = this.add.graphics();
    g.fillStyle(0xc01010); g.fillCircle(3, 3, 3);
    g.generateTexture('blood', 6, 6); g.clear();
    g.fillStyle(0xffe066); g.fillCircle(2, 2, 2);
    g.generateTexture('spark', 4, 4); g.clear();
    // bloodstain: irregular dark-red blob
    g.fillStyle(0x6e0d0d, 0.85);
    g.fillCircle(12, 12, 9);
    g.fillCircle(6, 15, 5);
    g.fillCircle(18, 8, 5);
    g.fillCircle(15, 18, 4);
    g.fillCircle(8, 6, 4);
    g.generateTexture('bloodstain', 24, 24);
    g.destroy();

    // particle emitters
    this.bloodEmitter = this.add.particles(0, 0, 'blood', {
      speed: { min: 30, max: 110 }, angle: { min: 0, max: 360 },
      lifespan: { min: 250, max: 450 },
      scale: { start: 1.2, end: 0.2 }, alpha: { start: 1, end: 0.4 },
      quantity: 6, emitting: false
    }).setDepth(9);
    this.sparkEmitter = this.add.particles(0, 0, 'spark', {
      speed: { min: 20, max: 90 }, angle: { min: 200, max: 340 },
      gravityY: 150, lifespan: { min: 300, max: 600 },
      scale: { start: 1, end: 0 }, alpha: { start: 1, end: 0.2 },
      quantity: 3, emitting: false
    }).setDepth(4);
    this.stains = []; // persistent blood trails on the ground

    this.gold = [20, 20]; // player starts with 20
    this.units = [];
    this.buildings = [];
    this.ores = [];
    this.selectedUnits = [];
    this.gameOver = false;
    this.rallyPoint = null;  // global rally point for player's warriors
    this.rallyMode = false;
    this.rallyGfx = null;
    this.rallyFlag = null;
    this.marauderWave = false;   // marauder wave in progress?
    this.turpchanWave = false;   // turpchan war wave in progress?

    // graphics layers
    this.selBoxGfx = this.add.graphics().setDepth(50);
    this.unitHpGfx = this.add.graphics().setDepth(11);
    this.buildHpGfx = this.add.graphics().setDepth(6);
    this.queueGfx = this.add.graphics().setDepth(7);
    this.markerGfx = this.add.graphics().setDepth(4);
    this.shotGfx = this.add.graphics().setDepth(8);
    this.shots = []; // active tower shot lines {x1,y1,x2,y2,t}

    this.input.mouse.disableContextMenu();

    // --- world gen ---
    this.add.rectangle(WORLD_W / 2, WORLD_H / 2, WORLD_W, WORLD_H, 0x3d7a3d);
    // decorative grass patches
    const deco = this.add.graphics().setDepth(0);
    this.decoSpots = [];
    for (let i = 0; i < 250; i++) {
      const dx = Phaser.Math.Between(0, WORLD_W);
      const dy = Phaser.Math.Between(0, WORLD_H);
      const dr = Phaser.Math.Between(4, 12);
      this.decoSpots.push({ x: dx, y: dy, r: dr });
      deco.fillStyle(0x356c35, 0.6);
      deco.fillCircle(dx, dy, dr);
    }
    deco.lineStyle(4, 0x2a522a).strokeRect(0, 0, WORLD_W, WORLD_H);

    // our townhall on the left — no enemy base, waves come along the road
    const py = Phaser.Math.Between(300, WORLD_H - 300);
    this.playerTH = new Building(this, Phaser.Math.Between(250, 550), py, 'townhall', 0);
    this.buildings.push(this.playerTH);
    this.onBuildingDone(this.playerTH);

    // player starts with 2 workers
    this.spawnUnit(0, 'worker', this.playerTH.x + 60, this.playerTH.y + 40);
    this.spawnUnit(0, 'worker', this.playerTH.x + 60, this.playerTH.y - 40);

    // road: a winding dirt path from the east edge of the map to the townhall
    this.roadStart = { x: WORLD_W - 25, y: WORLD_H / 2 };
    const p0 = this.roadStart;
    const p2 = { x: this.playerTH.x, y: this.playerTH.y };
    const p1 = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 + Phaser.Math.Between(-220, 220) };
    const roadPts = [];
    for (let t = 0; t <= 1.001; t += 0.02) {
      roadPts.push(new Phaser.Geom.Point(
        (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
        (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y));
    }
    this.roadPts = roadPts;
    const road = this.add.graphics().setDepth(0);
    road.lineStyle(34, 0x6b543c, 1); road.strokePoints(roadPts, false, false);
    road.lineStyle(24, 0x8a7050, 1); road.strokePoints(roadPts, false, false);

    // forests: clusters of trees (decorative), kept off the road & townhall
    makeTreeTexture(this);
    const nearRoad = (x, y) => this.roadPts.some(p => Phaser.Math.Distance.Between(x, y, p.x, p.y) < 45);
    let clusters = 0, cg = 0;
    while (clusters < 7 && cg++ < 300) {
      const cx = Phaser.Math.Between(150, WORLD_W - 150);
      const cy = Phaser.Math.Between(150, WORLD_H - 150);
      if (Phaser.Math.Distance.Between(cx, cy, this.playerTH.x, this.playerTH.y) < 300) continue;
      clusters++;
      const n = Phaser.Math.Between(8, 14);
      for (let i = 0; i < n; i++) {
        const x = cx + Phaser.Math.Between(-110, 110);
        const y = cy + Phaser.Math.Between(-110, 110);
        if (x < 20 || x > WORLD_W - 20 || y < 20 || y > WORLD_H - 20) continue;
        if (nearRoad(x, y)) continue;
        if (Phaser.Math.Distance.Between(x, y, this.playerTH.x, this.playerTH.y) < 130) continue;
        this.add.image(x, y, 'tree').setDepth(2).setScale(Phaser.Math.FloatBetween(0.9, 1.5));
      }
    }

    // scatter ores randomly (avoid townhall)
    let placed = 0, guard = 0;
    while (placed < 22 && guard++ < 500) {
      const x = Phaser.Math.Between(100, WORLD_W - 100);
      const y = Phaser.Math.Between(100, WORLD_H - 100);
      if (Phaser.Math.Distance.Between(x, y, this.playerTH.x, this.playerTH.y) < 200) continue;
      if (this.ores.some(o => Phaser.Math.Distance.Between(x, y, o.x, o.y) < 90)) continue;
      this.ores.push(new Ore(this, x, y));
      placed++;
    }

    // rich gold veins — 1000 gold each (big bright deposits)
    let veins = 0; guard = 0;
    while (veins < 3 && guard++ < 500) {
      let x, y;
      if (veins === 0) {
        // first vein always spawns near the player's base
        x = this.playerTH.x + 270 + Phaser.Math.Between(0, 130);
        y = this.playerTH.y + Phaser.Math.Between(-150, 150);
      } else {
        x = Phaser.Math.Between(150, WORLD_W - 150);
        y = Phaser.Math.Between(150, WORLD_H - 150);
      }
      if (x < 100 || x > WORLD_W - 100 || y < 100 || y > WORLD_H - 100) continue;
      if (veins !== 0 && Phaser.Math.Distance.Between(x, y, this.playerTH.x, this.playerTH.y) < 260) continue;
      if (this.ores.some(o => Phaser.Math.Distance.Between(x, y, o.x, o.y) < 120)) continue;
      if (nearRoad(x, y)) continue;
      this.ores.push(new Ore(this, x, y, 1000, true));
      veins++;
    }

    // camera
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    this.cameras.main.setBackgroundColor('#1a1a1a');
    this.cameras.main.centerOn(this.playerTH.x, this.playerTH.y);
    this.cursors = this.input.keyboard.createCursorKeys();

    // --- input state ---
    this.dragStart = null;      // selection box start (LMB drag)
    this.attackModeArmed = false; // after pressing A
    this.placeMode = null;      // 'townhall' | 'barracks'

    this.setupInput();
    this.setupUI();
    this.setupMinimap();

    // --- story timeline ---
    // starts after the player's first click once audio is actually working
    // (AudioContext unlocked — independent of music on/off)
    this.storyWaiter = this.time.addEvent({
      delay: 400, loop: true,
      callback: () => {
        if (this.storyStarted) return;
        if (!SFX.ctx || SFX.ctx.state !== 'running') return;
        this.storyStarted = true;
        this.storyWaiter.remove();
        this.time.delayedCall(600, () => this.announce('☀️ Вот она мирная жизнь!', 5000, 'harp'));
        this.time.delayedCall(6000, () => this.announce('🌫️ Надолго ли это...', 5000, 'mystery'));
        this.time.delayedCall(56000, () => {
          this.announce('⚠️ Через 10 секунд к нам прибудут мародёры!', 9500);
          this.setWaveTimer('мародёры', 10);
          this.time.delayedCall(10000, () => this.spawnWave('marauders'));
        });
      }
    });

    // A key
    this.input.keyboard.on('keydown-A', () => {
      if (this.selectedUnits.length) {
        this.attackModeArmed = true;
        this.hintText.setText('Режим АТАКИ: кликните ЛКМ — юниты атакуут всех противников на пути (ESC — отмена)');
      }
    });
    this.input.keyboard.on('keydown-ESC', () => {
      this.attackModeArmed = false;
      this.placeMode = null;
      this.rallyMode = false;
      this.hintText.setText('');
    });
  }

  // ================= UI =================
  // styled button preset: rounded rect with border + hover glow
  makeButton(cx, label, w, cb) {
    const h = 30, cy = 22;
    const g = this.add.graphics().setScrollFactor(0).setDepth(101);
    const draw = (fill, stroke) => {
      g.clear();
      g.fillStyle(fill, 1);
      g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 9);
      g.lineStyle(2, stroke, 1);
      g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 9);
    };
    draw(0x1d3a5f, 0x6fa8e8);
    const txt = this.add.text(cx, cy, label, {
      fontSize: '13px', color: '#dce9ff', fontFamily: 'Arial'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(102).setInteractive({ useHandCursor: true });
    txt.on('pointerover', () => draw(0x2c517f, 0x9cc4ff));
    txt.on('pointerout', () => draw(0x1d3a5f, 0x6fa8e8));
    txt.on('pointerdown', () => cb(txt));
    return { txt, cx };
  }

  // shake the button + deny buzz when the player can't afford it
  shakeButton(btn) {
    SFX.deny();
    this.tweens.add({
      targets: btn.txt, x: btn.cx + 7,
      duration: 45, yoyo: true, repeat: 3,
      onComplete: () => { btn.txt.x = btn.cx; }
    });
  }

  setupUI() {
    const panel = this.add.graphics().setScrollFactor(0).setDepth(100);
    panel.fillStyle(0x101c30, 0.92);
    panel.fillRect(0, 0, this.scale.width, 44);
    panel.lineStyle(2, 0x6fa8e8, 1);
    panel.lineBetween(0, 44, this.scale.width, 44);
    this.goldText = this.add.text(12, 12, '', { fontSize: '16px', color: '#ffd700', fontStyle: 'bold' })
      .setScrollFactor(0).setDepth(101);

    this.btnWorker = this.makeButton(165, '👷 Рабочий (' + COST.worker + 'з)', 120, () => this.queueTrain('townhall', 'worker', COST.worker, 4));
    this.btnWarrior = this.makeButton(295, '⚔ Мечник (' + COST.warrior + 'з)', 115, () => this.queueTrain('barracks', 'warrior', COST.warrior, 6));
    this.btnBuildTH = this.makeButton(440, '🏰 Ратуша (' + BUILD_COST.townhall + 'з)', 135, () => this.startPlace('townhall'));
    this.btnBuildBarracks = this.makeButton(585, '🛡 Казарма (' + BUILD_COST.barracks + 'з)', 130, () => this.startPlace('barracks'));
    this.btnBuildTower = this.makeButton(720, '🗼 Башня (' + BUILD_COST.tower + 'з)', 125, () => this.startPlace('tower'));
    this.btnRally = this.makeButton(860, '📍 Точка сбора', 130, () => this.startRally());

    this.hintText = this.add.text(this.scale.width / 2, this.scale.height - 30, '', {
      fontSize: '14px', color: '#ffff88', backgroundColor: '#00000099', padding: { x: 8, y: 4 }
    }).setOrigin(0.5).setScrollFactor(0).setDepth(101);

    this.selText = this.add.text(this.scale.width - 12, 12, '', { fontSize: '14px', color: '#aee' })
      .setOrigin(1, 0).setScrollFactor(0).setDepth(101);

    // wave countdown timer (under the top panel, centered)
    this.timerText = this.add.text(this.scale.width / 2, 50, '', {
      fontSize: '17px', color: '#ffb3b3', backgroundColor: '#000000aa',
      padding: { x: 10, y: 4 }, fontStyle: 'bold'
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(101).setVisible(false);

    // music on/off toggle (bottom-left corner, away from the minimap)
    this.btnMusic = this.add.text(12, this.scale.height - 12, '🔊', { fontSize: '22px' })
      .setOrigin(0, 1).setScrollFactor(0).setDepth(101).setInteractive({ useHandCursor: true });
    this.btnMusic.on('pointerdown', () => {
      SFX.ensure();
      if (Music.playing) {
        Music.stop();
        Music.userOff = true;
      } else {
        Music.userOff = false;
        Music.start();
      }
      this.btnMusic.setText(Music.playing ? '🔊' : '🔇');
    });

    this.updateUI();
  }

  updateUI() {
    this.goldText.setText('💰 ' + Math.floor(this.gold[0]));
    const w = this.selectedUnits.filter(u => u.type === 'worker').length;
    const a = this.selectedUnits.filter(u => u.type === 'warrior').length;
    this.selText.setText(this.selectedUnits.length ? `Выделено: ${this.selectedUnits.length} (👷${w} ⚔${a})` : '');
  }

  // ================= Input =================
  setupInput() {
    this.input.mouse.disableContextMenu();
    this.input.on('pointerdown', (pointer) => {
      SFX.ensure(); // browsers require a user gesture before audio can start
      Music.start(); // start background music on first interaction
      if (this.gameOver) return;
      if (pointer.y < 44) return; // UI panel — don't process world clicks
      if (this.btnMusic && this.input.hitTestPointer(pointer).includes(this.btnMusic)) return; // music toggle
      // minimap: click/drag moves the camera
      if (this.isMinimapPointer(pointer)) {
        this.mmDrag = true;
        this.minimapJump(pointer);
        return;
      }
      // right click = move order
      if (pointer.rightButtonDown()) {
        this.orderMove(pointer.worldX, pointer.worldY);
        return;
      }
      if (!pointer.leftButtonDown()) return;
      const wx = pointer.worldX, wy = pointer.worldY;

      if (this.attackModeArmed) {
        this.orderAttackMove(wx, wy);
        this.attackModeArmed = false;
        this.hintText.setText('');
        return;
      }
      if (this.rallyMode) {
        this.setRallyPoint(wx, wy);
        return;
      }
      if (this.placeMode) {
        this.tryPlaceBuilding(wx, wy);
        return;
      }
      // plain LMB press: start box selection (a click without drag = single select)
      this.dragStart = { x: wx, y: wy };
    });

    this.input.on('pointermove', (pointer) => {
      if (this.mmDrag) { this.minimapJump(pointer); return; }
      if (!this.dragStart) return;
      const x = Math.min(this.dragStart.x, pointer.worldX);
      const y = Math.min(this.dragStart.y, pointer.worldY);
      const w = Math.abs(pointer.worldX - this.dragStart.x);
      const h = Math.abs(pointer.worldY - this.dragStart.y);
      this.selBoxGfx.clear();
      this.selBoxGfx.lineStyle(2, 0x00ff00).strokeRect(x, y, w, h);
      this.selBoxGfx.fillStyle(0x00ff00, 0.1).fillRect(x, y, w, h);
    });

    this.input.on('pointerup', (pointer) => {
      if (this.mmDrag) { this.mmDrag = false; return; }
      if (this.dragStart) {
        const dx = Math.abs(pointer.worldX - this.dragStart.x);
        const dy = Math.abs(pointer.worldY - this.dragStart.y);
        if (dx < 8 && dy < 8) {
          // plain click (no drag): select unit under cursor, or deselect
          const u = this.unitAt(this.dragStart.x, this.dragStart.y, 0);
          this.selectUnits(u ? [u] : [], false);
        } else {
          // box selection
          const x1 = Math.min(this.dragStart.x, pointer.worldX);
          const y1 = Math.min(this.dragStart.y, pointer.worldY);
          const x2 = Math.max(this.dragStart.x, pointer.worldX);
          const y2 = Math.max(this.dragStart.y, pointer.worldY);
          const picked = this.units.filter(u =>
            u.team === 0 && u.x >= x1 && u.x <= x2 && u.y >= y1 && u.y <= y2);
          this.selectUnits(picked, true);
        }
        this.dragStart = null;
        this.selBoxGfx.clear();
      }
    });
  }

  // ================= Minimap =================
  setupMinimap() {
    this.mmW = 220;
    this.mmH = Math.round(WORLD_H * this.mmW / WORLD_W);
    this.mmScale = this.mmW / WORLD_W;
    this.mmX = this.scale.width - this.mmW - 8;
    this.mmY = this.scale.height - this.mmH - 8;
    this.mmDrag = false;

    // static base: terrain + grass patches
    const base = this.add.graphics().setScrollFactor(0).setDepth(100);
    base.fillStyle(0x2c5a2c, 1).fillRect(this.mmX, this.mmY, this.mmW, this.mmH);
    for (const d of (this.decoSpots || [])) {
      base.fillStyle(0x356c35, 0.7);
      base.fillCircle(this.mmX + d.x * this.mmScale, this.mmY + d.y * this.mmScale, Math.max(1, d.r * this.mmScale));
    }
    base.lineStyle(2, 0x0a0a0a, 1).strokeRect(this.mmX - 1, this.mmY - 1, this.mmW + 2, this.mmH + 2);

    // dynamic layer (ore / units / buildings / camera rect) — redrawn every frame
    this.mmDyn = this.add.graphics().setScrollFactor(0).setDepth(101);
  }

  isMinimapPointer(pointer) {
    return pointer.x >= this.mmX && pointer.x <= this.mmX + this.mmW &&
           pointer.y >= this.mmY && pointer.y <= this.mmY + this.mmH;
  }

  minimapJump(pointer) {
    const wx = (pointer.x - this.mmX) / this.mmScale;
    const wy = (pointer.y - this.mmY) / this.mmScale;
    this.cameras.main.centerOn(
      Phaser.Math.Clamp(wx, 0, WORLD_W),
      Phaser.Math.Clamp(wy, 0, WORLD_H));
  }

  updateMinimap() {
    if (!this.mmDyn) return;
    const g = this.mmDyn;
    const s = this.mmScale;
    g.clear();
    // ore
    g.fillStyle(COLOR_ORE, 1);
    for (const o of this.ores) {
      const sz = o.capacity >= 1000 ? 6 : 3; // rich veins look bigger
      g.fillRect(this.mmX + o.x * s - sz / 2, this.mmY + o.y * s - sz / 2, sz, sz);
    }
    // buildings
    for (const b of this.buildings) {
      g.fillStyle(b.team === 0 ? COLOR_PLAYER : COLOR_ENEMY, 1);
      const sz = b.kind === 'townhall' ? 6 : 4;
      g.fillRect(this.mmX + b.x * s - sz / 2, this.mmY + b.y * s - sz / 2, sz, sz);
    }
    // units
    for (const u of this.units) {
      g.fillStyle(u.team === 0 ? 0x9cc4ff : 0xff9c9c, 1);
      g.fillRect(this.mmX + u.x * s - 1, this.mmY + u.y * s - 1, 2, 2);
    }
    // current viewport rectangle
    const cam = this.cameras.main;
    g.lineStyle(1, 0xffffff, 0.9)
      .strokeRect(this.mmX + cam.scrollX * s, this.mmY + cam.scrollY * s, cam.width * s, cam.height * s);
  }

  unitAt(x, y, team) {
    let best = null, bd = 18;
    for (const u of this.units) {
      if (u.team !== team) continue;
      const d = Phaser.Math.Distance.Between(x, y, u.x, u.y);
      if (d < bd + u.radius) { bd = d; best = u; }
    }
    return best;
  }

  selectUnits(list, addHint) {
    for (const u of this.units) {
      u.selected = false;
      u.updateRing();
    }
    this.selectedUnits = list;
    for (const u of list) {
      u.selected = true;
      u.updateRing();
    }
    this.updateUI();
  }

  orderMove(x, y) {
    if (!this.selectedUnits.length) return;
    // spread formation
    const n = this.selectedUnits.length;
    this.selectedUnits.forEach((u, i) => {
      const ang = (i / n) * Math.PI * 2;
      const rr = n > 1 ? 20 : 0;
      u.orderPos = { x: x + Math.cos(ang) * rr, y: y + Math.sin(ang) * rr };
      u.attackMove = false;
      u.target = null;
    });
    this.showMarker(x, y, 0x00ff00);
  }

  orderAttackMove(x, y) {
    if (!this.selectedUnits.length) return;
    for (const u of this.selectedUnits) {
      if (u.type !== 'warrior') continue;
      u.attackMove = true;
      u.orderPos = { x, y };
      u.target = null;
    }
    this.showMarker(x, y, 0xff3030);
  }

  showShot(x1, y1, x2, y2) {
    this.shots.push({ x1, y1, x2, y2, t: 0.15 });
  }

  showMarker(x, y, color) {
    this.markerGfx.clear();
    this.markerGfx.lineStyle(2, color).strokeCircle(x, y, 12);
    this.markerGfx.lineBetween(x - 6, y, x + 6, y);
    this.markerGfx.lineBetween(x, y - 6, x, y + 6);
    this.time.delayedCall(600, () => this.markerGfx.clear());
  }

  // ================= Economy / production =================
  addGold(team, amt) {
    this.gold[team] += amt;
    this.updateUI();
  }

  spendGold(team, amt) {
    if (this.gold[team] < amt) return false;
    this.gold[team] -= amt;
    this.updateUI();
    return true;
  }

  queueTrain(buildingKind, unitType, cost, time) {
    if (this.gameOver) return;
    const options = this.buildings.filter(b =>
      b.team === 0 && b.kind === buildingKind && b.isBuilt() && b.alive);
    if (!options.length) {
      this.hintText.setText('Нужна построенная: ' + KIND_NAMES[buildingKind]);
      return;
    }
    if (!this.spendGold(0, cost)) {
      this.hintText.setText('Не хватает золота!');
      this.shakeButton(unitType === 'worker' ? this.btnWorker : this.btnWarrior);
      return;
    }
    // train in the building with the shortest queue -> ALL buildings work in parallel
    const b = options.reduce((a, c) => a.trainQueue.length <= c.trainQueue.length ? a : c);
    b.train(unitType, time);
  }

  spawnUnit(team, type, x, y) {
    const u = new Unit(this, x, y, type, team);
    this.units.push(u);
    return u;
  }

  // ================= Rally point =================
  startRally() {
    if (this.gameOver) return;
    this.rallyMode = true;
    this.hintText.setText('Кликните ЛКМ — все обученные мечники будут выходить к этой точке (ESC — отмена)');
  }

  setRallyPoint(x, y) {
    this.rallyPoint = { x, y };
    this.rallyMode = false;
    this.hintText.setText('');
    // draw flag marker
    if (this.rallyGfx) this.rallyGfx.destroy();
    if (this.rallyFlag) this.rallyFlag.destroy();
    this.rallyGfx = this.add.graphics().setDepth(4);
    this.rallyGfx.lineStyle(2, 0xffe066, 0.9).strokeCircle(x, y, 16);
    this.rallyGfx.lineStyle(1, 0xffe066, 0.5).lineBetween(x - 24, y, x + 24, y);
    this.rallyGfx.lineStyle(1, 0xffe066, 0.5).lineBetween(x, y - 24, x, y + 24);
    this.rallyFlag = this.add.text(x, y - 26, '🚩', { fontSize: '18px' }).setOrigin(0.5).setDepth(6);
  }

  // ================= Building placement =================
  startPlace(kind) {
    if (this.gameOver) return;
    const workers = this.selectedUnits.filter(u => u.type === 'worker');
    if (!workers.length) {
      this.hintText.setText('Сначала выделите рабочих (рамкой), потом кнопку здания');
      return;
    }
    if (!this.spendGold(0, BUILD_COST[kind])) {
      this.hintText.setText('Не хватает золота!');
      this.shakeButton(kind === 'townhall' ? this.btnBuildTH : kind === 'barracks' ? this.btnBuildBarracks : this.btnBuildTower);
      return;
    }
    this.placeMode = kind;
    this.hintText.setText('Кликните ЛКМ на карте, чтобы построить: ' + KIND_NAMES[kind] + ' (ESC — отмена)');
  }

  tryPlaceBuilding(x, y) {
    const kind = this.placeMode;
    const ok = !this.buildings.some(b =>
      Phaser.Math.Distance.Between(x, y, b.x, b.y) < b.size / 2 + 50);
    if (!ok) {
      this.hintText.setText('Слишком близко к другим зданиям! Деньги возвращены.');
      this.gold[0] += BUILD_COST[kind];
      this.updateUI();
    } else {
      const b = new Building(this, x, y, kind, 0, false);
      this.buildings.push(b);
      // assigned selected workers build it
      const builders = this.selectedUnits.filter(u => u.type === 'worker');
      for (const w of builders) w.buildTarget = b;
      this.hintText.setText('');
    }
    this.placeMode = null;
  }

  onBuildingDone(b) {
    // reserved for future events
  }

  // ================= Story / waves =================
  // big banner announcement at the top-center of the screen
  announce(text, dur = 5000, snd = 'bell') {
    if (SFX[snd]) SFX[snd]();
    if (this.banner) { this.banner.destroy(); this.banner = null; }
    this.banner = this.add.text(this.scale.width / 2, 90, text, {
      fontSize: '24px', color: '#ffe9a8', backgroundColor: '#000000cc',
      padding: { x: 16, y: 10 }, fontStyle: 'bold', align: 'center',
      wordWrap: { width: this.scale.width - 120 }
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(150).setAlpha(0);
    this.tweens.add({ targets: this.banner, alpha: 1, duration: 400 });
    this.tweens.add({
      targets: this.banner, alpha: 0, delay: dur, duration: 700,
      onComplete: () => { if (this.banner) { this.banner.destroy(); this.banner = null; } }
    });
  }

  // start/refresh the on-screen countdown to an incoming wave
  setWaveTimer(label, secs) {
    this.waveTimer = { label, until: this.time.now + secs * 1000 };
  }

  updateWaveTimer() {
    if (!this.timerText) return;
    if (!this.waveTimer || this.gameOver) {
      this.timerText.setVisible(false);
      return;
    }
    const left = Math.ceil((this.waveTimer.until - this.time.now) / 1000);
    if (left > 0) {
      this.timerText.setVisible(true)
        .setText('⏳ До атаки (' + this.waveTimer.label + '): ' + left + ' с');
    } else {
      this.timerText.setVisible(false);
      this.waveTimer = null;
    }
  }

  spawnWave(kind) {
    this.waveTimer = null;
    if (this.gameOver || !this.playerTH || !this.playerTH.alive) return;
    const th = this.playerTH;
    const sendToBase = (u) => {
      u.attackMove = true;
      u.target = null;
      u.orderPos = { x: th.x, y: th.y };
    };
    if (kind === 'marauders') {
      this.marauderWave = true;
      for (let i = 0; i < 3; i++) {
        const u = this.spawnUnit(1, 'warrior',
          this.roadStart.x - Phaser.Math.Between(0, 30),
          this.roadStart.y + (i - 1) * 34);
        sendToBase(u);
      }
      this.announce('⚔️ Мародёры идут по дороге! Отбивайтесь!', 4000);
    } else if (kind === 'turpchaks') {
      this.turpchanWave = true;
      // two squads of 20 swordsmen: one along the road (east), one from the north edge
      for (let i = 0; i < 20; i++) {
        const row = Math.floor(i / 5), col = i % 5;
        sendToBase(this.spawnUnit(1, 'warrior',
          this.roadStart.x - 10 - row * 36,
          this.roadStart.y + (col - 2) * 36));
        sendToBase(this.spawnUnit(1, 'warrior',
          WORLD_W / 2 + (col - 2) * 36,
          25 + row * 36));
      }
      this.announce('⚔️ Войска Турчаков атакуют! Отряды идут с севера и по дороге!', 5000);
    }
  }

  checkWaves() {
    if (this.gameOver) return;
    const enemiesLeft = this.units.some(u => u.team === 1);
    if (this.marauderWave && !enemiesLeft) {
      this.marauderWave = false;
      this.announce('🎉 Мародёры разбиты! База в безопасности — развивайся дальше.', 6000);
      this.time.delayedCall(120000, () => {
        if (this.gameOver) return;
        this.announce('⚔️ К нам идут войска Турчаков, кажется нам объявлена война. Готовность 120 секунд!', 119000);
        this.setWaveTimer('Турчаки', 120);
        this.time.delayedCall(120000, () => this.spawnWave('turpchaks'));
      });
    }
    if (this.turpchanWave && !enemiesLeft && this.playerTH && this.playerTH.alive) {
      this.turpchanWave = false;
      this.endGame('Победа! 🎉 Войска Турчаков разбиты — за мир!', true);
    }
  }

  // ================= Ore helpers =================
  nearestOre(x, y) {
    let best = null, bd = Infinity;
    for (const o of this.ores) {
      if (!o.alive || o.amount <= 0) continue;
      const d = Phaser.Math.Distance.Between(x, y, o.x, o.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  removeOre(o) {
    o.alive = false;
    o.destroy();
    this.ores = this.ores.filter(x => x !== o);
  }

  nearestBuilding(unit, kind, team) {
    let best = null, bd = Infinity;
    for (const b of this.buildings) {
      if (b.team !== team || b.kind !== kind || !b.alive || !b.isBuilt()) continue;
      const d = Phaser.Math.Distance.Between(unit.x, unit.y, b.x, b.y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  findEnemyNear(unit, range) {
    // prefer units, then buildings
    let best = null, bd = range;
    for (const u of this.units) {
      if (u.team === unit.team) continue;
      const d = Phaser.Math.Distance.Between(unit.x, unit.y, u.x, u.y);
      if (d < bd) { bd = d; best = u; }
    }
    if (best) return best;
    bd = range + 20;
    for (const b of this.buildings) {
      if (b.team === unit.team || !b.alive) continue;
      const d = Phaser.Math.Distance.Between(unit.x, unit.y, b.x, b.y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // ================= Unit collision =================
  resolveCollisions() {
    const us = this.units;
    for (let i = 0; i < us.length; i++) {
      for (let j = i + 1; j < us.length; j++) {
        const a = us[i], b = us[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const minD = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.0001 && d2 < minD * minD) {
          const d = Math.sqrt(d2);
          const push = (minD - d) / 2;
          const nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          a.sprite.setPosition(a.x, a.y);
          b.sprite.setPosition(b.x, b.y);
          if (a.selRing) a.selRing.setPosition(a.x, a.y);
          if (b.selRing) b.selRing.setPosition(b.x, b.y);
        }
      }
    }
  }

  updateShots(dt) {
    this.shotGfx.clear();
    for (const s of this.shots) {
      s.t -= dt;
      this.shotGfx.lineStyle(2, 0xffe066, Math.max(0.15, s.t / 0.15))
        .lineBetween(s.x1, s.y1, s.x2, s.y2);
    }
    this.shots = this.shots.filter(s => s.t > 0);
  }

  // ================= Removal / game over =================
  removeUnit(u) {
    u.alive = false;
    this.bloodStain(u.x, u.y);
    SFX.death();
    u.destroy();
    this.units = this.units.filter(x => x !== u);
    this.selectedUnits = this.selectedUnits.filter(x => x !== u);
    this.updateUI();
  }

  // blood splash on every hit
  spawnBlood(x, y) {
    if (this.bloodEmitter) this.bloodEmitter.explode(5, x, y);
  }

  // dark blood trail left on the ground after a death
  bloodStain(x, y) {
    if (!this.stains) return;
    const s = this.add.image(x, y, 'bloodstain').setDepth(1).setAlpha(0.8);
    s.setAngle(Phaser.Math.Between(0, 360));
    s.setScale(Phaser.Math.FloatBetween(0.8, 1.7));
    this.stains.push(s);
    if (this.stains.length > 40) { // don't clutter the map
      this.stains[0].destroy();
      this.stains.shift();
    }
  }

  // throttled construction hammer sound
  sfxBuild() {
    const now = this.time.now;
    if (now - (this._lastBuildSfx || 0) > 350) {
      this._lastBuildSfx = now;
      SFX.build();
    }
  }

  // throttled pickaxe sound + gold sparks at the ore
  sfxMine(x, y) {
    const now = this.time.now;
    if (now - (this._lastMineSfx || 0) > 280) {
      this._lastMineSfx = now;
      SFX.mine();
      if (this.sparkEmitter) this.sparkEmitter.explode(3, x, y);
    }
  }

  removeBuilding(b) {
    b.alive = false;
    SFX.boom();
    b.destroy();
    this.buildings = this.buildings.filter(x => x !== b);
    if (b.kind === 'townhall' && b.team === 0) {
      this.endGame('Поражение 😢 Ратуша уничтожена!', false);
    }
  }

  endGame(msg, victory) {
    if (this.gameOver) return;
    this.gameOver = true;
    Music.stop();
    if (victory) Music.victory();
    else Music.defeat();
    this.add.rectangle(this.scale.width / 2, this.scale.height / 2, this.scale.width, 120, 0x000000, 0.8)
      .setScrollFactor(0).setDepth(200);
    this.add.text(this.scale.width / 2, this.scale.height / 2, msg, {
      fontSize: '32px', color: '#ffd700', fontStyle: 'bold'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(201);
    this.add.text(this.scale.width / 2, this.scale.height / 2 + 45, 'Обновите страницу, чтобы сыграть снова', {
      fontSize: '16px', color: '#aaa'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(201);
  }

  // ================= Main loop =================
  update(time, delta) {
    if (this.gameOver) return;
    const dt = delta / 1000;

    // camera with arrows
    const cs = 700 * dt;
    const cam = this.cameras.main;
    if (this.cursors.left.isDown) cam.scrollX -= cs;
    if (this.cursors.right.isDown) cam.scrollX += cs;
    if (this.cursors.up.isDown) cam.scrollY -= cs;
    if (this.cursors.down.isDown) cam.scrollY += cs;

    // hp layers reset each frame
    this.unitHpGfx.clear();
    this.buildHpGfx.clear();
    this.queueGfx.clear();

    for (const u of [...this.units]) u.update(dt);
    for (const b of [...this.buildings]) b.update(dt);

    this.resolveCollisions();
    this.updateShots(dt);
    this.updateMinimap();
    this.checkWaves();
    this.updateWaveTimer();

    // clear stale selection refs
    this.selectedUnits = this.selectedUnits.filter(u => this.units.includes(u));
  }
}

const config = {
  type: Phaser.AUTO,
  width: 1100,
  height: 700,
  parent: 'game',
  scene: GameScene,
  pixelArt: false
};

new Phaser.Game(config);