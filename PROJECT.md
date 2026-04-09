# Web Reader — Chrome 擴展

## 文件結構

```
web_reader_extension/
├── manifest.json     MV3 清單（權限：activeTab, scripting, downloads）
├── popup.html        擴展彈窗 UI
├── popup.js          彈窗邏輯：注入腳本、組裝 HTML、觸發下載
├── content.js        注入頁面：提取正文 + 修復圖片樣式
└── icons/
    ├── icon16.svg
    ├── icon48.svg
    └── icon128.svg
```

## 安裝方法

1. 打開 Chrome，地址欄輸入 `chrome://extensions`
2. 開啟右上角「開發者模式」
3. 點擊「載入已解壓的擴展程序」
4. 選擇 `web_reader_extension/` 目錄

## 使用方法

1. 在任意網頁點擊工具欄中的 **Web Reader** 圖標
2. 彈窗顯示當前頁面標題
3. 點擊「**保存為閱讀模式 HTML**」
4. 文件自動保存至瀏覽器下載文件夾，格式：`YYYYMMDD_標題.html`

## 架構說明

### 數據流

```
用戶點擊保存
    ↓
popup.js：chrome.scripting.executeScript({ files: ['content.js'] })
    ↓
content.js 在頁面 isolated world 中執行：
  1. 克隆 DOM（不污染原頁面）
  2. 移除噪音元素（nav/footer/sidebar/廣告…）
  3. 用語義選擇器 + 評分算法找到正文容器
  4. 修復圖片 src 為絕對 URL
  5. 移除圖片的 width 屬性和 style 中的 width/margin-inline-start
  6. 返回 { title, content, url }
    ↓
popup.js：buildReaderHTML() 組裝帶 CSS 的完整 HTML 字符串
    ↓
popup.js：Blob → chrome.downloads.download() → 保存文件
```

### 圖片修復原理

對應原文「調整圖片宽度」一節：Safari 閱讀模式導出的 HTML 中，
部分圖片帶有形如 `style="width: 829px; margin-inline-start: -70px"` 的行內樣式，
導致圖片溢出容器（出框）。

content.js 在提取階段清除這些屬性；popup.js 嵌入的 CSS 統一設置：

```css
#article img {
    margin: auto;
    display: block;
    height: auto;
    max-width: 100% !important;
    margin-inline-start: 0px !important;
}
```

### 與命令行版本的對應關係

| 命令行版（web_reader.py）     | Chrome 擴展版                        |
|-------------------------------|--------------------------------------|
| `requests.get(url)`           | 直接在已加載的頁面 DOM 中提取，無需請求  |
| `readability-lxml`（Python）  | content.js 中的 JS Readability 實現  |
| `fix_images()`                | `cleanContent()` 中的圖片處理         |
| `build_html()`                | `buildReaderHTML()`                  |
| 寫入文件系統                  | `chrome.downloads.download()`        |
