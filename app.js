const API_URL = 'https://script.google.com/macros/s/AKfycbw-yfCJfG-KevhZCQQ7F82Zl1fX7B84xh_p_nu5OskKHM2kh0mqW99YpgNvYAkhefmE/exec';
const CACHE_KEY = 'sumunar_shop_cache_v1';
const GRID_PREF_KEY = 'sumunar_shop_grid_cols_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const RANGE_STEP = 50;

const state = {
  categories: [],
  products: [],
  selectedCategory: '',
  selectedRange: '',
  searchQuery: '',
  gridCols: readGridPref()
};

const els = {
  searchInput: document.getElementById('searchInput'),
  categoryBar: document.getElementById('categoryBar'),
  rangeBarWrap: document.getElementById('rangeBarWrap'),
  rangeBar: document.getElementById('rangeBar'),
  statusBar: document.getElementById('statusBar'),
  productGrid: document.getElementById('productGrid'),
  gridButtons: Array.from(document.querySelectorAll('.grid-btn'))
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|images\/|\.?\/)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function readGridPref() {
  try {
    const saved = Number(localStorage.getItem(GRID_PREF_KEY));
    if (saved === 1 || saved === 2 || saved === 3) return saved;
  } catch (_) {}
  return 2;
}

function writeGridPref(cols) {
  try {
    localStorage.setItem(GRID_PREF_KEY, String(cols));
  } catch (_) {}
}

function applyGridCols(cols) {
  const validCols = [1, 2, 3].includes(Number(cols)) ? Number(cols) : 2;
  state.gridCols = validCols;
  writeGridPref(validCols);

  els.productGrid.classList.remove('cols-1', 'cols-2', 'cols-3');
  els.productGrid.classList.add('cols-' + validCols);

  els.gridButtons.forEach(btn => {
    const btnCols = Number(btn.getAttribute('data-cols'));
    btn.classList.toggle('active', btnCols === validCols);
  });
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.savedAt || !parsed.data) return null;
    if (Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch (_) {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      savedAt: Date.now(),
      data: data
    }));
  } catch (_) {}
}

function normalizeAndSortProducts(rawProducts) {
  const list = Array.isArray(rawProducts) ? rawProducts : [];
  return list
    .map((item, idx) => {
      const parsedOrder = Number(item.urutan);
      const urutan = Number.isFinite(parsedOrder) && parsedOrder > 0 ? parsedOrder : (idx + 1);
      return {
        ...item,
        urutan,
        _rowIndex: idx
      };
    })
    .sort((a, b) => {
      if (b.urutan !== a.urutan) return b.urutan - a.urutan;
      return a._rowIndex - b._rowIndex;
    });
}

function renderCategories() {
  const activeCategorySlugs = new Set(
    state.products
      .map(item => String(item.kategori || '').trim())
      .filter(Boolean)
  );

  if (state.selectedCategory && !activeCategorySlugs.has(state.selectedCategory)) {
    state.selectedCategory = '';
  }

  const availableCategories = state.categories.filter(cat =>
    activeCategorySlugs.has(String(cat.slug || '').trim())
  );

  const knownSlugs = new Set(availableCategories.map(c => c.slug));
  activeCategorySlugs.forEach(slug => {
    if (!knownSlugs.has(slug)) {
      availableCategories.push({
        slug,
        nama_kategori: slug
      });
    }
  });

  const buttons = [
    `<button type="button" class="chip ${state.selectedCategory === '' ? 'active' : ''}" data-category="">Semua</button>`
  ];

  availableCategories.forEach(cat => {
    const activeClass = state.selectedCategory === cat.slug ? 'active' : '';
    buttons.push(
      `<button type="button" class="chip ${activeClass}" data-category="${escapeHtml(cat.slug)}">${escapeHtml(cat.nama_kategori)}</button>`
    );
  });

  els.categoryBar.innerHTML = buttons.join('');
}

function renderRangeBar() {
  const total = state.products.length;
  if (total <= RANGE_STEP) {
    state.selectedRange = '';
    els.rangeBarWrap.hidden = true;
    els.rangeBarWrap.setAttribute('hidden', '');
    els.rangeBar.innerHTML = '';
    return;
  }

  const maxOrder = Math.max(
    total,
    ...state.products.map(p => Number(p.urutan) || 0)
  );
  const totalBuckets = Math.ceil(maxOrder / RANGE_STEP);
  const ranges = [];

  for (let i = 0; i < totalBuckets; i++) {
    const start = i * RANGE_STEP + 1;
    const end = (i + 1) * RANGE_STEP;
    ranges.push(`${start}-${end}`);
  }

  if (state.selectedRange && !ranges.includes(state.selectedRange)) {
    state.selectedRange = '';
  }

  els.rangeBarWrap.hidden = false;
  els.rangeBarWrap.removeAttribute('hidden');
  const buttons = [
    `<button type="button" class="range-btn ${state.selectedRange === '' ? 'active' : ''}" data-range="">Semua</button>`
  ];

  ranges.forEach(r => {
    const activeClass = state.selectedRange === r ? 'active' : '';
    buttons.push(
      `<button type="button" class="range-btn ${activeClass}" data-range="${escapeHtml(r)}">${escapeHtml(r)}</button>`
    );
  });

  els.rangeBar.innerHTML = buttons.join('');
}

function matchesOrderSearch(urutan, rawQuery) {
  const trimmed = rawQuery.trim();
  if (!trimmed) return false;
  if (/^\d+$/.test(trimmed)) {
    return String(urutan).includes(trimmed);
  }
  return false;
}

function getFilteredProducts() {
  const q = state.searchQuery.trim().toLowerCase();
  let startRange = null;
  let endRange = null;

  if (state.selectedRange && state.products.length > RANGE_STEP) {
    const parts = state.selectedRange.split('-').map(Number);
    if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      startRange = parts[0];
      endRange = parts[1];
    }
  }

  return state.products.filter(item => {
    const matchCategory = !state.selectedCategory || item.kategori === state.selectedCategory;
    if (!matchCategory) return false;

    if (startRange !== null && endRange !== null) {
      const orderNum = Number(item.urutan) || 0;
      if (orderNum < startRange || orderNum > endRange) return false;
    }

    if (!q) return true;

    const matchOrderNum = matchesOrderSearch(item.urutan, q);
    const haystack = [
      item.nama_produk,
      item.kategori,
      item.platform,
      item.alasan_singkat,
      String(item.urutan || '')
    ].join(' ').toLowerCase();

    return matchOrderNum || haystack.includes(q);
  });
}

function renderLoadingState(message = 'Memuat data produk...') {
  els.statusBar.classList.add('is-loading');
  els.statusBar.textContent = message;
  els.productGrid.innerHTML = `
    <div class="loading-box" role="status">
      <div class="loading-spinner" aria-hidden="true"></div>
      <p class="loading-title">${escapeHtml(message)}</p>
      <p class="loading-sub">Mohon tunggu sebentar, sedang mengambil data katalog</p>
    </div>
  `;
}

function renderProducts() {
  els.statusBar.classList.remove('is-loading');
  const filtered = getFilteredProducts();

  if (state.products.length === 0) {
    els.statusBar.textContent = 'Belum ada produk aktif di katalog.';
    els.productGrid.innerHTML = `
      <div class="empty-state">
        Produk di sheet <strong>produk</strong> belum ada atau kolom <strong>aktif</strong> masih kosong/FALSE.<br />
        Isi baris produk di Google Sheet untuk mulai menampilkannya di sini.
      </div>
    `;
    return;
  }

  const hasFilter = Boolean(state.selectedCategory || state.selectedRange || state.searchQuery.trim());
  els.statusBar.textContent = hasFilter
    ? `Menampilkan ${filtered.length} produk (dari total ${state.products.length} produk)`
    : `Menampilkan ${filtered.length} dari ${state.products.length} produk pilihan`;

  if (filtered.length === 0) {
    els.productGrid.innerHTML = `
      <div class="empty-state">
        Tidak ada produk yang cocok dengan filter atau pencarian saat ini.
      </div>
    `;
    return;
  }

  els.productGrid.innerHTML = filtered.map((item, index) => {
    const nomorUrut = item.urutan;
    const productId = String(item.id || '').trim();
    const imgSrc = sanitizeUrl(item.gambar);
    const href = sanitizeUrl(item.link_affiliate) || '#';
    const dataAttr = productId ? ` data-product-id="${escapeHtml(productId)}"` : '';
    const mediaHtml = imgSrc
      ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.nama_produk)}" loading="lazy" />`
      : `<div class="card-placeholder">Foto belum diisi</div>`;

    return `
      <article class="card" style="--i: ${index};">
        <a class="card-media-link" href="${escapeHtml(href)}"${dataAttr} target="_blank" rel="noopener noreferrer nofollow" tabindex="-1">
          <div class="card-media">${mediaHtml}</div>
        </a>
        <div class="card-body">
          <div class="meta-row">
            <span class="platform-tag">${escapeHtml(item.platform || 'Rekomendasi')}</span>
            ${item.harga_tampil ? `<span class="price-text">${escapeHtml(item.harga_tampil)}</span>` : ''}
          </div>
          <a class="card-title-link" href="${escapeHtml(href)}"${dataAttr} target="_blank" rel="noopener noreferrer nofollow">
            <h2 class="card-title">${nomorUrut}. ${escapeHtml(item.nama_produk)}</h2>
          </a>
          <p class="card-reason">${escapeHtml(item.alasan_singkat || 'Pilihan praktis untuk kebutuhan harian.')}</p>
          <a class="cta-btn" href="${escapeHtml(href)}"${dataAttr} target="_blank" rel="noopener noreferrer nofollow">
            Lihat Produk
          </a>
        </div>
      </article>
    `;
  }).join('');
}

function trackProductClick(productId) {
  if (!productId || !API_URL || API_URL === 'GANTI_DENGAN_URL_EXEC_KAMU') return;
  const url = `${API_URL}?action=click&id=${encodeURIComponent(productId)}`;
  fetch(url, { method: 'GET', mode: 'no-cors', keepalive: true }).catch(() => {});
}

function applyPayload(data, fromCache = false) {
  state.categories = Array.isArray(data.categories) ? data.categories : [];
  state.products = normalizeAndSortProducts(data.products);
  renderCategories();
  renderRangeBar();
  renderProducts();
  if (fromCache && state.products.length > 0) {
    els.statusBar.textContent += ' (dari cache)';
  }
}

async function loadCatalog() {
  const cached = readCache();
  if (cached) {
    applyPayload(cached, true);
  } else {
    renderLoadingState('Memuat data produk...');
  }

  if (!API_URL || API_URL === 'GANTI_DENGAN_URL_EXEC_KAMU') {
    if (!cached) {
      els.statusBar.classList.remove('is-loading');
      els.statusBar.textContent = 'API_URL belum diatur di app.js.';
      els.productGrid.innerHTML = `
        <div class="empty-state">
          Silakan isi <strong>API_URL</strong> dengan URL Web App Google Apps Script kamu di <code>app.js</code>.
        </div>
      `;
    }
    return;
  }

  try {
    const res = await fetch(API_URL, { method: 'GET' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (!json.ok) throw new Error(json.message || 'Gagal memuat data.');

    writeCache(json);
    applyPayload(json, false);
  } catch (err) {
    if (!cached) {
      els.statusBar.classList.remove('is-loading');
      els.statusBar.textContent = 'Gagal memuat katalog: ' + err.message;
      els.productGrid.innerHTML = `
        <div class="empty-state">
          Katalog belum dapat dimuat. Pastikan URL Web App Apps Script sudah di-deploy dengan akses <strong>Anyone</strong>.
        </div>
      `;
    }
  }
}

els.gridButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const cols = Number(btn.getAttribute('data-cols'));
    applyGridCols(cols);
  });
});

els.categoryBar.addEventListener('click', event => {
  const btn = event.target.closest('.chip');
  if (!btn) return;
  state.selectedCategory = btn.getAttribute('data-category') || '';
  renderCategories();
  renderProducts();
});

els.rangeBar.addEventListener('click', event => {
  const btn = event.target.closest('.range-btn');
  if (!btn) return;
  state.selectedRange = btn.getAttribute('data-range') || '';
  renderRangeBar();
  renderProducts();
});

els.searchInput.addEventListener('input', event => {
  state.searchQuery = event.target.value || '';
  renderProducts();
});

els.productGrid.addEventListener('click', event => {
  const link = event.target.closest('a[data-product-id]');
  if (!link) return;
  const productId = link.getAttribute('data-product-id') || '';
  trackProductClick(productId);
});

applyGridCols(state.gridCols);
loadCatalog();
