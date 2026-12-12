import DOMPurify from 'dompurify';

/**
 * Sanitizer for teacher-authored rich HTML (announcements, course pages).
 *
 * Keeps everything the TinyMCE editor produces (formatting, tables, images, links,
 * inline styles, classes, and media embeds) and strips anything that can run script:
 * <script>, event-handler attributes, javascript: URLs, <object>/<embed>, and
 * iframes that are not https.
 */

const MEDIA_TAGS = new Set(['IFRAME', 'VIDEO', 'AUDIO', 'SOURCE']);

function isHttpsUrl(value: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.startsWith('//')) return true; // protocol-relative embeds resolve to https on our https origin
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

let hooksInstalled = false;

function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;

  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    if (!(node instanceof Element)) return;
    if (data.tagName === 'iframe' && !isHttpsUrl(node.getAttribute('src'))) {
      node.parentNode?.removeChild(node);
    }
  });

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!(node instanceof Element)) return;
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

export function sanitizeRichHtml(html: string | null | undefined): string {
  if (!html) return '';
  installHooks();
  return DOMPurify.sanitize(String(html), RICH_HTML_CONFIG) as string;
}
