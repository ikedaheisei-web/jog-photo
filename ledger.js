/* 写真台帳（A4縦・3枚/ページ）をページ画像として描画し PDF 化 */
'use strict';

const LEDGER = (() => {
  const PW = 1240, PH = 1754;           // A4 @150dpi
  const M = 70;                          // 余白
  const HEAD = 70;                       // ヘッダー高さ

  function newPage(scale = 1) {
    const cv = document.createElement('canvas');
    cv.width = Math.round(PW * scale); cv.height = Math.round(PH * scale);
    const ctx = cv.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    ctx.textBaseline = 'middle';
    return { cv, ctx };
  }
  function txt(ctx, s, x, y, size, opt = {}) {
    ctx.font = `${opt.bold ? 'bold ' : ''}${size}px ${FONT}`;
    ctx.textAlign = opt.align || 'left';
    ctx.fillText(s, x, y);
  }
  /* 日本語向け 1文字単位の折返し */
  function wrap(ctx, s, maxW) {
    const lines = [];
    for (const para of String(s || '').split('\n')) {
      let line = '';
      for (const ch of para) {
        if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; }
        else line += ch;
      }
      lines.push(line);
    }
    return lines;
  }

  function drawCover(project, count, scale = 1) {
    const { cv, ctx } = newPage(scale);
    txt(ctx, '工 事 写 真 台 帳', PW / 2, 380, 72, { bold: true, align: 'center' });
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(PW / 2 - 330, 440); ctx.lineTo(PW / 2 + 330, 440); ctx.stroke();
    const rows = [
      ['工 事 名', project.name],
      ['工　　種', project.kouji],
      ['施工場所', project.site],
      ['発 注 者', project.client],
      ['工　　期', project.period],
      ['施 工 者', project.contractor],
      ['写真枚数', `${count} 枚`],
      ['作 成 日', fmtDate(new Date().toISOString())],
    ];
    const x0 = 200, x1 = 430, x2 = PW - 200, rh = 80;
    let y = 620;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y, x2 - x0, rh * rows.length);
    rows.forEach(([k, v], i) => {
      const yy = y + rh * i;
      if (i) { ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x2, yy); ctx.stroke(); }
      txt(ctx, k, (x0 + x1) / 2, yy + rh / 2, 30, { align: 'center' });
      ctx.font = `30px ${FONT}`;
      const s = v || '';
      const fs = fitText(ctx, s, x2 - x1 - 40, 30, 'normal');
      txt(ctx, s, x1 + 20, yy + rh / 2, fs);
    });
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x1, y + rh * rows.length); ctx.stroke();
    return cv;
  }

  async function drawPage(project, items, pageNo, total, scale = 1) {
    const { cv, ctx } = newPage(scale);
    // ヘッダー
    txt(ctx, '工事写真台帳', M, M + HEAD / 2 - 10, 34, { bold: true });
    ctx.font = `24px ${FONT}`;
    const nm = project.name || '';
    const fs = fitText(ctx, nm, 560, 24, 'normal');
    txt(ctx, nm, PW / 2 + 60, M + HEAD / 2 - 10, fs, { align: 'center' });
    txt(ctx, `${pageNo} / ${total}`, PW - M, M + HEAD / 2 - 10, 24, { align: 'right' });
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(M, M + HEAD - 10); ctx.lineTo(PW - M, M + HEAD - 10); ctx.stroke();

    const top = M + HEAD + 10;
    const slotH = (PH - M - top) / 3;
    const photoW = 660, photoH = 495;     // 4:3
    const infoX = M + photoW + 24, infoW = PW - M - infoX;

    for (let i = 0; i < items.length; i++) {
      const { photo, blob } = items[i];
      const y = top + slotH * i + (slotH - photoH) / 2;
      // 写真
      ctx.lineWidth = 1.5;
      ctx.strokeRect(M, y, photoW, photoH);
      if (blob) {
        const img = await loadImage(blob);
        const s = Math.min(photoW / img.naturalWidth, photoH / img.naturalHeight);
        const w = img.naturalWidth * s, h = img.naturalHeight * s;
        ctx.drawImage(img, M + (photoW - w) / 2, y + (photoH - h) / 2, w, h);
      }
      // 情報欄
      const rows = [
        ['区　分', photo.cat],
        ['撮影項目', photo.item],
        [photo.machine ? '使用機械' : '孔 No.', photo.machine || (photo.hole ? `No.${photo.hole}` : '')],
        ['撮影日', fmtDate(photo.takenAt)],
      ];
      const rh = 56, labW = 150;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(infoX, y, infoW, photoH);
      rows.forEach(([k, v], r) => {
        const yy = y + rh * r;
        ctx.beginPath(); ctx.moveTo(infoX, yy + rh); ctx.lineTo(infoX + infoW, yy + rh); ctx.stroke();
        txt(ctx, k, infoX + labW / 2, yy + rh / 2, 22, { align: 'center' });
        ctx.font = `22px ${FONT}`;
        const f = fitText(ctx, v || '', infoW - labW - 24, 22, 'normal');
        txt(ctx, v || '', infoX + labW + 12, yy + rh / 2, f);
      });
      ctx.beginPath(); ctx.moveTo(infoX + labW, y); ctx.lineTo(infoX + labW, y + rh * rows.length); ctx.stroke();
      // 説明
      const dy = y + rh * rows.length;
      txt(ctx, '説　明', infoX + 12, dy + 26, 20, { bold: true });
      ctx.font = `22px ${FONT}`;
      const lines = wrap(ctx, photo.desc, infoW - 24);
      const maxL = Math.floor((photoH - rh * rows.length - 56) / 32);
      lines.slice(0, maxL).forEach((l, k) => txt(ctx, l, infoX + 12, dy + 64 + k * 32, 22));
    }
    return cv;
  }

  async function pageJpeg(cv) {
    const blob = await canvasToBlob(cv, 0.85);
    return { jpeg: await toU8(blob), w: cv.width, h: cv.height };
  }

  /* photos: ソート済み。getBlob(id) で合成済み画像を返す */
  async function build(project, photos, getBlob, onProgress) {
    const per = 3;
    const total = Math.ceil(photos.length / per);
    const pages = [await pageJpeg(drawCover(project, photos.length))];
    for (let p = 0; p < total; p++) {
      const items = [];
      for (const ph of photos.slice(p * per, p * per + per)) items.push({ photo: ph, blob: await getBlob(ph.id) });
      pages.push(await pageJpeg(await drawPage(project, items, p + 1, total)));
      onProgress && onProgress(p + 1, total);
    }
    return makePdf(pages);
  }

  /* 画面プレビュー：1ページ描くごとに onPage(canvas, ページ番号 0=表紙) を呼ぶ。
     isStale() が true を返したら中断 */
  async function preview(project, photos, getBlob, scale, onPage, isStale) {
    const per = 3;
    const total = Math.ceil(photos.length / per);
    onPage(drawCover(project, photos.length, scale), 0, total);
    for (let p = 0; p < total; p++) {
      if (isStale()) return;
      const items = [];
      for (const ph of photos.slice(p * per, p * per + per)) items.push({ photo: ph, blob: await getBlob(ph.id) });
      if (isStale()) return;
      onPage(await drawPage(project, items, p + 1, total, scale), p + 1, total);
    }
  }
  return { build, preview };
})();
