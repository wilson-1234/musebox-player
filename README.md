# MuseBox — 個人專屬跨平台音樂播放器 (Windows & Android)

### 🌐 [👉 點此開啟線上版 MuseBox 音樂播放器（電腦／Android 手機安裝入口）](https://wilson-1234.github.io/musebox-player/)

支援 **Windows 電腦**與 **Android 手機**的本機優先（Local-First）個人音樂播放器，並於底層架構預留未來升級「個人主機串流同步（方案 A）」的擴充介面。

## 核心功能

- **本機音檔直讀與持久化（方案 B）**：支援選取多個音檔、匯入整個音樂資料夾（Windows）或直接將音檔拖放進視窗，資料與音檔儲存於瀏覽器 IndexedDB，關閉重開無須重新匯入。
- **智慧分類（創作者 ＆ 語言）**：
  - **依創作者分類**：優先解析 ID3 / Vorbis / MP4 內嵌標籤，無標籤時自動由 `歌手 - 歌名` 或 `【歌手】歌名` 檔名規則拆解創作者，亦支援多人合唱拆分與手動修正。
  - **依語言分類**：結合音檔語言標籤與 Unicode 語系字元特徵，自動歸類為 **華語、日語、韓語、英語、純音樂、其他語言**（可隨時手動編輯覆寫）。
- **自訂歌單與自由調序**：建立多個個人歌單，支援 **滑鼠拖曳、Android 觸控手把拖曳、上下移按鈕** 自由調整播放順序，亦可將特定排序一鍵存為歌單新順序。
- **多維度檔案排序**：支援依 **名稱（自然排序）、檔案建立／修改日期、歌曲長度、創作者、語言、加入時間、播放次數** 正序／倒序排列與即時關鍵字搜尋。
- **完整播放控制與系統鎖屏連動**：
  - 播放／暫停、**快退 10 秒 (`-10s`)**、**快進 10 秒 (`+10s`)**、上一首、下一首、三段循環（不循環／列表循環／單曲循環）、**Fisher-Yates 真隨機播放**。
  - 整合 **Media Session API**：支援 Android 鎖定畫面與通知列音樂控制面板（含進度條與 ±10 秒快進退）及 Windows 鍵盤快捷鍵（`空白鍵` 播放/暫停、`←` / `→` 快退/快進 10 秒、`M` 靜音）。

## 快速啟動

```powershell
# 1. 安裝相依套件
npm install

# 2. 啟動開發伺服器（預設開啟 --host 區網連線支援）
npm run dev
```

- **Windows 電腦使用**：開啟終端機顯示的 `http://localhost:5173`（可點擊左側「安裝為獨立桌面/手機 App」或瀏覽器網址列安裝圖示，變身獨立桌面應用程式）。
- **Android 手機使用**：
  1. 電腦與 Android 手機連上同一個 Wi-Fi，手機 Chrome 開啟終端機顯示的 `Network: http://192.168.x.x:5173`（或將 `npm run build` 產出的 `dist` 靜態網頁免費部署至 GitHub Pages / Vercel / Cloudflare Pages，即可永久免開電腦連線）。
  2. 點擊 Chrome 選單「**加到主畫面 / 安裝應用程式**」，之後在 Android 手機點擊「匯入音檔」即可直接選取手機內的音樂檔離線收聽！

## 專案架構（預留方案 A 擴充設計）

- `src/repositories/IMusicRepository.ts`：統一音樂與歌單存取介面。
- `src/repositories/LocalMusicRepository.ts`：**目前啟用（方案 B）** — 本機音檔與 IndexedDB 儲存實作。
- `src/repositories/RemoteStreamRepository.ts`：**長期擴充預留（方案 A）** — 遠端個人主機 HTTP Range 串流與跨裝置歌單同步轉接器。
