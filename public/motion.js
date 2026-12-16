/* حركة الموقع: انتقال بين الصفحات + ظهور عند السكرول + حالة الهيدر.
   كل حاجة مبنية على transform/opacity فقط، وبتتوقف تمامًا مع prefers-reduced-motion. */
(function () {
  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  function rm() { return reduceMQ.matches; }
  var root = document.documentElement;

  /* 1) الانتقال بين الصفحات */
  var nativeVT = ('onpageswap' in window) && window.CSS && CSS.supports && CSS.supports('view-transition-name: none');
  if (nativeVT) {
    root.classList.add('vt-native');
  } else if (!rm()) {
    root.classList.add('vt-fallback');
    requestAnimationFrame(function () { root.classList.add('is-ready'); });
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#' || a.target === '_blank' || a.hasAttribute('download')) return;
      if (/^(mailto:|tel:|javascript:)/i.test(href)) return;
      var url;
      try { url = new URL(href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      e.preventDefault();
      root.classList.add('is-leaving');
      var done = false;
      var go = function () { if (done) return; done = true; location.href = url.href; };
      setTimeout(go, 190);
      window.addEventListener('pagehide', go);
    });
  }

  /* 2) الهيدر: يصغر ويبقى أوضح عند النزول، يرجع عند الطلوع */
  var bar = document.querySelector('.msk2-appbar');
  if (bar) {
    var lastY = window.scrollY || 0, ticking = false;
    var sync = function () {
      var y = window.scrollY || 0;
      bar.classList.toggle('is-scrolled', y > 10);
      bar.classList.toggle('is-down', y > 120 && y > lastY + 2);
      lastY = y;
      ticking = false;
    };
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(sync);
    }, { passive: true });
    sync();
  }

  /* 3) ظهور تدريجي للكروت والأقسام (مرة واحدة لكل عنصر، ومش للعناصر اللي فوق أول شاشة) */
  var SEL = '.msk2-card, .card, .msk2-stat, .msk2-course, .day, .lesson, .msk2-exam, .live-banner, .msk2-section, .table-wrap, .form, .msk2-feature';
  function initReveal() {
    if (rm() || !('IntersectionObserver' in window)) return;
    var nodes = [].slice.call(document.querySelectorAll(SEL));
    if (!nodes.length) return;
    var vh = window.innerHeight || 800;
    var seen = 0;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        el.style.transitionDelay = ((seen++ % 5) * 50) + 'ms';
        el.classList.add('rv-in');
        io.unobserve(el);
        setTimeout(function () { el.style.transitionDelay = ''; }, 700);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    nodes.forEach(function (el) {
      if (el.closest('.fikr, .modal, [hidden], .print-only')) return;
      var r = el.getBoundingClientRect();
      if (r.top < vh * 0.9) return;
      el.classList.add('rv');
      io.observe(el);
    });
  }

  /* 4) سكرول ناعم للأنكورز داخل الصفحة */
  document.addEventListener('click', function (e) {
    if (rm()) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var id = a.getAttribute('href').slice(1);
    if (!id) return;
    var t = document.getElementById(id);
    if (!t) return;
    e.preventDefault();
    t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (history.replaceState) history.replaceState(null, '', '#' + id);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initReveal);
  else initReveal();
})();
