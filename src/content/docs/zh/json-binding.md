# JSON 参数绑定

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

在 POST、PUT、PATCH 上，`application/json` 和 `application/*+json`（例如 `application/problem+json`）启用自动 JSON 绑定。媒体类型可带合法参数，例如 `charset=utf-8`。GET、HEAD、DELETE、OPTIONS 的自动绑定只使用 path/query，即使声明 JSON 也不读取 body。

签名与函数身份要求见 [Handler 与参数装配](/docs/handlers)。JSON 模式**不从 query 补齐业务值，也不严格解析未使用的 malformed query**；全局 query 参数数量上限仍可拒绝请求，`Query`/`QueryValues` 仅做宽容访问。表单模式见 [Form 与 Query 绑定](/docs/form-binding)。

## 一个业务参数：消费整个 body

“业务参数”不包含 Context、响应 writer、SSEWriter 和四种 FileHeader 注入参数。只有一个业务参数时，整个 JSON 值直接解入它，不根据该参数名再找一层包装对象。

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type User struct {
    Id   int
    Name string
}

func main() {
    gbl.Run()
}

// @Post("/users")
func users(c *gbl.Context, input User) User {
    return input
}

// @Post("/sum")
func sum(nums []int) int {
    total := 0
    for _, n := range nums {
        total += n
    }
    return total
}

// @Post("/twice")
func twice(n int) int { return n * 2 }

// @Post("/label")
func label(label string) string { return label }

// @Post("/preferences")
func preferences(values map[string]int) map[string]int {
    return values
}

// @Post("/publish")
func publish(input User, publish bool) string {
    return fmt.Sprintf("%d:%s publish=%v", input.Id, input.Name, publish)
}
```

```sh
curl -H 'Content-Type: application/json' -d '{"id":7,"name":"Ada"}' http://localhost:9801/users
# 200: {"Id":7,"Name":"Ada"}
curl -H 'Content-Type: application/json' -d '[1,2,3]' http://localhost:9801/sum
# 200: 6
curl -H 'Content-Type: application/json' -d '21' http://localhost:9801/twice
# 200: 42
curl -H 'Content-Type: application/json' -d '"Ada"' http://localhost:9801/label
# 200: Ada
curl -H 'Content-Type: application/json' -d '{"dark":1}' http://localhost:9801/preferences
# 200: {"dark":1}
```

向 `/users` 发送 `{"input":{"id":7}}` 不会解开 `input` 包装；它是一个未知字段，`User` 保持零值。字符串输入必须是合法 JSON 字符串，不能只发送裸文本 `Ada`。

CLI 将参数名编译进生成的路由元数据，绑定使用这些名称，不在运行期读取源码或恢复形参名。标量、切片、map 等非自描述参数仍需有效名称；唯一业务参数为 struct/struct 指针链时可仅靠字段名绑定。支持 `-trimpath` 与 `-ldflags="-s -w"`，不需要 DWARF。详见 [参数名与构建信息](/docs/handlers)。

## 多个业务参数：精确选择顶层成员

多个业务参数共享一个 JSON 对象，每个需解码的参数读取与其**形参名精确相同**的顶层成员。注入参数既不占成员，也不增加业务参数个数。

```sh
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":7,"name":"Ada"},"publish":true}' http://localhost:9801/publish
# 200: 7:Ada publish=true
curl -H 'Content-Type: application/json' \
  -d '{"publish":true}' http://localhost:9801/publish
# 200: 0: publish=true
curl -H 'Content-Type: application/json' \
  -d '{"Input":{"id":7},"publish":true}' http://localhost:9801/publish
# 200: 0: publish=true
```

| 输入情况 | 结果 |
|---|---|
| 精确同名顶层成员存在 | 解码为目标参数类型 |
| 成员缺失或只有不同大小写的名称 | 使用参数零值，不仅因缺失返回 400 |
| 额外顶层成员 | 忽略其值，但仍检查 JSON 语法 |
| 需要成员解码时 body 为数组、标量或 `null` | 400，`Bad Request` |
| 参数值类型/数字范围不符 | 400，`Bad Request` |

缺失的值类型仍可执行指针接收者的 `Validate`；缺失的指针默认为 nil，最终仍为 nil 时跳过校验。path 覆盖可能分配结构体指针，因此应以**完成绑定后的值**判断是否为 nil。见 [参数校验](/docs/validation)。

如果多个业务参数中一个来自 path、另一个来自 JSON，仍按“多个”处理，不会把整个 body 解给剩余的那一个。

## 结构体字段：精确名称，不忽略大小写

普通导出字段默认即可绑定，**不需要 `json` 标签**；需要自定义名称或选项时仍支持可选标签。自动 JSON 结构体绑定使用 GBL 的精确字段规则，并不是直接采用 `encoding/json` 的大小写宽松匹配。无标签结构体返回时，JSON 使用原 Go 字段名，例如 `Id`、`Name`。

| Go 字段/标签 | 接受的成员名 | 说明 |
|---|---|---|
| `Name string` | `name` | 只将第一个 rune 转小写 |
| `UserId int` | `userId` | 不转换其余字符 |
| `Id int` | `id` | 默认绑定，无需标签 |
| `Name string` 加 `json:"user_name"` | `user_name` | 不接受 `name` 或 `User_Name` |
| `json:",omitempty"` | 首字母小写的字段名 | 没有显式名称；`omitempty` 不要求或过滤输入值 |
| `json:"-"` | 无 | 完整标签是单个 `-` 时忽略字段 |
| `json:"-,"` | `-` | 它不是忽略标签，而是名为 `-` 的字段 |
| 无效标签名 | 首字母小写的字段名 | 无效名称不作为显式绑定名 |

精确比较发生在 JSON 字符串转义解开之后，例如 `"\u006eame"` 与 `"name"` 是同一个名称。未导出的普通字段不参与绑定。未知名称，包括只有大小写不同的字段，通常静默忽略而非返回“unknown field”错误。

下面是可直接运行的独立例子：

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Details struct {
    City string
}

type Input struct {
    Id      int
    Name    string
    Details Details
    Rows    []Details
}

func main() {
    gbl.Run()
}

// @Post("/exact")
func exact(input Input) string {
    return fmt.Sprintf("%d:%s:%s:%d", input.Id, input.Name, input.Details.City, len(input.Rows))
}
```

```sh
curl -H 'Content-Type: application/json' \
  -d '{"id":7,"Name":"ignored","name":"Ada","details":{"City":"ignored","city":"Paris"},"rows":[]}' \
  http://localhost:9801/exact
# 200: 7:Ada:Paris:0
```

### 嵌套结构体与容器

精确字段规则递归到直接结构体、结构体指针、数组/切片元素、map 值中的结构体。map 的 key 不是结构体字段名，不做首字母转换；支持的 map key 类型遵循标准 JSON 解码（字符串、整数、满足 TextUnmarshaler 规则的类型）。

| 目标 | JSON 语义 |
|---|---|
| 数字/布尔/字符串 | 类型与范围检查遵循标准 JSON 解码，不是表单的字符串转换 |
| `[]byte` | JSON 字符串按 base64 解码；也可用合法字节数字数组，不是文本原始字节 |
| 固定数组 | 多余元素忽略；不足时剩余元素归零，与表单要求精确个数不同 |
| `map[string]any` / `any` 业务参数 | 动态数字通常为 `float64`；内部对象是 map，不按 struct 字段过滤 |
| `json.Number` | 保留标准 JSON 数字表示，可用于避免动态 float64 的精度损失 |

复数等不能直接由普通 JSON 数字表达的类型不具备表单文本转换能力；需要时用明确的 JSON 模型或自定义解码器。接受业务 `any` 不意味着返回 `any` 也被允许：返回类型约束见 [Handler](/docs/handlers)。

### 匿名字段与冲突

- 无显式标签名的匿名结构体通常提升其字段；带显式标签名的匿名结构体作为该名称下的嵌套对象。
- 同一个精确名称的浅层字段优先于深层字段；同深度时唯一显式命名的字段可优先于无标签字段。
- 注册时还会检查绑定模型的直接重名、无法消解的同层提升冲突及 Unicode 简单大小写折叠冲突；这些是**启动错误**，不是请求时随机选择一个字段。浅层覆盖可消解部分深层冲突。
- 未导出的匿名值结构体可以提升导出字段；需要分配的未导出匿名结构体指针会在启动时被拒绝。
- 精确 JSON 字段视图与扁平 form 字段视图可能不同，不应依赖标准 `encoding/json` 的大小写兜底来选择匿名字段。

保持普通导出字段和清晰的默认绑定名即可；无需为 DTO 逐字段添加 `json` 标签。

## 自定义解码与 `,string`

### `UnmarshalJSON` 保留自己的语义

类型或其指针实现 `json.Unmarshaler` 时，该类型拥有自己的 JSON 表示；GBL 不在其内部强加精确字段过滤。若方法内部调用标准 `json.Unmarshal`，其内部可以采用标准库的大小写匹配。这是显式自定义行为，不是所有 JSON 字段都忽略大小写。

```go
package main

import (
    "encoding/json"

    "github.com/gblgo/gbl"
)

type Flexible struct {
    Name string
}

func (v *Flexible) UnmarshalJSON(data []byte) error {
    type plain Flexible
    var decoded plain
    if err := json.Unmarshal(data, &decoded); err != nil {
        return err
    }
    *v = Flexible(decoded)
    return nil
}

func main() {
    gbl.Run()
}

// @Post("/flexible")
func flexible(v Flexible) string { return v.Name }
```

```sh
curl -H 'Content-Type: application/json' -d '{"NAME":"Ada"}' http://localhost:9801/flexible
# 200: Ada
```

匿名字段的方法提升可能使外层类型也实现 `UnmarshalJSON`，从而改变整个外层的解码所有权。调用遵循标准 JSON 的可寻址性和 null 规则：可寻址值的 UnmarshalJSON 可接收 `null`，但 `null` 解到可设为 nil 的指针时可能直接清空指针而不调用其方法。自定义解码器须明确处理自己收到的错误与 null；GBL 不绕过整个请求的 JSON 语法检查，也不绕过注册期绑定模型检查。

### TextUnmarshaler 和标签选项

标准 JSON 语义仍适用：`UnmarshalJSON` 优先；没有它时，`encoding.TextUnmarshaler` 通常接收 JSON 字符串解码后的文本，而非任意对象/数字的字符串化值。`time.Time` 等类型的自定义 JSON 表示也由其自身决定。form/query 文本绑定不自动调用这些接口。

`,string` 对标准库支持的布尔、数字、字符串等字段生效。例如 `Count int` 字段加 `json:"count,string"` 要求 `{"count":"12"}`，发送 `{"count":12}` 是绑定错误。字符串字段的 `,string` 需要额外的 JSON 字符串编码；复杂类型或自定义类型不要假设该选项能自动转换一切。

> 自定义 `UnmarshalJSON` / `UnmarshalText` 接收到的字节可能指向框架的请求缓冲区；缓冲区在 handler 执行前释放。要保留输入，必须在方法返回前复制，例如 `saved = append([]byte(nil), data...)`，不能直接保存 `data`。

## 重复成员按顺序解码

不要把重复成员概括为“只取最后一次”。同名成员按出现顺序作用于同一个目标，使用标准 JSON 的覆盖/合并语义；多业务参数的重复顶层成员也这样处理。

| 目标 | 重复值的效果 |
|---|---|
| 标量 | 后来的有效非 null 值覆盖旧值 |
| struct / 非 nil struct 指针 | 后来的对象更新其中给出的字段，未给出的字段可保留 |
| map | 对象合并 key；同一个 map key 的后值替换该项，不保证递归合并该项的结构体字段 |
| slice | 后来的数组重设长度/内容，不是自动追加；底层元素可能被复用，struct 元素可保留未给出的字段 |
| pointer / map / slice 的 `null` | 可清空为 nil；之后的对象/数组可能重新创建 |
| 某次重复出现解码失败 | 请求失败，后来的正确值不会“修复”先前的错误 |

对前面 `/publish` 的请求：

```sh
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":7},"input":{"name":"Ada"},"publish":true}' http://localhost:9801/publish
# 200: 7:Ada publish=true
curl -H 'Content-Type: application/json' \
  -d '{"input":{"id":"bad"},"input":{"id":7},"publish":true}' http://localhost:9801/publish
# 400: Bad Request
```

多参数成员提取对**选中的顶层 key**共享最多 1024 次额外重复出现的预算（第一次不计入）。超过预算返回通用 400；此预算不应误称为每个 JSON 对象的通用“1024 字段限制”。仍需用总 body 上限控制输入规模。

## 缺失、`null` 与空 body

下表针对普通自动解码；自定义解码器可以拥有不同 null 行为。

| 输入 | 结果 |
|---|---|
| 多参数对象中成员缺失 | 参数零值 |
| `null` 解到普通标量/struct/array | 不改变已有值；新目标通常保持零值 |
| `null` 解到 pointer/map/slice/interface | 设为 nil |
| 空 JSON 数组解到 slice | 非 nil、长度为 0 的切片 |
| `{}` 解到 struct 指针 | 分配零值结构体，不等于 `null` |
| 空 body 或全为空格/制表符/换行 | 自动解析返回 400，`JSON body is empty`，不回退 query |
| 多参数需成员解码时的顶层 `null` | 400，不是所有参数都变 nil |

`{"n":5,"n":null}` 解入值类型 `n` 时保留 5，不能把 null 通用解释为“重置零值”。保留的值还会参与后续校验。

正常 HTTP 空请求使用非 nil 的空 body reader，会报上述空 JSON 错误。自行构造请求并把 `Request.Body` 真正设为 nil 是不同边界：当前解析器可能跳过 JSON 模式；不要把它当作正常 HTTP 空 JSON 的行为或设计回退逻辑。

## path 覆盖 JSON

非结构体标量参数仍先查同名 path；结构体必须先完整解码 JSON 并通过字段类型检查，之后才按字段名覆盖。path 不能隐藏 JSON 字段类型错误，也不从 JSON/query 拼接而来。下面片段省略已有的 imports/main，加入第一个程序的包级声明即可。

```go
// @Post("/users/:id")
func userByID(input User) User { return input }

// @Post("/publish/:id")
func publishByID(id int, input User) string {
    return fmt.Sprintf("%d/%d:%s", id, input.Id, input.Name)
}
```

```sh
curl -H 'Content-Type: application/json' -d '{"id":99,"name":"Ada"}' http://localhost:9801/users/7
# 200: {"Id":7,"Name":"Ada"}
curl -H 'Content-Type: application/json' -d '{"id":"bad","name":"Ada"}' http://localhost:9801/users/7
# 400: Bad Request；path 不掩盖 JSON 字段类型错误
curl -H 'Content-Type: application/json' \
  -d '{"id":99,"input":{"id":88,"name":"Ada"}}' http://localhost:9801/publish/7
# 200: 7/7:Ada
```

### 覆盖的边界

- 直接嵌套 struct/struct 指针的同名叶字段也可覆盖；即使 JSON 为 null 或缺成员，有匹配后代 path 时也可能分配指针。
- 不遍历 slice/array/map 的元素来填 path。前面的 `/exact` 模型若增加 `:city`，会影响直接 `Details.City`，不会遍历 `Rows`。
- 自定义 `UnmarshalJSON` 拥有的结构体子树不做 JSON 后的字段覆盖；文件字段同样不参与覆盖。
- 同名 path 转换错误会失败，不回退 JSON。非字节切片、数组、map 等叶字段无法接收一个段；此类必然失败的路由组合在启动时拒绝。
- body 必须先是合法 JSON；path 不能挽救格式错误。结构体解码已发生类型错误时，也不会靠后续覆盖把错误修复。
- 所有业务参数都由 path 提供、或只有文件注入参数但启用了 JSON 解析时，未解码的 body 仍检查语法；没有成员解码则可接受合法数组/`null`，不强制对象形状。
- 只声明 Context/writer 的原始处理路由不触发自动 JSON 校验；应用通过 `c.Body()` 自己处理。

JSON 容器嵌套限制为 10000 层，指针链限制为 64；path 的结构体遍历和分配另有预算，超出可在绑定时失败。不要把协议级理论限制当作推荐模型深度。

## 错误与安全边界

| 问题 | 响应（未提交时） |
|---|---|
| 语法错误、类型错误、溢出、需成员解码但不是对象、重复预算超限 | 400，`Bad Request`；绑定详情进日志 |
| 空白 JSON body、非法 Content-Type | 400，客户端安全的解析错误文本 |
| 总 body 超限 | 413，`Request Entity Too Large` |
| 内部 body 读取失败 | 500，`Internal Server Error` |
| `Validate` 返回错误 | 400，校验错误文本原样 |

JSON 不做必填验证，也不拒绝所有未知成员。需要必填、跨字段约束和业务安全检查时实现 [Validatable](/docs/validation)。总请求大小设置见 [文件上传与请求体限额](/docs/uploads)；异常处理见[错误处理](/docs/errors)。
