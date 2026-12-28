# Swagger UI 与 OpenAPI

[商品接口示例](https://github.com/gblgo/examples/tree/main/microservices/swagger)只需要引入一个 `github.com/gblgo/contrib/swagger` 适配器。启动时它根据 CLI 注册的路由生成 OpenAPI 3.0.3 文档，Swagger UI 读取同一份文档并提供在线试调。脚本和样式嵌入二进制文件，可离线使用。

## 声明接口

按[工作区说明](/docs/examples)准备本地 CLI。以下是 `examples/microservices/swagger/main.go` 的核心代码。

```go
package main

import (
	_ "github.com/gblgo/contrib/swagger"
	"github.com/gblgo/gbl"
)

type Quote struct {
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

// @Get("/products/:id")
func product(id int64, locale string) map[string]any {
	return map[string]any{"id": id, "locale": locale}
}

// @Post("/quotes")
func quote(input Quote) Quote { return input }

func main() { gbl.Run() }
```

在同一目录的 `application.yaml` 中启用组件。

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

仅 `enabled: true` 为必填项。标题默认采用应用名称，未设置时使用 `GBL API`。页面路径和文档路径必须是两个不同的固定路径，并避开业务路由。

## 查看并试调

执行 `gbl run .`，打开 [Swagger UI](http://127.0.0.1:9824/swagger) 或 [OpenAPI JSON](http://127.0.0.1:9824/openapi.json)。

1. 展开 `GET /products/{id}`，点击 **Try it out**。输入 `id=42` 和 `locale=zh`，点击 **Execute**。应返回 `{"id":42,"locale":"zh"}`。注解中的 `:id` 被转换为路径参数，其余的 `locale` 是查询参数。
2. 展开 `POST /quotes`，使用 `{"sku":"tea","quantity":2}` 作为 JSON 请求体。响应会返回相同数据。模型字段名取自 Go 的 JSON 标签。

也可以在另一个 Bash 终端验证。

```bash
curl -fsS http://127.0.0.1:9824/openapi.json
curl -fsS "http://127.0.0.1:9824/products/42?locale=zh"
curl -fsS -H "Content-Type: application/json" -d '{"sku":"tea","quantity":2}' http://127.0.0.1:9824/quotes
```

生成器从签名推断请求和响应。自定义校验、运行时状态码、直接写入 `http.ResponseWriter` 的响应内容需要单独说明。添加路由或修改类型后重新执行 `gbl run .` 或 `gbl build .`。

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
