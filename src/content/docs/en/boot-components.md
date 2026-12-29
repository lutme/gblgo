# Writing a Boot Component

Extend the [Boot example](/docs/boot-overview) with an audit component. It logs startup and shutdown so you can observe the component lifecycle.

## Register the adapter

Assume the application module is `example.org/shop`. Create `internal/audit/audit.go`.

```go
package audit

import (
    "context"
    "errors"

    "github.com/gblgo/gbl"
    "github.com/gblgo/gbl/boot"
)

func init() {
    boot.Register("audit", configure)
}

func configure(cfg boot.Config) (boot.Component, error) {
    var options struct{ Label string }
    if err := cfg.Bind("", &options); err != nil {
        return boot.Component{}, err
    }
    if options.Label == "" {
        return boot.Component{}, errors.New("gbl.audit.label is required")
    }
    return boot.Component{
        Start: func(context.Context) error {
            gbl.Info("Opening audit log", "label", options.Label)
            return nil
        },
        Close: func(context.Context) error {
            gbl.Info("Closing audit log", "label", options.Label)
            return nil
        },
    }, nil
}
```

Add `_ "example.org/shop/internal/audit"` to the imports in `main.go`. Adjust the import path if your module name differs.

## Bind configuration

Merge the `audit` node into the existing `gbl` mapping and restart with `gbl run`.

```yaml
gbl:
  audit:
    enabled: true
    label: checkout
```

`cfg.Bind("", &options)` reads the current component's fields except `enabled`. Missing fields keep their defaults. Unknown fields fail binding. Use `cfg.Bind("application.name", &name)` to read shared configuration.

## Manage dependencies and resources

- Register metadata only in `init`. Pass dependency names after the configuration function in `boot.Register`. Enable every dependency.
- Boot validates dependencies and configures all components before running `Start` in dependency order. Acquire resources in `Start`.
- `Ready` receives the listening address. `Stopping` deregisters before HTTP drains. `Close` releases resources after drain. Both run in reverse order and must handle partial startup and cancellation.
- Never call `gbl.Shutdown` synchronously from a callback. See [Server Lifecycle](/docs/lifecycle) for probes and shutdown.
