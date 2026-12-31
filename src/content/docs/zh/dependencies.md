# 在项目中添加依赖

从一个空目录开始，或直接给已有 Go 服务添加组件。下面用 Swagger UI 验证安装、注册和配置全过程，只需本机 Go 环境。其他组件从下方速查表选取，不需要下载示例仓库。

## 1. 确认项目和命令行工具

使用 Go 1.27 或更高版本。CLI 安装到 Go 的可执行文件目录，每台开发机安装一次。升级后重新检查版本。

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

已有项目在应用目录运行 `go env GOMOD GOWORK`，确认输出指向目标模块。多个服务共用一个 `go.mod` 时只需在该模块添加一次依赖。各自有 `go.mod` 时分别操作。只有新建项目才执行以下三行，用自己的模块路径替换 `example.com/shop`。

```bash
mkdir shop
cd shop
go mod init example.com/shop
```

## 2. 选择包，加入 go.mod

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/swagger@v0.2.0
```

第一行引入框架核心。第二行引入 Swagger 及它依赖的 Boot，Go 同时解析传递依赖。已有核心的项目只需执行第二行。要固定已有项目的版本，先检查 `go list -m all`，显式指定更低版本可能改变其他依赖的选择。

## 3. 在入口注册组件

新项目在 `go.mod` 旁创建 `main.go`。已有项目把匿名导入合并到现有入口，保留原来的 `main` 和路由。`go get` 只管理依赖，编译进程序的导入才会在启动前执行注册。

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

只依赖初始化逻辑时使用 `_`。要调用包的函数时使用普通导入，例如 `redis.Get`。同一文件内只保留一种写法。CLI 生成的代理不会替代所有源代码导入，只有注解引用的适配器应保留匿名导入。

## 4. 配置、启动与验证

在进程工作目录创建 `application.yaml`。若入口是 `cmd/shop/main.go` 且从 `cmd/shop` 启动，文件也放到该目录。已有配置时合并键，避免重复定义 `gbl` 或覆盖整个 `server`。

```yaml
gbl:
  server:
    port: 9824
  swagger:
    enabled: true
    title: Shop API
    version: "1.0.0"
```

保存导入后，在模块根目录执行前两行。最后一行在含 `main.go` 的目录执行。将更新后的 `go.mod` 和 `go.sum` 一起纳入应用的版本控制。

```bash
go mod tidy
go mod verify
gbl run .
```

另开终端请求以下地址。第一条应返回 `pong`，第二条应包含 `/ping`。打开 [Swagger UI](http://127.0.0.1:9824/swagger) 检查接口。修改路由注解后重新执行 `gbl run .`，部署时在入口目录执行 `gbl build .`。

```bash
curl -fsS http://127.0.0.1:9824/ping
curl -fsS http://127.0.0.1:9824/openapi.json
```

## 依赖、导入与开关速查

只选需要的行。第三列写在 `import (...)` 里，第四列的开关用嵌套 YAML 设置为 `true`。开关之外还需要的连接参数、文件和权限见各行的组件链接。

| 功能 | 在模块目录执行 | Go 导入 | 开关或入口 |
| --- | --- | --- | --- |
| [GBL 核心](/docs/getting-started) | `go get github.com/gblgo/gbl@v0.2.0` | `"github.com/gblgo/gbl"` | `gbl.Run()` |
| [Boot 配置](/docs/boot-overview) | `go get github.com/gblgo/gbl/boot@v0.2.0` | `_ "github.com/gblgo/gbl/boot"` | `application.yaml` |
| [静态服务发现](/docs/microservices) | `go get github.com/gblgo/cloud/discovery@v0.2.0` | `"github.com/gblgo/cloud/discovery"` | `discovery.NewStatic` |
| [HTTP 客户端](/docs/microservices) | `go get github.com/gblgo/cloud/client@v0.2.0` | `_ "github.com/gblgo/cloud/client"` | `gbl.cloud.client.enabled` |
| [Nacos 注册发现](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/nacos"` | `gbl.cloud.nacos.discovery.enabled` |
| [Nacos 配置中心](/docs/nacos) | `go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/nacos"` | `gbl.cloud.nacos.config.enabled` |
| [Sentinel](/docs/sentinel) | `go get github.com/gblgo/cloud-alibaba/sentinel@v0.2.0` | `_ "github.com/gblgo/cloud-alibaba/sentinel"` | `gbl.cloud.sentinel.enabled` |
| [Seata](/docs/seata) | `go get github.com/gblgo/cloud-alibaba/seata@v0.2.0` | `"github.com/gblgo/cloud-alibaba/seata"` | `gbl.cloud.seata.enabled` |
| [Redis](/docs/redis) | `go get github.com/gblgo/contrib/cache/redis@v0.2.0` | `"github.com/gblgo/contrib/cache/redis"` | `gbl.cache.redis.enabled` |
| [SQL 连接池](/docs/database) | `go get github.com/gblgo/contrib/database@v0.2.0` | `"github.com/gblgo/contrib/database"` | `gbl.datasource.enabled` |
| [GORM 与 Mapper](/docs/database) | `go get github.com/gblgo/contrib/orm/gorm@v0.2.0` | `orm "github.com/gblgo/contrib/orm/gorm"` | `gbl.orm.gorm.enabled` |
| [OpenTelemetry](/docs/opentelemetry) | `go get github.com/gblgo/contrib/observability/otel@v0.2.0` | `_ "github.com/gblgo/contrib/observability/otel"` | `gbl.observability.otel.enabled` |
| [Prometheus](/docs/prometheus) | `go get github.com/gblgo/contrib/observability/prometheus@v0.2.0` | `_ "github.com/gblgo/contrib/observability/prometheus"` | `gbl.observability.prometheus.enabled` |
| [Zap + Lumberjack](/docs/zap) | `go get github.com/gblgo/contrib/logging/zap@v0.2.0` | `_ "github.com/gblgo/contrib/logging/zap"` | `gbl.logging.enabled` |
| [JWT](/docs/security) | `go get github.com/gblgo/contrib/security/jwt@v0.2.0` | `"github.com/gblgo/contrib/security/jwt"` | `gbl.security.jwt.enabled` |
| [Casbin](/docs/security) | `go get github.com/gblgo/contrib/security/casbin@v0.2.0` | `_ "github.com/gblgo/contrib/security/casbin"` | `gbl.security.casbin.enabled` |
| [Swagger UI](/docs/swagger) | `go get github.com/gblgo/contrib/swagger@v0.2.0` | `_ "github.com/gblgo/contrib/swagger"` | `gbl.swagger.enabled` |
| [RocketMQ](/docs/rocketmq) | `go get github.com/gblgo/contrib/mq/rocketmq@v0.2.0` | `"github.com/gblgo/contrib/mq/rocketmq"` | `gbl.mq.rocketmq.enabled` |
| [OSS](/docs/storage) | `go get github.com/gblgo/contrib/storage/oss@v0.3.0` | `"github.com/gblgo/contrib/storage/oss"` | `gbl.storage.oss.enabled` |
| [MinIO](/docs/storage) | `go get github.com/gblgo/contrib/storage/minio@v0.3.0` | `"github.com/gblgo/contrib/storage/minio"` | `gbl.storage.minio.enabled` |

数据库还要导入 SQL 驱动或 GORM 方言。两个观测包同属 `contrib/observability`，可以分别启用。OSS 和 MinIO 是独立模块。安装客户端包不会创建数据库、消息主题、存储桶或部署服务端。

## 依赖排查与移除

```bash
go env GOMOD GOWORK GOPROXY GOSUMDB
go list -m all
go mod why -m github.com/gblgo/contrib/swagger
go mod verify
```

- `go get` 返回 404 时核对完整模块路径和版本。仓库标签可能是 `database/v0.2.0`，命令仍写 `github.com/gblgo/contrib/database@v0.2.0`。若校验服务报告暂不可用，请检查代理与校验服务连通性，恢复后重试，保留校验。
- `go mod tidy` 后依赖消失时确认代码已保存、入口确实导入该包。子包的版本记录在所属模块下，如 `gbl/boot/config` 对应 `gbl/boot`。检查 `go.work` 和本地 `replace` 是否遮住发布版。
- 组件未启动时先核对入口、工作目录、配置层级、环境变量和激活的 profile。只写开关无法引入 Go 包。出现 CLI 版本不符或命令找不到时参阅 [CLI 排查](/docs/cli)。
- 移除时先停用本地与远程配置，删除业务调用、相关注解和导入，再执行 `go mod tidy`、`go mod verify` 和 `gbl build .`。保留其他组件仍依赖的模块。
