# 跨域 CORS

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

CORS 是浏览器读取跨域响应的许可策略，**不是身份认证、授权或 CSRF 防护**。不允许的普通跨域请求仍可能执行 handler 和产生副作用；保护业务必须使用自己的认证、授权与防伪策略。

## 配置一次，作用于整个引擎

API 签名：

```go
func SetCorsConfig(cc *CorsConfig)
```

不调用时 CORS 关闭。首次传 `nil` 也表示关闭，但仍消耗一次性名额，不能随后再开启。非 nil 配置安装后由 `Run` 包裹整个路由引擎，不是 `HandlerFunc`，不能传给 `Use`，也没有分组策略或叠加策略。

- 必须在 `Run` 首次被调用前设置，最多一次。
- 非法第一次先占用名额再校验；重复、非法或冻结后的设置记录错误并 panic。
- 引擎保存私有深拷贝，包括四个切片；修改调用方对象不会改变策略。
- 四类列表会去除首尾空白，方法还会转成大写，随后校验。

## CorsConfig 字段与零值

| 字段 | 类型 | 零值与含义 |
|---|---|---|
| `AllowedOrigins` | `[]string` | 空列表不允许任何带 Origin 的跨域来源；`"*"` 是不限制来源的通配符 |
| `AllowedMethods` | `[]string` | 空列表不允许跨域方法；不自动填充 GET / POST 等默认值 |
| `AllowedHeaders` | `[]string` | 预检允许的请求头；空列表不接受非空的请求头名称 |
| `ExposedHeaders` | `[]string` | 浏览器可额外读取的响应头；空列表不输出 Expose-Headers |
| `AllowCredentials` | `bool` | 默认 false；是否发送 `Access-Control-Allow-Credentials: true` |
| `MaxAge` | `time.Duration` | 默认零，不输出 Max-Age；正数向上取整到秒，负数是错误 |

`&gbl.CorsConfig{}` 不是“全部放行”。浏览器原本可读的安全列表响应头不需要 `ExposedHeaders`。

### Origin 与 HTTP token 校验

`AllowedOrigins` 每个值去除首尾空白后必须非空，不能包含内部空白、ASCII 控制字节、DEL 或逗号。实现**不进行完整 URL 解析**，也不做路径、默认端口或 scheme 规范化。

实际使用应填写浏览器发送的 origin，例如 `https://app.example.com` 或 `http://localhost:5173`，不带路径和末尾 `/`。只有整个值 `"*"` 是通配符，`https://*.example.com` 不提供子域匹配。`"null"` 会作为普通值匹配，只有明确理解风险时才配置。

方法与头名称必须是非空的合法 HTTP token，不能带空格、冒号等非法字符。Origin / 方法 / 头的允许列表匹配忽略大小写，但仍按整个值匹配，不做 URL 等价转换。

### 凭据与通配符

| 配置组合 | 结果 |
|---|---|
| `AllowCredentials=true`，Origins 含 `"*"` | 启动错误 |
| `AllowCredentials=true`，Methods 含 `"*"` | 启动错误 |
| `AllowCredentials=true`，Headers 含 `"*"` | 启动错误 |
| `AllowCredentials=false`，上述列表使用 `"*"` | 可用；请求头通配有 Authorization 例外 |
| `AllowCredentials=true`，ExposedHeaders 含 `"*"` | 不拒绝配置，但记录 WARN；浏览器在凭据模式下把它当作字面头名，应逐个列出 |

即使无凭据，`AllowedHeaders: []string{"*"}` 也**不自动允许 `Authorization`**，必须显式列入。`AllowCredentials` 不会替你验证 cookie/token；前端的 credentials 设置、cookie SameSite/Secure 策略仍由浏览器和应用决定。

## 完整示例：带凭据的前后端分离

保存为 `main.go`，在已有 GBL 依赖的模块中运行 `go run github.com/gblgo/gbl/cmd/gbl run`。此示例只演示 CORS，不实现认证。

```go
package main

import (
    "net/http"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetCorsConfig(&gbl.CorsConfig{
        AllowedOrigins:   []string{"http://localhost:5173", "https://app.example.com"},
        AllowedMethods:   []string{http.MethodGet, http.MethodPost},
        AllowedHeaders:   []string{"Content-Type", "Authorization"},
        ExposedHeaders:   []string{"X-Request-Id"},
        AllowCredentials: true,
        MaxAge:           time.Hour,
    })
    gbl.Run()
}

// @Get("/health")
func health(w http.ResponseWriter) string {
    w.Header().Set("X-Request-Id", "demo")
    return "ok"
}
```

### 独立方案：公开、无凭据接口

以下是**替换上例 SetCorsConfig 的片段**，不是第二次调用：

```go
gbl.SetCorsConfig(&gbl.CorsConfig{
    AllowedOrigins: []string{"*"},
    AllowedMethods: []string{http.MethodGet},
})
```

## 预检与普通请求流程

外层先检查 `Origin`；非空 Origin 下，`OPTIONS` 且带非空 `Access-Control-Request-Method` 才由 CORS 层作为预检处理。

| 请求 | 行为 | 是否进入路由与用户中间件 |
|---|---|---|
| 无 Origin | 没有 CORS 许可要评估，交给引擎；即使有预检相关字段也是如此 | 是，按正常路由规则 |
| 预检，来源不允许 | 403，`CORS origin not allowed` | 否 |
| 预检，方法不允许 | 403，`CORS method not allowed` | 否 |
| 预检，请求头不允许 | 403，`CORS header not allowed` | 否 |
| 预检，校验通过 | 204，输出允许方法、可选允许头 / Max-Age 等 | 否 |
| 普通请求，来源和方法均允许 | 设置 Allow-Origin、可选 Credentials / Expose-Headers，再交给引擎 | 是 |
| 普通请求，来源或方法不允许 | 仍交给引擎；提交时移除应用写入的 CORS 策略头 | 是 |
| 普通 OPTIONS，没有 Request-Method | 不是 CORS 预检，由引擎路由 | 是，按正常路由规则 |

预检不要求路径上有已注册路由，也不调用该路径 handler、认证中间件、访问日志或压缩中间件。普通请求能进入引擎并不保证中间件执行：路由错误等可能先于中间件返回。

**不要以“预检不进 auth 中间件”为由给所有 OPTIONS 业务请求免认证。** 跨域许可不能证明调用者有权限。普通请求不符合 CORS 时仍会处理，浏览器只限制 JS 读取响应。

预检头检查支持重复字段行与逗号列表，最多处理 128 个 token（空 token 也计数），超过返回 403。允许头列表主要约束预检，不是普通请求的服务器端请求头过滤器。

## 响应头与缓存边界

- 明确来源命中时回显请求 Origin；无限制来源返回字面 `*`。
- 所有经 CORS 外层的请求增加 `Vary: Origin`；预检相关响应再增加 `Access-Control-Request-Method` 和 `Access-Control-Request-Headers`，包括拒绝结果。
- `MaxAge=500*time.Millisecond` 输出 `1`；零省略，浏览器仍有自己的缓存限制。
- 允许的普通响应在最终 WriteHeader / Write / Flush 边界恢复策略拥有的 Origin / Credentials / Expose-Headers，避免应用中间件改坏它们。
- 不允许来源或方法的普通响应在提交边界清除规范键名的策略头。
- 应用使用 `Header.Set` / `Add` / `Del`。直接修改 header map 时必须用 `http.CanonicalHeaderKey` 的规范大小写；非规范 map 键不属于该保证。

## curl 检查

保持上面的服务运行，在另一个终端分别执行：

```bash
curl -i -X OPTIONS http://localhost:9801/health -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: Authorization"
curl -i http://localhost:9801/health -H "Origin: http://localhost:5173"
curl -i http://localhost:9801/health -H "Origin: https://denied.example"
```

Windows PowerShell 使用 `curl.exe`。第一条应为 204；第二条含允许来源和凭据头；第三条仍可返回 `ok`，但没有跨域许可。curl 不是浏览器，不会替你执行浏览器的 CORS 读取限制。

相关文档：[配置](/docs/configuration)、[中间件](/docs/middleware)、[压缩](/docs/compression)、[生命周期](/docs/lifecycle)。
