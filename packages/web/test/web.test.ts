// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore, SurveroInstance } from '../src/index';
import { attribution, cookieStore, decorateCrossDomain, isAutomated, storeUrl, takeCrossDomainId, triggerOnScreen } from '../src/web';
import { fakeApi, start, tick } from './support';

// Node 26 tapa el localStorage de jsdom (queda undefined): uno en memoria con la misma interfaz.
class MemoryStorage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  delete (navigator as { webdriver?: boolean }).webdriver;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

const ID = '0b9c7c2e-5d1a-4f7e-9a51-2a9f0f6b8c11';

describe('atribución (PROD-029)', () => {
  it('utm, identificadores de clic solo con marketing, referente externo y página de entrada', () => {
    const url = new URL('https://go.example.com/quiz?utm_source=meta&utm_campaign=q4&fbclid=abc&x=1');
    expect(attribution(url, 'https://www.instagram.com/p/1', { marketing: false })).toEqual({
      utm_source: 'meta',
      utm_campaign: 'q4',
      referrer: 'instagram.com',
      landing_page: '/quiz',
    });
    expect(attribution(url, '', { marketing: true })).toMatchObject({ fbclid: 'abc' });
    // Un referente de tus propios dominios no es una fuente.
    expect(attribution(new URL('https://go.example.com/plan'), 'https://example.com/', { marketing: false, ownDomains: ['example.com'] })).toEqual({});
  });

  it('el $install y el $session_started de la visita llevan la atribución', async () => {
    history.replaceState(null, '', '/quiz?utm_source=tiktok&ttclid=t1');
    const { s, api } = start({ marketing: true });
    await s.flush();
    const install = api.events().find((e) => e.event_name === '$install');
    expect(install.props).toEqual({ utm_source: 'tiktok', ttclid: 't1', landing_page: '/quiz' });
    expect(api.events().find((e) => e.event_name === '$session_started').props).toMatchObject({ utm_source: 'tiktok' });
  });
});

describe('mismo evento desde navegador y servidor (PROD-033)', () => {
  it('eventId propio; uno inválido se ignora con aviso', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { s, api } = start();
    s.track('plan_view', { plan: 'annual' }, { eventId: ID.toUpperCase() });
    s.track('plan_view', {}, { eventId: 'nope' });
    await s.flush();
    const views = api.events().filter((e) => e.event_name === 'plan_view');
    expect(views[0].event_id).toBe(ID);
    expect(views[1].event_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(views[1].event_id).not.toBe('nope');
    expect(String(warn.mock.calls.at(-1))).toContain('must be a UUID');
  });
});

describe('web → app (PROD-028)', () => {
  it('Google Play: el id va dentro del referrer; otros enlaces: parámetro', () => {
    const play = new URL(storeUrl('https://play.google.com/store/apps/details?id=app.shadow&referrer=utm_source%3Dlanding', ID, { utm_medium: 'web' }));
    const ref = new URLSearchParams(play.searchParams.get('referrer')!);
    expect(Object.fromEntries(ref)).toEqual({ utm_source: 'landing', utm_medium: 'web', survero_web_id: ID });
    expect(play.searchParams.get('id')).toBe('app.shadow');
    expect(new URL(storeUrl('https://link.example.com/i/abc', ID)).searchParams.get('survero_web_id')).toBe(ID);
    expect(storeUrl('not a url', ID)).toBe('not a url');
  });

  it('Survero.storeUrl usa el id anónimo; sin init devuelve el enlace tal cual', () => {
    expect(new SurveroInstance().storeUrl('https://apps.apple.com/app/id1')).toBe('https://apps.apple.com/app/id1');
    const { s } = start();
    const id = s.anonymousId()!;
    expect(new URL(s.storeUrl('https://apps.apple.com/app/id1')).searchParams.get('survero_web_id')).toBe(id);
  });
});

describe('consentimiento (PROD-030)', () => {
  it('pending: nada se guarda ni se envía; al aceptar, lo de antes sale', async () => {
    const api = fakeApi();
    const store = memoryStore();
    const set = vi.spyOn(store, 'set');
    const s = new SurveroInstance();
    s.init({ apiKey: 'pk_live_test', baseUrl: 'https://api.test/api/v1', fetch: api.fetch, storage: store, autoScreen: false, consent: 'pending' });
    s.track('landing_view');
    await tick();
    expect(api.requests).toHaveLength(0);
    expect(set).not.toHaveBeenCalled();
    expect(s.anonymousId()).toBeNull();

    s.consent({ analytics: true });
    await s.flush();
    expect(api.names()).toEqual(expect.arrayContaining(['$install', 'landing_view']));
  });

  it('rechazar después de aceptar: para y olvida al navegador', async () => {
    const { s, api, storage } = start();
    s.track('a');
    s.consent({ analytics: false });
    expect(s.isInitialized).toBe(false);
    expect(storage.get('survero_device_id')).toBeNull();
    s.track('b');
    await tick();
    expect(api.names()).not.toContain('b');
  });

  it('marketing activa los identificadores de clic', async () => {
    history.replaceState(null, '', '/?gclid=g1');
    const api = fakeApi();
    const s = new SurveroInstance();
    s.init({ apiKey: 'pk_live_test', baseUrl: 'https://api.test/api/v1', fetch: api.fetch, storage: memoryStore(), autoScreen: false, consent: 'pending' });
    s.consent({ analytics: true, marketing: true });
    await s.flush();
    expect(api.events().find((e) => e.event_name === '$install').props).toMatchObject({ gclid: 'g1' });
  });

  it('optOut recuerda la decisión entre cargas; optIn vuelve a medir', async () => {
    const { s, api } = start();
    s.optOut();
    expect(s.isOptedOut).toBe(true);
    s.track('x');
    const again = new SurveroInstance();
    again.init({ apiKey: 'pk_live_test', baseUrl: 'https://api.test/api/v1', fetch: api.fetch, storage: memoryStore(), autoScreen: false });
    expect(again.isInitialized).toBe(false);
    again.optIn();
    expect(again.isInitialized).toBe(true);
    again.track('y');
    await again.flush();
    expect(api.names()).toContain('y');
    expect(api.names()).not.toContain('x');
  });

  it('persistence none: nada en localStorage', async () => {
    const api = fakeApi();
    const s = new SurveroInstance();
    s.init({ apiKey: 'pk_live_test', baseUrl: 'https://api.test/api/v1', fetch: api.fetch, autoScreen: false, persistence: 'none' });
    s.track('x');
    await s.flush();
    expect(api.names()).toContain('x');
    expect(localStorage.length).toBe(0);
    s.dispose();
  });
});

describe('seguimiento declarativo (PROD-032)', () => {
  it('data-survero-event registra el clic con sus props y envía con keepalive', async () => {
    const { s, api } = start();
    await s.flush();
    document.body.innerHTML = '<a href="#" data-survero-event="install_click" data-survero-prop-store="ios" data-survero-prop-cta-place="hero"><span>App Store</span></a>';
    (document.querySelector('span') as HTMLElement).click();
    await tick();
    const click = api.events().find((e) => e.event_name === 'install_click');
    expect(click.props).toEqual({ store: 'ios', cta_place: 'hero' });
    expect(api.to('/sdk/events').at(-1)!.keepalive).toBe(true);
  });
});

describe('entre dominios (PROD-031)', () => {
  it('los enlaces a tus dominios llevan el id; la otra página lo adopta y lo quita de la URL', () => {
    expect(decorateCrossDomain('https://go.example.com/quiz?a=1', 'example.com', ['go.example.com'], ID)).toBe(`https://go.example.com/quiz?a=1&_svid=${ID}`);
    expect(decorateCrossDomain('https://other.com/', 'example.com', ['go.example.com'], ID)).toBeNull();
    expect(decorateCrossDomain('/local', 'example.com', ['example.com'], ID)).toBeNull();
    history.replaceState(null, '', `/quiz?_svid=${ID}&x=1`);
    expect(takeCrossDomainId(location, history)).toBe(ID);
    expect(location.search).toBe('?x=1');
  });

  it('init con crossDomains adopta el id que llega', async () => {
    history.replaceState(null, '', `/?_svid=${ID}`);
    const { s } = start({ crossDomains: ['example.com'] });
    expect(s.anonymousId()).toBe(ID);
  });

  it('cookieStore guarda el id en una cookie del dominio padre', () => {
    let jar = '';
    const doc = { get cookie() { return jar; }, set cookie(v: string) { jar = v.split(';')[0]!; } } as unknown as Document;
    const store = cookieStore(memoryStore(), doc, 'example.com', ['survero_device_id']);
    store.set('survero_device_id', ID);
    expect(jar).toBe(`survero_device_id=${ID}`);
    const other = cookieStore(memoryStore(), doc, 'example.com', ['survero_device_id']);
    expect(other.get('survero_device_id')).toBe(ID);
  });
});

describe('robots (PROD-019 en web)', () => {
  it('detecta navegadores automatizados y rastreadores', () => {
    expect(isAutomated({ webdriver: true, userAgent: 'Mozilla/5.0' })).toBe(true);
    expect(isAutomated({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(true);
    expect(isAutomated({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(false);
  });

  it('un navegador automatizado se marca como bot una vez', async () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true });
    const { s, api } = start();
    await s.flush();
    const marks = api.events().filter((e) => e.event_name === '$internal_device');
    expect(marks).toHaveLength(1);
    expect(marks[0].props).toEqual({ reason: 'bot' });
  });
});

describe('disparadores web de encuestas (PROD-034)', () => {
  it('pantalla exacta o prefijo con *', () => {
    expect(triggerOnScreen({ event: '$time_on_page', match: { screen: '/plan' } }, '/plan')).toBe(true);
    expect(triggerOnScreen({ event: '$time_on_page', match: { screen: '/plan' } }, '/plans')).toBe(false);
    expect(triggerOnScreen({ event: '$exit_intent', match: { screen: '/blog/*' } }, '/blog/x')).toBe(true);
    expect(triggerOnScreen({ event: '$exit_intent', match: {} }, '/')).toBe(true);
  });

  it('tiempo en /plan e intención de salida consultan la puerta con su trigger_match', async () => {
    const { api, s } = startWithTriggers([
      { event: '$time_on_page', match: { screen: '/plan', seconds: 0.05 } },
      { event: '$exit_intent', match: { screen: '/plan' } },
      { event: '$time_on_page', match: { screen: '/other', seconds: 0 } },
    ]);
    await s.surveys.refreshTriggers();
    history.pushState(null, '', '/plan');
    await tick(120);
    document.dispatchEvent(new MouseEvent('mouseout', { clientY: 0, relatedTarget: null }));
    await tick(50);
    // La segunda vez en la misma vista no vuelve a consultar.
    document.dispatchEvent(new MouseEvent('mouseout', { clientY: 0, relatedTarget: null }));
    await tick(50);
    const gates = api.to('/sdk/surveys/eligible').map((r) => [r.query.get('trigger'), JSON.parse(r.query.get('props') ?? '{}')]);
    expect(gates).toEqual([
      ['$time_on_page', { screen: '/plan', seconds: 0.05 }],
      ['$exit_intent', { screen: '/plan' }],
    ]);
  });
});

function startWithTriggers(web: unknown[]) {
  const api = fakeApi();
  api.routes['/sdk/surveys/triggers'] = () => ({ status: 200, body: { triggers: [...new Set((web as { event: string }[]).map((w) => w.event))], web } });
  const s = new SurveroInstance();
  s.init({ apiKey: 'pk_live_test', baseUrl: 'https://api.test/api/v1', fetch: api.fetch, storage: memoryStore(), autoScreen: false });
  return { api, s };
}
