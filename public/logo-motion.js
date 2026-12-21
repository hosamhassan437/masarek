/* اللوجو التفاعلي: ميل بسيط مع الماوس/اللمس + لمعة + توهج + نبضة عند الضغط.
   كل الحركة على transform وopacity بس، وبتتوقف مع prefers-reduced-motion. */
(function () {
  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  function reduced() { return reduceMQ.matches; }

  var els = [].slice.call(document.querySelectorAll('.msk2-logo, .ld-brand img'));
  if (!els.length) return;

  var MAX = 7; /* أقصى ميل بالدرجات */
  var SHINE_EVERY = 7000;

  els.forEach(function (el) {
    if (el.getAttribute('data-lg') === '1') return;
    el.setAttribute('data-lg', '1');
    el.classList.add('lg-live');

    var raf = 0, nx = 0, ny = 0, pressTimer = 0;

    function paint() {
      raf = 0;
      el.style.setProperty('--lg-ry', (nx * MAX).toFixed(2) + 'deg');
      el.style.setProperty('--lg-rx', (-ny * MAX).toFixed(2) + 'deg');
    }
    function aim(clientX, clientY) {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      nx = ((clientX - r.left) / r.width) * 2 - 1;
      ny = ((clientY - r.top) / r.height) * 2 - 1;
      nx = Math.max(-1, Math.min(1, nx));
      ny = Math.max(-1, Math.min(1, ny));
      if (!raf) raf = requestAnimationFrame(paint);
    }
    function rest() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      el.style.setProperty('--lg-ry', '0deg');
      el.style.setProperty('--lg-rx', '0deg');
    }
    function shine() {
      if (reduced()) return;
      el.classList.add('is-sheen');
      setTimeout(function () { el.classList.remove('is-sheen'); }, 720);
    }
    function press() {
      el.classList.add('is-press');
      shine();
      clearTimeout(pressTimer);
    }
    function release() {
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () { el.classList.remove('is-press'); }, 90);
    }

    /* تكوين الحروف عند فتح الصفحة: كشف من اليمين، وبعده لمعة زجاج */
    if (!reduced()) {
      el.classList.add('lg-form');
      setTimeout(function () {
        el.classList.remove('lg-form');
        shine();
      }, 830);
    }

    /* ماوس: ميل + لمعة عند الدخول */
    el.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'mouse' && !reduced()) { el.classList.add('is-hover'); shine(); }
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || reduced()) return;
      aim(e.clientX, e.clientY);
    });
    el.addEventListener('pointerleave', function () { el.classList.remove('is-hover'); rest(); });

    /* لمس: ميل لمكان الصباع + نبضة */
    el.addEventListener('pointerdown', function (e) {
      if (reduced()) return;
      if (e.pointerType !== 'mouse') aim(e.clientX, e.clientY);
      press();
    });
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', function () { release(); rest(); });

    /* كيبورد: لمعة عند الفوكس */
    el.addEventListener('focus', shine);
    el.addEventListener('click', function () { if (reduced()) return; shine(); });

    /* لمعة خفيفة من وقت للتاني عشان اللوجو مايبقاش سايب على الموبايل */
    if (!reduced() && window.requestAnimationFrame) {
      setInterval(function () {
        if (document.hidden || reduced()) return;
        if (el.classList.contains('is-sheen')) return;
        var r = el.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) return;
        shine();
      }, SHINE_EVERY + Math.round(Math.random() * 2500));
    }
  });

  if (reduceMQ.addEventListener) {
    reduceMQ.addEventListener('change', function () {
      if (!reduced()) return;
      els.forEach(function (el) {
        el.classList.remove('is-hover', 'is-press', 'is-sheen');
        el.style.setProperty('--lg-ry', '0deg');
        el.style.setProperty('--lg-rx', '0deg');
      });
    });
  }
})();
