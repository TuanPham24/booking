// Phiên đăng nhập của người dùng V-HUB.
// Token chỉ là "chìa khoá" thiết bị — dữ liệu thật luôn nằm ở server (env.DB).
const KEY = 'vhub_token';

let _user = null;
let _caps = [];

export function token() {
  try {
    return localStorage.getItem(KEY) || '';
  } catch (_) {
    return '';
  }
}

export function setSession(nextToken, user, caps) {
  try {
    if (nextToken) localStorage.setItem(KEY, nextToken);
  } catch (_) {
    /* chế độ riêng tư có thể chặn localStorage */
  }
  _user = user || null;
  _caps = Array.isArray(caps) ? caps : [];
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch (_) {
    /* bỏ qua */
  }
  _user = null;
  _caps = [];
}

export function currentUser() {
  return _user;
}

export function isLoggedIn() {
  return !!_user;
}

export function hasCap(cap) {
  return _caps.includes(cap);
}

export function isStaff() {
  return !!_user && _user.role !== 'guest';
}

export function roleLabel(role) {
  return (
    {
      admin: 'Quản trị viên',
      director: 'Giám đốc vận hành',
      manager: 'Quản lý - giám sát',
      staff: 'Nhân viên',
      guest: 'Khách',
    }[role || (_user && _user.role)] || 'Khách'
  );
}

/** Đọc lại thông tin người dùng từ server (nguồn xác thực là token đã ký). */
export async function loadMe() {
  if (!token()) {
    _user = null;
    _caps = [];
    return null;
  }
  try {
    const res = await fetch('/api/auth/me', { headers: { Authorization: 'Bearer ' + token() } });
    if (!res.ok) throw new Error('me failed');
    const data = await res.json();
    _user = data.user || null;
    _caps = data.caps || [];
    if (!data.user) clearSession();
  } catch (_) {
    _user = null;
    _caps = [];
  }
  return _user;
}

export function logout() {
  clearSession();
  location.hash = '#/home';
}
