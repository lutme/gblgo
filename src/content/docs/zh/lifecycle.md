# 服务生命周期

GBL 对外只有一个包级引擎。先串行装配配置、路由与中间件，再调用 `gbl.Run()`；它阻塞到服务结束。同一引擎只能运行一次，不能停机后重启，也没有公开的 `New` / `Reset` 多实例入口。

## Run 的单次启动顺序

`Run` 在进行任何启动工作之前就原子占用运行名额。并发调用和后续调用都会记录错误并 panic，即使第一次启动失败也不能重试 `Run`。

| 顺序 | 工作 |
|---|---|
| 1 | 占用运行名额，所有装配 API 从此冻结 |
| 2 | 读取默认配置或 `SetConfig` 安装的完整快照；如启用 TLS，加载证书与私钥 |
| 3 | 校验 handler、恢复必要的参数名、生成装配计划与路由树、固定中间件链 |
| 4 | 监听 `":" + Port`，创建带配置超时的 `http.Server`；有 CORS 时加最外层包装 |
| 5 | 安装信号监听，发布 server 与监听器，唤醒启动期间等待的 Shutdown |
| 6 | 经 Logger.Print 输出横幅，探测自定义 Logger 的 Warn / Error，再输出就绪 Info |
| 7 | 调用 Serve / ServeTLS 并阻塞；正常 Shutdown 对应的 ErrServerClosed 不作为崩溃 |

第 6 步每次日志调用之间检查停机状态。若启动时已经发起 Shutdown，后续就绪输出及 Serve 可被跳过。server / 监听器在应用 Logger 被调用前发布，即使 Logger 阻塞，Shutdown 也能关闭已绑定但尚未 Serve 的监听器。

## 冻结发生在 Run 被调用时

不是“进入 Serve 后”才冻结，也不是等 `Run` 返回才冻结。

| 装配输入 | 规则 |
|---|---|
| `Get` / `Post` 等、`Group` 和分组路由 | 必须早于首次 Run |
| `Use` / `GroupUse` | 可以在路由之前或之后添加，但必须早于 Run |
| `SetConfig` / `SetLogger` / `SetCorsConfig` / `SetCompress` | 各自最多一次，并早于 Run |
| 三个大小 setter、`RegisterPanicProcessor` | 早于 Run；大小 setter 各自最多一次 |

`GroupUse` 对**通过同一个组对象注册的所有路由**生效，包括添加中间件之前注册的路由；组链在 Run 时固定。它不是只影响后续路由的即时快照。全局中间件先于分组中间件执行。

装配顺序违规会通过 Logger 记录 `assembly rejected` 并 panic。启动、配置和注册失败通常记录 `startup aborted` 再 panic。自定义 Logger 自身 panic 会走独立诊断并退出进程，不能依赖 recover 或 defer 收尾，详见 [日志](/docs/logging)。

## 启动横幅不是独立健康检查

横幅包含 `version`、`listening`、`tls`、`routes`，由 `Logger.Print` 接收整块文本；随后就绪消息为 `started successfully, ready to accept requests`。

- 版本来自内嵌构建信息；本地无版本 replacement 通常为 `(devel)`，有版本 replacement 使用其版本。
- 通配监听地址展示为 localhost，不代表只监听回环地址；`Port="0"` 显示实际分配端口。
- 路由计数包括静态表和动态树的可达 method/path；同一函数注册不同方法分别计数。
- 自定义 Logger 的 WARN / ERROR 自检不是业务故障，应避免误触发告警。
- 就绪 Info 在 Serve 前输出，运维仍应使用真实 HTTP 健康检查，而不是只匹配日志。

## Shutdown(ctx) 的行为

API 签名：

```go
func Shutdown(ctx context.Context) error
```

停机顺序：**标记停机 → 取消 SSE 流 → 关闭监听器 → 等待在途 HTTP 请求 → 成功后关闭受跟踪的 Hijack 连接**。

| 调用场景 | 结果 |
|---|---|
| Run 尚未调用 | 返回 `http.ErrServerClosed`；不会提前锁死下一次 Run |
| Run 正在生成路由或监听 | 等待发布或启动失败；等待受 ctx 限制 |
| 已绑定但尚未 Serve | 关闭该启动监听器，避免后续继续 Serve |
| 服务中 | 关闭监听器并等待在途请求直到 ctx 到期 |
| 该次停机超时 / 取消 | 返回错误，不强制关闭剩余活动连接；可再次 Shutdown |
| 停机已经成功 | 后续调用返回 nil，不重复停机 |
| 多个 goroutine 同时停机 | 停机尝试串行化；等待锁也受 ctx 限制 |

取消 SSE 发生在真正开始 drain 时，不是在任何一次调用进入函数的瞬间。SSE handler 应监听流的 `Done()` 并退出；成功停机才关闭已跟踪的 Hijack 连接。应用主动关闭的 Hijack 连接会退出跟踪。

`Run` 会等待正在进行的停机尝试结束再返回；若主动停机超时，`Run` 也可返回，但不会替你继续管理未完成连接。需要重试或强制退出的策略由应用负责，且要确保主 goroutine 不过早退出。

不要在需要等待自身结束的在途 handler 中同步调用 Shutdown，应从另一 goroutine 或进程控制钩子发起。

### 完整示例：30 秒后主动停机

这是有限运行的演示程序；生产中把定时器替换为服务控制事件即可。

```go
package main

import (
    "context"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Get("/health", func() string { return "ok" })
    finished := make(chan struct{})
    timer := time.NewTimer(30 * time.Second)
    defer timer.Stop()
    go func() {
        select {
        case <-finished:
            return
        case <-timer.C:
        }
        ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
        defer cancel()
        if err := gbl.Shutdown(ctx); err != nil {
            gbl.Warn("shutdown did not finish", "error", err)
        }
    }()
    gbl.Run()
    close(finished)
}
```

用 `go run .` 启动后，可在另一个终端用 `curl http://localhost:9801/health` 检查，Windows PowerShell 用 `curl.exe`。若应用需要超时后重试，必须额外协调主 goroutine 等待这套重试策略，不能照搬本演示就宣称保证所有请求完成。

## 信号停机与 Windows

Run 监听 `SIGINT` / `SIGTERM`，信号触发固定 **5 秒**优雅窗口。窗口失败时记录 WARN、调用 `http.Server.Close` 并关闭跟踪的 Hijack 连接。

| 路径 | 超时后的处理 |
|---|---|
| 显式 `Shutdown(ctx)` | 返回错误，保留尚未完成连接，可重试 |
| Run 的信号路径 | 记录错误并强制关闭剩余连接 |

Windows 通常只从 Ctrl+C 收到 SIGINT，不提供同样的 SIGTERM 交付。Windows 服务应从自己的服务控制处理器调用 Shutdown，不要假设 Unix 信号流程可直接移植。

容器中应让**构建后的应用二进制**成为直接受信号控制的主进程，使用 exec 形式启动，并给编排器大于 5 秒且包含业务清理余量的终止窗口。不要把开发用 `go run` 包装层的信号转发当作生产保证。

## 启动失败与测试边界

端口占用、TLS 加载失败、路由冲突、非法 CORS / 压缩配置、不可恢复的 handler 参数元数据都会中止启动。启动失败也会唤醒正在等发布的 Shutdown；无可停机 server 时返回 `http.ErrServerClosed`。

对外没有可直接传给 `httptest.NewServer` 的公开引擎对象。业务函数可独立单元测试；服务级测试可在独立进程启动应用并通过真实 HTTP 请求验证。测试注解路由时使用 [CLI](/docs/cli) 的 test 路径，普通 go test 不会扫描注解。

相关文档：[配置](/docs/configuration)、[日志](/docs/logging)、[SSE](/docs/sse)、[ResponseWriter](/docs/response-writer)、[部署](/docs/deployment)。
