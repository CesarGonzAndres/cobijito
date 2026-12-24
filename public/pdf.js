// A tiny one-page PDF writer (no libraries, no build step): standard Helvetica fonts, text, lines, rectangles, polylines and dots.
// Coordinates are in points with the origin at the TOP-left, which is how a page is laid out. Text is Latin-1 / WinAnsi, which covers
// Spanish, English and Portuguese. The result is a Uint8Array ready for a Blob / the share sheet.

// Helvetica advance widths (1/1000 em) for ASCII 32..126, used to measure and right-align text.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BASE = { 'ñ': 'n', 'Ñ': 'N', 'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ü': 'u', 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'ã': 'a', 'õ': 'o', 'â': 'a', 'ê': 'e', 'ô': 'o', 'ç': 'c', 'à': 'a', 'Ã': 'A', 'Õ': 'O', 'Ç': 'C' };
const WIN = { '–': 0x96, '—': 0x97, '•': 0x95, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '€': 0x80 };
const code = (ch) => { const c = ch.charCodeAt(0); return c < 256 ? c : WIN[ch] ?? 63; }; // anything outside WinAnsi becomes '?'

export function textWidth(s, size, bold) {
  let w = 0;
  for (const ch of String(s)) { const c = ch.charCodeAt(0); const b = BASE[ch] ? BASE[ch].charCodeAt(0) : c; w += b >= 32 && b <= 126 ? W[b - 32] : 556; }
  return (w * size * (bold ? 1.06 : 1)) / 1000;
}
const esc = (s) => { let o = ''; for (const ch of String(s)) { const c = code(ch); o += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 32 ? ' ' : c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c); } return o; };
const rgb = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' '); };
const f = (n) => (Math.round(n * 100) / 100).toString();

export function createPage(width, height, info = {}) {
  const ops = [];
  const Y = (y) => height - y;
  const page = {
    width, height,
    text(x, y, str, { size = 10, bold = false, color = '#222222', align = 'left' } = {}) { // y = baseline
      const w = textWidth(str, size, bold);
      const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${f(size)} Tf ${rgb(color)} rg ${f(px)} ${f(Y(y))} Td (${esc(str)}) Tj ET`);
    },
    line(x1, y1, x2, y2, { color = '#999999', width: lw = 0.6, dash } = {}) {
      ops.push(`${rgb(color)} RG ${f(lw)} w ${dash ? `[${dash.join(' ')}] 0 d` : '[] 0 d'} ${f(x1)} ${f(Y(y1))} m ${f(x2)} ${f(Y(y2))} l S`);
    },
    rect(x, y, w, h, { fill, stroke, lineWidth = 0.6 } = {}) {
      const op = fill && stroke ? 'B' : fill ? 'f' : 'S';
      ops.push(`${fill ? rgb(fill) + ' rg ' : ''}${stroke ? rgb(stroke) + ' RG ' + f(lineWidth) + ' w ' : ''}${f(x)} ${f(Y(y + h))} ${f(w)} ${f(h)} re ${op}`);
    },
    poly(pts, { color = '#555555', width: lw = 1 } = {}) {
      if (pts.length < 2) return;
      ops.push(`${rgb(color)} RG ${f(lw)} w [] 0 d 1 J 1 j ${pts.map(([x, y], i) => `${f(x)} ${f(Y(y))} ${i ? 'l' : 'm'}`).join(' ')} S`);
    },
    dot(x, y, r, color = '#000000') {
      const k = 0.5523 * r, cy = Y(y);
      ops.push(`${rgb(color)} rg ${f(x + r)} ${f(cy)} m ${f(x + r)} ${f(cy + k)} ${f(x + k)} ${f(cy + r)} ${f(x)} ${f(cy + r)} c ${f(x - k)} ${f(cy + r)} ${f(x - r)} ${f(cy + k)} ${f(x - r)} ${f(cy)} c ${f(x - r)} ${f(cy - k)} ${f(x - k)} ${f(cy - r)} ${f(x)} ${f(cy - r)} c ${f(x + k)} ${f(cy - r)} ${f(x + r)} ${f(cy - k)} ${f(x + r)} ${f(cy)} c f`);
    },
    bytes() {
      const content = ops.join('\n');
      const objs = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(width)} ${f(height)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        `<< /Title (${esc(info.title || '')}) /Producer (Cobijito) >>`,
      ];
      let out = '%PDF-1.4\n'; const offs = [];
      objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
      out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      const u = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255;
      return u;
    },
  };
  return page;
}
