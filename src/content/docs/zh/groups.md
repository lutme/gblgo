# 路由分组

`@Group` 是 **package 声明上的包级路径前缀**，不是注册句柄或嵌套路由器。路由仍通过普通函数上的 `@Get` 等注解声明；没有分组中间件或 `@GroupUse`，全局中间件在 main 中用 `gbl.Use` 注入。

## 一个包，一个前缀声明

在一个活动非 test 文件的 package 声明上方写：

```go
// @Group("/v1")
package controller
```

同包所有已选路由共享 `/v1`，包括其他文件中的路由。**每个包仅允许一个活动非 test 文件声明 `@Group`**；重复声明即使前缀相同也报错。无需在每个文件重复标注。

| 前缀 | 路由注解 | 最终路径 |
| --- | --- | --- |
| `/v1` | `@Get("/users")` | `/v1/users` |
| `/v1/` | `@Post("/users/")` | `/v1/users` |
| 未声明 | `@Get("/users")` | `/users` |
| `/teams/:teamID` | `@Get("/users/:id")` | `/teams/:teamID/users/:id` |

前缀和路由路径都必须有前导 `/` 与至少一个非空段；空值、`/` 或仅斜线不合法。**有前缀也不能写 `@Get("/")` 来访问前缀本身**。多余斜线按统一语法折叠。动态前缀参数可按 handler 参数名或字段绑定名绑定；拼接后不能重复变量名，也不能绕过全局路径冲突检查，见[路由](/docs/routing)。

## 扫描与元数据

- 无 `@Scan` 时，CLI 扫描整个活动 main 包，以及应用目录下同模块合格的非 main 子包。
- 有 `@Scan` 时，main 全包仍扫描；其他包只有匹配文件贡献路由。
- 对贡献路由的包，CLI 从**全部活动非 test 文件**读取 `@Group`，即使声明前缀的文件未被 `@Scan` 选中。
- build tags / GOOS / GOARCH 排除的文件不贡献路由或 Group 元数据，`_test.go` 也不贡献。
- 依赖、嵌套模块、其他 main 包以及 Go 包选择排除的目录不纳入；目录和文件规则严格区分大小写，`api/` 没有特殊地位。

例如 `controller/prefix.go` 声明 `@Group("/v1")`，而 `@Scan("*Handler.go")` 只选中 `controller/UserHandler.go`：其路由仍使用 `/v1`。不能靠 Scan 排除另一个活动前缀声明来避开重复错误。详细选择规则见[注解路由与扫描](/docs/annotations)。

## 子包不继承

`controller` 的 `/v1` 不会影响 `controller/admin`。子包独立声明自己的完整前缀，例如 `/v1/admin`；否则其注解路径保持原样。

这也是版本组织方式：`v1` 与 `v2` 是各自的 Go 包，分别声明 `/api/v1` 与 `/api/v2`，不是创建两条分组对象链。

## 完整示例：两个版本与全局策略

在依赖 GBL 的 Go 1.27+ 模块中，main 位于模块根目录。文件布局：

```text
main.go
v1/ping.go
v2/ping.go
```

`v1/ping.go`：

```go
// @Group("/api/v1")
package v1

// @Get("/ping")
func Ping() string { return "v1" }
```

`v2/ping.go`：

```go
// @Group("/api/v2")
package v2

// @Get("/ping")
func Ping() string { return "v2" }
```

外包 handler 必须导出。`main.go`：

```go
package main

import (
    "net/http"
    "strings"
    "time"

    "github.com/gblgo/gbl"
)

func requireToken(c *gbl.Context) {
    if strings.HasPrefix(c.Path(), "/api/v1/") || strings.HasPrefix(c.Path(), "/api/v2/") {
        if c.Header("Authorization") != "Bearer demo-token" {
            c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
        }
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
    gbl.Use(requireToken)
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

鉴权函数是**全局中间件内的显式应用策略**，不是分组中间件；它按路径判断，使 `/health` 仍可公开访问。演示 token 与路径判断不是完整生产鉴权方案。

```bash
go run github.com/gblgo/gbl/cmd/gbl run
```

另一个终端验证：

```bash
curl -i "http://localhost:9801/api/v2/ping"
# 401, unauthorized

curl -H "Authorization: Bearer demo-token" "http://localhost:9801/api/v1/ping"
# v1

curl "http://localhost:9801/health"
# ok
```

全局 `Use` 在 `Run()` 组装时冻结，按追加顺序执行，包含 nil 的批次整体拒绝。`RegisterPanicProcessor` 也仍在 main 中代码注入。`c.Next()`、显式拒绝与 defer 语义见[中间件](/docs/middleware)。框架直接处理的 404/405、自动 OPTIONS 与 CORS 预检不执行这些路由中间件。

## 接下来

- [中间件](/docs/middleware)：全局链、Next 与拒绝。
- [路由](/docs/routing)：路径语法与冲突。
- [服务生命周期](/docs/lifecycle)：组装期与单次启动。
