# 参数校验

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

GBL 提供零依赖的校验约定，不内置 tag validator：业务参数类型或其适用指针实现 `Validate() error`，即可在**完成绑定后、handler 调用前**校验。

```go
type Validatable interface {
    Validate() error
}
```

可选的 `json` 标签可指定绑定名称，不代表必填或范围约束；`validate:"required"`、`binding:"required"` 等标签不会被框架自动执行。使用纯 Go 规则，或在自己的 `Validate` 中调用应用已有的校验库。

## 运行时顺序与范围

1. 根据路由、HTTP 方法和 Content-Type 解析请求。
2. 绑定全部参数，完成 JSON 解码和 path 字段覆盖。
3. 按形参顺序检查实现 `Validatable` 的**顶层业务参数**。
4. 所有校验成功后才调用 handler；第一个非 nil error 立即中断。

绑定先失败时，不会再校验一个半成品参数。JSON/query/form/path 中得到的业务值都使用相同校验约定。

| 参数 | 自动校验 |
|---|---|
| 业务值 `T`，`T` 实现接口 | 是 |
| 业务值 `T`，`*T` 实现接口 | 是，对可寻址的实际绑定值取地址 |
| 非 nil 业务指针 `*T`，其方法集实现接口 | 是 |
| 最终为 nil 的业务指针 | 跳过，原样传给 handler |
| 普通业务类型，无 Validate 方法 | 跳过 |
| Context / 响应 writer / SSEWriter | 跳过，不是业务参数 |
| 直接注入的四种 FileHeader 参数 | 跳过，应用自行检查文件必填和内容 |
| 业务 DTO 内的嵌套字段 | 不自动递归调用它们的 Validate；由 DTO 的 Validate 显式组织 |

`*http.Request` 不是可注入参数，注册时即被拒绝。嵌套类型或任意指针层级不会仅因为深处有 Validate 方法而自动被发现；是否触发按 handler 参数的实际方法集决定。Go 的匿名方法提升仍可能让外层类型实现接口。

## 完整示例：值参数、指针接收者与可选参数

以下程序仅依赖标准库和 GBL。`Validate` 对名称进行的规范化会作用于实际绑定值，handler 能看到规范化后的内容；规则是否允许修改由应用决定。

```go
package main

import (
    "errors"
    "fmt"
    "strings"
    "unicode/utf8"

    "github.com/gblgo/gbl"
)

type Signup struct {
    Email string
    Age   int
    Name  string
}

func (s *Signup) Validate() error {
    s.Name = strings.TrimSpace(s.Name)
    if s.Email == "" {
        return errors.New("email is required")
    }
    if s.Age < 18 {
        return errors.New("must be 18 or older")
    }
    if utf8.RuneCountInString(s.Name) > 32 {
        return errors.New("name is too long")
    }
    return nil
}

type Draft struct {
    Title string
}

func (d *Draft) Validate() error {
    if strings.TrimSpace(d.Title) == "" {
        return errors.New("title is required")
    }
    return nil
}

func main() {
    gbl.Run()
}

// @Post("/signup")
func signup(s Signup) string {
    return "signed up: " + s.Email + " name=" + s.Name
}

// @Get("/signup-check")
func signupCheck(s Signup) string {
    return "valid: " + s.Email
}

// @Post("/draft")
func draft(draft Draft, publish bool) string {
    return fmt.Sprintf("%s publish=%v", draft.Title, publish)
}

// @Post("/optional")
func optional(s *Signup) string {
    if s == nil {
        return "absent"
    }
    return "valid: " + s.Email
}
```

```sh
curl -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","age":20,"name":" Ada "}' http://localhost:9801/signup
# 200: signed up: ada@example.com name=Ada
curl -H 'Content-Type: application/json' -d '{"age":20}' http://localhost:9801/signup
# 400: email is required
curl -H 'Content-Type: application/json' -d '{"publish":true}' http://localhost:9801/draft
# 400: title is required
curl -H 'Content-Type: application/json' -d 'null' http://localhost:9801/optional
# 200: absent
curl -H 'Content-Type: application/json' -d '{}' http://localhost:9801/optional
# 400: email is required
curl http://localhost:9801/signup-check
# 400: email is required
```

`Signup` 的 handler 参数是值类型，但 `Validate` 是指针接收者，仍会执行；这不是在不可寻址的临时副本上试调用。字段必须可绑定（普通字段需导出，名称精确匹配）。上面的 email 规则只检查非空，真实产品的格式/账号策略由应用补充。

## 零值、缺失与 nil

### 缺失不自动等于必填错误

多参数 JSON 对象缺少成员时先生成该参数的**可寻址零值**，而不是立即报错。上面 `/draft` 缺少 `draft` 时，`Draft{}` 的指针接收者校验仍执行并返回 400。如果不实现 Validate，零值会继续传给 handler。

form/query 缺少标量也先使用零值，结构体值的零字段仍参与 Validate。非递归 `*struct` 在文本绑定中通常会被分配，即使没有输入，因此不能用“没发字段”推断它一定是 nil。

| 完成绑定后的情况 | 校验结果 |
|---|---|
| 值类型为零值，类型/指针实现 Validate | 仍调用 Validate，由应用决定是否允许 |
| 多参数 JSON 中缺失的 `*Draft`，无 path 覆盖分配 | nil，跳过 Validate |
| 单参数 JSON `null` 解入 `*Signup` | nil，跳过 Validate |
| JSON `{}` 解入 `*Signup` | 非 nil 零值结构体，调用 Validate |
| JSON `null` 解入普通 `Signup` 值 | 零值结构体，仍调用 Validate |
| JSON 缺失/null 的结构体指针被匹配 path 叶字段分配 | 非 nil，按最终绑定值校验 |
| 具名 nil slice/map 本身实现 Validate | 不因 nil 就通用跳过；nil 指针的跳过规则不适用于所有 nil kind |

需要“必填对象”时，值类型 DTO 加零值检查通常更直接。必须使用可选指针时，handler 仍应处理 nil；若业务要求它必填，可由外层值 DTO 的 Validate 检查该指针，不要指望 nil 指针自动调用方法。

### 嵌套校验应显式调用

例如外层 DTO 的 Validate 可依次检查 `Address`、文件指针和集合长度，并调用所需的子对象方法。框架不会遍历所有 struct 字段自动校验，也不汇总所有失败。

绑定细节见 [JSON 参数绑定](/docs/json-binding)、[Form 与 Query 绑定](/docs/form-binding)。文件字段虽可放入业务 DTO，仍需要 DTO 自己检查必填、大小、内容等规则，见[文件上传](/docs/uploads)。

## 返回 error：400 原样披露

`Validate` 返回非 nil error 时：

- handler 不调用，剩余参数不再校验；
- 框架记录 `request validation failed` 日志；
- 未提交响应时返回 **400，body 为 `err.Error()` 原样文本**，不包装成 JSON、不加统一错误前缀。

消息由应用编写，披露责任在应用。不要包含数据库错误、SQL、文件绝对路径、密码、token 或内部调试信息；将内部原因记录到应用日志，返回稳定的客户端安全说明。

返回的是 Go error 接口：包含 typed-nil 指针的 error 接口仍可能不为 nil，应正确返回 `nil` 表示成功。不要把 Validate 当作可以安全吞掉所有异常的边界。

## Validate panic：不是校验 400

框架不在 Validate 周围专门 recover 并转换成 400。普通 panic 会到达请求最外层的异常处理：默认在未提交响应时记录原因/堆栈，返回 **500 `Internal Server Error`**；已配置的 PanicProcessor 可改变处理，已提交或 Hijack 的响应不会被自由重写。exact `http.ErrAbortHandler` 是例外，会跳过框架日志/处理器并重新 panic 给 net/http 中止请求；wrapped 或同文字 error 不是这个 sentinel。

以下包级类型和路由函数接续上面的程序，省略已有 imports/main；无需手动调用注册函数，仍由 CLI 启动。

```go
type Broken struct{}

func (Broken) Validate() error {
    panic("unexpected validation bug")
}

// @Post("/broken")
func broken(v Broken) string { return "unreachable" }
```

```sh
curl -H 'Content-Type: application/json' -d '{}' http://localhost:9801/broken
# 默认异常处理下：500: Internal Server Error
```

合理的输入不合法应返回 error，不应 panic；实现外部依赖校验时也要明确失败策略。异常配置见[错误处理](/docs/errors)。

## 区分解析、绑定、校验与响应

| 阶段 | 示例 | 未提交时的客户端结果 |
|---|---|---|
| 解析 | 空 JSON body、非法 Content-Type、非法表单转义 | 400，客户端安全解析文本 |
| 绑定 | 数字溢出、JSON 值类型错误、需多参数对象却收到数组 | 400，`Bad Request`；细节进日志 |
| 绑定 | 缺少多参数 JSON 成员 | 零值，继续校验，不单独中断 |
| 校验 | Validate 返回非 nil error | 400，校验文本原样；也记录日志 |
| 异常 | Validate panic | 默认 500，通用文本；可由异常处理器配置 |
| handler 返回值 | handler 返回 `error` | 按 Error 文本序列化，默认仍为 200，不是 Validate 分支 |

普通校验约定不改变响应 ownership：中间件已经写出的响应无法再被校验错误任意替换。详见 [ResponseWriter 进阶](/docs/response-writer)。
