// Mã giới thiệu (affiliate) — bắt từ link ?ref=CODE rồi giữ lại trên thiết bị
// cho tới lần đăng ký / đăng nhập đầu tiên. Server mới là nơi ghi nhận thật
// (app_users.referred_by), ở đây chỉ là bộ nhớ tạm của trình duyệt.
import { api } from '../api.js';

const KEY = 'vhub_ref';
const INFO = 'vhub_ref_info';

export function normalizeCode(value) {
  const code = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length >= 4 && code.length <= 16 ? code : '';
}

function readStored(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch (_) {
    return '';
  }
}

function writeStored(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch (_) {
    /* chế độ riêng tư có thể chặn localStorage */
  }
}

/** Mã ref trong URL (hỗ trợ cả ?ref= và #/route?ref=). */
export function readRefFromUrl() {
  try {
    const direct = new URLSearchParams(location.search).get('ref');
    if (direct) return normalizeCode(direct);
    const query = (location.hash || '').split('?')[1] || '';
    return normalizeCode(new URLSearchParams(query).get('ref'));
  } catch (_) {
    return '';
  }
}

export function pendingRef() {
  return normalizeCode(readStored(KEY));
}

export function pendingRefName() {
  try {
    const info = JSON.parse(readStored(INFO) || '{}');
    return String(info && info.name ? info.name : '');
  } catch (_) {
    return '';
  }
}

export function clearRef() {
  writeStored(KEY, '');
  writeStored(INFO, '');
}

/** Gọi lúc khởi động: thấy ?ref=CODE thì nhớ lại và hỏi server xem mã có thật không. */
export async function captureRef() {
  const code = readRefFromUrl();
  if (!code) return '';
  writeStored(KEY, code);
  writeStored(INFO, '');
  try {
    const data = await api('/public/ref/' + encodeURIComponent(code));
    if (data && data.code) {
      writeStored(INFO, JSON.stringify({ code: data.code, name: data.name || '', rate: data.rate || 0 }));
    }
  } catch (_) {
    /* mã không tồn tại — server sẽ tự bỏ qua khi đăng ký */
  }
  return code;
}

/** Link giới thiệu để CTV gửi cho khách. */
export function refLink(code) {
  const origin = location.origin && location.origin !== 'null' ? location.origin : '';
  return origin + '/?ref=' + encodeURIComponent(String(code || ''));
}
