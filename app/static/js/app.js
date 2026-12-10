import { api } from './api.js';
import { setupChartDefaults } from './charts.js';
import { ALGO_NAMES, esc, fmt, skeleton, stateBox, toast } from './ui.js';

setupChartDefaults();

// ---------- page registry (loaded lazily) ----------
const PAGES = {
  overview: { title: 'Overview', load: () => import('./pages/overview.js') },
  segments: { title: 'Customer Segments', load: () => import('./pages/segments.js') },
  explorer: { title: 'Customer Explorer', load: () => import('./pages/explorer.js') },
  lab: { title: 'Model Laboratory', load: () => import('./pages/lab.js') },
};

const appEl = document.getElementById('app');
const ctx = {
  navigate: (name) => { location.hash = `#/${name}`; },
  refreshActiveRun,
};
let current = null; // { name, mod }

// ---------- sidebar ----------
const isDesktop = () => window.matchMedia('(min-width: 992px)').matches;
const SIDEBAR_KEY = 'segmentiq.sidebarCollapsed';

if (localStorage.getItem(SIDEBAR_KEY) === '1') appEl.classList.add('collapsed');

document.getElementById('sidebarToggle').addEventListener('click', () => {
  if (isDesktop()) {
    const collapsed = appEl.classList.toggle('collapsed');
    localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
  } else {
    appEl.classList.toggle('sidebar-open');
  }
});
document.getElementById('sidebarBackdrop').addEventListener('click', () =>
  appEl.classList.remove('sidebar-open'));
window.addEventListener('resize', () => { if (isDesktop()) appEl.classList.remove('sidebar-open'); });

// ---------- active model chip ----------
async function refreshActiveRun() {
  const chip = document.getElementById('runChip');
  const set = (dotClass, text, badge = '') => {
    chip.innerHTML = `<span class="dot ${dotClass}"></span><span class="chip-text">${esc(text)}</span>${badge}`;
  };
  try {
    const { runs, recommended_run_id: recommendedId } = await api.runs();
    const active = runs.find((r) => r.is_selected);
    if (!active) { set('idle', 'No active model'); return; }
    const name = `${ALGO_NAMES[active.algorithm] ?? active.algorithm} · K=${active.n_clusters}`;
    const badge = active.id === recommendedId
      ? '<span class="badge-soft success">Recommended</span>'
      : '<span class="badge-soft warning">Custom</span>';
    set('', name, badge);
  } catch (err) {
    set('danger', 'Backend unavailable');
    toast(err.message, 'danger', 'Could not load model information');
  }
}
document.getElementById('runChip').addEventListener('click', () => ctx.navigate('lab'));

// ---------- pipeline info modal ----------
const CLEANING_LABELS = {
  raw_rows: 'Raw transaction rows',
  removed_missing_customer: 'Removed: missing customer ID',
  removed_cancellations: 'Removed: cancellation invoices',
  removed_invalid_quantity: 'Removed: invalid quantity',
  removed_invalid_price: 'Removed: non-positive unit price',
  clean_rows: 'Clean transaction rows',
  customers_retained: 'Customers retained',
};
let infoCache = null;

function infoHtml(info) {
  const report = info.cleaning_report ?? {};
  const rows = Object.entries(CLEANING_LABELS)
    .filter(([key]) => key in report)
    .map(([key, label]) => `<tr><td>${esc(label)}</td><td class="num">${fmt.int(report[key])}</td></tr>`)
    .join('');
  const rules = info.selection_rules;
  const variance = info.pca_explained_variance_pct;
  const detail = (label, value) =>
    `<div class="metric-row"><div class="metric-name">${esc(label)}</div><div class="metric-value">${value}</div></div>`;

  return `
    <h6 class="fw-semibold mb-2">Dataset</h6>
    <p class="small text-secondary mb-3">${esc(info.dataset?.attribution ?? '')}</p>

    <h6 class="fw-semibold mb-2">Data cleaning</h6>
    <div class="card-x mb-3"><div class="table-wrap"><table class="table-x"><tbody>${rows}</tbody></table></div></div>

    <h6 class="fw-semibold mb-1">Pipeline settings</h6>
    ${detail('RFM snapshot date', esc(info.snapshot_date ?? '—'))}
    ${detail('Model input features', esc((info.model_features ?? []).join(', ')))}
    ${detail('Random state', esc(info.random_state ?? '—'))}
    ${rules ? detail('Model selection rule',
      `K ${esc(rules.min_k)}–${esc(rules.max_k)}, smallest cluster ≥ ${esc(rules.min_cluster_pct)}%`) : ''}
    ${variance ? detail('PCA variance explained (PC1, PC2)',
      `${fmt.pct(variance[0])}, ${fmt.pct(variance[1])}`) : ''}
    ${info.created_at ? detail('Pipeline last run', esc(new Date(info.created_at).toLocaleString('en-GB'))) : ''}`;
}

async function openInfo() {
  const modalEl = document.getElementById('infoModal');
  const body = modalEl.querySelector('.modal-body');
  body.innerHTML = `<div class="d-grid gap-3">${skeleton(16, '40%')}${skeleton(120)}${skeleton(16, '30%')}${skeleton(90)}</div>`;
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
  try {
    infoCache ??= await api.datasetInfo();
    body.innerHTML = infoHtml(infoCache);
  } catch (err) {
    body.innerHTML = stateBox({
      icon: 'bi-exclamation-triangle', tone: 'danger',
      title: 'Could not load pipeline information', text: err.message,
    });
  }
}
document.getElementById('infoBtn').addEventListener('click', openInfo);

// ---------- router ----------
async function route() {
  const requested = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'overview';
  const name = PAGES[requested] ? requested : 'overview';
  if (name !== requested) history.replaceState(null, '', '#/overview');

  if (current?.mod?.unmount) {
    try { current.mod.unmount(document.getElementById(`page-${current.name}`)); } catch (e) { console.error(e); }
  }

  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.id !== `page-${name}`; });
  document.querySelectorAll('.nav-item').forEach((a) => {
    const active = a.dataset.page === name;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.getElementById('topTitle').textContent = PAGES[name].title;
  appEl.classList.remove('sidebar-open');

  const el = document.getElementById(`page-${name}`);
  let mod;
  try {
    mod = (await PAGES[name].load()).default;
  } catch (err) {
    console.error(err);
    current = { name, mod: null };
    el.innerHTML = `<div class="card-x">${stateBox({
      icon: 'bi-hammer',
      title: `${PAGES[name].title} is not available yet`,
      text: 'This page script could not be loaded. If you have not added it yet, it comes in an upcoming step; otherwise check the browser console.',
    })}</div>`;
    return;
  }
  current = { name, mod };
  try {
    await mod.mount(el, ctx);
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="card-x">${stateBox({
      icon: 'bi-exclamation-triangle', tone: 'danger',
      title: 'This page failed to render', text: err.message,
    })}</div>`;
  }
}

window.addEventListener('hashchange', route);
refreshActiveRun();
route();