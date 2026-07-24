@echo off
REM TeacherHub desktop launcher for Windows
REM This script starts the Electron app silently

setlocal enabledelayedexpansion

REM Check if node_modules exists
if not exist node_modules (
    echo Installing dependencies...
    call npm install
)

REM Launch the Electron app
start "" cmd /c "electron . & exit"

REM Keep script from closing terminal
timeout /t 2 /nobreak > nul
exit
