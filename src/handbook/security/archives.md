---
title: Archives and compressed data
about: Zip slip, links inside archives, bombs of data: opening zip, tar, gzip and the documents made of them without leaving the folder or filling the disk.
group: files
cwe: 22, 409, 59, 400
owasp: A01:2025, API4:2023
checked: 2026-12
---
An archive is a list of orders: “create this file, with this name, with these rights”. Who opens it for a stranger obeys. The other half
of the problem is size: what comes out is up to a thousand times larger than what came in, and says so only afterwards.

## What goes wrong
kind: danger
- An entry called `../../app/config.js`, or with an absolute path, is written outside the folder (zip slip): it replaces code, settings, scheduled jobs.
- An entry that is a link to a folder outside, followed by a file “inside” the link: the name is clean, the writing goes outside.
- Links and hard links read later by who builds a page or a backup: they show files of the server.
- A bomb: a few KB that become many GB, archives inside archives, millions of empty files, entries that share the same compressed data. The disk fills, or the memory.
- It holds also where nobody sees an archive: `docx`, `xlsx`, `odt`, `jar`, `apk`, `epub` are zips; `Content-Encoding: gzip` in a request; images PNG; packages of plugins.
- Severity: critical when code or settings can be overwritten; high for reading files; medium or high for the stop of the service.

## How to recognise it in the code
kind: signs
when: unzip, extractall, extractAllTo, ZipFile, ZipInputStream, ZipEntry, getName(), ZipArchive, ExtractToDirectory, ExtractToFile, tarfile, unpack_archive, tar.x, tar.extract, archive/zip, archive/tar, extractTo, PharData, rubyzip, Zip::File, gunzip, gunzipSync, inflate, zlib, decompress, GZIPInputStream, gzip.NewReader, zstd, brotli, unzipper, adm-zip, yauzl, .zip
- A cycle on the entries with `join(target, entry.name)` and the writing right after.
- A check on the name and none on the type of the entry: links, devices and hard links pass.
- `readAllBytes`, `getData()`, `gunzipSync(body)`, `io.ReadAll(gz)`: all in memory, without a maximum.
- The limit on the size of the file received taken for a limit on what comes out.
- The size read from the entry (`getSize()`, `entry.Length`, `file_size`) taken for true: it is written by who made the archive. It is good for refusing at once, not for trusting.
- Extraction over a folder that already has files, or with the rights and owner written in the archive.

## The safe way
kind: safe
when: extract, entry, archive, unpack, decompress, limit, ratio, bytes, filter, enclosed_name, maxOutputLength, import, backup, plugin
- Extract into a new and empty folder, made for this operation, and move from there only what is expected.
- For each entry: make the final path, check that it is inside the folder (by components), and that the type is file or folder. Links, devices and the rest are skipped or make the whole archive fail.
- Create files that must not exist yet: two entries with the same name (also with capital letters, or in another form of Unicode) are an error.
- Four limits: number of entries, bytes for each file, bytes in all, time. The bytes are counted while writing, and one stops at once.
- An archive inside another is a file: do not open it, or with a depth of one or two.
- Rights decided by you: no executable, no setuid, owner of the process.
- A process with little memory and a quota of disk, if the archives come from strangers.
- Documents (`docx`, `xlsx`): the limits of the library have to be left on.

### for: javascript, typescript
```js
zlib.gunzip(body, { maxOutputLength: 20 * 2 ** 20 }, done);          // beyond: ERR_BUFFER_TOO_LARGE
await tar.x({ file, cwd: fresh, strict: true, filter: (p, e) => ['File', 'Directory'].includes(e.type) && e.size < MAX });
```
For zip, `yauzl` with `lazyEntries`: it refuses names with `..` and absolute ones, and checks that the size is the declared one; count the total yourself. With `unzipper` and `adm-zip` do the check of the path by hand. Keep `tar` at the newest version: links that left the folder were repaired more than once in 2026. The limit of `express.json` counts the bytes after the decompression.

### for: python
```python
with zipfile.ZipFile(source) as z:
    entries = z.infolist()
    if len(entries) > 1000 or sum(e.file_size for e in entries) > 200 * 2**20: raise BadRequest()
    z.extractall(fresh)
with tarfile.open(source) as t:
    t.extractall(fresh, filter="data")
```
`zipfile` takes `..` and the first `/` out of the names by itself, and never gives more bytes than declared. `tarfile` needs `filter="data"` (default from 3.14, there from 3.12 and in the updates of the older ones); the filter itself was repaired in 3.13.4 and 3.12.11, so the version of Python counts; it puts no limit on sizes: go through the members first. The same `filter` in `shutil.unpack_archive`.

### for: java, kotlin, scala, groovy
```java
Path out = fresh.resolve(entry.getName()).normalize();
if (!out.startsWith(fresh)) throw new IOException("entry outside the folder");
if (entry.isDirectory()) { Files.createDirectories(out); continue; }
Files.createDirectories(out.getParent());
try (var w = Files.newOutputStream(out, StandardOpenOption.CREATE_NEW)) { total += copyAtMost(zip, w, MAX_TOTAL - total); }
```
`copyAtMost` reads 8 KB at a time and raises beyond the limit; `transferTo` has none. `ZipInputStream` ignores links; Commons Compress for tar has `isSymbolicLink()` and `isLink()`. Apache POI: do not lower `ZipSecureFile.setMinInflateRatio`.

### for: csharp, fsharp, vbnet
`ZipFile.ExtractToDirectory` and `TarFile.ExtractToDirectory` refuse what leaves the folder, but have no limit on the size. `entry.ExtractToFile(Path.Combine(folder, entry.FullName))` checks nothing: `Path.GetFullPath` and comparison with the folder plus separator. To count, copy from `entry.Open()` in pieces.

### for: go
```go
root, _ := os.OpenRoot(fresh)                      // Go 1.24+: it cannot leave the folder
if hdr.Typeflag != tar.TypeReg { continue }
f, err := root.OpenFile(hdr.Name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o640)
n, err := io.CopyN(f, tr, left+1)                  // n > left: too large; io.EOF is the normal end
```
Without `os.Root`: `filepath.IsLocal(name)`, and no links. `io.Copy` from a decompressor without `io.LimitReader` is the sign (gosec G110). `zip` and `tar` return `ErrInsecurePath` for bad names only with `GODEBUG=zipinsecurepath=0,tarinsecurepath=0`.

### for: php
Before `extractTo`: a cycle on `$zip->numFiles` with `statIndex($i)`, refusing names with `..`, `\`, a first `/`, and adding up `size`. Then extract outside the folder of the site. `gzdecode($data, $max)` and `gzuncompress($data, $max)` have the limit as second argument.

### for: ruby
rubyzip: `Zip.validate_entry_sizes = true` (default from 2.0); with a path composed by you, `entry.extract(File.join(dir, entry.name))`, no name is checked. `Zlib::GzipReader#read(max + 1)` and refuse if more comes.

### for: rust, shell
Rust: `entry.enclosed_name()` in the crate `zip`, `unpack_in` in `tar`, `reader.take(max)` for the size. Shell: `tar --no-same-owner --no-same-permissions -C "$fresh" -xf "$file"`, after having looked at the list with `tar -tvf`; put `ulimit -f` and a time limit.

## How to prove it
kind: check
when: test, security, zip, tar, archive, bomb
- Make the archives in the test, with a few lines: an entry `../out.txt`, one with an absolute path, one with `..\out.txt`, a link to `/tmp` followed by a file under the link, two entries with the same name. After the extraction the folder above is the same as before.
- Size: 50 MB of zeros become a few tens of KB; with a limit of 10 MB in the test the operation stops, and what was written is deleted.
- Number: 10,000 empty entries: refused quickly.
- A declared size lower than the true one: error, not a cut file taken for good.
- A normal archive, with folders, accents and empty files: extracted identical, compared by hash.
- Look at the memory of the process during the test: it must not grow with the content.

## What looks like it and is not
kind: not
- Archives made and read by the program itself, or downloaded from a fixed address with a hash checked before opening.
- Reading the list of the entries or a single entry with a constant name, without writing: only the size counts.
- Functions that already check the path (`ExtractToDirectory` in .NET, `filter="data"`, `enclosed_name`): the limit on sizes is what may be missing.
- Tools started by a developer on their own files.
