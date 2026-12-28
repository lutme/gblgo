# Databases, mappers and transactions

For basic CRUD, declare `var users orm.BaseMapper[User, int64]` and call `users.GetById(id)`. For custom SQL, change the variable type to `UserMapper` as shown below. Boot opens the database pool at startup and closes it during shutdown. GORM and mappers share that pool.

## Configure GORM

Save the following as `application.yaml` in the working directory. Set `MYSQL_DSN` to a Go MySQL driver connection string. This example assumes an existing `users(id, name)` table. The pool sizes are examples. The timeout applies to startup and readiness checks.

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

Import the dialect you use. Build through the matching CLI with `gbl run .`, `gbl test .` or `gbl build .` to initialize the package variable and generate transaction wrappers. Keep the interface and variable in the same file.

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

| Database | Driver | Dialect import suffix |
| --- | --- | --- |
| MySQL | `mysql` | `/mysql` |
| PostgreSQL | `pgx` | `/postgres` |
| SQLite | `sqlite3` | `/sqlite`, requires CGO and a C compiler |

- `BaseMapper` provides Insert, InsertBatch, GetById, UpdateById, DeleteById, List, Page and Count. GetById returns `nil, nil` for a missing row. Page starts at 1.
- Bind values using parameter names. Use `@Select` for queries and `@Insert`, `@Update` or `@Delete` for writes. Writes can return the affected row count. A count of zero is a valid result.
- If a custom method returns an error, the caller decides how to handle it. If the signature omits `error`, execution failures panic.

## Rollback rules

Apply `@Transactional` to a package function. A non-nil final `error` or a panic triggers rollback. Panics propagate after rollback. If the function handles an error and returns success, GORM attempts to commit. A database may still reject an aborted transaction.

Synchronous mapper calls and `orm.DB()` use the current transaction. Nested local transactions use GORM savepoints. Async tasks do not inherit the transaction. Direct calls on the raw pool from `database.DB()` bypass the local GORM transaction.

## Cross-service writes with Seata AT

See [Seata AT transactions](/docs/seata) for coordinator setup, `seata.Global`, `seata.Branch` and handling `ErrOutcome`.

Both services import `_ "github.com/gblgo/cloud-alibaba/seata"` and enable Seata. Create an `undo_log` table in each participating MySQL database. Merge the following `cloud` section into the previous configuration. The function assumes an order mapper and a declarative stock client.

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

Start the global transaction at the outer boundary. Synchronous calls reuse its XID. Local transactions may run within a global transaction. Starting a new global transaction inside a local one is unsupported. Return the participant's error to the initiator to request rollback.

Only names in `participants` receive the automatic `TX_XID` header. Enable `accept-xid: true` on authenticated internal endpoints in the stock service. Redact logs because SDK resource identifiers can contain connection details. This integration covers MySQL AT writes across databases. Applications choose their own message delivery guarantees.

[SQLite and MySQL examples](https://github.com/gblgo/examples/tree/main/microservices/database) · [Seata example and schema](https://github.com/gblgo/examples/tree/main/microservices/seata)
