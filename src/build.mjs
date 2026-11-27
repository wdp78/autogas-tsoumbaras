// Static site generator for AutoGas Tsoumbaras.
// Reads all content from ./content (edited via Decap CMS at /admin) and writes the site to ./dist.
// Usage: npm run build   (or: node src/build.mjs)
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import YAML from 'yaml';
import { marked } from 'marked';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const STATIC = path.join(ROOT, 'static');
const DIST = path.join(ROOT, 'dist');
// node_modules/.cache survives between builds on Vercel/Netlify, so images are only processed once
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'tsoumbaras-img');
const SITE_URL = 'https://autogastsoumbaras.gr';
const t0 = Date.now();

// ---------- content loading ----------
const readJson = async f => JSON.parse(await fs.readFile(path.join(CONTENT, f), 'utf8'));
async function readMd(file) {
  const raw = (await fs.readFile(file, 'utf8')).replace(/^﻿/, '');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  return m ? { ...YAML.parse(m[1]), body: m[2] } : { body: raw };
}
async function readFolder(dir) {
  const d = path.join(CONTENT, dir);
  if (!fss.existsSync(d)) return [];
  const files = (await fs.readdir(d)).filter(f => f.endsWith('.md'));
  return Promise.all(files.map(async f => ({ file: f.replace(/\.md$/, ''), ...(await readMd(path.join(d, f))) })));
}

const S = await readJson('settings/site.json');
const P = {};
for (const f of await fs.readdir(path.join(CONTENT, 'pages'))) if (f.endsWith('.json')) P[f.replace('.json', '')] = await readJson('pages/' + f);
const privacy = await readMd(path.join(CONTENT, 'pages', 'privacy.md'));
const services = (await readFolder('services')).filter(s => !s.draft).map(s => ({ ...s, slug: s.slug || s.file })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
services.forEach((s, i) => s.no = String(i + 1).padStart(2, '0'));
const posts = (await readFolder('posts')).filter(p => !p.draft).map(p => ({ ...p, slug: p.slug || p.file })).sort((a, b) => new Date(b.date) - new Date(a.date));
posts.forEach(p => p.route = `/${p.slug}/`);

// derived settings
S.phoneHref = 'tel:' + S.phone.replace(/[^\d+]/g, '');
const addrQ = `${S.address.street}, ${S.address.city || 'Ηλιούπολη'} ${S.address.zip}`;
S.mapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addrQ);
S.mapsEmbed = 'https://www.google.com/maps?q=' + encodeURIComponent(addrQ) + '&z=16&output=embed';
const DAY_IDX = { 'Δευτέρα': 1, 'Τρίτη': 2, 'Τετάρτη': 3, 'Πέμπτη': 4, 'Παρασκευή': 5, 'Σάββατο': 6, 'Κυριακή': 0 };
const hoursMap = {};
for (const h of S.hours || []) if (!h.closed && h.open && h.close) hoursMap[DAY_IDX[h.day]] = [h.open, h.close];

const nav = [
  { href: '/synergeio-autokiniton-ilioupoli/', label: 'Το συνεργείο' },
  { href: '/services/', label: 'Υπηρεσίες' },
  { href: '/our-work/', label: 'Δουλειές μας' },
  { href: '/gallery/', label: 'Gallery' },
  { href: '/testimonial/', label: 'Κριτικές' },
  { href: '/faq/', label: 'FAQ' },
  { href: '/contacts/', label: 'Επικοινωνία' },
];

// ---------- text helpers ----------
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Editor text → HTML: escapes, **x** → red accent, new lines → <br> */
const tx = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<span class="red">$1</span>').replace(/\r?\n/g, '<br>');
const lines = s => String(s ?? '').split(/\r?\n/).filter(Boolean);
const mdHtml = s => marked.parse(String(s ?? ''), { gfm: true, breaks: false });
const slugify = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9Ͱ-Ͽ]+/g, '-').replace(/^-|-$/g, '');
const fmtDate = d => new Date(d).toLocaleDateString('el-GR', { day: 'numeric', month: 'long', year: 'numeric' });

// ---------- images (responsive AVIF/WebP, cached) ----------
const WIDTHS = [480, 800, 1200, 1800, 2400];
const imgCache = new Map();
const usedImg = new Set();
function srcFile(p) {
  const rel = decodeURIComponent(String(p).replace(/^\/?uploads\//, ''));
  const f = path.join(STATIC, 'uploads', rel);
  if (!fss.existsSync(f)) throw new Error(`Δεν βρέθηκε η εικόνα: ${p}`);
  return f;
}
async function img(p, { maxW = 1800, gray = false } = {}) {
  const key = `${p}|${maxW}|${gray}`;
  if (imgCache.has(key)) return imgCache.get(key);
  const file = srcFile(p);
  const stat = await fs.stat(file);
  const base = slugify(path.basename(file).replace(/\.[a-z0-9]+$/i, '')).slice(0, 60) + '-' + Math.round(stat.mtimeMs % 1e6).toString(36) + (gray ? '-bw' : '');
  const meta = await sharp(file).rotate().metadata();
  const w0 = meta.autoOrient?.width || meta.width, h0 = meta.autoOrient?.height || meta.height;
  const widths = WIDTHS.filter(w => w <= Math.min(maxW, w0)); if (!widths.length) widths.push(Math.min(w0, maxW));
  await fs.mkdir(CACHE, { recursive: true });
  const job = async (w, fmt) => {
    const name = `${base}-${w}.${fmt}`; usedImg.add(name);
    const out = path.join(CACHE, name); if (fss.existsSync(out)) return;
    let s = sharp(file).rotate().resize({ width: w, withoutEnlargement: true }); if (gray) s = s.grayscale();
    await (fmt === 'avif' ? s.avif({ quality: 52, effort: 4 }) : fmt === 'webp' ? s.webp({ quality: 74 }) : s.jpeg({ quality: 78, mozjpeg: true })).toFile(out);
  };
  const fbW = widths[Math.min(1, widths.length - 1)];
  await Promise.all([...widths.flatMap(w => [job(w, 'avif'), job(w, 'webp')]), job(fbW, 'jpg')]);
  const rec = { base, widths, w: w0, h: h0, fallback: `/assets/img/${base}-${fbW}.jpg`, largest: `/assets/img/${base}-${widths.at(-1)}.webp` };
  imgCache.set(key, rec);
  return rec;
}
async function pic(p, { alt = '', sizes = '100vw', cls = '', eager = false, maxW, gray, pos } = {}) {
  const r = await img(p, { maxW, gray });
  const set = fmt => r.widths.map(w => `/assets/img/${r.base}-${w}.${fmt} ${w}w`).join(', ');
  return `<picture class="${cls}"><source type="image/avif" srcset="${set('avif')}" sizes="${sizes}"><source type="image/webp" srcset="${set('webp')}" sizes="${sizes}"><img src="${r.fallback}" alt="${esc(alt)}" width="${r.w}" height="${r.h}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${pos ? ` style="object-position:${esc(pos)}"` : ''}></picture>`;
}

// ---------- icons ----------
const I = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 1 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  flame: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 1 1.5 1.5 2 2 2 .5-2 .5-4 1-7z"/>',
  gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 16 4-5"/><circle cx="12" cy="16" r="1"/>',
  tank: '<rect x="3" y="7" width="18" height="10" rx="5"/><path d="M12 7V4M9 4h6"/>',
  wrench: '<path d="M14.5 5.5a4 4 0 0 0 4.9 4.9L21 12l-9 9-3-3 9-9-1.6-1.6a4 4 0 0 1-4.9-4.9l2.5 2.5 2-2z"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 12h3l1.5-3 2 6 1.5-3H17"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3M21 12h-3M12 21v-3M3 12h3"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="m9 4 3 2 3-2M9 20l3-2 3 2"/>',
  check: '<path d="m5 12 5 5 9-11"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  euro: '<path d="M17 6.5A6.5 6.5 0 1 0 17 17.5M4 10h9M4 14h9"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
const icon = (n, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || I.wrench}</svg>`;
const stars = n => icon('star').repeat(Math.max(0, Math.min(5, Math.round(n ?? 5))));

// ---------- layout ----------
const BUILD = Date.now().toString(36);
const pages = [];
const page = (route, o) => pages.push({ route, schema: [], ...o });

const localBusiness = {
  '@context': 'https://schema.org', '@type': 'AutoRepair', '@id': SITE_URL + '/#business',
  name: S.legal, url: SITE_URL, telephone: S.phoneHref.replace('tel:', ''), email: S.email,
  image: SITE_URL + '/assets/img/og-default.jpg', priceRange: '€€',
  address: { '@type': 'PostalAddress', streetAddress: S.address.street, addressLocality: S.address.city || 'Ηλιούπολη', postalCode: S.address.zip, addressRegion: 'Αττική', addressCountry: 'GR' },
  areaServed: ['Ηλιούπολη', 'Άνω Ηλιούπολη', 'Κανάρια', 'Αγία Μαρίνα', 'Νότια Προάστια'],
  openingHoursSpecification: (S.hours || []).filter(h => !h.closed && h.open).map(h => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][DAY_IDX[h.day]], opens: h.open, closes: h.close })),
  aggregateRating: (P.testimonials?.items || []).length ? { '@type': 'AggregateRating', ratingValue: (P.testimonials.items.reduce((a, t) => a + (t.rating ?? 5), 0) / P.testimonials.items.length).toFixed(1), reviewCount: String(P.testimonials.items.length) } : undefined,
};

function header(route) {
  const isCur = n => route.startsWith(n.href) || (n.href === '/services/' && route.startsWith('/car-services/')) || (n.href === '/our-work/' && posts.some(p => p.route === route));
  return `
<a class="skip" href="#main">Μετάβαση στο περιεχόμενο</a>
<header class="hdr" data-hdr>
  <div class="hdr__top">
    <div class="wrap hdr__topin">
      <a class="hdr__addr" href="${S.mapsUrl}" target="_blank" rel="noopener">${icon('pin')}<span class="hide-sm">${esc(S.address.street)}, ${esc(S.address.area)} ${esc(S.address.zip)}</span><span class="show-sm">${esc(S.address.street.replace(/^Λεωφ\.\s*/, ''))}, ${esc(S.address.city || '')}</span></a>
      <span class="hdr__hours hide-md">${icon('clock')}<span>${esc(S.hoursLabel)}</span></span>
      <span class="status" data-open-status><i></i><span>Ωράριο</span></span>
      <a class="hdr__mail hide-md" href="mailto:${esc(S.email)}">${icon('mail')}<span>${esc(S.email)}</span></a>
    </div>
  </div>
  <div class="hdr__bar wrap">
    <a class="brand" href="/" aria-label="${esc(S.name)} — αρχική"><img src="/assets/img/logo.png" width="520" height="200" alt="${esc(S.name)}" class="brand__logo"></a>
    <nav class="nav" aria-label="Κύρια πλοήγηση"><ul>${nav.map(n => `<li><a href="${n.href}"${isCur(n) ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('')}</ul></nav>
    <div class="hdr__cta">
      <a class="btn btn--ghost btn--sm hide-sm" href="${S.phoneHref}">${icon('phone')}<span>${esc(S.phone)}</span></a>
      <a class="btn btn--red btn--sm" href="/contacts/#booking">Ραντεβού</a>
      <button class="burger" aria-label="Μενού" aria-expanded="false" aria-controls="drawer" data-burger><span></span><span></span></button>
    </div>
  </div>
</header>
<div class="drawer" id="drawer" data-drawer hidden>
  <nav aria-label="Μενού κινητού"><ul>${nav.map((n, i) => `<li style="--i:${i}"><a href="${n.href}">${n.label}</a></li>`).join('')}</ul></nav>
  <div class="drawer__foot">
    <a class="btn btn--red btn--lg" href="/contacts/#booking">Κλείστε ραντεβού ${icon('arrow')}</a>
    <a class="drawer__phone" href="${S.phoneHref}">${esc(S.phone)}</a>
    <p>${esc(S.address.street)}, ${esc(S.address.area)}</p>
  </div>
</div>`;
}

function footer() {
  return `
<footer class="ftr">
  <div class="wrap">
    <div class="ftr__grid">
      <div>
        <img src="/assets/img/logo.png" width="520" height="200" alt="${esc(S.name)}" class="ftr__logo" loading="lazy">
        <p class="muted">${esc(S.footerText)}</p>
      </div>
      <div><h3 class="ftr__h">Υπηρεσίες</h3><ul class="ftr__list">${services.map(s => `<li><a href="/car-services/${s.slug}/">${esc(s.title)}</a></li>`).join('')}</ul></div>
      <div><h3 class="ftr__h">Πλοήγηση</h3><ul class="ftr__list">${nav.map(n => `<li><a href="${n.href}">${n.label}</a></li>`).join('')}<li><a href="/privacy-policy/">Πολιτική απορρήτου</a></li></ul></div>
      <div>
        <h3 class="ftr__h">Επικοινωνία</h3>
        <ul class="ftr__list ftr__contact">
          <li>${icon('pin')}<a href="${S.mapsUrl}" target="_blank" rel="noopener">${esc(S.address.street)}<br>${esc(S.address.area)}, ${esc(S.address.zip)}</a></li>
          <li>${icon('phone')}<a href="${S.phoneHref}">${esc(S.phone)}</a></li>
          <li>${icon('mail')}<a href="mailto:${esc(S.email)}">${esc(S.email)}</a></li>
          <li>${icon('clock')}<span>${esc(S.hoursLabel)}<br><span class="muted">${esc(S.hoursNote)}</span></span></li>
        </ul>
      </div>
    </div>
    <div class="ftr__base">
      <span>© <span data-year>${new Date().getFullYear()}</span> ${esc(S.legal)}. Με επιφύλαξη παντός δικαιώματος.</span>
      <span class="mono">ΗΛΙΟΥΠΟΛΗ · 37.93°N 23.76°E</span>
    </div>
  </div>
</footer>
<a class="dock" href="${S.phoneHref}" aria-label="Κλήση ${esc(S.phone)}">${icon('phone')}<span>Κλήση</span></a>`;
}

const crumbsHtml = crumbs => !crumbs ? '' : `<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Αρχική</a></li>${crumbs.map((c, i) => `<li>${i === crumbs.length - 1 ? `<span aria-current="page">${esc(c[0])}</span>` : `<a href="${c[1]}">${esc(c[0])}</a>`}</li>`).join('')}</ol></nav>`;

function render(p) {
  const canonical = SITE_URL + encodeURI(p.route);
  const schemas = [localBusiness, ...p.schema];
  if (p.crumbs) schemas.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Αρχική', '/'], ...p.crumbs].map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], item: SITE_URL + encodeURI(c[1]) })) });
  return `<!doctype html>
<html lang="el">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${canonical}">
<meta name="theme-color" content="#0b0b0c">
<meta property="og:type" content="website"><meta property="og:locale" content="el_GR">
<meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${canonical}"><meta property="og:image" content="${SITE_URL}${p.ogImage || '/assets/img/og-default.jpg'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,400..900;1,700..900&family=Inter:wght@400..700&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/assets/css/site.css?v=${BUILD}">
<script type="module" src="/assets/js/site.js?v=${BUILD}"></script>
${schemas.map(s => `<script type="application/ld+json">${JSON.stringify(s)}</script>`).join('\n')}
</head>
<body class="${p.bodyClass || ''}" data-hours='${JSON.stringify(hoursMap)}'>
${header(p.route)}
<main id="main">
${p.body}
</main>
${footer()}
</body>
</html>`;
}

// ---------- shared blocks ----------
async function pageHero(h, crumbs, { title } = {}) {
  return `
<section class="phero">
  <div class="phero__media">${await pic(h.image, { alt: '', sizes: '100vw', eager: true, gray: h.grayscale !== false, maxW: 2400 })}</div>
  <div class="wrap phero__inner">
    ${crumbsHtml(crumbs)}
    ${h.eyebrow ? `<p class="eyebrow">${h.eyebrow}</p>` : ''}
    <h1 class="display-xl reveal">${title ?? tx(h.title)}</h1>
    ${h.lead ? `<p class="lead reveal">${tx(h.lead)}</p>` : ''}
  </div>
</section>`;
}

async function serviceCards(list, { compact = false } = {}) {
  const cards = await Promise.all(list.map(async (s, i) => `
    <a class="scard ${i === 0 && !compact ? 'scard--feature' : ''}" href="/car-services/${s.slug}/">
      <div class="scard__media">${await pic(s.image, { alt: s.title, sizes: '(min-width: 1100px) 40vw, (min-width: 700px) 50vw, 100vw', maxW: 1200 })}</div>
      <div class="scard__body">
        <span class="scard__no mono">${s.no}</span>
        <span class="scard__ico">${icon(s.icon)}</span>
        <h3>${esc(s.title)}</h3>
        <p>${esc(s.short)}</p>
        <span class="scard__more">Περισσότερα ${icon('arrow')}</span>
      </div>
    </a>`));
  return `<div class="sgrid ${compact ? 'sgrid--compact' : ''}">${cards.join('')}</div>`;
}

const reviews = P.testimonials?.items || [];
const avgRating = reviews.length ? (reviews.reduce((a, t) => a + (t.rating ?? 5), 0) / reviews.length) : 5;
const ratingTxt = avgRating.toFixed(1).replace('.', ',');
const tcard = t => `<li class="tcard"><blockquote><div class="tcard__stars" aria-label="${t.rating ?? 5} αστέρια">${stars(t.rating)}</div><p>«${esc(t.text)}»</p><footer><span class="tcard__avatar" aria-hidden="true">${esc((t.name || '?')[0])}</span><span><strong>${esc(t.name)}</strong><span class="muted">${esc(t.service || '')}</span></span></footer></blockquote></li>`;

function testimonialsBlock(title) {
  return `
<section class="section section--ink" aria-labelledby="t-h">
  <div class="wrap">
    <div class="shead">
      <div><p class="eyebrow">Κριτικές</p><h2 id="t-h" class="display-l reveal">${tx(title)}</h2></div>
      <div class="rating"><span class="rating__stars">${stars(5)}</span><span><strong>${ratingTxt}</strong> / 5 · ${reviews.length} κριτικές</span></div>
    </div>
  </div>
  <div class="tcarousel" data-carousel>
    <ul class="tcarousel__track" data-track>${reviews.map(tcard).join('')}</ul>
    <div class="wrap tcarousel__ctrl"><button class="iconbtn" data-prev aria-label="Προηγούμενη">${icon('left')}</button><button class="iconbtn" data-next aria-label="Επόμενη">${icon('right')}</button><a class="link" href="/testimonial/">Όλες οι κριτικές ${icon('arrow')}</a></div>
  </div>
</section>`;
}

function bookingCta(title) {
  const c = P.cta || {};
  return `
<section class="section">
  <div class="wrap">
    <div class="cta-band reveal">
      <div>
        <p class="eyebrow">${esc(c.eyebrow)}</p>
        <h2 class="display-l">${tx(title || c.title)}</h2>
        <p class="muted">${tx(c.text)}</p>
      </div>
      <div class="cta-band__actions">
        <a class="btn btn--red btn--lg" href="/contacts/#booking">Online ραντεβού ${icon('arrow')}</a>
        <a class="btn btn--ghost btn--lg" href="${S.phoneHref}">${icon('phone')} ${esc(S.phone)}</a>
      </div>
    </div>
  </div>
</section>`;
}

const faqList = items => `<div class="faq">${items.map((f, i) => `<details class="faq__item" ${i === 0 ? 'open' : ''}><summary><span>${esc(f.question)}</span><i>${icon('plus')}</i></summary><div class="faq__a"><p>${tx(f.answer)}</p></div></details>`).join('')}</div>`;

function calculator() {
  const c = P.home.calculator;
  const row = (id, label, min, max, step, val, unit) => `
    <label class="calc__row"><span class="calc__lbl">${label}</span><output class="calc__val mono" for="${id}" data-out="${id}">${val}</output><span class="calc__unit">${unit}</span>
      <input type="range" id="${id}" name="${id}" min="${min}" max="${max}" step="${step}" value="${val}" data-calc></label>`;
  return `
<section class="section section--paper" id="calculator" aria-labelledby="calc-h">
  <div class="wrap calc">
    <div class="calc__intro">
      <p class="eyebrow eyebrow--dark">${esc(c.eyebrow)}</p>
      <h2 id="calc-h" class="display-l reveal">${tx(c.title)}</h2>
      <p>${tx(c.text)}</p>
      <p class="small muted">${tx(c.note)}</p>
    </div>
    <form class="calc__panel" data-calc-form onsubmit="return false">
      ${row('km', 'Χιλιόμετρα / μήνα', 300, 5000, 100, c.kmPerMonth, 'km')}
      ${row('cons', 'Κατανάλωση βενζίνης', 4, 16, 0.5, c.consumption, 'l/100km')}
      ${row('pp', 'Τιμή βενζίνης', 1.4, 2.4, 0.01, c.petrolPrice, '€/l')}
      ${row('lp', 'Τιμή υγραερίου', 0.6, 1.3, 0.01, c.lpgPrice, '€/l')}
      ${row('inst', 'Κόστος εγκατάστασης', 600, 2500, 50, c.installCost, '€')}
      <div class="calc__result" aria-live="polite">
        <div><span class="calc__k">Οικονομία / μήνα</span><strong class="calc__big" data-res="month">—</strong></div>
        <div><span class="calc__k">Οικονομία / χρόνο</span><strong data-res="year">—</strong></div>
        <div><span class="calc__k">Απόσβεση</span><strong data-res="payback">—</strong></div>
        <div class="calc__bar" aria-hidden="true"><span data-res="bar"></span></div>
        <a class="btn btn--red" href="/contacts/#booking">Ζητήστε προσφορά ${icon('arrow')}</a>
      </div>
    </form>
  </div>
</section>`;
}

const statsBlock = () => `<div class="stats">${(S.stats || []).map(s => `<div class="stat reveal"><strong class="stat__num" data-count="${+s.value}" data-format="${s.short ? 'k' : ''}" data-suffix="${esc(s.suffix)}">${s.short && s.value >= 1000 ? s.value / 1000 + 'K' : s.value}${esc(s.suffix)}</strong><span>${esc(s.label)}</span></div>`).join('')}</div>`;

// ---------- HOME ----------
{
  const H = P.home;
  const slides = H.heroSlides || [];
  const slidesHtml = (await Promise.all(slides.map(async (s, i) => {
    const tag = i === 0 ? 'h1' : 'h2';
    return `
  <article class="hslide${i === 0 ? ' is-active' : ''}" id="hslide-${i}" role="tabpanel" aria-roledescription="slide" aria-label="${i + 1} από ${slides.length}: ${esc(s.tab)}" aria-labelledby="htab-${i}"${i ? ' inert' : ''}>
    <div class="hslide__media">${await pic(s.image, { alt: '', sizes: '100vw', eager: i === 0, gray: !!s.grayscale, pos: s.focus, maxW: 2400 })}</div>
    <div class="wrap hslide__inner">
      <p class="eyebrow hero__eyebrow"><span class="dot"></span>${esc(s.eyebrow)}</p>
      <${tag} class="hero__title">${lines(s.title).map(l => `<span class="line"><span>${tx(l)}</span></span>`).join('')}</${tag}>
      <p class="hero__lead">${tx(s.lead)}</p>
      <div class="hero__actions">
        ${s.cta?.label ? `<a class="btn btn--red btn--lg" href="${esc(s.cta.link)}">${esc(s.cta.label)} ${icon('arrow')}</a>` : ''}
        ${s.cta2?.label ? `<a class="btn btn--glass btn--lg" href="${esc(s.cta2.link)}">${esc(s.cta2.label)}</a>` : ''}
      </div>
      ${(s.chips || []).length ? `<dl class="hero__facts">${s.chips.map(c => `<div><dt>${esc(c.label)}</dt><dd>${esc(c.value)}</dd></div>`).join('')}</dl>` : ''}
    </div>
  </article>`;
  }))).join('');

  const lpgSvc = services.filter(s => s.group === 'lpg');
  const mechSvc = services.filter(s => s.group !== 'lpg');
  const A = P.about;
  page('/', {
    title: H.seoTitle, description: H.seoDescription, bodyClass: 'is-home', ogImage: undefined,
    body: `
<section class="hero" aria-roledescription="carousel" aria-label="Οι υπηρεσίες μας" data-hero style="--dur:${+H.slideSeconds || 7}s">
  ${slidesHtml}
  <div class="hero__grain" aria-hidden="true"></div>
  <div class="hero__ui">
    <div class="wrap hero__nav">
      <ol class="hero__tabs" role="tablist" aria-label="Επιλογή διαφάνειας" style="grid-template-columns:repeat(${slides.length},minmax(0,1fr))">
        ${slides.map((s, i) => `<li><button role="tab" id="htab-${i}" aria-controls="hslide-${i}" aria-selected="${i === 0}" data-goto="${i}"><span class="hero__tabno mono">${String(i + 1).padStart(2, '0')}</span><span class="hero__tablbl">${esc(s.tab)}</span><span class="hero__bar"><i></i></span></button></li>`).join('')}
      </ol>
      <div class="hero__ctrl">
        <span class="hero__count mono"><b data-cur>01</b> / ${String(slides.length).padStart(2, '0')}</span>
        <button class="iconbtn" data-hprev aria-label="Προηγούμενη">${icon('left')}</button>
        <button class="iconbtn" data-hplay aria-label="Παύση εναλλαγής"><svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="i-pause" d="M7 5h3v14H7zM14 5h3v14h-3z"/><path class="i-play" d="M8 5v14l11-7z"/></svg></button>
        <button class="iconbtn" data-hnext aria-label="Επόμενη">${icon('right')}</button>
      </div>
    </div>
  </div>
</section>

<div class="marquee" aria-label="Συστήματα LPG με τα οποία συνεργαζόμαστε">
  <div class="marquee__track">${Array(4).fill(S.brands || []).flat().map(b => `<span>${esc(b)}</span><i>✦</i>`).join('')}</div>
</div>

<section class="section" id="intro">
  <div class="wrap split">
    <div class="split__media reveal-img">${await pic(H.intro.image, { alt: '', sizes: '(min-width: 900px) 50vw, 100vw' })}${H.intro.badge ? `<span class="badge-float mono">${esc(H.intro.badge)}</span>` : ''}</div>
    <div class="split__text">
      <p class="eyebrow">${esc(H.intro.eyebrow)}</p>
      <h2 class="display-l reveal">${tx(H.intro.title)}</h2>
      <p class="lead">${tx(H.intro.lead)}</p>
      <p>${tx(H.intro.text)}</p>
      <ul class="ticks">${(H.intro.bullets || []).map(b => `<li>${icon('check')} ${esc(b)}</li>`).join('')}</ul>
      <a class="link" href="/synergeio-autokiniton-ilioupoli/">Γνωρίστε μας ${icon('arrow')}</a>
    </div>
  </div>
</section>

<section class="section section--ink" aria-labelledby="svc-h">
  <div class="wrap">
    <div class="shead">
      <div><p class="eyebrow">${esc(H.servicesSection.eyebrow)}</p><h2 id="svc-h" class="display-l reveal">${tx(H.servicesSection.title)}</h2></div>
      <p class="muted shead__aside">${tx(H.servicesSection.text)}</p>
    </div>
    ${lpgSvc.length ? `<h3 class="sublabel mono"><span>01</span> Υγραεριοκίνηση LPG</h3>${await serviceCards(lpgSvc)}` : ''}
    ${mechSvc.length ? `<h3 class="sublabel mono"><span>02</span> Γενικό συνεργείο</h3>${await serviceCards(mechSvc, { compact: true })}` : ''}
  </div>
</section>

<section class="section stats-sec" aria-label="Η εμπειρία μας σε αριθμούς"><div class="wrap">${statsBlock()}</div></section>

${calculator()}

<section class="section" aria-labelledby="tank-h">
  <div class="wrap split split--rev">
    <div class="split__media reveal-img">${await pic(H.tank.image, { alt: '', sizes: '(min-width: 900px) 50vw, 100vw' })}</div>
    <div class="split__text">
      <p class="eyebrow">${esc(H.tank.eyebrow)}</p>
      <h2 id="tank-h" class="display-l reveal">${tx(H.tank.title)}</h2>
      <p class="lead">${tx(H.tank.lead)}</p>
      <ol class="steps">${(H.tank.steps || []).map((s, i) => `<li><span class="mono">${String(i + 1).padStart(2, '0')}</span><div><strong>${esc(s.title)}</strong><p>${esc(s.text)}</p></div></li>`).join('')}</ol>
      ${H.tank.button?.label ? `<a class="btn btn--red" href="${esc(H.tank.button.link)}">${esc(H.tank.button.label)} ${icon('arrow')}</a>` : ''}
    </div>
  </div>
</section>

<section class="section section--ink" aria-labelledby="why-h">
  <div class="wrap">
    <div class="shead"><div><p class="eyebrow">${esc(H.why.eyebrow)}</p><h2 id="why-h" class="display-l reveal">${tx(H.why.title)}</h2></div></div>
    <div class="bento">
      <div class="bento__cell bento__cell--img">${await pic(H.why.image, { alt: '', sizes: '(min-width: 900px) 50vw, 100vw' })}<span class="bento__cap mono">${esc(H.why.caption)}</span></div>
      ${(A.advantages || []).slice(0, 3).map((a, i) => `<div class="bento__cell reveal"><span class="bento__ico">${icon(['user', 'euro', 'shield'][i % 3])}</span><h3>${esc(a.title)}</h3><p>${esc(a.text)}</p></div>`).join('')}
      <a class="bento__cell bento__cell--rate reveal" href="/testimonial/"><span class="rating__stars">${stars(5)}</span><strong>${ratingTxt}</strong><p>Μέση βαθμολογία από τους πελάτες μας. <span class="link">Διαβάστε τις κριτικές ${icon('arrow')}</span></p></a>
    </div>
  </div>
</section>

${testimonialsBlock(H.testimonialsTitle)}

<section class="section" aria-labelledby="faq-h">
  <div class="wrap faq-wrap">
    <div><p class="eyebrow">${esc(H.faq.eyebrow)}</p><h2 id="faq-h" class="display-l reveal">${tx(H.faq.title)}</h2><a class="link" href="/faq/">Όλες οι ερωτήσεις ${icon('arrow')}</a></div>
    ${faqList((P.faq.items || []).slice(0, +H.faq.count || 5))}
  </div>
</section>

${bookingCta()}`,
  });
}

// ---------- SERVICES ----------
{
  const SP = P.services;
  page('/services/', {
    title: SP.seoTitle, description: SP.seoDescription, crumbs: [['Υπηρεσίες', '/services/']],
    body: `${await pageHero(SP.hero, [['Υπηρεσίες', '/services/']])}
<section class="section"><div class="wrap">${await serviceCards(services)}</div></section>
${bookingCta(SP.ctaTitle)}`,
  });
  for (const s of services) {
    const route = `/car-services/${s.slug}/`;
    const crumbs = [['Υπηρεσίες', '/services/'], [s.shortTitle || s.title, route]];
    const others = services.filter(x => x.slug !== s.slug);
    page(route, {
      title: `${s.title} στην Ηλιούπολη | ${S.name}`, description: s.seoDescription || s.short, crumbs,
      schema: [{ '@context': 'https://schema.org', '@type': 'Service', name: s.title, description: s.seoDescription || s.short, provider: { '@id': SITE_URL + '/#business' }, areaServed: S.address.city }],
      body: `${await pageHero({ eyebrow: `Υπηρεσία ${s.no}`, lead: s.lead, image: s.image }, crumbs, { title: esc(s.title) })}
<section class="section">
  <div class="wrap article-grid">
    <article class="prose">
      <figure class="prose__fig reveal-img">${await pic(s.image, { alt: s.title, sizes: '(min-width: 1000px) 60vw, 100vw' })}</figure>
      ${mdHtml(s.body)}
    </article>
    <aside class="aside">
      <div class="aside__card aside__card--red">
        <p class="eyebrow">Ραντεβού</p>
        <h3>Χρειάζεστε ${esc((s.shortTitle || s.title).toLowerCase())};</h3>
        <p>Καλέστε μας ή κλείστε online — σας απαντάμε την ίδια μέρα.</p>
        <a class="btn btn--light" href="/contacts/?service=${s.slug}#booking">Κλείστε ραντεβού ${icon('arrow')}</a>
        <a class="aside__phone" href="${S.phoneHref}">${icon('phone')} ${esc(S.phone)}</a>
      </div>
      <nav class="aside__card" aria-label="Υπηρεσίες">
        <p class="eyebrow">Όλες οι υπηρεσίες</p>
        <ul class="aside__list">${services.map(x => `<li><a href="/car-services/${x.slug}/"${x.slug === s.slug ? ' aria-current="page"' : ''}><span class="mono">${x.no}</span>${esc(x.title)}</a></li>`).join('')}</ul>
      </nav>
      <div class="aside__card"><p class="eyebrow">Ωράριο</p><p class="aside__hours">${esc(S.hoursLabel)}</p><span class="status status--lg" data-open-status><i></i><span>Ωράριο</span></span></div>
    </aside>
  </div>
</section>
${others.length ? `<section class="section section--ink"><div class="wrap"><div class="shead"><div><p class="eyebrow">Δείτε επίσης</p><h2 class="display-m">Άλλες υπηρεσίες</h2></div></div>${await serviceCards(others.slice(0, 3), { compact: true })}</div></section>` : ''}
${bookingCta()}`,
    });
  }
}

// ---------- ABOUT ----------
{
  const A = P.about;
  const crumbs = [['Το συνεργείο', '/synergeio-autokiniton-ilioupoli/']];
  const team = await Promise.all((A.team || []).map(async t => `<figure class="team__card reveal">${await pic(t.image, { alt: t.name, sizes: '(min-width: 800px) 40vw, 100vw', maxW: 1200, gray: true })}<figcaption><strong>${esc(t.name)}</strong><span class="mono">${esc(t.role)}</span></figcaption></figure>`));
  page('/synergeio-autokiniton-ilioupoli/', {
    title: A.seoTitle, description: A.seoDescription, crumbs,
    body: `${await pageHero(A.hero, crumbs)}
<section class="section">
  <div class="wrap split">
    <div class="split__text">
      <p class="eyebrow">${esc(A.intro.eyebrow)}</p>
      <h2 class="display-l reveal">${tx(A.intro.title)}</h2>
      <p class="lead">${tx(A.intro.lead)}</p>
      <p>${tx(A.intro.text)}</p>
    </div>
    <div class="split__media reveal-img">${await pic(A.intro.image, { alt: '', sizes: '(min-width: 900px) 50vw, 100vw' })}</div>
  </div>
</section>
<section class="section section--ink">
  <div class="wrap mvv">
    <div class="mvv__item reveal"><span class="mono">01 / Αποστολή</span><p>${tx(A.mission)}</p></div>
    <div class="mvv__item reveal"><span class="mono">02 / Όραμα</span><p>${tx(A.vision)}</p></div>
    <div class="mvv__item reveal"><span class="mono">03 / Αξίες</span><ul class="values">${(A.values || []).map(v => `<li><strong>${esc(v.title)}</strong> ${esc(v.text)}</li>`).join('')}</ul></div>
  </div>
</section>
<section class="section">
  <div class="wrap">
    <div class="shead"><div><p class="eyebrow">Πλεονεκτήματα</p><h2 class="display-l reveal">${tx(A.advantagesTitle)}</h2></div><p class="muted shead__aside">${tx(A.advantagesText)}</p></div>
    <div class="adv">${(A.advantages || []).map((a, i) => `<div class="adv__item reveal"><span class="adv__no mono">${String(i + 1).padStart(2, '0')}</span><h3>${esc(a.title)}</h3><p>${esc(a.text)}</p></div>`).join('')}</div>
  </div>
</section>
<section class="section section--paper">
  <div class="wrap">
    <div class="shead"><div><p class="eyebrow eyebrow--dark">Η ομάδα</p><h2 class="display-l reveal">${tx(A.teamTitle)}</h2></div><p class="shead__aside">${tx(A.teamText)}</p></div>
    <div class="team">${team.join('')}${A.teamImage ? `<div class="team__shop reveal-img">${await pic(A.teamImage, { alt: '', sizes: '(min-width: 900px) 40vw, 100vw' })}</div>` : ''}</div>
  </div>
</section>
<section class="section stats-sec"><div class="wrap">${statsBlock()}</div></section>
${bookingCta(A.ctaTitle)}`,
  });
}

// ---------- OUR WORK + POSTS ----------
{
  const W = P['our-work'];
  const crumbs = [['Δουλειές μας', '/our-work/']];
  const cards = await Promise.all(posts.map(async (p, i) => `
    <a class="pcard reveal ${i === 0 ? 'pcard--feature' : ''}" href="${p.route}">
      <div class="pcard__media">${await pic(p.image, { alt: p.title, sizes: i === 0 ? '(min-width: 900px) 66vw, 100vw' : '(min-width: 900px) 33vw, 100vw' })}</div>
      <div class="pcard__body"><time class="mono" datetime="${new Date(p.date).toISOString()}">${fmtDate(p.date)}</time><h2>${esc(p.title)}</h2><p>${esc(p.excerpt)}</p><span class="link">Διαβάστε ${icon('arrow')}</span></div>
    </a>`));
  page('/our-work/', {
    title: W.seoTitle, description: W.seoDescription, crumbs,
    body: `${await pageHero(W.hero, crumbs)}
<section class="section"><div class="wrap"><div class="pgrid">${cards.join('')}</div></div></section>
${bookingCta()}`,
  });
  for (const p of posts) {
    const pc = [...crumbs, [p.title, p.route]];
    page(p.route, {
      title: `${p.title} | ${S.name}`, description: p.seoDescription || p.excerpt, crumbs: pc,
      schema: [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, datePublished: new Date(p.date).toISOString(), author: { '@type': 'Organization', name: S.legal }, publisher: { '@id': SITE_URL + '/#business' } }],
      body: `${await pageHero({ eyebrow: `<time datetime="${new Date(p.date).toISOString()}">${fmtDate(p.date)}</time>`, image: p.image, grayscale: false }, pc, { title: esc(p.title) })}
<section class="section"><div class="wrap article-grid">
  <article class="prose">${mdHtml(p.body)}</article>
  <aside class="aside"><div class="aside__card aside__card--red"><p class="eyebrow">Ενδιαφέρεστε;</p><h3>Ζητήστε προσφορά για το δικό σας αυτοκίνητο</h3><a class="btn btn--light" href="/contacts/#booking">Επικοινωνία ${icon('arrow')}</a><a class="aside__phone" href="${S.phoneHref}">${icon('phone')} ${esc(S.phone)}</a></div>
  ${posts.length > 1 ? `<nav class="aside__card" aria-label="Άλλα άρθρα"><p class="eyebrow">Περισσότερα</p><ul class="aside__list">${posts.filter(x => x !== p).map(x => `<li><a href="${x.route}">${esc(x.title)}</a></li>`).join('')}</ul></nav>` : ''}</aside>
</div></section>
${bookingCta()}`,
    });
  }
}

// ---------- GALLERY ----------
{
  const G = P.gallery;
  const crumbs = [['Gallery', '/gallery/']];
  const items = G.items || [];
  const cats = (G.categories || []).filter(c => items.some(i => (i.categories || []).includes(c.id)));
  const label = it => it.caption || (G.categories || []).find(c => (it.categories || []).includes(c.id))?.label || S.name;
  const tiles = await Promise.all(items.map(async it => {
    const r = await img(it.image, { maxW: 2400 });
    return `<li class="gtile" data-cats="${esc((it.categories || []).join(' '))}"><button type="button" data-full="${r.largest}" data-caption="${esc(label(it))}" aria-label="Μεγέθυνση: ${esc(label(it))}">${await pic(it.image, { alt: label(it), sizes: '(min-width: 1100px) 25vw, (min-width: 700px) 33vw, 50vw', maxW: 1200 })}<span class="gtile__cap mono">${esc(label(it))}</span></button></li>`;
  }));
  page('/gallery/', {
    title: G.seoTitle, description: G.seoDescription, crumbs,
    body: `${await pageHero(G.hero, crumbs)}
<section class="section">
  <div class="wrap">
    <div class="chips" role="toolbar" aria-label="Φίλτρο κατηγοριών" data-filter>
      <button class="chip" aria-pressed="true" data-cat="*">Όλα <span>${items.length}</span></button>
      ${cats.map(c => `<button class="chip" aria-pressed="false" data-cat="${esc(c.id)}">${esc(c.label)} <span>${items.filter(i => (i.categories || []).includes(c.id)).length}</span></button>`).join('')}
    </div>
    <ul class="gallery" data-gallery>${tiles.join('')}</ul>
  </div>
</section>
<dialog class="lightbox" data-lightbox aria-label="Προβολή φωτογραφίας">
  <figure><img alt="" data-lb-img><figcaption class="mono" data-lb-cap></figcaption></figure>
  <button class="iconbtn lightbox__close" data-lb-close aria-label="Κλείσιμο">${icon('close')}</button>
  <button class="iconbtn lightbox__prev" data-lb-prev aria-label="Προηγούμενη">${icon('left')}</button>
  <button class="iconbtn lightbox__next" data-lb-next aria-label="Επόμενη">${icon('right')}</button>
</dialog>
${bookingCta()}`,
  });
}

// ---------- TESTIMONIALS ----------
{
  const T = P.testimonials;
  const crumbs = [['Κριτικές', '/testimonial/']];
  page('/testimonial/', {
    title: T.seoTitle, description: T.seoDescription, crumbs,
    schema: reviews.map(t => ({ '@context': 'https://schema.org', '@type': 'Review', itemReviewed: { '@id': SITE_URL + '/#business' }, author: { '@type': 'Person', name: t.name }, reviewRating: { '@type': 'Rating', ratingValue: String(t.rating ?? 5), bestRating: '5' }, reviewBody: t.text })),
    body: `${await pageHero(T.hero, crumbs)}
<section class="section"><div class="wrap">
  <div class="rating rating--big reveal"><strong>${ratingTxt}</strong><span class="rating__stars">${stars(5)}</span><span class="muted">Μέση βαθμολογία από ${reviews.length} κριτικές</span></div>
  <ul class="tgrid">${reviews.map(tcard).join('')}</ul>
</div></section>
${bookingCta()}`,
  });
}

// ---------- FAQ ----------
{
  const F = P.faq;
  const crumbs = [['Συχνές ερωτήσεις', '/faq/']];
  page('/faq/', {
    title: F.seoTitle, description: F.seoDescription, crumbs,
    schema: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: (F.items || []).map(f => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) }],
    body: `${await pageHero(F.hero, crumbs)}
<section class="section"><div class="wrap faq-wrap">
  <div class="faq-side"><p class="eyebrow">Έχετε κάποια απορία;</p><h2 class="display-m">${tx(F.sideTitle)}</h2><a class="btn btn--red" href="/contacts/#booking">Στείλτε ερώτηση ${icon('arrow')}</a><a class="link" href="${S.phoneHref}">${icon('phone')} ${esc(S.phone)}</a></div>
  ${faqList(F.items || [])}
</div></section>
${calculator()}`,
  });
}

// ---------- CONTACT ----------
{
  const K = P.contact;
  const crumbs = [['Επικοινωνία', '/contacts/']];
  page('/contacts/', {
    title: K.seoTitle, description: K.seoDescription, crumbs,
    body: `${await pageHero(K.hero, crumbs)}
<section class="section"><div class="wrap contact">
  <div class="contact__info">
    <a class="ccard" href="${S.phoneHref}">${icon('phone')}<span class="ccard__k">Τηλέφωνο</span><strong>${esc(S.phone)}</strong></a>
    <a class="ccard" href="mailto:${esc(S.email)}">${icon('mail')}<span class="ccard__k">E-mail</span><strong>${esc(S.email)}</strong></a>
    <a class="ccard" href="${S.mapsUrl}" target="_blank" rel="noopener">${icon('pin')}<span class="ccard__k">Διεύθυνση</span><strong>${esc(S.address.street)}<br>${esc(S.address.area)}, ${esc(S.address.zip)}</strong></a>
    <div class="ccard ccard--hours">${icon('clock')}<span class="ccard__k">Ωράριο λειτουργίας</span>
      <ul class="hours" data-hours>${(S.hours || []).map(h => `<li data-day="${DAY_IDX[h.day]}"><span>${esc(h.day)}</span><span class="mono">${h.closed ? 'Κλειστά' : `${esc(h.open)} – ${esc(h.close)}`}</span></li>`).join('')}</ul>
      <span class="status status--lg" data-open-status><i></i><span>Ωράριο</span></span>
    </div>
  </div>
  <form class="booking" id="booking" data-booking data-success="${esc(K.successMessage)}" novalidate>
    <p class="eyebrow">Online ραντεβού</p>
    <h2 class="display-m">${tx(K.formTitle)}</h2>
    <div class="fgrid">
      <label class="field"><span>Ονοματεπώνυμο *</span><input name="name" autocomplete="name" required></label>
      <label class="field"><span>Τηλέφωνο *</span><input name="phone" type="tel" autocomplete="tel" inputmode="tel" required pattern="[0-9 +()-]{10,}"></label>
      <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email"></label>
      <label class="field"><span>Αυτοκίνητο (μάρκα / μοντέλο)</span><input name="car" placeholder="π.χ. Toyota Corolla 1.6"></label>
      <label class="field field--full"><span>Υπηρεσία</span><select name="service" data-service-select><option value="">Επιλέξτε υπηρεσία…</option>${services.map(s => `<option value="${s.slug}">${esc(s.title)}</option>`).join('')}<option value="other">Άλλο</option></select></label>
      <label class="field"><span>Προτιμώμενη ημέρα</span><input name="date" type="date" data-min-today></label>
      <label class="field"><span>Ώρα</span><select name="time"><option>Πρωί (08:00–12:00)</option><option>Μεσημέρι (12:00–17:00)</option></select></label>
      <label class="field field--full"><span>Μήνυμα</span><textarea name="message" rows="4" placeholder="Περιγράψτε σύντομα τι χρειάζεστε…"></textarea></label>
      <label class="hp" aria-hidden="true">Εταιρεία<input name="company" tabindex="-1" autocomplete="off"></label>
      <label class="check field--full"><input type="checkbox" name="consent" required><span>Συμφωνώ με την <a href="/privacy-policy/">πολιτική απορρήτου</a> *</span></label>
    </div>
    <button class="btn btn--red btn--lg" type="submit">Αποστολή αιτήματος ${icon('arrow')}</button>
    <p class="booking__note small muted" data-booking-msg role="status">${esc(K.formNote)}</p>
  </form>
</div></section>
<section class="map" aria-label="Χάρτης">
  <iframe title="Χάρτης – ${esc(S.address.street)}" src="${S.mapsEmbed}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>
  <a class="btn btn--red map__btn" href="${S.mapsUrl}" target="_blank" rel="noopener">${icon('pin')} Οδηγίες στο Google Maps</a>
</section>`,
  });
}

// ---------- PRIVACY + 404 ----------
page('/privacy-policy/', {
  title: `${privacy.title} | ${S.name}`, description: privacy.seoDescription || '', crumbs: [['Πολιτική απορρήτου', '/privacy-policy/']],
  body: `<section class="section section--top"><div class="wrap narrow">${crumbsHtml([['Πολιτική απορρήτου', '/privacy-policy/']])}<h1 class="display-l">${esc(privacy.title)}</h1><article class="prose">${mdHtml(privacy.body)}</article></div></section>`,
});
page('/404.html', {
  title: `Η σελίδα δεν βρέθηκε | ${S.name}`, description: 'Η σελίδα δεν βρέθηκε.',
  body: `<section class="section section--top nf"><div class="wrap narrow"><p class="mono red">ERROR 404 · CHECK ENGINE</p><h1 class="display-xl">Αυτή η σελίδα<br>βγήκε εκτός δρόμου.</h1><p class="lead">Η διεύθυνση που ψάχνετε δεν υπάρχει. Ας σας επιστρέψουμε στον σωστό δρόμο.</p><div class="hero__actions"><a class="btn btn--red btn--lg" href="/">Αρχική ${icon('arrow')}</a><a class="btn btn--ghost btn--lg" href="/contacts/">Επικοινωνία</a></div></div></section>`,
});

// ---------- write output ----------
await fs.rm(DIST, { recursive: true, force: true });
await fs.cp(STATIC, DIST, { recursive: true });
const IMG_OUT = path.join(DIST, 'assets', 'img');
await fs.mkdir(IMG_OUT, { recursive: true });
await Promise.all([...usedImg].map(n => fs.copyFile(path.join(CACHE, n), path.join(IMG_OUT, n))));
await fs.writeFile(path.join(IMG_OUT, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0b0b0c"/><path d="M12 40c6-10 14-16 26-16 6 0 10 2 14 6" fill="none" stroke="#e32b2b" stroke-width="5" stroke-linecap="round"/><circle cx="22" cy="44" r="5" fill="#e32b2b"/><circle cx="44" cy="44" r="5" fill="#e32b2b"/></svg>`);
await sharp(Buffer.from(await fs.readFile(path.join(IMG_OUT, 'favicon.svg')))).resize(180, 180).png().toFile(path.join(IMG_OUT, 'apple-touch-icon.png'));
await sharp(srcFile(S.ogImage)).resize(1200, 630, { fit: 'cover', position: 'left' }).jpeg({ quality: 82 }).toFile(path.join(IMG_OUT, 'og-default.jpg'));
for (const p of pages) {
  const out = p.route.endsWith('.html') ? path.join(DIST, p.route) : path.join(DIST, p.route, 'index.html');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, render(p));
}
await fs.writeFile(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.filter(p => !p.route.endsWith('.html')).map(p => `  <url><loc>${SITE_URL}${encodeURI(p.route)}</loc></url>`).join('\n')}\n</urlset>\n`);
await fs.writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
console.log(`✓ Built ${pages.length} pages, ${imgCache.size} images in ${((Date.now() - t0) / 1000).toFixed(1)}s → dist/`);
