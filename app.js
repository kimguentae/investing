// ====== 설정 ======
const SUPABASE_URL = 'https://pjpztljshqetkgdwxnam.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = ' eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBqcHp0bGpzaHFldGtnZHd4bmFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5NDAxMjQsImV4cCI6MjExMzUxNjEyNH0.-u098zfi0-h5X9EdvIticg68jBl9jcqqS2WxSJ2Q_TA';
const YAHOO_PROXY = `https://pjpztljshqetkgdwxnam.supabase.co/rest/v1//functions/v1/yahoo-proxy`;

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ====== 상태 ======
let holdings = [];
let quotes = {};
let selectedStock = null;
let chart = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => n == null ? '-' : Math.round(n).toLocaleString('ko-KR');

// ====== 데이터 로드 ======
async function loadHoldings() {
  const { data, error } = await db.from('holdings').select('*').order('created_at');
  if (error) { console.error(error); return; }
  holdings = data || [];
  render();
}

async function loadQuotes() {
  if (!holdings.length) { render(); return; }
  const symbols = holdings.map(h => h.symbol).join(',');
  try {
    const res = await fetch(`${YAHOO_PROXY}?symbols=${encodeURIComponent(symbols)}&fx=1`);
    if (!res.ok) throw new Error(`proxy ${res.status}`);
    quotes = await res.json();
    $('lastUpdated').textContent = new Date().toLocaleTimeString('ko-KR');
  } catch (e) { console.error(e); }
  render();
}

// ====== 렌더 ======
function render() {
  const list = $('holdingsList');
  list.innerHTML = '';

  if (!holdings.length) {
    list.innerHTML = '<div class="empty">보유 종목이 없습니다. 아래에서 추가하세요.</div>';
    updateSummary(0, 0);
    return;
  }

  const usdkrw = quotes['__USDKRW__']?.price || 1350;
  let totalBuy = 0, totalValue = 0;

  holdings.forEach(h => {
    const q = quotes[h.symbol];
    const rawPrice = q?.price ?? null;
    const priceKrw = rawPrice != null
      ? (q.currency === 'USD' ? rawPrice * usdkrw : rawPrice)
      : null;
    const buyAmt = h.buy_price * h.quantity;
    const valueAmt = priceKrw != null ? priceKrw * h.quantity : buyAmt;
    const pnl = valueAmt - buyAmt;
    const pnlRate = buyAmt ? (pnl / buyAmt) * 100 : 0;

    totalBuy += buyAmt;
    totalValue += valueAmt;

    const cls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

    const row = document.createElement('div');
    row.className = 'holding-row';
    row.innerHTML = `
      <div class="holding-symbol">
        <span class="sym">${h.symbol}</span>
        <span class="nm">${h.name || ''}</span>
      </div>
      <span class="cell">${fmt(buyAmt)}</span>
      <span class="cell">${priceKrw != null ? fmt(priceKrw) : '-'}</span>
      <span class="cell">${fmt(valueAmt)}</span>
      <span class="cell ${cls}">${pnl >= 0 ? '+' : ''}${fmt(pnl)}<br><small>${pnlRate.toFixed(2)}%</small></span>
      <button class="btn-delete" data-id="${h.id}" aria-label="삭제">🗑</button>
    `;
    row.querySelectorAll('.cell').forEach(c => {
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        openChart(h.symbol, h.name);
      });
    });
    row.querySelector('.holding-symbol').addEventListener('click', (e) => {
      e.stopPropagation();
      openChart(h.symbol, h.name);
    });
    row.querySelector('.btn-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteHolding(h.id, h.symbol);
    });
    list.appendChild(row);
  });

  updateSummary(totalBuy, totalValue);
}

function updateSummary(totalBuy, totalValue) {
  const pnl = totalValue - totalBuy;
  const rate = totalBuy ? (pnl / totalBuy) * 100 : 0;
  const cls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

  $('totalBuy').textContent = fmt(totalBuy) + '원';
  $('totalValue').textContent = fmt(totalValue) + '원';
  $('totalPnl').textContent = (pnl >= 0 ? '+' : '') + fmt(pnl) + '원';
  $('totalPnl').className = 'value ' + cls;
  $('totalPnlRate').textContent = rate.toFixed(2) + '%';
  $('totalPnlRate').className = 'value ' + cls;
}

// ====== 삭제 ======
async function deleteHolding(id, symbol) {
  if (!confirm(`${symbol} 종목을 삭제할까요?`)) return;
  const { error } = await db.from('holdings').delete().eq('id', id);
  if (error) { alert('삭제 실패: ' + error.message); return; }
  await loadHoldings();
  await loadQuotes();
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
      layout: { background: { color: '#ffffff' }, textColor: '#0f172a' },
      grid: { vertLines: { color: '#e2e8f0' }, horzLines: { color: '#e2e8f0' } },
      width: $('chartContainer').clientWidth,
      height: 300,
    });

    const lineSeries = chart.addLineSeries({ color: '#3b82f6', lineWidth: 2 });
    const points = data.timestamp.map((t, i) => ({ time: t, value: data.close[i] }))
      .filter(p => p.value != null);
    lineSeries.setData(points);
    chart.timeScale().fitContent();
  } catch (e) {
    console.error(e);
    $('chartContainer').innerHTML = '<div class="empty">차트 데이터를 불러올 수 없습니다.</div>';
  }
}

$('closeChart').addEventListener('click', () => $('chartModal').classList.add('hidden'));

// ====== 종목 검색 ======
let searchTimer = null;

$('searchInput').addEventListener('input', (e) => {
  // 입력이 바뀌면 이전 선택 무효화
  selectedStock = null;
  $('selectedSymbol').classList.add('hidden');

  const q = e.target.value.trim();
  clearTimeout(searchTimer);
  if (q.length < 1) { $('suggestions').classList.remove('show'); return; }

  searchTimer = setTimeout(async () => {
    try {
      const res = await fetch(`${YAHOO_PROXY}?search=${encodeURIComponent(q)}`);
      const data = await res.json();
      const ul = $('suggestions');
      ul.innerHTML = '';

      (data.quotes || []).forEach(item => {
        const li = document.createElement('li');
        li.innerHTML = `<span class="s-sym">${item.symbol}</span><span class="s-name">${item.shortname || item.longname || ''}</span>`;

        li.addEventListener('click', (ev) => {
          ev.stopPropagation();
          // selectedStock 설정
          selectedStock = {
            symbol: item.symbol,
            name: item.shortname || item.longname || ''
          };
          // 프로그래밍 방식으로 value 설정 → input 이벤트 발동 안 함
          $('searchInput').value = item.symbol;
          // 선택 표시
          $('selectedSymbol').textContent = `선택됨: ${item.symbol} (${selectedStock.name})`;
          $('selectedSymbol').classList.remove('hidden');
          ul.classList.remove('show');
        });

        ul.appendChild(li);
      });

      ul.classList.toggle('show', ul.children.length > 0);
    } catch (e) { console.error(e); }
  }, 300);
});

// ====== 추가 ======
$('addBtn').addEventListener('click', async () => {
  if (!selectedStock) { alert('검색해서 종목을 선택하세요.'); return; }

  const buy_price = parseFloat($('buyPriceInput').value);
  const quantity = parseFloat($('quantityInput').value);
  if (!buy_price || !quantity) { alert('매수 단가와 수량을 입력하세요.'); return; }

  const { error } = await db.from('holdings').insert({
    symbol: selectedStock.symbol,
    name: selectedStock.name,
    buy_price,
    quantity,
    currency: 'KRW',
  });
  if (error) { alert('추가 실패: ' + error.message); return; }

  selectedStock = null;
  $('searchInput').value = '';
  $('buyPriceInput').value = '';
  $('quantityInput').value = '';
  $('selectedSymbol').classList.add('hidden');
  $('suggestions').classList.remove('show');

  await loadHoldings();
  await loadQuotes();
});

$('refreshBtn').addEventListener('click', loadQuotes);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
}

(async function init() {
  await loadHoldings();
  await loadQuotes();
})();