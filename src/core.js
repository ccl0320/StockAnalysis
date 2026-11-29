/* ===== 計算核心（本工具自行定義的演算法） ===== */
const GRADES = ['特價', '便宜', '合理', '昂貴'];
const CYCLICAL = ['鋼鐵工業', '航運業', '建材營造', '建材營造業', '油電燃氣業', '化學工業', '塑膠工業', '水泥工業', '造紙工業', '橡膠工業', '玻璃陶瓷', '汽車工業'];

function fmtDate(n) { const s = String(n).padStart(6, '0'); return '20' + s.slice(0, 2) + '/' + s.slice(2, 4) + '/' + s.slice(4); }
function shortDate(n) { const s = String(n).padStart(6, '0'); return s.slice(2, 4) + '/' + s.slice(4); }

// KD(9,3,3)：RSV 用 9 根K棒的最高/最低，K、D 以 1/3 平滑
function calcKD(bars, n) {
  n = n || 9; let K = 50, D = 50; const Ks = [], Ds = [];
  for (let i = 0; i < bars.length; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = Math.max(0, i - n + 1); j <= i; j++) { hi = Math.max(hi, bars[j][2]); lo = Math.min(lo, bars[j][3]); }
    const rsv = hi === lo ? 50 : (bars[i][4] - lo) / (hi - lo) * 100;
    K = K * 2 / 3 + rsv / 3; D = D * 2 / 3 + K / 3; Ks.push(K); Ds.push(D);
  }
  return { K: Ks, D: Ds };
}

/* 天龍 / 地虎線（日KD，60 個交易日）
   天龍：KD 在高檔（K 或 D ≥ 75）出現死亡交叉，取交叉當日與前 3 日的最高價為天龍價位（壓力區）
   地虎：KD 在低檔（K 或 D ≤ 25）出現黃金交叉，取交叉當日與前 3 日的最低價為地虎價位（支撐區）
   60 日內若出現多次，取最近一次。 */
const DT = { win: 60, hi: 75, lo: 25, near: 0.06 };
function dragonTiger(s) {
  const bars = s.d, N = bars.length; const { K, D } = calcKD(bars);
  const start = Math.max(1, N - DT.win); const events = [];
  let dragon = null, tiger = null;
  for (let i = start; i < N; i++) {
    const seg = bars.slice(Math.max(0, i - 3), i + 1);
    if (K[i - 1] >= D[i - 1] && K[i] < D[i] && Math.max(K[i - 1], D[i - 1]) >= DT.hi) {
      dragon = { t: 'dragon', i, p: Math.max(...seg.map(b => b[2])), date: bars[i][0] }; events.push(dragon);
    }
    if (K[i - 1] <= D[i - 1] && K[i] > D[i] && Math.min(K[i - 1], D[i - 1]) <= DT.lo) {
      tiger = { t: 'tiger', i, p: Math.min(...seg.map(b => b[3])), date: bars[i][0] }; events.push(tiger);
    }
  }
  const win = bars.slice(start);
  const hi = Math.max(...win.map(b => b[2])), lo = Math.min(...win.map(b => b[3]));
  const close = bars[N - 1][4];
  const posOf = p => hi === lo ? 0.5 : (p - lo) / (hi - lo);
  let state, tone, text;
  const f = p => fmtPrice(p);
  if (!dragon && !tiger) {
    state = '無龍虎'; tone = 'neutral';
    text = '近 60 個交易日的日 KD 沒有在高檔死叉或低檔金叉，龍虎線尚未成形，股價屬區間整理，先觀察。';
  } else if (tiger && !dragon) {
    state = '只有地虎'; tone = 'buy';
    text = '只出現地虎線（約 ' + f(tiger.p) + ' 元）：這個價區是相對低檔，可分批進場。沒有天龍線代表趨勢仍在延續，手上有的可續抱、不急著賣。';
    if (close > tiger.p * 1.15) text += ' 目前股價已高於地虎價約 ' + Math.round((close / tiger.p - 1) * 100) + '%，追價前留意距離。';
  } else if (dragon && !tiger) {
    state = '只有天龍'; tone = 'sell';
    text = '只出現天龍線（約 ' + f(dragon.p) + ' 元）：要特別留意股價可能還有往下的空間，不要以為跌了就便宜而隨便進場，可以等待真正的地虎線出現。';
  } else {
    const gap = Math.abs(dragon.p - tiger.p) / Math.min(dragon.p, tiger.p);
    const mid = (dragon.p + tiger.p) / 2, mp = posOf(mid);
    if (gap <= DT.near) {
      if (mp < 0.4) { state = '龍虎靠近・低檔'; tone = 'buy'; text = '天龍（' + f(dragon.p) + '）與地虎（' + f(tiger.p) + '）非常靠近，而且位在 60 日區間的相對低檔：有機會，但請分批入場。'; }
      else if (mp > 0.6) { state = '龍虎靠近・高檔'; tone = 'sell'; text = '天龍（' + f(dragon.p) + '）與地虎（' + f(tiger.p) + '）非常靠近，但位在相對高檔：先不要進場，它可能在等待下一波攻擊；不過大盤不好時也可能整段跌下來。'; }
      else { state = '龍虎靠近・中段'; tone = 'neutral'; text = '天龍與地虎靠近、位在區間中段，方向還不明確，先觀望。'; }
    } else {
      const last = dragon.i > tiger.i ? dragon : tiger;
      if (last.t === 'tiger') { state = '龍虎並存・地虎在後'; tone = 'buy'; text = '兩條線都有，最近出現的是地虎線（' + f(tiger.p) + '）：低檔承接區已浮現，上方天龍（' + f(dragon.p) + '）是壓力參考。'; }
      else { state = '龍虎並存・天龍在後'; tone = 'sell'; text = '兩條線都有，最近出現的是天龍線（' + f(dragon.p) + '）：短線轉弱，下方地虎（' + f(tiger.p) + '）是支撐參考，跌破要小心。'; }
    }
  }
  return { K, D, start, events, dragon, tiger, hi, lo, close, pos: posOf(close), state, tone, text };
}

/* 週 KD 買賣訊號（看最近 120 個交易日）
   紅色買訊：週 KD 在低檔（K 或 D ≤ 25）黃金交叉
   綠色賣訊：週 KD 在高檔（K 或 D ≥ 75）死亡交叉 */
const WK = { days: 120, hi: 75, lo: 25 };
function weeklySignal(s) {
  const W = s.w, { K, D } = calcKD(W);
  const cutoff = s.d.length >= WK.days ? s.d[s.d.length - WK.days][0] : s.d[0][0];
  const sigs = [];
  for (let i = 1; i < W.length; i++) {
    if (K[i - 1] <= D[i - 1] && K[i] > D[i] && Math.min(K[i - 1], D[i - 1]) <= WK.lo) sigs.push({ t: 'buy', i, date: W[i][0], p: W[i][4] });
    if (K[i - 1] >= D[i - 1] && K[i] < D[i] && Math.max(K[i - 1], D[i - 1]) >= WK.hi) sigs.push({ t: 'sell', i, date: W[i][0], p: W[i][4] });
  }
  const inWin = sigs.filter(x => x.date >= cutoff);
  const last = inWin[inWin.length - 1] || null;
  const k = K[K.length - 1], d = D[D.length - 1];
  const grade = k < 20 ? 0 : k < 50 ? 1 : k < 80 ? 2 : 3;
  let state, tone, text;
  if (!last) { state = '無訊號'; tone = 'neutral'; text = '最近 120 個交易日內沒有出現週 KD 低檔買訊或高檔賣訊。目前週 K 值 ' + k.toFixed(0) + '。'; }
  else if (last.t === 'buy') { state = '紅色買訊'; tone = 'buy'; text = fmtDate(last.date) + ' 那週出現低檔紅色買訊（收盤 ' + fmtPrice(last.p) + '）。心儀的好股票出現買訊可以抱緊；之後出現綠色賣訊再調節或出場。'; }
  else { state = '綠色賣訊'; tone = 'sell'; text = fmtDate(last.date) + ' 那週出現高檔綠色賣訊（收盤 ' + fmtPrice(last.p) + '）。長期持有的標的可考慮小幅調節、留一點現金，等待下一次大跌的機會。'; }
  return { K, D, sigs, inWin, last, cutoff, k, d, grade, state, tone, text };
}

function quantile(sorted, p) {
  if (!sorted.length) return NaN; const pos = (sorted.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/* 河流圖（本益比 PE / 淨值比 PB），用近 5 年的歷史倍數分位數切成四級
   特價：低於 20 百分位　便宜：20–45　合理：45–75　昂貴：高於 75 百分位
   河流線 = 倍數 × 當時的每股盈餘（股價/本益比）或每股淨值（股價/淨值比） */
const RQ = [0.05, 0.20, 0.45, 0.75, 0.95];
function river(s, kind) {
  const idx = kind === 'pe' ? 2 : 3; const rows = s.v;
  const valid = rows.filter(r => r[idx] > 0);
  const sorted = valid.map(r => r[idx]).sort((a, b) => a - b);
  const q = RQ.map(p => quantile(sorted, p));
  const lastRow = rows[rows.length - 1];
  const cur = lastRow ? lastRow[idx] : 0;
  const base = rows.map(r => r[idx] > 0 ? r[1] / r[idx] : null);
  const curBase = cur > 0 ? lastRow[1] / cur : null;
  let grade = null;
  if (cur > 0 && sorted.length > 20) grade = cur < q[1] ? 0 : cur < q[2] ? 1 : cur < q[3] ? 2 : 3;
  const pct = cur > 0 ? sorted.filter(x => x < cur).length / sorted.length : null;
  const warns = [];
  const ind = s.ind || '';
  if (kind === 'pe') {
    const loss = rows.length ? (rows.length - valid.length) / rows.length : 0;
    if (cur <= 0) warns.push('目前沒有本益比（近四季虧損或資料缺漏）。');
    if (loss > 0.05) warns.push('近 5 年約有 ' + Math.round(loss * 100) + '% 的期間沒有本益比（虧損），獲利不穩定。');
    if (CYCLICAL.some(c => ind.indexOf(c) >= 0)) warns.push('屬於「' + ind + '」，強烈受景氣循環影響，本益比河流圖容易失靈。');
    if (ind.indexOf('金融') >= 0) warns.push('金融股獲利受利率與資本市場影響大，建議以淨值比河流圖為主。');
    const b = base.filter(x => x); if (b.length > 10) {
      const m = b.reduce((a, c) => a + c, 0) / b.length, sd = Math.sqrt(b.reduce((a, c) => a + (c - m) * (c - m), 0) / b.length);
      if (sd / m > 0.45) warns.push('每股盈餘起伏很大，不符合「穩定獲利」的條件。');
    }
  } else {
    if (ind.indexOf('金融') >= 0) warns.push('金融股建議以淨值比為主要參考。');
  }
  if (sorted.length > 20 && q[4] / q[0] > 2.6) warns.push('歷史' + (kind === 'pe' ? '本益比' : '淨值比') + '區間過寬（' + q[0].toFixed(1) + '～' + q[4].toFixed(1) + ' 倍），沒有穩定的波浪狀區間，代表市場評價曾大幅重估。');
  if (sorted.length <= 20) warns.unshift('沒有足夠的' + (kind === 'pe' ? '本益比' : '淨值比') + '歷史資料。');
  const fit = sorted.length <= 20 ? '資料不足' : warns.length === 0 ? '適用' : warns.length === 1 ? '參考性普通' : '不建議使用';
  const fitTone = sorted.length <= 20 ? 'bad' : warns.length === 0 ? 'ok' : warns.length === 1 ? 'warn' : 'bad';
  const prices = curBase ? q.map(m => m * curBase) : null;
  return { kind, idx, q, cur, curBase, grade, pct, base, warns, fit, fitTone, prices, n: sorted.length };
}

function fmtPrice(p) { if (p == null || !isFinite(p)) return '—'; return p >= 1000 ? Math.round(p).toLocaleString('en-US') : p >= 100 ? p.toFixed(1).replace(/\.0$/, '') : p.toFixed(2).replace(/0$/, '').replace(/\.$/, ''); }

/* ETF 沒有本益比、淨值比，改用「股價 ÷ 週均線」的比值畫河流圖（均線乖離河流）
   均線預設 52 週；上市未滿兩年的 ETF 改用 26 週，資料更少時用 13 週 */
function maRiver(s) {
  const W = s.w, n = W.length, L = n >= 104 ? 52 : n >= 46 ? 26 : 13;
  const base = W.map((b, i) => { if (i < L - 1) return null; let t = 0; for (let j = i - L + 1; j <= i; j++) t += W[j][4]; return t / L; });
  const ratios = W.map((b, i) => base[i] ? b[4] / base[i] : null).filter(x => x != null);
  const sorted = ratios.slice().sort((a, b) => a - b);
  const q = RQ.map(p => quantile(sorted, p));
  const curBase = base[n - 1] || null, cur = curBase ? W[n - 1][4] / curBase : 0;
  let grade = null;
  if (cur > 0 && sorted.length > 20) grade = cur < q[1] ? 0 : cur < q[2] ? 1 : cur < q[3] ? 2 : 3;
  const pct = cur > 0 && sorted.length ? sorted.filter(x => x < cur).length / sorted.length : null;
  const warns = [];
  if (L < 52) warns.push('上市時間較短（約 ' + n + ' 週），改用 ' + L + ' 週均線，歷史樣本只有 ' + sorted.length + ' 週，還沒經歷完整的多空循環，分級僅供參考。');
  else if (sorted.length < 60) warns.push('可用的歷史樣本只有 ' + sorted.length + ' 週，還沒經歷完整的多空循環。');
  const fit = sorted.length <= 20 ? '資料不足' : warns.length === 0 ? '適用' : warns.length === 1 ? '參考性普通' : '不建議使用';
  const fitTone = sorted.length <= 20 ? 'bad' : warns.length === 0 ? 'ok' : warns.length === 1 ? 'warn' : 'bad';
  const prices = curBase ? q.map(m => m * curBase) : null;
  return { kind: 'ma', L, q, cur, curBase, grade, pct, base, warns, fit, fitTone, prices, n: sorted.length };
}
function isEtf(s) {
  if (/^00/.test(s.id || '') || /ETF|受益/.test(s.ind || '')) return true;
  return !s.v.some(r => r[2] > 0 || r[3] > 0);
}

function analyze(s) {
  const dt = dragonTiger(s), wk = weeklySignal(s);
  if (isEtf(s)) { const ma = maRiver(s); return { etf: true, dt, wk, ma, pb: ma, pe: ma }; }
  return { dt, wk, pb: river(s, 'pb'), pe: river(s, 'pe') };
}

if (typeof module !== 'undefined') module.exports = { analyze, calcKD, fmtDate, fmtPrice };
