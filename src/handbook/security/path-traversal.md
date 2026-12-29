---
title: Path traversal
about: Names from outside that lead out of the folder meant for them, when reading, writing, deleting or including. The check that holds, by language.
group: files
cwe: 22, 23, 36, 59, 73, 98
owasp: A01:2025
checked: 2026-12
---
A name of a file from a request is a small program for the file system: `..` goes up, a first `/` starts again from the root, a link leads
elsewhere. Joining it to a base folder does not tie it there. The check has to be made on the final path.

## What goes wrong
kind: danger
- Reading: settings, keys, source code, files of other customers, `/proc/self/environ`.
- Writing: a page in the folder of the site, a file started at the next run (cron, `.ssh/authorized_keys`, a module of the application). From there to running commands is one step.
- Deleting or renaming outside the folder. Checking whether a file exists is already information.
- Including: in PHP, in templates and in dynamic modules the file that is read is also run.
- On Windows more characters count: `\` separates as well, `C:` changes disk, `\\host\share` sends the credentials of the process to another machine, `name.txt::$DATA`, `CON`, a final dot or space give another file.
- Severity: critical for writing and including; high for reading where there are secrets or data of others.

## How to recognise it in the code
kind: signs
when: readFile, createReadStream, writeFile, unlink, sendFile, send_file, send_from_directory, open(, os.path.join, Path(, path.join, path.resolve, Paths.get, Path.of, new File(, FileInputStream, Path.Combine, File.ReadAllText, PhysicalFile, filepath.Join, http.ServeFile, os.Open, file_get_contents, fopen, readfile, File.read, File.join, Rails.root.join, originalname, include $, require $, include(, include_once, path.basename
- A path that contains a parameter, a header, the name of an uploaded file, a name inside an archive, a language, a theme, a column of the database.
- `join(base, name)` and nothing after: `join` shortens the `..` but goes above the base. In Python, Java, C#, Rust and in `path.resolve` an absolute name throws the base away.
- `startsWith(base)` without the final separator: `/srv/files-private` begins with `/srv/files`.
- `replace('../', '')`: `....//` becomes `../`; and it does not see `..\` nor `%2e%2e%2f` decoded later.
- The check before decoding or normalising, or on one variable while another is opened.
- An extension added to the end (`name + '.pdf'`) taken for a protection.
- nginx: `location /files { alias /srv/files/; }` without the final slash in the `location` serves the folder above with `/files../`.
- Addresses of internal services built in the same way: `fetch(base + '/users/' + id)`; `encodeURIComponent('..')` is still `..`, and the parser of the address shortens it.

## The safe way
kind: safe
when: resolve, realpath, normalize, startsWith, is_relative_to, GetFullPath, OpenRoot, IsLocal, base, folder, upload, download, allowlist
- Best: no name from outside. The request brings an identifier, the database gives the path; the names of files on disk are made by the program.
- A few files: a map from words to paths, written in the code.
- If a name is needed: refuse the ones with `/`, `\`, NUL, `:`, a first dot; or allow only `[A-Za-z0-9._-]{1,100}` without `..`.
- Then, always: make the final path (absolute, normalised, with the links followed) and check that it is inside the base, by components and not as text. Open that path and not the original one.
- Between the check and the opening the folder can change if others write there: use functions that open under a folder (`os.Root`, `openat2` with `RESOLVE_BENEATH`), or folders in which the users cannot create links.
- The process runs with an account that reads only what it needs; secrets are not in the same tree; in a container the file system is read-only.
- The answer for a refused name is the same as for one that is not there.

### for: javascript, typescript
```js
const BASE = await fs.realpath('/srv/files');
export async function inside(name) {
  const full = await fs.realpath(path.resolve(BASE, name));     // throws if it does not exist
  if (!full.startsWith(BASE + path.sep)) throw new NotFound();
  return full;
}
```
For a file to be written, `realpath` of the folder and then the name made by you. Express: `res.sendFile(name, { root: BASE, dotfiles: 'deny' })` does the check; `res.sendFile(path.join(BASE, name))` does not. `express.static` is safe on its folder: do not give it the root of the project.

### for: python
```python
BASE = Path("/srv/files").resolve()
full = (BASE / name).resolve()
if not full.is_relative_to(BASE):      # 3.9+
    raise NotFound()
```
`is_relative_to` only compares texts: without `resolve()` before, `/srv/files/../x` passes. Flask: `send_from_directory(BASE, name)`, not `send_file(BASE / name)`. Django: `FileSystemStorage` checks by itself, `open(os.path.join(MEDIA_ROOT, name))` does not.

### for: java, kotlin, scala, groovy
```java
Path base = Path.of("/srv/files").toRealPath();
Path full = base.resolve(name).toRealPath();          // for a new file: .normalize()
if (!full.startsWith(base)) throw new NotFoundException();
```
Compare `Path` with `Path`: `toString().startsWith` has the fault of the separator. `new File(base, name)` checks nothing; `getCanonicalPath()` follows links, `getAbsolutePath()` does not shorten. In Spring do not build `file:` resources from a parameter.

### for: csharp, fsharp, vbnet
```csharp
var root = Path.GetFullPath("/srv/files") + Path.DirectorySeparatorChar;
var full = Path.GetFullPath(name, root);
if (!full.StartsWith(root, StringComparison.Ordinal)) return Results.NotFound();
```
`Path.Combine(root, "/etc/x")` gives `/etc/x`. Links are not followed by `GetFullPath`: if users can create them, look at `FileInfo.LinkTarget`. For static files `PhysicalFileProvider`, which stays in its folder.

### for: go
```go
root, err := os.OpenRoot("/srv/files")   // Go 1.24+
f, err := root.Open(name)                // refuses what leaves, links included
```
Before 1.24: `filepath.IsLocal(name)` (1.20+), then `filepath.Join`; it does not see links. `path.Clean("/" + name)` before joining also keeps it inside. `http.FileServer` stays in its folder but shows lists and hidden files.

### for: php
```php
$base = realpath('/srv/files') . DIRECTORY_SEPARATOR;
$full = realpath($base . $name);
if ($full === false || !str_starts_with($full, $base)) { http_response_code(404); exit; }
```
`include`, `require` and `file_get_contents` also accept `php://`, `data:`, `phar://` and addresses: for pages a map, `$pages[$_GET['p']] ?? 'home.php'`. `allow_url_include` off. Laravel: `Storage::disk('files')->get($name)` stays in its folder.

### for: ruby
```ruby
base = File.realpath("/srv/files")
full = File.realpath(name, base)
raise ActionController::RoutingError, "Not Found" unless full.start_with?(base + File::SEPARATOR)
```
`Rails.root.join(name)` with an absolute name throws the root away. `send_file` and `render file:` check nothing.

### for: rust, c, cpp
Rust: `base.join(name).canonicalize()?.starts_with(&base)`, which compares components; `join` with an absolute path replaces the base; the crate `cap-std` opens under a folder. C: `realpath` and a comparison with the separator, or `openat2` with `RESOLVE_BENEATH` (Linux 5.6+).

## How to prove it
kind: check
when: test, security, file, path, download, traversal
- In a temporary folder: `base/ok.txt`, `outside.txt`, `base-private/x.txt`, and a link inside the base that leads outside. Only `ok.txt` is found.
- Names to try: `../outside.txt`, `..%2foutside.txt`, `%252e%252e%252f`, `....//outside.txt`, the absolute path, `../base-private/x.txt`, the name of the link, `..`, `.`, empty, with a NUL, 300 characters. On Windows also `..\outside.txt` and `C:\`.
- Go through HTTP with a client that does not shorten the path (`curl --path-as-is`): many clients take `..` away before sending, and the test passes without having tried anything.
- Good names must work: spaces, accents, a dot in the middle, a subfolder if foreseen.
- After writing and deleting: the content of the folder above is the same as before.

## What looks like it and is not
kind: not
- Paths made of constants, settings, or of an identifier already parsed as a number or UUID.
- Tools of the command line that open the file named by who starts them.
- Keys of an object storage (S3): `..` has no meaning there, but the prefix of the customer must still come from the server.
- Ready functions with a root (`send_from_directory`, `sendFile` with `root`, `express.static`), used on the right folder.
