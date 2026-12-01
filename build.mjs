// Builds the portfolio into ./docs (served by GitHub Pages).
//
//   website-porto/<NN-Series-Name>/<NNN-photo>.jpg   →   docs/<series-name>/index.html
//
// Folder number sets series order, file number sets photo order.
// Prefix a folder or file with "_" to leave it out of the site.
// Only new or changed photos are re-encoded, so rebuilds are quick.

import fs from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await fs.readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
const PHOTOS = path.join(ROOT, config.photosDir || 'website-porto');
const OUT = path.join(ROOT, config.outDir || 'docs');
const IMG_OUT = path.join(OUT, 'img');
const CACHE_FILE = path.join(ROOT, '.cache', 'images.json');
// --quick: write pages using only images already encoded (no encoding, no cleanup)
const QUICK = process.argv.includes('--quick');

const WIDTHS = [480, 960, 1600];          // srcset widths
const WEBP = { quality: 76, effort: 5, smartSubsample: true };
const SHARPEN = { sigma: 0.6, m1: 0.5, m2: 1.5 };  // light output sharpening after downscaling
const xmlEsc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const RIGHTS = `© ${config.name}. All rights reserved.`;
// copyright travels inside every web image (XMP: tiny, no camera data or location)
const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/"><dc:creator><rdf:Seq><rdf:li>${xmlEsc(config.name)}</rdf:li></rdf:Seq></dc:creator><dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(RIGHTS)}</rdf:li></rdf:Alt></dc:rights><xmpRights:Marked>True</xmpRights:Marked></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
const SETTINGS = JSON.stringify({ WIDTHS, WEBP, SHARPEN, icc: 'p3', XMP }); // changing these re-encodes everything
const IMAGE_EXT = /\.(jpe?g|png|tiff?|webp)$/i;

// ---------- helpers ----------
const leadNum = (s) => { const m = s.match(/^(\d+)/); return m ? Number(m[1]) : Infinity; };
const byLeadNum = (a, b) => leadNum(a) - leadNum(b) || a.localeCompare(b, undefined, { numeric: true });
const slugify = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const titleOf = (dir) => dir.replace(/^\d+[-_ ]*/, '').replace(/[-_]+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hash = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
const visible = (name) => !name.startsWith('.') && !name.startsWith('_');

// ---------- scan photos ----------
if (!existsSync(PHOTOS)) throw new Error(`Photos folder not found: ${PHOTOS}`);

const dirs = (await fs.readdir(PHOTOS, { withFileTypes: true }))
  .filter((d) => d.isDirectory() && visible(d.name))
  .map((d) => d.name)
  .sort(byLeadNum);

const usedSlugs = new Set();
const series = [];
for (const dir of dirs) {
  const override = (config.series || {})[dir] || {};
  const files = (await fs.readdir(path.join(PHOTOS, dir)))
    .filter((f) => visible(f) && IMAGE_EXT.test(f))
    .sort(byLeadNum);
  if (!files.length) continue;

  let slug = override.slug || slugify(titleOf(dir)) || slugify(dir);
  for (let i = 2; usedSlugs.has(slug); i++) slug = `${slugify(titleOf(dir))}-${i}`;
  usedSlugs.add(slug);

  const photos = files.map((file) => ({
    file,
    rel: path.join(dir, file),
    abs: path.join(PHOTOS, dir, file),
    base: slugify(file.replace(IMAGE_EXT, '')),
    slug,
  }));
  const coverIdx = Math.max(0, override.cover ? files.indexOf(override.cover) : 0);
  if (override.cover && files.indexOf(override.cover) < 0) console.warn(`  ! cover "${override.cover}" not found in ${dir}, using the first photo`);
  series.push({ dir, slug, title: override.title || titleOf(dir), photos, coverIdx });
}
series.forEach((s, i) => (s.num = pad(i + 1)));

// ---------- images ----------
let cache = {};
try { cache = JSON.parse(await fs.readFile(CACHE_FILE, 'utf8')); } catch {}
const saveCache = async () => {
  await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
  await fs.writeFile(CACHE_FILE, JSON.stringify(cache));
};

const toHex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const meanColor = async (file) => {
  const { channels: [r, g, b] } = await sharp(file).stats();
  return toHex({ r: r.mean, g: g.mean, b: b.mean });
};

async function processPhoto(p) {
  const st = statSync(p.abs);
  const dir = path.join(IMG_OUT, p.slug);
  const hit = cache[p.rel];
  if (QUICK) return hit && hit.variants.every((v) => existsSync(path.join(dir, v.file))) ? { ...hit, fresh: false } : { missing: true };
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.settings === SETTINGS
      && hit.variants.every((v) => existsSync(path.join(dir, v.file)))) {
    if (hit.colorFrom !== 'mean') { hit.color = await meanColor(path.join(dir, hit.variants[0].file)); hit.colorFrom = 'mean'; }
    return { ...hit, fresh: false };
  }

  const meta = await sharp(p.abs).metadata();
  const srcW = (meta.orientation || 1) >= 5 ? meta.height : meta.width;
  const widths = [...new Set(WIDTHS.map((w) => Math.min(w, srcW)))];

  await fs.mkdir(dir, { recursive: true });
  const variants = [];
  for (const w of widths) {
    const file = `${p.base}-${w}.webp`;
    const info = await sharp(p.abs)
      .rotate()                 // respect camera orientation
      .resize({ width: w })
      .sharpen(SHARPEN)
      .withIccProfile('p3')     // keep wide-gamut colour
      .withXmp(XMP)             // copyright notice; camera data and GPS are not carried over
      .webp(WEBP)
      .toFile(path.join(dir, file));
    variants.push({ w: info.width, h: info.height, file });
  }
  const color = await meanColor(path.join(dir, variants[0].file));
  const entry = { mtimeMs: st.mtimeMs, size: st.size, settings: SETTINGS, variants, color, colorFrom: 'mean' };
  cache[p.rel] = entry;
  return { ...entry, fresh: true };
}

const allPhotos = series.flatMap((s) => s.photos);
const workers = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)));
let done = 0, encoded = 0;
const t0 = Date.now();
const queue = [...allPhotos];
await Promise.all(Array.from({ length: workers }, async () => {
  for (let p; (p = queue.shift()); ) {
    try { Object.assign(p, await processPhoto(p)); }
    catch (err) { throw new Error(`Could not process ${p.rel}: ${err.message}`); }
    done++;
    if (p.fresh) {
      encoded++;
      if (encoded % 20 === 0) await saveCache();
      process.stdout.write(`\r  images ${done}/${allPhotos.length}  (${encoded} encoded)   `);
    }
  }
}));
if (encoded) process.stdout.write('\n');

if (QUICK) {
  for (const s of series) s.photos = s.photos.filter((p) => !p.missing);
  series.splice(0, series.length, ...series.filter((s) => s.photos.length));
  series.forEach((s, i) => { s.num = pad(i + 1); s.coverIdx = Math.min(s.coverIdx, s.photos.length - 1); });
  allPhotos.splice(0, allPhotos.length, ...series.flatMap((s) => s.photos));
}

// drop cache entries and image files that no longer belong to any photo
const liveRels = new Set(allPhotos.map((p) => p.rel));
if (!QUICK) for (const k of Object.keys(cache)) if (!liveRels.has(k)) delete cache[k];
await saveCache();

const expected = new Set(allPhotos.flatMap((p) => p.variants.map((v) => path.join(p.slug, v.file))));
let removed = 0;
if (!QUICK && existsSync(IMG_OUT)) {
  for (const d of await fs.readdir(IMG_OUT)) {
    const dp = path.join(IMG_OUT, d);
    if (!statSync(dp).isDirectory()) { await fs.rm(dp); continue; }
    for (const f of await fs.readdir(dp)) {
      if (!expected.has(path.join(d, f))) { await fs.rm(path.join(dp, f)); removed++; }
    }
    if (!(await fs.readdir(dp)).length) await fs.rm(dp, { recursive: true });
  }
}

// ---------- assets ----------
// everything in docs/ except img/ is regenerated on each build
await fs.mkdir(OUT, { recursive: true });
for (const f of await fs.readdir(OUT)) if (f !== 'img') await fs.rm(path.join(OUT, f), { recursive: true });
await fs.mkdir(path.join(OUT, 'assets'), { recursive: true });

const assets = {};
for (const f of ['style.css', 'site.js', 'fonts/archivo-latin.woff2']) {
  const buf = await fs.readFile(path.join(ROOT, 'src', f));
  const name = path.basename(f);
  await fs.writeFile(path.join(OUT, 'assets', name), buf);
  assets[name] = `assets/${name}?v=${hash(buf)}`;
}

// ---------- html ----------
const year = new Date().getFullYear();
const total = allPhotos.length;
const abs = (rel) => (config.siteUrl ? config.siteUrl.replace(/\/?$/, '/') + rel : '');

const srcset = (p, up) => p.variants.map((v) => `${up}img/${p.slug}/${v.file} ${v.w}w`).join(', ');
const largest = (p) => p.variants[p.variants.length - 1];
const mid = (p) => p.variants[Math.min(1, p.variants.length - 1)];
const ratio = (p) => (largest(p).w / largest(p).h).toFixed(4);

function page({ up, title, description, bodyClass = '', ogImage = '', current, home = false, body }) {
  return `<!doctype html>
<html lang="en" class="no-js ${bodyClass}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">${ogImage ? `\n<meta property="og:image" content="${esc(ogImage)}">\n<meta name="twitter:card" content="summary_large_image">` : ''}
<meta name="theme-color" content="#eeeeec" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f0f0f" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${up}assets/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}${assets['style.css']}">
<script>document.documentElement.classList.replace('no-js','js')</script>
<script src="${up}${assets['site.js']}" defer></script>
</head>
<body>
<header class="masthead">
  <a class="masthead__name" href="${up || './'}">${esc(config.name)}</a>${home ? '\n  <p class="masthead__now" data-now aria-hidden="true"></p>' : ''}
  <nav class="masthead__nav" aria-label="Main">
    <a href="${up || './'}"${current === 'work' ? ' aria-current="page"' : ' class="is-on"'}>Work</a>
    <a href="${esc(config.contactUrl)}">Contact</a>
  </nav>
</header>
${body}
</body>
</html>
`;
}

const loaded = `onload="this.classList.add('is-loaded')"`;

// home: a wall of photographs, a few from every series, each series opened by a large frame
const PER_SERIES = config.homePerSeries || 4;

function homePicks(s) {
  const chosen = ((config.series || {})[s.dir] || {}).home;
  if (Array.isArray(chosen) && chosen.length) {
    const idx = chosen.map((f) => s.photos.findIndex((p) => p.file === f)).filter((i) => i >= 0);
    if (idx.length) return idx;
  }
  const n = s.photos.length;
  const want = Math.min(PER_SERIES, n);
  return Array.from({ length: want }, (_, k) => (s.coverIdx + Math.round((k * n) / want)) % n);
}

function homePage() {
  const up = '';
  const index = series.map((s, i) => `    <a href="${s.slug}/" data-s="${i}" data-num="${s.num}" data-title="${esc(s.title)}" data-count="${s.photos.length}"><span class="series-index__num">${s.num}</span>${esc(s.title)}</a>`).join('\n');

  let eager = 6;
  const tiles = series.flatMap((s, si) => homePicks(s).map((pi, k) => {
    const p = s.photos[pi];
    const big = k === 0;
    const cls = ['tile', big && 'tile--big', big && (si % 2 ? 'tile--right' : 'tile--left'), k >= 3 && 'tile--extra'].filter(Boolean).join(' ');
    const sizes = big
      ? '(max-width: 599px) 100vw, (max-width: 899px) 50vw, (max-width: 1199px) 40vw, 34vw'
      : '(max-width: 599px) 50vw, (max-width: 899px) 25vw, (max-width: 1199px) 20vw, 17vw';
    const load = eager-- > 0 ? (si === 0 && big ? 'fetchpriority="high"' : '') : 'loading="lazy"';
    return `    <a class="${cls}" href="${s.slug}/#${pi + 1}" data-s="${si}" style="--c:${p.color}"><img src="img/${p.slug}/${p.variants[0].file}" srcset="${srcset(p, up)}" sizes="${sizes}" width="${largest(p).w}" height="${largest(p).h}" alt="${esc(s.title)}" ${load} decoding="async" draggable="false" ${loaded}></a>`;
  })).join('\n');

  const first = series[0].photos[series[0].coverIdx];
  return page({
    up,
    title: `${config.name} — Photographs`,
    description: `Photographs by ${config.name}. ${series.length} series, ${total} photographs.`,
    ogImage: abs(`img/${first.slug}/${mid(first).file}`),
    current: 'work',
    home: true,
    body: `<main class="home">
  <h1 class="sr-only">${esc(config.name)} — Photographs</h1>${config.intro ? `\n  <p class="home__intro">${esc(config.intro)}</p>` : ''}
  <div class="wall-wrap">
    <div class="wall" data-wall>
${tiles}
    </div>
  </div>
  <nav class="series-index" aria-labelledby="series-label">
    <h2 class="series-index__label" id="series-label">Series</h2>
    <div class="series-index__list">
${index}
    </div>
  </nav>
  <footer class="foot">
    <span>${total} photographs in ${series.length} series</span>
    <span>© ${year} ${esc(config.name)}. All rights reserved.</span>
  </footer>
</main>`,
  });
}

// series: one photo per screen, with a frame index alongside
function seriesPage(s, i) {
  const up = '../';
  const prev = series[(i - 1 + series.length) % series.length];
  const next = series[(i + 1) % series.length];
  const n = s.photos.length;

  const frames = s.photos.map((p, j) => {
    const L = largest(p);
    const sizes = L.w >= L.h
      ? '(max-width: 899px) 100vw, calc(100vw - 20rem)'
      : `(max-width: 899px) 100vw, calc((100vh - 6rem) * ${ratio(p)})`;
    return `  <figure class="frame" id="${j + 1}" data-frame>
    <div class="shot" style="--r:${ratio(p)};--c:${p.color}"><img src="${up}img/${p.slug}/${mid(p).file}" srcset="${srcset(p, up)}" sizes="${sizes}" width="${L.w}" height="${L.h}" alt="${esc(s.title)}, ${j + 1} of ${n}" ${j === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" draggable="false" ${loaded}></div>
  </figure>`;
  }).join('\n');

  const index = s.photos.map((_, j) => `<li><a href="#${j + 1}" data-goto="${j}"${j === 0 ? ' aria-current="true"' : ''}>${pad(j + 1)}</a></li>`).join('');
  const nc = next.photos[next.coverIdx];

  return page({
    up,
    title: `${s.title} — ${config.name}`,
    description: `${s.title}. ${n} photographs by ${config.name}.`,
    ogImage: abs(`img/${s.photos[s.coverIdx].slug}/${mid(s.photos[s.coverIdx]).file}`),
    bodyClass: 'is-gallery',
    body: `<aside class="caption">
  <p class="caption__num">${s.num}</p>
  <h1 class="caption__title">${esc(s.title)}</h1>
  <p class="caption__count"><span data-current>01</span><span class="caption__of"> / ${pad(n)}</span></p>
  <ol class="frames" aria-label="Photographs">${index}</ol>
  <button class="caption__toggle" type="button" data-grid-toggle aria-pressed="false">Overview</button>
  <nav class="caption__series" aria-label="Series">
    <a href="${up}${prev.slug}/"><span class="arrow">←</span> ${esc(prev.title)}</a>
    <a href="${up}${next.slug}/">${esc(next.title)} <span class="arrow">→</span></a>
  </nav>
</aside>
<main class="reel" data-reel>
${frames}
  <section class="frame frame--end" data-frame-end>
    <a class="next" href="${up}${next.slug}/">
      <span class="next__label">Next series</span>
      <span class="shot next__shot" style="--r:${ratio(nc)};--c:${nc.color}"><img src="${up}img/${nc.slug}/${mid(nc).file}" alt="" width="${largest(nc).w}" height="${largest(nc).h}" loading="lazy" decoding="async" draggable="false" ${loaded}></span>
      <span class="next__title"><span class="next__num">${next.num}</span>${esc(next.title)}</span>
    </a>
    <a class="next__back" href="${up}">All series</a>
  </section>
</main>`,
  });
}

function notFoundPage() {
  const home = config.siteUrl || '/';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found — ${esc(config.name)}</title>
<style>
  :root{--bg:#eeeeec;--fg:#151515;--mute:#8b8a86;color-scheme:light dark}
  @media (prefers-color-scheme:dark){:root{--bg:#0f0f0f;--fg:#e9e8e4;--mute:#7a7975}}
  body{margin:0;min-height:100svh;display:grid;place-content:center;gap:.5rem;padding:1.5rem;background:var(--bg);color:var(--fg);font:400 14px/1.4 "Helvetica Neue",Helvetica,Arial,sans-serif;text-align:center}
  p{margin:0;color:var(--mute)} a{color:var(--fg)}
</style>
</head>
<body>
  <p>This frame is missing.</p>
  <a href="${esc(home)}">Back to the work</a>
</body>
</html>
`;
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>rect{fill:#151515}@media (prefers-color-scheme:dark){rect{fill:#e9e8e4}}</style><rect x="10" y="5" width="12" height="22"/></svg>\n`;

await fs.writeFile(path.join(OUT, 'index.html'), homePage());
for (const [i, s] of series.entries()) {
  await fs.mkdir(path.join(OUT, s.slug), { recursive: true });
  await fs.writeFile(path.join(OUT, s.slug, 'index.html'), seriesPage(s, i));
}
await fs.writeFile(path.join(OUT, '404.html'), notFoundPage());
await fs.writeFile(path.join(OUT, 'favicon.svg'), favicon);
await fs.writeFile(path.join(OUT, '.nojekyll'), '');
if (config.cname) await fs.writeFile(path.join(OUT, 'CNAME'), config.cname.trim() + '\n');

console.log(`  ${series.length} series, ${total} photos → ${path.relative(ROOT, OUT)}/  (${encoded} encoded, ${removed} removed, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
