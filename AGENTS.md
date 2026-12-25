# meter-pair 專案規則

此為獨立的 GitHub Pages 靜態 Web App「抄錶雙影帳（MeterPair）」。先讀共用庫 `../webapp-kit/AGENTS.md` 及其共用章節。無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。用繁體中文溝通。

- 每次施工先依共用開工流程檢查規範更新，再依序讀本專案的 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（先讀完第一、二層且不擅改真人原話與憲法）、`docs/RIGHTS.md` 和 Git 狀態。
- 本產品預設嚴格隔離不讀其他專案，討論拍板、技術取捨與踩坑解法寫入 `docs/KNOWLEDGE.md`。
- 交付內容修改後，依序執行 `node tools/prepare-preview.mjs`、`node --test tools/verify.mjs` 與無頭瀏覽器煙霧測試，確保 `offline.html` 與來源一致。

## 本專案特有原則與例外

- **刻意不做 OCR**：反光電錶／水錶／瓦斯錶易誤判引發爭議，改採「上期數字裁切條疊影＋紅字 0.1 度遮罩＋上下並排雙期鐵證圖卡」。
- **100% 本機零上傳**：照片與紀錄一律存於本機 IndexedDB（具 `localStorage`／記憶體備援）及使用者主動匯出的 JSON 備份包，嚴禁新增任何雲端 OCR 或圖片上傳服務。
- **首版標記 `v001 · Beta`**：`version.js` 保持純淨 `const RELEASE = 'v001';`，於頁首版號旁顯示低調 `· Beta`；待使用者打磨拍板轉正時移除。
- **R053 分享歸類**：屬於「成果／對帳協作型」App，主要 **分享圖卡** 按鈕置於主對帳卡操作列，直接透過原生 `navigator.share({ files })` 傳給 LINE（含剪貼簿圖片／下載 PNG 雙備援）。
- **R042 署名與 `offline.html`／`history.mjs`**：離線單檔與歷史封存檔僅放行單一 R042 `https://peterkuo.github.io/webApps/` 外連連結，嚴禁任何其他外連資源；歷史封存檔額外將 `indexedDB.open(` 前綴隔離至 `archive:meter-pair:<version>:`。
- **R037 / 裝置定位**：行動裝置優先（支援 WebRTC 即時鏡頭、螢幕白框補光與 `capture="environment"` 系統相機雙備援）；桌面與無頭瀏覽器預設啟動「互動示範電錶模式」免相機權限即可體驗完整流程。
