@echo off
chcp 65001 >nul
title CyberCalendar
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo.
    echo  [X] Node.js non e' installato su questo computer.
    echo      Si apre la pagina di download: installa la versione "LTS", poi rilancia questo file.
    start "" https://nodejs.org/it/download
    pause
    exit /b 1
)

node avvia.js
if errorlevel 1 (
    echo.
    echo  [X] Avvio non riuscito: leggi il messaggio qui sopra.
    echo      Il resoconto completo e' nel file logs\server.log
    pause
)
