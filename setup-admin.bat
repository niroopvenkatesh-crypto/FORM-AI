@echo off
REM # Admin setup - select a registered account
cd /d "%~dp0"
node backend\accounts\setup-admin.js
pause
