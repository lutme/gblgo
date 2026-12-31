# RocketMQ 消息发送与消费

订单服务提交消息后，库存服务可能还没处理它。先用一个进程验证发送、接收和确认，再运行双服务示例检查重复投递。

## 使用 Contrib 插件

RocketMQ 已迁入 [Contrib](https://github.com/gblgo/contrib/tree/main/mq/rocketmq)。单体应用只需 GBL、Boot 和 RocketMQ 插件即可收发消息，无需注册中心或 Cloud 客户端。

| 配置项 | 原 Cloud Alibaba 适配器 | Contrib 插件 |
| --- | --- | --- |
| Go 导入路径 | `github.com/gblgo/cloud-alibaba/rocketmq` | `github.com/gblgo/contrib/mq/rocketmq` |
| YAML 配置段 | `gbl.cloud.rocketmq` | `gbl.mq.rocketmq` |
| 单个 Proxy 地址覆盖 | `GBL_CLOUD_ROCKETMQ_ENDPOINT` | `GBL_MQ_ROCKETMQ_ENDPOINT` |
| 仓库标签 | `rocketmq/v0.2.0` | `mq/rocketmq/v0.2.0` |

已有项目可以继续用旧版。迁移时同时更新导入路径、所有环境的 YAML、命令行参数和环境变量，保持原有主题与消费组。每个应用只选择一个适配器。如果只有 CLI 生成的订阅代码需要这个包，请保留匿名导入，避免 `go mod tidy` 移除依赖。

在应用模块目录安装 CLI `v0.2.1` 和 Contrib RocketMQ `v0.2.0`。新目录先执行 `go mod init example.com/orders`，已有 `go.mod` 的项目直接执行下列命令。CLI `v0.2.0` 会生成旧版订阅代码，请用 `gbl -v` 确认已升级。

```sh
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0
```

启动时，适配器通过 GBL 记录生产者和消费者是否启用以及订阅数量。SDK 和服务端沿用各自的日志设置。

## 先跑通一条消息

准备 RocketMQ 5.x 和可访问的 Proxy gRPC 端口。为本例单独创建普通主题 `GuideOrders` 及消费组 `GuideStock`。在刚才的应用目录中创建 `application.yaml`。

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

下面的 `main.go` 将订单编号用作消息键。消费者只记录投递信息，方便观察各次尝试。

**把消费者移到子包时要导出函数。** 示例中的 `consume` 和 `publish` 在 `main` 中可以小写。若分别移到业务子包，`@Consumer` 函数改成 `Consume`，`@Post` 函数改成 `Publish`。两者都必须是有函数体的非泛型包级函数。消息类型只在消费包内部使用时可小写，参与 JSON 解码的字段如 `Id` 仍需导出。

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

保存 `main.go` 并确认它已导入适配器。仅当本地测试 Proxy 使用明文连接时，在启动前设置以下进程环境变量。

```powershell
[Environment]::SetEnvironmentVariable('rocketmq.client.enableSsl','false','Process')
```

在 `main.go` 所在目录整理并校验依赖，然后启动服务。

```sh
go mod tidy
go mod verify
gbl run .
```

在另一个终端执行请求。HTTP 返回 `published` 表示发送已确认，消费进度通过 `order received` 日志查看。

```bash
curl -i -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:9821/orders/87
```

## 生产与消费 API

| 接口 | 用法 |
| --- | --- |
| `rocketmq.Send(topic, key, value)` | 使用当前请求上下文，值必须能编码为 JSON。消息键非空且不能包含空白 |
| `rocketmq.SendContext(ctx, topic, key, value)` | 显式传递上下文。调用方截止时间和组件超时中较早者生效 |
| `@Consumer("GuideOrders")` | 支持普通包函数 `func(T) error` 和 `func(context.Context, T) error`。由 CLI 生成订阅 |
| `rocketmq.FromContext(ctx)` | 返回 `(Metadata, bool)`。投递上下文包含 `Id`、`Topic`、`Keys`、`Attempt` |
| `Subscribe`, `SubscribeContext` | 也可在 `gbl.Run()` 前手工注册。对上例去掉 `@Consumer` 后调用 `rocketmq.SubscribeContext("GuideOrders", consume)`。无上下文的函数使用 `Subscribe` |

同一主题只能注册一次。纯消费者若不直接使用包内符号，保留适配器的匿名导入。

## 多个 RocketMQ Proxy

`endpoints` 填写同一集群中互不重复的 Proxy gRPC 地址。单入口仍可用 `endpoint`，两者互斥。下面是生产者配置，消费端使用同一组地址，保留消费组和 `@Consumer` 声明。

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

适配器把列表交给一个 SDK 客户端处理每种角色的连接和重连。每条消息只提交一次，切换期间可能短暂报错或延迟投递。发送超时后先核对业务结果，重试要沿用业务键，消费端按业务键去重。GBL 记录适配器启动、接收和投递告警，SDK 内部日志保留原有行为。

在[订单和库存示例](https://github.com/gblgo/examples/tree/main/microservices/rocketmq)两个目录分别执行 `gbl run . --gbl.profiles.active=cluster`。停掉一个 Proxy 后，发送另一个订单，确认 `/stock` 最终只扣减一次。

### 验证 Broker 切主

由 [RocketMQ Controller](https://rocketmq.apache.org/docs/deploymentOperations/03autofailover/) 管理 Broker 角色，GBL 只配置 Proxy 地址。[订单与库存示例](https://github.com/gblgo/examples/tree/main/microservices/rocketmq)实测使用 RocketMQ 5.5.1、两个 Proxy 和同组的三个同步 Broker。单个 Controller 与 NameServer 同进程，验收期间保持在线。

暂停消费者，确认订单 88 发布成功后停止主 Broker。用 `getSyncStateSet` 核对新主地址和递增的任期。消费者复用原库存文件启动后处理了 88。订单 89 再发布两次，最终共发布四次、三个唯一订单、库存 997。重复消息的 `Stock event processed` 日志显示 `applied=false`。本地账本只覆盖单实例消费者。

## 配置参考

以下键位于 `gbl.mq.rocketmq` 下。启动时至少声明一个发送主题或一个消费者。

| 键 | 默认值与约束 |
| --- | --- |
| `enabled`、`endpoint`、`endpoints` | 默认关闭。开启时提供一个 Proxy 的 `host:port` 或一组 Proxy 地址，二选一 |
| `topics` | 允许发送的主题列表，禁止重复。只消费时省略 |
| `group` | 有消费者时必填，一个进程共用一个消费组。只发送时省略 |
| `namespace` | 可选，默认空 |
| `access-key`, `secret-key` | 同时设置或同时省略。支持 `GBL_MQ_ROCKETMQ_ACCESS_KEY` 和 `GBL_MQ_ROCKETMQ_SECRET_KEY` |
| `workers` | 默认 `1`，范围 `1–128`。每个工作协程一次处理一条消息 |
| `timeout` | 默认 `5s`，必须为正。用于启动等待、发送和确认 |
| `handler-timeout` | 默认 `15s`，消费处理时限。处理函数应响应上下文取消 |
| `invisible-duration` | 默认 `30s`，范围 `10s–12h`。必须严格大于 `handler-timeout + timeout` |

## 重投、去重与排错

解码成功、处理函数按时返回 `nil` 后才会确认消息。处理失败、超时、panic 或确认丢失，都可能导致重复投递。发送超时也不能证明消息未送达。保持业务键稳定，将去重记录和库存变更放在同一个本地事务中。多副本需要共享存储和唯一约束。生产端数据库写入与发消息仍是两个操作。

停止单进程示例。按[订单与库存示例](https://github.com/gblgo/examples/tree/main/microservices/rocketmq)创建 `GBL_Orders` 与 `GBL_Stock`。在空的演示库存上设置 `GBL_BUSINESS_FAIL_AFTER_COMMIT=true` 启动 `stock-service`，再启动 `order-service`。重复前面的下单请求，再访问 `http://127.0.0.1:9822/stock`。等到重投完成，`redeliveries` 增长，`available` 只从 `1000` 减到 `999`。

- `ErrTopic` 表示主题不在发送列表，`ErrUnavailable` 表示生产者尚未就绪、未启用或已关闭。
- `group has no consumers` 时，检查是否使用 GBL CLI 构建、注解是否在扫描范围内，以及纯生产者是否误填了 `group`。
