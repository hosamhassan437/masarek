/* «فكر» — ويدجت المساعد الدراسي على صفحات الطالب */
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
  const csrf = box.getAttribute('data-csrf') || '';
  const ready = box.getAttribute('data-ready') === '1';

  const HINT = '١٥ رسالة في اليوم — اسأل في المنهج وأنا معاك.';
  const SAY = {
    not_configured: 'المساعد لسه مش متظبط على المنصة. كلّم المستر يفعّله وإن شاء الله يشتغل قريب.',
    rate_minute: 'على مهلك شوية! استنى دقيقة وجرّب تاني.',
    rate_day: 'وصلت حد الرسايل النهاردة. نكمل بكرة إن شاء الله.',
    rate_platform: 'المساعد مشغول دلوقتي من كتر الأسئلة. جرّب بعد شوية.',
    provider: 'معلش، فكر مش قادر يرد دلوقتي. جرّب تاني بعد شوية.',
    empty: 'اكتب سؤالك الأول.',
    network: 'النت فصل بيني وبينك. جرّب تاني.',
  };

  let opened = false;
  let loaded = false;
  let busy = false;

  const scroll = () => { body.scrollTop = body.scrollHeight; };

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

  const bubble = (role, text) => {
    const el = document.createElement('div');
    el.className = 'fikr-msg ' + (role === 'user' ? 'fikr-msg--me' : 'fikr-msg--bot');
    fill(el, text);
    body.appendChild(el);
    scroll();
    return el;
  };

  const setNote = (text) => { note.textContent = text || HINT; };

  const open = async () => {
    box.hidden = false;
    fab.classList.add('is-hidden');
    opened = true;
    if (!loaded) {
      loaded = true;
      if (!body.childElementCount) {
        bubble('assistant', 'أهلًا! أنا «فكر». اسألني في أي حاجة واقفة معاك في المنهج، وأنا أشرحهالك خطوة خطوة.');
      }
      if (!ready) {
        bubble('assistant', SAY.not_configured);
        input.disabled = true;
        send.disabled = true;
      } else {
        try {
          const res = await fetch('/assistant/history', { headers: { Accept: 'application/json' } });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.messages) && data.messages.length) {
              body.innerHTML = '';
              bubble('assistant', 'أهلًا تاني! كمل من حيث ما وقفنا.');
              data.messages.forEach((m) => bubble(m.role, m.content));
            }
          }
        } catch (err) { /* المحادثة القديمة مش أساسية */ }
      }
    }
    setTimeout(() => { if (!input.disabled) input.focus(); }, 120);
  };

  const close = () => {
    box.hidden = true;
    fab.classList.remove('is-hidden');
    opened = false;
  };

  fab.addEventListener('click', () => { if (opened) close(); else open(); });
  if (closeBtn) closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && opened) close(); });

  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(96, input.scrollHeight) + 'px';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const question = input.value.trim();
    if (!question) { setNote(SAY.empty); return; }

    busy = true;
    send.disabled = true;
    bubble('user', question);
    input.value = '';
    input.style.height = 'auto';
    setNote('فكر بيفكر…');
    const thinking = bubble('assistant', '…');
    thinking.classList.add('fikr-msg--thinking');

    try {
      const res = await fetch('/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ question, _csrf: csrf }),
      });
      const data = await res.json().catch(() => ({}));
      thinking.remove();
      if (data.answer) {
        bubble('assistant', data.answer);
        setNote(typeof data.remaining === 'number'
          ? ('فاضل لك ' + data.remaining + ' رسالة النهاردة.')
          : HINT);
      } else {
        bubble('assistant', SAY[data.error] || SAY.provider);
        setNote(HINT);
      }
    } catch (err) {
      thinking.remove();
      bubble('assistant', SAY.network);
      setNote(HINT);
    } finally {
      busy = false;
      send.disabled = false;
      if (!input.disabled) input.focus();
    }
  });
})();
