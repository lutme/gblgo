# Form 与 Query 绑定

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

path、query、urlencoded 表单和 multipart 文本字段都是文本来源。GBL 按参数名或结构体字段绑定名精确查找，再按 Go 目标类型转换。本章不涵盖 JSON 内部解码与文件内容；分别见 [JSON 参数绑定](/docs/json-binding)和[文件上传](/docs/uploads)。

## 方法与媒体类型决定来源

| 请求 | 自动绑定来源 |
|---|---|
| GET / HEAD / DELETE / OPTIONS | path + query；不读取或解析 body，不检查 body Content-Type |
| POST / PUT / PATCH，urlencoded | path + body 表单 + 未被 body 占用的 query key |
| POST / PUT / PATCH，空 Content-Type | 与 urlencoded 相同，不是“没有 body 绑定” |
| POST / PUT / PATCH，multipart | path + 文本字段 + 未被 body 占用的 query key；文件另行注入 |
| POST / PUT / PATCH，JSON / `application/*+json` | path + JSON；query 不参与自动业务绑定 |
| POST / PUT / PATCH，其他合法媒体类型 | path + query；不把 body 当表单解码 |

未知媒体类型不是自动 415。体方法仍受总 body 上限限制；已知长度的未知类型 body 不预读，未知长度可能先缓冲并回放。非体方法“不自动读 body”不表示应用不能通过 `c.Body()` 手动读，也不表示框架将其绑定为表单。

只有业务/文件参数才触发自动参数解析。Context 等注入本身不主动解析表单；整体签名要求见 [Handler](/docs/handlers)。

## 可运行示例

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Filter struct {
    Id    int
    Name  string
    Tags  []string
    Limit *int
}

func main() {
    gbl.Run()
}

// @Get("/filter/:id")
func filter(q Filter) string {
    limit := "absent"
    if q.Limit != nil {
        limit = fmt.Sprint(*q.Limit)
    }
    return fmt.Sprintf("%d:%s tags=%v limit=%s", q.Id, q.Name, q.Tags, limit)
}

// @Post("/text")
func text(name string, tags []string) string {
    return fmt.Sprintf("%s tags=%v", name, tags)
}

// @Get("/pair")
func pair(pair [2]int) string {
    return fmt.Sprint(pair)
}

// @Get("/complex")
func complexValue(z complex128) string {
    return fmt.Sprint(z)
}
```

```sh
curl 'http://localhost:9801/filter/7?id=99&name=Ada&tags=go&tags=web&limit=0'
# 200: 7:Ada tags=[go web] limit=0
curl 'http://localhost:9801/filter/7?name=Ada'
# 200: 7:Ada tags=[] limit=absent
curl -d 'name=Ada&tags=go&tags=web' 'http://localhost:9801/text?name=query&tags=ignored'
# 200: Ada tags=[go web]
curl -H 'Content-Type:' -d 'name=Ada' http://localhost:9801/text
# 200: Ada tags=[]
curl 'http://localhost:9801/pair?pair=3&pair=4'
# 200: [3 4]
curl 'http://localhost:9801/pair?pair=3'
# 400: Bad Request
curl 'http://localhost:9801/complex?z=1%2B2i'
# 200: (1+2i)
```

`+` 在 query/urlencoded 中会被解码为空格，所以复数的加号必须发送为 `%2B`。路径的匹配与转义另由路由处理，见[路由](/docs/routing)。

## 精确绑定名

### 普通参数

`func(name string, tags []string)` 读取 `name` 和 `tags`，不读取 `Name`、`TAGS`，也不根据类型猜 key。普通参数和文件参数必须有有效名称；需要名称的参数若无名称或使用 `_`，会在生成/启动时拒绝，不产生 `arg0`。CLI 将名称写入生成的路由表，不在运行期读取源码或恢复形参名；生产构建支持 `-trimpath` 和符号/DWARF 裁剪。名称与构建要求见 [Handler](/docs/handlers)。

### 结构体字段

| 字段或标签 | 绑定名 |
|---|---|
| `Name string` | `name` |
| `UserId int` | `userId` |
| `Id int` | `id`，仅首个 rune 转小写 |
| `Name string` 加 `json:"user_name"` | `user_name` |
| `json:",omitempty"` | 首字母小写的字段名，选项不做输入校验 |
| `json:"-"` | 整个字段忽略 |
| `json:"-,"` | 字段名为 `-` |
| 无效显式 json 标签名 | 回退首字母小写的字段名 |

普通导出字段默认即可绑定，**不需要标签**。需要自定义绑定名时支持可选 `json` 标签，不使用 `form`、`query`、`binding` 或 `validate` 标签。字段的 `json:",string"` 不是表单转换开关：表单本来就是文本，该选项的额外 JSON 字符串要求只在 JSON 解码时适用。

未导出的普通字段不参与绑定。请求 key 只进行正常 URL 解码，不做大小写折叠，也不转换请求数据的大小写。

### 匿名字段与嵌套结构体

无显式标签名的匿名结构体提升导出字段；有标签名的匿名结构体保留为字段，但文本绑定仍递归填其叶字段。命名嵌套结构体也按叶字段绑定，不采用外层参数名、点号前缀或括号路径。

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type Address struct {
    City string
}

type Profile struct {
    Id      int
    Address *Address
}

func main() {
    gbl.Run()
}

// @Get("/profile/:id")
func profile(p Profile) string {
    return fmt.Sprintf("%d:%s", p.Id, p.Address.City)
}
```

```sh
curl 'http://localhost:9801/profile/7?city=Paris'
# 200: 7:Paris
curl 'http://localhost:9801/profile/7?address.city=Paris'
# 200: 7:
```

不同命名嵌套结构体内的同名叶字段可能读取同一个扁平 key，不会自动获得独立命名空间。需要分组对象、map 或容器中的复杂记录时，使用 [JSON 绑定](/docs/json-binding)。

启动时校验每个可达结构体的直接重复绑定名、无法消解的同层匿名字段冲突与 Unicode 简单大小写折叠冲突。浅层字段优先，某些相同精确名称的同层冲突可由唯一显式标签解决；不要把它理解为请求 key 支持大小写匹配。未导出匿名值结构体可提升导出字段，但不可分配的未导出匿名结构体指针会被拒绝。

## path、body、query 的优先级

对同名文本值，优先级是：**path > body key > query key**。

- path 命中标量/字节切片或其指针时，直接转换；结构体按字段名命中叶字段。
- body **存在该 key**时，自动绑定只保留该 key 的全部 body 值，不把同名 query 值追加给切片/数组。
- body 不含 key 时，使用该 key 的全部 query 值。
- body 中的空字符串也算存在；不会因为“值为空”而回退 query。
- 文件查找是另一条独立来源：文本值和 path 不能生成 FileHeader。

接续第一个示例：

```sh
curl -d 'name=&tags=body' 'http://localhost:9801/text?name=query&tags=query'
# 200:  tags=[body]
curl -d 'name=Ada' 'http://localhost:9801/text?tags=go&tags=web'
# 200: Ada tags=[go web]
```

### 原生表单视图不等于绑定选择

框架解析后，内部 `Request.PostForm` 保留完整 body 文本字段；`Request.Form` 的同名值顺序为 body 在前、query 在后。**自动业务绑定**使用独立选择，只用 body-owned key 的 body 值；不能根据完整 Form 列表推断切片参数会收到 query 值。

Context 提供的观察 API 不主动解析 body：

| API | 语义 |
|---|---|
| `c.Query(name)` / `c.QueryValues(name)` | 只看 query；Values 返回副本；无错误返回通道，使用宽松的非法片段跳过策略 |
| `c.FormValue(name)` | 已解析表单的第一个 body-first 值；尚未解析时只能看 query |
| `c.PostFormValue(name)` | 已解析 body 的第一个值；未解析或缺失时为空字符串 |

真正解析 query/form 的自动绑定路径仍严格拒绝非法片段；`c.Query()` 的宽松读取本身不报 400，也不构成对这些绑定路径的豁免。JSON 绑定不解析未使用的 malformed query，全局 query 参数数量上限仍适用。在终端解析前读 body 时，使用 `c.Body()`，它支持绑定路由的受限记录/回放；不要自行预解析 multipart。详见 [Context](/docs/context)。

## 文本转换表

不自动 trim，不通过 JSON 解码文本，也不自动调用 `UnmarshalText` / `UnmarshalJSON`。具名标量仍按底层 kind 转换。

| 目标类型 | 存在时 | 缺失时 |
|---|---|---|
| `string` | 第一个值原样 | `""` |
| `bool` | `strconv.ParseBool`：`1/0`、`t/f`、`T/F`、`true/false`、`TRUE/FALSE`、`True/False` | `false` |
| 有符号整数 | 十进制，按位宽检查溢出 | 0 |
| 无符号整数、`uintptr` | 十进制，负数/溢出失败 | 0 |
| `float32` / `float64` | `strconv.ParseFloat`，检查目标位宽 | 0 |
| `complex64` / `complex128` | `strconv.ParseComplex`，例如 `1+2i` | 0 |
| 标量指针 | 分配并转换；`p=0` 不等于缺失 | nil |
| `[]byte`（字节切片） | 第一个值的原始字节，不是 base64 | nil 切片 |
| 其他支持的切片 | 每个重复值转换为一个元素，保持顺序 | nil 切片，长度 0 |
| 支持的数组 | 提供值时数量必须恰等于数组长度 | 零值数组 |
| struct / struct 指针 | 递归绑定叶字段 | 零值字段；非递归结构体指针通常仍分配 |
| map、普通接口、复杂容器 | 不能直接从文本填充 | 体方法缺失来源时可保留零值；非体方法可能启动拒绝 |

切片/数组的元素须能由一个文本值填充，例如标量、标量指针、字节切片；不是支持任意 `[]struct` 或 `[]map`。集合的外层指针（如 `*[]int`）缺 key 时保持 nil，有 key 时分配并按相同集合规则绑定。路径只能提供一个文本值，不能为非字节切片/数组制造重复值。

标量只转换第一个重复值；例如 `limit=1&limit=bad` 给标量 1，但语法损坏的第二个片段（如 `%zz`）仍会被严格解析器拒绝。`tags=a,b` 是一个值，不自动按逗号拆分；要两个元素就发送 `tags=a&tags=b`。

### 缺失与显式空值

| 请求 | `*int` 参数 `limit` | `string` 参数 `name` |
|---|---|---|
| 没有 key | nil | `""` |
| `limit=0` / `name=` | 指向 0 | `""`，是存在的 body/query 值 |
| `limit=` | 转换失败，400 | — |
| `limit=abc` | 转换失败，400 | — |

不带 `=` 的文本片段如 `name` 等价于空值 `name=`。需区别缺失和空字符串时用 `*string`；必须在业务校验中决定是否允许空值。

## 指针、递归与来源能力边界

非递归 `*struct` 即使没有输入也通常分配为零值，递归指针不同：只有能找到可达叶字段来源时才分配，当前绑定分支中的循环回边保持 nil。单个自描述结构体可以仅靠字段名绑定，但不会免字段名/类型校验；参数名元数据仍由 CLI 生成。

自动文本绑定有 64 层指针/结构体分支限制和共享 4096 节点的构造预算，启动期也限制指针树展开和匿名字段候选规模。不要期待空表单能无限构造递归模型。

| 永远无法成功的组合 | 处理 |
|---|---|
| GET / HEAD / DELETE / OPTIONS 的 map、普通接口、不能由文本填充的容器/叶字段 | 启动拒绝；改用 POST/PUT/PATCH 的 JSON |
| 同名 path 段撞上非字节切片、数组、map 等业务参数/结构体叶字段 | 即使 POST 注册也启动拒绝 |
| struct 对应外层 path 名 | 不把整个段解到 struct；继续逐字段绑定 |
| POST 选择表单但实际提供不支持的文本目标 | 请求期绑定失败；体方法允许注册是为了支持 JSON，不保证每种媒体类型可用 |

`time.Time` 等结构体的 JSON 自定义解码能力不会自动变成表单文本能力；需要文本日期时先绑定字符串，再明确解析/校验。

## 严格语法与错误响应

query 和 urlencoded 表单按 `&` 分隔，使用正常 percent 解码；`+` 表示空格，`%2B` 表示字面加号。

- 未转义 `;` 不是合法分隔符；要文字分号使用 `%3B`。
- 真正解析 query/form 的绑定路径遇到无效 percent 转义（`%`、`%zz` 等）会报错，即使 key 未被业务选中或被 path 覆盖；JSON 不解析未使用的 query。
- 空 `&` 片段跳过；参数段数量上限为 10000，数量检查中空片段也占段数。query 上限在路由分派前检查，urlencoded body 也受参数数量限制。
- 没有启用自动参数解析的路由，不保证检查 query 的每一处语法；数量边界仍适用，而 `c.Query()` 采用宽松跳过行为。

| 失败 | 未提交时的响应 |
|---|---|
| 非法表单/query 语法、非法体方法 Content-Type | 400，客户端安全的解析错误文本 |
| 数字溢出、非法布尔/复数、数组数量不符、字段类型不支持 | 400，`Bad Request`，详细原因进日志 |
| body 总大小超限 | 413，`Request Entity Too Large` |
| 内部读取/存储错误 | 500，`Internal Server Error` |
| `Validate` 返回非 nil error | 400，错误文本原样；handler 不执行 |

绑定本身不做 required/tag 校验。使用 [Validatable](/docs/validation)定义缺失、范围、集合个数和跨字段规则；限额设置见[文件上传](/docs/uploads)。
