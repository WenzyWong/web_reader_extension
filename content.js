/**
 * Web Reader — content.js
 *
 * 注入到目標頁面，提取主文正文並修復圖片樣式。
 * 返回 { title, content, url } 給 popup.js 使用。
 *
 * 設計依據：文章「一种将线上内容精简格式后保存到本地的方法」中
 * 描述的 Safari 閱讀模式原理——過濾噪音元素、留下正文，
 * 並修復圖片的 width / margin-inline-start 溢出問題。
 */

(function extractArticle() {

  // ── 需要移除的噪音元素選擇器 ────────────────────────────────────────────

  const NOISE_SELECTORS = [
    'script', 'noscript', 'style', 'link[rel="stylesheet"]',
    'nav', 'footer', 'aside',
    '[role="navigation"]', '[role="banner"]', '[role="complementary"]',
    '[role="form"]', '[role="dialog"]',
    // 側邊欄
    '[class*="sidebar"]', '[class*="Sidebar"]', '[id*="sidebar"]',
    // 評論區
    '[class*="comment"]', '[id*="comment"]',
    // 廣告
    '[class*="advert"]', '[class*="advertisement"]',
    '[class*=" ad-"]', '[class*="-ad-"]', '[class*="-ads"]',
    // 分享 / 推薦
    '[class*="social-share"]', '[class*="share-btn"]', '[class*="share-button"]',
    '[class*="related"]', '[class*="recommend"]',
    // 彈窗 / 訂閱
    '[class*="popup"]', '[class*="modal"]', '[class*="overlay"]',
    '[class*="cookie"]', '[class*="newsletter"]', '[class*="subscribe"]',
    '[class*="paywall"]', '[class*="paywalled"]',
    // 媒體嵌入（保留原生圖片）
    'iframe', 'object', 'embed',
    // 表單
    'button', 'input', 'select', 'textarea',
    // 隱藏元素
    '[hidden]', '[aria-hidden="true"]',
  ];

  // ── 正文容器候選選擇器（優先級從高到低）─────────────────────────────────

  const CONTENT_SELECTORS = [
    'article',
    'main article',
    '[role="main"] article',
    'main',
    '[role="main"]',
    '[role="article"]',
    '.post-content',
    '.article-content',
    '.article-body',
    '.entry-content',
    '.entry-body',
    '.content-body',
    '.story-body',
    '.post-body',
    '.article__body',
    '.article__content',
    '.post__content',
    '#article-body',
    '#post-content',
    '#entry-content',
    '#main-content',
    '.page-content',
    '.content',
    '#content',
  ];

  // ── 工具函數 ────────────────────────────────────────────────────────────

  /** 將相對 URL 轉為絕對 URL */
  function resolveURL(url, base) {
    if (!url) return url;
    try { return new URL(url, base).href; } catch (_) { return url; }
  }

  /** 從各種來源提取文章標題 */
  function getTitle(doc) {
    const metaSelectors = [
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      'meta[name="title"]',
    ];
    for (const sel of metaSelectors) {
      const val = doc.querySelector(sel)?.getAttribute('content')?.trim();
      if (val && val.length > 2) return cleanTitle(val);
    }

    const h1 = doc.querySelector(
      'article h1, main h1, .post-title, .article-title, .entry-title, h1.title'
    );
    if (h1?.textContent?.trim()) return h1.textContent.trim();

    return cleanTitle(doc.title || 'Untitled');
  }

  /** 去除標題末尾的「| 站點名」等後綴 */
  function cleanTitle(title) {
    const cleaned = title.replace(/\s*[|\-–—·•]\s*[^|\-–—·•]{2,50}$/, '').trim();
    return cleaned || title.trim();
  }

  /** 移除克隆文檔中的噪音元素 */
  function removeNoise(root) {
    for (const sel of NOISE_SELECTORS) {
      try { root.querySelectorAll(sel).forEach(el => el.remove()); } catch (_) {}
    }
    // 移除 display:none / visibility:hidden 的元素
    root.querySelectorAll('[style]').forEach(el => {
      const s = el.getAttribute('style') || '';
      if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(s)) el.remove();
    });
  }

  /** 計算元素的「正文分數」——文字密度 × 段落數量加成 */
  function scoreElement(el) {
    const text = el.textContent || '';
    const textLen = text.trim().length;
    if (textLen < 100) return 0;

    const htmlLen = el.innerHTML.length;
    const textRatio = textLen / (htmlLen + 1);

    // 連結文字過多說明是導航類，跳過
    const linkLen = Array.from(el.querySelectorAll('a'))
      .reduce((acc, a) => acc + (a.textContent?.length || 0), 0);
    if (linkLen / (textLen + 1) > 0.55) return 0;

    const paraCount = el.querySelectorAll('p').length;
    const imgCount  = el.querySelectorAll('img').length;
    const headCount = el.querySelectorAll('h2, h3, h4').length;

    return textLen * textRatio * (1 + Math.log1p(paraCount + imgCount + headCount));
  }

  /** 先嘗試語義選擇器，再退而求其次用評分算法 */
  function findContent(doc) {
    for (const sel of CONTENT_SELECTORS) {
      try {
        const el = doc.querySelector(sel);
        if (el && el.textContent.trim().length > 150) return el;
      } catch (_) {}
    }

    let best = null, bestScore = 0;
    for (const el of doc.querySelectorAll('div, section, td')) {
      const score = scoreElement(el);
      if (score > bestScore) { bestScore = score; best = el; }
    }
    return best || doc.body;
  }

  /**
   * 判斷圖片是否為小型行內圖標（如認證徽章、表情符號圖片等）。
   * 優先使用已加載圖片的 naturalWidth/naturalHeight（最準確），
   * 回退到 HTML 屬性值。兩個維度都不超過閾值才視為小圖標。
   */
  function isTinyImage(img, threshold = 64) {
    const nw = img.naturalWidth  || 0;
    const nh = img.naturalHeight || 0;
    const aw = parseInt(img.getAttribute('width')  || '0', 10);
    const ah = parseInt(img.getAttribute('height') || '0', 10);

    const w = nw > 0 ? nw : aw;
    const h = nh > 0 ? nh : ah;

    if (w > 0 && h > 0) return w <= threshold && h <= threshold;
    if (w > 0)          return w <= threshold;
    if (h > 0)          return h <= threshold;
    return false;
  }

  /**
   * 清理正文元素：
   *  1. 修復圖片 URL 為絕對路徑
   *  2. 區分「小圖標」與「正文圖片」：
   *     - 小圖標（≤ 64px）：標記 reader-image-tiny，保留行內顯示與原始尺寸
   *     - 正文圖片：移除固定寬度和 margin-inline-start（文章中描述的核心修復）
   *  3. 修復連結 URL
   *  4. 移除事件處理屬性
   *  5. 清理空塊元素
   */
  function cleanContent(el, baseURL) {
    // 圖片處理
    el.querySelectorAll('img').forEach(img => {
      // 1. 絕對化 src
      const src = img.getAttribute('src');
      if (src && !src.startsWith('data:')) {
        img.setAttribute('src', resolveURL(src, baseURL));
      } else if (src?.startsWith('data:')) {
        // 移除 data URI 圖片（tracking pixel 等）
        img.remove();
        return;
      }

      // 2. 判斷是否為小型行內圖標（尺寸判斷必須在移除屬性之前）
      if (isTinyImage(img)) {
        // 小圖標：打上標記類，CSS 會排除它們的縮放規則
        img.classList.add('reader-image-tiny');
        // 不移除 width/height，保持原始顯示大小
        return;
      }

      // 3. 正文圖片：移除固定寬高屬性，讓 CSS max-width:100% 控制
      img.removeAttribute('width');
      img.removeAttribute('height');

      // 4. 移除 style 中的 width 和 margin-inline-start
      //    這是文章「調整圖片宽度」一節描述的核心問題
      let style = img.getAttribute('style') || '';
      style = style.replace(/width\s*:[^;]+;?\s*/gi, '');
      style = style.replace(/margin-inline-start\s*:[^;]+;?\s*/gi, '');
      style = style.trim().replace(/;+$/, '');
      if (style) img.setAttribute('style', style);
      else img.removeAttribute('style');
    });

    // 連結處理
    el.querySelectorAll('a[href]').forEach(a => {
      const href = a.getAttribute('href');
      if (!href) return;
      if (href.startsWith('javascript')) { a.removeAttribute('href'); return; }
      if (!href.startsWith('#')) {
        a.setAttribute('href', resolveURL(href, baseURL));
      }
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });

    // 移除事件處理屬性
    el.querySelectorAll('*').forEach(node => {
      for (const attr of [...(node.attributes || [])]) {
        if (attr.name.startsWith('on')) node.removeAttribute(attr.name);
      }
    });

    // 移除無內容的空塊元素
    el.querySelectorAll('p, div, li, span').forEach(child => {
      if (!child.textContent?.trim() && !child.querySelector('img, video, svg')) {
        child.remove();
      }
    });
  }

  // ── 主流程 ──────────────────────────────────────────────────────────────

  const baseURL = document.baseURI;
  const title   = getTitle(document);

  // 克隆文檔，不污染原始頁面
  const clone = document.cloneNode(true);
  removeNoise(clone);

  const contentEl = findContent(clone);
  cleanContent(contentEl, baseURL);

  return {
    title,
    content: contentEl.outerHTML,
    url: location.href,
  };

})();
