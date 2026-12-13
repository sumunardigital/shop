const API_URL = 'https://script.google.com/macros/s/AKfycbw-yfCJfG-KevhZCQQ7F82Zl1fX7B84xh_p_nu5OskKHM2kh0mqW99YpgNvYAkhefmE/exec';
const CACHE_KEY = 'sumunar_shop_cache_v1';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 menit

const state = {
  categories: [],
  products: [],
  selectedCategory: '',
  searchQuery: ''
};

const els = {
  searchInput: document.getElementById('searchInput'),
  categoryBar: document.getElementById('categoryBar'),
  statusBar: document.getElementById('statusBar'),
  productGrid: document.getElementById('productGrid')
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
  } catch (_) {
    // Abaikan jika storage penuh atau diblokir
  }
}

function renderCategories() {
  const buttons = [
    `<button type="button" class="chip ${state.selectedCategory === '' ? 'active' : ''}" data-category="">Semua</button>`
  ];

  state.categories.forEach(cat => {
    const activeClass = state.selectedCategory === cat.slug ? 'active' : '';
    buttons.push(
      `<button type="button" class="chip ${activeClass}" data-category="${escapeHtml(cat.slug)}">${escapeHtml(cat.nama_kategori)}</button>`
    );
  });

  els.categoryBar.innerHTML = buttons.join('');
}

function getFilteredProducts() {
  const q = state.searchQuery.trim().toLowerCase();

  return state.products.filter(item => {
    const matchCategory = !state.selectedCategory || item.kategori === state.selectedCategory;
    if (!matchCategory) return false;

    if (!q) return true;

    const haystack = [
      item.nama_produk,
      item.kategori,
      item.platform,
      item.alasan_singkat
    ].join(' ').toLowerCase();

    return haystack.includes(q);
  });
}

function renderProducts() {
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

  els.statusBar.textContent = `Menampilkan ${filtered.length} dari ${state.products.length} produk pilihan`;

  if (filtered.length === 0) {
    els.productGrid.innerHTML = `
      <div class="empty-state">
        Tidak ada produk yang cocok dengan filter atau pencarian saat ini.
      </div>
    `;
    return;
  }

  els.productGrid.innerHTML = filtered.map((item, index) => {
    const nomorUrut = index + 1;
    const imgSrc = sanitizeUrl(item.gambar);
    const href = sanitizeUrl(item.link_affiliate) || '#';
    const mediaHtml = imgSrc
      ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.nama_produk)}" loading="lazy" />`
      : `<div class="card-placeholder">Foto belum diisi</div>`;

    return `
      <article class="card" style="--i: ${index};">
        <div class="card-media">${mediaHtml}</div>
        <div class="card-body">
          <div class="meta-row">
            <span class="platform-tag">${escapeHtml(item.platform || 'Rekomendasi')}</span>
            ${item.harga_tampil ? `<span class="price-text">${escapeHtml(item.harga_tampil)}</span>` : ''}
          </div>
          <h2 class="card-title">${nomorUrut}. ${escapeHtml(item.nama_produk)}</h2>
          <p class="card-reason">${escapeHtml(item.alasan_singkat || 'Pilihan praktis untuk kebutuhan harian.')}</p>
          <a class="cta-btn" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">
            Lihat Produk
          </a>
        </div>
      </article>
    `;
  }).join('');
}

function applyPayload(data, fromCache = false) {
  state.categories = Array.isArray(data.categories) ? data.categories : [];
  state.products = Array.isArray(data.products) ? data.products : [];
  renderCategories();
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
    els.statusBar.textContent = 'Memuat data katalog...';
  }

  if (!API_URL || API_URL === 'GANTI_DENGAN_URL_EXEC_KAMU') {
    if (!cached) {
      els.statusBar.textContent = 'API_URL belum diatur di app.js.';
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
      els.statusBar.textContent = 'Gagal memuat katalog: ' + err.message;
      els.productGrid.innerHTML = `
        <div class="empty-state">
          Katalog belum dapat dimuat. Pastikan URL Web App Apps Script sudah di-deploy dengan akses <strong>Anyone</strong>.
        </div>
      `;
    }
  }
}

els.categoryBar.addEventListener('click', event => {
  const btn = event.target.closest('.chip');
  if (!btn) return;
  state.selectedCategory = btn.getAttribute('data-category') || '';
  renderCategories();
  renderProducts();
});

els.searchInput.addEventListener('input', event => {
  state.searchQuery = event.target.value || '';
  renderProducts();
});

loadCatalog();
