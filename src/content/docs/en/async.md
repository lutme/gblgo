# Async tasks and request context

Suppose two orders share a worker. One request carries `X-Request-Id: order-a` and the next carries `order-b`. Downstream services should see the identifier for the correct order. GBL captures a snapshot on submission, binds it for one invocation and restores the worker's previous state on exit.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

The CLI handles `@Async` and `@Worker`. There is no separate task package to install. The header example uses Cloud Client and `@BeforeRequest`. For tracing alone follow [OpenTelemetry](/docs/opentelemetry). The optional `"github.com/gblgo/gbl/requestscope"` helpers ship with the core.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
go get github.com/gblgo/cloud/client@v0.2.0
```

Create the two entry packages and YAML files in [Static HTTP calls](/docs/microservices). Keep `"github.com/gblgo/cloud/client"` and `gbl.cloud.client.enabled: true` in the caller. It already defines `lookup`, `result` and `/async/{id}`. Add the queue to the caller as follows.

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

Both `@Async` and `@Worker` accept package functions or receiver methods with bodies. After moving `enqueue` and `runWorker` to a queue subpackage, export only the ones other packages call directly. The `queued` function below handles an `@Get` route, so export it as `Queued` if you move it to a subpackage.

Save this as `order-service/queue.go`. The queue stores a job struct, so annotate the function that accepts the callback.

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

- `@Async` requires one named task parameter of type `func()` or `func() error`. Other ordinary parameters are allowed. Here the caller handles a `false` return when the queue is full.
- `@Worker` starts the loop without the creator's request snapshot. The example uses `sync.Once` to launch `go runWorker()` once. Each `j.run()` uses its own submitter's snapshot. The previous binding is restored even on panic.
- Each annotation stands alone and takes no arguments. Your worker pool still owns scheduling, error handling and shutdown. Passing only a business identifier cannot recover request headers.

## Run and verify

Run `go mod tidy` and `go mod verify` in the module root. Launch `gbl run .` first in `user-service`, then in `order-service`. Compare with the [governance example](https://github.com/gblgo/examples/tree/main/microservices/governance) if desired.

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
