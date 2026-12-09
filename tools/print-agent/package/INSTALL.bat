@echo off
rem Tashgheel print agent - one-time install.
rem Copies the agent into your own AppData, makes it start with Windows,
rem and starts it now with no window. No admin rights, no UAC prompt.
rem Pass -Silent to run it unattended (no message box, no pause).
setlocal
cd /d "%~dp0"
set "TSG_ARG=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
if errorlevel 1 if /i not "%TSG_ARG%"=="-Silent" pause
exit /b %ERRORLEVEL%
