# 配置

[安装 CLI](/docs/cli) 后，执行 `gbl run` 启动示例。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

仅引入 GBL 核心时，服务使用默认值或启动前传给 `gbl.SetConfig` 的完整配置。需要 YAML、环境变量或远程配置时，可使用 Boot。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

使用 YAML 时在入口导入 `_ "github.com/gblgo/gbl/boot"`。若已通过其他组件引入 Boot，无需重复导入。只使用 `gbl.SetConfig` 时仅执行第一行。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
```

保存导入与配置后执行 `go mod tidy`、`go mod verify`，再到入口目录运行 `gbl run .`。

## 使用 application.yaml

在应用中匿名导入 `github.com/gblgo/gbl/boot`，保留 `func main() { gbl.Run() }`。引入使用 Boot 的适配器时通常已间接加载 Boot。仅创建 YAML 文件无法注册新的 Go 组件。

在进程的工作目录创建 `application.yaml`，例如下方的开发配置。

```yaml
gbl:
  profiles:
    active: dev
  server:
    port: 9821
    read-timeout: 5s
```

Boot 从低到高依次应用基础文件、`application-dev.yaml`、可选的[远程配置](/docs/nacos)、环境变量和 `--gbl.路径=值` 参数。映射递归合并，列表和标量整体替换。`GBL_SERVER_PORT=9822` 可覆盖文件中的端口。

使用 `gbl.profiles.active`、`GBL_PROFILES_ACTIVE` 或 `--gbl.profiles.active=dev` 选择环境，后者优先。环境文件不能再次选择环境。若代码显式调用 `gbl.SetConfig`，服务端配置整体采用代码值。参见 [IDE 补全](/docs/ide)和[对象存储切换配置](/docs/storage)。

## SetConfig：完整替换，不是合并

API 签名：

```go
func SetConfig(cfg *Config)
```

- 只允许调用一次，必须在 `Run` 被首次调用之前完成。
- **第一次调用先占用名额，再校验**。即使传入非法配置并捕获了 panic，也不能再调用一次修正。
- `nil` 是配置错误，不是空操作。第二次调用、非法配置和冻结后的调用都会记录错误并 panic；自定义 Logger 自身 panic 有独立的致命处理路径。
- 引擎保存结构体的私有副本。安装后修改原对象不会修改服务配置。
- 替换的是整份快照，不会自动保留未填写的框架默认超时。

例如，以下是独立的配置片段，放在 `main` 内：

```go
gbl.SetConfig(&gbl.Config{Port: "8080"})
```

它不是“9801 的默认配置只改端口”：四个超时字段均为零，按下表的零值语义运行。

## 字段、默认值与零值

“框架默认值”仅指完全不调用 `SetConfig` 的情况。

| 字段 | 框架默认值 | 完整替换中的零值 / 约束 |
|---|---|---|
| `Port` | `"9801"` | 必填；1–5 个 ASCII 数字，数值 0–65535，不带冒号；`"0"` 请求系统分配空闲端口 |
| `CertFile` | 空字符串 | 与 `KeyFile` 同时为空表示 HTTP，同时非空表示 TLS |
| `KeyFile` | 空字符串 | 只填写证书或只填写私钥是错误 |
| `ReadTimeout` | `10s` | 零关闭整个请求（包含 body）的读取超时 |
| `ReadHeaderTimeout` | `5s` | 零继承 `ReadTimeout`，不是继承框架的 5 秒 |
| `WriteTimeout` | `10s` | 零关闭普通 HTTP 服务写超时；SSE 另有每帧默认期限 |
| `IdleTimeout` | `60s` | 零继承 `ReadTimeout`，不是继承框架的 60 秒 |

所有超时均为 `time.Duration`，负数都是错误。`":8080"`、`"http"`、`" 8080"`、`"65536"`、`"123456"` 和非 ASCII 数字不是合法端口。

### SSE 的写期限

SSE 不把 `WriteTimeout` 当作整条流的总寿命：每一帧写入前都会更新期限。配置为零时，每帧使用 **30 秒**的专用默认值；并不代表 SSE 写入永不超时。详见 [SSE 实时流](/docs/sse)。

## 完整示例：改端口并显式保留默认超时

保存为 `main.go`，已有 Go 模块并引入 `github.com/gblgo/gbl` 后可用 `gbl run` 启动。

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetConfig(&gbl.Config{
        Port:              "8080",
        ReadTimeout:       10 * time.Second,
        ReadHeaderTimeout: 5 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       time.Minute,
    })
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

验证：

```bash
curl -i http://localhost:8080/health
```

Windows PowerShell 中建议使用 `curl.exe`，避免旧版 PowerShell 的 `curl` 别名改变参数含义。

## TLS 配置与文件路径

以下是另一份独立完整示例；运行前须提供有效证书和对应私钥。

```go
package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetConfig(&gbl.Config{
        Port:              "8443",
        CertFile:          "server.crt",
        KeyFile:           "server.key",
        ReadTimeout:       10 * time.Second,
        ReadHeaderTimeout: 5 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       time.Minute,
    })
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

TLS 开关由两个路径推导，没有公开的 `useTLS` 字段可设置。`SetConfig` 检查路径是否成对；`Run` 会加载证书，文件不存在、格式错误或密钥不匹配会导致启动失败。

相对路径相对于**进程工作目录**，不是可执行文件目录。部署时建议使用绝对路径，或由应用根据明确的配置目录生成路径。证书在启动时加载，不会自动热更新。

## 请求与上传大小策略

这些限制不是 `Config` 字段，各自在 `Run` 前调用一次，单位是字节（参数类型为 `gbl.ByteSize`）。

| API | 默认值 | 实际含义 |
|---|---|---|
| `SetMaxBodySize` | 5 MiB | POST / PUT / PATCH 的总请求体硬上限，包括 multipart；已知超限在 handler 前返回 413；未知长度在读取时限制，原始读取的 handler 自行处理 `http.MaxBytesError` |
| `SetMaxFileSize` | 2 MiB | multipart 文件内容的合计内存阈值，超过可写临时文件；有效值还受单文件上限约束，不是总上传硬上限 |
| `SetMaxUploadFileSize` | 1 MiB | 框架解析 multipart 时，每个带 filename 的文件部分的硬上限，超过返回 413；不限制原始流上传，也不是非文件字段的单独上限 |

配置片段（放在 `main` 内，每个只调用一次）：

```go
gbl.SetMaxBodySize(20 << 20)
gbl.SetMaxFileSize(4 << 20)
gbl.SetMaxUploadFileSize(8 << 20)
```

三个 setter 均拒绝零和负数；非法第一次也消耗各自的一次性名额。`SetMaxFileSize` 的有效文件内容预算是 `min(配置预算, 单文件上限)`，不是整个请求或进程的内存预算。已知长度至少 64 KiB 且总 body 上限同时不大于单文件上限和有效预算时才流式 ReadForm 并排空尾部；其他请求保持 buffered，必要时先扫描文件大小再允许溢写。body 缓冲、非文件字段等还占额外内存。更多见 [文件上传](/docs/uploads)。

## 装配期配置清单

| 设置 | 未设置时 | 首次 nil / 非法值 |
|---|---|---|
| `SetConfig` | 框架默认服务配置 | nil 或非法字段 panic |
| `SetLogger` | 私有 stderr 控制台 Logger | nil / typed-nil 指针 panic |
| `SetCorsConfig` | CORS 关闭 | nil 合法，保持关闭，但消耗名额；非法策略 panic |
| `SetCompress` | 无自动 gzip | 级别必须在 -2 到 9；非法值 panic |
| 三个大小 setter | 上表默认值 | 必须大于零，否则 panic |

这些设置都不是运行时动态开关。应用应先解析、验证自身配置，再串行装配一次。相关文档：[日志](/docs/logging)、[CORS](/docs/cors)、[压缩](/docs/compression)、[生命周期](/docs/lifecycle)、[部署](/docs/deployment)。
