import { api } from '../api.js';
import { esc, money, initials, isoParts, statusBadge, hhmm } from '../lib/format.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openBookingDetail } from './bookings.js';

const state = { q: '', pageSize: 60 };
let customers = [];

function formHtml(c) {
  const v = c || {};
  return (
    '<div class="field"><label for="cf-name">Tên khách hàng / đại diện</label>' +
      `<input type="text" id="cf-name" name="name" required maxlength="120" value="${esc(v.name || '')}" placeholder="VD: Nguyễn Minh Anh"></div>` +
    '<div class="form-row">' +
      '<div class="field"><label for="cf-phone">Số điện thoại</label>' +
        `<input type="tel" id="cf-phone" name="phone" maxlength="40" value="${esc(v.phone || '')}" placeholder="09xx xxx xxx"></div>` +
      '<div class="field"><label for="cf-email">Email</label>' +
        `<input type="email" id="cf-email" name="email" maxlength="120" value="${esc(v.email || '')}" placeholder="email@domain.com"></div>` +
    '</div>' +
    '<div class="field"><label for="cf-company">Công ty / nhãn hàng</label>' +
      `<input type="text" id="cf-company" name="company" maxlength="160" value="${esc(v.company || '')}" placeholder="VD: Agency Bông Sen"></div>` +
    '<div class="field"><label for="cf-notes">Ghi chú</label>' +
      `<textarea id="cf-notes" name="notes" maxlength="600" placeholder="Thói quen làm việc, điều kiện thanh toán…">${esc(
        v.notes || ''
      )}</textarea></div>`
  );
}

function rowHtml(c) {
  const last = c.last_date ? isoParts(c.last_date).dm : '—';
  return (
    `<tr data-id="${esc(c.id)}">` +
      '<td><div class="avatar-cell">' +
        `<div class="avatar">${esc(initials(c.name))}</div>` +
        `<div><div class="td-strong">${esc(c.name)}</div>` +
        `<div class="td-muted">${esc(c.company || 'Khách lẻ')}</div></div>` +
      '</div></td>' +
      '<td class="hide-sm">' +
        `<div>${esc(c.phone || '—')}</div>` +
        `<div class="td-muted">${esc(c.email || '')}</div>` +
      '</td>' +
      '<td class="td-right">' +
        `<div class="money-cell">${money(c.spend)}</div>` +
        `<div class="money-sub">${c.bookings} booking · gần nhất ${last}</div>` +
      '</td>' +
    '</tr>'
  );
}

async function load() {
  const listEl = document.getElementById('cus-list');
  const countEl = document.getElementById('cus-count');
  if (!listEl) return;
  listEl.innerHTML = '<div class="skeleton" style="height:200px;margin:16px;border-radius:12px"></div>';
  try {
    const params = new URLSearchParams({ pageSize: String(state.pageSize) });
    if (state.q) params.set('q', state.q);
    const data = await api('/customers?' + params.toString());
    customers = data.customers || [];
    if (countEl) countEl.textContent = `${data.total} khách hàng`;
    listEl.innerHTML = customers.length
      ? '<div class="table-wrap"><table class="tbl"><thead><tr>' +
        '<th>Khách hàng</th><th class="hide-sm">Liên hệ</th><th class="td-right">Giá trị / lịch sử</th>' +
        '</tr></thead><tbody>' + customers.map(rowHtml).join('') + '</tbody></table></div>'
      : '<div class="empty"><i class="fa-solid fa-users"></i><h3>Chưa có khách hàng</h3>' +
        '<p>Khách hàng được tạo tự động khi bạn tạo booking, hoặc thêm thủ công tại đây.</p></div>';
  } catch (err) {
    listEl.innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được dữ liệu</h3><p>${esc(
      err.message
    )}</p></div>`;
  }
}

function openForm(customer) {
  openModal({
    title: customer ? 'Sửa khách hàng' : 'Thêm khách hàng',
    subtitle: 'Thông tin liên hệ dùng cho booking',
    body: formHtml(customer),
    submitLabel: customer ? 'Lưu thay đổi' : 'Thêm khách hàng',
    onSubmit: async (fd) => {
      const payload = {
        name: String(fd.get('name') || ''),
        phone: String(fd.get('phone') || ''),
        email: String(fd.get('email') || ''),
        company: String(fd.get('company') || ''),
        notes: String(fd.get('notes') || ''),
      };
      if (!payload.name.trim()) throw new Error('Vui lòng nhập tên khách hàng');
      if (customer) await api('/customers/' + customer.id, { method: 'PUT', body: payload });
      else await api('/customers', { method: 'POST', body: payload });
      toast(customer ? 'Đã cập nhật khách hàng' : 'Đã thêm khách hàng');
      await load();
    },
  });
}

export async function openCustomerDetail(id) {
  let customer = customers.find((c) => c.id === id);
  let bookings = [];
  try {
    const data = await api('/bookings?customer_id=' + encodeURIComponent(id) + '&pageSize=50');
    bookings = data.bookings || [];
    if (!customer && data.bookings && data.bookings.length) {
      const b = bookings[0];
      customer = { id, name: b.customer_name, phone: b.customer_phone, company: b.customer_company, spend: 0, bookings: 0 };
    }
  } catch (err) {
    toast(err.message, 'err');
  }
  if (!customer) {
    toast('Không tìm thấy khách hàng', 'err');
    return;
  }

  const list = bookings.length
    ? bookings
        .map((b) => {
          const p = isoParts(b.booking_date);
          return (
            `<div class="up-item" data-open="${esc(b.id)}">` +
              `<div class="up-date"><b>${p.day}</b><span>${p.month}</span></div>` +
              '<div class="up-main">' +
                `<strong>${esc(b.title || 'Buổi quay')}</strong>` +
                `<span>${esc(b.studio_name || '—')} · ${hhmm(b.start_min)}–${hhmm(b.end_min)} · ${money(b.total_price)}</span>` +
              '</div>' +
              `<div>${statusBadge(b.status)}</div>` +
            '</div>'
          );
        })
        .join('')
    : '<p class="muted" style="font-size:13px">Chưa có booking nào.</p>';

  const body =
    '<div class="detail-grid">' +
      `<div class="detail-item"><span>Điện thoại</span><strong>${esc(customer.phone || '—')}</strong></div>` +
      `<div class="detail-item"><span>Email</span><strong style="font-size:13px">${esc(customer.email || '—')}</strong></div>` +
      `<div class="detail-item"><span>Công ty</span><strong style="font-size:13px">${esc(customer.company || '—')}</strong></div>` +
      `<div class="detail-item"><span>Tổng chi</span><strong style="color:var(--gold)">${money(customer.spend)}</strong></div>` +
      (customer.notes
        ? `<div class="detail-item" style="grid-column:1/-1"><span>Ghi chú</span><strong style="font-weight:500">${esc(
            customer.notes
          )}</strong></div>`
        : '') +
    '</div>' +
    '<div class="section-title">Lịch sử booking</div>' +
    list;

  const modal = openModal({
    title: customer.name,
    subtitle: customer.company || 'Khách hàng',
    body,
    size: 'wide',
    cancelLabel: 'Đóng',
    footerExtra:
      '<button type="button" class="btn btn-sm" id="cus-edit"><i class="fa-solid fa-pen"></i> Sửa</button>' +
      '<button type="button" class="btn btn-sm btn-danger" id="cus-del"><i class="fa-solid fa-trash"></i> Xoá</button>',
  });

  modal.el.querySelectorAll('[data-open]').forEach((row) => {
    row.addEventListener('click', () => {
      openBookingDetail(row.dataset.open, { onChanged: () => load() });
    });
  });

  modal.el.querySelector('#cus-edit').addEventListener('click', () => openForm(customer));
  modal.el.querySelector('#cus-del').addEventListener('click', () => {
    confirmDialog({
      title: 'Xoá khách hàng?',
      message: `${customer.name} sẽ bị xoá khỏi danh sách. Chỉ xoá được khi khách chưa có booking nào.`,
      confirmLabel: 'Xoá',
      onConfirm: async () => {
        await api('/customers/' + customer.id, { method: 'DELETE' });
        toast('Đã xoá khách hàng');
        await load();
      },
    });
  });
}

export async function renderCustomers(el) {
  el.innerHTML =
    '<div class="toolbar">' +
      '<div class="search-box"><i class="fa-solid fa-magnifying-glass"></i>' +
      `<input type="search" id="cus-search" placeholder="Tìm tên, SĐT, công ty…" value="${esc(state.q)}" aria-label="Tìm khách hàng"></div>` +
      '<span class="muted" id="cus-count" style="font-size:13px"></span>' +
      '<button class="btn btn-primary" id="cus-add" type="button"><i class="fa-solid fa-plus"></i> Thêm khách</button>' +
    '</div>' +
    '<div class="card"><div id="cus-list"></div></div>';

  const search = document.getElementById('cus-search');
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = search.value.trim();
      load();
    }, 300);
  });

  document.getElementById('cus-add').addEventListener('click', () => openForm(null));
  document.getElementById('cus-list').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr) openCustomerDetail(tr.dataset.id);
  });

  await load();
}
