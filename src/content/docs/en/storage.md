# Object storage with Alibaba Cloud OSS and MinIO

The [official example](https://github.com/gblgo/examples/tree/main/microservices/storage) serves two route groups in one process. OSS and MinIO each own their SDK, credentials, connections and bucket. Use either or both. The package you call selects the service.

## Import the modules you need

| Service | Import | Configuration | Example route |
| --- | --- | --- | --- |
| Alibaba Cloud OSS | `github.com/gblgo/contrib/storage/oss` | `gbl.storage.oss` | `/oss/objects/{name}` |
| MinIO | `github.com/gblgo/contrib/storage/minio` | `gbl.storage.minio` | `/minio/objects/{name}` |

Both independent modules are available at `v0.3.0`. [Install the CLI](/docs/cli) and open the application directory containing `go.mod`. Run the command for the service you use, or both commands to use both services.

**Alibaba Cloud OSS**

```sh
go get github.com/gblgo/contrib/storage/oss@v0.3.0
```

**MinIO**

```sh
go get github.com/gblgo/contrib/storage/minio@v0.3.0
```

For a single service, import only its package and enable the corresponding YAML section. Call `oss.Put` or `minio.Put` directly. Neither client requires a shared storage module.

When migrating from `v0.2.0`, remove the parent `github.com/gblgo/contrib/storage` import and change the adapter imports from blank to regular imports. Replace calls like `storage.Put` with `oss.Put` or `minio.Put`. Qualify `ObjectInfo` and `ErrUnavailable` with the same package. Keep the existing YAML sections. If you use `go.work`, remove its old parent module entry. Run `go mod tidy` and `go mod verify` after updating your imports. Until migration, keep the old parent and the adapters you use pinned together at `v0.2.0`.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
```

Then choose one storage command from the previous section. This example reads metadata for an existing object. Upload a small file named `gbl-demo/hello.txt` to a test bucket and grant the test credentials read access to this object.

### Connect one provider

Create `main.go`. This file imports MinIO. For OSS alone, replace the import line with `store "github.com/gblgo/contrib/storage/oss"`. The rest stays the same. `store` is a file-local Go alias for the selected package.

```go
package main

import (
    store "github.com/gblgo/contrib/storage/minio"
    "github.com/gblgo/gbl"
)

// @Get("/storage/check")
func check(c *gbl.Context) string {
    if _, err := store.Stat("gbl-demo/hello.txt"); err != nil {
        c.AbortWithStatusString(503, "object unavailable")
        return ""
    }
    return "ok"
}

func main() { gbl.Run() }
```

Choose one of these `application.yaml` files in the working directory. A single provider needs no profiles. Use the MinIO API port, separate from the console. The example restricts `secure: false` to local HTTP.

**MinIO**

```yaml
gbl:
  server:
    port: 9823
  storage:
    minio:
      enabled: true
      endpoint: 127.0.0.1:9000
      secure: false
      region: us-east-1
      bucket: gbl-demo
```

```powershell
$env:MINIO_ACCESS_KEY = Read-Host 'MINIO_ACCESS_KEY' -MaskInput
$env:MINIO_SECRET_KEY = Read-Host 'MINIO_SECRET_KEY' -MaskInput
```

**OSS**

```yaml
gbl:
  server:
    port: 9823
  storage:
    oss:
      enabled: true
      region: cn-hangzhou
      bucket: ""
```

```powershell
$env:GBL_STORAGE_OSS_BUCKET = Read-Host 'Bucket'
$env:GBL_STORAGE_OSS_REGION = Read-Host 'Region'
$env:OSS_ACCESS_KEY_ID = Read-Host 'OSS_ACCESS_KEY_ID' -MaskInput
$env:OSS_ACCESS_KEY_SECRET = Read-Host 'OSS_ACCESS_KEY_SECRET' -MaskInput
```

In PowerShell 7 run just the environment commands for the selected provider. With temporary credentials also set `MINIO_SESSION_TOKEN` or `OSS_SESSION_TOKEN` as appropriate. Continue in the same terminal.

```bash
go mod tidy
go mod verify
gbl run .
```

From another shell run `curl -i http://127.0.0.1:9823/storage/check`. Expect status 200 and body `ok`. For 503, check that import and switch match, then check the bucket, region, exact key and read permissions. The probe does not write or delete data. Remove it after verification. To use both providers, merge both blocks under one `gbl.storage` key and give the imports distinct names as in the streaming copy below.

## Optional dual-provider example

Clone the [official examples](/docs/examples). Open PowerShell 7 in `examples/microservices/storage` and run `go mod tidy` and `go mod verify`. Use dedicated test buckets. The example overwrites and deletes `gbl-demo/hello.txt`. The example's `application.yaml` preselects the `minio` profile. You can also choose `oss` or `both`. Stop the current process before switching.

```yaml
gbl:
  profiles:
    active: minio
  server:
    port: 9823
```

For a valid key, a disabled adapter returns its own `oss.ErrUnavailable` or `minio.ErrUnavailable`. Its example routes return HTTP 503 without switching buckets.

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

### Enable OSS and MinIO together

Set both sets of credentials and the OSS bucket in one terminal. Start the application once. The `application-both.yaml` profile enables both `oss` and `minio` under `gbl.storage`. Each client's reads, writes and deletes target its own bucket, even for identical keys.

```powershell
$env:GBL_PROFILES_ACTIVE = 'both'
gbl run .
```

## Verify the requests

Connect directly over loopback. In a second PowerShell 7 terminal run the requests below. The script shows only the field names of the signed links. These requests use MinIO. Replace `/minio/` with `/oss/` for OSS. With both enabled, upload different values to each bucket, delete one and check that the other still downloads.

```powershell
$url = 'http://127.0.0.1:9823/minio/objects/hello.txt'
Invoke-RestMethod $url -Method Put -ContentType 'application/json' -Body '{"text":"hello"}'
Invoke-RestMethod "$url/metadata"
$links = Invoke-RestMethod "$url/links"
$links.PSObject.Properties.Name
curl.exe -fsS $url
Invoke-RestMethod $url -Method Delete
```

| Endpoint | Expected response |
| --- | --- |
| `PUT /minio/objects/hello.txt` | `uploaded` |
| `GET /minio/objects/hello.txt/metadata` | `Key` is `gbl-demo/hello.txt` and `Size` is 5 bytes |
| `GET /minio/objects/hello.txt/links` | `get` and `put`, each valid for five minutes |
| `GET /minio/objects/hello.txt` | `hello` |
| `DELETE /minio/objects/hello.txt` | `deleted` |

Startup checks configuration and credentials locally. The first operation contacts the storage service. For a `502`, check bucket name, endpoint, region and permissions. If interrupted, remove the demo object. Stop with Ctrl+C and close the terminals.

## Use storage in your application

This example uploads to OSS and streams a copy from OSS into MinIO. For a single service, import only its package. Authorize the key first. Supply the exact byte count when known, or omit it for a stream of unknown length. Close the download stream after reading.

```go
import (
    "io"
    "time"

    "github.com/gblgo/contrib/storage/minio"
    "github.com/gblgo/contrib/storage/oss"
)

func upload(key string, src io.Reader, size int64) (string, error) {
    if err := oss.Put(key, src, size); err != nil {
        return "", err
    }
    return oss.PresignGet(key, 5*time.Minute)
}

func copyToMinIO(key string) error {
    src, err := oss.Get(key)
    if err != nil {
        return err
    }
    defer src.Close()
    return minio.Put(key, src)
}
```

Each package exposes `Put`, `Get`, `Stat`, `Delete`, `PresignGet` and `PresignPut`. Metadata has type `oss.ObjectInfo` or `minio.ObjectInfo`. Signed links last one second to seven days. Keep them out of logs.

Use UTF-8 keys up to 1023 bytes. Empty path segments, backslashes, dot segments and line breaks are rejected. The demo further restricts names and prefixes. In a deployed service, authorize access to each object before performing an operation.

## Verify signed reads and writes on MinIO

The local MinIO exercise uploaded `hello` (5 bytes), downloaded it through a signed GET, then overwrote the same key through a signed PUT with `GBL 海蓝` (10 UTF-8 bytes). Both the application and the signed GET returned the new content. After deletion the SDK reported `NoSuchKey`. Use a disposable private bucket and keep the signed links out of logs. See the [MinIO example](https://github.com/gblgo/examples/tree/main/microservices/storage) for the PowerShell commands.
