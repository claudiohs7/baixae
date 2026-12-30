@echo off
REM Baixae - desliga o app.
powershell -ExecutionPolicy Bypass -NoProfile -File "%~dp0parar.ps1"
pause
