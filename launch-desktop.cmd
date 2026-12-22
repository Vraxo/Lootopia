@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules\electron" (
  echo Installing dependencies and Electron runtime...
  call npm install
  if errorlevel 1 exit /b 1
)

echo Building and launching Lootopia Desktop (Windows)...
call npm run electron
