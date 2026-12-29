---
title: Files sent by users
about: Uploads, from name and type to storage and download: files that run, pages served from your origin, decoders, sizes, signed addresses.
group: files
cwe: 434, 400, 646, 409
owasp: A06:2025, API4:2023
checked: 2026-12
---
An upload is three problems together: where the file is put, who opens it, and with which program. Name, type and size declared by the
request are written by the sender: they are a wish, not a fact.

## What goes wrong
kind: danger
- A file in a folder of the site with an extension that the server runs (`.php`, `.phtml`, `.jsp`, `.aspx`) is a program of somebody else on your machine.
- HTML, SVG and XML served from your origin run scripts with the session of who opens them: it is stored cross-site scripting.
- The program that opens the file has faults of its own: ImageMagick, Ghostscript, ffmpeg, LibreOffice, readers of PDF, of fonts, of archives. It is the most fragile part of the server and it is given data from strangers.
- A name chosen by the sender overwrites another file or leaves the folder.
- Space and memory: files without a limit, a picture of a few KB that becomes 50,000 by 50,000 pixels, a form with a hundred thousand parts.
- Documents of a person that can be reached with an address that never expires, or that can be guessed; pictures with the position where they were taken.
- Severity: critical if the file can be run; high if it is served as a page from your origin or if private files can be reached; medium for exhausting space.

## How to recognise it in the code
kind: signs
when: multer, formidable, busboy, originalname, mimetype, multipart, $_FILES, move_uploaded_file, getClientOriginalName, IFormFile, CopyToAsync, MultipartFile, getOriginalFilename, transferTo, request.FILES, UploadFile, secure_filename, ParseMultipartForm, FormFile, has_one_attached, CarrierWave, PutObjectCommand, createPresignedPost, getSignedUrl, generate_presigned_url, imagemagick, sharp, ffmpeg, Pillow
- The name of the sender used as name on disk, or only “cleaned”.
- The type taken from the request: `file.mimetype`, `$_FILES['f']['type']`, `file.ContentType`, `getContentType()`. Or only the end of the name: `x.php.jpg`, `x.jpg.php`, `x.PHP`.
- A list of forbidden extensions in place of the allowed ones.
- The folder of the files inside the one of the site (`public/`, `static/`, `wwwroot/`, `webapps/`).
- No maximum size, or a check made after having read everything in memory (`await file.read()`, `arrayBuffer()`).
- The download with the type given at the upload, without `Content-Disposition` and `nosniff`.
- Signed addresses for upload with a key, a type or a length chosen by the client, or lasting days.
- The download by identifier without asking whose the file is.

## The safe way
kind: safe
when: upload, storage, content type, magic, size, limit, Content-Disposition, nosniff, bucket, presigned, antivirus, resize, thumbnail
- Name: made by the server (random identifier), extension taken from the type recognised. The original name is kept in the database, only to be shown.
- Place: an object storage or a folder outside the site, where nothing is run.
- Type: recognise it from the first bytes, compare it with a short list of the allowed ones, and be aware that a file can be valid in two formats at once.
- Pictures: open them with the library and save them again in a known format. It takes away position, comments and what is hidden after the end. Read width and height before decoding, with a maximum number of pixels.
- Sizes: limit for the file, for the number of files and for the whole request, in the application and in the proxy; space for each account.
- Download: check of the rights, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, the type recognised. To show HTML, SVG or PDF in the page: another domain, registered for this, or `Content-Security-Policy: sandbox`.
- Conversions in a separate process or container, without network and keys, with limits of time and memory, on updated libraries. ImageMagick with a policy that allows only the formats needed.
- Files that others will download: antivirus, and not available until the answer comes.
- Signed addresses: key decided by the server, a few minutes, type and length fixed; after the upload look at the object (size, first bytes) before using it.

### for: javascript, typescript
```js
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 2 ** 20, files: 1, fields: 10, parts: 12 } });
app.post('/avatar', requireUser, upload.single('file'), async (req, res) => {
  const image = await sharp(req.file.buffer, { limitInputPixels: 25_000_000 }).rotate().resize(512, 512, { fit: 'cover' }).webp().toBuffer();
  await store.put(`avatars/${randomUUID()}.webp`, image, 'image/webp');
});
```
multer from version 2: 1.x stops with malformed requests. `sharp` also reads SVG: check the format with `metadata()` against the list. S3: a presigned `POST` can contain `content-length-range`, a presigned `PUT` cannot. Next.js: a Server Action takes 1 MB unless told otherwise.

### for: python
```python
with Image.open(upload.file) as im:                      # Pillow; Image.open reads the header only
    if im.format not in {"JPEG", "PNG", "WEBP"} or im.width * im.height > 25_000_000: raise BadRequest()
    im.convert("RGB").save(target, "WEBP")
```
Flask: `app.config["MAX_CONTENT_LENGTH"]`; `secure_filename` cleans a name but does not make it unique, and can return an empty text. Django: `DATA_UPLOAD_MAX_MEMORY_SIZE` does not count files, `FileExtensionValidator` looks only at the name. FastAPI: `UploadFile` has no limit: count while reading in pieces, and put a limit in the proxy.

### for: java, kotlin, scala, groovy
`spring.servlet.multipart.max-file-size` and `max-request-size` (1 MB and 10 MB by default: look for who put `-1`). Type with Apache Tika (`new Tika().detect(stream)`), not `getContentType()`. `transferTo(folder.resolve(UUID.randomUUID() + ".webp"))`. For pictures read the size with `ImageReader.getWidth(0)` before `ImageIO.read`.

### for: csharp, fsharp, vbnet
`Path.GetRandomFileName()` or a `Guid`, never `file.FileName`. `[RequestSizeLimit]` and `FormOptions.MultipartBodyLengthLimit`; look for `[DisableRequestSizeLimit]`. A folder outside `wwwroot`; `File(stream, "application/octet-stream", originalName)` to download.

### for: go
```go
r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
file, _, err := r.FormFile("file")
cfg, format, err := image.DecodeConfig(file)   // size and format, without decoding
```
The number given to `ParseMultipartForm` is how much stays in memory, not a limit. `http.DetectContentType` looks at 512 bytes: good as a first filter. `file.Seek(0, io.SeekStart)` before reading again.

### for: php
```php
$request->validate(['file' => ['required', File::image()->max('5mb')->dimensions(Rule::dimensions()->maxWidth(6000)->maxHeight(6000))]]);
$path = $request->file('file')->store('avatars', 'private');   // random name
```
Plain PHP: `finfo_file` for the type, `move_uploaded_file` towards a folder outside the site. In the folder of the files the server must not run PHP: check nginx or Apache. `getClientOriginalExtension()` is what the sender says.

### for: ruby
Active Storage recognises the type by itself but accepts everything: add checks on type and size (`active_storage_validations`). It serves HTML and SVG as attachments: do not take them out of `content_types_to_serve_as_binary`. Its permanent links are open to who has them: for private files a controller that checks. CarrierWave: `content_type_allowlist` and `extension_allowlist`.

## How to prove it
kind: check
when: test, security, upload, file, download
- Send a text with `<script>` inside, called `a.png` and declared `image/png`: refused. The same called `a.svg` and `a.html`: refused, or downloaded as an attachment.
- Names: `../x.png`, `x.php`, `x.png.php`, empty, 300 characters, `CON`, with a line break: the name on disk is always the one of the server.
- A file one byte over the limit: 413, memory and disk as before. A request without `Content-Length`: the same.
- A picture with a very large declared width: refused in milliseconds.
- Download with the account of another person: 404. Headers of the answer: `nosniff`, `attachment` or the right type.
- A picture with a position in its data: after the upload the position is gone.
- Request the file by its direct address in the storage: refused without a signature, and with one that has expired.

## What looks like it and is not
kind: not
- Files put there by who manages the site, in a reserved area. Name and type are still to be checked, with a lower priority.
- `Content-Type` of the request used as a first quick refusal, followed by the true check.
- Direct upload to a bucket, private and with signed addresses that are well limited: it is the recommended form.
- An import that reads the file and throws it away (CSV): here size, form of the data and formulas count, not the place.
