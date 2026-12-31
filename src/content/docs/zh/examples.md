# 官方示例

[示例仓库](https://github.com/gblgo/examples/tree/main/microservices)包含可独立启动的应用和多服务项目。表中第一列打开示例源码和 README，第二列打开对应的使用指南。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

## 先跑通一个服务

只需 Go 1.27 或更高版本、Git 和 [GBL CLI](/docs/cli)。普通用户只克隆 `examples` 仓库，Go 会按各示例的 `go.mod` 下载已发布的依赖。先用日志示例验证安装，它不依赖外部服务。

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

如果已经下载了示例，跳过 `git clone` 并进入对应目录。每个示例模块第一次运行时，在包含 `go.mod` 的目录执行 `go mod tidy` 和 `go mod verify`，再进入包含 `main.go` 的服务目录启动。多服务示例中，共用同一个 `go.mod` 的服务只需准备一次依赖。

在第二个终端访问 [订单接口](http://127.0.0.1:9821/orders/42)。看到 `ok` 后，在 `logging/logs/app.log` 查看脱敏的订单事件。按 Ctrl+C 停止。

## 按场景查找

| 源码与运行步骤 | 使用指南 | 准备条件 |
| --- | --- | --- |
| [Zap + Lumberjack](https://github.com/gblgo/examples/tree/main/microservices/logging) | [日志与脱敏](/docs/zap) | 无外部服务 |
| [JWT + Casbin](https://github.com/gblgo/examples/tree/main/microservices/security) | [文件与数据库策略授权](/docs/security) | 本地生成密钥 |
| [OSS / MinIO](https://github.com/gblgo/examples/tree/main/microservices/storage) | [读写和签名](/docs/storage) | OSS 或 MinIO 专用桶，也可同时启用两者 |
| [Swagger UI](https://github.com/gblgo/examples/tree/main/microservices/swagger) | [OpenAPI 校验与模型复用](/docs/swagger) | 无外部服务 |
| [GoLand / VS Code](https://github.com/gblgo/examples/tree/main/microservices/ide) | [联合调试](/docs/ide) | 两个本地进程 |
| [Database / GORM](https://github.com/gblgo/examples/tree/main/microservices/database) | [原生 SQL、DBResolver 与事务](/docs/database) | 默认 SQLite 需要 CGO 和 C 编译器 |
| [MySQL](https://github.com/gblgo/examples/tree/main/microservices/database) | [GTID 复制、读写分离与副本恢复](/docs/database) | MySQL 8 一主两从和独立报表库 |
| [PostgreSQL](https://github.com/gblgo/examples/tree/main/microservices/database/postgres) | [多数据源、复制延迟、主库提升和重连](/docs/database) | 业务库和独立报表库，集群模式另需两个流复制备库 |
| [Redis](https://github.com/gblgo/examples/tree/main/microservices/redis) | [读写分离与集群切主](/docs/redis) | 单机、固定主从、哨兵或集群 |
| [Nacos](https://github.com/gblgo/examples/tree/main/microservices/alibaba) | [选主、配置刷新与发现](/docs/nacos) · [Go/Java 互调](/docs/microservices) | Nacos，跨语言调用另需 Java |
| [Sentinel / OTel / Prometheus](https://github.com/gblgo/examples/tree/main/microservices/governance) | [限流与熔断](/docs/sentinel) · [追踪](/docs/opentelemetry) · [指标](/docs/prometheus) | 静态地址，可按需接入采集器 |
| [自定义任务队列](https://github.com/gblgo/examples/tree/main/microservices/governance/order-service) | [`@Async` 与 `@Worker`](/docs/async) | 复用治理示例的两个服务 |
| [RocketMQ](https://github.com/gblgo/examples/tree/main/microservices/rocketmq) | [Proxy 与 Broker 切换、消费去重](/docs/rocketmq) | RocketMQ 5.x 和 Proxy，Broker 选主另需 Controller |
| [Seata](https://github.com/gblgo/examples/tree/main/microservices/seata) | [AT、XA、TCC、Saga 和 Raft](/docs/seata) | Seata Server，AT/XA 还需 MySQL 或 PostgreSQL，Raft 另需 NamingServer |
| [Nacos + Seata](https://github.com/gblgo/examples/tree/main/microservices/seata/nacos) | [配置刷新](/docs/nacos) · [事务](/docs/seata) | Nacos、Seata Server、MySQL 8 |
| [Docker / Kubernetes](https://github.com/gblgo/examples/tree/main/microservices/governance/deploy) | [健康检查与滚动更新](/docs/deployment) | Docker 或 Kubernetes 集群 |

## 常见问题

- **找不到模块或误用了本地版本**。运行 `go env GOWORK`。常规安装时，空值或 `off` 都是正常的。若指向旧的 `go.work`，可以在新 PowerShell 终端执行 `$env:GOWORK = 'off'` 后重试。仅当需要同时修改框架源码时，才按[本地联调说明](https://github.com/gblgo/examples/tree/main/microservices#run-from-sibling-checkouts)设置工作区。
- **已发布模块下载或校验失败**。代理暂时返回 404 时，可在新的 PowerShell 终端设置 `$env:GOPROXY = "https://proxy.golang.org|https://goproxy.cn"`，执行 `go mod download github.com/gblgo/contrib/database@v0.2.0` 重试。保留 `GOSUMDB=sum.golang.org`。代理设置仅影响本次会话。
- **路由未注册**。从含 `main.go` 的服务目录运行 `gbl run .`，由 CLI 扫描注解并生成代理。多服务示例按服务分别启动。
- **端口或配置不生效**。确认进程工作目录有 `application.yaml`，再检查 `GBL_PROFILES_ACTIVE` 和 `GBL_SERVER_PORT` 等环境变量。不同进程需使用不同端口。

示例中的说明性注释提供中英文两种版本。连接外部服务前请使用隔离的测试资源，并按各目录的 README 清理创建的数据。
