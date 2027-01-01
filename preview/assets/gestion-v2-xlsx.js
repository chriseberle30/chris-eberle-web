/* Gestion30 · Arma un archivo de Excel (.xlsx) sin librerías externas.
   sheets: [{ name, widths, rows: [[celda, ...]] }]. Celda: texto, número, Date o { v, bold }. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.G30Xlsx = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const xml = (value) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
  const column = (i) => { let name = ""; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name; return name; };
  const serial = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 86400000 + 25569;
  function cell(raw, ref) {
    const styled = raw && typeof raw === "object" && !(raw instanceof Date); const value = styled ? raw.v : raw; const bold = styled && raw.bold ? 1 : 0;
    if (value == null || value === "") return "";
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : `<c r="${ref}" s="4"><v>${serial(value)}</v></c>`;
    if (typeof value === "number") return Number.isFinite(value) ? `<c r="${ref}" s="${2 + bold}"><v>${value}</v></c>` : "";
    return `<c r="${ref}" s="${bold}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`; // siempre texto: nunca se ejecuta como fórmula
  }
  function sheetXml(sheet) {
    const cols = (sheet.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${sheet.rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cell(value, column(c) + (r + 1))).join("")}</row>`).join("")}</sheetData></worksheet>`;
  }
  const safeName = (name) => xml(String(name).replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  function files(sheets) {
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', pkg = "http://schemas.openxmlformats.org/package/2006", office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", mime = "application/vnd.openxmlformats-officedocument.spreadsheetml";
    return [
      ["[Content_Types].xml", `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${mime}.worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.map((s, i) => `<sheet name="${safeName(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${office}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `${head}<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet)]),
    ];
  }
  // ZIP sin comprimir: alcanza para estos tamaños y lo abre cualquier planilla.
  function build(sheets) {
    const encode = new TextEncoder(), parts = [], central = []; let offset = 0;
    const header = (size) => { const view = new DataView(new ArrayBuffer(size)); return view; };
    files(sheets).forEach(([name, text]) => {
      const path = encode.encode(name), body = encode.encode(text), crc = crc32(body);
      const common = (view, at) => { view.setUint16(at, 20, true); view.setUint16(at + 2, 0x0800, true); view.setUint16(at + 4, 0, true); view.setUint16(at + 6, 0, true); view.setUint16(at + 8, 0x21, true); view.setUint32(at + 10, crc, true); view.setUint32(at + 14, body.length, true); view.setUint32(at + 18, body.length, true); view.setUint16(at + 22, path.length, true); };
      const local = header(30); local.setUint32(0, 0x04034b50, true); common(local, 4);
      const entry = header(46); entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); common(entry, 6); entry.setUint32(42, offset, true);
      parts.push(new Uint8Array(local.buffer), path, body); central.push(new Uint8Array(entry.buffer), path); offset += 30 + path.length + body.length;
    });
    const size = central.reduce((sum, x) => sum + x.length, 0), count = central.length / 2, end = header(22);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((sum, x) => sum + x.length, 0)); let at = 0;
    all.forEach((x) => { out.set(x, at); at += x.length; });
    return out;
  }
  return { build };
});
