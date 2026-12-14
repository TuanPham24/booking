import { api } from '../api.js';
import { esc, initials, isoParts } from '../lib/format.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { currentUser } from '../session.js';

const ROLE_TONE = { admin: 'red', director: 'purple', manager: 'blue', staff: 'green', guest: 'gray' };

function rowHtml(u, roles, meId) {
  const isMe = u.id === meId;
  return (
    `<tr data-id="${esc(u.id)}">` +
      '<td><div class="avatar-cell">' +
        `<span class="avatar">${esc(initials(u.name || u.email))}</span>` +
        `<div><div class="bk-title">${esc(u.name || '—')}${isMe ? ' <span class="badge gray" style="margin-left:6px">bạn</span>' : ''}</div>` +
        `<div class="bk-sub">${esc(u.email)}${u.phone ? ' · ' + esc(u.phone) : ''}</div></div>` +
      '</div></td>' +
      `<td class="hide-sm">${u.company ? esc(u.company) : '<span class="muted">—</span>'}</td>` +
      '<td>' +
        `<select class="role-select" data-role-for="${esc(u.id)}" aria-label="Vai trò của ${esc(u.name || u.email)}"${isMe ? ' disabled' : ''}>` +
          roles
            .map((r) => `<option value="${esc(r.key)}"${u.role === r.key ? ' selected' : ''}>${esc(r.label)}</option>`)
            .join('') +
        '</select>' +
      '</td>' +
      '<td class="td-right hide-sm">' + (Number(u.bookings) || 0) + ' booking</td>' +
      '<td class="hide-md">' + esc(isoParts(new Date((u.created_at || 0) * 1000).toISOString().slice(0, 10)).dm) + '</td>' +
      '<td class="td-right">' +
        `<button class="btn btn-sm btn-icon btn-danger" data-del-user="${esc(u.id)}" type="button" aria-label="Xoá ${esc(
          u.name || u.email
        )}"${isMe ? ' disabled' : ''}><i class="fa-solid fa-trash"></i></button>` +
      '</td>' +
    '</tr>'
  );
}

export async function renderUsers(el) {
  el.innerHTML = '<div class="skeleton" style="height:260px;border-radius:16px"></div>';
  let data;
  try {
    data = await api('/auth/users');
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được danh sách người dùng</h3><p>${esc(
        err.message
      )}</p></div>`;
    return;
  }

  const users = data.users || [];
  const roles = data.roles || [];
  const me = currentUser();
  const counts = roles.map((r) => ({ ...r, n: users.filter((u) => u.role === r.key).length }));

  el.innerHTML =
    '<div class="page-intro">' +
      '<div><h2>Người dùng &amp; phân quyền</h2>' +
      '<p class="muted">Năm vai trò: Quản trị viên, Giám đốc vận hành, Quản lý - giám sát, Nhân viên và Khách. Khách chỉ thấy trang đặt lịch và đơn của mình.</p></div>' +
    '</div>' +
    '<div class="role-legend">' +
      counts
        .map(
          (r) =>
            `<div class="role-chip"><span class="badge ${ROLE_TONE[r.key] || 'gray'}">${esc(r.label)}</span><b>${r.n}</b></div>`
        )
        .join('') +
    '</div>' +
    '<div class="card"><div class="table-wrap"><table class="tbl"><thead><tr>' +
      '<th>Người dùng</th><th class="hide-sm">Công ty</th><th>Vai trò</th>' +
      '<th class="td-right hide-sm">Đơn đã đặt</th><th class="hide-md">Tham gia</th><th></th>' +
    '</tr></thead><tbody>' +
      users.map((u) => rowHtml(u, roles, me && me.id)).join('') +
    '</tbody></table></div></div>' +
    '<p class="muted" style="font-size:12.5px;margin-top:10px">Bạn không thể tự đổi vai trò hoặc tự xoá chính mình.</p>';

  el.querySelectorAll('[data-role-for]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      const id = sel.dataset.roleFor;
      const role = sel.value;
      sel.disabled = true;
      try {
        await api('/auth/users/' + id, { method: 'PUT', body: { role } });
        toast('Đã cập nhật vai trò');
        await renderUsers(el);
      } catch (err) {
        toast(err.message, 'err');
        sel.disabled = false;
        await renderUsers(el);
      }
    })
  );

  el.querySelectorAll('[data-del-user]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const user = users.find((u) => u.id === btn.dataset.delUser);
      if (!user) return;
      confirmDialog({
        title: 'Xoá người dùng?',
        message: `Tài khoản ${user.email} sẽ bị xoá. Booking đã tạo vẫn được giữ lại trong hệ thống.`,
        confirmLabel: 'Xoá tài khoản',
        onConfirm: async () => {
          await api('/auth/users/' + user.id, { method: 'DELETE' });
          toast('Đã xoá người dùng');
          await renderUsers(el);
        },
      });
    })
  );
}
