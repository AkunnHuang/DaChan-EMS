# 宿舍用電紀錄｜Prototype

智慧辦公室平台「宿舍用電紀錄」功能頁的互動原型。

## 檔案結構

```
index.html          頁面結構（不含樣式）
css/tokens.css      色彩規範（Color Guidance）→ 換色只改這裡
css/style.css       版面與元件樣式，只引用 tokens 變數
js/data.js          假資料（宿舍 → 大樓 → 樓層 → 住戶 → 房間，每 15 分鐘一筆）
js/app.js           互動邏輯
assets/             Logo 與 icon（SVG）
```

## 如何替換色彩／風格

- **換色彩計畫**：修改 `css/tokens.css`。上半部是基礎色票（slate、sky…），下半部是語意 token（surface / text / border / link / status / shadow）。
- **換風格**：修改 `css/style.css` 最上方的「Style settings」，包含字體、字級、圓角、間距和尺寸。
- **Icon**：用 CSS mask 顯示，顏色會跟著 token 走。要換 icon，直接替換 `assets/icons/` 裡的同名 SVG 即可。

## 本機預覽

Icon 使用 CSS mask，直接雙擊 `index.html`（file://）時瀏覽器會擋下載入，所以請用本機伺服器開啟：

```bash
python3 -m http.server 8000
# 開啟 http://localhost:8000
```

也可以用 VS Code 的 Live Server。GitHub Pages 上會正常顯示。

## 發布到 GitHub Pages

1. 把整個資料夾推到新的 repo 的 `main` branch。
2. 到 Settings → Pages，Source 選 `Deploy from a branch`，Branch 選 `main` / `(root)`。
3. 等約 1 分鐘，網址為 `https://<帳號>.github.io/<repo 名稱>/`。

## 互動說明

| 操作 | 結果 |
|---|---|
| 月／週／日／自訂 | 「月」選月份；「週」點任一天即選該週（週日～週六）；「日」選單日；「自訂」點兩下選起訖（最長 366 天）。日期一律顯示為 yyyy/mm/dd |
| 宿舍樓／樓層／戶別／房號 | 不選＝全部；上一層沒選時下一層不能選，上一層改變會清空下層 |
| 放大鏡 | 時間或位置篩選變更後放大鏡會提示尚未查詢，按下後才套用 |
| 列表 | 列出所有房間在查詢期間的總用電度數；總用電欄可排序（降冪→升冪→不排序） |
| 勾選／全選 → 下載 | 勾選房間後可下載 CSV |
| 列表小眼睛 | 進入該房間詳情頁（網址 `#room=…`，瀏覽器上一頁可返回） |
| 詳情頁 | 總用電度數卡片 + 每日用電表格；左上箭頭返回列表 |
| 詳情小眼睛 | 右側抽屜展開當日每 15 分鐘明細；再點一次、按 ✕ 或按 Esc 關閉 |
| 漢堡選單 | 完全收起左側導覽列，內容全寬顯示 |
| 文字省略提示 | 加上 `truncate` class 的元素，文字被截斷時滑過或聚焦約 0.3 秒，會在游標右下方顯示完整文字（碰到視窗邊緣自動換邊） |
| 分頁 | 列表 10／20／50、詳情 10／20／31 條每頁，可輸入頁碼跳頁 |
