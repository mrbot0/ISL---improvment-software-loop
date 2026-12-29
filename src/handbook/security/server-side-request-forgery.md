---
title: Server-side request forgery
about: Your server calls an address chosen by somebody else: internal services, cloud metadata, redirects, DNS that changes. The check at the moment of connecting.
group: files
cwe: 918, 441
owasp: A01:2025, API7:2023
checked: 2026-12
---
Webhooks, link previews, imports “from an address”, PDF made from a page: the server goes where a user says, and from the inside it sees
what the outside does not. The checks on the text of the address nearly always fail: what counts is the IP one connects to.

## What goes wrong
kind: danger
- Internal services without sign-in answer to the server: databases with HTTP, administration panels, Kubernetes, queues, the machine itself on `127.0.0.1`.
- Cloud metadata (`169.254.169.254`, `metadata.google.internal`) give temporary credentials of the machine: from there one passes to the whole account.
- Also when the answer is not shown: the time and the kind of error say which doors are open, and a `POST` towards an internal service already does something.
- Schemes other than HTTP: `file://` reads files, `gopher://` and `ftp://` write on any port, where the library knows them.
- Severity: critical if metadata or internal services can be reached and the answer comes back; high without an answer; medium if the network really stops everything.

## How to recognise it in the code
kind: signs
when: fetch(, axios, got(, http.request, undici, requests.get, httpx, urlopen, urllib, aiohttp, HttpClient, RestTemplate, RestClient, WebClient, URL(, openConnection, OkHttpClient, HttpURLConnection, GetAsync, http.Get, http.NewRequest, curl_init, CURLOPT_URL, file_get_contents, Guzzle, Http::get, Net::HTTP, URI.open, Faraday, webhook, callback_url, image_url, hostname, endsWith(, puppeteer, page.goto, wkhtmltopdf, 169.254.169.254
- An address, or a piece of it (host, port, subdomain, path), that comes from the request, from the database, from an XML or a feed.
- `https://${region}.example.com/…` with `region` from outside: `evil.example/#` changes the host.
- Checks on the text: `startsWith('https://')`, lists of forbidden names (`localhost`, `127.0.0.1`), regular expressions. They miss `127.1`, `2130706433`, `0x7f.1`, `[::1]`, `[::ffff:10.0.0.1]`, a public name that points to a private address.
- The host compared by piece: `host.endsWith('example.com')` accepts `evilexample.com`, `includes` and `startsWith` accept `example.com.evil.net`. Right: `host === 'example.com' || host.endsWith('.example.com')`, with the dot.
- First the name is resolved and checked, then the library is called with the name: it resolves again, and the second answer can be another one (DNS rebinding).
- Redirects followed by the library: the check was made on the first address only.
- A browser on the server that opens pages or HTML of the users: every image, frame and script inside makes requests.
- Webhooks whose answer, status or error is shown to who set the address.

## The safe way
kind: safe
when: webhook, preview, import, proxy, allowlist, private, IsPrivate, is_global, BlockList, lookup, resolver, redirect, metadata, egress, InetAddressFilter
- If the destinations are known: a list of hosts written in the settings, exact comparison on the host of the parsed address. The client sends an identifier and not an address.
- If they can be anything: `https` only, port 443 (or a short list), no user and password in the address, and the check on the IP at the moment of the connection, for every IP and for every redirect.
- Allow only public addresses, instead of listing the private ones. The ones people forget: `0.0.0.0/8`, `100.64.0.0/10`, `169.254.0.0/16`, `192.0.0.0/24`, `198.18.0.0/15`, multicast and reserved from `224.0.0.0` on, and in IPv6 all that is not in `2000::/3`, plus the forms that contain an IPv4 (`::ffff:`, `64:ff9b::`, `2002:`).
- Redirects off, or followed by hand with the same check, a few at most.
- Times and sizes: seconds for connecting and in all, a maximum number of bytes, the type expected.
- Do not send internal headers, cookies or tokens; do not give back the body or the error as they are: “not reachable” for all.
- The network is the second wall: exit through a proxy that refuses private addresses, rules that let the service reach only what it needs, IMDSv2 required with one hop.
- Internal services ask for sign-in even from the inside.

### for: javascript, typescript
```js
const isPublic = (ip) => { const a = ipaddr.process(ip); return a.range() === 'unicast' && !/^198\.1[89]\./.test(a.toString()); };   // ipaddr.js
const lookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (err, found) => {
  if (!err && !found.every((a) => isPublic(a.address))) err = new Error('address not allowed');
  if (err) return cb(err);
  return opts.all ? cb(null, found) : cb(null, found[0].address, found[0].family);
});
const agent = new Agent({ connect: { lookup, timeout: 5000 } });      // undici
const url = new URL(input), host = url.hostname.replace(/^\[|\]$/g, '');
if (url.protocol !== 'https:' || (net.isIP(host) && !isPublic(host))) throw new BadRequest('address not allowed');
const res = await fetch(url, { dispatcher: agent, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
```
`lookup` is not called when the host is already an IP: that is why there are two checks. `fetch` here is the one of the package `undici`.

### for: python
```python
infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
ips = [ipaddress.ip_address(i[4][0]) for i in infos]
if not ips or any(not ip.is_global or ip.is_multicast for ip in ips): raise BadRequest()
r = httpx.get(f"https://{host_of(ips[0])}{path}", headers={"Host": host}, extensions={"sni_hostname": host}, timeout=10, follow_redirects=False)
```
`host_of` puts the brackets around an IPv6. One connects to the IP that was checked: `requests.get(url)` after the check resolves again. `is_global` is true for multicast and for `64:ff9b::/96`: refuse both. Keep `trust_env=False` if a proxy in the environment must not be used.

### for: java, kotlin, scala, groovy
Spring Boot 4.1+: a bean of type `InetAddressFilter` for the auto-configured `RestClient` and `WebClient`; clients made with `new`, and Feign, are outside; 4.1.0 to 4.1.2 did not filter redirects with the client of the JDK (CVE-2026-59410). Otherwise Apache HttpClient 5 with a `DnsResolver` that checks, or `Dns` of OkHttp (not called for a host that is an IP: check that apart), and redirects off. `isSiteLocalAddress` does not know `100.64.0.0/10` nor `fc00::/7`.

### for: csharp, fsharp, vbnet
```csharp
var handler = new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, ConnectCallback = async (c, ct) => {
  var ip = (await Dns.GetHostAddressesAsync(c.DnsEndPoint.Host, ct)).FirstOrDefault(IsPublic) ?? throw new HttpRequestException("address not allowed");
  var s = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
  try { await s.ConnectAsync(new IPEndPoint(ip, c.DnsEndPoint.Port), ct); return new NetworkStream(s, ownsSocket: true); } catch { s.Dispose(); throw; }
} };
```
`IsPublic` is yours: `MapToIPv4` first if `IsIPv4MappedToIPv6`, then the networks with `IPNetwork.Contains` (.NET 8+).

### for: go
```go
d := &net.Dialer{Timeout: 5 * time.Second, Control: func(_, addr string, _ syscall.RawConn) error {
	ap, err := netip.ParseAddrPort(addr)
	if err != nil { return err }
	if ip := ap.Addr().Unmap(); !ip.IsGlobalUnicast() || ip.IsPrivate() || reserved(ip) { return errors.New("address not allowed") }
	return nil
}}
client := &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{DialContext: d.DialContext}}
```
`Control` sees the final IP of every connection, redirects included. `IsGlobalUnicast` is true for private addresses and for `100.64.0.0/10`: `reserved` holds the networks that remain, as `netip.Prefix`. A `Transport` written like this uses no proxy.

### for: php
Symfony: `new NoPrivateNetworkHttpClient(HttpClient::create())`, usable outside Symfony too. With cURL: resolve, check with `FILTER_VALIDATE_IP` and `FILTER_FLAG_GLOBAL_RANGE` (8.2+), fix the IP with `CURLOPT_RESOLVE`, `CURLOPT_FOLLOWLOCATION` false, `CURLOPT_PROTOCOLS` limited to HTTPS. `file_get_contents($url)` also opens `file://` and `php://`: not for addresses from outside.

### for: ruby
The gem `ssrf_filter` (`SsrfFilter.get(url)`), or resolve, check with `IPAddr`, and `http.ipaddr = ip` on `Net::HTTP`. `URI.open` follows redirects.

### for: terraform, yaml
`http_tokens = "required"` and `http_put_response_hop_limit = 1` on the instances. In Kubernetes a `NetworkPolicy` for the exit that leaves out private networks and `169.254.169.254`.

## How to prove it
kind: check
when: test, security, ssrf, webhook, url, redirect
- Start in the test a small server on `127.0.0.1` that counts the calls. No attempt has to arrive: `http://127.0.0.1:PORT`, `http://localhost:PORT`, `http://127.1:PORT`, `http://2130706433:PORT`, `http://[::1]:PORT`, `http://[::ffff:127.0.0.1]:PORT`.
- A redirect: a public address, imitated, that answers 302 towards the local one.
- A name that answers first with a public IP and then with a private one: replace the function that resolves, and check that it is called once only for each connection, or that the second answer is refused.
- `file:///etc/hostname`, `ftp://`, an address with `user:pass@`: refused.
- An answer that never ends and one of 1 GB: closed by the limits.
- The message to the user is the same for a closed port, an open port and a refused address.
- Normal use: a public address works, with the certificate verified.

## What looks like it and is not
kind: not
- Addresses written in the settings or in the code, with only an identifier as a piece of the path, checked as a number or UUID.
- Requests that start from the browser of the user: they go from their network, not from yours.
- Webhooks towards addresses set only by who manages the installation.
- Tools of the command line and scripts that download what their user says.
