import { api } from '../api.js';
import { esc, money, hhmm, timeToMin, vnToday, addDaysISO, isoParts } from '../lib/format.js';
import { estimate, priceLabel, nightLabel, hasSession, nightFrom, studioEstimate, studioHasSession, studioPriceLabel } from '../lib/pricing.js';
import { openAuthModal } from './auth.js';
import { maybeAffiliateInvite } from '../components/affiliate-invite.js';
import { isLoggedIn, currentUser } from '../session.js';
import { toast } from '../components/toast.js';

const AVAIL_DAYS = 14;

function statusOf(pkg) {
  return pkg && Number(pkg.active) === 1 ? '' : ' (ngừng bán)';
}

function packagesHtml(packages) {
  if (!packages.length) return '<p class="muted" style="font-size:13px">Chưa có gói dịch vụ nào.</p>';
  return (
    '<div class="pkg-list">' +
    packages
      .map(
        (p) =>
          '<div class="pkg-row">' +
            `<div class="pkg-name"><b>${esc(p.name)}</b><span>${esc(p.provider || 'V-HUB')}${esc(statusOf(p))}</span></div>` +
            `<div class="pkg-price">${esc(priceLabel(p) || 'Liên hệ')}` +
              (nightLabel(p) ? `<span>${esc(nightLabel(p))}</span>` : '') +
            '</div>' +
          '</div>'
      )
      .join('') +
    '</div>'
  );
}

export async function renderStudioDetail(el, id) {
  el.innerHTML =
    '<div class="skeleton" style="height:240px;border-radius:18px;margin-bottom:16px"></div>' +
    '<div class="detail-layout">' +
      '<div class="skeleton" style="height:360px;border-radius:16px"></div>' +
      '<div class="skeleton" style="height:360px;border-radius:16px"></div>' +
    '</div>';

  let data;
  try {
    data = await api('/public/studios/' + encodeURIComponent(id));
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tìm thấy phim trường</h3><p>${esc(
        err.message
      )}</p><a class="btn" href="#/home"><i class="fa-solid fa-arrow-left"></i> Về trang chủ</a></div>`;
    return;
  }

  const studio = data.studio;
  const packages = (data.packages || []).filter((p) => Number(p.active) === 1);
  const bookings = data.bookings || [];
  const today = data.today || vnToday();

  const byDate = new Map();
  for (const b of bookings) {
    if (!byDate.has(b.booking_date)) byDate.set(b.booking_date, []);
    byDate.get(b.booking_date).push(b);
  }

  const defaultDate = today;

  el.innerHTML =
    '<a class="back-link" href="#/home"><i class="fa-solid fa-arrow-left"></i> Tất cả phim trường</a>' +

    '<section class="studio-hero">' +
      `<div class="studio-hero-media">${
        studio.image_url
          ? `<img src="${esc(studio.image_url)}" alt="${esc(studio.name)}" width="960" height="540">`
          : '<div class="thumb-fallback"><i class="fa-solid fa-clapperboard"></i></div>'
      }</div>` +
      '<div class="studio-hero-body">' +
        `<span class="hero-eyebrow">${esc(studio.kind || 'Phim trường')}</span>` +
        `<h2>${esc(studio.name)}</h2>` +
        (studio.description ? `<p>${esc(studio.description)}</p>` : '') +
        '<div class="studio-facts">' +
          (studio.capacity ? `<span><i class="fa-solid fa-users"></i>${studio.capacity} người</span>` : '') +
          (studio.area_sqm ? `<span><i class="fa-solid fa-vector-square"></i>${studio.area_sqm} m²</span>` : '') +
          (studio.address ? `<span><i class="fa-solid fa-location-dot"></i>${esc(studio.address)}</span>` : '') +
          `<span><i class="fa-solid fa-circle-check"></i>${studio.status === 'active' ? 'Đang nhận lịch' : 'Tạm ngưng'}</span>` +
          `<span><i class="fa-solid fa-tag"></i>${esc(studioPriceLabel(studio) || 'Liên hệ')}</span>` +
        '</div>' +
      '</div>' +
    '</section>' +

    '<div class="detail-layout">' +
      '<div class="detail-main">' +
        '<section class="card"><div class="card-head"><h3>Lịch đã có khách đặt</h3>' +
          `<span class="muted">${AVAIL_DAYS} ngày tới</span></div>` +
          '<div class="card-body">' +
            '<div class="avail-legend"><span class="lg free"></span>Còn trống<span class="lg busy"></span>Đã có khách</div>' +
            `<div class="avail-strip" id="avail-strip">${renderAvailStrip(byDate, today, defaultDate)}</div>` +
            '<div id="avail-detail" class="avail-detail"></div>' +
          '</div>' +
        '</section>' +
        '<section class="card" style="margin-top:16px"><div class="card-head"><h3>Gói dịch vụ áp dụng</h3>' +
          '<span class="muted">Giá tham khảo</span></div>' +
          `<div class="card-body">${packagesHtml(packages)}</div>` +
        '</section>' +
      '</div>' +

      '<aside class="detail-aside">' +
        '<section class="card booking-card" id="booking-card">' +
          '<div class="card-head"><h3>Đặt lịch phim trường</h3></div>' +
          '<div class="card-body">' + bookingFormHtml(packages, studio, defaultDate) + '</div>' +
        '</section>' +
      '</aside>' +
    '</div>';

  /* ---------- availability ---------- */
  const strip = el.querySelector('#avail-strip');
  const detailBox = el.querySelector('#avail-detail');
  const dateInput = el.querySelector('#pk-date');

  function paintAvail(selected) {
    strip.innerHTML = renderAvailStrip(byDate, today, selected);
    const slots = byDate.get(selected) || [];
    detailBox.innerHTML = slots.length
      ? `<div class="avail-slots"><b>${esc(isoParts(selected).full)}</b>` +
        slots
          .map((b) => `<span class="slot-pill">${hhmm(b.start_min)} – ${hhmm(b.end_min)}</span>`)
          .join('') +
        '<span class="muted" style="font-size:12px">Các khung giờ trên đã có khách. Bạn vẫn có thể chọn giờ khác trong ngày.</span></div>'
      : `<div class="avail-slots"><b>${esc(isoParts(selected).full)}</b><span class="badge green">Trống cả ngày</span></div>`;
    strip.querySelectorAll('[data-day]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.day === selected);
    });
  }

  strip.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day]');
    if (!btn) return;
    dateInput.value = btn.dataset.day;
    paintAvail(btn.dataset.day);
    updateSummary();
  });

  /* ---------- form ---------- */
  const form = el.querySelector('#pk-form');
  const pkgSel = el.querySelector('#pk-package');
  const basisSel = el.querySelector('#pk-basis');
  const startInput = el.querySelector('#pk-start');
  const endInput = el.querySelector('#pk-end');
  const peopleInput = el.querySelector('#pk-people');
  const summaryBox = el.querySelector('#pk-summary');
  const errorBox = el.querySelector('#pk-error');
  const submitBtn = el.querySelector('#pk-submit');

  function currentPackage() {
    return packages.find((p) => p.id === pkgSel.value) || null;
  }

  function syncBasis() {
    const pkg = currentPackage();
    const both = pkg ? hasSession(pkg) : studioHasSession(studio);
    if (!both) basisSel.value = 'day';
    basisSel.disabled = !both;
    const hint = el.querySelector('#pk-basis-hint');
    if (hint) hint.textContent = pkg
      ? both ? 'Chọn tính theo ngày hoặc theo buổi' : 'Gói này tính theo ngày'
      : both ? 'Phim trường bán theo buổi hoặc theo ngày' : 'Phim trường chỉ bán theo ngày';
  }

  function updateSummary() {
    const pkg = currentPackage();
    const s = timeToMin(startInput.value);
    const e = timeToMin(endInput.value);
    if (s == null || e == null || e <= s) {
      summaryBox.innerHTML = '<p class="muted" style="font-size:13px">Chọn khung giờ để xem giá.</p>';
      return;
    }
    const price = pkg
      ? estimate(pkg, basisSel.value, s, e, 0)
      : studioEstimate(studio, basisSel.value, 0);
    summaryBox.innerHTML =
      '<div class="sum-row"><span>Hình thức</span><b>' +
      esc(pkg ? pkg.name : 'Giá thuê phim trường') +
      '</b></div>' +
      `<div class="sum-row"><span>${price.basis === 'session' ? 'Giá theo buổi' : 'Giá theo ngày'}</span><b>${money(price.base)}</b></div>` +
      (price.nightHours > 0
        ? `<div class="sum-row night"><span><i class="fa-solid fa-moon"></i>Phụ thu sau ${hhmm(nightFrom(pkg))} · ${price.nightHours} giờ</span><b>${money(price.nightFee)}</b></div>`
        : '') +
      `<div class="sum-total"><span>Tạm tính</span><b>${money(price.total)}</b></div>`;

    const slots = byDate.get(dateInput.value) || [];
    const clash = slots.some((b) => s < b.end_min && e > b.start_min);
    errorBox.classList.remove('show');
    if (clash) {
      errorBox.textContent = 'Khung giờ này đã có khách đặt. Vui lòng chọn giờ khác.';
      errorBox.classList.add('show');
    }
  }

  function applyBasisTimes() {
    const s = timeToMin(startInput.value);
    if (s == null) return;
    if (basisSel.value === 'session') {
      const pkg = currentPackage();
      const hours = pkg ? Number(pkg.session_hours) || 4 : Number(studio.session_hours) || 4;
      endInput.value = hhmm(Math.min(1440, s + hours * 60));
    } else {
      endInput.value = hhmm(1320);
    }
  }

  pkgSel.addEventListener('change', () => {
    syncBasis();
    applyBasisTimes();
    updateSummary();
  });
  basisSel.addEventListener('change', () => {
    applyBasisTimes();
    syncBasis();
    updateSummary();
  });
  [startInput, endInput, peopleInput].forEach((i) => i.addEventListener('input', updateSummary));
  dateInput.addEventListener('change', () => {
    paintAvail(dateInput.value);
    updateSummary();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.classList.remove('show');
    const pkg = currentPackage();
    const s = timeToMin(startInput.value);
    const en = timeToMin(endInput.value);
    const name = el.querySelector('#pk-name').value.trim();
    const phone = el.querySelector('#pk-phone').value.trim();
    const date = dateInput.value;

    if (!pkg && !(Number(studio.price_day) > 0 || studioHasSession(studio))) {
      return fail('Phim trường chưa có giá thuê, vui lòng chọn gói dịch vụ');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Vui lòng chọn ngày quay');
    if (date < today) return fail('Ngày quay đã qua, vui lòng chọn ngày khác');
    if (s == null || en == null) return fail('Vui lòng chọn giờ bắt đầu và kết thúc');
    if (en <= s) return fail('Giờ kết thúc phải sau giờ bắt đầu');
    if (!name) return fail('Vui lòng nhập tên người liên hệ');
    if (!phone) return fail('Vui lòng nhập số điện thoại liên hệ');

    if (!isLoggedIn()) {
      openAuthModal({
        mode: 'register',
        message: 'Đăng ký tài khoản để hoàn tất booking. Email bạn dùng để đăng ký sẽ nhận xác nhận khi booking được duyệt.',
        onDone: () => {
          prefillContact();
          toast('Đã đăng nhập. Bấm "Gửi yêu cầu booking" để hoàn tất.', 'info');
        },
      });
      return;
    }

    const user = currentUser();
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner spin"></i> Đang gửi...';
    try {
      const res = await api('/public/bookings', {
        method: 'POST',
        body: {
          studio_id: studio.id,
          package_id: pkg ? pkg.id : '',
          price_basis: basisSel.value,
          booking_date: date,
          start_min: s,
          end_min: en,
          people: Number(peopleInput.value || 0),
          title: el.querySelector('#pk-title').value.trim(),
          notes: el.querySelector('#pk-notes').value.trim(),
          contact_name: name,
          contact_phone: phone,
          customer_email: user ? user.email : '',
        },
      });
      showSuccess(res, {
        pkg,
        date,
        s,
        en,
        price: pkg ? estimate(pkg, basisSel.value, s, en, 0) : studioEstimate(studio, basisSel.value, 0),
      });
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Gửi yêu cầu booking';
      if (err.needAuth) {
        openAuthModal({
          mode: 'login',
          message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để gửi booking.',
          onDone: () => prefillContact(),
        });
        return;
      }
      fail(err.message);
    }
  });

  function fail(message) {
    errorBox.textContent = message;
    errorBox.classList.add('show');
    errorBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function prefillContact() {
    const user = currentUser();
    if (!user) return;
    const nameInput = el.querySelector('#pk-name');
    const phoneInput = el.querySelector('#pk-phone');
    if (!nameInput.value) nameInput.value = user.name || '';
    if (!phoneInput.value) phoneInput.value = user.phone || '';
    updateAuthNote();
  }

  function updateAuthNote() {
    const note = el.querySelector('#pk-auth-note');
    if (!note) return;
    const user = currentUser();
    note.innerHTML = user
      ? `<i class="fa-solid fa-circle-check"></i> Xác nhận sẽ gửi tới <b>${esc(user.email)}</b>`
      : '<i class="fa-solid fa-circle-info"></i> Bạn cần đăng ký tài khoản để hoàn tất booking — email xác nhận gửi về địa chỉ đã đăng ký.';
    const btn = el.querySelector('#pk-submit');
    if (btn) btn.innerHTML = user
      ? '<i class="fa-solid fa-paper-plane"></i> Gửi yêu cầu booking'
      : '<i class="fa-solid fa-user-plus"></i> Đăng ký &amp; gửi booking';
  }

  function showSuccess(res, ctx) {
    const code = String(res.id || '').slice(0, 8).toUpperCase();
    el.querySelector('#booking-card').innerHTML =
      '<div class="card-head"><h3>Đã gửi yêu cầu booking</h3></div>' +
      '<div class="card-body">' +
        '<div class="success-box">' +
          '<div class="success-icon"><i class="fa-solid fa-check"></i></div>' +
          `<h4>Mã booking #${esc(code)}</h4>` +
          `<p>${esc(studio.name)} · ${esc(isoParts(ctx.date).full)}<br>${hhmm(ctx.s)} – ${hhmm(ctx.en)} · ${esc(
            ctx.pkg ? ctx.pkg.name : 'Giá thuê phim trường'
          )}</p>` +
          `<div class="success-total">${money(res.total_price != null ? res.total_price : ctx.price.total)}</div>` +
          '<p class="muted" style="font-size:12.5px;margin-top:10px">Booking đang ở trạng thái <b>chờ duyệt</b>. Khi V-HUB xác nhận, email sẽ tự động gửi tới địa chỉ bạn đã đăng ký.</p>' +
        '</div>' +
        '<a class="btn btn-primary" href="#/my-bookings" style="width:100%;justify-content:center;margin-top:14px"><i class="fa-solid fa-receipt"></i> Xem đơn của tôi</a>' +
        '<button class="btn" id="pk-again" type="button" style="width:100%;justify-content:center;margin-top:8px">Đặt thêm lịch khác</button>' +
      '</div>';
    el.querySelector('#pk-again').addEventListener('click', () => renderStudioDetail(el, id));
  }

  syncBasis();
  updateSummary();
  paintAvail(defaultDate);
  prefillContact();
  updateAuthNote();

  // Khách xem phim trường -> mời đăng ký CTV giới thiệu (giới hạn tần suất trong component).
  setTimeout(() => {
    if (el.isConnected) maybeAffiliateInvite();
  }, 900);
}

function renderAvailStrip(byDate, today, selected) {
  const out = [];
  for (let i = 0; i < AVAIL_DAYS; i++) {
    const iso = addDaysISO(today, i);
    const p = isoParts(iso);
    const slots = byDate.get(iso) || [];
    out.push(
      `<button type="button" class="avail-day${slots.length ? ' busy' : ''}${iso === selected ? ' on' : ''}" data-day="${iso}" ` +
        `aria-label="Ngày ${p.dm}${slots.length ? ' đã có khách đặt' : ' còn trống'}">` +
        `<span class="dow">${esc(p.dow)}</span>` +
        `<span class="d">${p.day}</span>` +
        `<span class="m">${p.month}</span>` +
        `<span class="dot" aria-hidden="true"></span>` +
      '</button>'
    );
  }
  return out.join('');
}

function bookingFormHtml(packages, studio, today) {
  const user = currentUser();
  const studioLabel = studioPriceLabel(studio);
  return (
    '<form id="pk-form" novalidate>' +
      '<div class="field"><label for="pk-package">Hình thức đặt</label>' +
        '<select id="pk-package">' +
          `<option value="">Theo giá phim trường${studioLabel ? ' — ' + esc(studioLabel) : ''}</option>` +
          packages
            .map(
              (p) =>
                `<option value="${esc(p.id)}">${esc(p.name)} — ${esc(
                  priceLabel(p) || 'liên hệ'
                )}</option>`
            )
            .join('') +
        '</select>' +
        '<span class="hint" id="pk-basis-hint"></span>' +
      '</div>' +
      '<div class="field"><label for="pk-basis">Hình thức tính giá</label>' +
        '<select id="pk-basis">' +
          '<option value="day">Theo ngày</option>' +
          '<option value="session">Theo buổi</option>' +
        '</select></div>' +
      '<div class="field"><label for="pk-date">Ngày quay</label>' +
        `<input type="date" id="pk-date" value="${esc(today)}" min="${esc(today)}" required></div>` +
      '<div class="form-row">' +
        '<div class="field"><label for="pk-start">Bắt đầu</label>' +
          '<input type="time" id="pk-start" step="900" value="08:00" required></div>' +
        '<div class="field"><label for="pk-end">Kết thúc</label>' +
          '<input type="time" id="pk-end" step="900" value="22:00" required></div>' +
      '</div>' +
      '<div class="form-row">' +
        '<div class="field"><label for="pk-people">Số người</label>' +
          '<input type="number" id="pk-people" min="0" step="1" value="10"></div>' +
        '<div class="field"><label for="pk-title">Nội dung buổi quay</label>' +
          '<input type="text" id="pk-title" maxlength="160" placeholder="VD: TVCF, gameshow tập 3…"></div>' +
      '</div>' +
      '<div class="form-row">' +
        '<div class="field"><label for="pk-name">Người liên hệ</label>' +
          `<input type="text" id="pk-name" maxlength="120" value="${esc(user ? user.name : '')}" placeholder="Họ tên"></div>` +
        '<div class="field"><label for="pk-phone">Số điện thoại</label>' +
          `<input type="tel" id="pk-phone" maxlength="40" value="${esc(user ? user.phone : '')}" placeholder="09xx xxx xxx"></div>` +
      '</div>' +
      '<div class="field"><label for="pk-notes">Ghi chú</label>' +
        '<textarea id="pk-notes" maxlength="1000" placeholder="Yêu cầu về thiết bị, bối cảnh, giờ ăn…"></textarea></div>' +
      '<div class="pk-summary" id="pk-summary"></div>' +
      '<div class="modal-error" id="pk-error" role="alert"></div>' +
      '<button class="btn btn-primary" id="pk-submit" type="submit" style="width:100%;justify-content:center">' +
        '<i class="fa-solid fa-paper-plane"></i> Gửi yêu cầu booking</button>' +
      '<p class="auth-note" id="pk-auth-note"></p>' +
      `<p class="auth-note muted" style="font-size:11.5px">Phim trường: ${esc(studio.name)}</p>` +
    '</form>'
  );
}
