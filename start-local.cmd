@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required. Install it, then run this file again.
  pause
  exit /b 1
)
node "scripts/build-standalone.mjs"
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)
echo.
echo Pocket Ledger is starting at http://127.0.0.1:4173
echo Open that address in your browser. Keep this window open while using the app.
echo Press Ctrl+C to stop the app.
echo Your data stays in the data folder beside this launcher.
echo.
node "scripts/local-server.mjs"
pause
