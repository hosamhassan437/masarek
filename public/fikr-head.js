/* زرار فكر العائم: بيتسحب بسلاسة على أي صفحة.
 *
 * الفكرة: الزرار الأصلي زجاج/بلور — سحبه على صفحة مليانة كروت blur بيعمل تقطيع على الموبايل.
 * فالسحب بيحصل على «شبح»: دايرة صلبة 52px مفيهاش أي فلتر ولا ظل ولا زجاج، بتتحرك بـtransform
 * على الـcompositor بس. الزرار الأصلي بيتخبى وقت السحب وبيظهر في المكان الجديد بعد الرفع.
 *
 * قواعد الأداء: قراءة DOM واحدة عند pointerdown، صفر قراءة في pointermove، صفر كلاس على body.
 */
(function () {
  if (window.__fikrHeadInit) return;
  var fab = document.getElementById('fikr-fab');
  if (!fab) return;
  window.__fikrHeadInit = true;
  try { if (fab.parentNode && fab.parentNode !== document.body) document.body.appendChild(fab); } catch (e) {}

  var KEY = 'fikr.pos.v3';
  var M = 8;            // هامش من حواف الشاشة
  var SIZE = 52;        // مقاس الزرار على الموبايل
  var pos = { x: 0, y: 0 };
  var ghost = null;
  var dragging = false, moved = false, pid = null;
  var startX = 0, startY = 0, baseX = 0, baseY = 0, W = 0, H = 0;

  /* clientWidth/clientHeight بيستثنوا السكرول بار — أدق من innerWidth على الموبايل */
  function vw() { return document.documentElement.clientWidth || window.innerWidth; }
  function vh() { return document.documentElement.clientHeight || window.innerHeight; }

  function clamp(x, y) {
    var maxX = Math.max(M, vw() - SIZE - M);
    var maxY = Math.max(M, vh() - SIZE - M);
    return { x: Math.min(Math.max(M, x), maxX), y: Math.min(Math.max(M, y), maxY) };
  }

  /* الزرار بيتثبّت بإحداثيات مطلقة من أعلى-يسار (inline + important عشان تغلب أي قاعدة) */
  function applyFab(x, y) {
    fab.style.setProperty('left', Math.round(x) + 'px', 'important');
    fab.style.setProperty('top', Math.round(y) + 'px', 'important');
    fab.style.setProperty('right', 'auto', 'important');
    fab.style.setProperty('bottom', 'auto', 'important');
    fab.style.setProperty('inset-block-end', 'auto', 'important');
    fab.style.setProperty('inset-inline-start', 'auto', 'important');
  }

  function makeGhost() {
    if (ghost) return ghost;
    ghost = document.createElement('div');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = 'position:fixed;left:0;top:0;width:' + SIZE + 'px;height:' + SIZE + 'px;' +
      'border-radius:50%;background:linear-gradient(150deg,#4f8ac4,#17405f);' +
      'border:1px solid rgba(255,255,255,.3);box-shadow:none;pointer-events:none;z-index:120;' +
      'display:none;will-change:transform;contain:strict;transform:translate3d(0,0,0)';
    document.body.appendChild(ghost);
    return ghost;
  }

  /* استرجاع المكان المحفوظ (أو مكان الزرار الحالي) */
  (function init() {
    var r = fab.getBoundingClientRect();
    pos = { x: r.left, y: r.top };
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') pos = clamp(saved.x, saved.y);
    } catch (e) {}
    var c = clamp(pos.x, pos.y);
    pos = c;
    applyFab(pos.x, pos.y);
  })();

  function down(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var r = fab.getBoundingClientRect();       // القراءة الوحيدة
    baseX = pos.x = r.left; baseY = pos.y = r.top;
    startX = e.clientX; startY = e.clientY;
    W = vw(); H = vh();
    dragging = true; moved = false; pid = e.pointerId;
    var g = makeGhost();
    g.style.transition = 'none';
    g.style.transform = 'translate3d(' + Math.round(r.left) + 'px,' + Math.round(r.top) + 'px,0)';
    g.style.display = 'block';
    fab.style.visibility = 'hidden';
    if (fab.setPointerCapture && pid != null) { try { fab.setPointerCapture(pid); } catch (err) {} }
    if (e.cancelable) e.preventDefault();
  }

  function move(e) {
    if (!dragging || !ghost) return;
    var dx = e.clientX - startX, dy = e.clientY - startY;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    moved = true;
    var maxX = Math.max(M, W - SIZE - M);
    var maxY = Math.max(M, H - SIZE - M);
    var x = Math.min(Math.max(M, baseX + dx), maxX);
    var y = Math.min(Math.max(M, baseY + dy), maxY);
    pos.x = x; pos.y = y;
    ghost.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    if (e.cancelable) e.preventDefault();
  }

  function up() {
    if (!dragging) return;
    dragging = false;
    if (!ghost) return;
    if (!moved) {                       // ضغطة عادية: الزرار زي ما هو
      ghost.style.display = 'none';
      fab.style.visibility = '';
      return;
    }
    var maxX = Math.max(M, W - SIZE - M);
    var tx = (pos.x < (M + maxX) / 2) ? M : maxX;   // لزق لأقرب حافة
    ghost.style.transition = 'transform 180ms cubic-bezier(0.22,0.7,0.3,1)';
    ghost.style.transform = 'translate3d(' + Math.round(tx) + 'px,' + Math.round(pos.y) + 'px,0)';
    pos.x = tx;
    try { localStorage.setItem(KEY, JSON.stringify({ x: pos.x, y: pos.y })); } catch (e) {}
    setTimeout(function () {
      if (ghost) { ghost.style.display = 'none'; ghost.style.transition = 'none'; }
      fab.style.visibility = '';
      applyFab(pos.x, pos.y);
    }, 190);
  }

  fab.addEventListener('pointerdown', down, { passive: true });
  fab.addEventListener('pointermove', move, { passive: false });
  fab.addEventListener('pointerup', up);
  fab.addEventListener('pointercancel', up);
  fab.addEventListener('contextmenu', function (e) { if (dragging || moved) e.preventDefault(); });
  fab.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);

  window.addEventListener('resize', function () {
    var c = clamp(pos.x, pos.y);
    pos = c;
    applyFab(pos.x, pos.y);
  });

  /* سحب اللوحة لتحت للإغلاق + القفل بضغطة برّه */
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

    document.addEventListener('pointerdown', function (e) {
      if (panel.hasAttribute('hidden')) return;
      if (panel.contains(e.target) || fab.contains(e.target)) return;
      var c = document.getElementById('fikr-close');
      if (c) c.click();
    }, true);
  }
})();
