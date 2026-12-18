# 中间件

中间件是 `gbl.HandlerFunc`，签名固定为 `func(c *gbl.Context)`。在 main 中用 `gbl.Use` 代码注入，匹配路由的执行链为 **全局中间件 → 终端 handler**，按追加顺序执行。`@Group` 只是包级路径前缀，没有分组中间件或 `@GroupUse`。GBL 不要求调用 `Next` 才继续，但需要它才能围绕下游安排响应阶段代码。

## Next 与洋葱顺序

`c.Next()` 是同步调用：执行当前环之后的剩余链，然后返回。所有嵌套调用共享一个游标，正常使用不会重复执行 handler。

```text
A before
  B before
    handler：运行、暂存返回值
  B after
A after
框架自动写回暂存结果
```

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Use(func(c *gbl.Context) {
        gbl.Info("A before")
        c.Next()
        gbl.Info("A after")
    })
    gbl.Use(func(c *gbl.Context) {
        gbl.Info("B before")
        c.Next()
        gbl.Info("B after")
    })
    gbl.Run()
}

// @Get("/api/ping")
func ping() string {
    gbl.Info("handler")
    return "pong"
}
```

使用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动。GET `/api/ping` 的正常顺序为 A before、B before、handler、B after、A after。正常返回值在链完整回溯后自动提交；直接 Write、Flush、Hijack 与 [SSE](/docs/sse) 有不同的提交时机。

### 不调用 Next 不会拦住下游

```go
gbl.Use(func(c *gbl.Context) {
    c.Set("app.locale", c.Header("Accept-Language"))
    // 不调用 Next：函数返回后，外层驱动仍继续下一环。
})
```

这适合只做请求前置工作的中间件，但其 defer 会在下游开始之前执行。要测量下游耗时或做下游清理，应显式调用 `c.Next()`；仅 `return` 不是鉴权拒绝。

## 中止会展开整条链

公开中止 API 只有：

```go
c.AbortWithStatusString(http.StatusForbidden, "forbidden")
c.AbortWithStatusJSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
```

没有 `c.Abort()` 或 `c.Aborted()`。这两个方法不仅移动游标，还通过内部 panic 展开调用栈：

1. 尚未开始的下游中间件和 handler 不运行；
2. 中止调用之后的普通代码不运行；
3. 已调用 `Next` 的上游中间件，其普通 post-Next 代码也不运行；
4. 所有已注册的 defer 按 Go 规则执行，直到恢复边界。

下面是 main 包片段，需要导入 `net/http` 和 GBL：

```go
func main() {
    gbl.Use(func(c *gbl.Context) {
        defer gbl.Info("outer defer")
        c.Next()
        gbl.Info("outer after")
    })
    gbl.Run()
}

// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusString(http.StatusForbidden, "forbidden")
    gbl.Info("unreachable")
}
```

请求 `/deny` 不执行 outer after 或 unreachable，仍执行 outer defer。

### 中止响应不是无条件覆盖

新中止响应仅接受 **200–999** 的最终状态，不能用它发送 1xx/101。尚未记录状态时写入安全文本或 JSON，然后终止；204、205、304 等无 body 状态只提交头。JSON 编码错误记录日志，并通过错误边界产生固定 500，而不是回显编码细节。

一旦记录过最终状态，或已经 Write、Flush、Hijack，中止会保留原响应、忽略新的 status/body，只终止链。即使只是 `WriteHeader(202)` 尚未落线，也不会被 `AbortWithStatusString(403, ...)` 改成 403。不要把它用作“任何阶段都能替换响应”的方法。

### 应用 recover 会改变中止行为

框架最外层有请求 panic 边界。应用自己写的 defer/recover 可以更早拦截 panic，包括框架中止；这时应用负责日志、清理及响应，不能期待它再到达外层 `PanicProcessor`。不要写吞掉所有 panic 却不完成响应的“恢复中间件”。普通 recover 也不能保护另一个 goroutine，后台任务要自行建立恢复和生命周期策略。详见[错误与 panic](/docs/errors)。

## 用 defer 记录失败路径

仅在 `c.Next()` 后记录日志，会漏掉显式中止、绑定失败、校验失败和 handler panic。下面是完整可运行示例：

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        started := time.Now()
        c.Set("app.request_id", c.Header("X-Request-ID"))
        defer func() {
            gbl.Info("access",
                "method", c.Method(),
                "path", c.Path(),
                "status", c.StatusCode(),
                "size", c.Size(),
                "duration", time.Since(started))
        }()
        c.Next()
    })

    gbl.Run()
}

// @Get("/ping")
func ping() string { return "pong" }

// @Get("/deny")
func deny(c *gbl.Context) {
    c.AbortWithStatusString(http.StatusForbidden, "forbidden")
}
```

**defer 执行不等于最外层恢复已经完成。** 未提交的裸 panic 在 middleware defer 执行时可能仍显示默认 200，之后才由外层边界生成 500；绑定失败也是同样的时序。`StatusCode` 与 `Size` 是当前有效值，不是最终线上审计保证。需要最终 panic 指标时，在自己的 `PanicProcessor` 中记录其实际输出状态；传输写失败由框架另行记录。SSE 的这个耗时是整个流的生命周期，不是首帧延迟。

## 在链上传递请求数据

中间件没有自动业务参数绑定，用 Context accessor 获取输入，用键值袋传递计算结果：

main 包片段，需导入 GBL：

```go
func main() {
    gbl.Use(func(c *gbl.Context) {
        if id := c.PathParam("id"); id != "" {
            c.Set("app.resource_id", id)
        }
        c.Next()
    })
    gbl.Run()
}

// @Get("/resources/:id")
func resource(c *gbl.Context) string {
    return c.Value[string]("app.resource_id")
}
```

读取请求头用 `c.Header(...)`，不要使用 `c.Request`。令牌校验和资源权限检查由应用实现；不要仅凭 query、Cookie 存在或客户端提供的 ID 就认定身份可信。`Get[T]` 的精确类型与 nil 规则见[请求级取值](/docs/values)。

## 响应阶段能做什么

正常 `Next` 返回后可观察 `Result()`、`StatusCode()`、`Size()` 和 `IsWritten()`。`Result()` 是原始返回值，不是 JSON 字节，也不会因压缩而改变；它首次读取才装箱。中间件没有设置暂存返回值或直接获取响应 writer 的公开 API。

- 要完全控制响应，在 handler 声明 `http.ResponseWriter`，见[ResponseWriter 进阶](/docs/response-writer)；
- 仅 WriteHeader 或 Flush 不表示已经写过 body，`IsWritten()` 可以仍为 false；
- 手动 Write（包括空写）和成功 Hijack 会阻止自动返回值写回；
- 用中止方法写响应会跳过剩余普通回溯代码，不适合实现通用的“重写所有成功结果”中间件。

## 注册与内置策略

全局 `Use` 在 **Run 组装时冻结**，适用于全部已选的成功匹配路由。必须在 Run 认领引擎前完成，之后修改会失败；一次可传多个中间件，包含 nil 的批次整体拒绝，不会部分追加。注解只声明路由和包前缀，不注入中间件或异常处理器。

以下片段放在 `main()` 的 `gbl.Run()` 前：

```go
gbl.Use(func(c *gbl.Context) {
    c.Set("app.scope", "application")
    c.Next()
})
gbl.RegisterPanicProcessor(func(_ any) (any, gbl.HTTPStatus) {
    return "Internal Server Error", gbl.HTTPStatus(500)
})
gbl.SetCompress(gbl.DefaultCompression)
```

PanicProcessor 只渲染到达外层、仍未提交且未 Hijack 的 panic，不应泄漏内部错误。`http.ErrAbortHandler` 绕过框架日志与 panic 渲染，传给 net/http 中止请求。gzip 通过 `SetCompress` 安装为单一全局策略，没有公开的 Compress 中间件供 Use 使用；只处理尚未提交的暂存响应，见[响应压缩](/docs/compression)。[CORS](/docs/cors) 包在引擎外层，预检可在路由链前结束。

## 请求生命周期与覆盖范围

1. 可选 CORS 外层先处理来源和预检。
2. 引擎检查方法、query 参数数量、路径并匹配路由。404/405 与自动 OPTIONS 等没有匹配 handler 的出口不运行路由中间件。
3. 匹配后准备 body 边界，创建池化 Context，设置可推导的临时 Content-Type。
4. 执行冻结链；终端先解析、绑定、校验，再运行 handler；SSE 在校验后启动。
5. 正常链回溯后自动写回暂存结果，或保留应用已写/Hijack 的响应。
6. 清理 multipart 文件与池化对象；请求 goroutine 上未被应用拦截的 panic 到最外层恢复边界。

因此 `gbl.Use` 并不是覆盖所有 HTTP 出口的外层访问日志包装器。不要保留池化 Context、body 或 writer，也不要从 middleware 启动会跨请求访问它们的 goroutine。

继续阅读：[Context 详解](/docs/context)、[错误与 panic](/docs/errors)、[路由分组](/docs/groups)。
