# meter-pair 接手紀錄

## 施工前查核與適用條件

- 查核日期：2026-12-25（台灣時間）
- 來源授權：使用者批次啟動指令（30 人相機類 Web App 腦暴定案，S 級與 A 級共 11 款依序建置、`git & gh` 收尾）。
- 裝置與情境：行動裝置優先（單手拍電／水／瓦斯錶、輸入度數、傳 LINE 對帳圖卡）；電腦保留完整互動示範電錶與照片上傳對齊流程。
- R053 分享歸類：成果／對帳協作型，**分享圖卡** 置於主對帳卡操作列。
- R042 署名與連結：頁首 `v001 · Beta by TaiOne`（純文字不可點），說明頁底部附 `查看 TaiOne 的其他應用程式 ↗` 指向 `https://peterkuo.github.io/webApps/`。
- 捷徑與多份安裝：本版支援多房號 IndexedDB 管理與 JSON 備份，暫不內建 Siri `.shortcut`；保留 PWA manifest 與主畫面安裝說明。
- Beta 暫緩項目（轉正前可再細磨）：15 個非中英次要語系中部分長篇說明文目前安全 fallback 至英文（18 語系核心標題、按鈕、安裝與更新說明皆已在地化）；iOS／Android 實機相機與閃光燈／螢幕鍵盤實測待補。

## 預覽編號與版號

- `version.js`：`v001`（畫面顯示 `v001 · Beta`，`offline.html` 與快取同步為 `v001`）。

## 歷史版本

- 「？」→「歷史版本」按需讀取 `history/index.json`（首版為 `[]`）。
- `tools/history.mjs` 已支援隔離 `localStorage` 與 `indexedDB`（`archive:meter-pair:<version>:`）並放行單一 R042 `webApps` 外連。

## 正式站瀏覽統計

- 使用 taione 的 GoatCounter，限定 `https://peterkuo.github.io/meter-pair/` 及其 `index.html`，固定路徑 `/meter-pair/`，不送任何房號、照片或度數。本機預覽與離線單檔不計數。

## 檔案分工

- `index.html` / `style.css`：無印風暖白介面、全幅響應式（手機分步／桌面雙欄）、螢幕白框補光樣式。
- `db.js`：IndexedDB `meter-pair-db`（含 `localStorage`／記憶體降級）、房號與抄錶紀錄 CRUD、JSON 備份匯出／嚴格驗證／合併與覆蓋還原。
- `meter-core.js`：千分位整數精準計費、台灣電／水／瓦斯錶預設、互動示範電錶 Canvas 渲染器、1080px 上下並排雙期 LINE 鐵證圖卡合成與純文字明細。
- `app.js`：WebRTC 即時鏡頭、系統相機照片上傳拖曳縮放對齊、疊影條與 0.1 紅字遮罩、防呆負用量警示（含換錶歸零選項）、復原 Toast、錯誤逃生橫幅與 18 語系切換。

## 本機預覽、測試與發布指令

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## 專案狀態與驗收摘要

- [x] `v001 · Beta` 核心功能實作完成（示範電錶、即時鏡頭、白框補光、系統相機備援、0.1 紅字遮罩、上期裁切條疊影、雙期圖卡合成、IndexedDB 多房號與 JSON 備份還原）
- [x] `offline.html` 單檔建置與驗證通過
- [ ] 待補實機驗證：iPhone Safari / 主畫面安裝、Android Chrome 硬體 Torch、行動螢幕鍵盤遮擋捲動、LINE 直接傳圖
- [ ] 待選配 CI：本機 `gh` 權杖目前未含 `workflow` 權限範圍，首版提交已略過 `.github/workflows/verify.yml`（不影響正式靜態站與 Pages 部署）；日後若有需要可授權 `workflow` 範圍後再補回。
- 線上發布與 `webApps` 公開／Local 清單狀態：將於本次收尾更新回報。
