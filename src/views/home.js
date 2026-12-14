import { api } from '../api.js';
import { esc } from '../lib/format.js';
import { PACKAGE_KINDS, priceLabel, nightLabel } from '../lib/pricing.js';
import { isLoggedIn } from '../session.js';

function studioCard(s) {
  const thumb = s.image_url
    ? `<img src="${esc(s.image_url)}" alt="${esc(s.name)}" loading="lazy" width="480" height="270">`
    : '<div class="thumb-fallback"><i class="fa-solid fa-clapperboard"></i></div>';
  const busy = Number(s.booked_slots) || 0;
  return (
    `<a class="studio-card" href="#/studio/${esc(s.id)}">` +
      `<div class="studio-thumb">${thumb}` +
        `<span class="tag">${esc(s.kind || 'Phim trường')}</span>` +
        `<span class="price-tag">${busy > 0 ? busy + ' buổi đã đặt' : 'Còn trống'}</span>` +
      '</div>' +
      '<div class="studio-body">' +
        `<h3>${esc(s.name)}</h3>` +
        (s.description ? `<p class="studio-desc">${esc(s.description)}</p>` : '') +
        '<div class="studio-meta">' +
          (s.capacity ? `<span><i class="fa-solid fa-users"></i>${s.capacity} người</span>` : '') +
          (s.area_sqm ? `<span><i class="fa-solid fa-vector-square"></i>${s.area_sqm} m²</span>` : '') +
          (s.address ? `<span><i class="fa-solid fa-location-dot"></i>${esc(s.address)}</span>` : '') +
        '</div>' +
        '<div class="studio-foot">' +
          '<span class="badge green">Sẵn sàng nhận lịch</span>' +
          '<span class="link-cta">Xem lịch &amp; đặt <i class="fa-solid fa-arrow-right"></i></span>' +
        '</div>' +
      '</div>' +
    '</a>'
  );
}

function priceCard(pkg) {
  return (
    '<article class="price-card">' +
      `<div class="price-card-head"><h4>${esc(pkg.name)}</h4><span class="provider">${esc(pkg.provider || 'V-HUB')}</span></div>` +
      `<div class="price-amount">${priceLabel(pkg) || 'Liên hệ'}</div>` +
      (nightLabel(pkg) ? `<div class="price-note"><i class="fa-solid fa-moon"></i>${esc(nightLabel(pkg))}</div>` : '') +
      (pkg.description ? `<p class="price-desc">${esc(pkg.description)}</p>` : '') +
    '</article>'
  );
}

export async function renderHome(el) {
  el.innerHTML =
    '<div class="skeleton" style="height:210px;border-radius:18px;margin-bottom:16px"></div>' +
    '<div class="studio-grid">' +
      Array.from({ length: 3 }).map(() => '<div class="skeleton" style="height:320px;border-radius:16px"></div>').join('') +
    '</div>';

  let data;
  try {
    data = await api('/public/studios');
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được danh sách phim trường</h3><p>${esc(
        err.message
      )}</p><button class="btn" id="home-retry" type="button">Thử lại</button></div>`;
    const retry = el.querySelector('#home-retry');
    if (retry) retry.addEventListener('click', () => renderHome(el));
    return;
  }

  const studios = data.studios || [];
  const packages = data.packages || [];
  const groups = ['tv', 'cinema', 'studio'];

  el.innerHTML =
    '<section class="hero">' +
      '<div class="hero-copy">' +
        '<span class="hero-eyebrow"><i class="fa-solid fa-clapperboard"></i> Phim trường V-HUB</span>' +
        '<h2>Chọn phim trường, xem lịch trống và đặt ngay</h2>' +
        '<p>Studio Megalive, Daily Live, phim trường gameshow và bối cảnh ngoại cảnh. Tính giá theo ngày hoặc theo buổi, phụ thu rõ ràng cho khung giờ sau 22h00. Yêu cầu của bạn được duyệt và xác nhận qua email.</p>' +
        '<div class="hero-actions">' +
          '<button class="btn btn-primary" id="hero-scroll" type="button"><i class="fa-solid fa-calendar-check"></i> Xem phim trường</button>' +
          (isLoggedIn()
            ? '<a class="btn" href="#/my-bookings"><i class="fa-solid fa-receipt"></i> Đơn của tôi</a>'
            : '<a class="btn" href="#/register"><i class="fa-solid fa-user-plus"></i> Đăng ký tài khoản</a>') +
        '</div>' +
        '<ul class="hero-points">' +
          `<li><b>${studios.length}</b> phim trường đang nhận lịch</li>` +
          '<li>3 nhóm gói: truyền hình · điện ảnh · studio/gameshow</li>' +
          '<li>Xác nhận booking tự động qua email</li>' +
        '</ul>' +
      '</div>' +
      '<div class="hero-card">' +
        '<div class="hero-card-title"><i class="fa-solid fa-bolt"></i> Quy trình 3 bước</div>' +
        '<ol class="hero-steps">' +
          '<li><b>Chọn phim trường</b><span>Xem thông tin, sức chứa và lịch đã có khách đặt.</span></li>' +
          '<li><b>Điền yêu cầu</b><span>Chọn gói, ngày và khung giờ quay. Giá hiển thị ngay.</span></li>' +
          '<li><b>Nhận xác nhận</b><span>V-HUB duyệt và gửi email xác nhận booking.</span></li>' +
        '</ol>' +
      '</div>' +
    '</section>' +

    '<section id="studios-section" class="section">' +
      '<div class="section-head">' +
        '<h3>Phim trường &amp; bối cảnh</h3>' +
        `<span class="muted">${studios.length} địa điểm</span>` +
      '</div>' +
      (studios.length
        ? '<div class="studio-grid">' + studios.map(studioCard).join('') + '</div>'
        : '<div class="empty"><i class="fa-solid fa-clapperboard"></i><h3>Chưa có phim trường</h3><p>Quản trị viên cần thêm phim trường trong màn quản trị.</p></div>') +
    '</section>' +

    '<section class="section">' +
      '<div class="section-head">' +
        '<h3>Bảng giá dịch vụ</h3>' +
        '<span class="muted">Giá tham khảo, đã bao gồm phụ thu khung giờ đêm</span>' +
      '</div>' +
      groups
        .map((kind) => {
          const list = packages.filter((p) => p.kind === kind);
          if (!list.length) return '';
          return (
            '<div class="price-group">' +
              `<div class="price-group-title">${esc(PACKAGE_KINDS[kind] || kind)}</div>` +
              '<div class="price-grid">' + list.map(priceCard).join('') + '</div>' +
            '</div>'
          );
        })
        .join('') +
      '<p class="price-foot muted">Cần báo giá riêng cho đoàn đông người hoặc nhiều ngày? ' +
        'Vui lòng để lại yêu cầu trong phần ghi chú khi đặt lịch, V-HUB sẽ liên hệ lại.</p>' +
    '</section>';

  const scrollBtn = el.querySelector('#hero-scroll');
  if (scrollBtn) {
    scrollBtn.addEventListener('click', () => {
      const target = el.querySelector('#studios-section');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}
