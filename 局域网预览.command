#!/bin/sh
cd "$(dirname "$0")" || {
  echo "无法进入网站文件夹。"
  echo "如果这是第一次运行，请在 系统设置 → 隐私与安全性 → 文件与文件夹 中允许 Terminal 访问桌面。"
  printf "按 Return 关闭窗口。"
  read -r _
  exit 1
}

if [ ! -r quickstart.py ]; then
  echo "Terminal 没有权限读取 quickstart.py（Operation not permitted）。"
  echo "请到 系统设置 → 隐私与安全性 → 完全磁盘访问权限，添加并打开 Terminal，"
  echo "然后完全退出 Terminal（Command-Q）重新打开，再运行一次。"
  echo "或者把整个 website 文件夹移到 ~/Sites/ 下再运行。"
  printf "按 Return 关闭窗口。"
  read -r _
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "找不到 python3。请先安装 Xcode Command Line Tools 或 Homebrew Python。"
  printf "按 Return 关闭窗口。"
  read -r _
  exit 1
fi

python3 quickstart.py "$@"
code=$?

echo
if [ "$code" -eq 0 ]; then
  echo "预览已停止。"
else
  echo "预览已停止（退出码 $code）。上面是错误信息。"
  echo "如果错误是 Operation not permitted，请给 Terminal 开启“完全磁盘访问权限”，"
  echo "完全退出 Terminal 后重新打开再试。"
fi
printf "按 Return 关闭窗口。"
read -r _
