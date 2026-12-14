// ================= Общие данные игры: дефолты + хранилище =================
// Этот файл использует РЕДАКТОР (editor.html). Игра (index.html / game.js)
// загружает контент из ФАЙЛА rts_content.json (fetch), а не из localStorage.
//
// Роль localStorage здесь — только ЧЕРНОВИК РЕДАКТОРА (чтобы правки не терялись
// при случайной перезагрузке страницы редактора). Игру он не касается.
// Итоговый контент для игры — rts_content.json в папке игры:
// «💾 Сохранить» в редакторе пишет в этот файл (или скачивает его,
// если браузер не умеет писать в файлы напрямую).

const RTS_STORAGE_KEY = 'rts_content_v1';

// ================= единый сид-рандом игры =================
// ВСЕ генерации и геймплейные рандомы идут через этот поток (не для анимаций,
// частиц и звуков — там можно оставить Math.random). Сид создаётся случайно
// в начале игры (rtsNewSeed) и используется и для генерации карты (mapgen.js),
// и для расстановки ресурсов/юнитов — одна и та же карта при одном сиде.
let RTS_SEED = 0;
let _rtsRngState = 0;

function rtsSeed() { return RTS_SEED; }

// новый случайный сид + сброс потока (вызывается в начале игры)
function rtsNewSeed() {
  RTS_SEED = (Math.random() * 4294967296) >>> 0;
  _rtsRngState = RTS_SEED || 1;
  return RTS_SEED;
}

function rtsRand() {
  _rtsRngState = (_rtsRngState + 0x6D2B79F5) | 0;
  let t = _rtsRngState;
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function rtsRandInt(a, b) { return a + Math.floor(rtsRand() * (b - a + 1)); }
function rtsRandF(a, b) { return a + rtsRand() * (b - a); }

// путь к PNG-ресурсу спрайта в папке игры (те же файлы использует игра)
function spriteAssetPath(id) { return 'assets/sprites/' + encodeURIComponent(id) + '.png'; }

// ---- стандартные юниты ----
const DEFAULT_UNIT_TYPES = {
  worker: {
    name: 'Рабочий', icon: '👷', sprite: 'worker',
    attackType: 'melee',   // 'melee' — ближний бой | 'ranged' — дальний бой
    damage: 3, hp: 40, speed: 90, range: 24, radius: 9,
    cost: 10, trainTime: 4,
    isWorker: true,        // добывает золото и строит здания
  },
  warrior: {
    name: 'Мечник', icon: '⚔️', sprite: 'warrior',
    attackType: 'melee',
    damage: 8, hp: 80, speed: 110, range: 34, radius: 11,
    cost: 20, trainTime: 6,
  },
};

// ---- стандартные постройки ----
const DEFAULT_BUILDING_TYPES = {
  townhall: {
    name: 'Ратуша', icon: '🏰', sprite: 'townhall',
    prereq: null,          // требуемое здание (null — не требуется)
    hp: 500, size: 70,
    cost: 150, buildTime: 12,
    canAttack: false,      // может ли атаковать
    attack: null,          // { type, damage, range, cooldown } если canAttack
    produces: ['worker'],  // список юнитов, которых даёт здание
    role: 'townhall',      // сдача золота; потеря = поражение
  },
  barracks: {
    name: 'Казарма', icon: '🛡️', sprite: 'barracks',
    prereq: 'townhall',
    hp: 350, size: 56,
    cost: 100, buildTime: 8,
    canAttack: false,
    attack: null,
    produces: ['warrior'],
  },
  tower: {
    name: 'Башня', icon: '🗼', sprite: 'tower',
    prereq: 'barracks',
    hp: 300, size: 48,
    cost: 75, buildTime: 6,
    canAttack: true,
    attack: { type: 'ranged', damage: 12, range: 260, cooldown: 1.5 },
    produces: [],
  },
};

// ключи, без которых игра не работает (спавн стартовых юнитов, ИИ-волны, поражение)
const RTS_REQUIRED_UNITS = ['worker', 'warrior'];
const RTS_REQUIRED_BUILDINGS = ['townhall'];

// ---- стандартные ресурсы (генерация на карте) ----
// gen: 'forest' — кластеры деревьев (декор, как лес по умолчанию);
//      'scatter' — разбросанные добываемые источники (как золото сейчас);
//      'cluster' — как scatter, но источниками по 2–11 штук кучками рядом.
// count — частотность: кластеров леса / источников на карте / групп.
// amount — сколько золота хранит источник (вариация внешнего вида — по остатку).
// amount — сколько золота хранит источник (вариация внешнего вида — по остатку).
// showAmount — как показывать остаток на сцене: 'always' — всегда,
//              'hover' — только при наведении мыши на источник.
const DEFAULT_RESOURCES = {
  forest:   { name: 'Лес', icon: '🌲', gen: 'forest',  count: 7,  amount: 0,    nearBase: false, showAmount: 'always', customSprite: null, customFrame: 0 },
  gold:     { name: 'Золотая жила', icon: '💰', gen: 'scatter', count: 22, amount: 100,  nearBase: false, showAmount: 'always', customSprite: null, customFrame: 0 },
  richgold: { name: 'Богатая жила', icon: '✨', gen: 'scatter', count: 3,  amount: 1000, nearBase: true,  showAmount: 'always', customSprite: null, customFrame: 0 },
};

// ================= Пользовательские спрайты (PNG и спрайт-листы) =================
// Хранятся в localStorage как dataURL. Формат записи:
// { name, dataURL, frames: [{x, y, w, h}, ...], fps? }
// Одиночный PNG = 1 кадр на всю картинку; для листа кадры размечаются в редакторе.
const RTS_SPRITES_KEY = 'rts_sprites_v1';

function loadRTSSprites() {
  try {
    const raw = localStorage.getItem(RTS_SPRITES_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') return d;
    }
  } catch (e) { /* повреждённые данные */ }
  return {};
}

function saveRTSSprites(lib) {
  localStorage.setItem(RTS_SPRITES_KEY, JSON.stringify(lib));
}

function resetRTSSprites() {
  try { localStorage.removeItem(RTS_SPRITES_KEY); } catch (e) { /* noop */ }
}

// ---- утилиты ----
function rtsCloneDefaults() {
  return JSON.parse(JSON.stringify({ units: DEFAULT_UNIT_TYPES, buildings: DEFAULT_BUILDING_TYPES, resources: DEFAULT_RESOURCES }));
}

// подставляет недостающие поля из дефолтов и чинит ссылки (prereq/produces).
// Кто кого производит — определяется только списком produces у постройки.
function rtsSanitize(content, sprites) {
  sprites = sprites || loadRTSSprites();
  const out = { units: {}, buildings: {} };
  const unitKeys = Object.keys(content.units || {});
  const bldKeys = Object.keys(content.buildings || {});
  for (const k of bldKeys) {
    const d = Object.assign({}, DEFAULT_BUILDING_TYPES[k] || {}, content.buildings[k] || {});
    if (d.prereq && !bldKeys.includes(d.prereq)) d.prereq = null;
    if (!Array.isArray(d.produces)) d.produces = [];
    d.produces = d.produces.filter(u => unitKeys.includes(u));
    if (!d.attack) d.attack = null;
    if (d.customSprite && !sprites[d.customSprite]) d.customSprite = null;
    out.buildings[k] = d;
  }
  for (const k of unitKeys) {
    const d = Object.assign({}, DEFAULT_UNIT_TYPES[k] || {}, content.units[k] || {});
    delete d.from; // устаревшее поле: производство теперь задаётся только через produces построек
    if (d.customSprite && !sprites[d.customSprite]) d.customSprite = null;
    out.units[k] = d;
  }
  // ресурсы: недостающие поля — из дефолтов, генерация — только из известных типов
  const resOut = {};
  for (const k of Object.keys(content.resources || {})) {
    const d = Object.assign({}, DEFAULT_RESOURCES[k] || {}, content.resources[k] || {});
    if (!['forest', 'scatter', 'cluster'].includes(d.gen)) d.gen = 'scatter';
    d.count = Math.max(0, Math.floor(Number(d.count)) || 0);
    d.amount = Math.max(0, Math.floor(Number(d.amount)) || 0);
    d.nearBase = !!d.nearBase;
    if (!['always', 'hover'].includes(d.showAmount)) d.showAmount = 'always';
    if (d.customSprite && !sprites[d.customSprite]) d.customSprite = null;
    resOut[k] = d;
  }
  out.resources = resOut;
  // настройки генерации карты (mapgen.js) — если есть, чиним и пропускаем дальше
  if (content.mapgen) out.mapgen = rtsMapSanitize(content.mapgen);
  return out;
}

// загрузка ЧЕРНОВИКА редактора из localStorage (для игры не используется!
// игра читает rts_content.json)
function loadRTSContent() {
  try {
    const raw = localStorage.getItem(RTS_STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.units && d.buildings) return rtsSanitize({ units: d.units, buildings: d.buildings, resources: d.resources || DEFAULT_RESOURCES, mapgen: d.mapgen || null });
    }
  } catch (e) { /* повреждённые данные — используем дефолты */ }
  return rtsCloneDefaults();
}

// когда черновик последний раз записывался (0 — если не записывался).
// Нужен редактору, чтобы решить, что свежее: черновик или rts_content.json
function readRTSDraftSavedAt() {
  try {
    const raw = localStorage.getItem(RTS_STORAGE_KEY);
    if (!raw) return 0;
    const d = JSON.parse(raw);
    return (d && d._savedAt) || 0;
  } catch (e) { return 0; }
}

function saveRTSContent(units, buildings, resources, mapgen) {
  const d = { units, buildings, resources: resources || {}, _savedAt: Date.now() };
  if (mapgen) d.mapgen = mapgen;
  localStorage.setItem(RTS_STORAGE_KEY, JSON.stringify(d));
}

// нормализация произвольного JSON-контента (строка или объект) БЕЗ записи в хранилище.
// Используется ИГРОЙ при чтении rts_content.json.
// Возвращает { units, buildings, sprites }.
function normalizeRTSContent(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  if (!d || !d.units || !d.buildings) throw new Error('Неверный формат файла');
  // старых файлов без resources нет — тогда подставляем стандартную генерацию
  const clean = rtsSanitize({ units: d.units, buildings: d.buildings, resources: d.resources || DEFAULT_RESOURCES, mapgen: d.mapgen || null }, d.sprites || {});
  const sprites = (d.sprites && typeof d.sprites === 'object') ? d.sprites : {};
  return { units: clean.units, buildings: clean.buildings, resources: clean.resources, sprites, mapgen: clean.mapgen || null };
}

function resetRTSContent() {
  localStorage.removeItem(RTS_STORAGE_KEY);
  return rtsCloneDefaults();
}

function exportRTSContent(units, buildings, resources, sprites, mapgen) {
  // _updatedAt — чтобы принимающая сторона (редактор на другом ПК) понимала свежесть файла
  const out = { units, buildings, resources: resources || {}, sprites: sprites || {}, _updatedAt: Date.now() };
  if (mapgen) out.mapgen = mapgen;
  return JSON.stringify(out, null, 2);
}

function importRTSContent(json) {
  const clean = normalizeRTSContent(json);
  saveRTSContent(clean.units, clean.buildings, clean.resources, clean.mapgen);
  // библиотека ЗАМЕНЯЕТСЯ содержимым файла целиком — даже если у спрайтов
  // нет dataURL (в игровом rts_content.json они хранятся PNG-файлами в
  // assets/sprites). Картинки для таких спрайтов редактор догружает
  // отдельным шагом (hydrateSpriteImages в editor.js).
  saveRTSSprites(clean.sprites || {});
  return clean;
}

// уникальный ключ для нового юнита/постройки/спрайта
function rtsNewKey(existing, prefix) {
  let n = 1;
  while (existing.includes(prefix + n)) n++;
  return prefix + n;
}