# meter-pair 接手紀錄

## 施工前查核與適用條件

- 查核日期：2026-12-25（台灣時間）
- 來源授權：使用者批次啟動指令（30 人相機類 Web App 腦暴定案，S 級與 A 級共 11 款依序建置、`git & gh` 收尾）。
- 裝置與情境：行動裝置優先（單手拍電／水／瓦斯錶、輸入度數、傳 LINE 對帳圖卡）；電腦保留完整互動示範電錶與照片上傳對齊流程。
- R053 分享歸類：成果／對帳協作型，**分享圖卡** 置於主對帳卡操作列。
- R042 署名與連結：頁首 `v004 by TaiOne`（純文字不可點），說明頁底部附 `查看 TaiOne 的其他應用程式 ↗` 指向 `https://peterkuo.github.io/webApps/` 與意見回饋箱連結。
- 捷徑與多份安裝：本版支援多房號 IndexedDB 管理與 JSON 備份，暫不內建 Siri `.shortcut`；保留 PWA manifest 與主畫面安裝說明。
- 已於 `v002` 移除 Beta 標記正式轉正；`v003` 依 `docs/REVIEW.md` 完成 Top 3 與關鍵 Bug 實戰修繕。

## 預覽編號與版號

- `version.js`：`v004`（`offline.html` 與快取同步為 `v004`）。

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

- [x] `v004`（2026-12-27 Wave 3 底線修繕）：
  - `style.css` 補齊全域 `[hidden] { display: none !important; }`（R105/R143）；將複製文字降級 `prompt()` 改為內嵌 `#copyDialog`、覆蓋匯入 `confirm()` 改為內嵌 `#confirmReplaceDialog`（置於 `#helpDialog` 之後）、刪除房號 `confirm()` 改為直接刪除＋既有 Undo Toast（R099/R143）。
  - 驗證：`node --test tools/verify.mjs` 19/19 PASS、`stability-lint` 0 error / 1 warn、`stability-smoke` 8/8 gates PASS。
- [x] `v003`（2026-12-26 評審修繕）：
  - 依 `docs/REVIEW.md` 完成 Top 3 與關鍵 Bug 修復：
    1. 整併「儲存並分享圖卡」為主 CTA（分享／下載有效讀數前自動靜默寫入 IndexedDB），追蹤 `savedRecordId` 覆寫當筆紀錄杜絕連點重複建檔；移除 `#photoInput` 的 `capture="environment"` 還原手機相簿選照能力。
    2. 砍掉主畫面示範測試 6 連鈕（收斂為「換一組數字」＋「模擬反光」2 鈕並加示範外框提示）與主頁透明度滑桿；將 `#toast` 升級為 `popover="manual"` Top Layer（含 dialog fallback，R098）徹底解決刪除紀錄時復原按鈕被彈窗遮蔽問題，並為刪除房號補上完整 Undo（R099）；優化手機 `--top-gap` 與單行頁首（R100）。
    3. 手機版 `#cardCanvas` 預設限高 `32dvh`（點擊可展開全圖）讓主操作列穩留首屏；補齊照片對齊雙指捏合縮放（pinch-to-zoom）；將 `#roomForm` 收斂為 3 欄＋`<details>` 進階設定；同步更新 18 語系鍵值與 `offline.html`。
  - 測試驗收：`node --test tools/verify.mjs`（19/19 PASS）、`stability-lint.mjs meter-pair`（0 error, 0 warn）、`stability-smoke.mjs meter-pair`（5/5 gates PASS）。
- [x] `v002`：轉正移除 Beta 標記並新增「？」說明頁意見回饋連結（`08861b4`）。
- [x] `v001 · Beta` 核心功能實作完成（示範電錶、即時鏡頭、白框補光、系統相機備援、0.1 紅字遮罩、上期裁切條疊影、雙期圖卡合成、IndexedDB 多房號與 JSON 備份還原）
- [x] GitHub 儲存庫與正式發布：`https://github.com/peterkuo/meter-pair`（`main`）
- [x] GitHub Pages 部署：`https://peterkuo.github.io/meter-pair/`
- [x] `webApps` 公開清單登記：第 83 筆（`app82`），新版號透過 `directory-queue` 排隊同步
- [x] 本機 `webapp-kit/catalog.local` 已登記 `"meter-pair": "抄錶雙影帳"`
- [ ] 待補實機驗證：iPhone Safari / 主畫面安裝、Android Chrome 硬體 Torch、行動螢幕鍵盤遮擋捲動、LINE 直接傳圖。
