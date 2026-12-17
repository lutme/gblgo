# API 总览

本页列出当前 `github.com/gblgo/gbl` 包对外可用的接口。内部 engine、绑定器、路由树、writer 包装类型与 CLI 内部包不是应用 API。要求 Go 1.27+。

## 路由与分组

```go
func Get(path string, fn any)
func Head(path string, fn any)
func Post(path string, fn any)
func Put(path string, fn any)
func Patch(path string, fn any)
func Delete(path string, fn any)
func Options(path string, fn any)
func Group(group string) RouteGroup
```

`any` 表示注册参数的静态入口类型，不代表任意值或任意函数签名都合法。handler 必须通过身份、参数与返回值检查。

```go
type RouteGroup interface {
    GroupUse(...HandlerFunc) RouteGroup
    Get(string, any) RouteGroup
    Head(string, any) RouteGroup
    Post(string, any) RouteGroup
    Put(string, any) RouteGroup
    Patch(string, any) RouteGroup
    Delete(string, any) RouteGroup
    Options(string, any) RouteGroup
}
```

分组方法返回自身。全局与分组中间件在 `Run()` 时冻结，`GroupUse` 适用于同一对象此前和此后注册的全部路由。不存在公开的 `Any`、`New`、`Reset`、`Static`、嵌套 `RouteGroup.Group`。

详见[路由](/docs/routing)、[路由分组](/docs/groups)。

## 中间件与生命周期

```go
type HandlerFunc func(c *Context)

func Use(middleware ...HandlerFunc)
func Run()
func Shutdown(ctx context.Context) error
```

| API | 契约 |
| --- | --- |
| `Use` | 追加全局中间件，包含 nil 的批次失败 |
| `Run` | 启动唯一引擎并阻塞；只允许首次认领，即使首次失败也不能重试 |
| `Shutdown` | 可从其它 goroutine 调用；启动中等发布；启动前返回 `http.ErrServerClosed`；失败可重试，成功后重复调用为空操作 |

所有路由注册、分组创建、中间件及设置器都必须在 `Run()` 首次认领之前执行。信号停机窗口为 5 秒；主动 `Shutdown` 使用调用方 context。

详见[中间件](/docs/middleware)、[服务生命周期](/docs/lifecycle)。

## Context：完整公开方法

Context 没有导出的请求或 writer 字段。请求级对象池复用，不得跨请求保留，通常仅在请求 goroutine 使用。

### 请求信息

| 签名 | 说明 |
| --- | --- |
| `Method() string` | 当前请求 HTTP 方法，HEAD 回退仍为 HEAD |
| `Path() string` | 规范化请求路径，不是注册模式 |
| `RequestURI() string` | 原始请求目标，包含 query |
| `Host() string` | 请求 Host |
| `RemoteAddr() string` | 网络对端地址，不自动信任代理头 |
| `Header(name string) string` | 首个请求头值 |
| `HeaderValues(name string) []string` | 请求头值的副本 |
| `Cookie(name string) (string, bool)` | Cookie 值及是否成功找到 |
| `Query(name string) string` | 首个 query 值，容错访问器，不代替严格自动绑定 |
| `QueryValues(name string) []string` | query 值的副本 |
| `FormValue(name string) string` | 已解析 body 值优先，再 query；不触发 body 解析 |
| `PostFormValue(name string) string` | 只读已解析 body 表单，不触发解析 |
| `ContentType() string` | 原始请求 Content-Type 头 |
| `ContentLength() int64` | body 长度；未知为 -1 |
| `Body() io.ReadCloser` | 有界 body 流；自动绑定前可按需记录并重放 |
| `Context() context.Context` | 请求取消与截止时间上下文 |
| `PathParam(name string) string` | 已匹配的单个路径参数 |

### 链、数据与响应观察

| 签名 | 说明 |
| --- | --- |
| `Next()` | 执行余下链；省略它不意味着拒绝 |
| `Set(key string, value any)` | 保存请求级数据 |
| `Get[T any](key string) (T, bool)` | 类型化读取；不存在或类型不符返回零值、false |
| `Value[T any](key string) T` | 只返回 Get 的值 |
| `Result() any` | handler 返回值，首次读取惰性装箱；不用于替换结果 |
| `IsWritten() bool` | 是否尝试调用过 Write，包括零长度 Write |
| `StatusCode() int` | 当前记录状态，未设置时默认 200 |
| `Size() int` | 已写出或暂存的逻辑 body 大小；HEAD 可能非零 |
| `AbortWithStatusString(status int, body string)` | 首次未记录响应时写纯文本并展开链 |
| `AbortWithStatusJSON(status int, body any)` | 首次未记录响应时写 JSON 并展开链 |

显式拒绝状态只接受 200–999；已记录状态/Write/Flush/Hijack 后保持原响应。普通上游回程代码被跳过，defer 仍执行。没有 `Abort()`、`Aborted()`、`JSON()`、`String()` 或 `Writer` 字段。

`Get` / `Value` 是 Go 1.27 泛型方法。nil Context 安全读取；显式存储 nil 用 `Get[any]` 获得 `(nil, true)`，typed nil 保留动态类型。见[Context 详解](/docs/context)、[请求级取值](/docs/values)。

## Handler 参数与返回值

| 类别 | 支持范围 |
| --- | --- |
| 框架注入 | `*Context`、`http.ResponseWriter` 或兼容 writer 接口、`SSEWriter` |
| 上传参数 | `multipart.FileHeader`、`*multipart.FileHeader`、`[]multipart.FileHeader`、`[]*multipart.FileHeader` |
| 业务值 | 由方法与绑定来源决定；支持合法标量、指针、结构体与适当容器 |
| 自动返回 | 零或一个返回值；支持具体文本/数值/复合类型、可解引用指针及实现 error 的类型 |
| 不支持 | `*http.Request` 注入、变参、两个返回值、普通 `any` 或非 error 接口返回、chan/func/unsafe.Pointer 返回 |

不能用形参名元数据缺失时的 `arg0` 占位名；需要命名的业务/文件参数未命名或命名为 `_` 会失败。单个自描述结构体通常免形参名恢复。

详见[Handler 与参数装配](/docs/handlers)、[JSON 参数绑定](/docs/json-binding)、[Query 与表单绑定](/docs/form-binding)。

## 响应写入器

通过 handler 参数声明 `http.ResponseWriter` 获取，不导出原始 writer。

- `Header` / `WriteHeader` / `Write` 控制响应，零长度 Write 也接管自动返回值写回。
- `http.Flusher`、`http.Hijacker`、`http.Pusher` 仅在底层具备对应能力时暴露；不能假设断言总成功。
- 更强的组合 writer 接口可以在签名中声明；视图合并声明要求与底层能力，底层不足不保证请求期自动 501，应检查实际操作返回的错误。
- `http.NewResponseController(w)` 提供 Flush、Hijack、读写 deadline 与 full-duplex 控制，能力缺失通常返回 `http.ErrNotSupported`。
- `Unwrap` 用于控制器能力发现；当前可以继续解包到 raw sink，不要手动解包后写入，否则会绕过框架跟踪与策略。

详见[ResponseWriter 进阶](/docs/response-writer)。

## 校验与错误

```go
type Validatable interface {
    Validate() error
}

type HTTPStatus int
type PanicProcessor func(err any) (any, HTTPStatus)
func RegisterPanicProcessor(p PanicProcessor)
```

`Validatable` 在业务参数绑定后、handler 前运行；值参数的指针接收者可被调用，nil 指针跳过。错误消息以 400 原样返回并记录日志。

PanicProcessor 只处理到达外层请求恢复边界、仍未提交且未 Hijack 的 panic。显式拒绝通常已提交，404/405 与自动 OPTIONS 直接应答，不归它渲染；SSE 局部发送错误另有处理。处理器返回状态不在 200–999 时变为 500；自定义处理器承担记录和披露责任。传 nil 可移除处理器，但仍只能在组装期调用。

详见[参数校验](/docs/validation)、[错误与 panic](/docs/errors)。

## SSE

```go
type SSEWriter interface {
    Send(any) error
    Done() <-chan struct{}
    OnError(func(error))
    OnComplete(func())
}
```

只能注册在 GET；SSE handler 不返回值，不能同时声明 response writer。绑定和校验发生在提交事件流前；Send 支持并发，但应用必须在 handler 返回前结束自己的发送工作。`Done()` 表示取消，不会强制结束业务 handler。

详见[SSE 实时流](/docs/sse)。

## 配置、大小与压缩

```go
type Config struct {
    Port string
    CertFile string
    KeyFile string
    ReadTimeout time.Duration
    ReadHeaderTimeout time.Duration
    WriteTimeout time.Duration
    IdleTimeout time.Duration
}

func SetConfig(cfg *Config)
type ByteSize int
func SetMaxBodySize(size ByteSize)
func SetMaxFileSize(size ByteSize)
func SetMaxUploadFileSize(size ByteSize)
func SetCompress(level int)
```

`SetConfig` 完整替换且复制配置，nil 非法；Port 必填，TLS 两文件同时提供或同时为空，超时非负。三个大小设置必须为正，分别控制总 body、multipart 文件内存阈值、单文件大小。

压缩常量与 `compress/gzip` 相同：`HuffmanOnly=-2`、`DefaultCompression=-1`、`NoCompression=0`、`BestSpeed=1`、`BestCompression=9`，2–8 也合法。未调用 `SetCompress` 时压缩关闭；`NoCompression` 是 store-only gzip，不是关闭策略。

这五个设置器均是一次性的，非法首次调用也会消耗槽位。见[配置](/docs/configuration)、[文件上传](/docs/uploads)、[响应压缩](/docs/compression)。

## CORS 与日志

```go
type CorsConfig struct {
    AllowedOrigins []string
    AllowedMethods []string
    AllowedHeaders []string
    ExposedHeaders []string
    AllowCredentials bool
    MaxAge time.Duration
}
func SetCorsConfig(cc *CorsConfig)

type Logger interface {
    Info(msg string, keysAndValues ...any)
    Warn(msg string, keysAndValues ...any)
    Error(msg string, keysAndValues ...any)
    Print(msg string, keysAndValues ...any)
}
func SetLogger(l Logger)
func Info(msg string, keysAndValues ...any)
func Warn(msg string, keysAndValues ...any)
func Error(msg string, keysAndValues ...any)
func Print(msg string, keysAndValues ...any)
```

`SetCorsConfig` 只允许调用一次，nil 表示保持关闭但也消耗槽位；复制切片并验证策略。`SetLogger` 是一次性自定义后端入口，必须提供完整四方法接口，不能以 nil 代替有效后端。Print 用于不加时间戳与级别的预格式化文本。

自定义 Logger panic 会进入紧急诊断并退出进程，不能把它当作普通业务 panic；日志方法应及时返回并避免回调包级日志造成递归。见[跨域 CORS](/docs/cors)、[日志](/docs/logging)。

## 默认值

| 项目 | 未调用设置器时 |
| --- | --- |
| 监听端口 | 9801 |
| Read / ReadHeader / Write / IdleTimeout | 10s / 5s / 10s / 60s |
| 总 body | 5 MiB |
| multipart 文件内存设置 | 2 MiB；实际阈值再与单文件上限取较小值 |
| 单文件 | 1 MiB |
| TLS / CORS / gzip | 关闭 |
| 信号停机窗口 | 5s |
| 普通日志后端 | 标准错误控制台；自定义后端异常另有紧急诊断 |

## 旧用法替代关系

| 旧用法 | 当前写法或行为 |
| --- | --- |
| `Configure(func(*Config))` | `SetConfig(&Config{...})`，完整替换且仅一次 |
| `Use(Compress(level))` / 分组 Compress | `SetCompress(level)`，单一全局策略 |
| `Context.Request` / `*http.Request` handler 参数 | Context 的请求访问器与 `Body()` |
| `HttpStatus` | `HTTPStatus` |
| 可选 `BannerLogger` | `Logger.Print` 是四方法接口的必需部分 |
| `Abort()` / `Aborted()` | 无对应 API；明确使用两个带响应的拒绝方法 |
| 分组中间件注册时快照 | `Run()` 冻结，覆盖同组此前注册的路由 |
| AST 优先、DWARF 后备 | DWARF 优先，受限制的本地源码后备 |
| JSON 结构体大小写模糊匹配 | 自动绑定精确字段名；自定义解码器自己决定 |

## CLI 入口

GBL CLI 位于 `github.com/gblgo/gbl/cmd/gbl`，提供 `run`、`test`、`build`、`init`、`help`。它不是框架包的导出函数。注解、扫描规则与编辑器设置见[注解路由与扫描](/docs/annotations)、[CLI 与 IDE 集成](/docs/cli)。
