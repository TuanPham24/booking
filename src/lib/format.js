const pad = (n) => String(n).padStart(2, '0');

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

export function money(value) {
  const n = Math.round(Number(value) || 0);
  return n.toLocaleString('vi-VN') + 'đ';
}

export function shortMoney(value) {
  const n = Math.round(Number(value) || 0);
  if (n >= 1000000000) return (n / 1000000000).toFixed(n % 1000000000 === 0 ? 0 : 1).replace('.', ',') + ' tỷ';
  if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1).replace('.', ',') + 'tr';
  if (n >= 1000) return Math.round(n / 1000) + 'k';
  return String(n);
}

export function hhmm(min) {
  const m = Math.max(0, Math.min(1440, Number(min) || 0));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function timeToMin(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 24 || mi > 59) return null;
  return h * 60 + mi;
}

export function minToTime(min) {
  return hhmm(min);
}

export function durationLabel(from, to) {
  const mins = Math.max(0, (Number(to) || 0) - (Number(from) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h${pad(m)}`;
  if (h) return `${h} giờ`;
  return `${m} phút`;
}

export const STATUS = {
  pending: { label: 'Chờ xác nhận', tone: 'amber' },
  confirmed: { label: 'Đã xác nhận', tone: 'blue' },
  shooting: { label: 'Đang quay', tone: 'purple' },
  done: { label: 'Hoàn tất', tone: 'green' },
  cancelled: { label: 'Đã huỷ', tone: 'gray' },
};

export function statusBadge(status) {
  const s = STATUS[status] || { label: status || '—', tone: 'gray' };
  return `<span class="badge ${s.tone}">${esc(s.label)}</span>`;
}

export const METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ', other: 'Khác' };

export function vnToday() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function startOfWeek(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDaysISO(iso, -dow);
}

export function monthRange(iso) {
  const [y, m] = iso.split('-').map(Number);
  const start = `${y}-${pad(m)}-01`;
  const last = new Date(Date.UTC(y, m, 0));
  return { start, end: `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`, days: last.getUTCDate() };
}

export function isoParts(iso) {
  const d = new Date(String(iso || '') + 'T00:00:00Z');
  if (isNaN(d.getTime())) return { day: '--', month: '--', dow: '', dm: '--/--' };
  const dows = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  return {
    day: pad(d.getUTCDate()),
    month: pad(d.getUTCMonth() + 1),
    dow: dows[d.getUTCDay()],
    dm: `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`,
    full: `${dows[d.getUTCDay()]}, ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`,
  };
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function paidClass(total, paid) {
  const t = Number(total) || 0;
  const p = Number(paid) || 0;
  if (p <= 0) return 'paid-none';
  if (p >= t - 1) return 'paid-ok';
  return 'paid-part';
}
