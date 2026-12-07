import type { WebTrigger } from './client';
import type { Json } from './props';
import type { KeyValueStore } from './store';

/**
 * Browser-only pieces of 0.2.0: first-touch attribution (PROD-029), robots (PROD-019), the link to the app stores that
 * carries the anonymous id into the app (PROD-028), declarative tracking (PROD-032), identity across subdomains
 * (PROD-031) and web survey triggers (PROD-034). Pure functions where possible, so they test without a browser.
 */

const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
/** Ad click ids: only with marketing consent. */
export const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid'] as const;
/** Query parameter that carries the anonymous id between your own domains. */
export const CROSS_DOMAIN_PARAM = '_svid';
/** Key of the anonymous id inside the Play install referrer and on store / invite links. */
export const WEB_ID_PARAM = 'survero_web_id';

const host = (h: string) => h.replace(/^www\./, '').toLowerCase();
const sameSite = (a: string, b: string, ownDomains: string[]) =>
  host(a) === host(b) || ownDomains.some((d) => host(a) === host(d) || host(a).endsWith(`.${host(d)}`));

/**
 * Where this visit came from: utm_*, click ids (with marketing consent), the external referrer's host and the landing
 * path. Empty when the visit carries nothing (an internal navigation, a direct visit).
 */
export function attribution(url: URL, referrer: string, opts: { marketing: boolean; ownDomains?: string[] }): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const k of UTM) {
    const v = url.searchParams.get(k);
    if (v) out[k] = v.slice(0, 200);
  }
  if (opts.marketing) {
    for (const k of CLICK_IDS) {
      const v = url.searchParams.get(k);
      if (v) out[k] = v.slice(0, 200);
    }
  }
  try {
    if (referrer) {
      const ref = new URL(referrer);
      if (!sameSite(ref.hostname, url.hostname, opts.ownDomains ?? [])) out['referrer'] = host(ref.hostname);
    }
  } catch {
    /* referrer inválido */
  }
  if (Object.keys(out).length) out['landing_page'] = url.pathname.slice(0, 200);
  return out;
}

const BOT_UA =
  /bot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|pingdom|uptime|facebookexternalhit|bingpreview|phantomjs|puppeteer|playwright|selenium|cypress/i;

/** Crawlers and automated browsers (Selenium, Playwright, Puppeteer, headless Chrome). */
export function isAutomated(nav: { webdriver?: boolean; userAgent?: string } | undefined): boolean {
  if (!nav) return false;
  return nav.webdriver === true || BOT_UA.test(nav.userAgent ?? '');
}

/**
 * The link to an app store (or a Survero invite link) carrying the browser's anonymous id, so the installed app joins
 * it (PROD-028). Google Play: inside `referrer` (the app reads it with the Install Referrer API and passes it to
 * `Survero.setInstallReferrer`). Any other link: a `survero_web_id` query parameter (Survero invite links forward it).
 * `extra` adds referrer keys (e.g. `{utm_source: 'landing'}`).
 */
export function storeUrl(link: string, webId: string, extra: Record<string, string> = {}): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link;
  }
  if (url.hostname === 'play.google.com') {
    const ref = new URLSearchParams(url.searchParams.get('referrer') ?? '');
    for (const [k, v] of Object.entries(extra)) if (!ref.has(k)) ref.set(k, v);
    ref.set(WEB_ID_PARAM, webId);
    url.searchParams.set('referrer', ref.toString());
  } else {
    for (const [k, v] of Object.entries(extra)) if (!url.searchParams.has(k)) url.searchParams.set(k, v);
    url.searchParams.set(WEB_ID_PARAM, webId);
  }
  return url.toString();
}

/** `data-survero-event="install_click" data-survero-prop-store="ios"` → `{name, props}`. */
export function declarativeEvent(el: Element): { name: string; props: Record<string, string> } | null {
  const target = el.closest('[data-survero-event]');
  if (!target) return null;
  const name = target.getAttribute('data-survero-event') ?? '';
  const props: Record<string, string> = {};
  for (const attr of Array.from(target.attributes)) {
    if (attr.name.startsWith('data-survero-prop-')) props[attr.name.slice('data-survero-prop-'.length).replace(/-/g, '_')] = attr.value;
  }
  return name ? { name, props } : null;
}

/** Reads the id another of your domains passed (`?_svid=`) and removes it from the address bar. */
export function takeCrossDomainId(loc: Location, hist: History | undefined): string | null {
  const url = new URL(loc.href);
  const id = url.searchParams.get(CROSS_DOMAIN_PARAM);
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  url.searchParams.delete(CROSS_DOMAIN_PARAM);
  try {
    hist?.replaceState(hist.state, '', url.toString());
  } catch {
    /* sandbox */
  }
  return id.toLowerCase();
}

/** Adds `?_svid=` to a link that goes to one of `domains` (and is not this host). */
export function decorateCrossDomain(href: string, here: string, domains: string[], id: string): string | null {
  let url: URL;
  try {
    url = new URL(href, `https://${here}`);
  } catch {
    return null;
  }
  if (host(url.hostname) === host(here)) return null;
  if (!domains.some((d) => host(url.hostname) === host(d) || host(url.hostname).endsWith(`.${host(d)}`))) return null;
  url.searchParams.set(CROSS_DOMAIN_PARAM, id);
  return url.toString();
}

/**
 * Keys kept in a first-party cookie on the parent domain (PROD-031), so `example.com`, `go.example.com` and
 * `link.example.com` share the anonymous id. Everything else stays in `base` (localStorage: queue, session…).
 */
export function cookieStore(base: KeyValueStore, doc: Document, domain: string, keys: readonly string[]): KeyValueStore {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  const read = (k: string) => {
    const m = doc.cookie.match(new RegExp(`(?:^|; )${k}=([^;]*)`));
    return m ? decodeURIComponent(m[1]!) : null;
  };
  const write = (k: string, v: string, maxAge: number) => {
    doc.cookie = `${k}=${encodeURIComponent(v)}; Domain=${domain}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  };
  return {
    get: (k) => (keys.includes(k) ? (read(k) ?? base.get(k)) : base.get(k)),
    set: (k, v) => {
      if (keys.includes(k)) write(k, v, 60 * 60 * 24 * 400);
      base.set(k, v);
    },
    remove: (k) => {
      if (keys.includes(k)) write(k, '', 0);
      base.remove(k);
    },
  };
}

/** Does a web trigger apply to this screen? `screen` exact, or a prefix ending in `*`; absent = every screen. */
export function triggerOnScreen(t: WebTrigger, screen: string): boolean {
  const want = t.match['screen'];
  if (want == null) return true;
  const w = String(want);
  return w.endsWith('*') ? screen.startsWith(w.slice(0, -1)) : screen === w;
}

/**
 * Watches the page for the web triggers (PROD-034): page view, time on page, scroll depth and exit intent. Each fires
 * at most once per page view and calls `fire(event, match)`; the gate decides whether a survey shows.
 */
export function watchWebTriggers(win: Window, fire: (event: string, match: Record<string, Json>) => void) {
  let triggers: WebTrigger[] = [];
  let screen: string | null = null;
  let fired = new Set<WebTrigger>();
  let timers: ReturnType<typeof setTimeout>[] = [];
  const doc = win.document;

  const once = (t: WebTrigger) => {
    if (fired.has(t)) return;
    fired.add(t);
    fire(t.event, t.match as Record<string, Json>);
  };
  const active = (event: string) => (screen === null ? [] : triggers.filter((t) => t.event === event && triggerOnScreen(t, screen!)));

  const arm = () => {
    timers.forEach(clearTimeout);
    timers = [];
    fired = new Set();
    active('$screen').forEach(once);
    for (const t of active('$time_on_page')) {
      const s = Number(t.match['seconds']);
      if (Number.isFinite(s) && s >= 0) timers.push(setTimeout(() => once(t), s * 1000));
    }
    onScroll();
  };
  const onScroll = () => {
    const el = doc.documentElement;
    const max = Math.max(1, el.scrollHeight - win.innerHeight);
    const pct = max <= 1 ? 100 : Math.round((win.scrollY / max) * 100);
    for (const t of active('$scroll_depth')) if (pct >= Number(t.match['percent'] ?? 0)) once(t);
  };
  const onLeave = (e: MouseEvent) => {
    if (e.relatedTarget == null && e.clientY <= 0) active('$exit_intent').forEach(once);
  };

  win.addEventListener('scroll', onScroll, { passive: true });
  doc.addEventListener('mouseout', onLeave);
  return {
    setTriggers(next: WebTrigger[]) {
      triggers = next;
      if (screen !== null) arm();
    },
    setScreen(next: string) {
      if (next === screen) return;
      screen = next;
      arm();
    },
    stop() {
      timers.forEach(clearTimeout);
      win.removeEventListener('scroll', onScroll);
      doc.removeEventListener('mouseout', onLeave);
    },
  };
}
