@echo off
title HSE ERP - Suite de Tests Automatises (pytest)
cd /d "%~dp0.."
".venv\Scripts\python.exe" -m pytest -v
