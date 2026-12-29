---
title: Flutter
about: Flutter with a light build, state where it belongs, controllers closed, a context that is still valid after an await, and tests that end.
language: dart
uses: package:flutter, flutter:, sdk: flutter, StatelessWidget, StatefulWidget, flutter_test, flutter_lints, material_ui, runApp, cupertino_icons, flutter_riverpod, flutter_bloc, go_router
checked: 2026-12
versions: 3.50 with Dart 3.14 is the newest (November 2026). Read the environment lines of pubspec.yaml and .fvmrc; flutter --version says what is really used.
---
`build` can be called sixty times a second: it describes, it does not work. Most faults are a future made inside `build`, a controller never closed,
or a `BuildContext` used after an `await` when the screen is already gone.

## Widgets and state
kind: idiom
when: StatelessWidget, StatefulWidget, setState, initState, didUpdateWidget, didChangeDependencies, InheritedWidget, ValueNotifier, ChangeNotifier, Provider, Riverpod, Bloc, GlobalKey, build(
- Follow the way of managing the state that the project has (Riverpod, Bloc, Provider): a second one costs more than the fault it repairs.
- `setState` for what concerns one widget only: a tab, a field, an animation. Data that others need goes above.
- In `build` no network, no writes, no `setState`, no new controller, no new future.
- `initState` for creating, `didUpdateWidget` when the parent passes other values, `didChangeDependencies` for what reads the `context` (`Theme.of`, `MediaQuery`): in `initState` these throw.
- A value of `widget` copied into the state no longer follows the parent: read `widget.name` in `build`.
- Pieces of the screen are widgets of their own, with a `const` constructor, not methods `_buildHeader()`: only a widget can be left out when nothing changed.
- State does not change in place: with Riverpod and Bloc a list that was modified and is the same object gives no redraw. `[...items, item]`.
- `GlobalKey` only for `Form` and few other cases. In lists that move, `ValueKey(item.id)`: without it the state remains at the position. Never `UniqueKey()` made in `build`.

## After an await
kind: concurrency
when: BuildContext, mounted, context.mounted, async, await, FutureBuilder, StreamBuilder, Navigator, showDialog, ScaffoldMessenger, compute, Isolate.run, addPostFrameCallback
- `await save(); if (!context.mounted) return; Navigator.of(context).pop();` (3.7+). In a `State` that uses its own context, `if (!mounted) return;`, also before `setState`. The lint is `use_build_context_synchronously`: do not silence it.
- `FutureBuilder(future: load())` starts again at every redraw: the future is a field, created in `initState`, or it comes from the state manager.
- `snapshot.hasError` is handled first: a builder that looks only at `hasData` turns for ever.
- `onPressed: () async { … }` loses its errors: `try` inside, and the button disabled until it ends, otherwise two taps make two orders.
- Reading a large JSON or an image: `await compute(parse, text)` or `Isolate.run`, with a function outside the class.
- In a search field a delay of about 300 ms with a `Timer`, and the answer of an old request must not cover the new one.

## What has to be closed
kind: resources
when: dispose, TextEditingController, AnimationController, ScrollController, FocusNode, StreamSubscription, Timer, addListener, removeListener, WidgetsBindingObserver, OverlayEntry, TabController
- `TextEditingController`, `AnimationController`, `ScrollController`, `FocusNode`, `TabController`, `Timer`, subscriptions: made in `initState` or as `late final`, closed in `dispose`, with `super.dispose()` last.
- The class that creates a controller closes it: one received from outside is not disposed.
- `addListener` has its `removeListener`, with the same function and not a new lambda.
- `AnimationController(vsync: this)` with `SingleTickerProviderStateMixin`; with more than one, `TickerProviderStateMixin`.
- When the application goes to the background it can be closed without notice: save at `AppLifecycleState.paused`, not in `dispose`. `AppLifecycleListener` (3.13+).

## Layout and lists
kind: pitfalls
when: Column, Row, Expanded, Flexible, ListView, ListView.builder, SingleChildScrollView, overflowed, unbounded, IntrinsicHeight, Stack, SafeArea, LayoutBuilder, MediaQuery, shrinkWrap
- Constraints go down, sizes come up, the parent puts in place. “Vertical viewport was given unbounded height”: a `ListView` in a `Column` wants `Expanded`. “RenderFlex overflowed”: a text in a `Row` wants `Expanded`, with `overflow: TextOverflow.ellipsis`.
- `Expanded` stands directly in a `Row`, `Column` or `Flex`, not inside a `Padding`.
- `shrinkWrap: true` builds the whole list: `CustomScrollView` with slivers when more things scroll together.
- `ListView(children: […])` builds all the elements, `ListView.builder` those that are seen. `itemExtent` or `prototypeItem` when they are all as high.
- `MediaQuery.sizeOf(context)` (3.10+) in place of `MediaQuery.of(context).size`, which redraws at each change, keyboard included.
- Fixed heights break with large text. Try with `TextScaler.linear(2)`, a narrow screen, the keyboard open and a language written from right to left (`EdgeInsetsDirectional`).
- Android draws under the bars of the system: `SafeArea`, or the `padding` of `MediaQuery`.

## Speed
kind: performance
when: const, RepaintBoundary, Opacity, ClipRRect, saveLayer, Image.network, cacheWidth, AnimatedBuilder, profile, DevTools, jank, precacheImage, CachedNetworkImage
- Measure with `flutter run --profile` on a real and modest telephone: debug is slow in another way, the simulator says nothing.
- `const` wherever possible, and `setState` as far down as possible.
- In `AnimatedBuilder` the part that does not change is passed as `child`.
- `Opacity` animated, `ClipRRect` and shadows in long lists are dear: `FadeTransition`, a colour with transparency, a border radius on the `BoxDecoration`.
- Images: `cacheWidth` and `cacheHeight` close to the size shown. One of 4000 × 3000 pixels takes 48 MB in memory.
- `RepaintBoundary` around what moves by itself, after having seen in DevTools that the rest is repainted.
- Size: `flutter build appbundle --analyze-size`, and Android App Bundle rather than one APK for all.

## Data, platform and security
kind: security
when: shared_preferences, flutter_secure_storage, dart-define, MethodChannel, webview_flutter, http.get, Uri.parse, jsonDecode, badCertificateCallback, sqflite, go_router, deep link, url_launcher, print(
- `shared_preferences` is a readable file: tokens in `flutter_secure_storage`. Keys in the code, in `--dart-define` or in an asset `.env` are in the application of everybody.
- `badCertificateCallback` that returns `true`, and `HttpOverrides.global` put there for a test, must not leave the machine.
- Links that open the application are requests from outside: in `go_router` check the parameters and who is signed in with `redirect`, also for the inner routes.
- `webview_flutter`: JavaScript only where needed, and `NavigationDelegate` with a list of addresses. `launchUrl` only with `https`, `mailto`, `tel`.
- `sqflite`: `db.query('orders', where: 'id = ?', whereArgs: [id])`.
- `MethodChannel`: the name of the method and the types are checked by nobody; handle `PlatformException` and `MissingPluginException`, or use Pigeon.
- `print` ends up in the log of the device in release too: `debugPrint` behind `kDebugMode`, and no personal data.
- Checking the permissions only in the interface protects nothing: the server decides.

## Tests
kind: testing
when: testWidgets, WidgetTester, pumpWidget, pump(, pumpAndSettle, find., expectLater, matchesGoldenFile, integration_test, mocktail, tester.tap, runAsync, bloc_test
- `await tester.pumpWidget(MaterialApp(home: OrderScreen(repo: fake)))`: without `MaterialApp` or `Directionality` many widgets throw.
- After `tap` and `enterText` comes `await tester.pump()`. `pumpAndSettle` never ends if there is an animation without end, such as a progress indicator: `pump(const Duration(milliseconds: 300))`.
- Real futures (network, files) do not complete in `testWidgets`: fake them, or `tester.runAsync`. `Image.network` receives a 400.
- Find by what the person sees: `find.text`, `find.bySemanticsLabel`; `find.byKey` when there is nothing else.
- `matchesGoldenFile` gives different pixels on different systems: only on one, the one of CI, and with fonts loaded.
- `integration_test` on a device for the two or three paths that count.
- Checks: `dart format --output=none --set-exit-if-changed .`, `flutter analyze`, `flutter test`.

## What changed between versions
kind: versions
when: withOpacity, WillPopScope, MaterialStateProperty, RaisedButton, describeEnum, package:flutter/material.dart, material_ui, cupertino_ui, textScaleFactor, onReorder, GlobalMaterialLocalizations, gradle, upgrade
- 3.50: Material and Cupertino inside the framework are deprecated in favour of the packages `material_ui` and `cupertino_ui`: `dart fix --apply --code=migrate_design_widgets`, then `flutter pub add material_ui`. Types with the same name from the two sides are different: move the whole application at once, and look first whether the packages it uses are ready.
- Before: `withOpacity(0.5)` is `withValues(alpha: 0.5)` (3.27), `WillPopScope` is `PopScope`, `MaterialStateProperty` is `WidgetStateProperty`, `textScaleFactor` is `textScaler`; `describeEnum(x)` is gone (3.47): `x.name`.
- 3.38: a `SnackBar` with an action no longer closes by itself; iOS wants `UISceneDelegate`. 3.44: Kotlin comes with the Android plugin.
- To upgrade: `flutter upgrade`, `flutter pub outdated`, `dart fix --dry-run`, then a build for Android and one for iOS: the tests do not see the native part. Changes under `android/` and `ios/` are compared with those of a new project.
