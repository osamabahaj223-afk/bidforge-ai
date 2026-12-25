@echo off
setlocal
title BidForge AI - demo mode on
rem Works from the BidForge folder or from its windows subfolder.
set "ROOT=%~dp0"
if not exist "%ROOT%compose.yaml" set "ROOT=%~dp0..\"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%windows\bidforge.ps1" -Action demo-on -Root "%ROOT%."
echo.
pause
