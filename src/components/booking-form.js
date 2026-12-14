import { api } from '../api.js';
import { esc, money, hhmm, timeToMin, vnToday, durationLabel, STATUS } from '../lib/format.js';
import { estimate, hasSession, priceLabel, studioBase, studioEstimate, studioHasSession, studioPriceLabel } from '../lib/pricing.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

export async function openBookingForm({ booking = null, date = null, onSaved = null } = {}) {
  let bootstrap;
  try {
    bootstrap = await api('/bootstrap');
  } catch (err) {
    toast(err.message, 'err');
    return;
  }
  const studios = bootstrap.studios || [];
  const customers = bootstrap.customers || [];
  const packages = (bootstrap.packages || []).filter((p) => Number(p.active) === 1);
  if (!studios.length) {
    toast('Chưa có phim trường nào. Hãy thêm phim trường trước.', 'err');
    return;
  }

  const isEdit = !!booking;
  const b = booking || {};
  const studioId = b.studio_id || studios[0].id;
  const currentStudio = studios.find((s) => s.id === studioId) || studios[0];
  const dateVal = b.booking_date || date || vnToday();
  const startMin = b.start_min != null ? b.start_min : 480;
  const endMin = b.end_min != null ? b.end_min : 1320;
  const rate = b.rate != null ? b.rate : studioBase(currentStudio, b.price_basis || 'day');
  const packageId = b.package_id || '';
  const basis = b.price_basis || 'day';
  const customerName = b.customer_name || b.contact_name || '';
  const customerPhone = b.customer_phone || b.contact_phone || '';
  const statusOptions = Object.keys(STATUS)
    .map((k) => `<option value="${k}" ${(b.status || 'pending') === k ? 'selected' : ''}>${esc(STATUS[k].label)}</option>`)
    .join('');

  const body = `
    <div class="form-row">
      <div class="field">
        <label for="bf-studio">Phim trường</label>
        <select id="bf-studio" name="studio_id">
          ${studios
            .map(
              (s) =>
                `<option value="${esc(s.id)}" ${s.id === studioId ? 'selected' : ''}>${esc(s.name)}${
                  s.status === 'maintenance' ? ' (tạm ngưng)' : ''
                }</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="field">
        <label for="bf-package">Gói dịch vụ</label>
        <select id="bf-package" name="package_id">
          <option value="">— Theo giá phim trường —</option>
          ${packages
            .map(
              (p) =>
                `<option value="${esc(p.id)}" ${p.id === packageId ? 'selected' : ''}>${esc(p.name)} · ${esc(
                  p.provider || 'V-HUB'
                )}</option>`
            )
            .join('')}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="bf-basis">Hình thức tính giá</label>
        <select id="bf-basis" name="price_basis">
          <option value="day"${basis === 'day' ? ' selected' : ''}>Theo ngày</option>
          <option value="session"${basis === 'session' ? ' selected' : ''}>Theo buổi</option>
        </select>
        <span class="hint" id="bf-basis-hint"></span>
      </div>
      <div class="field">
        <label for="bf-date">Ngày quay</label>
        <input type="date" id="bf-date" name="booking_date" value="${esc(dateVal)}" required>
      </div>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="bf-start">Bắt đầu</label>
        <input type="time" id="bf-start" name="start_time" step="900" value="${hhmm(startMin)}" required>
      </div>
      <div class="field">
        <label for="bf-end">Kết thúc</label>
        <input type="time" id="bf-end" name="end_time" step="900" value="${hhmm(endMin)}" required>
      </div>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="bf-people">Số người tham gia</label>
        <input type="number" id="bf-people" name="people" min="0" step="1" value="${Number(b.people) || 0}">
      </div>
      <div class="field">
        <label for="bf-title">Nội dung buổi quay</label>
        <input type="text" id="bf-title" name="title" placeholder="VD: MV ca khúc, TVCF, gameshow…"
          value="${esc(b.title || '')}" maxlength="160">
      </div>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="bf-customer">Khách hàng</label>
        <input type="text" id="bf-customer" name="customer_name" list="bf-customers" autocomplete="off"
          placeholder="Tên khách hoặc công ty" value="${esc(customerName)}" maxlength="120">
        <datalist id="bf-customers">
          ${customers.map((c) => `<option value="${esc(c.name)}"></option>`).join('')}
        </datalist>
        <span class="hint">Gõ tên mới để tạo khách hàng tự động.</span>
      </div>
      <div class="field">
        <label for="bf-phone">Số điện thoại</label>
        <input type="tel" id="bf-phone" name="customer_phone" autocomplete="off" placeholder="09xx xxx xxx"
          value="${esc(customerPhone)}" maxlength="40">
      </div>
    </div>
    <div class="form-row-3">
      <div class="field">
        <label for="bf-rate" id="bf-rate-label">Đơn giá / ngày</label>
        <input type="number" id="bf-rate" name="rate" min="0" step="10000" value="${Math.round(Number(rate) || 0)}" readonly title="Tự động theo giá gói dịch vụ hoặc giá phim trường">
      </div>
      <div class="field">
        <label for="bf-discount">Giảm giá</label>
        <input type="number" id="bf-discount" name="discount" step="10000" value="${Math.round(Number(b.discount) || 0)}">
      </div>
      <div class="field">
        <label>Tổng tiền</label>
        <div class="detail-item" style="margin:0;padding:9px 12px">
          <strong id="bf-total" style="font-size:15px;color:var(--gold)">0đ</strong>
        </div>
      </div>
    </div>
    <div class="price-breakdown" id="bf-breakdown"></div>
    ${
      isEdit
        ? `<div class="field">
             <label for="bf-status">Trạng thái</label>
             <select id="bf-status" name="status">${statusOptions}</select>
           </div>`
        : `<div class="form-row">
             <div class="field">
               <label for="bf-paid">Đặt cọc ngay (không bắt buộc)</label>
               <input type="number" id="bf-paid" name="paid_now" min="0" step="50000" value="0">
             </div>
             <div class="field">
               <label for="bf-method">Hình thức</label>
               <select id="bf-method" name="paid_method">
                 <option value="cash">Tiền mặt</option>
                 <option value="transfer">Chuyển khoản</option>
                 <option value="card">Thẻ</option>
               </select>
             </div>
           </div>`
    }
    <div class="field">
      <label for="bf-notes">Ghi chú</label>
      <textarea id="bf-notes" name="notes" maxlength="1000" placeholder="Yêu cầu riêng, thiết bị cần chuẩn bị…">${esc(
        b.notes || ''
      )}</textarea>
    </div>
  `;

  const modal = openModal({
    title: isEdit ? 'Sửa booking' : 'Tạo booking mới',
    subtitle: isEdit ? b.studio_name || '' : 'Chọn phim trường, gói dịch vụ, khung giờ và khách hàng',
    body,
    submitLabel: isEdit ? 'Lưu thay đổi' : 'Tạo booking',
    size: 'wide',
    onSubmit: async (fd) => {
      const startMinVal = timeToMin(fd.get('start_time'));
      const endMinVal = timeToMin(fd.get('end_time'));
      if (startMinVal == null || endMinVal == null) throw new Error('Vui lòng chọn giờ bắt đầu và kết thúc');
      if (endMinVal <= startMinVal) throw new Error('Giờ kết thúc phải sau giờ bắt đầu');
      const bookingDate = String(fd.get('booking_date') || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) throw new Error('Ngày quay không hợp lệ');

      const custName = String(fd.get('customer_name') || '').trim();
      const phone = String(fd.get('customer_phone') || '').trim();
      const match = customers.find(
        (c) =>
          (phone && c.phone && c.phone.replace(/\s/g, '') === phone.replace(/\s/g, '')) ||
          (custName && c.name.toLowerCase() === custName.toLowerCase())
      );

      const payload = {
        studio_id: String(fd.get('studio_id') || ''),
        package_id: String(fd.get('package_id') || ''),
        price_basis: String(fd.get('price_basis') || 'day'),
        booking_date: bookingDate,
        start_min: startMinVal,
        end_min: endMinVal,
        title: String(fd.get('title') || ''),
        people: Number(fd.get('people') || 0),
        rate: Number(fd.get('rate') || 0),
        discount: Number(fd.get('discount') || 0),
        notes: String(fd.get('notes') || ''),
        customer_id: match ? match.id : '',
        customer_name: match ? '' : custName,
        customer_phone: phone,
      };

      if (isEdit) {
        payload.status = String(fd.get('status') || b.status || 'pending');
        await api('/bookings/' + b.id, { method: 'PUT', body: payload });
        toast('Đã cập nhật booking');
      } else {
        payload.paid_now = Number(fd.get('paid_now') || 0);
        payload.paid_method = String(fd.get('paid_method') || 'cash');
        await api('/bookings', { method: 'POST', body: payload });
        toast('Đã tạo booking mới');
      }
      if (onSaved) await onSaved();
    },
  });

  const form = modal.form;
  const totalEl = form.querySelector('#bf-total');
  const breakdownEl = form.querySelector('#bf-breakdown');
  const rateInput = form.querySelector('#bf-rate');
  const discountInput = form.querySelector('#bf-discount');
  const startInput = form.querySelector('#bf-start');
  const endInput = form.querySelector('#bf-end');
  const pkgSel = form.querySelector('#bf-package');
  const basisSel = form.querySelector('#bf-basis');
  const basisHint = form.querySelector('#bf-basis-hint');
  const rateLabel = form.querySelector('#bf-rate-label');
  const studioSel = form.querySelector('#bf-studio');

  const currentPkg = () => packages.find((p) => p.id === pkgSel.value) || null;
  const pickedStudio = () => studios.find((s) => s.id === studioSel.value) || studios[0] || null;

  // Chọn theo ngày / theo buổi — phụ thuộc gói dịch vụ hoặc cấu hình của phim trường.
  const syncBasis = () => {
    const pkg = currentPkg();
    const picked = pickedStudio();
    const both = pkg ? hasSession(pkg) : studioHasSession(picked);
    if (!both) basisSel.value = 'day';
    basisSel.disabled = !both;
    basisHint.textContent = pkg
      ? both
        ? `${priceLabel(pkg)} — chọn theo ngày hoặc theo buổi.`
        : `Gói này tính ${priceLabel(pkg)}.`
      : both
        ? `${studioPriceLabel(picked)} — chọn theo ngày hoặc theo buổi.`
        : `Phim trường chỉ bán theo ngày: ${money(studioBase(picked, 'day'))}.`;
    if (rateLabel) rateLabel.textContent = 'Đơn giá / ' + (basisSel.value === 'session' ? 'buổi' : 'ngày');
  };

  const recalc = () => {
    const s = timeToMin(startInput.value);
    const e = timeToMin(endInput.value);
    const d = Number(discountInput.value) || 0;
    const pkg = currentPkg();
    const price = pkg
      ? estimate(pkg, basisSel.value, s == null ? 0 : s, e == null ? 0 : e, d)
      : studioEstimate(pickedStudio(), basisSel.value, d);
    totalEl.textContent = money(price.total);
    if (s != null && e != null && e > s) totalEl.title = durationLabel(s, e);
    rateInput.value = Math.round(price.base);
    breakdownEl.innerHTML =
      `<span>${price.basis === 'session' ? 'Giá buổi' : 'Giá ngày'}: <b>${money(price.base)}</b></span>` +
      (price.nightHours > 0
        ? `<span>Phụ thu sau ${hhmm(Number(pkg.night_from_min) || 1320)} · ${price.nightHours} giờ: <b>${money(
            price.nightFee
          )}</b></span>`
        : '') +
      (d ? `<span>Giảm giá: <b>-${money(d)}</b></span>` : '') +
      (pkg ? '' : '<span>Chưa chọn gói — dùng giá thuê phim trường.</span>');
  };

  // Giờ kết thúc theo hình thức: theo buổi = số giờ của buổi, theo ngày = tới 22:00.
  const applyBasisTimes = () => {
    const s = timeToMin(startInput.value);
    if (s == null) return;
    if (basisSel.value === 'session') {
      const pkg = currentPkg();
      const picked = pickedStudio();
      const hours = pkg ? Number(pkg.session_hours) || 4 : Number(picked && picked.session_hours) || 4;
      endInput.value = hhmm(Math.min(1440, s + hours * 60));
    } else {
      endInput.value = hhmm(1320);
    }
  };

  [discountInput, startInput, endInput].forEach((el) => el.addEventListener('input', recalc));
  pkgSel.addEventListener('change', () => {
    syncBasis();
    applyBasisTimes();
    recalc();
  });
  basisSel.addEventListener('change', () => {
    applyBasisTimes();
    syncBasis();
    recalc();
  });
  studioSel.addEventListener('change', () => {
    syncBasis();
    recalc();
  });

  syncBasis();
  recalc();
}
