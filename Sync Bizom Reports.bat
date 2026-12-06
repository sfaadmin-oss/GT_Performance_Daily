@echo off
title Bizom Field Pulse - Playwright Auto-Download (8 Reports)
cd /d "%~dp0"
echo ====================================================================
echo  BIZOM FIELD PULSE - AUTOMATED 8-REPORT DOWNLOADER (PLAYWRIGHT)
echo ====================================================================
echo  Reports: 5877, 8054, 3546, 6999 (Zone only), 6775, 3316, 3183, 13895
echo.
node "automation\bizom-sync.js"
echo.
pause
