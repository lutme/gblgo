# Async tasks and request context

Suppose two orders share a worker. One request carries `X-Request-Id: order-a` and the next carries `order-b`. Downstream services should see the identifier for the correct order. GBL captures a snapshot on submission, binds it for one invocation and restores the worker's previous state on exit.

## When to use annotations

| Pattern | Behavior |
| --- | --- |
| `go f()`, `sync.WaitGroup.Go`, `time.AfterFunc`, `context.AfterFunc` | Recognized automatically by the CLI |
| `errgroup.Group.Go`, `TryGo`, `ants.Submit`, compatible `pool.Submit` methods | Common direct calls are recognized automatically |
| Channels carrying `func()` or `func() error` | The CLI recognizes direct sends and common worker loops |
| Custom queues that wrap callbacks in job structs | Annotate the local submission function or method with `@Async` |
| A custom long-lived loop, particularly one started by the first request | Mark the consumer with `@Worker` and launch it directly with `go runWorker()` or a similar call |

Use the matching CLI and enable the propagation feature you need. A matching [`@BeforeRequest` hook](/docs/microservices) can read a read-only snapshot of incoming headers and choose which headers to forward. OpenTelemetry can carry the trace parent. `@Async` does not launch a goroutine or create a pool.

## A custom queue

The [official example](https://github.com/gblgo/examples/tree/main/microservices/governance/order-service) puts a callback inside a `job`. Marking the submission function tells the CLI where to wrap the callback.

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

- `@Async` requires one named task parameter of type `func()` or `func() error`. Other ordinary parameters are allowed. Here the caller handles a `false` return when the queue is full.
- `@Worker` starts the loop without the creator's request snapshot. The example uses `sync.Once` to launch `go runWorker()` once. Each `j.run()` uses its own submitter's snapshot. The previous binding is restored even on panic.
- Each annotation stands alone and takes no arguments. Your worker pool still owns scheduling, error handling and shutdown. Passing only a business identifier cannot recover request headers.

## Run and verify

Clone the [official examples](/docs/examples), prepare dependencies in `examples/microservices/governance` and run `gbl run .` in separate terminals in `governance/user-service` and `governance/order-service` under `examples/microservices`. The example uses static addresses. For header checks alone, set `GBL_OBSERVABILITY_OTEL_ENABLED=false` in both terminals before startup to avoid exporting traces to a local collector.

Run the following in a third terminal.

```bash
curl -H "X-Request-Id: order-a" http://127.0.0.1:9811/queued/42
curl -H "X-Request-Id: order-b" http://127.0.0.1:9811/queued/43
curl http://127.0.0.1:9811/queued/44
curl -H "X-Request-Id: auto" http://127.0.0.1:9811/async/45
```

The first three requests share one worker. The first two responses contain `requestId` values of `order-a` and `order-b` respectively. The third omits the field. The last request uses automatic propagation through `WaitGroup.Go` and returns `requestId: auto`. A full queue returns 503. Stop both services with Ctrl+C.

## Lifetime and transaction boundaries

Tasks can outlive the HTTP response. Copy the business data you need and avoid retaining `*gbl.Context`, request bodies or response writers. Snapshots exclude the original cancellation signal, deadline and [local or global transaction](/docs/database). Async client calls use their own timeouts by default. For unrecognized submission APIs, wrap the task explicitly with `requestscope.Wrap` or `requestscope.WrapErr`.
