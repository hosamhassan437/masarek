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

/* توكن المزامنة في لوحة المعلم: إظهار / إخفاء + نسخ بضغطة واحدة */
(() => {
  const el = document.getElementById('sync-token');
  if (!el) return;
  const token = el.getAttribute('data-token') || '';
  const mask = el.getAttribute('data-mask') || '••••••••';
  const revealBtn = document.getElementById('sync-token-reveal');
  const copyBtn = document.getElementById('sync-token-copy');

  const copyText = async (text) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* بيكمل على الطريقة القديمة */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) { return false; }
  };

  const show = (on) => {
    el.textContent = on ? token : mask;
    el.setAttribute('data-shown', on ? '1' : '0');
    if (revealBtn) revealBtn.textContent = on ? 'إخفاء' : 'إظهار';
  };

  const flash = (btn, ok) => {
    const old = btn.textContent;
    btn.textContent = ok ? 'اتنسخ ✓' : 'مقدرتش أنسخ';
    btn.classList.toggle('is-ok', ok);
    setTimeout(() => { btn.textContent = old; btn.classList.remove('is-ok'); }, 2200);
  };

  if (revealBtn) revealBtn.addEventListener('click', () => show(el.getAttribute('data-shown') !== '1'));
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    const ok = await copyText(token);
    if (ok) show(true);
    flash(copyBtn, ok);
  });
})();

// فتح مساعد فكر من أي عنصر عليه data-fikr-open (زي أيقونة فكر في شبكة الأقسام)
document.addEventListener('click', function (event) {
  var trigger = event.target && event.target.closest ? event.target.closest('[data-fikr-open]') : null;
  if (!trigger) return;
  event.preventDefault();
  event.stopPropagation();
  var fab = document.querySelector('.fikr-fab');
  if (!fab) { window.location.href = '/notifications'; return; }
  // نتأخر لحظة عشان مايتقفلش فورًا بسبب مستمع الإغلاق عند الضغط خارج المساعد
  setTimeout(function () { fab.click(); }, 0);
});
