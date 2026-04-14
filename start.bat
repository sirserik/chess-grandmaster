@echo off
chcp 65001 >nul 2>&1
title Гроссмейстер — Шахматная игра

echo.
echo   ♚ Гроссмейстер — Шахматная игра
echo   ================================

where node >nul 2>&1
if %errorlevel% equ 0 (
    echo   Запуск через Node.js...
    echo   Откройте в браузере: http://localhost:8080
    echo   Нажмите Ctrl+C для остановки
    echo.
    start http://localhost:8080
    cd /d "%~dp0" && node server.js
    goto :eof
)

where python >nul 2>&1
if %errorlevel% equ 0 (
    echo   Запуск через Python...
    echo   Откройте в браузере: http://localhost:8080
    echo   Нажмите Ctrl+C для остановки
    echo.
    start http://localhost:8080
    cd /d "%~dp0" && python -m http.server 8080
    goto :eof
)

echo   ОШИБКА: Не найден Node.js или Python
echo   Установите один из них и попробуйте снова.
pause
