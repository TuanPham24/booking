import { money } from './format.js';

export const PACKAGE_KINDS = {
  tv: 'Quay phim truyền hình',
  cinema: 'Quay phim điện ảnh',
  studio: 'Studio / Gameshow / Livestream',
};

export const PROVIDERS = ['V-HUB', 'Hòa Bình Film'];

export function nightFrom(pkg) {
  return Number(pkg && pkg.night_from_min) || 1320;
}

export function hasSession(pkg) {
  return Number(pkg && pkg.price_session) > 0;
}

export function hasDay(pkg) {
  return Number(pkg && pkg.price_day) > 0;
}

/** Ước tính giá — cùng công thức với server (server vẫn là nơi quyết định). */
export function estimate(pkg, basis, startMin, endMin, discount = 0) {
  if (!pkg) return { base: 0, nightHours: 0, nightFee: 0, total: 0, basis: 'day' };
  const sessionBasis = basis === 'session' && hasSession(pkg);
  const base = sessionBasis ? Number(pkg.price_session) || 0 : Number(pkg.price_day) || 0;
  const from = nightFrom(pkg);
  const fee = Number(pkg.night_fee_per_hour) || 0;
  const nightHours = fee > 0 && endMin > from ? Math.ceil((endMin - Math.max(startMin, from)) / 60) : 0;
  const nightFee = Math.round((nightHours * fee) / 1000) * 1000;
  const total = Math.max(0, Math.round((base + nightFee - (Number(discount) || 0)) / 1000) * 1000);
  return { base, nightHours, nightFee, total, basis: sessionBasis ? 'session' : 'day' };
}

export function priceLabel(pkg) {
  if (!pkg) return '';
  const parts = [];
  if (hasDay(pkg)) parts.push(money(pkg.price_day) + '/ngày');
  if (hasSession(pkg)) parts.push(money(pkg.price_session) + `/buổi (${Number(pkg.session_hours) || 4}h)`);
  return parts.join(' · ');
}

export function nightLabel(pkg) {
  const from = nightFrom(pkg);
  const h = String(Math.floor(from / 60)).padStart(2, '0') + ':00';
  if (!Number(pkg && pkg.night_fee_per_hour)) return '';
  return `Sau ${h} phụ thu ${money(pkg.night_fee_per_hour)}/giờ`;
}

export function basisLabel(basis) {
  return basis === 'session' ? 'Theo buổi' : basis === 'hour' ? 'Theo giờ' : 'Theo ngày';
}

/* ---------- giá thuê phim trường (theo ngày / theo buổi) ---------- */

export const PRICE_MODES = {
  day: 'Chỉ theo ngày',
  flexible: 'Linh hoạt: theo buổi hoặc theo ngày',
};

export function modeLabel(mode) {
  return PRICE_MODES[mode] || PRICE_MODES.flexible;
}

/** Phim trường có cho chọn theo buổi không (cấu hình price_mode + có giá buổi). */
export function studioHasSession(studio) {
  return !!(studio && studio.price_mode !== 'day' && Number(studio.price_session) > 0);
}

export function studioSessionHours(studio) {
  return Number(studio && studio.session_hours) || 4;
}

/** Đơn giá của phim trường theo hình thức chọn (tự hạ về 'day' nếu không hỗ trợ buổi). */
export function studioBase(studio, basis) {
  const session = basis === 'session' && studioHasSession(studio);
  return session ? Number(studio.price_session) || 0 : Number(studio && studio.price_day) || 0;
}

/** Ước tính tiền thuê phim trường — cùng công thức với server. */
export function studioEstimate(studio, basis, discount = 0) {
  const session = basis === 'session' && studioHasSession(studio);
  const base = studioBase(studio, basis);
  const total = Math.max(0, Math.round((base - (Number(discount) || 0)) / 1000) * 1000);
  return { base, nightHours: 0, nightFee: 0, total, basis: session ? 'session' : 'day' };
}

export function studioPriceLabel(studio) {
  if (!studio) return '';
  const parts = [];
  if (Number(studio.price_day) > 0) parts.push(money(studio.price_day) + '/ngày');
  if (studioHasSession(studio)) parts.push(money(studio.price_session) + `/buổi (${studioSessionHours(studio)}h)`);
  return parts.join(' · ');
}
