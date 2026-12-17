// ================= Локальный сервер для Mini RTS =================
// Запускается двойным кликом по RTS.exe (этот файл упакован внутрь)
// или командой «node server.js». Поднимает сервер на http://localhost:<порт>
// и открывает игру в браузере. Нужен потому, что при открытии через file://
// браузер блокирует чтение rts_content.json игрой.
//
// Никаких зависимостей — только стандартный модуль Node.js.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

// корень раздачи: рядом с RTS.exe (в обычном режиме — папка со скриптом)
const ROOT = process.pkg ? path.dirname(process.execPath) : __dirname;
const SERVER_START = Date.now(); // момент подъёма сервера — для проверки актуальности
// СНПИМОК mtime server.js на момент СТАРТА этого процесса: если файл изменён ПОСЛЕ
// запуска — сервер устарел, и запускатель редактора (--editor) его перезапустит.
// ВАЖНО: считывать только при старте, иначе сверка всегда «свежий».
let SERVER_JS_MTIME = null;
try { SERVER_JS_MTIME = fs.statSync(path.join(ROOT, 'server.js')).mtimeMs; } catch (e) { /* нет файла рядом с exe */ }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

function openBrowser(url) {
  // Windows: start через cmd; на всякий случай fallback на exec напрямую
  exec('cmd /c start "" "' + url + '"', (err) => {
    if (err) console.log('Не удалось открыть браузер автоматически: ' + url);
  });
}

// отдельное окно БЕЗ панелей браузера (режим приложения Edge)
function openAppWindow(url) {
  const candidates = [
    'msedge',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  const tryNext = (i) => {
    if (i >= candidates.length) { openBrowser(url); return; } // Edge нет — вкладка
    exec('"' + candidates[i] + '" --app="' + url + '" --window-size=1400,900', (err) => {
      if (err) tryNext(i + 1);
    });
  };
  tryNext(0);
}

// ---------- сохранение из редактора через сервер (работает в любом браузере) ----------
// POST /__rts/save  { json: «rts_content.json» (спрайты без dataURL), sprites: { id: dataURL } }
// → сервер пишет rts_content.json + assets/sprites/<id>.png прямо в папку игры.
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function handleSave(req, res) {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > 120 * 1024 * 1024) { req.destroy(); return; } // потолок 120 МБ
    chunks.push(c);
  });
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'неверный JSON' }));
      return;
    }
    try {
      // 1) проверяем контент
      const parsed = JSON.parse(body.json);
      if (!parsed.units || !parsed.buildings) throw new Error('нет units/buildings');
      // метка времени сохранения — редактор сверяет её со своим черновиком при автоимпорте
      parsed._updatedAt = Date.now();
      // 2) спрайты -> assets/sprites/<id>.png
      const sprites = body.sprites || {};
      for (const id of Object.keys(sprites)) {
        if (!SAFE_ID.test(id)) continue; // пропускаем подозрительные имена
        const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(sprites[id]));
        if (!m) continue;
        const dir = path.join(ROOT, 'assets', 'sprites');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, id + '.png'), Buffer.from(m[1], 'base64'));
      }
      // 3) rts_content.json (пишем изменённый parsed — с меткой _updatedAt)
      fs.writeFileSync(path.join(ROOT, 'rts_content.json'), JSON.stringify(parsed, null, 2));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, sprites: Object.keys(sprites).length }));
      console.log('[save] rts_content.json обновлён сервером (' + Object.keys(sprites).length + ' спрайт(ов))');
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  });
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(req.url.split('?')[0]);
  } catch (e) {
    res.writeHead(400); res.end('400'); return;
  }
  if (urlPath === '/') urlPath = '/index.html';

  // служебные точки редактора
  if (urlPath === '/__rts/ping' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
    return;
  }
  // версия/актуальность: pid процесса, момент запуска и mtime server.js в папке раздачи.
  // Запускатель редактора (RTS.exe --editor) сверяет это, чтобы понять:
  // сервер запущен ли, и не устарел ли (server.js изменён после его запуска).
  if (urlPath === '/__rts/version' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, pid: process.pid, startedAt: SERVER_START, serverJsMtime: SERVER_JS_MTIME }));
    return;
  }
  if (urlPath === '/__rts/save' && req.method === 'POST') {
    handleSave(req, res);
    return;
  }

  const filePath = path.join(ROOT, urlPath);
  // защита от выхода за пределы папки игры (../..)
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('403'); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404: файл не найден — ' + urlPath);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache', // контент игры всегда свежий
    };
    // Last-Modified — редактор сверяет свежесть rts_content.json со своим черновиком
    try { headers['Last-Modified'] = fs.statSync(filePath).mtime.toUTCString(); } catch (e) { /* noop */ }
    res.writeHead(200, headers);
    res.end(data);
  });
});

// значение флага вида --flag value (например --page perf.html?units=500)
function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

// ищем свободный порт: 8000, 8001, ... (если 8000 занят)
function start(portAttempt) {
  const port = 8000 + portAttempt;
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && portAttempt < 20) {
      start(portAttempt + 1);
    } else {
      console.log('Не удалось поднять сервер: ' + e.message);
      console.log('Нажмите Enter, чтобы закрыть окно.');
      process.stdin.once('data', () => process.exit(1));
    }
  });
  server.listen(port, '127.0.0.1', () => {
    // --page <путь> — какая страница открывается в браузере (для perf-теста и пр.)
    const page = argValue('--page') || 'index.html';
    const url = 'http://localhost:' + port + '/' + page;
    console.log('====================================================');
    const editorUrl = 'http://localhost:' + port + '/editor.html';
    console.log('  Mini RTS: сервер запущен');
    console.log('  Игра:     ' + url);
    console.log('  Редактор: ' + editorUrl + ' (или RTS.exe --editor — окно без браузера)');
    console.log('  Папка:    ' + ROOT);
    console.log('----------------------------------------------------');
    console.log('  Чтобы остановить — закройте это окно.');
    console.log('====================================================');
    if (process.argv.includes('--editor')) {
      // режим редактора: отдельное окно без панелей браузера
      if (!process.argv.includes('--no-browser')) openAppWindow(editorUrl);
    } else if (!process.argv.includes('--no-browser')) {
      openBrowser(url);
    }
    if (page !== 'index.html') console.log('  Открыта страница: ' + url);
  });
}

// проверка: не запущена ли уже игра (ищем наш сервер на портах 8000-8009).
// если да — не поднимаем второй сервер (иначе получилось бы две вкладки),
// а просто открываем уже работающий.
function findExistingServer(fromPort, cb) {
  if (fromPort > 8009) { cb(null); return; }
  const req = http.get({ host: '127.0.0.1', port: fromPort, path: '/__rts/ping', timeout: 400 }, (res) => {
    let d = '';
    res.on('data', (c) => { d += c; });
    res.on('end', () => {
      let ok = false;
      try { ok = JSON.parse(d).ok === true; } catch (e) {}
      if (ok) cb(fromPort);
      else findExistingServer(fromPort + 1, cb);
    });
  });
  req.on('error', () => findExistingServer(fromPort + 1, cb));
  req.on('timeout', () => { req.destroy(); findExistingServer(fromPort + 1, cb); });
}

// запрос JSON-эндпоинта (для проверки версии работающего сервера)
function getJsonFrom(port, urlPath, cb) {
  const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: 1500 }, (res) => {
    let d = '';
    res.on('data', (c) => { d += c; });
    res.on('end', () => {
      try { cb(JSON.parse(d)); } catch (e) { cb(null); }
    });
  });
  req.on('error', () => cb(null));
  req.on('timeout', () => { req.destroy(); cb(null); });
}

// ---------- УМНЫЙ ЗАПУСКАТЕЛЬ РЕДАКТОРА (RTS.exe --editor) ----------
// 1) сервера нет — поднимаем свой и открываем окно редактора;
// 2) сервер есть и свежий (server.js не менялся после его запуска) —
//    просто открываем редактор в уже работающем;
// 3) сервер есть, но устарел — гасим его и поднимаем свежий.
function launchEditor() {
  findExistingServer(8000, (port) => {
    if (!port) { start(0); return; }
    getJsonFrom(port, '/__rts/version', (v) => {
      let localMtime = null;
      try { localMtime = fs.statSync(path.join(ROOT, 'server.js')).mtimeMs; } catch (e) { /* нет server.js рядом */ }
      // устарел = запущенный сервер видит другой mtime server.js (изменён/другая папка)
      const stale = v && v.serverJsMtime != null && localMtime != null && v.serverJsMtime !== localMtime;
      if (stale && v.pid) {
        console.log('Найден устаревший сервер (pid ' + v.pid + ') — перезапускаю...');
        exec('taskkill /F /PID ' + v.pid, (err) => {
          if (err) { // не получилось убить — откроем что есть
            if (!process.argv.includes('--no-browser')) openAppWindow('http://localhost:' + port + '/editor.html');
            setTimeout(() => process.exit(0), 800);
            return;
          }
          setTimeout(() => start(0), 700); // даём порту освободиться
        });
      } else {
        if (!process.argv.includes('--no-browser')) openAppWindow('http://localhost:' + port + '/editor.html');
        setTimeout(() => process.exit(0), 800);
      }
    });
  });
}

if (process.argv.includes('--no-single-instance')) {
  if (process.argv.includes('--editor')) launchEditor(); else start(0);
} else if (process.argv.includes('--editor')) {
  launchEditor(); // сам содержит проверку «уже запущен» — второй findExistingServer не нужен
} else {
  findExistingServer(8000, (port) => {
    if (port) {
      // существующий сервер тоже умеет отдавать любую страницу — открываем её
      const page = argValue('--page') || 'index.html';
      const url = 'http://localhost:' + port + '/' + page;
      console.log('Игра уже запущена: ' + url);
      console.log('Открываю существующее окно...');
      if (!process.argv.includes('--no-browser')) openBrowser(url);
      setTimeout(() => process.exit(0), 800);
    } else {
      start(0);
    }
  });
}