# ResponseWriter 进阶

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

在 handler 中声明 `http.ResponseWriter` 即可操作响应。GBL 注入的是未导出的、按能力选择的公共视图，底下是记录状态与大小的池化 writer；无需构造框架 writer，也不能通过 Context 字段获取它。请求信息用 [Context accessor](/docs/context) 读取。

## 最小手动响应

下面是完整程序，显式控制状态、响应头和 body：

```go
package main

import (
    "io"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/raw")
func raw(w http.ResponseWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    w.WriteHeader(http.StatusCreated)
    if _, err := io.WriteString(w, "created"); err != nil {
        gbl.Error("manual response failed", "error", err)
    }
}
```

手动写入的错误由应用检查；框架的自动写回会记录 sink 错误和 short write，但提交后无法再换成另一个 HTTP 错误响应。

## 自动写回与响应所有权

| 操作 | 是否提交最终头 | 自动写回返回值 |
|---|---|---|
| `Header().Set/Add/Del` | 否 | 保留 |
| 第一个普通最终 `WriteHeader` | 通常只暂存状态 | 保留，除非该状态禁止 body |
| `Write` / `WriteString`，包括空写 | 是 | 停止 |
| 支持的 `Flush` / `FlushError` | 是 | 仍允许写 body 的状态可继续自动写回 |
| `WriteHeader(101)` | 立即提交 | 停止自动 body |
| 成功 Hijack | 若之前暂存状态，先提交它；裸 Hijack 不创造 200 | 停止所有框架 HTTP 写回 |

**声明 writer 参数本身不接管 body。** 有返回值时，只记录状态仍可交由框架序列化：

```go
// @Get("/created")
func created(w http.ResponseWriter) map[string]string {
    w.WriteHeader(http.StatusCreated)
    return map[string]string{"state": "created"}
}
```

返回值先序列化暂存，在整条中间件链正常回溯后写回。手动 Write 先发生时，框架保留原始返回值供 `c.Result()` 读取，但跳过返回值序列化及其副作用。仅 Flush 不跳过序列化；随后仍可追加自动 body，不过媒体类型已无法修正。

### Write(nil) 也是接管

```go
// @Get("/empty")
func empty(w http.ResponseWriter) string {
    w.WriteHeader(http.StatusAccepted)
    if _, err := w.Write(nil); err != nil {
        gbl.Error("empty write failed", "error", err)
    }
    return "not written" // 不会写出，也不会序列化
}
```

`Write`/`WriteString` 在 Hijack 前的尝试都会标记 written，包括空写、错误和禁止 body 的写入。`Context.IsWritten()` 因而不是“已经成功写了非零字节”。仅 WriteHeader/Flush 不使它变为 true；写入大小可能仍为零。

## 最终状态与 1xx

- 未记录状态时，`Context.StatusCode()` 为 200。
- 尚未记录最终状态时，100–199（除 101）立即转发，不占最终状态；可发送多个 informational responses，再设置最终状态。
- 101 是最终协议切换状态，立即提交，不是普通的可暂存 1xx。
- 第一个 200–999 的状态通常暂存，后续 WriteHeader 被忽略；已经提交或 Hijack 后同样忽略。
- 尚可记录状态时，100–999 以外的 code 会 panic；不是所有被忽略的后续调用都重新校验。
- 首次 Write 或支持的 Flush 提交暂存状态；没有状态则提交 200。正常请求结束时框架也会提交最终状态。

```go
// @Get("/hints")
func hints(w http.ResponseWriter) string {
    w.Header().Set("Link", "</app.css>; rel=preload; as=style")
    w.WriteHeader(http.StatusEarlyHints) // 103 立即发出
    w.WriteHeader(http.StatusOK)         // 200 暂存
    return "ready"
}
```

“暂存状态”不等于“所有东西都暂存”：Header 是底层的 live map，字节数记录的是实际 Write 返回的 n。只要最终头尚未提交，就可调整 headers；普通 WriteHeader 之后仍可修改 headers，但不能用第二次普通 WriteHeader 换掉已记录状态。panic 恢复有独立的未提交状态替换规则；Context 显式中止则保留任何已记录状态，见[错误与 panic](/docs/errors)。

## 无 body 状态与 HEAD

GBL 明确禁止 1xx、204、205、304 的响应 body：

- 自动返回值在这些最终状态下不序列化、不写 body；
- 手动非空 Write/WriteString 先提交状态、标记 written，再返回 `http.ErrBodyNotAllowed`，不把数据交给底层；
- 空写仍标记 written，并按底层空写规则转发；
- 205 提交前移除应用设置的 `Content-Length`；
- `Context.Size()` 通常为零，不应把未发送的返回值当成 body。

HEAD 与无 body 状态不是一回事。普通 HEAD handler 或 GET fallback 仍可计算与写回逻辑结果，`net/http` 在真实连接上抑制 body。`Size()` 记录逻辑字节数，可能非零，不是实际网络 body 大小。测试用 recorder 的行为也不完全等同真实 HTTP 服务器。

## Content-Type 与响应头

对于支持的返回类型，框架在链执行前预设媒体类型：

| 返回类型 | 临时 Content-Type |
|---|---|
| string、字节切片、bool、数字、复数、指向这些类型的指针 | `text/plain; charset=utf-8` |
| 实现 error 的类型或接口 | `text/plain; charset=utf-8` |
| struct、map、数组、非字节切片、指向复合类型的指针 | `application/json; charset=utf-8` |
| 无返回值 | 不预设；没有显式媒体类型时，正常收尾使用纯文本默认值 |

handler 不能返回 `any` 或普通接口，不能把“接口返回都默认 JSON”当作规则。未提交时，运行时序列化仅在 Content-Type 为空或仍等于临时值时修正它；应用设置的不同媒体类型保留。例如 nil 指向复合类型的指针最终是空文本，但若提前 Flush，已经上线的临时 JSON 类型不能再改。

```go
// @Get("/page")
func page(w http.ResponseWriter) string {
    w.Header().Set("Content-Type", "text/html; charset=utf-8")
    return "<h1>Hello</h1>"
}
```

使用 Header 的 Set/Add/Del；直接写 map key 时必须使用 `http.CanonicalHeaderKey` 的规范大小写。已提交后修改 live map 不会回头改写已发送的头。

## 可选能力与公共视图

对于普通 `http.ResponseWriter` 参数，公共视图仅按底层 writer 的实际能力（包括其 Unwrap 链）暴露 `http.Flusher`、`http.Hijacker`、`http.Pusher`。**不要假设三个类型断言永远成功。** HTTP/1、HTTP/2 与自定义测试 writer 可能不同；接口存在也不保证具体操作成功。

```go
// @Get("/push")
func push(w http.ResponseWriter) string {
    if pusher, ok := w.(http.Pusher); ok {
        if err := pusher.Push("/app.css", nil); err != nil {
            gbl.Warn("push unavailable", "error", err)
        }
    }
    return "ready"
}
```

### 组合接口参数

handler 可声明包含 ResponseWriter 与受支持可选方法的接口。框架启动时验证静态形状：

```go
type StreamingWriter interface {
    http.ResponseWriter
    http.Flusher
}

// @Get("/stream")
func stream(w StreamingWriter) {
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := io.WriteString(w, "connected\n"); err != nil {
        return
    }
    if err := http.NewResponseController(w).Flush(); err != nil {
        gbl.Error("flush failed", "error", err)
    }
}
```

当前实现会把静态要求并入视图的能力形状，**不是请求期缺能力自动返回 501 的保证**。底层不支持时，Flush/Hijack/Push 操作可返回 `http.ErrNotSupported`；无错误返回的 `Flush()` 无法向调用方报告失败。若希望清楚处理不同协议，优先声明普通 writer、检查能力并使用带 error 的控制方法。要求未支持额外方法或具体 writer 类型的 handler 会在启动时失败。

公共视图还支持 `io.StringWriter` 与 `io.ReaderFrom`。它们的写入路径仍保留状态与字节计数；`ReadFrom` 通过框架 `Write` 做受控拷贝，不绕过记录，不承诺调用底层 ReaderFrom、sendfile 或零拷贝。空 reader 若没有发生 Write，不自动占有响应，不应等同 `Write(nil)`。

## ResponseController 与 Unwrap

使用 `http.NewResponseController(w)` 调用 Flush、Hijack、SetWriteDeadline、SetReadDeadline 或 EnableFullDuplex；错误用 `errors.Is(err, http.ErrNotSupported)` 判断。控制器沿包装链寻找底层能力，并不保证每种协议都支持每项操作。

```go
// @Get("/deadline")
func deadline(w http.ResponseWriter) {
    controller := http.NewResponseController(w)
    if err := controller.SetWriteDeadline(time.Now().Add(30 * time.Second)); err != nil {
        gbl.Error("deadline unavailable", "error", err)
        return
    }
    w.Header().Set("Content-Type", "text/plain; charset=utf-8")
    if _, err := io.WriteString(w, "connected\n"); err != nil {
        return
    }
    if err := controller.Flush(); err != nil {
        gbl.Error("flush failed", "error", err)
    }
}
```

此片段需要 `io`、`net/http`、`time`。**Unwrap 只应作为控制器的能力发现机制，不是原始 writer 的业务入口。** 当前公共视图返回框架 writer，框架 writer 再返回所包 writer；当前源码没有独立的、阻止继续取得 raw sink 的控制视图。不要手动剥离包装器后写响应或探测中间包装器的“所有能力”：这会绕过状态跟踪、响应所有权、CORS 提交策略及连接跟踪。所有响应操作都使用注入的视图。

## CORS 提交策略

配置 CORS 后，外层 writer 在最终 WriteHeader/101、Write/WriteString 或 Flush 提交时恢复策略拥有的头和 Vary 字段。允许来源、凭证与 exposed headers 不能靠 handler 改写 live header map 绕过；不允许的策略头可能被清除。`ReadFrom` 通过 Write 保持该策略，空 reader 不会提前触发提交。详见[CORS](/docs/cors)。

## Hijack 与连接生命周期

成功 Hijack 把连接交给应用。裸 Hijack 不先发送一个隐式 200；若之前记录了最终状态，会先把它提交。失败不代表已转移所有权；应用必须检查 error。

```go
// @Get("/connection")
func connection(w http.ResponseWriter) {
    conn, buffered, err := http.NewResponseController(w).Hijack()
    if err != nil {
        gbl.Warn("hijack unavailable", "error", err)
        return
    }
    defer conn.Close()
    // 应用在这里实现完整的协议握手、超时和读写循环。
    // buffered 可能已有客户端数据，不能丢弃。
    _ = buffered
}
```

- 成功后框架不再自动写 HTTP 响应；再次 Write/WriteString、Flush 或 Hijack 返回 `http.ErrHijacked`。
- 应用负责关闭连接、设置 deadline、停止自己的 goroutine 和协议资源。
- GBL 跟踪成功劫持的连接，应用 Close 时移除；成功 Shutdown 后关闭剩余跟踪连接。普通 `http.Server.Shutdown` 本身不等待这些协议任务。
- GBL 不内置 WebSocket 协议；可以集成应用选择的、使用标准 Hijacker 的库。

## 压缩与池化

`SetCompress` 安装的[压缩策略](/docs/compression)只处理尚未提交的暂存结果。手动 Write、Flush、无 body 状态和 SSE 流不走这种暂存压缩；仅记录状态仍可压缩返回值。不要使用不存在的 `gbl.Compress` API。

writer 视图、内部 writer 和 Context 在请求完全回溯后归池。不能存到全局、缓存或跨请求 goroutine；普通响应写入不支持业务侧并发使用。需要并发发送事件时使用[SSEWriter](/docs/sse)，不要并发调用普通 writer。

继续阅读：[错误与 panic](/docs/errors)、[Context 详解](/docs/context)、[SSE 实时流](/docs/sse)。
