# 注解路由

路由注解是**唯一的用户路由注册接口**，写在普通 Go 包级函数的文档注释中。GBL CLI 在构建期生成 `RegisterRoutes([]Route{...})`，其中包含 method、path、handler 和参数名，再通过 Go build overlay 注入。`RegisterRoutes` / `Route` 仅是生成协议，不是手动注册流程；生成源码留在 checkout 外。业务函数遵循 [Handler 与参数装配](/docs/handlers) 的规则。

在路由函数上可选用 `@Operation`、`@Description`、`@Tag`、`@Param`、`@Response` 和 `@Hidden`。结构体字段可直接使用 `doc` 和 `example` 标签。详见 [Swagger UI 与 OpenAPI](/docs/swagger)。

## 完整示例：main 加 controller 包

使用 Go **1.27+**。GoLand 和 VS Code 的 GBL 插件可以自动安装 CLI 并配置用户 PATH。手动安装时执行以下命令。

```bash
go install github.com/gblgo/cli/cmd/gbl@latest
gbl help
```

如果找不到 `gbl`，请参照 [CLI 与 IDE](/docs/cli) 配置 PATH。应用的 `go.mod` 只需引入框架。

在应用目录执行下列命令。已有模块时跳过 `go mod init`。

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

`main.go`：

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

自行创建 `controller/hello.go`：

```go
package controller

import "fmt"

// @Get("/hello")
func Hello(name string) string {
    return fmt.Sprintf("Hello, %s!", name)
}
```

在 **main 包所在目录**启动应用。

```bash
gbl run
```

另一个终端验证（Windows PowerShell 使用 `curl.exe`）：

```bash
curl "http://localhost:9801/hello?name=Ada"
curl http://localhost:9801/health
```

CLI 会生成对 `controller` 的导入，main 不必手动导入它。注解不自动调用 `Run()`；应用必须写 `gbl.Run()`。`Run()` 即使没有路由也要求生成表。**普通 `go run .` 缺少表会启动失败**；普通 `go build` / `go test` 同样不发现注解。使用 CLI 的 run / test / build，无需为框架保留调试信息；参数名已编译进表，最终二进制不依赖源码、CLI 或 DWARF。

## 支持的路由注解

每条放在函数自己的 `//` 文档注释内，使用一个双引号绝对路径参数。

| 注解 | HTTP 方法 | 用途 |
|---|---|---|
| `@Get("/items")` | GET | 查询 |
| `@Post("/items")` | POST | 提交 |
| `@Put("/items/{id}")` | PUT | 更新 |
| `@Patch("/items/{id}")` | PATCH | 更新 |
| `@Delete("/items/{id}")` | DELETE | 删除 |
| `@Head("/items")` | HEAD | 显式 HEAD 路由 |
| `@Options("/items")` | OPTIONS | 普通 OPTIONS 路由，不改变 CORS 外层预检处理 |

同一函数可以声明多个不同 method/path。以下是 main 包的函数片段：

```go
// @Get("/ping")
// @Head("/ping")
func ping() string { return "pong" }
```

注解没有独立的输入模型系统。`{id}` 和 `:id` 使用相同动态段语义；显式 HEAD 和 GET 回退规则见 [路由](/docs/routing)。

### 注释与大小写

- 使用 `// @Get(...)` 行注释，使它属于函数自己的 doc comment；分隔空行可能使注释脱离声明，不被识别。
- 名字严格区分大小写：`@GET`、`@post`、`@scan` 等已知指令的错误大小写会报告源码位置与正确拼写。
- 未知注解属于其他工具，会被忽略；`@Summary` 不会生成 Swagger。
- 路由路径和包前缀必须是单个双引号字符串，有前导 `/` 和非空段；空值、`/`、仅斜线及 CR、LF、NUL 等控制字符不合法。即使有包前缀，也不能用 `@Get("/")` 表示前缀本身。
- 动态参数必须占完整段，使用合法非空 Go 标识符，不是 `_` 或关键字；同一路径不能重复参数名。
- 多余斜线会折叠；换参数名不能改变路由结构。

## 可注解的函数

| 声明形式 | 支持情况 |
|---|---|
| 有函数体的普通、非泛型包级函数 | 支持 |
| main 包中的未导出函数 | 支持，生成文件与它同包 |
| 非 main 包中的导出函数 | 支持，通过生成 import 引用 |
| 非 main 包中的未导出函数 | 错误，必须导出 |
| 接收器方法、泛型函数、没有函数体的声明 | 错误 |
| `main`、`init`、`_` | 不接受为路由 handler |
| 函数字面量、函数变量、方法值/表达式 | 不是可标注的普通函数声明；没有手动注册后备流程 |
| `_test.go` 内的路由注解 | 不声明应用路由，即使运行 CLI test |

CLI 检查注解格式、声明位置、函数可见性和路径基本格式，并拒绝多返回值或可变参数的处理器。`gbl.Run()` 在监听端口前校验完整路径、动态参数、路由冲突、处理器类型及参数绑定。只构建程序或运行未调用 `Run()` 的测试，都可能无法发现路由冲突。

## 默认扫描范围

没有 `@Scan` 时扫描：**整个活动 main 包 + 应用目录下同模块中合格、可导入的非 main 子包及其后代**。不要求 api 目录，也不要求 Controller / Handler 文件后缀；`api/` 没有特殊地位。

| 项目 | 默认选择 |
|---|---|
| main 包活动 Go / cgo 文件 | 全部扫描 |
| 同模块、应用目录内的非 main 子包 | 递归扫描 |
| `_test.go` | 不声明应用路由；main 测试标识符可用于避免生成 import 别名冲突 |
| build tags / GOOS / GOARCH 排除的文件 | 不扫描，遵循 Go 活动文件选择 |
| 依赖、嵌套模块、其他 main 包 | 不扫描 |
| main 无权导入的 internal 包 | 默认跳过 |
| vendor、testdata、隐藏/下划线目录等 | 遵循 Go 的 `./...` 包选择，不强行纳入 |

“应用目录”是执行 CLI 的 main 包目录。若入口在 `cmd/server`，模块根目录的兄弟 `controller` 不会自动扫描；范围不是整个仓库，不能用 `../` 逃出应用目录。

## @Scan：限制额外子包文件

最多一条 `@Scan`，放在活动 main 包的 `func main()` 文档注释中，至少一个双引号规则。规则之间是“或”，重叠文件只扫一次。**main 全包始终扫描，不受规则排除**；其他同模块合格子包只从匹配文件贡献路由。

替换前面 `main.go`；要求已有正确大小写的 controller 目录：

```go
package main

import "github.com/gblgo/gbl"

// @Scan("controller", "*Handler.go")
func main() {
    gbl.Run()
}

// @Get("/health")
func health() string { return "ok" }
```

### 规则表

| 规则 | 选择范围 |
|---|---|
| `"controller"` | controller 目录及所有后代的活动 Go 文件 |
| `"hello.go"` | 任意深度中精确命名的 hello.go |
| `"*Handler.go"` | 任意深度、以 Handler.go 结尾的文件 |
| `"api_*.go"` | 任意深度、api_ 开头的 Go 文件 |
| `"api/*.go"` | api 直接子文件，不含更深目录 |
| `"api/**/*.go"` | api 本层及任意深度的 Go 文件 |
| `"internal/**/*Controller.go"` | internal 本层及后代中匹配文件 |
| `"module/*/Bill*.go"` | module 下恰好一级目录里的 Bill 开头文件 |
| `"*.go"` 或 `"."` | 所有额外合格子包 Go 文件，不是仅 main 本层 |

`*` 匹配一个路径段内的零或多个字符；`**` 必须独占一个目录段，匹配零或多级目录。不是完整 shell glob：`?`、`[abc]` 没有特殊通配语义。

### 跨平台与失败规则

- 路径相对 main 包目录，Windows 也使用 `/`；不要使用反斜杠、盘符、绝对路径、空值或 `..` 段。
- 支持一个前导 `./` 和末尾 `/`；目录与文件匹配**在 Windows 也严格区分大小写**。
- 固定目录前缀必须存在且拼写准确；`Controller` 不能代替 `controller`。
- 文件名/通配模式可以匹配零文件，这不等于缺失固定目录错误。
- 规则不覆盖 Go 活动文件、模块、包选择和 internal 可导入性限制。
- 默认跳过不可导入 internal；显式选中其中的注解 handler 会报错。
- 路由注解只在选中文件中校验；包级 `@Group` 元数据另有全活动文件规则。

## @Group：包级路径前缀

把注解放在 package 声明上方：

```go
// @Group("/v1")
package controller
```

**一个包仅在一个活动非 test 文件中声明 `@Group`**。包内全部已选路由共享前缀，子包不继承；重复声明即使相同也报错。`@Scan` 未选中声明前缀的文件时，CLI 仍从该包全部活动非 test 文件读取 Group 元数据；build 排除文件不贡献元数据。

它只是路径前缀，没有分组句柄、分组中间件或 `@GroupUse`。全局策略在 main 中通过 `gbl.Use` 和 `gbl.RegisterPanicProcessor` 代码注入。完整例子见 [路由分组](/docs/groups)。

## @Consumer 消息消费

在引入 RocketMQ 适配器的项目中，为普通函数添加 `@Consumer("Orders")`。支持 `func(T) error` 或 `func(context.Context, T) error`，每个主题只注册一次。CLI 在构建时生成订阅注册。子包处理函数需要导出，不能与 HTTP 路由注解叠加。

## 重复路由

框架在启动时按 HTTP 方法和拼接后的完整路径检查冲突。例如 GET `/users/{id}` 与 GET `/users/:name` 冲突，GET 与 POST 可以使用相同路径。分属不同包的路由也遵循这套规则。

启用 [Swagger](/docs/swagger) 后，UI 路径及其全部子路径、OpenAPI 文档的精确路径对所有 HTTP 方法保留。更换请求方法或添加 `@Hidden` 都无法绕过校验。

## 生成文件与刷新时机

每次 CLI run / test / build 都重新发现活动注解，生成 checkout 外的临时 Go 源码和 overlay，不修改业务源码，也不向仓库写 `zz_gbl_routes.go`。已存在冲突虚拟文件名时拒绝覆盖。测试注册使用 `_test.go`，不进入生产 coverage；instrumented build/run 用 covertool 排除生成注册并保留已有 `-toolexec`，见 [CLI](/docs/cli)。

这不是热更新或 watch。新增注解后重新执行命令或已配置的 IDE 启动，无需重复 init。IDE 使用不可变 `~/.gbl/overlays/<checkout-hash>/` 缓存且无自动 GC；安全清理与重建规则见 [CLI](/docs/cli)。

下一步：[CLI 与 IDE 使用](/docs/cli)、[部署与构建](/docs/deployment)、[生命周期](/docs/lifecycle)。
