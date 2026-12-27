// content.js

const THEMES = {
  carbon: { bg: '#141517', surface: '#1c1e22', text: '#e8eaed', subtext: '#b0b6c2', border: '#2e323b' },
  oled: { bg: '#000000', surface: '#0d0e11', text: '#f1f3f4', subtext: '#9aa0a6', border: '#222428' },
  sepia: { bg: '#191614', surface: '#24201c', text: '#e6dec8', subtext: '#b8ae97', border: '#38312b' },
  nord: { bg: '#2e3440', surface: '#3b4252', text: '#eceff4', subtext: '#d8dee9', border: '#4c566a' },
  gruvbox: { bg: '#1d2021', surface: '#282828', text: '#ebdbb2', subtext: '#bdae93', border: '#3c3836' }
};

const CUSTOM_COLORS = {
  vader: '#ff1e1e',
  matrix: '#00ff41',
  purple: '#c58af9',
  blue: '#8ab4f8',
  white: '#ffffff'
};

const DEFAULT_SETTINGS = {
  theme: 'carbon',
  textColor: 'default',
  linkColor: 'default',
  imgDim: 15,
  warmth: 0,
  fontBoost: false,
  autoSkipNativeDark: true,
  darkPdf: true
};

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'HEAD', 'TITLE', 'NOSCRIPT', 'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'SOURCE', 'IFRAME', 'OBJECT', 'EMBED']);

// Protected Media & Video Player Selectors (YouTube, Prime Video, Rumble, X, Twitch, Netflix)
const PROTECTED_MEDIA_SELECTOR = [
  // YouTube Player, End-Screen Cards, Subscribe Overlays, & Thumbnails
  '#movie_player',
  '.html5-video-player',
  '.ytp-ce-element',
  '.ytp-ce-covering-image',
  '.ytp-ce-expanding-image',
  '.ytp-ce-channel',
  '.ytp-ce-video',
  '.ytp-ce-playlist',
  '.ytp-videowall-still',
  '.ytp-videowall-still-image',
  '.ytp-videowall-still-info-content',
  '.ytp-endscreen-content',
  '.ytp-autonav-endscreen-upnext-thumbnail',
  'ytd-thumbnail',
  'yt-img-shadow',
  // Prime Video Fullscreen Player & Gradient HUD Overlays
  '#dv-web-player',
  '.dv-player-fullscreen',
  '[class*="atvwebplayersdk"]',
  '[class*="cascades-container"]',
  // Rumble Video Player & Live Stream Canvas Overlays
  '.videoPlayer',
  '[class*="videoPlayer-Rumble"]',
  '[id^="videoPlayer"]',
  '.rumbles-player',
  // X / Twitter Avatars, Photos & Video Players
  'div[data-testid^="UserAvatar"]',
  'div[data-testid="Tweet-User-Avatar"]',
  'div[data-testid="tweetPhoto"]',
  'div[data-testid="videoPlayer"]'
].join(', ');

let observer = null;
let isEnabled = false;
let isNativeDarkDetected = false;
let currentSettings = { ...DEFAULT_SETTINGS };
let pendingNodes = new Set();
let chunkScheduled = false;
let zappedSelectors = [];

// --- Zapper Engine State ---
let isZapperActive = false;
let hoveredElement = null;

function parseRGB(colorStr) {
  if (!colorStr || colorStr === 'transparent' || colorStr === 'rgba(0, 0, 0, 0)') return null;
  const match = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!match) return null;
  return [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10), match[4] !== undefined ? parseFloat(match[4]) : 1];
}

function getBrightness(r, g, b) {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function hasLightGradient(bgImage) {
  if (!bgImage || bgImage === 'none' || !bgImage.includes('gradient')) return false;
  // Never strip dark or semi-transparent video HUD gradients
  if (bgImage.includes('rgba(0, 0, 0') || bgImage.includes('rgba(0,0,0')) return false;
  const rgbMatches = [...bgImage.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)];
  if (rgbMatches.length === 0) return false;
  return rgbMatches.some((m) => getBrightness(+m[1], +m[2], +m[3]) > 140);
}

function detectNativeDark() {
  try {
    const metaScheme = document.querySelector('meta[name="color-scheme"], meta[name="theme-color"]');
    if (metaScheme && /dark/i.test(metaScheme.content) && !/light/i.test(metaScheme.content)) return true;
    const htmlAttr = document.documentElement.getAttribute('data-theme') || document.documentElement.className;
    if (htmlAttr && /\b(dark|night)\b/i.test(htmlAttr)) return true;
  } catch (_) {}
  return false;
}

// Check if an element is part of an active video player or media overlay
function isInsideProtectedMedia(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    if (el.matches && el.matches(PROTECTED_MEDIA_SELECTOR)) return true;
    if (el.closest && el.closest(PROTECTED_MEDIA_SELECTOR)) return true;
    // Protect any overlay container that wraps a live <video> element
    if (el.querySelector && el.querySelector('video')) return true;
  } catch (_) {}
  return false;
}

// --- Zapper Logic ---
function getCssSelector(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.className && typeof el.className === 'string') {
    const classes = el.className.trim().split(/\s+/).filter(c => c && !c.includes('hover') && !c.includes('sovereign'));
    if (classes.length > 0) {
      const classSel = `${el.tagName.toLowerCase()}.${classes.map(c => CSS.escape(c)).join('.')}`;
      if (document.querySelectorAll(classSel).length <= 3) return classSel;
    }
  }
  
  let path = [];
  let current = el;
  while (current && current.nodeType === 1 && current.tagName !== 'HTML') {
    let sel = current.tagName.toLowerCase();
    if (current.id) {
      path.unshift(`#${CSS.escape(current.id)}`);
      break;
    }
    let sibling = current;
    let nth = 1;
    while ((sibling = sibling.previousElementSibling)) {
      if (sibling.tagName === current.tagName) nth++;
    }
    path.unshift(`${sel}:nth-of-type(${nth})`);
    current = current.parentElement;
  }
  return path.join(' > ');
}

function applyZappedStyles() {
  let zapStyle = document.getElementById('sovereign-zaps');
  if (!zapStyle) {
    zapStyle = document.createElement('style');
    zapStyle.id = 'sovereign-zaps';
    (document.head || document.documentElement).appendChild(zapStyle);
  }
  
  const hoverRule = `
    .sovereign-zapper-target { outline: 3px dashed #ef4444 !important; outline-offset: -3px !important; }
    .sovereign-zapper-active * { cursor: crosshair !important; }
  `;
  
  const BARE_TAG_BLACKLIST = new Set(['img', 'body', 'html', 'table', 'tbody', 'tr', 'td', 'div', 'span', 'center', 'a', 'p']);

  function isSafeSelector(sel) {
    if (typeof sel !== 'string') return false;
    const trimmed = sel.trim();
    if (!trimmed || trimmed.length > 300) return false;
    // Block CSS rule breakouts, comments, at-rules, and external URLs
    if (/[{};@\r\n]|\/\*|\*\/|url\s*\(/i.test(trimmed)) return false;
    if (BARE_TAG_BLACKLIST.has(trimmed.toLowerCase())) return false;
    try {
      document.querySelector(trimmed);
      return true;
    } catch (_) {
      return false;
    }
  }
zappedSelectors = Array.isArray(zappedSelectors)
    ? zappedSelectors.filter(isSafeSelector).slice(0, 100)
    : [];
 if (zappedSelectors.length === 0) {
    zapStyle.textContent = hoverRule;
    return;
  }

  const rules = zappedSelectors.map(sel => `
    ${sel}:not(img):not(svg):not(video):not(canvas) {
      background-color: var(--ldm-surface) !important;
      color: var(--ldm-text) !important;
      border-color: var(--ldm-border) !important;
      background-image: none !important;
    }
  `).join('\n');
   zapStyle.textContent = hoverRule + '\n' + rules;
} 
function handleZapperMove(e) {
  if (!isZapperActive) return;
  e.preventDefault();
  e.stopPropagation();

  if (hoveredElement && hoveredElement !== e.target) {
    hoveredElement.classList.remove('sovereign-zapper-target');
  }
  hoveredElement = e.target;
  if (hoveredElement && hoveredElement.classList) {
    hoveredElement.classList.add('sovereign-zapper-target');
  }
}

function handleZapperClick(e) {
  if (!isZapperActive) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  
  const target = e.target;
  if (hoveredElement && hoveredElement.classList) {
    hoveredElement.classList.remove('sovereign-zapper-target');
  }
  const selector = getCssSelector(target);
  
  if (selector && !zappedSelectors.includes(selector)) {
    zappedSelectors.push(selector);
    const hostname = window.location.hostname || 'local-file';
    chrome.storage.local.set({ [`sovereign_zaps_${hostname}`]: zappedSelectors });
    applyZappedStyles();
  }
  stopZapper();
}

function handleZapperKey(e) {
  if (isZapperActive && (e.key === 'Escape' || e.keyCode === 27)) {
    stopZapper();
  }
}

function stopZapper() {
  isZapperActive = false;
  if (hoveredElement && hoveredElement.classList) {
    hoveredElement.classList.remove('sovereign-zapper-target');
    hoveredElement = null;
  }
  document.removeEventListener('mousemove', handleZapperMove, true);
  document.removeEventListener('click', handleZapperClick, true);
  document.removeEventListener('keydown', handleZapperKey, true);
  document.body.classList.remove('sovereign-zapper-active');
}

function startZapper() {
  if (isZapperActive) return;
  isZapperActive = true;
  applyZappedStyles();
  document.body.classList.add('sovereign-zapper-active');
  document.addEventListener('mousemove', handleZapperMove, true);
  document.addEventListener('click', handleZapperClick, true);
  document.addEventListener('keydown', handleZapperKey, true);
}

// --- Chunking & Queueing Engine ---
function flushQueue(deadline) {
  chunkScheduled = false;
  const iterator = pendingNodes.values();
  let count = 0;
  while (pendingNodes.size > 0 && (count < 250 || (deadline && deadline.timeRemaining() > 2))) {
    const node = iterator.next().value;
    pendingNodes.delete(node);
    if (node.isConnected) processElement(node);
    count++;
  }
  if (pendingNodes.size > 0) scheduleChunk();
}

function scheduleChunk() {
  if (chunkScheduled) return;
  chunkScheduled = true;
  if ('requestIdleCallback' in window) window.requestIdleCallback(flushQueue, { timeout: 100 });
  else window.requestAnimationFrame(() => flushQueue(null));
}

function enqueueSubtree(root) {
  if (!root || root.nodeType !== 1) return;
  if (isInsideProtectedMedia(root)) return;
  pendingNodes.add(root);
  const children = root.querySelectorAll('*');
  for (let i = 0; i < children.length; i++) {
    if (!isInsideProtectedMedia(children[i])) {
      pendingNodes.add(children[i]);
    }
  }
  scheduleChunk();
}

// --- Core DOM Processing ---
function updateCSSVariables() {
  const root = document.documentElement;
  if (!root) return;
  
  const palette = THEMES[currentSettings.theme] || THEMES.carbon;
  const isCustomText = currentSettings.textColor && currentSettings.textColor !== 'default' && CUSTOM_COLORS[currentSettings.textColor];
  
  const activeTextColor = isCustomText ? CUSTOM_COLORS[currentSettings.textColor] : palette.text;
  const activeSubtextColor = isCustomText ? activeTextColor : palette.subtext;

  // Determine Hyperlink Color (Defaults to Sovereign Purple #c58af9)
  let activeLinkColor = '#c58af9';
  if (currentSettings.linkColor === 'theme') {
    activeLinkColor = activeTextColor;
  } else if (currentSettings.linkColor && currentSettings.linkColor !== 'default' && CUSTOM_COLORS[currentSettings.linkColor]) {
    activeLinkColor = CUSTOM_COLORS[currentSettings.linkColor];
  }

  root.style.setProperty('--ldm-bg', palette.bg);
  root.style.setProperty('--ldm-surface', palette.surface);
  root.style.setProperty('--ldm-text', activeTextColor);
  root.style.setProperty('--ldm-subtext', activeSubtextColor);
  root.style.setProperty('--ldm-link', activeLinkColor);
  root.style.setProperty('--ldm-border', palette.border);
  root.style.setProperty('--ldm-img-opacity', (100 - currentSettings.imgDim) / 100);

  let style = document.getElementById('sovereign-base-style');
  if (!style) {
    style = document.createElement('style');
    style.id = 'sovereign-base-style';
    (document.head || root).appendChild(style);
  } else if (document.head && style.parentElement !== document.head) {
    document.head.appendChild(style);
  }

  const warmthOverlay = currentSettings.warmth > 0
    ? `html::after { content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; background: rgba(255, 147, 41, ${currentSettings.warmth * 0.0035}); mix-blend-mode: multiply; }`
    : '';

  const fontRule = currentSettings.fontBoost
    ? `html, body, p, span, a, li, td, th, h1, h2, h3, h4, h5, h6, div, article, section, label, button, input, textarea {
        -webkit-font-smoothing: antialiased !important;
        -moz-osx-font-smoothing: grayscale !important;
        text-rendering: geometricPrecision !important;
        font-kerning: normal !important;
        font-optical-sizing: auto !important;
        -webkit-text-stroke: 0.2px currentColor !important;
        text-shadow: 0 0 0.6px rgba(0, 0, 0, 0.85) !important;
        letter-spacing: 0.01em !important;
      }`
    : `html, body, * {
        -webkit-font-smoothing: subpixel-antialiased !important;
        -moz-osx-font-smoothing: auto !important;
        text-rendering: auto !important;
        -webkit-text-stroke: 0px transparent !important;
      }`;

  style.textContent = `
    :root { color-scheme: dark !important; }
    
    html, body, .mw-page-container, #content, .vector-page-container, main, .main, #main {
      background-color: var(--ldm-bg) !important;
      background-image: none !important;
      color: var(--ldm-text) !important;
    }
    
    /* Dynamic Hyperlink Color Across All Anchor Tags & Nested Text Spans */
    a, a:link, a:visited, a span, a font, a strong, a b, a em, a i {
      color: var(--ldm-link) !important;
    }
    
    header, nav, [role="banner"], .vector-header {
      background-color: var(--ldm-surface) !important;
      background-image: none !important;
    }
    
    img:not([src*=".svg"]):not(.mwe-math-fallback-image-inline):not(.mwe-math-fallback-image-display), video, canvas {
      filter: brightness(var(--ldm-img-opacity, 0.85)) !important;
      transition: filter 0.2s ease !important;
    }
    img:not([src*=".svg"]):hover, video:hover {
      filter: brightness(1) !important;
    }
    img.mwe-math-fallback-image-inline, img.mwe-math-fallback-image-display {
      filter: invert(0.9) hue-rotate(180deg) !important;
    }

    /* Video Player & End-Screen Overlay Protections (YouTube, Prime Video, Rumble) */
    #movie_player, #movie_player *,
    .html5-video-player, .html5-video-player *,
    .ytp-ce-element, .ytp-ce-element *,
    .ytp-videowall-still, .ytp-videowall-still *,
    #dv-web-player, #dv-web-player *,
    [class*="atvwebplayersdk"], [class*="atvwebplayersdk"] *,
    .videoPlayer, .videoPlayer *,
    [id^="videoPlayer"], [id^="videoPlayer"] * {
      background-color: unset;
      filter: none !important;
    }
    
    ${fontRule}
    ${warmthOverlay}
  `;
}

function processElement(el, forceReprocess = false) {
  if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
  if (!forceReprocess && el.hasAttribute('data-ldm-done')) return;

  // Skip all protected video players, end-screens, thumbnails, and avatars
  if (isInsideProtectedMedia(el)) return;

  if (!el.hasAttribute('data-sov-orig-style')) {
    el.setAttribute('data-sov-orig-style', el.getAttribute('style') || '');
  }

  let computed;
  try { computed = window.getComputedStyle(el); } catch (_) { return; }

  const bg = parseRGB(computed.backgroundColor);
  const bgImage = computed.backgroundImage;
  const isLayoutTag = /^(DIV|TABLE|TBODY|TR|TD|TH|MAIN|ASIDE|SECTION|ARTICLE|HEADER|FOOTER|NAV|UL|OL|LI|BLOCKQUOTE|FORM|CENTER|BODY|HTML)$/.test(el.tagName);

  // Never strip actual image URLs used as CSS backgrounds (e.g., video thumbnails/cards)
  const hasUrlBg = bgImage && bgImage.includes('url(');

  if (!hasUrlBg && hasLightGradient(bgImage)) {
    el.style.setProperty('background-image', 'none', 'important');
    el.style.setProperty('background-color', 'var(--ldm-surface)', 'important');
    el.setAttribute('data-ldm-bg', 'true');
  } else if (!hasUrlBg) {
    let isBrightColor = false;
    let brightness = 0;
    
    if (bg && bg[3] > 0.05) {
      brightness = getBrightness(bg[0], bg[1], bg[2]);
      if (brightness > 105) isBrightColor = true;
    }

    if (isBrightColor || (isLayoutTag && bgImage !== 'none' && bgImage !== 'initial' && !bgImage.includes('gradient'))) {
      const targetVar = brightness > 220 ? 'var(--ldm-bg)' : 'var(--ldm-surface)';
      el.style.setProperty('background-color', targetVar, 'important');
      el.style.setProperty('background-image', 'none', 'important');
      el.setAttribute('data-ldm-bg', 'true');
    }
  }

  // Handle Hyperlinks vs. Standard Body Text
  const isLinkElement = el.tagName === 'A' || (el.closest && el.closest('a'));
  if (isLinkElement) {
    el.style.setProperty('color', 'var(--ldm-link)', 'important');
    el.setAttribute('data-ldm-fg', 'true');
  } else {
    const fg = parseRGB(computed.color);
    if (fg && fg[3] > 0.1) {
      const isCustomText = currentSettings.textColor && currentSettings.textColor !== 'default';
      const brightness = getBrightness(fg[0], fg[1], fg[2]);
      if (isCustomText || brightness < 165) {
        const isGrayOrBlack = Math.abs(fg[0] - fg[1]) < 35 && Math.abs(fg[1] - fg[2]) < 35;
        if (isCustomText) {
          el.style.setProperty('color', 'var(--ldm-text)', 'important');
        } else if (isGrayOrBlack) {
          el.style.setProperty('color', brightness > 110 ? 'var(--ldm-subtext)' : 'var(--ldm-text)', 'important');
        } else {
          const boost = (c) => Math.min(255, Math.round(c + (255 - c) * 0.55));
          el.style.setProperty('color', `rgb(${boost(fg[0])}, ${boost(fg[1])}, ${boost(fg[2])})`, 'important');
        }
        el.setAttribute('data-ldm-fg', 'true');
      }
    }
  }

  el.setAttribute('data-ldm-done', 'true');
}

const PDF_STYLE_ID = 'sovereign-pdf-style';

function isPdfDocument() {
  return document.contentType === 'application/pdf';
}

function removePdfDarkMode() {
  const el = document.getElementById(PDF_STYLE_ID);
  if (el) el.remove();
}

const PDF_DIFF_COLORS = {
  oled: '#ffffff',
  carbon: '#ebeae8',
  sepia: '#e6e9eb',
  nord: '#d1cbbf',
  gruvbox: '#e2dfde'
};

function syncPdfDarkMode(unlocked, override) {
  const shouldDarken = Boolean(
    unlocked &&
    currentSettings.darkPdf &&
    (isPdfDocument() ? override !== false : isEnabled)
  );
  if (!shouldDarken) {
    removePdfDarkMode();
    return;
  }
  const root = document.documentElement;
  if (!root) return;
  let style = document.getElementById(PDF_STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = PDF_STYLE_ID;
    (document.head || root).appendChild(style);
  }
  const diffBg = PDF_DIFF_COLORS[currentSettings.theme] || PDF_DIFF_COLORS.carbon;
  const toolbarOffset = navigator.userAgent.includes('Firefox') ? '32px' : '56px';
  const inv = currentSettings.theme === 'oled' ? '1' : '0.9';
  const sepia = currentSettings.theme === 'sepia' ? ' sepia(0.2)' : '';
  const filterRule = `invert(${inv}) hue-rotate(180deg) contrast(0.95)${sepia}`;
  style.textContent = isPdfDocument()
    ? `html { background-color: #141517 !important; color-scheme: dark !important; }
       html::before {
         content: "";
         position: fixed;
         top: ${toolbarOffset};
         left: 0;
         right: 0;
         bottom: 0;
         pointer-events: none;
         z-index: 2147483646;
         background: ${diffBg};
         mix-blend-mode: difference;
       }`
    : `embed[type="application/pdf"], embed[type="application/x-google-chrome-pdf"], object[type="application/pdf"] { filter: ${filterRule} !important; }`;
}

function removeDarkMode() {
  if (observer) { observer.disconnect(); observer = null; }
  pendingNodes.clear();
  
  const baseStyle = document.getElementById('sovereign-base-style');
  const zapStyle = document.getElementById('sovereign-zaps');
  if (baseStyle) baseStyle.remove();
  if (zapStyle) zapStyle.remove();
  removePdfDarkMode();
  
  document.querySelectorAll('[data-ldm-done]').forEach((el) => {
    const origStyle = el.getAttribute('data-sov-orig-style');
    if (origStyle === '') {
      el.removeAttribute('style');
    } else if (origStyle !== null) {
      el.setAttribute('style', origStyle);
    }
    
    el.removeAttribute('data-ldm-done');
    el.removeAttribute('data-sov-orig-style');
    el.removeAttribute('data-ldm-bg');
    el.removeAttribute('data-ldm-fg');
  });
}

function applyDarkMode() {
  updateCSSVariables();
  applyZappedStyles();
  const run = () => {
    updateCSSVariables();
    enqueueSubtree(document.documentElement);
    if (observer) observer.disconnect();
    observer = new MutationObserver((mutations) => {
      if (!document.getElementById('sovereign-base-style')) {
        updateCSSVariables();
        applyZappedStyles();
      }
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType === 1) enqueueSubtree(node);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
}

// --- Initialization ---
if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
  const hostname = window.location.hostname || 'local-file';
  let siteOverride = undefined;
  let isUnlocked = false;

  const hasUnlockState = (obj) => Boolean(
    obj && (obj.sovereign_license || obj.sovereign_node_license || obj.isNodeUnlocked)
  );

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.sovereign_license || changes.sovereign_node_license || changes.isNodeUnlocked) {
      chrome.storage.local.get(['sovereign_license', 'sovereign_node_license', 'isNodeUnlocked'], (st) => {
        if (chrome.runtime.lastError) return;
        isUnlocked = hasUnlockState(st);
        if (isUnlocked && isEnabled) applyDarkMode();
        syncPdfDarkMode(isUnlocked, siteOverride);
      });
    }
  });

  chrome.storage.local.get(['ldmSettings', hostname, `sovereign_zaps_${hostname}`, 'sovereign_license', 'sovereign_node_license', 'isNodeUnlocked'], (res) => {
    if (chrome.runtime.lastError) return;
    isUnlocked = hasUnlockState(res);
    if (res && res.ldmSettings) currentSettings = { ...DEFAULT_SETTINGS, ...res.ldmSettings };
    if (isUnlocked && res && res[`sovereign_zaps_${hostname}`]) zappedSelectors = res[`sovereign_zaps_${hostname}`];
    
    isNativeDarkDetected = detectNativeDark();
    siteOverride = res ? res[hostname] : undefined;
    
    if (isPdfDocument() && isUnlocked && currentSettings.darkPdf && siteOverride !== false) {
      isEnabled = true;
    } else if (isNativeDarkDetected && currentSettings.autoSkipNativeDark) {
      isEnabled = false;
    } else {
      isEnabled = siteOverride === true;
    }
    
    if (isEnabled) applyDarkMode();
    syncPdfDarkMode(isUnlocked, siteOverride);
  });

  function applySettingsLive(newSettings) {
    const prevTextColor = currentSettings.textColor;
    const prevLinkColor = currentSettings.linkColor;
    currentSettings = { ...currentSettings, ...newSettings };
    isNativeDarkDetected = detectNativeDark();

    if (isNativeDarkDetected && currentSettings.autoSkipNativeDark) {
      if (isEnabled) {
        isEnabled = false;
        removeDarkMode();
      }
    } else {
      const shouldBeEnabled = siteOverride === true;
      if (shouldBeEnabled && !isEnabled) {
        isEnabled = true;
        applyDarkMode();
      }
    }

    syncPdfDarkMode(isUnlocked, siteOverride);

    if (isEnabled) {
      updateCSSVariables();
      if (prevTextColor !== currentSettings.textColor || prevLinkColor !== currentSettings.linkColor) {
        document.querySelectorAll('body *').forEach((el) => processElement(el, true));
      }
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.ldmSettings && changes.ldmSettings.newValue) {
      applySettingsLive(changes.ldmSettings.newValue);
    }
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!chrome.runtime?.id) return;
    
    if (msg.action === 'getStatus') {
      isNativeDarkDetected = detectNativeDark();
      sendResponse({ enabled: isEnabled, nativeDark: isNativeDarkDetected, settings: currentSettings });
    
    } else if (msg.action === 'toggleSite') {
      isNativeDarkDetected = detectNativeDark();
      if (isNativeDarkDetected && currentSettings.autoSkipNativeDark) {
        sendResponse({ enabled: false, nativeDark: isNativeDarkDetected, settings: currentSettings });
        return;
      }
      
      isEnabled = !isEnabled;
      siteOverride = isEnabled;
      chrome.storage.local.set({ [hostname]: isEnabled });
      isEnabled ? applyDarkMode() : removeDarkMode();
      syncPdfDarkMode(isUnlocked, siteOverride);
      sendResponse({ enabled: isEnabled, nativeDark: isNativeDarkDetected, settings: currentSettings });
    
    } else if (msg.action === 'updateSettings') {
      chrome.storage.local.set({ ldmSettings: { ...currentSettings, ...msg.settings } });
      applySettingsLive(msg.settings);
      sendResponse({ ok: true, enabled: isEnabled, nativeDark: isNativeDarkDetected, settings: currentSettings });
    
    } else if (msg.action === 'startZapper') {
      if (!isUnlocked) {
        sendResponse({ ok: false, locked: true });
        return;
      }
      startZapper();
      sendResponse({ ok: true });
    
    } else if (msg.action === 'resetZaps') {
      zappedSelectors = [];
      chrome.storage.local.remove(`sovereign_zaps_${hostname}`);
      applyZappedStyles();
      sendResponse({ ok: true });
    }
  });
}
