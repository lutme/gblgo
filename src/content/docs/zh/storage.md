# 阿里云 OSS 与 MinIO 对象存储

[对象存储示例](https://github.com/gblgo/examples/tree/main/microservices/storage)用同一组 HTTP 接口上传和下载文本、查看元数据、生成临时链接及删除对象。请先准备[配套工作区](/docs/examples)和一个已创建的专用测试桶。验证过程会覆盖并删除 `gbl-demo/hello.txt`。

## 选择存储服务

在 `examples/microservices/storage` 目录打开 PowerShell 7。`application.yaml` 默认使用 MinIO，按需选择下面一个配置启动。切换前先停止当前进程。

```yaml
gbl:
  profiles:
    active: minio
  server:
    port: 9823
```

两个适配器都可以匿名导入，同时启用会导致启动失败。没有启用任何适配器时，使用有效对象键调用存储接口会返回 `storage.ErrUnavailable`。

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

## 验证读写

服务仅允许本机回环直连。打开第二个 PowerShell 7 终端执行以下请求。脚本仅显示预签名链接的字段名。

```powershell
$url = 'http://127.0.0.1:9823/objects/hello.txt'
Invoke-RestMethod $url -Method Put -ContentType 'application/json' -Body '{"text":"hello"}'
Invoke-RestMethod "$url/metadata"
$links = Invoke-RestMethod "$url/links"
$links.PSObject.Properties.Name
curl.exe -fsS $url
Invoke-RestMethod $url -Method Delete
```

| 接口 | 预期结果 |
| --- | --- |
| `PUT /objects/hello.txt` | `uploaded` |
| `GET /objects/hello.txt/metadata` | `Key` 为 `gbl-demo/hello.txt`，`Size` 为 5 字节 |
| `GET /objects/hello.txt/links` | `get` 和 `put`，有效期为五分钟 |
| `GET /objects/hello.txt` | `hello` |
| `DELETE /objects/hello.txt` | `deleted` |

启动阶段检查配置和凭据，首次操作会访问存储服务。若返回 `502`，检查桶名、地址、地域和权限。若中断操作，请清理示例对象。按 Ctrl+C 停止并关闭终端。

## 在自己的应用中使用

按需保留对应的匿名导入。以下函数接收已完成授权的对象键。上传长度按字节计算，未知时可省略第三个参数。读取后应及时关闭下载流。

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

`storage.Stat(key)` 还会返回内容类型、ETag 和修改时间。`storage.Delete(key)` 删除指定对象。`storage.PresignPut(key, ttl)` 生成临时上传地址。签名时长支持 1 秒至 7 天。预签名地址等同于临时凭据，避免写入日志。

对象键使用 UTF-8，最多 1023 字节，禁止空路径段、反斜杠、点路径段和换行。示例额外限制文件名和前缀。实际服务应先验证调用方对具体对象的权限。

## 验证 MinIO 的预签名读写

本机 MinIO 实测先上传 `hello`（5 字节），通过预签名 GET 下载，再用预签名 PUT 将同一个对象覆盖为 `GBL 海蓝`（UTF-8 编码 10 字节）。应用和预签名 GET 均能读到新内容，删除后 SDK 返回 `NoSuchKey`。请使用专用私有桶，避免把签名链接写入日志。操作步骤见[官方示例](https://github.com/gblgo/examples/tree/main/microservices/storage)。
