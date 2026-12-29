---
title: Angular
about: Angular with signals, without zone.js and with OnPush by default: what makes a view update, what must be unsubscribed, what is trusted.
language: typescript, html
uses: @angular/core, @angular/common, @angular/router, @angular/forms, @angular/cli, @angular/build, angular.json, ng serve, ng build, @Component, app.config.ts
checked: 2026-12
versions: 22 is the newest (June 2026), 21 still gets repairs, for 20 they ended in November 2026. 22 needs TypeScript 6.0 and Node 22.22, 24.15 or 26. Look at @angular/core in package.json and for zone.js among the polyfills of angular.json.
---
Two Angulars live together in most projects: modules, zone.js and decorators on one side, signals and standalone components on the other.
New code follows the second where the version allows it, and the first where the file already does; the worst is half of each in one class.

## How Angular is written today
kind: idiom
- Standalone components with their own `imports`; `standalone: true` is no longer written from 19. No new `NgModule`.
- `input()`, `input.required<T>()`, `output()`, `model()`, `viewChild()` in place of `@Input`, `@Output`, `@ViewChild` (stable from 19). They are read as functions: `this.id()`.
- `inject(OrderService)` in a field, in place of the constructor; it works only while the object is being created, not later in a callback.
- Services: `@Injectable({ providedIn: 'root' })`, or `@Service()` from 22, which accepts only `inject()`.
- Templates with `@if`, `@for (o of orders(); track o.id)`, `@switch`, `@let`. `*ngIf` and `*ngFor` are deprecated from 20.
- `[class.active]="on()"` and `[style.width.px]="w()"`, not `ngClass` and `ngStyle`. Listeners of the host in `host: { '(click)': 'open()' }`, not `@HostListener`.
- `protected` for what only the template uses, `readonly` for signals, inputs and outputs.
- Files are made with `ng generate`, versions raised with `ng update`, which also rewrites code: one major version at a time.

## Signals
kind: types
when: signal(, computed(, effect(, linkedSignal, .set(, .update(, toSignal, toObservable, untracked, resource(, httpResource, asReadonly
- State in `signal`, everything that derives from it in `computed`. `effect` only for what is outside: a chart, `localStorage`, the log. An `effect` that sets another signal should be a `computed` or a `linkedSignal`.
- A signal compares by identity: `items().push(x)` updates nothing. `items.update((a) => [...a, x])`.
- `computed` is pure and has no `async`.
- Reads after an `await` inside an `effect` are not followed.
- Expose `readonly orders = this._orders.asReadonly()`; only the service changes it.
- `toSignal(obs$, { initialValue: [] })`: without a first value the type includes `undefined`. It is made once, in a field, not inside a method.
- Data that depend on signals: `httpResource(() => '/api/orders/' + this.id())` or `resource({ params, loader })`, which cancel the previous request. They read, they do not send changes. `value()` throws when it is in error: `hasValue()` first. In 21 and before they are experimental.
- A signal called without parentheses in a condition is always true: `if (this.open)`.

## When the view updates
kind: performance
when: ChangeDetectionStrategy, OnPush, markForCheck, detectChanges, zone.js, NgZone, provideZonelessChangeDetection, setTimeout, async pipe, trackBy, @defer
- New applications have no zone.js from 21: a view updates because a signal it reads has changed, an event of the template fired, an input changed, `async` received something, or somebody called `markForCheck()`. A plain field changed in a `setTimeout` or in a `subscribe` stays invisible: make it a signal.
- From 22 a component that says nothing is `OnPush`; the old behaviour is `ChangeDetectionStrategy.Eager`, for a component that relied on it. Before 22 write `OnPush` yourself.
- A method called in the template runs at each check: `computed`, or a pure pipe.
- `track` with the identifier; `track $index` only for lists that never change order.
- `@defer (on viewport) { … } @placeholder { … }` for heavy parts below; the placeholder takes the same room. Routes with `loadComponent` and `loadChildren`.
- With zone.js, frequent events (`mousemove`, `requestAnimationFrame` of a library) go in `ngZone.runOutsideAngular`.

## RxJS and requests
kind: concurrency
when: subscribe(, switchMap, mergeMap, exhaustMap, takeUntil, takeUntilDestroyed, Subject, BehaviorSubject, HttpClient, catchError, shareReplay, interceptor
- What does not end by itself (`interval`, `fromEvent`, `valueChanges`, a store) is closed: `takeUntilDestroyed()`, the `async` pipe or `toSignal`. `takeUntilDestroyed()` without arguments only where `inject` works; elsewhere pass the `DestroyRef`.
- No `subscribe` inside a `subscribe`: `switchMap` for searches and pages (the last counts), `exhaustMap` for the button that sends (one at a time), `concatMap` for order, `mergeMap` for the independent.
- `catchError` inside the inner observable: outside, the first error ends the whole stream and the search stops answering.
- `HttpClient` sends at every subscription and nothing without one: two `async` pipes are two requests, unless `shareReplay({ bufferSize: 1, refCount: true })`.
- `http.get<Order>()` only asserts the type: check answers of others with a schema.
- Functional interceptors, `withInterceptors([auth])`; the token only towards your own address.
- `provideHttpClient()` uses `fetch` from 22; to follow the progress of an upload `withXhr()`.

## Forms
kind: web
when: FormGroup, FormControl, FormBuilder, formControlName, ngModel, Validators, valueChanges, form(, formField, formRoot, updateOn
- One style for each form. Existing code: reactive forms with types, `inject(NonNullableFormBuilder)`; `getRawValue()` includes the disabled fields, `value` does not.
- Signal forms (`@angular/forms/signals`; new in 21, public in 22): `f = form(this.model, (p) => { required(p.email); email(p.email); })`, `<input [formField]="f.email">`, state in `f.email().errors()`.
- They send with `<form [formRoot]="f">` and `submission: { action }`; the action returns `{ kind, message, fieldTree: field.email }` to show an error of the server on its field.
- `min` and `max` accept numbers only (22).
- Show the error when the field was touched or the form was sent, tied with `aria-describedby`. Do not leave the button disabled without a reason in sight.
- A field of your own: `ControlValueAccessor` in old forms, a `value = model()` in signal forms.

## Routes and errors
kind: errors
when: Routes, canActivate, CanMatchFn, resolve, ActivatedRoute, withComponentInputBinding, ErrorHandler, RedirectCommand, router.navigate, provideRouter
- Guards are functions, and return `true` or a `UrlTree`: `inject(Router).parseUrl('/login')`, not `navigate()` and then `false`.
- `withComponentInputBinding()` gives the parameters of the address to `input()`. With `ActivatedRoute.snapshot` a page that is reused for another `id` does not update.
- From 22 parameters of the parents are inherited always: two levels with the same `:id` hide one another.
- `ErrorHandler` of the application sends to the log what nobody caught; `provideBrowserGlobalErrorListeners()` adds errors outside Angular.
- A lazy route that does not load after a release: catch it and reload the page.

## Server rendering
kind: web
when: @angular/ssr, provideClientHydration, isPlatformBrowser, afterNextRender, TransferState, RenderMode, window, document, allowedHosts, ngSkipHydration
- `window`, `document`, `localStorage` do not exist there: `afterNextRender(() => …)`, or `inject(DOCUMENT)`.
- The HTML must be the same on both sides: no random values, hours of the local zone, or `innerHTML` changed by hand.
- `app.routes.server.ts` decides for each route: `RenderMode.Prerender`, `Server`, `Client`. Pages with data of a user are never prerendered.
- Nothing of the request in variables of a module: they are shared by all visitors.
- List the host names in `security.allowedHosts` of `angular.json`, or `NG_ALLOWED_HOSTS`: the others get 400. The headers `X-Forwarded-*` are ignored unless `trustProxyHeaders`, to be switched on only behind a proxy that rewrites them.

## Tests
kind: testing
when: TestBed, ComponentFixture, fixture, fakeAsync, tick, HttpTestingController, whenStable, vitest, karma, jasmine, harness, componentRef.setInput
- New projects use Vitest from 21; Karma and Jasmine remain where they are. Look at the `test` target in `angular.json`.
- `await fixture.whenStable()` after a change, in place of a chain of `detectChanges()`. `fakeAsync` and `tick` need zone.js: with Vitest, `vi.useFakeTimers()`.
- `fixture.componentRef.setInput('id', 3)` for inputs, not an assignment.
- Requests: `provideHttpClient()`, then `provideHttpClientTesting()`, `httpMock.expectOne(url).flush(data)` and `httpMock.verify()` at the end.
- Look for text and role, or use the harnesses of Material (`MatButtonHarness`), not CSS classes.

## Security
kind: security
when: innerHTML, bypassSecurityTrustHtml, DomSanitizer, bypassSecurityTrustResourceUrl, nativeElement, ElementRef, environment.ts, withXsrfConfiguration, autoCsp, localStorage
- `{{ }}` escapes and `[innerHTML]` is cleaned. `bypassSecurityTrust…` switches this off: only on values written in the code, never on text of a user, not even “because the style disappears”.
- `nativeElement.innerHTML = x` goes round every protection.
- A guard hides a page; whoever wants calls the service directly: the server checks each request.
- `environment.ts` ends in the bundle: no keys.
- The header against forged requests is sent only to your own origin, if the server puts the cookie `XSRF-TOKEN`; other names with `withXsrfConfiguration`.
- `security.autoCsp: true` in `angular.json` writes the policy for scripts, not with server rendering; `Content-Security-Policy` with Trusted Types (`angular`, `angular#bundler`) from the server.
