@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo [변경된 파일]
git status --short
echo.

set "MSG="
set /p MSG=커밋 메시지를 입력하세요 (그냥 Enter = 커밋 없이 푸시만): 

if not defined MSG goto push
git add -A
git commit -m "%MSG%"

:push
echo.
echo [GitHub에 올리는 중]
git push
echo.
pause
