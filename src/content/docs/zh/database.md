# 数据库、Mapper 与事务

只需要增删改查时，声明 `var users orm.BaseMapper[User, int64]`，直接调用 `users.GetById(id)`。要加自定义 SQL，把变量类型换成下方的 `UserMapper`。数据库连接由 Boot 在启动时初始化，GORM 和 Mapper 复用同一个连接池，停机时统一释放。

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

## 哪些错误会触发回滚

`@Transactional` 包裹普通包级函数。最后一个返回值是非空 `error`，或函数发生 panic 时，事务回滚。panic 会继续向上传递。业务处理掉错误并正常返回时框架尝试提交，数据库仍可能拒绝已中止的事务。

同步调用的 Mapper 和 `orm.DB()` 使用当前事务。嵌套本地事务使用 GORM 保存点。异步任务不继承该事务。直接从 `database.DB()` 取得的原生连接池不会自动加入 GORM 本地事务。

## 跨服务写入与 Seata AT

配置协调器、使用 `seata.Global` 和 `seata.Branch` 或排查 `ErrOutcome` 时，参见 [Seata AT 分布式事务](/docs/seata)。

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

[SQLite 与 MySQL 示例](https://github.com/gblgo/examples/tree/main/microservices/database) · [Seata 双库示例和建表脚本](https://github.com/gblgo/examples/tree/main/microservices/seata)
