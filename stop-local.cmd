@echo off
powershell.exe -NoProfile -File "%~dp0scripts\stop-local.ps1" %*
set "ledgerExit=%ERRORLEVEL%"
if not "%ledgerExit%"=="0" pause
exit /b %ledgerExit%
