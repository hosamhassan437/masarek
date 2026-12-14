// سلوكيات صغيرة: تأكيد قبل الحذف، وإخفاء التنبيهات بعد شوية.
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.matches('[data-confirm]')) {
    if (!window.confirm(form.getAttribute('data-confirm'))) event.preventDefault();
  }
});
setTimeout(() => {
  document.querySelectorAll('.alert.ok').forEach((el) => { el.style.display = 'none'; });
}, 6000);
