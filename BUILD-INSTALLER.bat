@echo off
REM TeacherHub Windows Installer Builder
REM Just double-click this file to build the exe installer

setlocal enabledelayedexpansion

echo.
echo ========================================
echo  TeacherHub Installer Builder
echo ========================================
echo.

REM Check if node is installed
node --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js is not installed or not in PATH
    echo Please download and install Node.js from https://nodejs.org
    pause
    exit /b 1
)

REM Check if npm is installed
npm --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: npm is not found
    echo Please make sure Node.js is installed correctly
    pause
    exit /b 1
)

REM Check if Python is installed (required for electron-builder on Windows)
python --version >nul 2>&1
if errorlevel 1 (
    echo WARNING: Python 3 is not found or not in PATH
    echo electron-builder requires Python 3
    echo.
    echo Please:
    echo 1. Download Python 3 from https://www.python.org/downloads/
    echo 2. Install it and CHECK "Add Python to PATH"
    echo 3. Restart this script
    echo.
    pause
    exit /b 1
)

echo Detected versions:
echo - Node.js: 
node --version
echo - npm: 
npm --version
echo - Python: 
python --version
echo.

REM Install dependencies (first time only)
echo Step 1: Installing dependencies (npm install)...
echo This may take a minute...
call npm install
if errorlevel 1 (
    echo ERROR: npm install failed
    pause
    exit /b 1
)

echo.
echo Step 2: Building Windows installer...
echo This may take 2-3 minutes...
call npm run build
if errorlevel 1 (
    echo ERROR: Build failed
    echo Check the error messages above
    pause
    exit /b 1
)

echo.
echo ========================================
echo SUCCESS!
echo ========================================
echo.
echo Your installer is ready!
echo.
echo Look in the "dist" folder for:
echo   TeacherHub-1.0.0.exe
echo.
echo Next steps:
echo 1. Double-click TeacherHub-1.0.0.exe to install
echo 2. The installer will create a Desktop shortcut
echo 3. Double-click the shortcut to launch the app
echo.
pause
