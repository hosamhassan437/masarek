// حركة الظهور عند التحميل والسكرول + تأكيد قبل الحذف.
const reveal = () => {
  const items = document.querySelectorAll('[data-reveal]');
  if (!items.length) return;
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    items.forEach((el) => el.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
  items.forEach((el) => io.observe(el));
};
document.addEventListener('DOMContentLoaded', reveal);
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.matches('[data-confirm]') && !window.confirm(form.getAttribute('data-confirm'))) event.preventDefault();
});
setTimeout(() => { document.querySelectorAll('.alert.ok').forEach((el) => { el.style.display = 'none'; }); }, 6000);
