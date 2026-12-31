# Swagger UI 与 OpenAPI

CLI 提取路由和文档注解。服务启动时从函数签名与结构体标签生成 OpenAPI 3.0.3，Swagger UI 脚本和样式随二进制分发。修改注解后重新运行或构建。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/swagger@v0.2.0
```

在入口导入 `_ "github.com/gblgo/contrib/swagger"`，启用 `gbl.swagger.enabled`。现有路由可以直接生成文档，无需额外生成器或注册 UI 路由。先用下方完整示例的配置启动，再添加字段和接口说明。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 六个可选注解

六个注解都沿用[路由函数的导出规则](/docs/annotations)。在 `main` 包中可以用 `getUser`，在子包中必须用 `GetUser`。`@Hidden` 只从文档中隐藏路由，CLI 仍会注册并检查该函数。参数名如 `id` 可以小写。请求和响应结构体中用于绑定或展示的字段须导出，给小写字段添加 `doc` 或 `example` 不会使其可见。

在处理函数上方写 Go 单行注释，与 `@Get`、`@Post` 等路由注解放在同一注释块。只写路由也可以生成基础文档。

| 写法 | 对应效果 |
| --- | --- |
| `@Operation("查询用户")` | 设置接口标题 `summary` |
| `@Description("按编号查询用户。")` | 补充接口详细说明 |
| `@Tag("用户")` | 按业务分组，可重复添加不同标签 |
| `@Param("id", "用户编号", "1001")` | 按实际参数名补充说明，第三个带引号的示例值可省略 |
| `@Response(200, "查询成功")` | 按状态码描述响应，可重复声明不同状态码 |
| `@Hidden` | 从文档隐藏，路由仍可访问，访问控制请使用[认证与授权](/docs/security) |

`@Response` 仅描述文档。未指定成功状态码时保留推断出的 200，显式声明 2xx 后用声明的成功状态码。要实际返回 201 等状态，仍需在处理函数中设置。错误响应说明不会复用成功模型。

## 字段说明和示例值

仅写 `doc:"用户编号" example:"1001"` 即可。两个标签都可单独使用，无需提供 `json`。字段 `Id` 默认按 `id` 接收，返回结构体时标准 Go JSON 编码保留 `Id`。显式 `json` 名称继续生效，`json:"-"` 字段忽略。文档分别生成请求和响应模型，不改变业务绑定或序列化。

数字和布尔字段的示例会生成对应类型，字符串保留前导零。数组或对象用合法 JSON，例如 `example:"[1,2]"`。标签作用于请求、响应和查询结构体。`@Param` 可覆盖当前接口的路径、查询、表单或请求体字段说明。单个结构体请求体按顶层输入键匹配，省略第三个参数时保留字段原有示例。其他接口复用同一类型时不受影响。

## 完整示例

新建服务可直接将以下代码保存为 `main.go`。也可以对照[官方示例](https://github.com/gblgo/examples/tree/main/microservices/swagger)。

```go
package main

import (
	_ "github.com/gblgo/contrib/swagger"
	"github.com/gblgo/gbl"
)

type Quote struct {
	Sku      string `doc:"商品编码" example:"tea"`
	Quantity int    `doc:"商品数量" example:"2"`
}

type User struct {
	Id       int64  `doc:"用户编号" example:"1001"`
	Username string `doc:"用户名" example:"张三"`
	Active   bool   `doc:"是否启用" example:"true"`
}

// @Operation("查询商品")
// @Description("按商品编号和语言查询商品。")
// @Tag("商品")
// @Param("id", "商品编号", "42")
// @Param("locale", "语言", "zh")
// @Response(200, "查询成功")
// @Get("/products/:id")
func product(id int64, locale string) map[string]any {
	return map[string]any{"id": id, "locale": locale}
}

// @Operation("预览报价")
// @Tag("商品")
// @Param("quantity", "本次报价的商品数量")
// @Response(400, "请求体格式错误")
// @Post("/quotes")
func quote(input Quote) map[string]any {
	return map[string]any{"sku": input.Sku, "quantity": input.Quantity}
}

// @Operation("预览用户")
// @Tag("用户")
// @Post("/users/preview")
func preview(input User) User {
	return input
}

type UserPage struct {
	Items []User `doc:"当前页用户"`
	Total int64  `doc:"用户总数" example:"1"`
}

// @Operation("查看用户列表")
// @Tag("用户")
// @Get("/users")
func listUsers() UserPage {
	return UserPage{Items: []User{{Id: 1001, Username: "张三", Active: true}}, Total: 1}
}

// @Hidden
// @Get("/health")
func health() string { return "ok" }

func main() { gbl.Run() }
```

在同一目录的 `application.yaml` 中启用组件。只需开启 `enabled`，标题和两个文档路径可选。路径应为不同的固定路径，需避开已有路由。

```yaml
gbl:
  server:
    port: 9824
  swagger:
    enabled: true
    title: Shop API
    version: "1.0.0"
    path: /swagger
    document-path: /openapi.json
```

## 保留路由

启用 Swagger 后，适配器会在生成文档和监听端口前检查业务路由。检查使用拼接 `@Group` 后的完整路径，覆盖所有 HTTP 方法和标有 `@Hidden` 的路由。

| 配置项 | 默认保留范围 | 冲突示例 | 可用示例 |
| --- | --- | --- | --- |
| `gbl.swagger.path` | `/swagger` 及全部子路径 | `POST /swagger/health` | `/swagger-v2` |
| `gbl.swagger.document-path` | 精确路径 `/openapi.json` | `DELETE /openapi.json` | `/openapi.json/history` |

动态参数 `:id` 和 `{id}` 都可以匹配一个路径段。比如 `GET /{id}` 可以匹配 `/swagger`，也会导致启动失败。给业务路由加上明确的前缀（如 `/users/{id}`）即可避开冲突。

将示例中的 `@Get("/health")` 临时改为 `@Post("/swagger/health")`，重新运行会看到以下错误。验证后改回原路由。

```text
gbl: route [POST /swagger/health] conflicts with a reserved Swagger endpoint (gbl.swagger.path=/swagger)
```

保留范围随配置变化。例如，把 `path` 改为 `/docs/ui`、`document-path` 改为 `/docs/spec.json` 后，原来的 `/swagger` 和 `/openapi.json` 就能用于业务路由。设置 `gbl.swagger.enabled: false` 会解除全部保留。

## 查看与验证

[kin-openapi](https://github.com/getkin/kin-openapi) 根据 Go 类型生成模型、解析本地引用，并在 Boot 提供 Swagger UI 前校验 OpenAPI 3.0.3 文档。GBL 负责映射路由注解、绑定名称及 `doc`、`example` 标签。省略 JSON 标签时，`UserInput` 的请求字段为 `id`，`User` 的响应字段为 `Id`。`@Param` 只覆盖当前接口的字段说明。文档无效时启动失败，通过时日志会记录路径数和模型数。

打开 [Swagger 示例](https://github.com/gblgo/examples/tree/main/microservices/swagger) 的 `/openapi.json`。`GET /users` 的响应引用 `UserPage`，其中 `Items.items` 指向 `#/components/schemas/User`。对比 `POST /users/preview`，两个接口复用同一响应模型。

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

打开 [Swagger UI](http://127.0.0.1:9824/swagger)，选择 **Try it out**，或在另一个 Bash 终端执行以下请求。

```bash
curl -fsS http://127.0.0.1:9824/openapi.json
curl -fsS "http://127.0.0.1:9824/products/42?locale=zh"
curl -fsS -H "Content-Type: application/json" -d '{"sku":"tea","quantity":2}' http://127.0.0.1:9824/quotes
curl -fsS -H "Content-Type: application/json" -d '{"id":1001,"username":"张三","active":true}' http://127.0.0.1:9824/users/preview
curl -fsS http://127.0.0.1:9824/health
```

- `GET /products/{id}` 展示路径编号 42 和查询参数 `locale` 的示例 `zh`。
- `POST /quotes` 显示覆盖后的“本次报价的商品数量”，仍沿用字段示例 2，并列出 200 和 400。
- `POST /users/preview` 展示无 `json` 标签的输入及输出。请求使用 `id`、`username`、`active`，响应使用 `Id`、`Username`、`Active`。
- `GET /health` 返回 `ok`，在 [OpenAPI JSON](http://127.0.0.1:9824/openapi.json) 中不可见。

拼错参数名或字段示例与类型不符时，启用 Swagger 的服务会在启动时报告错误。重复参数、重复状态码和没有 HTTP 路由的文档注解在 CLI 扫描时报告。

## 保护文档

启用 [JWT 与 Casbin](/docs/security) 后，受 JWT 保护的操作会带有 Bearer 认证说明。文档页面、静态资源和 JSON 同样经过访问检查。若开发环境需要先打开页面再点击 **Authorize**，请在每个启用的认证、授权组件中把以下路径合并到已有的 `exclude` 列表，保留原有的登录路由。

```yaml
exclude:
  - /swagger
  - /swagger/swagger-ui.css
  - /swagger/swagger-ui-bundle.js
  - /openapi.json
```

修改默认路径后同步更新排除项。无需对外展示接口清单的环境应关闭此组件。
