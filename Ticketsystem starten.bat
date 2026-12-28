@echo off
title Ticketsystem
cd /d "%~dp0"
echo.
echo   Starte Ticketsystem ... bitte dieses Fenster offen lassen.
echo.

REM 1) Python, falls vorhanden: serve.py startet den Server und oeffnet den Browser.
REM    Der Platzhalter aus dem Microsoft Store faellt durch, weil "-c" dort fehlschlaegt.
py -3 -c "pass" >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0serve.py" 8000
  goto ende
)
python -c "pass" >nul 2>nul
if not errorlevel 1 (
  python "%~dp0serve.py" 8000
  goto ende
)

REM 2) Sonst der kleine PowerShell-Server. Er braucht keine Installation.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if not errorlevel 1 goto ende

echo.
echo   FEHLER: Der lokale Server konnte nicht gestartet werden.
echo   Moegliche Ursachen: Port 8000 ist belegt, oder PowerShell-Skripte sind gesperrt.
echo   Abhilfe: Python von python.org installieren und erneut starten.

:ende
echo.
pause
