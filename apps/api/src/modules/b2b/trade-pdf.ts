import { createRequire } from 'node:module';
import { formatMoney } from '@vgtrade/shared-utils';
import PDFDocument from 'pdfkit';

const require = createRequire(import.meta.url);
/** DejaVu Sans covers Vietnamese diacritics (the PDF core fonts do not). */
const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

export const PAYMENT_TERM_LABELS: Record<string, string> = {
  TT_ADVANCE: '100% T/T in advance',
  TT_30_70: '30% T/T deposit, 70% before shipment',
  TT_50_50: '50% T/T deposit, 50% before shipment',
  LC_AT_SIGHT: 'Irrevocable L/C at sight',
  LC_USANCE_60: 'L/C 60 days',
  DP: 'Documents against payment (D/P)',
  OPEN_ACCOUNT_30: 'Open account, 30 days',
};

export interface TradePdfInput {
  title: string;
  number: string;
  issuedAt: string;
  seller: { name: string };
  buyer: { name: string; country?: string };
  reference?: string;
  currency: string;
  items: { description: string; quantity: number; unit: string; unitPriceMinor: number }[];
  extras: { label: string; amountMinor: number }[];
  totalMinor: number;
  terms: [string, string][];
  notes?: string;
  warnings?: string[];
}

/** Render a quotation or proforma invoice. Always watermarked as a training document. */
export function renderTradePdf(d: TradePdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: { Title: `${d.title} ${d.number}`, Producer: 'VGTrade' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('r', FONT).registerFont('b', FONT_BOLD);
    const money = (m: number) => formatMoney(m, d.currency, 'en-US');
    const W = doc.page.width - 96;

    // watermark
    doc
      .save()
      .rotate(-35, { origin: [300, 420] })
      .font('b')
      .fontSize(56)
      .fillColor('#e5e7eb')
      .text('TRAINING – SIMULATED', 40, 400, { width: 600, align: 'center' })
      .restore();
    doc.fillColor('#111827');

    doc
      .font('b')
      .fontSize(18)
      .text('VGTrade', 48, 48)
      .font('r')
      .fontSize(9)
      .fillColor('#6b7280')
      .text('Vietnam Global Trade Marketplace – training document, not a legal offer or invoice');
    doc.moveDown(1).fillColor('#111827').font('b').fontSize(16).text(`${d.title}  ${d.number}`);
    doc
      .font('r')
      .fontSize(10)
      .text(`Issued: ${d.issuedAt.slice(0, 10)}${d.reference ? `   ·   Ref: ${d.reference}` : ''}`);
    doc.moveDown(0.8);
    const y0 = doc.y;
    doc
      .font('b')
      .text('Seller', 48, y0)
      .font('r')
      .text(d.seller.name, 48, doc.y, { width: W / 2 - 10 });
    const ySeller = doc.y;
    doc
      .font('b')
      .text('Buyer', 48 + W / 2, y0)
      .font('r')
      .text(`${d.buyer.name}${d.buyer.country ? ` (${d.buyer.country})` : ''}`, 48 + W / 2, doc.y, {
        width: W / 2,
      });
    doc.x = 48;
    doc.y = Math.max(ySeller, doc.y) + 14;

    // items table
    const cols = [0, W * 0.5, W * 0.62, W * 0.8];
    const header = (y: number) => {
      doc.font('b').fontSize(9);
      ['Description', 'Qty', 'Unit price', 'Amount'].forEach((h, i) =>
        doc.text(h, 48 + cols[i]!, y, {
          width: (cols[i + 1] ?? W) - cols[i]! - 6,
          align: i === 0 ? 'left' : 'right',
        }),
      );
      doc
        .moveTo(48, y + 13)
        .lineTo(48 + W, y + 13)
        .strokeColor('#d1d5db')
        .stroke();
      return y + 18;
    };
    let y = header(doc.y);
    doc.font('r').fontSize(9);
    for (const it of d.items) {
      const h = doc.heightOfString(it.description, { width: cols[1]! - 6 });
      if (y + h > doc.page.height - 120) {
        doc.addPage();
        y = header(48);
        doc.font('r').fontSize(9);
      }
      doc.text(it.description, 48, y, { width: cols[1]! - 6 });
      doc.text(`${it.quantity.toLocaleString('en-US')} ${it.unit}`, 48 + cols[1]!, y, {
        width: cols[2]! - cols[1]! - 6,
        align: 'right',
      });
      doc.text(money(it.unitPriceMinor), 48 + cols[2]!, y, {
        width: cols[3]! - cols[2]! - 6,
        align: 'right',
      });
      doc.text(money(it.unitPriceMinor * it.quantity), 48 + cols[3]!, y, {
        width: W - cols[3]!,
        align: 'right',
      });
      y += Math.max(h, 12) + 6;
    }
    doc
      .moveTo(48, y)
      .lineTo(48 + W, y)
      .strokeColor('#d1d5db')
      .stroke();
    y += 6;
    for (const e of d.extras.filter((x) => x.amountMinor > 0)) {
      doc
        .text(e.label, 48 + cols[2]!, y, { width: cols[3]! - cols[2]! - 6, align: 'right' })
        .text(money(e.amountMinor), 48 + cols[3]!, y, { width: W - cols[3]!, align: 'right' });
      y += 14;
    }
    doc
      .font('b')
      .fontSize(11)
      .text(`Total (${d.currency})`, 48 + cols[1]!, y, {
        width: cols[3]! - cols[1]! - 6,
        align: 'right',
      })
      .text(money(d.totalMinor), 48 + cols[3]!, y, { width: W - cols[3]!, align: 'right' });
    doc.x = 48;
    doc.y = y + 26;

    doc.font('b').fontSize(10).text('Terms', 48);
    doc.font('r').fontSize(9);
    for (const [k, v] of d.terms) doc.text(`${k}: ${v}`, { width: W });
    if (d.notes) doc.moveDown(0.5).text(d.notes, { width: W });
    if (d.warnings?.length) {
      doc.moveDown(0.5).font('b').text('Incoterms® 2020 notes (guidance only)').font('r');
      for (const w of d.warnings) doc.text(`• ${w}`, { width: W });
    }
    doc
      .moveDown(1)
      .fontSize(8)
      .fillColor('#6b7280')
      .text(
        'Incoterms® is a trademark of the International Chamber of Commerce. Guidance shown is informational; the agreed contract prevails.',
        { width: W },
      );
    doc.end();
  });
}
