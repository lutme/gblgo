# 部署与构建

所有应用路由都通过注解与 GBL CLI 在构建期注册。生产部署直接运行独立二进制；不需要应用源码、GBL CLI 或 DWARF，支持 `-trimpath` 和符号/调试信息剥除。

## 使用 CLI 构建

在构建环境中[安装独立 CLI](/docs/cli)。需要 Go **1.27+**、已有 `go.mod` 与可构建的 main 包，并依赖 `github.com/gblgo/gbl`。从应用 main 包目录执行，使用包目标 `.`：

```bash
gbl build -trimpath -ldflags="-s -w" -o app .
```

Unix 运行 `./app`；Windows 构建时改成 `-o app.exe`，用 `./app.exe` 或 PowerShell 的 `.\app.exe` 启动。

不要用 `main.go` 等命名文件目标，诊断为：

```text
named Go file "main.go" would omit generated routes; use a package target such as . or ./...
```

CLI 生成包含 method、path、handler 和参数名的 `RegisterRoutes([]Route{...})`，通过 overlay 参与 Go 构建；源码在 checkout 外，不改应用 Go 文件。`RegisterRoutes` / `Route` 是生成协议，不是手动注册流程。`Run()` 即使没有路由也必须有生成表；普通 `go run .` 缺少表会启动失败，普通 `go build` / `go test` 不扫描注解。

| 构建设置 | 当前行为 |
|---|---|
| `-trimpath` | 支持，参数名来自编译进二进制的表 |
| `-ldflags="-s -w"` | 支持，不依赖符号表或 DWARF 做绑定 |
| GBL CLI overlay | 构建输入，最终产物无需 overlay 或生成源码 |
| 自定义 `-overlay` / `-C` | CLI 拒绝；从 main 包目录执行，不叠加另一套输入 |

没有运行期源码扫描、源码后备或 PC 校验。开发与生产都使用相同的注解生成流程；部署前仍应对**最终产物**验证启动、路由与停机。

## 参数名与请求结构体

标量业务参数、多个 JSON 业务参数与文件参数需要可用名称，CLI 从普通函数声明提供。单个自描述结构体使用字段绑定名；这不是为了规避 strip 限制，也不会放宽签名规则。

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type SearchQuery struct {
    Keyword string
    Limit   int
}

func main() {
    gbl.Run()
}

// @Get("/search")
func search(q SearchQuery) string {
    return fmt.Sprintf("keyword=%s limit=%d", q.Keyword, q.Limit)
}
```

用上面的 CLI build 命令构建，启动后访问 `/search?keyword=gbl&limit=5`。普通包函数才可标注路由，外包 handler 必须导出；main/init/方法/泛型不能标路由。完整参数规则见[Handler](/docs/handlers)。

## 测试与二进制覆盖率

```bash
gbl test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
```

test 注册通过 `_test.go` 注入，不进入生产 profile。instrumented build/run 用 covertool 排除生成注册并保留原有 `-toolexec`，只保留应用 instrumentation。

二进制覆盖率流程（Bash；覆盖率目录必须存在）：

```bash
gbl build -cover -o app .
mkdir -p coverage-data
GOCOVERDIR="$PWD/coverage-data" ./app
```

在另一个终端请求接口，然后 Ctrl+C 或调用 `Shutdown` **优雅停止**，不要强杀进程。进程结束后转换：

```bash
go tool covdata textfmt -i=coverage-data -o=coverage.out
go tool cover -func=coverage.out
```

Windows 使用 `app.exe` 并按所用 shell 设置 `GOCOVERDIR`。生成注册不计入生产覆盖率，更多 CLI test/run 说明见[CLI](/docs/cli)。

## TLS 与运行配置

以下是 main 内的配置片段，需导入 `time`，不要与另一条 SetConfig 同时执行：

```go
gbl.SetConfig(&gbl.Config{
    Port:              "8443",
    CertFile:          "/etc/tls/server.crt",
    KeyFile:           "/etc/tls/server.key",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})
```

证书与私钥必须同时非空或同时为空，只给一个是错误。相对路径按工作目录解析；启动加载材料，无自动更新。挂载证书时同时规划权限、工作目录及重启策略。

`SetConfig` 是完整替换：只传 `Port` 会让所有超时变零，不是保留默认值。环境变量、ConfigMap、文件配置由应用解析，校验后调用一次；没有内核自动读取端口环境变量的行为。`gbl.Use` 和 `RegisterPanicProcessor` 也仍在 main 中代码注入。详见[配置](/docs/configuration)。

## 多阶段容器示例

镜像构建固定使用 CLI `v0.2.1`，支持 [Contrib RocketMQ](/docs/rocketmq) 的 `@Consumer`。在应用目录执行 `go mod tidy` 和 `go mod verify`，检查并提交 `go.mod` 和 `go.sum`。确认 `go.mod` 没有指向镜像外部的本地 `replace`。

适用于 main 包位于模块根目录、可禁用 cgo 的应用。先用 `@Get("/health")` 声明实际健康接口：

```dockerfile
FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN go install github.com/gblgo/cli/cmd/gbl@v0.2.1
RUN CGO_ENABLED=0 /go/bin/gbl build -trimpath -ldflags="-s -w" -o /out/app .

FROM scratch
COPY --from=build /out/app /app
EXPOSE 9801
ENTRYPOINT ["/app"]
```

运行镜像只需最终二进制，不需源码、CLI、overlay 或 DWARF。`scratch` 不是所有应用的通用环境：HTTPS 客户端、时区、cgo 动态库、文件日志与临时文件需要 CA/数据/库/可写挂载，或合适的精简镜像；最小镜像也不保证紧急 Logger 诊断文件可写。

## 运维上线清单

| 项目 | 检查点 |
|---|---|
| 端口 | 默认为 9801；SetConfig.Port 对齐容器、Service、代理；默认监听所有接口，横幅 localhost 只是展示 |
| 健康检查 | 使用实际声明的 HTTP endpoint，不只检查启动日志 |
| 信号 | exec 形式运行二进制；Unix SIGINT / SIGTERM 有 5 秒窗口，编排器窗口应更长并预留清理余量 |
| Windows 服务 | 从服务控制钩子调用 Shutdown，不依赖 SIGTERM |
| 长连接 | SSE 在 drain 开始时取消；Hijack 在停机成功后关闭；显式超时需应用重试/强制策略 |
| 日志 | 默认采集 stderr；自定义 Logger 启动自检 WARN / ERROR 要识别为测试 |
| 紧急诊断 | 自定义 Logger panic 时尽力写可执行文件旁或系统临时目录，再回退 stderr，并退出状态 1 |
| 大小与代理 | 对齐总 body / 单文件上限、代理上限与上传内存阈值 |
| CORS / 压缩 | CORS 不是授权；压缩只处理符合条件的暂存响应，不负责 SSE 流 |
| 产物验证 | 检查最终二进制启动、路由、TLS、绑定与停机；CLI 只在构建期生成注册 |

相关文档：[生命周期](/docs/lifecycle)、[日志](/docs/logging)、[CORS](/docs/cors)、[压缩](/docs/compression)、[CLI](/docs/cli)。
