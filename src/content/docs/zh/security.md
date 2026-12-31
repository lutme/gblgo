# JWT 认证与 Casbin 授权

[登录与订单示例](https://github.com/gblgo/examples/tree/main/microservices/security)定义两个用户。Alice 和 Bob 都能登录，只有 Alice 能读订单。JWT 验证请求者身份，Casbin 根据身份、路由模板和 HTTP 方法判断权限。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/security/jwt@v0.2.0
go get github.com/gblgo/contrib/security/casbin@v0.2.0
```

最后一行只在需要按路由授权时执行。下面按完整登录服务演示，单独使用时按职责删减。

| 用途 | 保存到入口的导入 | 最少配置 |
| --- | --- | --- |
| 只验证已有令牌 | `_ "github.com/gblgo/contrib/security/jwt"` | 仅保留 `jwt` 段和受保护的业务路由，删除 `private-key`、登录函数和本地登录凭据 |
| 签发令牌或读取身份 | `"github.com/gblgo/contrib/security/jwt"` | 使用 `jwt.Sign` 时还要配置私钥。仅调用 `jwt.Subject` 时只需公钥 |
| 按角色授权 | 增加 `_ "github.com/gblgo/contrib/security/casbin"` | 增加 `casbin` 配置、模型和策略。只验证令牌的场景可省略本行 |

Casbin 读取前置认证组件写入的 `gbl.security.subject`。缺少身份时受保护的路由返回 401。在普通中间件里补写身份已太晚。显式调用 `casbin.Reload` 或 `casbin.Enforce` 时把匿名导入换为普通导入。

## 应用配置

在应用中导入 `github.com/gblgo/contrib/security/jwt`，匿名导入 `github.com/gblgo/contrib/security/casbin`。仅验签的服务也可匿名导入 JWT。在 `application.yaml` 中为两个组件都排除登录路由。

```yaml
gbl:
  server:
    port: 9822
  security:
    jwt:
      enabled: true
      issuer: accounts
      audience: shop
      algorithm: RS256
      public-key: .local/public.pem
      private-key: .local/private.pem
      expiration: 15m
      exclude: [/login]
    casbin:
      enabled: true
      model: model.conf
      policy: policy.csv
      exclude: [/login]
```

`issuer` 和 `audience` 必填。使用匹配的 RSA PEM 密钥，长度至少 2048 位。私钥只交给签发服务，其他服务省略 `private-key`。相对路径以启动目录为准。请勿提交私钥。

## 路由权限

示例的 `model.conf` 使用角色绑定，并精确比较对象和动作。

```ini
[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act

[role_definition]
g = _, _

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = g(r.sub, p.sub) && r.obj == p.obj && r.act == p.act
```

`policy.csv` 将读取订单的权限分配给 `reader`，再将 Alice 加入角色。

```csv
p, reader, /orders/:id, GET
g, alice, reader
```

路由注解写作 `/orders/:id`，策略也要写 `/orders/:id`。若注解使用 `/orders/{id}`，策略要同步修改。`exclude` 按路由模板匹配该路径的所有 HTTP 方法。认证和授权检查都在普通应用中间件之前执行。策略求值出错时返回 `500`。

## 准备密钥和可运行的入口

已有密钥时将上面的文件路径指向对应 PEM 文件。仅做本地演练时，可以在全新的工作目录下用 OpenSSL 创建一对临时密钥。若 `.local` 已存在，先确认已有文件，避免覆盖。将 `.local/` 排除在版本控制之外。

```bash
mkdir .local
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out .local/private.pem
openssl pkey -in .local/private.pem -pubout -out .local/public.pem
```

将以下完整程序保存为 `main.go`，与 `application.yaml`、`model.conf`、`policy.csv` 和 `.local/` 放在同一目录。此程序只接受回环直连，两个本地账号仅用于验证。不要通过代理公开演示服务。已有应用保留自己的账号校验与入口。

```go
package main

import (
	"crypto/subtle"
	"net"
	"os"

	_ "github.com/gblgo/contrib/security/casbin"
	"github.com/gblgo/contrib/security/jwt"
	"github.com/gblgo/gbl"
)

type Credentials struct {
	User     string `json:"user"`
	Password string `json:"password"`
}

type Token struct {
	Token string `json:"token"`
}

type Order struct {
	Id     int64  `json:"id"`
	Reader string `json:"reader"`
}

// @Post("/login")
func login(c *gbl.Context, in Credentials) Token {
	// Only the two demo accounts can sign in. Unset passwords disable the account.
	var expected string
	switch in.User {
	case "alice":
		expected = os.Getenv("DEMO_ALICE_PASSWORD")
	case "bob":
		expected = os.Getenv("DEMO_BOB_PASSWORD")
	}
	if expected == "" || subtle.ConstantTimeCompare([]byte(in.Password), []byte(expected)) != 1 {
		c.AbortWithStatusString(401, "invalid credentials")
		return Token{}
	}
	token, err := jwt.Sign(in.User)
	if err != nil {
		c.AbortWithStatusString(500, "token issuance failed")
		return Token{}
	}
	return Token{Token: token}
}

// @Get("/orders/:id")
func order(id int64) Order {
	// Casbin has already checked this subject against the route and method.
	return Order{Id: id, Reader: jwt.Subject()}
}

// Limit the demo to direct loopback requests. Do not put it behind a proxy.
func localOnly(c *gbl.Context) {
	host, _, err := net.SplitHostPort(c.RemoteAddr())
	if err != nil || !net.ParseIP(host).IsLoopback() {
		c.AbortWithStatusString(403, "local demo only")
	}
}

func main() {
	gbl.Use(localOnly)
	gbl.Run()
}
```

请求使用一个 `Authorization: Bearer <token>` 头。JWT 检查签名、签发者、受众、过期时间以及非空的 `sub`。`jwt.Claims()` 返回当前已验证的声明，`jwt.Verify(raw)` 可显式验签。自定义声明不能覆盖 `sub`、`iss`、`aud`、`iat`、`exp` 或 `nbf`。避免记录令牌、密码和密钥。

## 启动并验证 401、200 和 403

在 PowerShell 7 中为两个用户输入不同的临时密码。未设置密码的用户无法登录。

```powershell
go mod tidy
go mod verify
$env:DEMO_ALICE_PASSWORD = Read-Host 'alice' -MaskInput
$env:DEMO_BOB_PASSWORD = Read-Host 'bob' -MaskInput
gbl run .
```

在第二个 PowerShell 7 终端执行，提示时输入相应密码。

```powershell
$base = 'http://127.0.0.1:9822'
(Invoke-WebRequest "$base/orders/42" -SkipHttpErrorCheck).StatusCode
foreach ($user in 'alice', 'bob') {
    $password = Read-Host $user -MaskInput
    $body = @{user=$user; password=$password} | ConvertTo-Json
    $login = Invoke-RestMethod "$base/login" -Method Post -ContentType 'application/json' -Body $body -ErrorAction Stop
    $headers = @{Authorization="Bearer $($login.token)"}
    $reply = Invoke-WebRequest "$base/orders/42" -Headers $headers -SkipHttpErrorCheck
    "$user $($reply.StatusCode) $($reply.Content)"
}
```

| 请求 | 预期结果 |
| --- | --- |
| 未携带令牌访问订单，或登录密码错误 | `401` |
| Alice 登录后访问订单 | `200`，返回 `{"id":42,"reader":"alice"}` |
| Bob 登录后访问订单 | `403`，身份有效但缺少角色 |

按 Ctrl+C 停止服务，关闭两个终端以清除会话中的凭据。

## 更新权限

配置 `gbl.security.casbin.policy: database` 后使用 [Casbin 官方 GORM 适配器](https://github.com/casbin/gorm-adapter)。适配器复用默认主库连接池，单独创建 GORM 会话，关闭自动迁移。即使请求切换到其他数据源，权限仍从默认主库加载。只需启用 `gbl.datasource`，无需额外启用业务 GORM 组件。支持 MySQL、PostgreSQL、SQLite 和 SQL Server。请给应用已有 `casbin_rule` 表的读取权限，排序和角色关联由 Casbin 处理。

```yaml
gbl:
  datasource:
    enabled: true
    driver: sqlite
    dsn: "file:.local/policy.db?mode=ro"
  security:
    casbin:
      enabled: true
      model: model.conf
      policy: database
      exclude: [/login]
```

[安全示例](https://github.com/gblgo/examples/tree/main/microservices/security) 提供 `database` 配置。准备签名密钥、登录密码和策略表后，执行 `gbl run . --gbl.profiles.active=database`，复用文件策略的验证步骤。

启用[共享数据源](/docs/database)并设置 `policy: database` 后，Casbin 按 `id` 从现有 `casbin_rule` 表读取 `ptype` 和 `v0` 至 `v5`。应用负责建表和写入策略。文件或数据库变更后调用 `casbin.Reload()`，失败时继续使用上一次成功加载的规则。若要限制用户只能读取自己的订单，还需按订单归属做业务校验，可调用 `casbin.Enforce(subject, object, action)` 并先处理错误。
