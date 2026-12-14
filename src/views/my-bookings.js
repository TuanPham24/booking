import { api } from '../api.js';
import { esc, money, hhmm, isoParts, vnToday, statusBadge } from '../lib/format.js';
import { basisLabel } from '../lib/pricing.js';
import { currentUser } from '../session.js';

function cardHtml(b, today) {
  const p = isoParts(b.booking_date);
  const past = b.booking_date < today;
  return (
    '<article class="my-booking">' +
      `<div class="mb-date"><b>${p.day}</b><span>${esc(p.month)}</span><small>${esc(p.dow)}</small></div>` +
      '<div class="mb-main">' +
        `<div class="mb-title">${esc(b.title || 'Buổi quay')} ${statusBadge(b.status)}</div>` +
        `<div class="mb-sub"><i class="fa-solid fa-clapperboard"></i>${esc(b.studio_name || 'Phim trường')} · ${hhmm(
          b.start_min
        )}–${hhmm(b.end_min)}${past ? ' · đã qua' : ''}</div>` +
        `<div class="mb-sub"><i class="fa-solid fa-box"></i>${esc(b.package_name || 'Giá thuê phim trường')}${
          b.price_basis ? ' · ' + basisLabel(b.price_basis) : ''
        }${Number(b.night_fee) > 0 ? ' · phụ thu đêm ' + money(b.night_fee) : ''}</div>` +
        (b.status === 'pending'
          ? '<div class="mb-note"><i class="fa-solid fa-hourglass-half"></i> Đang chờ V-HUB duyệt. Email xác nhận sẽ gửi tới hộp thư của bạn.</div>'
          : '') +
        (b.status === 'confirmed'
          ? '<div class="mb-note ok"><i class="fa-solid fa-circle-check"></i> Booking đã được xác nhận — kiểm tra email để xem chi tiết.</div>'
          : '') +
        (b.notes ? `<div class="mb-sub muted">${esc(b.notes)}</div>` : '') +
      '</div>' +
      `<div class="mb-money"><b>${money(b.total_price)}</b><span>Mã #${esc(String(b.id).slice(0, 8).toUpperCase())}</span></div>` +
    '</article>'
  );
}

export async function renderMyBookings(el) {
  el.innerHTML = '<div class="skeleton" style="height:120px;border-radius:16px"></div>';

  let data;
  try {
    data = await api('/my-bookings');
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được đơn của bạn</h3><p>${esc(
        err.message
      )}</p><a class="btn" href="#/home">Về trang chủ</a></div>`;
    return;
  }

  const today = data.today || vnToday();
  const bookings = data.bookings || [];
  const cancelled = data.cancelled || [];
  const user = currentUser();
  const pending = bookings.filter((b) => b.status === 'pending').length;

  el.innerHTML =
    '<div class="page-intro">' +
      `<div><h2>Đơn đặt lịch của tôi</h2><p class="muted">Xác nhận booking được gửi tới <b>${
        user ? esc(user.email) : 'email đã đăng ký'
      }</b> ngay khi V-HUB duyệt.</p></div>` +
      '<div class="intro-actions">' +
        (pending ? `<span class="badge amber">${pending} đơn chờ duyệt</span>` : '') +
        '<a class="btn btn-primary" href="#/home"><i class="fa-solid fa-plus"></i> Đặt lịch mới</a>' +
      '</div>' +
    '</div>' +
    (bookings.length
      ? '<div class="my-bookings">' + bookings.map((b) => cardHtml(b, today)).join('') + '</div>'
      : '<div class="hero-empty"><div class="big"><i class="fa-solid fa-clapperboard"></i></div>' +
        '<h2>Bạn chưa có booking nào</h2><p>Chọn phim trường, xem lịch trống và gửi yêu cầu đặt lịch đầu tiên.</p>' +
        '<div class="actions"><a class="btn btn-primary" href="#/home"><i class="fa-solid fa-calendar-check"></i> Xem phim trường</a></div></div>') +
    (cancelled.length
      ? '<section class="section"><div class="section-head"><h3>Đơn đã huỷ</h3>' +
        `<span class="muted">${cancelled.length} đơn</span></div>` +
        '<div class="my-bookings">' + cancelled.map((b) => cardHtml(b, today)).join('') + '</div></section>'
      : '');
}
