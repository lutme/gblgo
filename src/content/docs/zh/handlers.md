# Handler 与参数装配

GBL 根据 handler 的**函数身份、签名和绑定名**生成请求处理计划，再按请求来源装配业务参数、执行校验并序列化返回值。handler 不是任意函数都能注册；类型正确也不代表函数身份符合要求。

本章说明整体契约。详细取值规则分别见 [JSON 参数绑定](/docs/json-binding)、[Form 与 Query 绑定](/docs/form-binding)、[参数校验](/docs/validation)和[文件上传](/docs/uploads)。

## 哪些函数可以注册

路由先被收集，在 `Run()` 的路由生成阶段完成身份、签名和绑定计划校验；不合法的配置会使启动失败。

| 函数形态 | 结果与条件 |
|---|---|
| 普通已声明函数，包括其他包的函数 | 支持，仍须满足签名和参数名要求 |
| 变量保存的已声明函数，例如 `alias := lookup` | 可用；赋给变量不改变底层运行时函数身份 |
| 注册调用链内定义的函数字面量 | 支持，包括捕获变量的闭包 |
| 注册调用链外定义的字面量 | 拒绝；例如工厂返回闭包后，工厂已退出才注册 |
| 方法值 `service.Lookup` | 拒绝，改用已声明函数或注册范围内的字面量转调 |
| 方法表达式 `(*Service).Lookup` | 拒绝，即使它在 Go 中是函数值 |
| 泛型实例化 `echo[int]` | 拒绝，包括相关实例化闭包；用非泛型函数转调 |
| `reflect.MakeFunc` 等合成函数、编译器包装函数 | 拒绝 |
| nil、非函数值、nil 函数 | 拒绝 |

这些判断依据**运行时函数符号、类型身份以及注册时的调用链**，不是对注册表达式进行一套严格 AST 白名单检查。字面量的定义者必须仍在注册调用链中；是否写在 `gbl.Get(...)` 的同一行并不是唯一条件。包级变量保存的字面量也不能被一概视为可用。

```go
package main

import (
    "strconv"

    "github.com/gblgo/gbl"
)

func lookup(id int) string {
    return "user " + strconv.Itoa(id)
}

func registerRoutes(prefix string) {
    alias := lookup
    gbl.Get("/users/:id", alias)
    gbl.Get("/greeting", func(name string) string {
        return prefix + name
    })
}

func main() {
    registerRoutes("hello ")
    gbl.Run()
}
```

```sh
curl 'http://localhost:9801/users/42?id=99'
# 200: user 42
curl 'http://localhost:9801/greeting?name=Ada'
# 200: hello Ada
```

转调方法或泛型业务函数时，保持包装函数本身为普通函数，或在活跃注册范围内定义包装字面量；仅将原方法值赋给另一个变量不能解除限制。

## 签名约束

- 不支持变参，例如 `func(tags ...string)`；重复文本值请用 `[]string`。
- 至多一个返回值；`func() (User, error)` 会使启动失败。
- 返回值必须是支持的具体类型，或实现 `error` 的类型。`any` 和不实现 `error` 的普通接口不能作为返回类型。
- 含 `gbl.SSEWriter` 的 handler 只能注册在 GET，不能同时声明响应 writer，也不能有返回值。
- 参数与返回值的指针链有深度限制；递归指针类型不会被无限展开。

业务参数能否绑定还取决于 HTTP 方法和路由变量。例如 GET 上的 `map[string]int` 无法由文本绑定，会在启动时拒绝；POST 可以从 JSON 解码它。不要把“其他参数属于业务参数”理解为“所有 Go 类型在所有来源下都能绑定”。

## 注入参数与业务参数

| 参数类型 | 来源 | 需要形参名 | 计入 JSON 业务参数个数 |
|---|---|---|---|
| `*gbl.Context` | 本次请求上下文 | 否 | 否 |
| `http.ResponseWriter`，或框架公开 writer 能满足的接口 | 包装后的响应 writer | 否 | 否 |
| `gbl.SSEWriter` | GET 的 SSE 事件流 | 否 | 否 |
| `multipart.FileHeader`、`*multipart.FileHeader`、`[]multipart.FileHeader`、`[]*multipart.FileHeader` | 同名 multipart 文件字段 | 是 | 否 |
| 其余参数 | path、query 或 body 中的业务值 | 通常是；单个自描述结构体例外 | 是 |
| `*http.Request` | **不支持**，启动失败 | — | — |

writer 不是任意实现 `http.ResponseWriter` 的具体类型都能接收：框架还会检查实际公开视图能否赋给该静态类型。例如 `*httptest.ResponseRecorder` 不能用作注入参数。标准可选能力的要求与运行时支持见 [ResponseWriter 进阶](/docs/response-writer)。

只有 Context/writer/SSE 的 handler 不触发自动参数解析；体方法仍受请求体边界保护。文件参数会触发解析，但不算业务参数。需要请求头、请求体或取消信号时，通过 Context 访问，不要声明 `*http.Request`：

```go
// 放在 main 或注册函数内。
gbl.Post("/trace", func(c *gbl.Context) string {
    return c.Header("X-Trace-ID")
})
```

Context 和注入 writer 只在当前请求有效，不得跨请求持有。详见 [Context](/docs/context)和 [SSE](/docs/sse)。

## 绑定来源总矩阵

先确定方法，再确定媒体类型；**JSON 与 form/query 不是逐层回退关系**。

| 方法 / Content-Type | 自动读取 body | 非 path 业务值来源 | 同名 query 的作用 |
|---|---|---|---|
| GET / HEAD / DELETE / OPTIONS，任意 Content-Type | 否 | query | 正常绑定 |
| POST / PUT / PATCH，`application/json` 或 `application/*+json` | 是 | JSON body | 不参与自动业务绑定 |
| POST / PUT / PATCH，`application/x-www-form-urlencoded` | 是 | body 表单；缺少该 key 才用 query | body 拥有该 key 时排除 query 的所有同名值 |
| POST / PUT / PATCH，空 Content-Type | 是，按 urlencoded 处理 | 与上一行相同 | 与上一行相同 |
| POST / PUT / PATCH，`multipart/form-data` | 是 | 文本字段及独立的文件字段 | 文本 body key 优先；query 不能生成文件 |
| POST / PUT / PATCH，其他合法媒体类型 | 不解码成业务值 | query | 正常绑定；body 仍受大小边界限制 |

带参数的媒体类型（如 `application/json; charset=utf-8`）先经 MIME 解析。体方法上非法 Content-Type 是解析错误；非体方法的自动绑定不解析它。未知媒体类型不是自动 415：已知长度 body 不预读，未知长度可能被缓冲并回放以提前检查大小。

### path 的优先级

- 非结构体业务参数：同名 path 段优先，命中后不再解码对应 body/query 值。
- 结构体：不把整个段塞给外层结构体，而是按**字段绑定名**覆盖文本叶字段。
- JSON 结构体：先解码 JSON，再覆盖同名 path 字段；嵌套直接结构体/结构体指针也可覆盖。自定义 JSON 解码器、上传字段和容器元素有独立边界，见 [JSON 参数绑定](/docs/json-binding)。
- path 只能填标量、其指针和字节切片；不能填非字节切片、数组、map 或整个结构体。路由变量撞上无法承接它的业务参数/叶字段时，启动即拒绝，不是等每个请求都失败。

path 优先不等于不检查请求：启用自动解析时，损坏的 JSON 语法、非法表单转义等仍可能在 handler 前被拒绝。

### JSON 的业务参数个数

| 签名中的业务参数 | JSON 的形状 |
|---|---|
| 单个，如 `func(input User)` | 整个 body 解入 `input`，不限结构体；标量、切片、map 也可 |
| 单个加注入参数，如 `func(c *gbl.Context, input User)` | 仍将整个 body 解入 `input` |
| 多个，如 `func(input User, publish bool)` | 按精确形参名取顶层成员：`{"input":{"id":7},"publish":true}` |

缺少多参数 JSON 成员时使用该参数的零值，再执行校验。对象要求在真正进行成员解码时生效；若所有业务参数均由 path 提供，则只检查 JSON 语法，不要求顶层一定是对象。重复成员按顺序解码，可能合并结构体/map，不能简单说“只取最后一次”。完整示例见 [JSON 参数绑定](/docs/json-binding)。

## 绑定名与构建信息

### 参数名恢复

Go 反射提供类型，不提供形参名。GBL **优先读取可执行文件自己的 DWARF**；没有适用元数据时，仅在识别出的本地 `go run` / `go test` 环境尝试源码后备。普通部署二进制不会随意扫描磁盘源码。

源码后备要求可定位到绝对 `.go` 路径、签名位置唯一、文件未在编译/启动后改变，且不存在检测到的 `GOFLAGS -overlay`。`-trimpath`、同一行的多个字面量等会限制后备；已有冲突 DWARF 或参数数目不匹配不会被源码猜测覆盖。

| 参数形态 | 名称要求 |
|---|---|
| 标量、切片、map、接口或其指针 | 必须恢复可用形参名，即使单参数 JSON 消费整个 body |
| 多个业务参数中的结构体 | 必须恢复名称，用于 JSON 顶层成员选择 |
| 文件参数 | 必须恢复名称，用于文件字段查找 |
| 唯一业务参数是结构体或通向结构体的指针链 | 自描述：从反射获取字段名，不需要恢复该形参名 |
| Context / writer / SSE | 不需要名称 |

无名称或 `_` 的需名称参数会使启动失败，**不会生成 `arg0`、`arg1` 占位名**。单个自描述结构体只免除参数名恢复，并不免除 handler 身份检查；个别身份歧义仍可能需要 DWARF。

部署时保留调试信息。`-ldflags "-s -w"` 可能让按名绑定启动失败；不要依赖开发环境的源码后备来保证无源码部署。详见 [部署与构建](/docs/deployment)。

### 结构体字段名

普通导出字段默认就能绑定，**不需要 `json` 标签**。JSON、form/query 和 path 默认仅将 Go 字段的**第一个 rune**转小写：`Name → name`、`UserId → userId`、`Id → id`；请求名按这个默认绑定名精确匹配。需要自定义名称时，也支持可选的有效 `json` 标签。

名称精确匹配，未知字段通常忽略；结构体中的重复或无法消解的 Unicode 大小写折叠冲突在启动时检查。匿名字段、标签和容器细节见两个绑定章节。

## 返回值概览

以下是框架自动写回时的规则，默认成功状态为 200。

| 返回类型/值 | 自动响应体 | Content-Type |
|---|---|---|
| `string` / `[]byte` | 原样文本 / 原始字节 | `text/plain; charset=utf-8` |
| bool、整数、无符号数、浮点数、复数 | 格式化文本 | 同上 |
| struct、map、数组、非字节切片 | 紧凑 JSON，使用标准 JSON 输出标签/字段名 | `application/json; charset=utf-8` |
| 指向受支持类型的非 nil 指针 | 按解引用后的值处理 | 按对应类型 |
| `error` 或其他实现 error 的类型 | `Error()` 文本；**不会自动变成 500** | `text/plain; charset=utf-8` |
| nil 指针或 nil error 接口 | 空 body | 未提交时修正为纯文本 |
| nil map / nil 非字节切片 | `null` | JSON |
| 无返回值 | 空 body | 无显式类型时采用纯文本 |
| `any` / 不实现 error 的接口 | 不支持，启动失败 | — |

输入的首字母小写规则不会改变标准 JSON **输出**字段名；无标签结构体直接以 Go 字段名输出，例如 `Id`、`Name`，无需额外配置。需要自定义输出名称时才使用可选标签。复合返回值只在启动时按类型类别接受，内部值仍可能在请求期序列化失败（如 channel 字段、循环值、非法 JSON 自定义输出），此时固定返回 500 和 `response serialization failed`，详情进日志。

启动计划会提前设置已知的临时媒体类型（`error` 从一开始就是纯文本）。响应头未提交且未被显式改成不同类型时，运行时可修正它；提交后不能修正。

### 自动写回与手写响应

```go
// 放在注册函数内；需要 import "net/http"。
gbl.Get("/created", func(w http.ResponseWriter) string {
    w.WriteHeader(http.StatusCreated)
    return "created"
})
// GET /created -> 201，body: created
```

只调用 `WriteHeader` 仍允许写回返回值，并保留状态；调用 `Write`（包括零长度写入）或成功 Hijack 后停止自动写回。无 body 状态也不写自动 body。仅 Flush 响应头与直接写 body 不等价；详见 [ResponseWriter 进阶](/docs/response-writer)。

## 失败发生在哪个阶段

| 失败 | 状态/结果 | 客户端信息 |
|---|---|---|
| 不支持的身份、签名、名称或必然失败的来源组合 | 启动失败 | 无请求响应 |
| JSON 语法/形状错误、业务值转换失败 | 400 | 通用 `Bad Request`，绑定详情进日志 |
| 空白 JSON body、非法 Content-Type、严格表单/query 语法错误 | 400 | 客户端安全的解析错误文本 |
| 总 body 或单个上传文件超限 | 413 | `Request Entity Too Large` |
| `Validate()` 返回非 nil error | 400 | 校验错误文本原样；也记录日志 |
| 内部请求读取/存储失败 | 500 | `Internal Server Error`，内部详情不披露 |
| 返回值序列化失败 | 500 | `response serialization failed` |

表中的响应以尚未提交为前提；提前写出响应后，错误不能再随意改写它。校验 panic 走异常处理，而不是普通的 400 校验分支，见 [参数校验](/docs/validation)与[错误处理](/docs/errors)。
