# 微服务与 HTTP 客户端

GBL 支持 Nacos 配置中心、服务注册发现，以及与 Spring Cloud Alibaba 应用双向调用 HTTP 接口。只使用 GBL 核心的应用无需引入 Nacos。可直接使用已发布的模块运行[微服务示例](https://github.com/gblgo/examples/tree/main/microservices/alibaba)。

[Nacos 服务发现与配置](/docs/nacos) · [Sentinel 限流与熔断](/docs/sentinel) · [Redis 缓存](/docs/redis) · [Seata 分布式事务](/docs/seata) · [RocketMQ 消息](/docs/rocketmq) · [OpenTelemetry 追踪](/docs/opentelemetry) · [Prometheus 指标](/docs/prometheus)

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

先用静态地址跑通一次真实 HTTP 调用。新建两个子目录 `user-service` 和 `order-service`，共用根目录的一个 `go.mod`。如果两个服务是独立模块，提供方安装前两项，调用方安装核心与 Cloud Client。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
go get github.com/gblgo/cloud/client@v0.2.0
```

### 提供方 user-service

保存 `user-service/main.go`。提供方只需要 Boot 读取端口，收到请求后回显请求编号。

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
    _ "github.com/gblgo/gbl/boot"
)

type User struct {
    Id        int64  `json:"id"`
    RequestId string `json:"requestId,omitempty"`
}

// Use user number 0 for a slow response and -1 for a retryable error.
// @Get("/users/{id}")
func find(c *gbl.Context, id int64) User {
    switch id {
    case 0:
        select {
        case <-time.After(2 * time.Second):
        case <-c.Context().Done():
            return User{}
        }
    case -1:
        c.AbortWithStatusString(503, "try again")
    }
    return User{Id: id, RequestId: c.Header("X-Request-Id")}
}

func main() { gbl.Run() }
```

`user-service/application.yaml`

```yaml
gbl:
  application:
    name: user-service
  server:
    port: 9812
```

### 调用方 order-service

**这里的 `users` 和 `forwardId` 都在入口包 `main`，所以可以小写。** 即使把钩子单独放在同目录的 `hooks.go` 里，只要仍属 `package main`，也不用改名。移到业务子包时，钩子必须改为 `ForwardId`。下文「声明式调用与请求头」给出了完整的子包写法。

保存 `order-service/main.go`。接口与包级变量放在同一文件。这里通过 `client.Request` 转发指定请求头，使用普通导入。仅声明 `@Client` 且源代码没有使用 `client.` 时改为 `_ "github.com/gblgo/cloud/client"`，让 Boot 注册客户端。

```go
package main

import (
    "context"
    "errors"
    "net/http"
    "sync"

    "github.com/gblgo/cloud/client"
    "github.com/gblgo/gbl"
)

type User struct {
    Id        int64  `json:"id"`
    RequestId string `json:"requestId,omitempty"`
    Degraded  bool   `json:"degraded,omitempty"`
}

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

func lookup(id int64) (*User, error) { return users.GetUser(id) }

func result(c *gbl.Context, id int64, u *User, err error) *User {
    switch {
    case err == nil:
        return u
    case errors.Is(err, client.ErrCircuitOpen):
        return &User{Id: id, Degraded: true}
    case errors.Is(err, context.DeadlineExceeded):
        c.AbortWithStatusString(504, "user timeout")
    default:
        c.AbortWithStatusString(502, "user unavailable")
    }
    return nil
}

// @Get("/orders/{id}/user")
func order(c *gbl.Context, id int64) *User {
    u, err := lookup(id)
    return result(c, id, u, err)
}

// Wait for the worker before writing the HTTP response.
// @Get("/async/{id}")
func async(c *gbl.Context, id int64) *User {
    var wg sync.WaitGroup
    var u *User
    var err error
    wg.Go(func() { u, err = lookup(id) })
    wg.Wait()
    return result(c, id, u, err)
}

// @Get("/limited/{id}")
func limited(id int64) int64 { return id }

func main() { gbl.Run() }
```

`order-service/application.yaml`

```yaml
gbl:
  application:
    name: order-service
  server:
    port: 9811
  cloud:
    client:
      enabled: true
      timeout: 300ms
      instances:
        - name: user-service
          address: 127.0.0.1
          port: 9812
```

### 启动与验证

保存两个入口后在模块目录执行 `go mod tidy` 和 `go mod verify`。在两个终端分别进入 `user-service` 和 `order-service`，按此顺序各执行一次 `gbl run .`。在第三个终端验证。

```bash
curl -i http://127.0.0.1:9812/users/42
curl -i -H "X-Request-Id: order-a" http://127.0.0.1:9811/orders/42/user
curl -i http://127.0.0.1:9811/orders/0/user
```

第一条直连返回编号 42。第二条经过代理，应返回 `id: 42` 和 `requestId: order-a`。第三条模拟慢响应，调用方返回 504。若收到 502，先直连确认端口，再核对 `instances[].name`、`@Client` 和路由模板。

### 使用 Cloud 提供的静态发现接口

只需要在 Go 代码中查询固定实例列表时，可以单独使用 `cloud/discovery`。它与 `cloud/metadata` 同属 `github.com/gblgo/cloud` 模块，无需 Boot 或 Nacos。以下程序放在独立目录，执行 `go run .`，应打印 `127.0.0.1 9812`。声明式客户端直接使用上面的 YAML 即可。

```bash
go get github.com/gblgo/cloud/discovery@v0.2.0
```

```go
package main

import (
    "context"
    "fmt"

    "github.com/gblgo/cloud/discovery"
    "github.com/gblgo/cloud/metadata"
)

func main() {
    registry, err := discovery.NewStatic(metadata.Instance{
        Name: "user-service", Address: "127.0.0.1", Port: 9812,
    })
    if err != nil { panic(err) }
    items, err := registry.GetInstances(context.Background(), "user-service")
    if err != nil { panic(err) }
    for _, item := range items {
        fmt.Println(item.Address, item.Port)
    }
}
```

### 从静态地址切换到 Nacos

```bash
go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0
```

提供方和调用方都加入 `_ "github.com/gblgo/cloud-alibaba/nacos"`。保留各自的服务名与端口，在同一命名空间和分组启用发现，调用方保留 `client.enabled` 并移除 `user-service` 静态条目。下节展示另一项服务 `inventory-service` 的完整 Nacos 配置。

## Nacos 注册与配置中心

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

### 单独移动请求钩子

`@BeforeRequest` 只能标在签名为 `func(http.Header, *client.Request) error` 的非泛型包级函数上。全局钩子写 `@BeforeRequest`，指定服务则写 `@BeforeRequest("user-service")`，服务名须与扫描到的 `@Client` 匹配。

钩子可以和客户端分属不同文件或包。只把钩子移到 `order-service/accounts/hooks.go` 时，声明 `package accounts`，导入 `net/http` 和 `github.com/gblgo/cloud/client`，将原函数连同注解一起移过去并改名为 `ForwardId`。从 `main.go` 移除不再使用的 `net/http` 导入。原来的 `var users UserClient` 可以保持不变，CLI 会在入口包引用 `accounts.ForwardId`。

### 将客户端与钩子一起移到子包

下面是上方调用方示例的另一种组织方式。将 `User`、客户端接口、接收变量和钩子从 `main.go` 移到 `order-service/accounts/client.go`，每个声明只保留一份。

```go
package accounts

import (
    "net/http"

    "github.com/gblgo/cloud/client"
)

type User struct {
    Id        int64  `json:"id"`
    RequestId string `json:"requestId,omitempty"`
    Degraded  bool   `json:"degraded,omitempty"`
}

// @Client("user-service")
type userClient interface {
    // @Get("/users/{id}")
    GetUser(id int64) (*User, error)
}

var Users userClient

// @BeforeRequest("user-service")
func ForwardId(in http.Header, out *client.Request) error {
    if id := in.Get("X-Request-Id"); id != "" {
        out.Header.Set("X-Request-Id", id)
    }
    return nil
}
```

- `@Client` 要求一个非空、非泛型的接口，在同一文件中为它显式声明**一个**未初始化的包级变量。逐个声明接口方法，每个方法标一个 HTTP 注解。
- CLI 在 `main` 中生成代理并赋值给 `accounts.Users`。接口名 `userClient` 可以小写，`Users`、`GetUser` 和方法签名用到的本包类型 `User` 必须导出。指针、切片、映射和泛型参数中的本包类型也遵循该规则。参数名 `id` 可小写。
- 按上面的共用模块布局，在 `main.go` 中导入 `<模块路径>/order-service/accounts`，用根目录 `go.mod` 中的 `module` 值替换 `<模块路径>`。移除 `net/http`，保留用于 `client.ErrCircuitOpen` 的 `client` 导入。将原来的 `User` 定义替换为 `type User = accounts.User`，并把 `lookup` 中的调用改成 `accounts.Users.GetUser(id)`。

其他注解的可见性见[注解与导出规则](/docs/annotations)。

### 转发请求头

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
| MySQL AT | MySQL 8.0.46、Seata Server 2.6.0、Seata Go SDK v2.2.0 |

此前的数据库示例通过 SQLite 验证 Mapper、SQL 和本地事务，另用 PostgreSQL 17.7 验证独立报表库、双备轮询、回放延迟、备库离线回主、主库提升和应用重连。双服务示例验证链路、限流、熔断和指标。MySQL AT 是单独的实机联调。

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

## RocketMQ 消息队列插件

引入 `github.com/gblgo/contrib/mq/rocketmq`。先创建主题和消费组，再配置 Proxy 的 gRPC 地址。下面是同一进程收发消息的配置。仅发送时省略 `group`，仅消费时省略 `topics`。

```yaml
gbl:
  mq:
    rocketmq:
      enabled: true
      endpoint: 127.0.0.1:8081
      topics: [Orders]
      group: Stock
```

生产端用 `rocketmq.Send("Orders", order.Id, order)` 发送 JSON，第二个参数是字符串业务键。消费端直接标注普通函数。

下例的 `reserve` 位于 `main` 包。如果把 `@Consumer` 函数移到库存子包，改用导出的 `Reserve`。CLI 会从入口包注册该函数。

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

## 已发布版本与安装命令

CLI 可以在任意目录安装。其他命令在应用的 `go.mod` 所在目录执行，只选择项目需要的包。Go 自动解析依赖。例如，只用 MinIO 时执行 MinIO 那一行即可。

| 组件 | Go 命令 |
| --- | --- |
| [CLI](/docs/cli) | `go install github.com/gblgo/cli/cmd/gbl@v0.2.1` |
| [GBL 核心](/docs/getting-started) | `go get github.com/gblgo/gbl@v0.2.0` |
| [Boot](/docs/boot-overview) | `go get github.com/gblgo/gbl/boot@v0.2.0` |
| Cloud 服务发现 | `go get github.com/gblgo/cloud/discovery@v0.2.0` |
| HTTP 客户端 | `go get github.com/gblgo/cloud/client@v0.2.0` |
| [Nacos](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` |
| [Sentinel](/docs/sentinel) | `go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0` |
| [Seata](/docs/seata) | `go get github.com/gblgo/cloud-alibaba/seata@v0.2.0` |
| [Redis](/docs/redis) | `go get github.com/gblgo/contrib/cache/redis@v0.2.0` |
| [数据库](/docs/database) | `go get github.com/gblgo/contrib/database@v0.2.0` |
| [GORM](/docs/database) | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` |
| [OpenTelemetry](/docs/opentelemetry) | `go get github.com/gblgo/contrib/observability/otel@v0.2.0` |
| [Prometheus](/docs/prometheus) | `go get github.com/gblgo/contrib/observability/prometheus@v0.2.0` |
| [Zap + Lumberjack](/docs/zap) | `go get github.com/gblgo/contrib/logging/zap@v0.2.0` |
| [JWT](/docs/security) | `go get github.com/gblgo/contrib/security/jwt@v0.2.0` |
| [Casbin](/docs/security) | `go get github.com/gblgo/contrib/security/casbin@v0.2.0` |
| [Swagger UI](/docs/swagger) | `go get github.com/gblgo/contrib/swagger@v0.2.0` |
| [RocketMQ](/docs/rocketmq) | `go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0` |
| [阿里云 OSS](/docs/storage) | `go get github.com/gblgo/contrib/storage/oss@v0.3.0` |
| [MinIO](/docs/storage) | `go get github.com/gblgo/contrib/storage/minio@v0.3.0` |

新项目使用 Contrib 的 RocketMQ。现有项目可以继续使用 `github.com/gblgo/cloud-alibaba/rocketmq@v0.2.0`。OSS 和 MinIO 分别管理自己的客户端，可以同时启用。使用新版存储适配器时移除旧的公共 `storage` 导入。

## 从源码工作区切换到正式版本

1. 在应用中更新需要的导入和配置，移除指向同级框架源码的本地 `replace`。用 `go env GOWORK` 检查是否启用了工作区。在新的 PowerShell 窗口执行 `$env:GOWORK = 'off'` 可以临时禁用工作区。
2. 按上表固定 CLI 和所需模块的版本。完成业务代码导入后，执行 `go mod tidy` 和 `go mod verify`，检查并提交应用的 `go.mod`、`go.sum`。
3. 在入口目录执行 `gbl build .`，用 `go version -m` 加上生成的可执行文件路径，确认实际使用的模块版本。完整项目见[官方示例](/docs/examples)。
