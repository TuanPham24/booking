import { api } from '../api.js';
import {
  esc, money, shortMoney, hhmm, isoParts, statusBadge, STATUS, METHODS, paidClass, durationLabel,
  vnToday, startOfWeek, addDaysISO, monthRange,
} from '../lib/format.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openBookingForm } from '../components/booking-form.js';
import { basisLabel } from '../lib/pricing.js';
import { hasCap } from '../session.js';

const state = { status: 'all', studioId: '', q: '', range: 'all', pageSize: 30 };
let refresh = () => {};

function rangeBounds(range) {
  const today = vnToday();
  if (range === 'today') return { from: today, to: today };
  if (range === 'week') {
    const s = startOfWeek(today);
    return { from: s, to: addDaysISO(s, 6) };
  }
  if (range === 'month') {
    const m = monthRange(today);
    return { from: m.start, to: m.end };
  }
  if (range === 'upcoming') return { from: today, to: '' };
  return { from: '', to: '' };
}

function rowHtml(b) {
  const p = isoParts(b.booking_date);
  const paid = Number(b.paid) || 0;
  return (
    `<tr data-id="${esc(b.id)}">` +
      `<td><div class="bk-time"><strong>${p.dm}</strong><span>${esc(p.dow)} · ${hhmm(b.start_min)}–${hhmm(b.end_min)}</span></div></td>` +
      '<td>' +
        `<div class="bk-title">${esc(b.title || 'Buổi quay')}</div>` +
        `<div class="bk-sub"><span class="studio-dot" style="background:${esc(b.studio_color || '#f2632c')}"></span>${esc(
          b.studio_name || '—'
        )}${b.customer_name || b.contact_name ? ' · ' + esc(b.customer_name || b.contact_name) : ''}</div>` +
        (b.package_name ? `<div class="bk-sub">${esc(b.package_name)}</div>` : '') +
        `<div class="only-sm" style="margin-top:5px">${statusBadge(b.status)}</div>` +
      '</td>' +
      `<td class="hide-sm">${statusBadge(b.status)}</td>` +
      '<td class="td-right">' +
        `<div class="money-cell">${money(b.total_price)}</div>` +
        `<div class="money-sub ${paidClass(b.total_price, paid)}">${paid > 0 ? 'Đã thu ' + shortMoney(paid) : 'Chưa thu'}</div>` +
      '</td>' +
    '</tr>'
  );
}

async function loadList() {
  const listEl = document.getElementById('bk-list');
  const summaryEl = document.getElementById('bk-summary');
  const moreEl = document.getElementById('bk-more');
  if (!listEl) return;
  listEl.innerHTML = '<div class="skeleton" style="height:220px;margin:16px;border-radius:12px"></div>';

  const params = new URLSearchParams();
  params.set('status', state.status);
  params.set('pageSize', String(state.pageSize));
  if (state.studioId) params.set('studio_id', state.studioId);
  if (state.q) params.set('q', state.q);
  const r = rangeBounds(state.range);
  if (r.from) params.set('from', r.from);
  if (r.to) params.set('to', r.to);

  try {
    const data = await api('/bookings?' + params.toString());
    const list = data.bookings || [];
    if (summaryEl) {
      summaryEl.innerHTML =
        `<span>Tổng <b>${data.total}</b> booking</span>` +
        `<span>Giá trị <b>${money(data.summary.amount)}</b></span>` +
        `<span>Đã thu <b style="color:var(--green)">${money(data.summary.paid)}</b></span>`;
    }
    if (!list.length) {
      listEl.innerHTML =
        '<div class="empty"><i class="fa-solid fa-clapperboard"></i><h3>Chưa có booking nào</h3>' +
        '<p>Bộ lọc hiện tại chưa có buổi quay nào. Tạo booking mới để bắt đầu quản lý lịch phim trường.</p>' +
        '<button class="btn btn-primary" id="bk-empty-add" type="button"><i class="fa-solid fa-plus"></i> Tạo booking</button></div>';
      const btn = document.getElementById('bk-empty-add');
      if (btn) btn.addEventListener('click', () => openBookingForm({ onSaved: () => refresh() }));
    } else {
      listEl.innerHTML =
        '<div class="table-wrap"><table class="tbl"><thead><tr>' +
        '<th>Ngày & giờ</th><th>Buổi quay</th><th class="hide-sm">Trạng thái</th><th class="td-right">Giá trị</th>' +
        '</tr></thead><tbody>' +
        list.map(rowHtml).join('') +
        '</tbody></table></div>';
    }
    if (moreEl) {
      moreEl.innerHTML = data.hasMore
        ? '<button class="btn" id="bk-load-more" type="button">Xem thêm booking</button>'
        : (list.length ? '<p class="muted" style="font-size:12.5px">Đã hiển thị toàn bộ kết quả</p>' : '');
      const more = document.getElementById('bk-load-more');
      if (more) {
        more.addEventListener('click', () => {
          state.pageSize += 30;
          loadList();
        });
      }
    }
  } catch (err) {
    listEl.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được danh sách</h3><p>${esc(
        err.message
      )}</p><button class="btn" id="bk-retry" type="button">Thử lại</button></div>`;
    const retry = document.getElementById('bk-retry');
    if (retry) retry.addEventListener('click', loadList);
  }
}

export async function renderBookings(el) {
  el.innerHTML =
    '<div class="toolbar">' +
      '<div class="search-box"><i class="fa-solid fa-magnifying-glass"></i>' +
      `<input type="search" id="bk-search" placeholder="Tìm nội dung, khách hàng, SĐT…" value="${esc(state.q)}" aria-label="Tìm booking"></div>` +
      '<select id="bk-studio" aria-label="Lọc theo phim trường"><option value="">Tất cả phim trường</option></select>' +
      '<select id="bk-range" aria-label="Lọc theo thời gian">' +
        `<option value="all"${state.range === 'all' ? ' selected' : ''}>Mọi thời gian</option>` +
        `<option value="today"${state.range === 'today' ? ' selected' : ''}>Hôm nay</option>` +
        `<option value="week"${state.range === 'week' ? ' selected' : ''}>Tuần này</option>` +
        `<option value="month"${state.range === 'month' ? ' selected' : ''}>Tháng này</option>` +
        `<option value="upcoming"${state.range === 'upcoming' ? ' selected' : ''}>Sắp tới</option>` +
      '</select>' +
    '</div>' +
    '<div class="tabs" id="bk-tabs">' +
      `<button class="tab${state.status === 'all' ? ' active' : ''}" data-status="all" type="button">Tất cả</button>` +
      Object.keys(STATUS)
        .map((k) => `<button class="tab${state.status === k ? ' active' : ''}" data-status="${k}" type="button">${esc(STATUS[k].label)}</button>`)
        .join('') +
    '</div>' +
    '<div class="card">' +
      '<div class="list-summary" id="bk-summary"></div>' +
      '<div id="bk-list"></div>' +
    '</div>' +
    '<div style="margin-top:14px;text-align:center" id="bk-more"></div>';

  refresh = loadList;

  // studios for the filter
  try {
    const data = await api('/studios');
    const sel = document.getElementById('bk-studio');
    if (sel) {
      sel.innerHTML =
        '<option value="">Tất cả phim trường</option>' +
        (data.studios || [])
          .map((s) => `<option value="${esc(s.id)}"${state.studioId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`)
          .join('');
    }
  } catch (_) {
    /* the filter is optional — listings still work without it */
  }

  const search = document.getElementById('bk-search');
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = search.value.trim();
      loadList();
    }, 300);
  });

  document.getElementById('bk-studio').addEventListener('change', (e) => {
    state.studioId = e.target.value;
    loadList();
  });
  document.getElementById('bk-range').addEventListener('change', (e) => {
    state.range = e.target.value;
    loadList();
  });
  document.getElementById('bk-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-status]');
    if (!tab) return;
    state.status = tab.dataset.status;
    document.querySelectorAll('#bk-tabs .tab').forEach((t) => t.classList.toggle('active', t === tab));
    loadList();
  });
  document.getElementById('bk-list').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    openBookingDetail(tr.dataset.id, { onChanged: loadList });
  });

  loadList();
}

/* ---------------- detail ---------------- */

/* Gửi email xác nhận từ trình duyệt (worker không tự fetch được host của chính nó) */
async function deliverApprovalEmail(payload) {
  if (!payload || !payload.to) return false;
  try {
    const res = await fetch('/__nexrall/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

function approvalToast(sent, payload) {
  if (!payload || !payload.to) return 'Đã duyệt booking (khách không có email để gửi xác nhận)';
  return sent
    ? 'Đã duyệt — email xác nhận đã gửi tới ' + payload.to
    : 'Đã duyệt nhưng chưa gửi được email tới ' + payload.to + ', vui lòng liên hệ khách';
}

export async function openBookingDetail(id, opts = {}) {
  let detail;
  try {
    detail = await api('/bookings/' + id);
  } catch (err) {
    toast(err.message, 'err');
    return;
  }
  const b = detail.booking;
  const payments = detail.payments || [];
  const paid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const remain = Math.max(0, (Number(b.total_price) || 0) - paid);
  const p = isoParts(b.booking_date);

  const after = async () => {
    if (opts.onChanged) await opts.onChanged();
    await openBookingDetail(id, opts);
  };

  const body =
    '<div class="detail-grid">' +
      `<div class="detail-item"><span>Ngày quay</span><strong>${esc(p.full)}</strong></div>` +
      `<div class="detail-item"><span>Khung giờ</span><strong>${hhmm(b.start_min)} – ${hhmm(b.end_min)} <small class="muted">(${durationLabel(
        b.start_min,
        b.end_min
      )})</small></strong></div>` +
      `<div class="detail-item"><span>Phim trường</span><strong><span class="studio-dot" style="background:${esc(
        b.studio_color || '#f2632c'
      )}"></span>${esc(b.studio_name || '—')}</strong></div>` +
      `<div class="detail-item"><span>Khách hàng</span><strong>${esc(b.customer_name || b.contact_name || 'Khách lẻ')}</strong>${
        b.customer_phone || b.contact_phone ? `<span style="margin-top:2px">${esc(b.customer_phone || b.contact_phone)}</span>` : ''
      }</div>` +
      (b.package_name
        ? `<div class="detail-item"><span>Gói dịch vụ</span><strong>${esc(b.package_name)}${b.provider ? ' · ' + esc(b.provider) : ''}</strong><span style="margin-top:2px">${esc(
            basisLabel(b.price_basis)
          )}${Number(b.night_fee) > 0 ? ' · phụ thu đêm ' + money(b.night_fee) : ''}</span></div>`
        : '') +
      (b.contact_email
        ? `<div class="detail-item"><span>Email xác nhận</span><strong style="font-size:13px">${esc(b.contact_email)}</strong></div>`
        : '') +
      `<div class="detail-item"><span>Tổng tiền</span><strong style="color:var(--gold)">${money(b.total_price)}</strong></div>` +
      `<div class="detail-item"><span>Còn lại</span><strong style="color:${remain > 0 ? 'var(--red)' : 'var(--green)'}">${money(
        remain
      )}</strong></div>` +
      (b.people ? `<div class="detail-item"><span>Số người</span><strong>${b.people}</strong></div>` : '') +
      (b.notes ? `<div class="detail-item" style="grid-column:1/-1"><span>Ghi chú</span><strong style="font-weight:500">${esc(b.notes)}</strong></div>` : '') +
    '</div>' +
    (b.status === 'pending' && hasCap('bookings.approve')
      ? '<div class="approve-bar">' +
        '<button type="button" class="btn btn-primary btn-sm" id="bk-approve"><i class="fa-solid fa-check"></i> Duyệt &amp; gửi email xác nhận</button>' +
        '<button type="button" class="btn btn-sm btn-ghost" id="bk-reject"><i class="fa-solid fa-xmark"></i> Từ chối</button>' +
        '</div>'
      : '') +
    '<div class="section-title">Trạng thái</div>' +
    '<div class="status-select-row">' +
      Object.keys(STATUS)
        .map(
          (k) =>
            `<button type="button" class="btn btn-sm${b.status === k ? ' btn-primary' : ''}" data-status="${k}">${esc(
              STATUS[k].label
            )}</button>`
        )
        .join('') +
    '</div>' +
    `<div class="section-title">Thanh toán · đã thu ${money(paid)} / ${money(b.total_price)}</div>` +
    (payments.length
      ? payments
          .map(
            (pay) =>
              '<div class="pay-row">' +
                `<div><strong>${money(pay.amount)}</strong> <span class="muted" style="font-size:12px">${
                  esc(METHODS[pay.method] || pay.method || '')
                }${pay.note ? ' · ' + esc(pay.note) : ''}</span></div>` +
                `<button type="button" data-del-pay="${esc(pay.id)}" aria-label="Xoá phiếu thu"><i class="fa-solid fa-trash"></i></button>` +
              '</div>'
          )
          .join('')
      : '<p class="muted" style="font-size:13px">Chưa có phiếu thu nào.</p>') +
    '<div class="form-row" style="margin-top:12px">' +
      '<div class="field" style="margin:0"><label for="pay-amount">Thu thêm</label>' +
        '<input type="number" id="pay-amount" min="0" step="50000" placeholder="Số tiền"></div>' +
      '<div class="field" style="margin:0"><label for="pay-method">Hình thức</label>' +
        '<select id="pay-method"><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option><option value="card">Thẻ</option></select></div>' +
    '</div>' +
    '<button type="button" class="btn btn-sm" id="pay-add" style="margin-top:10px"><i class="fa-solid fa-plus"></i> Ghi nhận thanh toán</button>';

  const modal = openModal({
    title: b.title || 'Buổi quay',
    subtitle: b.studio_name || '',
    body,
    size: 'wide',
    cancelLabel: 'Đóng',
    footerExtra:
      '<button type="button" class="btn btn-sm" id="detail-edit"><i class="fa-solid fa-pen"></i> Sửa</button>' +
      '<button type="button" class="btn btn-sm btn-danger" id="detail-delete"><i class="fa-solid fa-trash"></i> Xoá</button>',
  });

  const el = modal.el;

  const approveBtn = el.querySelector('#bk-approve');
  if (approveBtn) {
    approveBtn.addEventListener('click', async () => {
      approveBtn.disabled = true;
      try {
        const res = await api('/bookings/' + id + '/status', { method: 'PATCH', body: { status: 'confirmed' } });
        const sent = await deliverApprovalEmail(res.email);
        toast(approvalToast(sent, res.email));
        await after();
      } catch (err) {
        approveBtn.disabled = false;
        toast(err.message, 'err');
      }
    });
  }
  const rejectBtn = el.querySelector('#bk-reject');
  if (rejectBtn) {
    rejectBtn.addEventListener('click', async () => {
      rejectBtn.disabled = true;
      try {
        await api('/bookings/' + id + '/status', { method: 'PATCH', body: { status: 'cancelled' } });
        toast('Đã từ chối booking');
        await after();
      } catch (err) {
        rejectBtn.disabled = false;
        toast(err.message, 'err');
      }
    });
  }

  el.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.status === b.status) return;
      btn.disabled = true;
      try {
        const res = await api('/bookings/' + id + '/status', { method: 'PATCH', body: { status: btn.dataset.status } });
        if (btn.dataset.status === 'confirmed') {
          const sent = await deliverApprovalEmail(res.email);
          toast(approvalToast(sent, res.email));
        } else {
          toast('Đã đổi trạng thái sang "' + STATUS[btn.dataset.status].label + '"');
        }        await after();
      } catch (err) {
        btn.disabled = false;
        toast(err.message, 'err');
      }
    });
  });

  el.querySelectorAll('[data-del-pay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api('/payments/' + btn.dataset.delPay, { method: 'DELETE' });
        toast('Đã xoá phiếu thu');
        await after();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  });

  const addBtn = el.querySelector('#pay-add');
  addBtn.addEventListener('click', async () => {
    const amount = Number(el.querySelector('#pay-amount').value || 0);
    if (!(amount > 0)) {
      toast('Nhập số tiền cần thu', 'err');
      return;
    }
    addBtn.disabled = true;
    try {
      await api('/bookings/' + id + '/payments', {
        method: 'POST',
        body: { amount, method: el.querySelector('#pay-method').value, note: '' },
      });
      toast('Đã ghi nhận ' + money(amount));
      await after();
    } catch (err) {
      addBtn.disabled = false;
      toast(err.message, 'err');
    }
  });

  el.querySelector('#detail-edit').addEventListener('click', () => {
    openBookingForm({
      booking: b,
      onSaved: async () => {
        if (opts.onChanged) await opts.onChanged();
      },
    });
  });

  el.querySelector('#detail-delete').addEventListener('click', () => {
    confirmDialog({
      title: 'Xoá booking này?',
      message: `"${b.title || 'Buổi quay'}" ngày ${p.dm} sẽ bị xoá cùng các phiếu thu liên quan. Không thể hoàn tác.`,
      confirmLabel: 'Xoá booking',
      onConfirm: async () => {
        await api('/bookings/' + id, { method: 'DELETE' });
        toast('Đã xoá booking');
        if (opts.onChanged) await opts.onChanged();
      },
    });
  });
}
