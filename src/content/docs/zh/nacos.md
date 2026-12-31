# Nacos 注册发现与配置刷新

一个导入对应两个独立开关。`discovery` 负责注册和查找服务，`config` 负责读取和监听远程 YAML。下面用库存服务验证注册、配置更新和无效配置回退。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/cloud-alibaba/nacos@v0.2.0
```

匿名导入 `_ "github.com/gblgo/cloud-alibaba/nacos"`。只注册服务时设置 `gbl.cloud.nacos.discovery.enabled: true`，省略 `config`。只读取远程 YAML 时仅打开 `gbl.cloud.nacos.config.enabled` 并先发布 Data ID。下方同时使用两项功能，`config.Bind` 来自传递依赖 `github.com/gblgo/gbl/boot/config`。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 运行库存服务

1. 启动 Nacos，确保应用可访问 `8848` 和 `9848`。在启动目录按下文创建本地文件。现有项目可对照[库存服务](https://github.com/gblgo/examples/tree/main/microservices/alibaba/inventory-service)。
2. 在目标命名空间中选择分组 `GBL_DEMO`，以 `inventory-service.yaml` 为 Data ID 发布以下 **远程文档**。仓库里对应文件是 `remote.yaml`。

```yaml
gbl:
  business:
    stock:
      warehouse: west
      available: 42
      enabled: true
```

3. 使用下面的 **本地** `application.yaml`。示例仓库默认关闭远程配置，此处显式开启。`127.0.0.1` 仅适合本机联调，跨主机调用时改成调用方能访问的地址。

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

4. `main.go` 在包级注册读取函数。路径相对于 `gbl`，校验函数只检查候选值。一次读取整个结构体，让同一请求看到同一版本的库存和仓库。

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

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

确认 `GBL_DEMO` 中出现 `inventory-service`，然后在另一个终端执行以下请求。

```bash
curl -fsS http://127.0.0.1:9804/stock
```

| 操作 | 预期结果 |
| --- | --- |
| 首次读取 | `warehouse` 为 `west`，`available` 为 `42` |
| 保留其余字段，将远程数量改为 `12` 并发布 | 刷新完成后再次请求得到 `12`，无需重启 |
| 改为 `-1` | 校验失败，日志出现 `keeping previous configuration`，仍返回 `12` |
| 发布新的有效数量 | 恢复更新。演示结束后可还原 `42` |

## Nacos 集群入口

配置中心和注册发现都读取 `gbl.cloud.nacos.server-addrs`。单地址仍可用 `server-addr`。两种配置只能选一种，列表不可为空或包含重复项。使用配置中心时，启动地址和凭据必须在本地提供。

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

填写同一集群的 HTTP 地址。每个节点的 gRPC 端口为 HTTP 端口加 1000，例如 8858 对应 9858。节点选择和重连由 Nacos SDK 管理。`discovery.cluster` 表示业务实例所属集群。上例只发现服务，发布实例时还要配置 `gbl.application.name` 并启用 `discovery.register`。

在[官方示例](https://github.com/gblgo/examples/tree/main/microservices/alibaba)的三个 Go 服务目录分别运行 `gbl run . --gbl.profiles.active=cluster`。先将 `remote.yaml` 发布到 `GBL_DEMO` 下的 `inventory-service.yaml`。停掉一个入口后，检查订单服务仍能调用用户服务，并再次发布库存配置，确认 `/stock` 出现新值。

### 验证 Nacos 选主

同机多节点要错开 HTTP、客户端 gRPC（HTTP + 1000）、节点间 gRPC（HTTP + 1001）和 JRaft（HTTP − 1000）端口。连续的 8848 和 8849 会同时占用 9849。[三服务示例](https://github.com/gblgo/examples/tree/main/microservices/alibaba)改用 8848、8858、8868。参见 [Nacos 部署最佳实践](https://nacos.io/docs/v3.2/manual/admin/deployment/deployment-best-practices/)。

本机三个 Nacos 3.2.4 进程实测，停掉 `nacos_config` 组主节点后，任期从 1 变为 2。库存配置从 42 刷新至 73，节点重新加入后再刷新至 88。用户服务换到 9803 端口，订单服务无需重启就发现了新地址。

## 配置参考

以下各项位于 `gbl.cloud.nacos` 下。

| 键 | 默认值与约束 |
| --- | --- |
| `server-addr`、`server-addrs` | 二选一。单地址或地址列表。每个节点都需要开放 HTTP 端口及其加 1000 的 gRPC 端口 |
| `namespace` | 默认留空。私有命名空间使用标识符 |
| `username`, `password` | 默认空。可用 `GBL_CLOUD_NACOS_USERNAME` 和 `GBL_CLOUD_NACOS_PASSWORD` 注入 |
| `config.enabled`, `discovery.enabled` | 均为 `false`，按需单独开启 |
| `config.data-id`, `config.group` | 启用配置时必须指定文件标识，分组默认 `DEFAULT_GROUP`。均不可为空或包含路径分隔符 |
| `discovery.register` | 默认 `true`，需设置 `gbl.application.name`。只查找下游时设为 `false` |
| `discovery.group`, `discovery.cluster` | 注册和订阅分组默认 `DEFAULT_GROUP`，发布的集群名默认 `DEFAULT` |
| `discovery.ip`, `discovery.scheme` | 自动选址，可指定具体 IP。默认 `http`，配置服务端证书时为 `https` |
| `discovery.weight`, `discovery.metadata` | 权重默认 `1`，建议正整数。元数据默认为空，值为字符串 |

## 刷新范围与优先级

`gbl.cloud.nacos`、`gbl.application.name` 和 `gbl.profiles` 保留在本地。远程 YAML 可以提供业务值和启动配置，包括[日志配置](/docs/zap)。环境变量和命令行参数优先于远程值。启用配置中心后，首次读取失败、文档为空或校验不通过都会阻止启动。

适配器先监听再读取。收到通知后重新拉取完整文档，从本地基础配置重新合并。运行中读取失败会退避重试，内容无效则等待新版本。`config.Bind` 和已启用的 [Sentinel 规则](/docs/sentinel)可动态更新。端口、组件开关和日志后端等启动项需重启。

## 找不到服务时

- 在[声明式客户端](/docs/microservices)启用 `gbl.cloud.client.enabled`，让 `@Client` 名称与服务提供者一致。确认双方命名空间和发现分组相同。相同服务名的静态地址优先。
- 服务就绪后按实际监听端口注册，停机时先注销。多网卡和容器环境优先检查对外发布的 IP。仅使用配置中心时可关闭发现。
- 每个服务首次调用时建立共享订阅，每次重试重新选取健康实例。检测到断连后，`gbl.cloud.client.max-stale` 控制使用旧缓存的时长，默认零。连接健康检查每两秒运行一次，断连检测本身也需要时间。
