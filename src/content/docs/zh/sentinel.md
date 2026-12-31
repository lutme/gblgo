# Sentinel 限流与熔断

用入站限流控制单个进程接受的请求数，用出站熔断暂停对持续失败的下游的调用。两种规则可以独立使用。首先验证本地规则，再按需接入 [Nacos](/docs/nacos)。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0
```

匿名导入 `_ "github.com/gblgo/cloud-alibaba/sentinel"`，开启 `gbl.cloud.sentinel.enabled`。仅做入站限流时无需 Cloud Client。出站熔断要在调用方再执行 `go get github.com/gblgo/cloud/client@v0.2.0` 并按 [HTTP 客户端](/docs/microservices)接入，规则中的 `service` 必须与 `@Client` 同名。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 最小限流示例

在已引入 Sentinel 模块的应用中保存 `main.go` 和 `application.yaml`。下面的单服务示例使用进程内 Go SDK，无需控制台。

```go
package main

import (
    _ "github.com/gblgo/cloud-alibaba/sentinel"
    "github.com/gblgo/gbl"
)

// @Get("/limited/{id}")
func limited(id int64) int64 { return id }

func main() { gbl.Run() }
```

```yaml
gbl:
  server:
    port: 9811
  cloud:
    sentinel:
      enabled: true
      inbound:
        - {method: GET, route: "/limited/{id}", qps: 1}
```

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

从另一个终端快速连续请求两个不同编号。首个请求返回 `200`，同一秒内超限的请求返回 `429`，业务函数不会执行。多个实例各自计算限额。

```bash
curl -i http://127.0.0.1:9811/limited/101
curl -i http://127.0.0.1:9811/limited/102
```

用自己的项目复现出站熔断时，可直接复用[双服务入口与 YAML](/docs/microservices)。给 `order-service` 增加 Sentinel 依赖和匿名导入，将下一节的 `sentinel` 配置合并到已有的 `gbl.cloud` 下。服务端已包含慢请求，调用方已处理超时与熔断错误。

## 给下游服务设置熔断规则

停止上面的单服务示例。在[治理示例](https://github.com/gblgo/examples/tree/main/microservices/governance)中，`order-service` 通过 [`@Client`](/docs/microservices) 调用 `user-service`。以下配置片段与订单服务的规则一致，保留原有 `client` 设置。

```yaml
gbl:
  cloud:
    sentinel:
      enabled: true
      inbound:
        - {method: GET, route: "/limited/{id}", qps: 1}
      outbound:
        - {service: user-service, errors: 2, window: 10s, open: 1s}
```

| 配置项 | 规则 |
| --- | --- |
| `enabled` | 默认关闭，组件在启动时装配 |
| `inbound[].method`, `route` | 大写 HTTP 方法和完整注册模板唯一，包含 `@Group` 前缀。`/limited/:id` 与 `/limited/{id}` 的规则键不同 |
| `inbound[].qps` | 每秒限额，正整数 |
| `outbound[].service` | 每个服务名一条规则，填写客户端服务名，不能含空白或斜杠 |
| `errors`, `window` | 统计窗口中的错误数阈值，正整数。最小请求数也设为该值 |
| `open` | 熔断冷却时长，结束后允许一次探测。`open`、`window` 都要使用正的整毫秒时长 |

重试共享一次逻辑调用。已发送请求的网络故障、超时和最终 5xx 会计入失败，主动取消、发送前校验失败和普通 4xx 不计入。熔断开启时客户端直接返回 `client.ErrCircuitOpen`，业务代码可以选择降级。下面的片段使用订单示例中的 `users` 和 `User`。

```go
func lookupWithFallback(id int64) (*User, error) {
    u, err := users.GetUser(id)
    if errors.Is(err, client.ErrCircuitOpen) {
        return &User{Id: id, Degraded: true}, nil
    }
    return u, err
}
```

## 复现熔断与恢复

在两个终端分别进入 `user-service` 和 `order-service`，按此顺序运行 `gbl run .`。没有链路采集器时，可在两个终端启动前设置 `GBL_OBSERVABILITY_OTEL_ENABLED=false`。连续执行以下命令。

```bash
curl -i http://127.0.0.1:9811/orders/0/user
curl -i http://127.0.0.1:9811/orders/0/user
curl -i http://127.0.0.1:9811/orders/44/user
sleep 2
curl -i http://127.0.0.1:9811/orders/45/user
```

编号 `0` 使用户服务延迟两秒，超过订单客户端的 `300ms` 超时。前两次请求返回 `504`，冷却期内第三次由业务降级为 `200` 且 `degraded` 为 `true`，最后一次探测成功后恢复正常。可用 [Prometheus](/docs/prometheus) 的 `gbl_http_blocked_total` 区分拦截和下游错误。

## 调整规则与排错

在订单服务本地开启 `gbl.cloud.nacos.config.enabled` 前，先在 `GBL_DEMO` 分组发布 `order-governance.yaml`。可使用上面的规则文档并把 `qps` 调到 `10`。之后发布有效的新规则即可热更新。列表按整体替换，清空规则用 `inbound: []` 或 `outbound: []`。无效的更新保留上一版。

始终没有 `429` 时，检查模板、请求方法和两次请求的时间间隔。一直看不到降级时，确认客户端服务名一致、失败发生在同一统计窗口内，且下一次请求在冷却结束前发出。
