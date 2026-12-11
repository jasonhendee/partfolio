@echo off
rem Double-click to start Partfolio on Windows.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org, then try again. & pause & exit /b 1)
if not exist node_modules (
  echo Installing what Partfolio needs. This happens once and takes a minute.
  call npm ci || (echo The install failed. Check your internet connection, then try again. & pause & exit /b 1)
)
node bin\partfolio.mjs ui
if errorlevel 1 pause
