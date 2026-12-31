# 异步任务与请求上下文

订单服务把两个请求交给同一个后台协程。第一个请求带 `X-Request-Id: order-a`，第二个带 `order-b`。库存或用户服务应该收到各自的请求编号。GBL 在提交任务时保存快照，执行时临时绑定，任务结束后恢复工作协程原来的状态。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

`@Async` 和 `@Worker` 由 CLI 处理，无单独的任务插件。本文的请求头示例依赖 Cloud Client 和 `@BeforeRequest`。若只使用追踪传播，改按 [OpenTelemetry](/docs/opentelemetry) 接入。手动包装任务使用核心自带的 `"github.com/gblgo/gbl/requestscope"`。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
go get github.com/gblgo/cloud/client@v0.2.0
```

先按[静态 HTTP 双服务](/docs/microservices)创建两个入口与各自的 YAML。调用方保留 `"github.com/gblgo/cloud/client"` 导入和 `gbl.cloud.client.enabled: true`，已有 `lookup`、`result` 和 `/async/{id}`。下面把队列增加到调用方。

## 什么时候需要注解

| 写法 | 处理方式 |
| --- | --- |
| `go f()`、`sync.WaitGroup.Go`、`time.AfterFunc`、`context.AfterFunc` | CLI 自动识别 |
| `errgroup.Group.Go`、`TryGo`、`ants.Submit`、符合签名的 `pool.Submit` | 常见的直接调用自动识别 |
| 通过通道传递 `func()` 或 `func() error` | CLI 可识别直接发送和常见消费循环 |
| 自定义队列，例如把回调包进业务结构体 | 在本地提交函数或方法上加 `@Async` |
| 自定义常驻消费循环，特别是由某次请求首次启动时 | 在消费函数上加 `@Worker`，以 `go runWorker()` 等方式直接启动 |

自动传播需要配套 CLI 和启用的传播能力。使用 [`@BeforeRequest`](/docs/microservices) 时，回调可读取原请求头的只读快照，实际转发哪些头由拦截器决定。接入 OpenTelemetry 时可延续父链路。`@Async` 本身不会启动协程或创建线程池。

## 自定义队列

`@Async` 和 `@Worker` 都能标在有函数体的包级函数或接收器方法上。`enqueue` 和 `runWorker` 移到队列子包后仍可小写，只在其他包需要直接调用时导出。下例的 `queued` 是 `@Get` 路由，移到子包后必须改为 `Queued`。

把以下代码保存为 `order-service/queue.go`。队列保存整条 `job`，在提交函数上显式标记回调。

```go
package main

import (
    "sync"

    "github.com/gblgo/gbl"
)

type job struct{ run func() }

var (
    pending = make(chan job, 16)
    start   sync.Once
)

// Bind the submitting request to the callback inside our custom job.
// @Async
func enqueue(task func()) bool {
    select {
    case pending <- job{run: task}:
        return true
    default:
        return false
    }
}

// Start the long-lived loop without inheriting the first caller's headers.
// @Worker
func runWorker() {
    for j := range pending {
        j.run()
    }
}

// @Get("/queued/{id}")
func queued(c *gbl.Context, id int64) *User {
    start.Do(func() { go runWorker() })
    type reply struct {
        user *User
        err  error
    }
    // Never pass the pooled HTTP context to the worker. A buffered reply
    // lets the worker finish even when the original client has disconnected.
    done := make(chan reply, 1)
    if !enqueue(func() {
        u, err := lookup(id)
        done <- reply{u, err}
    }) {
        c.AbortWithStatusString(503, "queue full")
        return nil
    }
    select {
    case r := <-done:
        return result(c, id, r.user, r.err)
    case <-c.Context().Done():
        return nil
    }
}
```

- `@Async` 需要一个具名的 `func()` 或 `func() error` 任务参数，可以另有普通业务参数。这里 `enqueue` 返回 `false` 表示队列已满，由调用方处理。
- `@Worker` 让常驻循环启动时不携带创建者的请求快照。示例通过 `sync.Once` 执行一次 `go runWorker()`。每次 `j.run()` 使用各自提交者的快照，即使任务发生 panic，绑定也会恢复。
- 两个注解都不带参数，各自单独标注。自定义工作池仍负责调度、错误处理和退出。若只能传递业务编号，GBL 无法从编号恢复原请求头。

## 运行与验证

保存后在模块根目录执行 `go mod tidy` 和 `go mod verify`。分别在 `user-service`、`order-service` 目录运行 `gbl run .`。也可对照[治理示例](https://github.com/gblgo/examples/tree/main/microservices/governance)。

在第三个终端发起四次请求。

```bash
curl -H "X-Request-Id: order-a" http://127.0.0.1:9811/queued/42
curl -H "X-Request-Id: order-b" http://127.0.0.1:9811/queued/43
curl http://127.0.0.1:9811/queued/44
curl -H "X-Request-Id: auto" http://127.0.0.1:9811/async/45
```

前三次请求共用一个 Worker。前两次响应的 `requestId` 分别是 `order-a`、`order-b`，第三次没有 `requestId` 字段。第四次使用 `WaitGroup.Go` 自动传播，返回 `requestId: auto`。队列满时示例返回 503。按 Ctrl+C 停止两个服务。

## 生命周期与事务

任务可以晚于 HTTP 响应结束。请复制业务所需数据，避免保留 `*gbl.Context`、请求体或响应写入器。快照不携带原请求的取消信号、截止时间、[本地事务或全局事务](/docs/database)。异步客户端调用默认使用自身超时。无法由 CLI 识别的提交入口可手动使用 `requestscope.Wrap` 或 `requestscope.WrapErr`。
