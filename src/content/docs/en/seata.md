# Distributed transactions with Seata

Orders and stock live in separate MySQL databases. When there is too little stock, the order insert must roll back with the failed deduction. Use the [two-service example](https://github.com/gblgo/examples/tree/main/microservices/seata) to check commits, rollbacks and duplicate orders, then try the callback API.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/seata@v0.2.0
```

First verify the transaction coordinator (TC) from a single service. Add database branches and downstream calls afterwards. All four modes use the same adapter. The following probe requires a running Seata Server and needs neither a database nor a registry.

### Check the global transaction boundary

Place three files in the working directory. `main.go` uses a regular import to call `seata.Global`. With annotations alone keep `_ "github.com/gblgo/cloud-alibaba/seata"`.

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

The official SDK reads `seata.yaml`. Replace `127.0.0.1:8091` with the TC transaction endpoint and match the transaction group and cluster mapping to the deployment.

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

In a second terminal run `curl -i -X POST http://127.0.0.1:9830/tx/check`. Expect `200` and `ok`. This checks an empty global transaction. Use the two-service flow below to verify database rollback separately. For startup failures, check the working directory, SDK configuration and TC address. Keep this probe in an isolated test environment.

### Add dependencies for participating services

Add Seata to every participating service. Select only the additional packages needed by each service.

| Use case | Command | Import in entry or business package |
| --- | --- | --- |
| Declarative caller | `go get github.com/gblgo/cloud/client@v0.2.0` | `_ "github.com/gblgo/cloud/client"` or a regular import for `client.Request` |
| Shared SQL pool | `go get github.com/gblgo/contrib/database@v0.2.0` | `_ "github.com/gblgo/contrib/database"` |
| GORM / Mapper | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm"` |
| MySQL | `go get github.com/gblgo/contrib/orm/gorm/mysql@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm/mysql"` |
| PostgreSQL | `go get github.com/gblgo/contrib/orm/gorm/postgres@v0.2.0` | `_ "github.com/gblgo/contrib/orm/gorm/postgres"` |

Enable `gbl.datasource.enabled` and `gbl.orm.gorm.enabled` for the shared GORM example below and select its dialect. Standalone `seata.Branch` uses `database/sql` and the adapter DSN. Pure TCC and Saga supply actions or a state machine without a GORM dependency for the annotations. Tidy and rebuild each changed service.

## Choose a transaction mode

Set `gbl.cloud.seata.mode` before startup. Keep `enabled: true` and `config: seata.yaml`. The default is `at`. Restart the service after a change.

| Mode | Use case | Integration |
| --- | --- | --- |
| `at` | Short transactions with reversible SQL writes | Use `mysql` or `pgx` and install `undo_log` in each participating database |
| `xa` | Databases with prepared transactions that can hold locks through phase two | Use `mysql` or `pgx`. No undo table is needed |
| `tcc` | Business-defined reservation, confirmation and release | Declare an action with `@TCC` and call `seata.Try` in a global transaction |
| `saga` | Long workflows with independently committed steps | Configure forward and compensating tasks in the SDK's JSON state machine |

### PostgreSQL AT and XA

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

Supply `GBL_DATASOURCE_DSN`. For GORM, import `_ "github.com/gblgo/contrib/orm/gorm/postgres"`. Only the default primary uses the SDK's AT or XA driver. For a standalone `seata.Branch` pool, disable the shared datasource and set exactly one of `cloud.seata.postgres-dsn` and `cloud.seata.mysql-dsn`.

- PostgreSQL AT uses [undo_log-postgres.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log-postgres.sql). The Seata Go v2.2.0 AT parser rejects some GORM statements containing double-quoted identifiers. The example uses parameterized `@Insert` and `@Update` with simple lowercase names. Use `$1` and `$2` for native PostgreSQL placeholders. Propagate unsupported SQL errors to the transaction boundary.
- For XA, set `mode: xa` in both services. Configure PostgreSQL `max_prepared_transactions` for the expected number of prepared branches. Use XA-capable InnoDB tables for MySQL. Reconcile uncertain outcomes with the coordinator and `pg_prepared_xacts` or `XA RECOVER` before retrying an order.

The examples set `gbl.server.write-timeout: 45s` to allow for delayed coordinator replies and SDK retries. After a disconnect or an uncertain outcome, reconcile the original order with the TC before retrying.

### TCC reservations and confirmation

**The struct can be private. Export all three callbacks.** In both `main` and subpackages, an `@TCC` action must implement `seata.TCCAction`. Name the methods `Prepare`, `Commit` and `Rollback`. A lowercase `prepare` with an otherwise identical signature fails to compile with `missing method Prepare`.

Place `// @TCC("inventory.reserve")` on a non-generic struct. The CLI generates `seata.RegisterTCC("inventory.reserve", new(inventory))`. To inject dependencies, register the instance yourself before startup. Use one registration method and a unique action name. The CLI also imports scanned subpackages that only declare actions. The struct may be package-private.

```go
type reservation struct {
    OrderId string `tccParam:"orderId"`
}

// @GlobalTransactional
func reserve(id string) error {
    return seata.Try("inventory.reserve", reservation{OrderId: id})
}
```

The [TCC example](https://github.com/gblgo/examples/tree/main/microservices/seata/tcc-service) implements `Prepare(context.Context, any) (bool, error)`, plus `Commit` and `Rollback` with `*seata.BusinessActionContext` as their second argument. These correspond to Try, Confirm and Cancel. Use `seata.CurrentAction(ctx)` during preparation and read tagged values from `ActionContext["orderId"]` in phase two. A negative vote or an error signals failure. Callbacks may run again or on another process. Use durable, idempotent branch records and handle cancellation before preparation and late reservations. Business code owns local writes and compensation.

### Saga workflows and compensation

```yaml
gbl:
  cloud:
    seata:
      enabled: true
      config: seata.yaml
      mode: saga
      saga-resources: [checkout.json]
```

Bind the local service with `seata.RegisterSagaService("checkout", receiver)` before `gbl.Run()`. Call `seata.StartSaga("Checkout", "", orderId, map[string]any{"orderId": orderId})` with an empty tenant to use the SDK default. Start Saga independently of `@GlobalTransactional`. Load trusted definitions only and keep secrets out of task inputs and workflow files.

The [checkout workflow](https://github.com/gblgo/examples/tree/main/microservices/seata/saga-service) reserves stock first. If payment fails, `Catch` routes to `CompensationTrigger` and the SDK calls `Release`. Check the error and the returned instance's `Status()` and `CompensationStatus()` when available. We observed `UN/FA` in v2.2.0 with the default in-memory configuration even after a successful release. GBL preserves the SDK status. The example checks the reservation record before reporting a release.

Default storage cannot recover instances after a restart. Set `saga-config` to a native engine configuration, initialize the SDK state tables and enable persistent storage. Use `seata.ForwardSaga(instanceId, params)` or `seata.CompensateSaga(instanceId, params)` only for reloadable instances. Verify durability, restart recovery and idempotency in your own deployment.

#### Persistent Saga and TC acknowledgements

The [Saga example](https://github.com/gblgo/examples/tree/main/microservices/seata/saga-service) includes a `persistent` profile. Apply `schema-mysql.sql` to a separate MySQL database, copy `saga-store.yaml.example` to a protected location, set `store_dsn` and point `GBL_CLOUD_SEATA_SAGA_CONFIG` to that copy. Run `gbl run . --gbl.profiles.active=persistent`. Use `transport.protocol: seata`, enable `store_enabled`, `tc_enabled` and `saga_branch_register_enable`, and set `"Persist": true` on the workflow. The SDK also loads a working-directory `config.yaml`, which can override these settings.

The v2.2.0 high-level `GlobalReport` is a stub. The adapter uses the official transaction template extension point, `GlobalReportRequest`, SDK codecs and the existing Getty connection. On a missing acknowledgement, check `errors.Is(err, seata.ErrOutcome)` and reconcile with the TC and business records. The persistent workflow explicitly routes `Catch → Release → Rejected` in JSON. A declined payment leaves the workflow at `FA` and the release task at `SU`. This avoids the incorrect `CompensationTrigger` status and coordinator retries observed with this version. The example persists workflow history while inventory remains in memory.

## Prepare both services

1. Clone the [official examples](/docs/examples) and prepare dependencies in `examples/microservices/seata`. Start Seata Server and MySQL 8. Create separate empty test databases. Apply [undo_log.sql](https://github.com/gblgo/examples/blob/main/microservices/seata/undo_log.sql) to both, then apply the [order schema](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/schema.sql) and [stock schema](https://github.com/gblgo/examples/blob/main/microservices/seata/stock-service/schema.sql) to their respective databases. Stock starts at 10.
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

## High availability with Seata Raft

Follow the [official Raft deployment guide](https://seata.apache.org/docs/ops/deploy-server-raft/) to provision three Seata servers with the same Raft group. The [order and stock services](https://github.com/gblgo/examples/tree/main/microservices/seata) each use their own `seata-cluster.yaml`. Keep a distinct `application-id` for each service, map both transaction groups to the same Raft group and point `gbl.cloud.seata.config` at this file.

Seata Go v2.2.0 uses comma-separated TC metadata endpoints in `registry.raft.server-addr`. For Seata Server 2.6.0 use its HTTP metadata ports, normally the transaction ports. The Raft peer ports belong in the server configuration. Configure `registry.naming-server` with the NamingServer login endpoint and credentials for the metadata token. Mount a protected copy of the SDK file with the credentials filled in. Keep secrets out of source control.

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

Start each service with `gbl run . --gbl.profiles.active=cluster`. The SDK handles discovery and connection updates. When it reports a new leader, GBL asks the SDK's resource manager to register cached AT, XA, TCC and Saga resources there. Check for the registration log in both services before sending a new order. Transactions and trusted inbound XID branches stay on the default MySQL or PostgreSQL primary.

Boot readiness checks the SDK's metadata and resource registration state. It cannot prove quorum or the outcome of an interrupted transaction. Reconcile uncertain orders before retrying. Single-TC `file` mode still works. GBL rejects multiple static addresses for branch participants on this SDK version because phase-two replies can reach the wrong TC.

### Verify each transaction mode after election

**Before starting clients**, verify that all three TCs report the same term, leader and set of metadata endpoints. On cold start a leader can be visible before the followers. In a reproduced early shutdown, Seata Go v2.2.0 continued polling the stopped leader because the initial snapshot contained only its address. The [local PowerShell check](https://github.com/gblgo/examples/blob/main/microservices/seata/verify-raft.ps1) reads the official metadata API before client startup. For remote deployments check the same conditions via your authenticated control plane.

Use `GBL_CLOUD_SEATA_CONFIG` to select the protected Raft configuration for each [example service](https://github.com/gblgo/examples/tree/main/microservices/seata). Keep its existing profile for PostgreSQL AT, PostgreSQL XA, MySQL XA or persistent Saga. TCC needs no additional profile. Wait for `Branch resources registered after a Raft leader change` on each resource manager before submitting new work.

With Seata 2.6.0, NamingServer and Seata Go v2.2.0, all eight service processes re-registered through two leader changes without restarting. The former leader rejoined as a follower before the second outage. PostgreSQL AT and both XA pairs each retained orders 1, 3 and 5 with stock 4. Both AT undo logs drained. Each XA pair then rejected orders 7–10 and committed order 11, leaving stock 3. `XA RECOVER` and `pg_prepared_xacts` showed no prepared branches. The same rollback sequence passed with the stock service using a standalone `seata.Branch` pool for each database.

Seata Go v2.2.0 can retain a rollback flag when an XA connection is reused. In the MySQL drill, repeated rollbacks left a branch `ACTIVE` and the next order returned 503. For `mode: xa`, GBL retires each connection on return to the shared default primary pool or standalone Seata pool. This overrides the idle count and lifetime for that pool and adds connection setup cost. The open connection limit still applies. A checked-out transaction keeps its connection. Replicas, named sources and other modes retain their pool settings.

TCC confirmed odd orders and cancelled even ones. Persistent Saga recorded successful payments and released declined reservations. Verify `Saga release` and `Saga report acknowledged by TC` together. In this run the compensation column was NULL even after release. This first exercise sent new requests before and after election.

### Leader loss during a transaction

With three Seata 2.6.0 TCs and Seata Go v2.2.0, the MySQL and PostgreSQL AT and XA services completed both branches before the leader stopped. Each HTTP 503 left the outcome unconfirmed. All four transactions rolled back. A second run stopped both services before the decision and changed the leader while they were down. Each pair still had two pending branches before restart. After restart, both AT undo tables drained, `XA RECOVER` and `pg_prepared_xacts` were empty, and new orders could commit or roll back.

Seata Go can select an offline metadata address on cold start. If a TC is known to be down, validate the two surviving endpoints with the [recovery check](https://github.com/gblgo/examples/tree/main/microservices/seata) and put the resulting `server-addr` in a protected copy of the client config. Keep all three server peers configured. Restore the full client list after the three views agree. Reconcile the original order and both databases before retrying.

### TCC and Saga after a process restart

The [TCC and Saga demos](https://github.com/gblgo/examples/tree/main/microservices/seata) keep business reservations in memory. This separate crash drill used durable MySQL reservation records and the SDK's MySQL Saga store. TCC received the cancellation callback after restart and released the original reservation. Reloading a completed Saga via `ForwardSaga` preserved its two step records without repeating the demo payment.

**Interrupted Saga compensation did not pass with Seata Go v2.2.0.** The process stopped after `Reserve` succeeded, with `Pay` running. After 60 seconds of SDK retries, explicit compensation still returned a recovery conflict. The workflow stayed at `RU` and the reservation remained held. Reconcile the payment provider, reservation, state history and TC before intervening. Never replay a payment solely because a call failed or clear a recovery lock by hand.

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
| `mode` | `at` (default), `xa`, `tcc` or `saga` |
| `mysql-dsn`, `postgres-dsn` | Optional standalone AT/XA pool. Mutually exclusive with the shared datasource |
| `saga-resources`, `saga-config` | Required JSON file list in Saga mode and optional native engine settings path |

The following example uses MySQL AT. Boot selects the driver for the configured mode. [GORM and mappers](/docs/database) share the pool with `seata.DB()`. Independent ORM connections, published messages and external HTTP side effects are outside automatic AT rollback.

## Declarative transactions

`@GlobalTransactional` and `@Transactional` wrap functions in their original package. The `placeOrder` function below can stay private in a subpackage. Choose one transaction annotation per function. Use a non-generic package function with a body. Receiver methods are ineligible. Name every parameter, avoid `_` and put `error` last if present. Export the function for direct calls across packages.

The [order handler](https://github.com/gblgo/examples/blob/main/microservices/seata/order-service/main.go) starts the outer global transaction. `insertOrder` calls a parameterized `@Insert` inside `@Transactional` and `stock` is a declarative client. The stock service deducts inventory under `@Transactional` and returns an error when zero rows change. Propagate failures back to the global boundary.

```go
// @GlobalTransactional(timeout="15s")
func placeOrder(id int64, quantity int) error {
	if err := insertOrder(id, quantity); err != nil {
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
| `seata.Branch(fn)` | Opens an AT or XA branch inside the global transaction. AT commits locally and XA prepares the branch. The coordinator decides the global outcome |
| `seata.XId()` | Returns the current global transaction identifier, or an empty string outside a transaction |
| `seata.DB()` | Returns `(*sql.DB, error)`. Boot owns pool shutdown |

Start the global transaction before local work. Do not open a new global transaction or a second SQL branch inside a local transaction. Synchronous calls propagate the transaction context. [Async tasks](/docs/async) do not inherit it.

## Verify commit and rollback

Run `gbl run .` in `stock-service` and then in `order-service`. Starting with fresh test data, send the following requests in order.

```bash
curl -i -X POST http://127.0.0.1:9831/orders/1/2
curl -i -X POST http://127.0.0.1:9831/orders/2/9
curl -i -X POST http://127.0.0.1:9831/orders/1/2
```

Expect `200`, then `409` for insufficient stock and `409` for the duplicate order. After the second phase, only order 1 should remain and stock should be 8. See the [Nacos and Seata example](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos) to exercise discovery and live configuration too.

- `ErrMissingXId` indicates a missing transaction. Check both participants, synchronous execution and `seata.XId()`.
- `ErrUnavailable` means the component is inactive. `ErrNoDataSource` indicates that no AT/XA data source is configured.
- `errors.Is(err, seata.ErrOutcome)` means the outcome is unconfirmed. Reconcile coordinator state and the original order before retrying.
