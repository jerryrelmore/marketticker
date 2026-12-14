function parseSymbols(text) {
    const result = [];
    for (const item of text.toUpperCase().split(/[\s,;]+/)) {
        if (/^[A-Z0-9^][A-Z0-9.^=\-]{0,19}$/.test(item) && !result.includes(item)) result.push(item);
        if (result.length >= 12) break;
    }
    return result.length ? result : ['^GSPC', '^DJI', '^IXIC'];
}
const NAMES = {'^GSPC':'S&P 500','^DJI':'Dow Jones','^IXIC':'Nasdaq','^RUT':'Russell 2000','^VIX':'VIX','^FTSE':'FTSE 100','^GDAXI':'DAX','^N225':'Nikkei 225'};
function nameFor(symbol) { return NAMES[symbol] || symbol; }
function parseQuote(symbol, payload) {
    const r = payload?.chart?.result?.[0];
    if (!r || payload.chart.error) throw new Error('No market data');
    const m = r.meta || {};
    const prices = (r.indicators?.quote?.[0]?.close || []).filter(v => typeof v === 'number' && Number.isFinite(v));
    const price = typeof m.regularMarketPrice === 'number' ? m.regularMarketPrice : prices[prices.length - 1];
    const prev = m.previousClose ?? m.chartPreviousClose;
    if (!Number.isFinite(price) || !Number.isFinite(prev) || prev <= 0) throw new Error('Missing price or prior close');
    return {symbol, name: nameFor(symbol), price, change: price - prev, percent: (price - prev) / prev * 100,
        points: prices, time: Number(m.regularMarketTime) || 0, currency: m.currency || '', fetched: Date.now()};
}
function sign(n) { return n > 0 ? '+' : n < 0 ? '−' : ''; }
function percent(n) { return sign(n) + Math.abs(n).toFixed(2) + '%'; }
function number(n) { return n.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2}); }
function direction(n) { return n > 0 ? 'up' : n < 0 ? 'down' : 'flat'; }
