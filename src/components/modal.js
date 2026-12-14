import { esc } from '../lib/format.js';

let escHandler = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.style.overflow = '';
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
}

/**
 * Opens a modal dialog.
 * onSubmit(form) is awaited; throw to show an inline error, return false to keep the modal open.
 */
export function openModal(opts) {
  closeModal();
  const {
    title,
    subtitle = '',
    body = '',
    size = '',
    submitLabel = 'Lưu',
    cancelLabel = 'Đóng',
    onSubmit = null,
    footerExtra = '',
  } = opts;

  const root = document.getElementById('modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML =
    `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
      '<div class="modal-head">' +
        `<div><h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>` +
        '<button class="modal-close" type="button" data-close aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>' +
      '</div>' +
      '<form id="modal-form" novalidate>' +
        `<div class="modal-body">${body}</div>` +
        `<div class="modal-error" id="modal-error"></div>` +
        '<div class="modal-foot">' +
          `<div class="spacer"></div>${footerExtra}` +
          `<button type="button" class="btn btn-ghost" data-close>${esc(cancelLabel)}</button>` +
          (onSubmit ? `<button type="submit" class="btn btn-primary" id="modal-submit">${esc(submitLabel)}</button>` : '') +
        '</div>' +
      '</form>' +
    '</div>';

  root.appendChild(wrap);
  document.body.style.overflow = 'hidden';

  const form = wrap.querySelector('#modal-form');
  const errorBox = wrap.querySelector('#modal-error');
  const submitBtn = wrap.querySelector('#modal-submit');

  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeModal();
    const target = e.target.closest('[data-close]');
    if (target) closeModal();
  });

  escHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', escHandler);

  const showError = (msg) => {
    errorBox.textContent = msg;
    errorBox.classList.add('show');
  };

  if (onSubmit) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!submitBtn || submitBtn.disabled) return;
      const original = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner spin"></i> Đang lưu...';
      errorBox.classList.remove('show');
      try {
        const result = await onSubmit(new FormData(form));
        if (result !== false) closeModal();
      } catch (err) {
        showError(err && err.message ? err.message : 'Có lỗi xảy ra, vui lòng thử lại');
      } finally {
        if (submitBtn.isConnected) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = original;
        }
      }
    });
  }

  const firstInput = wrap.querySelector('input:not([type="hidden"]), select, textarea');
  if (firstInput && window.innerWidth > 700) setTimeout(() => firstInput.focus(), 60);

  return { el: wrap, form, close: closeModal, showError };
}

export function confirmDialog({ title, message, confirmLabel = 'Xoá', danger = true, onConfirm }) {
  const modal = openModal({
    title,
    body: `<p style="color:var(--muted);font-size:14px;line-height:1.6">${esc(message)}</p>`,
    submitLabel: confirmLabel,
    cancelLabel: 'Không',
    onSubmit: async () => {
      await onConfirm();
    },
  });
  if (danger) {
    const btn = modal.el.querySelector('#modal-submit');
    if (btn) {
      btn.classList.remove('btn-primary');
      btn.classList.add('btn-danger');
    }
  }
  return modal;
}
