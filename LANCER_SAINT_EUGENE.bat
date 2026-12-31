@echo off
title HSE ERP 2026 - Hotel Saint Eugene 4*
cd /d "%~dp0"
if exist "release\HSE_ERP\HSE_ERP.exe" (
    start "" "release\HSE_ERP\HSE_ERP.exe"
) else if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -m application.main
) else (
    python -m application.main
)
