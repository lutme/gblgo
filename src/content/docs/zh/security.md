# JWT 认证与 Casbin 授权

[登录与订单示例](https://github.com/gblgo/examples/tree/main/microservices/security)定义两个用户。Alice 和 Bob 都能登录，只有 Alice 能读订单。JWT 验证请求者身份，Casbin 根据身份、路由模板和 HTTP 方法判断权限。

## 启动示例

按[官方示例](/docs/examples)下载仓库，在 `examples/microservices/security` 打开 PowerShell 7 并准备依赖。首次启动时生成本地 RSA 密钥，为两个账号各输入一个不同的临时密码。

```powershell
go run ./cmd/keys
$env:DEMO_ALICE_PASSWORD = Read-Host 'alice' -MaskInput
$env:DEMO_BOB_PASSWORD = Read-Host 'bob' -MaskInput
gbl run .
```

重启时跳过第一行。生成器拒绝覆盖 `.local/`。未设置密码的账号不能登录。示例仅允许本机回环直连，避免通过反向代理对外开放。实际业务应接入自己的账号系统。

在第二个 PowerShell 7 终端中运行以下请求，按提示输入对应密码。令牌只用于设置请求头。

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

[完整处理函数和数据结构](https://github.com/gblgo/examples/blob/main/microservices/security/main.go)中，登录接口校验用户名与密码后才签发令牌。两个检查都通过后，订单接口从当前请求读取身份。

```go
// @Post("/login")
func login(c *gbl.Context, in Credentials) Token {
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
	return Order{Id: id, Reader: jwt.Subject()}
}
```

请求使用一个 `Authorization: Bearer <token>` 头。JWT 检查签名、签发者、受众、过期时间以及非空的 `sub`。`jwt.Claims()` 返回当前已验证的声明，`jwt.Verify(raw)` 可显式验签。自定义声明不能覆盖 `sub`、`iss`、`aud`、`iat`、`exp` 或 `nbf`。避免记录令牌、密码和密钥。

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
