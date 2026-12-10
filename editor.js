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

const $ = (sel) => document.querySelector(sel);

// ---------------- превью спрайтов на canvas (копия процедурной графики игры) ----------------
const TEAM_COLOR = '#567b8c';

function drawPreview(canvas, def, isBuilding) {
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
      // вписываем кадр в превью (абсолютный размер в px на экран не показываем —
      // важно только соотношение сторон и пивот)
      const fit = Math.min(canvas.width / f.w, canvas.height / f.h, 1);
      const dw = f.w * fit, dh = f.h * fit;
      // пивот: точка (px, py) кадра оказывается в центре превью — как позиция юнита в игре
      ctx.save();
      ctx.imageSmoothingEnabled = fit < 1;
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
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // центрируем и увеличиваем спрайт в 2 раза
  if (isBuilding) {
    const sizes = { townhall: [76, 76], barracks: [64, 64], tower: [48, 62], wall: [44, 44] };
    const [w, h] = sizes[def.sprite] || [64, 64];
    ctx.translate((canvas.width - w * 2) / 2, (canvas.height - h * 2) / 2);
    ctx.scale(2, 2);
    drawBuildingSprite(ctx, def.sprite);
  } else {
    ctx.translate((canvas.width - 24 * 3) / 2, (canvas.height - 26 * 3) / 2);
    ctx.scale(3, 3);
    drawPersonSprite(ctx, def.sprite);
  }
  ctx.restore();
}

// блок «свой спрайт» для карточки юнита/постройки
function customSpriteHTML(def, isBuilding) {
  const opts = '<option value=""' + (!def.customSprite ? ' selected' : '') + '>— игровой (процедурный) —</option>' +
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
  // внешний вид спрайта — отдельно от игрового размера (⭕ Радиус / 📐 Размер выше):
  // АБСОЛЮТНЫЙ размер картинки в пикселях игры и точка привязки (пивот).
  // Одинаковое число у разных юнитов/построек = одинаковый размер спрайта в игре.
  let lookField = '';
  if (def.customSprite) {
    const defSize = isBuilding ? 56 : 26; // как у процедурных спрайтов игры
    lookField =
      fieldNum('🔍 Размер спрайта (px по длинной стороне)', def.spriteSize != null ? def.spriteSize : defSize, 'spriteSize', 2) +
      '<div class="field"><label>📍 Пивот X (0=лево, 0.5=центр, 1=право)</label>' +
        '<input type="number" step="0.05" min="0" max="1" value="' + (def.pivotX != null ? def.pivotX : 0.5) + '" data-bind="pivotX"></div>' +
      '<div class="field"><label>📍 Пивот Y (0=верх, 0.5=центр, 1=низ)</label>' +
        '<input type="number" step="0.05" min="0" max="1" value="' + (def.pivotY != null ? def.pivotY : 0.5) + '" data-bind="pivotY"></div>';
  }
  return '<div class="custom-box"><div class="fields">' +
    '<div class="field"><label>🖼 Свой спрайт (PNG / спрайт-лист)</label><select data-f="customSprite">' + opts + '</select></div>' +
    frameField + lookField +
    '<div class="field"><label>Загрузить новый</label><div class="up-btns">' +
      '<button class="btn" data-up="png" title="Обычная PNG-картинка — один кадр на всё изображение">＋ PNG…</button>' +
      '<button class="btn" data-up="sheet" title="PNG-лист с несколькими кадрами — откроется разметка">＋ Лист…</button>' +
    '</div></div>' +
  '</div>' +
  (def.customSprite ? '<div class="hint-note">⭕ Радиус / 📐 Размер — игровой размер (коллизии, выбор); 🔍 размер спрайта (px) и 📍 пивот меняют только внешний вид картинки. Поставьте всем одинаковый размер — все спрайты будут одного размера. Крестик на превью — точка привязки к позиции.</div>' : '') +
  '</div>';
}

function drawBuildingSprite(ctx, sprite) {
  if (sprite === 'townhall' || sprite === 'barracks') return drawHouse(ctx, sprite === 'townhall');
  if (sprite === 'tower') return drawTower(ctx);
  return drawWall(ctx);
}

function drawHouse(ctx, isTH) {
  const w = isTH ? 76 : 64, h = isTH ? 76 : 64;
  const roofTop = isTH ? 16 : 2;
  if (isTH) { // флагшток + флаг
    ctx.strokeStyle = '#48576e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, roofTop + 4); ctx.stroke();
    ctx.fillStyle = TEAM_COLOR;
    ctx.beginPath(); ctx.moveTo(w / 2, 1); ctx.lineTo(w / 2 + 16, 6); ctx.lineTo(w / 2, 11); ctx.fill();
  }
  ctx.fillStyle = TEAM_COLOR; // крыша
  ctx.beginPath(); ctx.moveTo(w * 0.02, h * 0.45); ctx.lineTo(w * 0.98, h * 0.45); ctx.lineTo(w / 2, roofTop); ctx.fill();
  ctx.fillStyle = '#faeada'; // стены
  ctx.fillRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  ctx.strokeStyle = '#48576e'; ctx.lineWidth = 2;
  ctx.strokeRect(w * 0.12, h * 0.45, w * 0.76, h * 0.55);
  ctx.fillStyle = '#b5502f'; // дверь
  ctx.fillRect(w * 0.42, h * 0.68, w * 0.16, h * 0.32);
  ctx.fillStyle = '#bce9f5'; // окна
  ctx.fillRect(w * 0.2, h * 0.55, w * 0.14, h * 0.14);
  ctx.fillRect(w * 0.66, h * 0.55, w * 0.14, h * 0.14);
}

function drawTower(ctx) {
  ctx.fillStyle = '#93b6c7'; ctx.fillRect(12, 16, 24, 44);
  ctx.strokeStyle = '#48576e'; ctx.lineWidth = 2; ctx.strokeRect(12, 16, 24, 44);
  ctx.fillStyle = TEAM_COLOR; ctx.fillRect(8, 12, 32, 8);
  ctx.fillStyle = '#93b6c7';
  ctx.fillRect(8, 4, 6, 8); ctx.fillRect(21, 4, 6, 8); ctx.fillRect(34, 4, 6, 8);
  ctx.strokeStyle = '#48576e'; ctx.lineWidth = 1;
  ctx.strokeRect(8, 4, 6, 8); ctx.strokeRect(21, 4, 6, 8); ctx.strokeRect(34, 4, 6, 8);
  ctx.fillStyle = '#1f1c1e';
  ctx.fillRect(22, 26, 4, 10); ctx.fillRect(22, 44, 4, 10);
}

function drawWall(ctx) {
  ctx.fillStyle = '#93b6c7'; ctx.fillRect(2, 12, 40, 30);
  ctx.fillStyle = TEAM_COLOR;
  ctx.fillRect(2, 4, 8, 8); ctx.fillRect(18, 4, 8, 8); ctx.fillRect(34, 4, 8, 8);
  ctx.strokeStyle = '#567b8c'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(2, 22); ctx.lineTo(42, 22); ctx.moveTo(2, 32); ctx.lineTo(42, 32);
  ctx.moveTo(12, 12); ctx.lineTo(12, 22); ctx.moveTo(28, 12); ctx.lineTo(28, 22);
  ctx.moveTo(20, 22); ctx.lineTo(20, 32); ctx.moveTo(34, 22); ctx.lineTo(34, 32);
  ctx.moveTo(10, 32); ctx.lineTo(10, 42); ctx.moveTo(26, 32); ctx.lineTo(26, 42);
  ctx.stroke();
  ctx.strokeStyle = '#48576e'; ctx.lineWidth = 2; ctx.strokeRect(2, 12, 40, 30);
}

function drawPersonSprite(ctx, art) {
  const tc = TEAM_COLOR, skin = '#faeada';
  ctx.fillStyle = '#48576e';
  ctx.fillRect(7, 18, 3, 7); ctx.fillRect(12, 18, 3, 7);
  ctx.fillStyle = tc;
  ctx.beginPath(); ctx.roundRect(5, 9, 12, 10, 2); ctx.fill();
  if (art === 'worker') {
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(11, 5, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a8a852'; // соломенная шляпа
    ctx.fillRect(6, 1, 10, 2); ctx.fillRect(8, 0, 6, 2);
    ctx.strokeStyle = '#944815'; ctx.lineWidth = 2; // кирка
    ctx.beginPath(); ctx.moveTo(18, 6); ctx.lineTo(20, 17); ctx.stroke();
    ctx.strokeStyle = '#93b6c7';
    ctx.beginPath(); ctx.moveTo(16, 5); ctx.lineTo(21, 8); ctx.stroke();
  } else {
    ctx.fillStyle = '#93b6c7'; ctx.beginPath(); ctx.arc(11, 4, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(11, 7, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = tc; ctx.beginPath(); ctx.arc(11, 0, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f2fffc'; ctx.lineWidth = 2; // меч
    ctx.beginPath(); ctx.moveTo(19, 3); ctx.lineTo(19, 15); ctx.stroke();
    ctx.strokeStyle = '#944815';
    ctx.beginPath(); ctx.moveTo(17, 13); ctx.lineTo(21, 13); ctx.stroke();
  }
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
      '<div class="fields">' +
        '<div class="field"><label>Спрайт (внешний вид)</label>' +
          '<select data-f="sprite">' +
            '<option value="townhall"' + (def.sprite === 'townhall' ? ' selected' : '') + '>🏰 Дом с флагом (как ратуша)</option>' +
            '<option value="barracks"' + (def.sprite === 'barracks' ? ' selected' : '') + '>🏠 Дом</option>' +
            '<option value="tower"' + (def.sprite === 'tower' ? ' selected' : '') + '>🗼 Башня</option>' +
            '<option value="wall"' + (def.sprite === 'wall' ? ' selected' : '') + '>🧱 Стена</option>' +
          '</select></div>' +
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
      '<div class="attack-box"' + (def.canAttack ? '' : ' hidden') + '>' +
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
      '<div class="produces-box" style="margin-top:6px"><div class="pl">🏭 Производит юнитов:</div>' + produces + '</div>' +
      customSpriteHTML(def, true) +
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
      '<div class="fields">' +
        '<div class="field"><label>Спрайт (внешний вид)</label>' +
          '<select data-f="sprite">' +
            '<option value="worker"' + (def.sprite === 'worker' ? ' selected' : '') + '>👷 Рабочий (шляпа, кирка)</option>' +
            '<option value="warrior"' + (def.sprite === 'warrior' ? ' selected' : '') + '>⚔️ Воин (шлем, меч)</option>' +
          '</select></div>' +
        '<div class="field"><label>🗡 Тип атаки</label><select data-f="attackType">' +
          '<option value="melee"' + (def.attackType === 'melee' ? ' selected' : '') + '>Ближний бой</option>' +
          '<option value="ranged"' + (def.attackType === 'ranged' ? ' selected' : '') + '>Дальний бой</option>' +
        '</select></div>' +
        '<div class="field wide check-field">' +
          '<input type="checkbox" id="wk_' + key + '"' + (def.isWorker ? ' checked' : '') + ' data-f="isWorker">' +
          '<label for="wk_' + key + '">👷 Рабочий (добывает золото и строит здания)</label>' +
        '</div>' +
        '<div class="field wide check-field">' +
          '<input type="checkbox" id="fl_' + key + '"' + (def.spriteFacesLeft ? ' checked' : '') + ' data-f="spriteFacesLeft">' +
          '<label for="fl_' + key + '" title="Если картинка юнита нарисована смотрющей ВЛЕВО — отметьте, и разворот при ходьбе будет наоборот">🪞 Спрайт изначально смотрит влево (разворот наоборот)</label>' +
        '</div>' +
        fieldNum('💥 Урон', def.damage, 'damage') +
        fieldNum('❤ Здоровье', def.hp, 'hp') +
        fieldNum('🏃 Скорость', def.speed, 'speed') +
        fieldNum('🎯 Макс. дальность атаки', def.range, 'range') +
        fieldNum('⭕ Радиус (размер)', def.radius, 'radius', 0.5) +
        fieldNum('💰 Цена', def.cost, 'cost') +
        fieldNum('⏱ Время обучения (сек)', def.trainTime, 'trainTime') +
      '</div>' +
      customSpriteHTML(def, false) +
      (def.attackType === 'ranged' && (def.range || 0) < 60 ? '<div class="warn-note">⚠ Дальность мала (' + def.range + ') — стрелок будет бить «в упор». Поставьте хотя бы 120–200.</div>' : '') +
      (hasProducer ? '' : '<div class="warn-note">⚠ Ни одна постройка не производит этого юнита — отметьте его галочкой «производит» на карточке нужной постройки, иначе в игре он будет недоступен.</div>') +
      (locked ? '<div class="warn-note">Этот юнит нужен игровому процессу (стартовый юнит / волны врагов) — удаление заблокировано.</div>' : '') +
    '</div>' +
  '</div>';
}

// ---------------- ресурсы ----------------
// превью ресурса на карточке: свой спрайт — через drawPreview, иначе рисуем
// миниатюру генерации (лес / одна жила / кучка жил)
function drawResourcePreview(canvas, def) {
  if (def.customSprite) { drawPreview(canvas, def, false); return; } // свой спрайт (в т.ч. «нет картинки»)
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const cx = canvas.width / 2, cy = canvas.height / 2;
  if ((def.gen || 'scatter') === 'forest') {
    // мини-лес: несколько деревьев
    const spots = [[-28, 14], [0, -14], [26, 10], [-12, -2], [14, 26], [34, -20], [-34, -18]];
    for (const [dx, dy] of spots) {
      ctx.fillStyle = '#944815';
      ctx.fillRect(cx + dx - 2, cy + dy + 4, 4, 8);
      ctx.fillStyle = '#505c47';
      ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#75824a';
      ctx.beginPath(); ctx.arc(cx + dx - 4, cy + dy + 2, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + dx + 4, cy + dy + 2, 5, 0, Math.PI * 2); ctx.fill();
    }
  } else if ((def.gen || 'scatter') === 'cluster') {
    // кучка источников (2–11 штук рядом)
    const spots = [[-20, -12], [14, -18], [-2, 6], [24, 10], [-24, 18], [8, 30], [-8, -30]];
    for (const [dx, dy] of spots) {
      ctx.fillStyle = '#e8ab48';
      ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#944815'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 9, 0, Math.PI * 2); ctx.stroke();
    }
  } else {
    // одна жила
    ctx.fillStyle = '#e8ab48';
    ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#944815'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#944815'; ctx.font = 'bold 10px "Pixelify Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(def.amount || 0), cx, cy + 4);
  }
}

function resourceCardHTML(key, def) {
  const gen = def.gen || 'scatter';
  const countLabel = gen === 'forest' ? '🔢 Частотность (кластеров леса на карте)'
    : gen === 'cluster' ? '🔢 Частотность (групп — в каждой 2–11 источников)'
    : '🔢 Частотность (источников на карте)';
  const genNote = gen === 'forest' ? 'Деревья — декор: кластерами, как лес в стандартной карте (не добываются).'
    : gen === 'cluster' ? 'Источники появляются кучками: от 2 до 11 штук рядом друг с другом.'
    : 'Одиночные источники, расставленные по карте случайно.';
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
      '<div class="hint-note">' + genNote + ' Свой спрайт меняет вид источника на карте; он ужимается по мере добычи золота (вариация по остатку).</div>' +
      customSpriteHTML(def, false) +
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
}

// превью карточки по её типу (юнит / постройка / ресурс)
function redrawCardPreview(card) {
  const t = card.dataset.type;
  const store = t === 'building' ? content.buildings : t === 'unit' ? content.units : (content.resources || {});
  const def = store[card.dataset.key];
  if (!def) return;
  const cv = card.querySelector('canvas');
  if (!cv) return;
  if (t === 'resource') drawResourcePreview(cv, def);
  else drawPreview(cv, def, t === 'building');
}

// ------- библиотека спрайтов -------
function renderSpriteLibrary() {
  const list = $('#spriteList');
  const entries = Object.entries(sprites);
  list.innerHTML = entries.map(([id, s]) => {
    const n = (s.frames && s.frames.length) || 0;
    return '<div class="sprite-item" data-spr="' + id + '">' +
      '<canvas width="96" height="72" data-sprprev="' + id + '"></canvas>' +
      '<div class="sprite-name" title="' + s.name + '">' + s.name + '</div>' +
      '<div class="sprite-frames">' + (n ? n + ' кадр(ов)' : '⚠ не размечен') + '</div>' +
      '<div class="sprite-btns">' +
        '<button class="btn" data-sprmark="' + id + '">✂ Разметить</button>' +
        '<button class="btn-danger" data-sprdel="' + id + '" title="Удалить спрайт">🗑</button>' +
      '</div>' +
    '</div>';
  }).join('') || '<div class="empty-note">Пока пусто. Загрузите PNG через кнопку «＋ PNG…» на карточке юнита/постройки — или через «＋ Лист…» для спрайт-листа с разметкой кадров.</div>';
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
  else if (f === 'sprite') {
    def.sprite = e.target.value;
    redrawCardPreview(card);
  }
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
  else if (f === 'isWorker') {
    def.isWorker = e.target.checked;
    redrawCardPreview(card);
  }
  else if (f === 'spriteFacesLeft') {
    // картинка изначально смотрит влево — логика флипа при ходьбе инвертируется
    def.spriteFacesLeft = e.target.checked;
    if (!def.spriteFacesLeft) delete def.spriteFacesLeft; // чистим JSON от ложного значения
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
  // кнопка «✂ Разметить» в библиотеке
  const mark = e.target.closest('[data-sprmark]');
  if (mark) { openSheetMarker(mark.dataset.sprmark); return; }
  // удаление спрайта из библиотеки
  const sdel = e.target.closest('[data-sprdel]');
  if (sdel) {
    const id = sdel.dataset.sprdel;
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
  const store = pendingCard.dataset.type === 'building' ? content.buildings : content.units;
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
  const light = JSON.stringify({ units: content.units, buildings: content.buildings, resources: content.resources || {}, sprites: spritesForGameDir() }, null, 2);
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
  const json = exportRTSContent(content.units, content.buildings, content.resources, sprites);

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
    customSprite: null, customFrame: 0, spriteSize: 28,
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
  saveRTSContent(content.units, content.buildings, content.resources); // черновик редактора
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
  const json = exportRTSContent(content.units, content.buildings, content.resources, sprites);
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