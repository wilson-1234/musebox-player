@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   MuseBox v1.14 方案 A 個人主機跨裝置音樂串流伺服器
echo ============================================================
echo.
echo 正在偵測本機 IP 位址...
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
  echo   手機 / 電腦瀏覽器直接開啟： http://%%a:8000
)
echo   本機直接開啟：              http://localhost:8000
echo.
echo 提示：保持此視窗開啟即可持續串流；按 Ctrl+C 可安全關閉。
echo ============================================================
echo.
python server\main.py
pause
