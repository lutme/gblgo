# 微服务与 HTTP 客户端

工作区版支持 Nacos 配置中心、服务注册发现和 HTTP 双向调用。仅使用 GBL 核心的应用无需引入 Nacos。以下模块尚未作为一组发布，开发环境使用配套源码和本地 CLI。完整命令见[微服务示例](https://github.com/gblgo/examples/tree/main/microservices/alibaba)。

[Nacos 服务发现与配置](/docs/nacos) · [Sentinel 限流与熔断](/docs/sentinel) · [Redis 缓存](/docs/redis) · [Seata 分布式事务](/docs/seata) · [RocketMQ 消息](/docs/rocketmq) · [OpenTelemetry 追踪](/docs/opentelemetry) · [Prometheus 指标](/docs/prometheus)

## 启用组件

在应用中导入 `_ "github.com/gblgo/cloud-alibaba/nacos"`，入口保持 `func main() { gbl.Run() }`。在启动目录放置 `application.yaml`。两个开关独立，默认关闭。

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

先在 Nacos 对应分组发布配置，再用 `gbl run .` 启动。只需要发现下游时可设置 `discovery.register: false`。调用方启用 `gbl.cloud.client.enabled`，引入 Cloud Client，通过 `@Client("user-service")` 生成代理。静态地址按服务名优先，其他名称首次调用时建立共享订阅。

## 多节点部署

| 组件 | 配置与行为 |
| --- | --- |
| [Nacos](/docs/nacos) | 用 `server-addrs` 替换 `server-addr`，配置中心和注册发现共用节点列表 |
| [RocketMQ](/docs/rocketmq) | 用 `endpoints` 替换 `endpoint`，生产者和消费者连接同一集群的多个 Proxy |
| [Database 与 GORM](/docs/database) | `sources` 定义独立数据库，`replicas` 定义只读副本，事务固定在当前主库。见 [PostgreSQL 一主两备与独立报表库示例](https://github.com/gblgo/examples/tree/main/microservices/database/postgres) |
| [Seata](/docs/seata) | MySQL 和 PostgreSQL 的 AT/XA、TCC 预留与确认、Saga 状态机补偿、官方 Raft 注册中心 |

[六项故障切换演练](https://github.com/gblgo/examples/tree/main/microservices/)在同一台主机上用独立进程运行，覆盖 Nacos 配置组选主、RocketMQ Broker 切主、[MySQL 从库回退和 PostgreSQL 主库提升](/docs/database)、Seata Raft 选主和 [Redis Cluster 槽接管](/docs/redis)。切换后要核对业务响应和落库结果，单次健康探测成功不能确认业务结果。

## 声明式调用与请求头

在同一文件里声明接口和包级变量，业务函数直接调用 `users.GetUser(id)`。下面的片段假设项目已定义 `User`，并导入 `net/http` 和 `github.com/gblgo/cloud/client`。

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

`in` 是中间件执行前的只读请求头快照。把需要转发的字段写入 `out.Header`。本例只向用户服务传递请求标识。未关联入站请求的后台任务可以收到空请求头。重试时每次发送都会执行钩子，返回错误会阻止发送。

配套 CLI 支持 `go`、`wg.Go`、`errGroup.Go` 和可识别的 `pool.Submit`。通过通道只传业务编号时，工作协程无法从编号还原请求头。[数据库与事务](/docs/database)说明了异步任务的事务边界。

自定义队列使用 `@Async` 标记任务提交入口、`@Worker` 标记常驻消费函数。参见[异步任务与请求上下文](/docs/async)，包含自动识别范围、上下文隔离和可运行示例。

## 动态刷新

在 `gbl.business` 下组织业务参数。在包级使用 `github.com/gblgo/gbl/boot/config` 的 `config.Bind` 声明读取函数。一次读取关联字段可得到同一版本的数据。

```go
var quantity = config.Bind("business.quantity", func(n int) error {
    if n < 0 {
        return errors.New("negative inventory")
    }
    return nil
})
```

远程文档示例为 `gbl: {business: {quantity: 42}}`。首次拉取失败或校验不通过会阻止启动。运行期间更新失败时沿用上一个有效版本。启动参数和环境变量的优先级高于远程配置。服务名、端口、证书和组件启用状态随进程启动确定。

## 本地联调版本

| 项目 | 实测组合 |
| --- | --- |
| GBL、Boot、Cloud、Client、Nacos 适配器、CLI | 同一工作区的开发版，Go 1.27.5，Windows amd64 |
| Nacos 服务端与 Go SDK | 3.2.4 与 v2.3.6 |
| Spring Boot / Spring Cloud / Spring Cloud Alibaba | 4.0.0 / 2025.1.0 / 2025.1.0.0 |
| Java / Nacos Java Client | JDK 17 / 3.1.1 |

双方使用相同的命名空间、分组和服务名，按 HTTP 与 JSON 交互。双向实测覆盖请求头转发、200 正常响应、422 业务错误和 504 超时。

## 服务治理与观测

在请求协程里，`users.GetUser(id)` 自动继承当前请求的取消信号和截止时间。显式传入的 `context.Context` 优先。CLI 支持的异步任务保留追踪父节点和可选请求头快照，默认使用客户端超时。

按需匿名导入 `github.com/gblgo/cloud-alibaba/sentinel`、`github.com/gblgo/contrib/observability/otel`、`github.com/gblgo/contrib/observability/prometheus`。保持 `gbl.Run()` 入口，并将需要的配置合并到原有 YAML 中。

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

- Sentinel 按路由模板限流，超限返回 429。出站熔断时可通过 `errors.Is(err, client.ErrCircuitOpen)` 返回业务兜底数据。已启用的规则可通过 Nacos 动态刷新，校验失败保留旧值。
- 客户端默认只尝试一次。配置 `gbl.cloud.client.retry.max-attempts` 可将总尝试次数设为 1 至 5。仅无请求体的 GET、HEAD、OPTIONS 在部分网络错误或 502、503、504 时允许重试。服务发现、重试和等待共享超时预算。
- OpenTelemetry 通过 W3C Trace Context 传播追踪信息，使用 OTLP/HTTP 导出。Prometheus 通过独立的 `/metrics` 地址抓取指标。路由使用模板，避免把用户编号写入标签。

[双服务验收示例](https://github.com/gblgo/examples/tree/main/microservices/governance) 使用 Sentinel Go v1.0.4、OpenTelemetry Go v1.48.0 和 Prometheus client_golang v1.25.0。

## RocketMQ 消息队列

引入 `github.com/gblgo/cloud-alibaba/rocketmq`。先创建主题和消费组，再配置 Proxy 的 gRPC 地址。下面是同一进程收发消息的配置。仅发送时省略 `group`，仅消费时省略 `topics`。

```yaml
gbl:
  cloud:
    rocketmq:
      enabled: true
      endpoint: 127.0.0.1:8081
      topics: [Orders]
      group: Stock
```

生产端用 `rocketmq.Send("Orders", order.Id, order)` 发送 JSON，第二个参数是字符串业务键。消费端直接标注普通函数。

```go
// @Consumer("Orders")
func reserve(order Order) error {
    return reserveOnce(order.Id)
}
```

处理函数成功返回后确认消息。解码失败、处理出错、panic 或超时均不确认。Broker 可能重复投递，业务侧应使用订单号等稳定键防止重复扣减。可在处理函数首参添加 `context.Context`，用 `rocketmq.FromContext(ctx)` 读取投递次数等信息。参见[失败重投和重启去重示例](https://github.com/gblgo/examples/tree/main/microservices/rocketmq)。

## Redis 缓存

引入 `github.com/gblgo/contrib/cache/redis`，开启 `gbl.cache.redis.enabled`。通过 `mode` 选择单机、哨兵或集群。固定主从、哨兵和集群都可开启 `read-from-replicas`。普通读取用 `redis.Get`，写后立即读用 `redis.GetPrimary`，写入和删除用 `redis.Set` 和 `redis.Del`。详见 [Redis 配置与读写路由](/docs/redis)和[官方示例](https://github.com/gblgo/examples/tree/main/microservices/redis)。

## 其他集成

按需引入的扩展模块另见 [Zap 日志](/docs/zap)、[JWT 与 Casbin](/docs/security)、[OSS 与 MinIO](/docs/storage)、[Swagger UI](/docs/swagger)及[官方示例](/docs/examples)。 使用 [IDE 双服务示例](/docs/ide)可以在本机验证声明式调用。

## 从工作区切换到独立模块

| 本地验收对象 | 版本 |
| --- | --- |
| GBL、Boot、Cloud、Client、4 个 Alibaba 适配器和 11 个 Contrib 模块 | `v0.2.0` |
| CLI | `v0.2.0` |
| MySQL AT | MySQL 8.0.46、Seata Server 2.6.0、Seata Go SDK v2.2.0 |

`v0.2.0` 是[计划发布的版本](https://github.com/gblgo/examples/tree/main/microservices#planned-module-tags)，目前尚未发布。11 个示例引用的 GBL 模块均已统一到该版本。发布前请按[官方示例的工作区说明](https://github.com/gblgo/examples/tree/main/microservices#run-from-sibling-checkouts)使用配套源码。

31 个模块均已通过独立构建和 `go mod verify`，使用 `GOWORK=off`、隔离缓存和本机文件模块源，没有本地 `replace`。发布后仍需从公开模块源验证安装。

此前的数据库示例通过 SQLite 验证 Mapper、SQL 和本地事务，另用 PostgreSQL 17.7 验证独立报表库、双备轮询、回放延迟、备库离线回主、主库提升和应用重连。双服务示例验证链路、限流、熔断和指标。MySQL AT 是单独的实机联调。

1. 开发时使用配套源码和工作区根目录的 `go.work`。运行 `go env GOWORK` 确认选中了该文件。普通 Web 项目只引入核心即可。
2. 版本发布后，在独立应用中固定需要的模块和 CLI 版本。先移除应用中指向同级源码的 `replace`，再关闭工作区并执行 `go mod tidy` 和 `go mod verify`。检查并提交应用的 `go.mod`、`go.sum`。
3. 运行 `gbl test ./...`、`gbl build .`，通过 `go version -m` 确认二进制里记录的模块版本。迁移无需改变 `gbl.Run()` 入口或业务函数参数。
