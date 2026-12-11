const PDFDocument = require('pdfkit');

// ─── Layout constants ────────────────────────────────────────────────────────
const W  = 612;
const M  = 40;
const CW = W - 2 * M;   // 532

// ITEMS col widened to 140 (was 108) to prevent long labels from clipping.
// DESCRIPTION shrunk by 32 to compensate. Sum: 140+166+45+90+91 = 532.
const COLS    = [140, 166, 45, 90, 91];
const HEADERS = ['ITEMS', 'DESCRIPTION', 'QTY', 'PRICE', 'AMOUNT'];

// ─── Colors ──────────────────────────────────────────────────────────────────
const NAVY  = '#0f2d5e';
const BLUE  = '#1565c0';
const ACC   = '#2563eb';
const LBLUE = '#dbeafe';
const MUTED = '#64748b';
const DARK  = '#0f172a';
const GLT   = '#f8fafc';
const GMED  = '#e2e8f0';

const money = n =>
  '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ─── PDF generation ───────────────────────────────────────────────────────────
// data: { profile, logo?, invoiceNum, date, amountCents, billTo, address, city,
//         rows: [{ label, description, qty, priceCents, amountCents }], notes }
function buildPDF(data) {
  return new Promise((resolve, reject) => {
    const doc    = new PDFDocument({ margin: 0, size: 'LETTER' });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end',  () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let y = 0;

    // ── Top accent line ──────────────────────────────────────────────────────
    doc.rect(0, y, W, 4).fill(ACC);
    y += 4;

    // ── Navy header ──────────────────────────────────────────────────────────
    const HDR_H = 96;
    doc.rect(0, y, W, HDR_H).fill(NAVY);

    const p = data.profile || {};
    let tx = M;
    if (data.logo) {
      try { doc.image(data.logo, M, y + 14, { fit: [64, 64] }); tx = M + 76; } catch (e) { /* unreadable logo: skip it */ }
    }
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(13)
       .text(p.businessName || '', tx, y + 16, { lineBreak: false });
    doc.fillColor('#93c5fd').font('Helvetica').fontSize(10);
    const headerLines = [p.ownerName, [p.addressLine, p.cityLine].filter(Boolean).join(' · '), p.phone].filter(Boolean);
    headerLines.slice(0, 3).forEach((t, i) => doc.text(t, tx, y + 34 + i * 13, { lineBreak: false }));

    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22)
       .text('INVOICE', M, y + 12, { width: CW, align: 'right', lineBreak: false });

    doc.fillColor('#60a5fa').font('Helvetica-Bold').fontSize(8)
       .text('INVOICE #', M, y + 48, { width: CW - 72, align: 'right', lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11)
       .text(data.invoiceNum, W - M - 68, y + 46, { width: 68, align: 'right', lineBreak: false });

    doc.fillColor('#60a5fa').font('Helvetica-Bold').fontSize(8)
       .text('DATE', M, y + 64, { width: CW - 72, align: 'right', lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica').fontSize(10)
       .text(data.date, W - M - 68, y + 62, { width: 68, align: 'right', lineBreak: false });

    y += HDR_H;

    // ── Blue amount banner ───────────────────────────────────────────────────
    const BNR_H = 52;
    doc.rect(0, y, W, BNR_H).fill(BLUE);
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(8)
       .text('AMOUNT DUE', M, y + 10, { lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(24)
       .text(money(data.amountCents / 100), M, y + 20, { lineBreak: false });
    y += BNR_H;

    // ── Bill To / Job Site boxes ─────────────────────────────────────────────
    const BX_Y = y + 12;
    const BX_H = 64;
    const BX_W = (CW - 10) / 2;

    doc.rect(M, BX_Y, BX_W, BX_H).fillAndStroke(GLT, GMED);
    doc.fillColor(ACC).font('Helvetica-Bold').fontSize(8)
       .text('BILL TO', M + 10, BX_Y + 10, { lineBreak: false });
    doc.fillColor(DARK).font('Helvetica-Bold').fontSize(11)
       .text(data.billTo || '', M + 10, BX_Y + 24, { width: BX_W - 20, lineBreak: false });

    const BX2 = M + BX_W + 10;
    doc.rect(BX2, BX_Y, BX_W, BX_H).fillAndStroke(GLT, GMED);
    doc.fillColor(ACC).font('Helvetica-Bold').fontSize(8)
       .text('JOB SITE', BX2 + 10, BX_Y + 10, { lineBreak: false });
    doc.fillColor(DARK).font('Helvetica-Bold').fontSize(11)
       .text(data.address || '', BX2 + 10, BX_Y + 24, { width: BX_W - 20, lineBreak: false });
    if (data.city) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(9)
         .text(data.city, BX2 + 10, BX_Y + 40, { width: BX_W - 20, lineBreak: false });
    }

    y = BX_Y + BX_H + 14;

    // ── Line items table ─────────────────────────────────────────────────────
    const TBL_HDR_H   = 22;
    const ROW_H       = 22;
    const ROWS_BOTTOM = 700;  // last point a row may reach before a new page

    // Header row (drawn again at the top of any continuation page)
    const drawTableHeader = () => {
      doc.rect(M, y, CW, TBL_HDR_H).fill(NAVY);
      let cx = M;
      HEADERS.forEach((h, i) => {
        const align = i >= 2 ? 'right' : 'left';
        doc.fillColor('#94a3b8').font('Helvetica-Bold').fontSize(8)
           .text(h, cx + 5, y + 7, { width: COLS[i] - 10, align, lineBreak: false });
        cx += COLS[i];
      });
      y += TBL_HDR_H;
    };
    // Long invoices continue on a new page instead of running into the footer.
    const newPage = () => {
      doc.rect(0, 788, W, 4).fill(ACC);
      doc.addPage();
      doc.rect(0, 0, W, 4).fill(ACC);
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9)
         .text(`Invoice ${data.invoiceNum} (continued)`, M, 18, { lineBreak: false });
      y = 40;
    };
    drawTableHeader();

    // Data rows
    const items = Array.isArray(data.rows) ? data.rows : [];
    if (items.length === 0) {
      doc.rect(M, y, CW, ROW_H).fill('#ffffff');
      doc.fillColor(MUTED).font('Helvetica').fontSize(10)
         .text('No line items', M, y + 6, { width: CW, align: 'center', lineBreak: false });
      y += ROW_H;
    } else {
      items.forEach((item, idx) => {
        const cells = [
          item.label || '',
          item.description || '',
          String(item.qty ?? ''),
          money((item.priceCents || 0) / 100),
          money((item.amountCents || 0) / 100),
        ];

        // A description too long for one line wraps and the row grows to fit.
        // Single-line rows keep the standard height.
        doc.font('Helvetica').fontSize(9);
        const lineH   = doc.currentLineHeight();
        const descH   = doc.heightOfString(cells[1], { width: COLS[1] - 10 });
        const lines   = Math.max(1, Math.round(descH / lineH));
        const rowH    = ROW_H + (lines - 1) * lineH;

        if (y + rowH > ROWS_BOTTOM) { newPage(); drawTableHeader(); }

        const bg = idx % 2 === 0 ? '#ffffff' : '#f0f7ff';
        doc.rect(M, y, CW, rowH).fill(bg);

        let cx2 = M;
        cells.forEach((val, i) => {
          const align = i >= 2 ? 'right' : 'left';
          const color  = (i === 0 || i === 4) ? DARK  : MUTED;
          const font   = (i === 0 || i === 4) ? 'Helvetica-Bold' : 'Helvetica';

          // Shrink-to-fit for ITEMS column only — never wrap, never grow row height
          let cellSize = 9;
          if (i === 0) {
            const maxW = COLS[0] - 10;
            let sz = 9;
            while (sz > 7 && doc.font('Helvetica-Bold').fontSize(sz).widthOfString(val) > maxW) {
              sz--;
            }
            cellSize = sz;
          }

          doc.fillColor(color).font(font).fontSize(cellSize)
             .text(val, cx2 + 5, y + 7, i === 1
               ? { width: COLS[i] - 10, align }
               : { width: COLS[i] - 10, align, lineBreak: false });
          cx2 += COLS[i];
        });

        doc.strokeColor(GMED).lineWidth(0.5)
           .moveTo(M, y + rowH).lineTo(M + CW, y + rowH).stroke();
        y += rowH;
      });
    }

    // ── Notes ────────────────────────────────────────────────────────────────
    if (data.notes) {
      doc.font('Helvetica').fontSize(9);
      if (y + 16 + doc.heightOfString('NOTES: ' + data.notes, { width: CW }) > 680) newPage();
      y += 8;
      doc.strokeColor(GMED).lineWidth(0.5)
         .moveTo(M, y).lineTo(M + CW, y).stroke();
      y += 8;
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9)
         .text('NOTES: ', M, y, { continued: true, width: CW });
      doc.font('Helvetica').text(data.notes);
      y = doc.y + 8;
    }

    // ── Total Due box ────────────────────────────────────────────────────────
    if (y + 12 + 34 + 16 > 716) newPage();
    y += 12;
    const TOT_W = 220;
    const TOT_H = 34;
    const TOT_X = M + CW - TOT_W;
    doc.rect(TOT_X, y, TOT_W, TOT_H).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11)
       .text('TOTAL DUE', TOT_X + 12, y + 10, { lineBreak: false });
    doc.fillColor(LBLUE).font('Helvetica-Bold').fontSize(14)
       .text(money(data.amountCents / 100), TOT_X + 12, y + 8, { width: TOT_W - 24, align: 'right', lineBreak: false });
    y += TOT_H + 16;

    // ── Footer ───────────────────────────────────────────────────────────────
    const FOOT_Y = Math.max(y + 10, 726);
    doc.strokeColor(LBLUE).lineWidth(2)
       .moveTo(M, FOOT_Y).lineTo(M + CW, FOOT_Y).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(9)
       .text(p.footer || '', M, FOOT_Y + 10, { lineBreak: false });
    doc.text([p.email, p.businessName, p.cityLine].filter(Boolean).join(' · '), M, FOOT_Y + 22, { lineBreak: false });

    // ── Bottom accent line ───────────────────────────────────────────────────
    doc.rect(0, 788, W, 4).fill(ACC);

    doc.end();
  });
}

module.exports = { buildPDF };
