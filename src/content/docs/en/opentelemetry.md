# Distributed tracing with OpenTelemetry

Follow one order lookup through three spans. The order service receives a request, calls the user service and the user service receives the call. GBL batches protobuf spans over OTLP/HTTP. A Collector receives and forwards them.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/observability/otel@v0.2.0
```

Add `_ "github.com/gblgo/contrib/observability/otel"` and enable `gbl.observability.otel.enabled`. Supply the full OTLP/HTTP receiver URL including `/v1/traces`. The adapter manages its own tracer provider.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Inspect spans locally

Use an OpenTelemetry Collector distribution with the OTLP receiver and debug exporter. Save the following local inspection setup as `collector.yaml` on the same host and start the Collector, for example with `otelcol --config=collector.yaml`. Skip this if a receiver is already available. See the [Collector configuration guide](https://opentelemetry.io/docs/collector/configuration/).

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 127.0.0.1:4318
exporters:
  debug:
    verbosity: detailed
service:
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [debug]
```

## Instrument a GBL service

Create `main.go` and `application.yaml` as shown below.

```go
package main

import (
    _ "github.com/gblgo/contrib/observability/otel"
    "github.com/gblgo/gbl"
)

// @Get("/users/{id}")
func user(id int64) int64 { return id }

func main() { gbl.Run() }
```

```yaml
gbl:
  application:
    name: user-service
  server:
    port: 9812
  observability:
    otel:
      enabled: true
      endpoint: http://127.0.0.1:4318/v1/traces
```

| Setting | Behavior |
| --- | --- |
| `gbl.application.name` | Required. Exported as the resource attribute `service.name` |
| `gbl.observability.otel.enabled` | Defaults to `false`. Read at startup |
| `gbl.observability.otel.endpoint` | Defaults to the URL above. Use HTTP or HTTPS without user information, query parameters or fragments. Empty and root paths become `/v1/traces`. Custom paths are preserved |

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Issue `curl -fsS http://127.0.0.1:9812/users/42`. Expect `42`, then look for `GET /users/{id}` in the Collector output. The batch timeout is 500 ms and the export timeout is 3 seconds. Restart the application after changing the endpoint.

## Connect two services

Stop the standalone service and leave the Collector running. In the [governance example](https://github.com/gblgo/examples/tree/main/microservices/governance), run `gbl run .` in `user-service` and `order-service`. Enable `otel` on both, assign distinct application names and check for environment overrides. Send a local request with a known W3C `traceparent`.

```bash
curl -fsS -H 'traceparent: 00-4a5819f1253b4756a0cdf6620870c61a-0123456789abcdef-01' http://127.0.0.1:9811/orders/42/user
```

Find `4a5819f1253b4756a0cdf6620870c61a` in the receiver. Check the parent relationships even if batches arrive out of order.

| Service and direction | Key attributes | Parent |
| --- | --- | --- |
| `order-service` · server | `http.route=/orders/{id}/user` | `0123456789abcdef` |
| `order-service` · client | `server.address=user-service`, `url.template=/users/{id}` | Order service server span |
| `user-service` · server | `http.route=/users/{id}` | Order service client span |

Server spans extract W3C context and the client injects it into outgoing headers. Retries share a logical client span with `gbl.client.attempts`. Inspect `http.response.status_code` for the response status, `http.response.body.size` for bytes and `gbl.blocked` for rejected calls. Errors use categories such as `timeout`, `circuit_open`, `panic` or a status code.

## Troubleshoot missing spans

- For missing data, check the HTTP traces pipeline, connectivity and request path. Look for `otel: SDK error` in the application log. A container's `127.0.0.1` refers to its own network namespace.
- For two separate roots, check imports and switches at both ends and ensure intermediaries preserve `traceparent`. Use the [GBL client](/docs/microservices) to create outgoing spans.
- Try `/queued/42` to check [async propagation](/docs/async). Import the adapter directly in scanned application code and build with the matching CLI. Detached work retains the parent span identity and uses the client's own timeout.
- Pair tracing with [Prometheus](/docs/prometheus) for per-route error rates and latency.
