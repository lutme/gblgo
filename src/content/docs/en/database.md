# Databases, mappers and transactions

For basic CRUD, declare `var users orm.BaseMapper[User, int64]` and call `users.GetById(id)`. For custom SQL, change the variable type to `UserMapper` as shown below. Boot opens and closes the connection pools shared by GORM and mappers.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

Choose raw SQL or GORM. Raw SQL needs a pool and driver. The GORM dialect registers the driver and the GORM adapter brings in the database component. Mapper generation uses the GBL CLI.

### Option A · database/sql only

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/database@v0.2.0
```

Install one driver matching the database. Run only the corresponding command.

| Engine | Driver command | Blank import | `driver` |
| --- | --- | --- | --- |
| MySQL | `go get github.com/go-sql-driver/mysql@v1.11.0` | `_ "github.com/go-sql-driver/mysql"` | `mysql` |
| PostgreSQL | `go get github.com/jackc/pgx/v5/stdlib@v5.14.1` | `_ "github.com/jackc/pgx/v5/stdlib"` | `pgx` |
| SQLite | `go get github.com/mattn/go-sqlite3@v1.14.55` | `_ "github.com/mattn/go-sqlite3"` | `sqlite3` |

Save this MySQL example as `main.go`. The check runs only `SELECT 1` and needs no application tables. Change the import, driver name and DSN together for another database. SQLite requires CGO and a C compiler.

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

Save `application.yaml` in the working directory. Enable just the data source and leave `gbl.orm.gorm.enabled` off for raw SQL.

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

Set `GBL_DATASOURCE_DSN` in the same shell. MySQL accepts `user:password@tcp(127.0.0.1:3306)/shop?parseTime=true`, PostgreSQL accepts `postgres://user:password@127.0.0.1:5432/shop`, and SQLite accepts `file:shop.db`. Substitute local values and keep credentials out of source control.

```powershell
$env:GBL_DATASOURCE_DSN = Read-Host 'Database DSN' -MaskInput
```

```bash
go mod tidy
go mod verify
gbl run .
```

From another terminal run `curl -i http://127.0.0.1:9820/db/ping` and expect `200` and `ok`. An unknown driver at startup usually means a missing driver import or a mismatched name. Stop this process and clear the environment override before the next example so it does not override `MYSQL_DSN`.

### Option B · GORM, mappers or local transactions

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/orm/gorm@v0.2.0
go get github.com/gblgo/contrib/orm/gorm/mysql@v0.2.0
```

Select the dialect with the last command. For PostgreSQL use `go get github.com/gblgo/contrib/orm/gorm/postgres@v0.2.0`, for SQLite use `go get github.com/gblgo/contrib/orm/gorm/sqlite@v0.2.0`. All three dialects ship in one module. Keep `orm "github.com/gblgo/contrib/orm/gorm"` and adjust the blank dialect import below. Use a blank import for the main GORM package too when annotations are its only use.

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

### Mappers in a subpackage

The CLI generates the proxy in the interface's package. The `@Mapper` interface, the variable `users`, custom methods annotated with `@Select`, `@Insert`, `@Update` or `@Delete`, and model types can all be private. Export the fields mapped by the ORM. To expose only a business operation, export a function such as `RenameUser` and keep `users` private inside its package.

In the file declaring the `@Mapper` interface, declare at least one uninitialized package variable explicitly typed as that interface. With `var users, archived UserMapper`, both variables receive proxies. A direct declaration such as `var users orm.BaseMapper[User, int64]` can also stay private. [`@Client`](/docs/microservices) generates its proxy in the entry package and accepts only one target variable per interface.

## Check the mapper against your database

Use an empty development database. If your application already has a users table, use a separate scratch database.

```sql
CREATE TABLE users (id BIGINT PRIMARY KEY, name VARCHAR(80) NOT NULL);
INSERT INTO users (id, name) VALUES (42, 'Ada');
```

Append this route to the GORM program above. Set `MYSQL_DSN` in the launching shell, for example `$env:MYSQL_DSN = Read-Host "MySQL DSN" -MaskInput` in PowerShell 7.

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

Run `curl -i http://127.0.0.1:9801/users/42` on the default port. Expect an object containing `Ada`. An unknown number should yield 404. If the mapper is missing, check the GBL CLI launch, the package-level variable and both the data source and GORM switches.

## Named sources and read replicas

Boot owns every `database/sql` pool. [health](https://github.com/alexliesenfeld/health) checks the primaries for readiness and probes replicas every 10 seconds. `database.ReadDB()` uses the [dbresolver/v2](https://pkg.go.dev/github.com/bxcodec/dbresolver/v2) round-robin policy over healthy replicas. With no healthy replica, new reads use the primary. GBL logs availability changes without DSNs and never replays a failed statement.

The top-level `driver` and `dsn` define the `default` source. Without replicas or additional sources, the adapter still opens one pool. `replicas` enables round-robin reads across healthy replicas. Each entry under `sources` is a separate database with its own required `dsn` and optional `driver` and `replicas`.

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

Set up replication on the servers and use read-only credentials for replica DSNs. `${...}` resolves an entire environment value. Named sources inherit the default driver unless overridden. Connection limits apply per pool. Every primary must pass startup and readiness checks. Replicas are also checked at startup.

`database.DB()` returns the selected primary. `database.ReadDB()` chooses a read pool. Get a handle per operation and leave closing to Boot. `database.WithSource("reporting", fn)` selects a source only in the synchronous callback and restores the previous source on return. `database.WithPrimary(fn)` pins reads to the primary. For native transactions, execute every statement through the `*sql.Tx` returned by `BeginTx`. Direct pool calls cannot join an existing GORM transaction.

## PostgreSQL with multiple data sources and read replicas

The [PostgreSQL example](https://github.com/gblgo/examples/tree/main/microservices/database/postgres) reuses one Mapper for the business database `gbl_main` and an independent reporting database `gbl_reports`. Write user 42 to the business database and seed reporting with users 9001 and 9002. Once replication catches up, `/count` and `/sql/count` both return `1` while `/reporting/count` returns `2`.

| Profile | Connection strings | Ordinary reads |
| --- | --- | --- |
| `postgres-multi` | `PG_PRIMARY_DSN`, `PG_REPORTING_DSN` | Business primary by default, reporting inside `WithSource("reporting", …)` |
| `postgres-cluster` | Also set `PG_REPLICA_1_DSN` and `PG_REPLICA_2_DSN` | Business reads rotate across healthy standbys. Reporting stays independent. |

Follow the example to prepare the databases, tables and read-only logins. For the cluster profile, configure [PostgreSQL streaming replication](https://www.postgresql.org/docs/17/warm-standby.html#STREAMING-REPLICATION) first. Import `_ "github.com/gblgo/contrib/orm/gorm/postgres"` and use the configuration below. Omit the entire `replicas` block for two independent data sources without standbys.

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

Supply complete pgx connection strings in the environment. The example sets `target_session_attrs=primary` on the business and reporting primaries and `target_session_attrs=standby` on both replicas. Use a private `PGPASSFILE` for passwords. From `examples/microservices/database`, choose one command.

```sh
gbl run -tags=postgres_demo . --gbl.profiles.active=postgres-multi
gbl run -tags=postgres_demo . --gbl.profiles.active=postgres-cluster
```

The `postgres_demo` tag exposes `GET /postgres/route/{target}`. Enable it only in an isolated demo. `source` identifies the current GBL source. PostgreSQL returns `database`, `node`, `port` and `standby` from the server that ran the query. The node name can be empty when `cluster_name` is unset.

| Target | Routing API | Example cluster result |
| --- | --- | --- |
| `mapper`, `sql` | `@Select`, `database.ReadDB()` | Repeat either path to see ports 15433 and 15434 alternate with `standby=true` |
| `primary`, `transaction` | `WithPrimary`, `@Transactional` | Business primary on 15432 |
| `reporting` | `WithSource` | Reporting instance on 15435 |

**Read after write**  With WAL replay paused on both PostgreSQL 17.7 standbys, `PATCH /users/42/Grace` read Grace inside the transaction. `GET /users/42/primary` also returned Grace. `GET /users/42` still returned Ada until replay resumed and caught up. Health checks measure connectivity and cannot guarantee fresh data.

**Standby outage**  After the first outage log, both read paths used the remaining standby. Once both were marked unavailable, new reads used the primary. Successful probes restored rotation as the standbys came back. The promotion exercise below covers a separate failure.

## MySQL replica routing and PostgreSQL promotion

**MySQL 8.0.46.** The [cluster example](https://github.com/gblgo/examples/tree/main/microservices/database) used one source and two `super_read_only` replicas with GTID auto-positioning. With no other traffic, four calls to `/count` and then four to `/sql/count` each split 2+2. Pausing each applier preserved Ada on the replicas while the transaction and forced primary read returned Grace. After the next health check, one offline replica shifted all reads to the other. With both offline, new reads used the primary. After restart and GTID catch-up, the 2+2 split returned. Use the [status queries](https://github.com/gblgo/examples/blob/main/microservices/database/mysql/replication-status.sql) to check the result. The MySQL source stayed online.

**PostgreSQL 17.7.** In the [promotion exercise](https://github.com/gblgo/examples/tree/main/microservices/database/postgres), the pgx primary DSN listed both candidates with `target_session_attrs=primary`. After stopping port 15432, PostgreSQL promoted 15433 and the remaining standby followed it. The same GBL process read the new primary, committed an update and inserted a row. Both reached 15434. GBL never promotes a database or replays a failed write.

pgx checks roles at connection time. A former standby can serve reads over an existing connection after promotion. The sample sets `conn-max-lifetime: 30s` and gives the first reader a second standby candidate. Both read paths converged on 15434 after pool renewal. This limit applies to every pool in the example. Size it for your deployment. For strict reader isolation, use a role-aware database endpoint and drain old sessions.

## Automatic routing for GORM and mappers

The adapter installs [GORM DBResolver](https://gorm.io/docs/dbresolver.html) when a source has replicas. Its policy reuses the same Boot pools and healthy-reader selection as native SQL. Do not register a second resolver. Use `database.WithPrimary` for read-after-write consistency. For a native transaction, start from a fresh `orm.DB()` on the primary.

In the official example, compare the mapper at `/count` with the native query at `/sql/count`.

Import `github.com/gblgo/contrib/database` and configure the primary, `replicas` and optional `sources` under `gbl.datasource`. Import the GORM dialect for each configured driver. A mapper can operate on different sources with matching schemas.

```go
var count int64
err := database.WithSource("reporting", func() error {
    var err error
    count, err = users.Count()
    return err
})
```

`Find`, `First`, `Count`, BaseMapper reads and ordinary `@Select` queries prefer healthy replicas. Mutations, `Exec`, locking reads, CTEs and multi-statement SQL stay on the primary. Only plain `SELECT` statements qualify for raw read routing. Use `Exec` or `database.WithPrimary` for side effects. To avoid replication lag after a write, read inside `database.WithPrimary`.

`@Transactional` and `orm.Transaction` stay on the selected primary. Switching sources inside a transaction returns an error. Seata global transactions and trusted inbound XID branches use the default MySQL or PostgreSQL primary. Starting a global transaction on a named source is rejected. Obtain a fresh `orm.DB()` per request. See the MySQL `cluster` profile in the [official example](https://github.com/gblgo/examples/tree/main/microservices/database).

## Rollback rules

`@Transactional` wraps `rename` in its own package, so it can stay private in a subpackage. Use a non-generic package function with a body. Give every parameter a name other than `_`. Put `error` last if present. Export the function for direct calls from other packages.

Apply `@Transactional` to a package function. A non-nil final `error` or a panic triggers rollback. Panics propagate after rollback. If the function handles an error and returns success, GORM attempts to commit. A database may still reject an aborted transaction.

Synchronous mapper calls and `orm.DB()` use the current transaction. Nested local transactions use GORM savepoints. Async tasks do not inherit the transaction. Direct calls on the raw pool from `database.DB()` bypass the local GORM transaction.

## Cross-service writes with Seata

This example uses MySQL AT. For PostgreSQL AT, use `pgx` and parameterized Mapper statements with unquoted table names. XA uses `mode: xa` without an undo table. TCC and Saga rely on business compensation.

With Seata Go v2.2.0, XA disables connection reuse on the default primary to isolate rollbacks. This overrides idle count and lifetime settings and adds connection setup cost.

See [Seata transactions](/docs/seata) for coordinator setup, `seata.Global`, `seata.Branch` and handling `ErrOutcome`.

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

[SQLite, MySQL and PostgreSQL examples](https://github.com/gblgo/examples/tree/main/microservices/database) · [Seata example and schema](https://github.com/gblgo/examples/tree/main/microservices/seata)
