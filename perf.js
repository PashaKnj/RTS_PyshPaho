// ============================================================================
// RTS — ТЕСТ ПРОИЗВОДИТЕЛЬНОСТИ НА НАСТОЯЩЕЙ ИГРЕ.
// Работает ПОВЕРХ game.js: страница (perf.html) загружает игру целиком, а этот
// скрипт превращает запущенный матч в арену — снимает постройки/шахты/волны и
// ставит мечников отрядами. Юниты воюют НАСТОЯЩЕЙ логикой Unit: аггро,
// attack-move, перезарядка, коллизии, HP-бары, кровь — всё как в игре.
//
// Настройки передаются query-параметрами (их собирает perf_test.bat):
//   ?units=N   — мечников на сторону (10..2000, по умолчанию 500)
//   ?cam=1     — камера сама следит за серединой боя (по умолчанию 0 — свободна)
//
// Запуск: только через perf_test.bat — страница обязана открываться через
// HTTP-сервер (server.js): на file:// браузер запрещает XHR-загрузку спрайтов.
// ============================================================================
'use strict';

// ---------------- настройки из query-параметров ----------------
const PF_Q = new URLSearchParams(location.search);
const PF_UNITS = Math.max(10, Math.min(2000, parseInt(PF_Q.get('units'), 10) || 500));
const PF_CAM = PF_Q.get('cam') === '1';   // автоконтроль камерой (для автотестов)

// ---------------- параметры расстановки ----------------
const PF_FORM_COLS = 10, PF_FORM_ROWS = 5;   // отряд: 10 x 5 = 50 мечников
const PF_SQ_SIZE = PF_FORM_COLS * PF_FORM_ROWS;
const PF_FORM_GAP = 14;                      // шаг между мечниками в строю, px
const PF_SQ_GAP = 12;                        // зазор между отрядами, px
const PF_SQ_COLS = 5;                        // отрядов в ряду (рядов — сколько нужно)
const PF_X0 = 250;                           // отступ стороны от края карты
const PF_TYPE = 'warrior';                   // мечник из rts_content.json

const PF_PITCH_X = PF_FORM_COLS * PF_FORM_GAP + PF_SQ_GAP;
const PF_PITCH_Y = PF_FORM_ROWS * PF_FORM_GAP + PF_SQ_GAP;
const PF_FORM_W = (PF_FORM_COLS - 1) * PF_FORM_GAP;
const PF_FORM_H = (PF_FORM_ROWS - 1) * PF_FORM_GAP;

function squadTotal() { return Math.max(1, Math.ceil(PF_UNITS / PF_SQ_SIZE)); }
function squadCols() { return Math.min(PF_SQ_COLS, squadTotal()); }
function sideW() { return (squadCols() - 1) * PF_PITCH_X + PF_FORM_W; }
function sideH() {
  const rows = Math.ceil(squadTotal() / squadCols());
  return (rows - 1) * PF_PITCH_Y + PF_FORM_H;
}

window.__perfError = null;
window.addEventListener('error', (e) => { window.__perfError = String(e.message); });

// ---------------- ожидание готовности сцены и запуск арены ----------------
(function boot() {
  const iv = setInterval(() => {
    const g = window.__rtsGame;
    const sc = g && g.scene && g.scene.getScene('game');
    if (!sc || !Array.isArray(sc.units) || !Array.isArray(sc.buildings)) return; // create() ещё не выполнен
    clearInterval(iv);
    setupArena(sc);
  }, 100);
})();

function squadOrigin(team, s) {
  const x0 = team === 0 ? PF_X0 : WORLD_W - PF_X0 - sideW();
  const y0 = (WORLD_H - sideH()) / 2;
  return {
    x: x0 + (s % squadCols()) * PF_PITCH_X,
    y: y0 + Math.floor(s / squadCols()) * PF_PITCH_Y
  };
}

function setupArena(sc) {
  console.log('[perf] настройки: юнитов на сторону = ' + PF_UNITS +
    ', автокамера = ' + (PF_CAM ? 'да' : 'нет') + ', отрядов на сторону = ' + squadTotal());

  // 1. звук и эффекты КАК в основной игре: удары/смерти слышны, кровь от
  //    попаданий и пятна от трупов даёт боевая логика game.js — ничего не глушим

  // 2. снять все отложенные события: волны, сюжет, очереди обучения
  sc.time.removeAllEvents();

  // 3. очистить карту: чистая арена, без баз и рабочих
  //    (именно destroy(), НЕ removeBuilding() — иначе сработает поражение)
  for (const u of sc.units) u.destroy();
  sc.units = [];
  sc.selectedUnits = [];
  for (const b of sc.buildings) b.destroy();
  sc.buildings = [];
  sc.playerTH = null;
  for (const o of sc.ores) o.destroy();
  sc.ores = [];

  // 4. поставить мечников отрядами — НАСТОЯЩИМ spawnUnit()
  const sqs = squadTotal();
  for (let team = 0; team < 2; team++) {
    for (let s = 0; s < sqs; s++) {
      const o = squadOrigin(team, s);
      const inSquad = Math.min(PF_SQ_SIZE, PF_UNITS - s * PF_SQ_SIZE);
      for (let i = 0; i < inSquad; i++) {
        const c = i % PF_FORM_COLS, r = Math.floor(i / PF_FORM_COLS);
        sc.spawnUnit(team, PF_TYPE, o.x + c * PF_FORM_GAP, o.y + r * PF_FORM_GAP);
      }
    }
  }

  // 5. приказ attack-move на зеркальные позиции врага — настоящая боевая логика:
  //    отряды маршируют и сами втягиваются в бой (аггро 220 px)
  for (const u of sc.units) {
    u.attackMove = true;
    const en = squadOrigin(1 - u.team, squadOf(sc, u));
    u.orderPos = { x: en.x + PF_FORM_W / 2, y: en.y + PF_FORM_H / 2 };
  }

  // 6. HUD-оверлей: FPS и живые с каждой стороны (как HUD игры, scrollFactor 0)
  sc.hudFps = sc.add.text(10, 10, '', {
    fontSize: '16px', color: '#f2fffc', fontFamily: GAME_FONT,
    backgroundColor: '#1f1c1e99', padding: { x: 8, y: 4 }
  }).setOrigin(0, 0).setScrollFactor(0).setDepth(102);
  sc.hudEnd = sc.add.text(0, 0, '', {
    fontSize: '40px', color: '#f2fffc', fontFamily: GAME_FONT,
    backgroundColor: '#1f1c1e99', align: 'center', padding: { x: 12, y: 8 }
  }).setOrigin(0.5).setScrollFactor(0).setDepth(102).setVisible(false);
  sc.assignCameras();   // распределить оверлей по камерам как остальной HUD

  // 7. камера: масштаб НЕ трогаем — как в основной игре (зум 1.15 ставит game.js).
  //    при cam=1 следит за боем каждый кадр; иначе один раз центрируем арену
  //    и дальше не вмешиваемся (юзер водит камерой сам)
  if (!PF_CAM) {
    sc.cameras.main.centerOn(WORLD_W / 2, WORLD_H / 2);   // стартовый общий план
  }

  // 8. пересчёт HUD и определение конца боя
  sc._perf = { t: 0, fpsSum: 0, hudT: 0, over: false };
  sc.events.on('update', (time, delta) => perfUpdate(sc, delta));
  console.log('[perf] арена готова: ' + PF_UNITS + ' x 2 мечников, карта ' + WORLD_W + 'x' + WORLD_H);
}

// отряд юнита: пересчёт по позиции не надёжен после перемещений —
// запоминаем индекс отряда один раз при первом проходе
function squadOf(sc, u) {
  if (u._pfSquad === undefined) {
    let best = 0, bd = 1e18;
    const sqs = squadTotal();
    for (let team = 0; team < 2; team++) {
      for (let s = 0; s < sqs; s++) {
        const o = squadOrigin(team, s);
        const dx = o.x - u.x, dy = o.y - u.y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = s; }
      }
    }
    u._pfSquad = best;
  }
  return u._pfSquad;
}

function perfUpdate(sc, delta) {
  const p = sc._perf;
  if (!p) return;
  const dt = Math.min(delta, 100) / 1000;
  if (p.over) return;
  p.t += dt;
  p.fpsSum += sc.game.loop.actualFps * dt;

  p.hudT += dt;
  if (p.hudT < 0.25) return;
  p.hudT = 0;

  // автокамера (только если включена настройкой cam=1)
  if (PF_CAM && sc.units.length) {
    let mx = 0, my = 0;
    for (const u of sc.units) { mx += u.x; my += u.y; }
    sc.cameras.main.centerOn(mx / sc.units.length, my / sc.units.length);
  }

  let l = 0, r = 0;
  for (const u of sc.units) { if (u.team === 0) l++; else r++; }
  sc.hudFps.setText(
    'FPS: ' + Math.round(sc.game.loop.actualFps) +
    '  |  Левые: ' + l + '  |  Правые: ' + r +
    '  |  Время: ' + p.t.toFixed(1) + ' с' +
    '\nТест НАСТОЯЩЕЙ игры: логика Unit как в матче. Юнитов на сторону: ' + PF_UNITS +
    ' | камера: ' + (PF_CAM ? 'авто' : 'свободна') +
    ' | рендер: ' + (sc.game.renderer && sc.game.renderer.gl ? 'WebGL (GPU)' : 'Canvas (CPU)')
  );

  if (l === 0 || r === 0) {
    p.over = true;
    const name = l === r ? 'НИЧЬЯ' : (l > r ? 'ЛЕВЫЕ' : 'ПРАВЫЕ');
    const avg = p.t > 0 ? Math.round(p.fpsSum / p.t) : 0;
    sc.hudEnd.setText('Победили ' + name + '\nВремя: ' + p.t.toFixed(1) + ' c  |  Средний FPS: ' + avg).setVisible(true);
    console.log('[perf] победители:', name, '| время:', p.t.toFixed(1) + ' c',
      '| средний FPS:', avg, '| осталось:', l, 'vs', r);
  }
}

// перезапуск теста из консоли (клик по полю в тесте не нужен — там выделение юнитов)
window.__perfRestart = () => location.reload();

// статистика для headless-проверок
window.__perfStats = () => {
  const g = window.__rtsGame;
  const sc = g && g.scene && g.scene.getScene('game');
  if (!sc || !sc._perf) return null;
  let l = 0, r = 0;
  for (const u of sc.units) { if (u.team === 0) l++; else r++; }
  return {
    fps: Math.round(sc.game.loop.actualFps),
    aliveL: l, aliveR: r,
    t: +sc._perf.t.toFixed(1),
    over: sc._perf.over,
    error: window.__perfError
  };
};