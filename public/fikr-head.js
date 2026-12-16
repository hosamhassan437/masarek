/* زرار فكر العائم: chat head قابل للسحب بسلاسة على الموبايل، بيفضل في مكانه، ويفتح لوحة شات صغيرة.
 *
 * مبادئ الأداء (عشان مفيش لاج أثناء السحب):
 * - مفيش أي layout read جوه pointermove (مفيش offsetWidth ولا getBoundingClientRect).
 *   كل الأبعاد بتتقاس مرة واحدة عند pointerdown.
 * - الكتابة على الشاشة بتتم بـ transform: translate3d بس (compositor-only).
 * - مفيش transition أثناء السحب، ولا rAF loop.
 */
(function () {
  if (window.__fikrHeadInit) return;   // متحصنش مرتين لو السكربت اتحمّل تاني
  var fab = document.getElementById('fikr-fab');
  if (!fab) return;
  window.__fikrHeadInit = true;
  /* نتأكد إن الزرار ابن مباشر لـbody: لو فيه أب عنده transform/filter الـposition:fixed
     بيتحسب عليه ويبقى كل فريم بيعيد رسم الأب كله */
  try { if (fab.parentNode && fab.parentNode !== document.body) document.body.appendChild(fab); } catch (e) {}
  var KEY = 'fikr.pos.v2';   // v2: إحداثيات مطلقة من أعلى-يسار الشاشة
  var M = 8;                 // هامش من حواف الشاشة
  var TOP_SAFE = 66;         // مساحة الهيدر
  var BOT_SAFE = 78;         // مساحة الشريط السفلي
  var pos = { x: 0, y: 0 };
  var off = { x: 0, y: 0 };
  var dims = null;           // أبعاد مقاسة عند بداية اللمس
  var dragging = false, moved = false, startX = 0, startY = 0, baseX = 0, baseY = 0, pid = null;

  function measureOff() {
    var prev = fab.style.transform;
    fab.style.transform = 'translate3d(0px,0px,0px)';
    var r = fab.getBoundingClientRect();
    fab.style.transform = prev;
    off = { x: r.left, y: r.top };
  }

  function bounds() {
    var W = window.innerWidth, H = window.innerHeight, s = fab.offsetWidth || 52;
    return {
      minX: M,
      maxX: Math.max(M, W - s - M),
      minY: TOP_SAFE,
      maxY: Math.max(TOP_SAFE, H - s - BOT_SAFE)
    };
  }

  function paint(x, y) {
    fab.style.transform = 'translate3d(' + Math.round(x - off.x) + 'px,' + Math.round(y - off.y) + 'px,0)';
  }

  function clampPos() {
    var b = bounds();
    pos.x = Math.max(b.minX, Math.min(b.maxX, pos.x));
    pos.y = Math.max(b.minY, Math.min(b.maxY, pos.y));
  }

  measureOff();
  var b0 = bounds();
  pos = { x: b0.maxX, y: b0.maxY };   // افتراضي: تحت على اليمين
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') { pos.x = saved.x; pos.y = saved.y; }
  } catch (e) {}
  clampPos();
  paint(pos.x, pos.y);

  function save() { try { localStorage.setItem(KEY, JSON.stringify(pos)); } catch (e) {} }

  /* بداية اللمس: كل القياسات هنا مرة واحدة بس */
  function down(e) {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true; moved = false; pid = e.pointerId;
    startX = e.clientX; startY = e.clientY;
    baseX = pos.x; baseY = pos.y;
    dims = {
      size: fab.offsetWidth || 52,
      W: window.innerWidth,
      H: window.innerHeight
    };
    fab.style.transition = 'none';
    fab.style.willChange = 'transform';
    if (fab.setPointerCapture && pid != null) { try { fab.setPointerCapture(pid); } catch (err) {} }
  }

  /* الحركة: كتابة transform بس، مفيش أي قراءة من الـDOM */
  function move(e) {
    if (!dragging || !dims) return;
    var dx = e.clientX - startX;
    var dy = e.clientY - startY;
    if (!moved) {
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      fab.classList.add('is-dragging');   // شيل الـblur طول السحب بس
    }
    var x = baseX + dx;
    var y = baseY + dy;
    var maxX = Math.max(M, dims.W - dims.size - M);
    var maxY = Math.max(TOP_SAFE, dims.H - dims.size - BOT_SAFE);
    if (x < M) x = M; else if (x > maxX) x = maxX;
    if (y < TOP_SAFE) y = TOP_SAFE; else if (y > maxY) y = maxY;
    pos.x = x; pos.y = y;
    paint(x, y);
    if (e.cancelable) e.preventDefault();
  }

  function up() {
    if (!dragging) return;
    dragging = false;
    fab.style.willChange = '';
    fab.classList.remove('is-dragging');
    if (moved) {
      var maxX = Math.max(M, (dims ? dims.W : window.innerWidth) - (dims ? dims.size : 52) - M);
      var minX = M;
      fab.style.transition = 'transform 200ms cubic-bezier(0.22,0.7,0.3,1)';
      pos.x = (pos.x < (minX + maxX) / 2) ? minX : maxX;
      paint(pos.x, pos.y);
      save();
      setTimeout(function () { fab.style.transition = ''; }, 220);
    }
    dims = null;
  }

  fab.addEventListener('pointerdown', down, { passive: true });
  fab.addEventListener('pointermove', move, { passive: false });
  fab.addEventListener('pointerup', up);
  fab.addEventListener('pointercancel', up);
  /* منع قائمة الضغط الطويل أثناء السحب */
  fab.addEventListener('contextmenu', function (e) { if (dragging || moved) e.preventDefault(); });
  /* لو الحركة عدت حد صغير، الضغطة متتحسبش click (ميفتحش اللوحة بالغلط) */
  fab.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
  window.addEventListener('resize', function () { measureOff(); clampPos(); paint(pos.x, pos.y); });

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

    /* قفل بضغطة بره اللوحة */
    document.addEventListener('pointerdown', function (e) {
      if (panel.hasAttribute('hidden')) return;
      if (panel.contains(e.target) || fab.contains(e.target)) return;
      var c = document.getElementById('fikr-close');
      if (c) c.click();
    }, true);
  }
})();
