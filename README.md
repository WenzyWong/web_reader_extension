# Web Reader — 閱讀模式保存工具

將當前網頁以 **Safari 閱讀模式**風格提取正文，自動調整圖片比例，保存為單一 HTML 文件到本地。

---

## 安裝

1. 打開 Chrome，地址欄輸入 `chrome://extensions`
2. 開啟右上角 **開發者模式**
3. 點擊 **載入已解壓的擴展程序**，選擇本目錄（`web_reader_extension/`）
4. 工具欄出現書本圖標即安裝成功

---

## 使用

1. 在任意文章頁面點擊工具欄的 **Web Reader** 圖標
2. 彈窗顯示當前頁面標題
3. 點擊「**保存為閱讀模式 HTML**」
4. 文件自動保存至瀏覽器默認下載文件夾，命名格式：`YYYYMMDD_標題.html`

> **不支持** `chrome://`、`chrome-extension://`、`about:` 等系統頁面。

---

## 文件結構

```
web_reader_extension/
├── manifest.json     MV3 清單（權限：activeTab · scripting · downloads）
├── popup.html        擴展彈窗 UI
├── popup.js          彈窗邏輯：注入腳本、組裝 HTML、觸發下載
├── content.js        注入頁面：提取正文 + 修復圖片樣式
└── icons/
    ├── icon16.svg
    ├── icon48.svg
    └── icon128.svg
```

---

## 工作原理

### 正文提取

`content.js` 注入到頁面的隔離沙盒（isolated world）中執行，不污染原始頁面：

1. 克隆整個 DOM
2. 移除噪音元素（`nav`、`footer`、`aside`、廣告、彈窗、評論區…）
3. 依優先級嘗試 20+ 個語義選擇器（`article`、`main`、`.post-content`…）
4. 找不到語義容器時，用**文字密度評分算法**自動定位正文塊
5. 返回 `{ title, content, url }` 給彈窗

### 圖片處理

提取正文後對所有圖片逐一處理：

| 圖片類型 | 判斷依據 | 處理方式 |
|---|---|---|
| **正文圖片** | 兩個維度均 > 64 px | 移除硬編碼 `width` 屬性及 style 中的 `width` / `margin-inline-start`，由 CSS `max-width: 100%` 統一控制 |
| **小型行內圖標** | 任意維度 ≤ 64 px（如認證徽章、表情圖片） | 標記 `reader-image-tiny` 類，CSS 排除縮放規則，保持行內顯示與原始尺寸 |

> **為什麼要修復圖片？**  Safari 閱讀模式導出的 HTML 中，部分圖片帶有形如 `style="width: 829px; margin-inline-start: -70px"` 的行內樣式，在本地文件中會導致圖片溢出容器（出框）。此修復正是原文《一种将线上内容精简格式后保存到本地的方法》中「調整圖片寬度」一節所描述的核心操作。

### 文件生成

`popup.js` 將提取結果組裝為帶完整 CSS 的自包含 HTML 文件（sepia 暖色主題，仿 Safari 閱讀模式的白紙浮起效果），通過 `chrome.downloads` API 保存至本地，無需服務器。

---

## 與命令行版本的對比

本擴展是 `web_reader.py`（Python 命令行版）的瀏覽器原生實現：

| | Python 命令行版 | Chrome 擴展版 |
|---|---|---|
| 頁面獲取 | `requests.get()` 抓取靜態 HTML | 直接讀取已渲染的頁面 DOM，天然支持 JS 動態內容 |
| 正文提取 | `readability-lxml` 庫 | `content.js` 中的 JS 實現 |
| 小圖標判斷 | HTML `width`/`height` 屬性 | `naturalWidth/naturalHeight`（更準確）+ 屬性回退 |
| 文件保存 | 寫入文件系統 | `chrome.downloads.download()` |
| 適用場景 | 批量處理、腳本自動化 | 日常瀏覽時一鍵保存 |
