## 0.2.1

* Encuestas: `Survero.surveys.enabled = false`, `optOut()` o retirar el consentimiento mientras responde el servidor
  ya no deja salir la hoja: se vuelve a mirar justo antes de pintar (razón `disabled`) (PROD-036).
* Red: cada petición tiene un tope de 10 s; pasado, cuenta como sin red y se reintenta (PROD-037).

## 0.2.0

Pedidos de Shadow English para su landing y su embudo web (PROD-028 a PROD-034).

* Color por defecto de las encuestas: verde de marca #08795A (en modo oscuro #1fa67a con texto negro, AA). Un color del
  servidor o de `Survero.surveys.theme` sigue mandando.
* Web → app: `Survero.anonymousId()` y `Survero.storeUrl(link)`: el id del navegador viaja en el referrer de Play o en
  el enlace; la app lo pasa a `setInstallReferrer` y el servidor une las dos personas.
* Atribución: utm_*, identificadores de clic (con marketing), referente externo y página de entrada en `$install` y
  `$session_started`; los de la primera visita quedan como rasgos `install_*`.
* Consentimiento: `consent: 'pending'` + `Survero.consent({analytics, marketing})`; `optOut()`/`optIn()`;
  `persistence: 'none'`.
* Entre subdominios: `cookieDomain`; entre dominios: `crossDomains` (`?_svid=`).
* `data-survero-event` / `data-survero-prop-*` sin código, con `keepalive`.
* `track(name, props, {eventId})` para contar una vez el mismo hecho desde navegador y servidor.
* Encuestas por página, tiempo en la página, desplazamiento e intención de salida.
* Robots y navegadores automatizados marcados como bot.

## 0.1.0

* Primera versión, con el contrato de Flutter 0.4 y KMP 0.1: `track`, `screen`, `identify`, `reset`, `setTraits`,
  `flush`, sinks; sesiones de 30 min; cola en `localStorage` (100 eventos / 7 días) compartida entre pestañas; envío
  con `keepalive` al ocultar la pestaña; `$screen` automático por la History API.
* Encuestas: `Survero.surveys.show(slug)` y disparo automático por evento, con la puerta del servidor y caps locales.
  Hoja en Shadow DOM (`single_choice`, `star`, `nps`, `emoji`, `free_text`, follow-up en la misma hoja), modo headless.
* Build `<script>` con `data-key`; seguro en SSR; rechaza claves `sk_`.
* Adaptadores: `@survero/react`, `@survero/vue`, `@survero/svelte`, `@survero/angular`.
