@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 话艺社 OA 协同管理系统
if not exist "data" mkdir "data"
set "PORT=5273"
if not "%~1"=="" set "PORT=%~1"
echo.
echo   话艺社 OA 协同管理系统 v3.0
echo   黄冈师范学院传媒与影视学院 · 通言悟语，话艺明智
echo   本机访问：http://localhost:%PORT%
echo   手机访问：http://本机内网IP:%PORT%   （需放行防火墙端口）
echo   初始密码：Oa@123456（首次登录强制修改）
echo.
echo   按 Ctrl+C 停止服务
echo.
if exist "runtime\node.exe" (set "NODE=%~dp0runtime\node.exe") else (set "NODE=node")
"%NODE%" server.js
echo.
echo 服务已退出，按任意键关闭窗口。
pause >nul