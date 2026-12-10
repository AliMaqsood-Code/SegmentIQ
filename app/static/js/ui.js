// Shared UI helpers: formatting, toasts, dialogs, loading/empty/error states.

export const ALGO_NAMES = {
  kmeans: 'K-Means',
  agglomerative: 'Agglomerative',
  gmm: 'Gaussian Mixture (GMM)',
};

export const METRIC_INFO = {
  silhouette: {
    label: 'Silhouette Score',
    hint: 'Higher is better',
    help: 'How well each customer fits its own cluster compared with the nearest other cluster. Ranges from -1 to 1.',
  },
  davies_bouldin: {
    label: 'Davies-Bouldin Index',
    hint: 'Lower is better',
    help: 'Average similarity between each cluster and its most similar neighbour. Lower values mean better-separated clusters.',
  },
  calinski_harabasz: {
    label: 'Calinski-Harabasz Index',
    hint: 'Higher is better',
    help: 'Ratio of between-cluster to within-cluster spread. Higher values mean denser, better-separated clusters.',
  },
  inertia: {
    label: 'Inertia',
    hint: 'Lower is better',
    help: 'K-Means only: total squared distance from customers to their cluster centre. It always falls as K grows, so look for an elbow.',
  },
  aic: {
    label: 'AIC',
    hint: 'Lower is better',
    help: 'GMM only: Akaike Information Criterion, a model-selection score that rewards fit and penalises complexity.',
  },
  bic: {
    label: 'BIC',
    hint: 'Lower is better',
    help: 'GMM only: Bayesian Information Criterion. Like AIC but penalises complexity more strongly.',
  },
};

// ---------- formatting ----------
export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

const intFmt = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

export const fmt = {
  int: (n) => (n == null ? '—' : intFmt.format(n)),
  num: (n, d = 2) =>
    n == null
      ? '—'
      : Number(n).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }),
  money: (n) => (n == null ? '—' : '£' + intFmt.format(n)),
  pct: (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`),
};

// ---------- tooltips ----------
export function infoTip(text) {
  return `<i class="bi bi-info-circle info-tip" tabindex="0" data-bs-toggle="tooltip" data-bs-placement="top" title="${esc(text)}"></i>`;
}

export function initTooltips(root) {
  root.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((el) =>
    bootstrap.Tooltip.getOrCreateInstance(el),
  );
}

export function disposeTooltips(root) {
  root.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((el) =>
    bootstrap.Tooltip.getInstance(el)?.dispose(),
  );
}

// ---------- toasts ----------
const TOAST_ICONS = {
  success: 'bi-check-circle-fill',
  danger: 'bi-x-octagon-fill',
  warning: 'bi-exclamation-triangle-fill',
  info: 'bi-info-circle-fill',
};

export function toast(message, type = 'info', title = '') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-x toast-${type}`;
  el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
  el.innerHTML = `
    <div class="d-flex align-items-start gap-2 p-3">
      <i class="bi ${TOAST_ICONS[type] ?? TOAST_ICONS.info} toast-icon mt-1"></i>
      <div class="flex-grow-1 small">
        ${title ? `<div class="fw-semibold">${esc(title)}</div>` : ''}${esc(message)}
      </div>
      <button type="button" class="btn-close" style="font-size:.65rem" data-bs-dismiss="toast" aria-label="Close"></button>
    </div>`;
  container.appendChild(el);
  el.addEventListener('hidden.bs.toast', () => el.remove());
  new bootstrap.Toast(el, { delay: type === 'danger' ? 6000 : 3500 }).show();
}

// ---------- confirmation dialog ----------
export function confirmDialog({
  title = 'Are you sure?',
  message = '',
  confirmText = 'Confirm',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const el = document.getElementById('confirmModal');
    el.querySelector('.modal-title').textContent = title;
    el.querySelector('.modal-body').textContent = message;
    const okBtn = el.querySelector('[data-confirm]');
    okBtn.textContent = confirmText;
    okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

    const modal = bootstrap.Modal.getOrCreateInstance(el);
    let result = false;
    const onOk = () => { result = true; modal.hide(); };
    okBtn.addEventListener('click', onOk, { once: true });
    el.addEventListener('hidden.bs.modal', () => {
      okBtn.removeEventListener('click', onOk);
      resolve(result);
    }, { once: true });
    modal.show();
  });
}

// ---------- loading / empty / error ----------
export const skeleton = (height = 20, width = '100%', extra = '') =>
  `<div class="skeleton ${extra}" style="height:${height}px;width:${width}"></div>`;

export function stateBox({
  icon = 'bi-inbox', title = '', text = '', tone = '', actionLabel = '', action = '',
} = {}) {
  return `
    <div class="state-box ${tone}">
      <div class="state-icon"><i class="bi ${icon}"></i></div>
      <div class="state-title">${esc(title)}</div>
      <p class="state-text">${esc(text)}</p>
      ${actionLabel ? `<button class="btn btn-primary btn-sm" data-action="${esc(action)}">${esc(actionLabel)}</button>` : ''}
    </div>`;
}

export const errorState = (message) =>
  stateBox({
    icon: 'bi-exclamation-triangle',
    tone: 'danger',
    title: 'Something went wrong',
    text: message,
    actionLabel: 'Try again',
    action: 'retry',
  });