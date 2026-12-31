# Zap 日志与 Lumberjack 文件轮转

在自己的服务里用 Zap 输出结构化日志，使用随适配器提供的 Lumberjack 轮转文件。下面的订单接口可以单独运行，也可对照[官方示例](https://github.com/gblgo/examples/tree/main/microservices/logging)。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/logging/zap@v0.2.0
```

在入口使用 `_ "github.com/gblgo/contrib/logging/zap"`，开启 `gbl.logging.enabled`。无需单独安装轮转包。移除同一进程中自行调用的 `gbl.SetLogger`，避免争用唯一的日志入口。文件目录须允许进程写入。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 注册日志组件

匿名导入 `github.com/gblgo/contrib/logging/zap` 注册组件，继续用 [GBL 日志接口](/docs/logging)打印业务事件。邮箱单独作为字段传入，便于按字段名脱敏。

```go
package main

import (
	_ "github.com/gblgo/contrib/logging/zap"
	"github.com/gblgo/gbl"
)

// @Get("/orders/{id}")
func order(id int64) string {
	gbl.Info("Order requested", "orderId", id, "email", "reader@example.invalid")
	return "ok"
}

func main() { gbl.Run() }
```

在工作目录的 `application.yaml` 中设置 `gbl.logging.enabled: true`。默认向标准错误输出 JSON，控制台横幅保留原始排版。示例同时开启文件和访问日志。

```yaml
gbl:
  server:
    port: 9821
  logging:
    enabled: true
    level: info
    format: json
    console: true
    file:
      enabled: true
      path: logs/app.log
      max-size: 10
      max-backups: 3
      max-age: 7
      compress: true
    access-log:
      enabled: true
    redact-fields: [email]
```

## 检查输出

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

在另一个终端发起请求。

```bash
curl http://127.0.0.1:9821/orders/42
```

接口返回 `ok`。打开 `logs/app.log`，每行都是一条 JSON 记录。

- 启动横幅是一条记录，其中的换行符经过转义。
- `Order requested` 包含 `orderId: 42` 和 `email: [REDACTED]`。不要把敏感值拼入消息文本或放入嵌套对象。
- `http` 包含 `method`、`route`、`status` 和 `durationMs`。本次路由为 `/orders/{id}`。存在活动的 OpenTelemetry 链路时还会附带追踪标识。

`max-size` 单位为 MiB，`max-age` 单位为天。上面的配置最多保留 3 份压缩备份，最长 7 天。每个进程独占一个日志文件。若只采集 JSON 文件，保持文件输出开启并设置 `console: false`。

## 本地配置与 Nacos

也可将 `gbl.logging` 配置放进 [Nacos](/docs/nacos) 的远程文档。将连接 Nacos 所需的地址和配置标识保留在本地。

Boot 读取配置时暂存早期事件，最多 1,024 条、总计 1 MiB。最终配置确定后，Boot 先于常规组件装配日志，回放暂存事件，并通过选中的 Logger 打印横幅。超出缓存限制会报告丢弃情况。手动调用 `gbl.SetLogger` 的优先级更高。选择日志组件前若配置加载或日志初始化失败，默认 Logger 会报告启动失败。

运行中可刷新级别（`debug`、`info`、`warn`、`error`）、访问日志开关和脱敏字段。切换组件、文件路径、格式或轮转策略需要重启。关闭服务时，日志组件在常规组件之后释放。

GBL 和适配器自身共用这个 Logger。进程内 SDK 有公开日志接口时，由对应适配器按支持情况接入。独立运行的 Nacos、Sentinel 等服务自行管理日志。Go 的全局 `log` 与 `slog` 设置保持不变。
