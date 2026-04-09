/**
 * Web Reader — popup.js
 *
 * 負責：
 *  1. 顯示當前標籤頁標題
 *  2. 點擊保存時注入 content.js 提取正文
 *  3. 組裝 Safari 閱讀模式風格的 HTML 文件
 *  4. 通過 chrome.downloads API 保存到本地
 */

'use strict';

// ── Safari 閱讀模式風格 CSS（嵌入到保存的 HTML 中）────────────────────────

const READER_CSS = `
*, *::before, *::after { box-sizing: border-box; }

html { height: 100%; }

body {
  font-family: -apple-system, 'PingFang SC', 'Helvetica Neue', Georgia, serif;
  font-size: 18px;
  line-height: 1.75;
  color: #4f321c;
  background-color: #e0d4bb;
  margin: 0;
  padding: 22px 0 80px;
}

/* 白紙浮起效果（Safari 閱讀模式標誌性樣式） */
#article {
  max-width: 720px;
  margin: 0 auto;
  padding: 53px 70px 60px;
  background-color: #f8f1e3;
  box-shadow: 0px 6px 16px 4px rgba(0, 0, 0, 0.18);
  min-height: 100%;
}

/* 標題與元資訊 */
.reader-title {
  font-size: 1.96em;
  font-weight: bold;
  line-height: 1.21;
  margin: 0 0 0.4em;
  color: #2c1a0e;
}
.reader-meta {
  font-size: 0.82em;
  color: rgba(79, 50, 28, 0.6);
  margin-bottom: 1.8em;
  padding-bottom: 0.9em;
  border-bottom: 1px solid rgba(154, 128, 92, 0.3);
}
.reader-meta a {
  color: inherit;
  word-break: break-all;
}

/* 正文標題 */
h1, h2, h3, h4, h5, h6 { font-weight: bold; line-height: 1.35; }
h1 { font-size: 1.5em;  margin-top: 1.4em; }
h2 { font-size: 1.43em; margin-top: 1.4em; }
h3 { font-size: 1.25em; margin-top: 1.2em; }
h4, h5, h6 { font-size: 1em; margin-top: 1em; }

/* 段落 */
p { margin: 0.85em 0; text-align: justify; }

/* 連結 */
a { color: #c08000; text-decoration: none; }
a:hover { text-decoration: underline; }

/* 引用 */
blockquote {
  border-left: 3px solid rgba(154, 128, 92, 0.4);
  margin: 1em 6px 1em 2px;
  padding-left: 16px;
  color: rgba(79, 50, 28, 0.85);
}

/* 代碼 */
code {
  font-family: 'Menlo', 'SF Mono', 'Courier New', monospace;
  font-size: 0.87em;
  background: rgba(0, 0, 0, 0.06);
  padding: 1px 5px;
  border-radius: 3px;
}
pre {
  font-family: 'Menlo', 'SF Mono', 'Courier New', monospace;
  font-size: 0.87em;
  line-height: 1.45;
  background: rgba(0, 0, 0, 0.05);
  padding: 14px 18px;
  border-radius: 5px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
pre code { background: none; padding: 0; }

/* ── 圖片核心修復 ──────────────────────────────────────────────────────────
 * 對應文章「調整圖片宽度」一節：
 * 原始 Safari 閱讀模式保存的 HTML 中，部分圖片帶有固定 width 和
 * 負的 margin-inline-start，導致圖片溢出容器（出框問題）。
 * 此處用 max-width: 100% !important 和 margin-inline-start: 0px !important
 * 統一覆蓋，確保正文圖片正常居中且不溢出。
 * ──────────────────────────────────────────────────────────────────────── */
#article img {
  /* By default, images are centered on their own line. */
  margin: auto;
  display: block;
  height: auto;
  max-width: 100% !important;
  margin-inline-start: 0px !important;
}

/* 小型行內圖標（認證徽章、表情符號圖片等，≤ 64px）：
 * 保持行內顯示，不縮放到容器寬度。
 * 與 Safari 閱讀模式的 .reader-image-tiny 處理邏輯一致。 */
#article img.reader-image-tiny {
  display: inline;
  margin: 0;
  max-width: none !important;
  margin-inline-start: unset !important;
  vertical-align: middle;
}

/* 圖表 */
figure { margin: 1.4em 0; }
figcaption {
  font-size: 0.78em;
  color: rgba(79, 50, 28, 0.72);
  margin-top: 0.55em;
  text-align: center;
  font-style: italic;
}

/* 表格 */
table { border-collapse: collapse; font-size: 0.9em; width: 100%; margin: 1em 0; }
td, th { border: 1px solid #d0bf9e; padding: 0.25em 0.5em; }
th { background: rgba(154, 128, 92, 0.08); }

/* 分隔線 */
hr { border: none; height: 1px; background: rgba(0, 0, 0, 0.15); margin: 2em 0; }

/* 列表 */
ul, ol { padding-left: 1.8em; margin: 0.6em 0; }
li { margin: 0.3em 0; }

/* 上下標 */
sup, sub { font-size: 0.75em; line-height: 1; }

/* 小屏幕響應式 */
@media (max-width: 760px) {
  body { padding: 0; }
  #article { padding: 32px 22px 50px; box-shadow: none; }
  .reader-title { font-size: 1.5em; }
}
`;

// ── 工具函數 ────────────────────────────────────────────────────────────────

/** 將標題轉換為安全文件名 */
function sanitizeFilename(name, maxLen = 80) {
  return (name || 'article')
    .replace(/[\\/*?:"<>|\n\r\t]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, maxLen) || 'article';
}

/** 返回 YYYYMMDD 格式日期 */
function datePrefix() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

/** 返回 YYYY-MM-DD 格式日期 */
function dateISO() {
  return new Date().toISOString().slice(0, 10);
}

/** 簡單 HTML 轉義 */
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── HTML 組裝 ────────────────────────────────────────────────────────────────

/**
 * 組裝完整的閱讀模式 HTML 頁面。
 * 結構與 test_web.html（Safari 閱讀模式導出）保持一致：
 *  - <head> 含 viewport、charset、嵌入 CSS
 *  - <body> 只有 #article 容器
 *  - 標題 + 元資訊 + 正文
 */
function buildReaderHTML(title, content, sourceUrl) {
  const date = dateISO();
  return `<!DOCTYPE html>
<html lang="zh-Hans">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="source-url" content="${esc(sourceUrl)}">
  <meta name="saved-date" content="${date}">
  <title>${esc(title)}</title>
  <style>
${READER_CSS}
  </style>
</head>
<body>
  <div id="article">
    <h1 class="reader-title">${esc(title)}</h1>
    <div class="reader-meta">
      來源：<a href="${esc(sourceUrl)}" target="_blank" rel="noopener">${esc(sourceUrl)}</a>
      &ensp;·&ensp; 保存於 ${date}
    </div>
    ${content}
  </div>
</body>
</html>`;
}

// ── Chrome API 封裝 ──────────────────────────────────────────────────────────

/** 獲取當前活動標籤頁 */
async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/**
 * 向目標標籤頁注入 content.js 並獲取提取結果。
 * content.js 最後的 IIFE 返回值作為 result 傳回。
 */
async function extractContent(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
  return results[0]?.result ?? null;
}

/**
 * 通過 chrome.downloads API 將 HTML 字符串保存到本地。
 * 使用 Blob URL 避免大字符串的 data URI 長度限制。
 */
function downloadHTML(html, title) {
  const blob     = new Blob([html], { type: 'text/html;charset=utf-8' });
  const blobUrl  = URL.createObjectURL(blob);
  const filename = `${datePrefix()}_${sanitizeFilename(title)}.html`;

  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url: blobUrl, filename, saveAs: false, conflictAction: 'uniquify' },
      (downloadId) => {
        URL.revokeObjectURL(blobUrl);
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(filename);
        }
      }
    );
  });
}

// ── 彈窗 UI 邏輯 ─────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  const pageTitleEl = document.getElementById('pageTitle');
  const saveBtn     = document.getElementById('saveBtn');
  const statusEl    = document.getElementById('status');

  /** 設置狀態信息並切換樣式類 */
  function setStatus(msg, type = '') {
    statusEl.textContent = msg;
    statusEl.className   = `status ${type}`.trim();
  }

  function setBusy(text) {
    saveBtn.disabled     = true;
    saveBtn.textContent  = text;
  }

  function setReady() {
    saveBtn.disabled     = false;
    saveBtn.textContent  = '保存為閱讀模式 HTML';
  }

  // 1. 顯示當前標籤頁標題
  try {
    const tab = await getCurrentTab();
    pageTitleEl.textContent = tab.title || tab.url || '（未知頁面）';
  } catch (_) {
    pageTitleEl.textContent = '（無法讀取頁面標題）';
  }

  // 2. 保存按鈕點擊處理
  saveBtn.addEventListener('click', async () => {
    setStatus('');
    setBusy('提取中…');

    try {
      const tab = await getCurrentTab();

      // 不支持 chrome:// 或 extension 頁面
      if (!tab?.id) throw new Error('無法獲取當前標籤頁');
      const url = tab.url || '';
      if (url.startsWith('chrome://') || url.startsWith('chrome-extension://') ||
          url.startsWith('about:') || url.startsWith('edge://')) {
        throw new Error('系統頁面不支持提取，請在普通網頁上使用');
      }

      setStatus('正在提取正文…');
      const data = await extractContent(tab.id);

      if (!data?.content) throw new Error('無法提取正文，請嘗試其他頁面');

      setStatus('正在生成文件…');
      const html     = buildReaderHTML(data.title, data.content, data.url);
      const filename = await downloadHTML(html, data.title);

      saveBtn.textContent = '✓ 已保存';
      setStatus(`已保存：${filename}`, 'success');

    } catch (err) {
      setReady();
      setStatus(err.message || '保存失敗，請重試', 'error');
    }
  });
});
