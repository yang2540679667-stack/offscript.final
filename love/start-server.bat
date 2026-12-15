@echo off
chcp 65001 >nul
title Love Memory Server - port 8788

REM Serve the parent folder so the URL path stays /love/index.html
cd /d "%~dp0.."

echo ============================================
echo   Love Memory Server
echo   http://localhost:8788/love/index.html
echo   Press Ctrl+C to stop
echo ============================================
echo.

REM open browser after a short delay so server is up first
start "" /b cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:8788/love/index.html"

python "%~dp0serve.py" 8788 "%~dp0.."
