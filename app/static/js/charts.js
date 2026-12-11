// Chart.js defaults and helpers shared by every page.
const Chart = window.Chart;

const SEGMENT_COLORS = {
  'Champions': '#2563EB',
  'Loyal Customers': '#0EA5E9',
  'Potential Loyalists': '#8B5CF6',
  'New Customers': '#14B8A6',
  'Promising': '#65A30D',
  'Need Attention': '#F59E0B',
  'About To Sleep': '#A8A29E',
  'At Risk': '#EA580C',
  "Can't Lose Them": '#DC2626',
  'Hibernating': '#94A3B8',
  'Lost': '#475569',
};
const FALLBACK_COLORS = ['#14B8A6', '#EC4899', '#84CC16', '#F43F5E', '#64748B', '#A855F7'];

/** Same segment name => same colour on every page. */
export function segmentColor(name, clusterId = 0) {
  return SEGMENT_COLORS[name] ?? FALLBACK_COLORS[clusterId % FALLBACK_COLORS.length];
}

export function setupChartDefaults() {
  const d = Chart.defaults;
  d.font.family = "'Inter', system-ui, sans-serif";
  d.font.size = 12;
  d.color = '#64748B';
  d.borderColor = '#E2E8F0';
  d.maintainAspectRatio = false;
  d.plugins.legend.labels.usePointStyle = true;
  d.plugins.legend.labels.boxWidth = 8;
  d.plugins.tooltip.backgroundColor = '#0F172A';
  d.plugins.tooltip.padding = 10;
  d.plugins.tooltip.cornerRadius = 8;
  d.plugins.tooltip.titleFont = { weight: '600' };
}

export function makeChart(canvas, config) {
  Chart.getChart(canvas)?.destroy();
  return new Chart(canvas, config);
}

export function destroyChartsIn(root) {
  root.querySelectorAll('canvas').forEach((c) => Chart.getChart(c)?.destroy());
}

/** '#2563EB' + 0.5 -> 'rgba(37, 99, 235, 0.5)' */
export function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}