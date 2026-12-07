import { Survero } from './survero';

/**
 * `<script>` build: `window.Survero`. With `data-key` it starts on its own:
 * `<script src="https://cdn.jsdelivr.net/npm/@survero/web@0/dist/survero.js" data-key="pk_live_…" defer></script>`
 * Optional: `data-consent="pending"` (then call `Survero.consent({analytics: true})`), `data-cookie-domain="example.com"`,
 * `data-cross-domains="go.example.com,link.example.com"`, `data-persistence="none"`, `data-base-url`.
 * Store buttons need no code: `<a href="…" data-survero-event="install_click" data-survero-prop-store="ios">`.
 */
const script = typeof document !== 'undefined' ? (document.currentScript as HTMLScriptElement | null) : null;
const data = script?.dataset ?? {};
const key = data['key'];
if (key) {
  Survero.init({
    apiKey: key,
    ...(data['baseUrl'] ? { baseUrl: data['baseUrl'] } : {}),
    ...(data['consent'] === 'pending' ? { consent: 'pending' as const } : {}),
    ...(data['cookieDomain'] ? { cookieDomain: data['cookieDomain'] } : {}),
    ...(data['crossDomains'] ? { crossDomains: data['crossDomains'].split(',').map((d) => d.trim()).filter(Boolean) } : {}),
    ...(data['persistence'] === 'none' ? { persistence: 'none' as const } : {}),
  });
}

export default Survero;
