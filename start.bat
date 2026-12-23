@echo off
REM # Start FORM AI from this folder
cd /d "%~dp0"
REM # Check Node.js before starting the server
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 24 LTS, then run this file again.
  pause
  exit /b 1
)
REM # Launch the local server and open the dashboard
start "FORM Fitness Log server" cmd /k "cd /d ""%~dp0"" && node server.js"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3000"
