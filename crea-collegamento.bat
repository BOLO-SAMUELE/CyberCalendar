@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut($d+'\CyberCalendar.lnk'); $s.TargetPath='%~dp0start.bat'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%~dp0public\logo.ico'; $s.Description='Avvia CyberCalendar'; $s.Save()"
if errorlevel 1 (
    echo  [X] Non sono riuscito a creare il collegamento.
) else (
    echo.
    echo  [OK] Collegamento "CyberCalendar" creato sul Desktop.
    echo       Fai doppio clic su quell'icona: avvia il server e apre l'app in una finestra dedicata.
)
echo.
pause
