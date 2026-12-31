# Prometheus 指标采集

GBL 在独立的管理端口提供 `GET /metrics`。先请求业务接口，再从管理端口读取计数和延迟。运行 Prometheus Server 后，可持续抓取并按时间窗口查询。

## 暴露指标

在应用模块目录执行 `go get github.com/gblgo/contrib/observability/prometheus@v0.2.0`，然后创建以下 `main.go` 和 `application.yaml`。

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

`gbl.observability.prometheus.enabled` 默认关闭。`listen` 默认为 `127.0.0.1:9090`，示例使用 `9911` 给本机的 Prometheus Server 留出端口。每个进程使用不同的监听地址，端口冲突会阻止应用启动。修改监听地址后需重启。

运行 `gbl run .`，从第二个终端发出两次请求并查看指标。

```bash
curl -fsS http://127.0.0.1:9811/orders/42
curl -fsS http://127.0.0.1:9811/orders/43
curl -fsS http://127.0.0.1:9911/metrics
```

在新启动且没有其他流量的进程中，查找 `gbl_http_requests_total`。`direction="server"`、`route="/orders/{id}"`、`status="200"` 对应的计数为 `2`。两个编号共用同一个路由标签。

## 五类指标

| 名称 | 类型 | 统计口径 |
| --- | --- | --- |
| `gbl_http_requests_total` | Counter | 已完成的入站请求或出站逻辑调用。重试后仍计一次。额外带 `status`，未收到响应时为 `0` |
| `gbl_http_duration_seconds` | Histogram | 完整调用耗时，包括服务端写回或客户端重试。使用 `_bucket`、`_sum`、`_count` 序列 |
| `gbl_http_response_bytes_total` | Counter | 服务端写入或客户端最后一次尝试读取的响应体字节数 |
| `gbl_http_blocked_total` | Counter | 限流或熔断直接拦截的请求 |
| `gbl_http_retries_total` | Counter | 客户端额外尝试次数。如共尝试三次，则增加二 |

公共标签为 `direction`（`server` 或 `client`）、`method`、`route` 和 `service`。客户端的 `service` 为下游服务名。未匹配路由和跨域预检分别使用 `<unmatched>` 与 `<preflight>`。直接构造客户端调用时也应使用固定服务名和路由模板，避免为每个业务编号创建一条时间序列。

## 配置 Prometheus Server

以下内容属于采集端的 `prometheus.yml`。已有配置时将任务合并进 `scrape_configs`。本例假设采集端与应用在同一主机上。参考 [Prometheus 配置说明](https://prometheus.io/docs/prometheus/latest/configuration/configuration/)。

```yaml
scrape_configs:
  - job_name: gbl-orders
    scrape_interval: 15s
    metrics_path: /metrics
    static_configs:
      - targets: ["127.0.0.1:9911"]
```

加载配置后检查 `up{job="gbl-orders"}` 是否为 `1`。持续发送业务请求，等待多次抓取后再查看速率。以下 [PromQL 查询](https://prometheus.io/docs/prometheus/latest/querying/functions/)分别给出每秒请求数和每个路由的 P95 延迟（秒）。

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

## 排查缺失的指标

- 业务端口返回 `404` 时，检查请求是否发往 `listen`。管理监听器使用独立注册表，业务中间件和鉴权规则不覆盖该端口。仅允许受信任的采集器访问。
- 没有拦截或重试记录时，对应序列可能尚未创建。停止上面的示例，运行[双服务示例](https://github.com/gblgo/examples/tree/main/microservices/governance)。用 [Sentinel 示例](/docs/sentinel)触发限流，在熔断关闭时请求 `/orders/-1/user` 触发重试。查看订单服务 `9911` 与用户服务 `9912` 两个端口。
- 需要定位某一次慢请求时，结合 [OpenTelemetry](/docs/opentelemetry) 查看调用链。
