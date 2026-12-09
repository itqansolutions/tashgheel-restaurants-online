@echo off
rem Tashgheel print agent - remove it from this computer.
rem Pass -Silent to run it unattended (no question, no message box).
setlocal
cd /d "%TEMP%"
set "TSG_ARG=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1" %*
if errorlevel 1 if /i not "%TSG_ARG%"=="-Silent" pause
exit /b %ERRORLEVEL%
