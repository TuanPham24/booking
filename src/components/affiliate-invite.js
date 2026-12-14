// Popup mời khách trở thành CTV giới thiệu booking (nhận 10% hoa hồng).
// Hiển thị khi khách xem phim trường và ngay sau khi đăng ký / đăng nhập.
import { api } from '../api.js';
import { esc } from '../lib/format.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';
import { currentUser, loadMe } from '../session.js';
import { pendingRef, pendingRefName } from '../lib/ref.js';

const STAMP = 'vhub_aff_invite_at';
const COOLDOWN_MS = 6 * 3600 * 1000;

function readStamp() {
  try {
    return Number(localStorage.getItem(STAMP) || 0);
  } catch (_) {
    return 0;
  }
}

function stampNow() {
  try {
    localStorage.setItem(STAMP, String(Date.now()));
  } catch (_) {
    /* bỏ qua */
  }
}

/** Có nên mời người này làm CTV không. */
export function shouldInvite() {
  const user = currentUser();
  if (!user) return true; // khách chưa đăng nhập
  if (user.affiliate_active || user.affiliate_code) return false; // đã là CTV
  return user.role === 'guest'; // nội bộ V-HUB không cần mời
}

function bodyHtml(user) {
  const refCode = pendingRef();
  const refName = pendingRefName();
  const attribution = !user && refCode
    ? '<div class="aff-note"><i class="fa-solid fa-handshake-angle"></i> Bạn đến từ link giới thiệu' +
      (refName ? ` của <b>${esc(refName)}</b>` : '') +
      ' — đăng ký tài khoản để được ghi nhận.</div>'
    : '';
  return (
    '<div class="aff-invite">' +
      '<div class="aff-hero">' +
        '<span class="aff-pct">10%</span>' +
        '<div><b>Hoa hồng cho mỗi booking</b>' +
          '<span>Giới thiệu khách đặt phim trường, studio, gameshow — nhận chiết khấu trên giá trị booking.</span></div>' +
      '</div>' +
      '<ul class="aff-benefits">' +
        '<li><i class="fa-solid fa-link"></i><div><b>Link riêng cho bạn</b><span>Khách đăng ký qua link được ghi nhận vĩnh viễn cho bạn.</span></div></li>' +
        '<li><i class="fa-solid fa-chart-line"></i><div><b>Theo dõi minh bạch</b><span>Xem từng booking phát sinh và hoa hồng được duyệt.</span></div></li>' +
        '<li><i class="fa-solid fa-shield-halved"></i><div><b>Không cần vốn</b><span>Chỉ cần chia sẻ link, V-HUB lo toàn bộ vận hành.</span></div></li>' +
      '</ul>' +
      attribution +
      '<p class="muted" style="font-size:12px">Hoa hồng được ghi nhận khi booking của khách bạn giới thiệu được duyệt.</p>' +
    '</div>'
  );
}

/** Mở popup mời đăng ký CTV. */
export function showAffiliateInvite() {
  if (!shouldInvite()) return null;
  const user = currentUser();
  stampNow();

  return openModal({
    title: user ? 'Trở thành CTV giới thiệu booking' : 'Nhận 10% khi giới thiệu khách',
    subtitle: 'Chương trình cộng tác viên V-HUB',
    body: bodyHtml(user),
    submitLabel: user ? 'Đăng ký làm CTV ngay' : 'Đăng ký tài khoản',
    cancelLabel: 'Để sau',
    onSubmit: async () => {
      if (!user) {
        location.hash = '#/register?next=' + encodeURIComponent('#/affiliate');
        return;
      }
      const data = await api('/affiliate/join', { method: 'POST' });
      const code = data && data.affiliate ? data.affiliate.code : '';
      await loadMe(); // cập nhật phiên để không mời lại lần nữa
      toast(code ? 'Đã kích hoạt CTV — mã ' + code + '. Lấy link ở mục "CTV giới thiệu".' : 'Đã kích hoạt CTV');
    },
  });
}

/** Chỉ mở khi chưa mời gần đây (force = true sau khi đăng nhập/đăng ký). */
export function maybeAffiliateInvite({ force = false } = {}) {
  if (!shouldInvite()) return null;
  if (!force && readStamp() && Date.now() - readStamp() < COOLDOWN_MS) return null;
  return showAffiliateInvite();
}
