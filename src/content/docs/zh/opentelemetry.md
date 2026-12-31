# OpenTelemetry 分布式追踪

用一次订单查询串起三个 span，依次观察订单服务接收请求、调用用户服务和用户服务接收请求。GBL 通过 OTLP/HTTP 发送批量 protobuf 数据，Collector 负责接收和转发。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/observability/otel@v0.2.0
```

匿名导入 `_ "github.com/gblgo/contrib/observability/otel"`，开启 `gbl.observability.otel.enabled`。准备 OTLP/HTTP 接收端，填写含 `/v1/traces` 的完整 URL。适配器自行管理 tracer provider。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 本地查看 span

先准备一个包含 OTLP receiver 和 debug exporter 的 OpenTelemetry Collector。在同一主机上使用下面的 `collector.yaml`，仅用于本地观察。启动已有的 Collector，例如 `otelcol --config=collector.yaml`。已有采集管道的环境可跳过此步。参见 [Collector 配置说明](https://opentelemetry.io/docs/collector/configuration/)。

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

## 接入一个 GBL 服务

创建下面的 `main.go` 和 `application.yaml`。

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

| 配置项 | 含义 |
| --- | --- |
| `gbl.application.name` | 必填，导出为资源属性 `service.name` |
| `gbl.observability.otel.enabled` | 默认 `false`，启动时生效 |
| `gbl.observability.otel.endpoint` | 默认如上。必须使用 HTTP 或 HTTPS，地址不能带用户信息、查询参数或片段。空路径或根路径自动补为 `/v1/traces`，自定义路径保留 |

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

另开终端请求 `curl -fsS http://127.0.0.1:9812/users/42`。预期得到 `42`，随后在 Collector 输出中找到 `GET /users/{id}`。批量发送的等待时间为 500ms，导出超时为 3 秒。更改导出地址后需重启应用。

## 串联两个服务

停止上面的单服务程序，保留 Collector。在[治理示例](https://github.com/gblgo/examples/tree/main/microservices/governance)的 `user-service` 和 `order-service` 目录中分别执行 `gbl run .`。两边均启用 `otel`，应用名不同。确认没有环境变量把开关覆盖为 `false`。在本地发送带有已知 W3C `traceparent` 的请求。

```bash
curl -fsS -H 'traceparent: 00-4a5819f1253b4756a0cdf6620870c61a-0123456789abcdef-01' http://127.0.0.1:9811/orders/42/user
```

在采集器里查找 `4a5819f1253b4756a0cdf6620870c61a`。按父子关系核对，输出的先后顺序可能不同。

| 服务与方向 | 关键字段 | 父节点 |
| --- | --- | --- |
| `order-service` · server | `http.route=/orders/{id}/user` | `0123456789abcdef` |
| `order-service` · client | `server.address=user-service`, `url.template=/users/{id}` | 订单服务的 server span |
| `user-service` · server | `http.route=/users/{id}` | 订单服务的 client span |

入站提取 W3C 上下文，出站自动注入。重复尝试共享一个逻辑调用 span，`gbl.client.attempts` 表示尝试次数。`http.response.status_code` 表示收到的状态码，`http.response.body.size` 表示响应字节数，`gbl.blocked` 标识拦截。错误按 `timeout`、`circuit_open`、`panic` 或状态码等分类。

## 排查缺失的链路

- 没有数据时，确认接收端启用了 HTTP traces 管道、端口可达且路径正确。检查应用的 `otel: SDK error` 日志。容器内的 `127.0.0.1` 指向当前容器的网络环境。
- 仅看到两个独立根节点时，检查两端的导入和开关，以及中间代理是否保留 `traceparent`。用 [GBL 客户端](/docs/microservices) 产生出站 span。
- 通过 `/queued/42` 验证[异步传播](/docs/async)。直接在扫描范围内导入适配器并使用配套 CLI。跨任务保留父 span 标识，客户端仍按自己的超时执行。
- 需要按路由统计错误率和延迟时，配合 [Prometheus](/docs/prometheus) 使用。
