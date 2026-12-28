# 配置补全与多服务调试

[订单与库存示例](https://github.com/gblgo/examples/tree/main/microservices/ide)包含两个 Go 主程序。请求先到订单服务，生成的 HTTP 客户端再调用库存服务。两个进程使用静态地址，无需 Nacos。

## 准备 IDE

先[准备本地工作区](/docs/examples)，再用与源码配套的插件打开 `examples/microservices/ide`，信任项目并配置 Go 1.27 或更高版本。单服务运行和测试设置见 [CLI 与 IDE 集成](/docs/cli)。

- **GoLand** 在设置的 Plugins 页面选择 **Install Plugin from Disk** 安装插件 ZIP。启用自带的 Go 和 YAML 支持，在 **Settings → GBL → GBL executable** 选择本地 CLI 的绝对路径。
- **VS Code** 使用 **Extensions: Install from VSIX** 安装扩展，启用 Go 扩展并安装 Delve。确认启动 VS Code 的环境能从 PATH 找到配套 CLI。补全功能无需额外的 YAML 扩展。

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
