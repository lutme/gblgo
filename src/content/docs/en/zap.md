# Zap logging and Lumberjack file rotation

The [order logging example](https://github.com/gblgo/examples/tree/main/microservices/logging) shows the startup banner, business events, HTTP access logs and field redaction with one request. [Install the CLI and clone the examples](/docs/examples), then prepare dependencies in `examples/microservices/logging`.

## Register the adapter

A blank import of `github.com/gblgo/contrib/logging/zap` registers the adapter. Keep using the [GBL logging API](/docs/logging). Pass the email as a separate field so the logger can redact it by name.

```go
package main

import (
	_ "github.com/gblgo/contrib/logging/zap"
	"github.com/gblgo/gbl"
)

// @Get("/orders/{id}")
func order(id int64) string {
	gbl.Info("Order requested", "orderId", id, "email", "reader@example.invalid")
	return "ok"
}

func main() { gbl.Run() }
```

Set `gbl.logging.enabled: true` in `application.yaml` in the working directory. By default the console writes JSON to stderr and preserves the plain banner. This example also enables file output and access logs.

```yaml
gbl:
  server:
    port: 9821
  logging:
    enabled: true
    level: info
    format: json
    console: true
    file:
      enabled: true
      path: logs/app.log
      max-size: 10
      max-backups: 3
      max-age: 7
      compress: true
    access-log:
      enabled: true
    redact-fields: [email]
```

## Inspect the output

Start with `gbl run .` and send a request from another terminal.

```bash
curl http://127.0.0.1:9821/orders/42
```

The endpoint returns `ok`. Each line in `logs/app.log` is a JSON record.

- The startup banner occupies one record with escaped line breaks.
- `Order requested` contains `orderId: 42` and `email: [REDACTED]`. Keep sensitive values out of message strings and nested objects.
- The `http` event includes `method`, `route`, `status` and `durationMs`. This request uses the template `/orders/{id}`. Active OpenTelemetry spans also supply trace identifiers.

`max-size` is measured in MiB and `max-age` in days. This configuration keeps up to three compressed backups for at most seven days. Give each process a separate file. For JSON file output alone, keep file output enabled and set `console: false`.

## Local configuration and Nacos

You can put `gbl.logging` in a [Nacos configuration document](/docs/nacos). Keep the server address and document identifiers needed to connect to Nacos in local configuration.

Boot buffers up to 1,024 early events within a total budget of 1 MiB while loading configuration. Once configuration is resolved, Boot starts logging before ordinary components, replays buffered events and prints the banner through the selected logger. It reports dropped events if the buffer overflows. An explicit `gbl.SetLogger` takes precedence. If configuration or logger initialization fails before selection, the default logger reports the startup failure.

You can reload the level (`debug`, `info`, `warn`, `error`), the access log switch and redaction fields. Restart for changes to the adapter, file path, format or rotation. Logging shuts down after ordinary components.

GBL and its adapters share this logger. Adapters can forward in-process SDK logs through supported public hooks. Separately deployed services such as Nacos and Sentinel manage their own logs. The global Go `log` and `slog` settings stay unchanged.
