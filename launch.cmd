@echo off
cd /d "%~dp0"
title Lootopia
echo ==========================================
echo   LOOTOPIA - launching...
echo ==========================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 20 or newer from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo First run: installing dependencies with npm ci...
  call npm ci
  if errorlevel 1 (
    echo Dependency installation failed. See the errors above.
    pause
    exit /b 1
  )
)
echo Starting the game server and dev server...
echo The game will open in your browser at http://localhost:5173
echo Close this window or press Ctrl+C to stop the game.
start /b cmd /c "timeout /t 6 /nobreak >nul && start http://localhost:5173"
call npm run launch
echo.
echo Lootopia stopped.
pause
