# Prometheus metrics

GBL serves `GET /metrics` on a separate management port. Call a business route first, then inspect counts and timings on the management port. Run a Prometheus server to scrape the endpoint and query changes over time.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/observability/prometheus@v0.2.0
```

Add `_ "github.com/gblgo/contrib/observability/prometheus"` and enable `gbl.observability.prometheus.enabled`. Reserve a free management port. You can check the local endpoint without a Prometheus server.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Expose metrics

Create `main.go` and `application.yaml` as shown below.

```go
package main

import (
    _ "github.com/gblgo/contrib/observability/prometheus"
    "github.com/gblgo/gbl"
)

// @Get("/orders/{id}")
func order(id int64) int64 { return id }

func main() { gbl.Run() }
```

```yaml
gbl:
  server:
    port: 9811
  observability:
    prometheus:
      enabled: true
      listen: 127.0.0.1:9911
```

`gbl.observability.prometheus.enabled` defaults to `false`. The default `listen` is `127.0.0.1:9090`. The example uses `9911` to leave port 9090 available for a local Prometheus server. Give each process a distinct listener. A bind conflict prevents startup. Restart to change the address.

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Send two requests from a second terminal before reading the metrics.

```bash
curl -fsS http://127.0.0.1:9811/orders/42
curl -fsS http://127.0.0.1:9811/orders/43
curl -fsS http://127.0.0.1:9911/metrics
```

In a fresh process with no other traffic, find `gbl_http_requests_total`. The series with `direction="server"`, `route="/orders/{id}"` and `status="200"` should read `2`. Both order numbers share a route label.

## Five metric families

| Name | Type | Meaning |
| --- | --- | --- |
| `gbl_http_requests_total` | Counter | Completed inbound requests or logical outbound calls. Retries count as one call. Adds `status`, with `0` for no response |
| `gbl_http_duration_seconds` | Histogram | Total duration including server writeback or client retries. Exposes `_bucket`, `_sum` and `_count` series |
| `gbl_http_response_bytes_total` | Counter | Response body bytes written by the server or read on the final client attempt |
| `gbl_http_blocked_total` | Counter | Calls blocked by a limiter or an open circuit |
| `gbl_http_retries_total` | Counter | Extra client attempts. Three attempts add two retries |

Shared labels are `direction` (`server` or `client`), `method`, `route` and `service`. On clients, `service` names the downstream service. Unmatched routes and CORS preflights use `<unmatched>` and `<preflight>`. Use stable service names and route templates for low-level client calls to avoid a time series per business identifier.

## Configure the Prometheus server

This belongs in the scraper's `prometheus.yml`. Merge the job into `scrape_configs` if the file already exists. This example assumes a scraper on the same host as the application. See [Prometheus configuration](https://prometheus.io/docs/prometheus/latest/configuration/configuration/).

```yaml
scrape_configs:
  - job_name: gbl-orders
    scrape_interval: 15s
    metrics_path: /metrics
    static_configs:
      - targets: ["127.0.0.1:9911"]
```

After loading the configuration, check that `up{job="gbl-orders"}` equals `1`. Generate traffic and wait for several scrapes before inspecting rates. These [PromQL queries](https://prometheus.io/docs/prometheus/latest/querying/functions/) show requests per second and per-route P95 latency in seconds.

```text
sum by (method, route, status) (
  rate(gbl_http_requests_total{job="gbl-orders",direction="server"}[5m])
)
```

```text
histogram_quantile(0.95,
  sum by (le, method, route) (
    rate(gbl_http_duration_seconds_bucket{job="gbl-orders",direction="server"}[5m])
  )
)
```

## Diagnose missing metrics

- If the business port returns `404`, check the `listen` address. The management listener uses a private registry outside application middleware and authentication. Limit access to trusted scrapers.
- Block and retry series may be absent until those events occur. Stop the standalone demo and run the [two-service example](https://github.com/gblgo/examples/tree/main/microservices/governance). Exercise [Sentinel limits](/docs/sentinel) and call `/orders/-1/user` with the circuit closed to trigger retries. Inspect ports `9911` for orders and `9912` for users.
- To investigate one slow request, inspect its trace with [OpenTelemetry](/docs/opentelemetry).
