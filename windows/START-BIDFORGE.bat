@echo off
setlocal
title BidForge AI - start
rem Works from the BidForge folder or from its windows subfolder.
set "ROOT=%~dp0"
if not exist "%ROOT%compose.yaml" set "ROOT=%~dp0..\"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%windows\bidforge.ps1" -Action start -Root "%ROOT%."
echo.
pause
