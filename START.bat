@echo off
title NPTEL Tracking System
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install it from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist backend\.env (call node scripts\setup.js) else if not exist backend\node_modules (call node scripts\setup.js) else if not exist frontend\node_modules (call node scripts\setup.js) else if not exist student-portal\node_modules (call node scripts\setup.js) else call node scripts\setup.js >nul
node scripts\start.js
pause
