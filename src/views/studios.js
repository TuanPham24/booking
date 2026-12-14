import { api } from '../api.js';
import { esc, shortMoney } from '../lib/format.js';
import { studioPriceLabel, modeLabel, PRICE_MODES } from '../lib/pricing.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';

const KINDS = ['Bối cảnh', 'Studio', 'Ngoại cảnh', 'Phố cổ', 'Nội thất', 'Xưởng', 'Khác'];

// bảng màu gợi ý — lấy từ dải màu của logo V-HUB
const SWATCHES = ['#f2632c', '#f2523c', '#2fbf71', '#4c8dff', '#a57bff', '#0b1b4d'];

function cardHtml(s) {
  const upcoming = Number(s.upcoming) || 0;
  const dayPrice = Number(s.price_day) || 0;
  const sessionPrice = Number(s.price_session) || 0;
  const priceTag = dayPrice > 0
    ? shortMoney(dayPrice) + '/ngày'
    : sessionPrice > 0 ? shortMoney(sessionPrice) + '/buổi' : 'Liên hệ';
  const thumb = s.image_url
    ? `<img src="${esc(s.image_url)}" alt="${esc(s.name)}" loading="lazy" width="480" height="270">`
    : '<div class="thumb-fallback"><i class="fa-solid fa-clapperboard"></i></div>';
  return (
    '<article class="studio-card">' +
      `<div class="studio-thumb">${thumb}` +
        `<span class="tag">${esc(s.kind || 'Bối cảnh')}</span>` +
        `<span class="price-tag" title="${esc(studioPriceLabel(s) || 'Liên hệ')}">${esc(priceTag)}</span>` +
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
          `<span class="badge ${s.status === 'maintenance' ? 'gray' : upcoming > 0 ? 'blue' : 'green'}">${
            s.status === 'maintenance' ? 'Tạm ngưng' : upcoming > 0 ? upcoming + ' lịch sắp tới' : 'Đang trống'
          }</span>` +
          '<div class="actions">' +
            `<a class="btn btn-sm btn-icon" href="#/studio/${esc(s.id)}" title="Xem trang khách" aria-label="Xem trang khách của ${esc(s.name)}"><i class="fa-solid fa-up-right-from-square"></i></a>` +
            `<button class="btn btn-sm btn-icon" data-edit="${esc(s.id)}" type="button" aria-label="Sửa ${esc(s.name)}"><i class="fa-solid fa-pen"></i></button>` +
            `<button class="btn btn-sm btn-icon btn-danger" data-del="${esc(s.id)}" type="button" aria-label="Xoá ${esc(s.name)}"><i class="fa-solid fa-trash"></i></button>` +
          '</div>' +
        '</div>' +
      '</div>' +
    '</article>'
  );
}

function studioFormHtml(s) {
  const v = s || {};
  return (
    '<div class="field"><label for="sf-name">Tên phim trường / bối cảnh</label>' +
      `<input type="text" id="sf-name" name="name" required maxlength="120" value="${esc(v.name || '')}" placeholder="VD: Bối cảnh Sài Gòn Xưa"></div>` +
    '<div class="form-row">' +
      '<div class="field"><label for="sf-kind">Loại</label><select id="sf-kind" name="kind">' +
        KINDS.map((k) => `<option value="${esc(k)}"${(v.kind || 'Bối cảnh') === k ? ' selected' : ''}>${esc(k)}</option>`).join('') +
      '</select></div>' +
      '<div class="field"><label for="sf-mode">Cách tính giá</label><select id="sf-mode" name="price_mode">' +
        Object.keys(PRICE_MODES).map((m) => `<option value="${m}"${(v.price_mode || 'flexible') === m ? ' selected' : ''}>${esc(modeLabel(m))}</option>`).join('') +
      '</select><span class="hint">Chọn "chỉ theo ngày" nếu phim trường không bán theo buổi.</span></div>' +
    '</div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="sf-price-day">Giá thuê theo ngày (đ)</label>' +
        `<input type="number" id="sf-price-day" name="price_day" min="0" step="100000" value="${Math.round(Number(v.price_day) || 0)}"></div>` +
      '<div class="field" id="sf-session-wrap"><label for="sf-price-session">Giá thuê theo buổi (đ) · số giờ/buổi</label>' +
        `<input type="number" id="sf-price-session" name="price_session" min="0" step="100000" value="${Math.round(Number(v.price_session) || 0)}">` +
        `<input type="number" id="sf-session-hours" name="session_hours" min="1" max="24" step="1" value="${Number(v.session_hours) || 4}" aria-label="Số giờ mỗi buổi" style="margin-top:6px">` +
        '<span class="hint">Ô thứ hai là số giờ của một buổi (VD: 4).</span></div>' +
    '</div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="sf-capacity">Sức chứa (người)</label>' +
        `<input type="number" id="sf-capacity" name="capacity" min="0" step="1" value="${Number(v.capacity) || 0}"></div>` +
      '<div class="field"><label for="sf-area">Diện tích (m²)</label>' +
        `<input type="number" id="sf-area" name="area_sqm" min="0" step="1" value="${Math.round(Number(v.area_sqm) || 0)}"></div>` +
    '</div>' +
    '<div class="field"><label for="sf-address">Địa chỉ / vị trí</label>' +
      `<input type="text" id="sf-address" name="address" maxlength="200" value="${esc(v.address || '')}" placeholder="VD: Quận 7, TP.HCM"></div>` +
    '<div class="field"><label for="sf-image">Ảnh đại diện (URL)</label>' +
      '<div style="display:flex;gap:8px">' +
        `<input type="text" id="sf-image" name="image_url" maxlength="500" value="${esc(v.image_url || '')}" placeholder="https://…">` +
        '<button type="button" class="btn btn-sm" id="sf-pick" style="white-space:nowrap"><i class="fa-solid fa-image"></i> Gợi ý</button>' +
      '</div><span class="hint">Bỏ trống sẽ dùng ảnh mặc định. Bấm "Gợi ý" để lấy ảnh phù hợp.</span></div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="sf-status">Trạng thái</label><select id="sf-status" name="status">' +
        `<option value="active"${(v.status || 'active') === 'active' ? ' selected' : ''}>Đang hoạt động</option>` +
        `<option value="maintenance"${v.status === 'maintenance' ? ' selected' : ''}>Tạm ngưng</option>` +
      '</select></div>' +
      '<div class="field"><label for="sf-color">Màu nhận diện</label>' +
        `<input type="text" id="sf-color" name="color" maxlength="7" value="${esc(v.color || '#f2632c')}" placeholder="#f2632c">` +
        '<div class="swatches" id="sf-swatches" role="group" aria-label="Bảng màu gợi ý">' +
          SWATCHES.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="Chọn màu ${c}"></button>`).join('') +
        '</div></div>' +
    '</div>' +
    '<div class="field"><label for="sf-desc">Mô tả</label>' +
      `<textarea id="sf-desc" name="description" maxlength="600" placeholder="Bối cảnh có gì, phù hợp cảnh nào…">${esc(
        v.description || ''
      )}</textarea></div>`
  );
}

export async function renderStudios(el) {
  el.innerHTML =
    '<div class="toolbar">' +
      '<div class="grow"><span class="muted" id="studio-count">Đang tải…</span></div>' +
      '<button class="btn btn-primary" id="studio-add" type="button"><i class="fa-solid fa-plus"></i> Thêm phim trường</button>' +
    '</div>' +
    '<div id="studio-list"><div class="studio-grid">' +
      Array.from({ length: 3 }).map(() => '<div class="skeleton" style="height:320px;border-radius:16px"></div>').join('') +
    '</div></div>';

  const listEl = document.getElementById('studio-list');
  const countEl = document.getElementById('studio-count');
  let studios = [];

  async function load() {
    try {
      const data = await api('/studios');
      studios = data.studios || [];
      countEl.textContent = `${studios.length} phim trường · ${studios.filter((s) => s.status !== 'maintenance').length} đang hoạt động`;
      listEl.innerHTML = studios.length
        ? '<div class="studio-grid">' + studios.map(cardHtml).join('') + '</div>'
        : '<div class="empty"><i class="fa-solid fa-clapperboard"></i><h3>Chưa có phim trường</h3>' +
          '<p>Thêm bối cảnh đầu tiên để bắt đầu nhận lịch quay.</p></div>';
    } catch (err) {
      listEl.innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Không tải được dữ liệu</h3><p>${esc(
        err.message
      )}</p></div>`;
    }
  }

  function openForm(studio) {
    const modal = openModal({
      title: studio ? 'Sửa phim trường' : 'Thêm phim trường',
      subtitle: 'Thông tin hiển thị khi tạo booking',
      body: studioFormHtml(studio),
      size: 'wide',
      submitLabel: studio ? 'Lưu thay đổi' : 'Thêm phim trường',
      onSubmit: async (fd) => {
        const payload = {
          name: String(fd.get('name') || ''),
          kind: String(fd.get('kind') || ''),
          price_mode: String(fd.get('price_mode') || 'day'),
          price_day: Number(fd.get('price_day') || 0),
          price_session: Number(fd.get('price_session') || 0),
          session_hours: Number(fd.get('session_hours') || 4),
          capacity: Number(fd.get('capacity') || 0),
          area_sqm: Number(fd.get('area_sqm') || 0),
          address: String(fd.get('address') || ''),
          image_url: String(fd.get('image_url') || ''),
          status: String(fd.get('status') || 'active'),
          color: String(fd.get('color') || '#f2632c'),
          description: String(fd.get('description') || ''),
        };
        if (!payload.name.trim()) throw new Error('Vui lòng nhập tên phim trường');
        if (studio) await api('/studios/' + studio.id, { method: 'PUT', body: payload });
        else await api('/studios', { method: 'POST', body: payload });
        toast(studio ? 'Đã cập nhật phim trường' : 'Đã thêm phim trường');
        await load();
      },
    });

    // bảng màu gợi ý: bấm để gán nhanh màu nhận diện
    const colorInput = modal.form.querySelector('#sf-color');
    const swatchEls = modal.form.querySelectorAll('#sf-swatches [data-color]');
    const syncSwatch = () =>
      swatchEls.forEach((b) =>
        b.classList.toggle('on', b.dataset.color.toLowerCase() === String(colorInput.value).trim().toLowerCase())
      );
    swatchEls.forEach((b) =>
      b.addEventListener('click', () => {
        colorInput.value = b.dataset.color;
        syncSwatch();
      })
    );
    colorInput.addEventListener('input', syncSwatch);
    syncSwatch();

    // "chỉ theo ngày" thì ẩn phần giá buổi
    const modeSel = modal.form.querySelector('#sf-mode');
    const sessionWrap = modal.form.querySelector('#sf-session-wrap');
    const sessionPrice = modal.form.querySelector('#sf-price-session');
    const sessionHours = modal.form.querySelector('#sf-session-hours');
    const syncMode = () => {
      const flexible = modeSel.value === 'flexible';
      sessionWrap.style.display = flexible ? '' : 'none';
      sessionPrice.disabled = !flexible;
      sessionHours.disabled = !flexible;
    };
    modeSel.addEventListener('change', syncMode);
    syncMode();

    modal.form.querySelector('#sf-pick').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const nameInput = modal.form.querySelector('#sf-name');
      const imageInput = modal.form.querySelector('#sf-image');
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner spin"></i>';
      try {
        const q = encodeURIComponent(nameInput.value.trim() || 'film studio set');
        const res = await fetch('/__nexrall/img?q=' + q + '&n=1');
        const json = await res.json();
        const photo = json && json.photos && json.photos[0];
        if (photo) {
          imageInput.value = photo.url;
          toast('Đã lấy ảnh gợi ý', 'info');
        } else {
          toast('Chưa tìm được ảnh phù hợp', 'err');
        }
      } catch (_) {
        toast('Không lấy được ảnh, thử lại sau', 'err');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-image"></i> Gợi ý';
      }
    });
  }

  document.getElementById('studio-add').addEventListener('click', () => openForm(null));

  listEl.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const studio = studios.find((s) => s.id === editBtn.dataset.edit);
      if (studio) openForm(studio);
      return;
    }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const studio = studios.find((s) => s.id === delBtn.dataset.del);
      if (!studio) return;
      confirmDialog({
        title: 'Xoá phim trường?',
        message: `"${studio.name}" sẽ bị xoá khỏi danh sách. Chỉ xoá được khi chưa có booking nào.`,
        confirmLabel: 'Xoá',
        onConfirm: async () => {
          await api('/studios/' + studio.id, { method: 'DELETE' });
          toast('Đã xoá phim trường');
          await load();
        },
      });
      return;
    }
    const card = e.target.closest('.studio-card');
    if (card && !e.target.closest('button, a')) {
      // clicking a card body opens that studio's edit form
      const editTarget = card.querySelector('[data-edit]');
      const studio = studios.find((s) => s.id === (editTarget && editTarget.dataset.edit));
      if (studio) openForm(studio);
    }
  });

  await load();
}
