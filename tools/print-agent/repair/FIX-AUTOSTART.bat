@echo off
rem Turns start-with-Windows back on for the Tashgheel print agent.
rem No admin rights needed. Run it by double-clicking.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-autostart.ps1"
echo.
pause
