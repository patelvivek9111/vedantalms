const path = require('path');
const { spawnSync } = require('child_process');

// Jest's module runtime cannot load jsdom's ESM dependencies, so exercise the sanitizer
// in a real Node process — the same runtime production uses.
const SERVICE_PATH = path.join(__dirname, '../../../services/richHtmlSanitizer.service.js');

function sanitizeRichHtml(input) {
  const script =
    `const { sanitizeRichHtml } = require(${JSON.stringify(SERVICE_PATH)});` +
    'let raw = "";process.stdin.on("data", (c) => (raw += c));' +
    'process.stdin.on("end", () => process.stdout.write(JSON.stringify(sanitizeRichHtml(JSON.parse(raw)))));';
  const result = spawnSync(process.execPath, ['-e', script], {
    input: JSON.stringify(input === undefined ? null : input),
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
  expect(result.stderr).not.toContain('fallback');
  return JSON.parse(result.stdout);
}

describe('richHtmlSanitizer.service', () => {
  it('returns empty string for empty input', () => {
    expect(sanitizeRichHtml('')).toBe('');
    expect(sanitizeRichHtml(null)).toBe('');
    expect(sanitizeRichHtml(undefined)).toBe('');
  });

  it('strips script, event handlers, and javascript: URLs', () => {
    const out = sanitizeRichHtml(
      '<p onclick="x()">Hi</p><script>alert(1)</script><img src=x onerror=alert(1)>' +
        '<a href="javascript:alert(1)">x</a><svg onload="alert(1)"></svg>'
    );
    expect(out).not.toMatch(/<script|onerror|onclick|onload|javascript:/i);
    expect(out).toContain('<p>Hi</p>');
  });

  it('removes object, embed, form, srcdoc and non-https iframes', () => {
    const out = sanitizeRichHtml(
      '<object data="x"></object><embed src="x"><form action="/x"><input></form>' +
        '<iframe srcdoc="<script>alert(1)</script>"></iframe><iframe src="http://example.com"></iframe>'
    );
    expect(out).not.toMatch(/<object|<embed|<form|srcdoc|<iframe|<script/i);
  });

  it('keeps editor formatting, styles, classes, images and https embeds', () => {
    const html =
      '<h2 style="color: red;">Title</h2><p class="banner"><strong>Bold</strong></p>' +
      '<table><tbody><tr><td>cell</td></tr></tbody></table>' +
      '<img src="https://res.cloudinary.com/demo/image.png" alt="pic">' +
      '<iframe src="https://www.youtube.com/embed/abc" allowfullscreen="allowfullscreen"></iframe>' +
      '<a href="https://example.com" target="_blank">site</a>';
    const out = sanitizeRichHtml(html);
    expect(out).toContain('<h2 style="color: red;">Title</h2>');
    expect(out).toContain('class="banner"');
    expect(out).toContain('<td>cell</td>');
    expect(out).toContain('src="https://res.cloudinary.com/demo/image.png"');
    expect(out).toContain('src="https://www.youtube.com/embed/abc"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });
});
