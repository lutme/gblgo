# 错误与 panic

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

GBL 区分三类出口：应用显式写出的中止响应、框架的固定/安全请求错误、非预期 panic。最外层请求边界只保护当前请求 goroutine；已提交或已 Hijack 的响应不能再替换。自定义 `PanicProcessor` 只接管真正到达该边界且仍可渲染的 panic，不是所有错误的统一过滤器。

## 默认响应策略

下表描述**未注册处理器、未被应用 recover 拦截且响应仍可替换**时的默认结果：

| 来源 | 默认响应与日志 |
|---|---|
| 显式 `AbortWithStatusString/JSON` | 尚无已记录响应时，使用应用指定的最终 status 和安全 body；已记录响应时保留原响应 |
| 请求解析失败 | 客户端格式错误为 400 和安全解析信息；超限为 413 `Request Entity Too Large` |
| 内部 body I/O、临时文件等失败 | 500 `Internal Server Error`；细节进服务端日志 |
| 参数绑定/类型转换失败 | 400 `Bad Request`；参数名、Go 类型与转换细节只进日志 |
| `Validatable` 校验失败 | 400 和应用 `Validate` 的错误文本；记录校验失败 |
| 返回值或中止 JSON 编码返回错误 | 500 `response serialization failed`；记录原编码错误 |
| exact `http.ErrAbortHandler` panic | 不经框架日志/处理器，不生成 500；重新 panic 给 net/http 中止请求 |
| 其他未预期 panic | 500 `Internal Server Error`；记录恢复值和 goroutine stack |
| 未匹配路径/方法 | 固定 404/405；405 带 Allow，不经过路由中间件 |
| 自动 OPTIONS | 已知路径或 `OPTIONS *` 返回 204 与 Allow；未知路径仍可为 404 |

缺失绑定字段通常使用零值，本身不是必然报错；类型转换错误或业务校验可以随后拒绝。请求解析与绑定的详细规则见[Handler 与参数装配](/docs/handlers)、[参数校验](/docs/validation)、[文件上传](/docs/uploads)。

### 返回 error 不等于 panic

handler 可以返回一个 `error`，它按普通返回值规则渲染为 `Error()` 的纯文本，**默认状态仍为 200**，不调用 `PanicProcessor`。nil 或 typed-nil error 渲染为空 body。不要把数据库错误、连接信息或内部异常直接作为业务返回值暴露。

```go
// @Get("/message")
func message() error {
    return errors.New("application-authored message") // 普通 200 文本
}
```

此片段需要 `errors`。handler 最多一个返回值，不能用 `func() (Result, error)`。`any` 与普通接口返回类型会在启动时拒绝；实现 `error` 的接口是特别允许的情况。下文 `PanicProcessor` 的 `any` payload **不代表 handler 也能返回 any**。

## 显式中止的准确边界

只有两个公开方法，没有 `Abort()` 或 `Aborted()`：

```go
// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusJSON(http.StatusForbidden,
        map[string]string{"error": "forbidden"})
}
```

- 在尚未记录状态时，中止 status 必须为 **200–999**；无效值先 panic，不保证产生所请求的响应。
- 新响应会移除旧表示相关的长度、编码与摘要等元数据，再写文本/JSON；304 可保留 Etag，416 可保留 Content-Range。
- 204、205、304 不写 body，JSON 中止也不执行其 body 的序列化。
- 已有最终 WriteHeader（即使尚未提交）、Write、Flush 或 Hijack 时，保持原响应，忽略新 status/body；未提交的已记录状态会提交，然后终止。
- 方法通过内部 panic 展开所有普通 post-Next 代码，defer 仍运行。

正常显式中止已提交自己的响应，**不进入 PanicProcessor**。但中止 JSON 的序列化失败或无效 status 在提交之前产生的 panic，仍可能进入外层处理器。中止不能保证替换任何已存在的响应，也不能保证客户端完整收到 body：底层写入失败可能造成部分响应。

## PanicProcessor：仅外层、未提交、未 Hijack

真实公开类型名为 `HTTPStatus`：

```go
type HTTPStatus int
type PanicProcessor func(err any) (any, HTTPStatus)
```

在 Run 前调用 `gbl.RegisterPanicProcessor(p)`。它接管到达最外层边界、尚未 Write/最终 Flush 且未 Hijack 的恢复值，包括真实崩溃和某些内部请求中止。单独记录一个最终状态、尚未提交时，处理器仍能替换该状态。

| 情况 | 是否进入处理器 |
|---|---|
| exact `http.ErrAbortHandler` | 否，跳过框架日志/处理器并重新 panic 给 net/http |
| 其他未提交的 handler/middleware panic | 是 |
| 解析、绑定或校验产生的内部中止 | 响应未提交、未 Hijack 时可以进入 |
| 已写出的显式 Context 中止 | 否 |
| 404/405、自动 OPTIONS | 否，固定分发出口直接写响应 |
| 未实现的 HTTP 方法 | 当前实现通过内部 panic 生成 501，响应可替换时可以进入 |
| body Write（包括空写）、最终 Flush、101 或成功 Hijack 后的 panic | 否，保留原响应并记录非预期 panic |
| SSE Send 的局部序列化/写入恢复 | 否，返回 error 并走 SSE 生命周期 |
| 应用先行 recover 的值，或别的 goroutine 上的 panic | 不会自动到达这个边界 |

这里只识别 **exact `http.ErrAbortHandler`**：它不经框架日志或处理器，而是重新 panic 到 net/http 中止请求，不生成 500。用 `%w` 包装它或创建相同文字的 error 都不是这个 sentinel，仍按普通 panic 处理。

`HTTPStatus` 只接受 **200–999**；小于 200 或大于 999 的处理器结果被改为 500。这不改变显式 body 的披露责任；返回 500 也不会自动删除你放进 payload 的敏感信息。

内部请求中止类型未导出。不能在应用中假设能按 `responseAbort` 类型断言后读取原 status；一个始终返回 500 的处理器也会把到达它的绑定 400 改成 500。需要可预测的业务 4xx，使用显式中止或应用自己的可识别错误类型，不要宣称所有框架响应都能统一成同一种信封。

## 自定义处理器必须自己记录原始 panic

安装处理器后，在其接管的范围内，框架**不再默认记录原始恢复值**。框架认为渲染由你负责，诊断和安全披露也由你负责。下面是完整程序：

```go
package main

import (
    "net/http"
    "runtime/debug"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.RegisterPanicProcessor(func(recovered any) (any, gbl.HTTPStatus) {
        // 服务端保存原始信息；客户端只拿固定安全信封。
        gbl.Error("request panic", "error", recovered,
            "stack", string(debug.Stack()))
        return map[string]any{
            "ok":      false,
            "message": "internal error",
        }, gbl.HTTPStatus(http.StatusInternalServerError)
    })

    gbl.Run()
}

// @Get("/boom")
func boom() string {
    panic("private diagnostic detail")
}

// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusString(http.StatusForbidden, "forbidden")
}
```

`/boom` 由处理器输出 500 JSON，原始信息由示例自己记录；`/deny` 保持 403 文本，不调用处理器。日志含敏感诊断时仍需访问控制、脱敏和保留策略，见[日志](/docs/logging)。

### Payload 渲染

| payload | body 与 Content-Type |
|---|---|
| `string`、字节切片（含命名类型） | 原始文本/字节，`text/plain; charset=utf-8`；字节不做 base64 包装 |
| `error` | 安全调用 `Error()` 的文本；typed-nil error 为空文本 |
| struct、map、数组、非字节切片 | JSON，`application/json; charset=utf-8` |
| bool、数字、复数 | 格式化文本 |
| 指针 | 有深度边界的解包；指向复合类型时 JSON |
| nil、nil 指针 | 空文本 body |

不支持的 payload 或普通 JSON 编码错误使用固定文本 `Reflection Type Identification Exception`；用户 `Error()` panic 也有安全回退。无 body 状态不序列化 payload，只推导媒体类型。处理器自身或渲染中的其他 panic 会被第二层恢复保护，记录 `panic rendering panicked`，在响应尚可替换时写通用 500；已经提交后不能重写。

## 提交之后只保留原响应

Write/WriteString 的尝试，包括 `Write(nil)`，会占有响应。最终 Flush 仅提交头也足以阻止 panic 处理器替换；101 立即提交；成功 Hijack 之后 HTTP 所有权已转移。此后框架对普通非预期 panic 记日志，不追加新的 HTTP 错误 body；exact `http.ErrAbortHandler` 仍跳过框架日志并重新 panic 给 net/http。

```go
// @Get("/partial")
func partial(w http.ResponseWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := w.Write([]byte("already sent")); err != nil {
        return
    }
    panic("private failure") // 只记录，不改成 500 或 JSON 信封
}
```

仅 `WriteHeader(202)` 通常还是暂存状态；裸 panic 可以经处理器换成 500，而 Context 显式中止会保留 202。这两个路径不要混淆，详见[ResponseWriter 进阶](/docs/response-writer)。

## 恢复、日志与 SSE 的责任

中间件的 defer 能捕获展开路径，但执行时最外层渲染可能尚未发生，不能保证读到最终 500。应用自己 recover 后负责处理响应；后台 goroutine 要自行恢复，框架不会跨 goroutine 捕获 panic。

SSE 的 `Send` 局部恢复用户序列化和 writer panic，返回 error，不调用全局处理器；普通编码错误不关闭流，序列化 panic 和 I/O 故障会终止流。handler 自身在流启动后的 panic 则到外层边界，由于头已提交，只记录而不重写。详见[SSE 实时流](/docs/sse)。

继续阅读：[参数校验](/docs/validation)、[中间件](/docs/middleware)、[ResponseWriter 进阶](/docs/response-writer)。
