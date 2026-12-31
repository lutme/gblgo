# Add dependencies to a project

Start in an empty directory or extend an existing Go service. The Swagger UI walkthrough needs only Go on your machine. Use the reference below to pick other components. No example repository is required.

## 1. Check your project and CLI

Use Go 1.27 or later. Install the CLI once per development machine in Go’s binary directory. Check the version after upgrading.

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

For an existing project, run `go env GOMOD GOWORK` in the application directory and check the selected module. Add dependencies once per module, even if several services share it. Run these three lines only for a new project, replacing `example.com/shop` with your module path.

```bash
mkdir shop
cd shop
go mod init example.com/shop
```

## 2. Add packages to go.mod

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/swagger@v0.2.0
```

The first command adds the core. The second adds Swagger and pulls in Boot transitively. If the core is already installed, use just the second command. Check `go list -m all` before pinning versions in an existing application. Requesting an older version can change other dependency selections.

## 3. Register the component in the entry package

In a new module, save `main.go` next to `go.mod`. In an existing application add the blank import to the existing entry package and keep the original main function and routes. `go get` manages dependencies. An import compiled into the binary runs the adapter registration.

```go
package main

import (
    _ "github.com/gblgo/contrib/swagger"
    "github.com/gblgo/gbl"
)

// @Get("/ping")
func ping() string { return "pong" }

func main() { gbl.Run() }
```

Use `_` for registration alone. Use a regular import to call functions such as `redis.Get`. Keep one form per package in a file. When only generated annotations need an adapter, keep a blank import in your source so module cleanup retains it.

## 4. Configure, start and verify

Create `application.yaml` in the process working directory. For example, if you run the service from `cmd/shop` with `cmd/shop/main.go`, place the file there. Merge keys into any existing configuration. Keep a single `gbl` mapping and preserve unrelated server settings.

```yaml
gbl:
  server:
    port: 9824
  swagger:
    enabled: true
    title: Shop API
    version: "1.0.0"
```

Save the imports, run the first two commands at the module root, then run the last command from the directory with `main.go`. Track both `go.mod` and `go.sum` in the application repository.

```bash
go mod tidy
go mod verify
gbl run .
```

Run these commands in another terminal. Expect `pong` and an OpenAPI document containing `/ping`. Open [Swagger UI](http://127.0.0.1:9824/swagger). Restart with `gbl run .` after changing annotations. Use `gbl build .` from the entry directory for deployment.

```bash
curl -fsS http://127.0.0.1:9824/ping
curl -fsS http://127.0.0.1:9824/openapi.json
```

## Package, import and configuration reference

Pick only the rows you need. Place the third column inside `import (...)`. Set each applicable switch to `true` using nested YAML. Follow the component links for connection details, files and permissions.

| Feature | Command at module root | Go import | Switch or entry |
| --- | --- | --- | --- |
| [GBL core](/docs/getting-started) | `go get github.com/gblgo/gbl@v0.2.0` | `"github.com/gblgo/gbl"` | `gbl.Run()` |
| [Boot configuration](/docs/boot-overview) | `go get github.com/gblgo/gbl/boot@v0.2.0` | `_ "github.com/gblgo/gbl/boot"` | `application.yaml` |
| [Static discovery](/docs/microservices) | `go get github.com/gblgo/cloud/discovery@v0.2.0` | `"github.com/gblgo/cloud/discovery"` | `discovery.NewStatic` |
| [HTTP client](/docs/microservices) | `go get github.com/gblgo/cloud/client@v0.2.0` | `_ "github.com/gblgo/cloud/client"` | `gbl.cloud.client.enabled` |
| [Nacos discovery](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/nacos"` | `gbl.cloud.nacos.discovery.enabled` |
| [Nacos configuration](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/nacos"` | `gbl.cloud.nacos.config.enabled` |
| [Sentinel](/docs/sentinel) | `go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/sentinel"` | `gbl.cloud.sentinel.enabled` |
| [Seata](/docs/seata) | `go get github.com/gblgo/cloud-alibaba/seata@v0.2.0` | `"github.com/gblgo/cloud-alibaba/seata"` | `gbl.cloud.seata.enabled` |
| [Redis](/docs/redis) | `go get github.com/gblgo/contrib/cache/redis@v0.2.0` | `"github.com/gblgo/contrib/cache/redis"` | `gbl.cache.redis.enabled` |
| [SQL pools](/docs/database) | `go get github.com/gblgo/contrib/database@v0.2.0` | `"github.com/gblgo/contrib/database"` | `gbl.datasource.enabled` |
| [GORM and mappers](/docs/database) | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` | `orm "github.com/gblgo/contrib/orm/gorm"` | `gbl.orm.gorm.enabled` |
| [OpenTelemetry](/docs/opentelemetry) | `go get github.com/gblgo/contrib/observability/otel@v0.2.0` | `_ "github.com/gblgo/contrib/observability/otel"` | `gbl.observability.otel.enabled` |
| [Prometheus](/docs/prometheus) | `go get github.com/gblgo/contrib/observability/prometheus@v0.2.0` | `_ "github.com/gblgo/contrib/observability/prometheus"` | `gbl.observability.prometheus.enabled` |
| [Zap + Lumberjack](/docs/zap) | `go get github.com/gblgo/contrib/logging/zap@v0.2.0` | `_ "github.com/gblgo/contrib/logging/zap"` | `gbl.logging.enabled` |
| [JWT](/docs/security) | `go get github.com/gblgo/contrib/security/jwt@v0.2.0` | `"github.com/gblgo/contrib/security/jwt"` | `gbl.security.jwt.enabled` |
| [Casbin](/docs/security) | `go get github.com/gblgo/contrib/security/casbin@v0.2.0` | `_ "github.com/gblgo/contrib/security/casbin"` | `gbl.security.casbin.enabled` |
| [Swagger UI](/docs/swagger) | `go get github.com/gblgo/contrib/swagger@v0.2.0` | `_ "github.com/gblgo/contrib/swagger"` | `gbl.swagger.enabled` |
| [RocketMQ](/docs/rocketmq) | `go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0` | `"github.com/gblgo/contrib/mq/rocketmq"` | `gbl.mq.rocketmq.enabled` |
| [OSS](/docs/storage) | `go get github.com/gblgo/contrib/storage/oss@v0.3.0` | `"github.com/gblgo/contrib/storage/oss"` | `gbl.storage.oss.enabled` |
| [MinIO](/docs/storage) | `go get github.com/gblgo/contrib/storage/minio@v0.3.0` | `"github.com/gblgo/contrib/storage/minio"` | `gbl.storage.minio.enabled` |

Database access also needs a SQL driver or GORM dialect. Both observability packages share `contrib/observability` and have separate switches. OSS and MinIO have independent modules. Installing client packages does not provision servers, databases, topics or buckets.

## Troubleshoot or remove an integration

```bash
go env GOMOD GOWORK GOPROXY GOSUMDB
go list -m all
go mod why -m github.com/gblgo/contrib/swagger
go mod verify
```

- For a 404, check the full module path and version. The repository tag may be `database/v0.2.0`, while Go expects `github.com/gblgo/contrib/database@v0.2.0`. If the checksum service is temporarily unavailable, check proxy and checksum connectivity and retry with verification enabled.
- If tidy removes a dependency, check the saved import. A subpackage appears under its module, e.g. `gbl/boot/config` belongs to `gbl/boot`. Check for local replacements or a workspace overriding a release.
- If the component is inactive, check the entry package, working directory, YAML nesting, environment overrides and active profile. An enabled switch cannot import a package. See [CLI diagnostics](/docs/cli) for version and PATH issues.
- To remove a component, disable it locally and remotely, remove its calls, annotations and imports, then run `go mod tidy`, `go mod verify` and `gbl build .`. Retain modules still needed by other components.
