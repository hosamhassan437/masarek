/* «فكر» — مساعد الدراسة: لانشر + ويدجت محادثة (RTL، خفيف، من غير مكتبات) */
(() => {
  const box = document.getElementById('fikr');
  const fab = document.getElementById('fikr-fab');
  if (!box || !fab) return;

  const body = document.getElementById('fikr-body');
  const form = document.getElementById('fikr-form');
  const input = document.getElementById('fikr-input');
  const send = document.getElementById('fikr-send');
  const note = document.getElementById('fikr-note');
  const closeBtn = document.getElementById('fikr-close');
  const statusEl = document.getElementById('fikr-status');
  const chips = document.getElementById('fikr-chips');
  const teaser = document.getElementById('fikr-teaser');
  const teaserBtn = document.getElementById('fikr-teaser-btn');

  const csrf = box.getAttribute('data-csrf') || '';
  const ready = box.getAttribute('data-ready') === '1';
  const firstName = box.getAttribute('data-first') || 'يا بطل';

  const HINT = '١٥ رسالة في اليوم — اسأل في المنهج وأنا معاك.';
  const SAY = {
    not_configured: 'المساعد لسه مش متظبط على المنصة. كلّم المستر يفعّله وإن شاء الله يشتغل قريب.',
    rate_minute: 'على مهلك شوية! استنى دقيقة وجرّب تاني.',
    rate_day: 'وصلت حد الرسايل النهاردة. نكمل بكرة إن شاء الله.',
    rate_platform: 'المساعد مشغول دلوقتي من كتر الأسئلة. جرّب بعد شوية.',
    provider: 'فكر مش قادر يرد دلوقتي لأن خدمة الموديل عليها ضغط عالي. ده مش عطل في المنصة، وبيرجع لوحده بعد شوية — جرّب تاني بعد دقايق.',
    quota: 'خدمة الموديل المجانية وصلت حدّها دلوقتي (ضغط على الخدمة، مش عطل في المنصة). بترجع لوحدها، جرّب تاني بعد شوية.',
    empty: 'اكتب سؤالك الأول.',
    network: 'النت فصل بيني وبينك. جرّب تاني.',
  };

  let opened = false;
  let loaded = false;
  let busy = false;

  const scroll = () => { body.scrollTop = body.scrollHeight; };

  const clock = () => {
    try {
      return new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      return '';
    }
  };

  // الكود بيتعرض LTR في بلوك منفصل، والنص العربي يفضل RTL
  const fill = (el, text) => {
    String(text).split(/```/).forEach((chunk, i) => {
      if (i % 2 === 1) {
        const pre = document.createElement('pre');
        pre.className = 'fikr-code';
        pre.dir = 'ltr';
        pre.textContent = chunk.replace(/^[a-zA-Z0-9+#-]*\s*\n/, '').replace(/\s+$/, '');
        el.appendChild(pre);
        return;
      }
      chunk.split(/(`[^`]+`)/).forEach((seg) => {
        if (/^`[^`]+`$/.test(seg)) {
          const code = document.createElement('code');
          code.className = 'fikr-inline';
          code.dir = 'ltr';
          code.textContent = seg.slice(1, -1);
          el.appendChild(code);
        } else if (seg) {
          el.appendChild(document.createTextNode(seg));
        }
      });
    });
  };

  const bubble = (role, text, opts) => {
    const wrap = document.createElement('div');
    wrap.className = 'fikr-line ' + (role === 'user' ? 'fikr-line--me' : 'fikr-line--bot');
    const el = document.createElement('div');
    el.className = 'fikr-msg ' + (role === 'user' ? 'fikr-msg--me' : 'fikr-msg--bot');
    if (opts && opts.typing) {
      el.classList.add('fikr-msg--typing');
      el.innerHTML = '<span></span><span></span><span></span>';
    } else {
      fill(el, text);
    }
    const time = document.createElement('time');
    time.className = 'fikr-time';
    time.textContent = clock();
    wrap.appendChild(el);
    wrap.appendChild(time);
    body.appendChild(wrap);
    scroll();
    return wrap;
  };

  const setStatus = (text) => {
    if (!statusEl) return;
    statusEl.textContent = text;
  };

  const setNote = (text) => { note.textContent = text || HINT; };

  const showChips = (on) => {
    if (!chips) return;
    chips.hidden = !on;
    if (on) scroll();
  };

  const loadHistory = async () => {
    try {
      const res = await fetch('/assistant/history', { headers: { Accept: 'application/json' } });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.messages) ? data.messages : [];
    } catch (err) {
      return [];
    }
  };

  const greet = () => {
    bubble('assistant', 'أهلًا يا ' + firstName + '! أنا «فكر» — مساعدك في المنصة. تحب نبدأ بإيه؟');
    showChips(true);
  };

  const open = async () => {
    box.hidden = false;
    fab.classList.add('is-hidden');
    if (teaser) teaser.hidden = true;
    opened = true;
    box.classList.add('is-open');

    if (!loaded) {
      loaded = true;
      if (!ready) {
        setStatus('مش متاح دلوقتي');
        bubble('assistant', 'أهلًا يا ' + firstName + '! أنا «فكر».');
        bubble('assistant', SAY.not_configured);
        input.disabled = true;
        send.disabled = true;
      } else {
        const past = await loadHistory();
        if (past.length) {
          // محادثة قديمة: نعرض اللي فات بس، من غير أي تحية جديدة
          past.forEach((m) => bubble(m.role, m.content));
        } else {
          greet();
        }
      }
    }
    setTimeout(() => { if (!input.disabled) input.focus(); }, 140);
  };

  const close = () => {
    box.hidden = true;
    box.classList.remove('is-open');
    fab.classList.remove('is-hidden');
    opened = false;
  };

  fab.addEventListener('click', () => {
    if (fab.dataset.dragged === '1') return;   // كان سحب مش ضغطة
    if (opened) close(); else open();
  });
  if (closeBtn) closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && opened) close(); });

  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(96, input.scrollHeight) + 'px';
  });

  const ask = async (question) => {
    if (busy) return;
    if (!ready) {
      bubble('assistant', SAY.not_configured);
      return;
    }
    busy = true;
    send.disabled = true;
    showChips(false);
    bubble('user', question);
    input.value = '';
    input.style.height = 'auto';
    setStatus('بيكتب…');
    setNote('فكر بيفكر…');
    const typing = bubble('assistant', '', { typing: true });

    try {
      const res = await fetch('/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ question, _csrf: csrf }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      if (data.answer) {
        const el = bubble('assistant', data.answer);
        if (el && data.sources && data.sources.length) {
          const wrap = document.createElement('div');
          wrap.className = 'fikr-sources';
          const t = document.createElement('div');
          t.className = 'fikr-sources-title';
          t.textContent = 'المصادر';
          wrap.appendChild(t);
          data.sources.slice(0, 5).forEach((src) => {
            if (!src || !src.url) return;
            const a = document.createElement('a');
            a.href = src.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = src.title || src.url;
            wrap.appendChild(a);
          });
          if (wrap.children.length > 1) el.appendChild(wrap);
        }
        const who = data.providerLabel ? ('رد من ' + data.providerLabel + '. ') : '';
        setNote(who + (typeof data.remaining === 'number'
          ? ('فاضل لك ' + data.remaining + ' رسالة النهاردة.')
          : HINT));
      } else {
        bubble('assistant', SAY[data.error] || SAY.provider);
        setNote(HINT);
      }
    } catch (err) {
      typing.remove();
      bubble('assistant', SAY.network);
      setNote(HINT);
    } finally {
      setStatus(ready ? 'متصل' : 'مش متاح دلوقتي');
      busy = false;
      send.disabled = false;
      if (!input.disabled) input.focus();
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question) { setNote(SAY.empty); return; }
    ask(question);
  });

  if (chips) {
    chips.addEventListener('click', (e) => {
      const chip = e.target.closest('.fikr-chip');
      if (!chip) return;
      ask(chip.textContent.trim());
    });
  }

  if (teaserBtn) teaserBtn.addEventListener('click', () => { if (opened) close(); else open(); });

  // تنبيه خفيف أول زيارة في الجلسة بس — من غير ما يزعجه
  try {
    if (!sessionStorage.getItem('fikr_seen') && ready && teaser) {
      setTimeout(() => {
        if (!opened) teaser.hidden = false;
        setTimeout(() => { teaser.hidden = true; }, 9000);
      }, 3500);
      sessionStorage.setItem('fikr_seen', '1');
    }
  } catch (err) { /* التخزين مقفول: مفيش تنبيه، عادي */ }
})();
