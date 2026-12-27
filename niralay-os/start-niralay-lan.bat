@echo off
setlocal
title NiralayOS Resort Server (PC + Mobile Wi-Fi Mode)
cd /d "%~dp0apps\api"

set NIRALAY_LAN=1

echo ==================================================
echo   NiralayOS Billing System - Resort LAN Mode
echo ==================================================
echo Starting server with Mobile Wi-Fi access enabled (0.0.0.0)...
echo Uses Supabase/PostgreSQL automatically if DATABASE_URL is set in apps\api\.env,
echo otherwise uses local SQLite in %%LOCALAPPDATA%%\NiralayOS\.
echo Open the Mobile Wi-Fi URL printed below on phones/tablets on the same Wi-Fi.
echo Keep this window open while using NiralayOS. Press Ctrl+C to stop.
echo.

python local_server.py
if errorlevel 1 (
    echo.
    echo [ERROR] NiralayOS stopped unexpectedly. See message above.
    pause
)
