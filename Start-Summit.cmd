@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto folder
node -e "if(Number.parseInt(process.versions.node,10) < 24) process.exit(1)" >nul 2>&1
if errorlevel 1 goto missing
node scripts\launch.mjs --accounts --open
if errorlevel 1 goto failed
popd
exit /b 0
:folder
echo 无法进入程序目录。请将整个文件夹解压到本机后重试。
pause
exit /b 1
:missing
echo 请先到 https://nodejs.org/ 安装 Node.js 24 或更高版本，安装时包含 npm。
echo 完成后重新双击 Start-Summit.cmd。
:failed
popd
pause
exit /b 1
