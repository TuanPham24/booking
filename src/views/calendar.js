import { api } from '../api.js';
import { esc, money, hhmm, isoParts, vnToday, statusBadge } from '../lib/format.js';
import { openModal } from '../components/modal.js';
import { openBookingForm } from '../components/booking-form.js';
import { openBookingDetail } from './bookings.js';

let month = vnToday().slice(0, 7);

function monthLabel(m) {
  const [y, mm] = m.split('-');
  return `Tháng ${Number(mm)}/${y}`;
}

async function draw(el) {
  const today = vnToday();
  let data;
  try {
    data = await api('/calendar?month=' + month);
  } catch (err) {
    el.innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được lịch</h3><p>${esc(
      err.message
    )}</p></div>`;
    return;
  }

  const byDate = new Map();
  let totalValue = 0;
  for (const b of data.bookings || []) {
    if (!byDate.has(b.booking_date)) byDate.set(b.booking_date, []);
    byDate.get(b.booking_date).push(b);
    totalValue += Number(b.total_price) || 0;
  }

  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prevDays = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const totalCells = Math.ceil((lead + daysInMonth) / 7) * 7;

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const offset = i - lead + 1;
    if (offset < 1) {
      cells.push(`<div class="cal-cell out"><div class="cal-num">${prevDays + offset}</div></div>`);
      continue;
    }
    if (offset > daysInMonth) {
      cells.push(`<div class="cal-cell out"><div class="cal-num">${offset - daysInMonth}</div></div>`);
      continue;
    }
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(offset).padStart(2, '0')}`;
    const items = byDate.get(iso) || [];
    const shown = items.slice(0, 3);
    const more = items.length - shown.length;
    cells.push(
      `<div class="cal-cell${iso === today ? ' today' : ''}" data-date="${iso}" role="button" tabindex="0" aria-label="Ngày ${offset}">` +
        `<div class="cal-num">${offset}</div>` +
        shown
          .map(
            (b) =>
              `<div class="cal-item" style="border-left-color:${esc(b.studio_color || '#f2632c')}" title="${esc(
                b.title || ''
              )}">${hhmm(b.start_min)} ${esc(b.title || 'Buổi quay')}</div>`
          )
          .join('') +
        (more > 0 ? `<div class="cal-more">+${more} khác</div>` : '') +
        (items.length
          ? `<div class="cal-dots">${items
              .slice(0, 6)
              .map((b) => `<span class="cal-dot" style="background:${esc(b.studio_color || '#f2632c')}"></span>`)
              .join('')}</div>`
          : '') +
      '</div>'
    );
  }

  el.innerHTML =
    '<div class="card"><div class="card-body">' +
      '<div class="cal-head">' +
        `<div><div class="cal-title">${monthLabel(month)}</div>` +
        `<div class="muted" style="font-size:12.5px">${(data.bookings || []).length} buổi quay · ${money(
          totalValue
        )}</div></div>` +
        '<div class="cal-nav">' +
          '<button class="btn btn-sm btn-icon" data-nav="-1" type="button" aria-label="Tháng trước"><i class="fa-solid fa-chevron-left"></i></button>' +
          '<button class="btn btn-sm" data-nav="0" type="button">Hôm nay</button>' +
          '<button class="btn btn-sm btn-icon" data-nav="1" type="button" aria-label="Tháng sau"><i class="fa-solid fa-chevron-right"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="cal-dow">' +
        ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => `<span>${d}</span>`).join('') +
      '</div>' +
      '<div class="cal-grid">' + cells.join('') + '</div>' +
    '</div></div>';

  el.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = Number(btn.dataset.nav);
      if (step === 0) {
        month = vnToday().slice(0, 7);
      } else {
        const [yy, mm] = month.split('-').map(Number);
        const d = new Date(Date.UTC(yy, mm - 1 + step, 1));
        month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      }
      draw(el);
    });
  });

  el.querySelectorAll('.cal-cell[data-date]').forEach((cell) => {
    cell.addEventListener('click', () => openDay(cell.dataset.date, byDate.get(cell.dataset.date) || [], el));
  });
}

function openDay(iso, items, el) {
  const p = isoParts(iso);
  const list = items.length
    ? items
        .map(
          (b) =>
            '<div class="up-item" data-open="' + esc(b.id) + '">' +
              `<div class="up-date"><b>${hhmm(b.start_min).slice(0, 2)}h</b><span>${hhmm(b.end_min).slice(0, 2)}h</span></div>` +
              '<div class="up-main">' +
                `<strong>${esc(b.title || 'Buổi quay')}</strong>` +
                `<span>${esc(b.studio_name || '—')} · ${money(b.total_price)}</span>` +
              '</div>' +
              `<div>${statusBadge(b.status)}</div>` +
            '</div>'
        )
        .join('')
    : '<p class="muted" style="font-size:13.5px;padding:8px 0">Ngày này chưa có buổi quay nào.</p>';

  const modal = openModal({
    title: p.full,
    subtitle: items.length ? `${items.length} buổi quay` : 'Trống',
    body: list,
    cancelLabel: 'Đóng',
    footerExtra: `<button type="button" class="btn btn-primary btn-sm" id="day-add"><i class="fa-solid fa-plus"></i> Thêm booking</button>`,
  });

  modal.el.querySelectorAll('[data-open]').forEach((row) => {
    row.addEventListener('click', () => openBookingDetail(row.dataset.open, { onChanged: () => draw(el) }));
  });
  const add = modal.el.querySelector('#day-add');
  add.addEventListener('click', () => {
    openBookingForm({ date: iso, onSaved: () => draw(el) });
  });
}

export function renderCalendar(el) {
  el.innerHTML = '<div class="card"><div class="card-body"><div class="skeleton" style="height:460px;border-radius:12px"></div></div></div>';
  return draw(el);
}
