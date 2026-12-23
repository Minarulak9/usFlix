@echo off
setlocal
title UsFlix
cd /d "%~dp0"
where node.exe >nul 2>nul || goto node
set NODE_NO_WARNINGS=1
node tools\launch.mjs --open
if errorlevel 1 goto fail
exit /b 0
:node
echo Install Node.js 24 LTS from https://nodejs.org and try again.
:fail
echo.
echo UsFlix did not start. See the message above.
pause
exit /b 1
