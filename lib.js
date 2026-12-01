/* JOG写真台帳 共通ライブラリ：DB / ZIP / PDF / 画像処理 / 黒板描画 */
'use strict';

/* ========== IndexedDB ========== */
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('jog-photo', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('projects', { keyPath: 'id' });
        const ph = db.createObjectStore('photos', { keyPath: 'id' });
        ph.createIndex('projectId', 'projectId');
        db.createObjectStore('blobs');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      let out;
      const req = fn(t.objectStore(store));
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  return {
    put: (s, v, k) => tx(s, 'readwrite', st => k === undefined ? st.put(v) : st.put(v, k)),
    get: (s, k) => tx(s, 'readonly', st => st.get(k)),
    del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
    all: (s) => tx(s, 'readonly', st => st.getAll()),
    byProject: (pid) => tx('photos', 'readonly', st => st.index('projectId').getAll(pid)),
  };
})();

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ========== 画像 ========== */
function loadImage(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('画像を読み込めません')); };
    img.src = url;
  });
}
function canvasToBlob(cv, q = 0.88) {
  return new Promise(res => cv.toBlob(res, 'image/jpeg', q));
}
/* 長辺 maxSide に縮小して canvas を返す */
function drawScaled(img, maxSide) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.min(1, maxSide / Math.max(iw, ih));
  const cv = document.createElement('canvas');
  cv.width = Math.round(iw * s);
  cv.height = Math.round(ih * s);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

/* ========== 黒板 ========== */
const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans JP",sans-serif';

function fitText(ctx, text, maxW, size, weight = 'bold') {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (s > 6 && ctx.measureText(text).width > maxW) {
    s -= 1;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

/* 黒板の色 */
const BOARD_STYLES = {
  green: { name: '緑', bg: '#1d4a33', fg: '#ffffff', line: '#f2f2ea' },
  black: { name: '黒', bg: '#1e1e1e', fg: '#ffffff', line: '#e6e6e6' },
  white: { name: '白', bg: '#fbfbf6', fg: '#111111', line: '#333333' },
  clear: { name: '透明', bg: 'rgba(0,0,0,0.38)', fg: '#ffffff', line: 'rgba(255,255,255,0.85)' },
};
/* 黒板の種類（レイアウト） */
const BOARD_LAYOUTS = {
  std: '標準',
  title: '工事名見出し',
  hole: '孔No.強調',
  simple: '簡易',
};
/* rows: [[ラベル, 値, キー], ...] を種類ごとの行 {l, v, big} に変換 */
const ROW_KEY = { '工事名': 'name', '撮影項目': 'item', '孔 No.': 'hole', '使用機械': 'machine', '撮影日': 'date' };
function layoutRows(rows, layout) {
  const R = rows.map(r => ({ l: r[0], v: r[1], k: r[2] || ROW_KEY[r[0]] || '' }));
  switch (layout) {
    case 'simple':
      return R.filter(r => ['name', 'item', 'hole', 'machine', 'date'].includes(r.k));
    case 'title':
      return R.map(r => r.k === 'name' ? { v: r.v, big: true } : r);
    case 'hole': {
      const h = R.find(r => r.k === 'hole');
      const out = R.filter(r => r.k !== 'hole');
      if (h) out.push({ v: `孔 ${h.v}`, big: true });
      return out;
    }
    default:
      return R;
  }
}
const ROW_RATIO = 0.085, BIG_RATIO = 1.5;
function boardHeight(w, rows, layout = 'std') {
  const L = layoutRows(rows, layout), rowH = w * ROW_RATIO;
  return L.reduce((a, r) => a + (r.big ? rowH * BIG_RATIO : rowH), 0) + w * 0.02;
}
/* opt: {style, layout} */
function drawBoard(ctx, x, y, w, rows, opt = {}) {
  const st = BOARD_STYLES[opt.style] || BOARD_STYLES.green;
  const L = layoutRows(rows, opt.layout || 'std');
  const rowH = w * ROW_RATIO, pad = w * 0.01, labW = w * 0.24;
  const h = boardHeight(w, rows, opt.layout || 'std');
  ctx.save();
  ctx.fillStyle = st.bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = st.line;
  ctx.lineWidth = Math.max(1, w * 0.006);
  ctx.strokeRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
  ctx.lineWidth = Math.max(1, w * 0.003);
  ctx.fillStyle = st.fg;
  ctx.textBaseline = 'middle';
  let yy = y + pad;
  L.forEach((r, i) => {
    const rh = r.big ? rowH * BIG_RATIO : rowH;
    ctx.beginPath();
    if (i) { ctx.moveTo(x + pad, yy); ctx.lineTo(x + w - pad, yy); }
    if (!r.big) { ctx.moveTo(x + pad + labW, yy); ctx.lineTo(x + pad + labW, yy + rh); }
    ctx.stroke();
    const cy = yy + rh / 2;
    if (r.big) {
      fitText(ctx, r.v || '', w - pad * 2 - w * 0.06, rh * 0.62);
      ctx.textAlign = 'center';
      ctx.fillText(r.v || '', x + w / 2, cy);
    } else {
      fitText(ctx, r.l, labW - w * 0.03, rowH * 0.5);
      ctx.textAlign = 'center';
      ctx.fillText(r.l, x + pad + labW / 2, cy);
      fitText(ctx, r.v || '', w - labW - pad * 2 - w * 0.04, rowH * 0.52);
      ctx.textAlign = 'left';
      ctx.fillText(r.v || '', x + pad + labW + w * 0.02, cy);
    }
    yy += rh;
  });
  ctx.restore();
  return h;
}
/* 黒板の位置パラメータ p: {bx, by, bw, style, layout}
   bx, by = 左上位置（写真の幅・高さに対する割合）、bw = 黒板幅（写真の短辺に対する割合） */
function boardRect(W, H, rows, p) {
  const short = Math.min(W, H);
  const w = Math.min(W, Math.max(short * 0.12, p.bw * short));
  const h = Math.min(H, boardHeight(w, rows, p.layout));
  const x = Math.min(Math.max(0, p.bx * W), W - w);
  const y = Math.min(Math.max(0, p.by * H), H - h);
  return { x, y, w, h };
}
/* 位置プリセット（左下など）からパラメータを作る  scale: 写真幅に対する黒板幅 */
function presetParams(W, H, rows, pos, scale, style, layout) {
  const short = Math.min(W, H);
  const w = Math.min(W * 0.95, Math.max(short * scale * 1.1, W * scale));
  const h = boardHeight(w, rows, layout);
  const m = short * 0.02;
  const x = pos.endsWith('r') ? W - w - m : m;
  const y = pos.startsWith('t') ? m : H - h - m;
  return { bx: x / W, by: y / H, bw: w / short, style, layout };
}
function composeBoardAt(cv, rows, p) {
  const r = boardRect(cv.width, cv.height, rows, p);
  drawBoard(cv.getContext('2d'), r.x, r.y, r.w, rows, p);
}

/* ========== CRC32 / ZIP（無圧縮） ========== */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
/* files: [{name, data: Uint8Array}] */
function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  const { time, date } = dosTime(new Date());
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, time, true);
    ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true);
    ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + size;
  }
  const cSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
/* 無圧縮ZIPの読込（本アプリのバックアップ用） */
function readZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP形式ではありません');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const out = {};
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIPが壊れています');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lo = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (method !== 0) throw new Error('このアプリで作成したバックアップのみ復元できます');
    const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    out[name] = u8.slice(ds, ds + size);
    p += 46 + nl + xl + cl;
  }
  return out;
}

/* ========== PDF（JPEGページ画像を並べる） ========== */
/* pages: [{jpeg: Uint8Array, w, h}]  A4縦 */
function makePdf(pages) {
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let pos = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); pos += b.length; };
  const W = 595.28, H = 841.89;
  const nObj = 2 + pages.length * 3;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (id, body) => { offsets[id] = pos; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  pages.forEach((pg, i) => {
    const pid = 3 + i * 3, cid = pid + 1, iid = pid + 2;
    obj(pid, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${iid} 0 R >> >> /Contents ${cid} 0 R >>`));
    const cs = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(cid, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(iid, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`);
      push(pg.jpeg);
      push('\nendstream');
    });
  });
  const xref = pos;
  let x = `xref\n0 ${nObj + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= nObj; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  push(x);
  push(`trailer\n<< /Size ${nObj + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}

/* ========== 保存・共有 ========== */
async function saveBlob(blob, name) {
  const touch = matchMedia('(pointer:coarse)').matches;
  if (touch && navigator.canShare) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const toU8 = async (blob) => new Uint8Array(await blob.arrayBuffer());

/* ========== 日付 ========== */
function fmtDate(iso, withTime = false) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  const s = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}
