/* ===== 資料抓取（FinMind 開放資料） ===== */
function ymd(s) { return +s.slice(2).replace(/-/g, ''); }
function weekKey(s) { const dt = new Date(s + 'T00:00:00Z'); return new Date(dt - ((dt.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); }
function buildStock(info, prices, pers) {
  prices = prices.filter(p => p.close > 0 && p.max > 0).sort((a, b) => a.date < b.date ? -1 : 1);
  pers = pers.slice().sort((a, b) => a.date < b.date ? -1 : 1);
  const d = prices.map(p => [ymd(p.date), p.open, p.max, p.min, p.close]);
  const w = []; let cur = null, key = null;
  for (const p of prices) {
    const k = weekKey(p.date);
    if (k !== key) { if (cur) w.push(cur); key = k; cur = [ymd(p.date), p.open, p.max, p.min, p.close]; }
    else { cur[0] = ymd(p.date); cur[2] = Math.max(cur[2], p.max); cur[3] = Math.min(cur[3], p.min); cur[4] = p.close; }
  }
  if (cur) w.push(cur);
  const closeBy = new Map(prices.map(p => [p.date, p.close]));
  const v = []; key = null; let n = 0;
  for (const e of pers) {
    const c = closeBy.get(e.date); if (!c) continue; const k = weekKey(e.date);
    const row = [ymd(e.date), c, e.PER, e.PBR];
    if (k !== key) { v.push(row); key = k; } else v[v.length - 1] = row;
  }
  const v2 = v.filter((r, i) => (v.length - 1 - i) % 2 === 0);
  return { id: info.stock_id, name: info.stock_name, ind: info.industry_category, mkt: info.type, asOf: d.length ? d[d.length - 1][0] : 0, d: d.slice(-260), w: w.slice(-260), v: v2 };
}
async function fmGet(ds, id, start, token) {
  const u = 'https://api.finmindtrade.com/api/v4/data?dataset=' + ds + '&data_id=' + encodeURIComponent(id) + (start ? '&start_date=' + start : '') + (token ? '&token=' + encodeURIComponent(token) : '');
  const r = await fetch(u); const j = await r.json(); if (j.status !== 200) throw new Error(j.msg || ('HTTP ' + r.status)); return j.data;
}
async function fetchStock(id, token) {
  const s = new Date(Date.now() - 5.2 * 365 * 864e5).toISOString().slice(0, 10);
  const [info, prices, pers] = await Promise.all([fmGet('TaiwanStockInfo', id, null, token), fmGet('TaiwanStockPrice', id, s, token), fmGet('TaiwanStockPER', id, s, token)]);
  if (!prices.length) throw new Error('查無 ' + id + ' 的股價資料');
  const inf = info.find(x => x.type === 'twse') || info[0] || { stock_id: id, stock_name: id, industry_category: '' };
  return buildStock(inf, prices, pers);
}

/* ===== 狀態 ===== */
const LS = {
  get(k, def) { try { const v = localStorage.getItem('lhr.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('lhr.' + k, JSON.stringify(v)); } catch (e) { } }
};
const DEFAULT_WL = ['2330', '2308', '2317', '2881', '2002'];
const st = {
  stocks: {}, source: {}, watch: LS.get('watch', DEFAULT_WL), mode: LS.get('mode', 'pb'), sel: LS.get('sel', '2330'),
  riverKind: 'pb', live: null, snapAsOf: null
};
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cache = {};
function A(id) { const s = effStock(id); if (!s) return null; if (!cache[id] || cache[id].s !== s) cache[id] = { s, a: analyze(s) }; return cache[id].a; }
function msg(t, err) { const m = $('#msg'); m.textContent = t || ''; m.className = 'msg' + (err ? ' err' : ''); }

/* ===== SVG 圖表 ===== */
function niceTicks(min, max, n) {
  const span = max - min || 1, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0;
  const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10)); return out;
}
function chart(o) {
  // o: {n, dates, panels:[{h, min, max, ticks, fmt, items:[]}], W}
  const W = o.W || 760, L = 6, R = 58, T = 8, B = 20, GAP = 10;
  const H = T + o.panels.reduce((a, p) => a + p.h, 0) + GAP * (o.panels.length - 1) + B;
  const pw = W - L - R, n = o.n, xs = pw / n, x = i => L + (i + 0.5) * xs;
  let out = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.label || '') + '">';
  let top = T;
  for (const p of o.panels) {
    const y = v => top + (1 - (v - p.min) / (p.max - p.min)) * p.h;
    const clamp = v => Math.max(top, Math.min(top + p.h, y(v)));
    const ticks = p.ticks || niceTicks(p.min, p.max, 4);
    for (const t of ticks) { const yy = y(t); if (yy < top - 1 || yy > top + p.h + 1) continue; out += '<line class="grid" x1="' + L + '" x2="' + (L + pw) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/><text x="' + (L + pw + 6) + '" y="' + (yy + 3.5).toFixed(1) + '">' + esc((p.fmt || fmtPrice)(t)) + '</text>'; }
    for (const it of p.items) {
      if (it.type === 'shade') { out += '<rect class="shade" x="' + (L + it.from * xs).toFixed(1) + '" y="' + top + '" width="' + ((it.to - it.from) * xs).toFixed(1) + '" height="' + p.h + '"/>'; }
      if (it.type === 'band') {
        let seg = [];
        const flush = () => { if (seg.length > 1) { const up = seg.map(i => x(i).toFixed(1) + ',' + clamp(it.hi[i]).toFixed(1)); const dn = seg.slice().reverse().map(i => x(i).toFixed(1) + ',' + clamp(it.lo[i]).toFixed(1)); out += '<polygon class="' + it.cls + '" points="' + up.concat(dn).join(' ') + '"/>'; } seg = []; };
        for (let i = 0; i < n; i++) { if (it.lo[i] == null || it.hi[i] == null) flush(); else seg.push(i); } flush();
      }
      if (it.type === 'candle') {
        const bw = Math.max(1, xs * 0.62);
        it.bars.forEach((b, i) => {
          const upc = b[4] >= b[1], cx = x(i), yo = y(b[1]), yc = y(b[4]);
          out += '<line class="' + (upc ? 'wick-u' : 'wick-d') + '" x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + y(b[2]).toFixed(1) + '" y2="' + y(b[3]).toFixed(1) + '"/>';
          out += '<rect class="' + (upc ? 'cu' : 'cd') + '" x="' + (cx - bw / 2).toFixed(1) + '" y="' + Math.min(yo, yc).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, Math.abs(yc - yo)).toFixed(1) + '"/>';
        });
      }
      if (it.type === 'bars') {
        const bw = Math.max(0.6, xs * 0.8);
        it.vals.forEach((v, i) => { if (!v) return; const yy = y(v); out += '<rect class="' + it.cls + '" x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + yy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, top + p.h - yy).toFixed(1) + '"/>'; });
      }
      if (it.type === 'line') {
        let d = '', pen = false;
        it.vals.forEach((v, i) => { if (v == null || !isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + clamp(v).toFixed(1); pen = true; });
        out += '<path class="' + it.cls + '" d="' + d + '"/>';
      }
      if (it.type === 'hline') {
        const yy = y(it.v); if (yy < top || yy > top + p.h) continue;
        const x1 = it.from != null ? x(it.from) : L;
        out += '<line class="' + it.cls + '" x1="' + x1.toFixed(1) + '" x2="' + (L + pw) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/>';
        if (it.label) out += '<text class="' + (it.tcls || '') + '" x="' + (x1 + 4).toFixed(1) + '" y="' + (yy - 4).toFixed(1) + '">' + esc(it.label) + '</text>';
      }
      if (it.type === 'mark') {
        const cx = x(it.i), yy = y(it.v), up = it.below;
        const tip = up ? yy + 6 : yy - 6, base = up ? tip + 8 : tip - 8;
        out += '<path class="' + it.cls + '" d="M' + cx.toFixed(1) + ' ' + tip.toFixed(1) + 'L' + (cx - 5).toFixed(1) + ' ' + base.toFixed(1) + 'L' + (cx + 5).toFixed(1) + ' ' + base.toFixed(1) + 'Z"/>';
        if (it.text) out += '<text class="' + it.tcls + '" text-anchor="middle" x="' + cx.toFixed(1) + '" y="' + (up ? base + 12 : base - 4).toFixed(1) + '">' + esc(it.text) + '</text>';
      }
    }
    top += p.h + GAP;
  }
  // 日期刻度
  const k = Math.max(1, Math.round(n / 6));
  for (let i = 0; i < n; i += k) out += '<text text-anchor="' + (i === 0 ? 'start' : 'middle') + '" x="' + (i === 0 ? 6 : x(i)).toFixed(1) + '" y="' + (H - 5) + '">' + esc(o.dfmt ? o.dfmt(o.dates[i]) : shortDate(o.dates[i])) + '</text>';
  return out + '</svg>';
}
function yearMonth(n) { const s = String(n).padStart(6, '0'); return '20' + s.slice(0, 2) + '/' + s.slice(2, 4); }

/* ===== 渲染：自選清單 ===== */
function gradeChip(g, label) { return g == null ? '<span class="chip g gx">' + (label || '不適用') + '</span>' : '<span class="chip g g' + g + '">' + GRADES[g] + '</span>'; }
function toneChip(tone, text) { return '<span class="chip ' + tone + '">' + esc(text) + '</span>'; }
function pctS(m) { const x = (m - 1) * 100; return (x >= 0 ? '+' : '') + x.toFixed(1) + '%'; }
function tempOf(id) {
  const a = A(id); if (!a) return null;
  if (st.mode === 'wk') return { g: a.wk.grade, txt: '週K ' + a.wk.k.toFixed(0) };
  if (a.etf) { const r = a.ma; return { g: r.grade, txt: '均線乖離 ' + (r.cur > 0 ? pctS(r.cur) : '—'), warn: r.fitTone }; }
  const r = a[st.mode]; return { g: r.grade, txt: (st.mode === 'pe' ? '本益比 ' : '淨值比 ') + (r.cur > 0 ? r.cur.toFixed(2) : '—'), warn: r.fitTone };
}
function renderList() {
  document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === st.mode)));
  const ul = $('#wl'); let h = '';
  for (const id of st.watch) {
    const s = effStock(id);
    if (!s) { h += '<li data-id="' + esc(id) + '"><div><span class="nm">' + esc(id) + '</span><span class="id">載入中或無資料</span></div><span></span><button class="del" data-del="' + esc(id) + '" aria-label="移除 ' + esc(id) + '">×</button></li>'; continue; }
    const a = A(id), d = s.d, c = d[d.length - 1][4], pc = d[d.length - 2] ? d[d.length - 2][4] : c, ch = (c - pc) / pc * 100;
    const t = tempOf(id);
    h += '<li role="option" data-id="' + esc(id) + '" aria-selected="' + (id === st.sel) + '" tabindex="0">' +
      '<div><span class="nm">' + esc(s.name) + '</span><span class="id">' + esc(id) + '</span></div>' +
      '<div class="px num"><span>' + fmtPrice(c) + '</span> <span class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%</span></div>' +
      '<button class="del" data-del="' + esc(id) + '" aria-label="移除 ' + esc(s.name) + '">×</button>' +
      '<div class="tags">' + gradeChip(t.g) + '<span class="chip neutral num">' + esc(t.txt) + '</span>' + toneChip(a.dt.tone, a.dt.state) + toneChip(a.wk.tone, '週KD ' + a.wk.state) + (t.warn && t.warn !== 'ok' ? '<span class="chip neutral">⚠ 河流圖參考性低</span>' : '') + '</div></li>';
  }
  ul.innerHTML = h || '<li>清單是空的，輸入代號加入股票。</li>';
}

/* ===== 渲染：個股 ===== */
function renderDetail() {
  const el = $('#detail'); const id = st.sel, s = effStock(id);
  if (!s) { el.innerHTML = '<section class="card"><h2>選一檔股票</h2><p class="sub">從左側自選清單點一檔股票，這裡會顯示龍虎線、週KD與河流圖。</p></section>'; return; }
  const a = A(id), d = s.d, c = d[d.length - 1][4], pc = d[d.length - 2] ? d[d.length - 2][4] : c, ch = c - pc;
  const pb = a.pb, pe = a.pe, wk = a.wk, dt = a.dt;
  // 綜合解讀，依 淨值比 → 本益比 → 週KD
  const order = a.etf ? [['均線乖離', a.ma.grade, a.ma.fitTone], ['週KD', wk.grade, 'ok']] : [['淨值比', pb.grade, pb.fitTone], ['本益比', pe.grade, pe.fitTone], ['週KD', wk.grade, 'ok']];
  const usable = order.filter(o => o[1] != null && o[2] !== 'bad');
  let verdict = '三種溫度計都不適用，請改看龍虎線與基本面。';
  if (usable.length) {
    const first = usable[0]; const g = first[1];
    verdict = '以「' + first[0] + '」為主：目前' + GRADES[g] + '。' + (g <= 1 ? '可依計畫分批入手。' : g === 3 ? '偏貴，可考慮調節或出場。' : '價格合理，持有者續抱、新買者不急。');
    const others = usable.slice(1).map(o => o[0] + GRADES[o[1]]).join('、'); if (others) verdict += '（其他：' + others + '）';
  }
  let h = '<section class="card"><div class="hero"><div><span class="big">' + esc(s.name) + '</span> <span class="num" style="color:var(--muted)">' + esc(s.id) + '</span></div>' +
    '<div class="num"><span class="big">' + fmtPrice(c) + '</span> <span class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '▲' : '▼') + fmtPrice(Math.abs(ch)) + '（' + (ch / pc * 100).toFixed(2) + '%）</span></div>' +
    '<div class="meta">' + esc(s.ind || '') + (s.liveBar ? '・盤中即時 ' + esc(st.quotes[id].time || '') + '（指標含今日盤中走勢）' : '・資料日 ' + fmtDate(s.asOf) + '・' + (st.source[id] === 'live' ? '收盤資料' : '內建快照')) + '</div></div>' +
    (a.etf ? '<div class="kv num" style="margin-top:6px"><span><b>類型</b>ETF</span><span><b>' + a.ma.L + ' 週均線</b>' + fmtPrice(a.ma.curBase) + '</span><span><b>均線乖離</b>' + (a.ma.cur > 0 ? pctS(a.ma.cur) : '—') + '</span><span><b>歷史分位</b>' + (a.ma.pct != null ? Math.round(a.ma.pct * 100) + '%' : '—') + '</span></div>' :
    '<div class="kv num" style="margin-top:6px"><span><b>本益比</b>' + (pe.cur > 0 ? pe.cur.toFixed(2) : '—') + '</span><span><b>5年分位</b>' + (pe.pct != null ? Math.round(pe.pct * 100) + '%' : '—') + '</span><span><b>淨值比</b>' + (pb.cur > 0 ? pb.cur.toFixed(2) : '—') + '</span><span><b>5年分位</b>' + (pb.pct != null ? Math.round(pb.pct * 100) + '%' : '—') + '</span><span><b>EPS(近四季)</b>' + (pe.curBase ? pe.curBase.toFixed(2) : '—') + '</span><span><b>每股淨值</b>' + (pb.curBase ? pb.curBase.toFixed(2) : '—') + '</span></div>') +
    '<div class="summary">' +
    (a.etf ? cell('① 均線乖離河流', gradeChip(a.ma.grade), a.ma.fit) + cell('本益比／淨值比', '<span class="chip neutral">ETF 不適用</span>', '') : cell('① 淨值比河流', gradeChip(pb.grade), pb.fit) + cell('② 本益比河流', gradeChip(pe.grade), pe.fit)) + cell('③ 週KD', gradeChip(wk.grade), toneChip(wk.tone, wk.state)) + cell('天龍／地虎', toneChip(dt.tone, dt.state), dt.dragon ? '天龍 ' + fmtPrice(dt.dragon.p) : dt.tiger ? '地虎 ' + fmtPrice(dt.tiger.p) : '') +
    '</div><p class="read ' + (usable.length && usable[0][1] <= 1 ? 'buy' : usable.length && usable[0][1] === 3 ? 'sell' : 'neutral') + '">' + esc(verdict) + '</p></section>';
  h += intraShell(s);

  // 卡1：天龍地虎
  const N = d.length, from = Math.max(0, N - 90), bars = d.slice(from), off = from;
  const win0 = dt.start - off;
  const lo = Math.min(...bars.map(b => b[3])), hi = Math.max(...bars.map(b => b[2])), padv = (hi - lo) * 0.08;
  const items = [{ type: 'shade', from: win0, to: bars.length }, { type: 'candle', bars }];
  if (dt.dragon) items.push({ type: 'hline', v: dt.dragon.p, cls: 'hdr', tcls: 'tdr', from: dt.dragon.i - off, label: '天龍 ' + fmtPrice(dt.dragon.p) });
  if (dt.tiger) items.push({ type: 'hline', v: dt.tiger.p, cls: 'htg', tcls: 'ttg', from: dt.tiger.i - off, label: '地虎 ' + fmtPrice(dt.tiger.p) });
  const kdItems = [{ type: 'shade', from: win0, to: bars.length }, { type: 'hline', v: 75, cls: 'hz' }, { type: 'hline', v: 25, cls: 'hz' },
  { type: 'line', vals: dt.K.slice(from), cls: 'lk' }, { type: 'line', vals: dt.D.slice(from), cls: 'ld' }];
  for (const e of dt.events) kdItems.push({ type: 'mark', i: e.i - off, v: e.t === 'dragon' ? dt.K[e.i] : dt.K[e.i], below: e.t === 'tiger', cls: e.t === 'dragon' ? 'ms' : 'mb', tcls: e.t === 'dragon' ? 'ts' : 'tb', text: e.t === 'dragon' ? '龍' : '虎' });
  h += '<section class="card"><h2>天龍／地虎線</h2><p class="sub">日 KD・區間 60 個交易日（淺色底）・適合波段操作的個股</p>' +
    '<div class="chart">' + chart({ n: bars.length, dates: bars.map(b => b[0]), label: '日K與天龍地虎線', panels: [{ h: 220, min: lo - padv, max: hi + padv, items }, { h: 90, min: 0, max: 100, ticks: [0, 25, 50, 75, 100], fmt: v => String(v), items: kdItems }] }) + '</div>' +
    '<div class="legend"><span><i style="background:var(--dragon)"></i>天龍線（高檔死叉）</span><span><i style="background:var(--tiger)"></i>地虎線（低檔金叉）</span><span><i style="background:var(--k)"></i>K</span><span><i style="background:var(--d)"></i>D</span></div>' +
    '<p class="read ' + dt.tone + '">' + esc(dt.text) + '</p></section>';

  // 卡2：週KD
  const W = s.w, wf = Math.max(0, W.length - 60), wb = W.slice(wf);
  const cutI = wb.findIndex(b => b[0] >= wk.cutoff);
  const wlo = Math.min(...wb.map(b => b[3])), whi = Math.max(...wb.map(b => b[2])), wp = (whi - wlo) * 0.1;
  const wItems = [{ type: 'shade', from: cutI < 0 ? wb.length : cutI, to: wb.length }, { type: 'candle', bars: wb }];
  const wkItems = [{ type: 'shade', from: cutI < 0 ? wb.length : cutI, to: wb.length }, { type: 'hline', v: 75, cls: 'hz' }, { type: 'hline', v: 25, cls: 'hz' }, { type: 'line', vals: wk.K.slice(wf), cls: 'lk' }, { type: 'line', vals: wk.D.slice(wf), cls: 'ld' }];
  for (const g of wk.sigs) { if (g.i < wf) continue; const b = W[g.i]; wItems.push({ type: 'mark', i: g.i - wf, v: g.t === 'buy' ? b[3] : b[2], below: g.t === 'buy', cls: g.t === 'buy' ? 'mb' : 'ms', tcls: g.t === 'buy' ? 'tb' : 'ts', text: g.t === 'buy' ? '買' : '賣' }); }
  h += '<section class="card"><h2>週KD 買賣訊號</h2><p class="sub">週 KD・看最近 120 個交易日（淺色底）・紅色買訊／綠色賣訊</p>' +
    '<div class="chart">' + chart({ n: wb.length, dates: wb.map(b => b[0]), label: '週K與週KD訊號', panels: [{ h: 200, min: wlo - wp, max: whi + wp, items: wItems }, { h: 90, min: 0, max: 100, ticks: [0, 25, 50, 75, 100], fmt: v => String(v), items: wkItems }] }) + '</div>' +
    '<div class="legend"><span style="color:var(--up)">▲ 紅色買訊（低檔金叉）</span><span style="color:var(--down)">▼ 綠色賣訊（高檔死叉）</span><span>週 K ' + wk.k.toFixed(1) + '・D ' + wk.d.toFixed(1) + '</span></div>' +
    '<div class="thermo">' + GRADES.map((g, i) => '<span class="g' + i + (i === wk.grade ? ' on' : '') + '">' + g + '</span>').join('') + '</div>' +
    '<p class="read ' + wk.tone + '">' + esc(wk.text) + '</p></section>';

  // 卡3：河流圖
  const etf = !!a.etf, r = etf ? a.ma : st.riverKind === 'pe' ? pe : pb, V = etf ? s.w.map(b => [b[0], b[4]]) : s.v, vn = V.length;
  const levels = r.q.map(m => r.base.map(b => b == null ? null : b * m));
  const top = levels[4].filter(x => x != null), closes = V.map(x => x[1]);
  let rmax = Math.max(...closes, ...(top.length ? top : [0])), rmin = Math.min(...closes, ...levels[0].filter(x => x != null));
  rmax = Math.min(rmax, Math.max(...closes) * 1.6); rmin = Math.max(0, Math.min(rmin, Math.min(...closes) * 0.8)); const rp = (rmax - rmin) * 0.05;
  const rItems = [];
  for (let k = 0; k < 4; k++) rItems.push({ type: 'band', lo: levels[k], hi: levels[k + 1], cls: 'b' + k });
  for (let k = 0; k < 5; k++) rItems.push({ type: 'line', vals: levels[k], cls: 'edge' });
  rItems.push({ type: 'line', vals: closes, cls: 'lp' });
  const mname = etf ? '均線乖離' : st.riverKind === 'pe' ? '本益比' : '淨值比';
  h += '<section class="card"><div class="row spread"><div><h2>' + mname + '河流圖</h2><p class="sub">' + (etf ? 'ETF 沒有本益比與淨值比，改看股價相對 ' + r.L + ' 週均線的乖離程度・每週一點' : '近 5 年・每兩週一點') + '・色帶由下而上：特價／便宜／合理／昂貴</p></div>' +
    (etf ? '' : '<div class="seg" role="group" aria-label="河流圖種類" id="riverSeg"><button type="button" data-k="pb" aria-pressed="' + (st.riverKind === 'pb') + '">淨值比</button><button type="button" data-k="pe" aria-pressed="' + (st.riverKind === 'pe') + '">本益比</button></div>') + '</div>';
  if (r.n < 20) {
    h += '<p class="read neutral">歷史資料不足，無法畫出' + mname + '河流圖。</p>';
  } else {
    h += '<div class="chart">' + chart({ n: vn, dates: V.map(x => x[0]), dfmt: yearMonth, label: mname + '河流圖', panels: [{ h: 240, min: rmin - rp, max: rmax + rp, items: rItems }] }) + '</div>' +
      '<div class="legend">' + GRADES.map((g, i) => '<span><i style="background:var(--g' + i + ');height:8px"></i>' + g + '</span>').join('') + '<span><i style="background:var(--ink)"></i>股價</span></div>' +
      '<div class="thermo">' + GRADES.map((g, i) => '<span class="g' + i + (i === r.grade ? ' on' : '') + '">' + g + '</span>').join('') + '</div>' +
      '<div style="overflow-x:auto"><table class="lv num"><thead><tr><th>等級</th><th>' + mname + '區間</th><th class="r">換算股價（以目前' + (etf ? r.L + ' 週均線' : st.riverKind === 'pe' ? 'EPS' : '每股淨值') + '）</th></tr></thead><tbody>' +
      [0, 1, 2, 3].map(i => {
        const lo = i === 0 ? null : r.q[i], hi = i === 3 ? null : r.q[i + 1];
        const f = etf ? pctS : x => x.toFixed(2);
        const rng = (lo == null ? '< ' + f(hi) : hi == null ? '≥ ' + f(lo) : f(lo) + '～' + f(hi)) + (etf ? '' : ' 倍');
        const pr = r.prices ? (lo == null ? '低於 ' + fmtPrice(r.prices[1]) : hi == null ? '高於 ' + fmtPrice(r.prices[3]) : fmtPrice(r.prices[i]) + '～' + fmtPrice(r.prices[i + 1])) : '—';
        return '<tr' + (i === r.grade ? ' style="font-weight:700"' : '') + '><td>' + gradeChip(i) + '</td><td>' + rng + '</td><td class="r">' + pr + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    h += '<p class="read ' + (r.grade == null ? 'neutral' : r.grade <= 1 ? 'buy' : r.grade === 3 ? 'sell' : 'neutral') + '">目前' + mname + ' ' + (r.cur > 0 ? (etf ? pctS(r.cur) + '（股價 ' + fmtPrice(c) + '／均線 ' + fmtPrice(r.curBase) + '）' : r.cur.toFixed(2) + ' 倍') + '，位於' + (etf && r.n < 200 ? '上市以來' : '近 5 年') + '第 ' + Math.round(r.pct * 100) + ' 百分位，屬「' + GRADES[r.grade] + '」。' : '無資料。') + '</p>';
  }
  h += '<div class="fit ' + r.fitTone + '"><b>河流圖適用性：' + r.fit + '</b>' + (r.warns.length ? '<ul>' + r.warns.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul>' : '<div style="color:var(--muted)">' + (etf ? '歷史樣本足夠，可以參考。均線乖離只反映價格相對近期的高低，不代表基金本身的價值。' : '獲利與評價區間都算穩定，可以參考。') + '</div>') + '</div></section>';
  el.innerHTML = h;
  renderIntraday(s);

  function cell(lab, main, sub) { return '<div class="cell"><span class="lab">' + lab + '</span><span>' + main + '</span><span style="font-size:.78rem;color:var(--muted)">' + (sub || '') + '</span></div>'; }
}
function renderStatus() {
  const live = Object.values(st.source).filter(x => x === 'live').length;
  let h = '';
  if (st.live === true) h += '<span class="pill"><span class="dot live"></span>即時資料（FinMind）</span>';
  else h += '<span class="pill"><span class="dot snap"></span>內建快照 ' + (st.snapAsOf ? fmtDate(st.snapAsOf) : '') + '</span>';
  if (st.live === false) h += '<span>此環境無法連網，加入新股票請用單檔版</span>';
  $('#status').innerHTML = h;
}
function renderAll() { renderStatus(); renderList(); renderDetail(); }

/* ===== 載入 ===== */
async function loadSnapshot() {
  try {
    const embedded = document.getElementById('snapdata');
    const snap = embedded && embedded.textContent.trim().length > 2 ? JSON.parse(embedded.textContent) : await (await fetch('snapshot.json')).json();
    for (const [id, s] of Object.entries(snap)) { if (!st.stocks[id]) { st.stocks[id] = s; st.source[id] = 'snap'; } st.snapAsOf = Math.max(st.snapAsOf || 0, s.asOf); }
  } catch (e) { }
  const cached = LS.get('cache', {});
  for (const [id, s] of Object.entries(cached)) { if (!st.stocks[id] || st.stocks[id].asOf < s.asOf) { st.stocks[id] = s; st.source[id] = 'live'; } }
}
function saveCache() { const c = {}; for (const id of st.watch) if (st.source[id] === 'live') c[id] = st.stocks[id]; LS.set('cache', c); }
async function refresh(ids, quiet) {
  const token = LS.get('token', '');
  for (const id of ids) {
    try {
      if (!quiet) msg('正在抓取 ' + id + '…');
      const s = await fetchStock(id, token); st.stocks[id] = s; st.source[id] = 'live'; st.live = true;
    } catch (e) {
      if (e instanceof TypeError) { st.live = false; if (!quiet) msg(st.stocks[id] ? '此環境無法連網，維持內建快照資料。' : '此環境無法連網，抓不到 ' + id + '。請下載單檔版用瀏覽器開啟，或請 Claude 更新快照。', !st.stocks[id]); renderAll(); return false; }
      msg(id + '：' + e.message, true);
    }
    renderAll();
  }
  saveCache(); if (!quiet) msg('已更新。'); return true;
}

document.addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); st.watch = st.watch.filter(x => x !== del.dataset.del); LS.set('watch', st.watch); if (st.sel === del.dataset.del) st.sel = st.watch[0]; renderAll(); return; }
  const li = e.target.closest('#wl li[data-id]'); if (li) { st.sel = li.dataset.id; LS.set('sel', st.sel); renderAll(); return; }
  const m = e.target.closest('#modeSeg button'); if (m) { st.mode = m.dataset.mode; LS.set('mode', st.mode); renderList(); return; }
  const rk = e.target.closest('#riverSeg button'); if (rk) { st.riverKind = rk.dataset.k; renderDetail(); return; }
});
document.addEventListener('keydown', e => { const li = e.target.closest && e.target.closest('#wl li[data-id]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); li.click(); } });
$('#addForm').addEventListener('submit', async e => {
  e.preventDefault(); const id = $('#addId').value.replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\s/g, '').toUpperCase(); if (!/^[0-9A-Z]{4,6}$/.test(id)) { msg('請輸入 4～6 碼的股票或 ETF 代號，例如 2330、0050、00981A。', true); return; }
  if (!st.watch.includes(id)) st.watch.push(id); LS.set('watch', st.watch); st.sel = id; LS.set('sel', id); $('#addId').value = ''; renderAll();
  await refresh([id]);
});
$('#refreshBtn').addEventListener('click', () => refresh(st.watch.slice()));
$('#tok').value = LS.get('token', '');
$('#tok').addEventListener('change', e => LS.set('token', e.target.value.trim()));

(async function init() {
  await loadSnapshot();
  if (!st.stocks[st.sel]) st.sel = st.watch.find(id => st.stocks[id]) || st.watch[0];
  renderAll();
  // 嘗試即時更新（在 claude.ai 內會被擋下，改用快照）
  await refresh(st.watch.slice(), true);
})();
