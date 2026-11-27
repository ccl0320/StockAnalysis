/* ===== 盤中即時：經由使用者自己部署的 Cloudflare Worker 中轉 ===== */
const DEFAULT_PROXY = 'https://stock-proxy.ccl0320.workers.dev';
st.proxy = LS.get('proxy', DEFAULT_PROXY) || DEFAULT_PROXY;
st.intra = {};
const MINUTES = 271; // 09:00 ~ 13:30
const MIN_LABELS = Array.from({ length: MINUTES }, (_, i) => { const m = 540 + i; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); });
function mktOf(s) { return s.mkt === 'tpex' ? 'otc' : 'tse'; }
function marketOpen() { const t = new Date(Date.now() + 8 * 3600e3), d = t.getUTCDay(), m = t.getUTCHours() * 60 + t.getUTCMinutes(); return d >= 1 && d <= 5 && m >= 525 && m <= 815; }

async function loadIntraday(s) {
  const base = st.proxy.replace(/\/+$/, ''), q = '?id=' + encodeURIComponent(s.id) + '&mkt=' + mktOf(s);
  const [c, qt] = await Promise.allSettled([fetch(base + '/chart' + q).then(r => r.json()), fetch(base + '/quote' + q).then(r => r.json())]);
  const out = { t: Date.now() };
  if (c.status === 'fulfilled') {
    const r = c.value && c.value.chart && c.value.chart.result && c.value.chart.result[0];
    if (r && r.indicators && r.indicators.quote && r.indicators.quote[0]) {
      const ts = r.timestamp || [], qq = r.indicators.quote[0];
      const price = new Array(MINUTES).fill(null), vol = new Array(MINUTES).fill(0);
      ts.forEach((t, i) => { const m = Math.floor(((t + 28800) % 86400) / 60) - 540; if (m < 0 || m >= MINUTES) return; if (qq.close[i] != null) price[m] = qq.close[i]; vol[m] += (qq.volume[i] || 0) / 1000; });
      let last = null, lastIdx = -1; price.forEach((v, i) => { if (v != null) lastIdx = i; });
      for (let i = 0; i <= lastIdx; i++) { if (price[i] == null) price[i] = last; else last = price[i]; }
      const mt = r.meta || {};
      Object.assign(out, { price, vol, prev: mt.chartPreviousClose || mt.previousClose, last: mt.regularMarketPrice, hi: mt.regularMarketDayHigh, lo: mt.regularMarketDayLow });
      if (mt.regularMarketTime) { const tw = new Date((mt.regularMarketTime + 28800) * 1000).toISOString(); out.yTime = tw.slice(11, 19); out.yDate = tw.slice(0, 10).replace(/-/g, ''); }
      out.realtime = !!c.value.realtime; out.bestBid = mt.bid || null; out.bestAsk = mt.ask || null;
      if (mt.regularMarketVolume) out.yVol = Math.round(mt.regularMarketVolume / 1000);
    }
  }
  if (qt.status === 'fulfilled') {
    const m = qt.value && qt.value.msgArray && qt.value.msgArray[0];
    if (m) {
      const num = x => { const v = parseFloat(x); return isFinite(v) && v > 0 ? v : null; };
      const sp = x => String(x || '').split('_').filter(Boolean);
      Object.assign(out, {
        ask: sp(m.a).map(num), askv: sp(m.f).map(Number), bid: sp(m.b).map(num), bidv: sp(m.g).map(Number),
        qLast: num(m.z) || (m.trade && num(m.trade.z)), qPrev: num(m.y), qHi: num(m.h), qLo: num(m.l), qOpen: num(m.o), qVol: +m.v || null, qTime: m.t || '', qDate: m.d || ''
      });
    }
  }
  if (out.price && !out.qOpen && c.status === 'fulfilled') { const qq = c.value.chart.result[0].indicators.quote[0]; out.qOpen = (qq.open || []).find(x => x != null) || null; }
  if (!out.price && !out.ask) throw new Error('中轉服務沒有回傳資料，請確認網址是否正確。');
  st.intra[s.id] = out; return out;
}

function intraShell(s) {
  return '<section class="card" id="intraCard"><div class="row spread"><div><h2>盤中即時走勢</h2><p class="sub">1 分鐘分時・五檔掛單・開盤時間每 20 秒自動更新</p></div>' +
    '<div class="row"><button type="button" id="intraReload">重新整理</button><a class="pill" href="https://tw.stock.yahoo.com/quote/' + encodeURIComponent(s.id) + '" target="_blank" rel="noopener">Yahoo股市 ↗</a></div></div>' +
    '<div id="intraBody"><p class="msg">載入中…</p></div></section>';
}

function renderIntraday(s, force) {
  const body = document.getElementById('intraBody'); if (!body) return;
  if (!st.proxy) {
    body.innerHTML = '<p class="read neutral">還沒設定盤中資料中轉服務。照 <a href="https://github.com/ccl0320/StockAnalysis#盤中即時走勢設定" target="_blank" rel="noopener">GitHub 上的說明</a> 部署一個免費的 Cloudflare Worker，把網址貼到左側「即時資料設定」裡的「盤中中轉服務網址」，這裡就會出現分時圖與五檔。</p>';
    return;
  }
  const cached = st.intra[s.id];
  if (cached) drawIntraday(s, cached);
  if (force || !cached || Date.now() - cached.t > 20000) {
    loadIntraday(s).then(d => { if (st.sel === s.id) drawIntraday(s, d); })
      .catch(e => { if (st.sel === s.id && !st.intra[s.id]) body.innerHTML = '<p class="msg err">' + esc(e.message || '盤中資料載入失敗') + '</p>'; });
  }
}

function drawIntraday(s, d) {
  const body = document.getElementById('intraBody'); if (!body) return;
  const last = d.qLast || d.last, prev = d.qPrev || d.prev, hi = d.qHi || d.hi, lo = d.qLo || d.lo;
  const ch = last && prev ? last - prev : 0, cls = ch > 0 ? 'up' : ch < 0 ? 'down' : '';
  let h = '<div class="hero num" style="margin-bottom:6px"><span class="big ' + cls + '">' + fmtPrice(last) + '</span>' +
    '<span class="' + cls + '">' + (ch > 0 ? '▲' : ch < 0 ? '▼' : '') + fmtPrice(Math.abs(ch)) + '（' + (prev ? (ch / prev * 100).toFixed(2) : '0.00') + '%）</span>' +
    '<span class="meta">' + ((d.qDate || d.yDate) ? esc((d.qDate || d.yDate).slice(4, 6) + '/' + (d.qDate || d.yDate).slice(6)) + ' ' : '') + esc(d.qTime || d.yTime || '') + (marketOpen() ? '・盤中' : '・已收盤') + '</span></div>' +
    '<div class="kv num"><span><b>開盤</b>' + fmtPrice(d.qOpen) + '</span><span><b>最高</b><span class="up">' + fmtPrice(hi) + '</span></span><span><b>最低</b><span class="down">' + fmtPrice(lo) + '</span></span><span><b>昨收</b>' + fmtPrice(prev) + '</span><span><b>總量</b>' + ((d.qVol || d.yVol) ? (d.qVol || d.yVol).toLocaleString('en-US') + ' 張' : '—') + '</span></div>';
  if (d.price) {
    const vals = d.price.filter(v => v != null).concat(prev ? [prev] : []);
    let mn = Math.min(...vals), mx = Math.max(...vals); const pad = Math.max((mx - mn) * 0.12, prev * 0.002);
    mn -= pad; mx += pad;
    const vmax = Math.max(1, ...d.vol);
    h += '<div class="chart">' + chart({
      n: MINUTES, dates: MIN_LABELS, dfmt: x => x, label: '盤中分時走勢',
      panels: [
        { h: 220, min: mn, max: mx, items: [{ type: 'hline', v: prev, cls: 'hprev', tcls: '', label: '昨收 ' + fmtPrice(prev) }, { type: 'line', vals: d.price, cls: ch >= 0 ? 'lup' : 'ldn' }] },
        { h: 60, min: 0, max: vmax * 1.1, fmt: v => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v)), ticks: [0, Math.round(vmax)], items: [{ type: 'bars', vals: d.vol, cls: 'vbar' }] }
      ]
    }) + '</div>';
  }
  if (d.ask && d.bid) {
    const tot = (d.bidv || []).concat(d.askv || []).reduce((a, b) => a + (b || 0), 0) || 1;
    const bsum = (d.bidv || []).reduce((a, b) => a + (b || 0), 0), asum = (d.askv || []).reduce((a, b) => a + (b || 0), 0);
    h += '<div style="overflow-x:auto"><table class="lv num ob"><thead><tr><th>委買量</th><th class="r">買價</th><th>賣價</th><th class="r">委賣量</th></tr></thead><tbody>';
    for (let i = 0; i < 5; i++) {
      const bv = d.bidv[i] || 0, av = d.askv[i] || 0;
      h += '<tr><td><span class="obar b" style="width:' + Math.round(bv / tot * 200) + '%"></span>' + (bv || '') + '</td><td class="r up">' + fmtPrice(d.bid[i]) + '</td><td class="down">' + fmtPrice(d.ask[i]) + '</td><td class="r">' + (av || '') + '<span class="obar a" style="width:' + Math.round(av / tot * 200) + '%"></span></td></tr>';
    }
    h += '<tr><td><b>' + bsum + '</b></td><td></td><td></td><td class="r"><b>' + asum + '</b></td></tr></tbody></table></div>';
  }
  if (!d.ask) h += '<p class="msg">' + (d.bestBid ? '最佳買價 ' + fmtPrice(d.bestBid) + '・最佳賣價 ' + fmtPrice(d.bestAsk) + '。' : '') + '證交所五檔暫時無法取得，稍後會自動重試。</p>';
  if (d.price && !d.realtime) h += '<p class="msg err">目前分時資料來自 Yahoo 國際版，約延遲 20 分鐘。</p>';
  h += '<p class="sub" style="margin-top:8px">分時資料來自 Yahoo 財經、五檔來自證交所基本市況報導，經你的中轉服務取得；可能有數秒延遲，下單請以券商軟體為準。</p>';
  body.innerHTML = h;
}

document.addEventListener('click', e => { if (e.target.closest('#intraReload')) { const s = st.stocks[st.sel]; if (s) renderIntraday(s, true); } });
setInterval(() => {
  if (!st.proxy || !marketOpen() || document.visibilityState !== 'visible') return;
  const s = st.stocks[st.sel]; if (s && document.getElementById('intraBody')) renderIntraday(s, true);
}, 20000);
(function () {
  const inp = document.getElementById('proxyUrl'); if (!inp) return;
  inp.value = st.proxy;
  inp.addEventListener('change', () => { let v = inp.value.trim(); if (v && !/^https:\/\//.test(v)) v = 'https://' + v; inp.value = v; st.proxy = v; LS.set('proxy', v); st.intra = {}; renderDetail(); });
})();

/* ===== 自選清單與指標套用盤中報價 ===== */
st.quotes = {}; st.eff = {};
function yymmddToIso(n) { const x = String(n).padStart(6, '0'); return '20' + x.slice(0, 2) + '-' + x.slice(2, 4) + '-' + x.slice(4); }
function effStock(id) {
  const s = st.stocks[id]; if (!s) return null;
  const q = st.quotes[id];
  if (!q || !q.last || !q.date || q.date <= s.asOf) return s;
  const c = st.eff[id]; if (c && c.base === s && c.q === q) return c.s;
  const bar = [q.date, q.open || q.last, Math.max(q.hi || q.last, q.last), Math.min(q.lo || q.last, q.last), q.last];
  const d = s.d.concat([bar]);
  const w = s.w.slice(), lw = w[w.length - 1];
  if (lw && weekKey(yymmddToIso(lw[0])) === weekKey(yymmddToIso(q.date))) w[w.length - 1] = [q.date, lw[1], Math.max(lw[2], bar[2]), Math.min(lw[3], bar[3]), q.last];
  else w.push(bar);
  const v = s.v.slice(), lv = v[v.length - 1];
  if (lv && lv[1] > 0) { const r = q.last / lv[1]; v.push([q.date, q.last, lv[2] > 0 ? lv[2] * r : 0, lv[3] > 0 ? lv[3] * r : 0]); }
  const e = Object.assign({}, s, { d, w, v, asOf: q.date, liveBar: true });
  st.eff[id] = { base: s, q, s: e }; return e;
}
async function loadQuotes() {
  if (!st.proxy) return;
  const base = st.proxy.replace(/\/+$/, '');
  const num = x => { const v = parseFloat(x); return isFinite(v) && v > 0 ? v : null; };
  await Promise.all(st.watch.map(async id => {
    const s = st.stocks[id]; if (!s) return;
    try {
      // 報價以 Yahoo 為主（較穩定），證交所只用來顯示五檔
      const j = await fetch(base + '/chart?id=' + encodeURIComponent(id) + '&mkt=' + mktOf(s)).then(r => r.json());
      const r = j && j.chart && j.chart.result && j.chart.result[0]; if (!r || !r.meta) return;
      const mt = r.meta, qq = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
      const last = num(mt.regularMarketPrice); if (!last || !mt.regularMarketTime) return;
      const tw = new Date((mt.regularMarketTime + 28800) * 1000).toISOString();
      const open = (qq.open || []).find(x => x != null);
      st.quotes[id] = { last, prev: num(mt.chartPreviousClose || mt.previousClose), open: num(open), hi: num(mt.regularMarketDayHigh), lo: num(mt.regularMarketDayLow), date: +tw.slice(2, 10).replace(/-/g, ''), time: tw.slice(11, 19) };
    } catch (e) { }
  }));
  renderList();
  const keep = st.intra[st.sel]; renderDetail();
}
setTimeout(loadQuotes, 300);
setInterval(() => { if (st.proxy && marketOpen() && document.visibilityState === 'visible') loadQuotes(); }, 20000);
