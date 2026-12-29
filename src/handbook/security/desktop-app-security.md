---
title: Desktop apps
about: Electron, Tauri and web views on the desktop: the bridge between page and system, links, updates, and the small servers that listen on the computer.
group: platform
cwe: 94, 346, 749, 494, 78, 350, 1188
owasp: A02:2025, A05:2025, A08:2025
checked: 2026-12
---
In a desktop app made with web pages, a script in the wrong place is no longer a matter of cookies: it can have the files and the commands of the user.
Everything depends on how narrow the bridge between the page and the system is, and on whether the update really comes from you.

## What goes wrong
kind: danger
- A text drawn as HTML (a message, a name of a file, a page of others in a window) becomes the execution of programs, if the page can reach Node, or a bridge that is too wide.
- `openExternal` with an address from outside starts other things than the browser: files, shares of the network, protocols of installed programs.
- A server on `localhost` believes that whoever calls is the program itself. Every page open in the browser can call it, and with a trick on DNS (rebinding) it can also read the answers.
- An update downloaded without a check of the signature: whoever controls the server, or the bucket, runs code on all the computers.
- The link `myapp://…` with parameters that become arguments of a command.
- Severity: critical when it goes from a page or from a link to the execution of commands; high for the reading of files.

## How to recognise it in the code
kind: signs
when: BrowserWindow, webPreferences, nodeIntegration, contextIsolation, webSecurity, sandbox: false, ipcMain.handle, ipcMain.on, ipcRenderer, contextBridge, exposeInMainWorld, shell.openExternal, setAsDefaultProtocolClient, autoUpdater, electron-updater, loadURL, webview, tauri::command, invoke_handler, tauri.conf.json, capabilities, dangerousRemoteDomainIpcAccess, AddHostObjectToScript, WebMessageReceived, CefSharp, QWebChannel, js_api, listen(, 0.0.0.0, 127.0.0.1, Process.Start, UseShellExecute
- `nodeIntegration: true`, `contextIsolation: false`, `sandbox: false`, `webSecurity: false`, `allowRunningInsecureContent`: the defaults are safe (isolation since Electron 12, sandbox since 20), so somebody changed them.
- `exposeInMainWorld('api', ipcRenderer)`, or a function `send(channel, …args)` open to any channel.
- `ipcMain.handle('read-file', (e, path) => readFile(path))`: path, command or SQL from the page, and `e.senderFrame` never looked at.
- Pages from the network in the same window that has the bridge; no handler for `will-navigate` and `setWindowOpenHandler`.
- Tauri: a capability for `"windows": ["*"]`, `remote.urls` with a wildcard, `fs:` or `shell:` permissions without a scope, `"csp": null`.
- `app.listen(3000)` without a host: it listens on every network. No check of `Host` and of `Origin`, and `GET` addresses that change something.
- Updates over `http://`, or with the check switched off (`verifyUpdateCodeSignature: false`, `dangerousInsecureTransportProtocol`).

## The safe way
kind: safe
when: preload, bridge, ipc, senderFrame, openExternal, csp, capability, updater, pubkey, fuses, Host header, Origin, rebinding, safeStorage
- The page shows, the other side decides. The bridge has functions of the business (`exportInvoice(id)`), not of the system (`readFile(path)`, `run(cmd)`).
- Each function on the side of the system checks who calls (the address of the frame) and the arguments with a scheme.
- Pages of others in the browser of the user, or in a window without a bridge.
- A strict `Content-Security-Policy` also for local pages: `script-src 'self'`.
- Before opening an address outside: `new URL(x)`, only `https:` (and `mailto:` if needed).
- Updates: signed, with the public key inside the program, over `https`, never to a lower version. The key that signs is not on the server that distributes.
- A supported version of the engine: for Electron the last three major ones. Chromium in it has public faults every few weeks.
- Secrets in the store of the system (Credential Manager, Keychain, Secret Service), not in a JSON in the folder of the user.

### for: javascript, typescript
```js
contextBridge.exposeInMainWorld('api', { exportInvoice: (id) => ipcRenderer.invoke('invoice:export', id) });
// main
ipcMain.handle('invoice:export', (event, id) => {
  const from = new URL(event.senderFrame?.url ?? 'about:blank');
  if (from.protocol !== 'app:' || from.host !== 'main') throw new Error('not allowed');
  return exportInvoice(z.number().int().positive().parse(id));
});
win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
win.webContents.on('will-navigate', (event) => event.preventDefault());
```
Local pages through `protocol.handle('app', …)`, not `file://`. Refuse by default in `setPermissionRequestHandler`. With `@electron/fuses` switch off `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments`. The link of a second start arrives in `argv`: read only the one element that begins with your scheme.

### for: rust
Tauri 2: one file of capabilities for each window, with only the permissions it uses and a scope for paths and programs (`$APPDATA/exports/*`). Commands of your own registered in `invoke_handler` are open to every window unless they are declared with `AppManifest::commands` in `build.rs`. A `#[tauri::command]` receives text of the page: check it as that of a request.

### for: csharp, fsharp, vbnet
WebView2: `WebMessageReceived` with a check of `args.Source`, messages in JSON with a scheme, instead of `AddHostObjectToScript`; `NavigationStarting` that cancels every other host. `Process.Start` with `UseShellExecute = true` opens anything: only addresses already checked.

### for: python, cpp, java
pywebview `js_api`, Qt `QWebChannel`, CEF, JavaFX `setMember`: the object given to the page has only the methods that are needed, and the page is only the local one. `QDesktopServices::openUrl` and `webbrowser.open` after the check of the scheme.

## Small servers on the computer
kind: safe
when: listen(, 127.0.0.1, 0.0.0.0, localhost, Host, Origin, dashboard, port, express, http.createServer, HTTPServer, uvicorn, Kestrel, ListenAndServe, named pipe, unix socket
- Listen on `127.0.0.1`, written explicitly. Where the client is not a browser, a Unix socket or a named pipe with the rights of the user is better.
- Refuse every request whose `Host` is not `127.0.0.1:port` or `localhost:port`: it is what closes rebinding. If `Origin` is there, it must be your own.
- A random token created at the start, given to the page by the program that opens it, asked for on every request: other users and programs of the same computer can reach the port too.
- No `Access-Control-Allow-Origin: *`. Nothing changes with a `GET`. Changes only with `Content-Type: application/json`, which another site cannot send without asking first.
- The paths received are resolved and stay inside the folder of the work.

## How to prove it
kind: check
- In the console of the page: `typeof require`, `typeof process`, and the list of what is on `window.api`. Try each function with a path outside, an unexpected number, an object.
- Put `<img src=x onerror=…>` that changes the title in every text that is shown: nothing must happen.
- `curl -H 'Host: example.org' http://127.0.0.1:PORT/` answers 403 or 421; the same with `Origin: https://example.org`; the same from another computer of the network: no connection.
- Open links of the app with unexpected text, spaces, quotes, `--` options.
- Give the updater a file with one byte changed, one with another signature, one of an older version: refused all three times.

## What looks like it and is not
kind: not
- `nodeIntegration` in a worker or in a hidden window that loads only files of the package and shows no text from outside: poor, not an entrance.
- A server on `127.0.0.1` with the check of `Host`, of `Origin` and a token: it is the right form.
- Users who change their own files or open the developer tools: it is their computer.
