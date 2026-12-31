# 异步任务与请求上下文

订单服务把两个请求交给同一个后台协程。第一个请求带 `X-Request-Id: order-a`，第二个带 `order-b`。库存或用户服务应该收到各自的请求编号。GBL 在提交任务时保存快照，执行时临时绑定，任务结束后恢复工作协程原来的状态。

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

下面是[官方示例](https://github.com/gblgo/examples/tree/main/microservices/governance/order-service)中的提交和消费逻辑。队列保存整条 `job`，所以在提交函数上显式标记回调。

```go
type job struct{ run func() }
var pending = make(chan job, 16)

// @Async
func enqueue(task func()) bool {
    select {
    case pending <- job{run: task}:
        return true
    default:
        return false
    }
}

// @Worker
func runWorker() {
    for j := range pending {
        j.run()
    }
}
```

- `@Async` 需要一个具名的 `func()` 或 `func() error` 任务参数，可以另有普通业务参数。这里 `enqueue` 返回 `false` 表示队列已满，由调用方处理。
- `@Worker` 让常驻循环启动时不携带创建者的请求快照。示例通过 `sync.Once` 执行一次 `go runWorker()`。每次 `j.run()` 使用各自提交者的快照，即使任务发生 panic，绑定也会恢复。
- 两个注解都不带参数，各自单独标注。自定义工作池仍负责调度、错误处理和退出。若只能传递业务编号，GBL 无法从编号恢复原请求头。

## 运行与验证

按[官方示例](/docs/examples)下载仓库并在 `examples/microservices/governance` 准备依赖，在 `governance/user-service` 和 `governance/order-service` 两个目录分别执行 `gbl run .`。两个目录均位于 `examples/microservices` 下。示例使用静态地址。仅验证请求头时，可在两个终端设置 `GBL_OBSERVABILITY_OTEL_ENABLED=false` 后启动，避免向本地采集器导出链路。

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
