# Boot 快速上手

GBL Boot 负责加载配置和装配组件。应用仍然通过 `gbl.Run()` 启动，HTTP 服务、信号处理和关闭流程由 GBL 核心管理。只使用核心时，可以直接调用 `gbl.SetConfig`，无需安装 Boot。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

## 给现有应用加上 Boot

先[安装 CLI](/docs/cli)，再到包含 `go.mod` 的应用目录安装 Boot。Boot 是独立模块，版本可以和核心分别指定。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
```

将以下程序保存为 `main.go`。匿名导入 Boot 会注册配置读取逻辑。已经引入依赖 Boot 的适配器时，通常可以省略这行匿名导入。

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

## 配置并启动

在工作目录创建 `application.yaml`。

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

在另一个终端验证端口和路由，响应正文为 `pong`。

```bash
curl http://localhost:9821/ping
```

## 按需接入组件

先导入适配器的 Go 包，再按适配器文档打开对应的 `enabled` 开关。仅写入 YAML 无法把组件编译进程序。Boot 加载后，启用未注册的组件会导致启动失败。未启用的组件会跳过配置和启动。

- 使用多环境配置时，查看[配置的覆盖顺序](/docs/configuration)。
- 接入现成组件时，查阅[插件生态](/docs/plugins)和[微服务](/docs/services)。
- 需要管理自己的资源时，参阅[自定义 Boot 组件](/docs/boot-components)。
