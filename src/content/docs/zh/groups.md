# 路由分组

`gbl.Group(prefix)` 返回 `RouteGroup` 注册句柄。它为路由添加路径前缀，并按**分组对象**隔离中间件；不是独立引擎，也不是嵌套路由器。

## 前缀与链式注册

```go
api := gbl.Group("/api")
api.
    Get("/ping", func() string { return "pong" }).
    Post("/ping", func() string { return "posted" }).
    Get("version", func() string { return "v1" })
```

上面是 `Run()` 前的注册片段。对应路径为 `/api/ping`、`/api/ping`、`/api/version`，每个方法返回同一分组句柄。

前缀与路径之间插入一个斜杠，然后按统一路由语法规范化：

| 前缀 | 路由路径 | 最终路径 |
| --- | --- | --- |
| `/api` | `/users` | `/api/users` |
| `/api/` | `users` | `/api/users` |
| `/api` | 空字符串或 `/` | `/api` |
| 空字符串 | `/users` | `/users` |
| 空字符串 | `/` | 启动失败：根路径不可注册 |

前缀可以包含动态段，例如 `Group("/teams/:teamID")`，然后通过 handler 的 `teamID` 参数绑定；整条拼接路径的变量名不能重复。

## RouteGroup 接口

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

分组没有 `Use` 或 `Group` 方法；分组中间件必须调用 `GroupUse`。要组织多级版本路径，显式创建 `Group("/api/v1")`、`Group("/api/v2")`。要共用中间件，把同一个中间件函数分别注册给需要的分组。

## 作用域按对象区分，不按字符串前缀推断

```go
admin := gbl.Group("/admin")
admin.GroupUse(requireUser)
admin.Get("/stats", stats)

gbl.Get("/admin/public", public)
other := gbl.Group("/admin")
other.Get("/help", help)
```

这是示意片段，`requireUser`、`stats`、`public`、`help` 由应用定义。`admin` 的中间件只作用于 `/admin/stats`：

- 不会自动应用到包级注册的 `/admin/public`。
- 不会应用到另一个前缀相同的分组 `other`。
- 全局 `gbl.Use` 则对所有成功匹配的路由生效。
- 框架直接处理的未匹配路由、自动 OPTIONS 或 CORS 预检，不运行这些路由中间件。

两组如果最终注册相同动词、相同结构的路径仍会发生全局冲突，不因对象不同而允许重复。

## 注册顺序：在 Run 时统一冻结

**当前 `GroupUse` 对同一分组的所有路由生效，包括此前注册的路由。** 全局 `Use` 和分组 `GroupUse` 都在 `Run()` 组装时读取最终中间件列表。

```go
api := gbl.Group("/api")
api.Get("/first", func() string { return "first" })

api.GroupUse(func(c *gbl.Context) {
    gbl.Info("group request", "path", c.Path())
    c.Next()
})

api.Get("/second", func() string { return "second" })
// /api/first 和 /api/second 都执行上面的分组中间件。
```

旧版“路由注册时快照分组中间件”“后追加只影响后续路由”的说明不适用于当前实现。

同一列表里的中间件仍按追加顺序执行；`GroupUse(a, b)` 后 `GroupUse(c)` 得到 `a → b → c`。包含 nil 的整个追加批次会被拒绝，不会部分追加。

一旦 `Run()` 认领引擎，`Group`、`GroupUse` 和所有动词注册都不能再调用；这也包括 `Run()` 正在启动尚未监听的时候。

## 链的执行顺序

```text
请求进入：全局中间件 → 分组中间件 → 业务 handler
正常回程：分组中间件 ← 全局中间件
```

`c.Next()` 会先运行剩余链，再返回当前中间件。显式 `AbortWithStatusString` / `AbortWithStatusJSON` 通过 panic 展开，不会继续运行普通回程代码，但会执行 defer。

压缩由 `SetCompress` 安装到引擎链中，而不是给某个分组调用 `GroupUse(Compress(...))`；CORS 在整个引擎外层。完整顺序见[中间件](/docs/middleware)、[跨域 CORS](/docs/cors)、[响应压缩](/docs/compression)。

## 完整示例：两个版本，共用鉴权

下面的 token 仅用于本地演示，真实项目应替换为安全的凭据验证：

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func requireToken(c *gbl.Context) {
    if c.Header("Authorization") != "Bearer demo-token" {
        c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
    }
    c.Next()
}

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        defer func() {
            gbl.Info("access", "method", c.Method(), "path", c.Path(),
                "status", c.StatusCode(), "elapsed", time.Since(start))
        }()
        c.Next()
    })

    v1 := gbl.Group("/api/v1")
    v1.GroupUse(requireToken)
    v1.Get("/ping", func() string { return "v1" })

    v2 := gbl.Group("/api/v2")
    v2.Get("/ping", func() string { return "v2" })
    v2.GroupUse(requireToken)

    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
```

```bash
curl -i "http://localhost:9801/api/v2/ping"
# 401，unauthorized

curl -H "Authorization: Bearer demo-token" "http://localhost:9801/api/v1/ping"
# v1

curl "http://localhost:9801/health"
# ok
```

`v2` 后注册鉴权也有效。`/health` 只有全局访问日志，不受两个分组的鉴权影响。

## 接下来

- [中间件](/docs/middleware)：Next、拒绝和 defer 的准确执行语义。
- [路由](/docs/routing)：路径语法与冲突。
- [服务生命周期](/docs/lifecycle)：组装期与单次启动。
