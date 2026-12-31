# 注解路由

路由注解是**唯一的用户路由注册接口**，写在普通 Go 包级函数的文档注释中。GBL CLI 在构建期生成 `RegisterRoutes([]Route{...})`，其中包含 method、path、handler 和参数名，再通过 Go build overlay 注入。`RegisterRoutes` / `Route` 仅是生成协议，不是手动注册流程；生成源码留在 checkout 外。业务函数遵循 [Handler 与参数装配](/docs/handlers) 的规则。

在路由函数上可选用 `@Operation`、`@Description`、`@Tag`、`@Param`、`@Response` 和 `@Hidden`。结构体字段可直接使用 `doc` 和 `example` 标签。详见 [Swagger UI 与 OpenAPI](/docs/swagger)。

## 注解与导出规则

**先看声明属于哪个包。** 在入口目录下，`main.go` 和同属 `package main` 的 `hooks.go` 可以共享小写名称。移到 `accounts` 等业务子包后，CLI 在入口包生成的代码只能直接引用子包导出的名称，例如 `accounts.ForwardId`。在业务包内部生成的代码可以访问本包未导出的声明。

下表适用于 CLI `v0.2.1`。导出指 Go 标识符以大写字母开头。参数名如 `id` 可以保持小写。

| 注解及位置 | 入口包 `main` | 可导入的业务子包 |
| --- | --- | --- |
| HTTP 路由 `@Get`、`@Post`、`@Put`、`@Delete`、`@Patch`、`@Head`、`@Options` | 可用 `getUser` | 必须导出处理函数，如 `GetUser` |
| [包前缀](/docs/groups) `@Group` | 标在 `package main` 上 | 标在 `package accounts` 等包声明上，包名可小写，路由函数仍须导出 |
| [接口文档](/docs/swagger) `@Operation`、`@Description`、`@Tag`、`@Param`、`@Response`、`@Hidden` | 跟随路由函数 | 跟随路由函数，`@Hidden` 只隐藏文档条目 |
| [请求钩子](/docs/microservices) `@BeforeRequest` | 可用 `forwardId` | 必须导出，如 `ForwardId`，全局和指定服务的钩子相同 |
| [消息消费](/docs/rocketmq) `@Consumer` | 可用 `consume` | 必须导出，如 `Consume`，消息类型本身可以小写 |
| [HTTP 客户端](/docs/microservices) `@Client` 及接口方法上的 HTTP 注解 | 接口、接收变量、方法及本包类型均可小写 | 接口名可小写。接收变量、接口方法和签名引用的本包类型必须导出 |
| [数据库](/docs/database) `@Mapper` 及方法上的 `@Select`、`@Insert`、`@Update`、`@Delete` | 可小写 | 代理生成在原包。接口、接收变量、自定义 SQL 方法和模型类型均可小写 |
| [本地事务](/docs/database) `@Transactional`、[全局事务](/docs/seata) `@GlobalTransactional` | 可小写 | 事务包装在原包完成，包级函数可小写 |
| [Seata](/docs/seata) `@TCC` | 结构体可小写，三个回调必须导出 | 同样必须实现 `Prepare`、`Commit`、`Rollback`，结构体可小写 |
| [异步任务](/docs/async) `@Async`、`@Worker` | 函数或方法可小写 | 函数或方法可小写，跨包直接调用时按 Go 规则导出 |

路由、请求钩子和消费者都要求有函数体的非泛型包级函数，不能写成带接收器的方法。`@Delete` 的含义由声明位置决定，分别遵循服务端路由、客户端接口或 Mapper 的规则。

类型名和字段名要分开看。即使类型允许小写，供请求绑定、JSON 编解码或 ORM 映射的业务字段仍应导出，例如 `Id`。`json`、`doc` 和 `example` 标签无法改变字段可见性。

## 完整示例：main 加 controller 包

使用 Go **1.27 或更高版本**。本例使用 GBL 核心 `v0.2.0` 和 CLI `v0.2.1`。在终端执行以下命令安装或更新 CLI。

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

确认 `gbl -v` 输出包含 `v0.2.1`。CLI 安装在 Go 的可执行文件目录，不需要把它加入应用的 `go.mod`。如果下载卡住、找不到命令或仍然显示旧版本，请看 [CLI 安装与排查](/docs/cli)。

在应用目录执行下列命令。已有 `go.mod` 时跳过第一条命令。

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl@v0.2.0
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
- 名字严格区分大小写：`@GET`、`@post` 等已知指令的错误大小写会报告源码位置与正确拼写。
- 未知注解属于其他工具，会被忽略；`@Summary` 不会生成 Swagger。
- 路由路径和包前缀必须是单个双引号字符串，有前导 `/` 和非空段；空值、`/`、仅斜线及 CR、LF、NUL 等控制字符不合法。即使有包前缀，也不能用 `@Get("/")` 表示前缀本身。
- 动态参数必须占完整段，使用合法非空 Go 标识符，不是 `_` 或关键字；同一路径不能重复参数名。
- 多余斜线会折叠；换参数名不能改变路由结构。

## 可声明 HTTP 路由的函数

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

## 自动扫描范围

从 `func main()` 所在目录运行 GBL CLI。CLI 会扫描**启动器所在的整个 main 包**，再递归扫描该目录下同一模块内、入口包可以导入的非 main 子包。无需给启动函数添加注解，也无需约定目录名或文件名后缀。

路由、声明式 HTTP 客户端、请求钩子、消费者、Mapper 和事务函数共用这一范围。即使路由与 `func main()` 分属两个文件，CLI 也能发现它们。

例如，从 `cmd/server` 运行 `gbl run .` 时，以下文件的处理方式不同。

| 文件 | 处理方式 |
|---|---|
| `cmd/server/main.go`、`cmd/server/routes.go` | 同属入口包，全部扫描 |
| `cmd/server/orders/store.go`、`cmd/server/orders/http/list.go` | 递归扫描子包，文件名不限 |
| `cmd/worker/main.go`、`controller/user.go` | 位于入口目录以外，跳过 |
| `cmd/server/tools/main.go` | 独立的 main 包，跳过 |
| `cmd/server/orders/store_test.go` | 测试文件不参与应用注册 |

CLI 遵循 Go 的构建标签、GOOS、GOARCH 和 `./...` 包选择规则。依赖、嵌套模块和入口包无权导入的 `internal` 包不参与发现。测试构建会保留 main 包中的测试标识符，避免生成的导入别名冲突。

旧版的目录和文件名过滤注释已失效。升级时请检查之前被排除的声明，尤其是路由和消费者。多个服务可以各自使用独立的入口目录。

## @Group：包级路径前缀

把注解放在 package 声明上方：

```go
// @Group("/v1")
package controller
```

每个包只能在一个参与构建的非测试文件中声明 `@Group`。前缀作用于同包所有路由，子包不继承。重复声明即使前缀相同也会报错。

它只是路径前缀，没有分组句柄、分组中间件或 `@GroupUse`。全局策略在 main 中通过 `gbl.Use` 和 `gbl.RegisterPanicProcessor` 代码注入。完整例子见 [路由分组](/docs/groups)。

## @Consumer 消息消费

引入 `github.com/gblgo/contrib/mq/rocketmq` 并配置 `gbl.mq.rocketmq` 后，为普通函数添加 `@Consumer("Orders")`。支持 `func(T) error` 或 `func(context.Context, T) error`，每个主题只注册一次。CLI 在构建时生成订阅注册。子包处理函数需要导出，不能与 HTTP 路由注解叠加。

## 重复路由

框架在启动时按 HTTP 方法和拼接后的完整路径检查冲突。例如 GET `/users/{id}` 与 GET `/users/:name` 冲突，GET 与 POST 可以使用相同路径。分属不同包的路由也遵循这套规则。

启用 [Swagger](/docs/swagger) 后，UI 路径及其全部子路径、OpenAPI 文档的精确路径对所有 HTTP 方法保留。更换请求方法或添加 `@Hidden` 都无法绕过校验。

## 生成文件与刷新时机

每次 CLI run / test / build 都重新发现活动注解，生成 checkout 外的临时 Go 源码和 overlay，不修改业务源码，也不向仓库写 `zz_gbl_routes.go`。已存在冲突虚拟文件名时拒绝覆盖。测试注册使用 `_test.go`，不进入生产 coverage；instrumented build/run 用 covertool 排除生成注册并保留已有 `-toolexec`，见 [CLI](/docs/cli)。

这不是热更新或 watch。新增注解后重新执行命令或已配置的 IDE 启动，无需重复 init。IDE 使用不可变 `~/.gbl/overlays/<checkout-hash>/` 缓存且无自动 GC；安全清理与重建规则见 [CLI](/docs/cli)。

下一步：[CLI 与 IDE 使用](/docs/cli)、[部署与构建](/docs/deployment)、[生命周期](/docs/lifecycle)。
