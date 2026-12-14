// ================= Редактор Mini RTS =================
// Отдельная страница: создание / изменение / удаление построек и юнитов.
// Игра (index.html) читает контент из ФАЙЛА rts_content.json в папке игры,
// а спрайты/спрайт-листы — из файлов-ресурсов assets/sprites/<id>.png.
// «📁 Папка игры…» — лучшая привязка: «Сохранить» пишет в папку и JSON,
// и PNG-спрайты (игра подгружает их из ресурсов). «📂 Файл…» — привязка только
// к JSON (спрайты едут внутри него как dataURL). Если браузер не умеет писать
// в файлы — «Сохранить» скачивает rts_content.json (кладётся в папку игры сам).
// localStorage здесь — только черновик редактора, игра его НЕ читает.

let content = loadRTSContent(); // { units: {...}, buildings: {...} } — черновик
let sprites = loadRTSSprites(); // библиотека пользовательских PNG/листов
let dirty = false;

// системные PNG-заглушки игры (им вместо процедурной графики): всегда есть в
// библиотеке, удалить из редактора нельзя (помечены builtin: true)
function ensureBuiltinSprites() {
  const list = [
    ['blank-unit', 'blank-unit.png (заглушка юнита)', 64],
    ['blank-building', 'blank-building.png (заглушка постройки)', 128],
    ['blank-ore', 'blank-ore.png (заглушка ресурса)', 64],
  ];
  let added = false;
  for (const [id, name, size] of list) {
    if (!sprites[id]) { sprites[id] = { name: name, builtin: true, frames: [{ x: 0, y: 0, w: size, h: size }] }; added = true; }
    // у системных заглушек размеры кадров фиксированы — чиним устаревшие метаданные
    else if (sprites[id].builtin) sprites[id].frames = [{ x: 0, y: 0, w: size, h: size }];
  }
  if (added) saveRTSSprites(sprites);
}
ensureBuiltinSprites(); // подхватываем заглушки и в старых черновиках

const $ = (sel) => document.querySelector(sel);

// ---------------- превью спрайтов на canvas ----------------
// Процедурной графики в игре больше нет: без своего спрайта объект выглядит
// как PNG-заглушка (blank-*), поэтому превью тоже показывает заглушку —
// картинку берём из assets/sprites/<id>.png (рядом всегда есть RTS-сервер).
const BLANK_BY_KIND = { unit: 'blank-unit', building: 'blank-building', resource: 'blank-ore' };

function drawPreview(canvas, def, kind) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // свой спрайт из библиотеки (PNG / лист с кадрами)
  const spr = def.customSprite ? sprites[def.customSprite] : null;
  if (spr && spr.dataURL) {
    const img = new Image();
    img.onload = () => {
      const frames = (spr.frames && spr.frames.length) ? spr.frames : [{ x: 0, y: 0, w: img.width, h: img.height }];
      const f = frames[Math.min(Math.max(0, def.customFrame || 0), frames.length - 1)];
      const px = (def.pivotX != null) ? def.pivotX : 0.5;
      const py = (def.pivotY != null) ? def.pivotY : 0.5;
      // если ВКЛЮЧЁН форс-размер — рисуем в РЕАЛЬНОМ масштабе (1 px канваса = 1 px игры,
      // с ограничением по канвасу); иначе просто вписываем кадр в превью
      const forced = def.spriteSizeForced ? Number(def.spriteSize) : 0;
      let s;
      if (isFinite(forced) && forced > 0) {
        s = Math.min(forced / Math.max(f.w, f.h), (canvas.width - 8) / f.w, (canvas.height - 8) / f.h);
      } else {
        s = Math.min(canvas.width / f.w, canvas.height / f.h, 1);
      }
      const dw = f.w * s, dh = f.h * s;
      // пивот: точка (px, py) кадра оказывается в центре превью — как позиция юнита в игре
      ctx.save();
      ctx.imageSmoothingEnabled = s < 1;
      ctx.drawImage(img, f.x, f.y, f.w, f.h, canvas.width / 2 - px * dw, canvas.height / 2 - py * dh, dw, dh);
      // крестик в центре = точка привязки (пивот)
      ctx.strokeStyle = 'rgba(255,60,60,0.9)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(canvas.width / 2 - 6, canvas.height / 2); ctx.lineTo(canvas.width / 2 + 6, canvas.height / 2);
      ctx.moveTo(canvas.width / 2, canvas.height / 2 - 6); ctx.lineTo(canvas.width / 2, canvas.height / 2 + 6);
      ctx.stroke();
      ctx.restore();
    };
    img.src = spr.dataURL;
    return;
  }
  if (spr) { // спрайт есть, но картинки нет (импорт из файла без dataURL и не удалось скачать)
    ctx.fillStyle = '#48576e'; ctx.font = '11px "Pixelify Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('нет картинки', canvas.width / 2, canvas.height / 2);
    ctx.fillText('откройте через RTS.exe', canvas.width / 2, canvas.height / 2 + 14);
    return;
  }
  // заглушка: рисуем PNG-заглушку нужного типа. Форс-размер — в реальном масштабе,
  // иначе вписываем в превью
  const img = new Image();
  img.onload = () => {
    ctx.imageSmoothingEnabled = false;
    const forced = def.spriteSizeForced ? Number(def.spriteSize) : 0;
    let s;
    if (isFinite(forced) && forced > 0) {
      s = Math.min(forced / Math.max(img.width, img.height), (canvas.width - 8) / img.width, (canvas.height - 8) / img.height);
    } else {
      s = Math.min(canvas.width / img.width, canvas.height / img.height, 0.75);
    }
    const dw = img.width * s, dh = img.height * s;
    ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  };
  img.onerror = () => {
    ctx.fillStyle = '#48576e'; ctx.font = '11px "Pixelify Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('нет заглушки', canvas.width / 2, canvas.height / 2);
  };
  img.src = spriteAssetPath(BLANK_BY_KIND[kind] || 'blank-unit');
}

// блок «свой спрайт» для карточки юнита/постройки/ресурса.
// kind: 'unit' | 'building' | 'resource' — определяет заглушку по умолчанию
function customSpriteHTML(def, kind) {
  const isBuilding = kind === 'building';
  const blankName = BLANK_BY_KIND[kind] || 'blank-unit';
  const opts = '<option value=""' + (!def.customSprite ? ' selected' : '') + '>— заглушка игры (' + blankName + ') —</option>' +
    Object.entries(sprites).map(([id, s]) =>
      '<option value="' + id + '"' + (def.customSprite === id ? ' selected' : '') + '>' +
      s.name + ((s.frames && s.frames.length > 1) ? ' (' + s.frames.length + ' кадров)' : '') + '</option>').join('');
  const spr = def.customSprite ? sprites[def.customSprite] : null;
  let frameField = '';
  if (spr && spr.frames && spr.frames.length > 1) {
    frameField = '<div class="field"><label>🎞 Какой кадр использовать</label><select data-f="customFrame">' +
      spr.frames.map((f, i) => '<option value="' + i + '"' + ((def.customFrame || 0) === i ? ' selected' : '') + '>Кадр ' + (i + 1) + ' (' + f.w + '×' + f.h + ')</option>').join('') +
      '</select></div>';
  }
  // РАЗМЕР СПРАЙТА: по умолчанию размер = ЧИСЛО ПИКСЕЛЕЙ спрайта (пиксельная
  // мерка, едино для всех спрайтов). Форс-размер — ВРЕМЕННЫЙ инструмент (пока
  // художники не исправят спрайт): включается отдельным ФЛАГОМ, и только тогда
  // поле px активно. Игровой размер коллизий/выбора — в «⚙ Механики и цифры».
  const forcedOn = !!def.spriteSizeForced;
  const sizeField =
    '<div class="field"><label><input type="checkbox" data-f="spriteSizeForced"' + (forcedOn ? ' checked' : '') + '> 🔍 Включить форс-размер спрайта</label>' +
    '<div class="hint-note">Выключено (по умолчанию) — размер берётся из числа пикселей спрайта.</div>' +
    '<input type="number" step="2" min="0" placeholder="px по длинной стороне" value="' + (def.spriteSize != null && def.spriteSize > 0 ? def.spriteSize : '') + '" data-bind="spriteSize"' + (forcedOn ? '' : ' disabled') + '></div>';
  // пивот — точка привязки спрайта к позиции (крестик на превью).
  // X и Y — одна строка на две колонки; расшифровка 0/0.5/1 — в подсказке label
  let lookField = '';
  if (def.customSprite) {
    lookField =
      '<div class="pivot-row">' +
        '<div class="field"><label title="0 = лево, 0.5 = центр, 1 = право">📍 Пивот X</label>' +
          '<input type="number" step="0.05" min="0" max="1" value="' + (def.pivotX != null ? def.pivotX : 0.5) + '" data-bind="pivotX"></div>' +
        '<div class="field"><label title="0 = верх, 0.5 = центр, 1 = низ">📍 Пивот Y</label>' +
          '<input type="number" step="0.05" min="0" max="1" value="' + (def.pivotY != null ? def.pivotY : 0.5) + '" data-bind="pivotY"></div>' +
      '</div>';
  }
  return '<div class="custom-box"><div class="fields">' +
    '<div class="field"><label>🖼 Свой спрайт (PNG / спрайт-лист)</label><select data-f="customSprite">' + opts + '</select></div>' +
    frameField + sizeField + lookField +
    '<div class="field"><label>Загрузить новый</label><div class="up-btns">' +
      '<button class="btn" data-up="png" title="Обычная PNG-картинка — один кадр на всё изображение">＋ PNG…</button>' +
      '<button class="btn" data-up="sheet" title="PNG-лист с несколькими кадрами — откроется разметка">＋ Лист…</button>' +
    '</div></div>' +
  '</div>' +
  '<div class="hint-note">🔍 Размер по умолчанию = число пикселей спрайта (единая мерка для всех). Форс-размер — временная мера: включите флаг и задайте px по длинной стороне. ⭕ Радиус / 📐 Размер (в «⚙ Механики и цифры») — игровой размер коллизий и выбора, на картинку не влияет. 📍 Пивот — точка привязки (крестик на превью).</div>' +
  '</div>';
}

// ---------------- helpers ----------------
function num(v, dflt) { const n = parseFloat(v); return isNaN(n) ? dflt : n; }

function markDirty() {
  dirty = true;
  $('#btnSave').classList.add('btn-dirty'); // подсветка: есть что сохранять
  showStatus('Есть несохранённые изменения', false);
}

let statusTimer = null;
function showStatus(text, isErr) {
  const el = $('#status');
  el.textContent = text;
  el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(statusTimer);
  if (!isErr || text === 'Сохранено ✓ — перезапустите игру') {
    statusTimer = setTimeout(() => { el.className = ''; }, 2500);
  }
}

function fieldNum(label, value, onInput, step) {
  return '<div class="field"><label>' + label + '</label>' +
    '<input type="number" step="' + (step || 1) + '" value="' + value + '" data-bind="' + onInput + '"></div>';
}

// ---------------- вкладки внутри карточек ----------------
// карточка делится на две части: «Механики и цифры» (все параметры) и
// «Внешний вид» (свой спрайт и его размер/пивот). Состояние вкладок
// запоминается между перерисовками render().
const cardTabState = {};
function cardTabHTML(type, key, mechHTML, lookHTML) {
  const t = cardTabState[type + ':' + key] || 'mech';
  return '<div class="card-tabs">' +
    '<button type="button" class="cardtab' + (t === 'mech' ? ' active' : '') + '" data-cardtab="mech">⚙ Механики и цифры</button>' +
    '<button type="button" class="cardtab' + (t === 'look' ? ' active' : '') + '" data-cardtab="look">🎨 Внешний вид</button>' +
  '</div>' +
  '<div class="card-tabpage' + (t === 'mech' ? '' : ' hidden') + '">' + mechHTML + '</div>' +
  '<div class="card-tabpage' + (t === 'look' ? '' : ' hidden') + '">' + lookHTML + '</div>';
}

// ---------------- постройки ----------------
function buildingCardHTML(key, def) {
  const locked = RTS_REQUIRED_BUILDINGS.includes(key);
  const bldKeys = Object.keys(content.buildings).filter(k => k !== key);
  const unitKeys = Object.keys(content.units);
  const atk = def.attack || { type: 'ranged', damage: 10, range: 200, cooldown: 1 };

  const prereqOptions = '<option value=""' + (def.prereq ? '' : ' selected') + '>— не требуется —</option>' +
    bldKeys.map(k => '<option value="' + k + '"' + (def.prereq === k ? ' selected' : '') + '>' +
      content.buildings[k].icon + ' ' + content.buildings[k].name + '</option>').join('');

  const produces = unitKeys.map(u => {
    const ud = content.units[u];
    const checked = (def.produces || []).includes(u) ? ' checked' : '';
    return '<label><input type="checkbox" data-produces="' + u + '"' + checked + '> ' + ud.icon + ' ' + ud.name + '</label>';
  }).join('') || '<span class="empty-note">нет юнитов</span>';

  // вкладка «Механики и цифры»: все игровые параметры постройки
  const mechHTML =
    '<div class="fields">' +
      '<div class="field"><label>Требуется построить сначала</label>' +
        '<select data-f="prereq">' + prereqOptions + '</select></div>' +
      fieldNum('💰 Цена', def.cost, 'cost') +
      fieldNum('⏱ Время постройки (сек)', def.buildTime, 'buildTime') +
      fieldNum('❤ Здоровье', def.hp, 'hp') +
      fieldNum('📐 Размер', def.size, 'size') +
      '<div class="field wide check-field">' +
        '<input type="checkbox" id="atk_' + key + '"' + (def.canAttack ? ' checked' : '') + ' data-f="canAttack">' +
        '<label for="atk_' + key + '">Может атаковать</label>' +
      '</div>' +
    '</div>' +
    '<div class="attack-box' + (def.canAttack ? '' : ' hidden') + '">' +
      '<div class="fields">' +
        '<div class="field"><label>Тип атаки</label><select data-a="type">' +
          '<option value="melee"' + (atk.type === 'melee' ? ' selected' : '') + '>Ближний</option>' +
          '<option value="ranged"' + (atk.type === 'ranged' ? ' selected' : '') + '>Дальний</option>' +
        '</select></div>' +
        fieldNum('💥 Урон', atk.damage, 'damage') +
        fieldNum('🎯 Дальность', atk.range, 'range') +
        fieldNum('⏳ Перезарядка (сек)', atk.cooldown, 'cooldown', 0.1) +
      '</div>' +
    '</div>' +
    '<div class="produces-box" style="margin-top:6px"><div class="pl">🏭 Производит юнитов:</div>' + produces + '</div>';

  // вкладка «Внешний вид»: только кастомный спрайт (процедурного спрайта больше нет)
  const lookHTML = customSpriteHTML(def, 'building');

  return '<div class="card' + (locked ? ' card-locked' : '') + '" data-key="' + key + '" data-type="building">' +
    '<div class="card-left">' +
      '<canvas class="preview" width="120" height="120"></canvas>' +
      '<input class="icon-input" data-f="icon" value="' + def.icon + '" maxlength="4" title="Иконка (эмодзи)">' +
      '<span class="key-label">id: ' + key + (locked ? ' 🔒' : '') + '</span>' +
    '</div>' +
    '<div class="card-right">' +
      '<div class="card-head">' +
        '<input class="name-input" data-f="name" value="' + def.name + '" placeholder="Название">' +
        (locked ? '<span title="Эта постройка нужна игре — её нельзя удалить">🔒</span>'
                : '<button class="btn-danger" data-del title="Удалить постройку">🗑</button>') +
      '</div>' +
      cardTabHTML('building', key, mechHTML, lookHTML) +
      (locked ? '<div class="warn-note">Ключевая постройка: сдача золота, её потеря = поражение. Удаление и смена id заблокированы.</div>' : '') +
    '</div>' +
  '</div>';
}

// ---------------- юниты ----------------
function unitCardHTML(key, def) {
  const locked = RTS_REQUIRED_UNITS.includes(key);
  // кто производит юнита — видно только на карточках построек (галочки «производит»)
  const hasProducer = Object.values(content.buildings)
    .some(b => (b.produces || []).includes(key));

  // вкладка «Механики и цифры»: все боевые/экономические параметры юнита
  const mechHTML =
    '<div class="fields">' +
      '<div class="field"><label>🗡 Тип атаки</label><select data-f="attackType">' +
        '<option value="melee"' + (def.attackType === 'melee' ? ' selected' : '') + '>Ближний бой</option>' +
        '<option value="ranged"' + (def.attackType === 'ranged' ? ' selected' : '') + '>Дальний бой</option>' +
      '</select></div>' +
      '<div class="field wide check-field">' +
        '<input type="checkbox" id="wk_' + key + '"' + (def.isWorker ? ' checked' : '') + ' data-f="isWorker">' +
        '<label for="wk_' + key + '">👷 Рабочий (добывает золото и строит здания)</label>' +
      '</div>' +
      fieldNum('💥 Урон', def.damage, 'damage') +
      fieldNum('❤ Здоровье', def.hp, 'hp') +
      fieldNum('🏃 Скорость', def.speed, 'speed') +
      fieldNum('🎯 Макс. дальность атаки', def.range, 'range') +
      fieldNum('⭕ Радиус (размер)', def.radius, 'radius', 0.5) +
      fieldNum('💰 Цена', def.cost, 'cost') +
      fieldNum('⏱ Время обучения (сек)', def.trainTime, 'trainTime') +
    '</div>';

  // вкладка «Внешний вид»: кастомный спрайт, размер/пивот, ориентация
  const lookHTML = customSpriteHTML(def, 'unit') +
    '<div class="field wide check-field">' +
      '<input type="checkbox" id="fl_' + key + '"' + (def.spriteFacesLeft ? ' checked' : '') + ' data-f="spriteFacesLeft">' +
      '<label for="fl_' + key + '" title="Если картинка юнита нарисована смотрющей ВЛЕВО — отметьте, и разворот при ходьбе будет наоборот">🪞 Спрайт изначально смотрит влево (разворот наоборот)</label>' +
    '</div>';

  return '<div class="card' + (locked ? ' card-locked' : '') + '" data-key="' + key + '" data-type="unit">' +
    '<div class="card-left">' +
      '<canvas class="preview" width="120" height="120"></canvas>' +
      '<input class="icon-input" data-f="icon" value="' + def.icon + '" maxlength="4" title="Иконка (эмодзи)">' +
      '<span class="key-label">id: ' + key + (locked ? ' 🔒' : '') + '</span>' +
    '</div>' +
    '<div class="card-right">' +
      '<div class="card-head">' +
        '<input class="name-input" data-f="name" value="' + def.name + '" placeholder="Название">' +
        (locked ? '<span title="Эти юниты нужны игре — их нельзя удалить">🔒</span>'
                : '<button class="btn-danger" data-del title="Удалить юнита">🗑</button>') +
      '</div>' +
      cardTabHTML('unit', key, mechHTML, lookHTML) +
      (def.attackType === 'ranged' && (def.range || 0) < 60 ? '<div class="warn-note">⚠ Дальность мала (' + def.range + ') — стрелок будет бить «в упор». Поставьте хотя бы 120–200.</div>' : '') +
      (hasProducer ? '' : '<div class="warn-note">⚠ Ни одна постройка не производит этого юнита — отметьте его галочкой «производит» на карточке нужной постройки, иначе в игре он будет недоступен.</div>') +
      (locked ? '<div class="warn-note">Этот юнит нужен игровому процессу (стартовый юнит / волны врагов) — удаление заблокировано.</div>' : '') +
    '</div>' +
  '</div>';
}

// ---------------- ресурсы ----------------
function resourceCardHTML(key, def) {
  const gen = def.gen || 'scatter';
  const countLabel = gen === 'forest' ? '🔢 Частотность (кластеров леса на карте)'
    : gen === 'cluster' ? '🔢 Частотность (групп — в каждой 2–11 источников)'
    : '🔢 Частотность (источников на карте)';
  const genNote = gen === 'forest' ? 'Деревья — декор: кластерами, как лес в стандартной карте (не добываются).'
    : gen === 'cluster' ? 'Источники появляются кучками: от 2 до 11 штук рядом друг с другом.'
    : 'Одиночные источники, расставленные по карте случайно.';
  const mechHTML =
    '<div class="fields">' +
      '<div class="field"><label>🌍 Вид генерации</label><select data-f="gen">' +
        '<option value="forest"' + (gen === 'forest' ? ' selected' : '') + '>🌲 Лес (кластеры деревьев, декор)</option>' +
        '<option value="scatter"' + (gen === 'scatter' ? ' selected' : '') + '>💰 Разбросано (как золото сейчас)</option>' +
        '<option value="cluster"' + (gen === 'cluster' ? ' selected' : '') + '>🪙 Группами по 2–11 штук (как золото, но кучками)</option>' +
      '</select></div>' +
      fieldNum(countLabel, def.count, 'count') +
      (gen !== 'forest'
        ? fieldNum('💰 Золота в источнике', def.amount, 'amount') +
          '<div class="field"><label>🔢 Отображение количества</label><select data-f="showAmount">' +
            '<option value="always"' + ((def.showAmount || 'always') === 'always' ? ' selected' : '') + '>Всегда (тёмная подложка под источником)</option>' +
            '<option value="hover"' + (def.showAmount === 'hover' ? ' selected' : '') + '>Только при наведении мыши</option>' +
          '</select></div>' +
          (gen === 'scatter'
            ? '<div class="field wide check-field">' +
                '<input type="checkbox" id="nb_' + key + '"' + (def.nearBase ? ' checked' : '') + ' data-f="nearBase">' +
                '<label for="nb_' + key + '" title="Как богатая жила: первый источник появится рядом с ратушей игрока">Первый источник рядом с базой</label>' +
              '</div>'
            : '')
        : '') +
    '</div>' +
    '<div class="hint-note">' + genNote + ' Свой спрайт меняет вид источника на карте; размер постоянный на весь срок жизни источника.</div>';
  const lookHTML = customSpriteHTML(def, 'resource');
  return '<div class="card" data-key="' + key + '" data-type="resource">' +
    '<div class="card-left">' +
      '<canvas class="preview" width="120" height="120"></canvas>' +
      '<input class="icon-input" data-f="icon" value="' + def.icon + '" maxlength="4" title="Иконка (эмодзи)">' +
      '<span class="key-label">id: ' + key + '</span>' +
    '</div>' +
    '<div class="card-right">' +
      '<div class="card-head">' +
        '<input class="name-input" data-f="name" value="' + def.name + '" placeholder="Название">' +
        '<button class="btn-danger" data-del title="Удалить ресурс">🗑</button>' +
      '</div>' +
      cardTabHTML('resource', key, mechHTML, lookHTML) +
    '</div>' +
  '</div>';
}

// ---------------- рендер ----------------
function render() {
  const bl = $('#buildingList');
  const ul = $('#unitList');
  const rl = $('#resourceList');
  bl.innerHTML = Object.entries(content.buildings).map(([k, d]) => buildingCardHTML(k, d)).join('') ||
    '<div class="empty-note">Нет построек. Добавьте хотя бы одну — юниты производятся из зданий.</div>';
  ul.innerHTML = Object.entries(content.units).map(([k, d]) => unitCardHTML(k, d)).join('') ||
    '<div class="empty-note">Нет юнитов.</div>';
  rl.innerHTML = Object.entries(content.resources || {}).map(([k, d]) => resourceCardHTML(k, d)).join('') ||
    '<div class="empty-note">Нет ресурсов — на карте не будет ни золота, ни леса.</div>';

  // рисуем превью
  for (const card of document.querySelectorAll('.card')) {
    redrawCardPreview(card);
  }
  renderSpriteLibrary();
  renderMapLayers();
  renderTileCards();
}

// ------- 🌫 Слои генерации земли (общий модуль mapgen.js) -------
// Состояние живёт в content.mapgen (сохраняется в rts_content.json — игра
// рисует землю тем же кодом с тем же сидом). Превью — детерминированно.
let _mgPreviewTimer = null;

function ensureMapgen() {
  if (!content.mapgen) content.mapgen = rtsMapSanitize({});
  return content.mapgen;
}

function mapLayerHTML(L, i) {
  const tileOpts = RTS_TERRAINS.map(t =>
    '<option value="' + t.id + '"' + (t.id === L.tile ? ' selected' : '') + '>' + t.name + '</option>').join('');
  const kinds = [['value', 'крупные пятна (value)'], ['fbm', 'изломанная дробь (fbm)'], ['ridge', 'прожилки (ridge)']]
    .map(([k, lab]) => '<option value="' + k + '"' + (k === L.kind ? ' selected' : '') + '>' + lab + '</option>').join('');
  return '<div class="maplayer-row">' +
    '<span class="mg-num">' + (i + 1) + '</span>' +
    '<select data-mgl="tile" data-i="' + i + '">' + tileOpts + '</select>' +
    '<select data-mgl="kind" data-i="' + i + '">' + kinds + '</select>' +
    '<label>частота <input type="number" data-mgl="freq" data-i="' + i + '" value="' + L.freq + '" step="0.005" min="0.005" max="0.5"></label>' +
    '<label>порог <input type="number" data-mgl="lo" data-i="' + i + '" value="' + L.lo + '" step="0.01" min="0" max="1"></label>' +
    '<button class="btn tiny" data-mgl-del="' + i + '" title="Удалить слой">🗑</button>' +
    '</div>';
}

function renderMapLayers() {
  const box = $('#mapLayerList');
  if (!box) return; // панель ещё не в DOM
  const mg = ensureMapgen();
  // базовый тайл + дизеринг
  const baseSel = $('#mapBaseTile');
  if (baseSel) {
    baseSel.innerHTML = RTS_TERRAINS.map(t =>
      '<option value="' + t.id + '"' + (t.id === mg.baseTile ? ' selected' : '') + '>' + t.name + '</option>').join('');
  }
  const dith = $('#mapDither');
  if (dith) dith.checked = mg.dither !== false;
  const seedEl = $('#mapSeed');
  if (seedEl && document.activeElement !== seedEl) seedEl.value = mg.seed || 1;
  // слои по порядку
  box.innerHTML = mg.layers.map(mapLayerHTML).join('') ||
    '<div class="empty-note">Слоёв нет — вся карта будет базовым тайлом.</div>';
  // оверлеи
  const ov = $('#mapOverlayBox');
  if (ov) {
    ov.innerHTML = '<label class="ov-chance">вероятность оверлея: ' +
      '<input type="range" data-mgov="chance" min="0" max="100" value="' + Math.round((mg.overlays.chance || 0) * 100) + '">' +
      ' <b data-mgov-chanceval>' + Math.round((mg.overlays.chance || 0) * 100) + '%</b></label>' +
      RTS_OVERLAYS.map(t => '<label><input type="checkbox" data-mgov-type="' + t.id + '"' +
        ((mg.overlays.types || []).includes(t.id) ? ' checked' : '') + '> ' + t.name + '</label>').join('');
  }
}

// перерисовать превью карты по текущим настройкам и сиду
function updateMapPreview() {
  const cv = $('#mapPreview');
  if (!cv) return;
  const mg = ensureMapgen();
  const grid = rtsMapGridFor(4800, 1600);
  const src = rtsMapCreateCanvas(mg, mg.seed || 1, grid.cols, grid.rows);
  cv.width = src.width;
  cv.height = src.height;
  cv.getContext('2d').drawImage(src, 0, 0);
}
function scheduleMapPreview() {
  clearTimeout(_mgPreviewTimer);
  _mgPreviewTimer = setTimeout(updateMapPreview, 220);
}

// делегирование: все изменения в панели слоёв → content.mapgen + перерисовка
document.addEventListener('input', (e) => {
  if (!e.target.closest('#panel-maplayers')) return;
  const t = e.target;
  const mg = ensureMapgen();
  if (t.id === 'mapSeed') {
    mg.seed = Math.max(1, Math.floor(Number(t.value) || 1));
  } else if (t.id === 'mapBaseTile') {
    mg.baseTile = t.value;
  } else if (t.id === 'mapDither') {
    mg.dither = t.checked;
  } else if (t.dataset.mgl) {
    const i = Number(t.dataset.i);
    const L = mg.layers[i];
    if (!L) return;
    if (t.dataset.mgl === 'freq' || t.dataset.mgl === 'lo') L[t.dataset.mgl] = Number(t.value) || 0;
    else L[t.dataset.mgl] = t.value;
  } else if (t.dataset.mgov === 'chance') {
    mg.overlays.chance = Number(t.value) / 100;
    const b = document.querySelector('[data-mgov-chanceval]');
    if (b) b.textContent = t.value + '%';
  } else if (t.dataset.mgovType) {
    const id = t.dataset.mgovType;
    const set = new Set(mg.overlays.types || []);
    if (t.checked) set.add(id); else set.delete(id);
    mg.overlays.types = [...set];
  } else return;
  content.mapgen = rtsMapSanitize(mg);
  markDirty();
  scheduleMapPreview();
});

document.addEventListener('click', (e) => {
  // 🎲 случайный сид
  if (e.target.closest('#btnMapSeedRnd')) {
    const mg = ensureMapgen();
    mg.seed = rtsRandInt(1, 999999);
    renderMapLayers();
    markDirty();
    updateMapPreview();
    return;
  }
  // 🔄 перерисовать превью
  if (e.target.closest('#btnMapPreview')) {
    updateMapPreview();
    return;
  }
  // ➕ добавить слой
  if (e.target.closest('#btnAddMapLayer')) {
    const mg = ensureMapgen();
    const used = new Set(mg.layers.map(l => l.tile));
    const free = RTS_TERRAINS.map(t => t.id).find(t => !used.has(t)) || RTS_TERRAINS[0].id;
    mg.layers.push({ tile: free, kind: 'value', freq: 0.05, lo: 0.6 });
    content.mapgen = rtsMapSanitize(mg);
    renderMapLayers();
    markDirty();
    updateMapPreview();
    return;
  }
  // 🗑 удалить слой
  const del = e.target.closest('[data-mgl-del]');
  if (del) {
    const mg = ensureMapgen();
    mg.layers.splice(Number(del.dataset.mglDel), 1);
    content.mapgen = rtsMapSanitize(mg);
    renderMapLayers();
    markDirty();
    updateMapPreview();
    return;
  }
});

// ------- 🧱 Плитки: свои спрайты тайлов местностей -------
// Данные: content.mapgen.tiles[tileId] = { sprite, frame } — сохраняются в
// rts_content.json; игра и превью редактора используют один провайдер-интерфейс.
const _tileImgCache = {}; // spriteId -> Image
const _tilePixCache = {}; // 'spriteId:frame' -> { w, h, data }

// Image спрайта с подгрузкой: по готовности сбрасываем кэш кадров и перерисовываем
function tileFrameImage(sprId) {
  const spr = sprites[sprId];
  if (!spr || !spr.dataURL) return null;
  let im = _tileImgCache[sprId];
  if (!im) {
    im = _tileImgCache[sprId] = new Image();
    im.onload = () => {
      for (const k of Object.keys(_tilePixCache)) if (k.indexOf(sprId + ':') === 0) delete _tilePixCache[k];
      renderTileCards();
      scheduleMapPreview();
    };
    im.src = spr.dataURL;
  }
  return (im.complete && im.naturalWidth) ? im : null;
}

// пиксели кадра спрайта (для провайдера mapgen и превью карточки)
function tileFramePixels(sprId, frame) {
  const spr = sprites[sprId];
  if (!spr) return null;
  const key = sprId + ':' + frame;
  if (_tilePixCache[key]) return _tilePixCache[key];
  const im = tileFrameImage(sprId);
  if (!im) return null;
  const frames = (spr.frames && spr.frames.length) ? spr.frames : [{ x: 0, y: 0, w: im.width, h: im.height }];
  const f = frames[Math.max(0, Math.min(frames.length - 1, frame | 0))];
  const w = Math.max(1, Math.round(f.w)), h = Math.max(1, Math.round(f.h));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(im, f.x, f.y, w, h, 0, 0, w, h);
  const out = { w: w, h: h, data: cv.getContext('2d').getImageData(0, 0, w, h).data };
  _tilePixCache[key] = out;
  return out;
}

// провайдер для превью карты в редакторе (тот же интерфейс, что у игры)
rtsMapSetTileProvider((tileId, ct) => tileFramePixels(ct.sprite, ct.frame || 0));

function tileCardHTML(t) {
  const mg = ensureMapgen();
  const ct = (mg.tiles && mg.tiles[t.id]) || {};
  const spr = ct.sprite ? sprites[ct.sprite] : null;
  const sprOpts = '<option value=""' + (!ct.sprite ? ' selected' : '') + '>— процедурный —</option>' +
    Object.entries(sprites).map(([id, s]) =>
      '<option value="' + id + '"' + (ct.sprite === id ? ' selected' : '') + '>' +
      s.name + ((s.frames && s.frames.length > 1) ? ' (' + s.frames.length + ' кадров)' : '') + '</option>').join('');
  let frameField = '';
  if (spr && spr.frames && spr.frames.length > 1) {
    frameField = '<div class="field"><label>🎞 Какой кадр использовать</label><select data-tile-frame="' + t.id + '">' +
      spr.frames.map((f, i) => '<option value="' + i + '"' + ((ct.frame || 0) === i ? ' selected' : '') + '>Кадр ' + (i + 1) + ' (' + f.w + '×' + f.h + ')</option>').join('') +
      '</select></div>';
  }
  return '<div class="card tile-card" data-key="' + t.id + '" data-type="tile">' +
    '<div class="card-left">' +
      '<canvas class="preview" width="120" height="120"></canvas>' +
      '<span class="key-label">id: ' + t.id + '</span>' +
    '</div>' +
    '<div class="card-right">' +
      '<div class="card-head"><b>🌍 ' + t.name + '</b></div>' +
      '<div class="custom-box"><div class="fields">' +
        '<div class="field"><label>🖼 Свой спрайт тайла (PNG / кадр из листа)</label><select data-tile-spr="' + t.id + '">' + sprOpts + '</select></div>' +
        frameField +
        '<div class="field"><label>Загрузить новый</label><div class="up-btns">' +
          '<button class="btn" data-up="png" title="Обычная PNG-картинка — один кадр на всё изображение">＋ PNG…</button>' +
          '<button class="btn" data-up="sheet" title="PNG-лист с несколькими кадрами — откроется разметка">＋ Лист…</button>' +
        '</div></div>' +
      '</div>' +
      '<div class="hint-note">Спрайт вписывается в тайл 32×32 игровых пикселей. Без выбора тайл рисуется процедурным узором из палитры. Изменения — в превью слева и на следующей сгенерированной карте.</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

// превью плитки: свой кадр (nearest) или процедурный вариант
function drawTilePreview(cv, tileId) {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  const mg = ensureMapgen();
  const ct = mg.tiles && mg.tiles[tileId];
  if (ct && ct.sprite) {
    const px = tileFramePixels(ct.sprite, ct.frame || 0);
    if (px) {
      const tmp = document.createElement('canvas');
      tmp.width = px.w; tmp.height = px.h;
      tmp.getContext('2d').putImageData(new ImageData(px.data, px.w, px.h), 0, 0);
      const s = Math.min(cv.width / px.w, cv.height / px.h);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, px.w, px.h,
        Math.round((cv.width - px.w * s) / 2), Math.round((cv.height - px.h * s) / 2),
        Math.max(1, Math.round(px.w * s)), Math.max(1, Math.round(px.h * s)));
      return;
    }
    ctx.fillStyle = '#48576e'; ctx.font = '11px "Pixelify Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('картинка загружается…', cv.width / 2, cv.height / 2);
    return;
  }
  const ti = RTS_TERRAINS.findIndex(t => t.id === tileId);
  if (ti < 0) return;
  const pxArr = rtsMapTilePixels(ti, 0);
  const tmp = document.createElement('canvas');
  tmp.width = RTS_TILE_RES; tmp.height = RTS_TILE_RES;
  tmp.getContext('2d').putImageData(new ImageData(pxArr, RTS_TILE_RES, RTS_TILE_RES), 0, 0);
  const s = Math.floor(Math.min(cv.width, cv.height) / RTS_TILE_RES); // ×7 = 112 px
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, RTS_TILE_RES, RTS_TILE_RES,
    Math.round((cv.width - RTS_TILE_RES * s) / 2), Math.round((cv.height - RTS_TILE_RES * s) / 2),
    RTS_TILE_RES * s, RTS_TILE_RES * s);
}

function renderTileCards() {
  const list = $('#tileList');
  if (!list) return; // панель ещё не в DOM
  list.innerHTML = RTS_TERRAINS.map(tileCardHTML).join('');
  for (const card of list.querySelectorAll('.card')) {
    drawTilePreview(card.querySelector('canvas'), card.dataset.key);
  }
}

// делегирование: выбор спрайта/кадра на карточках тайлов
document.addEventListener('change', (e) => {
  const sprSel = e.target.closest('[data-tile-spr]');
  if (sprSel) {
    const mg = ensureMapgen();
    const tid = sprSel.dataset.tileSpr;
    if (sprSel.value) mg.tiles[tid] = { sprite: sprSel.value, frame: 0 };
    else delete mg.tiles[tid];
    content.mapgen = rtsMapSanitize(mg);
    markDirty();
    renderTileCards();
    scheduleMapPreview();
    return;
  }
  const frameSel = e.target.closest('[data-tile-frame]');
  if (frameSel && ensureMapgen().tiles[frameSel.dataset.tileFrame]) {
    const mg = ensureMapgen();
    mg.tiles[frameSel.dataset.tileFrame].frame = Math.max(0, Number(frameSel.value) || 0);
    content.mapgen = rtsMapSanitize(mg);
    markDirty();
    renderTileCards();
    scheduleMapPreview();
  }
});

// превью карточки по её типу (юнит / постройка / ресурс / плитка)
function redrawCardPreview(card) {
  const t = card.dataset.type;
  if (t === 'tile') { drawTilePreview(card.querySelector('canvas'), card.dataset.key); return; }
  const store = t === 'building' ? content.buildings : t === 'unit' ? content.units : (content.resources || {});
  const def = store[card.dataset.key];
  if (!def) return;
  const cv = card.querySelector('canvas');
  if (!cv) return;
  if (t === 'resource') drawPreview(cv, def, 'resource'); // своя заглушка blank-ore или свой спрайт
  else drawPreview(cv, def, t);
}

// ------- библиотека спрайтов -------
function renderSpriteLibrary() {
  const list = $('#spriteList');
  const entries = Object.entries(sprites);
  list.innerHTML = entries.map(([id, s]) => {
    const n = (s.frames && s.frames.length) || 0;
    const builtin = !!s.builtin;
    // кадры: количество + размер (если все кадры одного размера — показываем его)
    let framesTxt = '⚠ не размечен';
    if (n) {
      const f0 = s.frames[0];
      const uniform = s.frames.every(f => f.w === f0.w && f.h === f0.h);
      framesTxt = n + ' кадр(ов)' + (uniform ? ' · кадр ' + f0.w + '×' + f0.h + ' px' : ' · кадры разных размеров');
    }
    return '<div class="sprite-item" data-spr="' + id + '">' +
      '<canvas width="96" height="72" data-sprprev="' + id + '"></canvas>' +
      '<div class="sprite-name" title="' + s.name + '">' + s.name + '</div>' +
      '<div class="sprite-res" data-sprres="' + id + '" title="Разрешение исходного изображения (PNG / спрайт-листа)">📐 …</div>' +
      '<div class="sprite-frames">' + framesTxt + '</div>' +
      '<div class="sprite-btns">' +
        (builtin
          ? '<span class="builtin-note" title="Системная заглушка игры — её нельзя удалить">🔒 системная</span>'
          : '<button class="btn" data-sprmark="' + id + '">✂ Разметить</button>' +
            '<button class="btn-danger" data-sprdel="' + id + '" title="Удалить спрайт">🗑</button>') +
      '</div>' +
    '</div>';
  }).join('') || '<div class="empty-note">Пока пусто. Загрузите PNG через кнопку «＋ PNG…» на карточке юнита/постройки — или через «＋ Лист…» для спрайт-листа с разметкой кадров.</div>';
  // разрешение исходного изображения: из dataURL, а если картинки нет —
  // докачиваем файл со спрайтом и берём размеры у него
  for (const row of list.querySelectorAll('[data-sprres]')) {
    const s = sprites[row.dataset.sprres];
    const im = new Image();
    im.onload = () => { row.textContent = '📐 ' + im.width + '×' + im.height + ' px'; };
    im.onerror = () => { row.textContent = '📐 файл недоступен'; };
    im.src = s.dataURL || spriteAssetPath(row.dataset.sprres);
  }
  // миниатюры: первый кадр каждого спрайта
  for (const cv of list.querySelectorAll('[data-sprprev]')) {
    const s = sprites[cv.dataset.sprprev];
    const ctx = cv.getContext('2d');
    if (!s.dataURL) { // спрайт импортирован из файла без картинки и не докачался
      ctx.fillStyle = '#48576e'; ctx.font = '10px "Pixelify Sans", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('нет картинки', cv.width / 2, cv.height / 2);
      continue;
    }
    const img = new Image();
    img.onload = () => {
      const frames = (s.frames && s.frames.length) ? s.frames : [{ x: 0, y: 0, w: img.width, h: img.height }];
      const f = frames[0];
      const scale = Math.min(cv.width / f.w, cv.height / f.h, 1);
      const dw = f.w * scale, dh = f.h * scale;
      ctx.imageSmoothingEnabled = scale < 1;
      ctx.drawImage(img, f.x, f.y, f.w, f.h, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    };
    img.src = s.dataURL;
  }
}

// ---------------- обработка изменений (делегирование) ----------------
document.addEventListener('input', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const store = card.dataset.type === 'building' ? content.buildings
    : card.dataset.type === 'unit' ? content.units : (content.resources || {});
  const def = store[card.dataset.key];
  if (!def) return;
  const f = e.target.dataset.f, a = e.target.dataset.a;

  if (f === 'name' || f === 'icon') { def[f] = e.target.value; }
  else if (f === 'gen') {
    // смена вида генерации — перерисовываем карточку (поля и подсказки другие)
    def.gen = e.target.value;
    render();
    markDirty();
    return;
  }
  else if (f === 'showAmount') {
    // как показывать остаток ресурса на сцене: всегда / при наведении
    def.showAmount = e.target.value;
  }
  else if (f === 'nearBase') { def.nearBase = e.target.checked; }
  else if (f === 'prereq') { def.prereq = e.target.value || null; }
  else if (f === 'attackType') {
    def.attackType = e.target.value;
    // у дальнего боя должна быть приличная дистанция, а не «в упор как у мечников»
    if (def.attackType === 'ranged' && (def.range || 0) < 120) {
      def.range = 120;
      render();
    }
  }
  else if (f === 'canAttack') {
    def.canAttack = e.target.checked;
    if (def.canAttack && !def.attack) def.attack = { type: 'ranged', damage: 10, range: 200, cooldown: 1 };
    card.querySelector('.attack-box').classList.toggle('hidden', !def.canAttack);
  }
  else if (a === 'type' && def.attack) {
    // тип атаки постройки (ближний/дальний) — раньше селект не был привязан к данным
    def.attack.type = e.target.value;
  }
  else if (f === 'isWorker') {
    def.isWorker = e.target.checked;
    redrawCardPreview(card);
  }
  else if (f === 'spriteFacesLeft') {
    // картинка изначально смотрит влево — логика флипа при ходьбе инвертируется
    def.spriteFacesLeft = e.target.checked;
    if (!def.spriteFacesLeft) delete def.spriteFacesLeft; // чистим JSON от ложного значения
  }
  else if (f === 'spriteSizeForced') {
    // флаг форс-размера: по умолчанию ВЫКЛ — размер по числу пикселей спрайта
    def.spriteSizeForced = e.target.checked;
    if (!def.spriteSizeForced) delete def.spriteSizeForced; // чистим JSON от ложного значения
    const numIn = card.querySelector('[data-bind="spriteSize"]');
    if (numIn) numIn.disabled = !def.spriteSizeForced;
    redrawCardPreview(card);
  }
  else if (f === 'customSprite') {
    def.customSprite = e.target.value || null;
    def.customFrame = 0;
    render();
  }
  else if (f === 'customFrame') {
    def.customFrame = num(e.target.value, 0);
    redrawCardPreview(card);
  }
  else if (e.target.dataset.bind) {
    const bind = e.target.dataset.bind;
    if (card.dataset.type === 'building' && ['damage', 'range', 'cooldown'].includes(bind)) {
      if (!def.attack) def.attack = { type: 'ranged', damage: 10, range: 200, cooldown: 1 };
      def.attack[bind] = num(e.target.value, 0);
    } else {
      def[bind] = num(e.target.value, 0);
      // размер спрайта/пивот видны сразу — перерисовываем превью
      if (['spriteSize', 'pivotX', 'pivotY'].includes(bind)) {
        redrawCardPreview(card);
      }
    }
  }
  markDirty();
});

document.addEventListener('change', (e) => {
  const box = e.target.closest('.produces-box');
  if (!box || e.target.type !== 'checkbox') return;
  const card = e.target.closest('.card');
  const def = content.buildings[card.dataset.key];
  const u = e.target.dataset.produces;
  def.produces = def.produces || [];
  if (e.target.checked) { if (!def.produces.includes(u)) def.produces.push(u); }
  else def.produces = def.produces.filter(x => x !== u);
  markDirty();
});

document.addEventListener('click', (e) => {
  // переключение вкладки внутри карточки («Механики и цифры» / «Внешний вид»)
  const ct = e.target.closest('[data-cardtab]');
  if (ct) {
    const card = ct.closest('.card');
    const tab = ct.dataset.cardtab;
    cardTabState[card.dataset.type + ':' + card.dataset.key] = tab;
    card.querySelectorAll('.cardtab').forEach(b => b.classList.toggle('active', b.dataset.cardtab === tab));
    card.querySelectorAll('.card-tabpage').forEach((p, i) => p.classList.toggle('hidden', i !== (tab === 'mech' ? 0 : 1)));
    return;
  }
  // кнопка «✂ Разметить» в библиотеке
  const mark = e.target.closest('[data-sprmark]');
  if (mark) { openSheetMarker(mark.dataset.sprmark); return; }
  // удаление спрайта из библиотеки (системные заглушки blank-* удалять нельзя)
  const sdel = e.target.closest('[data-sprdel]');
  if (sdel) {
    const id = sdel.dataset.sprdel;
    if (sprites[id] && sprites[id].builtin) { showStatus('Системные заглушки игры удалять нельзя', true); return; }
    if (!confirm('Удалить спрайт «' + sprites[id].name + '»? Он пропадёт из карточек, где использовался.')) return;
    delete sprites[id];
    for (const store of [content.units, content.buildings])
      for (const d of Object.values(store)) if (d.customSprite === id) { d.customSprite = null; d.customFrame = 0; }
    render();
    markDirty();
    return;
  }
  // кнопки загрузки спрайта на карточке
  const up = e.target.closest('[data-up]');
  if (up) {
    pendingCard = e.target.closest('.card');
    fileSprite.dataset.mode = up.dataset.up;
    fileSprite.click();
    return;
  }
  const del = e.target.closest('[data-del]');
  if (!del) return;
  const card = e.target.closest('.card');
  const key = card.dataset.key;
  const type = card.dataset.type;
  const store = type === 'building' ? content.buildings : type === 'unit' ? content.units : (content.resources || {});
  const typeName = type === 'building' ? 'постройку' : type === 'unit' ? 'юнита' : 'ресурс';
  if (!confirm('Удалить «' + store[key].name + '»?')) return;
  if (type === 'building') {
    delete content.buildings[key];
    // чистим ссылки на удалённую постройку (список produces удаляется вместе с ней)
    for (const b of Object.values(content.buildings)) if (b.prereq === key) b.prereq = null;
  } else if (type === 'unit') {
    delete content.units[key];
    for (const b of Object.values(content.buildings)) b.produces = (b.produces || []).filter(u => u !== key);
  } else {
    delete content.resources[key];
  }
  render();
  markDirty();
});

// ---------------- загрузка своих спрайтов (PNG / спрайт-листы) ----------------
const fileSprite = document.createElement('input');
fileSprite.type = 'file';
fileSprite.accept = 'image/png,image/jpeg,image/webp';
fileSprite.hidden = true;
document.body.appendChild(fileSprite);

let pendingCard = null; // карточка, для которой загружаем спрайт

function applySpriteToCard(id) {
  if (!pendingCard) return;
  const t = pendingCard.dataset.type;
  if (t === 'tile') {
    // карточка тайла: спрайт уходит в content.mapgen.tiles[tileId]
    const mg = ensureMapgen();
    mg.tiles[pendingCard.dataset.key] = { sprite: id, frame: 0 };
    content.mapgen = rtsMapSanitize(mg);
    return;
  }
  const store = t === 'building' ? content.buildings : t === 'unit' ? content.units : (content.resources || {});
  const def = store[pendingCard.dataset.key];
  if (def) { def.customSprite = id; def.customFrame = 0; }
}

fileSprite.addEventListener('change', () => {
  const file = fileSprite.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const id = rtsNewKey(Object.keys(sprites), 'spr');
      if (fileSprite.dataset.mode === 'sheet') {
        // спрайт-лист: создаём запись и открываем разметку кадров
        sprites[id] = { name: file.name, dataURL: reader.result, frames: [] };
        applySpriteToCard(id);
        openSheetMarker(id);
      } else {
        // обычная картинка: один кадр на всё изображение
        sprites[id] = { name: file.name, dataURL: reader.result, frames: [{ x: 0, y: 0, w: img.width, h: img.height }] };
        applySpriteToCard(id);
        render();
        markDirty();
        showStatus('Спрайт «' + file.name + '» загружен (' + img.width + '×' + img.height + ') ✓', false);
      }
    };
    img.onerror = () => showStatus('Не удалось прочитать изображение', true);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  fileSprite.value = '';
});

// ---------------- разметка спрайт-листа ----------------
const sheetCanvas = $('#sheetCanvas');
const sheetCtx = sheetCanvas.getContext('2d');
let sheet = null; // { id, img, scale, frames, sel, drag }

function openSheetMarker(id) {
  const spr = sprites[id];
  if (!spr) return;
  const img = new Image();
  img.onload = () => {
    const maxW = Math.min(1060, window.innerWidth - 100);
    const scale = Math.min(maxW / img.width, (window.innerHeight - 320) / img.height, 1);
    sheet = {
      id, img, scale: Math.max(0.05, scale),
      frames: (spr.frames || []).map(f => ({ ...f })),
      sel: -1, drag: null,
    };
    sheetCanvas.width = Math.max(1, Math.round(img.width * sheet.scale));
    sheetCanvas.height = Math.max(1, Math.round(img.height * sheet.scale));
    $('#sheetTitle').textContent = '✂ Разметка: ' + spr.name + ' (' + img.width + '×' + img.height + ')';
    $('#sheetModal').classList.remove('hidden');
    drawSheet();
    renderSheetChips();
  };
  img.src = spr.dataURL;
}

function closeSheet(commit) {
  if (!sheet) return;
  if (commit) {
    sprites[sheet.id].frames = sheet.frames.map(f => ({ ...f }));
    markDirty();
    render();
    showStatus('Сохранено кадров: ' + sheet.frames.length + ' ✓', false);
  } else if (!(sprites[sheet.id].frames && sprites[sheet.id].frames.length)) {
    // отмена: убираем неотмеченный спрайт и ссылки на него
    delete sprites[sheet.id];
    for (const store of [content.units, content.buildings])
      for (const d of Object.values(store)) if (d.customSprite === sheet.id) { d.customSprite = null; d.customFrame = 0; }
    render();
  }
  $('#sheetModal').classList.add('hidden');
  sheet = null;
}

function drawSheet() {
  if (!sheet) return;
  const { img, scale, frames, sel, drag } = sheet;
  sheetCtx.clearRect(0, 0, sheetCanvas.width, sheetCanvas.height);
  sheetCtx.imageSmoothingEnabled = false;
  sheetCtx.drawImage(img, 0, 0, sheetCanvas.width, sheetCanvas.height);
  sheetCtx.font = 'bold 12px "Pixelify Sans", sans-serif';
  frames.forEach((f, i) => {
    const x = f.x * scale, y = f.y * scale, w = f.w * scale, h = f.h * scale;
    sheetCtx.strokeStyle = i === sel ? '#f7de83' : '#93b6c7';
    sheetCtx.lineWidth = i === sel ? 2 : 1;
    sheetCtx.strokeRect(x, y, w, h);
    sheetCtx.fillStyle = i === sel ? '#f7de83' : '#93b6c7';
    sheetCtx.fillText(String(i + 1), x + 3, y + 13);
  });
  if (drag) {
    const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
    const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
    sheetCtx.strokeStyle = '#c3ebcd';
    sheetCtx.lineWidth = 2;
    sheetCtx.strokeRect(x, y, w, h);
  }
}

function renderSheetChips() {
  $('#sheetFrames').innerHTML = sheet.frames.map((f, i) =>
    '<span class="frame-chip' + (i === sheet.sel ? ' sel' : '') + '" data-fc="' + i + '">' +
      '<b>Кадр ' + (i + 1) + '</b><span>' + f.w + '×' + f.h + ' @' + f.x + ',' + f.y + '</span>' +
      '<i data-fcdel="' + i + '" title="Удалить кадр">✕</i></span>').join('') ||
    '<div class="empty-note">Кадров пока нет — протяните рамку мышкой по листу или нажмите «▦ Авто-сетка».</div>';
}

// рисование рамок мышкой
sheetCanvas.addEventListener('mousedown', (e) => {
  if (!sheet) return;
  const r = sheetCanvas.getBoundingClientRect();
  sheet.drag = { x0: e.clientX - r.left, y0: e.clientY - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top };
});
sheetCanvas.addEventListener('mousemove', (e) => {
  if (!sheet || !sheet.drag) return;
  const r = sheetCanvas.getBoundingClientRect();
  sheet.drag.x1 = e.clientX - r.left;
  sheet.drag.y1 = e.clientY - r.top;
  drawSheet();
});
window.addEventListener('mouseup', (e) => {
  if (!sheet || !sheet.drag) return;
  const d = sheet.drag;
  sheet.drag = null;
  const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
  const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
  if (w > 4 && h > 4) {
    // новый кадр — переводим экранные координаты в координаты оригинала
    const f = { x: Math.round(x / sheet.scale), y: Math.round(y / sheet.scale),
                w: Math.max(1, Math.round(w / sheet.scale)), h: Math.max(1, Math.round(h / sheet.scale)) };
    sheet.frames.push(f);
    sheet.sel = sheet.frames.length - 1;
  } else {
    // клик без протяжки — выбрать кадр под курсором
    const ox = x / sheet.scale, oy = y / sheet.scale;
    sheet.sel = sheet.frames.findIndex(f => ox >= f.x && ox <= f.x + f.w && oy >= f.y && oy <= f.y + f.h);
  }
  renderSheetChips();
  drawSheet();
});

// чипы кадров: выбор / удаление
$('#sheetFrames').addEventListener('click', (e) => {
  if (!sheet) return;
  const delEl = e.target.closest('[data-fcdel]');
  if (delEl) {
    sheet.frames.splice(+delEl.dataset.fcdel, 1);
    sheet.sel = -1;
    renderSheetChips(); drawSheet();
    return;
  }
  const chip = e.target.closest('[data-fc]');
  if (chip) { sheet.sel = +chip.dataset.fc; renderSheetChips(); drawSheet(); }
});

// авто-сетка
$('#sheetGridBtn').addEventListener('click', () => {
  if (!sheet) return;
  const cols = Math.max(1, +$('#sheetCols').value || 1);
  const rows = Math.max(1, +$('#sheetRows').value || 1);
  const fw = Math.floor(sheet.img.width / cols);
  const fh = Math.floor(sheet.img.height / rows);
  const frames = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      frames.push({ x: c * fw, y: r * fh, w: fw, h: fh });
  sheet.frames = frames;
  sheet.sel = -1;
  renderSheetChips(); drawSheet();
});

$('#sheetClearBtn').addEventListener('click', () => {
  if (!sheet) return;
  sheet.frames = [];
  sheet.sel = -1;
  renderSheetChips(); drawSheet();
});
$('#sheetSaveBtn').addEventListener('click', () => {
  if (!sheet) return;
  if (!sheet.frames.length && !confirm('Ни одного кадра не размечено. Сохранить пустой лист?')) return;
  closeSheet(true);
});
$('#sheetCancelBtn').addEventListener('click', () => closeSheet(false));

// ---------------- запись rts_content.json на диск ----------------
// FileSystemFileHandle привязанного файла храним в IndexedDB,
// чтобы следующий «Сохранить» не спрашивал файл заново.
let saveFileHandle = null;

function idbOpen() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open('rts_editor', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('handles');
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function idbGet(key) {
  try {
    const db = await idbOpen();
    return await new Promise((res) => {
      const rq = db.transaction('handles', 'readonly').objectStore('handles').get(key);
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => res(null);
    });
  } catch (e) { return null; }
}
async function idbSet(key, val) {
  try {
    const db = await idbOpen();
    await new Promise((res, rej) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(val, key);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  } catch (e) { /* не критично */ }
}
// восстанавливаем привязку к файлу при открытии редактора
idbGet('contentFile').then((h) => {
  saveFileHandle = h || null;
  if (saveFileHandle) {
    showStatus('Привязан файл для сохранения: ' + saveFileHandle.name + ' — «Сохранить» пишет прямо в него', false);
  }
});

// ---------------- привязка папки игры (спрайты как ресурсы) ----------------
// Если привязана ПАПКА игры (кнопка «📁 Папка игры…»), «Сохранить» пишет в неё:
//   rts_content.json          — контент (спрайты без dataURL, только метаданные кадров)
//   assets/sprites/<id>.png   — сами спрайты/спрайт-листы как файлы-ресурсы
// Игра подгружает их по этим путям. Хендл папки храним в IndexedDB.
let gameDirHandle = null;

idbGet('gameDir').then((h) => {
  gameDirHandle = h || null;
  if (gameDirHandle) {
    showStatus('Привязана папка игры: ' + gameDirHandle.name + ' — «Сохранить» пишет контент и спрайты (assets/sprites) прямо в неё', false);
  }
});

// dataURL ('data:image/png;base64,...') -> Uint8Array для записи файла
function dataURLToBytes(dataURL) {
  const bin = atob(dataURL.split(',')[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

// разрешение на запись в папку (запрашивает, если нужно)
async function ensureDirPermission(dir) {
  if (!dir.queryPermission) return true;
  let perm = await dir.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') perm = await dir.requestPermission({ mode: 'readwrite' });
  return perm === 'granted';
}

// sprites без dataURL (лёгкий JSON для игры — картинка живёт отдельным PNG)
function spritesForGameDir() {
  const light = {};
  for (const [id, spr] of Object.entries(sprites)) {
    if (!spr) continue;
    light[id] = { name: spr.name || id, frames: spr.frames || [] };
  }
  return light;
}

// записать контент + спрайты-ресурсы в привязанную папку игры.
// Возвращает true при успехе, false если разрешение не выдано/ошибка.
async function writeGameDirAssets(dir) {
  if (!(await ensureDirPermission(dir))) throw new Error('нет разрешения на запись в папку');
  // 1) спрайты -> assets/sprites/<id>.png
  const assetsDir = await dir.getDirectoryHandle('assets', { create: true });
  const sprDir = await assetsDir.getDirectoryHandle('sprites', { create: true });
  for (const [id, spr] of Object.entries(sprites)) {
    if (!spr || !spr.dataURL) continue;
    const fh = await sprDir.getFileHandle(id + '.png', { create: true });
    const w = await fh.createWritable();
    await w.write(dataURLToBytes(spr.dataURL));
    await w.close();
  }
  // 2) контент -> rts_content.json (спрайты без dataURL)
  const json = JSON.stringify({ units: content.units, buildings: content.buildings, sprites: spritesForGameDir() }, null, 2);
  const fh = await dir.getFileHandle('rts_content.json', { create: true });
  const w = await fh.createWritable();
  await w.write(json);
  await w.close();
  return true;
}

// ---------------- сохранение через RTS-сервер (работает в ЛЮБОМ браузере) ----------------
// Если редактор открыт через RTS.exe (или start_server.bat) — сервер на этом же
// адреса умеет писать файлы сам: POST /__rts/save пишет rts_content.json и
// assets/sprites/*.png прямо в папку игры. Никаких «привязок папок» не нужно.
let rtsServer = false;

async function pingRtsServer() {
  try {
    const r = await fetch('__rts/ping?_=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    return !!(j && j.ok);
  } catch (e) {
    return false;
  }
}

async function saveViaServer() {
  const light = JSON.stringify({ units: content.units, buildings: content.buildings, resources: content.resources || {}, mapgen: ensureMapgen(), sprites: spritesForGameDir() }, null, 2);
  const withPics = {};
  for (const [id, spr] of Object.entries(sprites)) {
    if (spr && spr.dataURL) withPics[id] = spr.dataURL;
  }
  const r = await fetch('__rts/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ json: light, sprites: withPics })
  });
  if (!r.ok) throw new Error('сервер вернул ' + r.status);
  return true;
}

// проверка при загрузке: если сервер рядом — сохраняем напрямую в папку игры
pingRtsServer().then((ok) => {
  rtsServer = ok;
  if (ok) {
    showStatus('RTS-сервер обнаружен ✓ — «Сохранить» пишет rts_content.json и спрайты (assets/sprites) прямо в папку игры', false);
  }
});

// кнопка «📁 Папка игры…» — один раз привязываем папку и сразу сохраняем в неё
$('#btnPickDir').addEventListener('click', async () => {
  if (rtsServer) {
    showStatus('Привязка не нужна: RTS-сервер уже пишет в папку игры. Просто нажмите «💾 Сохранить»', false);
    return;
  }
  if (!window.showDirectoryPicker) {
    showStatus('Этот браузер не умеет привязывать папки — используйте «📂 Файл…» (спрайты будут в JSON)', true);
    return;
  }
  try {
    const dir = await showDirectoryPicker({ mode: 'readwrite' });
    if (!(await ensureDirPermission(dir))) { showStatus('Нет разрешения на запись в папку', true); return; }
    gameDirHandle = dir;
    saveFileHandle = null; // папка важнее: пишет и JSON, и спрайты
    await idbSet('gameDir', dir);
    await idbSet('contentFile', null);
    await writeGameDirAssets(dir);
    dirty = false;
    $('#btnSave').classList.remove('btn-dirty');
    showStatus('Папка игры привязана ✓ — rts_content.json и спрайты (assets/sprites) записаны в «' + dir.name + '»', false);
  } catch (e) {
    if (e && e.name !== 'AbortError') showStatus('Ошибка: ' + e.message, true);
  }
});

// записать контент в файл; возвращает 'dir' | 'file' | 'download' | 'cancel'
async function writeContentFile() {
  const json = exportRTSContent(content.units, content.buildings, content.resources, sprites, ensureMapgen());

  // 0а) рядом RTS-сервер — пишем напрямую в папку игры (работает в любом браузере)
  if (rtsServer) {
    try {
      await saveViaServer();
      return 'dir';
    } catch (e) {
      rtsServer = false; // сервер пропал — идём обычным путём
    }
  }

  // 0б) привязана папка игры — пишем контент + спрайты-ресурсы в неё
  if (gameDirHandle) {
    try {
      await writeGameDirAssets(gameDirHandle);
      return 'dir';
    } catch (e) {
      if (e && e.message === 'нет разрешения') return 'cancel';
      // папка пропала/недоступна — отключаем привязку и идём дальше
      gameDirHandle = null;
      await idbSet('gameDir', null);
    }
  }

  // 1) уже привязанный файл
  if (saveFileHandle) {
    try {
      if (saveFileHandle.queryPermission) {
        let perm = await saveFileHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') perm = await saveFileHandle.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') throw new Error('нет разрешения');
      }
      const w = await saveFileHandle.createWritable();
      await w.write(json);
      await w.close();
      return 'file';
    } catch (e) {
      // привязка сломалась (файл удалён/переименован) — спрашиваем заново
      saveFileHandle = null;
      await idbSet('contentFile', null);
    }
  }

  // 2) спрашиваем файл у пользователя (Edge/Chrome, File System Access API)
  if (window.showSaveFilePicker) {
    try {
      saveFileHandle = await showSaveFilePicker({
        suggestedName: 'rts_content.json',
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
      });
      await idbSet('contentFile', saveFileHandle);
      const w = await saveFileHandle.createWritable();
      await w.write(json);
      await w.close();
      return 'file';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';
      // нет доступа к API — падаем на скачивание
    }
  }

  // 3) обычное скачивание (Firefox или отказ в записи)
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rts_content.json';
  a.click();
  URL.revokeObjectURL(a.href);
  return 'download';
}

// привязать существующий файл rts_content.json (кнопка «📂 Файл…»)
$('#btnPickFile').addEventListener('click', async () => {
  if (!window.showSaveFilePicker) {
    showStatus('Этот браузер не умеет привязывать файл — «Сохранить» будет скачивать rts_content.json, положите его в папку игры', true);
    return;
  }
  try {
    saveFileHandle = await showSaveFilePicker({
      suggestedName: 'rts_content.json',
      types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
    });
    await idbSet('contentFile', saveFileHandle);
    const w = await saveFileHandle.createWritable();
    await w.write(exportRTSContent(content.units, content.buildings, content.resources, sprites));
    await w.close();
    showStatus('Файл привязан ✓ — «Сохранить» теперь пишет прямо в rts_content.json', false);
  } catch (e) {
    if (e && e.name !== 'AbortError') showStatus('Ошибка: ' + e.message, true);
  }
});

// ---------------- добавить постройку / юнита ----------------
$('#btnAddBuilding').addEventListener('click', () => {
  const key = rtsNewKey(Object.keys(content.buildings), 'building');
  content.buildings[key] = {
    name: 'Новая постройка', icon: '🏠', sprite: 'barracks',
    prereq: Object.keys(content.buildings)[0] || null,
    hp: 200, size: 48, cost: 50, buildTime: 5,
    canAttack: false, attack: null, produces: [],
  };
  render();
  markDirty();
});

$('#btnAddUnit').addEventListener('click', () => {
  const key = rtsNewKey(Object.keys(content.units), 'unit');
  content.units[key] = {
    name: 'Новый юнит', icon: '🪖', sprite: 'warrior',
    attackType: 'melee', damage: 5, hp: 60, speed: 100, range: 30, radius: 11,
    cost: 15, trainTime: 5, isWorker: false,
  };
  render();
  markDirty();
});

$('#btnAddResource').addEventListener('click', () => {
  const key = rtsNewKey(Object.keys(content.resources || {}), 'resource');
  content.resources = content.resources || {};
  content.resources[key] = {
    name: 'Новый ресурс', icon: '💰', gen: 'scatter',
    count: 10, amount: 100, nearBase: false,
    customSprite: null, customFrame: 0,
  };
  render();
  markDirty();
});

// ---------------- сохранить / экспорт / импорт / сброс ----------------
// «Сохранить» = сохранить черновик редактора + записать rts_content.json на диск
async function doSave() {
  if (!Object.keys(content.buildings).length) {
    showStatus('Ошибка: нужна хотя бы одна постройка', true);
    return false;
  }
  saveRTSContent(content.units, content.buildings, content.resources, ensureMapgen()); // черновик редактора
  saveRTSSprites(sprites);

  const res = await writeContentFile();
  if (res === 'cancel') {
    showStatus('Сохранение отменено — файл не выбран', true);
    return false;
  }
  dirty = false;
  $('#btnSave').classList.remove('btn-dirty');
  if (res === 'dir') {
    showStatus('Сохранено в папку игры ✓ — rts_content.json + спрайты в assets/sprites. Игра их подхватит!', false);
  } else if (res === 'file') {
    showStatus('Сохранено в rts_content.json ✓ — игра прочитает этот файл (спрайты внутри JSON; для отдельных файлов-ресурсов привяжите «📁 Папку игры»)', false);
  } else {
    showStatus('Файл rts_content.json скачан ✓ — положите его в папку игры, и игра его подхватит', false);
  }
  return true;
}

$('#btnSave').addEventListener('click', () => { doSave(); });

// «▶ Играть» — сначала сохраняем в rts_content.json, потом запускаем игру
$('#btnPlay').addEventListener('click', async () => {
  if (await doSave()) location.href = 'index.html';
});

$('#btnExport').addEventListener('click', () => {
  const json = exportRTSContent(content.units, content.buildings, content.resources, sprites, ensureMapgen());
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rts_content.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showStatus('JSON-файл скачан — его можно открыть в редакторе на другом компьютере', false);
});

// докачка картинок спрайтов без dataURL (импорт rts_content.json из папки игры:
// там спрайты хранятся отдельными PNG в assets/sprites). Работает при открытом
// RTS.exe / любом веб-сервере; без сервера просто останется заглушка.
async function hydrateSpriteImages(lib) {
  for (const [id, s] of Object.entries(lib || {})) {
    if (!s || s.dataURL) continue;
    try {
      const resp = await fetch(spriteAssetPath(id) + '?_=' + Date.now());
      if (!resp.ok) continue;
      const blob = await resp.blob();
      s.dataURL = await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = () => res(null);
        r.readAsDataURL(blob);
      });
    } catch (e) { /* файла нет / сервер недоступен — пропускаем */ }
  }
}

$('#btnImport').addEventListener('click', () => $('#fileImport').click());
$('#fileImport').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      content = importRTSContent(reader.result);
      sprites = loadRTSSprites(); // импорт заменил библиотеку данными из файла
      ensureBuiltinSprites();     // заглушки blank-* добавляются, если их нет в файле
      // у спрайтов из игрового rts_content.json нет dataURL — докачиваем PNG из папки игры
      await hydrateSpriteImages(sprites);
      saveRTSSprites(sprites);
      render();
      dirty = false;
      $('#btnSave').classList.remove('btn-dirty');
      showStatus('Импортировано ✓ (уже сохранено)', false);
    } catch (err) {
      showStatus('Ошибка импорта: ' + err.message, true);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

$('#btnReset').addEventListener('click', () => {
  if (!confirm('Вернуть стандартные постройки, юнитов и ресурсы и очистить библиотеку спрайтов? Несохранённые изменения будут потеряны.')) return;
  content = resetRTSContent();
  resetRTSSprites();
  sprites = {};
  ensureBuiltinSprites(); // системные заглушки blank-* остаются
  render();
  dirty = false;
  $('#btnSave').classList.remove('btn-dirty');
  showStatus('Возвращены стандартные данные', false);
});

// предупреждение при закрытии с несохранёнными изменениями
window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

// Ctrl+S — сохранить; Delete/Esc в разметке
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    $('#btnSave').click();
    return;
  }
  if (sheet) {
    if (e.key === 'Escape') closeSheet(false);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sheet.sel >= 0) {
      sheet.frames.splice(sheet.sel, 1);
      sheet.sel = -1;
      renderSheetChips(); drawSheet();
    }
  }
});

// ---------------- вкладки и подкладки (расширяемая система) ----------------
// Чтобы добавить вкладку или подкладку:
//   1) добавьте запись в EDITOR_TABS ниже (label — текст, panel — data-panel секции);
//   2) добавьте <section class="tab-panel" data-panel="<panel>"> в editor.html.
// Активная вкладка/подкладка запоминаются в localStorage (rts_editor_ui).
const EDITOR_TABS = [
  {
    id: 'content', label: '🏰 Постройки и юниты', subs: [
      { id: 'buildings', label: '🏗 Постройки', panel: 'buildings' },
      { id: 'units', label: '⚔ Юниты', panel: 'units' },
    ],
  },
  {
    id: 'map', label: '🗺 Карта', subs: [
      { id: 'objects', label: '🌲 Объекты на карте', panel: 'mapobjects' },
      { id: 'settings', label: '⚙ Настройки карты', panel: 'mapsettings' },
      { id: 'layers', label: '🌫 Слои генерации', panel: 'maplayers' },
      { id: 'tiles', label: '🧱 Плитки', panel: 'maptiles' },
    ],
  },
  {
    id: 'assets', label: '🖼 Асеты', subs: [
      { id: 'sprites', label: '🎨 Спрайты и атласы', panel: 'sprites' },
    ],
  },
  // новые вкладки добавляйте сюда — остальной код трогать не нужно
];

let tabState = { tab: null, sub: {} };
try {
  const saved = JSON.parse(localStorage.getItem('rts_editor_ui') || '{}');
  if (saved.tab) tabState.tab = saved.tab;
  if (saved.sub && typeof saved.sub === 'object') tabState.sub = saved.sub;
} catch (e) { /* noop */ }

function saveTabState() {
  try { localStorage.setItem('rts_editor_ui', JSON.stringify(tabState)); } catch (e) { /* noop */ }
}

function currentEditorTab() {
  return EDITOR_TABS.find(t => t.id === tabState.tab) || EDITOR_TABS[0];
}

function currentEditorSub(tab) {
  return tab.subs.find(s => s.id === tabState.sub[tab.id]) || tab.subs[0];
}

function buildEditorTabs() {
  const tab = currentEditorTab();
  tabState.tab = tab.id;
  const sub = currentEditorSub(tab);
  tabState.sub[tab.id] = sub.id;

  $('#tabbar').innerHTML = EDITOR_TABS.map(t =>
    '<button class="tab' + (t === tab ? ' active' : '') + '" data-tab="' + t.id + '">' + t.label + '</button>'
  ).join('');
  $('#subtabbar').innerHTML = tab.subs.map(s =>
    '<button class="subtab' + (s === sub ? ' active' : '') + '" data-sub="' + s.id + '">' + s.label + '</button>'
  ).join('');

  // видна только панель активной под-вкладки
  for (const p of document.querySelectorAll('.tab-panel')) {
    p.classList.toggle('hidden', p.dataset.panel !== sub.panel);
  }
  // открываем «Слои генерации» — рисуем превью по текущему сиду
  if (sub.panel === 'maplayers') updateMapPreview();
  saveTabState();
}

$('#tabbar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn || btn.dataset.tab === tabState.tab) return;
  tabState.tab = btn.dataset.tab;
  buildEditorTabs();
});
$('#subtabbar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-sub]');
  if (!btn) return;
  tabState.sub[currentEditorTab().id] = btn.dataset.sub;
  buildEditorTabs();
});

buildEditorTabs();

render();

// ============ АВТОИМПОРТ rts_content.json при открытии редактора ============
// Если редактор запущен через RTS.exe (или любой веб-сервер) и в папке игры
// есть rts_content.json — он загружается автоматически. Это решает главную
// проблему: даже если браузер не сохранил черновик (очистка данных, другой
// профиль, Firefox) — актуальный контент всё равно появится в редакторе.
// Черновик localStorage побеждает только если он ЯВНО свежее файла (тогда
// файл при сохранении не записался, а правки были сохранены в черновик).
(async function autoImportFromGameFolder() {
  let fileData = null, fileAt = 0;
  try {
    const resp = await fetch('rts_content.json?_=' + Date.now());
    if (resp.ok) {
      const d = await resp.json();
      if (d && d.units && d.buildings) {
        fileData = d;
        // свежесть файла: метка _updatedAt (ставится при сохранении) или время
        // изменения файла на диске (Last-Modified) — что новее
        fileAt = d._updatedAt || 0;
        try { fileAt = Math.max(fileAt, Date.parse(resp.headers.get('Last-Modified')) || 0); } catch (e2) { /* noop */ }
      }
    }
  } catch (e) { /* редактор открыт без сервера (file://) — работаем с черновиком */ }

  if (!fileData) {
    render();
    showStatus('Работаю с черновиком (rts_content.json не найден — откройте редактор через RTS.exe)', false);
    return;
  }

  const draftAt = readRTSDraftSavedAt(); // когда последний раз сохранялся черновик

  if (draftAt > fileAt) {
    // черновик свежее файла — не затираем его, но показываем, что файл тоже есть
    render();
    showStatus('Локальный черновик свежее файла — работаем с ним. Нажмите «💾 Сохранить», чтобы обновить rts_content.json', false);
    return;
  }

  // файл новее (или черновика нет) — импортируем его
  try {
    content = importRTSContent(JSON.stringify(fileData));
    sprites = loadRTSSprites();
    ensureBuiltinSprites();
    await hydrateSpriteImages(sprites); // докачиваем PNG из assets/sprites
    saveRTSSprites(sprites);
    dirty = false;
    $('#btnSave').classList.remove('btn-dirty');
    render();
    showStatus('Загружен rts_content.json из папки игры ✓', false);
  } catch (err) {
    render();
    showStatus('Не удалось импортировать rts_content.json: ' + err.message, true);
  }
})();