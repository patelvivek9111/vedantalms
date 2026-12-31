const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const dayText = require('../../utils/dayText');

const LOCALE_STRINGS = {
  en: {
    defaultTitle: 'Official Academic Transcript',
    unofficialTitle: 'Unofficial Academic Transcript',
    unofficialNote:
      'Unofficial record of current marks. Not a certified document. Grades may change until the term is finalized.',
    student: 'Student',
    email: 'Email',
    admission: 'Admission #',
    term: 'Term',
    issued: 'Issued',
    courses: 'Courses',
    code: 'Code',
    titleCol: 'Course',
    letter: 'Grade',
    percent: 'Percent',
    credits: 'Credits',
    gpa: 'GPA',
    totalCredits: 'Total credits (weighted)',
    legend: 'Grading scale legend',
    hash: 'Transcript hash',
    verify: 'Verify',
    noGrade: '—',
  },
  hi: {
    defaultTitle: 'Official Academic Transcript / आधिकारिक शैक्षणिक ट्रांसक्रिप्ट',
    unofficialTitle: 'Unofficial Academic Transcript / अनौपचारिक शैक्षणिक ट्रांसक्रिप्ट',
    unofficialNote:
      'Current marks only — not a certified document. / केवल वर्तमान अंक — प्रमाणित दस्तावेज़ नहीं।',
    student: 'Student / विद्यार्थी',
    email: 'Email / ईमेल',
    admission: 'Admission # / प्रवेश संख्या',
    term: 'Term / सत्र',
    issued: 'Issued / जारी तिथि',
    courses: 'Courses / पाठ्यक्रम',
    code: 'Code',
    titleCol: 'Course',
    letter: 'Grade',
    percent: '%',
    credits: 'Credits',
    gpa: 'GPA / जीपीए',
    totalCredits: 'Total credits / कुल क्रेडिट',
    legend: 'Grading scale / ग्रेडिंग स्केल',
    hash: 'Transcript hash',
    verify: 'Verify / सत्यापन',
    noGrade: '—',
  },
};

/** Draw label + value on one line without letting PDFKit advance the flow cursor oddly. */
function drawKeyedLine(doc, label, value, x, y, labelWidth, valueWidth) {
  doc.fontSize(10).fillColor('#64748b').text(`${label}`, x, y, {
    width: labelWidth,
    lineBreak: false,
    continued: false,
  });
  doc.fillColor('#0f172a').text(String(value || '—'), x + labelWidth, y, {
    width: valueWidth,
    lineBreak: false,
    continued: false,
  });
}

function formatPercent(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return `${Math.round(n * 10) / 10}%`;
}

/**
 * Render a transcript PDF buffer with a clear course table and optional QR.
 */
async function renderOfficialTranscriptPdf({
  student,
  term,
  year,
  courses,
  gpaSummary,
  transcriptHash,
  verifyUrl,
  template,
  kind = 'official',
}) {
  const locale = template?.locale === 'hi' ? 'hi' : 'en';
  const S = LOCALE_STRINGS[locale];
  const layout = template?.layoutConfig || {};
  const unofficial = kind === 'unofficial';
  const title = layout.title || (unofficial ? S.unofficialTitle : S.defaultTitle);
  const includes = new Set(template?.includes || ['gpa', 'credits', 'grading_scale_legend']);
  const showQr = !unofficial && layout.showQr !== false && Boolean(verifyUrl);

  let qrPng = null;
  if (showQr) {
    qrPng = await QRCode.toBuffer(verifyUrl, { type: 'png', width: 128, margin: 1 });
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 48 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    let y = doc.page.margins.top;

    doc.fontSize(18).fillColor('#0f172a').text(title, left, y, { width: pageWidth, align: 'center' });
    y = doc.y + 6;

    (layout.headerLines || []).forEach((line) => {
      doc.fontSize(10).fillColor('#475569').text(String(line), left, y, { width: pageWidth, align: 'center' });
      y = doc.y + 2;
    });

    if (unofficial) {
      y += 8;
      const noteHeight = 34;
      doc.save();
      doc.roundedRect(left, y, pageWidth, noteHeight, 4).fill('#fff7ed');
      doc.restore();
      doc
        .fillColor('#9a3412')
        .fontSize(9)
        .text(S.unofficialNote, left + 10, y + 8, { width: pageWidth - 20, height: noteHeight - 12 });
      y += noteHeight + 12;
    } else {
      y += 10;
    }

    const infoLines = [
      [S.student, `${student.firstName || ''} ${student.lastName || ''}`.trim() || '—'],
      [S.email, student.email || '—'],
      [S.admission, student.studentProfile?.admissionNumber || '—'],
      [S.term, `${term} ${year}`],
      [S.issued, dayText(new Date())],
    ];
    const lineGap = 18;
    const infoPad = 12;
    const infoHeight = infoPad * 2 + infoLines.length * lineGap - 4;
    doc.save();
    doc.roundedRect(left, y, pageWidth, infoHeight, 4).stroke('#cbd5e1');
    doc.restore();

    let infoY = y + infoPad;
    const labelW = 100;
    for (const [label, value] of infoLines) {
      drawKeyedLine(doc, label, value, left + 12, infoY, labelW, pageWidth - labelW - 28);
      infoY += lineGap;
    }
    y += infoHeight + 18;

    doc.fontSize(12).fillColor('#0f172a').text(S.courses, left, y, { width: pageWidth, continued: false });
    y = doc.y + 8;

    const col = {
      code: { x: left, w: 110 },
      title: { x: left + 110, w: 220 },
      letter: { x: left + 330, w: 48 },
      percent: { x: left + 378, w: 58 },
      credits: { x: left + 436, w: pageWidth - 436 },
    };

    doc.save();
    doc.rect(left, y, pageWidth, 22).fill('#f1f5f9');
    doc.restore();
    doc.fontSize(9).fillColor('#334155');
    doc.text(S.code, col.code.x + 6, y + 6, { width: col.code.w - 8, lineBreak: false });
    doc.text(S.titleCol, col.title.x + 2, y + 6, { width: col.title.w - 4, lineBreak: false });
    doc.text(S.letter, col.letter.x, y + 6, { width: col.letter.w, align: 'center', lineBreak: false });
    doc.text(S.percent, col.percent.x, y + 6, { width: col.percent.w, align: 'center', lineBreak: false });
    if (includes.has('credits')) {
      doc.text(S.credits, col.credits.x, y + 6, { width: col.credits.w - 4, align: 'right', lineBreak: false });
    }
    y += 24;

    const rows = Array.isArray(courses) ? courses : [];
    if (!rows.length) {
      doc.fontSize(9).fillColor('#64748b').text('No courses for this term.', left + 4, y);
      y += 20;
    }

    rows.forEach((c, i) => {
      const hasLetter = Boolean(c.letterGrade);
      const pctText = formatPercent(c.finalPercent);
      const letter = hasLetter ? c.letterGrade : S.noGrade;
      const pct = pctText || S.noGrade;
      const credits = c.creditHours != null ? String(c.creditHours) : S.noGrade;
      const titleText = c.title || '—';
      const code = c.courseCode || '—';

      doc.fontSize(9);
      const titleHeight = Math.max(
        12,
        doc.heightOfString(titleText, { width: col.title.w - 4 })
      );
      const codeHeight = Math.max(12, doc.heightOfString(code, { width: col.code.w - 8 }));
      const rowHeight = Math.max(22, Math.max(titleHeight, codeHeight) + 10);

      if (y + rowHeight > doc.page.height - 100) {
        doc.addPage();
        y = doc.page.margins.top;
      }

      if (i % 2 === 1) {
        doc.save();
        doc.rect(left, y, pageWidth, rowHeight).fill('#f8fafc');
        doc.restore();
      }

      const textY = y + 5;
      doc.fillColor('#0f172a');
      doc.text(code, col.code.x + 6, textY, { width: col.code.w - 8 });
      doc.text(titleText, col.title.x + 2, textY, { width: col.title.w - 4 });
      doc.text(letter, col.letter.x, textY, { width: col.letter.w, align: 'center' });
      doc.text(pct, col.percent.x, textY, { width: col.percent.w, align: 'center' });
      if (includes.has('credits')) {
        doc.text(credits, col.credits.x, textY, { width: col.credits.w - 4, align: 'right' });
      }
      y += rowHeight;
    });

    y += 10;
    doc
      .moveTo(left, y)
      .lineTo(left + pageWidth, y)
      .strokeColor('#e2e8f0')
      .stroke();
    y += 12;

    if (includes.has('gpa') && gpaSummary) {
      const gpaLabel =
        gpaSummary.courseCount > 0
          ? `${S.gpa} (${gpaSummary.scaleLabel}): ${gpaSummary.gpa}`
          : `${S.gpa} (${gpaSummary.scaleLabel}): —`;
      doc.fontSize(11).fillColor('#0f172a').text(gpaLabel, left, y, { width: pageWidth });
      y = doc.y + 4;
      if (includes.has('credits')) {
        doc
          .fontSize(10)
          .fillColor('#475569')
          .text(`${S.totalCredits}: ${gpaSummary.totalCredits}`, left, y, { width: pageWidth });
        y = doc.y + 8;
      }
    }

    if (includes.has('grading_scale_legend') && gpaSummary?.legend?.length) {
      doc.fontSize(10).fillColor('#0f172a').text(S.legend, left, y, { width: pageWidth });
      y = doc.y + 4;
      doc
        .fontSize(8)
        .fillColor('#64748b')
        .text(gpaSummary.legend.map((e) => `${e.letter}=${e.points}`).join('   '), left, y, {
          width: pageWidth,
        });
      y = doc.y + 10;
    }

    if (!unofficial && transcriptHash) {
      doc.fontSize(8).fillColor('#94a3b8').text(`${S.hash}: ${transcriptHash}`, left, y, {
        width: pageWidth - (qrPng ? 100 : 0),
      });
      y = doc.y + 4;
    }
    if (verifyUrl) {
      doc.fontSize(8).fillColor('#94a3b8').text(`${S.verify}: ${verifyUrl}`, left, y, {
        width: pageWidth - (qrPng ? 100 : 0),
      });
    }
    if (qrPng) {
      doc.image(qrPng, left + pageWidth - 88, y - 4, { width: 80 });
    }

    y = Math.max(doc.y, y) + 16;
    (layout.footerLines || []).forEach((line) => {
      doc.fontSize(8).fillColor('#94a3b8').text(String(line), left, y, { width: pageWidth });
      y = doc.y + 2;
    });

    doc.end();
  });
}

module.exports = { renderOfficialTranscriptPdf, LOCALE_STRINGS };
