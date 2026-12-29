---
title: Android and Jetpack Compose
about: Android applications in Kotlin with Compose: state in the right place, few recompositions, work that survives, permissions and components closed.
language: kotlin, java
uses: androidx.compose, com.android.application, com.android.library, AndroidManifest.xml, @Composable, androidx.activity, androidx.lifecycle, setContent, ComponentActivity, androidx.compose:compose-bom, androidx.activity:activity-compose, androidx.core:core-ktx, androidx.appcompat:appcompat
checked: 2026-12
versions: Android 17 is API 37. Google Play asks for targetSdk 36 since 31 August 2026. Compose BOM 2026.12.00, Android Gradle plugin 9.5. Read compileSdk, targetSdk and minSdk.
---
The system destroys and builds again the screen, and at times the whole process, whenever it likes. A composable function can run at any moment, many times,
or be left half way. Faults come from state kept in the wrong place and from effects written directly in the body.

## State and events
kind: idiom
when: remember, rememberSaveable, mutableStateOf, ViewModel, StateFlow, collectAsState, collectAsStateWithLifecycle, SavedStateHandle, viewModelScope, hiltViewModel, onEvent, LiveData
- One immutable state for the screen, given by the `ViewModel` as a `StateFlow`, and events that go up as functions. Composables below take values and lambdas, not the `ViewModel`: only so they can be previewed and tested.
- `collectAsStateWithLifecycle()`, not `collectAsState()`: the second goes on collecting in the background.
- `remember` is lost on rotation, `rememberSaveable` is not and survives the end of the process too. In the `ViewModel` the same with `SavedStateHandle`: a `ViewModel` survives rotation, not the death of the process. Try with “Don't keep activities”, and with `adb shell am kill`.
- `var text by remember { mutableStateOf(name) }` does not follow `name` when it changes: `remember(name)`, or no local state.
- A `MutableList` inside a state is changed without the screen knowing: a new list each time, or `mutableStateListOf`.
- Messages to be shown once are a field of the state, removed when shown. A `SharedFlow` loses them while the screen is not there.
- No `Context`, `View` or `Activity` in a `ViewModel`: they are never freed.

## Effects
kind: concurrency
when: LaunchedEffect, DisposableEffect, SideEffect, rememberCoroutineScope, rememberUpdatedState, derivedStateOf, snapshotFlow, produceState, lifecycleScope, repeatOnLifecycle, GlobalScope
- Nothing with an effect in the body of a composable: no call, no write to a state that was just read (an endless loop), no navigation.
- `LaunchedEffect(id)` starts again when `id` changes. The key is all it uses; `Unit` only for what is done once. If it must not start again but see the last value of a lambda: `rememberUpdatedState`.
- From a click: `rememberCoroutineScope().launch`, or better a function of the `ViewModel`. Saving in the scope of the composition is cancelled when one leaves the screen.
- `DisposableEffect(owner) { …; onDispose { … } }` for listeners.
- `derivedStateOf` when what is read changes much more often than the result, such as “show the button after the first row”. Not for joining two texts.
- In a `Fragment` or an `Activity`: `repeatOnLifecycle(Lifecycle.State.STARTED)`, with `viewLifecycleOwner` in fragments.

## Speed of Compose
kind: performance
when: LazyColumn, LazyRow, items(, itemsIndexed, Modifier, recomposition, @Stable, @Immutable, ImmutableList, Modifier.offset, graphicsLayer, baselineprofile, isMinifyEnabled, painterResource
- Measure a release build with R8 on: in debug Compose is slow whatever one does. Layout Inspector counts the recompositions; Macrobenchmark and a baseline profile for the start.
- With strong skipping (default since Kotlin 2.0.20) a composable is skipped if its parameters are the same: an unstable one, such as a `List`, is compared by identity. A list made again at each state redraws everything: `ImmutableList` of kotlinx, or keep the same one.
- `items(orders, key = { it.id })`: without a key, state and animations move to another row. `contentType` when rows are of different kinds.
- Values that change at every frame (scroll, animation) are read late: `Modifier.offset { IntOffset(x.value, 0) }`, `graphicsLayer { }`, not `Modifier.offset(x)`.
- A `LazyColumn` inside a `Column` with `verticalScroll` stops the program: everything goes in the one list with `item { }`.
- Sorting and filtering in the `ViewModel`, or in `remember(list, filter)`. Never disk or network on the main thread: `StrictMode` in debug shows it.

## Screens and layout
kind: web
when: Modifier, Scaffold, innerPadding, enableEdgeToEdge, WindowInsets, NavHost, NavController, NavDisplay, NavKey, BackHandler, onBackPressed, contentDescription, stringResource, MaterialTheme, WindowSizeClass
- The first optional parameter of a composable is `modifier: Modifier = Modifier`, put on the outermost element. The order counts: `padding` before `background` stays outside the colour, `clickable` before `padding` enlarges the area.
- With target 35 and later the content goes under the bars: use the `innerPadding` of `Scaffold`, `safeDrawingPadding()`, `imePadding()`. From 36 one cannot opt out.
- With target 36 `onBackPressed` is no longer called: `BackHandler`, or `OnBackPressedDispatcher`.
- On large screens the fixed orientation is ignored (target 36, and without a way out from 37): the layout follows `currentWindowAdaptiveInfo()`.
- Navigation: routes are `@Serializable` types, not texts put together. Pass the identifier, not the object. Navigation 3 (`NavDisplay`, a back stack that is a list of yours) is stable: for new projects, or where it is already used.
- Every image that means something has a `contentDescription`, the others `null`. Touch areas of 48 dp, `sp` for text, `stringResource` and `pluralStringResource` for words. Colours from `MaterialTheme`, not written in the code.

## Data and work in the background
kind: data
when: Room, @Dao, @Entity, DataStore, SharedPreferences, WorkManager, CoroutineWorker, Service, startForeground, AlarmManager, BroadcastReceiver, Retrofit, fallbackToDestructiveMigration, DownloadManager
- Work that must be finished: `WorkManager`, `enqueueUniqueWork`, with `Result.retry()`; it can run twice, so the server must accept repetitions. Not an ordinary service nor a scope of your own.
- A foreground service declares its `foregroundServiceType` and the permission of that type (target 34), and cannot be started from the background.
- Room: `suspend` or `Flow` in the DAO, a `Migration` for every version with `exportSchema = true` and a test. `fallbackToDestructiveMigration` erases the data of the users.
- `DataStore`, one single instance for each file, in place of `SharedPreferences`; `apply()` and not `commit()` where these stay.
- With target 37, reaching devices of the local network needs the permission `ACCESS_LOCAL_NETWORK`, and SMS with codes are delayed: use SMS Retriever.

## Security
kind: security
when: android:exported, PendingIntent, Intent, intent-filter, WebView, addJavascriptInterface, ContentProvider, FileProvider, EncryptedSharedPreferences, Keystore, usesCleartextTraffic, networkSecurityConfig, BuildConfig, Log.d, rawQuery, getParcelableExtra
- `android:exported="false"` unless others must call it. What is exported checks its `Intent` as input from outside: an extra never becomes an `Intent` to start.
- `PendingIntent` with `FLAG_IMMUTABLE`, and with an explicit component.
- Links that open the application: `https` with `android:autoVerify="true"`; a scheme of your own can be taken by any other application, so no codes or tokens in it.
- `WebView`: JavaScript only if needed, only addresses from a list, no `addJavascriptInterface` on pages of others, `allowFileAccess` off.
- Keys in `BuildConfig`, in resources or in native code can be read by anybody who has the APK: what is secret stays on the server.
- `EncryptedSharedPreferences` is deprecated: a key of the Android Keystore, and data encrypted with it. `allowBackup` and the rules of the backup decide what leaves the device.
- No tokens or personal data in `Log`. No `TrustManager` that accepts all, not even in debug: `networkSecurityConfig` with `debug-overrides`.
- `FileProvider` with the narrowest folder in `file_paths`, not `<root-path>`.

## Tests
kind: testing
when: createComposeRule, createAndroidComposeRule, onNodeWithText, onNodeWithTag, testTag, Espresso, Robolectric, runTest, Dispatchers.setMain, @HiltAndroidTest, MainDispatcherRule, connectedAndroidTest
- `ViewModel` on the JVM: `runTest`, `Dispatchers.setMain(…)` in a rule, fake repositories written by hand. A `StateFlow` with `stateIn(WhileSubscribed)` emits only if somebody collects: `backgroundScope.launch { vm.state.collect {} }`.
- Compose: `createComposeRule()`, `onNodeWithText`, or a role and a description; `testTag` when there is nothing else. `waitUntil { }`, not `sleep`.
- `./gradlew lint testDebugUnitTest`, and at least one test on the release build: R8 removes classes used by reflection. The `-keep` rule is for the class, not for the whole package.

## Building and versions
kind: versions
when: build.gradle.kts, compileSdk, targetSdk, minSdk, kapt, ksp, composeOptions, kotlinCompilerExtensionVersion, kotlin-android, libs.versions.toml, android.builtInKotlin, jniLibs, proguard-rules.pro
- With the Android plugin 9 Kotlin is built in: `org.jetbrains.kotlin.android` is removed, `kotlinOptions` becomes `kotlin { compilerOptions { } }`, `kapt` becomes KSP or `com.android.legacy-kapt`.
- From Kotlin 2.0 Compose is the plugin `org.jetbrains.kotlin.plugin.compose`; `kotlinCompilerExtensionVersion` goes away.
- Raising `targetSdk` changes how the program behaves, `compileSdk` does not: one level at a time, with the list of changes read. `Build.VERSION.SDK_INT` for what is above `minSdk`.
- Native libraries aligned to 16 KB pages: Google Play asks for it from applications with target 35 and later.
