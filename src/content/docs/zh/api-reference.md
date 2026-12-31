# API 总览

本页列出当前 `github.com/gblgo/gbl` 包对外可用的接口。内部 engine、绑定器、路由树、writer 包装类型与 CLI 内部包不是应用 API。要求 Go 1.27+。

按需引入的扩展模块另见 [Zap 日志](/docs/zap)、[JWT 与 Casbin](/docs/security)、[OSS 与 MinIO](/docs/storage)、[Swagger UI](/docs/swagger)及[官方示例](/docs/examples)。

[Nacos 服务发现与配置](/docs/nacos) · [Sentinel 限流与熔断](/docs/sentinel) · [Redis 缓存](/docs/redis) · [Seata 分布式事务](/docs/seata) · [RocketMQ 消息](/docs/rocketmq) · [OpenTelemetry 追踪](/docs/opentelemetry) · [Prometheus 指标](/docs/prometheus)

在路由函数上可选用 `@Operation`、`@Description`、`@Tag`、`@Param`、`@Response` 和 `@Hidden`。结构体字段可直接使用 `doc` 和 `example` 标签。详见 [Swagger UI 与 OpenAPI](/docs/swagger)。

自定义队列使用 `@Async` 标记任务提交入口、`@Worker` 标记常驻消费函数。参见[异步任务与请求上下文](/docs/async)，包含自动识别范围、上下文隔离和可运行示例。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

从 `main` 拆分业务子包时，先查[注解与导出规则](/docs/annotations)。路由、`@BeforeRequest` 和 `@Consumer` 的函数需要导出。`@Client` 还要检查接收变量、接口方法和签名类型，见[客户端与钩子的子包示例](/docs/microservices)。

## Seata 事务 API

详见 [Seata 配置与示例](/docs/seata)。

| 模式 | API |
| --- | --- |
| AT / XA | `@GlobalTransactional`, `seata.Global`, `seata.Branch`, `seata.DB`, `seata.XId` |
| TCC | `@TCC("name")`, `seata.RegisterTCC`, `seata.Try`, `seata.CurrentAction` |
| Saga | `seata.RegisterSagaService`, `seata.StartSaga`, `seata.ForwardSaga`, `seata.CompensateSaga` |

## 路由注解：唯一用户注册接口

| 注解 | 含义 |
| --- | --- |
| `@Get("/items")` | GET |
| `@Head("/items")` | 显式 HEAD |
| `@Post("/items")` | POST |
| `@Put("/items/{id}")` | PUT |
| `@Patch("/items/{id}")` | PATCH |
| `@Delete("/items/{id}")` | DELETE |
| `@Options("/items")` | 普通 OPTIONS，不改变外层 CORS 预检 |
| `@Group("/v1")` | package 声明上的包级路径前缀 |

从 `func main()` 所在包运行 CLI。它会自动扫描整个入口包及同一模块内可导入的非 main 子包，无需指定目录或文件名。路由注解名称区分大小写，只能写在普通、非泛型包级函数上。子包的处理函数必须导出。`main`、`init`、方法和匿名函数不能声明路由。路由路径和包前缀必须包含非空段，不支持 `/`。

每个包只能在一个参与构建的非测试文件中声明 `@Group`。同包所有路由共享前缀，子包不继承。没有分组句柄、分组中间件或 `@GroupUse`。

CLI 生成含 method、path、handler 和参数名的 `RegisterRoutes([]Route{...})`，源码位于 checkout 外。**`RegisterRoutes` / `Route` 仅是生成协议，不是手动 API 流程。** 使用 CLI run / test / build；普通 Go 命令不扫描注解。不存在手动动词注册流程，也没有公开 New、Reset、Static 或多引擎构造器。

详见[路由](/docs/routing)、[注解路由与扫描](/docs/annotations)、[路由分组](/docs/groups)。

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
| `Run` | 使用 CLI 生成表启动唯一引擎并阻塞；无路由也要求生成表；只允许首次认领，失败也不能重试 |
| `Shutdown` | 可从其它 goroutine 调用；启动中等发布；启动前返回 `http.ErrServerClosed`；失败可重试，成功后重复调用为空操作 |

注解由 CLI 在构建期注册；main 中的全局中间件、异常处理器与设置器必须在 `Run()` 首次认领之前注入。普通 `go run .` 缺少表会启动失败。支持 `-trimpath -ldflags="-s -w"`，独立二进制不需源码、CLI 或 DWARF。信号停机窗口默认 5 秒，Boot 可通过 `gbl.shutdown.timeout` 调整。主动 `Shutdown` 使用调用方的 context。

应用声明 `@BeforeRequest` 时，CLI 自动调用 `gbl.EnableClientHeaders()`，在中间件运行前获取请求头快照。业务代码无需手动调用。详见[微服务与 Nacos](/docs/microservices)。

详见[中间件](/docs/middleware)、[服务生命周期](/docs/lifecycle)。

## Context：完整公开方法

Context 没有导出的请求或 writer 字段。请求级对象池复用，不得跨请求保留，通常仅在请求 goroutine 使用。

### 请求信息

| 签名 | 说明 |
| --- | --- |
| `Method() string` | 当前请求 HTTP 方法，HEAD 回退仍为 HEAD |
| `Path() string` | 规范化请求路径，不是注册模式 |
| `RoutePattern() string` | 已匹配的注册模板，例如 `/users/{id}` |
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
| `WithContext(ctx context.Context)` | 为后续中间件和处理函数设置从 `c.Context()` 派生的上下文 |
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

CLI 把形参名编译进生成表，不需要 DWARF/运行期源码后备或 PC 校验。不会生成 `arg0` 占位名；需要名字的业务/文件参数未命名或为 `_` 会失败。单个自描述结构体使用字段名，不依赖外层形参名。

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
| 手动动词注册与分组句柄 | 普通包函数上的路由注解；`@Group` 仅是 package 前缀 |
| 分组中间件 | 无分组链；main 中用 `Use` 注入全局策略 |
| 运行期参数名恢复 | CLI 生成表保存参数名，不依赖 DWARF 或源码 |
| JSON 结构体大小写模糊匹配 | 自动绑定精确字段名；自定义解码器自己决定 |

## CLI 入口

使用 `go install github.com/gblgo/cli/cmd/gbl@v0.2.1` 安装或更新 CLI，执行 `gbl -v` 确认版本。该版本的 `@Consumer` 支持 [Contrib RocketMQ](/docs/rocketmq) 和原 Cloud Alibaba 适配器。

在应用的主包目录执行 `gbl run`、`gbl test` 或 `gbl build`。按需使用 `gbl init --vscode` 或 `gbl init --goland` 生成调试配置。详见 [CLI 与 IDE](/docs/cli)。

测试 `_test.go` 注册不进入生产 profile；instrumented build/run 通过 covertool 排除生成注册并保留原 `-toolexec`。IDE 不可变缓存位于 `~/.gbl/overlays/<checkout-hash>/`，无自动 GC；必须停止本 checkout 全部 Go/IDE/debug 读者后才可手工删本 hash。prepare/prepare-test、debug 准备或 IDE launch 重建；init 恢复集成但不填缓存。注解、覆盖率与编辑器细节见[注解路由与扫描](/docs/annotations)、[CLI 与 IDE 集成](/docs/cli)。
