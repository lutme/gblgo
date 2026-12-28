# Distributed transactions with Seata AT

Orders and stock live in separate MySQL databases. When there is too little stock, the order insert must roll back with the failed deduction. Use the [two-service example](https://github.com/gblgo/examples/tree/main/microservices/seata) to check commits, rollbacks and duplicate orders, then try the callback API.

## Prepare both services

1. Open `examples/microservices/seata` in the [local workspace](/docs/examples). Start Seata Server and MySQL 8. Create separate empty test databases. Apply [undo_log.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log.sql) to both, then apply the [order schema](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/schema.sql) and [stock schema](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/schema.sql) to their respective databases. Stock starts at 10.
2. Set `GBL_DATASOURCE_DSN` separately in each terminal for the correct database. Give both services the same random `GBL_BUSINESS_BRANCH_TOKEN` of at least 24 characters. Run this plaintext HTTP example in an isolated environment. Use dedicated test accounts and protect client and coordinator logs because SDK resource identifiers can include credentials.
3. Check both `seata.yaml` files. The order service uses this SDK configuration. Use `application-id: stock-service` on the stock side with the same transaction group and coordinator address.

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

## Startup and participants

Use this `application.yaml` in the order service. Match the name under `participants` to `@Client("stock-service")`.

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

The [stock service settings](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/application.yaml) use port `9832` and `accept-xid: true`. Keep the stock service's caller authentication. `TX_XID` identifies a transaction and cannot authenticate the caller.

| Key under `gbl.cloud.seata` | Default and constraints |
| --- | --- |
| `enabled`, `config` | Off by default. Supply a nonempty SDK file. Relative paths resolve from the working directory |
| `timeout` | Default `30s`, range `1s` to `2147483647ms`. Request cancellation and earlier deadlines still apply to business callbacks |
| `participants` | Empty by default. Automatic `TX_XID` forwarding is limited to the listed services |
| `accept-xid` | Defaults to `false`. Enable only on trusted internal participants |
| `mysql-dsn` | Optional dedicated AT pool. Mutually exclusive with an enabled `gbl.datasource`. A coordinator-only application with no database writes may omit the pool |

Keep `driver: mysql` for the shared data source. Boot selects the AT driver. [GORM and mappers](/docs/database) share the pool with `seata.DB()`. Independent ORM connections, published messages and external HTTP side effects are outside automatic AT rollback.

## Declarative transactions

The [order handler](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/main.go) starts the outer global transaction. `orders` is an `orm.BaseMapper[Order, int64]` and `stock` is a declarative client. The stock service deducts inventory under `@Transactional` and returns an error when zero rows change. Propagate failures back to the global boundary.

```go
// @GlobalTransactional(timeout="15s")
func placeOrder(id int64, quantity int) error {
	if err := orders.Insert(&Order{Id: id, Quantity: quantity}); err != nil {
		return err
	}
	return stock.Deduct(quantity)
}
```

## Programmatic transactions

In the order example, import `database/sql` and replace the annotated `placeOrder` function, including its annotation, with the version below. Keep the original `stock` client, service authentication and HTTP handler. Choose one implementation.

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

| API | Behavior |
| --- | --- |
| `seata.Global(name, fn)` | Starts or joins a global transaction with the configured timeout. Returns failures as errors, including callback panics |
| `seata.GlobalTransactional(name, timeout, fn)` | Boundary used by the annotation. A zero timeout selects the configured value. A panic propagates again after rollback handling |
| `seata.Branch(fn)` | Opens a local AT branch inside the global transaction. Commits locally on success with a valid context. The coordinator decides the global outcome |
| `seata.XId()` | Returns the current global transaction identifier, or an empty string outside a transaction |
| `seata.DB()` | Returns `(*sql.DB, error)`. Boot owns pool shutdown |

Start the global transaction before local work. Do not open a new global transaction or a second AT branch inside a local transaction. Synchronous calls propagate the transaction context. [Async tasks](/docs/async) do not inherit it.

## Verify commit and rollback

Run `gbl run .` in `stock-service` and then in `order-service`. Starting with fresh test data, send the following requests in order.

```bash
curl -i -X POST http://127.0.0.1:9831/orders/1/2
curl -i -X POST http://127.0.0.1:9831/orders/2/9
curl -i -X POST http://127.0.0.1:9831/orders/1/2
```

Expect `200`, then `409` for insufficient stock and `409` for the duplicate order. After the second phase, only order 1 should remain and stock should be 8. See the [Nacos and Seata example](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos) to exercise discovery and live configuration too.

- `ErrMissingXId` indicates a missing transaction. Check both participants, synchronous execution and `seata.XId()`.
- `ErrUnavailable` means the component is inactive. `ErrNoDataSource` indicates that no AT data source is configured.
- `errors.Is(err, seata.ErrOutcome)` means the outcome is unconfirmed. Reconcile coordinator state and the original order before retrying.
