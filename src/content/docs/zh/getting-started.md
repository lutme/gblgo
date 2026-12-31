# 快速上手

用一个带注解的 HTTP 路由启动第一个服务，再学习如何接收查询参数、路径参数和 JSON 请求，以及如何使用中间件。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

## 安装 CLI

使用 Go **1.27 或更高版本**。本例使用 GBL 核心 `v0.2.0` 和 CLI `v0.2.1`。在终端执行以下命令安装或更新 CLI。

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

确认 `gbl -v` 输出包含 `v0.2.1`。CLI 安装在 Go 的可执行文件目录，不需要把它加入应用的 `go.mod`。如果下载卡住、找不到命令或仍然显示旧版本，请看 [CLI 安装与排查](/docs/cli)。

## 1. 创建应用模块

在新的应用目录执行以下命令。

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl@v0.2.0
```

已有 `go.mod` 时跳过第一条命令。GBL 核心没有第三方 Go 依赖。需要自动装配时再添加 [Boot](/docs/boot-overview)。

## 2. 编写第一个服务

创建 `main.go`：

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/hello")
func hello(name string) string {
    return "Hello, " + name + "!"
}
```

运行并在另一个终端验证：

```bash
gbl run
```

```bash
curl "http://localhost:9801/hello?name=Ada"
```

响应是 `Hello, Ada!`，状态码 200，媒体类型 `text/plain; charset=utf-8`。省略 `name` 时绑定为字符串零值，得到 `Hello, !`，不会自动视为必填失败。

在把 `curl` 当成 PowerShell 别名的 Windows 环境中使用 `curl.exe`。本文多行命令使用 Bash 续行；其它 shell 可改写为单行。

默认监听 `:9801`，不是只绑定回环地址。仅本机或受控网络访问的服务，应通过操作系统或反向代理限制入口。

## 3. 路径、query 和 JSON

用下面的完整程序替换前面的示例：

```go
package main

import (
    "fmt"
    "strings"

    "github.com/gblgo/gbl"
)

type User struct {
    Id   int
    Name string
}

func main() {
    gbl.Run()
}

// @Get("/users/:id")
func user(id int) string {
    return fmt.Sprintf("user %d", id)
}

// @Get("/search")
func search(keyword string, limit int) string {
    return fmt.Sprintf("%s (limit=%d)", keyword, limit)
}

// @Post("/users")
func createUser(u User) User {
    u.Name = strings.ToUpper(u.Name)
    return u
}
```

停止旧进程后重新 `gbl run`，逐个验证：

```bash
curl "http://localhost:9801/users/42"
# user 42

curl "http://localhost:9801/search?keyword=gbl&limit=5"
# gbl (limit=5)

curl -X POST "http://localhost:9801/users" \
  -H "Content-Type: application/json" \
  -d '{"id":1,"name":"ada"}'
# {"Id":1,"Name":"ADA"}
```

### 四条入门规则

1. 同名路径参数优先于 query、form 和 JSON。
2. GET、HEAD、DELETE、OPTIONS 的**自动绑定**只使用路径和 query；POST、PUT、PATCH 才按 Content-Type 解析 body。
3. 单个业务参数接收整个 JSON body；多个业务参数要求顶层对象，按形参名拆分。Context、writer 等注入参数不计入业务参数个数。
4. 结构体字段必须导出；普通导出字段默认可绑定，无需 `json` 标签。默认绑定名仅将字段名的首个字符小写（`Name` → `name`、`Id` → `id`），GBL 自动 JSON 绑定按绑定名精确匹配；`json` 标签只是可选的名称自定义支持。

例如请求 `/users/abc`，`id` 转换失败会返回通用 `400 Bad Request`，详细原因进入日志。请求 `/search?limit=abc` 同理。JSON 中缺少字段则通常保留零值；需要必填或业务规则时实现[参数校验](/docs/validation)。

## 4. 中间件与拒绝请求

用下面的完整程序替换示例。全局中间件仍在 `main()` 中通过代码注入：

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        defer func() {
            gbl.Info("access", "method", c.Method(), "path", c.Path(),
                "status", c.StatusCode(), "elapsed", time.Since(start))
        }()
        c.Next()
    })
    gbl.Use(func(c *gbl.Context) {
        if c.Header("Authorization") == "" {
            c.AbortWithStatusString(http.StatusUnauthorized, "authorization required")
        }
        c.Next()
    })
    gbl.Run()
}

// @Get("/api/ping")
func ping() string { return "pong" }
```

这里只演示检查请求头是否存在，不是完整的 token 认证器。真实应用必须验证凭据。

`AbortWithStatusString` / `AbortWithStatusJSON` 通过 panic 展开当前链，跳过普通的上游 `Next()` 后代码；使用 `defer` 才能让收尾逻辑在失败路径也执行。仅 `return`、不调用 `Next()`，都不能代替拒绝方法。当前没有 `c.Abort()` 或 `c.Aborted()` API。

用 CLI 的 `run` 启动；`/api/ping` 需要非空 Authorization 头。全局中间件在 `Run()` 冻结，作用于所有成功匹配的路由。`@Group` 只是包级路径前缀，没有分组中间件或 `@GroupUse`。见[中间件](/docs/middleware)与[路由分组](/docs/groups)。

## 5. 可选服务配置

不调用设置器就使用框架默认值。改变端口时传入完整配置快照，需要在程序里导入 `time`：

```go
gbl.SetConfig(&gbl.Config{
    Port:              "8080",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})
```

`SetConfig` **完整替换**默认配置，不是只覆盖非零字段。只写 `Port` 会使其它字段为零，采用标准库的零值/继承语义；不要误以为仍保留四个框架默认超时。配置只能设置一次，nil、非法端口、负超时或只提供一个 TLS 文件都会导致失败。

可选的全局 gzip 策略是：

```go
gbl.SetCompress(gbl.DefaultCompression)
```

不要使用旧版 `Use(Compress(...))`。CORS、日志、大小上限等也必须在 `Run()` 之前设置，部分设置器是一次性的。详见[配置](/docs/configuration)、[响应压缩](/docs/compression)与[API 总览](/docs/api-reference)。

## 6. 测试、构建与可选 IDE 集成

CLI 生成包含参数名的 `RegisterRoutes([]Route{...})` 并通过构建 overlay 注入；生成源码位于 checkout 外。这只是生成协议，不是推荐手写的 API。`Run()` 即使没有路由也必须有生成表。普通 `go run .` 缺少生成表会启动失败，普通 `go build` / `go test` 也不扫描注解。

```bash
gbl test ./...
gbl build -trimpath -ldflags="-s -w" -o app .
```

以上是两个独立操作。构建后直接运行 `./app`；Windows 使用 `-o app.exe` 和 `./app.exe`。二进制无需源码、CLI 或 DWARF。测试覆盖率与子包自动扫描见[注解路由与扫描](/docs/annotations)和[CLI 与 IDE 集成](/docs/cli)。

### 可选的 IDE 配置

使用 [GoLand 或 VS Code 的 GBL 插件](/docs/ide)时，无需运行 `gbl init`。插件首次验证已有或新装的 CLI 时会自动检查 PATH，更新后请重启终端或 IDE。

如果不使用插件，在包含 `func main()` 的应用目录选择一条命令。

```bash
gbl init --vscode
gbl init --goland
```

`gbl init` 不带参数只显示用法。修改路由后重新启动应用即可。

## 启动、停机与构建

- `Run()` 阻塞并且一生只允许启动一次；失败后也不能重新调用它重试。
- Ctrl+C 触发信号停机，默认给在途请求 5 秒收尾。Windows 服务应使用自己的控制处理器调用 `Shutdown(ctx)`，不要依赖 SIGTERM。
- 生成表已包含参数名，支持 `-trimpath -ldflags="-s -w"`，无需运行期源码后备或 PC 校验。
- 启动时路径冲突、无名业务参数、不可用的 handler 身份或配置错误会失败，不会静默跳过。

## 常见初次失败

| 表现 | 检查什么 |
| --- | --- |
| `go.mod file not found` | 在应用目录先执行 `go mod init` |
| 端口被占用 | 停止自己的旧进程，或一次性配置其它端口 |
| 缺少生成路由表或未发现注解接口 | 从 `func main()` 所在目录运行 GBL CLI，检查子包位置、模块边界和构建标签 |
| JSON 字段一直为零值 | 字段是否导出；请求 key 是否精确匹配默认字段绑定名或可选的 `json` 标签指定名 |
| 启动提示缺少参数名 | 为需要名字的业务/文件参数命名，不使用 `_`；重新执行 CLI |
| named Go file 诊断 | 使用包目标，如 `.` 或 `./...`，不要传 `main.go` |
| 运行中修改设置失败 | 把组装逻辑移动到 `Run()` 之前；一次性设置集中调用 |

## 下一步

- [各模块版本与安装命令](/docs/microservices#已发布版本与安装命令)按组件列出了 Redis、数据库、RocketMQ、OSS 和 MinIO 等模块的安装方式。
- [Handler 与参数装配](/docs/handlers)：签名、参数来源与返回值支持范围。
- [JSON 参数绑定](/docs/json-binding)：对象、数组、null、重复 key 与路径覆盖。
- [Query 与表单绑定](/docs/form-binding)：字段命名、重复值和类型转换。
- [部署与构建](/docs/deployment)：独立二进制、容器与构建命令。
