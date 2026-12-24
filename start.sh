#!/bin/bash
# 率土人事档案 —— 启动本地网页（纯客户端：OCR 在浏览器里跑，不需要任何后端）
# 用法: ./start.sh [端口]   默认 8016
cd "$(dirname "$0")" || exit 1
PORT="${1:-8016}"
echo "率土人事档案 启动中 → http://127.0.0.1:${PORT}"
exec python3 -m http.server "${PORT}" --bind 127.0.0.1 --directory "$(pwd)/client/www"
