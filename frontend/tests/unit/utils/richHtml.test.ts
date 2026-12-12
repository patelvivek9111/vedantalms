import { describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from '@/utils/richHtml';
import { sanitizePageHtml } from '@/components/pages/PageView';

describe('sanitizeRichHtml', () => {
  it('returns empty string for empty input', () => {
    expect(sanitizeRichHtml('')).toBe('');
    expect(sanitizeRichHtml(null)).toBe('');
    expect(sanitizeRichHtml(undefined)).toBe('');
  });

  it('strips script tags and event handlers', () => {
    const out = sanitizeRichHtml('<p onclick="x()">Hi</p><script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(out).not.toMatch(/script/i);
    expect(out).not.toMatch(/onerror|onclick/i);
    expect(out).toContain('<p>Hi</p>');
  });

  it('strips javascript: links and svg payloads', () => {
    const out = sanitizeRichHtml('<a href="javascript:alert(1)">x</a><svg onload="alert(1)"><circle/></svg>');
    expect(out).not.toMatch(/javascript:/i);
    expect(out).not.toMatch(/onload/i);
  });

  it('removes object, embed, form, and srcdoc iframes', () => {
    const out = sanitizeRichHtml(
      '<object data="evil.swf"></object><embed src="evil"><form action="/x"><input></form>' +
        '<iframe srcdoc="<script>alert(1)</script>"></iframe>'
    );
    expect(out).not.toMatch(/<object|<embed|<form|srcdoc|<script/i);
  });

  it('drops non-https iframes', () => {
    expect(sanitizeRichHtml('<iframe src="javascript:alert(1)"></iframe>')).not.toMatch(/iframe/i);
    expect(sanitizeRichHtml('<iframe src="http://example.com"></iframe>')).not.toMatch(/iframe/i);
  });

  it('keeps editor formatting, tables, images, styles, and classes', () => {
    const html =
      '<h2 style="color: red;">Title</h2><p class="page-resource-banner"><strong>Bold</strong> <em>it</em> <u>u</u></p>' +
      '<ul><li>one</li></ul><table><tbody><tr><td>cell</td></tr></tbody></table>' +
      '<img src="https://res.cloudinary.com/demo/image.png" alt="pic" width="200">';
    const out = sanitizeRichHtml(html);
    expect(out).toContain('<h2 style="color: red;">Title</h2>');
    expect(out).toContain('class="page-resource-banner"');
    expect(out).toContain('<strong>Bold</strong>');
    expect(out).toContain('<td>cell</td>');
    expect(out).toContain('src="https://res.cloudinary.com/demo/image.png"');
  });

  it('keeps https video embeds', () => {
    const out = sanitizeRichHtml(
      '<iframe src="https://www.youtube.com/embed/abc" width="560" height="315" allowfullscreen="allowfullscreen" frameborder="0"></iframe>'
    );
    expect(out).toContain('<iframe');
    expect(out).toContain('src="https://www.youtube.com/embed/abc"');
    expect(out).toContain('allowfullscreen');
  });

  it('keeps links that open in a new tab and adds rel=noopener', () => {
    const out = sanitizeRichHtml('<a href="https://example.com" target="_blank">site</a>');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain('href="https://example.com"');
  });
});

describe('sanitizePageHtml', () => {
  it('blocks unquoted event handlers the old regex sanitizer missed', () => {
    expect(sanitizePageHtml('<img src=x onerror=alert(1)>')).not.toMatch(/onerror/i);
  });
});
