# 自定义 Boot 组件

下面给 [Boot 示例](/docs/boot-overview)增加一个审计组件。示例只记录启动与关闭日志，便于观察组件生命周期。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

组件代码需要普通导入 `"github.com/gblgo/gbl/boot"` 调用 `boot.Register`。应用入口还要导入组件所在的包，下文使用 `_ "example.org/shop/internal/audit"`。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/gbl/boot@v0.2.0
```

保存导入与配置后执行 `go mod tidy`、`go mod verify`，再到入口目录运行 `gbl run .`。

## 注册适配器

假设应用的模块名为 `example.org/shop`。创建 `internal/audit/audit.go`。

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

在 `main.go` 的导入列表中增加 `_ "example.org/shop/internal/audit"`。模块名不同时请同步修改导入路径。

## 绑定配置

将下方 `audit` 节点合并到原有的 `gbl` 节点下，重新执行 `gbl run`。

```yaml
gbl:
  audit:
    enabled: true
    label: checkout
```

`cfg.Bind("", &options)` 读取当前组件除 `enabled` 外的字段。缺失字段保留默认值，未知字段会导致绑定失败。可以用 `cfg.Bind("application.name", &name)` 读取共享配置。

## 管理依赖与资源

- `init` 只注册组件。在 `boot.Register` 的配置函数后追加依赖组件名，所有依赖都需要启用。
- Boot 先校验依赖并完成全部配置，再按依赖顺序执行 `Start`。在 `Start` 中申请资源。
- `Ready` 接收实际监听地址。`Stopping` 在 HTTP 排空前注销服务，`Close` 在排空后释放资源。两者按逆序执行，必须能处理启动中途失败和上下文取消。
- 回调中不要同步调用 `gbl.Shutdown`。关于健康探测和停机流程，参阅[服务生命周期](/docs/lifecycle)。
