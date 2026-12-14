// Serves the built web app (apps/web/dist) from memory: hashed assets cached for a year, the HTML
// page never cached and never transformed by the CDN (`no-transform`), every page under a strict
// Content-Security-Policy. App routes get index.html with 200; any other path gets it with 404 so the
// app shows its not-found page and crawlers see the right status. Every page carries the link preview card
// for its language (og:image, og:url, og:locale, twitter:card) from config/share.json, and /token/<address>
// pages carry their own Open Graph title, written as escaped text. Files answer single byte ranges (206), which Safari needs to
// play the demo video. Files listed in `versionedFiles` (the demo video) live at a name carrying a hash of their
// content and are cached for a year; their plain name is an uncached redirect to it, so a CDN copy of an older
// version can never be served under the plain name.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pages, Share } from '../config.js';
import type { Translate } from '../i18n.js';
import { compilePages, pageContracts, pageText } from './pages.js';

/** What every page says before the app runs (decision 0071): titles, links and contracts for the summary in #root. */
export interface PageSite {
  pages: ReturnType<typeof compilePages>;
  links: Pages['links'];
  contracts: { label: string; address: string }[];
  explorer: string;
  /** Fills {symbol} in page descriptions (the token plans are paid in). */
  symbol: string;
}

/** What a page needs to describe its link preview card. */
export interface PageCard {
  share: Share;
  /** Language of this response; picks the card image and og:locale. */
  locale: string;
  /** Language served without `?lang=`, so its og:url carries none. */
  defaultLocale: string;
  /** Served path of each card image (content-hashed when the image is a versioned file). */
  images: Record<string, string>;
}

export interface WebOptions {
  dir: string;
  assetMaxAgeSeconds: number;
  fileMaxAgeSeconds: number;
  contentSecurityPolicy: string;
  /** Paths served under a content-hashed name, with the plain path redirecting there. */
  versionedFiles: string[];
  /** Full commit hash of the running build, served at /version.json. */
  commit: string;
  tag: string;
  share: Share;
  defaultLocale: string;
  /** config/pages.json with the facts its summaries name: the explorer, mainnet.json `kawal` and the plans token symbol. */
  page: { pages: Pages; explorer: string; kawal: Record<string, unknown>; symbol: string };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.tgz': 'application/gzip',
  '.zip': 'application/zip',
  '.mp4': 'video/mp4',
  '.srt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

/** Paths the web app renders; everything else is its 404 page. */
const APP_ROUTES = [/^\/$/, /^\/tx(\/0x[0-9a-fA-F]{64})?\/?$/, /^\/tokens\/?$/, /^\/swap\/?$/, /^\/(approvals|lend)(\/[0-9A-Za-z.-]{1,253})?\/?$/, /^\/(watch|status|stats|docs|judge|pitch|plans)\/?$/, /^\/token\/[^/]+\/?$/];
const TOKEN_ROUTE = /^\/token\/(0x[0-9a-fA-F]{40})\/?$/;

interface StaticFile {
  body: Buffer;
  type: string;
  cache: string;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** `/demo.mp4` → `/demo-<first 12 hex of its SHA-256>.mp4`. */
export function versionedName(path: string, body: Buffer): string {
  const ext = extname(path);
  return `${path.slice(0, path.length - ext.length)}-${createHash('sha256').update(body).digest('hex').slice(0, 12)}${ext}`;
}

/** The one byte range a `Range: bytes=a-b` header asks for, clipped to the file; null = no usable range. */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number, end: number;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

export function registerWeb(app: FastifyInstance, opts: WebOptions): void {
  const files = new Map<string, StaticFile>();
  const redirects = new Map<string, string>();
  let template = '';
  for (const full of walk(opts.dir)) {
    const path = '/' + relative(opts.dir, full).split(sep).join('/');
    if (path === '/index.html') {
      template = readFileSync(full, 'utf8');
      continue;
    }
    const immutable = path.startsWith('/assets/');
    // The SDK tarball and the Kawal Guard zip are never cached by the CDN, so every download reaches /v1/stats (K16).
    const counted = path.startsWith('/sdk/') || path.startsWith('/guard/');
    const cache = counted ? 'no-store' : immutable ? `public, max-age=${opts.assetMaxAgeSeconds}, immutable` : `public, max-age=${opts.fileMaxAgeSeconds}`;
    const body = readFileSync(full);
    const type = TYPES[extname(path)] ?? 'application/octet-stream';
    if (opts.versionedFiles.includes(path)) {
      const target = versionedName(path, body);
      redirects.set(path, target);
      files.set(target, { body, type, cache: `public, max-age=${opts.assetMaxAgeSeconds}, immutable` });
      continue;
    }
    files.set(path, { body, type, cache });
  }
  if (!template) throw new Error(`${opts.dir}/index.html is missing: build the web app first`);
  const images: Record<string, string> = {};
  for (const [locale, path] of Object.entries(opts.share.image.paths)) {
    const served = redirects.get(path) ?? path;
    if (!files.has(served)) throw new Error(`${opts.dir}${path} is missing: the link preview card for "${locale}" (config/share.json)`);
    images[locale] = served;
  }

  const site: PageSite = {
    pages: compilePages(opts.page.pages),
    links: opts.page.pages.links,
    contracts: pageContracts(opts.page.pages, opts.page.kawal),
    explorer: opts.page.explorer,
    symbol: opts.page.symbol,
  };

  const security = (reply: FastifyReply) =>
    reply
      .header('content-security-policy', opts.contentSecurityPolicy)
      .header('x-content-type-options', 'nosniff')
      .header('referrer-policy', 'strict-origin-when-cross-origin');

  const page = (req: FastifyRequest, reply: FastifyReply) => {
    const path = req.url.split('?')[0]!;
    const known = APP_ROUTES.some((r) => r.test(path));
    security(reply)
      .code(known ? 200 : 404)
      .header('cache-control', 'no-cache, no-transform')
      .type('text/html; charset=utf-8');
    return reply.send(renderPage(template, path, req.t, { share: opts.share, locale: req.locale, defaultLocale: opts.defaultLocale, images }, site));
  };

  app.get('/version.json', async (_req, reply) =>
    reply.header('cache-control', 'no-store').send({ commit: opts.commit, tag: opts.tag }),
  );

  app.get('/*', async (req, reply) => {
    const path = req.url.split('?')[0]!;
    if (path.startsWith('/v1/')) {
      return reply.code(404).send({ error: 'not_found', message: req.t('errors.notFound') });
    }
    const target = redirects.get(path);
    if (target) return reply.code(302).header('cache-control', 'no-store').header('location', target).send();
    const file = files.get(path);
    if (!file) return page(req, reply);
    security(reply).header('cache-control', file.cache).header('accept-ranges', 'bytes').type(file.type);
    const range = byteRange(req.headers.range, file.body.length);
    if (range === 'unsatisfiable') return reply.code(416).header('content-range', `bytes */${file.body.length}`).send();
    if (!range) return reply.send(file.body);
    return reply
      .code(206)
      .header('content-range', `bytes ${range.start}-${range.end}/${file.body.length}`)
      .send(file.body.subarray(range.start, range.end + 1));
  });
}

/**
 * index.html for this path: the page's title, description and language, the Open Graph and Twitter card tags (URLs
 * are absolute), and the summary inside #root for readers that do not run JavaScript.
 */
export function renderPage(template: string, path: string, t: Translate, card: PageCard, site: PageSite): string {
  const token = TOKEN_ROUTE.exec(path)?.[1];
  const title = token ? t('web.og.tokenTitle', { address: token }) : t('web.og.title');
  const { share, locale } = card;
  const lang = card.images[locale] ? locale : card.defaultLocale;
  const url = `${share.origin}${path}${lang === card.defaultLocale ? '' : `?lang=${encodeURIComponent(lang)}`}`;
  const meta = (property: string, content: string | number) => `<meta property="${property}" content="${escapeHtml(String(content))}" />`;
  const tags = [
    meta('og:type', 'website'),
    meta('og:site_name', 'Kawal'),
    meta('og:title', title),
    meta('og:description', t('web.og.description')),
    meta('og:url', url),
    meta('og:locale', share.ogLocale[lang]!),
    ...Object.keys(share.ogLocale)
      .filter((l) => l !== lang)
      .sort()
      .map((l) => meta('og:locale:alternate', share.ogLocale[l]!)),
    meta('og:image', `${share.origin}${card.images[lang]!}`),
    meta('og:image:type', 'image/png'),
    meta('og:image:width', share.image.width),
    meta('og:image:height', share.image.height),
    meta('og:image:alt', t('web.og.imageAlt')),
    `<meta name="twitter:card" content="${escapeHtml(share.twitterCard)}" />`,
  ].join('\n    ');
  // The page's own title and description, and a summary for readers that do not run JavaScript. The app's stylesheet
  // hides .prerender and React clears #root when it starts, so people see only the app (decision 0071).
  const text = pageText(site.pages, path, t, site.symbol);
  const a = (href: string, label: string) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const about = t('web.og.description');
  const summary = [
    '<div class="prerender">',
    `<h1>${escapeHtml(text.heading)}</h1>`,
    `<p>${escapeHtml(text.description)}</p>`,
    text.description === about ? '' : `<p>${escapeHtml(about)}</p>`,
    `<ul>${site.links.map((l) => `<li>${a(l.href, t(l.label))}</li>`).join('')}</ul>`,
    site.contracts.length
      ? `<p>${escapeHtml(t('web.page.contracts'))}</p><ul>${site.contracts.map((c) => `<li>${a(`${site.explorer}/address/${c.address}`, `${t(c.label)}: ${c.address}`)}</li>`).join('')}</ul>`
      : '',
    '</div>',
  ].join('');
  // Replacer functions, so a "$" in any text is never read as a replacement pattern.
  let html = replaceFirst(template, '<html', '>', `<html lang="${escapeHtml(lang)}">`);
  html = replaceFirst(html, '<title>', '</title>', `<title>${escapeHtml(text.title)}</title>`);
  html = replaceFirst(html, '<meta name="description"', '>', '');
  return html
    .replace('</head>', () => `    <meta name="description" content="${escapeHtml(text.description)}" />\n    ${tags}\n  </head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${summary}</div>`);
}

/**
 * `text` with its first piece that runs from `open` to the next `close` (both included) replaced by `replacement`;
 * unchanged when either is missing. indexOf keeps it linear: a pattern such as /<meta name="description"[^>]*>/
 * is quadratic on many unclosed openings (CodeQL js/polynomial-redos, decision 0081).
 */
export function replaceFirst(text: string, open: string, close: string, replacement: string): string {
  const start = text.indexOf(open);
  if (start < 0) return text;
  const end = text.indexOf(close, start + open.length);
  if (end < 0) return text;
  return text.slice(0, start) + replacement + text.slice(end + close.length);
}
