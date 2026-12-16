/* زرار فكر العائم: chat head قابل للسحب، بيفضل في مكانه، ويفتح لوحة شات صغيرة. */
(function () {
  var fab = document.getElementById('fikr-fab');
  if (!fab) return;
  var KEY = 'fikr.pos.v2';   // v2: إحداثيات مطلقة من أعلى-يسار الشاشة
  var M = 8;                 // هامش من حواف الشاشة
  var TOP_SAFE = 66;         // مساحة الهيدر
  var BOT_SAFE = 78;         // مساحة الشريط السفلي
  var pos = null;
  var dragging = false, moved = false, startX = 0, startY = 0, baseX = 0, baseY = 0, pid = null;

  function size() { return fab.offsetWidth || 52; }

  // الأب المتحيط للعنصر الثابت ممكن يكون مزحوم/موسّع (خصوصًا في RTL أو مع تكبير الصفحة)،
  // فبنقيس مكانه الطبيعي مرة واحدة ونعوّض الفرق.
  var off = { x: 0, y: 0 };
  function measureOff() {
    var prev = fab.style.transform;
    fab.style.transform = 'translate3d(0px,0px,0px)';
    var r = fab.getBoundingClientRect();
    fab.style.transform = prev;
    off = { x: r.left, y: r.top };
  }

  function bounds() {
    var W = window.innerWidth, H = window.innerHeight, s = size();
    return {
      minX: M,
      maxX: Math.max(M, W - s - M),
      minY: TOP_SAFE,
      maxY: Math.max(TOP_SAFE, H - s - BOT_SAFE)
    };
  }

  function apply() {
    fab.style.transform = 'translate3d(' + Math.round(pos.x - off.x) + 'px,' + Math.round(pos.y - off.y) + 'px,0)';
  }

  function clamp() {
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
  clamp(); apply();

  function save() { try { localStorage.setItem(KEY, JSON.stringify(pos)); } catch (e) {} }

  function down(e) {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true; moved = false; pid = e.pointerId;
    startX = e.clientX; startY = e.clientY; baseX = pos.x; baseY = pos.y;
    fab.style.transition = 'none';
    if (fab.setPointerCapture && pid != null) { try { fab.setPointerCapture(pid); } catch (err) {} }
  }

  function move(e) {
    if (!dragging) return;
    var dx = e.clientX - startX, dy = e.clientY - startY;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    moved = true;
    pos.x = baseX + dx; pos.y = baseY + dy;
    clamp(); apply();
    e.preventDefault();
  }

  function up() {
    if (!dragging) return;
    dragging = false;
    fab.style.transition = 'transform 220ms cubic-bezier(0.22,0.7,0.3,1)';
    if (moved) {
      // لزق هادي على أقرب حافة (يمين/شمال) مع الحفاظ على الارتفاع
      var b = bounds();
      pos.x = (pos.x < (b.minX + b.maxX) / 2) ? b.minX : b.maxX;
      apply(); save();
      fab.dataset.dragged = '1';
      setTimeout(function () { fab.dataset.dragged = '0'; }, 260);
    }
    fab.style.transition = '';
  }

  fab.addEventListener('pointerdown', down);
  fab.addEventListener('pointermove', move);
  fab.addEventListener('pointerup', up);
  fab.addEventListener('pointercancel', up);
  window.addEventListener('resize', function () { measureOff(); clamp(); apply(); });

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
