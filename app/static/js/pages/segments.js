import { api } from '../api.js';
import { segmentColor, withAlpha, makeChart, destroyChartsIn } from '../charts.js';
import {
  esc, fmt, infoTip, initTooltips, disposeTooltips, errorState, stateBox, skeleton, toast,
} from '../ui.js';

// One small bar chart per RFM dimension (original, untransformed averages).
const PROFILE_CHARTS = [
  {
    id: 'chRecency', field: 'average_recency', title: 'Average recency',
    sub: 'Days since last purchase (lower means more recent)',
    value: (v) => `${fmt.num(v, 1)} days`, tick: (v) => v,
  },
  {
    id: 'chFrequency', field: 'average_frequency', title: 'Average frequency',
    sub: 'Orders per customer',
    value: (v) => `${fmt.num(v, 1)} orders`, tick: (v) => v,
  },
  {
    id: 'chMonetary', field: 'average_monetary', title: 'Average spend',
    sub: 'Total spend per customer',
    value: (v) => fmt.money(v), tick: (v) => (v >= 1000 ? `£${v / 1000}k` : `£${v}`),
  },
];

function headerHtml() {
  return `
    <div class="page-head">
      <div>
        <h1 class="page-title">Customer Segments</h1>
        <p class="page-sub">How the active model groups customers, and what each group looks like.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline-secondary btn-sm" id="segRefresh" type="button">
          <i class="bi bi-arrow-clockwise"></i> Refresh
        </button>
      </div>
    </div>`;
}

function loadingHtml() {
  const card = `<div class="col-12 col-md-6 col-xl-3"><div class="card-x"><div class="card-x-body d-grid gap-2">
      ${skeleton(16, '60%')}${skeleton(60)}${skeleton(70)}</div></div></div>`;
  return `
    <div class="row g-3 mb-3">
      <div class="col-12 col-xl-8"><div class="card-x"><div class="card-x-body">
        ${skeleton(14, '35%')}<div class="mt-3">${skeleton(340)}</div></div></div></div>
      <div class="col-12 col-xl-4"><div class="card-x"><div class="card-x-body d-grid gap-3">
        ${skeleton(14, '50%')}${skeleton(40)}${skeleton(40)}${skeleton(40)}${skeleton(40)}</div></div></div>
    </div>
    <div class="row g-3 mb-3">${card.repeat(4)}</div>`;
}

function statBox(label, value) {
  return `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div></div>`;
}

function bodyHtml(segments, pca) {
  if (!segments.length) {
    return `<div class="card-x">${stateBox({
      icon: 'bi-diagram-3',
      title: 'No segments available',
      text: 'The database has no segment profiles. Run python run_pipeline.py to generate them.',
    })}</div>`;
  }

  const [v1, v2] = pca.explained_variance_pct ?? [];
  const totalVar = v1 != null && v2 != null ? v1 + v2 : null;

  const keys = segments.map((s, i) => `
    <button type="button" class="seg-key" data-seg-toggle="${i}" aria-pressed="true">
      <span class="seg-dot" style="background:${segmentColor(s.segment_name, s.cluster_id)}"></span>
      <span class="seg-key-name">${esc(s.segment_name)}</span>
      <span class="seg-key-count">${fmt.int(s.customer_count)}</span>
    </button>`).join('');

  const scatter = pca.points.length
    ? '<div class="chart-box tall"><canvas id="chPca"></canvas></div>'
    : stateBox({ icon: 'bi-bullseye', title: 'No PCA coordinates', text: 'The database has no PCA points for this run.' });

  const cards = segments.map((s) => {
    const color = segmentColor(s.segment_name, s.cluster_id);
    const width = Number(s.revenue_pct) || 0;
    return `
      <div class="col-12 col-md-6 col-xl-3">
        <div class="card-x" style="border-top:3px solid ${color}">
          <div class="card-x-body">
            <div class="d-flex align-items-center gap-2">
              <span class="seg-dot" style="background:${color}"></span>
              <h3 class="seg-card-name">${esc(s.segment_name)}</h3>
            </div>
            <p class="seg-desc">${esc(s.description)}</p>
            <div class="stat-grid">
              ${statBox('Customers', `${fmt.int(s.customer_count)} (${fmt.pct(s.customer_pct)})`)}
              ${statBox('Recency', `${fmt.num(s.average_recency, 0)} days`)}
              ${statBox('Orders', fmt.num(s.average_frequency, 1))}
              ${statBox('Avg spend', fmt.money(s.average_monetary))}
            </div>
            <div class="mt-3">
              <div class="d-flex justify-content-between small mb-1">
                <span class="text-secondary">Revenue share</span>
                <span class="fw-semibold">${fmt.pct(s.revenue_pct)}</span>
              </div>
              <div class="mini-bar"><span style="width:${width}%;background:${color}"></span></div>
            </div>
            <a class="btn btn-outline-secondary btn-sm w-100 mt-3"
               href="#/explorer?segment=${encodeURIComponent(s.segment_name)}">
              <i class="bi bi-people"></i> Explore customers
            </a>
          </div>
        </div>
      </div>`;
  }).join('');

  const profileCharts = PROFILE_CHARTS.map((c) => `
    <div class="col-12 col-lg-4">
      <div class="card-x">
        <div class="card-x-head"><div>
          <h2 class="card-x-title">${esc(c.title)}</h2>
          <p class="card-x-sub">${esc(c.sub)}</p></div></div>
        <div class="card-x-body"><div class="chart-box" style="height:240px"><canvas id="${c.id}"></canvas></div></div>
      </div>
    </div>`).join('');

  const rows = segments.map((s) => {
    const color = segmentColor(s.segment_name, s.cluster_id);
    return `
      <tr>
        <td><div class="d-flex align-items-center gap-2">
          <span class="seg-dot" style="background:${color}"></span>
          <span class="fw-medium">${esc(s.segment_name)}</span></div></td>
        <td class="num">${fmt.int(s.customer_count)}</td>
        <td class="num">${fmt.num(s.average_recency, 1)}</td>
        <td class="num">${fmt.num(s.average_frequency, 2)}</td>
        <td class="num">${fmt.money(s.average_monetary)}</td>
        <td class="num">${fmt.money(s.median_monetary)}</td>
        <td class="num">${fmt.money(s.average_order_value)}</td>
        <td class="num">${fmt.money(s.total_revenue)}</td>
        <td class="num">${fmt.pct(s.revenue_pct)}</td>
      </tr>`;
  }).join('');

  return `
    <div class="row g-3 mb-3">
      <div class="col-12 col-xl-8">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Customer clusters ${infoTip('Principal Component Analysis (PCA) squeezes the three model features into two axes so the clusters can be drawn on a flat chart. It is used for display only.')}</h2>
            <p class="card-x-sub">Each point is one customer, projected onto two dimensions</p></div></div>
          <div class="card-x-body">${scatter}</div>
        </div>
      </div>
      <div class="col-12 col-xl-4">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Segments</h2>
            <p class="card-x-sub">Click a segment to show or hide it</p></div></div>
          <div class="card-x-body">
            ${keys}
            <p class="small text-secondary mt-3 mb-0">
              PCA is used only for visualisation; clustering ran on the full scaled feature space.
              ${totalVar != null ? `The two axes capture ${fmt.pct(totalVar)} of the variance.` : ''}
            </p>
          </div>
        </div>
      </div>
    </div>

    <div class="row g-3 mb-3">${cards}</div>

    <div class="row g-3 mb-3">${profileCharts}</div>

    <div class="card-x">
      <div class="card-x-head"><div>
        <h2 class="card-x-title">Full segment profiles</h2>
        <p class="card-x-sub">Original values. Compare average and median spend to see how skewed each segment is.</p></div></div>
      <div class="card-x-body flush">
        <div class="table-wrap">
          <table class="table-x">
            <thead><tr>
              <th>Segment</th><th class="num">Customers</th><th class="num">Avg recency (days)</th>
              <th class="num">Avg orders</th><th class="num">Avg spend</th>
              <th class="num">Median spend ${infoTip('Half of the segment spent less than this. A median far below the average means a few very large customers pull the average up.')}</th>
              <th class="num">Avg order value</th><th class="num">Revenue</th><th class="num">Revenue share</th>
            </tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    </div>`;
}

function drawScatter(body, segments, pca) {
  const canvas = body.querySelector('#chPca');
  if (!canvas) return null;

  const byCluster = new Map(segments.map((s) => [s.cluster_id, []]));
  for (const [x, y, cluster] of pca.points) byCluster.get(cluster)?.push({ x, y });
  const [v1, v2] = pca.explained_variance_pct ?? [];

  return makeChart(canvas, {
    type: 'scatter',
    data: {
      datasets: segments.map((s) => {
        const color = segmentColor(s.segment_name, s.cluster_id);
        return {
          label: s.segment_name,
          data: byCluster.get(s.cluster_id) ?? [],
          backgroundColor: withAlpha(color, 0.55),
          borderWidth: 0,
          pointRadius: 3,
          pointHoverRadius: 5,
        };
      }),
    },
    options: {
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: () => '',
            label: (c) => ` ${c.dataset.label}  (PC1 ${c.parsed.x.toFixed(2)}, PC2 ${c.parsed.y.toFixed(2)})`,
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: v1 != null ? `PC1 (${fmt.pct(v1)} of variance)` : 'PC1' },
          grid: { color: '#EEF2F7' },
        },
        y: {
          title: { display: true, text: v2 != null ? `PC2 (${fmt.pct(v2)} of variance)` : 'PC2' },
          grid: { color: '#EEF2F7' },
        },
      },
    },
  });
}

function drawProfileCharts(body, segments) {
  const labels = segments.map((s) => s.segment_name);
  const colors = segments.map((s) => segmentColor(s.segment_name, s.cluster_id));

  PROFILE_CHARTS.forEach((c) => {
    makeChart(body.querySelector(`#${c.id}`), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data: segments.map((s) => s[c.field]),
          backgroundColor: colors, borderRadius: 6, maxBarThickness: 28,
        }],
      },
      options: {
        indexAxis: 'y',
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => ` ${c.value(ctx.parsed.x)}` } },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: '#EEF2F7' }, ticks: { callback: c.tick } },
          y: { grid: { display: false } },
        },
      },
    });
  });
}

function wireSegmentKeys(body, scatterChart) {
  if (!scatterChart) return;
  body.querySelectorAll('[data-seg-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.segToggle);
      const visible = scatterChart.isDatasetVisible(i);
      scatterChart.setDatasetVisibility(i, !visible);
      scatterChart.update();
      btn.classList.toggle('off', visible);
      btn.setAttribute('aria-pressed', String(!visible));
    });
  });
}

async function load(root, notify = false) {
  const body = root.querySelector('#segBody');
  try {
    const [{ segments }, pca] = await Promise.all([api.segments(), api.pca()]);
    body.innerHTML = bodyHtml(segments, pca);
    if (segments.length) {
      const scatter = drawScatter(body, segments, pca);
      drawProfileCharts(body, segments);
      wireSegmentKeys(body, scatter);
      initTooltips(body);
    }
    if (notify) toast('Segment data refreshed.', 'success');
  } catch (err) {
    body.innerHTML = `<div class="card-x">${errorState(err.message)}</div>`;
    body.querySelector('[data-action="retry"]').addEventListener('click', () => {
      body.innerHTML = loadingHtml();
      load(root);
    });
  }
}

function unmount(root) {
  destroyChartsIn(root);
  disposeTooltips(root);
}

async function mount(root) {
  unmount(root);
  root.innerHTML = `${headerHtml()}<div id="segBody">${loadingHtml()}</div>`;
  root.querySelector('#segRefresh').addEventListener('click', () => {
    const body = root.querySelector('#segBody');
    unmount(body);
    body.innerHTML = loadingHtml();
    load(root, true);
  });
  await load(root);
}

export default { mount, unmount };