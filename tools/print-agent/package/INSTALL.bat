@echo off
rem Tashgheel print agent - one-time install.
rem Copies the agent into your own AppData, makes it start with Windows,
rem and starts it now with no window. No admin rights, no UAC prompt.
rem Pass -Silent to run it unattended (no message box, no pause).
setlocal
cd /d "%~dp0"
set "TSG_ARG=%~1"

rem Everything here came out of a downloaded zip, so Windows has marked it as
rem "from the internet" and may block the exe and the scripts. Clearing that mark
rem for this folder once is what lets the rest of the install run without a fight.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Get-ChildItem -LiteralPath '%~dp0' -Recurse -File -ErrorAction Stop | Unblock-File -ErrorAction SilentlyContinue } catch { }" >nul 2>&1

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set "TSG_RC=%ERRORLEVEL%"
if not "%TSG_RC%"=="0" if /i not "%TSG_ARG%"=="-Silent" if not "%TSG_NO_PAUSE%"=="1" pause
exit /b %TSG_RC%
