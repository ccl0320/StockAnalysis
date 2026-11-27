// 龍虎河流儀 盤中資料中轉服務（Cloudflare Worker）
// 用途：替網頁代抓「Yahoo 1 分K」與「證交所即時五檔」，並加上允許跨站讀取的標頭。
// 只接受台股代號，不能被拿來代抓其他網站。
//
// 端點：
//   /chart?id=2330&mkt=tse   → Yahoo 奇摩股市當日 1 分K 即時（mkt=otc 為上櫃）；失敗時退回 Yahoo 國際版
//   /quote?id=2330&mkt=tse   → 證交所 MIS 即時報價與五檔

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function json(body, status = 200, maxAge = 10) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Cache-Control': 'public, max-age=' + maxAge },
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').toUpperCase();
    const mkt = url.searchParams.get('mkt') === 'otc' ? 'otc' : 'tse';
    if (url.pathname === '/' || url.pathname === '') return json({ ok: true, endpoints: ['/chart?id=2330', '/quote?id=2330'] });
    if (!/^[0-9A-Z]{4,6}$/.test(id)) return json({ error: '股票代號格式不正確' }, 400);

    try {
      if (url.pathname === '/chart') {
        const sym = id + (mkt === 'otc' ? '.TWO' : '.TW');
        // 先用 Yahoo 奇摩股市（台股即時），失敗再退回 Yahoo 國際版（約延遲 20 分鐘）
        try {
          const r = await fetch('https://tw.stock.yahoo.com/_td-stock/api/resource/FinanceChartService.ApacLibraCharts;symbols=' + encodeURIComponent(JSON.stringify([sym])) + ';type=tick', {
            headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://tw.stock.yahoo.com/quote/' + sym },
          });
          if (r.ok) {
            const arr = await r.json();
            const c = arr && arr[0] && arr[0].chart;
            if (c && c.meta && c.timestamp) {
              const q = c.quote || {}, ind = (c.indicators && c.indicators.quote && c.indicators.quote[0]) || {};
              const n = x => (x == null || x === '' ? null : Number(x));
              return json({
                source: 'tw.stock.yahoo.com', realtime: true,
                chart: { result: [{
                  meta: {
                    regularMarketPrice: n(q.price) || c.meta.regularMarketPrice,
                    chartPreviousClose: n(q.previousClose) || c.meta.chartPreviousClose,
                    regularMarketDayHigh: n(q.dayHighPrice), regularMarketDayLow: n(q.dayLowPrice),
                    regularMarketOpen: n(q.openPrice), regularMarketVolume: n(q.volume),
                    regularMarketTime: c.meta.regularMarketTime, bid: n(q.bid), ask: n(q.ask), marketStatus: q.marketStatus || null,
                  },
                  timestamp: c.timestamp,
                  indicators: { quote: [{ close: ind.close || [], open: ind.open || [], high: ind.high || [], low: ind.low || [], volume: (ind.volume || []).map(v => (v == null ? null : v * 1000)) }] },
                }] },
              }, 200, 5);
            }
          }
        } catch (e) { /* 改用備援來源 */ }
        const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + sym + '?interval=1m&range=1d', {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          cf: { cacheTtl: 15, cacheEverything: true },
        });
        return json(await r.text(), r.status, 15);
      }
      if (url.pathname === '/quote') {
        const ex = mkt + '_' + id.toLowerCase() + '.tw';
        const r = await fetch('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=' + ex + '&json=1&delay=0&_=' + Date.now(), {
          headers: { 'User-Agent': UA, Referer: 'https://mis.twse.com.tw/stock/index.jsp', Accept: 'application/json' },
        });
        return json(await r.text(), r.status, 5);
      }
      return json({ error: '找不到這個端點' }, 404);
    } catch (e) {
      return json({ error: '上游資料來源暫時無法連線', detail: String(e) }, 502);
    }
  },
};
