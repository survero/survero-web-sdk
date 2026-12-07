# @survero/web

Product events, identity and in-app micro-surveys for any website. 9 kB gzip, no dependencies, SSR-safe.

> **Using an AI agent?** Run `npx survero init` in your project: it detects the framework, creates a project (no
> account needed) and wires this SDK for you.

Using a framework? Install its adapter instead (it re-exports everything here):
[`@survero/react`](https://www.npmjs.com/package/@survero/react) (React, Next.js) ·
[`@survero/vue`](https://www.npmjs.com/package/@survero/vue) (Vue, Nuxt) ·
[`@survero/svelte`](https://www.npmjs.com/package/@survero/svelte) (Svelte, SvelteKit) ·
[`@survero/angular`](https://www.npmjs.com/package/@survero/angular) (Angular).

## Install

```bash
npm install @survero/web
```

```ts
import { Survero } from '@survero/web';

// Once, at startup. The project PUBLIC key (pk_…). A secret key (sk_…) is refused: anyone can read it from the page.
Survero.init({ apiKey: 'pk_live_…' });

Survero.track('checkout_completed', { total: 42, express: true }); // booleans are sent as 0/1
Survero.identify('user-123');                                     // on login; Survero.reset() on logout
Survero.setTraits({ plan: 'pro' });                               // null deletes a trait
await Survero.surveys.show('nps');                                // or let a trigger event show it
```

Without a bundler:

```html
<script src="https://cdn.jsdelivr.net/npm/@survero/web@0/dist/survero.js" data-key="pk_live_…" defer></script>
<script>
  addEventListener('load', () => Survero.track('pricing_viewed'));
</script>
```

## Options

| Option | Default | |
|---|---|---|
| `apiKey` | — | Project public key (`pk_…`). |
| `appVersion` | — | Your app version, to slice results by release. |
| `userId` | — | Same as calling `identify`. |
| `autoScreen` | `true` | `$screen` on every route change (History API: works with Next, Nuxt, SvelteKit, Angular, Vue Router, React Router). Ids in paths become `:id` (`/orders/123` → `/orders/:id`). Pass a function `(url) => name \| null` to name screens yourself, or `false`. |
| `flushInterval` | `15` | Seconds between sends. |
| `dryRun` | `false` | Log to the console and to sinks; send nothing. |
| `baseUrl` | Survero cloud | For self-hosting. |
| `consent` | `'granted'` | `'pending'`: nothing is stored or sent until `Survero.consent({ analytics: true })`. Calls made meanwhile wait in memory. |
| `marketing` | `false` | Ad click ids (`gclid`, `fbclid`, `ttclid`…) in the attribution. `consent({ analytics, marketing })` sets it too. |
| `persistence` | `'local'` | `'none'`: no localStorage or cookies; every page load is a new visitor. |
| `cookieDomain` | — | Parent domain (`'example.com'`) to share the visitor across subdomains, in a first-party cookie. |
| `crossDomains` | — | Your other domains: links to them carry the visitor id (`?_svid=`). |
| `attribution` | `true` | utm_*, click ids (with marketing), external referrer and landing page on `$install` and `$session_started`; the first visit's become `install_*` traits. |
| `declarative` | `true` | `data-survero-event` attributes record clicks without code. |
| `excludeBots` | `true` | Crawlers and automated browsers are marked as bots and left out of metrics. |

## Consent

```ts
Survero.init({ apiKey: 'pk_live_…', consent: 'pending' });
// your cookie banner, on every page load:
Survero.consent({ analytics: true, marketing: false });
// "no" (or withdrawing it later): stops and forgets this browser
Survero.consent({ analytics: false });
```

`Survero.optOut()` / `optIn()` remember the visitor's own choice in this browser (`Survero.isOptedOut`).

## Static sites: track clicks without code

```html
<a href="https://apps.apple.com/app/id123" data-survero-event="install_click" data-survero-prop-store="ios">App Store</a>
```

The event is sent with `keepalive`, so it survives the navigation to the store. Works with the `<script>` build too:
`data-consent="pending"`, `data-cookie-domain`, `data-cross-domains` and `data-persistence` on the script tag.

## From the web to your app

Web funnels that end in an app install (landing → quiz → email → install → trial) read as one person when the app
receives the browser's anonymous id:

```ts
playButton.href = Survero.storeUrl('https://play.google.com/store/apps/details?id=com.example');
// or a Survero invite link: its page passes the id on to its Play button
installButton.href = Survero.storeUrl('https://link.example.com/i/web');
```

On Google Play the id travels in the install referrer: the app reads it (`play_install_referrer`) and passes it to
`Survero.setInstallReferrer(raw)` (Flutter SDK ≥ 0.5.0). On iOS there is no install referrer: identify both sides with
the same user id (e.g. your lead id), or send the id yourself with `POST /v1/sdk/alias`. In that funnel use an app-only
step: `$install` also exists on the web (first visit).

## Same event from the browser and your server

```ts
const eventId = crypto.randomUUID();
Survero.track('email_submit', { step: 'quiz' }, { eventId });
fbq('track', 'Lead', {}, { eventID: eventId });
await fetch('/api/lead', { method: 'POST', body: JSON.stringify({ email, eventId }) });
// on the server: POST https://api.survero.com/api/v1/events with the secret key and the same event_id
```

Survero counts an `event_id` once for 30 days, whether it arrives with the public or the secret key.

## Web survey triggers

Besides an event and `Survero.surveys.show(slug)`, a survey's trigger can be:

| Trigger event | Properties (survey "Only when the event has these properties") |
|---|---|
| `$screen` | `screen` (optional: path like `/plan`, or a prefix `/blog/*`) |
| `$time_on_page` | `seconds`, `screen` (optional) |
| `$scroll_depth` | `percent`, `screen` (optional) |
| `$exit_intent` | `screen` (optional). Desktop: the pointer leaves through the top of the window |

Each fires at most once per page view and goes through the same gate (audience rules, caps).

## Surveys

Surveys are created in the dashboard, or by your agent through the Survero MCP. The SDK shows them:

- **Automatically**, when a `track()` matches the survey's trigger event and the server rules pass.
- **Manually**, with `Survero.surveys.show(slug)`. It still respects caps and rules; it resolves with
  `{ type: 'answered', answer }`, `{ type: 'dismissed' }` or `null` when nothing was shown.

The built-in sheet lives in a Shadow DOM (your CSS can't break it, it can't break yours): a bottom sheet on phones, a
card on desktop. Five types (`single_choice`, `star`, `nps`, `emoji`, `free_text`), keyboard and screen-reader
accessible (focus trap, `Esc`, WCAG AA contrast in light and dark), right-to-left languages.

```ts
Survero.surveys.theme = { primaryColor: '#E30B5C', borderRadius: 12, fontFamily: 'Inter, sans-serif' };

// Headless: render your own UI. The SDK still records impressions, caps and events.
Survero.surveys.renderer = (survey, complete) => {
  openMyModal(survey, (answerKey) => complete({ type: 'answered', answer: { answerKey } }));
};
```

## Forward events

```ts
const stop = Survero.addSink((event) => gtag('event', event.name, event.props));
```

## Behavior

| | |
|---|---|
| Identity | `device_id` per browser (localStorage, or a parent-domain cookie with `cookieDomain`); `identify` links it to your user without rewriting history; `Survero.anonymousId()` reads it |
| Sessions | 30 min of inactivity; `$install`, `$session_started`, `$session_ended {duration_s}` automatic; shared across tabs |
| Sending | batches of ≤ 100 every 15 s, at 20 queued events, and with `keepalive` when the tab is hidden or closed |
| Offline | persistent queue (100 events, 7 days); identify, traits and survey answers retried; server dedupes by `event_id` |
| Robots | crawlers and automated browsers send `$internal_device {reason: bot}` and are left out of metrics |
| Before `init` | calls are kept (up to 100) and run on init: child components can track before the provider mounts |
| SSR | every call is a no-op on the server |
| Survey events | `$survey_gate_evaluated {reason}`, `$survey_shown`, `$survey_answered`, `$survey_dismissed` |
| Names | events and trait keys in `snake_case`, ≤ 40 chars; invalid ones are dropped with a console warning |

Nothing throws into your app.
