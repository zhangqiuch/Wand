#!/bin/zsh
# 魔杖觉醒 · 本地启动器
# 只在本机 127.0.0.1 上提供服务，摄像头画面不会离开这台电脑。
set -u
cd "$(dirname "$0")"

PORT=5188
URL="http://127.0.0.1:$PORT"

if [ ! -f "dist/index.html" ]; then
  echo ""
  echo "还没有构建好的 dist/。"
  echo "请在项目目录运行："
  echo "  pnpm install"
  echo "  pnpm build"
  echo ""
  read -r "?按回车关闭窗口…"
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo ""
  echo "没有找到 python3。请安装 Python 3，或改用：npx serve dist"
  echo ""
  read -r "?按回车关闭窗口…"
  exit 1
fi

if curl -s --max-time 1 "$URL" >/dev/null 2>&1; then
  echo "魔法镜已经在运行：$URL"
  open -a "Microsoft Edge" "$URL" 2>/dev/null || open "$URL"
  exit 0
fi

echo "正在点亮魔法镜：$URL"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory dist >/tmp/wand-awakening-server.log 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null' EXIT INT TERM

sleep 1
open -a "Microsoft Edge" "$URL" 2>/dev/null || open "$URL"

echo ""
echo "浏览器已打开。第一次会询问摄像头权限，请选择“允许”。"
echo "保持这个窗口开着；按 Ctrl+C 或关闭窗口即可停止。"
echo ""

wait "$SERVER_PID"
