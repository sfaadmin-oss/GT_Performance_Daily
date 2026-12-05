@echo off
setlocal
cd /d "%~dp0"

if not exist "%~dp0index.html" (
  echo Could not find index.html beside this launcher.
  pause
  exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve-dashboard.ps1" -Root "%~dp0."
if errorlevel 1 (
  echo The dashboard server stopped with an error.
  pause
)
