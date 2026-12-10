@echo off
rem Runs inside the one-file installer (Tashgheel-Print-Setup.exe).
rem The install itself already shows an Arabic message box with the result, so
rem there is nothing to pause for here. A test or an unattended run sets
rem TASHGHEEL_PRINT_NO_DIALOG=1, and then no box is shown at all.
set "TSG_NO_PAUSE=1"
set "TSG_ARGS="
if "%TASHGHEEL_PRINT_NO_DIALOG%"=="1" set "TSG_ARGS=-Silent"
call "%~dp0INSTALL.bat" %TSG_ARGS%
exit /b %ERRORLEVEL%
