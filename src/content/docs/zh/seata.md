# Seata AT 分布式事务

订单写入和库存扣减发生在两个 MySQL 数据库。库存不足时，需要撤销同一次全局事务中的订单写入。下面用[双服务示例](https://github.com/gblgo/examples/tree/main/microservices/seata)验证提交、回滚和重复订单，再把注解写法换成手动控制的事务。

## 准备两个服务

1. 在[本地工作区](/docs/examples)中打开 `examples/microservices/seata`。启动 Seata Server 和 MySQL 8。为订单、库存各建一个空的测试数据库，各自执行 [undo_log.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log.sql)，再分别执行 [订单表脚本](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/schema.sql) 和 [库存表脚本](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/schema.sql)。初始库存为 10。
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
| `mysql-dsn` | 可选独立 AT 连接池。与启用的 `gbl.datasource` 互斥。只协调事务且不写库的服务可不配置连接池 |

共享数据源保持 `driver: mysql`。Boot 选择 AT 驱动，[GORM 和 Mapper](/docs/database) 与 `seata.DB()` 复用共享连接池。独立创建的 ORM 连接、已发送的消息和外部 HTTP 副作用不受 AT 自动回滚保护。

## 声明式事务

[订单处理器](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/main.go)在最外层开启全局事务。`orders` 是 `orm.BaseMapper[Order, int64]`，`stock` 是声明式客户端。库存服务在 `@Transactional` 中扣减库存，影响行数为零时返回业务错误。发起方必须把错误返回给事务边界。

```go
// @GlobalTransactional(timeout="15s")
func placeOrder(id int64, quantity int) error {
	if err := orders.Insert(&Order{Id: id, Quantity: quantity}); err != nil {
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
| `seata.Branch(fn)` | 在当前全局事务里开启一个本地 AT 分支。回调成功且上下文有效时提交本地事务，全局结果由协调器决定 |
| `seata.XId()` | 返回当前全局事务标识，事务外返回空字符串 |
| `seata.DB()` | 返回 `(*sql.DB, error)`。连接池由 Boot 关闭 |

先开启全局事务再执行本地事务。不要在本地事务内创建新的全局事务或第二个 AT 分支。同步调用会传递事务上下文，[异步任务](/docs/async)不继承它。

## 验证提交和回滚

先在 `stock-service`，再在 `order-service` 中运行 `gbl run .`。在数据库初始状态下按顺序发送三次请求。

```bash
curl -i -X POST http://127.0.0.1:9831/orders/1/2
curl -i -X POST http://127.0.0.1:9831/orders/2/9
curl -i -X POST http://127.0.0.1:9831/orders/1/2
```

预期分别返回 `200`、`409`（库存不足）、`409`（重复订单）。等待第二阶段结束后，订单库只保留订单 1，库存为 8。需要同时验证注册和动态配置时，参见 [Nacos 与 Seata 示例](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos)。

- `ErrMissingXId` 表示缺少全局事务。检查两端的参与方配置、调用是否同步以及 `seata.XId()` 的返回值。
- `ErrUnavailable` 表示组件没有运行。`ErrNoDataSource` 表示没有可用的 AT 数据源。
- `errors.Is(err, seata.ErrOutcome)` 表示结果未确认。先核对协调器状态和原订单，再决定是否重试。
