// ====== 설정 ======
const SUPABASE_URL = 'https://pjpztljshqetkgdwxnam.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBqcHp0bGpzaHFldGtnZHd4bmFtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5NDAxMjQsImV4cCI6MjExMzUxNjEyNH0.-u098zfi0-h5X9EdvIticg68jBl9jcqqS2WxSJ2Q_TA';
const YAHOO_PROXY = 'https://pjpztljshqetkgdwxnam.supabase.co/functions/v1/yahoo-proxy';

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ====== 상태 ======
let holdings = [];
let quotes = {};
let selectedStock = null;
let chart = null;
let editingId = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => n == null ? '-' : Math.round(n).toLocaleString('ko-KR');

function addComma(str) {
  const num = str.replace(/[^0-9.]/g, '');
  if (!num) return '';
  const parts = num.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

function removeComma(str) {
  return parseFloat(str.replace(/,/g, '')) || 0;
}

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
  } catch (e) { console.error(e); }
  render();
}

// ====== 렌더 ======
function render() {
  const list = $('holdingsList');
  list.innerHTML = '';

  if (!holdings.length) {
    list.innerHTML = '<div class="empty">보유 종목이 없습니다. + 버튼으로 추가하세요.</div>';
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

    const pnlCls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

    // 현재가 색상: 매수단가와 비교
    let priceCls = 'price-flat';
    if (priceKrw != null) {
      if (priceKrw > h.buy_price) priceCls = 'price-up';
      else if (priceKrw < h.buy_price) priceCls = 'price-down';
    }

    const row = document.createElement('div');
    row.className = 'holding-row';
    row.dataset.id = h.id;
    row.innerHTML = `
      <div class="swipe-content">
        <span class="holding-name">${h.name || h.symbol}</span>

        <span class="price-cell">
          <span class="cell-main ${priceCls}">${priceKrw != null ? fmt(priceKrw) : '-'}</span>
          <small class="cell-sub">${fmt(h.buy_price)}</small>
        </span>

        <span class="value-cell">
          <span class="cell-main">${fmt(valueAmt)}</span>
          <small class="cell-sub">${fmt(buyAmt)}</small>
        </span>

        <span class="pnl-cell">
          <span class="cell-main ${pnlCls}">${pnl >= 0 ? '+' : ''}${fmt(pnl)}</span>
          <small class="cell-sub ${pnlCls}">${pnlRate.toFixed(2)}%</small>
        </span>
      </div>
      <div class="swipe-actions">
        <button class="swipe-edit">수정</button>
        <button class="swipe-delete">삭제</button>
      </div>
    `;

    initSwipe(row);

    row.querySelector('.swipe-content').addEventListener('click', () => {
      if (row.classList.contains('swiped')) {
        closeSwipe(row);
      } else {
        openChart(h.symbol, h.name);
      }
    });

    row.querySelector('.swipe-edit').addEventListener('click', (e) => {
      e.stopPropagation();
      openEdit(h);
    });

    row.querySelector('.swipe-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteHolding(h.id, h.symbol);
    });

    list.appendChild(row);
  });

  updateSummary(totalBuy, totalValue);
}

function closeSwipe(row) {
  const content = row.querySelector('.swipe-content');
  content.style.transition = 'transform 0.2s ease';
  content.style.transform = 'translateX(0)';
  row.classList.remove('swiped');
}

function updateSummary(totalBuy, totalValue) {
  const pnl = totalValue - totalBuy;
  const rate = totalBuy ? (pnl / totalBuy) * 100 : 0;
  const cls = pnl > 0 ? 'up' : pnl < 0 ? 'down' : '';

  $('totalValue').textContent = fmt(totalValue) + '원';
  $('totalBuy').textContent = fmt(totalBuy) + '원';
  $('totalPnl').textContent = (pnl >= 0 ? '+' : '') + fmt(pnl) + '원';
  $('totalPnl').className = 'value ' + cls;
  $('totalPnlRate').textContent = rate.toFixed(2) + '%';
  $('totalPnlRate').className = 'value ' + cls;
}

// ====== 스와이프 ======
function initSwipe(row) {
  const content = row.querySelector('.swipe-content');
  let startX = 0, currentX = 0, isSwiping = false, isOpen = false;
  const ACTION_WIDTH = 120;

  row.addEventListener('touchstart', (e) => {
    startX = e.touches[0].clientX;
    currentX = startX;
    isSwiping = false;
    isOpen = row.classList.contains('swiped');
    content.style.transition = 'none';
  }, { passive: true });

  row.addEventListener('touchmove', (e) => {
    currentX = e.touches[0].clientX;
    const diff = currentX - startX;

    if (Math.abs(diff) > 10) isSwiping = true;

    if (isOpen) {
      const move = Math.min(0, -ACTION_WIDTH + diff);
      content.style.transform = `translateX(${move}px)`;
    } else if (diff < 0) {
      const move = Math.max(diff, -ACTION_WIDTH);
      content.style.transform = `translateX(${move}px)`;
    } else {
      content.style.transform = 'translateX(0)';
    }
  }, { passive: true });

  row.addEventListener('touchend', () => {
    content.style.transition = 'transform 0.2s ease';
    const diff = currentX - startX;

    if (isOpen) {
      if (diff > ACTION_WIDTH / 2) {
        closeSwipe(row);
      } else {
        content.style.transform = `translateX(-${ACTION_WIDTH}px)`;
      }
    } else {
      if (diff < -ACTION_WIDTH / 2) {
        content.style.transform = `translateX(-${ACTION_WIDTH}px)`;
        row.classList.add('swiped');
      } else {
        content.style.transform = 'translateX(0)';
        row.classList.remove('swiped');
      }
    }

    if (isSwiping) {
      setTimeout(() => { isSwiping = false; }, 100);
    }
  });
}

// ====== 삭제 ======
async function deleteHolding(id, symbol) {
  if (!confirm(`${symbol} 종목을 삭제할까요?`)) return;
  const { error } = await db.from('holdings').delete().eq('id', id);
  if (error) { alert('삭제 실패: ' + error.message); return; }
  await loadHoldings();
  await loadQuotes();
}

// ====== 수정 모달 ======
function openEdit(h) {
  editingId = h.id;
  $('editTitle').textContent = `${h.name || h.symbol} 수정`;
  $('editName').value = h.name || '';
  $('editBuyPrice').value = addComma(String(Math.round(h.buy_price)));
  $('editQuantity').value = h.quantity;
  $('editModal').classList.remove('hidden');
}

$('closeEdit').addEventListener('click', () => $('editModal').classList.add('hidden'));

$('editBuyPrice').addEventListener('input', (e) => {
  e.target.value = addComma(e.target.value);
});

$('confirmEdit').addEventListener('click', async () => {
  const name = $('editName').value.trim();
  const buy_price = removeComma($('editBuyPrice').value);
  const quantity = parseFloat($('editQuantity').value);
  if (!buy_price || !quantity) { alert('매수 단가와 수량을 입력하세요.'); return; }

  const { error } = await db.from('holdings')
    .update({ name, buy_price, quantity })
    .eq('id', editingId);
  if (error) { alert('수정 실패: ' + error.message); return; }

  $('editModal').classList.add('hidden');
  await loadHoldings();
  await loadQuotes();
});

// ====== 차트 (캔들차트) ======
async function openChart(symbol, name) {
  $('chartTitle').textContent = `${name || symbol}`;
  $('chartModal').classList.remove('hidden');

  try {
    const res = await fetch(`${YAHOO_PROXY}?chart=${encodeURIComponent(symbol)}`);
    const data = await res.json();
    if (!data.timestamp || !data.open || !data.close) throw new Error('no chart data');

    if (chart) chart.remove();
    chart = LightweightCharts.createChart($('chartContainer'), {
      layout: { background: { color: '#ffffff' }, textColor: '#0f172a' },
      grid: { vertLines: { color: '#e2e8f0' }, horzLines: { color: '#e2e8f0' } },
      width: $('chartContainer').clientWidth,
      height: 300,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#ef4444',
      downColor: '#3b82f6',
      borderUpColor: '#ef4444',
      borderDownColor: '#3b82f6',
      wickUpColor: '#ef4444',
      wickDownColor: '#3b82f6',
    });

    const points = data.timestamp.map((t, i) => ({
      time: t,
      open: data.open[i],
      high: data.high[i],
      low: data.low[i],
      close: data.close[i],
    })).filter(p => p.open != null && p.close != null);

    candleSeries.setData(points);
    chart.timeScale().fitContent();
  } catch (e) {
    console.error(e);
    $('chartContainer').innerHTML = '<div class="empty">차트 데이터를 불러올 수 없습니다.</div>';
  }
}

$('closeChart').addEventListener('click', () => $('chartModal').classList.add('hidden'));

// ====== 종목 추가 모달 ======
$('addBtn').addEventListener('click', () => {
  selectedStock = null;
  $('searchInput').value = '';
  $('buyPriceInput').value = '';
  $('quantityInput').value = '';
  $('selectedSymbol').classList.add('hidden');
  $('suggestions').classList.remove('show');
  $('addModal').classList.remove('hidden');
});

$('closeAdd').addEventListener('click', () => $('addModal').classList.add('hidden'));

// 검색
let searchTimer = null;
$('searchInput').addEventListener('input', (e) => {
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
        li.innerHTML = `<span class="s-sym">${item.shortname || item.longname || item.symbol}</span><span class="s-name">${item.symbol}</span>`;
        li.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectedStock = { symbol: item.symbol, name: item.shortname || item.longname || '' };
          $('searchInput').value = selectedStock.name || item.symbol;
          $('selectedSymbol').textContent = `선택됨: ${selectedStock.name || selectedStock.symbol}`;
          $('selectedSymbol').classList.remove('hidden');
          ul.classList.remove('show');
        });
        ul.appendChild(li);
      });
      ul.classList.toggle('show', ul.children.length > 0);
    } catch (e) { console.error(e); }
  }, 300);
});

// 매수단가 콤마 입력
$('buyPriceInput').addEventListener('input', (e) => {
  e.target.value = addComma(e.target.value);
});

// 추가 확인
$('confirmAdd').addEventListener('click', async () => {
  if (!selectedStock) { alert('검색해서 종목을 선택하세요.'); return; }
  const buy_price = removeComma($('buyPriceInput').value);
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

  $('addModal').classList.add('hidden');
  await loadHoldings();
  await loadQuotes();
});

// ====== 시작 ======
(async function init() {
  await loadHoldings();
  await loadQuotes();
})();