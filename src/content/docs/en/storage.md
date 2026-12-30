# Object storage with Alibaba Cloud OSS and MinIO

The [object storage example](https://github.com/gblgo/examples/tree/main/microservices/storage) exposes the same HTTP routes for text uploads, downloads, metadata, temporary links and deletion on either provider. [Prepare the workspace](/docs/examples) and a dedicated, existing test bucket. This walkthrough overwrites and deletes `gbl-demo/hello.txt`.

## Choose a provider

Open PowerShell 7 in `examples/microservices/storage`. The base `application.yaml` selects MinIO by default. Choose one profile below and stop the current process before switching.

```yaml
gbl:
  profiles:
    active: minio
  server:
    port: 9823
```

You can import both adapters. Enabling both fails startup. With neither enabled, operations on valid keys return `storage.ErrUnavailable`.

### Local MinIO

Create a bucket named `gbl-demo` on your local MinIO server. The `endpoint` in `application-minio.yaml` accepts a host or IP with an optional port and no scheme. This local HTTP example disables TLS. Use `secure: true` for HTTPS.

```yaml
gbl:
  storage:
    minio:
      enabled: true
      endpoint: 127.0.0.1:9000
      bucket: gbl-demo
      region: us-east-1
      secure: false
```

```powershell
$env:GBL_PROFILES_ACTIVE = 'minio'
$env:MINIO_ACCESS_KEY = Read-Host 'MINIO_ACCESS_KEY' -MaskInput
$env:MINIO_SECRET_KEY = Read-Host 'MINIO_SECRET_KEY' -MaskInput
gbl run .
```

For temporary credentials also set `MINIO_SESSION_TOKEN` before startup. Omit the region to let the SDK discover the bucket location.

### Alibaba Cloud OSS

An environment variable supplies the bucket name in `application-oss.yaml`. Match the region below to the test bucket. Grant only the permissions needed for the test prefix and keep secrets out of YAML.

```yaml
gbl:
  storage:
    oss:
      enabled: true
      region: cn-hangzhou
      bucket: ""
```

```powershell
$env:GBL_PROFILES_ACTIVE = 'oss'
$env:GBL_STORAGE_OSS_REGION = 'cn-hangzhou'
$env:GBL_STORAGE_OSS_BUCKET = Read-Host 'Bucket'
$env:OSS_ACCESS_KEY_ID = Read-Host 'OSS_ACCESS_KEY_ID' -MaskInput
$env:OSS_ACCESS_KEY_SECRET = Read-Host 'OSS_ACCESS_KEY_SECRET' -MaskInput
gbl run .
```

For temporary credentials also set `OSS_SESSION_TOKEN`. The SDK selects the endpoint from the region. A custom `endpoint` accepts a hostname or an HTTP(S) origin. Set `path-style: true` for compatible endpoints that require the bucket in the path.

## Verify the requests

Connect directly over loopback. In a second PowerShell 7 terminal run the requests below. The script shows only the field names of the signed links.

```powershell
$url = 'http://127.0.0.1:9823/objects/hello.txt'
Invoke-RestMethod $url -Method Put -ContentType 'application/json' -Body '{"text":"hello"}'
Invoke-RestMethod "$url/metadata"
$links = Invoke-RestMethod "$url/links"
$links.PSObject.Properties.Name
curl.exe -fsS $url
Invoke-RestMethod $url -Method Delete
```

| Endpoint | Expected response |
| --- | --- |
| `PUT /objects/hello.txt` | `uploaded` |
| `GET /objects/hello.txt/metadata` | `Key` is `gbl-demo/hello.txt` and `Size` is 5 bytes |
| `GET /objects/hello.txt/links` | `get` and `put`, each valid for five minutes |
| `GET /objects/hello.txt` | `hello` |
| `DELETE /objects/hello.txt` | `deleted` |

Startup checks configuration and credentials locally. The first operation contacts the storage service. For a `502`, check bucket name, endpoint, region and permissions. If interrupted, remove the demo object. Stop with Ctrl+C and close the terminals.

## Use storage in your application

Keep the blank import for the provider you use. The functions below take a key you have already authorized. Supply the exact size in bytes or omit the third argument for an unknown length. Close the download stream after reading.

```go
import (
    "io"
    "time"

    "github.com/gblgo/contrib/storage"
    _ "github.com/gblgo/contrib/storage/minio"
    _ "github.com/gblgo/contrib/storage/oss"
)

func upload(key string, src io.Reader, size int64) (string, error) {
    if err := storage.Put(key, src, size); err != nil {
        return "", err
    }
    return storage.PresignGet(key, 5*time.Minute)
}

func download(key string, dst io.Writer) error {
    src, err := storage.Get(key)
    if err != nil {
        return err
    }
    defer src.Close()
    _, err = io.Copy(dst, src)
    return err
}
```

`storage.Stat(key)` also returns the content type, ETag and modification time. `storage.Delete(key)` removes the object. `storage.PresignPut(key, ttl)` creates an upload link. Set a lifetime between one second and seven days. Treat signed URLs as credentials and keep them out of logs.

Use UTF-8 keys up to 1023 bytes. Empty path segments, backslashes, dot segments and line breaks are rejected. The demo further restricts names and prefixes. In a deployed service, authorize access to each object before performing an operation.

## Verify signed reads and writes on MinIO

The local MinIO exercise uploaded `hello` (5 bytes), downloaded it through a signed GET, then overwrote the same key through a signed PUT with `GBL 海蓝` (10 UTF-8 bytes). Both the application and the signed GET returned the new content. After deletion the SDK reported `NoSuchKey`. Use a disposable private bucket and keep the signed links out of logs. See the [MinIO example](https://github.com/gblgo/examples/tree/main/microservices/storage) for the PowerShell commands.
