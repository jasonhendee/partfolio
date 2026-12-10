@echo off
rem Double-click to start Garage on Windows.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org, then try again. & pause & exit /b 1)
node bin\garage.mjs ui
if errorlevel 1 pause
