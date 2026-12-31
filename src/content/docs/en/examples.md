# Official examples

The [examples repository](https://github.com/gblgo/examples/tree/main/microservices) contains single applications and multi-service projects. The first column below opens the source and README. The second opens the corresponding guide.

Adding an integration to an existing service? See [Add dependencies to a project](/docs/dependencies) for install commands, Go imports and YAML switches.

## Run your first service

Use Go 1.27 or later, Git and the [GBL CLI](/docs/cli). Clone just the `examples` repository. Go resolves published dependencies from each example's `go.mod`. Start with the logging example, which runs without external services.

```powershell
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
git clone https://github.com/gblgo/examples.git
Set-Location examples/microservices/logging
go mod tidy
go mod verify
gbl run .
```

If you already have the examples, skip the clone and open the appropriate directory. Before the first run of each example module, run `go mod tidy` and `go mod verify` in the directory containing `go.mod`. Start each service from the directory containing its `main.go`. Services sharing a module only need this dependency setup once.

Open the [order endpoint](http://127.0.0.1:9821/orders/42) from another terminal or browser. Expect `ok` and a redacted order event in `logging/logs/app.log`. Stop with Ctrl+C.

## Find an example

| Source and instructions | Guide | Requirements |
| --- | --- | --- |
| [Zap + Lumberjack](https://github.com/gblgo/examples/tree/main/microservices/logging) | [Log rotation and redaction](/docs/zap) | No external service |
| [JWT + Casbin](https://github.com/gblgo/examples/tree/main/microservices/security) | [File and database authorization policies](/docs/security) | Local key pair |
| [OSS / MinIO](https://github.com/gblgo/examples/tree/main/microservices/storage) | [Object operations and signed URLs](/docs/storage) | Dedicated OSS or MinIO buckets, or both |
| [Swagger UI](https://github.com/gblgo/examples/tree/main/microservices/swagger) | [OpenAPI validation and shared models](/docs/swagger) | No external service |
| [GoLand / VS Code](https://github.com/gblgo/examples/tree/main/microservices/ide) | [Group debugging](/docs/ide) | Two local processes |
| [Database / GORM](https://github.com/gblgo/examples/tree/main/microservices/database) | [Native SQL, DBResolver and transactions](/docs/database) | CGO and a C compiler for SQLite |
| [MySQL](https://github.com/gblgo/examples/tree/main/microservices/database) | [GTID replication, read routing and replica recovery](/docs/database) | MySQL 8 source, two replicas and a reporting database |
| [PostgreSQL](https://github.com/gblgo/examples/tree/main/microservices/database/postgres) | [Multiple sources, replication lag, promotion and reconnection](/docs/database) | Business and reporting databases, plus two streaming standbys for the cluster profile |
| [Redis](https://github.com/gblgo/examples/tree/main/microservices/redis) | [Replica reads and Redis Cluster failover](/docs/redis) | Standalone, fixed replicas, Sentinel or Cluster |
| [Nacos](https://github.com/gblgo/examples/tree/main/microservices/alibaba) | [Leader election, configuration refresh and discovery](/docs/nacos) · [Go/Java calls](/docs/microservices) | Nacos, plus Java for interop |
| [Sentinel / OTel / Prometheus](https://github.com/gblgo/examples/tree/main/microservices/governance) | [Traffic control](/docs/sentinel) · [Tracing](/docs/opentelemetry) · [Metrics](/docs/prometheus) | Static addresses, optional collector |
| [Custom queue](https://github.com/gblgo/examples/tree/main/microservices/governance/order-service) | [`@Async` and `@Worker`](/docs/async) | Reuse both governance services |
| [RocketMQ](https://github.com/gblgo/examples/tree/main/microservices/rocketmq) | [Proxy and Broker failover with deduplication](/docs/rocketmq) | RocketMQ 5.x and Proxy, plus a Controller for Broker election |
| [Seata](https://github.com/gblgo/examples/tree/main/microservices/seata) | [AT, XA, TCC, Saga and Raft](/docs/seata) | Seata Server. AT/XA also require MySQL or PostgreSQL. Raft requires NamingServer |
| [Nacos + Seata](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos) | [Config reload](/docs/nacos) · [Transactions](/docs/seata) | Nacos, Seata Server and MySQL 8 |
| [Docker / Kubernetes](https://github.com/gblgo/examples/tree/main/microservices/governance/deploy) | [Probes and rolling updates](/docs/deployment) | Docker or a Kubernetes cluster |

## Troubleshooting

- **Missing modules or unexpected local versions**. Run `go env GOWORK`. An empty result or `off` is normal for a standalone install. If it points to an old `go.work`, retry with `$env:GOWORK = 'off'` in a new PowerShell session. Follow the [local workspace instructions](https://github.com/gblgo/examples/tree/main/microservices#run-from-sibling-checkouts) only when developing framework sources alongside the examples.
- **Published module download or checksum failure**. For a temporary proxy 404, open a new PowerShell session and set `$env:GOPROXY = "https://proxy.golang.org|https://goproxy.cn"`. Retry with `go mod download github.com/gblgo/contrib/database@v0.2.0`. Keep `GOSUMDB=sum.golang.org` enabled. The proxy setting applies only to that session.
- **Routes missing**. Run `gbl run .` in the service directory containing `main.go` so the CLI scans annotations and generates proxies. Launch each service separately.
- **Unexpected port or configuration**. Check for `application.yaml` in the process working directory, then inspect environment variables such as `GBL_PROFILES_ACTIVE` and `GBL_SERVER_PORT`. Use distinct ports for each process.

Explanatory comments are in English and Chinese. Use isolated test resources for external services and clean up data as described in each README.
