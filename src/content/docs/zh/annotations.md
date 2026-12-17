# 注解路由

注解是写在普通 Go 函数文档注释里的路由声明，由 **GBL CLI 在构建期**转换为普通 `gbl.Get` / `Post` 等注册调用。它不是运行时扫描、Go 编译器语法扩展或独立 HTTP 路由器。业务函数仍遵循 [Handler 与参数装配](/docs/handlers) 的规则。

## 完整示例：main 加 controller 包

在你自己的新项目目录中执行以下命令；已有模块时不要再次执行 go mod init。需要 Go 1.27+ 和包含 `cmd/gbl` 的 GBL 版本。

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

`main.go`：

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
```

`controller/hello.go`（先自行创建 controller 目录）：

```go
package controller

import "fmt"

// @Get("/hello")
func Hello(name string) string {
    return fmt.Sprintf("Hello, %s!", name)
}
```

从 **main 包所在目录**运行，无需安装：

```bash
go run github.com/gblgo/gbl/cmd/gbl run -ldflags="-s=false -w=false"
```

另一个终端验证（Windows PowerShell 使用 `curl.exe`）：

```bash
curl "http://localhost:9801/hello?name=Ada"
curl http://localhost:9801/health
```

CLI 会导入 `controller` 并生成临时 init 注册，main 不必手动导入这个包。手动 `/health` 与注解 `/hello` 可以混用。`-s=false -w=false` 显式保留参数名元数据，尤其适合 overlay 工作流；更多构建限制见 [部署](/docs/deployment)。

**直接 `go run .` 不会注册 `/hello`**，只有手动 `/health`。普通 go test / go build 同样不会扫描注解。注解不会自动调用 Run，应用仍要写 `gbl.Run()`。

## 支持的路由注解

每条放在函数自己的 `//` 文档注释内，使用一个双引号绝对路径参数。

| 注解 | 注册 API | 用途 |
|---|---|---|
| `@Get("/items")` | `gbl.Get` | GET 查询 |
| `@Post("/items")` | `gbl.Post` | POST 提交 |
| `@Put("/items/{id}")` | `gbl.Put` | PUT 更新 |
| `@Patch("/items/{id}")` | `gbl.Patch` | PATCH 更新 |
| `@Delete("/items/{id}")` | `gbl.Delete` | DELETE 删除 |
| `@Head("/items")` | `gbl.Head` | 显式 HEAD 路由 |
| `@Options("/items")` | `gbl.Options` | 普通 OPTIONS 路由，不改变 CORS 外层预检处理 |

同一函数可以声明多个不同 method/path。例如以下是放入 main 包的函数片段：

```go
// Ping serves both explicit routes.
// @Get("/ping")
// @Head("/ping")
func ping() string { return "pong" }
```

注解不是独立的输入模型系统，参数和返回值与手动注册相同。`{id}` 和 `:id` 使用相同动态段语义；显式 HEAD 和 GET 回退规则见 [路由](/docs/routing)。

### 注释与大小写

- 使用 `// @Get(...)` 这种行注释，并让它属于函数自己的 doc comment；中间插入空行导致注释不再附着时，不会被识别。
- 名字严格区分大小写：`@GET`、`@post`、`@scan` 都会报源码位置和正确拼写，不会静默忽略。
- 未知注解属于其他工具，会被忽略；写 `@Summary` 不会让 GBL 生成 Swagger。
- 路径必须是单个双引号字符串，前导 `/`，且不是空、`/` 或仅斜线；不能包含 CR、LF、NUL。
- 动态参数必须占完整段、使用合法非空 Go 标识符、不是 `_` 或关键字，同一路径不能重复参数名；非法路径在 CLI 就会报错。
- 共享路由语法会折叠多余斜线。路径结构冲突不因换参数名而变成不同路由。

## 可注解的函数

| 声明形式 | 支持情况 |
|---|---|
| 有函数体的普通、非泛型包级函数 | 支持 |
| main 包中的小写函数 | 支持，生成文件与它同包 |
| 非 main 包中的导出函数 | 支持，生成代码通过 import 引用 |
| 非 main 包中的未导出函数 | 错误，必须导出 |
| 接收器方法、泛型函数、没有函数体的声明 | 错误，不是可注册的普通函数 |
| `main`、`init`、`_` | 不作为路由 handler 接受 |
| 函数字面量、函数变量、方法值 | 不属于 CLI 扫描的 FuncDecl；需要按手动 API 的合法性规则处理 |
| `_test.go` 内的注解 | 不作为应用路由扫描，即使运行 gbl test |

CLI 校验声明与路径，内核仍在启动生成路由时校验参数/返回值。注解不能让不合法的 handler 形态合法化。

## 默认扫描范围

没有 `@Scan` 时扫描：**整个活动 main 包 + 应用目录下同模块中可导入的非 main 子包及其后代**。不要求 api 目录，也不要求 Controller / Handler 文件名后缀。

| 项目 | 默认选择 |
|---|---|
| main 包的活动 Go / cgo 文件 | 全部扫描 |
| 同模块、应用目录内的非 main 子包 | 递归扫描 |
| `_test.go` | 不声明应用路由；main 包内测试名称仅用于避免生成 import 别名冲突 |
| build tags / GOOS / GOARCH 排除的文件 | 不扫描；遵循 go list 返回的活动文件 |
| 依赖、嵌套模块、其他 main 包 | 不扫描 |
| main 无权导入的 internal 包 | 默认跳过 |
| vendor、testdata、隐藏/下划线目录等 | 遵循 Go 的 ./... 包选择规则，不被强行纳入 |

“应用目录”是执行 CLI 的 main 包目录。若入口在 `cmd/server`，模块根目录的兄弟 `controller` 目录不会自动被扫描；不要把扫描范围理解成整个仓库，也不能用 `../` 逃出应用目录。

## @Scan：限制额外子包文件

只允许一条 `@Scan`，放在活动 main 包的普通 `func main()` 文档注释内，至少一个双引号规则。匹配规则之间是“或”，重叠命中的文件只扫描一次。**main 包始终全部扫描，不受规则排除**。

替换前面 main.go 的完整示例；要求已有正确大小写的 controller 目录：

```go
package main

import "github.com/gblgo/gbl"

// @Scan("controller", "*Handler.go")
func main() {
    gbl.Get("/health", func() string { return "ok" })
    gbl.Run()
}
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
| `"*.go"` 或 `"."` | 匹配所有额外合格子包 Go 文件；不是仅 main 本层 |

`*` 匹配一个路径段内的零或多个字符；`**` 必须独占一个目录段，匹配零或多级目录。不是完整 shell glob：`?`、`[abc]` 等没有特殊通配语义。

### 跨平台与失败规则

- 路径相对 main 包目录，在 Windows 也使用 `/`，不要使用反斜杠、盘符、绝对路径、空值或 `..` 段。
- 支持一个前导 `./` 和末尾 `/`；具体目录名及文件匹配**在 Windows 也区分大小写**。
- 固定目录前缀必须存在且拼写准确；`Controller` 不能代替 `controller`。
- 文件名或通配模式可以匹配零个文件，不等同于缺失固定目录错误。
- 规则仍受活动文件、模块边界、Go 包选择和 internal 可导入性约束，不能强行启用被 build tag 排除的文件。
- 默认跳过不可导入 internal；显式 @Scan 选中其中的注解 handler 时会报错，不会绕过 Go internal 规则。
- 只有选中的文件才校验其注解；未选中的错误大小写注解不会阻止该次扫描。

## 重复路由与手动混用

CLI 按 **method + 规范化路径结构**检测注解重复，并报告两处源码位置。例如 GET `/users/{id}` 与 GET `/users/:name` 冲突；GET 与 POST 同路径不冲突。斜线规范化后相同的路径也会冲突。

手动注册不会被 CLI 静态扫描为注解，因此注解与手动调用之间的冲突在内核生成路由时仍会导致启动失败。不要给同一个 method/path 同时写注解和手动注册。

注解生成的是包级注册，不自动加入你创建的分组对象。公共中间件通过 `gbl.Use` 装配，固定规则与手动路由一致；需要分组专属链时使用手动分组注册，不要假设路径带 `/api` 就属于某个组。

## 生成文件与刷新时机

每次 CLI run / test / build 都重新发现活动注解，生成项目外的临时 Go 源码和 overlay；不修改业务源码，也不向仓库写出 `zz_gbl_routes.go`。若项目已存在冲突的虚拟生成文件名，会拒绝覆盖。

这不是热更新或自动 watch。新增注解后重新执行命令，或使用已配置的 IDE 启动流程即可，无需再次 init。最终二进制独立运行时，不需要 CLI 或源码。

下一步：[CLI 与 IDE 使用](/docs/cli)、[部署与构建](/docs/deployment)、[生命周期](/docs/lifecycle)。
