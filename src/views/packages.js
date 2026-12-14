import { api } from '../api.js';
import { esc, money, hhmm, timeToMin } from '../lib/format.js';
import { PACKAGE_KINDS, PROVIDERS, priceLabel, nightLabel } from '../lib/pricing.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';

function formHtml(p) {
  const v = p || {};
  const from = hhmm(Number(v.night_from_min) || 1320);
  return (
    '<div class="form-row">' +
      '<div class="field"><label for="pf-name">Tên gói dịch vụ</label>' +
        `<input type="text" id="pf-name" name="name" maxlength="160" required value="${esc(v.name || '')}" placeholder="VD: Quay phim truyền hình — theo ngày"></div>` +
      '<div class="field"><label for="pf-provider">Đơn vị cung cấp</label>' +
        '<select id="pf-provider" name="provider">' +
          PROVIDERS.map((x) => `<option value="${esc(x)}"${(v.provider || 'V-HUB') === x ? ' selected' : ''}>${esc(x)}</option>`).join('') +
        '</select></div>' +
    '</div>' +
    '<div class="field"><label for="pf-kind">Nhóm dịch vụ</label>' +
      '<select id="pf-kind" name="kind">' +
        Object.keys(PACKAGE_KINDS)
          .map((k) => `<option value="${k}"${(v.kind || 'tv') === k ? ' selected' : ''}>${esc(PACKAGE_KINDS[k])}</option>`)
          .join('') +
      '</select></div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="pf-day">Giá theo ngày (đ)</label>' +
        `<input type="number" id="pf-day" name="price_day" min="0" step="100000" value="${Math.round(Number(v.price_day) || 0)}">` +
        '<span class="hint">Để 0 nếu không bán theo ngày.</span></div>' +
      '<div class="field"><label for="pf-session">Giá theo buổi (đ)</label>' +
        `<input type="number" id="pf-session" name="price_session" min="0" step="100000" value="${Math.round(Number(v.price_session) || 0)}">` +
        '<span class="hint">Để 0 nếu không bán theo buổi.</span></div>' +
    '</div>' +
    '<div class="form-row-3">' +
      '<div class="field"><label for="pf-hours">Số giờ / buổi</label>' +
        `<input type="number" id="pf-hours" name="session_hours" min="1" max="24" step="0.5" value="${Number(v.session_hours) || 4}"></div>` +
      '<div class="field"><label for="pf-nightfrom">Phụ thu từ giờ</label>' +
        `<input type="time" id="pf-nightfrom" name="night_from" step="900" value="${esc(from)}"></div>` +
      '<div class="field"><label for="pf-nightfee">Phụ thu / giờ (đ)</label>' +
        `<input type="number" id="pf-nightfee" name="night_fee_per_hour" min="0" step="50000" value="${Math.round(
          Number(v.night_fee_per_hour) || 0
        )}"></div>` +
    '</div>' +
    '<div class="field"><label for="pf-desc">Mô tả hiển thị cho khách</label>' +
      `<textarea id="pf-desc" name="description" maxlength="500" placeholder="Quyền lợi, thiết bị đi kèm, lưu ý…">${esc(
        v.description || ''
      )}</textarea></div>` +
    '<div class="field"><label for="pf-active">Trạng thái bán</label>' +
      '<select id="pf-active" name="active">' +
        `<option value="1"${v.active === 0 ? '' : ' selected'}>Đang bán</option>` +
        `<option value="0"${v.active === 0 ? ' selected' : ''}>Ngừng bán</option>` +
      '</select></div>'
  );
}

function readForm(fd) {
  return {
    name: String(fd.get('name') || '').trim(),
    kind: String(fd.get('kind') || 'tv'),
    provider: String(fd.get('provider') || 'V-HUB'),
    price_day: Number(fd.get('price_day') || 0),
    price_session: Number(fd.get('price_session') || 0),
    night_from_min: timeToMin(fd.get('night_from')) == null ? 1320 : timeToMin(fd.get('night_from')),
    night_fee_per_hour: Number(fd.get('night_fee_per_hour') || 0),
    session_hours: Number(fd.get('session_hours') || 4),
    description: String(fd.get('description') || '').trim(),
    active: String(fd.get('active')) === '1' ? 1 : 0,
  };
}

function rowHtml(p) {
  return (
    `<tr data-id="${esc(p.id)}">` +
      '<td>' +
        `<div class="bk-title">${esc(p.name)}</div>` +
        `<div class="bk-sub">${esc(p.provider || 'V-HUB')} · ${esc(PACKAGE_KINDS[p.kind] || p.kind)}</div>` +
      '</td>' +
      `<td class="hide-sm">${esc(priceLabel(p) || '—')}</td>` +
      `<td class="hide-md">${esc(nightLabel(p) || '—')}</td>` +
      `<td>${Number(p.active) === 1 ? '<span class="badge green">Đang bán</span>' : '<span class="badge gray">Ngừng bán</span>'}</td>` +
      '<td class="td-right"><div class="row-actions">' +
        `<button class="btn btn-sm btn-icon" data-edit="${esc(p.id)}" type="button" aria-label="Sửa ${esc(p.name)}"><i class="fa-solid fa-pen"></i></button>` +
        `<button class="btn btn-sm btn-icon btn-danger" data-del="${esc(p.id)}" type="button" aria-label="Xoá ${esc(p.name)}"><i class="fa-solid fa-trash"></i></button>` +
      '</div></td>' +
    '</tr>'
  );
}

export async function renderPackages(el) {
  el.innerHTML = '<div class="skeleton" style="height:260px;border-radius:16px"></div>';
  let packages = [];
  try {
    const data = await api('/packages');
    packages = data.packages || [];
  } catch (err) {
    el.innerHTML =
      `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được gói dịch vụ</h3><p>${esc(
        err.message
      )}</p></div>`;
    return;
  }

  function paint() {
    el.innerHTML =
      '<div class="page-intro">' +
        '<div><h2>Sản phẩm booking</h2><p class="muted">Giá theo ngày / theo buổi và phụ thu khung giờ đêm (sau 22h00) áp dụng cho mọi booking của khách.</p></div>' +
        '<div class="intro-actions"><button class="btn btn-primary" id="pkg-add" type="button"><i class="fa-solid fa-plus"></i> Thêm gói</button></div>' +
      '</div>' +
      (packages.length
        ? '<div class="card"><div class="table-wrap"><table class="tbl"><thead><tr>' +
          '<th>Gói dịch vụ</th><th class="hide-sm">Giá</th><th class="hide-md">Phụ thu đêm</th><th>Trạng thái</th><th></th>' +
          '</tr></thead><tbody>' + packages.map(rowHtml).join('') + '</tbody></table></div></div>'
        : '<div class="empty"><i class="fa-solid fa-box-open"></i><h3>Chưa có gói dịch vụ</h3><p>Thêm gói đầu tiên để khách có thể chọn khi đặt lịch.</p></div>');
    el.querySelector('#pkg-add').addEventListener('click', () => openForm(null));
  }

  function openForm(pkg) {
    openModal({
      title: pkg ? 'Sửa gói dịch vụ' : 'Thêm gói dịch vụ',
      subtitle: 'Giá và phụ thu hiển thị cho khách khi đặt lịch',
      body: formHtml(pkg),
      size: 'wide',
      submitLabel: pkg ? 'Lưu thay đổi' : 'Thêm gói',
      onSubmit: async (fd) => {
        const payload = readForm(fd);
        if (!payload.name) throw new Error('Vui lòng nhập tên gói');
        if (!payload.price_day && !payload.price_session) {
          throw new Error('Cần nhập ít nhất một mức giá (theo ngày hoặc theo buổi)');
        }
        if (pkg) await api('/packages/' + pkg.id, { method: 'PUT', body: payload });
        else await api('/packages', { method: 'POST', body: payload });
        toast(pkg ? 'Đã cập nhật gói dịch vụ' : 'Đã thêm gói dịch vụ');
        await renderPackages(el);
      },
    });
  }

  el.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const pkg = packages.find((p) => p.id === editBtn.dataset.edit);
      if (pkg) openForm(pkg);
      return;
    }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const pkg = packages.find((p) => p.id === delBtn.dataset.del);
      if (!pkg) return;
      confirmDialog({
        title: 'Xoá gói dịch vụ?',
        message: `"${pkg.name}" sẽ bị xoá khỏi bảng giá. Chỉ xoá được khi chưa có booking nào dùng gói này.`,
        confirmLabel: 'Xoá',
        onConfirm: async () => {
          await api('/packages/' + pkg.id, { method: 'DELETE' });
          toast('Đã xoá gói dịch vụ');
          await renderPackages(el);
        },
      });
    }
  });

  paint();
}

export { money };
