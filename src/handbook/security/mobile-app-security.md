---
title: Mobile apps
about: Android, iOS, React Native and Flutter: what stays on the device, the doors opened to other apps, web views, the network, and what only the server can check.
group: platform
cwe: 312, 922, 926, 927, 939, 749, 295, 798, 532
owasp: A01:2025, A02:2025, A04:2025, M1:2024, M3:2024, M4:2024, M5:2024, M8:2024, M9:2024
checked: 2026-12
---
The app runs on a machine that belongs to somebody else. Whoever has the phone can read the package, change it, watch the network and call the
server without the app. So the app protects the data of its user from the other apps and from thieves; the rules are checked by the server.

## What goes wrong
kind: danger
- Secrets inside the package: keys of services, passwords, tokens of administration. Opening an APK or an IPA takes minutes; making the names unreadable does not hide the strings.
- Rules only in the app: price, subscription, role, “the user passed the fingerprint”. A request made by hand skips them.
- Tokens and documents written in the clear, in the backup, in the shared memory, in the picture of the app that the system keeps for the list of the recent ones.
- Another app opens an internal screen, sends a link made on purpose, or receives a message meant for yours.
- A web view that shows pages of others and has a bridge to the functions of the phone.
- Severity: critical for a secret that opens the server; high for a token that another app can read, or a component that acts without asking; low for what requires a phone already unlocked and modified.

## How to recognise it in the code
kind: signs
when: SharedPreferences, MODE_WORLD_READABLE, getExternalStorage, UserDefaults, NSUserDefaults, AsyncStorage, shared_preferences, android:exported, intent-filter, getStringExtra, PendingIntent, sendBroadcast, addJavascriptInterface, setJavaScriptEnabled, WebView, WKWebView, evaluateJavaScript, onReceivedSslError, X509TrustManager, HostnameVerifier, badCertificateCallback, NSAllowsArbitraryLoads, usesCleartextTraffic, android:debuggable, allowBackup, UIPasteboard, CFBundleURLSchemes, kSecAttrAccessibleAlways, LAContext, BiometricPrompt, BuildConfig
- Tokens in `SharedPreferences`, `UserDefaults`, `AsyncStorage`, `shared_preferences`, a database without encryption, files on the external storage.
- `android:exported="true"` on an activity, service, receiver or provider that does something without checking who calls; a `ContentProvider` with a query joined from its arguments; a `FileProvider` that shares the root (`<root-path>`).
- Parameters of a link or of an `Intent` used at once: address opened in a web view, `redirect`, name of a file, a nested `Intent` started as it is.
- `addJavascriptInterface` or a handler of messages in a web view that can go to any address; `setAllowUniversalAccessFromFileURLs(true)`.
- `handler.proceed()` in `onReceivedSslError`, a `TrustManager` with empty methods, `badCertificateCallback = (_, _, _) => true`: whoever is on the network reads everything.
- A sign-in inside a web view of the app; OAuth with a custom scheme and without PKCE.
- A fingerprint that gives back only true or false, and the code goes on with that.
- `Log.d`, `print`, `NSLog` with tokens or answers; keys in `strings.xml`, `Info.plist`, `.env` of React Native, `BuildConfig`.

## The safe way
kind: safe
when: Keychain, Keystore, EncryptedSharedPreferences, secure storage, deep link, universal link, App Links, exported, web view, pinning, biometric, OAuth, PKCE, attestation, ProGuard
- What must be secret stays on the server. In the app only public identifiers, and keys limited by package, signature and function.
- Short tokens, refreshed; the one that lasts in the secure storage of the system; deleted at sign-out also on the server.
- Links: verified ones (App Links, universal links) and not custom schemes for what counts. The parameters are values of a list or identifiers; an action asks for confirmation, with the user already signed in.
- Sign-in in the browser of the system (Custom Tabs, `ASWebAuthenticationSession`), with PKCE.
- Web view: only your own hosts, compared exactly on every navigation; the rest opens in the browser. No bridge on pages of others.
- Certificates checked by the system. Pinning only if the risk asks for it, with a spare key and an end date: a mistake there closes the app for everybody.
- Attestation (Play Integrity, App Attest) is one sign among others for the server, checked on the server. It is not a permission.
- Screens with data that matter: hidden in the list of the recent apps, and on Android `FLAG_SECURE` where needed.

### for: java, kotlin
Android: `android:exported="false"` unless needed (explicit since target 31), and a permission with `signature` between apps of your own. `PendingIntent.FLAG_IMMUTABLE`, explicit `Intent`. Keys in the Android Keystore; Jetpack `EncryptedSharedPreferences` is deprecated: DataStore with a key of the Keystore, for example through Tink. Files of the app in `filesDir`. `dataExtractionRules` (Android 12+) and `fullBackupContent` leave tokens out of the backup. Local pages with `WebViewAssetLoader`. Biometrics with a `CryptoObject`: without the finger the key does not open.

### for: swift, objc
Keychain with `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, not `Always`. The Keychain survives the removal of the app: clean it at the first start. For the fingerprint put the protection on the item with `SecAccessControlCreateWithFlags(…, .biometryCurrentSet, …)`, not only `evaluatePolicy`. No `NSAllowsArbitraryLoads`; exceptions host by host. Files with `.completeFileProtection`. Codes in the pasteboard with `.localOnly` and an expiry.

### for: javascript, typescript
React Native and Expo: `expo-secure-store` or `react-native-keychain`, not `AsyncStorage`. What is in `.env` or `EXPO_PUBLIC_` is in the package. `react-native-webview`: `originWhitelist` with your hosts (the default admits every web address), `onShouldStartLoadWithRequest`, and check `event.nativeEvent.url` in `onMessage`.

### for: dart
`flutter_secure_storage` instead of `shared_preferences`. No `HttpOverrides` that accept every certificate, not even “for the tests”: put the certificate of the tests in the configuration of the debug build. Values from `--dart-define` are readable in the package.

## How to prove it
kind: check
- Open the package that is published (`apkanalyzer`, `jadx`, `strings`) and search for keys, internal addresses, `debuggable`. Look at the merged manifest, not at the one you write: libraries add components.
- After an ordinary use look at the files of the app on an emulator (`adb shell run-as package ls -R`): no token in the clear, none in the log (`adb logcat`).
- Call every exported component from outside: `adb shell am start -n package/.Activity --es key value`. It asks to sign in, or refuses.
- Open links with unexpected values: another host, `javascript:`, a path with `..`, an identifier of others.
- Put a proxy with a certificate of its own in between, without installing it on the device: the app must refuse the connection.
- Repeat the important requests with `curl`, changing price, role and owner: the server answers no.

## What looks like it and is not
kind: not
- Keys of Firebase or of maps in the package: they are public by design. Look instead at the rules of the database and at the limits of the key.
- The main activity exported: it has to be.
- The absence of root detection, of obfuscation, of pinning: at most an improvement, not a fault, unless the contract asks for it.
- Tokens readable on a phone unlocked and rooted by its owner.
