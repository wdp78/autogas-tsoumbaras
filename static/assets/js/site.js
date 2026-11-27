// AutoGas Tsoumbaras — progressive enhancement. Everything works without JS.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.classList.add('js');

/* ---------- header: solid on scroll, hide on scroll down ---------- */
const hdr = $('[data-hdr]');
const dock = $('.dock');
let lastY = scrollY;
const onScroll = () => {
  const y = scrollY;
  hdr?.toggleAttribute('data-scrolled', y > 24);
  const down = y > lastY && y > 400;
  if (!document.body.classList.contains('menu-open')) hdr?.toggleAttribute('data-hidden', down);
  dock?.toggleAttribute('data-hidden', y < 300);
  lastY = y;
};
addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ---------- mobile drawer ---------- */
const burger = $('[data-burger]'), drawer = $('[data-drawer]');
const setMenu = open => {
  burger.setAttribute('aria-expanded', open);
  drawer.hidden = !open;
  document.body.classList.toggle('menu-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
  hdr.removeAttribute('data-hidden');
  if (open) hdr.setAttribute('data-scrolled', '');
};
burger?.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) setMenu(false); });
$$('a', drawer).forEach(a => a.addEventListener('click', () => setMenu(false)));
matchMedia('(min-width: 1181px)').addEventListener('change', e => e.matches && setMenu(false));

/* ---------- open / closed status (Europe/Athens) ---------- */
// opening hours come from the CMS (settings/site.json) via <body data-hours>
const toH = s => { const [h, m] = String(s).split(':').map(Number); return h + (m || 0) / 60; };
let HOURS = {};
try { HOURS = Object.fromEntries(Object.entries(JSON.parse(document.body.dataset.hours || '{}')).map(([d, [o, c]]) => [d, [toH(o), toH(c)]])); } catch {}
const hhmm = x => `${String(Math.floor(x)).padStart(2, '0')}:${String(Math.round((x % 1) * 60)).padStart(2, '0')}`;
function athensNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date());
  const get = t => parts.find(p => p.type === t)?.value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, h: +get('hour') % 24 + +get('minute') / 60 };
}
function updateStatus() {
  const { day, h } = athensNow();
  const today = HOURS[day];
  const open = today && h >= today[0] && h < today[1];
  let label;
  if (open) label = today[1] - h <= 1 ? `Ανοιχτά · κλείνει ${hhmm(today[1])}` : `Ανοιχτά τώρα · έως ${hhmm(today[1])}`;
  else {
    let d = day, i = 0;
    if (today && h < today[0]) label = `Κλειστά · ανοίγει ${hhmm(today[0])}`;
    else {
      do { d = (d + 1) % 7; i++; } while (!HOURS[d] && i < 7);
      label = HOURS[d] ? `Κλειστά · ανοίγει ${i === 1 ? 'αύριο' : ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'][d]} ${hhmm(HOURS[d][0])}` : 'Κλειστά';
    }
  }
  $$('[data-open-status]').forEach(el => { el.dataset.state = open ? 'open' : 'closed'; el.lastElementChild.textContent = label; });
  $$('[data-hours] li').forEach(li => li.toggleAttribute('data-today', +li.dataset.day === day));
}
updateStatus();
setInterval(updateStatus, 60_000);

/* ---------- hero slider ---------- */
const hero = $('[data-hero]');
if (hero) {
  const slides = $$('.hslide', hero);
  const tabs = $$('[data-goto]', hero);
  const cur = $('[data-cur]', hero);
  const playBtn = $('[data-hplay]', hero);
  let i = 0, stopped = reduced;
  if (reduced) hero.classList.add('is-static', 'is-stopped');

  const go = n => {
    const next = (n + slides.length) % slides.length;
    if (next === i && slides[i].classList.contains('is-active')) return;
    slides[i].classList.remove('is-active'); slides[i].inert = true;
    tabs[i].setAttribute('aria-selected', 'false');
    i = next;
    slides[i].classList.add('is-active'); slides[i].inert = false;
    tabs[i].setAttribute('aria-selected', 'true');
    // restart the progress-bar animation
    const bar = $('.hero__bar i', tabs[i]); bar.style.animation = 'none'; bar.offsetWidth; bar.style.animation = '';
    cur.textContent = String(i + 1).padStart(2, '0');
  };
  // advance when the active progress bar finishes (pausing the bar pauses the slider)
  hero.addEventListener('animationend', e => { if (e.animationName === 'fill' && !stopped) go(i + 1); });
  tabs.forEach(t => t.addEventListener('click', () => go(+t.dataset.goto)));
  $('[data-hprev]', hero).addEventListener('click', () => go(i - 1));
  $('[data-hnext]', hero).addEventListener('click', () => go(i + 1));
  playBtn.addEventListener('click', () => {
    stopped = !stopped;
    hero.classList.toggle('is-stopped', stopped);
    hero.classList.toggle('is-static', stopped);
    playBtn.setAttribute('aria-label', stopped ? 'Συνέχιση εναλλαγής' : 'Παύση εναλλαγής');
    if (!stopped) go(i + 1);
  });
  // pause while hovering or focusing inside, and when off-screen / tab hidden
  const setPaused = () => hero.classList.toggle('is-paused', hero.matches(':hover, :focus-within') || document.hidden || !heroVisible);
  let heroVisible = true;
  new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; setPaused(); }, { threshold: .25 }).observe(hero);
  ['pointerenter', 'pointerleave', 'focusin', 'focusout'].forEach(ev => hero.addEventListener(ev, () => requestAnimationFrame(setPaused)));
  document.addEventListener('visibilitychange', setPaused);
  // keyboard
  hero.addEventListener('keydown', e => {
    if (e.target.closest('[role=tab]') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault(); go(i + (e.key === 'ArrowRight' ? 1 : -1)); tabs[i].focus();
    }
  });
  // swipe
  let sx = null, sy = 0;
  hero.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  hero.addEventListener('touchend', e => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(i + (dx < 0 ? 1 : -1));
    sx = null;
  });
  // pointer parallax
  if (!reduced && matchMedia('(pointer: fine)').matches) {
    hero.addEventListener('pointermove', e => {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5).toFixed(3));
      hero.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5).toFixed(3));
    });
    hero.addEventListener('pointerleave', () => { hero.style.setProperty('--mx', 0); hero.style.setProperty('--my', 0); });
  }
}

/* ---------- reveal on scroll ---------- */
if ('IntersectionObserver' in window && !reduced) {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -10% 0px', threshold: .08 });
  $$('.reveal, .reveal-img').forEach(el => io.observe(el));
} else $$('.reveal, .reveal-img').forEach(el => el.classList.add('in'));

/* ---------- count-up stats ---------- */
const fmt = (n, f) => f === 'k' ? (n >= 1000 ? (n / 1000).toFixed(n % 1000 && n < 10000 ? 1 : 0).replace('.0', '') + 'K' : Math.round(n)) : Math.round(n);
const countIO = 'IntersectionObserver' in window && new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  countIO.unobserve(e.target);
  const el = e.target, to = +el.dataset.count, f = el.dataset.format, suf = el.dataset.suffix || '';
  if (reduced) return;
  const t0 = performance.now(), dur = 1600;
  const tick = t => { const p = Math.min(1, (t - t0) / dur), v = to * (1 - Math.pow(1 - p, 4)); el.textContent = fmt(v, f) + suf; if (p < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), { threshold: .4 });
$$('[data-count]').forEach(el => countIO && countIO.observe(el));

/* ---------- LPG savings calculator ---------- */
$$('[data-calc-form]').forEach(form => {
  const v = id => +form.elements[id].value;
  const eur = n => new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
  const update = () => {
    $$('input[type=range]', form).forEach(r => {
      r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
      const out = form.querySelector(`[data-out="${r.id}"]`);
      if (out) out.textContent = r.step < 1 ? (+r.value).toLocaleString('el-GR', { minimumFractionDigits: r.step < .1 ? 2 : 1 }) : (+r.value).toLocaleString('el-GR');
    });
    const km = v('km'), cons = v('cons'), pp = v('pp'), lp = v('lp'), inst = v('inst');
    const petrolCost = km / 100 * cons * pp;
    const lpgCost = km / 100 * cons * 1.2 * lp; // LPG ≈ +20% volumetric consumption
    const month = Math.max(0, petrolCost - lpgCost);
    const payback = month > 0 ? inst / month : Infinity;
    form.querySelector('[data-res="month"]').textContent = eur(month);
    form.querySelector('[data-res="year"]').textContent = eur(month * 12);
    form.querySelector('[data-res="payback"]').textContent = isFinite(payback) ? (payback < 1 ? '< 1 μήνας' : `${Math.ceil(payback)} μήνες`) : '—';
    form.querySelector('[data-res="bar"]').style.width = Math.min(100, (month / petrolCost) * 100 * 2) + '%';
  };
  form.addEventListener('input', update);
  update();
});

/* ---------- testimonial carousel ---------- */
$$('[data-carousel]').forEach(c => {
  const track = $('[data-track]', c);
  const step = () => (track.firstElementChild?.getBoundingClientRect().width || 400) + 20;
  $('[data-prev]', c)?.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: reduced ? 'auto' : 'smooth' }));
  $('[data-next]', c)?.addEventListener('click', () => track.scrollBy({ left: step(), behavior: reduced ? 'auto' : 'smooth' }));
});

/* ---------- FAQ: one open at a time (progressive) ---------- */
$$('.faq').forEach(list => list.addEventListener('toggle', e => {
  if (e.target.open) $$('details[open]', list).forEach(d => d !== e.target && (d.open = false));
}, true));

/* ---------- gallery filter + lightbox ---------- */
const gallery = $('[data-gallery]');
if (gallery) {
  const chips = $$('[data-filter] .chip');
  const tiles = $$('.gtile', gallery);
  const apply = cat => {
    const run = () => {
      chips.forEach(ch => ch.setAttribute('aria-pressed', ch.dataset.cat === cat));
      tiles.forEach(t => t.hidden = !(cat === '*' || t.dataset.cats.split(' ').includes(cat)));
    };
    document.startViewTransition && !reduced ? document.startViewTransition(run) : run();
  };
  chips.forEach(ch => ch.addEventListener('click', () => apply(ch.dataset.cat)));

  const lb = $('[data-lightbox]'), lbImg = $('[data-lb-img]', lb), lbCap = $('[data-lb-cap]', lb);
  let idx = 0;
  const visible = () => tiles.filter(t => !t.hidden).map(t => $('button', t));
  const show = i => {
    const list = visible(); idx = (i + list.length) % list.length;
    const b = list[idx];
    lbImg.src = b.dataset.full; lbImg.alt = b.dataset.caption; lbCap.textContent = `${b.dataset.caption} · ${idx + 1} / ${list.length}`;
  };
  tiles.forEach(t => $('button', t).addEventListener('click', e => { show(visible().indexOf(e.currentTarget)); lb.showModal(); }));
  $('[data-lb-close]', lb).addEventListener('click', () => lb.close());
  $('[data-lb-prev]', lb).addEventListener('click', () => show(idx - 1));
  $('[data-lb-next]', lb).addEventListener('click', () => show(idx + 1));
  lb.addEventListener('click', e => { if (e.target === lb || e.target.tagName === 'FIGURE') lb.close(); });
  lb.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') show(idx - 1); if (e.key === 'ArrowRight') show(idx + 1); });
  let x0 = null;
  lb.addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
  lb.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(idx + (dx < 0 ? 1 : -1)); x0 = null; });
}

/* ---------- booking form (local demo — no backend yet) ---------- */
const booking = $('[data-booking]');
if (booking) {
  const params = new URLSearchParams(location.search);
  const sel = $('[data-service-select]', booking);
  if (params.get('service') && sel) sel.value = params.get('service');
  const d = $('[data-min-today]', booking);
  if (d) d.min = new Date().toISOString().slice(0, 10);
  const msg = $('[data-booking-msg]', booking);
  const btn = booking.querySelector('[type=submit]');
  const phone = document.querySelector('.dock')?.getAttribute('href')?.replace('tel:', '') || '';
  booking.addEventListener('submit', async e => {
    e.preventDefault();
    if (!booking.checkValidity()) {
      msg.dataset.state = 'err'; msg.textContent = 'Συμπληρώστε τα υποχρεωτικά πεδία (*) και αποδεχτείτε την πολιτική απορρήτου.';
      booking.querySelector(':invalid')?.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(booking));
    data.consent = booking.elements.consent.checked;
    data.serviceLabel = sel?.selectedOptions[0]?.value ? sel.selectedOptions[0].textContent : '';
    btn.disabled = true; msg.dataset.state = ''; msg.textContent = 'Αποστολή…';
    try {
      const r = await fetch('/api/booking/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      if (!r.ok) throw new Error(r.status);
      msg.dataset.state = 'ok';
      msg.textContent = booking.dataset.success || 'Ευχαριστούμε! Θα επικοινωνήσουμε μαζί σας σύντομα.';
      booking.reset();
    } catch {
      msg.dataset.state = 'err';
      msg.textContent = `Δεν ήταν δυνατή η αποστολή αυτή τη στιγμή. Καλέστε μας στο ${phone} — θα σας εξυπηρετήσουμε αμέσως.`;
    } finally { btn.disabled = false; }
  });
}

/* ---------- misc ---------- */
$$('[data-year]').forEach(el => el.textContent = new Date().getFullYear());
