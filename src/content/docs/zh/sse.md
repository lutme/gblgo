# SSE 实时流

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

GBL 内置 Server-Sent Events。GET handler 声明 `gbl.SSEWriter` 后，框架负责响应头、Flush、自动心跳、每帧写 deadline 和取消通知；业务负责生成事件、检查 Send 错误和及时退出。SSE 是服务端到客户端的单向文本流，不是 WebSocket。

## 第一个事件流

下面是完整的 Go 程序，每秒发送一个 JSON 事件：

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/events/:topic")
func events(s gbl.SSEWriter, topic string) {
    started := time.Now()
    s.OnError(func(err error) {
        gbl.Warn("stream failed", "topic", topic, "error", err)
    })
    s.OnComplete(func() {
        gbl.Info("stream complete", "topic", topic,
            "duration", time.Since(started))
    })

    ticker := time.NewTicker(time.Second)
    defer ticker.Stop()
    for {
        select {
        case <-s.Done():
            return
        case now := <-ticker.C:
            event := map[string]any{
                "topic": topic,
                "at":    now.Format(time.RFC3339),
            }
            if err := s.Send(event); err != nil {
                return
            }
        }
    }
}
```

浏览器使用标准 `EventSource`：

```javascript
const events = new EventSource("/events/news")
events.onmessage = (event) => {
  console.log(JSON.parse(event.data))
}
// 页面或组件销毁时：
// events.close()
```

EventSource 发 GET，不能像 fetch 一样自由设置 Authorization 等自定义头。需要认证时使用经过验证的 Cookie 会话或应用专门设计的连接凭证；不要把长期秘密放进会被日志记录的 query。跨来源连接还需正确的[CORS 与凭证策略](/docs/cors)。

## 启动时约束与 HEAD

- SSEWriter **只能注册在 GET 路由**，其他方法启动失败。
- handler **不能有任何返回值**，不是“返回值会被忽略”；所有业务事件通过 Send 发送。
- **不能同时声明 `http.ResponseWriter` 或响应 writer 组合接口**，以免两个接口争用同一响应。
- 允许声明 `*gbl.Context` 和普通业务参数；路径/query 绑定及 Validatable 校验仍执行。
- 绑定和校验在流启动前完成，失败可以返回普通 400，或进入可替换响应的自定义错误处理器；handler 尚未运行。
- GET 自动绑定不读取 body，SSE 也不例外。
- 未命中显式 HEAD 路由时可以借用 GET SSE 路由。框架先完成绑定/校验，然后设置 SSE 头并提交 200，**不调用业务 SSE handler、不启动心跳**，不是进入无限发送循环后靠 net/http 抑制 body。
- main 中通过 `gbl.Use` 注入的全局中间件照常生效；包级 `@Group` 只是路径前缀，没有分组中间件，匹配规则见[路由](/docs/routing)。

```go
// @Get("/prices/:symbol")
func prices(s gbl.SSEWriter, symbol string) {
    if err := s.Send(map[string]string{"symbol": symbol}); err != nil {
        return
    }
}
```

## SSEWriter 接口

```go
type SSEWriter interface {
    Send(v any) error
    Done() <-chan struct{}
    OnError(func(error))
    OnComplete(func())
}
```

具体类型未导出。不要尝试从 Context 获取 `c.Writer` 或手动 Flush SSE；需要自定义协议字段时另写普通 writer 路由。

## Send 的数据与帧规则

`Send` 序列化一个值，构造完整事件，写入并立即 Flush。成功返回不保证浏览器或网络已经消费事件，只表示本次框架写入/Flush 没有报告错误。

| 值 | data 内容 |
|---|---|
| string、字节切片 | 文本/原始字节，按 SSE 文本规则规范化 |
| bool、整数、浮点数、复数 | 普通返回值规则的文本表示 |
| 实现 error 的值 | Error 消息；nil/typed-nil error 为空 |
| struct、map、数组、非字节切片 | JSON；嵌套字节切片仍遵守 JSON 的编码规则 |
| nil 或 nil 指针 | 空 data |

传入值可以是 any，与 handler 不能返回普通 any 接口的限制不同，见[错误与 panic](/docs/errors)。

### 多行、UTF-8 与保留换行

文本和字节帧会把无效 UTF-8 替换为 Unicode replacement character，将 CRLF 和裸 CR 统一为 LF，每一行加 `data:` 前缀；尾部换行保留为最后一个空 data 行：

```go
if err := s.Send("first\r\nsecond\r"); err != nil {
    return
}
```

其帧如下，用 `\n` 显示换行，最后一个 data 行为空：

```text
data: first\ndata: second\ndata: \n\n
```

一次 Send 发一个 data 事件，没有 `event:`、`id:` 或 `retry:`。传字符串 `"id: 42"` 只是 data，不会变成协议字段。框架不提供事件 ID、Last-Event-ID 重放或断线后的业务补发；需要这些语义时，应用自己设计存储与恢复协议，或使用[普通 ResponseWriter](/docs/response-writer)构造自己的 SSE 帧。

## 启动、心跳与写 deadline

终端绑定/校验完成后，框架执行：

1. 设置 `Content-Type: text/event-stream` 与 `Cache-Control: no-cache`。
2. 设置有限写 deadline。
3. 提交并 Flush 最终响应头，正常默认状态为 200。
4. 启动自动心跳 goroutine。
5. 调用业务 handler。

因此浏览器不必等第一个业务事件才能建立连接。中间件若已提前记录或提交响应，就不再是干净的默认启动；不要在 SSE 路由前置阶段抢写响应。

### 自动心跳不是仅空闲时触发

默认心跳为注释 `: ping\n\n`，不会触发浏览器 onmessage。它**周期性运行，即使业务事件正在流动**；心跳与业务帧共用锁，不交错写入。

| WriteTimeout | 心跳间隔 | 每次写的 deadline |
|---|---|---|
| 正值 | `max(100ms, min(WriteTimeout/2, 15s))` | 当前时间 + WriteTimeout |
| 零或非正值 | 15s | 当前时间 + 30s 的 SSE 默认值 |

配置约束见[配置](/docs/configuration)。100ms 下限避免极短 timeout 导致心跳忙循环；小于 200ms 的 WriteTimeout 可能在下一次心跳前已经过期，并不适合长连接。

启动 Flush、每个业务帧与每个心跳前都会重新设置写 deadline。因此这是单次写入/Flush 的有限时间边界，不是整个流的最大寿命，也不限制用户序列化函数或业务代码的运行时长。

**底层必须支持 Flush 和 SetWriteDeadline。** deadline 不支持不能静默忽略，启动会失败。普通 httptest.ResponseRecorder 虽有 Flusher，但缺少 deadline 能力，不能直接当作完整 SSE 测试 sink；测试 wrapper 需要实现实际所需控制能力。

### 启动失败

| 阶段 | 行为 |
|---|---|
| 绑定/校验失败 | 不启动流、不调用 handler；按普通请求错误策略处理 |
| deadline/Flush 失败且尚未提交 | 记录 `SSE startup failed`；默认普通 500，自定义处理器可接管尚可替换的 panic |
| Flush 已提交之后失败 | 保留已提交响应并结束处理，不能再改成普通 500 |
| 启动前已取消请求或开始 Shutdown | 作为取消退出，跳过 handler，不冒充流运行时故障 |

业务 handler 没运行就无法注册 OnError/OnComplete，因此回调不能替代启动阶段 HTTP 错误。部分提交不保证立刻关闭 TCP，也不保证客户端拿到完整帧；应用和代理应按流终止处理。

## 错误分流与局部恢复

每次 Send 都必须检查 error，尤其在循环与并发 goroutine 中：

| 情况 | 流与回调 |
|---|---|
| 普通序列化错误，例如 channel 或无效 JSON 值 | 返回 error，不写该事件；流保持打开，不触发 OnError |
| exact `http.ErrAbortHandler` panic | 跳过局部错误转换、框架日志与 processor，重新 panic；仅在请求 goroutine 使用它，才能到达 net/http 的中止边界 |
| 其他用户 Error/MarshalJSON 等序列化代码 panic（含 panic(nil)） | 局部恢复为 `SSE value serialization panicked` 错误，终止流，记录失败并通知 OnError |
| deadline、Write、short write、Flush 错误或 writer panic | 终止流，保留首个失败用于 OnError；已写部分不能撤回 |
| 请求取消或 Shutdown 已被观察到 | 返回取消原因；不把正常取消当作 OnError 故障 |
| 关闭开始后的 Send | 返回取消/终态错误，不再写入 |

Send 的局部恢复**不调用 RegisterPanicProcessor**，即使 Send 在并发 goroutine 上运行也是如此。普通用户序列化 panic 的返回错误是固定标记，不等于原始 panic 详情。exact `http.ErrAbortHandler` 不转换成这个错误，而是重新 panic；不要在发送 goroutine 中使用它。wrapped 或同文字 error 仍按普通 panic 处理。

断连和 I/O 可能竞态：若请求取消已先被观察，取消优先，不触发 OnError；若 I/O 故障先被认定为失败，则可以触发 OnError。因此不要只靠 OnError 识别断连。业务 handler 自身在启动后的裸 panic 到外层请求边界，但此时响应头已提交，只记录而不渲染第二个 HTTP 响应。

## 并发 Send 与有序帧

SSEWriter 允许并发 Send。每个调用独立序列化，再与其他业务帧、心跳串行写入；完整帧不会交错，但**不保证按 goroutine 启动顺序发送**。需要业务顺序时，集中到一个发送循环或自行排序。

```go
// @Get("/batch")
func batch(s gbl.SSEWriter) {
    var wg sync.WaitGroup
    for i := 0; i < 3; i++ {
        wg.Add(1)
        go func(index int) {
            defer wg.Done()
            if err := s.Send(map[string]int{"index": index}); err != nil {
                gbl.Warn("batch send failed", "error", err)
            }
        }(i)
    }
    wg.Wait() // handler 不先退出，也不把 Context 传给发送 goroutine。
}
```

此片段需要 `sync`。调用者仍负责保护传入的可变 map、切片或自定义对象；并发 Send 安全不代表并发修改同一 payload 安全。框架结束时拒绝新 Send，并等待在途 Send 排空后回收 writer；无限阻塞的业务序列化代码仍可能阻塞收尾。

## Done 与业务退出

Done 在请求取消/断连、流故障、handler 退出（包括 panic 展开）或框架 Shutdown 时关闭。它是通知，不会杀死 goroutine、取消未关联的数据库调用或停止 ticker。

- 长连接循环必须监听 Done，同时检查 Send 返回的 error。
- handler 必须及时 return；只有 Done 关闭却继续卡住的 handler 会阻碍请求收尾和 Shutdown。
- 应用自己管理 ticker、订阅、后台 worker 与资源释放；给外部调用传适当的取消 context。
- `c.Context()` 是入站请求 context，不等同于合并了引擎停机生命周期的 SSE Done；停机退出以 Done 为准。
- handler 返回后不能继续用 SSEWriter 写入，不能把它当作跨请求广播对象。

## 生命周期回调

### OnError

保留**第一个流故障**，有回调时最多通知一次。通知在流终止且在途 Send 排空后异步运行；不要求 handler 已返回。晚注册时也可在排空后用保留的故障通知。普通序列化 error、正常完成和已观察到的取消不触发它。成功启动后的故障即使没有回调，框架也记录流失败。

### OnComplete

在 **handler 已退出、在途 Send 已排空** 后异步运行一次，正常结束、取消和失败都可调用。故障并不立即完成仍未退出的 handler。晚注册也支持已保留的完成状态。

### 并发与安全

- 两个回调不互斥，失败时可以都运行，但异步调度**不保证执行先后**。
- 注册保存的是当前 callback；已通知过的种类不会因为再次注册而重复通知。
- 回调可能并发，日志和共享数据必须并发安全，回调应快速返回。
- 回调 **不能调用 Send**，不能抓取普通 writer 或池化 Context；捕获已复制的 topic、ID、计时起点等应用值。
- 用户 callback panic 被局部恢复并记录，不走全局 processor；自定义 logger 自身失败遵守日志组件的独立策略。

## 停机、压缩与代理

Shutdown 先取消 SSE 生命周期，再等待活跃请求。监听 Done 的 handler 可以停止并返回；Shutdown timeout 只限制等待，不会强制让忽略 Done 的业务代码退出。详见[生命周期](/docs/lifecycle)。

SSE 在启动时已 Flush，之后直接写帧，`SetCompress` 的暂存响应压缩会跳过，不会在内存里积累整个流。访问日志用 defer 覆盖失败路径，记录的是整个流时长；首帧延迟和逐事件指标由应用另行记录，见[中间件](/docs/middleware)。

代理仍可能缓冲事件、设置过短 idle timeout 或限制连接数。上线前用真实服务器和代理验证头及时到达、心跳可通过、取消能退出及停机能排空。浏览器自动重连不等于业务事件自动重放；不再需要连接时调用 EventSource.close。

继续阅读：[ResponseWriter 进阶](/docs/response-writer)、[错误与 panic](/docs/errors)、[文件上传](/docs/uploads)。
