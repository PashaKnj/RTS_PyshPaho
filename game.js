// ============ Mini RTS on Phaser 3 ============
const WORLD_W = 2400;
const WORLD_H = 1600;
// пиксельный шрифт проекта (assets/fonts/PixelifySans.ttf, подключён в index.html)
// запасной Segoe UI Emoji — чтобы эмодзи (🔊, 🚩) не ломались
const GAME_FONT = '"Pixelify Sans", "Segoe UI Emoji", sans-serif';

// ================= Данные построек и юнитов =================
// Игра загружает контент из ФАЙЛА rts_content.json (его пишет редактор).
// Если файла нет (не экспортирован / игра открыта через file://, где браузер
// блокирует чтение локальных файлов) — используем стандартный контент из
// content.js и показываем предупреждение.
//
// sprite у юнитов: 'worker' | 'warrior' — вариант процедурного спрайта человечка
// sprite у построек: 'townhall' | 'barracks' | 'tower' | 'wall' — вариант спрайта здания

const UNIT_TYPES = {};      // заполняется из rts_content.json до старта игры
const BUILDING_TYPES = {};

const KIND_NAMES = {};

let _spritesLib = {};       // кастомные спрайты из rts_content.json
let _resourcesLib = {};     // ресурсы (генерация карты) из rts_content.json
let _contentSource = 'default'; // 'file' — загружено из rts_content.json
let _contentJsonText = '';  // текст последнего загруженного JSON (для отслеживания изменений)

// ---------------- Ресурсы спрайтов ----------------
// Спрайты/спрайт-листы хранятся в папке игры: assets/sprites/<id>.png
// (их записывает редактор при сохранении). dataURL внутри rts_content.json
// остаётся только запасным вариантом для старых файлов.
function spriteAssetPath(id) {
  return 'assets/sprites/' + encodeURIComponent(id) + '.png';
}

// источник изображения для спрайта: файл-ресурс приоритетнее dataURL
function spriteSrcURL(id, spr) {
  if (!spr) return null;
  if (spr._src === 'data' && spr.dataURL) return spr.dataURL;
  if (spr._src !== 'file' && spr.dataURL) return spr.dataURL; // ещё не проверяли — на всякий случай
  if (spr._src === 'file') return spriteAssetPath(id);
  return spr.dataURL || spriteAssetPath(id);
}

// определяет источник каждого спрайта (HEAD-запрос к ресурсу; затем dataURL)
async function resolveSpriteSources(lib) {
  for (const [id, spr] of Object.entries(lib)) {
    if (!spr) continue;
    spr._src = null;
    try {
      const r = await fetch(spriteAssetPath(id), { method: 'HEAD' });
      if (r.ok) { spr._src = 'file'; continue; }
    } catch (e) { /* ресурса нет — пробуем dataURL */ }
    if (spr.dataURL) spr._src = 'data';
  }
}

// заменяет содержимое реестров на месте (ссылки в коде не рвутся)
function applyRTSContent(units, buildings, resources) {
  for (const k of Object.keys(UNIT_TYPES)) delete UNIT_TYPES[k];
  Object.assign(UNIT_TYPES, units);
  for (const k of Object.keys(BUILDING_TYPES)) delete BUILDING_TYPES[k];
  Object.assign(BUILDING_TYPES, buildings);
  for (const k of Object.keys(KIND_NAMES)) delete KIND_NAMES[k];
  for (const [k, d] of Object.entries(BUILDING_TYPES)) KIND_NAMES[k] = d.name;
  if (resources) {
    for (const k of Object.keys(_resourcesLib)) delete _resourcesLib[k];
    Object.assign(_resourcesLib, resources);
  }
}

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
  // глухой, но слышимый клик по активной кнопке интерфейса
  click() { this.noise(0.05, 0.3, 500); this.tone(200, 0.05, 'square', 0.12, 90); },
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

const COLOR_PLAYER = 0x567b8c;
const COLOR_ENEMY = 0xb5502f;
const COLOR_ORE = 0xf7de83;

// ================= Texture generation (people & houses) =================
function makePersonTexture(scene, key, team, type) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x567b8c : 0xb5502f;
  const skin = 0xfaeada;

  // legs
  g.fillStyle(0x48576e);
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
    g.fillStyle(0xa8a852);
    g.fillRect(6, 1, 10, 2);
    g.fillRect(8, 0, 6, 2);
    // pickaxe
    g.lineStyle(2, 0x944815);
    g.lineBetween(18, 6, 20, 17);
    g.lineStyle(2, 0x93b6c7);
    g.lineBetween(16, 5, 21, 8);
  } else {
    // helmet
    g.fillStyle(0x93b6c7);
    g.fillCircle(11, 4, 4.5);
    g.fillStyle(skin);
    g.fillCircle(11, 7, 2.5);
    // plume
    g.fillStyle(tc);
    g.fillRect(10, -0 + 0, 2, 2);
    g.fillCircle(11, 0, 1.5);
    // sword
    g.lineStyle(2, 0xf2fffc);
    g.lineBetween(19, 3, 19, 15);
    g.lineStyle(2, 0x944815);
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
  const roofColor = team === 0 ? 0x567b8c : 0xb5502f;
  const roofTop = isTH ? 16 : 2; // room for the flag on townhall

  // flag pole + flag (townhall only)
  if (isTH) {
    g.lineStyle(2, 0x48576e);
    g.lineBetween(w / 2, 0, w / 2, roofTop + 4);
    g.fillStyle(roofColor);
    g.fillTriangle(w / 2, 1, w / 2 + 16, 6, w / 2, 11);
  }

  // roof
  g.fillStyle(roofColor);
  g.fillTriangle(w * 0.02, h * 0.45, w * 0.98, h * 0.45, w / 2, roofTop);
  // walls
  g.fillStyle(0xfaeada);
  g.fillRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  g.lineStyle(2, 0x944815);
  g.strokeRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  // door
  g.fillStyle(0xb5502f);
  g.fillRect(w / 2 - 6, h - 17, 12, 17);
  // windows
  g.fillStyle(0xbce9f5);
  const wy = h * 0.55;
  g.fillRect(w * 0.22, wy, 9, 9);
  g.fillRect(w * 0.78 - 9, wy, 9, 9);
  g.lineStyle(1, 0x944815);
  g.strokeRect(w * 0.22, wy, 9, 9);
  g.strokeRect(w * 0.78 - 9, wy, 9, 9);

  if (!isTH) {
    // barracks: crossed swords sign on the wall
    g.lineStyle(2, 0xf2fffc);
    g.lineBetween(w * 0.38, h * 0.52, w * 0.62, h * 0.72);
    g.lineBetween(w * 0.62, h * 0.52, w * 0.38, h * 0.72);
  } else {
    // townhall: golden emblem
    g.fillStyle(0xf7de83);
    g.fillCircle(w / 2, h * 0.62, 5);
  }

  g.generateTexture(key, w, h);
  g.destroy();
}

function makeWallTexture(scene, key, team) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x567b8c : 0xb5502f;
  // stone body
  g.fillStyle(0x93b6c7);
  g.fillRect(2, 12, 40, 30);
  // crenellations (team colored)
  g.fillStyle(tc);
  g.fillRect(2, 4, 8, 8);
  g.fillRect(18, 4, 8, 8);
  g.fillRect(34, 4, 8, 8);
  // brick lines
  g.lineStyle(1, 0x567b8c);
  g.lineBetween(2, 22, 42, 22);
  g.lineBetween(2, 32, 42, 32);
  g.lineBetween(12, 12, 12, 22);
  g.lineBetween(28, 12, 28, 22);
  g.lineBetween(20, 22, 20, 32);
  g.lineBetween(34, 22, 34, 32);
  g.lineBetween(10, 32, 10, 42);
  g.lineBetween(26, 32, 26, 42);
  g.lineStyle(2, 0x48576e);
  g.strokeRect(2, 12, 40, 30);
  g.generateTexture(key, 44, 44);
  g.destroy();
}

function makeTowerTexture(scene, key, team) {
  const g = scene.add.graphics();
  const tc = team === 0 ? 0x567b8c : 0xb5502f;
  // body
  g.fillStyle(0x93b6c7);
  g.fillRect(12, 16, 24, 44);
  g.lineStyle(2, 0x48576e);
  g.strokeRect(12, 16, 24, 44);
  // top platform (team colored)
  g.fillStyle(tc);
  g.fillRect(8, 12, 32, 8);
  // crenellations
  g.fillStyle(0x93b6c7);
  g.fillRect(8, 4, 6, 8);
  g.fillRect(21, 4, 6, 8);
  g.fillRect(34, 4, 6, 8);
  g.lineStyle(1, 0x48576e);
  g.strokeRect(8, 4, 6, 8);
  g.strokeRect(21, 4, 6, 8);
  g.strokeRect(34, 4, 6, 8);
  // arrow slits
  g.fillStyle(0x1f1c1e);
  g.fillRect(22, 26, 4, 10);
  g.fillRect(22, 44, 4, 10);
  // brick lines
  g.lineStyle(1, 0x567b8c);
  g.lineBetween(12, 30, 36, 30);
  g.lineBetween(12, 48, 36, 48);
  g.generateTexture(key, 48, 62);
  g.destroy();
}

// единая диспетчерская генерация спрайта постройки по её sprite-типу
function makeBuildingTexture(scene, key, team, sprite) {
  if (sprite === 'townhall' || sprite === 'barracks') makeHouseTexture(scene, key, team, sprite);
  else if (sprite === 'tower') makeTowerTexture(scene, key, team);
  else makeWallTexture(scene, key, team);
}

// Y-sorting: порядок отрисовки мировых объектов по оси Y — объекты НИЗЕ
// (больше y) ближе к камере и рисуются ПОВЕРХ. Мир 0..1600 px → глубина 0..16.
// Технические слои (HP-бары, снаряды, UI) живут выше 20.
function yDepth(y, off = 0) { return y * 0.01 + off; }

// ключ пользовательского спрайта (из редактора) для дефа, или null если своего спрайта нет.
// ВАЖНО: существует либо ключ кадра 'rtsspr_<id>_f<i>' (после нарезки),
// никакого ключа 'rtsspr_<id>' без суффикса не бывает — раньше тут была
// неверная проверка, и свой спрайт никогда не применялся.
function resolveCustomTexture(scene, def) {
  if (!def || !def.customSprite) return null;
  const i = Math.max(0, def.customFrame || 0);
  let key = 'rtsspr_' + def.customSprite + '_f' + i;
  if (!scene.textures.exists(key)) key = 'rtsspr_' + def.customSprite + '_f0';
  return scene.textures.exists(key) ? key : null;
}

// Внешний вид спрайта настраивается НЕЗАВИСИМО от игрового размера юнита:
//   def.radius / def.size — игровой размер (радиус, коллизии, кольцо выбора);
//   def.spriteSize        — АБСОЛЮТНЫЙ размер спрайта в пикселях игры по длинной
//                           стороне картинки. Одинаковое число у разных юнитов и
//                           построек = одинаковый размер спрайта в игре. Если не
//                           задано — берётся defaultSize (передаётся вызывающей
//                           стороной: юнит 26, постройка 56);
//   def.pivotX/pivotY    — точка привязки спрайта к позиции (0..1:
//                          0 — левый/верхний край, 0.5 — центр, 1 — правый/нижний).
// Пивот позволяет, например, «поставить» спрайт ногами на точку (0.5 / 1).
function applySpriteTuning(img, def, defaultSize) {
  if (!img || !def) return;
  if (!def.customSprite) return; // процедурная графика игры не подгоняется — только свои спрайты
  const sz = (isFinite(Number(def.spriteSize)) && Number(def.spriteSize) > 0)
    ? Number(def.spriteSize) : Number(defaultSize);
  // длинная сторона спрайта = sz пикселей; пропорции картинки сохраняются
  if (isFinite(sz) && sz > 0 && img.width > 0 && img.height > 0) {
    img.setScale(sz / Math.max(img.width, img.height));
  }
  const px = Number(def.pivotX), py = Number(def.pivotY);
  if (isFinite(px) && px >= 0 && px <= 1) {
    img.setOrigin(px, (isFinite(py) && py >= 0 && py <= 1) ? py : 0.5);
  }
}

// Базовый класс всех объектов сцены: юниты, постройки, ресурсы.
// Общее: позиция (x/y), деф из редактора, спрайт с Y-сортировкой, уничтожение.
// Позицию менять ТОЛЬКО через moveTo()/syncSprite() — они сразу обновляют
// и позицию спрайта, и глубину (Y-sorting). Подклассы расширяют поведение
// (движение, ИИ, очереди), переопределяя update()/destroy() через super.
class SceneObject {
  constructor(scene, x, y, def) {
    this.scene = scene;
    this.x = x; this.y = y;
    this.def = def || null;
    this.sprite = null;
    this._shadow = null;
    this._shadowDY = 0;
    this._flipDX = 0;   // компенсация смещения спрайта при flipX (кастомный пивот)
    this._bobX = 0;     // текущее визуальное смещение покачивания (syncSprite его сохраняет)
    this._bobY = 0;
    this.dead = false;
  }

  // создать основной спрайт: ключ текстуры + Y-глубина + тюнинг размера/пивота
  createSprite(textureKey, defaultSize) {
    this.sprite = this.scene.add.image(this.x, this.y, textureKey).setDepth(yDepth(this.y));
    if (this.def) applySpriteTuning(this.sprite, this.def, defaultSize);
    createShadowUnder(this.scene, this); // тень — после тюнинга, по итоговому размеру
    return this.sprite;
  }

  // переместить объект (позиция + спрайт + Y-sorting в одном месте)
  moveTo(x, y) {
    this.x = x; this.y = y;
    this.syncSprite();
  }

  // синхронизировать спрайт с позицией после прямого изменения x/y
  syncSprite() {
    if (!this.sprite) return;
    // Компенсация флипа с кастомным пивотом: Phaser зеркалит текстуру внутри
    // фиксированного квада, поэтому при flipX точка пивота уезжает от позиции
    // объекта на (1 - 2*pivotX)*W. Компенсируем сдвигом +(2*pivotX - 1)*W:
    // флип выглядит происходящим вокруг оси пивота — сам пивот остаётся на
    // позиции объекта, зеркалится только картинка. При пивоте по центру (0.5)
    // компенсация равна нулю — процедурная графика и постройки не затрагиваются.
    this._flipDX = this.sprite.flipX ? (2 * this.sprite.originX - 1) * this.sprite.displayWidth : 0;
    // ВАЖНО: добавляем покачивание (_bobX/_bobY)! syncSprite вызывается и из resolveCollisions
    // при расталкивании юнитов в бою — без этого покачивание ходьбы сбрасывалось в ноль
    this.sprite.setPosition(this.x + this._flipDX + this._bobX, this.y + this._bobY);
    this.sprite.setDepth(yDepth(this.y));
    if (this._shadow) {
      this._shadow.setPosition(this.x, this.y + this._shadowDY);
      this._shadow.setDepth(yDepth(this.y) - 0.003);
    }
  }

  destroy() {
    this.dead = true;
    if (this.sprite) this.sprite.destroy();
    if (this._shadow) this._shadow.destroy();
  }
}

class Unit extends SceneObject {
  constructor(scene, x, y, type, team) {
    super(scene, x, y, UNIT_TYPES[type]); // все характеристики — из редактора юнитов
    this.type = type;
    this.team = team; // 0 player, 1 enemy
    this.hp = this.def.hp;
    this.maxHp = this.hp;
    this.damage = this.def.damage;
    this.speed = this.def.speed;
    this.range = this.def.range;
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
    this._moved = false; // двигались ли в этом кадре (для «подпрыгивания»)
    this._bobT = 0;      // фаза визуального подпрыгивания
    this._settleTween = null; // анимация возврата спрайта в исходное положение

    const texKey = resolveCustomTexture(scene, this.def) || (this.def.sprite + '_' + team);
    this.createSprite(texKey, 26); // абсолютный размер спрайта (px), отдельно от radius
    this.hpBar = scene.add.graphics().setDepth(20);
    // selection indicator ring under the unit
    this.selRing = scene.add.circle(x, y, 13, 0xc3ebcd, 0)
      .setStrokeStyle(2, 0xc3ebcd).setVisible(false).setDepth(yDepth(y, -0.001));
    // gold nugget in the worker's hands while carrying
    if (this.def.isWorker) {
      this.goldBag = scene.add.circle(x, y, 5, COLOR_ORE, 1)
        .setStrokeStyle(1, 0x944815, 1).setVisible(false).setDepth(yDepth(y, 0.002));
    }
  }

  get radius() { return this.def.radius; }

  updateRing() {
    if (this.selRing) {
      this.selRing.setVisible(this.selected).setStrokeStyle(2, 0xc3ebcd);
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
    this._moved = false;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.def.isWorker) this.updateWorker(dt);
    else this.updateWarrior(dt);
    // если в этом кадре юнит не двигался — анимацией (твином) возвращаем
    // спрайт в исходное положение, без скачка и без покадрового затухания
    if (!this._moved && this.sprite) {
      const bx = this.sprite.x - (this.x + this._flipDX), by = this.sprite.y - this.y;
      if (Math.abs(bx) > 0.05 || Math.abs(by) > 0.05) {
        if (!this._settleTween) {
          this._bobX = 0;   // покачивание больше не добавляем при синхронизациях
          this._bobY = 0;
          const sx = this.x + this._flipDX, sy = this.y;
          this._settleTween = this.scene.tweens.add({
            targets: this.sprite, x: sx, y: sy, duration: 130, ease: 'Quad.easeOut',
            onComplete: () => { this._settleTween = null; this._bobT = 0; }
          });
        }
      } else {
        this._bobT = 0;
      }
    }
    this.drawHp();
  }

  distTo(o) { return Phaser.Math.Distance.Between(this.x, this.y, o.x, o.y); }

  // ---------- movement helpers ----------
  moveToward(x, y, dt, arriveDist = 4) {
    const d = Phaser.Math.Distance.Between(this.x, this.y, x, y);
    if (d <= arriveDist) return true;
    const dx = x - this.x;
    const step = Math.min(this.speed * dt, d);
    this.x += dx / d * step;
    this.y += (y - this.y) / d * step;
    // разворот спрайта по направлению движения: идём налево — зеркалим (flip),
    // идём вправо — возвращаем как было (flip обратно).
    // def.spriteFacesLeft — если картинка изначально нарисована ВЛЕВО, логика инвертируется
    const mirrored = dx < 0 ? !this.def.spriteFacesLeft : !!this.def.spriteFacesLeft;
    this.sprite.setFlipX(mirrored);
    // Phaser зеркалит текстуру внутри фиксированного квада — при нестандартном
    // пивоте тело бы «прыгало» вбок при развороте. syncSprite() компенсирует это
    // сдвигом _flipDX: флип ощущается как отражение вокруг оси пивота, а сам
    // пивот (тело персонажа) остаётся на месте
    this.syncSprite(); // позиция + Y-sorting + компенсация флипа в одном месте
    // визуальное «подпрыгивание» при ходьбе: лёгкий кивок под углом влево-вправо.
    // Меняется ТОЛЬКО спрайт — тень, кольцо и мешок золота остаются в реальной позиции.
    this._moved = true;
    if (this._settleTween) { this._settleTween.stop(); this._settleTween = null; }
    this._bobT += dt * 13; // частота «шагов»
    const swing = Math.sin(this._bobT);
    const lat = swing * 2.4;                       // смещение вбок: вправо-влево
    const hop = Math.abs(swing) * 2;              // подскок вверх на крайних фазах
    // храним смещение в _bobX/_bobY — syncSprite (напр. при расталкивании в бою)
    // должно сохранять покачивание, а не сбрасывать спрайт в базовую позицию
    this._bobX = lat;
    this._bobY = -hop;
    this.sprite.setPosition(this.x + this._flipDX + this._bobX, this.y + this._bobY);
    if (this.selRing) { this.selRing.setPosition(this.x, this.y); this.selRing.setDepth(yDepth(this.y, -0.001)); }
    if (this.goldBag) { this.goldBag.setPosition(this.x + this.radius, this.y - 2); this.goldBag.setDepth(yDepth(this.y, 0.002)); }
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
        if (this.def.attackType === 'ranged') {
          this.scene.showShot(this.x, this.y, t.x, t.y); // выстрел из дальнего боя
        } else {
          this.scene.tweens.add({ targets: this.sprite, scale: 1.35, duration: 80, yoyo: true });
        }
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
    g.lineStyle(1, 0x1f1c1e).lineBetween(this.x - w / 2, this.y - this.radius - 8, this.x + w / 2, this.y - this.radius - 8);
    g.lineStyle(3, ratio > 0.5 ? 0x7ba67c : 0xe8ab48)
     .lineBetween(this.x - w / 2, this.y - this.radius - 8, this.x - w / 2 + w * ratio, this.y - this.radius - 8);
  }

  destroy() {
    if (this._settleTween) { this._settleTween.stop(); this._settleTween = null; }
    if (this.selRing) this.selRing.destroy();
    if (this.goldBag) this.goldBag.destroy();
    super.destroy();
  }
}

class Building extends SceneObject {
  constructor(scene, x, y, kind, team, done = true) {
    super(scene, x, y, BUILDING_TYPES[kind]); // все характеристики — из редактора построек
    this.kind = kind;
    this.team = team;
    this.kindName = this.def.name;
    this.size = this.def.size;
    this.maxHp = this.def.hp;
    this.hp = this.maxHp;
    this.alive = true;
    this.shotCd = 0;
    this.buildWork = done ? this.def.buildTime : 0; // progress work points
    this.buildTotal = this.def.buildTime;
    this.trainQueue = []; // {type, timeLeft}

    this.createSprite(resolveCustomTexture(scene, this.def) || ('bld_' + this.def.sprite + '_' + team), 56); // абсолютный размер спрайта (px), отдельно от size
    if (!done) this.sprite.setAlpha(0.55);
    this.label = scene.add.text(x, y, this.kindName, { fontSize: '11px', color: '#f2fffc', fontFamily: GAME_FONT, resolution: 2, fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(yDepth(y, 0.004));
    this.trainLabel = scene.add.text(x, y + this.size / 2 + 10, '', { fontSize: '10px', color: '#f7de83', fontFamily: GAME_FONT, resolution: 2 })
      .setOrigin(0.5, 0).setDepth(yDepth(y, 0.004));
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
    // здания с атакой (например, башня) стреляют по врагам издалека
    if (this.def.canAttack && this.isBuilt()) this.updateAttack(dt);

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
        // боевых юнитов игрока отправляем к глобальной точке сбора
        if (this.team === 0 && !UNIT_TYPES[item.type].isWorker && this.scene.rallyPoint) {
          u.orderPos = { x: this.scene.rallyPoint.x, y: this.scene.rallyPoint.y };
        }
      }
    }
    // hp bar
    if (this.hp < this.maxHp) {
      const g = this.scene.buildHpGfx;
      const w = this.size, ratio = Math.max(0, this.hp / this.maxHp);
      const bx = this.x - w / 2, by = this.y - this.size / 2 - 8;
      g.lineStyle(1, 0x1f1c1e).lineBetween(bx, by, bx + w, by);
      g.lineStyle(3, 0x7ba67c).lineBetween(bx, by, bx + w * ratio, by);
    }
    // training queue dots above the building
    if (this.trainQueue.length > 0 && this.isBuilt()) {
      const g = this.scene.queueGfx;
      const n = this.trainQueue.length;
      const cy = this.y - this.size / 2 - 16;
      const startX = this.x - (n - 1) * 5;
      this.trainQueue.forEach((item, i) => {
        const cx = startX + i * 10;
        const color = UNIT_TYPES[item.type].isWorker ? 0xf7de83 : 0x93b6c7;
        g.fillStyle(0x1f1c1e, 0.55);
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
        g.lineStyle(1, 0xf2fffc, 0.5);
        g.strokeCircle(cx, cy, 5);
      });
    }
  }

  // атака здания по данным из редактора (урон / дальность / перезарядка)
  updateAttack(dt) {
    const atk = this.def.attack;
    this.shotCd -= dt;
    if (this.shotCd > 0) return;
    const target = this.scene.findEnemyNear(this, atk.range);
    if (target) {
      this.shotCd = atk.cooldown;
      this.scene.showShot(this.x, this.y - this.size / 2, target.x, target.y);
      target.takeDamage(atk.damage);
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
    this.label.destroy();
    this.trainLabel.destroy();
    super.destroy();
  }
}

// Добываемый источник ресурса. def — описание ресурса из редактора
// (amount — сколько золота хранит; customSprite/customFrame/spriteSize — свой спрайт).
// Внешний вид ИЗМЕНЯЕТСЯ по остатку: чем меньше добыли — тем меньше выглядит источник.
class Ore extends SceneObject {
  constructor(scene, x, y, def) {
    super(scene, x, y, def);
    this.capacity = (this.def && this.def.amount > 0) ? this.def.amount : ORE_CAPACITY;
    this.amount = this.capacity;
    const big = this.capacity >= 1000;
    this.r = big ? 22 : 14;
    this.alive = true;
    const texKey = resolveCustomTexture(scene, this.def);
    if (texKey) {
      // свой спрайт: размер задаётся в редакторе (px по длинной стороне)
      this.createSprite(texKey, big ? 44 : 28);
      this.baseScale = this.sprite.scaleX; // запоминаем «полный» размер для вариаций
      // случайный флип по X при спавне — источники выглядят живее
      this.sprite.setFlipX(Math.random() < 0.5);
      this.syncSprite(); // компенсация флипа: пивот источника остаётся на своей позиции
    } else {
      this.sprite = scene.add.circle(x, y, this.r, big ? 0xe8ab48 : COLOR_ORE)
        .setStrokeStyle(big ? 3 : 2, big ? 0x944815 : 0x944815).setDepth(yDepth(y));
    }
    // количество: тёмная подложка-прямоугольник под спрайтом + белые цифры
    this.amountMode = (this.def && this.def.showAmount === 'hover') ? 'hover' : 'always';
    this._amountShown = this.amountMode !== 'hover';
    this.text = scene.add.text(x, y, String(this.amount), {
      fontSize: big ? '13px' : '10px', color: '#f2fffc', fontFamily: GAME_FONT, resolution: 2, fontStyle: 'bold',
      backgroundColor: '#1f1c1e', padding: { x: 4, y: 1 }
    }).setOrigin(0.5).setDepth(yDepth(y, 0.005));
    this.placeLabel();
    this.text.setVisible(this._amountShown);
    if (this.amountMode === 'hover') {
      // показ остатка только при наведении мыши на источник
      this.sprite.setInteractive();
      this.sprite.on('pointerover', () => { this._amountShown = true; this.text.setVisible(true); });
      this.sprite.on('pointerout', () => { this._amountShown = false; this.text.setVisible(false); });
    }
  }
  // позиция подписи: под спрайтом (у «ног»), с учётом пивота и текущего размера
  placeLabel() {
    const oy = this.sprite.originY != null ? this.sprite.originY : 0.5;
    const h = this.sprite.displayHeight || this.r * 2;
    const bottomY = this.y + h * (1 - oy);
    this.text.setPosition(this.x, bottomY + this.text.height / 2 + 2);
  }
  refresh() {
    this.text.setText(String(Math.max(0, this.amount)));
    const ratio = Math.max(0, Math.min(1, this.amount / this.capacity));
    if (this.baseScale != null) {
      // вариация для своего спрайта: источник ужимается по мере добычи
      this.sprite.setScale(this.baseScale * (0.45 + 0.55 * ratio));
    } else {
      this.sprite.setScale(0.5 + 0.5 * ratio)
        .setStrokeStyle(this.r > 20 ? 3 : 2, this.r > 20 ? 0x944815 : 0x944815);
    }
    this.placeLabel(); // подпись следует за ужимающимся спрайтом
  }
  destroy() { this.text.destroy(); super.destroy(); }
}

// тень под объектами: тёмный эллипс (один общий texture на все SceneObject)
function makeShadowTexture(scene) {
  if (scene.textures.exists('shadow')) return;
  const g = scene.add.graphics();
  g.fillStyle(0x1f1c1e, 0.3);
  g.fillEllipse(32, 12, 64, 24);
  g.generateTexture('shadow', 64, 24);
  g.destroy();
}

// создать тень под объектом SceneObject (эллипс у «ног» спрайта).
// Глубина — чуть ниже самого объекта (Y-sorting), размер — по итоговому спрайту.
function createShadowUnder(scene, obj) {
  if (!scene.textures.exists('shadow')) makeShadowTexture(scene);
  const img = obj.sprite;
  const w = Phaser.Math.Clamp(img.displayWidth * 0.8, 12, 200);
  const bottomY = obj.y + img.displayHeight * (1 - img.originY);
  const sh = scene.add.image(obj.x, bottomY - w * 0.05, 'shadow')
    .setDisplaySize(w, w * 0.375)
    .setDepth(yDepth(obj.y) - 0.003);
  obj._shadow = sh;
  obj._shadowDY = sh.y - obj.y; // смещение тени от позиции (для syncSprite)
  return sh;
}

function makeTreeTexture(scene) {
  const g = scene.add.graphics();
  g.fillStyle(0x944815);
  g.fillRect(10, 15, 4, 9);          // trunk
  g.fillStyle(0x505c47);
  g.fillCircle(12, 10, 9);           // canopy
  g.fillStyle(0x75824a);
  g.fillCircle(8, 12, 5);
  g.fillCircle(16, 12, 5);
  g.fillCircle(12, 5, 5);
  g.generateTexture('tree', 24, 26);
  g.destroy();
}

// ---------- текстура земли: value noise (FBM), пиксель-арт, 2 цвета ----------
// 1 пиксель текстуры = GROUND_PX пикселей мира; pixelArt (nearest-neighbor)
// даёт крупные чёткие пиксели — как в техническом арте
const GROUND_PX = 5;
function makeGroundTexture(scene) {
  if (scene.textures.exists('ground')) return;
  const gw = Math.ceil(WORLD_W / GROUND_PX), gh = Math.ceil(WORLD_H / GROUND_PX);
  const cv = document.createElement('canvas');
  cv.width = gw; cv.height = gh;
  const ctx = cv.getContext('2d');

  // детерминированный хеш решётки (основа value noise)
  const hash = (ix, iy) => {
    let h = (ix * 374761393 + iy * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = t => t * t * (3 - 2 * t);
  // билинейно интерполированный шум значения
  const valueNoise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  // фрактальный броуновский движок (FBM) — несколько октав шума
  const fbm = (x, y) =>
    valueNoise(x, y) * 0.55 +
    valueNoise(x * 2.13 + 31.7, y * 2.13 + 17.3) * 0.3 +
    valueNoise(x * 4.7 + 91.1, y * 4.7 + 57.9) * 0.15;

  // два цвета травы строго из палитры игры (Color-palete), без градиентов
  const C_BASE = 0xedd96b, C_LIGHT = 0xf7de83;
  const rgb = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const BASE = rgb(C_BASE), LIGHT = rgb(C_LIGHT);
  const img = ctx.createImageData(gw, gh);
  const data = img.data;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const n = fbm(x * 0.045, y * 0.045);   // пятна: FBM из value noise
      const c = n > 0.52 ? LIGHT : BASE;
      const o = (y * gw + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  scene.textures.addCanvas('ground', cv);
}

// ---------------- Main Scene ----------------
class GameScene extends Phaser.Scene {
  constructor() { super('game'); }

  // загружаем пользовательские PNG/спрайт-листы из ресурсов игры
  // (assets/sprites/<id>.png; dataURL из JSON — только как запасной вариант)
  preload() {
    for (const [id, spr] of Object.entries(_spritesLib)) {
      const url = spriteSrcURL(id, spr);
      if (url) this.load.image('rtsspr_src_' + id, url);
    }
  }

  create() {
    // нарезка пользовательских спрайтов на кадры (разметка задавалась в редакторе)
    this.sliceAllSprites();

    // динамическое обновление: когда пользователь возвращается в игру
    // (из вкладки/окна редактора), перечитываем rts_content.json
    window.addEventListener('focus', () => this.checkContentReload());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.checkContentReload();
    });

    this.ensureAllTextures();

    // blood / spark textures
    let g = this.add.graphics();
    g.fillStyle(0xa13253); g.fillCircle(3, 3, 3);
    g.generateTexture('blood', 6, 6); g.clear();
    g.fillStyle(0xfff7cc); g.fillCircle(2, 2, 2);
    g.generateTexture('spark', 4, 4); g.clear();
    // bloodstain: irregular dark-red blob
    g.fillStyle(0x802835, 0.85);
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
    }).setDepth(24);
    this.sparkEmitter = this.add.particles(0, 0, 'spark', {
      speed: { min: 20, max: 90 }, angle: { min: 200, max: 340 },
      gravityY: 150, lifespan: { min: 300, max: 600 },
      scale: { start: 1, end: 0 }, alpha: { start: 1, end: 0.2 },
      quantity: 3, emitting: false
    }).setDepth(25);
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
    // технические слои поверх всех мировых объектов (мир занимает глубину 0..16)
    this.unitHpGfx = this.add.graphics().setDepth(20);
    this.buildHpGfx = this.add.graphics().setDepth(21);
    this.queueGfx = this.add.graphics().setDepth(22);
    this.markerGfx = this.add.graphics().setDepth(0.6); // наземная подсветка — под объектами
    this.shotGfx = this.add.graphics().setDepth(23);
    this.shots = []; // active tower shot lines {x1,y1,x2,y2,t}

    this.input.mouse.disableContextMenu();

    // --- world gen ---
    // земля: процедурная пиксель-арт текстура (value noise FBM + Voronoi)
    makeGroundTexture(this);
    makeShadowTexture(this); // общая тень для всех SceneObject и деревьев
    this.add.image(WORLD_W / 2, WORLD_H / 2, 'ground').setScale(GROUND_PX).setDepth(0);
    // точки-декор оставлены только для миникарты (земля уже зашумлена)
    this.decoSpots = [];
    for (let i = 0; i < 250; i++) {
      this.decoSpots.push({
        x: Phaser.Math.Between(0, WORLD_W),
        y: Phaser.Math.Between(0, WORLD_H),
        r: Phaser.Math.Between(4, 12)
      });
    }
    const deco = this.add.graphics().setDepth(0);
    deco.lineStyle(4, 0x505c47).strokeRect(0, 0, WORLD_W, WORLD_H);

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
    road.lineStyle(34, 0x944815, 1); road.strokePoints(roadPts, false, false);
    road.lineStyle(24, 0xb5502f, 1); road.strokePoints(roadPts, false, false);

    // ресурсы на карте — из rts_content.json (редактор: раздел «💰 Ресурсы»)
    this.generateResources();

    // camera
    this.cameras.main.setBounds(0, 0, WORLD_W, WORLD_H);
    this.cameras.main.setBackgroundColor('#1f1c1e');
    this.cameras.main.setZoom(1.15); // камера приближена на 15%
    // вторая камера для HUD: интерфейс рисуется без зума и не вылезает за края экрана.
    // Объекты раздаются по камерам в update() по признаку scrollFactor 0 (всё, что
    // интерфейсное, создаётся с setScrollFactor(0)).
    this.uiCam = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.uiCam.setName('ui');
    this.uiCam.setScroll(0, 0);
    // перераспределение по камерам нужно только когда список объектов менялся;
    // флаг ставится на каждое добавление объекта, проход выполняется в update()
    this._camDirty = true;
    this.sys.displayList.events.on('addedtoscene', () => { this._camDirty = true; });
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
  // кнопка-«ряска» при нехватке золота
  shakeButton(btn) {
    SFX.deny();
    const cx = btn.txt.x;
    this.tweens.add({
      targets: btn.txt, x: cx + 7,
      duration: 45, yoyo: true, repeat: 3,
      onComplete: () => { btn.txt.x = cx; }
    });
  }

  // скруглённая Modern-плитка ресурса (иконка + количество), верхний левый угол
  makeResourceTile(index, icon) {
    const w = 128, h = 40, x = 12, y = 12 + index * (h + 8);
    const g = this.add.graphics().setScrollFactor(0).setDepth(100);
    // тот же стиль, что у кнопок: прямоугольник, чёрная тень со сдвигом, без обводки
    g.fillStyle(0x000000, 1);
    g.fillRect(x + 6, y + 6, w, h);
    g.fillStyle(0xfaeada, 1);
    g.fillRect(x, y, w, h);
    const txt = this.add.text(x + w / 2, y + h / 2, icon + ' 0', {
      fontSize: '16px', color: '#000000', fontFamily: GAME_FONT, resolution: 2, fontStyle: 'bold'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(101);
    return { g, txt, x, y, w, h };
  }

  // заголовок-секция в правой колонке
  makeSideHeader(text) {
    const obj = this.add.text(0, 0, text, {
      fontSize: '11px', color: '#93b6c7', fontFamily: GAME_FONT, resolution: 2, fontStyle: 'bold'
    }).setOrigin(0, 0.5).setScrollFactor(0).setDepth(100);
    return { header: true, obj };
  }

  // динамическая кнопка правой колонки; stateFn() → { ok, denyHint }
  makeSideButton(label, cb, stateFn) {
    const w = 180, h = 46;
    const btn = { w, h, cb, stateFn, enabled: true, hover: false, x: 0, y: 0 };
    btn.g = this.add.graphics().setScrollFactor(0).setDepth(100);
    btn.txt = this.add.text(0, 0, label, {
      fontSize: '15px', color: '#f2fffc', fontFamily: GAME_FONT, resolution: 2, align: 'center'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(101).setInteractive({ useHandCursor: true });
    btn.txt.on('pointerover', () => { btn.hover = true; this.drawSideButton(btn); });
    btn.txt.on('pointerout', () => { btn.hover = false; this.drawSideButton(btn); });
    btn.txt.on('pointerdown', () => {
      btn.refresh();
      if (!btn.enabled) {
        SFX.deny();
        this.wobbleButton(btn);
        if (btn.denyHint) this.hintText.setText(btn.denyHint);
        return;
      }
      SFX.click();
      this.pulseButton(btn);
      btn.cb(btn);
    });
    btn.draw = () => this.drawSideButton(btn);
    btn.refresh = () => {
      const st = btn.stateFn ? btn.stateFn() : { ok: true };
      btn.enabled = !!st.ok;
      btn.denyHint = st.denyHint || '';
      this.drawSideButton(btn);
    };
    return btn;
  }

  // отрисовка кнопки: серая — если построить/обучить нельзя
  drawSideButton(btn) {
    const x = btn.x, y = btn.y;
    btn.g.clear();
    // активна — слоновая кость; неактивна — светлосерый графит (тень всегда чёрная)
    const fill = !btn.enabled ? 0x93b6c7 : btn.hover ? 0xfaeada : 0xfaeada;
    // рисуем относительно центра кнопки — удобно для пульса и вращения
    btn.g.setPosition(x + btn.w / 2, y + btn.h / 2);
    // ретро-тень: сплошная чёрная, жёсткий сдвиг вниз-вправо (без размытия)
    btn.g.fillStyle(0x000000, 1);
    btn.g.fillRect(-btn.w / 2 + 6, -btn.h / 2 + 6, btn.w, btn.h);
    // простой прямоугольник без обводки и скруглений
    btn.g.fillStyle(fill, 1);
    btn.g.fillRect(-btn.w / 2, -btn.h / 2, btn.w, btn.h);
    btn.txt.setPosition(x + btn.w / 2, y + btn.h / 2);
    // активная — чёрный текст; неактивная — тёмно-серый
    btn.txt.setColor(!btn.enabled ? '#48576e' : '#000000');
  }

  // нажатие на активную кнопку: короткое «проваливание» (0.1 с), затем пульсация (0.25 с).
  // Повторное нажатие просто перезапускает анимацию — накопления твинов нет.
  pulseButton(btn) {
    const targets = [btn.g, btn.txt];
    this.tweens.killTweensOf(targets);
    // сбрасываем И масштаб, И угол — вдруг предыдущую анимацию прервали на середине
    btn.g.setScale(1); btn.txt.setScale(1);
    btn.g.setAngle(0); btn.txt.setAngle(0);
    // сперва чуть уменьшилась — будто проваливается вглубь
    this.tweens.add({
      targets, scale: 0.9, duration: 100, ease: 'Quad.easeOut',
      onComplete: () => this.tweens.add({
        // затем пульс: вверх и обратно
        targets, scale: 1.12, duration: 100, ease: 'Quad.easeOut',
        onComplete: () => this.tweens.add({
          targets, scale: 1, duration: 150, ease: 'Sine.easeInOut'
        })
      })
    });
  }

  // нажатие на неактивную кнопку: вращение -40° → +40° (кивок на 80°) → 0, всего 0.3 с.
  // Повторное нажатие перезапускает анимацию.
  wobbleButton(btn) {
    const targets = [btn.g, btn.txt];
    this.tweens.killTweensOf(targets);
    // сбрасываем И угол, И масштаб: пульс прошлой (активной) кнопки мог быть прерван на середине
    btn.g.setAngle(0); btn.txt.setAngle(0);
    btn.g.setScale(1); btn.txt.setScale(1);
    this.tweens.add({
      targets, angle: -40, duration: 100, ease: 'Quad.easeOut',
      onComplete: () => this.tweens.add({
        targets, angle: 40, duration: 100, ease: 'Quad.easeInOut',
        onComplete: () => this.tweens.add({
          targets, angle: 0, duration: 100, ease: 'Quad.easeIn'
        })
      })
    });
  }

  // перекомпоновка правой колонки под текущий размер экрана
  layoutSideColumn() {
    const w = 180;
    const right = this.scale.width - 12;
    let y = 12;
    for (const item of this.sideItems) {
      if (item.header) {
        item.obj.setPosition(right - w + 2, y + 10);
        y += 28;
      } else {
        item.x = right - w;
        item.y = y;
        item.draw();
        y += item.h + 8;
      }
    }
  }

  setupUI() {
    // --- ресурсы: скруглённые плитки сверху слева ---
    this.resTiles = [this.makeResourceTile(0, '💰')];

    // --- правая колонка: постройки и юниты из реестра редактора ---
    // (метод buildSideColumn можно вызывать повторно — колонка перестроится)
    this.buildSideColumn();

    this.hintText = this.add.text(this.scale.width / 2, this.scale.height - 30, '', {
      fontSize: '14px', color: '#fff7cc', fontFamily: GAME_FONT, resolution: 2, backgroundColor: '#1f1c1e99', padding: { x: 8, y: 4 }
    }).setOrigin(0.5).setScrollFactor(0).setDepth(101);

    this.selText = this.add.text(this.scale.width / 2, 14, '', { fontSize: '14px', color: '#bce9f5', fontFamily: GAME_FONT, resolution: 2 })
      .setOrigin(0.5, 0).setScrollFactor(0).setDepth(101);

    // wave countdown timer (under the top-center info, centered)
    this.timerText = this.add.text(this.scale.width / 2, 50, '', {
      fontSize: '17px', color: '#f5a48e', fontFamily: GAME_FONT, resolution: 2, backgroundColor: '#1f1c1eaa',
      padding: { x: 10, y: 4 }, fontStyle: 'bold'
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(101).setVisible(false);

    // music on/off toggle (bottom-left corner, away from the minimap)
    this.btnMusic = this.add.text(12, this.scale.height - 12, '🔊', { fontSize: '22px', fontFamily: GAME_FONT, resolution: 2 })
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

    // переставляем UI при изменении размера окна
    this.scale.on('resize', this.onResize, this);
  }

  // построение (или перестроение) правой колонки из текущего контента
  buildSideColumn() {
    // убираем старую колонку, если она уже была
    if (this.sideItems) {
      for (const item of this.sideItems) {
        if (item.header) item.obj.destroy();
        else { item.g.destroy(); item.txt.destroy(); }
      }
    }
    this.sideItems = [];
    this.buildButtons = {};
    this.trainButtons = {};

    this.sideItems.push(this.makeSideHeader('🏗 ПОСТРОЙКИ'));
    for (const [kind, def] of Object.entries(BUILDING_TYPES)) {
      const btn = this.makeSideButton(
        def.icon + ' ' + def.name + '\n' + def.cost + ' 💰',
        () => this.startPlace(kind),
        () => {
          if (def.prereq && !this.buildings.some(b =>
              b.team === 0 && b.kind === def.prereq && b.alive && b.isBuilt())) {
            return { ok: false, denyHint: 'Сначала постройте: ' + KIND_NAMES[def.prereq] };
          }
          if (this.gold[0] < def.cost) return { ok: false, denyHint: 'Не хватает золота!' };
          return { ok: true };
        });
      this.buildButtons[kind] = btn;
      this.sideItems.push(btn);
    }

    this.sideItems.push(this.makeSideHeader('⚔ ЮНИТЫ'));
    for (const [type, def] of Object.entries(UNIT_TYPES)) {
      const btn = this.makeSideButton(
        def.icon + ' ' + def.name + '\n' + def.cost + ' 💰',
        () => this.queueTrain(type),
        () => {
          if (!this.buildings.some(b =>
              b.team === 0 && b.alive && b.isBuilt() && (b.def.produces || []).includes(type))) {
            const producers = Object.values(BUILDING_TYPES)
              .filter(d => (d.produces || []).includes(type)).map(d => d.name);
            return { ok: false, denyHint: producers.length
              ? 'Сначала постройте: ' + producers.join(' / ')
              : 'Ни одна постройка не производит этого юнита' };
          }
          if (this.gold[0] < def.cost) return { ok: false, denyHint: 'Не хватает золота!' };
          return { ok: true };
        });
      this.trainButtons[type] = btn;
      this.sideItems.push(btn);
    }

    this.sideItems.push(this.makeSideHeader('📍 ДЕЙСТВИЯ'));
    this.btnRally = this.makeSideButton('📍 Точка сбора', () => this.startRally(), null);
    this.sideItems.push(this.btnRally);

    this.layoutSideColumn();
    this.updateUI();
  }

  // ================= динамическое обновление контента =================
  // нарезка всех кадров спрайтов (пропускает уже нарезанные)
  ensureSpriteFrames(id, spr) {
    if (!spr) return;
    const doSlice = (img) => {
      const frames = (spr.frames && spr.frames.length) ? spr.frames : [{ x: 0, y: 0, w: img.width, h: img.height }];
      frames.forEach((f, i) => {
        const key = 'rtsspr_' + id + '_f' + i;
        if (this.textures.exists(key)) return;
        const w = Math.max(1, Math.round(f.w)), h = Math.max(1, Math.round(f.h));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, f.x, f.y, w, h, 0, 0, w, h);
        this.textures.addCanvas(key, cv);
      });
    };
    const srcTex = this.textures.get('rtsspr_src_' + id);
    if (srcTex && srcTex.key !== '__MISSING') { doSlice(srcTex.getSourceImage()); return; }
    // спрайт появился уже во время игры — грузим источник на лету
    const url = spriteSrcURL(id, spr);
    if (!url) return;
    if (url.startsWith('data:')) {
      this.textures.addBase64('rtsspr_src_' + id, url, () => {
        const t = this.textures.get('rtsspr_src_' + id);
        if (t && t.key !== '__MISSING') doSlice(t.getSourceImage());
      });
    } else {
      const img = new Image();
      img.onload = () => {
        if (!this.textures.exists('rtsspr_src_' + id)) this.textures.addImage('rtsspr_src_' + id, img);
        doSlice(img);
      };
      img.src = url + (url.includes('?') ? '&' : '?') + '_=' + Date.now();
    }
  }

  sliceAllSprites() {
    for (const [id, spr] of Object.entries(_spritesLib)) this.ensureSpriteFrames(id, spr);
  }

  // процедурные текстуры всех дефов реестра (только отсутствующие)
  ensureAllTextures() {
    for (const def of Object.values(UNIT_TYPES)) {
      for (const team of [0, 1]) {
        const key = def.sprite + '_' + team;
        if (!this.textures.exists(key)) makePersonTexture(this, key, team, def.isWorker ? 'worker' : 'warrior');
      }
    }
    for (const def of Object.values(BUILDING_TYPES)) {
      for (const team of [0, 1]) {
        const key = 'bld_' + def.sprite + '_' + team;
        if (!this.textures.exists(key)) makeBuildingTexture(this, key, team, def.sprite);
      }
    }
  }

  // перечитываем rts_content.json: если файл изменился (редактор сохранил),
  // обновляем реестры, генерируем новые текстуры и перестраиваем кнопку-колонку
  async checkContentReload() {
    if (this.gameOver || this._contentBusy) return;
    this._contentBusy = true;
    try {
      const resp = await fetch('rts_content.json?_=' + Date.now());
      if (!resp.ok) return;
      const text = await resp.text();
      if (text === _contentJsonText) return; // без изменений
      const norm = normalizeRTSContent(text);
      applyRTSContent(norm.units, norm.buildings, norm.resources);
      _spritesLib = norm.sprites;
      await resolveSpriteSources(_spritesLib); // определяем: файл-ресурс или dataURL
      _contentJsonText = text;
      _contentSource = 'file';
      const warn = document.getElementById('contentWarn');
      if (warn) warn.style.display = 'none';

      this.sliceAllSprites();
      this.ensureAllTextures();
      this.buildSideColumn();
      if (this.hintText) {
        this.hintText.setText('⚙ Контент обновлён — новые кнопки уже справа ✓');
        clearTimeout(this._contentHintTimer);
        this._contentHintTimer = setTimeout(() => this.hintText.setText(''), 4000);
      }
    } catch (e) { /* файл недоступен — остаёмся на текущем контенте */ }
    this._contentBusy = false;
  }

  // обработчик ресайза: сдвигаем привязанные к краям экрана элементы
  onResize() {
    if (this.uiCam) {
      this.uiCam.setSize(this.scale.width, this.scale.height);
    }
    this.layoutSideColumn();
    if (this.hintText) {
      this.hintText.setPosition(this.scale.width / 2, this.scale.height - 30);
    }
    if (this.selText) {
      this.selText.setPosition(this.scale.width / 2, 14);
    }
    if (this.timerText) {
      this.timerText.setPosition(this.scale.width / 2, 50);
    }
    this.relayoutMinimap();
  }

  updateUI() {
    // плитки ресурсов сверху
    if (this.resTiles && this.resTiles[0]) {
      this.resTiles[0].txt.setText('💰 ' + Math.floor(this.gold[0]));
    }
    // обновляем состояние кнопок правой колонки (серые / активные)
    if (this.sideItems) {
      for (const item of this.sideItems) if (!item.header) item.refresh();
    }
    const w = this.selectedUnits.filter(u => u.def.isWorker).length;
    const a = this.selectedUnits.filter(u => !u.def.isWorker).length;
    if (this.selText) {
      this.selText.setText(this.selectedUnits.length ? `Выделено: ${this.selectedUnits.length} (👷${w} ⚔${a})` : '');
    }
  }

  // ================= Input =================
  setupInput() {
    this.input.mouse.disableContextMenu();
    this.input.on('pointerdown', (pointer) => {
      SFX.ensure(); // browsers require a user gesture before audio can start
      Music.start(); // start background music on first interaction
      if (this.gameOver) return;
      if (this.btnMusic && this.input.hitTestPointer(pointer).includes(this.btnMusic)) return; // music toggle
      // клики по кнопкам правой колонки не обрабатываются миром
      for (const item of this.sideItems) {
        if (!item.header && this.input.hitTestPointer(pointer).includes(item.txt)) return;
      }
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
      this.selBoxGfx.lineStyle(2, 0xc3ebcd).strokeRect(x, y, w, h);
      this.selBoxGfx.fillStyle(0xc3ebcd, 0.1).fillRect(x, y, w, h);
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

    // static base: terrain + grass patches (перерисовывается при ресайзе)
    this.mmBase = this.add.graphics().setScrollFactor(0).setDepth(100);
    this.drawMinimapBase();

    // dynamic layer (ore / units / buildings / camera rect) — redrawn every frame
    this.mmDyn = this.add.graphics().setScrollFactor(0).setDepth(101);
  }

  // базовый слой мини-карты (под новый угол экрана)
  drawMinimapBase() {
    this.mmX = this.scale.width - this.mmW - 8;
    this.mmY = this.scale.height - this.mmH - 8;
    const base = this.mmBase;
    base.clear();
    base.fillStyle(0x505c47, 1).fillRect(this.mmX, this.mmY, this.mmW, this.mmH);
    for (const d of (this.decoSpots || [])) {
      base.fillStyle(0x7ba67c, 0.7);
      base.fillCircle(this.mmX + d.x * this.mmScale, this.mmY + d.y * this.mmScale, Math.max(1, d.r * this.mmScale));
    }
    base.lineStyle(2, 0x1f1c1e, 1).strokeRect(this.mmX - 1, this.mmY - 1, this.mmW + 2, this.mmH + 2);
  }

  relayoutMinimap() {
    if (this.mmBase) this.drawMinimapBase();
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
      g.fillStyle(u.team === 0 ? 0x93b6c7 : 0xf5a48e, 1);
      g.fillRect(this.mmX + u.x * s - 1, this.mmY + u.y * s - 1, 2, 2);
    }
    // прямоугольник обзора: worldView — точно вычисленная Phaser'ом видимая область
    // (scrollX/scrollY при зуме не совпадают с левым верхним углом, т.к. зум
    // идёт от центра экрана, поэтому берём именно worldView)
    const wv = this.cameras.main.worldView;
    g.lineStyle(1, 0xf2fffc, 0.9)
      .strokeRect(this.mmX + wv.x * s, this.mmY + wv.y * s, wv.width * s, wv.height * s);
  }

  // генерация ресурсов по данным из редактора (_resourcesLib).
  //   forest  — кластеры деревьев (декор, как лес по умолчанию)
  //   scatter — разбросанные добываемые источники (как золото)
  //   cluster — то же, но источниками по 2–11 штук кучками рядом
  generateResources() {
    const nearRoad = (x, y) => this.roadPts.some(p => Phaser.Math.Distance.Between(x, y, p.x, p.y) < 45);
    const awayFrom = (x, y, d) => Phaser.Math.Distance.Between(x, y, this.playerTH.x, this.playerTH.y) >= d;
    makeTreeTexture(this); // текстура нужна всем «лесным» ресурсам
    for (const def of Object.values(_resourcesLib)) {
      const gen = def.gen || 'scatter';
      const count = Math.max(0, Math.floor(Number(def.count)) || 0);
      if (count <= 0) continue;
      if (gen === 'forest') {
        // кластеры деревьев: центр случайный, деревья вокруг него
        // свой спрайт из редактора — если задан, ставим его вместо процедурного дерева
        const customKey = resolveCustomTexture(this, def);
        let clusters = 0, guard = 0;
        while (clusters < count && guard++ < count * 80 + 60) {
          const cx = Phaser.Math.Between(150, WORLD_W - 150);
          const cy = Phaser.Math.Between(150, WORLD_H - 150);
          if (!awayFrom(cx, cy, 300)) continue;
          clusters++;
          const n = Phaser.Math.Between(8, 14);
          for (let i = 0; i < n; i++) {
            const x = cx + Phaser.Math.Between(-110, 110);
            const y = cy + Phaser.Math.Between(-110, 110);
            if (x < 20 || x > WORLD_W - 20 || y < 20 || y > WORLD_H - 20) continue;
            if (nearRoad(x, y)) continue;
            if (!awayFrom(x, y, 130)) continue;
            const img = this.add.image(x, y, customKey || 'tree').setDepth(yDepth(y));
            // случайный флип по X при спавне — деревья смотрят в разные стороны
            img.setFlipX(Math.random() < 0.5);
            if (customKey) {
              // абсолютный размер + пивот, затем лёгкая разброс-вариация масштаба
              applySpriteTuning(img, def, 28);
              img.setScale(img.scale * Phaser.Math.FloatBetween(0.9, 1.5));
            } else {
              img.setScale(Phaser.Math.FloatBetween(0.9, 1.5));
            }
            // компенсация флипа с кастомным пивотом: точка пивота остаётся на месте спавна
            if (img.flipX && img.originX !== 0.5) {
              img.x = x + (2 * img.originX - 1) * img.displayWidth;
            }
            // тень под деревом (статичная, Y-sorting как у остальных объектов)
            const tw = Phaser.Math.Clamp(img.displayWidth * 0.6, 10, 120);
            const tb = y + img.displayHeight * (1 - img.originY);
            this.add.image(x, tb - tw * 0.05, 'shadow')
              .setDisplaySize(tw, tw * 0.375)
              .setDepth(yDepth(y) - 0.003);
          }
        }
      } else {
        // добываемые источники (рабочие добывают их автоматически)
        let placed = 0, guard = 0;
        while (placed < count && guard++ < count * 60 + 120) {
          let x, y;
          if (def.nearBase && placed === 0) {
            // первый источник всегда рядом с базой игрока
            x = this.playerTH.x + 270 + Phaser.Math.Between(0, 130);
            y = this.playerTH.y + Phaser.Math.Between(-150, 150);
          } else {
            x = Phaser.Math.Between(100, WORLD_W - 100);
            y = Phaser.Math.Between(100, WORLD_H - 100);
            if (!awayFrom(x, y, def.nearBase ? 260 : 200)) continue;
          }
          if (x < 100 || x > WORLD_W - 100 || y < 100 || y > WORLD_H - 100) continue;
          if (nearRoad(x, y)) continue;
          if (this.ores.some(o => Phaser.Math.Distance.Between(x, y, o.x, o.y) < 90)) continue;
          if (gen === 'cluster') {
            // кучка: 2–11 источников вокруг этой точки
            const n = Phaser.Math.Between(2, 11);
            for (let i = 0; i < n && placed < count; i++) {
              const ox = x + Phaser.Math.Between(-70, 70);
              const oy = y + Phaser.Math.Between(-70, 70);
              if (ox < 60 || ox > WORLD_W - 60 || oy < 60 || oy > WORLD_H - 60) continue;
              if (this.ores.some(o => Phaser.Math.Distance.Between(ox, oy, o.x, o.y) < 45)) continue;
              this.ores.push(new Ore(this, ox, oy, def));
              placed++;
            }
          } else {
            this.ores.push(new Ore(this, x, y, def));
            placed++;
          }
        }
      }
    }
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
    this.showMarker(x, y, 0xc3ebcd);
  }

  orderAttackMove(x, y) {
    if (!this.selectedUnits.length) return;
    for (const u of this.selectedUnits) {
      if (u.def.isWorker) continue;
      u.attackMove = true;
      u.orderPos = { x, y };
      u.target = null;
    }
    this.showMarker(x, y, 0xd96479);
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

  queueTrain(unitType) {
    if (this.gameOver) return;
    const def = UNIT_TYPES[unitType];
    // юнит train-ится в любом построенном здании, которое его производит (список produces)
    const options = this.buildings.filter(b =>
      b.team === 0 && b.isBuilt() && b.alive && (b.def.produces || []).includes(unitType));
    if (!options.length) {
      this.hintText.setText('Нужно построенное здание, которое производит этого юнита');
      return;
    }
    if (!this.spendGold(0, def.cost)) {
      this.hintText.setText('Не хватает золота!');
      this.shakeButton(this.trainButtons[unitType]);
      return;
    }
    // train in the building with the shortest queue -> ALL buildings work in parallel
    const b = options.reduce((a, c) => a.trainQueue.length <= c.trainQueue.length ? a : c);
    b.train(unitType, def.trainTime);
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
    this.rallyGfx = this.add.graphics().setDepth(0.6);
    this.rallyGfx.lineStyle(2, 0xf7de83, 0.9).strokeCircle(x, y, 16);
    this.rallyGfx.lineStyle(1, 0xf7de83, 0.5).lineBetween(x - 24, y, x + 24, y);
    this.rallyGfx.lineStyle(1, 0xf7de83, 0.5).lineBetween(x, y - 24, x, y + 24);
    this.rallyFlag = this.add.text(x, y - 26, '🚩', { fontSize: '18px', fontFamily: GAME_FONT, resolution: 2 }).setOrigin(0.5).setDepth(yDepth(y, 0.005));
  }

  // ================= Building placement =================
  startPlace(kind) {
    if (this.gameOver) return;
    const def = BUILDING_TYPES[kind];
    const workers = this.selectedUnits.filter(u => u.def.isWorker);
    if (!workers.length) {
      this.hintText.setText('Сначала выделите рабочих (рамкой), потом кнопку здания');
      return;
    }
    if (def.prereq && !this.buildings.some(b =>
        b.team === 0 && b.kind === def.prereq && b.alive && b.isBuilt())) {
      this.hintText.setText('Сначала постройте: ' + KIND_NAMES[def.prereq]);
      SFX.deny();
      return;
    }
    if (!this.spendGold(0, def.cost)) {
      this.hintText.setText('Не хватает золота!');
      this.shakeButton(this.buildButtons[kind]);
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
      this.gold[0] += BUILDING_TYPES[kind].cost;
      this.updateUI();
    } else {
      const b = new Building(this, x, y, kind, 0, false);
      this.buildings.push(b);
      // assigned selected workers build it
      const builders = this.selectedUnits.filter(u => u.def.isWorker);
      for (const w of builders) w.buildTarget = b;
      this.hintText.setText('');
    }
    this.placeMode = null;
  }

  onBuildingDone(b) {
    // здание достроено — обновляем доступность кнопок (преквизиты)
    this.updateUI();
  }

  // ================= Story / waves =================
  // big banner announcement at the top-center of the screen
  announce(text, dur = 5000, snd = 'bell') {
    if (SFX[snd]) SFX[snd]();
    if (this.banner) { this.banner.destroy(); this.banner = null; }
    this.banner = this.add.text(this.scale.width / 2, 90, text, {
      fontSize: '24px', color: '#fff7cc', backgroundColor: '#1f1c1ecc', fontFamily: GAME_FONT, resolution: 2,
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
          a.syncSprite();
          b.syncSprite();
          if (a.selRing) { a.selRing.setPosition(a.x, a.y); a.selRing.setDepth(yDepth(a.y, -0.001)); }
          if (b.selRing) { b.selRing.setPosition(b.x, b.y); b.selRing.setDepth(yDepth(b.y, -0.001)); }
        }
      }
    }
  }

  updateShots(dt) {
    this.shotGfx.clear();
    for (const s of this.shots) {
      s.t -= dt;
      this.shotGfx.lineStyle(2, 0xfff7cc, Math.max(0.15, s.t / 0.15))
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
    const s = this.add.image(x, y, 'bloodstain').setDepth(0.5).setAlpha(0.8);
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
    this.updateUI();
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
    this.add.rectangle(this.scale.width / 2, this.scale.height / 2, this.scale.width, 120, 0x1f1c1e, 0.8)
      .setScrollFactor(0).setDepth(200);
    this.add.text(this.scale.width / 2, this.scale.height / 2, msg, {
      fontSize: '32px', color: '#f7de83', fontFamily: GAME_FONT, resolution: 2, fontStyle: 'bold'
    }).setOrigin(0.5).setScrollFactor(0).setDepth(201);
    this.add.text(this.scale.width / 2, this.scale.height / 2 + 45, 'Обновите страницу, чтобы сыграть снова', {
      fontSize: '16px', color: '#93b6c7', fontFamily: GAME_FONT, resolution: 2
    }).setOrigin(0.5).setScrollFactor(0).setDepth(201);
  }

  // ================= Main loop =================
  // раздача объектов по камерам: HUD (scrollFactor 0, создаётся с setScrollFactor(0))
  // рисуется только на uiCam, мир — только на main (иначе HUD увеличивался бы зумом).
  // Вызывается не каждый кадр, а только когда список объектов менялся (_camDirty):
  // отсрочка нужна, т.к. объект добавляется в список до вызова цепочки
  // .setScrollFactor(0)/.setDepth(...), и сразу после add() признак ещё не выставлен.
  assignCameras() {
    if (!this.uiCam) return;
    const mf = this.cameras.main.id;
    const uf = this.uiCam.id;
    const list = this.children.list;
    for (let i = 0; i < list.length; i++) {
      const ch = list[i];
      if (ch.cameraFilter !== undefined) {
        ch.cameraFilter = (ch.scrollFactorX === 0) ? mf : uf;
      }
    }
  }

  update(time, delta) {
    if (this._camDirty) {
      this._camDirty = false;
      this.assignCameras();
    }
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
  scale: {
    mode: Phaser.Scale.RESIZE,      // растягиваем canvas на весь экран БЕЗ изменения масштаба игры
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: '100%',
    height: '100%'
  },
  parent: 'game',
  scene: GameScene,
  pixelArt: true                 // nearest-neighbor: пиксели без сглаживания/фильтрации
};

// запуск игры — вызывается после загрузки rts_content.json
function startGame() {
// храним экземпляр игры для отладки/тестов (window.__rtsGame)
window.__rtsGame = new Phaser.Game(config);
}

// ================= Запуск: сначала читаем rts_content.json, потом старт игры ==========
async function rtsBootGame() {
  try {
    const resp = await fetch('rts_content.json?_=' + Date.now());
    if (resp.ok) {
      const text = await resp.text();
      const norm = normalizeRTSContent(text);
      applyRTSContent(norm.units, norm.buildings, norm.resources);
      _spritesLib = norm.sprites;
      await resolveSpriteSources(_spritesLib); // ресурсы: assets/sprites/<id>.png
      _contentJsonText = text;
      _contentSource = 'file';
    }
  } catch (e) { /* файла нет или браузер заблокировал чтение (file://) — дефолты */ }
  // дожидаемся загрузки пиксельного шрифта, чтобы Phaser-текст сразу рисовался им
  if (document.fonts && document.fonts.load) {
    try { await document.fonts.load('16px "Pixelify Sans"'); } catch (e) { /* шрифт не загрузился — fallback */ }
  }
  if (_contentSource !== 'file') {
    const d = rtsCloneDefaults();
    applyRTSContent(d.units, d.buildings, d.resources);
    _spritesLib = {};
  }
  startGame();
  // предупреждаем, если играем на стандартном контенте (rts_content.json не прочитан)
  const warn = document.getElementById('contentWarn');
  if (warn) warn.style.display = _contentSource === 'file' ? 'none' : 'block';
}

rtsBootGame();