// Hai màn affiliate:
//  • renderAffiliate  — hồ sơ CTV của chính người đang đăng nhập (link, khách, hoa hồng).
//  • renderAffiliates — bảng quản trị: toàn bộ CTV, tỷ lệ hoa hồng (dành cho quản lý trở lên).
import { api } from '../api.js';
import { esc, money, hhmm, isoParts, statusBadge } from '../lib/format.js';
import { toast } from '../components/toast.js';
import { currentUser, hasCap } from '../session.js';
import { refLink } from '../lib/ref.js';

const RATE_HINT = 'Hoa hồng được tính trên giá trị booking và ghi nhận khi booking được duyệt.';

function kpi(label, icon, value, foot) {
  return (
    '<div class="kpi">' +
      `<div class="kpi-label"><i class="fa-solid ${icon}"></i>${esc(label)}</div>` +
      `<div class="kpi-value">${value}</div>` +
      (foot ? `<div class="kpi-foot">${foot}</div>` : '') +
    '</div>'
  );
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {
    /* thử cách dự phòng bên dưới */
  }
  try {
    const input = document.getElementById('aff-link');
    if (!input) return false;
    input.select();
    return document.execCommand('copy');
  } catch (_) {
    return false;
  }
}

/* ---------------- hồ sơ CTV của tôi ---------------- */

function joinCard(defaultRate) {
  return (
    '<section class="card aff-join">' +
      '<div class="card-body">' +
        '<div class="aff-hero">' +
          `<span class="aff-pct">${esc(String(defaultRate))}%</span>` +
          '<div><b>Trở thành CTV giới thiệu booking</b>' +
            '<span>Nhận chiết khấu trên mỗi booking của khách đăng ký qua link của bạn. Ghi nhận tự động, giữ lâu dài.</span></div>' +
        '</div>' +
        '<ul class="aff-benefits">' +
          '<li><i class="fa-solid fa-link"></i><div><b>Link riêng</b><span>Mã giới thiệu cấp ngay sau khi đăng ký.</span></div></li>' +
          '<li><i class="fa-solid fa-clock-rotate-left"></i><div><b>Ghi nhận lâu dài</b><span>Khách đăng ký qua link của bạn sẽ thuộc về bạn.</span></div></li>' +
          '<li><i class="fa-solid fa-wallet"></i><div><b>Hoa hồng rõ ràng</b><span>Theo dõi từng booking và số tiền được duyệt.</span></div></li>' +
        '</ul>' +
        `<button class="btn btn-primary" id="aff-join" type="button"><i class="fa-solid fa-handshake-angle"></i> Đăng ký làm CTV ngay</button>` +
      '</div>' +
    '</section>'
  );
}

function bookingsTable(list) {
  if (!list.length) {
    return '<div class="empty" style="padding:26px"><i class="fa-solid fa-calendar-xmark"></i><h3>Chưa có booking nào</h3><p>Chia sẻ link giới thiệu để khách đặt lịch đầu tiên.</p></div>';
  }
  return (
    '<div class="table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Khách / phim trường</th><th class="hide-sm">Ngày quay</th><th>Trạng thái</th>' +
      '<th class="td-right">Giá trị</th><th class="td-right">Hoa hồng</th>' +
    '</tr></thead><tbody>' +
    list
      .map((b) => {
        const p = isoParts(b.booking_date);
        return (
          `<tr data-bk="${esc(b.id)}">` +
            '<td><div class="bk-title">' + esc(b.contact_name || b.package_name || 'Khách') + '</div>' +
              `<div class="bk-sub">${esc(b.studio_name || 'Phim trường')} · ${hhmm(b.start_min)}–${hhmm(b.end_min)}</div></td>` +
            `<td class="hide-sm">${esc(p.dm)}/${esc(b.booking_date.slice(0, 4))}</td>` +
            `<td>${statusBadge(b.status)}</td>` +
            `<td class="td-right">${money(b.total_price)}</td>` +
            `<td class="td-right"><b>${money(b.commission)}</b><div class="bk-sub">${esc(String(b.affiliate_rate || 0))}%</div></td>` +
          '</tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}

function referralsTable(list) {
  if (!list.length) {
    return '<div class="empty" style="padding:26px"><i class="fa-solid fa-user-group"></i><h3>Chưa có khách nào</h3><p>Khách đăng ký qua link giới thiệu của bạn sẽ hiện ở đây.</p></div>';
  }
  return (
    '<div class="table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Khách</th><th class="hide-sm">Tham gia</th><th class="td-right">Booking</th>' +
    '</tr></thead><tbody>' +
    list
      .map((r) => {
        const joined = new Date(Number(r.created_at || 0) * 1000);
        const label = isNaN(joined.getTime())
          ? '—'
          : `${String(joined.getDate()).padStart(2, '0')}/${String(joined.getMonth() + 1).padStart(2, '0')}/${joined.getFullYear()}`;
        return (
          `<tr data-user="${esc(r.id)}">` +
            `<td><div class="bk-title">${esc(r.name || 'Khách')}</div><div class="bk-sub">${esc(r.email || '')}</div></td>` +
            `<td class="hide-sm">${esc(label)}</td>` +
            `<td class="td-right">${Number(r.bookings) || 0}</td>` +
          '</tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}

export async function renderAffiliate(el) {
  el.innerHTML = '<div class="skeleton" style="height:180px;border-radius:16px"></div>';

  let data;
  try {
    data = await api('/affiliate/me');
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được dữ liệu CTV</h3><p>${esc(
        err.message
      )}</p><button class="btn" id="aff-retry" type="button">Thử lại</button></div>`;
    const retry = el.querySelector('#aff-retry');
    if (retry) retry.addEventListener('click', () => renderAffiliate(el));
    return;
  }

  const affiliate = data.affiliate || { active: 0, code: '', rate: data.defaultRate || 10 };
  const stats = data.stats || {};

  if (!affiliate.active) {
    el.innerHTML =
      '<div class="page-intro"><div><h2>CTV giới thiệu booking</h2>' +
        `<p class="muted">${esc(RATE_HINT)}</p></div></div>` +
      joinCard(data.defaultRate || 10);
    const join = el.querySelector('#aff-join');
    if (join) {
      join.addEventListener('click', async () => {
        join.disabled = true;
        try {
          await api('/affiliate/join', { method: 'POST' });
          toast('Đã kích hoạt CTV giới thiệu');
          await renderAffiliate(el);
        } catch (err) {
          toast(err.message, 'err');
          join.disabled = false;
        }
      });
    }
    return;
  }

  const link = refLink(affiliate.code);
  el.innerHTML =
    '<div class="page-intro">' +
      '<div><h2>CTV giới thiệu booking</h2>' +
        `<p class="muted">Bạn nhận <b>${esc(String(affiliate.rate))}%</b> hoa hồng cho mỗi booking của khách đăng ký qua link giới thiệu.</p></div>` +
      '<div class="intro-actions"><span class="badge green">Đang hoạt động</span></div>' +
    '</div>' +

    '<section class="card aff-link-card">' +
      '<div class="card-body">' +
        '<div class="aff-link-head"><i class="fa-solid fa-link"></i> Link giới thiệu của bạn ' +
          `<span class="badge amber">Mã ${esc(affiliate.code)}</span></div>` +
        '<div class="aff-link-row">' +
          `<input id="aff-link" readonly value="${esc(link)}" aria-label="Link giới thiệu của bạn">` +
          '<button class="btn btn-primary btn-sm" id="aff-copy" type="button"><i class="fa-solid fa-copy"></i> Sao chép</button>' +
        '</div>' +
        '<p class="muted" style="font-size:12.5px">Khách mở link này, đăng ký hoặc đăng nhập lần đầu — hệ thống tự ghi nhận cho bạn và giữ lâu dài.</p>' +
      '</div>' +
    '</section>' +

    '<div class="kpi-grid">' +
      kpi('Khách đã giới thiệu', 'fa-user-group', String(stats.referrals || 0), 'tài khoản đăng ký qua link') +
      kpi('Booking ghi nhận', 'fa-calendar-check', String(stats.bookings || 0), 'không tính booking đã huỷ') +
      kpi('Hoa hồng chờ duyệt', 'fa-hourglass-half', money(stats.commission_pending || 0), 'chờ V-HUB xác nhận') +
      kpi('Hoa hồng đã duyệt', 'fa-wallet', money(stats.commission_approved || 0), `tổng ghi nhận ${money(stats.commission_total || 0)}`) +
    '</div>' +

    '<section class="card" style="margin-top:16px"><div class="card-head"><h3>Booking từ khách bạn giới thiệu</h3>' +
      `<span class="muted">${(data.bookings || []).length} booking gần nhất</span></div>` +
      bookingsTable(data.bookings || []) + '</section>' +

    '<section class="card" style="margin-top:16px"><div class="card-head"><h3>Khách hàng bạn đã giới thiệu</h3>' +
      `<span class="muted">${(data.referrals || []).length} tài khoản</span></div>` +
      referralsTable(data.referrals || []) + '</section>';

  const copyBtn = el.querySelector('#aff-copy');
  if (copyBtn)
    copyBtn.addEventListener('click', async () => {
      const ok = await copyToClipboard(link);
      toast(ok ? 'Đã sao chép link giới thiệu' : 'Không sao chép được — hãy chọn link và copy tay', ok ? 'ok' : 'err');
    });
}

/* ---------------- quản trị: danh sách CTV ---------------- */

export async function renderAffiliates(el) {
  el.innerHTML = '<div class="skeleton" style="height:220px;border-radius:16px"></div>';
  const isAdmin = hasCap('users.manage');

  let data;
  try {
    data = await api('/affiliates');
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được danh sách CTV</h3><p>${esc(
        err.message
      )}</p></div>`;
    return;
  }

  const list = data.affiliates || [];
  const me = currentUser();
  const totalApproved = list.reduce((sum, a) => sum + (Number(a.approved) || 0), 0);
  const totalPending = list.reduce((sum, a) => sum + (Number(a.pending) || 0), 0);
  const totalReferrals = list.reduce((sum, a) => sum + (Number(a.referrals) || 0), 0);

  const rateEditor = isAdmin
    ? '<div class="aff-default-rate">' +
        '<label for="aff-default">Tỷ lệ mặc định</label>' +
        `<input type="number" id="aff-default" min="0" max="100" step="0.5" value="${esc(String(data.defaultRate || 10))}">` +
        '<button class="btn btn-sm" id="aff-default-save" type="button"><i class="fa-solid fa-floppy-disk"></i> Lưu</button>' +
        '<span class="muted" style="font-size:12px">Áp dụng cho CTV mới</span>' +
      '</div>'
    : `<span class="badge amber">Tỷ lệ mặc định ${esc(String(data.defaultRate || 10))}%</span>`;

  el.innerHTML =
    '<div class="page-intro">' +
      '<div><h2>Cộng tác viên giới thiệu</h2>' +
        '<p class="muted">Mỗi khách đăng ký qua link của CTV được ghi nhận lâu dài. Hoa hồng chốt theo tỷ lệ tại thời điểm khách đặt lịch.</p></div>' +
      `<div class="intro-actions">${rateEditor}</div>` +
    '</div>' +

    '<div class="kpi-grid">' +
      kpi('Cộng tác viên', 'fa-user-tie', String(list.length), 'đang hoạt động') +
      kpi('Khách được giới thiệu', 'fa-user-group', String(totalReferrals), 'tổng tài khoản qua link') +
      kpi('Hoa hồng đã duyệt', 'fa-wallet', money(totalApproved), 'đã phát sinh doanh thu') +
      kpi('Hoa hồng chờ duyệt', 'fa-hourglass-half', money(totalPending), 'booking chưa xác nhận') +
    '</div>' +

    '<div class="card" style="margin-top:16px"><div class="card-head"><h3>Danh sách CTV</h3>' +
      `<span class="muted">${list.length} người</span></div>` +
      (list.length
        ? '<div class="table-wrap"><table class="tbl"><thead><tr>' +
            '<th>Cộng tác viên</th><th class="hide-sm">Mã</th><th>Tỷ lệ</th>' +
            '<th class="td-right hide-sm">Khách</th><th class="td-right hide-sm">Booking</th>' +
            '<th class="td-right">Chờ duyệt</th><th class="td-right">Đã duyệt</th>' +
          '</tr></thead><tbody>' +
          list
            .map(
              (a) =>
                `<tr data-aff="${esc(a.id)}">` +
                  `<td><div class="bk-title">${esc(a.name || a.email)}${a.id === (me && me.id) ? ' <span class="badge gray">bạn</span>' : ''}</div>` +
                    `<div class="bk-sub">${esc(a.email)}</div></td>` +
                  `<td class="hide-sm"><span class="badge amber">${esc(a.code)}</span></td>` +
                  '<td>' +
                    (isAdmin
                      ? `<input type="number" class="rate-input" data-rate-for="${esc(a.id)}" min="0" max="100" step="0.5" value="${esc(
                          String(a.rate || 0)
                        )}" aria-label="Tỷ lệ hoa hồng của ${esc(a.name || a.email)}">`
                      : `${esc(String(a.rate || 0))}%`) +
                  '</td>' +
                  `<td class="td-right hide-sm">${Number(a.referrals) || 0}</td>` +
                  `<td class="td-right hide-sm">${Number(a.bookings) || 0}</td>` +
                  `<td class="td-right">${money(a.pending)}</td>` +
                  `<td class="td-right"><b>${money(a.approved)}</b></td>` +
                '</tr>'
            )
            .join('') +
          '</tbody></table></div>'
        : '<div class="empty" style="padding:30px"><i class="fa-solid fa-user-tie"></i><h3>Chưa có cộng tác viên</h3>' +
          '<p>Khách đăng ký làm CTV qua popup giới thiệu hoặc màn "CTV giới thiệu" sẽ xuất hiện tại đây.</p></div>') +
    '</div>' +
    '<p class="muted" style="font-size:12.5px;margin-top:10px">Đổi tỷ lệ chỉ áp dụng cho booking mới; booking đã có giữ nguyên tỷ lệ tại thời điểm đặt.</p>';

  const defaultInput = el.querySelector('#aff-default');
  const defaultSave = el.querySelector('#aff-default-save');
  if (defaultSave && defaultInput)
    defaultSave.addEventListener('click', async () => {
      defaultSave.disabled = true;
      try {
        await api('/affiliates', { method: 'PUT', body: { rate: Number(defaultInput.value) } });
        toast('Đã lưu tỷ lệ mặc định');
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        defaultSave.disabled = false;
      }
    });

  el.querySelectorAll('[data-rate-for]').forEach((input) =>
    input.addEventListener('change', async () => {
      const id = input.dataset.rateFor;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        toast('Tỷ lệ phải từ 0 đến 100', 'err');
        return;
      }
      input.disabled = true;
      try {
        await api('/affiliates/' + id, { method: 'PUT', body: { rate: value } });
        toast('Đã cập nhật tỷ lệ hoa hồng');
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        input.disabled = false;
      }
    })
  );
}
