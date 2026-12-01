@echo off
cd /d "%~dp0"
echo 当前工作目录已切换至：%cd%
echo 正在启动开发服务器，请稍候...
npm run dev
pause