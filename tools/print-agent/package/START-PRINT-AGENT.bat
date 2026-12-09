@echo off
rem Starts the print agent (tray plus agent) with no window.
rem After INSTALL.bat it already starts with Windows, so this is only here
rem for support and for the app's "agent is not running" hint.
setlocal
cd /d "%~dp0"
if exist "%~dp0launch-tray.vbs" (
  start "" wscript.exe "%~dp0launch-tray.vbs"
  exit /b 0
)
if exist "%~dp0TashgheelPrintAgent.exe" (
  start "" wscript.exe "%~dp0launch-agent.vbs"
  exit /b 0
)
echo Run INSTALL.bat first.
pause
exit /b 1
