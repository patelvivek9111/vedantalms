const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const sessionService = require('./session.service');
const annotationService = require('./annotation.service');
const permissions = require('./permissions.service');
const { ensurePdfBuffer } = require('./convert.service');

const COLOR_RGB = {
  Red: [0.933, 0.024, 0.071],
  Orange: [0.976, 0.451, 0.086],
  Yellow: [0.918, 0.702, 0.031],
  Brown: [0.573, 0.251, 0.055],
  Green: [0.086, 0.639, 0.29],
  'Dark Blue': [0.118, 0.227, 0.541],
  Blue: [0.145, 0.388, 0.922],
  Pink: [0.925, 0.286, 0.6],
  Purple: [0.486, 0.227, 0.929],
  'Dark Gray': [0.216, 0.255, 0.318],
};

function colorRgb(name) {
  const c = COLOR_RGB[name] || COLOR_RGB.Red;
  return rgb(c[0], c[1], c[2]);
}

function pageBox(page) {
  const { width, height } = page.getSize();
  return { width, height };
}

function toPdfXY(geo, width, height) {
  const x = (Number(geo.x) || 0) * width;
  const yNorm = Number(geo.y) || 0;
  // Page-relative y is top-origin; PDF is bottom-origin.
  const y = (1 - yNorm) * height;
  return { x, y };
}

function stampAnnotation(page, mark, font) {
  const { width, height } = pageBox(page);
  const color = colorRgb(mark.color);
  const g = mark.geometry || {};

  if (mark.type === 'point') {
    const { x, y } = toPdfXY(g, width, height);
    page.drawCircle({
      x,
      y,
      size: 6,
      color,
      borderColor: rgb(0.07, 0.07, 0.07),
      borderWidth: 1,
    });
    return;
  }

  if (mark.type === 'area') {
    const w = (Number(g.w) || 0) * width;
    const h = (Number(g.h) || 0) * height;
    const x = (Number(g.x) || 0) * width;
    const top = (Number(g.y) || 0) * height;
    const y = height - top - h;
    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: colorRgb(mark.color),
      opacity: 0.2,
      borderColor: color,
      borderWidth: 1.5,
      borderOpacity: 1,
    });
    return;
  }

  if (mark.type === 'highlight') {
    const pts = Array.isArray(g.points) ? g.points : [];
    if (pts.length >= 2) {
      const thickness = Math.min(40, Math.max(4, Number(g.size) || 18)) * (height / 800);
      for (let i = 1; i < pts.length; i += 1) {
        const a = toPdfXY(pts[i - 1], width, height);
        const b = toPdfXY(pts[i], width, height);
        page.drawLine({
          start: { x: a.x, y: a.y },
          end: { x: b.x, y: b.y },
          thickness,
          color,
          opacity: 0.4,
          lineCap: 1,
        });
      }
      return;
    }
    const quads = Array.isArray(g.quads)
      ? g.quads
      : g.w != null
        ? [{ x: g.x, y: g.y, w: g.w, h: g.h }]
        : [];
    for (const q of quads) {
      const qw = (Number(q.w) || 0) * width;
      const qh = (Number(q.h) || 0) * height;
      const qx = (Number(q.x) || 0) * width;
      const top = (Number(q.y) || 0) * height;
      const qy = height - top - qh;
      page.drawRectangle({
        x: qx,
        y: qy,
        width: qw,
        height: qh,
        color,
        opacity: 0.35,
      });
    }
    return;
  }

  if (mark.type === 'strikeout') {
    const quads = Array.isArray(g.quads)
      ? g.quads
      : g.w != null
        ? [{ x: g.x, y: g.y, w: g.w, h: g.h }]
        : [];
    for (const q of quads) {
      const qw = (Number(q.w) || 0) * width;
      const qh = (Number(q.h) || 0) * height;
      const qx = (Number(q.x) || 0) * width;
      const top = (Number(q.y) || 0) * height;
      const qy = height - top - qh;
      const midY = qy + qh / 2;
      page.drawLine({
        start: { x: qx, y: midY },
        end: { x: qx + qw, y: midY },
        thickness: 2,
        color,
      });
    }
    return;
  }

  if (mark.type === 'draw') {
    const pts = Array.isArray(g.points) ? g.points : [];
    const thickness = Math.min(40, Math.max(1, Number(g.size) || 2)) * (height / 800);
    for (let i = 1; i < pts.length; i += 1) {
      const a = toPdfXY(pts[i - 1], width, height);
      const b = toPdfXY(pts[i], width, height);
      page.drawLine({
        start: { x: a.x, y: a.y },
        end: { x: b.x, y: b.y },
        thickness,
        color,
        lineCap: 1,
      });
    }
    return;
  }

  if (mark.type === 'freetext') {
    const { x, y } = toPdfXY(g, width, height);
    const size = Math.min(48, Math.max(8, Number(g.size) || 14));
    const text = String(mark.text || '').slice(0, 500);
    if (!text) return;
    page.drawText(text, {
      x,
      y: y - size,
      size,
      font,
      color,
      maxWidth: width * (Number(g.w) || 0.5),
    });
  }
}

async function buildAnnotatedPdf(user, sessionId, opts = {}) {
  const { session, asset } = await sessionService.loadSessionAsset(user, sessionId, opts);
  await permissions.assertCanReadAnnotations(user, session.fileAssetId, {
    submissionId: session.submissionId,
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });

  const sourceBuf = await ensurePdfBuffer(asset);
  const annotations = await annotationService.listAnnotations(user, sessionId, opts);

  const pdfDoc = await PDFDocument.load(sourceBuf, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pageCount = pdfDoc.getPageCount();

  for (const mark of annotations) {
    const pageIndex = Math.max(0, Math.min(pageCount - 1, (Number(mark.page) || 1) - 1));
    const page = pdfDoc.getPage(pageIndex);
    try {
      stampAnnotation(page, mark, font);
    } catch {
      /* best-effort stamp; skip malformed mark */
    }
  }

  const bytes = await pdfDoc.save();
  const baseName = String(session.originalName || 'document')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w.\- ]+/g, '_')
    .trim() || 'document';

  return {
    buffer: Buffer.from(bytes),
    filename: `${baseName}-annotated.pdf`,
    contentType: 'application/pdf',
  };
}

module.exports = {
  buildAnnotatedPdf,
  stampAnnotation,
  colorRgb,
};
