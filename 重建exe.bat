@echo off
setlocal
chcp 65001 >nul
title Electron 应用打包

cd /d "%~dp0"
echo ========================================
echo    Electron 应用打包
echo ========================================
echo 当前工作目录：%cd%
echo.

REM 1. 检查 package.json
if not exist "package.json" (
    echo [错误] 未找到 package.json，请确认本脚本与项目在同一目录！
    set "EXITCODE=1"
    goto :done
)

REM 2. 检查 npm 环境
where npm >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 npm，请先安装 Node.js 并配置环境变量！
    set "EXITCODE=1"
    goto :done
)

REM 3. 执行打包（用 call 确保返回后继续执行本脚本）
echo 正在打包 Electron 应用，请稍候...
echo ----------------------------------------
call npm run electron:build
set "EXITCODE=%errorlevel%"
echo ----------------------------------------
echo.

REM 4. 根据退出码给出明确提示
if "%EXITCODE%"=="0" (
    echo [成功] Electron 应用打包完成！
    echo 产物目录通常为 dist 或 release，请自行查看。
) else (
    echo [失败] 打包过程中出现错误，退出码：%EXITCODE%
    echo 请检查上方日志，或确认 package.json 中是否配置了 "electron:build" 脚本。
)

:done
echo.
echo 按任意键退出...
pause >nul

endlocal & exit /b %EXITCODE%