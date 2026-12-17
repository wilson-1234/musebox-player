# MuseBox 方案 A — 個人主機跨裝置串流後端

當你想讓 **Windows 電腦**與 **Android 手機**共用同一份 1,800+ 首曲庫與自訂歌單（不必在手機佔用 17GB 容量）時，可在電腦執行本目錄下的 Python 串流伺服器：

## 啟動方式

```powershell
# 1. 安裝輕量後端套件（僅需 fastapi 與 uvicorn）
pip install -r server/requirements.txt

# 2. 啟動主機（預設自動掃描專案內的 期末專題音樂整理* 資料夾）
python server/main.py
```

如需指定其他音樂資料夾，可設定環境變數：
```powershell
$env:MUSEBOX_MUSIC_DIR="D:\MyMusic"
python server/main.py
```

## 前端連線切換方式
1. 打開 MuseBox（電腦或手機）➔ 點擊 **⚙️ 設定**。
2. 在 **「方案 A — Python 個人主機跨裝置串流模式」** 輸入主機位址（電腦本機輸入 `http://localhost:8000`；手機透過 Tailscale 內網輸入 `http://<你的電腦Tailscale IP>:8000`）➔ 點 **「連線主機」** 即可即時切換！
3. 隨時可一鍵切回 **「方案 B — 純本機離線模式」**。
