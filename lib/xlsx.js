'use strict';
/**
 * 极简 .xlsx 读取器（零依赖）：解 ZIP、读第一张工作表，返回二维字符串数组。
 * 只支持单元格的值（共享字符串 / 内联字符串 / 数字 / 布尔），不关心样式、公式和日期格式。
 * 用于 /user 页面「导入 Excel」：把表格内容转成文本后，前端复用同一套表头映射与校验。
 */
const zlib = require('zlib');
const { HttpError } = require('./http');

function readZip(buf) {
  // End of central directory：从文件尾部往前找签名（注释最长 65535 字节）
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new HttpError(400, '不是有效的 .xlsx 文件（找不到 ZIP 目录）');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = {};
  for (let i = 0; i < count; i += 1) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) {
      throw new HttpError(400, '不是有效的 .xlsx 文件（ZIP 目录损坏）');
    }
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOffset = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    off += 46 + nameLen + extraLen + commentLen;
    // 只解我们需要的 XML（跳过图片、样式等）
    if (!/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml)$/i.test(name)) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(start, start + compSize);
    try {
      if (method === 0) entries[name] = raw;
      else if (method === 8) entries[name] = zlib.inflateRawSync(raw);
    } catch (e) {
      throw new HttpError(400, 'Excel 文件解压失败，请重新另存为 .xlsx 后再试');
    }
  }
  return entries;
}

function decodeXml(s) {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function textOfRuns(xml) {
  let out = '';
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) out += decodeXml(m[1]);
  return out;
}

function colIndex(ref) {
  const m = /^([A-Z]+)/i.exec(String(ref || ''));
  if (!m) return -1;
  let n = 0;
  const letters = m[1].toUpperCase();
  for (let i = 0; i < letters.length; i += 1) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  let nextRow = 0;
  while ((rm = rowRe.exec(xml))) {
    const rowAttrs = /<row\b([^>]*)>/.exec(rm[0]);
    const rAttr = rowAttrs && /\br="(\d+)"/.exec(rowAttrs[1]);
    const rowIdx = rAttr ? Number(rAttr[1]) - 1 : nextRow;
    nextRow = rowIdx + 1;
    const row = rows[rowIdx] || (rows[rowIdx] = []);
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let nextCol = 0;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1] || '';
      const inner = cm[2] || '';
      const ref = /\br="([^"]+)"/.exec(attrs);
      const type = /\bt="([^"]+)"/.exec(attrs);
      const col = ref ? colIndex(ref[1]) : nextCol;
      nextCol = col + 1;
      if (col < 0) continue;
      const t = type ? type[1] : '';
      let value = '';
      if (t === 'inlineStr') {
        const is = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner);
        value = textOfRuns(is ? is[1] : inner);
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        if (!v) continue;
        const raw = decodeXml(v[1]);
        if (t === 's') value = shared[Number(raw)] != null ? shared[Number(raw)] : '';
        else if (t === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
        else value = raw;
      }
      row[col] = value;
    }
  }
  // 去掉尾部空行 / 空列，补齐空洞
  const out = [];
  let maxCols = 0;
  rows.forEach((row) => {
    if (!row) return;
    for (let i = 0; i < row.length; i += 1) maxCols = Math.max(maxCols, row[i] != null && String(row[i]).trim() ? i + 1 : 0);
  });
  rows.forEach((row) => {
    if (!row) return;
    const fixed = [];
    let hasValue = false;
    for (let i = 0; i < maxCols; i += 1) {
      const val = row[i] == null ? '' : String(row[i]);
      if (val.trim()) hasValue = true;
      fixed.push(val);
    }
    if (hasValue) out.push(fixed);
  });
  return out;
}

/** 读取 .xlsx 的第一张工作表，返回字符串二维数组。 */
function readWorkbook(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new HttpError(400, '不是有效的 .xlsx 文件');
  }
  const entries = readZip(buf);
  const shared = [];
  if (entries['xl/sharedStrings.xml']) {
    const xml = entries['xl/sharedStrings.xml'].toString('utf8');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(xml))) shared.push(textOfRuns(m[1]));
  }
  const sheetNames = Object.keys(entries)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number((/(\d+)\.xml$/.exec(a) || [0, 0])[1]) - Number((/(\d+)\.xml$/.exec(b) || [0, 0])[1]));
  const sheet = entries['xl/worksheets/sheet1.xml'] || (sheetNames.length ? entries[sheetNames[0]] : null);
  if (!sheet) throw new HttpError(400, 'Excel 里没有找到工作表');
  return parseSheet(sheet.toString('utf8'), shared);
}

/** 二维数组转成带引号的 TSV 文本，交给前端现有的解析器。 */
function toTsv(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = cell == null ? '' : String(cell);
          return /[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        })
        .join('\t')
    )
    .join('\n');
}

module.exports = { readWorkbook, toTsv };
