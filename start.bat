@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск RackForge 3D (http://127.0.0.1:5177)...
call npm.cmd run dev -- --open
if errorlevel 1 (
  echo.
  echo Ошибка запуска. Проверьте установку Node.js.
  pause
)
