/* JOG写真台帳 画面 */
'use strict';

/* ---------- 撮影テンプレート（JOG工法） ---------- */
const TEMPLATE = [
  { cat: '施工前', items: [{ n: '全景' }, { n: '沈下・クラック状況' }, { n: '施工前レベル測定' }] },
  { cat: '機材搬入', items: [{ n: '搬入状況' }, { n: '材料数量確認' }] },
  { cat: '使用機械', machine: true, items: [{ n: '使用機械' }] },
  { cat: '削孔', items: [{ n: '墨出し' }, { n: '削孔状況', hole: true }, { n: '削孔深さ確認', hole: true }] },
  { cat: '注入', items: [{ n: '注入管設置', hole: true }, { n: '注入状況', hole: true }, { n: 'レベル監視' }] },
  { cat: '完了', items: [{ n: '孔埋め', hole: true }, { n: '復旧' }, { n: '施工後レベル測定' }, { n: '全景' }] },
  { cat: '管理', items: [{ n: '空袋検収' }, { n: '安全管理' }] },
  { cat: '機材搬出', items: [{ n: '搬出状況' }, { n: '片付け' }, { n: '清掃後' }] },
];
const CAT_ORDER = TEMPLATE.map(t => t.cat);
const DEFAULT_MACHINES = [
  { name: '注入プラント', model: '' }, { name: '注入ポンプ', model: '' }, { name: 'ミキサー', model: '' },
  { name: '発電機', model: '' }, { name: '削孔機', model: '' }, { name: 'レベル計測器', model: '' },
];

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = () => $('#view');

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}
function busy(msg) {
  const b = $('#busy');
  if (msg === false) { b.hidden = true; return; }
  $('#busy-msg').textContent = msg; b.hidden = false;
}
function sortPhotos(list) {
  const ci = (c) => { const i = CAT_ORDER.indexOf(c); return i < 0 ? 99 : i; };
  return list.sort((a, b) => ci(a.cat) - ci(b.cat) || a.seq - b.seq);
}

/* ---------- ルーティング ---------- */
const S = { project: null, tab: 'shoot', shoot: { cat: '施工前', item: '全景', other: '', hole: 1, machine: '', note: '' } };

window.addEventListener('hashchange', route);
async function route() {
  const m = location.hash.match(/^#\/p\/([^/]+)(?:\/(\w+))?/);
  if (m) {
    const p = await DB.get('projects', m[1]);
    if (!p) { location.hash = '#/'; return; }
    if (!S.project || S.project.id !== p.id) {
      S.shoot = { cat: '施工前', item: '全景', other: '', hole: 1, machine: '', note: '' };
    }
    S.project = normProject(p);
    S.tab = m[2] || 'shoot';
    renderProject();
  } else {
    S.project = null;
    renderHome();
  }
}

/* 旧バージョンの案件に新しい設定項目を補う */
function normProject(p) {
  const d = { boardStyle: 'green', boardLayout: 'std', boardAdjust: true, boardLast: null, boardPos: 'bl', boardScale: 0.4, holeMap: {}, machines: [] };
  for (const k in d) if (p[k] === undefined) p[k] = d[k];
  return p;
}

/* ---------- ホーム（案件一覧） ---------- */
async function renderHome() {
  $('#title').textContent = 'JOG写真台帳';
  $('#back').hidden = true;
  const projects = (await DB.all('projects')).sort((a, b) => b.updated - a.updated);
  const counts = {};
  for (const ph of await DB.all('photos')) counts[ph.projectId] = (counts[ph.projectId] || 0) + 1;
  view().innerHTML = `
    <div class="notice">写真はこの端末の中にだけ保存されます。<b>作業日ごとに「出力」→「バックアップ」</b>を行ってください。</div>
    <button class="btn primary wide" id="new">＋ 新しい案件</button>
    <div class="list">
      ${projects.map(p => `
        <a class="card proj" href="#/p/${p.id}">
          <div class="proj-name">${esc(p.name)}</div>
          <div class="sub">${esc(p.site || '')}　写真 ${counts[p.id] || 0} 枚</div>
          <div class="sub">${p.lastBackup ? '最終バックアップ ' + fmtDate(p.lastBackup, true) : '<span class="warn">未バックアップ</span>'}</div>
        </a>`).join('') || '<p class="empty">案件がありません</p>'}
    </div>
    <label class="btn wide">バックアップから復元<input type="file" accept=".zip,application/zip" id="restore" hidden></label>
    <p class="ver">v${APP_VERSION}</p>`;
  $('#new').onclick = async () => {
    const name = prompt('工事名を入力してください');
    if (!name) return;
    const p = {
      id: uid(), name, kouji: 'JOG工法（沈下修正工）', site: '', client: '', contractor: '', period: '',
      machines: DEFAULT_MACHINES.map(m => ({ ...m })), boardMode: 'composite', boardPos: 'bl', boardScale: 0.4,
      boardStyle: 'green', boardLayout: 'std', boardAdjust: true, boardLast: null,
      holeMap: {}, created: Date.now(), updated: Date.now(), lastBackup: null,
    };
    await DB.put('projects', p);
    location.hash = `#/p/${p.id}/settings`;
  };
  $('#restore').onchange = (e) => restoreBackup(e.target.files[0]);
}

/* ---------- 案件画面 ---------- */
function renderProject() {
  const p = S.project;
  $('#title').textContent = p.name;
  $('#back').hidden = false;
  const tabs = [['shoot', '撮影'], ['photos', '写真'], ['ledger', '台帳'], ['output', '出力'], ['settings', '設定']];
  view().innerHTML = `
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/p/${p.id}/${k}" class="${S.tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div id="tab"></div>`;
  S.renderToken = (S.renderToken || 0) + 1;   // 台帳プレビューの描画中断用
  ({ shoot: renderShoot, photos: renderPhotos, ledger: renderLedger, output: renderOutput, settings: renderSettings }[S.tab] || renderShoot)();
}
async function saveProject() {
  S.project.updated = Date.now();
  await DB.put('projects', S.project);
}

/* ---------- 撮影 ---------- */
function curTemplate() { return TEMPLATE.find(t => t.cat === S.shoot.cat) || TEMPLATE[0]; }
function curItem() {
  const t = curTemplate();
  return t.items.find(i => i.n === S.shoot.item) || { n: S.shoot.item, other: true };
}
function itemName() { return S.shoot.item === 'その他' ? (S.shoot.other || 'その他') : S.shoot.item; }
function holeKey() { return `${S.shoot.cat}/${itemName()}`; }
function boardRows(date) {
  const p = S.project, t = curTemplate(), it = curItem(), sh = S.shoot;
  const rows = [['工事名', p.name, 'name'], ['工　種', p.kouji, 'kouji'], ['区　分', sh.cat, 'cat'], ['撮影項目', itemName(), 'item']];
  if (t.machine) rows.push(['使用機械', sh.machine, 'machine']);
  if (it.hole) rows.push(['孔 No.', `No.${sh.hole}`, 'hole']);
  rows.push(['撮影日', fmtDate(date), 'date']);
  if (p.contractor) rows.push(['施工者', p.contractor, 'contractor']);
  if (sh.note) rows.push(['備　考', sh.note, 'note']);
  return rows;
}
function selectItem(n) {
  S.shoot.item = n;
  if (curItem().hole) S.shoot.hole = (S.project.holeMap[holeKey()] || 0) + 1;
}

function renderShoot() {
  const p = S.project, sh = S.shoot, t = curTemplate(), it = curItem();
  if (t.machine && !sh.machine && p.machines.length) sh.machine = machineLabel(p.machines[0]);
  const items = [...t.items.map(i => i.n), 'その他'];
  $('#tab').innerHTML = `
    <section class="sec">
      <h3>区分</h3>
      <div class="chips">${TEMPLATE.map(x => `<button class="chip ${x.cat === sh.cat ? 'on' : ''}" data-cat="${esc(x.cat)}">${esc(x.cat)}</button>`).join('')}</div>
      <h3>撮影項目</h3>
      <div class="chips">${items.map(n => `<button class="chip ${n === sh.item ? 'on' : ''}" data-item="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      ${sh.item === 'その他' ? `<input class="in" id="other" placeholder="撮影項目を入力" value="${esc(sh.other)}">` : ''}
      ${t.machine ? `
        <h3>使用機械</h3>
        ${p.machines.length ? `<select class="in" id="machine">${p.machines.map(m => { const l = machineLabel(m); return `<option ${l === sh.machine ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`
          : '<p class="warn">「設定」で使用機械を登録してください</p>'}` : ''}
      ${it.hole ? `
        <h3>孔 No.</h3>
        <div class="stepper"><button class="btn" id="hm">−</button><input class="in num" id="hole" type="number" inputmode="numeric" value="${sh.hole}"><button class="btn" id="hp">＋</button></div>` : ''}
      <h3>備考（黒板・説明に入ります）</h3>
      <input class="in" id="note" placeholder="例：A通り、北側" value="${esc(sh.note)}">
    </section>
    <section class="sec">
      <h3>黒板プレビュー ${p.boardMode === 'none' ? '<span class="tag">公共工事モード：合成しません</span>' : ''}</h3>
      ${p.boardMode === 'composite' ? `
        <div class="chips sm">${Object.entries(BOARD_LAYOUTS).map(([k, l]) => `<button class="chip ${p.boardLayout === k ? 'on' : ''}" data-layout="${k}">${l}</button>`).join('')}</div>
        <div class="chips sm">${Object.entries(BOARD_STYLES).map(([k, s]) => `<button class="chip swatch ${p.boardStyle === k ? 'on' : ''}" data-style="${k}"><i style="background:${s.bg}"></i>${s.name}</button>`).join('')}</div>` : ''}
      <div class="bp-wrap"><canvas id="bp" class="board-preview"></canvas></div>
      ${p.boardMode === 'composite' ? `<label class="chk"><input type="checkbox" id="adj" ${p.boardAdjust ? 'checked' : ''}>撮影後に黒板の位置・大きさを調整する</label>` : ''}
    </section>
    <div class="shoot-bar">
      <label class="btn primary big">📷 撮影<input type="file" accept="image/*" capture="environment" id="cam" hidden></label>
      <label class="btn">写真から選ぶ<input type="file" accept="image/*" id="pick" multiple hidden></label>
    </div>
    <div id="recent" class="recent"></div>`;

  const tab = $('#tab');
  tab.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    sh.cat = b.dataset.cat; sh.machine = '';
    selectItem(curTemplate().items[0].n);
    renderShoot();
  });
  tab.querySelectorAll('[data-item]').forEach(b => b.onclick = () => { selectItem(b.dataset.item); renderShoot(); });
  const on = (id, ev, fn) => { const e = $('#' + id); if (e) e.addEventListener(ev, fn); };
  on('other', 'input', e => { sh.other = e.target.value; drawPreview(); });
  on('machine', 'change', e => { sh.machine = e.target.value; drawPreview(); });
  on('hole', 'input', e => { sh.hole = Math.max(1, parseInt(e.target.value, 10) || 1); drawPreview(); });
  on('hm', 'click', () => { sh.hole = Math.max(1, sh.hole - 1); $('#hole').value = sh.hole; drawPreview(); });
  on('hp', 'click', () => { sh.hole += 1; $('#hole').value = sh.hole; drawPreview(); });
  on('note', 'input', e => { sh.note = e.target.value; drawPreview(); });
  tab.querySelectorAll('[data-layout]').forEach(b => b.onclick = async () => { p.boardLayout = b.dataset.layout; await saveProject(); renderShoot(); });
  tab.querySelectorAll('[data-style]').forEach(b => b.onclick = async () => { p.boardStyle = b.dataset.style; await saveProject(); renderShoot(); });
  on('adj', 'change', async e => { p.boardAdjust = e.target.checked; await saveProject(); });
  on('cam', 'change', e => handleFiles(e.target.files, true));
  on('pick', 'change', e => handleFiles(e.target.files, false));
  drawPreview();
  renderRecent();
}
function machineLabel(m) { return m.model ? `${m.name}（${m.model}）` : m.name; }
function drawPreview() {
  const cv = $('#bp');
  if (!cv) return;
  const p = S.project;
  const rows = boardRows(new Date().toISOString());
  const w = 640, h = boardHeight(w, rows, p.boardLayout);
  cv.width = w; cv.height = Math.ceil(h);
  drawBoard(cv.getContext('2d'), 0, 0, w, rows, { style: p.boardStyle, layout: p.boardLayout });
}
/* 案件の現在設定から黒板パラメータを作る（前回位置があればそれを使う） */
function initialParams(p, W, H, rows) {
  if (p.boardLast) return { ...p.boardLast, style: p.boardStyle, layout: p.boardLayout };
  return presetParams(W, H, rows, p.boardPos, p.boardScale, p.boardStyle, p.boardLayout);
}

/* ---------- 黒板の位置調整エディタ ---------- */
/* img: 写真(HTMLImageElement)  戻り値: 調整後パラメータ / キャンセル時 null */
function openBoardEditor(img, rows, params, opt = {}) {
  return new Promise(resolve => {
    const p = { ...params };
    const base = drawScaled(img, 1600);
    const W = base.width, H = base.height, short = Math.min(W, H);
    const ed = document.createElement('div');
    ed.className = 'editor';
    ed.innerHTML = `
      <div class="ed-top">
        <button class="btn" id="ed-cancel">${opt.cancelLabel || 'やめる'}</button>
        <span class="ed-hint">黒板をドラッグで移動<br>右下の●で大きさ変更</span>
        <button class="btn primary" id="ed-ok">${opt.okLabel || '保存'}</button>
      </div>
      <div class="ed-stage"><canvas id="ed-cv"></canvas></div>
      <div class="ed-bottom">
        <div class="chips sm">${[['tl', '↖ 左上'], ['tr', '↗ 右上'], ['bl', '↙ 左下'], ['br', '↘ 右下']].map(([k, l]) => `<button class="chip" data-snap="${k}">${l}</button>`).join('')}</div>
        <div class="chips sm">${Object.entries(BOARD_LAYOUTS).map(([k, l]) => `<button class="chip" data-elayout="${k}">${l}</button>`).join('')}</div>
        <div class="chips sm">${Object.entries(BOARD_STYLES).map(([k, s]) => `<button class="chip swatch" data-estyle="${k}"><i style="background:${s.bg}"></i>${s.name}</button>`).join('')}</div>
        <label class="ed-size">大きさ<input type="range" id="ed-size" min="15" max="100" step="1"></label>
      </div>`;
    document.body.appendChild(ed);
    document.body.classList.add('noscroll');
    const cv = ed.querySelector('#ed-cv');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const size = ed.querySelector('#ed-size');

    const rect = () => boardRect(W, H, rows, p);
    const fix = () => { const r = rect(); p.bx = r.x / W; p.by = r.y / H; p.bw = r.w / short; };
    const ratio = () => W / cv.getBoundingClientRect().width;   // 画面px → 画像px
    const handleR = () => 26 * ratio();
    let raf = 0;
    const draw = () => {
      raf = 0;
      ctx.drawImage(base, 0, 0);
      const r = rect();
      drawBoard(ctx, r.x, r.y, r.w, rows, p);
      ctx.save();
      ctx.strokeStyle = '#ffcc00'; ctx.lineWidth = 3 * ratio(); ctx.setLineDash([10 * ratio(), 6 * ratio()]);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(r.x + r.w, r.y + r.h, handleR() * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffcc00'; ctx.fill(); ctx.lineWidth = 2 * ratio(); ctx.strokeStyle = '#000'; ctx.stroke();
      ctx.restore();
      size.value = Math.round(p.bw * 100);
      ed.querySelectorAll('[data-elayout]').forEach(b => b.classList.toggle('on', b.dataset.elayout === p.layout));
      ed.querySelectorAll('[data-estyle]').forEach(b => b.classList.toggle('on', b.dataset.estyle === p.style));
    };
    const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };

    // ドラッグ操作
    let mode = null, offX = 0, offY = 0;
    const pt = (e) => { const b = cv.getBoundingClientRect(), k = ratio(); return { x: (e.clientX - b.left) * k, y: (e.clientY - b.top) * k }; };
    cv.addEventListener('pointerdown', e => {
      const q = pt(e), r = rect();
      cv.setPointerCapture(e.pointerId);
      if (Math.hypot(q.x - (r.x + r.w), q.y - (r.y + r.h)) < handleR() * 1.6) mode = 'size';
      else if (q.x >= r.x && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h) { mode = 'move'; offX = q.x - r.x; offY = q.y - r.y; }
      else { mode = 'move'; offX = r.w / 2; offY = r.h / 2; p.bx = (q.x - offX) / W; p.by = (q.y - offY) / H; fix(); redraw(); }
      e.preventDefault();
    });
    cv.addEventListener('pointermove', e => {
      if (!mode) return;
      const q = pt(e), r = rect();
      if (mode === 'move') { p.bx = (q.x - offX) / W; p.by = (q.y - offY) / H; }
      else { p.bw = Math.max(short * 0.15, q.x - r.x) / short; }
      fix(); redraw();
    });
    const up = () => { mode = null; };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);

    size.oninput = () => { p.bw = size.value / 100; fix(); redraw(); };
    ed.querySelectorAll('[data-snap]').forEach(b => b.onclick = () => {
      const cur = rect();       // 大きさは維持して角へ寄せる
      const m = short * 0.02;
      p.bx = (b.dataset.snap.endsWith('r') ? W - cur.w - m : m) / W;
      p.by = (b.dataset.snap.startsWith('t') ? m : H - cur.h - m) / H;
      fix(); redraw();
    });
    ed.querySelectorAll('[data-elayout]').forEach(b => b.onclick = () => { p.layout = b.dataset.elayout; fix(); redraw(); });
    ed.querySelectorAll('[data-estyle]').forEach(b => b.onclick = () => { p.style = b.dataset.estyle; redraw(); });
    const close = (v) => { window.removeEventListener('resize', redraw); document.body.classList.remove('noscroll'); ed.remove(); resolve(v); };
    ed.querySelector('#ed-ok').onclick = () => { fix(); close(p); };
    ed.querySelector('#ed-cancel').onclick = () => close(null);
    window.addEventListener('resize', redraw);
    fix();
    requestAnimationFrame(draw);
  });
}
async function renderRecent() {
  const list = (await DB.byProject(S.project.id)).sort((a, b) => b.created - a.created).slice(0, 6);
  const box = $('#recent');
  if (!box) return;
  box.innerHTML = list.length ? `<h3>最近の写真</h3><div class="thumbs"></div>` : '';
  const th = box.querySelector('.thumbs');
  for (const ph of list) {
    const b = await DB.get('blobs', `thumb/${ph.id}`);
    const d = document.createElement('div');
    d.className = 'thumb';
    d.innerHTML = `<img alt=""><span>${esc(ph.item)}${ph.hole ? ' No.' + ph.hole : ''}</span>`;
    if (b) d.querySelector('img').src = URL.createObjectURL(b);
    th.appendChild(d);
  }
}

async function handleFiles(files, fromCamera) {
  if (!files || !files.length) return;
  const p = S.project, sh = S.shoot, it = curItem(), t = curTemplate();
  let saved = 0;
  try {
    for (const file of files) {
      busy('読み込み中…');
      const date = new Date(fromCamera ? Date.now() : (file.lastModified || Date.now())).toISOString();
      const rows = boardRows(date);
      const img = await loadImage(file);
      const composite = p.boardMode === 'composite';
      let params = null;
      if (composite) {
        params = initialParams(p, img.naturalWidth, img.naturalHeight, rows);
        if (p.boardAdjust) {
          busy(false);
          params = await openBoardEditor(img, rows, params, { cancelLabel: '破棄', okLabel: '保存' });
          if (!params) continue;          // 破棄
        }
        p.boardLast = { bx: params.bx, by: params.by, bw: params.bw };
        p.boardStyle = params.style; p.boardLayout = params.layout;
      }
      busy('保存中…');
      const cv = drawScaled(img, 2048);
      if (composite) composeBoardAt(cv, rows, params);
      const imgBlob = await canvasToBlob(cv, 0.88);
      const thumb = await canvasToBlob(drawScaled(cv, 360), 0.8);
      const id = uid();
      const name = itemName();
      const extra = [t.machine ? sh.machine : '', it.hole ? `孔No.${sh.hole}` : ''].filter(Boolean).join('　');
      const photo = {
        id, projectId: p.id, cat: sh.cat, item: name,
        hole: it.hole ? sh.hole : null, machine: t.machine ? sh.machine : '',
        note: sh.note, board: rows, boardComposed: composite, boardParams: params,
        desc: [name + (extra ? '　' + extra : ''), sh.note].filter(Boolean).join('\n'),
        takenAt: date, created: Date.now(), seq: Date.now() + Math.random(),
        inLedger: true, origType: file.type || 'image/jpeg', w: cv.width, h: cv.height,
      };
      await DB.put('blobs', file, `orig/${id}`);   // 原本（無加工）
      await DB.put('blobs', imgBlob, `img/${id}`);  // 台帳用（黒板合成）
      await DB.put('blobs', thumb, `thumb/${id}`);
      await DB.put('photos', photo);
      if (it.hole) {
        p.holeMap[holeKey()] = Math.max(p.holeMap[holeKey()] || 0, sh.hole);
        sh.hole += 1;
      }
      saved++;
    }
    await saveProject();
    if (saved) toast(`${saved}枚 保存しました`);
  } catch (e) {
    alert('保存に失敗しました：' + e.message);
  } finally {
    busy(false);
    renderShoot();
  }
}

/* ---------- 写真一覧 ---------- */
async function renderPhotos() {
  const list = sortPhotos(await DB.byProject(S.project.id));
  if (!list.length) { $('#tab').innerHTML = '<p class="empty">まだ写真がありません</p>'; return; }
  const groups = [];
  for (const ph of list) {
    let g = groups[groups.length - 1];
    if (!g || g.cat !== ph.cat) groups.push(g = { cat: ph.cat, items: [] });
    g.items.push(ph);
  }
  $('#tab').innerHTML = `<p class="sub">${list.length}枚（台帳に載せる：${list.filter(x => x.inLedger).length}枚）</p>` +
    groups.map(g => `
      <h3 class="grp">${esc(g.cat)}（${g.items.length}）</h3>
      ${g.items.map(ph => `
        <div class="card photo" data-id="${ph.id}">
          <img class="ph-thumb" data-view="${ph.id}" alt="">
          <div class="ph-body">
            <div class="ph-title">${esc(ph.item)}${ph.hole ? ' <b>No.' + ph.hole + '</b>' : ''}${ph.machine ? '<br><small>' + esc(ph.machine) + '</small>' : ''}</div>
            <div class="sub">${fmtDate(ph.takenAt, true)}</div>
            <textarea class="in desc" rows="2" data-desc="${ph.id}">${esc(ph.desc)}</textarea>
            <div class="ph-ops">
              <label class="chk"><input type="checkbox" data-led="${ph.id}" ${ph.inLedger ? 'checked' : ''}>台帳</label>
              ${ph.boardComposed ? `<button class="btn sm" data-board="${ph.id}">黒板</button>` : ''}
              <button class="btn sm" data-up="${ph.id}">↑</button>
              <button class="btn sm" data-dn="${ph.id}">↓</button>
              <button class="btn sm danger" data-del="${ph.id}">削除</button>
            </div>
          </div>
        </div>`).join('')}`).join('');

  const byId = Object.fromEntries(list.map(x => [x.id, x]));
  for (const img of document.querySelectorAll('.ph-thumb')) {
    DB.get('blobs', `thumb/${img.dataset.view}`).then(b => { if (b) img.src = URL.createObjectURL(b); });
    img.onclick = () => showPhoto(img.dataset.view);
  }
  document.querySelectorAll('[data-desc]').forEach(t => t.onchange = async () => {
    const ph = byId[t.dataset.desc]; ph.desc = t.value; await DB.put('photos', ph); toast('説明を保存しました', 1200);
  });
  document.querySelectorAll('[data-led]').forEach(c => c.onchange = async () => {
    const ph = byId[c.dataset.led]; ph.inLedger = c.checked; await DB.put('photos', ph);
  });
  const move = async (id, d) => {
    const ph = byId[id];
    const same = list.filter(x => x.cat === ph.cat);
    const i = same.indexOf(ph), j = i + d;
    if (j < 0 || j >= same.length) return;
    const o = same[j];[ph.seq, o.seq] = [o.seq, ph.seq];
    await DB.put('photos', ph); await DB.put('photos', o);
    renderPhotos();
  };
  document.querySelectorAll('[data-board]').forEach(b => b.onclick = () => reeditBoard(byId[b.dataset.board]));
  document.querySelectorAll('[data-up]').forEach(b => b.onclick = () => move(b.dataset.up, -1));
  document.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => move(b.dataset.dn, 1));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('この写真を削除しますか？（元に戻せません）')) return;
    const id = b.dataset.del;
    await DB.del('photos', id);
    for (const k of ['orig', 'img', 'thumb']) await DB.del('blobs', `${k}/${id}`);
    renderPhotos();
  });
}
/* 撮影済み写真の黒板を原本から合成し直す */
async function reeditBoard(ph) {
  const orig = await DB.get('blobs', `orig/${ph.id}`);
  if (!orig) { alert('原本が見つかりません'); return; }
  busy('読み込み中…');
  try {
    const img = await loadImage(orig);
    const p = S.project;
    const params = ph.boardParams || initialParams(p, img.naturalWidth, img.naturalHeight, ph.board);
    busy(false);
    const np = await openBoardEditor(img, ph.board, params, { cancelLabel: 'やめる', okLabel: '保存' });
    if (!np) return;
    busy('保存中…');
    const cv = drawScaled(img, 2048);
    composeBoardAt(cv, ph.board, np);
    await DB.put('blobs', await canvasToBlob(cv, 0.88), `img/${ph.id}`);
    await DB.put('blobs', await canvasToBlob(drawScaled(cv, 360), 0.8), `thumb/${ph.id}`);
    ph.boardParams = np; ph.w = cv.width; ph.h = cv.height;
    await DB.put('photos', ph);
    toast('黒板を変更しました');
  } catch (e) { alert('変更に失敗しました：' + e.message); }
  finally { busy(false); renderPhotos(); }
}
async function showPhoto(id) {
  const b = await DB.get('blobs', `img/${id}`);
  if (!b) return;
  const m = $('#modal');
  $('#modal-img').src = URL.createObjectURL(b);
  m.hidden = false;
  m.onclick = () => { m.hidden = true; URL.revokeObjectURL($('#modal-img').src); };
}

/* ---------- 台帳プレビュー ---------- */
async function renderLedger() {
  const p = S.project, token = S.renderToken;
  const list = sortPhotos(await DB.byProject(p.id)).filter(x => x.inLedger);
  if (token !== S.renderToken) return;
  if (!list.length) { $('#tab').innerHTML = '<p class="empty">台帳に載せる写真がありません<br>（「写真」タブで「台帳」にチェック）</p>'; return; }
  const pages = Math.ceil(list.length / 3);
  $('#tab').innerHTML = `
    <div class="ledger-head">
      <span class="sub">表紙＋${pages}ページ（写真 ${list.length} 枚）</span>
      <a class="btn sm" href="#/p/${p.id}/photos">写真を編集</a>
      <button class="btn sm primary" id="lpdf">PDF作成</button>
    </div>
    <div id="pages" class="pages"></div>
    <p class="sub center" id="lstat">作成中…</p>`;
  $('#lpdf').onclick = exportPdf;
  const box = $('#pages');
  const scale = Math.min(1, (box.clientWidth * (window.devicePixelRatio || 1)) / 1240);
  await LEDGER.preview(p, list, id => DB.get('blobs', `img/${id}`), scale,
    (cv, i, total) => {
      const d = document.createElement('div');
      d.className = 'page';
      d.appendChild(cv);
      const cap = document.createElement('div');
      cap.className = 'page-no';
      cap.textContent = i ? `${i} / ${total} ページ` : '表紙';
      d.appendChild(cap);
      box.appendChild(d);
    },
    () => token !== S.renderToken || !document.body.contains(box));
  const st = $('#lstat');
  if (st && token === S.renderToken) st.textContent = '';
}

/* ---------- 出力 ---------- */
function safeName(s) { return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_'); }
function renderOutput() {
  const p = S.project;
  $('#tab').innerHTML = `
    <section class="sec">
      <h3>写真台帳（PDF）</h3>
      <p class="sub">表紙＋A4縦・3枚/ページ。「写真」タブで「台帳」にチェックした写真が、区分順に並びます。</p>
      <button class="btn primary wide" id="pdf">写真台帳PDFを作成</button>
    </section>
    <section class="sec">
      <h3>写真データ（ZIP）</h3>
      <p class="sub">ファイル名：区分番号_区分_項目_孔No_連番.jpg</p>
      <label class="chk"><input type="checkbox" id="withOrig">原本（黒板合成前・無加工）も含める</label>
      <button class="btn wide" id="zip">写真ZIPを作成</button>
    </section>
    <section class="sec">
      <h3>バックアップ</h3>
      <p class="sub">${p.lastBackup ? '最終：' + fmtDate(p.lastBackup, true) : '<span class="warn">まだバックアップしていません</span>'}<br>
      iPhone・iPadでは、長期間アプリを開かないと端末内のデータが消えることがあります。保存先はファイルアプリやGoogleドライブ等にしてください。</p>
      <button class="btn primary wide" id="bk">バックアップを作成</button>
    </section>`;
  $('#pdf').onclick = exportPdf;
  $('#zip').onclick = exportZip;
  $('#bk').onclick = exportBackup;
}
async function exportPdf() {
  const p = S.project;
  const list = sortPhotos(await DB.byProject(p.id)).filter(x => x.inLedger);
  if (!list.length) { alert('台帳に載せる写真がありません'); return; }
  busy('台帳を作成中…');
  try {
    const pdf = await LEDGER.build(p, list, id => DB.get('blobs', `img/${id}`),
      (i, n) => busy(`台帳を作成中… ${i}/${n}ページ`));
    busy(false);
    await saveBlob(pdf, `写真台帳_${safeName(p.name)}_${fmtDate(new Date().toISOString()).replace(/\//g, '')}.pdf`);
  } catch (e) { busy(false); alert('作成に失敗しました：' + e.message); }
}
async function exportZip() {
  const p = S.project;
  const withOrig = $('#withOrig').checked;
  const list = sortPhotos(await DB.byProject(p.id));
  if (!list.length) { alert('写真がありません'); return; }
  busy('ZIPを作成中…');
  try {
    const files = [], cnt = {};
    for (const ph of list) {
      const ci = String(CAT_ORDER.indexOf(ph.cat) + 1).padStart(2, '0');
      const k = ph.cat + ph.item;
      cnt[k] = (cnt[k] || 0) + 1;
      const base = [ci, ph.cat, ph.item, ph.hole ? 'No' + ph.hole : '', String(cnt[k]).padStart(3, '0')].filter(Boolean).map(safeName).join('_');
      const img = await DB.get('blobs', `img/${ph.id}`);
      if (img) files.push({ name: `台帳用/${base}.jpg`, data: await toU8(img) });
      if (withOrig) {
        const o = await DB.get('blobs', `orig/${ph.id}`);
        const ext = /png/.test(ph.origType) ? 'png' : /heic|heif/.test(ph.origType) ? 'heic' : 'jpg';
        if (o) files.push({ name: `原本/${base}.${ext}`, data: await toU8(o) });
      }
    }
    const zip = makeZip(files);
    busy(false);
    await saveBlob(zip, `写真_${safeName(p.name)}.zip`);
  } catch (e) { busy(false); alert('作成に失敗しました：' + e.message); }
}
async function exportBackup() {
  const p = S.project;
  busy('バックアップを作成中…');
  try {
    const photos = await DB.byProject(p.id);
    const files = [];
    for (const ph of photos) {
      for (const k of ['orig', 'img', 'thumb']) {
        const b = await DB.get('blobs', `${k}/${ph.id}`);
        if (b) files.push({ name: `${k}/${ph.id}`, data: await toU8(b) });
      }
    }
    p.lastBackup = new Date().toISOString();
    const data = { app: 'jog-photo', version: 1, project: p, photos };
    files.unshift({ name: 'data.json', data: new TextEncoder().encode(JSON.stringify(data)) });
    const zip = makeZip(files);
    busy(false);
    await saveBlob(zip, `バックアップ_${safeName(p.name)}_${fmtDate(p.lastBackup).replace(/\//g, '')}.zip`);
    await saveProject();
    renderOutput();
  } catch (e) { busy(false); alert('バックアップに失敗しました：' + e.message); }
}
async function restoreBackup(file) {
  if (!file) return;
  busy('復元中…');
  try {
    const z = readZip(await file.arrayBuffer());
    if (!z['data.json']) throw new Error('バックアップファイルではありません');
    const data = JSON.parse(new TextDecoder().decode(z['data.json']));
    if (data.app !== 'jog-photo') throw new Error('バックアップファイルではありません');
    const exist = await DB.get('projects', data.project.id);
    busy(false);
    if (exist && !confirm(`「${data.project.name}」は既にあります。バックアップの内容で上書きしますか？`)) return;
    busy('復元中…');
    if (exist) {
      for (const ph of await DB.byProject(exist.id)) {
        await DB.del('photos', ph.id);
        for (const k of ['orig', 'img', 'thumb']) await DB.del('blobs', `${k}/${ph.id}`);
      }
    }
    for (const ph of data.photos) {
      for (const k of ['orig', 'img', 'thumb']) {
        const u = z[`${k}/${ph.id}`];
        if (u) await DB.put('blobs', new Blob([u], { type: k === 'orig' ? ph.origType : 'image/jpeg' }), `${k}/${ph.id}`);
      }
      await DB.put('photos', ph);
    }
    await DB.put('projects', data.project);
    busy(false);
    toast(`復元しました（写真 ${data.photos.length} 枚）`);
    renderHome();
  } catch (e) { busy(false); alert('復元に失敗しました：' + e.message); }
}

/* ---------- 設定 ---------- */
function renderSettings() {
  const p = S.project;
  const f = (k, l, ph = '') => `<label class="fld"><span>${l}</span><input class="in" data-k="${k}" value="${esc(p[k])}" placeholder="${esc(ph)}"></label>`;
  $('#tab').innerHTML = `
    <section class="sec">
      <h3>工事情報（黒板・台帳表紙に入ります）</h3>
      ${f('name', '工事名')}${f('kouji', '工種')}${f('site', '施工場所')}${f('client', '発注者')}
      ${f('period', '工期', '例：2026/12/01〜2026/12/10')}${f('contractor', '施工者')}
    </section>
    <section class="sec">
      <h3>黒板</h3>
      <label class="radio"><input type="radio" name="bm" value="composite" ${p.boardMode === 'composite' ? 'checked' : ''}>写真に合成する（民間工事）</label>
      <label class="radio"><input type="radio" name="bm" value="none" ${p.boardMode === 'none' ? 'checked' : ''}>合成しない（公共工事モード：実物の黒板を写し込む／原本を無加工で保存）</label>
      <label class="fld"><span>種類</span><select class="in" id="blay">
        ${Object.entries(BOARD_LAYOUTS).map(([v, l]) => `<option value="${v}" ${p.boardLayout === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <label class="fld"><span>色</span><select class="in" id="bsty">
        ${Object.entries(BOARD_STYLES).map(([v, s]) => `<option value="${v}" ${p.boardStyle === v ? 'selected' : ''}>${s.name}</option>`).join('')}
      </select></label>
      <label class="chk"><input type="checkbox" id="badj" ${p.boardAdjust ? 'checked' : ''}>撮影後に黒板の位置・大きさを調整する</label>
      <p class="sub">調整しない場合は、前回と同じ位置・大きさで保存します。${p.boardLast ? '' : '（前回位置なし：下の初期位置を使用）'}</p>
      <label class="fld"><span>初期位置</span><select class="in" id="bpos">
        ${[['bl', '左下'], ['br', '右下'], ['tl', '左上'], ['tr', '右上']].map(([v, l]) => `<option value="${v}" ${p.boardPos === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      <label class="fld"><span>初期の大きさ</span><select class="in" id="bsc">
        ${[[0.3, '小'], [0.4, '中'], [0.5, '大']].map(([v, l]) => `<option value="${v}" ${p.boardScale === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>
      ${p.boardLast ? '<button class="btn" id="breset">前回の位置を消して初期位置に戻す</button>' : ''}
    </section>
    <section class="sec">
      <h3>使用機械</h3>
      <div id="mlist">${p.machines.map((m, i) => `
        <div class="mrow"><input class="in" data-mn="${i}" value="${esc(m.name)}" placeholder="機械名"><input class="in" data-mm="${i}" value="${esc(m.model)}" placeholder="型式・能力"><button class="btn sm danger" data-mdel="${i}">×</button></div>`).join('')}
      </div>
      <button class="btn" id="madd">＋ 機械を追加</button>
    </section>
    <button class="btn primary wide" id="save">保存</button>
    <button class="btn danger wide" id="delp">この案件を削除</button>`;

  const collect = () => {
    document.querySelectorAll('[data-k]').forEach(i => { p[i.dataset.k] = i.value.trim(); });
    p.boardMode = document.querySelector('input[name=bm]:checked').value;
    p.boardPos = $('#bpos').value;
    p.boardScale = parseFloat($('#bsc').value);
    p.boardLayout = $('#blay').value;
    p.boardStyle = $('#bsty').value;
    p.boardAdjust = $('#badj').checked;
    p.machines = [...document.querySelectorAll('[data-mn]')].map(i => ({
      name: i.value.trim(), model: document.querySelector(`[data-mm="${i.dataset.mn}"]`).value.trim(),
    })).filter(m => m.name);
  };
  const rs = $('#breset');
  if (rs) rs.onclick = async () => { collect(); p.boardLast = null; await saveProject(); toast('初期位置に戻しました'); renderSettings(); };
  $('#madd').onclick = () => { collect(); p.machines.push({ name: '', model: '' }); renderSettings(); };
  document.querySelectorAll('[data-mdel]').forEach(b => b.onclick = () => {
    collect(); p.machines.splice(+b.dataset.mdel, 1); renderSettings();
  });
  $('#save').onclick = async () => {
    collect();
    if (!p.name) { alert('工事名を入力してください'); return; }
    await saveProject();
    $('#title').textContent = p.name;
    toast('保存しました');
  };
  $('#delp').onclick = async () => {
    const n = (await DB.byProject(p.id)).length;
    if (!confirm(`「${p.name}」と写真 ${n} 枚を削除します。元に戻せません。よろしいですか？`)) return;
    for (const ph of await DB.byProject(p.id)) {
      await DB.del('photos', ph.id);
      for (const k of ['orig', 'img', 'thumb']) await DB.del('blobs', `${k}/${ph.id}`);
    }
    await DB.del('projects', p.id);
    location.hash = '#/';
  };
}

/* ---------- 起動 ---------- */
$('#back').onclick = () => { location.hash = '#/'; };
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
route();
