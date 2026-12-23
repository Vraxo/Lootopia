@echo off
setlocal
cd /d "%~dp0"
title Lootopia
echo ==========================================
echo   LOOTOPIA - Desktop Launcher
echo ==========================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 20 or newer from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
call node scripts/launch-desktop.mjs
if errorlevel 1 (
  echo.
  echo Lootopia exited with an error. See the messages above.
  pause
  exit /b 1
)
