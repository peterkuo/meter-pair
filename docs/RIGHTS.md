# meter-pair 素材與授權

起始範本結構、通用翻譯骨架與工具來自本機 `webapp-kit`（MIT License），保留原聲明。所有程式（`db.js`、`meter-core.js`、`app.js`）、雙條電錶 App 圖示（`tools/icons.mjs`）與介面文案均為本專案原創，使用系統字型，零外部圖片、零第三方函式庫、零 CDN 依賴。TaiOne 僅作個人筆名，商標已查核過，不再重複查核。

| 內容與來源 | 權利人與授權 | 修改與散布條件 | 聲明位置及查核日期 |
| --- | --- | --- | --- |
| `db.js`、`meter-core.js`、`app.js`、`style.css`、`index.html`、`locales.js` | TaiOne / MIT License | 保留著作權與 MIT 全文 | `LICENSE`、`offline.html`（2026-12-25） |
| `icons/app-180.png`、`app-192.png`、`app-512.png`（由 `tools/icons.mjs` 程式繪製） | TaiOne / MIT License | 保留著作權與 MIT 全文 | `tools/icons.mjs`（2026-12-25） |
| 範本與共用工具（`webapp-kit`） | TaiOne / MIT License | 保留著作權與 MIT 全文 | `LICENSE`（2026-12-25） |

## 歷史版本

每次封存核對原版 `LICENSE` 與離線單檔。歷史檔透過 `tools/history.mjs` 隔離 `localStorage` 與 `indexedDB` 命名空間、加入 CSP `default-src 'none'`（保留 R042 清單外連供使用者主動開啟）並排除統計腳本。

## 瀏覽統計（2026-12-25）

正式站以 [GoatCounter 計數端點](https://www.goatcounter.com/help/pixel) 統計連線瀏覽。未散布第三方統計程式。固定路徑 `/meter-pair/` 與標題，排除網址參數、房號、照片、度數與輸入。下載版與本機預覽不啟用。
