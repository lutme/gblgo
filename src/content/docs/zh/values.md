# 请求级取值

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

中间件可用 `c.Set` 保存已经计算好的用户、租户或请求 ID，后续中间件与 handler 用 `c.Get[T]` / `c.Value[T]` 读取。这个键值袋属于本请求；它不是 path/query/body 的绑定来源，框架也不会按 handler 参数名自动注入袋子里的值。

## Set、Get 与 Value

| API | 行为 |
|---|---|
| `Set(key string, value any)` | 保存值；同名 key 覆盖旧值；首次使用时创建内部 map |
| `Get[T any](key string) (T, bool)` | 通过 Go 类型断言读取；缺失或类型不符返回 `T` 零值和 false |
| `Value[T any](key string) T` | 等同于忽略 `Get` 的 bool；缺失或类型不符只返回零值 |

当前模块要求 **Go 1.27**，`Get` 与 `Value` 是带自身类型参数的方法。直接使用 `c.Get[int64](key)`，不要使用旧版包级取值助手。`Get` 和 `Value` 在 nil Context 上安全返回 miss/零值，`Set` 不提供 nil receiver 保护。

下面是完整的 Go 程序；示例用户 ID 为固定演示值，真实应用应先验证会话再存入：

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

const userIDKey = "app.user_id"

func main() {
    gbl.Use(func(c *gbl.Context) {
        c.Set(userIDKey, int64(7))
        c.Next()
    })

    gbl.Run()
}

// @Get("/me")
func me(c *gbl.Context) string {
    id, ok := c.Get[int64](userIDKey)
    if !ok {
        return "anonymous"
    }
    return fmt.Sprintf("user %d", id)
}
```

`Value` 适合允许缺省的值，如 `c.Value[string]("app.display_name")`。认证、权限和其他必须区分“缺失”与“合法零值”的场景，使用 `Get` 检查 bool，不能把零值自动当作可信身份。

## 类型断言，不是类型转换

取值规则与普通 Go 类型断言一致：

```go
c.Set("count", int64(7))

n, ok := c.Get[int64]("count") // 7, true
_, wrong := c.Get[int]("count") // 0, false：不会转换 int64 -> int
v, exists := c.Get[any]("count") // 动态值为 int64(7), true
_, missing := c.Get[string]("missing") // "", false

_ = n
_ = ok
_ = wrong
_ = v
_ = exists
_ = missing
```

- `int`、`int64` 和自定义命名类型是不同类型，不做数字转换或字符串解析。
- 读取接口类型时，存入的动态类型必须实现该接口；不要求它原本就是以同一个接口变量存入。
- `Get[any]` 可读取任何已存入值，不额外限制其动态类型。
- `Set` 允许任何值，包括 nil；后一次 `Set` 会同时改变值和动态类型。

## nil、typed-nil 与缺失

nil 不是“删除 key”。显式 nil 和带动态类型的 nil 指针有不同语义：

| 存入情况 | 读取 | 结果 |
|---|---|---|
| key 不存在 | `Get[any]` | `nil, false` |
| `Set("x", nil)` | `Get[any]` 或其他空接口类型 | `nil, true` |
| `Set("x", nil)` | `Get[string]`、`Get[*User]` 或非空接口类型 | 零值、false |
| `Set("x", (*User)(nil))` | `Get[*User]` | `nil, true` |
| `Set("x", (*User)(nil))` | `Get[any]` | 包含 `*User` 动态类型的接口、true；该接口本身不等于 nil |

```go
type User struct {
    Id int64
}

c.Set("empty", nil)
c.Set("user", (*User)(nil))

empty, emptyOK := c.Get[any]("empty") // nil, true
user, userOK := c.Get[*User]("user") // nil, true
boxed := c.Value[any]("user") // boxed != nil，但内部指针为 nil

_ = empty
_ = emptyOK
_ = user
_ = userOK
_ = boxed
```

若 typed-nil 的动态类型实现某个非空接口，也可以成功断言到该接口；成功不意味着其中的指针非 nil。调用方法前按应用契约判断，避免 nil 解引用。`Value` 丢弃存在性，因此不能区分未设置、类型不符和合法零值。

## 与中间件和自动绑定协作

用常量集中定义 key，并使用应用前缀，避免不同中间件意外覆盖。用户信息应由可信中间件验证后保存，handler 显式读取：

```go
// @Get("/account")
func account(c *gbl.Context) map[string]int64 {
    id, ok := c.Get[int64](userIDKey)
    if !ok {
        c.AbortWithStatusString(http.StatusUnauthorized, "unauthorized")
    }
    return map[string]int64{"id": id}
}
```

这里需要导入 `net/http`。中止会展开整条链，不执行普通 post-Next 代码；日志和清理应放在 defer，见[中间件](/docs/middleware)。声明普通 `id int64` 参数仍绑定请求输入，不会读取 `userIDKey`，不要把客户端可控输入和已认证身份混为一谈。

## 所有权、并发与池化

袋子按需创建、请求结束时清空并复用，超大 map 不会无限保留。池化降低常见路径的分配，但首次创建、map 扩容、值装箱等仍可能分配，不能笼统保证所有 `Set/Get` 零分配。

- `Set/Get/Value` 没有并发锁，只在请求 goroutine 中操作；
- map 清空不会销毁应用自己持有的对象，但 `Get` 不复制指针、切片或 map 的内容；
- 不保留 Context，不在异步回调里重新从它取值；先取出必要数据，并按需要深拷贝或同步共享对象；
- 请求取消和 deadline 使用 `c.Context()`，键值袋不替代标准 `context.Context` 的取消机制。

继续阅读：[Context 详解](/docs/context)、[错误与 panic](/docs/errors)、[SSE 实时流](/docs/sse)。
