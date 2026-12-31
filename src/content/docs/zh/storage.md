# 阿里云 OSS 与 MinIO 对象存储

[官方示例](https://github.com/gblgo/examples/tree/main/microservices/storage)在同一进程内提供两组对象接口。OSS 和 MinIO 分别管理自己的 SDK、凭据、连接和存储桶，可以单独使用，也可以同时启用。调用哪个包，就访问哪个存储服务。

## 直接引入需要的模块

| 存储服务 | 导入路径 | 配置段 | 示例接口 |
| --- | --- | --- | --- |
| 阿里云 OSS | `github.com/gblgo/contrib/storage/oss` | `gbl.storage.oss` | `/oss/objects/{name}` |
| MinIO | `github.com/gblgo/contrib/storage/minio` | `gbl.storage.minio` | `/minio/objects/{name}` |

OSS 和 MinIO 的独立模块均已发布 `v0.3.0`。先[安装 CLI](/docs/cli)，再进入包含 `go.mod` 的应用目录。选择需要的模块，两个服务都用时执行两条命令。

**阿里云 OSS**

```sh
go get github.com/gblgo/contrib/storage/oss@v0.3.0
```

**MinIO**

```sh
go get github.com/gblgo/contrib/storage/minio@v0.3.0
```

单独接入时，仅导入所选的包并启用相应的 YAML 配置段。使用 `oss.Put` 或 `minio.Put` 直接写入，无需安装公共模块。

从 `v0.2.0` 迁移时，移除公共包 `github.com/gblgo/contrib/storage` 的导入，将适配器的匿名导入改为普通导入。把 `storage.Put` 等调用改为 `oss.Put` 或 `minio.Put`，同时更新 `ObjectInfo`、`ErrUnavailable` 的包名。保留原有 YAML 配置段，如果使用了 `go.work`，移除其中的公共模块条目。更新代码后执行 `go mod tidy` 和 `go mod verify`。暂不迁移的项目可继续将公共包和使用的适配器一起固定在 `v0.2.0`。

## 运行示例

按[官方示例](/docs/examples)下载示例仓库。用 PowerShell 7 进入 `examples/microservices/storage`，执行 `go mod tidy` 和 `go mod verify`。准备专用测试桶，示例会覆盖并删除 `gbl-demo/hello.txt`。示例的 `application.yaml` 预选了 `minio` 配置，也可以选择 `oss` 或 `both`。切换前先停止当前进程。

```yaml
gbl:
  profiles:
    active: minio
  server:
    port: 9823
```

未启用的模块对有效对象键返回自己的 `oss.ErrUnavailable` 或 `minio.ErrUnavailable`。示例中对应的接口返回 HTTP 503，不会自动切换到另一个桶。

### 本地 MinIO

在本机 MinIO 创建 `gbl-demo` 桶。`application-minio.yaml` 中的 `endpoint` 为主机名或 IP 加可选端口，不带协议。示例为本地 HTTP 关闭 TLS，远端 HTTPS 使用 `secure: true`。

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

临时凭据还需在启动前设置 `MINIO_SESSION_TOKEN`。省略地域时 SDK 会查询桶所在地域。

### 阿里云 OSS

`application-oss.yaml` 的桶名由环境变量提供。修改下方地域以匹配实际的测试桶。只授予测试前缀需要的权限，避免将密钥写入 YAML。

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

临时凭据还需设置 `OSS_SESSION_TOKEN`。SDK 根据地域选择服务地址。自定义 `endpoint` 可填主机名或完整的 HTTP(S) 地址。兼容端点若要求桶名位于路径中，添加 `path-style: true`。

### 同时启用 OSS 和 MinIO

在同一个终端准备上面两组环境变量，然后只启动一次。`application-both.yaml` 在 `gbl.storage` 下分别启用了 `oss` 与 `minio`。两个客户端可以使用相同的对象键，读写和删除分别作用于各自的桶。

```powershell
$env:GBL_PROFILES_ACTIVE = 'both'
gbl run .
```

## 验证读写

服务仅允许本机回环直连。打开第二个 PowerShell 7 终端执行以下请求。脚本仅显示预签名链接的字段名。 以下请求使用 MinIO。验证 OSS 时，将地址中的 `/minio/` 换成 `/oss/`。双开时可在两边写入不同内容，删除一边的对象后验证另一边仍可下载。

```powershell
$url = 'http://127.0.0.1:9823/minio/objects/hello.txt'
Invoke-RestMethod $url -Method Put -ContentType 'application/json' -Body '{"text":"hello"}'
Invoke-RestMethod "$url/metadata"
$links = Invoke-RestMethod "$url/links"
$links.PSObject.Properties.Name
curl.exe -fsS $url
Invoke-RestMethod $url -Method Delete
```

| 接口 | 预期结果 |
| --- | --- |
| `PUT /minio/objects/hello.txt` | `uploaded` |
| `GET /minio/objects/hello.txt/metadata` | `Key` 为 `gbl-demo/hello.txt`，`Size` 为 5 字节 |
| `GET /minio/objects/hello.txt/links` | `get` 和 `put`，有效期为五分钟 |
| `GET /minio/objects/hello.txt` | `hello` |
| `DELETE /minio/objects/hello.txt` | `deleted` |

启动阶段检查配置和凭据，首次操作会访问存储服务。若返回 `502`，检查桶名、地址、地域和权限。若中断操作，请清理示例对象。按 Ctrl+C 停止并关闭终端。

## 在自己的应用中使用

下面演示直接上传到 OSS，并将 OSS 对象流式复制到 MinIO。单独使用时，只导入需要的包。调用前先校验业务权限。传入已知的字节数，未知长度可省略。下载后关闭读取流。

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

两个包各自提供 `Put`、`Get`、`Stat`、`Delete`、`PresignGet` 和 `PresignPut`。元数据类型分别是 `oss.ObjectInfo` 和 `minio.ObjectInfo`。预签名有效期为 1 秒到 7 天，避免将临时链接写入日志。

对象键使用 UTF-8，最多 1023 字节，禁止空路径段、反斜杠、点路径段和换行。示例额外限制文件名和前缀。实际服务应先验证调用方对具体对象的权限。

## 验证 MinIO 的预签名读写

本机 MinIO 实测先上传 `hello`（5 字节），通过预签名 GET 下载，再用预签名 PUT 将同一个对象覆盖为 `GBL 海蓝`（UTF-8 编码 10 字节）。应用和预签名 GET 均能读到新内容，删除后 SDK 返回 `NoSuchKey`。请使用专用私有桶，避免把签名链接写入日志。操作步骤见[官方示例](https://github.com/gblgo/examples/tree/main/microservices/storage)。
