@echo off
title Gestion Hotel Saint Eugene - ERP 4* Alger
cd /d "%~dp0"
if exist "release\Gestion Hotel Saint Eugene\Gestion Hotel Saint Eugene.exe" (
    echo Lancement de Gestion Hotel Saint Eugene.exe ...
    start "" "release\Gestion Hotel Saint Eugene\Gestion Hotel Saint Eugene.exe"
) else (
    echo ======================================================================
    echo   Demarrage de Saint Eugene ERP 2026 sur http://localhost:8080 ...
    echo ======================================================================
    python launch_now.py
    pause
)
