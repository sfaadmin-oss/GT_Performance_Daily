/* Lightweight Office Open XML (.xlsx) Workbook Builder with Cell Styling & Multi-Sheet Support
 * Generates standards-compliant .xlsx ZIP archives directly in Browser or Node (zero external deps).
 */
(function (root) {
  'use strict';

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  function utf8(str) {
    if (encoder) return encoder.encode(str);
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'utf8'));
    throw new Error('UTF-8 encoder unavailable');
  }

  function createZip(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0xf) << 5) | (now.getDate() & 0x1f);

    for (const entry of entries) {
      const nameBytes = utf8(entry.name);
      const dataBytes = typeof entry.data === 'string' ? utf8(entry.data) : entry.data;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // STORE (no compression)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, dataBytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + dataBytes.length;
    }

    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function xmlEsc(v) {
    return String(v == null ? '' : v)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx) {
    let n = idx + 1, s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function sanitizeSheetName(name, fallback) {
    const clean = String(name || fallback || 'Sheet').replace(/[\[\]\:\*\?\/\\]/g, ' ').trim();
    return (clean || 'Sheet').slice(0, 31);
  }

  /* Named Cell Styles (styleId indices in cellXfs):
   *  0: Default body (Calibri 10, black, border)
   *  1: Banner Dark Navy (Calibri 12 bold white, #1E293B fill)
   *  2: Banner Purple (Calibri 12 bold white, #4C1D95 fill)
   *  3: Table Header Dark Slate (Calibri 10 bold white, #0F172A fill, centered wrap)
   *  4: Table Header Purple (Calibri 10 bold white, #5B21B6 fill, centered wrap)
   *  5: Subtitle / Period Bar (Calibri 10 bold slate #334155, #F1F5F9 fill)
   *  6: Zebra Even Row (#FFFFFF, #0F172A, thin border)
   *  7: Zebra Odd Row (#F8FAFC, #0F172A, thin border)
   *  8: Badge YES / Active / None (bold #15803D, #DCFCE7 green fill, centered)
   *  9: Badge NO / Inactive / High-Missing (bold #B91C1C, #FEE2E2 red fill, centered)
   * 10: Badge Warning / Partial Missing (bold #92400E, #FEF3C7 amber fill, centered)
   * 11: Neutral Pill / Info (#1E40AF, #DBEAFE blue fill, centered)
   * 12: Currency Positive (bold #15803D, #F0FDF4 light green, INR format)
   * 13: Currency Neutral / Zero (#64748B, #FFFFFF, INR format)
   * 14: Currency Purple Positive (bold #5B21B6, #F5F3FF light violet, INR format)
   * 15: Summary Key Label (bold #1E293B, #EFF6FF soft blue)
   * 16: Summary Highlight Value (bold #0F172A, #F8FAFC)
   * 17: Integer Metric Positive (bold #1E40AF, #EFF6FF, centered #,##0)
   * 18: Integer Metric Zero (#94A3B8, #FFFFFF, centered #,##0)
   * 19: Text Left Alert Red (#991B1B, #FEE2E2)
   * 20: Text Left Warn Amber (#92400E, #FEF3C7)
   * 21: Text Left Good Green (bold #166534, #DCFCE7)
   */
  const STYLES = {
    DEFAULT: 0,
    BANNER_NAVY: 1,
    BANNER_PURPLE: 2,
    HEADER_DARK: 3,
    HEADER_PURPLE: 4,
    SUBTITLE: 5,
    ROW_EVEN: 6,
    ROW_ODD: 7,
    YES_GREEN: 8,
    NO_RED: 9,
    WARN_AMBER: 10,
    INFO_BLUE: 11,
    INR_GREEN: 12,
    INR_ZERO: 13,
    INR_PURPLE: 14,
    SUMMARY_LABEL: 15,
    SUMMARY_VAL: 16,
    INT_POS: 17,
    INT_ZERO: 18,
    LEFT_RED: 19,
    LEFT_AMBER: 20,
    LEFT_GREEN: 21
  };

  // Exact 'Dec 26' Sales Report sample styles (indices 22+)
  const OB_STYLES = {
    HDR_NAVY: 22,
    HDR_NAVY_LEFT: 23,
    HDR_DATE: 24,
    SEC_TITLE: 25,
    WEST_C: 26,
    WEST_L: 27,
    WEST_R_NUM: 28,
    WEST_R_BOLD: 29,
    WEST_PCT: 30,
    WEST_BOLD_C: 31,
    WEST_BOLD_NUM: 32,
    WEST_BOLD_PCT: 33,
    WEST_NUM2: 34,
    EAST_C: 35,
    EAST_L: 36,
    EAST_R_NUM: 37,
    EAST_TOTAL_BOLD: 38,
    EAST_PCT: 39,
    EAST_BOLD_C: 40,
    EAST_BOLD_NUM: 41,
    EAST_BOLD_PCT: 42,
    EAST_NUM2: 78,
    SOUTH_C: 43,
    SOUTH_L: 44,
    SOUTH_R_NUM: 45,
    SOUTH_R_BOLD: 46,
    SOUTH_PCT: 47,
    SOUTH_SUM_C: 48,
    SOUTH_SUM_L: 49,
    SOUTH_SUM_NUM: 50,
    SOUTH_SUM_BOLD_NUM: 51,
    SOUTH_SUM_PCT: 52,
    SOUTH_SUM_BOLD_C: 53,
    SOUTH_SUM_BOLD_PCT: 54,
    SOUTH_SUM_NUM2: 55,
    NORTH_C: 56,
    NORTH_L: 57,
    NORTH_R_NUM: 58,
    NORTH_R_BOLD: 59,
    NORTH_PCT: 60,
    NORTH_BOLD_C: 61,
    NORTH_BOLD_NUM: 62,
    NORTH_BOLD_PCT: 63,
    NORTH_NUM2: 79,
    MAIN_TOT_LABEL: 64,
    MAIN_TOT_NUM: 65,
    MAIN_TOT_PCT: 66,
    GRAND_LABEL: 67,
    GRAND_NUM: 68,
    GRAND_PCT: 69,
    RIGHT_TOT_LABEL: 70,
    RIGHT_TOT_NUM: 71,
    RIGHT_TOT_PCT: 72,
    ZONE_MERGED_WEST: 73,
    ZONE_MERGED_EAST: 74,
    ZONE_MERGED_SOUTH: 75,
    ZONE_MERGED_NORTH: 76,
    EAST_ASM_MERGED: 77
  };

  function buildStylesXml() {
    // NumFmts: id 164 = ₹#,##0 ; id 165 = #,##0 ; id 166 = 0.0% ; id 167 = 0.00
    const numFmts = `
    <numFmts count="4">
      <numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0"/>
      <numFmt numFmtId="165" formatCode="#,##0"/>
      <numFmt numFmtId="166" formatCode="0.0%"/>
      <numFmt numFmtId="167" formatCode="0.00"/>
    </numFmts>`;

    const fonts = [
      { sz: 10, color: 'FF0F172A', bold: false, name: 'Calibri' }, // 0: body
      { sz: 12, color: 'FFFFFFFF', bold: true, name: 'Calibri' },  // 1: banner white 12
      { sz: 10, color: 'FFFFFFFF', bold: true, name: 'Calibri' },  // 2: header white 10
      { sz: 10, color: 'FF334155', bold: true, name: 'Calibri' },  // 3: subtitle slate
      { sz: 10, color: 'FF15803D', bold: true, name: 'Calibri' },  // 4: green bold
      { sz: 10, color: 'FFB91C1C', bold: true, name: 'Calibri' },  // 5: red bold
      { sz: 10, color: 'FF92400E', bold: true, name: 'Calibri' },  // 6: amber bold
      { sz: 10, color: 'FF1E40AF', bold: true, name: 'Calibri' },  // 7: blue bold
      { sz: 10, color: 'FF64748B', bold: false, name: 'Calibri' }, // 8: muted
      { sz: 10, color: 'FF5B21B6', bold: true, name: 'Calibri' },  // 9: purple bold
      { sz: 10, color: 'FF1E293B', bold: true, name: 'Calibri' },  // 10: summary bold
      // Arial Order Book fonts (11..16)
      { sz: 9, color: 'FF000000', bold: false, name: 'Arial' },    // 11: Arial 9 regular black
      { sz: 9, color: 'FF000000', bold: true, name: 'Arial' },     // 12: Arial 9 bold black
      { sz: 9, color: 'FFFFFFFF', bold: true, name: 'Arial' },     // 13: Arial 9 bold white
      { sz: 8, color: 'FFFFFFFF', bold: true, name: 'Arial' },     // 14: Arial 8 bold white (date hdr)
      { sz: 9, color: 'FF1F3864', bold: true, name: 'Arial' },     // 15: Arial 9 bold navy
      { sz: 11, color: 'FF1F3864', bold: true, name: 'Arial' }     // 16: Arial 11 bold navy title
    ];
    const fontsXml = `<fonts count="${fonts.length}">` + fonts.map(f =>
      `<font>${f.bold ? '<b/>' : ''}<sz val="${f.sz}"/><color rgb="${f.color}"/><name val="${f.name || 'Calibri'}"/></font>`
    ).join('') + `</fonts>`;

    // OOXML requires index 0 = none, index 1 = gray125
    const fills = [
      { type: 'none' },                  // 0
      { type: 'gray125' },               // 1
      { color: 'FF1E293B' },             // 2: dark navy
      { color: 'FF4C1D95' },             // 3: deep purple
      { color: 'FF0F172A' },             // 4: dark slate
      { color: 'FF5B21B6' },             // 5: purple header
      { color: 'FFF1F5F9' },             // 6: light slate
      { color: 'FFFFFFFF' },             // 7: white
      { color: 'FFF8FAFC' },             // 8: zebra off-white
      { color: 'FFDCFCE7' },             // 9: green soft
      { color: 'FFFEE2E2' },             // 10: red soft
      { color: 'FFFEF3C7' },             // 11: amber soft
      { color: 'FFDBEAFE' },             // 12: blue soft
      { color: 'FFF0FDF4' },             // 13: pale green
      { color: 'FFF5F3FF' },             // 14: pale violet
      { color: 'FFEFF6FF' },             // 15: pale blue
      // Order Book Dec 26 exact sample fills (16..25)
      { color: 'FF1F3864' },             // 16: #1F3864 Navy Header / Grand Total
      { color: 'FF2E75B6' },             // 17: #2E75B6 Date Header Blue
      { color: 'FFFFF2CC' },             // 18: #FFF2CC West Zone Yellow
      { color: 'FFE2EFDA' },             // 19: #E2EFDA East Zone Green
      { color: 'FFD9EAD3' },             // 20: #D9EAD3 East Total Green
      { color: 'FFDDEBF7' },             // 21: #DDEBF7 South Zone Summary Blue
      { color: 'FFFCE4D6' },             // 22: #FCE4D6 North Zone Peach
      { color: 'FFD9D9D9' },             // 23: #D9D9D9 Main Total Grey
      { color: 'FFD6DCE4' }              // 24: #D6DCE4 Grand Total Blue-Grey
    ];
    const fillsXml = `<fills count="${fills.length}">` + fills.map(f => {
      if (f.type) return `<fill><patternFill patternType="${f.type}"/></fill>`;
      return `<fill><patternFill patternType="solid"><fgColor rgb="${f.color}"/><bgColor indexed="64"/></patternFill></fill>`;
    }).join('') + `</fills>`;

    const bordersXml = `<borders count="3">
      <border><left/><right/><top/><bottom/><diagonal/></border>
      <border>
        <left style="thin"><color rgb="FFE2E8F0"/></left>
        <right style="thin"><color rgb="FFE2E8F0"/></right>
        <top style="thin"><color rgb="FFE2E8F0"/></top>
        <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
        <diagonal/>
      </border>
      <border>
        <left style="thin"><color rgb="FFBFBFBF"/></left>
        <right style="thin"><color rgb="FFBFBFBF"/></right>
        <top style="thin"><color rgb="FFBFBFBF"/></top>
        <bottom style="thin"><color rgb="FFBFBFBF"/></bottom>
        <diagonal/>
      </border>
    </borders>`;

    const xfs = [
      { font: 0, fill: 7, border: 1, numFmt: 0, hAlign: 'left' },       // 0 DEFAULT
      { font: 1, fill: 2, border: 1, numFmt: 0, hAlign: 'left' },       // 1 BANNER_NAVY
      { font: 1, fill: 3, border: 1, numFmt: 0, hAlign: 'left' },       // 2 BANNER_PURPLE
      { font: 2, fill: 4, border: 1, numFmt: 0, hAlign: 'center', wrap: true }, // 3 HEADER_DARK
      { font: 2, fill: 5, border: 1, numFmt: 0, hAlign: 'center', wrap: true }, // 4 HEADER_PURPLE
      { font: 3, fill: 6, border: 1, numFmt: 0, hAlign: 'left' },       // 5 SUBTITLE
      { font: 0, fill: 7, border: 1, numFmt: 0, hAlign: 'left' },       // 6 ROW_EVEN
      { font: 0, fill: 8, border: 1, numFmt: 0, hAlign: 'left' },       // 7 ROW_ODD
      { font: 4, fill: 9, border: 1, numFmt: 0, hAlign: 'center' },     // 8 YES_GREEN
      { font: 5, fill: 10, border: 1, numFmt: 0, hAlign: 'center' },    // 9 NO_RED
      { font: 6, fill: 11, border: 1, numFmt: 0, hAlign: 'center' },    // 10 WARN_AMBER
      { font: 7, fill: 12, border: 1, numFmt: 0, hAlign: 'center' },    // 11 INFO_BLUE
      { font: 4, fill: 13, border: 1, numFmt: 164, hAlign: 'right' },   // 12 INR_GREEN
      { font: 8, fill: 7, border: 1, numFmt: 164, hAlign: 'right' },    // 13 INR_ZERO
      { font: 9, fill: 14, border: 1, numFmt: 164, hAlign: 'right' },   // 14 INR_PURPLE
      { font: 10, fill: 15, border: 1, numFmt: 0, hAlign: 'left' },     // 15 SUMMARY_LABEL
      { font: 10, fill: 8, border: 1, numFmt: 0, hAlign: 'left' },      // 16 SUMMARY_VAL
      { font: 7, fill: 15, border: 1, numFmt: 165, hAlign: 'center' },  // 17 INT_POS
      { font: 8, fill: 7, border: 1, numFmt: 165, hAlign: 'center' },   // 18 INT_ZERO
      { font: 5, fill: 10, border: 1, numFmt: 0, hAlign: 'left' },      // 19 LEFT_RED
      { font: 6, fill: 11, border: 1, numFmt: 0, hAlign: 'left' },      // 20 LEFT_AMBER
      { font: 4, fill: 9, border: 1, numFmt: 0, hAlign: 'left' },       // 21 LEFT_GREEN
      // Order Book Dec 26 exact sample styles (22..77)
      { font: 13, fill: 16, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 22 HDR_NAVY
      { font: 13, fill: 16, border: 2, numFmt: 0, hAlign: 'left', wrap: true },   // 23 HDR_NAVY_LEFT
      { font: 14, fill: 17, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 24 HDR_DATE
      { font: 16, fill: 0, border: 0, numFmt: 0, hAlign: 'left' },                // 25 SEC_TITLE
      { font: 11, fill: 18, border: 2, numFmt: 0, hAlign: 'center' },             // 26 WEST_C
      { font: 11, fill: 18, border: 2, numFmt: 0, hAlign: 'left' },               // 27 WEST_L
      { font: 11, fill: 18, border: 2, numFmt: 165, hAlign: 'right' },            // 28 WEST_R_NUM
      { font: 12, fill: 18, border: 2, numFmt: 165, hAlign: 'right' },            // 29 WEST_R_BOLD
      { font: 11, fill: 18, border: 2, numFmt: 166, hAlign: 'right' },            // 30 WEST_PCT
      { font: 12, fill: 18, border: 2, numFmt: 0, hAlign: 'center' },             // 31 WEST_BOLD_C
      { font: 12, fill: 18, border: 2, numFmt: 165, hAlign: 'right' },            // 32 WEST_BOLD_NUM
      { font: 12, fill: 18, border: 2, numFmt: 166, hAlign: 'right' },            // 33 WEST_BOLD_PCT
      { font: 11, fill: 18, border: 2, numFmt: 167, hAlign: 'right' },            // 34 WEST_NUM2
      { font: 11, fill: 19, border: 2, numFmt: 0, hAlign: 'center' },             // 35 EAST_C
      { font: 11, fill: 19, border: 2, numFmt: 0, hAlign: 'left' },               // 36 EAST_L
      { font: 11, fill: 19, border: 2, numFmt: 165, hAlign: 'right' },            // 37 EAST_R_NUM
      { font: 12, fill: 20, border: 2, numFmt: 165, hAlign: 'right' },            // 38 EAST_TOTAL_BOLD (#D9EAD3)
      { font: 11, fill: 19, border: 2, numFmt: 166, hAlign: 'right' },            // 39 EAST_PCT
      { font: 12, fill: 19, border: 2, numFmt: 0, hAlign: 'center' },             // 40 EAST_BOLD_C
      { font: 12, fill: 19, border: 2, numFmt: 165, hAlign: 'right' },            // 41 EAST_BOLD_NUM
      { font: 12, fill: 19, border: 2, numFmt: 166, hAlign: 'right' },            // 42 EAST_BOLD_PCT
      { font: 11, fill: 7, border: 2, numFmt: 0, hAlign: 'center' },              // 43 SOUTH_C (#FFFFFF)
      { font: 11, fill: 7, border: 2, numFmt: 0, hAlign: 'left' },                // 44 SOUTH_L
      { font: 11, fill: 7, border: 2, numFmt: 165, hAlign: 'right' },             // 45 SOUTH_R_NUM
      { font: 12, fill: 7, border: 2, numFmt: 165, hAlign: 'right' },             // 46 SOUTH_R_BOLD
      { font: 11, fill: 7, border: 2, numFmt: 166, hAlign: 'right' },             // 47 SOUTH_PCT
      { font: 11, fill: 21, border: 2, numFmt: 0, hAlign: 'center' },             // 48 SOUTH_SUM_C (#DDEBF7)
      { font: 11, fill: 21, border: 2, numFmt: 0, hAlign: 'left' },               // 49 SOUTH_SUM_L
      { font: 11, fill: 21, border: 2, numFmt: 165, hAlign: 'right' },            // 50 SOUTH_SUM_NUM
      { font: 12, fill: 21, border: 2, numFmt: 165, hAlign: 'right' },            // 51 SOUTH_SUM_BOLD_NUM
      { font: 11, fill: 21, border: 2, numFmt: 166, hAlign: 'right' },            // 52 SOUTH_SUM_PCT
      { font: 12, fill: 21, border: 2, numFmt: 0, hAlign: 'center' },             // 53 SOUTH_SUM_BOLD_C
      { font: 12, fill: 21, border: 2, numFmt: 166, hAlign: 'right' },            // 54 SOUTH_SUM_BOLD_PCT
      { font: 11, fill: 21, border: 2, numFmt: 167, hAlign: 'right' },            // 55 SOUTH_SUM_NUM2
      { font: 11, fill: 22, border: 2, numFmt: 0, hAlign: 'center' },             // 56 NORTH_C (#FCE4D6)
      { font: 11, fill: 22, border: 2, numFmt: 0, hAlign: 'left' },               // 57 NORTH_L
      { font: 11, fill: 22, border: 2, numFmt: 165, hAlign: 'right' },            // 58 NORTH_R_NUM
      { font: 12, fill: 22, border: 2, numFmt: 165, hAlign: 'right' },            // 59 NORTH_R_BOLD
      { font: 11, fill: 22, border: 2, numFmt: 166, hAlign: 'right' },            // 60 NORTH_PCT
      { font: 12, fill: 22, border: 2, numFmt: 0, hAlign: 'center' },             // 61 NORTH_BOLD_C
      { font: 12, fill: 22, border: 2, numFmt: 165, hAlign: 'right' },            // 62 NORTH_BOLD_NUM
      { font: 12, fill: 22, border: 2, numFmt: 166, hAlign: 'right' },            // 63 NORTH_BOLD_PCT
      { font: 11, fill: 23, border: 0, numFmt: 0, hAlign: 'center' },             // 64 MAIN_TOT_LABEL (#D9D9D9)
      { font: 11, fill: 23, border: 0, numFmt: 165, hAlign: 'right' },            // 65 MAIN_TOT_NUM
      { font: 11, fill: 23, border: 0, numFmt: 166, hAlign: 'right' },            // 66 MAIN_TOT_PCT
      { font: 13, fill: 16, border: 2, numFmt: 0, hAlign: 'center' },             // 67 GRAND_LABEL (#1F3864 white bold)
      { font: 15, fill: 24, border: 2, numFmt: 165, hAlign: 'right' },            // 68 GRAND_NUM (#D6DCE4 navy bold)
      { font: 15, fill: 24, border: 2, numFmt: 166, hAlign: 'right' },            // 69 GRAND_PCT
      { font: 12, fill: 23, border: 2, numFmt: 0, hAlign: 'center' },             // 70 RIGHT_TOT_LABEL
      { font: 12, fill: 24, border: 2, numFmt: 165, hAlign: 'right' },            // 71 RIGHT_TOT_NUM
      { font: 11, fill: 18, border: 2, numFmt: 167, hAlign: 'right' },            // 72 RIGHT_TOT_PCT (#FFF2CC)
      { font: 12, fill: 18, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 73 ZONE_MERGED_WEST
      { font: 12, fill: 19, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 74 ZONE_MERGED_EAST
      { font: 12, fill: 21, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 75 ZONE_MERGED_SOUTH
      { font: 12, fill: 22, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 76 ZONE_MERGED_NORTH
      { font: 11, fill: 19, border: 2, numFmt: 0, hAlign: 'center', wrap: true }, // 77 EAST_ASM_MERGED
      { font: 11, fill: 19, border: 2, numFmt: 167, hAlign: 'right' },            // 78 EAST_NUM2
      { font: 11, fill: 22, border: 2, numFmt: 167, hAlign: 'right' }             // 79 NORTH_NUM2
    ];
    const xfsXml = `<cellXfs count="${xfs.length}">` + xfs.map(x =>
      `<xf numFmtId="${x.numFmt}" fontId="${x.font}" fillId="${x.fill}" borderId="${x.border}" xfId="0"${x.numFmt ? ' applyNumberFormat="1"' : ''} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="${x.hAlign || 'left'}"${x.wrap ? ' wrapText="1"' : ''}/></xf>`
    ).join('') + `</cellXfs>`;

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}${fontsXml}${fillsXml}${bordersXml}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${xfsXml}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  function buildWorksheetXml(sheet) {
    const rows = sheet.rows || [];
    const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 1);
    const colWidths = new Array(maxCols).fill(12);
    if (Array.isArray(sheet.colWidths)) {
      sheet.colWidths.forEach((w, i) => { if (i < maxCols && w) colWidths[i] = w; });
    } else {
      for (const r of rows) {
        r.forEach((cell, ci) => {
          const val = (cell && typeof cell === 'object' && 'v' in cell) ? cell.v : cell;
          const len = String(val == null ? '' : val).length;
          if (len + 3 > colWidths[ci]) colWidths[ci] = Math.min(44, len + 3);
        });
      }
    }

    const colsXml = `<cols>` + colWidths.map((w, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
    ).join('') + `</cols>`;

    const freezeRow = Number(sheet.freezeRow || 0);
    const freezeCol = Number(sheet.freezeCol || 0);
    let sheetViewsXml = `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
    if (freezeRow > 0 || freezeCol > 0) {
      const tl = `${colLetter(freezeCol)}${freezeRow + 1}`;
      const active = (freezeRow > 0 && freezeCol > 0) ? 'bottomRight' : freezeRow > 0 ? 'bottomLeft' : 'topRight';
      const attrs = [
        freezeCol > 0 ? `xSplit="${freezeCol}"` : '',
        freezeRow > 0 ? `ySplit="${freezeRow}"` : '',
        `topLeftCell="${tl}"`,
        `activePane="${active}"`,
        `state="frozen"`
      ].filter(Boolean).join(' ');
      sheetViewsXml = `<sheetViews><sheetView workbookViewId="0"><pane ${attrs}/></sheetView></sheetViews>`;
    }

    const rowsXml = rows.map((row, rIdx) => {
      const rNum = rIdx + 1;
      const customHt = sheet.rowHeights && sheet.rowHeights[rIdx] ? ` ht="${sheet.rowHeights[rIdx]}" customHeight="1"` : '';
      const cellsXml = row.map((rawCell, cIdx) => {
        if (rawCell === undefined) return '';
        const isObj = rawCell !== null && typeof rawCell === 'object' && !Array.isArray(rawCell) && (('v' in rawCell) || ('f' in rawCell));
        const val = isObj ? rawCell.v : rawCell;
        const formula = isObj && typeof rawCell.f === 'string' ? rawCell.f : '';
        const sIdx = isObj && typeof rawCell.s === 'number' ? rawCell.s : STYLES.DEFAULT;
        const ref = `${colLetter(cIdx)}${rNum}`;
        if (formula) {
          const vXml = (typeof val === 'number' && Number.isFinite(val)) ? `<v>${val}</v>` : '';
          return `<c r="${ref}" s="${sIdx}"><f>${xmlEsc(formula)}</f>${vXml}</c>`;
        }
        if (val === null || val === undefined || val === '') {
          return isObj && typeof rawCell.s === 'number' ? `<c r="${ref}" s="${sIdx}"/>` : '';
        }
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" s="${sIdx}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" s="${sIdx}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
      }).join('');
      return `<row r="${rNum}"${customHt}>${cellsXml}</row>`;
    }).join('');

    const autoFilterXml = sheet.autoFilter ? `<autoFilter ref="${xmlEsc(sheet.autoFilter)}"/>` : '';

    let mergeXml = '';
    if (Array.isArray(sheet.merges) && sheet.merges.length) {
      mergeXml = `<mergeCells count="${sheet.merges.length}">` +
        sheet.merges.map(m => `<mergeCell ref="${xmlEsc(m)}"/>`).join('') +
        `</mergeCells>`;
    }

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetViewsXml}<sheetFormatPr defaultRowHeight="${Number(sheet.defaultRowHeight || 15)}"/>${colsXml}<sheetData>${rowsXml}</sheetData>${autoFilterXml}${mergeXml}</worksheet>`;
  }

  function buildXlsxBytes(sheetsInput) {
    const sheets = (sheetsInput || []).map((sh, i) => Object.assign({}, sh, { name: sanitizeSheetName(sh.name, `Sheet${i + 1}`) }));
    const entries = [
      {
        name: '[Content_Types].xml',
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`
      },
      {
        name: '_rels/.rels',
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
      },
      {
        name: 'xl/workbook.xml',
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
      },
      {
        name: 'xl/styles.xml',
        data: buildStylesXml()
      }
    ];
    sheets.forEach((s, i) => {
      entries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: buildWorksheetXml(s) });
    });
    return createZip(entries);
  }

  function downloadXlsx(filename, sheets) {
    const bytes = buildXlsxBytes(sheets);
    if (typeof Blob !== 'undefined' && typeof document !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    return bytes;
  }

  const api = { STYLES, OB_STYLES, colLetter, buildXlsxBytes, downloadXlsx };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FieldPulseXlsx = api;
})(typeof window !== 'undefined' ? window : globalThis);
