# MuseBox v2.0 — 個人專屬跨平台音樂播放器 (Windows & Android)

### 🌐 [👉 點此開啟線上版 MuseBox v2.0 音樂播放器（電腦／Android 手機離線安裝入口）](https://wilson-1234.github.io/musebox-player/)

融合 **Samsung Music**、**Windows 11 Media Player** 與主流開源音樂播放器（Feishin / Navidrome / Harmonoid）設計精華打造的個人專屬跨平台播放器，原生支援 **Windows 電腦**與 **Android 手機**離線使用，並同時內建 **方案 B（純本機零拷貝直讀）** 與 **方案 A（Python FastAPI 個人主機跨裝置串流同步）** 雙模式即時切換。

## v2.0 核心亮點功能

- **千首超大曲庫秒速免複製匯入（方案 B）**：支援直接綁定本機資料夾（1,800+ 首歌約 1～2 秒完成索引、不佔雙倍容量）、大型 `.zip` 零解壓秒速掛載，並自動於背景同步真實檔案修改日期。
- **12-Byte 真實容器魔數偵測**：播放前自動校正副檔名為 `.mp3` 但實為 `MP4/M4A` 或 `WebM` 封裝的音檔 MIME 類型，徹底根治中途播放中斷問題。
- **三層智慧防重複與 `0 byte` 壞檔自動修復**：跨匯入管道防重複，自動過濾 `(1)` 重複下載複本且不誤刪 `videoplayback (N)` 通用檔名、年份或 `Remix/Slowed` 混音版，並附帶一鍵「清理重複」與歌單無損合併。
- **Samsung Music / WMP 級進階播放體驗**：
  - **播放控制**：播放／暫停、`±10 秒` 快進快退、上一首／下一首、三段循環、Fisher-Yates 真隨機播放、**插播下一首（Play Next）** 與 **Up Next 待播佇列管理**。
  - **10 段圖形等化器（Web Audio API）＋ 即時音訊頻譜視覺化**：內建 7 種經典音效預設（含重低音強化、人聲清晰、深夜護耳）與防爆音限幅器。
  - **睡眠定時器（Sleep Timer）**、**0.75x～2.0x 倍速播放**、**A-B 副歌區間循環**。
  - **`.lrc` 同步動態滾動歌詞**：支援內嵌歌詞、匯入 `.lrc/.txt` 或手動貼上，點擊歌詞可直接跳轉該時間點。
- **智慧分類、資料夾瀏覽與批次管理**：
  - 依 **創作者**、**語言（華／日／韓／英／純音樂／其他）**、**原始資料夾**、**最近播放**、**最常播放** 快速篩選。
  - 支援 **批次多選模式**（一鍵批次加入自訂歌單、批次收藏、批次加入待播）與 **自訂歌單拖曳調序**。
  - 播放列內建 **一鍵加入歌單** 按鈕與完整鍵盤快捷鍵（`空白鍵` 播放/暫停、`←/→` ±10 秒、`A` 加入歌單、`L` 歌詞、`Q` 佇列、`M` 靜音）。
- **三種外觀主題**：深海藍、**純黑 AMOLED（OLED 手機省電）**、柔光淺色模式。
- **方案 A 跨裝置串流後端（`server/main.py`）**：可選於電腦啟動 Python FastAPI 伺服器，透過區網或 Tailscale 讓 Windows 與 Android 共用同一份曲庫與歌單。

## 快速啟動

```powershell
# 前端開發伺服器
npm install
npm run dev

# 建置正式離線 PWA 版
npm run build

# （選配）啟動方案 A Python 跨裝置串流主機
pip install -r server/requirements.txt
python server/main.py
```
