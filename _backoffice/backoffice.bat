@echo off
rem Doble clic para abrir el backoffice del portfolio.
chcp 65001 >nul
cd /d "%~dp0.."
python -c "import flask, tomlkit, PIL" 2>nul
if errorlevel 1 (
    echo.
    echo   Faltan dependencias. Instalalas con:
    echo.
    echo       python -m pip install -r _backoffice\requirements.txt
    echo.
    pause
    exit /b 1
)
python _backoffice\app.py
if errorlevel 1 pause
