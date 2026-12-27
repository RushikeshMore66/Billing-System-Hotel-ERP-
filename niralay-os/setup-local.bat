@echo off
setlocal
title NiralayOS - Local Customer PC Setup
cd /d "%~dp0"

echo ==================================================
echo   NiralayOS Billing System - Local PC Setup
echo ==================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python 3.11+ is required and was not found on PATH.
    pause
    exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js 20+ is required and was not found on PATH.
    pause
    exit /b 1
)

echo [1/4] Installing API dependencies...
python -m pip install -r apps\api\requirements.txt
if errorlevel 1 (
    echo [ERROR] Failed to install Python dependencies.
    pause
    exit /b 1
)

echo.
echo [2/4] Installing Web dependencies...
call npm install
if errorlevel 1 (
    echo [ERROR] Failed to install Node dependencies.
    pause
    exit /b 1
)

echo.
echo [3/4] Building static Web UI for local single-port serving...
pushd apps\web
set NIRALAY_LOCAL=1
set NEXT_PUBLIC_API_URL=/api/v1
call npx next build
set BUILD_ERR=%errorlevel%
popd
if not "%BUILD_ERR%"=="0" (
    echo [ERROR] Next.js static build failed.
    pause
    exit /b 1
)

echo.
echo [4/4] Creating Desktop shortcut "NiralayOS Billing"...
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\NiralayOS Billing.lnk'); $s.TargetPath = '%~dp0start-niralay.bat'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'Launch NiralayOS Local Billing System'; $s.Save()"

echo.
echo ==================================================
echo   Setup Complete!
echo   Double-click "start-niralay.bat" or the Desktop
echo   shortcut "NiralayOS Billing" to launch.
echo   Default Admin: admin@niralayos.com / Admin@NiralayOS2024!
echo   (Please change the password in Settings after first login.)
echo ==================================================
pause
