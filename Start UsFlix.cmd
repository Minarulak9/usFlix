@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul || goto node
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto fail
)
if not exist "dist\site\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto fail
)
echo Opening your private dashboard at http://127.0.0.1:4170
echo Leave this window open. Use End room before closing.
node dist\server\main.js --open
if errorlevel 1 goto fail
exit /b 0
:node
echo Install Node.js 24 LTS and try again.
:fail
echo Could not start UsFlix. See the error above.
pause
exit /b 1
