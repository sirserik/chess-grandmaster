#!/bin/bash
# Гроссмейстер — Шахматная игра
# Запуск локального сервера

PORT=8080
DIR="$(cd "$(dirname "$0")" && pwd)"
URL="http://localhost:$PORT"

echo ""
echo "  ♚ Гроссмейстер — Шахматная игра"
echo "  ================================"

# Try Node.js first, then Python
if command -v node &>/dev/null; then
    echo "  Запуск через Node.js..."
    echo "  Откройте в браузере: $URL"
    echo "  Нажмите Ctrl+C для остановки"
    echo ""

    # Open browser
    if command -v open &>/dev/null; then
        (sleep 1 && open "$URL") &
    elif command -v xdg-open &>/dev/null; then
        (sleep 1 && xdg-open "$URL") &
    fi

    cd "$DIR" && node server.js

elif command -v python3 &>/dev/null; then
    echo "  Запуск через Python..."
    echo "  Откройте в браузере: $URL"
    echo "  Нажмите Ctrl+C для остановки"
    echo ""

    if command -v open &>/dev/null; then
        (sleep 1 && open "$URL") &
    elif command -v xdg-open &>/dev/null; then
        (sleep 1 && xdg-open "$URL") &
    fi

    cd "$DIR" && python3 -m http.server $PORT

else
    echo "  ОШИБКА: Не найден Node.js или Python3"
    echo "  Установите один из них и попробуйте снова."
    exit 1
fi
