export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtEuro(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0,00 €';
  return n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

export function fmtNum(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

export function showToast(msg, type = 'info') {
  if (typeof window !== 'undefined' && window.parent && window.parent !== window && window.location.origin !== 'null') {
    try {
      window.parent.postMessage({ type: 'CCMVR_SPORT_TOAST', msg: String(msg || ''), kind: type }, window.location.origin);
    } catch (_) {}
  }
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'ok' ? 'ok' : type === 'err' ? 'err' : type === 'warn' ? 'warn' : ''}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.remove(); }, 4200);
}

export function openModal({ title, htmlContent }) {
  const bd = document.getElementById('modal-backdrop');
  const t = document.getElementById('modal-title');
  const b = document.getElementById('modal-body');
  if (!bd || !t || !b) return;
  t.textContent = title || 'Information';
  b.innerHTML = htmlContent || '';
  bd.classList.remove('hidden');
}

export function closeModal() {
  const bd = document.getElementById('modal-backdrop');
  if (bd) bd.classList.add('hidden');
}
