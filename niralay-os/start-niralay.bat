@echo off
setlocal
title NiralayOS Local Billing Server
cd /d "%~dp0apps\api"

echo Starting NiralayOS Billing System in Local Browser Mode...
echo Your browser will open automatically at http://127.0.0.1:8000
echo Keep this window open while using NiralayOS. Press Ctrl+C to stop.
echo.

python local_server.py
if errorlevel 1 (
    echo.
    echo [ERROR] NiralayOS stopped unexpectedly. See message above.
    pause
)
