/* زرار فكر العائم + لوحة فكر.
 *
 * الزرار بقى ثابت في مكانه (position: fixed) ومش بيتسحب — ده طلب حسام بعد ما السحب
 * بقى تقيل على الموبايل في الصفحات اللي فيها محتوى كتير. زرار ثابت = صفر حركة = صفر تقطيع.
 * اللي فاضل: فتح/قفل اللوحة، وسحب اللوحة نفسها لتحت للإغلاق، وقفلها بضغطة برّه.
 */
(function () {
  if (window.__fikrHeadInit) return;   // متتحمّلش مرتين
  var fab = document.getElementById('fikr-fab');
  if (!fab) return;
  window.__fikrHeadInit = true;

  /* نتأكد إن الزرار ابن مباشر لـbody (لو فيه أب بـtransform/filter الـfixed بيتحسب عليه) */
  try { if (fab.parentNode && fab.parentNode !== document.body) document.body.appendChild(fab); } catch (e) {}

  /* تنظيف مرة واحدة: أي مكان محفوظ من النسخة اللي كانت بتتسحب، ونرجّعه لمكانه الأساسي */
  try {
    localStorage.removeItem('fikr.pos.v2');
    fab.style.transform = '';
    fab.classList.remove('is-dragging');
  } catch (e) {}

  /* سحب اللوحة لتحت للإغلاق (موبايل) */
  var panel = document.getElementById('fikr');
  if (panel) {
    var head = panel.querySelector('.fikr-head');
    var pStart = 0, pMoved = false, pActive = false;
    head && head.addEventListener('pointerdown', function (e) {
      if (window.innerWidth >= 720) return;
      if (e.target.closest('button, a')) return;
      pActive = true; pMoved = false; pStart = e.clientY;
      panel.style.transition = 'none';
    });
    head && head.addEventListener('pointermove', function (e) {
      if (!pActive) return;
      var dy = e.clientY - pStart;
      if (!pMoved && Math.abs(dy) < 6) return;
      pMoved = true;
      if (dy > 0) panel.style.transform = 'translateY(' + dy + 'px)';
    });
    function end() {
      if (!pActive) return;
      pActive = false;
      panel.style.transition = '';
      var dy = parseFloat((panel.style.transform || '').replace(/[^0-9.-]/g, '')) || 0;
      panel.style.transform = '';
      if (dy > 90) { var c = document.getElementById('fikr-close'); if (c) c.click(); }
    }
    head && head.addEventListener('pointerup', end);
    head && head.addEventListener('pointercancel', end);

    /* قفل بضغطة برّه اللوحة */
    document.addEventListener('pointerdown', function (e) {
      if (panel.hasAttribute('hidden')) return;
      if (panel.contains(e.target) || fab.contains(e.target)) return;
      var c = document.getElementById('fikr-close');
      if (c) c.click();
    }, true);
  }
})();
