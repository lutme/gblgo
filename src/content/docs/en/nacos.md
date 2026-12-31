# Nacos discovery and configuration

One import provides two independent switches. Enable `discovery` for service registration and lookup, `config` for remote YAML, or both. Use the inventory service to check registration, live updates and validation failures.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0
```

Add `_ "github.com/gblgo/cloud-alibaba/nacos"`. For registration only set `gbl.cloud.nacos.discovery.enabled: true` and omit `config`. For remote YAML only, enable `gbl.cloud.nacos.config.enabled` and publish the Data ID first. The example uses both. Import `github.com/gblgo/gbl/boot/config` for `config.Bind` from the transitive Boot dependency.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Run the inventory service

1. Start Nacos and make ports `8848` and `9848` reachable. Create the local files below in your working directory. Compare with the [inventory service](https://github.com/gblgo/examples/tree/main/microservices/alibaba/inventory-service) if needed.
2. In the target namespace, publish the following **remote document** under group `GBL_DEMO` and Data ID `inventory-service.yaml`. Its local copy is `remote.yaml`.

```yaml
gbl:
  business:
    stock:
      warehouse: west
      available: 42
      enabled: true
```

3. Use this **local** `application.yaml`. The checkout starts with remote configuration disabled. This version enables it. Replace `127.0.0.1` with a reachable address when clients run on other hosts.

```yaml
gbl:
  application:
    name: inventory-service
  server:
    port: 9804
  cloud:
    nacos:
      server-addr: 127.0.0.1:8848
      discovery:
        enabled: true
        ip: 127.0.0.1
        group: GBL_DEMO
      config:
        enabled: true
        group: GBL_DEMO
        data-id: inventory-service.yaml
```

4. In `main.go`, register the reader at package scope. Its path is relative to `gbl`. Keep the validator free of side effects. Read the entire struct once to get the quantity and warehouse from the same version.

```go
package main

import (
	"errors"

	_ "github.com/gblgo/cloud-alibaba/nacos"
	"github.com/gblgo/gbl"
	"github.com/gblgo/gbl/boot/config"
)

type Stock struct {
	Available int    `json:"available"`
	Warehouse string `json:"warehouse"`
	Enabled   bool   `json:"enabled"`
}

var stock = config.Bind("business.stock", func(s Stock) error {
	if s.Available < 0 || s.Warehouse == "" {
		return errors.New("stock requires a warehouse and a nonnegative quantity")
	}
	return nil
})

// @Get("/stock")
func inventory() Stock { return stock() }

func main() { gbl.Run() }
```

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Check for `inventory-service` in `GBL_DEMO` and send this request from another terminal.

```bash
curl -fsS http://127.0.0.1:9804/stock
```

| Action | Expected result |
| --- | --- |
| First read | `warehouse` is `west` and `available` is `42` |
| Publish `12` with all other fields intact | After refresh, the next request shows `12` without a restart |
| Publish `-1` | Validation fails, the log reports `keeping previous configuration`, and the value stays at `12` |
| Publish a valid quantity | Updates resume. Restore `42` after the demo |

## Nacos server lists

Both configuration and naming read `gbl.cloud.nacos.server-addrs`. Use either this nonempty list of distinct endpoints or the original `server-addr`. Supply bootstrap addresses and credentials locally when using remote configuration.

```yaml
gbl:
  cloud:
    nacos:
      server-addrs:
        - 127.0.0.1:8848
        - 127.0.0.1:8858
        - 127.0.0.1:8868
      discovery:
        enabled: true
        register: false
      config:
        enabled: true
        group: GBL_DEMO
        data-id: inventory-service.yaml
```

Supply HTTP addresses from one cluster. Allow the gRPC port of each server, e.g. 9858 for 8858. The Nacos SDK handles selection and reconnection. `discovery.cluster` names the application instance group. This example discovers services only. To advertise an instance, set `gbl.application.name` and enable `discovery.register`.

In each of the three Go services in the [official example](https://github.com/gblgo/examples/tree/main/microservices/alibaba), run `gbl run . --gbl.profiles.active=cluster`. Publish `remote.yaml` as `inventory-service.yaml` in `GBL_DEMO` before starting inventory. With one endpoint offline, verify the order-to-user call and publish a new stock value. Check `/stock` for the update.

### Verify a Nacos leader change

Reserve distinct ports on each host. Nacos 3.2.4 uses HTTP, client gRPC (HTTP + 1000), peer gRPC (HTTP + 1001) and JRaft (HTTP − 1000). For example, adjacent HTTP ports 8848 and 8849 would both require 9849. The [three-service example](https://github.com/gblgo/examples/tree/main/microservices/alibaba) uses 8848, 8858 and 8868. See the [Nacos deployment guide](https://nacos.io/en/docs/latest/manual/admin/deployment/deployment-cluster/).

In a local three-process cluster, stopping the `nacos_config` leader moved the group from term 1 to term 2. The stock service applied 42 → 73 during the outage and 88 after the node rejoined. The order service discovered a new user-service address on port 9803 without a restart.

## Configuration reference

The following keys are relative to `gbl.cloud.nacos`.

| Key | Default and constraints |
| --- | --- |
| `server-addr`, `server-addrs` | Supply one address or a list. Each server needs its HTTP port and the corresponding gRPC port at port + 1000. |
| `namespace` | Empty by default. Use the namespace identifier for a private namespace |
| `username`, `password` | Empty by default. Supply `GBL_CLOUD_NACOS_USERNAME` and `GBL_CLOUD_NACOS_PASSWORD` when required |
| `config.enabled`, `discovery.enabled` | Both default to `false`. Enable each independently |
| `config.data-id`, `config.group` | Set a data identifier when using config. The group defaults to `DEFAULT_GROUP`. Neither accepts empty names or path separators |
| `discovery.register` | Defaults to `true` and requires `gbl.application.name`. Set `false` for a lookup-only client |
| `discovery.group`, `discovery.cluster` | Registration and lookup group defaults to `DEFAULT_GROUP`. Advertised cluster defaults to `DEFAULT` |
| `discovery.ip`, `discovery.scheme` | Automatically select an address or specify a concrete IP. Defaults to `http`, or `https` with a server certificate |
| `discovery.weight`, `discovery.metadata` | Weight defaults to `1`. Use positive integers. Metadata is an optional map of strings |

## Refresh scope and precedence

Keep `gbl.cloud.nacos`, `gbl.application.name` and `gbl.profiles` local. Remote YAML can supply business values and startup settings, including [logging](/docs/zap). Environment variables and command-line flags override remote values. A missing, empty or invalid initial document prevents startup.

The adapter subscribes before its first read. Each notification triggers a fresh read of the full document merged over local settings. Failed reads retry with backoff. Invalid content waits for a new revision. `config.Bind` readers and enabled [Sentinel rules](/docs/sentinel) can update live. Restart to change the listener, component switches or logging backend.

## When lookup fails

- Enable `gbl.cloud.client.enabled` on the [declarative client](/docs/microservices). Match the `@Client` name, namespace and discovery group. Static addresses for the same service take precedence.
- Registration uses the actual listening port after startup. Shutdown deregisters the instance before draining. Check the advertised IP on multi-interface hosts and in containers. A config-only application can disable discovery.
- The first call opens a shared subscription for that service. Each retry selects a healthy instance again. After a detected outage, `gbl.cloud.client.max-stale` bounds cache use and defaults to zero. Health checks run every two seconds. Outage detection itself takes time.
