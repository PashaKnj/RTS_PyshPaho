@echo off
chcp 65001 >nul
rem Редактор в отдельном окне без браузера (RTS.exe --editor)
rem Закройте это окно, чтобы остановить сервер.
title Mini RTS - server
cd /d "%~dp0"
if not exist RTS.exe goto nofile
RTS.exe --editor
goto end

:nofile
echo ОШИБКА: RTS.exe не найден рядом со start_editor.bat
echo Пересоберите RTS.exe или используйте start_server.bat

:end
pause