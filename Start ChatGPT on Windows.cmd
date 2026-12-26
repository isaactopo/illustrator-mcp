@echo off
cd /d "%~dp0"
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo Install cloudflared from Cloudflare, then run this launcher again.
  echo With winget: winget install Cloudflare.cloudflared
  pause
  exit /b 1
)
call npm run start:remote
pause
