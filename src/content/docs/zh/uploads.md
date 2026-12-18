# 文件上传

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

自动上传绑定只在 POST、PUT、PATCH 的 `multipart/form-data` 请求中读取文件。文件 part 的**表单字段名**与 handler 形参名精确匹配；它与文本 form/query 的查找独立，path、query 或普通字符串都不能生成文件。

函数声明与 CLI 生成的参数名元数据要求见 [Handler](/docs/handlers)，文本字段见 [Form 与 Query 绑定](/docs/form-binding)。`*http.Request` 不是允许的 handler 注入参数；通过 Context 和 FileHeader 处理请求。

## 四种文件参数

| 参数类型 | 同名字段有文件 | 没有文件 |
|---|---|---|
| `*multipart.FileHeader` | 第一个文件的指针 | nil |
| `multipart.FileHeader` | 第一个文件的值拷贝 | 零值 FileHeader |
| `[]*multipart.FileHeader` | 同名字段全部文件，保持顺序 | nil 切片，长度 0 |
| `[]multipart.FileHeader` | 全部文件的值拷贝，保持顺序 | nil 切片，长度 0 |

文件参数不计入 JSON 的业务参数数量，也不单独参加 `Validatable` 校验。对单文件参数，即使上传多个文件也只注入第一个；要求精确一个文件时使用切片并检查长度。

### 文件缺失与空文件不同

- 没有匹配字段、只有同名文本字段、或使用非 multipart 媒体类型时，不自动报“必填文件”；指针为 nil，集合长度为 0。
- 带非空文件名的零字节文件仍是文件，通常得到非 nil FileHeader，`Size == 0`。
- multipart part 没有文件名/文件名为空时，标准解析器把它作为普通表单值，不会创建文件头。
- 使用值类型时，`Size == 0` 不能单独区分缺失与空文件；需要可靠判空优先使用指针。
- GET、HEAD、DELETE、OPTIONS 不自动读 multipart body；同名 query 不能补成文件。

FileHeader 也能作为业务 DTO 的字段，默认按仅将字段名首个字符小写的绑定名匹配上传（`File` → `file`），无需标签；可选的 `json` 标签可自定义绑定名：

```go
// 放在应用的类型声明处；需要 import "mime/multipart"。
type UploadForm struct {
    Title string
    File  *multipart.FileHeader
}
```

文本模式会递归绑定 DTO，文件字段仍按文件整体处理；path 不进入 FileHeader 的 `Header` 等内部字段。若 DTO 实现 Validate，由它显式检查文件字段。

## 打开文件与生命周期

`FileHeader.Open()` 返回 `multipart.File`，文件可能在内存，也可能在临时文件中。统一通过 Open 读取，不要依赖具体底层类型、内部存储路径或原始客户端文件名。

必须检查 Open/读取/保存错误，并关闭自己打开的句柄。不要忽略 `io.Copy` 或 `io.ReadAll` 的错误，也不要为了读文件直接把整个文件无上限读入内存。

### 临时文件何时清理

框架在本次请求链结束、Context 回收时调用 `MultipartForm.RemoveAll()`，正常返回、校验中断和 panic 路径均会尝试清理。清理是 best-effort，删除错误不会改变已决定的响应。

因此：

- 在当前 handler/请求链中完成读取或复制；不能把 FileHeader 存到异步队列，等请求结束再 Open。
- 关闭由 Open 得到的句柄；特别是 Windows 上，仍打开的句柄可能妨碍临时文件删除。
- 需要异步处理时，先复制到应用管理的存储，再入队存储 key；不要传 Context、writer 或临时上传句柄。
- 应用保存的文件不在框架 multipart 清理范围内，应有自己的保留/删除策略。

## 三个设置：硬上限与内存阈值

所有参数类型都是字节数 `gbl.ByteSize`（具名 int）；`1 << 20` 为 1 MiB。

| API | 默认值 | 控制范围 | 超出后的行为 |
|---|---|---|---|
| `SetMaxBodySize` | 5 MiB | POST/PUT/PATCH 的整个 body，包括文件、文本、multipart 头和边界 | 413 |
| `SetMaxUploadFileSize` | 1 MiB | 框架解析的每个带文件名的 multipart part | 任一文件超限即在 handler 前 413 |
| `SetMaxFileSize` | 2 MiB 配置值 | multipart 文件内容的**合计内存阈值** | 超出可落临时文件；不是上传大小硬上限 |

单文件恰好等于上限允许，超过才拒绝；整个 body 仍必须包含得下所有开销。非文件字段只受总 body 等解析边界控制，不受单文件上限限制。单文件上限不是所有文件大小之和的上限；文件数量/应用配额需要自行限制。

### 实际文件内存阈值是较小值

传给 multipart 解析器的阈值是：

```text
min(SetMaxFileSize 的配置值, SetMaxUploadFileSize 的配置值)
```

默认是 `min(2 MiB, 1 MiB) = 1 MiB`，不是 2 MiB。多个小文件合计也可能触发磁盘溢写；超过阈值的文件可能整体存盘，不应理解为精确切出某文件的“剩余字节”。

这只是文件内容的合计内存预算，**不是总请求或进程内存限额**；非文件字段、MIME 元数据、body 缓冲与解析器自身还会占用内存。

已知 `ContentLength >= 64 KiB`，且总 body 上限同时不大于单文件上限和有效文件内存预算时，框架才直接流式 `ReadForm`，并在关闭边界后排空尾部，以继续检查受限流。其他请求仍使用受总 body 上限保护的完整 body 缓冲；必要时先扫描单文件大小、阻止超大文件，再允许标准解析器溢写临时文件。默认总上限 5 MiB 大于单文件 1 MiB，因此默认走 buffered 路径。

降低 `SetMaxFileSize` 不保证流式上传或零拷贝，也不能把某条解析路径概括为所有请求单次解析或完整峰值内存保证。

### 每个 setter 只能调用一次

```go
// 放在 main 的 Run 之前；每个 API 各调用一次。
gbl.SetMaxBodySize(gbl.ByteSize(32 << 20))
gbl.SetMaxFileSize(gbl.ByteSize(4 << 20))
gbl.SetMaxUploadFileSize(gbl.ByteSize(5 << 20))
// 有效文件内存阈值 4 MiB；每个文件最多 5 MiB；总 body 最多 32 MiB。
```

三个 setter 都要求正数；非正值、第二次调用（即使值相同）、或 `Run` 已被调用/认领后再设置都会使启动失败并 panic。它们是装配期输入，不是服务期可热更新的开关。错误调用也可能已经占用该 setter 的一次性名额，不要 recover 后尝试重新配置。

总 body 上限也保护体方法的原始流处理：已知超大 Content-Length 在读取前被拒绝，未知/低报长度在读取中受限。自动参数解析把超限转换为 413；原始 handler 读取 `c.Body()` 时须自行处理 `http.MaxBytesError`。单文件上限**不适用于**应用自己读取的 raw-stream 上传。相关边界见 [Handler](/docs/handlers)和 [Context](/docs/context)。

## 安全保存：只使用服务端生成的文件名

不要把 `FileHeader.Filename` 拼入保存路径。即使标准解析器处理了部分路径信息，它仍是客户端输入；扩展名、Content-Type 和文件内容也不能作为可信身份或执行许可。

下例使用应用控制的目录和 `os.CreateTemp` 生成唯一名称：无外部依赖、不覆盖既有文件、额外限制实际复制字节数、检查写入/关闭失败并删除半成品。应用应保证存储目录由服务控制、不可由不可信用户替换，不把上传目录配置为可执行目录。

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

// 应用控制的目录，不来自 query、Filename 或其他客户端输入。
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

假设本地 `a.txt` 恰好包含 3 字节 `abc`，不含换行：

```sh
curl -F 'file=@a.txt' http://localhost:9801/inspect
# 200: bytes=3
curl -F 'other=@a.txt' http://localhost:9801/inspect
# 200: no file
curl -F 'title=notes' http://localhost:9801/upload
# 400: file is required
curl -F 'file=@a.txt' http://localhost:9801/upload
# 201: {"Key":"upload-123456789","Size":3}
# Key 是服务端随机生成的，示例中的具体数字每次不同。
```

该片段负责安全路径、有限复制和错误处理，不代替产品的鉴权、CSRF 防护、文件类型/签名检查、恶意内容扫描、配额、持久化事务或存储访问控制。文件存储权限在 Windows 上还应由目录 ACL 保证。

## 多文件与文本字段一起使用

下面的包级函数可加入上述程序，无需在 main 中调用；省略已有的 imports/main，仍由 CLI 启动。文件集合长度与每个指针都由应用显式检查，`title` 使用文本 body-key 优先规则。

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

这是检查与计数示例，不宣称把文本文件验证成图片；真实保存时逐一调用安全保存逻辑，并处理部分成功时的应用级回滚。

## 解析错误与中间件边界

不要在中间件中预调用原生 multipart 解析或预填 `Request.MultipartForm`：它可能绕过 GBL 的受限解析器并拥有临时文件。框架发现预填的 MultipartForm 时，会尝试清理并拒绝该请求，而不是信任它。

| 失败 | 未提交时的响应 |
|---|---|
| 文件缺失 | 默认正常绑定零值；由应用决定必填响应 |
| boundary 缺失/非法、损坏或截断 multipart | 400，客户端安全解析错误文本 |
| 总 body 或任一单文件超限 | 413，`Request Entity Too Large` |
| 临时文件创建、磁盘/内部读取失败 | 500，`Internal Server Error`；内部原因进日志 |
| 业务 DTO 的 Validate 返回错误 | 400，校验文本原样 |
| 应用保存失败 | 应用明确处理；上述示例返回 500 `cannot save upload` |

上限、绑定和应用校验各自负责不同层次，不要把文件内存阈值当硬限制，也不要把 FileHeader 的元数据当安全验证。进一步阅读：[参数校验](/docs/validation)、[错误处理](/docs/errors)。
