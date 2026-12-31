# Microservices and HTTP clients

GBL supports Nacos configuration, service discovery and HTTP calls to and from Spring Cloud Alibaba. Applications using only the core keep their existing dependencies. Run the [microservices example](https://github.com/gblgo/examples/tree/main/microservices/alibaba) with published modules.

[Nacos discovery and config](/docs/nacos) · [Sentinel traffic control](/docs/sentinel) · [Redis caching](/docs/redis) · [Seata transactions](/docs/seata) · [RocketMQ messaging](/docs/rocketmq) · [OpenTelemetry tracing](/docs/opentelemetry) · [Prometheus metrics](/docs/prometheus)

## Enable components

Import `_ "github.com/gblgo/cloud-alibaba/nacos"` and keep `func main() { gbl.Run() }`. Place the following `application.yaml` in the startup directory. Each component is independently disabled by default.

```yaml
gbl:
  application:
    name: inventory-service
  cloud:
    nacos:
      server-addr: 127.0.0.1:8848
      discovery:
        enabled: true
        group: GBL_DEMO
      config:
        enabled: true
        group: GBL_DEMO
        data-id: inventory-service.yaml
```

Publish the remote document in the matching group before running `gbl run .`. A consumer can set `discovery.register: false` to omit its own registration. Import Cloud Client, enable `gbl.cloud.client.enabled` and declare `@Client("user-service")` to generate a typed proxy. Static addresses win for configured names. The first call for another name opens a shared subscription.

## Multi-node deployments

| Component | Configuration and behavior |
| --- | --- |
| [Nacos](/docs/nacos) | Replace `server-addr` with `server-addrs` for both configuration and discovery. |
| [RocketMQ](/docs/rocketmq) | Replace `endpoint` with `endpoints` to connect producers and consumers to proxies in one cluster. |
| [Database and GORM](/docs/database) | Use `sources` for independent databases and `replicas` for read-only nodes. Transactions stay on the selected primary. See the [PostgreSQL example with two standbys and reporting](https://github.com/gblgo/examples/tree/main/microservices/database/postgres). |
| [Seata](/docs/seata) | MySQL and PostgreSQL AT/XA, TCC actions, Saga compensation and native Raft discovery |

The [failover exercises](https://github.com/gblgo/examples/tree/main/microservices/) use independent processes on a single host. They cover a Nacos configuration leader change, RocketMQ Broker promotion, [MySQL reader fallback and PostgreSQL promotion](/docs/database), Seata Raft elections and [Redis Cluster slot takeover](/docs/redis). Check actual service responses and stored data after election. A successful health probe alone cannot confirm the business outcome.

## Declarative calls and request headers

Declare the interface and package variable in one file. Business functions call `users.GetUser(id)` directly. This example assumes a `User` type and imports for `net/http` and `github.com/gblgo/cloud/client`.

```go
// @Client("user-service")
type UserClient interface {
    // @Get("/users/{id}")
    GetUser(id int64) (*User, error)
}

var users UserClient

// @BeforeRequest("user-service")
func forwardId(in http.Header, out *client.Request) error {
    if id := in.Get("X-Request-Id"); id != "" {
        out.Header.Set("X-Request-Id", id)
    }
    return nil
}
```

Treat `in` as a read-only snapshot of incoming headers captured before middleware. Write selected fields to `out.Header`. This example forwards only the request identifier to the user service. Background tasks without an incoming request may receive empty headers. The hook runs on every attempt. Returning an error prevents the send.

The matching CLI supports `go`, `wg.Go`, `errGroup.Go` and recognized `pool.Submit` calls. A worker receiving only an identifier over a channel cannot recover the headers from that identifier. See [Databases and transactions](/docs/database) for transaction boundaries in async tasks.

Use `@Async` on a custom task submitter and `@Worker` on a long-lived worker loop. See [async tasks and request context](/docs/async) for automatic propagation, task isolation and a runnable example.

## Live settings

Use the `gbl.business` section for application values. Import `github.com/gblgo/gbl/boot/config` and declare a reader at package scope. Bind related fields as a single struct for consistent reads.

```go
var quantity = config.Bind("business.quantity", func(n int) error {
    if n < 0 {
        return errors.New("negative inventory")
    }
    return nil
})
```

Publish `gbl: {business: {quantity: 42}}`. A failed initial fetch or validation prevents startup. Later failures keep the last valid snapshot. Flags and environment variables override remote settings. Restart the service to change its name, port, certificates or active components.

## Tested combination

| Component | Local test |
| --- | --- |
| GBL, Boot, Cloud, Client, Nacos adapter and CLI | Workspace builds on Go 1.27.5, Windows amd64 |
| Nacos server and Go SDK | 3.2.4 and v2.3.6 |
| Spring Boot / Spring Cloud / Spring Cloud Alibaba | 4.0.0 / 2025.1.0 / 2025.1.0.0 |
| Java / Nacos Java Client | JDK 17 / 3.1.1 |
| MySQL AT | MySQL 8.0.46, Seata Server 2.6.0, Seata Go SDK v2.2.0 |

Earlier SQLite tests covered mappers, SQL and local transactions. PostgreSQL 17.7 checks covered independent reporting, rotation across two streaming standbys, lag, reader fallback, promotion and reconnection. The two-service test covered tracing, rate limits, circuit breaking and metrics. MySQL AT was tested separately.

Both HTTP directions used the same namespace and group. The tests cover trace headers, successful JSON responses (200), business errors (422) and timeouts (504).

## Governance and observability

On the handler goroutine, `users.GetUser(id)` inherits the current request's cancellation and deadline. Explicit context arguments take precedence. CLI-supported asynchronous tasks carry detached trace parents and optional header snapshots, with the client timeout by default.

Import the required adapters using blank imports for `github.com/gblgo/cloud-alibaba/sentinel`, `github.com/gblgo/contrib/observability/otel` and `github.com/gblgo/contrib/observability/prometheus`. Keep `gbl.Run()` and merge the relevant options into the existing configuration.

```yaml
gbl:
  application:
    name: order-service
  cloud:
    sentinel:
      enabled: true
      inbound:
        - {method: GET, route: "/orders/{id}", qps: 100}
      outbound:
        - {service: user-service, errors: 3, window: 10s, open: 5s}
  observability:
    otel:
      enabled: true
      endpoint: http://127.0.0.1:4318/v1/traces
    prometheus:
      enabled: true
      listen: 127.0.0.1:9090
```

- Sentinel limits by route template and returns 429 on rejection. Use `errors.Is(err, client.ErrCircuitOpen)` to provide a fallback. Enabled rules support Nacos updates and retain their last valid values if validation fails.
- Calls default to a single attempt. Set `gbl.cloud.client.retry.max-attempts` between 1 and 5. Only bodyless GET, HEAD and OPTIONS requests can retry on selected network failures or 502, 503 and 504 responses. Discovery, retries and backoff share the same deadline.
- OpenTelemetry propagates W3C Trace Context and exports OTLP/HTTP. Prometheus uses a dedicated `/metrics` listener and route template labels.

The [two-service test](https://github.com/gblgo/examples/tree/main/microservices/governance) uses Sentinel Go v1.0.4, OpenTelemetry Go v1.48.0 and Prometheus client_golang v1.25.0.

## RocketMQ messaging plugin

Import `github.com/gblgo/contrib/mq/rocketmq`. Create the topic and group, then configure the Proxy gRPC endpoint. This example sends and consumes in one process. Omit `group` for a producer-only application or `topics` for a consumer-only application.

```yaml
gbl:
  mq:
    rocketmq:
      enabled: true
      endpoint: 127.0.0.1:8081
      topics: [Orders]
      group: Stock
```

Publish JSON with `rocketmq.Send("Orders", order.Id, order)`, using a string business key. Annotate a package function to consume it.

```go
// @Consumer("Orders")
func reserve(order Order) error {
    return reserveOnce(order.Id)
}
```

Successful handling triggers acknowledgment. Decode errors, handler errors, panics and timeouts leave the delivery unconfirmed. Deduplicate by a stable order identifier. An optional leading `context.Context` provides the processing deadline and metadata through `rocketmq.FromContext(ctx)`. See the [retry and restart example](https://github.com/gblgo/examples/tree/main/microservices/rocketmq).

## Redis cache

Import `github.com/gblgo/contrib/cache/redis`, enable `gbl.cache.redis.enabled` and select standalone, Sentinel or Cluster with `mode`. Enable `read-from-replicas` with fixed replicas, Sentinel or Cluster. Use `redis.Get` for ordinary reads, `redis.GetPrimary` after a write, and `redis.Set` and `redis.Del` for mutations. See [Redis routing and configuration](/docs/redis) and the [official example](https://github.com/gblgo/examples/tree/main/microservices/redis).

## Other integrations

Optional modules have separate guides for [Zap](/docs/zap), [JWT and Casbin](/docs/security), [OSS and MinIO](/docs/storage) and [Swagger UI](/docs/swagger). See the [official examples](/docs/examples) for runnable projects. Try the [two-service IDE example](/docs/ide) to inspect a declarative call locally.

## Published versions and installation commands

Install the CLI from any directory. Run the other commands in the directory containing your application's `go.mod`. Choose only the packages you use. For example, a MinIO application needs only the MinIO row for storage. Go resolves its dependencies.

| Component | Go command |
| --- | --- |
| [CLI](/docs/cli) | `go install github.com/gblgo/cli/cmd/gbl@v0.2.1` |
| [GBL core](/docs/getting-started) | `go get github.com/gblgo/gbl@v0.2.0` |
| [Boot](/docs/boot-overview) | `go get github.com/gblgo/gbl/boot@v0.2.0` |
| Cloud discovery | `go get github.com/gblgo/cloud/discovery@v0.2.0` |
| HTTP client | `go get github.com/gblgo/cloud/client@v0.2.0` |
| [Nacos](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` |
| [Sentinel](/docs/sentinel) | `go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0` |
| [Seata](/docs/seata) | `go get github.com/gblgo/cloud-alibaba/seata@v0.2.0` |
| [Redis](/docs/redis) | `go get github.com/gblgo/contrib/cache/redis@v0.2.0` |
| [Database](/docs/database) | `go get github.com/gblgo/contrib/database@v0.2.0` |
| [GORM](/docs/database) | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` |
| [OpenTelemetry](/docs/opentelemetry) | `go get github.com/gblgo/contrib/observability/otel@v0.2.0` |
| [Prometheus](/docs/prometheus) | `go get github.com/gblgo/contrib/observability/prometheus@v0.2.0` |
| [Zap + Lumberjack](/docs/zap) | `go get github.com/gblgo/contrib/logging/zap@v0.2.0` |
| [JWT](/docs/security) | `go get github.com/gblgo/contrib/security/jwt@v0.2.0` |
| [Casbin](/docs/security) | `go get github.com/gblgo/contrib/security/casbin@v0.2.0` |
| [Swagger UI](/docs/swagger) | `go get github.com/gblgo/contrib/swagger@v0.2.0` |
| [RocketMQ](/docs/rocketmq) | `go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0` |
| [Alibaba Cloud OSS](/docs/storage) | `go get github.com/gblgo/contrib/storage/oss@v0.3.0` |
| [MinIO](/docs/storage) | `go get github.com/gblgo/contrib/storage/minio@v0.3.0` |

New projects use Contrib RocketMQ. Existing applications can keep `github.com/gblgo/cloud-alibaba/rocketmq@v0.2.0`. OSS and MinIO manage independent clients and can run together. Remove the shared `storage` import when moving to the new adapters.

## Switch from a source workspace to releases

1. Update the imports and configuration for your application. Remove local `replace` entries pointing to sibling framework directories. Check `go env GOWORK` for an active workspace. In a new PowerShell session, use `$env:GOWORK = 'off'` to temporarily disable it.
2. Pin the CLI and the modules you use with the commands above. After adding the source imports, run `go mod tidy` and `go mod verify`. Review and commit the application's `go.mod` and `go.sum`.
3. Run `gbl build .` in the main package directory. Pass the resulting executable path to `go version -m` to inspect the module versions. See the [official examples](/docs/examples) for complete applications.
