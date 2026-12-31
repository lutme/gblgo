# 日志

[安装 CLI](/docs/cli) 后，执行 `gbl run` 启动示例。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

框架事件和业务的 `gbl.Info` / `gbl.Warn` / `gbl.Error` / `gbl.Print` 共用一个 Logger。默认实现是开发用的 stderr 控制台输出；生产日志格式、文件、轮转和告警由应用适配器负责。自定义 Logger 自身 panic 的紧急诊断不经过这个 sink。

需要结构化日志、访问日志、敏感字段脱敏或文件轮转时，参见 [Zap 与 Lumberjack](/docs/zap)。该页也说明从 Nacos 读取日志配置时如何处理启动横幅和早期事件。

要保留 `gbl.Info` 等调用并切换到 Zap 与文件轮转，按 [Zap 接入步骤](/docs/zap)安装 `github.com/gblgo/contrib/logging/zap`。仅使用内置输出或下方自定义 Logger 时只需要核心。

## Logger 的真实接口

接口声明（API 片段）：

```go
type Logger interface {
    Info(msg string, keysAndValues ...any)
    Warn(msg string, keysAndValues ...any)
    Error(msg string, keysAndValues ...any)
    Print(msg string, keysAndValues ...any)
}
```

四个方法都必须实现。`msg` 后面是交替的 key/value；`Print` 用于预格式化文本，不添加时间戳或级别。启动横幅通过 `Print` 输出，没有额外的 `BannerLogger` 接口。`INFO`、`WARN`、`ERROR` 是默认输出的级别文字，不是需要传入 `Print` 的级别参数。

| 包级函数 | 用途 |
|---|---|
| `gbl.Info` | 普通事件 |
| `gbl.Warn` | 可恢复但需关注的情况 |
| `gbl.Error` | 错误事件；调用本身不代表退出进程 |
| `gbl.Print` | 原样文本，例如多行展示；默认实现不添加时间戳或级别 |

## SetLogger 的一次性契约

API 签名：`func SetLogger(l Logger)`。

- 串行初始化时安装一次，在开始并发日志调用之前完成，且必须早于 `Run`。
- `nil` 和装入接口的 typed-nil 指针都被拒绝；不是“忽略并保留默认值”。
- 一次性名额在校验之前占用，非法第一次也不能再替换。
- 第二次调用或 `Run` 被调用后再设置会记录错误并 panic。
- 自定义 Logger 的方法可能被请求、SSE 心跳/回调和业务 goroutine 并发调用，**GBL 不替自定义实现串行化**。
- 方法应及时返回，不得回调 `gbl.Info` / `Warn` / `Error` / `Print`，否则会递归。

## 默认控制台行为

```text
2026/12/01 10:00:00 INFO user loaded id=42
2026/12/01 10:00:01 WARN retry attempt=2
```

- 使用私有 `log.Logger` 写入 **stderr**，标准日期/时间后接 `LEVEL msg key=value`。
- 级别记录中的换行、回车、制表符、反斜杠和控制字节会转义；容易伪造字段的字符串值会加引号。奇数个尾随参数的最后一个值会保留。
- `Print` 不给 `msg` 加前缀或上述单行转义，按预格式化文本输出；不要把不可信文本当作安全的终端展示。
- 真终端上可对级别着色；非终端、`TERM=dumb`、非空 `NO_COLOR` 或 Windows VT 设置失败时不着色。
- 默认 Logger 在包初始化时读取颜色环境；在 `main` 内才设置 `NO_COLOR` / `TERM` 不会改变已经创建的默认 Logger。
- 应用的 `log.SetOutput` / `log.SetFlags` 不能修改框架私有 logger；应用自己的 `log.Println` 也不被 GBL 捕获。

## 完整示例：slog 结构化日志与原样横幅

这个标准库适配器可直接运行；`log.Logger` 与 `slog.Logger` 都支持并发使用。

```go
package main

import (
    "log"
    "log/slog"
    "os"

    "github.com/gblgo/gbl"
)

type appLogger struct {
    events *slog.Logger
    raw    *log.Logger
}

func (l appLogger) Info(msg string, kv ...any)  { l.events.Info(msg, kv...) }
func (l appLogger) Warn(msg string, kv ...any)  { l.events.Warn(msg, kv...) }
func (l appLogger) Error(msg string, kv ...any) { l.events.Error(msg, kv...) }
func (l appLogger) Print(msg string, kv ...any) {
    l.raw.Print(append([]any{msg}, kv...)...)
}

func main() {
    gbl.SetLogger(appLogger{
        events: slog.New(slog.NewJSONHandler(os.Stderr, nil)),
        raw:    log.New(os.Stderr, "", 0),
    })
    gbl.Run()
}

// @Get("/health")
func health() string {
    gbl.Info("health checked", "component", "api")
    return "ok"
}
```

注意：示例让事件输出 JSON、横幅输出原样文本，同一 stderr 会混合两种格式。若采集器要求每一行均为 JSON，可以在适配器的 `Print` 中将整块文本编码为一个事件；这是应用的格式选择，GBL 不强制它原样显示。

### 文件输出（替换上例 main 内的初始化片段）

以下是 main 内的初始化替换片段，沿用上例的 imports、`appLogger` 和包级路由函数，之后仍调用 `Run`：

```go
f, err := os.OpenFile("app.log", os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o640)
if err != nil {
    log.Fatal(err)
}
defer f.Close()
gbl.SetLogger(appLogger{
    events: slog.New(slog.NewJSONHandler(f, nil)),
    raw:    log.New(f, "", 0),
})
```

这不是内核文件日志功能。路径相对工作目录，权限、关闭、轮转、磁盘失败处理和保留策略由应用管理。不要与前面的 `SetLogger` 同时执行。

## 启动横幅与自检

正常启动顺序是：发布监听器和 server → `Print` 横幅 → 自定义 Logger 自检 → `Info` 就绪记录 → `Serve`。

| 输出 | 说明 |
|---|---|
| 横幅 `version` | 从内嵌构建信息解析 GBL 版本；有版本的 replacement 显示其版本，本地无版本 replacement 为 `(devel)` |
| 横幅 `listening` | 实际绑定端口；通配监听地址显示为 localhost，仅是展示，不代表只绑定回环 |
| 横幅 `tls` / `routes` | 是否启用 TLS、实际可路由的 method/path 数量 |
| 自检 WARN / ERROR | 只针对 `SetLogger` 安装的自定义 Logger；文字明确说明是测试，不是真实警告或故障 |
| 就绪 Info | `started successfully, ready to accept requests`；在进入 Serve 前输出 |

每次启动自定义 Logger 通常会收到一条 WARN 和一条 ERROR 自检记录，告警系统应根据自检消息识别，不要误报。默认 Logger 不做该自检；停机已经开始时，后续启动输出会被跳过。

## 自定义 Logger panic：致命诊断

任何自定义方法 panic 都不是普通业务错误：

1. 框架绕过损坏的 Logger，尽力写入带 UTC 时间、阶段（`info` / `warn` / `error` / `print`）、安全的 panic 类型/标量值和堆栈的诊断。
2. 优先在可执行文件旁创建独占的新文件 `gbl-logger-errors.log.*`；失败则尝试系统临时目录，并在 stderr 提示位置。
3. 两处文件都失败时尽力输出 stderr。并发故障等待第一次诊断尝试完成。
4. 进程以状态 **1** 退出，**不执行尚未运行的 defer**。

所以“默认业务日志只到控制台”不等于“内核永远不写文件”。只读镜像应允许系统临时目录或采集 stderr，不能把紧急文件成功落盘当作保证。

## 请求、SSE 与访问日志

恢复的普通请求 panic、绑定/校验错误和 SSE 启动、写入、Flush、回调错误仍使用同一 Logger。exact `http.ErrAbortHandler` 会重新 panic 到 net/http，中止请求，不经过框架日志或 PanicProcessor；wrapped 或同文字 error 不属于该 sentinel。响应已经提交后通常只能记录，不能重新写错误响应；详见 [错误处理](/docs/errors) 和 [SSE](/docs/sse)。

核心应用可自行注册访问日志中间件。若已启用 `gbl.logging.access-log.enabled`，可跳过以下片段以避免重复记录。以下代码放在 `main` 内，另需导入 `time`。

```go
gbl.Use(func(c *gbl.Context) {
    start := time.Now()
    defer func() {
        gbl.Info("access", "path", c.Path(), "status", c.StatusCode(),
            "size", c.Size(), "cost", time.Since(start))
    }()
    c.Next()
})
```

使用 defer 可覆盖链展开时的收尾，但它可能早于外层 panic 渲染，不能保证在此观察到最终 500。`Size` 是逻辑响应大小：暂存 body 长度或已经写出的字节；HEAD 可有逻辑大小但不发送 body。它不是网络传输计量。若希望读取压缩后的暂存大小，把这个中间件注册在 `SetCompress` 前。没有进入路由中间件链的请求（例如 CORS 预检、部分路由错误）不会被它记录，完整流量观测应放到代理或其他外部层。

相关文档：[生命周期](/docs/lifecycle)、[压缩](/docs/compression)、[部署](/docs/deployment)。
