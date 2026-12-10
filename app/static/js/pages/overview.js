import { api } from '../api.js';
import { segmentColor, makeChart, destroyChartsIn } from '../charts.js';
import {
  ALGO_NAMES, METRIC_INFO, esc, fmt, infoTip, initTooltips, disposeTooltips,
  errorState, stateBox, skeleton, toast,
} from '../ui.js';

function headerHtml() {
  return `
    <div class="page-head">
      <div>
        <h1 class="page-title">Overview</h1>
        <p class="page-sub">Customer base summary for the active segmentation model.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-outline-secondary btn-sm" id="ovRefresh" type="button">
          <i class="bi bi-arrow-clockwise"></i> Refresh
        </button>
      </div>
    </div>`;
}

function loadingHtml() {
  const kpi = `<div class="col-12 col-sm-6 col-xl-3"><div class="card-x kpi">
      ${skeleton(40, '40px')}<div class="flex-grow-1 d-grid gap-2">${skeleton(12, '60%')}${skeleton(26, '80%')}${skeleton(10, '50%')}</div>
    </div></div>`;
  const chart = (cols) => `<div class="col-12 ${cols}"><div class="card-x"><div class="card-x-body">
      ${skeleton(14, '40%')}<div class="mt-3">${skeleton(250)}</div></div></div></div>`;
  return `
    <div class="row g-3 mb-3">${kpi.repeat(4)}</div>
    <div class="row g-3 mb-3">${chart('col-lg-5')}${chart('col-lg-7')}</div>`;
}

function bodyHtml({ run, kpis, segments }) {
  if (!segments.length) {
    return `<div class="card-x">${stateBox({
      icon: 'bi-database-exclamation',
      title: 'No segments yet',
      text: 'The database has no segment profiles. Run python run_pipeline.py to generate them.',
    })}</div>`;
  }

  const algo = ALGO_NAMES[run.algorithm] ?? run.algorithm;
  const cards = [
    { icon: 'bi-people', label: 'Customers analysed', value: fmt.int(kpis.customers_analysed), sub: 'Unique customers after cleaning' },
    { icon: 'bi-cash-stack', label: 'Total revenue', value: fmt.money(kpis.total_revenue), sub: 'Across all analysed customers' },
    { icon: 'bi-wallet2', label: 'Average customer spend', value: fmt.money(kpis.average_customer_spend), sub: 'Mean total spend per customer' },
    { icon: 'bi-diagram-3', label: 'Segments generated', value: fmt.int(kpis.segments_generated), sub: `${algo}, K=${run.n_clusters}` },
  ];
  const kpiHtml = cards.map((k) => `
    <div class="col-12 col-sm-6 col-xl-3">
      <div class="card-x kpi">
        <div class="kpi-icon"><i class="bi ${k.icon}"></i></div>
        <div>
          <div class="kpi-label">${esc(k.label)}</div>
          <div class="kpi-value">${esc(k.value)}</div>
          <div class="kpi-sub">${esc(k.sub)}</div>
        </div>
      </div>
    </div>`).join('');

  const top = segments[0]; // API returns segments ordered by revenue share
  const insight = top.revenue_pct > top.customer_pct
    ? `The <strong>${esc(top.segment_name)}</strong> segment accounts for ${fmt.pct(top.customer_pct)} of customers but ${fmt.pct(top.revenue_pct)} of revenue.`
    : `<strong>${esc(top.segment_name)}</strong> is the largest revenue contributor at ${fmt.pct(top.revenue_pct)}.`;

  const metricRows = [
    ['silhouette', run.silhouette_score, 4],
    ['davies_bouldin', run.davies_bouldin_score, 4],
    ['calinski_harabasz', run.calinski_harabasz_score, 1],
  ].map(([key, value, digits]) => {
    const m = METRIC_INFO[key];
    return `
      <div class="metric-row">
        <div class="metric-name">${esc(m.label)} ${infoTip(m.help)}</div>
        <div>
          <div class="metric-value">${fmt.num(value, digits)}</div>
          <div class="metric-hint">${esc(m.hint)}</div>
        </div>
      </div>`;
  }).join('');

  const rows = segments.map((s) => {
    const color = segmentColor(s.segment_name, s.cluster_id);
    const width = Number(s.revenue_pct) || 0;
    return `
      <tr>
        <td><div class="d-flex align-items-center gap-2">
          <span class="seg-dot" style="background:${color}"></span>
          <span class="fw-medium">${esc(s.segment_name)}</span></div></td>
        <td class="num">${fmt.int(s.customer_count)}</td>
        <td class="num">${fmt.pct(s.customer_pct)}</td>
        <td class="num">${fmt.money(s.total_revenue)}</td>
        <td><div class="d-flex align-items-center gap-2" style="min-width:150px">
          <div class="mini-bar flex-grow-1"><span style="width:${width}%;background:${color}"></span></div>
          <span class="small num" style="min-width:48px;text-align:right">${fmt.pct(s.revenue_pct)}</span></div></td>
        <td class="num">${fmt.money(s.average_monetary)}</td>
      </tr>`;
  }).join('');

  return `
    <div class="row g-3 mb-3">${kpiHtml}</div>

    <div class="row g-3 mb-3">
      <div class="col-12 col-lg-5">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Customers by segment</h2>
            <p class="card-x-sub">Share of the customer base</p></div></div>
          <div class="card-x-body"><div class="chart-box"><canvas id="chCustomers"></canvas></div></div>
        </div>
      </div>
      <div class="col-12 col-lg-7">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Revenue contribution</h2>
            <p class="card-x-sub">Share of total revenue by segment</p></div></div>
          <div class="card-x-body"><div class="chart-box"><canvas id="chRevenue"></canvas></div></div>
        </div>
      </div>
    </div>

    <div class="row g-3">
      <div class="col-12 col-xl-4">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Active model</h2>
            <p class="card-x-sub">Evaluation of the current segmentation</p></div>
            ${run.is_selected ? '' : '<span class="badge-soft neutral">Not active</span>'}
          </div>
          <div class="card-x-body">
            <div class="metric-row">
              <div class="metric-name">Algorithm</div>
              <div class="metric-value">${esc(algo)}</div>
            </div>
            <div class="metric-row">
              <div class="metric-name">Clusters</div>
              <div class="metric-value">${fmt.int(run.n_clusters)}</div>
            </div>
            ${metricRows}
            <button class="btn btn-outline-secondary btn-sm w-100 mt-3" data-action="open-lab" type="button">
              <i class="bi bi-cpu"></i> Open Model Laboratory
            </button>
          </div>
        </div>
      </div>

      <div class="col-12 col-xl-8">
        <div class="card-x">
          <div class="card-x-head"><div>
            <h2 class="card-x-title">Segment summary</h2>
            <p class="card-x-sub">Original (untransformed) values, sorted by revenue</p></div></div>
          <div class="card-x-body flush">
            <div class="px-3 pb-3"><div class="insight"><i class="bi bi-lightbulb"></i><div>${insight}</div></div></div>
            <div class="table-wrap">
              <table class="table-x">
                <thead><tr>
                  <th>Segment</th><th class="num">Customers</th><th class="num">% of customers</th>
                  <th class="num">Revenue</th><th>Revenue share</th><th class="num">Avg spend</th>
                </tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}

function drawCharts(body, segments) {
  if (!segments.length) return;
  const labels = segments.map((s) => s.segment_name);
  const colors = segments.map((s) => segmentColor(s.segment_name, s.cluster_id));

  makeChart(body.querySelector('#chCustomers'), {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: segments.map((s) => s.customer_count),
        backgroundColor: colors, borderColor: '#fff', borderWidth: 2, hoverOffset: 4,
      }],
    },
    options: {
      cutout: '62%',
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            label: (c) => {
              const s = segments[c.dataIndex];
              return ` ${fmt.int(s.customer_count)} customers (${fmt.pct(s.customer_pct)})`;
            },
          },
        },
      },
    },
  });

  makeChart(body.querySelector('#chRevenue'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Share of revenue',
        data: segments.map((s) => s.revenue_pct),
        backgroundColor: colors, borderRadius: 6, maxBarThickness: 34,
      }],
    },
    options: {
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) => {
              const s = segments[c.dataIndex];
              return ` ${fmt.pct(s.revenue_pct)} · ${fmt.money(s.total_revenue)}`;
            },
          },
        },
      },
      scales: {
        x: { beginAtZero: true, grid: { color: '#EEF2F7' }, ticks: { callback: (v) => `${v}%` } },
        y: { grid: { display: false } },
      },
    },
  });
}

async function load(root, ctx, notify = false) {
  const body = root.querySelector('#ovBody');
  try {
    const data = await api.overview();
    body.innerHTML = bodyHtml(data);
    drawCharts(body, data.segments);
    initTooltips(body);
    body.querySelector('[data-action="open-lab"]')?.addEventListener('click', () => ctx.navigate('lab'));
    if (notify) toast('Overview data refreshed.', 'success');
  } catch (err) {
    body.innerHTML = `<div class="card-x">${errorState(err.message)}</div>`;
    body.querySelector('[data-action="retry"]').addEventListener('click', () => {
      body.innerHTML = loadingHtml();
      load(root, ctx);
    });
  }
}

function unmount(root) {
  destroyChartsIn(root);
  disposeTooltips(root);
}

async function mount(root, ctx) {
  unmount(root);
  root.innerHTML = `${headerHtml()}<div id="ovBody">${loadingHtml()}</div>`;
  root.querySelector('#ovRefresh').addEventListener('click', () => {
    unmount(root.querySelector('#ovBody'));
    root.querySelector('#ovBody').innerHTML = loadingHtml();
    load(root, ctx, true);
  });
  await load(root, ctx);
}

export default { mount, unmount };