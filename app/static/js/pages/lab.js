import { api } from '../api.js';
import { makeChart, destroyChartsIn } from '../charts.js';
import {
  ALGO_NAMES, METRIC_INFO, esc, fmt, infoTip, initTooltips, disposeTooltips,
  confirmDialog, errorState, skeleton, toast,
} from '../ui.js';

const ALGO_COLORS = { kmeans: '#2563EB', agglomerative: '#8B5CF6', gmm: '#D97706' };

const CHART_METRICS = {
  silhouette: { tab: 'Silhouette', field: 'silhouette_score', info: 'silhouette', digits: 4 },
  davies_bouldin: { tab: 'Davies-Bouldin', field: 'davies_bouldin_score', info: 'davies_bouldin', digits: 4 },
  calinski_harabasz: { tab: 'Calinski-Harabasz', field: 'calinski_harabasz_score', info: 'calinski_harabasz', digits: 1 },
  inertia: { tab: 'Inertia', field: 'inertia', info: 'inertia', digits: 0 },
  bic: { tab: 'BIC', field: 'bic', info: 'bic', digits: 0 },
  aic: { tab: 'AIC', field: 'aic', info: 'aic', digits: 0 },
};

const defaults = () => ({
  runs: [], recommendedId: null, rules: null, randomState: null,
  metric: 'silhouette', algo: 'all', sortKey: null, sortDir: 'desc',
});
let state = defaults();
let R = null; // page root element
const $ = (sel) => R.querySelector(sel);

// ---------- helpers ----------
const runLabel = (r) => `${ALGO_NAMES[r.algorithm] ?? r.algorithm} (K=${r.n_clusters})`;

function paramSummary(r) {
  const p = r.parameters ?? {};
  if (r.algorithm === 'kmeans') return `n_init ${p.n_init}`;
  if (r.algorithm === 'agglomerative') return `${p.linkage} linkage`;
  return `${p.covariance_type} covariance, n_init ${p.n_init}`;
}

// ---------- markup ----------
function shellHtml() {
  const algoOptions = Object.entries(ALGO_NAMES)
    .map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('');

  return `
  <div class="lab-shell">
    <div class="page-head">
      <div>
        <h1 class="page-title">Model Laboratory</h1>
        <p class="page-sub">Run clustering experiments and compare them with unsupervised evaluation metrics.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline-secondary btn-sm" id="labRefresh" type="button">
          <i class="bi bi-arrow-clockwise"></i> Refresh
        </button>
      </div>
    </div>

    <div class="row g-3 mb-3">
      <div class="col-12 col-xl-4">
        <div class="d-grid gap-3 align-content-start">
          <div class="card-x">
            <div class="card-x-head"><div>
              <h2 class="card-x-title">Run an experiment</h2>
              <p class="card-x-sub">Fits a model on the same cleaned customers and features</p></div></div>
            <div class="card-x-body">
              <form id="labForm" novalidate>
                <div class="mb-3">
                  <label class="form-label" for="fAlgo">Algorithm</label>
                  <select class="form-select" id="fAlgo">${algoOptions}</select>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="fK">Number of clusters (K)
                    ${infoTip('How many customer segments the algorithm should find. Must be a whole number from 2 to 12.')}</label>
                  <input class="form-control" id="fK" type="number" min="2" max="12" step="1" value="4" inputmode="numeric">
                  <div class="invalid-feedback">Enter a whole number between 2 and 12.</div>
                </div>

                <div data-params="kmeans">
                  <div class="mb-3">
                    <label class="form-label" for="fKmInit">Restarts (n_init)
                      ${infoTip('How many times K-Means restarts from different random centres. The best result is kept.')}</label>
                    <input class="form-control" id="fKmInit" type="number" min="1" max="50" step="1" value="10">
                    <div class="invalid-feedback">Enter a whole number between 1 and 50.</div>
                  </div>
                </div>

                <div data-params="agglomerative" hidden>
                  <div class="mb-3">
                    <label class="form-label" for="fLinkage">Linkage
                      ${infoTip('How the distance between two groups of customers is measured when merging them. Ward minimises the variance inside clusters.')}</label>
                    <select class="form-select" id="fLinkage">
                      <option value="ward">Ward</option><option value="complete">Complete</option>
                      <option value="average">Average</option><option value="single">Single</option>
                    </select>
                  </div>
                </div>

                <div data-params="gmm" hidden>
                  <div class="mb-3">
                    <label class="form-label" for="fCov">Covariance type
                      ${infoTip('The shape each Gaussian cluster may take. Full lets every cluster have its own shape; the other options are more constrained.')}</label>
                    <select class="form-select" id="fCov">
                      <option value="full">Full</option><option value="tied">Tied</option>
                      <option value="diag">Diagonal</option><option value="spherical">Spherical</option>
                    </select>
                  </div>
                  <div class="mb-3">
                    <label class="form-label" for="fGmmInit">Restarts (n_init)
                      ${infoTip('How many times the GMM is fitted from different starting points. The best fit is kept.')}</label>
                    <input class="form-control" id="fGmmInit" type="number" min="1" max="50" step="1" value="5">
                    <div class="invalid-feedback">Enter a whole number between 1 and 50.</div>
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label" for="fSeed">Random state
                    ${infoTip('Fixed so that every experiment is reproducible.')}</label>
                  <input class="form-control" id="fSeed" type="text" value="…" disabled>
                </div>

                <button class="btn btn-primary w-100" type="submit" id="runBtn" disabled>
                  <i class="bi bi-play-fill"></i> Run experiment
                </button>
              </form>
            </div>
          </div>

          <div class="card-x">
            <div class="card-x-head"><div><h2 class="card-x-title">How the recommendation works</h2></div></div>
            <div class="card-x-body" id="labRationale">${skeleton(80)}</div>
          </div>
        </div>
      </div>

      <div class="col-12 col-xl-8" id="labChartCol">
        <div class="card-x"><div class="card-x-body">${skeleton(14, '45%')}<div class="mt-3">${skeleton(380)}</div></div></div>
      </div>
    </div>

    <div id="labTableBox">
      <div class="card-x"><div class="card-x-body">${skeleton(14, '30%')}<div class="mt-3">${skeleton(220)}</div></div></div>
    </div>
  </div>`;
}

function chartCardHtml() {
  const base = state.runs.filter((r) => !r.is_custom);
  const ks = base.map((r) => r.n_clusters);
  const range = ks.length ? `K=${Math.min(...ks)} to ${Math.max(...ks)}` : 'K sweep';
  const tabs = Object.entries(CHART_METRICS).map(([key, m]) => `
    <button type="button" class="btn btn-sm ${key === state.metric ? 'btn-primary' : 'btn-outline-secondary'}"
            data-metric="${key}">${esc(m.tab)}</button>`).join('');
  return `
    <div class="card-x">
      <div class="card-x-head"><div>
        <h2 class="card-x-title">Metric comparison by number of clusters</h2>
        <p class="card-x-sub">Pipeline sweep (${esc(range)}), all algorithms on the same customers</p></div></div>
      <div class="card-x-body">
        <div class="d-flex flex-wrap gap-1 mb-3">${tabs}</div>
        <div class="chart-box tall"><canvas id="labChart"></canvas></div>
        <p class="small text-secondary mt-3 mb-1" id="labChartNote"></p>
        <p class="small text-secondary mb-0">★ marks the recommended run; a larger marker is the active run.</p>
      </div>
    </div>`;
}

function tableCardHtml() {
  const options = ['<option value="all">All algorithms</option>',
    ...Object.entries(ALGO_NAMES).map(([v, n]) =>
      `<option value="${v}" ${state.algo === v ? 'selected' : ''}>${esc(n)}</option>`)].join('');
  return `
    <div class="card-x">
      <div class="card-x-head">
        <div><h2 class="card-x-title">All experiments</h2><p class="card-x-sub" id="labCount"></p></div>
        <select class="form-select form-select-sm" id="labAlgoFilter" style="width:auto" aria-label="Filter by algorithm">${options}</select>
      </div>
      <div class="card-x-body flush"><div class="table-wrap" id="labTable"></div></div>
    </div>`;
}

// ---------- rendering ----------
function renderRationale() {
  const r = state.rules;
  $('#labRationale').innerHTML = r ? `
    <p class="small text-secondary mb-2">The recommended model is chosen automatically, not from a single metric:</p>
    <ol class="small text-secondary ps-3 mb-0 d-grid gap-1">
      <li>Only runs with K from <strong>${esc(r.min_k)}</strong> to <strong>${esc(r.max_k)}</strong> are considered, so segments stay useful to a business.</li>
      <li>Runs with a cluster under <strong>${esc(r.min_cluster_pct)}%</strong> of customers are dropped.</li>
      <li>The rest are ranked on Silhouette, Davies-Bouldin and Calinski-Harabasz; the lowest combined rank wins.</li>
    </ol>` : '<p class="small text-secondary mb-0">No selection rules were saved by the pipeline.</p>';
}

function renderChart() {
  const m = CHART_METRICS[state.metric];
  const base = state.runs.filter((r) => !r.is_custom);
  const ks = [...new Set(base.map((r) => r.n_clusters))].sort((a, b) => a - b);

  const datasets = Object.keys(ALGO_NAMES).map((algo) => {
    const pts = ks.map((k) => base.find((r) => r.algorithm === algo && r.n_clusters === k) ?? null);
    const values = pts.map((r) => r?.[m.field] ?? null);
    if (values.every((v) => v == null)) return null;
    return {
      label: ALGO_NAMES[algo],
      data: values,
      runs: pts,
      borderColor: ALGO_COLORS[algo],
      backgroundColor: ALGO_COLORS[algo],
      borderWidth: 2,
      tension: 0.25,
      spanGaps: false,
      pointStyle: pts.map((r) => (r?.is_recommended ? 'star' : 'circle')),
      pointRadius: pts.map((r) => (r?.is_recommended ? 9 : r?.is_selected ? 7 : 4)),
      pointHoverRadius: 9,
    };
  }).filter(Boolean);

  makeChart($('#labChart'), {
    type: 'line',
    data: { labels: ks.map((k) => `K=${k}`), datasets },
    options: {
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            label: (c) => ` ${c.dataset.label}: ${fmt.num(c.parsed.y, m.digits)}`,
            afterLabel: (c) => {
              const r = c.dataset.runs[c.dataIndex];
              return [r?.is_recommended && 'Recommended run', r?.is_selected && 'Active run'].filter(Boolean);
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false } },
        y: { grid: { color: '#EEF2F7' }, title: { display: true, text: m.tab } },
      },
    },
  });

  const info = METRIC_INFO[m.info];
  const extra = ['aic', 'bic', 'inertia'].includes(state.metric) && state.metric !== 'inertia'
    ? ' Very low or negative values at high K usually signal a degenerate fit, so read them together with cluster sizes.'
    : '';
  $('#labChartNote').innerHTML = `<strong>${esc(info.label)}</strong> (${esc(info.hint.toLowerCase())}). ${esc(info.help)}${esc(extra)}`;
}

function visibleRuns() {
  let rows = state.runs.filter((r) => state.algo === 'all' || r.algorithm === state.algo);
  if (state.sortKey) {
    const dir = state.sortDir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const x = a[state.sortKey];
      const y = b[state.sortKey];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x - y) * dir;
    });
  }
  return rows;
}

function sortHead(key, label, tip = '') {
  const active = state.sortKey === key;
  const arrow = active
    ? `<i class="bi bi-caret-${state.sortDir === 'asc' ? 'up' : 'down'}-fill"></i>`
    : '<i class="bi bi-chevron-expand opacity-50"></i>';
  return `<th class="num"><button type="button" class="sort-btn" data-action="sort" data-key="${key}">${esc(label)} ${arrow}</button>${tip ? ' ' + infoTip(tip) : ''}</th>`;
}

function rowHtml(r, best) {
  const badges = [];
  if (r.is_selected) badges.push('<span class="badge-soft primary">Active</span>');
  if (r.is_recommended) badges.push('<span class="badge-soft success">Recommended</span>');
  if (r.is_custom) badges.push('<span class="badge-soft neutral">Custom</span>');

  const fit = r.inertia != null ? `Inertia ${fmt.int(r.inertia)}`
    : r.bic != null ? `BIC ${fmt.int(r.bic)}` : '—';
  const minPct = state.rules?.min_cluster_pct;
  const small = minPct != null && r.smallest_cluster_pct < minPct;
  const cls = (key) => (r[key] != null && r[key] === best[key] ? 'num best' : 'num');

  const actions = [
    r.is_selected
      ? '<span class="small text-secondary">In use</span>'
      : `<button class="btn btn-outline-secondary btn-sm" type="button" data-action="activate" data-run="${r.id}">Set active</button>`,
    r.is_custom
      ? `<button class="icon-btn-sm ms-1" type="button" data-action="delete" data-run="${r.id}" aria-label="Delete experiment" title="Delete this experiment"><i class="bi bi-trash"></i></button>`
      : '',
  ].join('');

  return `
    <tr data-run="${r.id}">
      <td><div class="fw-medium">${esc(ALGO_NAMES[r.algorithm] ?? r.algorithm)}</div>
          <div class="small text-secondary">${esc(paramSummary(r))}</div></td>
      <td class="num">${r.n_clusters}</td>
      <td class="${cls('silhouette_score')}">${fmt.num(r.silhouette_score, 4)}</td>
      <td class="${cls('davies_bouldin_score')}">${fmt.num(r.davies_bouldin_score, 4)}</td>
      <td class="${cls('calinski_harabasz_score')}">${fmt.num(r.calinski_harabasz_score, 1)}</td>
      <td class="num">${fmt.pct(r.smallest_cluster_pct)}${small
        ? ` <i class="bi bi-exclamation-triangle-fill text-warning" data-bs-toggle="tooltip" title="${esc(`Below the ${minPct}% minimum used when recommending a model`)}"></i>` : ''}</td>
      <td class="num small text-secondary">${esc(fit)}</td>
      <td><div class="d-flex flex-wrap gap-1">${badges.join('') || '<span class="text-secondary small">—</span>'}</div></td>
      <td class="num text-nowrap">${actions}</td>
    </tr>`;
}

function renderTable() {
  const box = $('#labTable');
  disposeTooltips(box);
  const rows = visibleRuns();

  const bestOf = (key, dir) => {
    const vals = rows.map((r) => r[key]).filter((v) => v != null);
    if (!vals.length) return null;
    return dir === 'max' ? Math.max(...vals) : Math.min(...vals);
  };
  const best = {
    silhouette_score: bestOf('silhouette_score', 'max'),
    davies_bouldin_score: bestOf('davies_bouldin_score', 'min'),
    calinski_harabasz_score: bestOf('calinski_harabasz_score', 'max'),
  };

  $('#labCount').textContent =
    `Showing ${rows.length} of ${state.runs.length} runs. Best values in the current view are highlighted.`;

  box.innerHTML = `
    <table class="table-x">
      <thead><tr>
        <th>Algorithm</th>
        ${sortHead('n_clusters', 'K')}
        ${sortHead('silhouette_score', 'Silhouette', METRIC_INFO.silhouette.help)}
        ${sortHead('davies_bouldin_score', 'Davies-Bouldin', METRIC_INFO.davies_bouldin.help)}
        ${sortHead('calinski_harabasz_score', 'Calinski-Harabasz', METRIC_INFO.calinski_harabasz.help)}
        ${sortHead('smallest_cluster_pct', 'Smallest cluster')}
        <th class="num">Fit score</th>
        <th>Status</th>
        <th></th>
      </tr></thead>
      <tbody>${rows.map((r) => rowHtml(r, best)).join('')}</tbody>
    </table>`;
  initTooltips(box);
}

// ---------- data loading ----------
async function load(highlightId = null) {
  const root = R;
  try {
    const [res, info] = await Promise.all([api.runs(), api.datasetInfo().catch(() => null)]);
    if (R !== root) return; // user navigated away
    state.runs = res.runs;
    state.recommendedId = res.recommended_run_id;
    state.rules = res.selection_rules;
    if (info?.random_state != null) state.randomState = info.random_state;
    $('#fSeed').value = state.randomState ?? 'Unavailable';

    if (!state.runs.length) {
      $('#labChartCol').innerHTML = `<div class="card-x">${errorState('No experiments found. Run python run_pipeline.py first.')}</div>`;
      $('#labTableBox').innerHTML = '';
      return;
    }

    disposeTooltips($('#labChartCol'));
    destroyChartsIn($('#labChartCol'));
    $('#labChartCol').innerHTML = chartCardHtml();
    $('#labTableBox').innerHTML = tableCardHtml();
    renderChart();
    renderTable();
    renderRationale();
    initTooltips(R);
    $('#runBtn').disabled = false;

    if (highlightId) {
      const tr = $(`#labTable tr[data-run="${highlightId}"]`);
      if (tr) {
        tr.classList.add('row-flash');
        tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => tr.classList.remove('row-flash'), 4000);
      }
    }
  } catch (err) {
    if (R !== root) return;
    $('#labChartCol').innerHTML = `<div class="card-x">${errorState(err.message)}</div>`;
    $('#labTableBox').innerHTML = '';
    $('#labChartCol [data-action="retry"]').addEventListener('click', () => {
      $('#labChartCol').innerHTML = `<div class="card-x"><div class="card-x-body">${skeleton(380)}</div></div>`;
      load();
    });
  }
}

// ---------- form ----------
function syncParamFields() {
  const algo = $('#fAlgo').value;
  R.querySelectorAll('[data-params]').forEach((el) => { el.hidden = el.dataset.params !== algo; });
}

function intField(input, min, max) {
  const raw = input.value.trim();
  const n = Number(raw);
  const ok = raw !== '' && Number.isInteger(n) && n >= min && n <= max;
  input.classList.toggle('is-invalid', !ok);
  return ok ? n : null;
}

function readForm() {
  const algorithm = $('#fAlgo').value;
  const k = intField($('#fK'), 2, 12);
  const body = { algorithm, k };
  let valid = k !== null;

  if (algorithm === 'kmeans') {
    body.n_init = intField($('#fKmInit'), 1, 50);
    valid = valid && body.n_init !== null;
  } else if (algorithm === 'agglomerative') {
    body.linkage = $('#fLinkage').value;
  } else {
    body.covariance_type = $('#fCov').value;
    body.n_init = intField($('#fGmmInit'), 1, 50);
    valid = valid && body.n_init !== null;
  }
  return valid ? body : null;
}

function setRunning(running) {
  const btn = $('#runBtn');
  btn.disabled = running;
  btn.innerHTML = running
    ? '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Running…'
    : '<i class="bi bi-play-fill"></i> Run experiment';
}

async function onSubmit(e) {
  e.preventDefault();
  const body = readForm();
  if (!body) {
    toast('Please fix the highlighted fields.', 'warning', 'Check your settings');
    return;
  }
  setRunning(true);
  try {
    const res = await api.runExperiment(body);
    if (state.algo !== 'all' && state.algo !== body.algorithm) state.algo = 'all';
    await load(res.run_id);
    const label = `${ALGO_NAMES[body.algorithm]} (K=${body.k})`;
    if (res.created) toast(`${label} finished. Compare it in the table below.`, 'success', 'Experiment complete');
    else toast(`An identical experiment already exists, so no new run was created.`, 'info', label);
  } catch (err) {
    toast(err.message, 'danger', 'Experiment failed');
  } finally {
    if (R) setRunning(false);
  }
}

// ---------- actions ----------
async function activate(runId, ctx) {
  const run = state.runs.find((r) => r.id === runId);
  if (!run) return;
  const ok = await confirmDialog({
    title: 'Change the active model?',
    message: `Make ${runLabel(run)} the active model? The Overview, Customer Segments and Customer Explorer pages will switch to its segments.`,
    confirmText: 'Set as active',
  });
  if (!ok) return;
  try {
    await api.selectRun(runId);
    toast(`${runLabel(run)} is now the active model.`, 'success');
    await load();
    ctx.refreshActiveRun();
  } catch (err) {
    toast(err.message, 'danger', 'Could not change the active model');
  }
}

async function removeRun(runId, ctx) {
  const run = state.runs.find((r) => r.id === runId);
  if (!run) return;
  const ok = await confirmDialog({
    title: 'Delete this experiment?',
    message: `${runLabel(run)} (${paramSummary(run)}) and its customer assignments will be permanently removed.${
      run.is_selected ? ' It is the active model, so the recommended model will become active again.' : ''}`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteRun(runId);
    toast('Experiment deleted.', 'success');
    await load();
    ctx.refreshActiveRun();
  } catch (err) {
    toast(err.message, 'danger', 'Could not delete the experiment');
  }
}

// ---------- lifecycle ----------
function unmount(root) {
  destroyChartsIn(root);
  disposeTooltips(root);
  R = null;
}

async function mount(root, ctx) {
  unmount(root);
  R = root;
  state = defaults();
  root.innerHTML = shellHtml();
  initTooltips(root);

  const shell = $('.lab-shell');

  shell.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action], [data-metric]');
    if (!t) return;
    if (t.dataset.metric) {
      state.metric = t.dataset.metric;
      R.querySelectorAll('[data-metric]').forEach((b) => {
        const on = b.dataset.metric === state.metric;
        b.classList.toggle('btn-primary', on);
        b.classList.toggle('btn-outline-secondary', !on);
      });
      renderChart();
      return;
    }
    switch (t.dataset.action) {
      case 'sort': {
        const key = t.dataset.key;
        if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else { state.sortKey = key; state.sortDir = key === 'davies_bouldin_score' || key === 'n_clusters' ? 'asc' : 'desc'; }
        renderTable();
        break;
      }
      case 'activate': activate(Number(t.dataset.run), ctx); break;
      case 'delete': removeRun(Number(t.dataset.run), ctx); break;
      default: break;
    }
  });

  shell.addEventListener('change', (e) => {
    if (e.target.id === 'fAlgo') syncParamFields();
    if (e.target.id === 'labAlgoFilter') { state.algo = e.target.value; renderTable(); }
  });

  $('#labForm').addEventListener('submit', onSubmit);
  $('#labRefresh').addEventListener('click', async () => {
    await load();
    toast('Experiment data refreshed.', 'success');
  });

  syncParamFields();
  await load();
}

export default { mount, unmount };