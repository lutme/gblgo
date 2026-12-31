# 配置补全与多服务调试

[订单与库存示例](https://github.com/gblgo/examples/tree/main/microservices/ide)包含两个 Go 主程序。请求先到订单服务，生成的 HTTP 客户端再调用库存服务。两个进程使用静态地址，无需 Nacos。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

下面是自建订单与库存两个服务所需的应用依赖。两个服务都可以用 `_ "github.com/gblgo/gbl/boot"` 读取 YAML。最后一行只在调用方执行，同时导入 `_ "github.com/gblgo/cloud/client"`。完整可运行的双服务代码见[静态地址调用](/docs/microservices)。IDE 扩展装在编辑器内，不进 `go.mod`。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
go get github.com/gblgo/cloud/client@v0.2.0
```

保存导入与配置后执行 `go mod tidy`、`go mod verify`，再到入口目录运行 `gbl run .`。

## 准备 IDE

安装 Go 1.27 或更高版本，按 [CLI 安装指引](/docs/cli)安装或更新到 `v0.2.1`，再选择一个 IDE 插件。插件和 CLI 各自发布，升级插件后可以在终端运行 `gbl -v` 核对 CLI 版本。

- **GoLand**　打开 **Settings → Plugins → Marketplace**，搜索并安装 [gbl](https://plugins.jetbrains.com/plugin/37634-gbl)（`0.1.2`，插件 ID 为 `com.github.gblgo`）。启用内置的 Go 和 YAML 支持。需要指定 CLI 路径时，在 **Settings → GBL → GBL executable** 选择可执行文件的绝对路径。
- **VS Code**　打开扩展面板，搜索 `@id:gbl-vscode.gbl-vscode`，安装 [gbl-vscode](https://marketplace.visualstudio.com/items?itemName=gbl-vscode.gbl-vscode)（`0.1.7`）。启用 Go 扩展并安装 Delve。配置补全无需额外的 YAML 扩展。
- **离线安装**　已有插件包时，GoLand 可用 **Install Plugin from Disk** 选择 ZIP，VS Code 可用 **Extensions: Install from VSIX** 选择 VSIX 文件。

按[官方示例](/docs/examples)下载仓库。在 `examples/microservices/ide` 执行 `go mod tidy` 和 `go mod verify`，再用 IDE 打开并信任该目录。

## 补全 application.yaml

打开 `orders/application.yaml`。在 `client` 下新起一行，与 `timeout` 对齐。GoLand 使用 **Code Completion**，VS Code 使用 **Ctrl+Space**。可尝试选择 `retry` 或 `max-stale`。同级已有键不会重复建议。将光标放在 `enabled: ` 后可查看布尔值建议。试完撤销修改。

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

插件识别 `application.yaml`、`application.yml` 和 `application-dev.yaml` 等环境文件。补全按 `gbl` 下的缩进层级列出 Boot、Cloud、Alibaba、Contrib 的已知键和部分枚举值，不会覆盖业务自定义键。Boot 默认读取 `.yaml` 文件，运行示例时保留原文件名。

## 同时调试两个进程

1. 在 `orders/main.go` 的 `inventory.Get(id)` 调用处，以及 `inventory/main.go` 返回 `Stock` 的语句上设置断点。
2. GoLand 选择 **Tools → GBL → Debug Services**，用 Ctrl/Cmd 或 Shift 多选 `orders` 和 `inventory`，按回车确认。VS Code 执行 **GBL: Debug Services** 并勾选两个包，也可以在文件树中多选两个目录后使用右键菜单。
3. 等待两个进程分别监听 9825 和 9826，再从终端发起请求。

```bash
curl http://127.0.0.1:9825/orders/42
```

先在订单服务检查 `id=42`，继续执行，再切到库存服务检查相同的 `id`。GoLand 在 Debug 窗口切换会话，VS Code 在 Call Stack 中切换。两个进程各自读取所在目录的配置，并使用独立的生成源码映射。再次继续后应返回 `{"id":42,"available":12}`。

用 **Tools → GBL → Stop Debugging Services** 或 **GBL: Stop Debugging Services** 停止这一组，单独启动的会话会保留。

## 排查 502 和断点超时

检查 `inventory` 是否已启动，`@Client("inventory")` 是否匹配实例名，静态端口是否与库存服务一致。客户端超时为 2 分钟，服务写超时为 3 分钟。长时间暂停后需重新发起请求。也可以先在两个终端分别进入 `inventory` 和 `orders`，运行 `gbl run .` 验证调用。
