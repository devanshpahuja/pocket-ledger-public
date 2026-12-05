@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist "runtime\node.exe" (
  echo The bundled runtime is missing. Extract the entire ZIP before starting.
  pause
  exit /b 1
)
if not exist "dist\server\index.js" (
  echo The app bundle is missing. Extract the entire ZIP before starting.
  pause
  exit /b 1
)
if not defined POCKET_LEDGER_PORT set "POCKET_LEDGER_PORT=4173"
set "POCKET_LEDGER_DATA_DIR=%~dp0data"
echo.
echo Once Pocket Ledger starts, open http://127.0.0.1:%POCKET_LEDGER_PORT% in your browser.
echo Keep this window open. Press Ctrl+C to stop the app.
echo.
"%~dp0runtime\node.exe" "scripts\local-server.mjs"
set "ledgerExit=%ERRORLEVEL%"
if not "%ledgerExit%"=="0" pause
exit /b %ledgerExit%
