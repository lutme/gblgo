# File Uploads

Start examples with `go run github.com/gblgo/gbl/cmd/gbl run` (`gbl run` after init). Save complete programs as `main.go`; fragments omit imports/main, declare route functions at package scope and place statements inside the relevant function. Route functions outside the main package must be exported.

Automatic upload binding reads files only from `multipart/form-data` on POST, PUT and PATCH. The file part's **form field name** must exactly match the handler parameter name. File lookup is independent of text form/query lookup; path, query and ordinary strings cannot create a file.

See [Handlers](/docs/handlers) for function declarations and CLI-generated parameter-name metadata, and [Form & Query Binding](/docs/form-binding) for text fields. `*http.Request` is not a supported injected handler parameter; use Context and FileHeader APIs.

## Four file parameter shapes

| Parameter type | Files under the matching field | No matching file |
|---|---|---|
| `*multipart.FileHeader` | Pointer to the first file | nil |
| `multipart.FileHeader` | Value copy of the first file | Zero FileHeader |
| `[]*multipart.FileHeader` | All files, in order | Nil slice, length zero |
| `[]multipart.FileHeader` | Value copies of all files, in order | Nil slice, length zero |

File parameters do not count toward JSON business parameters or participate directly in `Validatable`. Single-file shapes select the first even when several files are uploaded. To require exactly one, use a slice and check its length.

### Missing files differ from empty files

- An absent matching field, a same-named text field, or a non-multipart media type does not automatically cause a required-file error: pointers are nil and collections have length zero.
- A zero-byte part with a nonempty filename is still a file, normally with a non-nil FileHeader and `Size == 0`.
- A part without a filename, or with an empty filename, is treated as a regular form value by the standard parser, not a file header.
- With value parameters, `Size == 0` alone cannot distinguish absence from an empty file. Prefer pointers for reliable absence checks.
- GET, HEAD, DELETE and OPTIONS do not automatically read multipart bodies. Same-named query values cannot supply files.

FileHeader shapes can also be business DTO fields. By default, only the first character of the field name is lowercased to select upload fields (`File` → `file`); no tags are required. Optional `json` tags can customize binding names:

```go
// Application type declaration; requires import "mime/multipart".
type UploadForm struct {
    Title string
    File  *multipart.FileHeader
}
```

Text mode recursively binds the DTO, but file fields are handled as units. Path does not enter FileHeader internals such as Header. If the DTO implements Validate, it must explicitly check its file fields.

## Opening files and lifetime

`FileHeader.Open()` returns `multipart.File`, backed by memory or a temporary file. Always use Open; do not depend on concrete storage types, internal paths or the original client filename.

Check Open/read/save failures and close every handle you open. Do not ignore `io.Copy`/`io.ReadAll` errors or read an entire file into memory without a bound.

### Temporary-file cleanup

GBL calls `MultipartForm.RemoveAll()` when the request chain ends and Context is recycled. Cleanup is attempted on normal returns, validation aborts and panics. It is best-effort: removal failures do not change the response already decided.

Therefore:

- Read or copy within the current handler/request chain. Do not enqueue FileHeaders for opening after the request ends.
- Close handles returned by Open. On Windows, open handles can prevent temporary-file deletion.
- For asynchronous work, copy into application-managed storage first and enqueue its key, not Context, writer or temporary upload handles.
- Application-saved files are not removed by multipart cleanup; define your own retention/deletion policy.

## Three settings: hard caps and memory threshold

Arguments use `gbl.ByteSize`, a named int measured in bytes. `1 << 20` is 1 MiB.

| API | Default | Scope | Exceeding it |
|---|---|---|---|
| `SetMaxBodySize` | 5 MiB | Entire POST/PUT/PATCH body, including files, text, multipart headers and boundaries | 413 |
| `SetMaxUploadFileSize` | 1 MiB | Every framework-parsed multipart part carrying a filename | Any oversized file causes 413 before the handler |
| `SetMaxFileSize` | 2 MiB configured value | **Aggregate memory threshold** for multipart file contents | Excess can spill to temporary files; not a hard upload cap |

A file exactly at its cap is allowed; exceeding it is not. The total body must still fit all overhead. Non-file fields are governed by the total body and parser boundaries, not the per-file cap. The per-file cap is not a cap on the sum of all file sizes; file-count limits and application quotas are your responsibility.

### Effective file memory is the smaller setting

The threshold passed to multipart parsing is:

```text
min(configured SetMaxFileSize, configured SetMaxUploadFileSize)
```

The default is `min(2 MiB, 1 MiB) = 1 MiB`, not 2 MiB. Several small files can collectively cause spilling. An overflowing file may be stored wholly on disk; do not interpret this as slicing out precisely its “remaining bytes.”

This is an aggregate file-content memory budget, **not a total request or process memory cap**. Non-file fields, MIME metadata, body buffers and parser storage consume additional memory.

Only known `ContentLength >= 64 KiB` bodies whose total body cap fits both the per-file cap and effective file memory budget use streaming `ReadForm`. The framework then drains the tail after the closing boundary to keep checking the capped stream. Other requests retain a complete body buffer bounded by the total cap, with a per-file size scan when needed to reject oversized files before the standard parser can spill to temporary files. The default 5 MiB total cap exceeds the 1 MiB per-file cap, so defaults use the buffered path.

Lowering `SetMaxFileSize` does not guarantee streaming or zero-copy uploads. No single path is a guarantee of one parse for every request or of complete peak memory usage.

### Each setter is one-shot

```go
// In main before Run; call each API once.
gbl.SetMaxBodySize(gbl.ByteSize(32 << 20))
gbl.SetMaxFileSize(gbl.ByteSize(4 << 20))
gbl.SetMaxUploadFileSize(gbl.ByteSize(5 << 20))
// Effective file memory: 4 MiB; per file: 5 MiB; total body: 32 MiB.
```

Each setter requires a positive value. Nonpositive values, a second call even with the same value, or calls after `Run` is called/claimed cause startup failure and panic. These are assembly inputs, not hot-reload controls. A failed call may already consume its one-shot slot; do not recover and retry configuration.

The total body cap also protects raw-stream body-method handlers: known oversized Content-Length is rejected before reading; unknown/understated lengths are bounded while reading. Automatic parsing maps overflow to 413, while raw handlers reading `c.Body()` must handle `http.MaxBytesError` themselves. The per-file cap **does not apply** to application-managed raw-stream uploads. See [Handlers](/docs/handlers) and [Context](/docs/context).

## Safe saving with server-generated filenames

Never append `FileHeader.Filename` to a storage path. Even if the standard parser removes some path information, it remains client input. Extensions, Content-Type and contents are not trusted identity or execution permission either.

This example uses an application-controlled directory and `os.CreateTemp` for unique names. It needs no external dependencies, does not overwrite existing files, additionally bounds bytes copied, checks write/close errors and deletes partial files. Ensure the directory is service-controlled and cannot be replaced by untrusted users; do not configure it as executable storage.

```go
package main

import (
    "errors"
    "fmt"
    "io"
    "log"
    "mime/multipart"
    "net/http"
    "os"
    "path/filepath"

    "github.com/gblgo/gbl"
)

const maxSavedFileBytes int64 = 5 << 20

// Application-controlled, never from query, Filename or other client input.
const storageDir = "./uploads"

type StoredUpload struct {
    Key  string
    Size int64
}

func saveUpload(file *multipart.FileHeader) (StoredUpload, error) {
    if file == nil {
        return StoredUpload{}, errors.New("file is required")
    }
    if file.Size > maxSavedFileBytes {
        return StoredUpload{}, errors.New("file is too large")
    }
    src, err := file.Open()
    if err != nil {
        return StoredUpload{}, err
    }
    defer src.Close()

    if err := os.MkdirAll(storageDir, 0700); err != nil {
        return StoredUpload{}, err
    }
    dst, err := os.CreateTemp(storageDir, "upload-*")
    if err != nil {
        return StoredUpload{}, err
    }
    keep := false
    defer func() {
        _ = dst.Close()
        if !keep {
            _ = os.Remove(dst.Name())
        }
    }()

    n, err := io.Copy(dst, io.LimitReader(src, maxSavedFileBytes+1))
    if err != nil {
        return StoredUpload{}, err
    }
    if n > maxSavedFileBytes {
        return StoredUpload{}, errors.New("file is too large")
    }
    if err := dst.Close(); err != nil {
        return StoredUpload{}, err
    }
    keep = true
    return StoredUpload{Key: filepath.Base(dst.Name()), Size: n}, nil
}

func main() {
    gbl.SetMaxBodySize(gbl.ByteSize(32 << 20))
    gbl.SetMaxFileSize(gbl.ByteSize(4 << 20))
    gbl.SetMaxUploadFileSize(gbl.ByteSize(maxSavedFileBytes))

    gbl.Run()
}

// @Post("/inspect")
func inspect(file *multipart.FileHeader) string {
    if file == nil {
        return "no file"
    }
    return fmt.Sprintf("bytes=%d", file.Size)
}

// @Post("/upload")
func upload(c *gbl.Context, w http.ResponseWriter, file *multipart.FileHeader) StoredUpload {
    if file == nil {
        c.AbortWithStatusString(http.StatusBadRequest, "file is required")
        return StoredUpload{}
    }
    saved, err := saveUpload(file)
    if err != nil {
        log.Printf("save upload failed: %v", err)
        c.AbortWithStatusString(http.StatusInternalServerError, "cannot save upload")
        return StoredUpload{}
    }
    w.WriteHeader(http.StatusCreated)
    return saved
}
```

Assume local `a.txt` contains exactly the three bytes `abc`, with no newline:

```sh
curl -F 'file=@a.txt' http://localhost:9801/inspect
# 200: bytes=3
curl -F 'other=@a.txt' http://localhost:9801/inspect
# 200: no file
curl -F 'title=notes' http://localhost:9801/upload
# 400: file is required
curl -F 'file=@a.txt' http://localhost:9801/upload
# 201: {"Key":"upload-123456789","Size":3}
# Key is server-generated; the example's exact digits vary each time.
```

This covers safe paths, bounded copying and error handling, not product authentication, CSRF protection, type/signature checks, malicious-content scanning, quotas, durable transactions or storage access controls. On Windows, also enforce storage permissions with directory ACLs.

## Multiple files with text fields

Add this package-level function to the program above without calling it from main. Existing imports/main are omitted; start through the CLI. Application code checks collection length and every pointer. `title` follows the text body-key precedence rule.

```go
// @Post("/gallery")
func gallery(c *gbl.Context, title string, photos []*multipart.FileHeader) string {
    if len(photos) == 0 || len(photos) > 4 {
        c.AbortWithStatusString(http.StatusBadRequest, "upload 1 to 4 photos")
        return ""
    }
    for _, photo := range photos {
        if photo == nil || photo.Size == 0 {
            c.AbortWithStatusString(http.StatusBadRequest, "empty photo")
            return ""
        }
    }
    return fmt.Sprintf("%s: %d photos", title, len(photos))
}
```

```sh
curl -F 'title=album' -F 'photos=@a.txt' -F 'photos=@a.txt' \
  'http://localhost:9801/gallery?title=query'
# 200: album: 2 photos
```

This checks/counts uploads and does not claim to validate a text file as an image. For real storage, call safe saving per file and handle application-level rollback after partial success.

## Parsing failures and middleware boundaries

Do not pre-parse multipart or populate `Request.MultipartForm` in middleware: it can bypass GBL's bounded parser and own temporary files. GBL detects a pre-populated MultipartForm, attempts cleanup and rejects the request rather than trusting it.

| Failure | Uncommitted response |
|---|---|
| Missing file | Bind zero values normally; application decides required-file response |
| Missing/invalid boundary, damaged or truncated multipart | 400, client-safe parse error text |
| Total body or any individual file over its cap | 413, `Request Entity Too Large` |
| Temporary-file creation, disk/internal read failure | 500, `Internal Server Error`; internal causes logged |
| Business DTO Validate returns an error | 400, validation text verbatim |
| Application saving failure | Application handles explicitly; example returns 500 `cannot save upload` |

Limits, binding and application validation protect different layers. Do not confuse memory thresholds with hard caps or metadata with security validation. Continue with [Validation](/docs/validation) and [Error Handling](/docs/errors).
