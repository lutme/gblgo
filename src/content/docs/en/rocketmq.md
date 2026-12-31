# RocketMQ publishing and consumption

When the order service finishes publishing, the stock service may still be processing the message. First check delivery and acknowledgment in one process. Then use the two-service example to exercise deduplication.

## Using the Contrib adapter

RocketMQ is a [Contrib plugin](https://github.com/gblgo/contrib/tree/main/mq/rocketmq). It works in a standalone application with GBL and Boot. It does not require service discovery or a Cloud client.

| Setting | Legacy Cloud Alibaba adapter | Contrib adapter |
| --- | --- | --- |
| Go import | `github.com/gblgo/cloud-alibaba/rocketmq` | `github.com/gblgo/contrib/mq/rocketmq` |
| YAML section | `gbl.cloud.rocketmq` | `gbl.mq.rocketmq` |
| Single proxy override | `GBL_CLOUD_ROCKETMQ_ENDPOINT` | `GBL_MQ_ROCKETMQ_ENDPOINT` |
| Repository tag | `rocketmq/v0.2.0` | `mq/rocketmq/v0.2.0` |

Existing applications can stay on the original tag. For a migration, switch the import, all profiles, command-line flags and environment variables together. Keep the topic and consumer group unchanged. Use one adapter per application. If all imports are generated, keep an explicit blank import so that `go mod tidy` retains the module.

Install CLI `v0.2.1` and Contrib RocketMQ `v0.2.0` from your application module. In a new directory, run `go mod init example.com/orders` first. Skip initialization if `go.mod` already exists. CLI `v0.2.0` generates legacy subscriptions, so verify your upgrade with `gbl -v`.

```sh
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0
```

The adapter logs its producer and consumer roles and subscription count through GBL at startup. The SDK and server retain their own log settings.

## Send a first message

Start RocketMQ 5.x with a reachable Proxy gRPC port. Create a dedicated normal topic `GuideOrders` and consumer group `GuideStock`. Save this `application.yaml` in the application directory you prepared above.

```yaml
gbl:
  server:
    port: 9821
  mq:
    rocketmq:
      enabled: true
      endpoint: 127.0.0.1:8081
      topics: [GuideOrders]
      group: GuideStock
      workers: 2
      timeout: 5s
      handler-timeout: 15s
      invisible-duration: 30s
```

The following `main.go` uses the order number as the message key. The consumer logs each delivery so you can inspect individual attempts.

**Export the consumer when moving it to a subpackage.** Both `consume` and `publish` can be private in `main`. In a subpackage use `Consume` for `@Consumer` and `Publish` for `@Post`. Both require non-generic package functions with bodies. A message type used only inside the consumer package can stay private. Export fields such as `Id` for JSON decoding.

```go
package main

import (
    "context"
    "errors"
    "strconv"

    "github.com/gblgo/contrib/mq/rocketmq"
    "github.com/gblgo/gbl"
)

type Order struct {
    Id int64 `json:"id"`
}

// @Post("/orders/{id}")
func publish(c *gbl.Context, id int64) string {
    key := strconv.FormatInt(id, 10)
    if err := rocketmq.SendContext(c.Context(), "GuideOrders", key, Order{Id: id}); err != nil {
        c.AbortWithStatusString(503, "publication unconfirmed")
        return ""
    }
    return "published"
}

// @Consumer("GuideOrders")
func consume(ctx context.Context, order Order) error {
    meta, ok := rocketmq.FromContext(ctx)
    if !ok {
        return errors.New("missing delivery metadata")
    }
    gbl.Info("order received", "orderId", order.Id, "messageId", meta.Id, "attempt", meta.Attempt)
    return ctx.Err()
}

func main() { gbl.Run() }
```

Save `main.go` with its adapter import. Only for a local plaintext Proxy, set the following process variable in PowerShell before starting the service.

```powershell
[Environment]::SetEnvironmentVariable('rocketmq.client.enableSsl','false','Process')
```

Resolve and verify dependencies in the directory containing `main.go`, then start the service.

```sh
go mod tidy
go mod verify
gbl run .
```

Send the request in another terminal. The HTTP response `published` confirms publication. Look for the separate `order received` log to check consumption.

```bash
curl -i -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:9821/orders/87
```

## Producer and consumer APIs

| API | Usage |
| --- | --- |
| `rocketmq.Send(topic, key, value)` | Uses the current request context. Supply a JSON-encodable value and a nonempty key without whitespace |
| `rocketmq.SendContext(ctx, topic, key, value)` | Supply an explicit context. The earlier of the caller deadline and component timeout applies |
| `@Consumer("GuideOrders")` | The CLI generates a subscription for a package function of type `func(T) error` or `func(context.Context, T) error` |
| `rocketmq.FromContext(ctx)` | Returns `(Metadata, bool)`. Delivery metadata contains `Id`, `Topic`, `Keys` and `Attempt` |
| `Subscribe`, `SubscribeContext` | To register manually, remove `@Consumer` above and call `rocketmq.SubscribeContext("GuideOrders", consume)` before `gbl.Run()`. Use `Subscribe` for handlers without a context |

Register each topic once. A consumer-only service that uses no adapter symbols should keep a blank import of the adapter.

## Multiple RocketMQ proxies

Set `endpoints` to distinct Proxy gRPC addresses in one cluster. Use either the list or the existing `endpoint`. This producer and its consumers use the same address list. Keep the consumer group and `@Consumer` on the receiving side.

```yaml
gbl:
  mq:
    rocketmq:
      enabled: true
      endpoints:
        - 127.0.0.1:8081
        - 127.0.0.1:8082
      topics: [GBL_Orders]
      timeout: 10s
```

The adapter gives one endpoint list to the SDK for each role. The SDK reconnects as needed. GBL submits each send once. Failover can delay delivery or cause transient errors. Check the outcome after a timeout, reuse the business key for any retry and deduplicate on consumption. GBL logs adapter startup and delivery warnings. The SDK retains its own internal logging.

Run `gbl run . --gbl.profiles.active=cluster` in both services of the [order and stock example](https://github.com/gblgo/examples/tree/main/microservices/rocketmq). Stop one proxy, submit a new order and verify that `/stock` eventually shows one deduction for it.

### Verify Broker failover

Use [RocketMQ Controller mode](https://rocketmq.apache.org/docs/deploymentOperations/03autofailover/) to manage the Broker role. GBL receives only Proxy addresses. In the [order and stock example](https://github.com/gblgo/examples/tree/main/microservices/rocketmq), RocketMQ 5.5.1 ran with two Proxies and three in-sync Brokers in one group. The NameServer hosted one Controller. It stayed online throughout.

With the consumer stopped, the producer received confirmation for order 88. After stopping the active Broker, `getSyncStateSet` showed a new master and a higher epoch. The restarted consumer processed 88 using the original ledger. Publishing 89 twice left three unique orders across four publications and stock at 997. Check `Stock event processed` for `applied=false` on a duplicate. The local ledger covers one consumer instance.

## Configuration reference

All keys are relative to `gbl.mq.rocketmq`. Declare at least one outbound topic or one consumer.

| Key | Default and constraints |
| --- | --- |
| `enabled`, `endpoint`, `endpoints` | Off by default. Supply a Proxy `host:port` or a list of proxies when enabled. |
| `topics` | Unique outbound topic allowlist. Omit for a consumer-only service |
| `group` | Required with consumers. One consumer group per process. Omit for a producer-only service |
| `namespace` | Optional, empty by default |
| `access-key`, `secret-key` | Supply both or neither. Use `GBL_MQ_ROCKETMQ_ACCESS_KEY` and `GBL_MQ_ROCKETMQ_SECRET_KEY` |
| `workers` | Default `1`, range `1–128`. Each worker handles one delivery at a time |
| `timeout` | Default `5s`, positive. Applies to startup waiting, publishing and acknowledgment |
| `handler-timeout` | Default `15s`. Handlers should honor context cancellation |
| `invisible-duration` | Default `30s`, range `10s–12h`. Must strictly exceed `handler-timeout + timeout` |

## Redelivery, deduplication and troubleshooting

The adapter acknowledges a delivery only after decoding succeeds and the handler returns `nil` before its deadline. Failure, timeout, panic or a lost acknowledgment can cause redelivery. A send timeout also leaves publication uncertain. Use a stable business key and commit the deduplication record and inventory change in one local transaction. Replicas need shared storage with a uniqueness constraint. A producer database write and publication remain separate operations.

Stop the single-process demo. Follow the [order and stock example](https://github.com/gblgo/examples/tree/main/microservices/rocketmq) to create `GBL_Orders` and `GBL_Stock`. Start `stock-service` with fresh demo storage and `GBL_BUSINESS_FAIL_AFTER_COMMIT=true`, then start `order-service`. Repeat the order request above and inspect `http://127.0.0.1:9822/stock`. After redelivery, `redeliveries` increases while `available` drops just once from `1000` to `999`.

- `ErrTopic` indicates a topic outside the allowlist. `ErrUnavailable` means the producer is starting, disabled or closed.
- For `group has no consumers`, check CLI usage and annotation scan scope. Remove `group` from a producer-only service.
