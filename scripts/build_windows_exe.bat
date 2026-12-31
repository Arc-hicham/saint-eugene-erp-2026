@echo off
title HSE ERP - Construction Executable Windows (HSE_ERP.exe)
cd /d "%~dp0.."
".venv\Scripts\python.exe" build\build_exe.py
