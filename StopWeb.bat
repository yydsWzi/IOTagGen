@echo off
cd /d "%~dp0"
echo 正在查找并关闭开发服务器（端口 5173）...

for /f "tokens=5" %%a in ('netstat -aon ^| find ":5173" ^| find "LISTENING"') do (
    set pid=%%a
    goto :found
)

:notfound
echo 未找到监听 5173 端口的进程，服务器可能已经关闭。
goto :end

:found
echo 找到进程 PID: %pid%，正在终止...
taskkill /PID %pid% /F
if %errorlevel%==0 (
    echo 开发服务器已成功关闭。
) else (
    echo 关闭失败，请尝试以管理员身份运行本脚本。
)

:end
pause