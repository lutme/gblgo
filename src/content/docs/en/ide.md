# YAML completion and multi-service debugging

The [orders and inventory example](https://github.com/gblgo/examples/tree/main/microservices/ide) contains two Go main packages. A request enters the orders service, which uses a generated HTTP client to call inventory. Static addresses let both processes run without Nacos.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

These are application dependencies for two services. Both may import `_ "github.com/gblgo/gbl/boot"` to read YAML. Run the last command only in the caller and import `_ "github.com/gblgo/cloud/client"` there. See [static HTTP calls](/docs/microservices) for a complete pair of services. Install IDE extensions in the editor, outside `go.mod`.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
go get github.com/gblgo/cloud/client@v0.2.0
```

Save the imports and configuration, run `go mod tidy` and `go mod verify`, then use `gbl run .` from the entry directory.

## Prepare the IDE

Install Go 1.27 or later, follow the [CLI guide](/docs/cli) to install or update to `v0.2.1`, then choose an IDE plugin. Plugin and CLI releases are independent. Run `gbl -v` after a plugin upgrade to check the CLI version.

- **GoLand** — Open **Settings → Plugins → Marketplace**, search for [gbl](https://plugins.jetbrains.com/plugin/37634-gbl) and install it (`0.1.2`, plugin ID `com.github.gblgo`). Enable the bundled Go and YAML support. To select a specific CLI, set **Settings → GBL → GBL executable** to its absolute path.
- **VS Code** — In Extensions, search for `@id:gbl-vscode.gbl-vscode` and install [gbl-vscode](https://marketplace.visualstudio.com/items?itemName=gbl-vscode.gbl-vscode) (`0.1.7`). Enable the Go extension and install Delve. YAML completion works without another extension.
- **Offline plugin installation** — For a downloaded package, select the ZIP with **Install Plugin from Disk** in GoLand or the VSIX with **Extensions: Install from VSIX** in VS Code.

Clone the [official examples](/docs/examples). Run `go mod tidy` and `go mod verify` in `examples/microservices/ide`, then open and trust that directory in the IDE.

## Complete application.yaml

Open `orders/application.yaml`. Add a blank line under `client` at the indentation of `timeout`. Use **Code Completion** in GoLand or **Ctrl+Space** in VS Code. Try `retry` or `max-stale`. Existing sibling keys are skipped. Place the cursor after `enabled: ` to see boolean suggestions. Undo your edits before starting.

```yaml
gbl:
  application:
    name: orders
  server:
    port: 9825
    write-timeout: 3m
  cloud:
    client:
      enabled: true
      timeout: 2m
      instances:
        - name: inventory
          address: 127.0.0.1
          port: 9826
```

Plugins recognize `application.yaml`, `application.yml` and profile files such as `application-dev.yaml`. Completion follows indentation under `gbl` and suggests known Boot, Cloud, Alibaba and Contrib keys and selected values. Custom business keys are left alone. Boot reads `.yaml` files by default, so keep the original filenames when running the example.

## Debug both processes

1. Set breakpoints on the `inventory.Get(id)` call in `orders/main.go` and the statement returning `Stock` in `inventory/main.go`.
2. In GoLand choose **Tools → GBL → Debug Services**, select `orders` and `inventory` with Ctrl/Cmd or Shift, then press Enter. In VS Code run **GBL: Debug Services** and check both packages, or select both directories in Explorer and use the context menu.
3. Wait for the services on ports 9825 and 9826, then send a request from a terminal.

```bash
curl http://127.0.0.1:9825/orders/42
```

Inspect `id=42` in orders, resume and switch to inventory to see the same `id`. Switch sessions in the GoLand Debug window or the VS Code Call Stack. Each process reads its own working directory and uses a separate generated source overlay. Resume again to receive `{"id":42,"available":12}`.

Use **Tools → GBL → Stop Debugging Services** or **GBL: Stop Debugging Services** to end the group. Independently launched sessions keep running.

## Troubleshoot 502 responses and timeouts

Check that `inventory` is running, `@Client("inventory")` matches the instance name and the static port matches the inventory listener. The client timeout is two minutes and the server write timeout is three minutes. Send a fresh request after a longer pause. You can also run `gbl run .` separately in the `inventory` and `orders` directories to verify the call from two terminals.
