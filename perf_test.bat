@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Mini RTS - тест производительности
where node >nul 2>nul
if errorlevel 1 goto nonode
echo === Mini RTS - ТЕСТ ПРОИЗВОДИТЕЛЬНОСТИ (настоящая игра) ===
echo.
set "PF_UNITS="
set /p PF_UNITS=Мечников на сторону (10-2000, Enter = 500): 
echo %PF_UNITS%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 set PF_UNITS=500
set "PF_CAM="
set /p PF_CAM=Камера сама следит за боем? (y/n, Enter = n): 
set "CAM=0"
if /i "%PF_CAM%"=="y" set CAM=1
echo.
echo Настройки: %PF_UNITS% на сторону, камера: %CAM% (1 - авто, 0 - свободна).
echo Поднимаю сервер и открываю perf.html...
node server.js --page "perf.html?units=%PF_UNITS%&cam=%CAM%"
echo.
echo Сервер остановлен (окно закрыто).
pause
goto end

:nonode
echo [ОШИБКА] Node.js не найден в PATH.
echo Тест открывается через HTTP-сервер server.js — нужен установленный Node.js.
echo (напрямую perf.html открывать НЕЛЬЗЯ: браузер не даст грузить спрайты с file://)

:end
pause