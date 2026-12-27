# Context 详解

[安装 CLI](/docs/cli) 后，执行 `gbl run` 启动示例。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

`*gbl.Context` 是匹配路由后创建的请求级句柄：它贯穿[中间件](/docs/middleware)，也可以声明为 handler 参数，由框架注入。请求数据通过 accessor 读取，业务输入优先使用[自动参数绑定](/docs/handlers)，业务响应通常由返回值自动写回。

## 请求与响应的访问边界

Context **没有导出的 `Request` 或响应 writer 字段**。不要使用 `c.Request`、`c.Writer`、`c.JSON` 等不存在的 API。原始 `*http.Request` 也不是可注入参数：直接声明它会在启动时被拒绝。

```go
// @Get("/inspect")
func inspect(c *gbl.Context) map[string]string {
    return map[string]string{
        "method": c.Method(),
        "path":   c.Path(),
        "host":   c.Host(),
        "trace":  c.Header("X-Request-ID"),
    }
}
```

需要控制响应头、状态或 body 时，在 **handler** 中声明 `http.ResponseWriter`，见[ResponseWriter 进阶](/docs/response-writer)。中间件签名固定为 `func(*gbl.Context)`，不能声明额外的注入参数。

## 请求 accessor

### 方法、地址与请求头

| 方法 | 返回值与语义 |
|---|---|
| `Method() string` | 用于路由匹配的方法；HTTP 方法大小写敏感，HEAD 借用 GET 时仍返回 `HEAD` |
| `Path() string` | 规范化后的请求路径，不含 query |
| `RoutePattern() string` | 已匹配的注册模板，例如 `/users/{id}` |
| `RequestURI() string` | 原始请求目标，保留原始路径形式和 query；不同于 `Path()` |
| `Host() string` | 请求的 Host 值，不是从普通 header map 中取 Host |
| `RemoteAddr() string` | 客户端网络地址，通常含端口；不是经过可信代理校验的真实 IP |
| `Header(name) string` | 指定请求头的第一个值 |
| `HeaderValues(name) []string` | 指定请求头的全部值的副本；修改返回切片不会修改请求头 |
| `Cookie(name) (string, bool)` | Cookie 的值；缺失或读取失败返回 `"", false` |
| `ContentType() string` | 原始 `Content-Type` header 值，可能包含参数 |
| `ContentLength() int64` | 请求体长度；未知时为 `-1`，不能仅靠它判断实际读取量 |
| `Context() context.Context` | 入站请求的取消与 deadline context |
| `WithContext(ctx context.Context)` | 为后续中间件和处理函数设置从 `c.Context()` 派生的上下文 |

`RemoteAddr()` 和 `Header("X-Forwarded-For")` 不自动建立代理信任。由应用决定可相信哪些代理、如何解析客户端地址，见[部署](/docs/deployment)。

### 路径与 query

| 方法 | 语义 |
|---|---|
| `PathParam(name) string` | 读取已匹配的动态路径段；不存在返回空字符串 |
| `Query(name) string` | URL query 中该名字的第一个值 |
| `QueryValues(name) []string` | 全部同名 query 值的副本，保留顺序 |

`PathParam` 适合没有自动绑定的中间件。业务 handler 可以直接声明 `id int` 等参数，让框架做类型转换；`PathParam` 本身不验证数字或资源权限。

**Query accessor 的容错读取与自动绑定的严格解析是两条路径：**

- accessor 首次使用时解析并缓存完整 query；它没有错误返回值，跳过包含分号或无效百分号转义的键值对，保留其他合法对；`+` 解码为空格，访问本身不因这些语法片段返回 400；
- 自动绑定在需要解析 query 的路由上拒绝分号和无效百分号转义，即使错误来自不参与绑定的字段，也可能返回 400；
- 所有请求还受 URL query 的 10,000 参数上限约束；超过上限在进入路由链之前失败。容错读取不能绕过该上限。

```go
// @Get("/search")
func search(c *gbl.Context) []string {
    return c.QueryValues("q")
}

// @Get("/strict-search")
func strictSearch(q string) string {
    return q
}
```

`/search?q=go&q=web&bad=%zz` 保留合法值 `go`、`web`；同一 query 用于 `/strict-search` 则因严格绑定解析返回 400。JSON 绑定不解析未使用的 malformed query，仍受全局参数数量上限保护。

### FormValue 与 PostFormValue

`FormValue(name)` 与 `PostFormValue(name)` **不会主动解析 body**，也不是 `http.Request.FormValue` 的触发解析行为：

- 终端绑定之前，中间件通常只能通过 `FormValue` 读到 query，`PostFormValue` 为空；
- 框架已解析 URL-encoded 或 multipart 表单后，`FormValue` 先取 body 值，再取 query；同名空 body 值仍优先于 query；
- `PostFormValue` 只取已解析的 body 表单值，不回退到 query；
- JSON body 不会变成表单 map；声明 Context 本身也不会要求框架自动解析表单。

```go
type FormInput struct {
    Name string
}

// @Post("/form")
func form(c *gbl.Context, input FormInput) map[string]string {
    // 自动绑定已经完成；URL-encoded/multipart body 可从 accessor 读取。
    return map[string]string{
        "bound": input.Name,
        "form":  c.FormValue("name"),
        "post":  c.PostFormValue("name"),
        "query": c.Query("name"),
    }
}
```

### Body：有限流与绑定重放

`Body() io.ReadCloser` 返回当前请求的受限流。默认总 body 上限为 5 MiB，可在启动前通过 `SetMaxBodySize` 设置，见[配置](/docs/configuration)。

- 对需要终端参数解析的 POST/PUT/PATCH 路由，中间件在解析前通过 `Body()` 读取的字节会被有限记录；终端解析时先重放已读前缀，再继续读剩余流。部分读取和完整读取都不会仅因消费前缀破坏后续绑定。
- 原始路由（没有自动参数解析）保持受限的流式读取，不为未来绑定记录前缀。中间件消耗的字节不会自动为原始 handler 重放。
- 自动解析可能已把 body 消耗到 EOF；`Body()` 不是任意次数重新读取完整 body 的 API。不要提前关闭它或跨 goroutine 并发读取。
- POST/PUT/PATCH 已知超限长度在链执行前被拒绝；未知长度在读取时受限。自动解析把超限映射为 413；原始读取应自行检查 `*http.MaxBytesError` 并选择响应。
- 其他方法的自动绑定不读 body，但显式调用 `Body()` 仍会安装读取上限。

读取敏感 body 做日志会泄露凭证，还会增加记录与缓冲成本；通常只记录请求元数据即可。

## 响应与链路观察

| 方法 | 语义 |
|---|---|
| `Next()` | 同步执行剩余链；不调用它不代表中断 |
| `Set` / `Get[T]` / `Value[T]` | 请求级键值数据，见[请求级取值](/docs/values) |
| `Result() any` | handler 的原始返回值；正常完成下游后读取，首次读取才装箱并缓存 |
| `StatusCode() int` | 当前记录或已提交的状态，尚未记录时为 200 |
| `IsWritten() bool` | 是否发生过 Hijack 前的 `Write`/`WriteString` 尝试，包括空写和被 body 策略拒绝的写；仅 `WriteHeader`/`Flush` 不算 |
| `Size() int` | 已写字节数，或正常返回值等待写回时的暂存长度 |

`Size()` 是**逻辑响应大小**，不是网络流量：HEAD 可有非零大小而线上没有 body；无 body 状态（1xx、204、205、304）通常为零；空写、Hijack 且无已写字节时也不报告暂存结果。SSE 下 `Size` 与 `IsWritten` 会同步流写入，但这不让其他 Context 方法变成并发安全 API。

正常返回值在整条链回溯后才提交，所以 `Next()` 返回时 `IsWritten()` 仍可能为 false，而 `Size()` 已非零。更外层的中间件（例如压缩）仍可改变暂存结果。观察值是**此刻有效的状态**，不保证包括之后的传输错误或最外层 panic 渲染结果。

## 显式中止

Context 只有这两个公开中止方法，没有 `Abort()` 或 `Aborted()`：

```go
c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
c.AbortWithStatusJSON(http.StatusForbidden, map[string]string{"error": "forbidden"})
```

它们通过内部 panic 展开链：普通的上游 post-Next 代码被跳过，defer 仍执行。新响应只接受 200–999 的最终状态；已记录状态、Write、Flush 或 Hijack 后保持原响应，不保证重写为传入的状态或 body。详细边界见[中间件](/docs/middleware)与[错误与 panic](/docs/errors)。

## 池化与异步工作

Context 和注入的 writer 都会复位归池，**只能在本请求存活期间使用**。Context 原则上只由请求 goroutine 使用；不要把它存到全局、缓存、后台任务或 SSE 终态回调中。

```go
// @Get("/audit")
func audit(c *gbl.Context) string {
    path := c.Path()
    requestId := c.Header("X-Request-ID")
    // 只传自己的值，不在 goroutine 中捕获 c。
    go func(path, requestId string) {
        gbl.Info("audit", "path", path, "request_id", requestId)
    }(path, requestId)
    return "accepted"
}
```

取出指针、map、切片或结构体不等于深拷贝。若异步任务还会与请求代码共享可变数据，请自行复制或同步；需要可靠投递和停机等待时，使用由应用管理的任务队列，而不是无限启动 goroutine。

继续阅读：[请求级取值](/docs/values)、[ResponseWriter 进阶](/docs/response-writer)、[SSE 实时流](/docs/sse)。
