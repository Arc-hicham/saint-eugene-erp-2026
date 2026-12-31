@echo off
title HSE ERP - Hotel Saint Eugene 4* (Mode Developpement)
cd /d "%~dp0.."
echo ======================================================================
echo   Demarrage de HSE ERP (Hotel Saint Eugene 4*) ...
echo ======================================================================
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -m application.main %*
) else (
    python -m application.main %*
)
