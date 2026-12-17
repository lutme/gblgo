# 路由

GBL 提供七个包级动词注册函数。每次调用接收路径和处理函数，操作同一个默认引擎；在 `Run()` 时统一校验、编译并冻结。

## 动词与自动参数来源

| 注册函数 | HTTP 方法 | 自动绑定来源 |
| --- | --- | --- |
| `Get(path, fn)` | GET | 路径、query |
| `Head(path, fn)` | HEAD | 路径、query |
| `Post(path, fn)` | POST | 路径，以及由 Content-Type 决定的 body/query |
| `Put(path, fn)` | PUT | 同 POST |
| `Patch(path, fn)` | PATCH | 同 POST |
| `Delete(path, fn)` | DELETE | 路径、query |
| `Options(path, fn)` | OPTIONS | 路径、query |

没有 `Any`、`Handle` 或一个调用注册多个动词的公开 API。同一普通函数可以分别注册到不同动词：

```go
func status() string { return "ok" }

func main() {
    gbl.Get("/status", status)
    gbl.Post("/status", status)
    gbl.Run()
}
```

这是应用片段；完整程序还需要包声明和框架导入。handler 身份和类型限制对包级与分组的所有十四个动词入口一致，见[Handler 与参数装配](/docs/handlers)。

## 路径语法

一个路径由 `/` 分隔的非空段构成。动态段有两种等价写法：

```go
gbl.Get("/users/:id", func(id int) string { return strconv.Itoa(id) })
gbl.Get("/articles/{slug}", func(slug string) string { return slug })
```

片段需要导入 `strconv`。不要把同一动词的 `/users/:id` 和 `/users/{id}` 同时注册，它们结构相同，会产生冲突。

### 合法性规则

- 注册路径首尾空白会被修剪，缺省开头斜杠会补齐。
- 连续斜杠和尾部斜杠产生的空段被移除；`users//list/` 注册为 `/users/list`。
- 空字符串、只有斜杠的路径以及 `/` 不能注册；当前没有根路径处理器。
- `:name` 的冒号必须位于段首，段中不能再出现冒号或花括号。
- `{name}` 必须包住整个段，花括号只能有这一对。
- 变量名必须是合法的 Go 标识符，不能是关键字、空字符串或 `_`，同一路径内不能重复。
- 每个路径最多 1024 个非空段；超过限制会在启动时失败。

| 路径 | 含义或结果 |
| --- | --- |
| `/v1:beta` | 合法静态段；非段首冒号不是变量标记 |
| `/users/:userId` | 单段变量 `userId` |
| `/users/{id}` | 单段变量 `id` |
| `/:`、`/::id`、`/:id:id` | 非法冒号变量 |
| `/{} `、`/{id`、`/{{id}}`、`/v1{id}` | 非法花括号变量 |
| `/:_`、`/:type`、`/:a/:a` | 非法或重复名称 |
| `/files/*path` | 普通字面量 `*path`，不是 catch-all |

动态变量匹配**恰好一个非空段**。`/files/:name` 不匹配 `/files/a/b`。框架没有多段通配符、正则参数或可选参数语法。

## 请求路径规范化与限制

请求路径中的重复和尾部斜杠会在内部规范化，不通过 301/308 重定向处理。进入中间件后 `c.Path()` 得到规范化路径，`c.RequestURI()` 保留原始请求目标及 query。

例如 `/users//42/` 与 `/users/42` 命中同一路由。框架不会把 `.`、`..` 段当作文件系统路径自动清理；静态文件功能应由应用自行做安全路径校验。

请求在 `RawPath` 中带编码斜杠 `%2F` / `%2f` 时返回 400，避免一个参数变成多个段的歧义。请求超过 1024 个非空路径段时返回 414。匹配区分大小写，`/Users` 与 `/users` 不同。

## 匹配顺序

每个动词拥有独立的静态 map 和动态树：

1. 原始路径直接查询当前动词的静态 map。
2. 未命中时检查并执行必要的路径规范化，再查询静态 map。
3. 动态树逐段匹配，每层先试静态子节点，失败后试变量子节点。
4. HEAD 只有在自身静态与动态路由都未命中后，才整体回退到 GET。

```go
gbl.Get("/users/:id", func(id string) string { return "id=" + id })
gbl.Get("/users/new", func() string { return "new user" })
```

`GET /users/new` 返回 `new user`，不受注册顺序影响。`GET /users/42` 返回 `id=42`。

### 动态分支的回溯

```go
gbl.Get("/a/:x/end", func(x string) string { return "x=" + x })
gbl.Get("/a/b/other", func() string { return "other" })
```

| 请求 | 匹配 |
| --- | --- |
| `/a/b/other` | 静态 `b` 分支成功 |
| `/a/b/end` | 静态分支失败后回到变量分支，`x=b` |

匹配到的终端路由拥有自己的参数名；共享变量树节点不会把另一条路由的参数名泄漏到当前请求。

## 冲突检查

同一动词下，下列情况启动失败：

- 规范化后相同的静态路径，例如 `/a/b` 与 `/a//b/`。
- 结构相同的动态路径，例如 `/users/:id` 与 `/users/{name}`。
- 同一条路由重复注册，即使 handler 相同。

静态路径和动态路径可以重叠，依靠静态优先决定；不同动词可以使用相同路径。不同分组、手动注册与注解注册最终也进入同一个路由集合，不能借入口不同绕过冲突检查。

## HEAD 兜底

某个 HEAD 请求未命中任何显式 HEAD 路由时，尝试 GET。普通 GET handler 会执行，但实际 `net/http` 服务不向客户端发送 body；Context 的 `Size()` 仍可能表示逻辑 body 长度。

```go
gbl.Get("/health", func() string { return "ok" })
// HEAD /health 使用 GET，状态200，无线上的响应体。
```

存在 GET 静态路由与 HEAD 动态路由时，**先命中的 HEAD 动态路由优先**，不是 GET 的静态路由抢先。GET 是兜底，不是与 HEAD 混排。

SSE 路由的 HEAD 兜底只完成绑定、校验和响应头，不运行 SSE 业务发送循环，见[SSE 实时流](/docs/sse)。不要无条件承诺 HEAD 必然带某个 `Content-Length`；其生成还取决于底层服务器的写出行为。

## OPTIONS 与 Allow

没有匹配的显式 OPTIONS handler 时：

| 目标 | 结果 |
| --- | --- |
| 其它已支持动词可访问的路径 | `204 No Content` 与 `Allow` |
| 完全不存在的路径 | `404 Not Found` |
| 请求目标为 `*` | `204 No Content`，列出框架支持的全部动词 |

`Allow` 包含实际可达方法、GET 隐含的 HEAD，以及可达路径隐含的 OPTIONS，顺序为 GET、HEAD、POST、PUT、PATCH、DELETE、OPTIONS。

```go
gbl.Post("/items", func() string { return "created" })
// OPTIONS /items -> 204，Allow: POST, OPTIONS
```

显式 handler 可以接管普通路径的 OPTIONS：

```go
gbl.Options("/items", func(w http.ResponseWriter) {
    w.Header().Set("Allow", "POST, OPTIONS")
    w.WriteHeader(http.StatusNoContent)
})
```

启用 CORS 后，浏览器的**预检 OPTIONS**由最外层 CORS 处理，可能不进入路由或中间件；不要将它与上述普通 OPTIONS 兜底混为一谈。见[跨域 CORS](/docs/cors)。

## 未匹配与错误边界

| 情况 | 默认响应 | 是否执行路由中间件 |
| --- | --- | --- |
| 所有动词都无匹配路径 | 404 `Not Found` | 否 |
| 已支持动词请求可达路径但该动词无路由 | 405 `Method Not Allowed` + `Allow` | 否 |
| 自动 OPTIONS 应答 | 204 + `Allow` | 否 |
| TRACE、CONNECT、其它自定义或大小写不符动词 | 501 `Not Implemented` | 否 |
| 编码斜杠 / 过多路径段 | 400 / 414 | 否 |

例如只注册 GET 与 POST `/res`，`PUT /res` 的 `Allow` 为 `GET, HEAD, POST, OPTIONS`。路由不存在不会自动变成应用 JSON 错误信封；404/405 与自动 OPTIONS 是直接固定响应。501 及路径检查失败则通过框架 panic 边界，可能由已注册的 PanicProcessor 处理，见[错误与 panic](/docs/errors)。

## 接下来

- [路由分组](/docs/groups)：组织前缀和中间件作用域。
- [注解路由与扫描](/docs/annotations)：通过注释声明路由。
- [Handler 与参数装配](/docs/handlers)：同名路径参数的转换与签名校验。
