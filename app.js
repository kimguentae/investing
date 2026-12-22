// ====== 설정 ======
// Supabase 프로젝트 생성 후 아래 두 값을 교체하세요
const SUPABASE_URL = 'https://pjpztljshqetkgdwxnam.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBqcHp0bGpzaHFldGtnZHd4bmFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5NDAxMjQsImV4cCI6MjExMzUxNjEyNH0.-u098zfi0-h5X9EdvIticg68jBl9jcqqS2WxSJ2Q_TA';
const YAHOO_PROXY = `${SUPABASE_URL}/functions/v1/yahoo-proxy`;

// ====== Supabase 초기화 ======
const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ====== 상태 ======
let holdings = [];
let quotes = {}; // { symbol: { price, currency } }
let usdCny = 7.2; // 기본값, 실제 환율로 갱신
let chart = null;

// ====== 유틸 ======
const $ = (id) => document.getElementById(id);
const fmt = (n) => n == null ? '-' : n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });

function setLastUpdated() {
  const now = new Date();
  $('lastUpdated').textContent = now.toLocaleTimeString('ko-KR');
}

// ====== 데이터 로드 ======
async function loadHoldings() {
  const { data, error } = await db.from('holdings').select('*').order('created_at');
  if (error) { console.error(error); return; }
  holdings = data || [];
  render();
}

async function loadQuotes() {
  if (!holdings.length) return;
  const symbols = holdings.map(h => h.symbol).join(',');
  try {
    const res = await fetch(`${YAHOO_PROXY}?symbols=${encodeURIComponent(symbols)}`);
    if (!res.ok) throw new Error(`proxy ${res.status}`);
    quotes = await res.json();
    // 환율 갱신 (USD/CNY)
    const fx = quotes['CNY=X']?.price || quotes['USDCNY=X']?.price;
    if (fx) usdCny = fx;
    setLastUpdated();
  } catch (e) {
    console.error('quotes error', e);
  }
  render();
}

// ====== 렌더 ======
function render() {
  const list = $('holdingsList');
  list.innerHTML = '';

  if (!holdings.length) {
    list.innerHTML = '<div class="empty">보유 종목이 없습니다. 아래에서 추가하세요.</div>';
    updateSummary([]);
    return;
  }

  let totals = { buy: 0, value: 0 };

  holdings.forEach(h => {
    const q = quotes[h.symbol];
    const price = q?.price ?? null;
    const buyAmt = h.buy_price * h.quantity;
    const valueAmt = price != null ? price * h.quantity : buyAmt;
    const pnl = valueAmt - buyAmt;
    const pnlRate = buyAmt ? (pnl / buyAmt) * 100 : 0;

    totals.buy += toCny(buyAmt, h.currency);
    totals.value += toCny(valueAmt, h.currency);

    const cls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

    const row = document.createElement('div');
    row.className = 'holding-row';
    row.innerHTML = `
      <div class="holding-symbol">
        <span class="sym">${h.symbol}</span>
        <span class="nm">${h.name || ''}</span>
      </div>
      <span>${fmt(buyAmt)}</span>
      <span>${price != null ? fmt(price) : '-'}</span>
      <span>${fmt(valueAmt)}</span>
      <span class="${cls}">${pnl >= 0 ? '+' : ''}${fmt(pnl)}<br><small>${pnlRate.toFixed(2)}%</small></span>
    `;
    row.addEventListener('click', () => openChart(h.symbol, h.name));
    list.appendChild(row);
  });

  updateSummary(totals);
}

function toCny(amount, currency) {
  if (currency === 'CNY') return amount;
  if (currency === 'USD') return amount * usdCny;
  if (currency === 'HKD') return amount * (usdCny / 7.8);
  return amount;
}

function updateSummary(totals) {
  const pnl = totals.value - totals.buy;
  const rate = totals.buy ? (pnl / totals.buy) * 100 : 0;
  const cls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

  $('totalBuy').textContent = fmt(totals.buy) + ' CNY';
  $('totalValue').textContent = fmt(totals.value) + ' CNY';
  $('totalPnl').textContent = (pnl >= 0 ? '+' : '') + fmt(pnl) + ' CNY';
  $('totalPnl').className = 'value ' + cls;
  $('totalPnlRate').textContent = rate.toFixed(2) + '%';
  $('totalPnlRate').className = 'value ' + cls;
}

// ====== 차트 ======
async function openChart(symbol, name) {
  $('chartTitle').textContent = `${symbol} ${name || ''}`;
  $('chartModal').classList.remove('hidden');

  try {
    const res = await fetch(`${YAHOO_PROXY}?chart=${encodeURIComponent(symbol)}`);
    const data = await res.json();
    if (!data.timestamp || !data.close) throw new Error('no chart data');

    if (chart) chart.remove();
    chart = LightweightCharts.createChart($('chartContainer'), {
      layout: { background: { color: '#1e293b' }, textColor: '#e2e8f0' },
      grid: { vertLines: { color: '#334155' }, horzLines: { color: '#334155' } },
      timeScale: { timeVisible: false },
      width: $('chartContainer').clientWidth,
      height: 300,
    });

    const lineSeries = chart.addLineSeries({ color: '#3b82f6', lineWidth: 2 });
    const points = data.timestamp.map((t, i) => ({
      time: t,
      value: data.close[i],
    })).filter(p => p.value != null);
    lineSeries.setData(points);
    chart.timeScale().fitContent();
  } catch (e) {
    console.error(e);
    $('chartContainer').innerHTML = '<div class="empty">차트 데이터를 불러올 수 없습니다.</div>';
  }
}

$('closeChart').addEventListener('click', () => {
  $('chartModal').classList.add('hidden');
});

// ====== 종목 추가 ======
$('addBtn').addEventListener('click', async () => {
  const symbol = $('symbolInput').value.trim().toUpperCase();
  const name = $('nameInput').value.trim();
  const buy_price = parseFloat($('buyPriceInput').value);
  const quantity = parseFloat($('quantityInput').value);
  const currency = $('currencyInput').value;

  if (!symbol || !buy_price || !quantity) {
    alert('심볼, 매수 단가, 수량을 입력하세요.');
    return;
  }

  const { error } = await db.from('holdings').insert({ symbol, name, buy_price, quantity, currency });
  if (error) { alert('추가 실패: ' + error.message); return; }

  $('symbolInput').value = '';
  $('nameInput').value = '';
  $('buyPriceInput').value = '';
  $('quantityInput').value = '';

  await loadHoldings();
  await loadQuotes();
});

// ====== 새로고침 ======
$('refreshBtn').addEventListener('click', async () => {
  await loadQuotes();
});

// ====== 검색 제안 ======
let suggestTimer = null;
$('symbolInput').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  clearTimeout(suggestTimer);
  if (q.length < 1) { $('suggestions').classList.remove('show'); return; }
  suggestTimer = setTimeout(async () => {
    try {
      const res = await fetch(`${YAHOO_PROXY}?search=${encodeURIComponent(q)}`);
      const data = await res.json();
      const ul = $('suggestions');
      ul.innerHTML = '';
      (data.quotes || []).slice(0, 8).forEach(q => {
        const li = document.createElement('li');
        li.textContent = `${q.symbol} — ${q.shortname || q.longname || ''}`;
        li.addEventListener('click', () => {
          $('symbolInput').value = q.symbol;
          $('nameInput').value = q.shortname || q.longname || '';
          $('currencyInput').value = (q.currency || 'USD').toUpperCase();
          ul.classList.remove('show');
        });
        ul.appendChild(li);
      });
      ul.classList.toggle('show', ul.children.length > 0);
    } catch (e) { console.error(e); }
  }, 300);
});

// ====== Service Worker ======
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
}

// ====== 시작 ======
(async function init() {
  await loadHoldings();
  await loadQuotes();
})();