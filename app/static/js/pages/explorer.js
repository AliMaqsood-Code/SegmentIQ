import { api } from '../api.js';
import { segmentColor } from '../charts.js';
import {
  esc, fmt, infoTip, initTooltips, disposeTooltips, errorState, stateBox, skeleton, toast,
} from '../ui.js';

const SEARCH_RE = /^\d{1,6}$/;
const PAGE_SIZES = [10, 25, 50, 100];
const FIRST_ORDER = { customer_id: 'asc', recency: 'asc' }; // everything else starts descending

const COLUMNS = [
  { key: 'customer_id', label: 'Customer ID', sortable: true },
  { key: 'segment_name', label: 'Segment', sortable: false },
  { key: 'recency', label: 'Recency (days)', sortable: true, num: true,
    tip: 'Days since the last purchase, counted from the dataset snapshot date. Lower means more recent.' },
  { key: 'frequency', label: 'Orders', sortable: true, num: true,
    tip: 'Number of distinct invoices placed by the customer.' },
  { key: 'monetary', label: 'Total spend', sortable: true, num: true,
    tip: 'Total purchase value over the whole dataset period.' },
  { key: 'average_order_value', label: 'Avg order value', sortable: true, num: true,
    tip: 'Total spend divided by the number of orders.' },
];

let R = null;          // page root while mounted
let state = null;
let segments = [];
let timer = null;
let seq = 0;           // ignores responses that arrive out of order
const $ = (sel) => R.querySelector(sel);

// ---------- state / URL ----------
function initialState() {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const search = q.get('search') ?? '';
  return {
    segment: q.get('segment') ?? '',
    search: SEARCH_RE.test(search) ? search : '',
    sort: 'monetary', order: 'desc',
    page: 1, size: 25, total: 0,
  };
}

function syncUrl() {
  const q = new URLSearchParams();
  if (state.segment) q.set('segment', state.segment);
  if (state.search) q.set('search', state.search);
  const qs = q.toString();
  history.replaceState(null, '', `#/explorer${qs ? `?${qs}` : ''}`); // does not trigger a re-route
}

// ---------- markup ----------
function shellHtml() {
  const sizes = PAGE_SIZES.map((n) =>
    `<option value="${n}" ${n === 25 ? 'selected' : ''}>${n} per page</option>`).join('');
  return `
  <div class="explorer-shell">
    <div class="page-head">
      <div>
        <h1 class="page-title">Customer Explorer</h1>
        <p class="page-sub">Search, filter and export individual customers with their segment and RFM values.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary btn-sm" id="exExport" type="button" disabled>
          <i class="bi bi-download"></i> Export CSV
        </button>
      </div>
    </div>

    <div class="card-x mb-3"><div class="card-x-body">
      <div class="row g-3 align-items-end">
        <div class="col-12 col-md-4">
          <label class="form-label" for="exSearch">Customer ID</label>
          <div class="input-group has-validation">
            <span class="input-group-text bg-white"><i class="bi bi-search"></i></span>
            <input class="form-control" id="exSearch" type="text" inputmode="numeric" maxlength="6"
                   placeholder="Starts with…" autocomplete="off">
            <div class="invalid-feedback">Use digits only (up to 6).</div>
          </div>
        </div>
        <div class="col-12 col-sm-6 col-md-3">
          <label class="form-label" for="exSegment">Segment</label>
          <select class="form-select" id="exSegment" disabled><option value="">All segments</option></select>
        </div>
        <div class="col-6 col-sm-3 col-md-2">
          <label class="form-label" for="exSize">Page size</label>
          <select class="form-select" id="exSize">${sizes}</select>
        </div>
        <div class="col-6 col-sm-3 col-md-3">
          <button class="btn btn-outline-secondary w-100" id="exClear" type="button" data-action="clear">
            <i class="bi bi-x-circle"></i> Clear filters
          </button>
        </div>
      </div>
    </div></div>

    <div class="card-x" id="exResults">
      <div class="card-x-body">${skeleton(14, '30%')}<div class="mt-3 d-grid gap-2">
        ${skeleton(38)}${skeleton(38)}${skeleton(38)}${skeleton(38)}${skeleton(38)}</div></div>
    </div>
  </div>`;
}

function headHtml() {
  return COLUMNS.map((c) => {
    const cls = c.num ? ' class="num"' : '';
    if (!c.sortable) return `<th${cls}>${esc(c.label)}</th>`;
    const arrow = state.sort === c.key
      ? `<i class="bi bi-caret-${state.order === 'asc' ? 'up' : 'down'}-fill"></i>`
      : '<i class="bi bi-chevron-expand opacity-50"></i>';
    return `<th${cls}><button type="button" class="sort-btn" data-action="sort" data-key="${c.key}">${esc(c.label)} ${arrow}</button>${c.tip ? ' ' + infoTip(c.tip) : ''}</th>`;
  }).join('');
}

function pageList(page, pages) {
  const wanted = [...new Set([1, pages, page - 1, page, page + 1])]
    .filter((p) => p >= 1 && p <= pages)
    .sort((a, b) => a - b);
  const out = [];
  let prev = 0;
  for (const p of wanted) {
    if (p - prev > 1) out.push('…');
    out.push(p);
    prev = p;
  }
  return out;
}

function paginationHtml(pages) {
  if (pages <= 1) return '';
  const items = pageList(state.page, pages).map((p) => (p === '…'
    ? '<li class="page-item disabled"><span class="page-link">…</span></li>'
    : `<li class="page-item ${p === state.page ? 'active' : ''}">
         <button class="page-link" type="button" data-action="page" data-page="${p}"
                 ${p === state.page ? 'aria-current="page"' : ''}>${p}</button></li>`)).join('');
  return `
    <nav aria-label="Customer pages"><ul class="pagination pagination-sm mb-0">
      <li class="page-item ${state.page === 1 ? 'disabled' : ''}">
        <button class="page-link" type="button" data-action="page" data-page="${state.page - 1}" aria-label="Previous page"><i class="bi bi-chevron-left"></i></button></li>
      ${items}
      <li class="page-item ${state.page === pages ? 'disabled' : ''}">
        <button class="page-link" type="button" data-action="page" data-page="${state.page + 1}" aria-label="Next page"><i class="bi bi-chevron-right"></i></button></li>
    </ul></nav>`;
}

function renderResults(data) {
  const box = $('#exResults');
  disposeTooltips(box);
  box.classList.remove('results-dim');

  if (!data.items.length) {
    box.innerHTML = stateBox({
      icon: 'bi-search',
      title: 'No customers match',
      text: 'No customers match the current filters. Try a different ID or segment.',
      actionLabel: 'Clear filters',
      action: 'clear',
    });
    return;
  }

  const pages = Math.max(1, Math.ceil(data.total / state.size));
  const from = (state.page - 1) * state.size + 1;
  const to = from + data.items.length - 1;
  const filterText = [
    state.segment && `in ${state.segment}`,
    state.search && `with ID starting ${state.search}`,
  ].filter(Boolean).join(' ');

  const rows = data.items.map((c) => {
    const color = segmentColor(c.segment_name, c.cluster_id);
    return `
      <tr class="row-link" tabindex="0" data-customer="${c.customer_id}">
        <td class="fw-medium">${c.customer_id}</td>
        <td><div class="d-flex align-items-center gap-2">
          <span class="seg-dot" style="background:${color}"></span>${esc(c.segment_name)}</div></td>
        <td class="num">${fmt.int(c.recency)}</td>
        <td class="num">${fmt.int(c.frequency)}</td>
        <td class="num">${fmt.money(c.monetary)}</td>
        <td class="num">${fmt.money(c.average_order_value)}</td>
      </tr>`;
  }).join('');

  box.innerHTML = `
    <div class="card-x-head"><div>
      <h2 class="card-x-title">${fmt.int(data.total)} customer${data.total === 1 ? '' : 's'}</h2>
      <p class="card-x-sub">${esc(filterText || 'All customers in the active model')}. Click a row for details.</p></div></div>
    <div class="card-x-body flush">
      <div class="table-wrap">
        <table class="table-x"><thead><tr>${headHtml()}</tr></thead><tbody>${rows}</tbody></table>
      </div>
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 py-3 border-top">
        <span class="small text-secondary">Showing ${fmt.int(from)}–${fmt.int(to)} of ${fmt.int(data.total)}</span>
        ${paginationHtml(pages)}
      </div>
    </div>`;
  initTooltips(box);
}

// ---------- data ----------
async function fetchCustomers() {
  const mySeq = ++seq;
  const box = $('#exResults');
  box.classList.add('results-dim');
  try {
    const data = await api.customers({
      segment: state.segment,
      search: state.search,
      sort: state.sort,
      order: state.order,
      limit: state.size,
      offset: (state.page - 1) * state.size,
    });
    if (mySeq !== seq || !R) return;
    state.total = data.total;

    const pages = Math.max(1, Math.ceil(data.total / state.size));
    if (state.page > pages) { state.page = pages; return fetchCustomers(); }

    renderResults(data);
    $('#exExport').disabled = data.total === 0;
  } catch (err) {
    if (mySeq !== seq || !R) return;
    box.classList.remove('results-dim');
    $('#exExport').disabled = true;
    box.innerHTML = errorState(err.message);
    box.querySelector('[data-action="retry"]').addEventListener('click', fetchCustomers);
  }
}

// ---------- customer detail dialog ----------
function ensureDetailModal() {
  let el = document.getElementById('customerModal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'customerModal';
    el.className = 'modal fade';
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `
      <div class="modal-dialog modal-lg modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">Customer details</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body"></div>
        </div>
      </div>`;
    document.body.appendChild(el);
  }
  return el;
}

const num = (v) => fmt.num(v, Number.isInteger(v) ? 0 : 1);

function delta(value, avg) {
  if (!avg) return '<span class="delta">—</span>';
  const diff = ((value - avg) / avg) * 100;
  if (Math.abs(diff) < 0.5) return '<span class="delta"><i class="bi bi-dash"></i> in line with average</span>';
  const up = diff > 0;
  return `<span class="delta"><i class="bi bi-arrow-${up ? 'up' : 'down'}-short"></i>${Math.abs(diff).toFixed(0)}% ${up ? 'above' : 'below'} average</span>`;
}

function detailHtml(c) {
  const color = segmentColor(c.segment_name, c.cluster_id);
  const seg = segments.find((s) => s.segment_name === c.segment_name);
  const measures = [
    ['Recency', c.recency, seg?.average_recency, (v) => `${num(v)} days`],
    ['Orders', c.frequency, seg?.average_frequency, num],
    ['Total spend', c.monetary, seg?.average_monetary, fmt.money],
    ['Average order value', c.average_order_value, seg?.average_order_value, fmt.money],
  ];
  const rows = measures.map(([label, value, avg, f]) => `
    <tr>
      <td class="fw-medium">${esc(label)}</td>
      <td class="num">${esc(f(value))}</td>
      <td class="num">${avg != null ? esc(f(avg)) : '—'}</td>
      <td>${delta(value, avg)}</td>
    </tr>`).join('');

  return `
    <div class="d-flex align-items-center gap-2 mb-1">
      <span class="seg-dot" style="background:${color}"></span>
      <span class="fw-semibold">${esc(c.segment_name)}</span>
      <span class="text-secondary small">Customer ${c.customer_id}</span>
    </div>
    ${seg ? `<p class="small text-secondary mb-3">${esc(seg.description)}</p>` : '<div class="mb-3"></div>'}
    <div class="card-x"><div class="table-wrap">
      <table class="table-x">
        <thead><tr><th>Measure</th><th class="num">This customer</th><th class="num">Segment average</th><th>Comparison</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div></div>`;
}

async function openCustomer(id) {
  const el = ensureDetailModal();
  el.querySelector('.modal-title').textContent = `Customer ${id}`;
  const body = el.querySelector('.modal-body');
  body.innerHTML = `<div class="d-grid gap-3">${skeleton(18, '40%')}${skeleton(14, '80%')}${skeleton(150)}</div>`;
  bootstrap.Modal.getOrCreateInstance(el).show();
  try {
    body.innerHTML = detailHtml(await api.customer(id));
  } catch (err) {
    body.innerHTML = stateBox({
      icon: 'bi-person-x', tone: 'danger',
      title: 'Could not load this customer', text: err.message,
    });
  }
}

// ---------- actions ----------
async function exportCsv() {
  const btn = $('#exExport');
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Exporting…';
  try {
    const blob = await api.exportCsv({
      segment: state.segment, search: state.search, sort: state.sort, order: state.order,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'segmentiq_customers.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`${fmt.int(state.total)} customers exported with the current filters.`, 'success', 'CSV downloaded');
  } catch (err) {
    toast(err.message, 'danger', 'Export failed');
  } finally {
    if (R) { btn.innerHTML = original; btn.disabled = state.total === 0; }
  }
}

function applyFilters() {
  state.page = 1;
  syncUrl();
  fetchCustomers();
}

function clearFilters() {
  clearTimeout(timer);
  state.segment = '';
  state.search = '';
  $('#exSearch').value = '';
  $('#exSearch').classList.remove('is-invalid');
  $('#exSegment').value = '';
  applyFilters();
}

function onSearchInput(input) {
  clearTimeout(timer);
  const value = input.value.trim();
  const valid = value === '' || SEARCH_RE.test(value);
  input.classList.toggle('is-invalid', !valid);
  if (!valid) return;
  timer = setTimeout(() => { state.search = value; applyFilters(); }, 300);
}

// ---------- lifecycle ----------
function unmount(root) {
  clearTimeout(timer);
  seq += 1;
  disposeTooltips(root);
  const modalEl = document.getElementById('customerModal');
  if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();
  R = null;
}

async function mount(root) {
  unmount(root);
  R = root;
  state = initialState();
  segments = [];
  root.innerHTML = shellHtml();

  const shell = $('.explorer-shell');

  shell.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]');
    if (action) {
      switch (action.dataset.action) {
        case 'sort': {
          const key = action.dataset.key;
          if (state.sort === key) state.order = state.order === 'asc' ? 'desc' : 'asc';
          else { state.sort = key; state.order = FIRST_ORDER[key] ?? 'desc'; }
          state.page = 1;
          fetchCustomers();
          return;
        }
        case 'page': {
          const p = Number(action.dataset.page);
          if (p >= 1) {
            state.page = p;
            fetchCustomers();
            $('#exResults').scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          return;
        }
        case 'clear': clearFilters(); return;
        default: break;
      }
    }
    const row = e.target.closest('tr[data-customer]');
    if (row) openCustomer(Number(row.dataset.customer));
  });

  shell.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const row = e.target.closest('tr[data-customer]');
    if (row) openCustomer(Number(row.dataset.customer));
  });

  shell.addEventListener('input', (e) => {
    if (e.target.id === 'exSearch') onSearchInput(e.target);
  });

  shell.addEventListener('change', (e) => {
    if (e.target.id === 'exSegment') { state.segment = e.target.value; applyFilters(); }
    if (e.target.id === 'exSize') { state.size = Number(e.target.value); applyFilters(); }
  });

  $('#exExport').addEventListener('click', exportCsv);

  try {
    const res = await api.segments();
    if (R !== root) return;
    segments = res.segments;
  } catch (err) {
    $('#exResults').innerHTML = errorState(err.message);
    $('#exResults [data-action="retry"]').addEventListener('click', () => mount(root));
    return;
  }

  const select = $('#exSegment');
  select.innerHTML = '<option value="">All segments</option>' + segments.map((s) =>
    `<option value="${esc(s.segment_name)}">${esc(s.segment_name)} (${fmt.int(s.customer_count)})</option>`).join('');
  select.disabled = false;

  if (state.segment && !segments.some((s) => s.segment_name === state.segment)) {
    toast(`The active model has no segment called "${state.segment}".`, 'warning', 'Filter ignored');
    state.segment = '';
    syncUrl();
  }
  select.value = state.segment;
  $('#exSearch').value = state.search;

  await fetchCustomers();
}

export default { mount, unmount };