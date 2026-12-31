# Seata 分布式事务

订单写入和库存扣减发生在两个 MySQL 数据库。库存不足时，需要撤销同一次全局事务中的订单写入。下面用[双服务示例](https://github.com/gblgo/examples/tree/main/microservices/seata)验证提交、回滚和重复订单，再把注解写法换成手动控制的事务。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/seata@v0.2.0
```

先用一个独立服务验证协调器（TC）连接，再添加数据库与下游调用。四种事务模式都使用同一个适配器。以下探测需要运行中的 Seata Server，不需要数据库或注册中心。

### 验证全局事务入口

将以下三个文件放到进程工作目录。`main.go` 使用普通导入调用 `seata.Global`。仅用注解时保留 `_ "github.com/gblgo/cloud-alibaba/seata"`。

```go
package main

import (
    "errors"

    "github.com/gblgo/cloud-alibaba/seata"
    "github.com/gblgo/gbl"
)

// @Post("/tx/check")
func check(c *gbl.Context) string {
    err := seata.Global("check-coordinator", func() error {
        if seata.XId() == "" {
            return errors.New("missing XID")
        }
        return nil
    })
    if err != nil {
        c.AbortWithStatusString(503, "transaction unavailable")
        return ""
    }
    return "ok"
}

func main() { gbl.Run() }
```

`application.yaml`

```yaml
gbl:
  application:
    name: tx-check
  server:
    port: 9830
  cloud:
    seata:
      enabled: true
      mode: at
      config: seata.yaml
      timeout: 15s
```

`seata.yaml` 由官方 SDK 读取。将 `127.0.0.1:8091` 替换为 TC 事务端口，确保事务组和集群映射与部署匹配。

```yaml
seata:
  application-id: tx-check
  tx-service-group: gbl_tx_group
  registry:
    type: file
  service:
    vgroup-mapping:
      gbl_tx_group: default
    grouplist:
      default: "127.0.0.1:8091"
  transport:
    protocol: seata
```

```bash
go mod tidy
go mod verify
gbl run .
```

从另一终端执行 `curl -i -X POST http://127.0.0.1:9830/tx/check`。预期 `200` 和 `ok`。这只验证能开启和结束空全局事务，数据库回滚要按文末的双服务流程验证。启动失败检查工作目录、SDK 配置和 TC 地址。仅在隔离测试环境使用探测接口。

### 给实际参与方添加依赖

每个参与服务都要安装 Seata。下面按实际业务选择附加依赖，不必全部引入。

| 场景 | 执行命令 | 在入口或业务文件中加入 |
| --- | --- | --- |
| 声明式调用方 | `go get github.com/gblgo/cloud/client@v0.2.0` | `_ "github.com/gblgo/cloud/client"`，使用 `client.Request` 时改为普通导入 |
| 共享连接池 | `go get github.com/gblgo/contrib/database@v0.2.0` | `_ "github.com/gblgo/contrib/database"` |
| GORM / Mapper | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm"` |
| MySQL | `go get github.com/gblgo/contrib/orm/gorm/mysql@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm/mysql"` |
| PostgreSQL | `go get github.com/gblgo/contrib/orm/gorm/postgres@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm/postgres"` |

下方共享 GORM 示例开启 `gbl.datasource.enabled` 与 `gbl.orm.gorm.enabled`，只选对应的方言。独立 `seata.Branch` 使用 `database/sql` 和适配器自己的 DSN。纯 TCC 和 Saga 按模式提供业务动作或状态机，无需为注解额外安装 GORM。入口和依赖变化后重新整理、构建两个服务。

## 选择事务模式

`gbl.cloud.seata.mode` 默认为 `at`。保留 `enabled: true` 和 `config: seata.yaml`，在启动前选择模式。每次变更后重启服务。

| 模式 | 使用场景 | 接入方式 |
| --- | --- | --- |
| `at` | 可通过 SQL 前后镜像撤销的短事务 | MySQL 用 `mysql`，PostgreSQL 用 `pgx`，每个参与库都需要 `undo_log` |
| `xa` | 数据库支持预备事务，能接受二阶段结束前持有锁 | 同样使用 `mysql` 或 `pgx`，无需 `undo_log` |
| `tcc` | 预留、确认和释放由业务定义 | `@TCC` 注册操作，`seata.Try` 在全局事务中执行预留 |
| `saga` | 跨步骤的长事务，每一步独立提交 | 官方 JSON 状态机编排服务与补偿操作 |

### PostgreSQL AT 与 XA

```yaml
gbl:
  datasource:
    enabled: true
    driver: pgx
    dsn: ""
  cloud:
    seata:
      enabled: true
      config: seata.yaml
      mode: at
```

通过 `GBL_DATASOURCE_DSN` 注入连接串。GORM 应导入 `_ "github.com/gblgo/contrib/orm/gorm/postgres"`。只有默认主库使用 SDK 的 AT/XA 驱动。独立使用 `seata.Branch` 时，关闭共享数据源，在 `cloud.seata` 下配置 `postgres-dsn` 或 `mysql-dsn`，二者只能选一个。

- PostgreSQL AT 使用 [undo_log-postgres.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log-postgres.sql)。Seata Go v2.2.0 的 AT 解析器会拒绝部分带双引号标识符的 GORM SQL。示例使用参数化 `@Insert` 和 `@Update`，表名和列名为简单小写标识符。原生 PostgreSQL SQL 使用 `$1`、`$2` 占位符。遇到不支持的 SQL 时返回错误，避免绕开事务代理。
- 两个服务都改为 `mode: xa` 即可使用 XA。PostgreSQL 需要启用 `max_prepared_transactions` 并为并发预备事务预留容量。MySQL 使用支持 XA 的 InnoDB。全局结果不明确时核对协调器、`pg_prepared_xacts` 或 `XA RECOVER`，不要直接重发订单。

示例设置 `gbl.server.write-timeout: 45s`，为 SDK 等待协调器应答和重试留出时间。HTTP 断开或事务结果未确认时，先核对原订单和 TC 状态，避免重复扣款。

### TCC 预留与确认

**结构体可以小写，三个回调方法必须导出。** 在 `main` 和业务子包中，`@TCC` 都要求动作类型实现 `seata.TCCAction`。方法名必须是 `Prepare`、`Commit` 和 `Rollback`。即使签名完全相同，`prepare` 也无法实现 `Prepare`，构建时会报 `missing method Prepare`。

在非泛型结构体上声明 `// @TCC("inventory.reserve")`。使用 GBL CLI 构建时会生成 `seata.RegisterTCC("inventory.reserve", new(inventory))`。需要注入依赖时，可在启动前自行调用注册函数。两种注册方式选一种，动作名必须唯一。CLI 会自动导入仅声明 TCC 动作的启动包子包，支持包内私有结构体。

```go
type reservation struct {
    OrderId string `tccParam:"orderId"`
}

// @GlobalTransactional
func reserve(id string) error {
    return seata.Try("inventory.reserve", reservation{OrderId: id})
}
```

[完整 TCC 示例](https://github.com/gblgo/examples/tree/main/microservices/seata/tcc-service)实现 `Prepare(context.Context, any) (bool, error)`，以及 `Commit` 和 `Rollback`，后二者的第二个参数是 `*seata.BusinessActionContext`。三个方法分别对应 Try、Confirm 和 Cancel。准备阶段用 `seata.CurrentAction(ctx)` 读取分支信息，二阶段通过 `ActionContext["orderId"]` 读取带标签的字段。返回 `false` 或错误会报告失败。回调可能重试或在其他进程中执行，生产环境用持久化分支记录保证幂等，处理空回滚和悬挂。普通数据库写入由业务负责提交和补偿。

### Saga 状态机与补偿

```yaml
gbl:
  cloud:
    seata:
      enabled: true
      config: seata.yaml
      mode: saga
      saga-resources: [checkout.json]
```

在 `gbl.Run()` 前用 `seata.RegisterSagaService("checkout", receiver)` 绑定本地服务。以 `seata.StartSaga("Checkout", "", orderId, map[string]any{"orderId": orderId})` 启动流程，第二个参数留空时使用 SDK 默认租户。Saga 独立启动，不嵌套在 `@GlobalTransactional` 内。只加载可信的状态机文件，避免在定义和步骤参数中放入密钥。

[结算状态机](https://github.com/gblgo/examples/tree/main/microservices/seata/saga-service)先预留库存。支付失败时，`Catch` 转入 `CompensationTrigger` 并调用 `Release`。检查返回的错误和非空实例的 `Status()`、`CompensationStatus()`。实测 v2.2.0 默认内存模式在释放成功后仍可能报告 `UN/FA`。GBL 保留 SDK 原始状态，示例核对库存记录后才报告已释放。

默认状态存储不支持重启恢复。可用 `saga-config` 指向官方引擎配置，按 SDK 要求初始化状态表并启用持久化。只有能重新加载实例时，才使用 `seata.ForwardSaga(instanceId, params)` 或 `seata.CompensateSaga(instanceId, params)`。上线前单独验证持久化、重启恢复和幂等性。

#### 持久化 Saga 与 TC 应答

在 [Saga 示例](https://github.com/gblgo/examples/tree/main/microservices/seata/saga-service)中，`persistent` 配置使用独立 MySQL 库。执行 `schema-mysql.sql`，复制 `saga-store.yaml.example` 到受保护的位置，填写 `store_dsn`，将 `GBL_CLOUD_SEATA_SAGA_CONFIG` 指向副本，再运行 `gbl run . --gbl.profiles.active=persistent`。使用 SDK 的 `transport.protocol: seata`，启用 `store_enabled`、`tc_enabled` 和 `saga_branch_register_enable`，状态机根节点设置 `"Persist": true`。避免工作目录中额外的 `config.yaml` 覆盖 SDK 设置。

Seata Go v2.2.0 的高层 `GlobalReport` 尚未实现。适配器通过官方事务模板扩展点，使用 SDK 的 `GlobalReportRequest`、编解码器和现有 Getty 连接报告结果。未收到成功应答时检查 `errors.Is(err, seata.ErrOutcome)`，核对 TC 与业务记录。持久化示例在 JSON 中显式声明 `Catch → Release → Rejected`，支付被拒时流程为 `FA`，释放步骤为 `SU`。这是为了避免此版本 `CompensationTrigger` 的状态误判和 TC 重试。状态机历史入库，示例库存仍是进程内数据。

## 准备两个服务

1. 按[官方示例](/docs/examples)下载仓库并在 `examples/microservices/seata` 准备依赖。启动 Seata Server 和 MySQL 8。为订单、库存各建一个空的测试数据库，各自执行 [undo_log.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log.sql)，再分别执行 [订单表脚本](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/schema.sql) 和 [库存表脚本](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/schema.sql)。初始库存为 10。
2. 在两个终端分别设置各自数据库的 `GBL_DATASOURCE_DSN`。两边的 `GBL_BUSINESS_BRANCH_TOKEN` 使用同一串至少 24 个字符的随机值。示例使用明文 HTTP，仅在隔离环境中运行。使用专用测试账号，保护客户端和协调器日志，SDK 资源标识可能包含数据库凭据。
3. 检查两端的 `seata.yaml`。以下是订单服务的 SDK 文件。库存服务使用 `application-id: stock-service`，事务组与协调器地址保持一致。

```yaml
seata:
  application-id: order-service
  tx-service-group: gbl_tx_group
  registry:
    type: file
  service:
    vgroup-mapping:
      gbl_tx_group: default
    grouplist:
      default: "127.0.0.1:8091"
  transport:
    protocol: seata
```

## Seata Raft 三节点高可用

按[官方 Raft 部署指南](https://seata.apache.org/zh-cn/docs/ops/deploy-server-raft/)部署三个同组的 Seata Server。[订单和库存服务](https://github.com/gblgo/examples/tree/main/microservices/seata)各自使用一份 `seata-cluster.yaml`，保留不同的 `application-id`，将事务组映射到同一个 Raft 组。通过 `gbl.cloud.seata.config` 指向对应文件。

Seata Go v2.2.0 的 `registry.raft.server-addr` 使用英文逗号分隔 TC 元数据地址。Seata Server 2.6.0 默认可使用事务端口访问元数据，Raft 节点之间的通信端口只配置在服务端。`registry.naming-server` 指向获取元数据令牌的登录服务。请通过受保护的配置文件注入用户名和密码，避免将真实凭据提交到仓库。

```yaml
seata:
  application-id: order-service
  tx-service-group: gbl_tx_group
  registry:
    type: raft
    raft:
      server-addr: "127.0.0.1:8091,127.0.0.1:8092,127.0.0.1:8093"
    naming-server:
      server-addr: "127.0.0.1:8081"
      username: ""
      password: ""
  service:
    vgroup-mapping:
      gbl_tx_group: default
  transport:
    protocol: seata
```

两个服务分别执行 `gbl run . --gbl.profiles.active=cluster`。发现节点和更新连接由 SDK 负责。SDK 通知主节点变更后，GBL 调用其资源管理器接口，在新主节点登记已缓存的 AT、XA、TCC 和 Saga 资源。等两个服务都记录登记成功日志后再发起新订单。全局事务和受信任的 XID 分支固定使用默认 MySQL 或 PostgreSQL 主库。

Boot 就绪检查反映 SDK 元数据和资源登记状态，无法据此判断集群是否仍有多数节点，或中断的订单是否提交。结果不明确时先核账，避免重复下单。单 TC 的 `file` 模式仍然可用。由于此版本 SDK 可能将二阶段应答发到错误节点，分支参与方配置多个静态 TC 时会拒绝启动。

### 验证各事务模式在选主后恢复

**启动客户端前**，确认三个 TC 返回相同的任期、主节点和完整的元数据地址集合。冷启动时可能先看到主节点，再看到跟随节点。实测在成员未报齐时过早停主，Seata Go v2.2.0 仅缓存了旧主地址，持续向失效地址查询。[本地 PowerShell 检查脚本](https://github.com/gblgo/examples/blob/main/microservices/seata/verify-raft.ps1) 通过官方元数据接口核对这些条件。远程部署请通过已认证的管理平面进行相同检查。

通过 `GBL_CLOUD_SEATA_CONFIG` 指向[各示例服务](https://github.com/gblgo/examples/tree/main/microservices/seata)独立保管的 Raft 配置，保留 PostgreSQL AT、PostgreSQL XA、MySQL XA 或持久化 Saga 的运行配置。TCC 无需额外运行配置。每个资源管理器都出现 `Branch resources registered after a Raft leader change` 后，再发新请求。

三个 Seata 2.6.0 协调器与 NamingServer、Seata Go v2.2.0 联调时，原主节点先恢复为跟随节点，再停掉新主节点。连续两次切主，8 个业务进程均未重启，每次都完成重新登记。PostgreSQL AT 和两组 XA 各保留订单 1、3、5，库存为 4。AT 两库撤销日志均清空。两组 XA 随后各连续回滚订单 7 至 10，再成功提交订单 11，库存为 3。`XA RECOVER` 和 `pg_prepared_xacts` 均无遗留预备事务。另将库存服务切换为独立连接池，使用 `seata.Branch` 在两种数据库上复验，连续回滚和后续提交也均通过。

Seata Go v2.2.0 复用 XA 连接时可能保留上一次的回滚标记。MySQL 实测连续回滚后分支仍为 `ACTIVE`，下一笔订单返回 503。配置 `mode: xa` 时，GBL 在连接归还时关闭它，范围仅限共享数据源的默认主库或 Seata 独立连接池。此策略覆盖该池的空闲连接数和连接寿命设置，增加建连开销。最大连接数仍生效，已借出的事务连接不会被中断。读库、命名数据源和其他模式保留原池配置。

TCC 奇数订单确认、偶数订单取消。持久化 Saga 成功支付或在拒付后释放库存。此次释放成功后补偿状态列仍为 NULL，需同时核对 `Saga release` 和 `Saga report acknowledged by TC`。首轮演练在切主前后分别发起新请求。

### 事务执行中途切主

使用三个 Seata 2.6.0 协调器和 Seata Go v2.2.0，在 MySQL 和 PostgreSQL 的 AT、XA 两个分支都已完成第一阶段后停掉主节点。四组请求均返回 503，当时结果未确定，事后核对全部回滚。第二轮在全局决策前停掉订单与库存服务，再停主切换。重启前每组仍有两个待处理分支，重启后 AT 的两库撤销日志清空，`XA RECOVER` 和 `pg_prepared_xacts` 均无遗留，后续提交和回滚正常。

Seata Go 冷启动可能选中已停机的元数据地址。已确认一个节点停机时，先按[示例](https://github.com/gblgo/examples/tree/main/microservices/seata)核对两个存活端点，临时将返回的 `server-addr` 写入客户端私有配置副本。服务端仍保留全部三个成员。待三个节点的元数据一致，再恢复完整的客户端地址列表。重试前核对原订单和两库结果。

### TCC 和 Saga 进程重启

[TCC 和 Saga 示例](https://github.com/gblgo/examples/tree/main/microservices/seata)的业务预留保存在内存中。本次另用 MySQL 持久化业务预留，并启用 SDK 的 MySQL 状态存储。重启后，TCC 收到取消回调并释放原预留。通过 `ForwardSaga` 重新加载已完成的 Saga 后仍只有两条步骤记录，未重复执行示例支付。

**Seata Go v2.2.0 的中断补偿验收未通过。** 在 `Reserve` 成功、`Pay` 执行中时停掉进程，重启后等待 60 秒再显式补偿，SDK 仍提示其他执行者正在恢复，拒绝补偿。状态机仍为 `RU`，预留仍处于占用状态。应先核对支付渠道、业务预留、状态机历史和 TC 决策。不要仅因请求失败而重发支付，也不要手工清除恢复锁。

## 启动配置与参与方

订单服务的 `application.yaml` 如下。`participants` 里的名称要和 `@Client("stock-service")` 对应。

```yaml
gbl:
  application:
    name: order-service
  server:
    port: 9831
  business:
    branch-token: ""
  datasource:
    enabled: true
    driver: mysql
    dsn: ""
    max-open-conns: 10
    max-idle-conns: 3
  orm:
    gorm:
      enabled: true
  cloud:
    seata:
      enabled: true
      config: seata.yaml
      timeout: 15s
      participants: [stock-service]
    client:
      enabled: true
      timeout: 3s
      instances:
        - name: stock-service
          address: 127.0.0.1
          port: 9832
```

[库存服务配置](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/application.yaml)使用端口 `9832` 和 `accept-xid: true`。保留库存服务原有的身份校验。`TX_XID` 仅用于关联事务，不能证明调用方身份。

| `gbl.cloud.seata` 下的键 | 默认值与限制 |
| --- | --- |
| `enabled`, `config` | 默认关闭。启用时需指定非空 SDK 文件，路径相对于工作目录 |
| `timeout` | 默认 `30s`，范围 `1s` 至 `2147483647ms`。请求取消和更早的截止时间仍约束业务回调 |
| `participants` | 默认空列表。只向列出的下游服务自动传递 `TX_XID` |
| `accept-xid` | 默认 `false`。仅在受信任的内部参与方启用 |
| `mode` | `at`（默认）、`xa`、`tcc` 或 `saga` |
| `mysql-dsn`、`postgres-dsn` | 独立 AT/XA 连接池。与共享数据源互斥，纯协调服务可以省略 |
| `saga-resources`、`saga-config` | Saga 必填的 JSON 文件列表和可选的官方引擎配置路径 |

下面以 MySQL AT 为例。Boot 根据模式选择驱动，[GORM 和 Mapper](/docs/database) 与 `seata.DB()` 复用共享连接池。独立创建的 ORM 连接、已发送的消息和外部 HTTP 副作用不受 AT 自动回滚保护。

## 声明式事务

`@GlobalTransactional` 和 `@Transactional` 都在原包内包装函数。下例的 `placeOrder` 即使移到子包也可以小写。两种注解不能同时标在一个函数上。使用有函数体的非泛型包级函数，不能标在接收器方法上。每个参数都要具名且不能用 `_`，如有 `error` 返回值则放在最后。跨包直接调用时导出函数。

[订单处理器](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/main.go)在最外层开启全局事务。`insertOrder` 在 `@Transactional` 中调用参数化 `@Insert`，`stock` 是声明式客户端。库存服务在 `@Transactional` 中扣减库存，影响行数为零时返回业务错误。发起方必须把错误返回给事务边界。

```go
// @GlobalTransactional(timeout="15s")
func placeOrder(id int64, quantity int) error {
	if err := insertOrder(id, quantity); err != nil {
		return err
	}
	return stock.Deduct(quantity)
}
```

## 编程式事务

在订单示例里添加 `database/sql` 导入，用下列函数替换上面的 `placeOrder` 和它的注解。保留原有的 `stock` 客户端、服务鉴权和 HTTP 处理器。两种写法选择其一。

```go
func placeOrder(id int64, quantity int) error {
    return seata.Global("place-order", func() error {
        if err := seata.Branch(func(tx *sql.Tx) error {
            _, err := tx.Exec(
                "INSERT INTO purchase_order (id, quantity) VALUES (?, ?)",
                id, quantity,
            )
            return err
        }); err != nil {
            return err
        }
        return stock.Deduct(quantity)
    })
}
```

| API | 行为 |
| --- | --- |
| `seata.Global(name, fn)` | 按配置超时启动或加入当前全局事务。回调失败时返回错误，panic 也转换成错误 |
| `seata.GlobalTransactional(name, timeout, fn)` | 注解使用的入口。零超时沿用配置。遇到 panic 会在处理回滚后再次抛出 |
| `seata.Branch(fn)` | 在当前全局事务里开启一个AT/XA 分支。回调成功且上下文有效时 AT 本地提交，XA 预备分支，全局结果由协调器决定 |
| `seata.XId()` | 返回当前全局事务标识，事务外返回空字符串 |
| `seata.DB()` | 返回 `(*sql.DB, error)`。连接池由 Boot 关闭 |

先开启全局事务再执行本地事务。不要在本地事务内创建新的全局事务或第二个 SQL 分支。同步调用会传递事务上下文，[异步任务](/docs/async)不继承它。

## 验证提交和回滚

先在 `stock-service`，再在 `order-service` 中运行 `gbl run .`。在数据库初始状态下按顺序发送三次请求。

```bash
curl -i -X POST http://127.0.0.1:9831/orders/1/2
curl -i -X POST http://127.0.0.1:9831/orders/2/9
curl -i -X POST http://127.0.0.1:9831/orders/1/2
```

预期分别返回 `200`、`409`（库存不足）、`409`（重复订单）。等待第二阶段结束后，订单库只保留订单 1，库存为 8。需要同时验证注册和动态配置时，参见 [Nacos 与 Seata 示例](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos)。

- `ErrMissingXId` 表示缺少全局事务。检查两端的参与方配置、调用是否同步以及 `seata.XId()` 的返回值。
- `ErrUnavailable` 表示组件没有运行。`ErrNoDataSource` 表示没有可用的 AT/XA 数据源。
- `errors.Is(err, seata.ErrOutcome)` 表示结果未确认。先核对协调器状态和原订单，再决定是否重试。
