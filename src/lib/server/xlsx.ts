import "server-only";
import { deflateRawSync } from "node:zlib";

/**
 * Small .xlsx writer: several sheets, real numbers, real dates, frozen bold headers, column
 * widths and filters. Enough for reports without adding a dependency.
 */
export type XCell = string | number | null | undefined | { date: string; format: "month" | "day" } | { pct: number | null } | { text: string; bold: true };
export type XSheet = { name: string; rows: XCell[][]; /** Index of the header row; rows above are titles. */ headerRow?: number; widths?: number[]; filter?: boolean };

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
/** Excel serial of a yyyy-mm-dd date. */
const serial = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000) + 25569;

// cellXfs indexes: 0 default, 1 bold header, 2 MMM-YYYY, 3 dd-MMM-yyyy, 4 0.0%, 5 title, 6 header MMM-YYYY, 7 one decimal
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="mmm\\-yyyy"/><numFmt numFmtId="165" formatCode="dd\\-mmm\\-yyyy"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF7"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="8"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf numFmtId="164" fontId="1" fillId="2" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf numFmtId="2" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function cellXml(v: XCell, ref: string, header: boolean): string {
  if (v === null || v === undefined || v === "") return header ? `<c r="${ref}" s="1"/>` : "";
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${header ? ' s="1"' : ""}><v>${v}</v></c>` : "";
  if (typeof v === "object") {
    if ("date" in v) return `<c r="${ref}" s="${header ? 6 : v.format === "month" ? 2 : 3}"><v>${serial(v.date)}</v></c>`;
    if ("pct" in v) return v.pct === null ? "" : `<c r="${ref}" s="4"><v>${v.pct / 100}</v></c>`;
    return `<c r="${ref}" s="5" t="inlineStr"><is><t>${esc(v.text)}</t></is></c>`;
  }
  return `<c r="${ref}"${header ? ' s="1"' : ""} t="inlineStr"><is><t xml:space="preserve">${esc(v.slice(0, 32_000))}</t></is></c>`;
}

function sheetXml(s: XSheet): string {
  const h = s.headerRow ?? 0;
  const cols = Math.max(1, ...s.rows.map((r) => r.length));
  const width = (i: number) => s.widths?.[i] ?? Math.min(60, Math.max(10, ...s.rows.slice(h, h + 200).map((r) => { const v = r[i]; return typeof v === "string" ? v.length + 2 : 11; })));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${h + 1}" topLeftCell="A${h + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${Array.from({ length: cols }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(i)}" customWidth="1"/>`).join("")}</cols><sheetData>${s.rows
    .map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cellXml(v, `${col(x)}${y + 1}`, y === h)).join("")}</row>`)
    .join("")}</sheetData>${s.filter !== false && s.rows.length > h + 1 ? `<autoFilter ref="A${h + 1}:${col(cols - 1)}${s.rows.length}"/>` : ""}</worksheet>`;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files: Array<[string, string]>): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text, "utf8"), data = deflateRawSync(raw), n = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8); head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); head.copy(cen, 6, 4, 30); cen.writeUInt32LE(offset, 42);
    parts.push(head, n, data); central.push(cen, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

export function buildXlsx(sheets: XSheet[]): Buffer {
  const used = new Set<string>();
  const names = sheets.map((s, i) => { let n = s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || `Sheet ${i + 1}`; while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i + 1}`; used.add(n.toLowerCase()); return n; });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", P = "http://schemas.openxmlformats.org/package/2006";
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="${P}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
