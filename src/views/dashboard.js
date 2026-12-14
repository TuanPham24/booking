import { api } from '../api.js';
import { esc, money, shortMoney, hhmm, isoParts, statusBadge, STATUS } from '../lib/format.js';
import { openBookingForm } from '../components/booking-form.js';
import { toast } from '../components/toast.js';
import { openBookingDetail } from './bookings.js';

let chart = null;

function kpi(label, icon, value, foot) {
  return (
    '<div class="kpi">' +
      `<div class="kpi-label"><i class="fa-solid ${icon}"></i>${esc(label)}</div>` +
      `<div class="kpi-value">${value}</div>` +
      `<div class="kpi-foot">${foot}</div>` +
    '</div>'
  );
}

function draw(el, stats) {
  const m = stats.month;

  if (!stats.totals.bookings) {
    el.innerHTML =
      '<div class="hero-empty">' +
        '<div class="big"><i class="fa-solid fa-clapperboard"></i></div>' +
        '<h2>Sẵn sàng cho buổi quay đầu tiên</h2>' +
        `<p>Hệ thống đang có <b>${stats.totals.studios}</b> phim trường trong danh mục. Tạo booking đầu tiên, hoặc dùng dữ liệu mẫu để xem V-HUB hoạt động thế nào.</p>` +
        '<div class="actions">' +
          '<button class="btn btn-primary" id="hero-new" type="button"><i class="fa-solid fa-plus"></i> Tạo booking</button>' +
          '<button class="btn" id="hero-demo" type="button"><i class="fa-solid fa-wand-magic-sparkles"></i> Tạo dữ liệu mẫu</button>' +
        '</div>' +
      '</div>';
    el.querySelector('#hero-new').addEventListener('click', () =>
      openBookingForm({ onSaved: () => renderDashboard(el) })
    );
    el.querySelector('#hero-demo').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api('/demo-data', { method: 'POST' });
        toast('Đã tạo dữ liệu mẫu');
        await renderDashboard(el);
      } catch (err) {
        btn.disabled = false;
        toast(err.message, 'err');
      }
    });
    return;
  }

  const growth =
    m.growth == null
      ? '<span class="delta flat">mới</span>'
      : `<span class="delta ${m.growth >= 0 ? 'up' : 'down'}"><i class="fa-solid fa-arrow-trend-${
          m.growth >= 0 ? 'up' : 'down'
        }"></i> ${Math.abs(m.growth)}%</span>`;

  const maxStudio = Math.max(1, ...stats.byStudio.map((s) => s.revenue));

  el.innerHTML =
    '<div class="kpi-grid">' +
      kpi('Doanh thu ' + m.label.toLowerCase(), 'fa-sack-dollar', money(m.revenue), growth + '<span>so với tháng trước</span>') +
      kpi(
        'Booking trong tháng',
        'fa-calendar-check',
        m.bookings,
        `<span>${m.pending} booking chờ xác nhận</span>`
      ) +
      kpi(
        'Tỷ lệ lấp đầy',
        'fa-gauge-high',
        m.occupancy + '<small>%</small>',
        `<div style="flex:1"><div class="progress"><span style="width:${m.occupancy}%"></span></div><span style="font-size:11.5px">${m.hours} giờ đã đặt</span></div>`
      ) +
      kpi('Đã thu ' + m.label.toLowerCase(), 'fa-wallet', money(m.paid), `<span>${m.newCustomers} khách mới</span>`) +
    '</div>' +

    '<div class="dash-grid">' +
      '<div class="card"><div class="card-head"><h3>Doanh thu 14 ngày gần nhất</h3>' +
        `<span class="muted">${money(stats.series.reduce((s, d) => s + d.revenue, 0))}</span></div>` +
        '<div class="card-body"><div class="chart-box"><canvas id="dash-chart"></canvas></div></div></div>' +
      '<div class="card"><div class="card-head"><h3>Sắp diễn ra</h3><a href="#/calendar" class="muted" style="font-size:12.5px">Xem lịch →</a></div>' +
        '<div class="card-body" style="padding-top:4px">' + upcomingHtml(stats.upcoming) + '</div></div>' +
    '</div>' +

    '<div class="dash-grid-2">' +
      '<div class="card"><div class="card-head"><h3>Hiệu suất phim trường</h3>' +
        `<span class="muted">${stats.totals.studios} phim trường</span></div>` +
        '<div class="card-body">' +
          (stats.byStudio.length
            ? '<div class="bar-list">' +
              stats.byStudio
                .map(
                  (s) =>
                    '<div class="bar-row">' +
                      `<div class="bar-top"><strong>${esc(s.name)}</strong><span>${shortMoney(s.revenue)} · ${s.bookings} buổi</span></div>` +
                      `<div class="bar-track"><div class="bar-fill" style="width:${Math.round(
                        (s.revenue / maxStudio) * 100
                      )}%;background:${esc(s.color || '#f2632c')}"></div></div>` +
                    '</div>'
                )
                .join('') +
              '</div>'
            : '<p class="muted" style="font-size:13px">Tháng này chưa có buổi quay nào.</p>') +
        '</div></div>' +
      '<div class="card"><div class="card-head"><h3>Trạng thái booking</h3>' +
        `<span class="muted">${m.label}</span></div>` +
        '<div class="card-body"><div class="status-chips">' +
          Object.keys(STATUS)
            .map(
              (k) =>
                '<div class="status-chip">' +
                  `<b>${stats.statusCounts[k] || 0}</b><span>${esc(STATUS[k].label)}</span></div>`
            )
            .join('') +
        '</div></div></div>' +
    '</div>';

  el.querySelectorAll('[data-up]').forEach((row) => {
    row.addEventListener('click', () => openBookingDetail(row.dataset.up, { onChanged: () => renderDashboard(el) }));
  });

  drawChart(el, stats.series);
}

function upcomingHtml(list) {
  if (!list.length) {
    return '<div class="empty" style="padding:26px 10px"><i class="fa-solid fa-mug-hot"></i><p style="font-size:13px">Không có buổi quay nào sắp tới.</p></div>';
  }
  return (
    '<div class="up-list">' +
    list
      .map((b) => {
        const p = isoParts(b.booking_date);
        return (
          `<div class="up-item" data-up="${esc(b.id)}">` +
            `<div class="up-date"><b>${p.day}</b><span>${p.dow}</span></div>` +
            '<div class="up-main">' +
              `<strong>${esc(b.title || 'Buổi quay')}</strong>` +
              `<span><span class="studio-dot" style="background:${esc(b.studio_color || '#f2632c')}"></span>${esc(
                b.studio_name || '—'
              )} · ${hhmm(b.start_min)}–${hhmm(b.end_min)}</span>` +
            '</div>' +
            `<div>${statusBadge(b.status)}</div>` +
          '</div>'
        );
      })
      .join('') +
    '</div>'
  );
}

function drawChart(el, series) {
  const canvas = el.querySelector('#dash-chart');
  if (!canvas || typeof window.Chart === 'undefined') return;
  if (chart) {
    chart.destroy();
    chart = null;
  }
  chart = new window.Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: series.map((d) => isoParts(d.date).dm),
      datasets: [
        {
          data: series.map((d) => d.revenue),
          backgroundColor: 'rgba(242,99,44,0.82)',
          hoverBackgroundColor: '#ff8a4c',
          borderRadius: 6,
          maxBarThickness: 30,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      animation: { duration: 500 },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f1830',
          borderColor: '#1f2c4a',
          borderWidth: 1,
          titleColor: '#edf1fa',
          bodyColor: '#ff8a4c',
          callbacks: {
            label: (ctx) => money(ctx.parsed.y),
            afterLabel: (ctx) => `${series[ctx.dataIndex].bookings} booking`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: '#94a2c2', font: { size: 10 }, maxRotation: 0, autoSkipPadding: 8 },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255,255,255,0.05)' },
          border: { display: false },
          ticks: { color: '#94a2c2', font: { size: 10 }, maxTicksLimit: 5, callback: (v) => shortMoney(v) },
        },
      },
    },
  });
}

export async function renderDashboard(el) {
  el.innerHTML =
    '<div class="kpi-grid">' +
      Array.from({ length: 4 })
        .map(() => '<div class="skeleton" style="height:104px;border-radius:16px"></div>')
        .join('') +
    '</div><div class="dash-grid">' +
      '<div class="skeleton" style="height:320px;border-radius:16px"></div>' +
      '<div class="skeleton" style="height:320px;border-radius:16px"></div>' +
    '</div>';
  try {
    const stats = await api('/stats');
    draw(el, stats);
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được tổng quan</h3><p>${esc(
        err.message
      )}</p><button class="btn" id="dash-retry" type="button">Thử lại</button></div>`;
    const retry = el.querySelector('#dash-retry');
    if (retry) retry.addEventListener('click', () => renderDashboard(el));
  }
}
