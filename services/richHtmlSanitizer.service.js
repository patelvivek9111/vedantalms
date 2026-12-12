/**
 * Server-side sanitizer for teacher-authored rich HTML (announcements).
 *
 * Mirrors frontend/src/utils/richHtml.ts so that what is stored matches what is
 * rendered: keeps TinyMCE formatting, tables, images, styles, classes and https
 * media embeds; strips script, event handlers, javascript: URLs, object/embed/form
 * and non-https iframes.
 */
const { sanitizeDiscussionHtml } = require('./discussionSanitizer.service');

let DOMPurify = null;
let loadFailed = false;

/**
 * isomorphic-dompurify pulls in jsdom (ESM deps), which needs Node >= 20.19 for require(esm).
 * Load lazily so a runtime that cannot load it falls back to the stricter discussion
 * sanitizer instead of crashing the announcement routes.
 */
function getPurifier() {
  if (DOMPurify || loadFailed) return DOMPurify;
  try {
    DOMPurify = require('isomorphic-dompurify');
  } catch (err) {
    loadFailed = true;
    console.error('[richHtmlSanitizer] DOMPurify unavailable, using discussion sanitizer fallback:', err.message);
  }
  return DOMPurify;
}

const MEDIA_TAGS = new Set(['IFRAME', 'VIDEO', 'AUDIO', 'SOURCE']);

function isHttpsUrl(value) {
  if (!value) return false;
  const trimmed = String(value).trim();
  if (trimmed.startsWith('//')) return true;
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

let hooksInstalled = false;

function installHooks(DOMPurify) {
  if (hooksInstalled) return;
  hooksInstalled = true;

  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'iframe' && !isHttpsUrl(node.getAttribute && node.getAttribute('src'))) {
      if (node.parentNode) node.parentNode.removeChild(node);
    }
  });

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!node || !node.tagName) return;
    if (MEDIA_TAGS.has(node.tagName) && node.hasAttribute('src') && !isHttpsUrl(node.getAttribute('src'))) {
      node.removeAttribute('src');
    }
    if (node.tagName === 'A' && node.getAttribute('target') === '_blank') {
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

const RICH_HTML_CONFIG = {
  USE_PROFILES: { html: true },
  ADD_TAGS: ['iframe'],
  ADD_ATTR: ['target', 'allow', 'allowfullscreen', 'frameborder', 'scrolling'],
  FORBID_TAGS: ['object', 'embed', 'form', 'base', 'meta', 'link'],
  FORBID_ATTR: ['srcdoc', 'formaction'],
};

function sanitizeRichHtml(html) {
  if (html === undefined || html === null || html === '') return '';
  const purifier = getPurifier();
  if (!purifier) return sanitizeDiscussionHtml(String(html));
  installHooks(purifier);
  return purifier.sanitize(String(html), RICH_HTML_CONFIG);
}

module.exports = { sanitizeRichHtml };
