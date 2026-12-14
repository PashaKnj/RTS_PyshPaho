// ================= mapgen.js — тайловая генерация карты =================
// Общий модуль для ИГРЫ (game.js) и РЕДАКТОРА (editor.js): одинаковая
// генерация по одному сиду → одинаковая карта.
//
// Как работает:
//   1. СЛОИ ГЕНЕРАЦИИ — список шумов (value / fbm / ridge), которые
//      обрабатываются ПО ОЧЕРЕДИ. Для каждой клетки карты первый слой,
//      чьё значение шума попало в полосу [lo, 1], «забирает» клетку себе
//      и назначает ей тайл этого слоя. Ни один слой не забрал → базовый тайл.
//   2. ТАЙЛЫ 32×32 мировых пикселей, у каждого типа Terrains несколько
//      ВАРИАНТОВ пиксель-арт картинки; вариант клетки выбирается детерминированно
//      по сиду (каждая клетка может получить разный вариант).
//   3. ГРАНИЦЫ ЗОН — переходы между разными тайлами через ДИЗЕРИНГ:
//      бинарный растр Bayer 4×4 + смещение от мелкого шума, дающий «графический»
//      градиент между двумя тайлами.
//   4. ОВЕРЛЕИ — тайлы с прозрачным фоном (кусточки травы, камешки, трещины),
//      накладываются поверх случайные (вероятность + случайный выбор).
//
// Вся детерминированность — от ЯВНО переданного сида (никакого Math.random).

// тайл = RTS_TILE_WORLD мировых пикселей; в канвасе земли он занимает
// RTS_TILE_RES пикселей (1 пиксель канваса = 2 мировых пикселя, pixel-art)
const RTS_TILE_WORLD = 32;
const RTS_TILE_RES = 16;

// ---------- сид-ГПСЧ (mulberry32) ----------
function rtsMapRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// детерминированный хеш (клетка, сид, соль) → [0,1)
function rtsMapHash2(ix, iy, seed, salt) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) +
    Math.imul(seed | 0, 2246822519) + Math.imul(salt | 0, 3266489917)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------- сид-шум: value / fbm / ridge ----------
function rtsMapNoise(seed, salt, kind) {
  const hash = (ix, iy) => rtsMapHash2(ix, iy, seed, salt);
  const smooth = t => t * t * (3 - 2 * t);
  const value = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (x, y) =>
    value(x, y) * 0.55 +
    value(x * 2.13 + 31.7, y * 2.13 + 17.3) * 0.3 +
    value(x * 4.7 + 91.1, y * 4.7 + 57.9) * 0.15;
  if (kind === 'value') return value;
  if (kind === 'ridge') return (x, y) => 1 - Math.abs(2 * fbm(x, y) - 1);
  return fbm; // по умолчанию — fbm
}

// ---------- наборы тайлов (палитра игры Color-palete) ----------
// base — основной цвет, spots — крапинки (случайно по пикселям варианта)
const RTS_TERRAINS = [
  { id: 'grass',  name: '🌿 Трава',   base: 0xedd96b, spots: [0xf7de83, 0xa8a852] },
  { id: 'meadow', name: '🍀 Луг',     base: 0x7ba67c, spots: [0xc3ebcd, 0x505c47] },
  { id: 'dirt',   name: '🟤 Земля',   base: 0xe8ab48, spots: [0xe07853, 0x944815] },
  { id: 'stone',  name: '🪨 Камень',  base: 0x93b6c7, spots: [0x567b8c, 0x48576e] },
  { id: 'sand',   name: '🟡 Песок',   base: 0xfff7cc, spots: [0xf7de83, 0xfaeada] },
];
const RTS_TERRAIN_COUNT = 3; // вариантов пиксель-арта у каждого типа

// оверлеи — рисуются ПОВЕРХ базовых тайлов (прозрачный фон)
const RTS_OVERLAYS = [
  { id: 'tuft',   name: '🌱 Кусточки травы', color: 0x505c47, color2: 0x75824a },
  { id: 'pebble', name: '🪨 Камешки',        color: 0x567b8c, color2: 0x48576e },
  { id: 'crack',  name: '🕳 Трещины',        color: 0x1f1c1e, color2: 0x2f2a59 },
];
const RTS_OVERLAY_VARIANTS = 2;

// ---------- конфигурация по умолчанию ----------
function rtsMapDefaultConfig() {
  return {
    baseTile: 'grass', // если ни один слой не «забрал» клетку
    dither: true,      // дизеринг-переходы между зонами
    layers: [
      { id: 'm1', enabled: true,  tile: 'meadow', kind: 'fbm',   freq: 0.05,  lo: 0.60 },
      { id: 'm2', enabled: true,  tile: 'dirt',   kind: 'fbm',   freq: 0.085, lo: 0.66 },
      { id: 'm3', enabled: true,  tile: 'stone',  kind: 'ridge', freq: 0.065, lo: 0.70 },
      { id: 'm4', enabled: true,  tile: 'sand',   kind: 'value', freq: 0.12,  lo: 0.72 },
    ],
    overlays: { chance: 0.16, types: ['tuft', 'pebble', 'crack'] },
  };
}

function rtsMapSanitize(cfg) {
  const def = rtsMapDefaultConfig();
  if (!cfg || typeof cfg !== 'object') return def;
  const tIds = RTS_TERRAINS.map(t => t.id);
  const oIds = RTS_OVERLAYS.map(o => o.id);
  const out = {};
  out.seed = Math.max(1, Math.floor(Number(cfg.seed)) || 1); // сид карты (редактор его сохраняет)
  out.baseTile = tIds.includes(cfg.baseTile) ? cfg.baseTile : def.baseTile;
  out.dither = cfg.dither !== false;
  out.layers = [];
  if (Array.isArray(cfg.layers)) {
    for (const L of cfg.layers) {
      if (!L || typeof L !== 'object') continue;
      out.layers.push({
        id: String(L.id || ('l' + (out.layers.length + 1))),
        enabled: L.enabled !== false,
        tile: tIds.includes(L.tile) ? L.tile : def.layers[0].tile,
        kind: ['value', 'fbm', 'ridge'].includes(L.kind) ? L.kind : 'fbm',
        freq: Math.min(1, Math.max(0.005, Number(L.freq) || def.layers[0].freq)),
        lo: Math.min(0.99, Math.max(0, Number.isFinite(Number(L.lo)) ? Number(L.lo) : 0.6)),
      });
    }
  }
  if (!out.layers.length) out.layers = def.layers;
  const ov = (cfg.overlays && typeof cfg.overlays === 'object') ? cfg.overlays : {};
  out.overlays = {
    chance: Math.min(1, Math.max(0, Number.isFinite(Number(ov.chance)) ? Number(ov.chance) : def.overlays.chance)),
    types: Array.isArray(ov.types) ? ov.types.filter(t => oIds.includes(t)) : def.overlays.types.slice(),
  };
  // свои тайлы (вкладка «🧱 Плитки»): { terrainId: { sprite, frame } }
  out.tiles = {};
  const rawTiles = cfg && cfg.tiles;
  if (rawTiles && typeof rawTiles === 'object') {
    for (const t of RTS_TERRAINS) {
      const ct = rawTiles[t.id];
      if (ct && typeof ct.sprite === 'string' && ct.sprite) {
        out.tiles[t.id] = { sprite: ct.sprite, frame: Math.max(0, Math.floor(Number(ct.frame)) || 0) };
      }
    }
  }
  return out;
}

// ---------- пиксель-арт тайлов (кэш на (тип, вариант)) ----------
const _rtsTileCache = {};
function rtsMapTilePixels(ti, variant) {
  const key = ti + ':' + variant;
  if (_rtsTileCache[key]) return _rtsTileCache[key];
  const T = RTS_TERRAINS[ti];
  const rnd = rtsMapRng(Math.imul(ti + 1, 7919) ^ Math.imul(variant + 1, 104729) ^ 0x5eed);
  const px = new Uint8ClampedArray(RTS_TILE_RES * RTS_TILE_RES * 4);
  const rb = (T.base >> 16) & 255, gb = (T.base >> 8) & 255, bb = T.base & 255;
  const s0 = T.spots[0], s1 = T.spots[1];
  const r0 = (s0 >> 16) & 255, g0 = (s0 >> 8) & 255, b0 = s0 & 255;
  const r1 = (s1 >> 16) & 255, g1 = (s1 >> 8) & 255, b1 = s1 & 255;
  // крапинки: «редкие» пятна + частые точки — вариации отличаются плотностью
  const pRare = 0.10 + variant * 0.05, pSpot = 0.16 + variant * 0.04;
  for (let i = 0; i < RTS_TILE_RES * RTS_TILE_RES; i++) {
    const r = rnd();
    let rr = rb, rg = gb, rbv = bb;
    if (r < pRare) { rr = r0; rg = g0; rbv = b0; }
    else if (r < pRare + pSpot) { rr = r1; rg = g1; rbv = b1; }
    const o = i * 4;
    px[o] = rr; px[o + 1] = rg; px[o + 2] = rbv; px[o + 3] = 255;
  }
  _rtsTileCache[key] = px;
  return px;
}

// пиксели оверлея (прозрачный фон + непрозрачные детали), кэш
function rtsMapOverlayPixels(oi, variant) {
  const key = 'o' + oi + ':' + variant;
  if (_rtsTileCache[key]) return _rtsTileCache[key];
  const O = RTS_OVERLAYS[oi];
  const rnd = rtsMapRng(Math.imul(oi + 1, 4813) ^ Math.imul(variant + 1, 67919) ^ 0xbeef);
  const px = new Uint8ClampedArray(RTS_TILE_RES * RTS_TILE_RES * 4); // всё прозрачно
  const N = RTS_TILE_RES;
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const o = (y * N + x) * 4;
    px[o] = (c >> 16) & 255; px[o + 1] = (c >> 8) & 255; px[o + 2] = c & 255; px[o + 3] = 255;
  };
  const c1 = O.color, c2 = O.color2;
  if (O.id === 'tuft') {
    // травинки: короткие вертикальные чёрточки с изгибом
    const blades = 3 + variant * 2;
    for (let b = 0; b < blades; b++) {
      const bx = 1 + Math.floor(rnd() * (N - 2));
      const by = 2 + Math.floor(rnd() * (N - 4));
      const h = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < h; k++) put(bx + (k > h - 2 ? (rnd() < 0.5 ? 1 : -1) : 0), by + k, rnd() < 0.7 ? c1 : c2);
    }
  } else if (O.id === 'pebble') {
    const n = 2 + variant;
    for (let p = 0; p < n; p++) {
      const px0 = 1 + Math.floor(rnd() * (N - 3));
      const py0 = 1 + Math.floor(rnd() * (N - 2));
      put(px0, py0, c1); put(px0 + 1, py0, rnd() < 0.5 ? c2 : c1);
      if (rnd() < 0.6) put(px0, py0 + 1, c2);
    }
  } else { // crack — тёмная ломаная
    const lines = 1 + variant;
    for (let l = 0; l < lines; l++) {
      let x = Math.floor(rnd() * N), y = 0;
      const len = 5 + Math.floor(rnd() * 6);
      for (let k = 0; k < len && y < N; k++) {
        put(x, y, rnd() < 0.8 ? c1 : c2);
        y++;
        if (rnd() < 0.45) x += rnd() < 0.5 ? -1 : 1;
        x = Math.max(0, Math.min(N - 1, x));
      }
    }
  }
  _rtsTileCache[key] = px;
  return px;
}

// ---------- свои тайлы из спрайт-библиотеки (провайдер ставит игра или редактор) ----------
// провайдер: (terrainId, { sprite, frame }) -> { w, h, data } | null
// возвращает пиксели кадра в ЛЮБОМ размере — mapgen сам ужимаёт до 16×16
let _rtsTileProvider = null;
function rtsMapSetTileProvider(fn) { _rtsTileProvider = fn; }

const _tileSourceCache = new Map();

function rtsMapResample(src, w, h, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(h - 1, Math.floor(y * h / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(w - 1, Math.floor(x * w / dw));
      const si = (sy * w + sx) * 4, di = (y * dw + x) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3] || 255;
    }
  }
  return out;
}

// пиксели тайла 16×16: свой спрайт (если задан и провайдер его отдаёт), иначе процедурный вариант
function rtsMapTileSource(ti, variant, cfg) {
  const id = RTS_TERRAINS[ti].id;
  const ct = cfg.tiles && cfg.tiles[id];
  if (ct && ct.sprite && _rtsTileProvider) {
    const ck = ct.sprite + ':' + (ct.frame | 0);
    let out = _tileSourceCache.get(ck);
    if (out === undefined) {
      try { out = _rtsTileProvider(id, ct) || null; } catch (e) { out = null; }
      if (out) out = rtsMapResample(out, out.w, out.h, RTS_TILE_RES, RTS_TILE_RES);
      _tileSourceCache.set(ck, out);
    }
    if (out) return out;
  }
  return rtsMapTilePixels(ti, variant);
}

// ---------- вычисление зон: слои по очереди ----------
// returns { zones: Uint8Array (индекс тайла), variants: Uint8Array (вариант клетки) }
function rtsMapCompute(cols, rows, cfg, seed) {
  cfg = rtsMapSanitize(cfg);
  const tIdx = {};
  RTS_TERRAINS.forEach((t, i) => { tIdx[t.id] = i; });
  const base = tIdx[cfg.baseTile];
  const zones = new Uint8Array(cols * rows).fill(base);
  const variants = new Uint8Array(cols * rows);
  // шум каждого слоя: соль = позиция слоя в списке (переставишь — карта другой)
  const fields = cfg.layers.map((L, li) => ({
    L, ti: tIdx[L.tile],
    fn: rtsMapNoise(seed, li * 1013 + 77, L.kind),
  }));
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx;
      for (const f of fields) {
        if (!f.L.enabled) continue;
        const n = f.fn(cx * f.L.freq, cy * f.L.freq);
        if (n >= f.L.lo) { zones[i] = f.ti; break; }
      }
      // вариант пиксель-арта клетки — детерминированно по сиду
      variants[i] = Math.floor(rtsMapHash2(cx, cy, seed, 555) * RTS_TERRAIN_COUNT) % RTS_TERRAIN_COUNT;
    }
  }
  return { zones, variants };
}

// ---------- рендер земли в canvas (базовые тайлы + дизеринг + оверлеи) ----------
// Bayer 4×4 — классическая матрица упорядоченного дизеринга
const RTS_BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function rtsMapRenderGround(cv, cols, rows, zones, variants, cfg, seed) {
  cfg = rtsMapSanitize(cfg);
  const N = RTS_TILE_RES;
  cv.width = cols * N; cv.height = rows * N;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(cv.width, cv.height);
  const data = img.data;

  const tileAt = (cx, cy) =>
    (cx < 0 || cy < 0 || cx >= cols || cy >= rows) ? zones[0] : zones[cy * cols + cx];
  const variantOf = (cx, cy) =>
    (cx < 0 || cy < 0 || cx >= cols || cy >= rows) ? variants[0] : variants[cy * cols + cx];

  _tileSourceCache.clear(); // провайдер мог поменять текстуры
  const ditherOn = cfg.dither !== false;

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const zi = cy * cols + cx;
      const self = zones[zi];
      const nL = tileAt(cx - 1, cy), nR = tileAt(cx + 1, cy), nU = tileAt(cx, cy - 1), nD = tileAt(cx, cy + 1);
      const boundary = (nL !== self || nR !== self || nU !== self || nD !== self);

      // быстрый путь: однородная клетка — копируем готовый тайл
      if (!boundary) {
        const px = rtsMapTileSource(self, variants[zi], cfg);
        for (let ly = 0; ly < N; ly++) {
          const rowO = ((cy * N + ly) * cv.width + cx * N) * 4;
          const srcO = ly * N * 4;
          data.set(px.subarray(srcO, srcO + N * 4), rowO);
        }
        continue;
      }

      // клетка на границе зон — переход между своими и соседними тайлами
      const pxSelf = rtsMapTileSource(self, variants[zi], cfg);
      // стороны с другим тайлом: расстояние от пикселя до этой стороны (в пикселях канваса)
      const sides = []; // { ti, var, d1, d2 } — d1/d2 по X и Y до грани
      if (nL !== self) sides.push({ ti: nL, vx: variantOf(cx - 1, cy), get: lx => lx });
      if (nR !== self) sides.push({ ti: nR, vx: variantOf(cx + 1, cy), get: lx => N - 1 - lx });
      if (nU !== self) sides.push({ ti: nU, vx: variantOf(cx, cy - 1), get: (lx, ly) => ly });
      if (nD !== self) sides.push({ ti: nD, vx: variantOf(cx, cy + 1), get: (lx, ly) => N - 1 - ly });

      for (let ly = 0; ly < N; ly++) {
        for (let lx = 0; lx < N; lx++) {
          // минимальное и второе минимальное расстояние до «чужих» сторон
          let d1 = 1e9, d2 = 1e9, side1 = null;
          for (const s of sides) {
            const d = (s.get.length === 1 ? s.get(lx) : s.get(lx, ly));
            if (d < d1) { d2 = d1; d1 = d; side1 = s; }
            else if (d < d2) d2 = d;
          }
          if (d2 > N) d2 = N; // одна «чужая» сторона — глубина внутри клетки
          let px = pxSelf;
          if (!ditherOn) {
            // жёсткая граница: тайл ближайшей стороны при d1 <= половины тайла
            px = (d1 * 2 < N) ? rtsMapTileSource(side1.ti, side1.vx, cfg) : pxSelf;
          } else {
            // УПОРЯДОЧЕННЫЙ ДИЗЕРИНГ (матрица Бейера 4×4):
            // у самой границы — плотная шахматка двух тайлов (50/50),
            // плотность линейно гаснет до нуля за полтайла вглубь.
            // Глаз смешивает два цвета палитры в «средний» тон —
            // плавный пиксель-арт переход вместо тёмных «полос».
            const f = 0.5 - d1 / N;
            if (f > 0) {
              const t = (RTS_BAYER4[(ly & 3) * 4 + (lx & 3)] + 0.5) / 16;
              if (t < f) px = rtsMapTileSource(side1.ti, side1.vx, cfg);
            }
          }
          const o = ((cy * N + ly) * cv.width + cx * N + lx) * 4;
          const lo = (ly * N + lx) * 4; // локальный смещение пикселя внутри тайла 16×16!
          data[o] = px[lo]; data[o + 1] = px[lo + 1]; data[o + 2] = px[lo + 2]; data[o + 3] = 255;
        }
      }
    }
  }

  // ---- оверлеи поверх: случайные клетки, случайный тип и вариант ----
  const ov = cfg.overlays;
  const oIdx = {};
  RTS_OVERLAYS.forEach((o, i) => { oIdx[o.id] = i; });
  const oTypes = (ov.types || []).map(t => oIdx[t]).filter(i => i !== undefined);
  if (oTypes.length && ov.chance > 0) {
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        if (rtsMapHash2(cx, cy, seed, 9001) >= ov.chance) continue;
        const oi = oTypes[Math.floor(rtsMapHash2(cx, cy, seed, 9002) * oTypes.length) % oTypes.length];
        const varr = Math.floor(rtsMapHash2(cx, cy, seed, 9003) * RTS_OVERLAY_VARIANTS) % RTS_OVERLAY_VARIANTS;
        const flip = rtsMapHash2(cx, cy, seed, 9004) < 0.5;
        const px = rtsMapOverlayPixels(oi, varr);
        for (let ly = 0; ly < N; ly++) {
          for (let lx = 0; lx < N; lx++) {
            const sx = flip ? N - 1 - lx : lx;
            const so = (ly * N + sx) * 4;
            if (px[so + 3] === 0) continue;
            const o = ((cy * N + ly) * cv.width + cx * N + lx) * 4;
            data[o] = px[so]; data[o + 1] = px[so + 1]; data[o + 2] = px[so + 2]; data[o + 3] = 255;
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return cv;
}

// convenience: всё в одном — canvas с картой по сиду и конфигу
function rtsMapCreateCanvas(cfg, seed, cols, rows) {
  const { zones, variants } = rtsMapCompute(cols, rows, cfg, seed);
  const cv = document.createElement('canvas');
  rtsMapRenderGround(cv, cols, rows, zones, variants, cfg, seed);
  return cv;
}

// сколько тайлов влезает в мир заданного размера
function rtsMapGridFor(worldW, worldH) {
  return {
    cols: Math.ceil(worldW / RTS_TILE_WORLD),
    rows: Math.ceil(worldH / RTS_TILE_WORLD),
  };
}