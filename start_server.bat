@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Mini RTS - server
echo Запуск локального сервера Mini RTS...
where node >nul 2>nul
if not "%errorlevel%"=="0" (
  echo.
  echo [ОШИБКА] Node.js не найден в PATH.
  echo Используйте RTS.exe — он работает без установленного Node.js.
  echo.
  pause
  exit /b 1
)
node server.js
echo.
echo Сервер остановлен.
pause