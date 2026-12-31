# 数据库、Mapper 与事务

只需要增删改查时，声明 `var users orm.BaseMapper[User, int64]`，直接调用 `users.GetById(id)`。要加自定义 SQL，把变量类型换成下方的 `UserMapper`。Boot 在启动时创建连接池，GORM 和 Mapper 按数据源及读写策略共用这些连接池，停机时统一释放。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

原生 SQL 和 GORM 两条路线任选一种。前者只需要连接池和 SQL 驱动。后者使用方言包注册驱动，GORM 会引入数据库组件，使用 Mapper 无需再安装代码生成库。

### 路线 A：只用 database/sql

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/database@v0.2.0
```

再选一个与数据库匹配的驱动，执行表中对应的一条命令。

| 数据库 | 驱动安装命令 | 匿名导入 | `driver` |
| --- | --- | --- | --- |
| MySQL | `go get github.com/go-sql-driver/mysql@v1.11.0` | `_ "github.com/go-sql-driver/mysql"` | `mysql` |
| PostgreSQL | `go get github.com/jackc/pgx/v5/stdlib@v5.14.1` | `_ "github.com/jackc/pgx/v5/stdlib"` | `pgx` |
| SQLite | `go get github.com/mattn/go-sqlite3@v1.14.55` | `_ "github.com/mattn/go-sqlite3"` | `sqlite3` |

下面以 MySQL 为例，保存 `main.go`。自检只执行 `SELECT 1`，无需业务表。切换数据库时同时替换驱动导入、`driver` 和连接串。SQLite 需要 CGO 和 C 编译器。

```go
package main

import (
    _ "github.com/go-sql-driver/mysql"
    "github.com/gblgo/contrib/database"
    "github.com/gblgo/gbl"
)

// @Get("/db/ping")
func checkDB(c *gbl.Context) string {
    db, err := database.DB()
    var value int
    if err != nil || db.QueryRowContext(c.Context(), "SELECT 1").Scan(&value) != nil || value != 1 {
        c.AbortWithStatusString(503, "database unavailable")
        return ""
    }
    return "ok"
}

func main() { gbl.Run() }
```

在启动目录保存 `application.yaml`。原生 SQL 只开启数据源，不开启 `gbl.orm.gorm.enabled`。

```yaml
gbl:
  server:
    port: 9820
  datasource:
    enabled: true
    driver: mysql
    dsn: ""
    timeout: 3s
```

在同一终端设置 `GBL_DATASOURCE_DSN`。MySQL 格式为 `user:password@tcp(127.0.0.1:3306)/shop?parseTime=true`，PostgreSQL 可用 `postgres://user:password@127.0.0.1:5432/shop`，SQLite 可用 `file:shop.db`。替换示例值，避免提交实际凭据。

```powershell
$env:GBL_DATASOURCE_DSN = Read-Host 'Database DSN' -MaskInput
```

```bash
go mod tidy
go mod verify
gbl run .
```

另开终端执行 `curl -i http://127.0.0.1:9820/db/ping`，预期 `200` 和 `ok`。若启动时报未知驱动，检查匿名导入是否编译进入口及驱动名拼写。换到下面的 GORM 示例前先停止进程并清除该环境变量，避免覆盖 `MYSQL_DSN`。

### 路线 B：使用 GORM、Mapper 或本地事务

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/orm/gorm@v0.2.0
go get github.com/gblgo/contrib/orm/gorm/mysql@v0.2.0
```

最后一行选择方言。PostgreSQL 替换为 `go get github.com/gblgo/contrib/orm/gorm/postgres@v0.2.0`，SQLite 替换为 `go get github.com/gblgo/contrib/orm/gorm/sqlite@v0.2.0`。三种方言随同一个模块发布。保持 `orm "github.com/gblgo/contrib/orm/gorm"`，并把下方匿名导入改为选定的方言。只使用自定义 Mapper 注解且代码里没有 `orm.` 调用时，主包也使用匿名导入。

## 接入 GORM

把配置写入启动目录的 `application.yaml`，通过环境变量 `MYSQL_DSN` 提供 MySQL 驱动格式的连接串。以下示例假设已有 `users(id, name)` 表。连接池大小仅为示例，`timeout` 用于启动和就绪检查。

```yaml
gbl:
  datasource:
    enabled: true
    driver: mysql
    dsn: "${MYSQL_DSN}"
    max-open-conns: 30
    max-idle-conns: 5
    conn-max-lifetime: 30m
    timeout: 3s
  orm:
    gorm:
      enabled: true
```

只导入所用方言。用配套 CLI 执行 `gbl run .`、`gbl test .` 或 `gbl build .`，让 CLI 初始化包级变量并生成事务代理。接口和变量需要放在同一个文件中。

```go
package main

import (
    orm "github.com/gblgo/contrib/orm/gorm"
    _ "github.com/gblgo/contrib/orm/gorm/mysql"
    "github.com/gblgo/gbl"
)

type User struct {
    Id   int64
    Name string
}

// @Mapper
type UserMapper interface {
    orm.BaseMapper[User, int64]

    // @Update("UPDATE users SET name = @name WHERE id = @id")
    Rename(id int64, name string) error

    // @Select("SELECT id, name FROM users WHERE name = @name")
    FindByName(name string) ([]User, error)
}

var users UserMapper

// @Transactional
func rename(id int64, name string) (*User, error) {
    if err := users.Rename(id, name); err != nil {
        return nil, err
    }
    return users.GetById(id)
}

func main() { gbl.Run() }
```

| 数据库 | driver | 方言包后缀 |
| --- | --- | --- |
| MySQL | `mysql` | `/mysql` |
| PostgreSQL | `pgx` | `/postgres` |
| SQLite | `sqlite3` | `/sqlite`，需要 CGO 和 C 编译器 |

- `BaseMapper` 提供 Insert、InsertBatch、GetById、UpdateById、DeleteById、List、Page 和 Count。GetById 查无记录时返回 `nil, nil`。Page 从第 1 页开始。
- SQL 通过同名参数绑定值。用 `@Select` 查询，写入用 `@Insert`、`@Update`、`@Delete`。写入可返回影响行数，零行本身不算 SQL 错误。
- 自定义方法声明 `error` 时，调用方决定如何处理。省略 `error` 时，执行失败会触发 panic。

### Mapper 放在业务子包时

CLI 在接口所在包生成代理。`@Mapper` 的接口名、接收变量 `users`、`@Select`、`@Insert`、`@Update`、`@Delete` 标记的自定义方法和模型类型都可以小写。供 ORM 映射的模型字段要导出。如果只希望其他包调用业务函数，可仅导出 `RenameUser`，在函数内部使用私有的 `users`。

在声明 `@Mapper` 接口的同一文件里，至少声明一个显式指定该接口类型、未初始化的包级变量。写成 `var users, archived UserMapper` 时，两者都会绑定代理。直接使用 `var users orm.BaseMapper[User, int64]` 也可以保留小写变量名。[`@Client`](/docs/microservices) 在入口包生成代理，每个接口只允许一个接收变量。

## 在自己的库中验证 Mapper

在空的开发库中创建演示表，已有同名业务表时请改用独立测试库。

```sql
CREATE TABLE users (id BIGINT PRIMARY KEY, name VARCHAR(80) NOT NULL);
INSERT INTO users (id, name) VALUES (42, 'Ada');
```

把以下路由追加到上面的 GORM 程序。在启动终端设置 `MYSQL_DSN`，例如 PowerShell 7 执行 `$env:MYSQL_DSN = Read-Host "MySQL DSN" -MaskInput`。

```go
// @Get("/users/{id}")
func findUser(c *gbl.Context, id int64) *User {
    user, err := users.GetById(id)
    if err != nil {
        c.AbortWithStatusString(500, "query failed")
    } else if user == nil {
        c.AbortWithStatusString(404, "user not found")
    }
    return user
}
```

```bash
go mod tidy
go mod verify
gbl run .
```

默认端口下请求 `curl -i http://127.0.0.1:9801/users/42`，应返回包含 `Ada` 的对象。请求不存在的编号应返回 404。若 Mapper 未装配，确认入口使用 GBL CLI、变量在包级、数据源与 GORM 两个开关都已启用。

## 命名数据源和只读副本

Boot 统一管理 `database/sql` 连接池。[health](https://github.com/alexliesenfeld/health) 在就绪检查时探测主库，每 10 秒检查副本。`database.ReadDB()` 使用 [dbresolver/v2](https://pkg.go.dev/github.com/bxcodec/dbresolver/v2) 的轮询策略选择健康副本。全部副本离线时，新读取回到主库。GBL 记录状态变化，日志省略连接串，失败的 SQL 不会自动重放。

顶层 `driver` 和 `dsn` 定义默认数据源 `default`。只配置这两项时仍然使用单个连接池。添加 `replicas` 即可让普通读取轮询健康副本。`sources` 下的每个名称表示一个独立数据库，必须指定自己的 `dsn`，可指定 `driver` 和 `replicas`。

```yaml
gbl:
  datasource:
    enabled: true
    driver: mysql
    dsn: "${MYSQL_PRIMARY_DSN}"
    replicas:
      - "${MYSQL_REPLICA_1_DSN}"
      - "${MYSQL_REPLICA_2_DSN}"
    max-open-conns: 8
    max-idle-conns: 2
    sources:
      reporting:
        dsn: "${REPORTING_DSN}"
  orm:
    gorm:
      enabled: true
```

提前在数据库服务器上配置复制，并给副本连接使用只读账号。`${...}` 引用完整的环境变量值。每个数据源单独维护读写池，未指定驱动时继承默认驱动。连接限制按池计算。所有主库必须通过启动和就绪检查。副本在启动时也会接受检查。

`database.DB()` 返回当前数据源的主库，`database.ReadDB()` 按策略选择读连接。每次操作重新获取连接池，交给 Boot 关闭。`database.WithSource("reporting", fn)` 仅在回调的同步调用链内切换数据源，退出时恢复。`database.WithPrimary(fn)` 强制读主。原生 SQL 事务使用 `BeginTx` 返回的 `*sql.Tx` 执行全部语句，直接调用连接池无法加入已有 GORM 事务。

## PostgreSQL 多数据源与主从读写分离

[PostgreSQL 示例](https://github.com/gblgo/examples/tree/main/microservices/database/postgres)用同一个 Mapper 查询业务库 `gbl_main` 和独立报表库 `gbl_reports`。业务库写入用户 42，报表库预置用户 9001、9002。复制追平后，`/count` 和 `/sql/count` 都返回 `1`，`/reporting/count` 返回 `2`。

| 配置 | 连接串 | 普通读取 |
| --- | --- | --- |
| `postgres-multi` | `PG_PRIMARY_DSN`、`PG_REPORTING_DSN` | 默认读业务主库，在 `WithSource("reporting", …)` 中读报表库 |
| `postgres-cluster` | 再加 `PG_REPLICA_1_DSN`、`PG_REPLICA_2_DSN` | 业务查询轮询两个健康备库，报表库仍然独立 |

先按示例准备数据库、表和只读账号。集群模式需提前配置 [PostgreSQL 流复制](https://www.postgresql.org/docs/17/warm-standby.html#STREAMING-REPLICATION)。使用 `_ "github.com/gblgo/contrib/orm/gorm/postgres"` 和以下配置。只需多数据源时，去掉整个 `replicas` 段。

```yaml
gbl:
  datasource:
    enabled: true
    driver: pgx
    dsn: "${PG_PRIMARY_DSN}"
    conn-max-lifetime: 30s
    replicas:
      - "${PG_REPLICA_1_DSN}"
      - "${PG_REPLICA_2_DSN}"
    sources:
      reporting:
        dsn: "${PG_REPORTING_DSN}"
  orm:
    gorm:
      enabled: true
```

用环境变量传入完整 pgx 连接串。示例中主库和报表库使用 `target_session_attrs=primary`，备库用 `target_session_attrs=standby`。密码可通过私有 `PGPASSFILE` 提供。进入 `examples/microservices/database`，按场景选择一条命令启动。

```sh
gbl run -tags=postgres_demo . --gbl.profiles.active=postgres-multi
gbl run -tags=postgres_demo . --gbl.profiles.active=postgres-cluster
```

`postgres_demo` 会开放 `GET /postgres/route/{target}`，仅在隔离环境启用。`source` 是当前 GBL 数据源，`database`、`node`、`port` 和 `standby` 由执行查询的 PostgreSQL 返回。未配置 `cluster_name` 时节点名可为空。

| target | 路由依据 | 示例集群中的结果 |
| --- | --- | --- |
| `mapper`、`sql` | `@Select`、`database.ReadDB()` | 连续访问同一路径，在 15433 和 15434 间轮询，`standby=true` |
| `primary`、`transaction` | `WithPrimary`、`@Transactional` | 业务主库 15432 |
| `reporting` | `WithSource` | 报表库 15435 |

**写后立即读取**　PostgreSQL 17.7 实测暂停两个备库的 WAL 回放后，`PATCH /users/42/Grace` 在事务内改名并读到 Grace，`GET /users/42/primary` 也读到 Grace。`GET /users/42` 仍返回 Ada，恢复回放并追平后才返回 Grace。健康检查只探测连通性，无法保证数据已追平。

**备库离线**　停一台并等到离线日志后，两种读取都走另一台。两台都离线并被探测到后，新查询回到主库。恢复并重新探测成功后，两台备库继续分担读取。主库故障的处理见下方提升演练。

## MySQL 从库路由与 PostgreSQL 主库提升

**MySQL 8.0.46**　[集群示例](https://github.com/gblgo/examples/tree/main/microservices/database)采用 GTID 自动定位，一主两从，从库开启 `super_read_only`。无其他请求时，`/count` 和 `/sql/count` 各请求四次，两条路径各自按 2+2 分配。暂停回放后，从库仍为 Ada，事务和强制读主返回 Grace。健康检查识别掉线后，单从离线时只读另一台，双从离线时新查询回主。重启并追平 GTID 后恢复 2+2 分配。可用[状态查询脚本](https://github.com/gblgo/examples/blob/main/microservices/database/mysql/replication-status.sql)复核。此场景中 MySQL 主库持续在线。

**PostgreSQL 17.7**　[提升演练](https://github.com/gblgo/examples/tree/main/microservices/database/postgres)使用 pgx 多地址连接串和 `target_session_attrs=primary`。停止 15432 后，由 PostgreSQL 将 15433 提升为新主库，并让剩余备库跟随新主。原 GBL 进程连上新主库后完成了事务更新和新增，两次写入均复制到 15434。GBL 不执行选主或失败写入重放。

pgx 仅在新建连接时检查角色，已经升主的节点可能通过旧连接继续承担读流量。示例为第一个读池提供备用地址，并设置 `conn-max-lifetime: 30s`。连接更新后两条读路径都转到 15434。此参数作用于示例的全部连接池，生产环境请按负载调整。严格隔离读流量时还需按角色路由的数据库入口及旧连接排空。

## GORM 与 Mapper 的自动路由

配置副本后，适配器自动安装 [GORM DBResolver](https://gorm.io/zh_CN/docs/dbresolver.html)。插件按操作类型分配读写，与原生 SQL 共享 Boot 连接池和健康副本选择策略。无需再注册一个 DBResolver。需要写后立即可见时用 `database.WithPrimary`。手动开启事务时从新获取的 `orm.DB()` 主库会话开始。

运行官方示例后，可对比 `/count` 的 Mapper 查询和 `/sql/count` 的原生查询。

引入 `github.com/gblgo/contrib/database`，并在 `gbl.datasource` 中配置主库、`replicas` 和可选的 `sources`。每种驱动都要导入对应的 GORM 方言。同一个 Mapper 可以在不同数据源上复用，目标库需具备匹配的表结构。

```go
var count int64
err := database.WithSource("reporting", func() error {
    var err error
    count, err = users.Count()
    return err
})
```

`Find`、`First`、`Count`、BaseMapper 查询和普通 `@Select` 默认走健康副本。写入、`Exec`、锁定查询、CTE 和复杂多语句 SQL 保持在主库。`Raw` 只对普通 `SELECT` 做读路由。带副作用的查询请使用 `Exec` 或 `database.WithPrimary`。复制可能延迟，写后立即查询请用 `database.WithPrimary`。

`@Transactional` 和 `orm.Transaction` 固定使用当前主库，事务内切换到其他数据源会报错。Seata 全局事务及携带受信任 XID 的分支使用默认 MySQL 或 PostgreSQL 主库，不允许在命名库上开启全局事务。不要跨请求缓存 `orm.DB()`。见[官方示例](https://github.com/gblgo/examples/tree/main/microservices/database)的 MySQL `cluster` 配置。

## 哪些错误会触发回滚

`@Transactional` 在原包内包装 `rename`，移到子包后也可保留小写。声明时使用有函数体的非泛型包级函数，参数必须具名且不能用 `_`。如果返回 `error`，将它放在最后。其他包需要直接调用时再导出函数。

`@Transactional` 包裹普通包级函数。最后一个返回值是非空 `error`，或函数发生 panic 时，事务回滚。panic 会继续向上传递。业务处理掉错误并正常返回时框架尝试提交，数据库仍可能拒绝已中止的事务。

同步调用的 Mapper 和 `orm.DB()` 使用当前事务。嵌套本地事务使用 GORM 保存点。异步任务不继承该事务。直接从 `database.DB()` 取得的原生连接池不会自动加入 GORM 本地事务。

## 跨服务写入与 Seata

以下是 MySQL AT 示例。PostgreSQL AT 使用 `pgx` 方言和参数化 Mapper SQL，避免带双引号的表名。XA 使用 `mode: xa`，无需 `undo_log`。TCC 和 Saga 由业务负责补偿。

使用 Seata Go v2.2.0 时，XA 模式会禁用默认主库的连接复用，避免回滚状态影响后续分支。此策略覆盖空闲连接数和连接寿命设置，增加建连开销。

配置协调器、使用 `seata.Global` 和 `seata.Branch` 或排查 `ErrOutcome` 时，参见 [Seata 分布式事务](/docs/seata)。

两个服务都导入 `_ "github.com/gblgo/cloud-alibaba/seata"` 并启用 Seata。每个参与的 MySQL 库都要创建 `undo_log`。在前面的配置中合并以下 `cloud` 段。示例假设已有订单 Mapper 和声明式库存客户端。

```yaml
gbl:
  cloud:
    seata:
      enabled: true
      config: seata.yaml
      timeout: 15s
      participants: [stock-service]
```

```go
// @GlobalTransactional(timeout="15s")
func placeOrder(id int64, quantity int) error {
    if err := orders.Insert(&Order{Id: id, Quantity: quantity}); err != nil {
        return err
    }
    return stock.Deduct(quantity)
}
```

由最外层函数启动全局事务。同步调用复用当前 XID，在全局事务内可再开启本地事务。不要在已有本地事务内新建全局事务。将参与方失败返回给发起方即可请求回滚，无需再次 panic。

只有 `participants` 中的服务会收到自动传递的 `TX_XID`。库存服务在经过身份验证的内部入口配置 `accept-xid: true`。官方 SDK 的资源标识可能包含连接信息，注意日志脱敏。此处验证的是 MySQL AT 跨库写入，消息投递一致性由业务决定。

[SQLite、MySQL 与 PostgreSQL 示例](https://github.com/gblgo/examples/tree/main/microservices/database) · [Seata 双库示例和建表脚本](https://github.com/gblgo/examples/tree/main/microservices/seata)
