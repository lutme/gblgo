# JWT authentication and Casbin authorization

In the [login and orders example](https://github.com/gblgo/examples/tree/main/microservices/security), Alice and Bob can both sign in. Only Alice can read orders. JWT verifies the caller's identity. Casbin checks the subject, route template and HTTP method.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/security/jwt@v0.2.0
go get github.com/gblgo/contrib/security/casbin@v0.2.0
```

Skip the last command if you do not need route authorization. Use the complete login service below or select the imports for your role.

| Purpose | Entry package import | Required setup |
| --- | --- | --- |
| Verify tokens from another service | `_ "github.com/gblgo/contrib/security/jwt"` | Keep the JWT section and your protected routes. Omit the private key, login handler and local credentials |
| Issue tokens or read identity | `"github.com/gblgo/contrib/security/jwt"` | Add a private key for `jwt.Sign`. The public key suffices for `jwt.Subject` |
| Enforce role policies | Also add `_ "github.com/gblgo/contrib/security/casbin"` | Include the Casbin section, model and policy. Omit this row for JWT alone |

Casbin reads `gbl.security.subject` established by an earlier authentication guard. Missing identity yields 401 on protected routes. Ordinary middleware executes too late to establish it. Use a regular Casbin import for explicit calls to `casbin.Reload` or `casbin.Enforce`.

## Configure the application

Import `github.com/gblgo/contrib/security/jwt` and register `github.com/gblgo/contrib/security/casbin` with a blank import. A verification-only service can use a blank import for JWT as well. Exclude the login route from both guards in `application.yaml`.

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

Both `issuer` and `audience` are required. Use matching RSA PEM keys of at least 2048 bits. Only the issuing service needs `private-key`. Relative paths resolve from the working directory. Keep private keys out of version control.

## Authorize routes

The example's `model.conf` looks up roles and compares the object and action exactly.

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

In `policy.csv`, give the `reader` role access to orders and assign Alice to the role.

```csv
p, reader, /orders/:id, GET
g, alice, reader
```

The annotation uses `/orders/:id`, so the policy must use `/orders/:id`. If you declare `/orders/{id}`, update the policy to match. Each `exclude` entry covers every method on that exact route template. Both guards run before ordinary application middleware. A policy evaluation error returns `500`.

## Prepare keys and the entry package

Point the YAML paths at your existing PEM files. For local development you can use OpenSSL in a fresh working directory to create disposable keys. If `.local` exists, check its contents before continuing to avoid overwriting files. Exclude `.local/` from version control.

```bash
mkdir .local
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out .local/private.pem
openssl pkey -in .local/private.pem -pubout -out .local/public.pem
```

Save this as `main.go` alongside `application.yaml`, `model.conf`, `policy.csv` and `.local/`. This local check accepts direct loopback clients and uses two demo accounts. Keep it off public proxies. In an existing service retain your own account verification and entry point.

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

Send one `Authorization: Bearer <token>` header. JWT checks the signature, issuer, audience, expiration and a nonempty `sub`. Use `jwt.Claims()` for verified claims on the current request and `jwt.Verify(raw)` for explicit verification. Custom claims cannot override `sub`, `iss`, `aud`, `iat`, `exp` or `nbf`. Keep tokens, passwords and keys out of logs.

## Start and verify 401, 200 and 403

In PowerShell 7, choose different temporary passwords for the two accounts. A missing password disables that account.

```powershell
go mod tidy
go mod verify
$env:DEMO_ALICE_PASSWORD = Read-Host 'alice' -MaskInput
$env:DEMO_BOB_PASSWORD = Read-Host 'bob' -MaskInput
gbl run .
```

Run the following in a second PowerShell 7 terminal and supply the matching passwords.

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

| Request | Expected response |
| --- | --- |
| Order without a token, or login with a wrong password | `401` |
| Alice reads an order after login | `200` with `{"id":42,"reader":"alice"}` |
| Bob reads an order after login | `403` because the verified user lacks the role |

Stop the service with Ctrl+C and close both shells to clear the credentials.

## Update policies

Use the [Casbin GORM adapter](https://github.com/casbin/gorm-adapter) with `gbl.security.casbin.policy: database`. It reuses the default primary pool even when a request selects another source. The adapter creates its own GORM session and leaves automatic migration off. You only need `gbl.datasource`. Enabling the business GORM component is optional. Supported dialects are MySQL, PostgreSQL, SQLite and SQL Server. Grant the application read access to an existing `casbin_rule` table. Casbin handles ordering and role links.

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

The [security example](https://github.com/gblgo/examples/tree/main/microservices/security) includes a `database` profile. Prepare the signing keys, passwords and table first. Run `gbl run . --gbl.profiles.active=database` and repeat the file policy checks.

Enable the [shared datasource](/docs/database) and set `policy: database` to read `ptype` and `v0` through `v5` from the existing `casbin_rule` table ordered by `id`. The application owns schema migrations and policy writes. Call `casbin.Reload()` after file or database changes. A failed reload keeps the last working policy. To restrict orders to their owners, add a business-level ownership check. You can call `casbin.Enforce(subject, object, action)` and handle its error before using the result.
