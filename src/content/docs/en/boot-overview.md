# Getting Started with Boot

GBL Boot loads configuration and wires components. Applications still start with `gbl.Run()`. The core manages HTTP, signals and shutdown. Applications that use only the core can call `gbl.SetConfig` directly.

Adding an integration to an existing service? See [Add dependencies to a project](/docs/dependencies) for install commands, Go imports and YAML switches.

## Add Boot to an application

[Install the CLI](/docs/cli), then add Boot in the application directory containing `go.mod`. Boot is a separate module that you can version independently of the core.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
```

Save the following as `main.go`. The blank import registers the configuration reader. An adapter that already imports Boot usually makes this import redundant.

```go
package main

import (
    "github.com/gblgo/gbl"
    _ "github.com/gblgo/gbl/boot"
)

func main() { gbl.Run() }

// @Get("/ping")
func ping() string { return "pong" }
```

## Configure and run

Create `application.yaml` in the working directory.

```yaml
gbl:
  application:
    name: shop
  server:
    port: 9821
    read-header-timeout: 5s
  shutdown:
    timeout: 10s
```

```bash
go mod tidy
go mod verify
gbl run .
```

In another terminal verify the port and route. Expect `pong`.

```bash
curl http://localhost:9821/ping
```

## Add components as needed

Import each adapter's Go package and switch on its `enabled` flag as described in the adapter guide. YAML alone cannot compile a component into the application. When Boot is loaded, enabling an unregistered component fails startup. Disabled components skip configuration and startup.

- See [configuration precedence](/docs/configuration) to set up multiple environments.
- Browse [plugins](/docs/plugins) and [microservices](/docs/services) for existing adapters.
- To manage your own resources, see [Writing a Boot Component](/docs/boot-components).
