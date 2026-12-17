# 部署与构建

生产部署推荐保留 DWARF，构建成独立二进制后运行。手动注册和注解注册使用不同构建入口，但最终应用都不需要 CLI、生成器或源码随同部署。

## 先选正确的构建入口

需要 Go **1.27 或更高版本**，并在模块中依赖合适的 `github.com/gblgo/gbl` 版本。

| 注册方式 | 构建方式 | 原因 |
|---|---|---|
| 仅 `gbl.Get` / `Post` / 分组手动注册 | 普通 `go build` | 不需要扫描注解 |
| 含 `@Get` 等注解 | GBL CLI 的 `build` | 普通 go build 不会把注解转成路由 |
| 混用两种方式 | GBL CLI 的 `build` | 手动调用继续有效，CLI 补充注解注册 |

以下是**两种独立方案**，都从应用 main 包目录执行，使用包目标 `.`，不要使用 `main.go` 等单个文件：

```bash
# 仅手动注册
go build -trimpath -ldflags="-s=false -w=false" -o app .

# 含注解，无需安装 shortcut
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s=false -w=false" -o app .
```

`-s=false -w=false` 显式保留符号与 DWARF；同时检查 CI 的 `GOFLAGS`，不要仍包含额外的剥除调试信息设置。Windows 可以把输出名改为 `app.exe`，并用 `./app.exe`（PowerShell 可用 `.\app.exe`）启动；Unix 使用 `./app`。

CLI 在项目外生成临时 Go 源码及 overlay；它们只参与本次构建，不写入应用 `.go` 文件。最终二进制已经包含注册调用，不需要运行时重新扫描注解。详见 [CLI](/docs/cli) 和 [注解](/docs/annotations)。

## 参数名恢复：DWARF 优先

Go 反射保留参数类型，不保留形参名称。GBL 在启动时按 handler 检查自身可执行文件的元数据，**先使用可用的 DWARF**，缺少名称时才考虑受限制的本地源码后备。

| 来源 | 使用规则 |
|---|---|
| 可执行文件 DWARF | 优先；已有冲突或输入数量不匹配不会被磁盘源码猜测覆盖 |
| 本地源码 | 只对 go test 和可识别布局的 go run 输出启用；需要 handler 的绝对 `.go` 路径与唯一匹配签名 |
| 普通部署的 go build 二进制 | 不因为旁边有源码就启用源码后备；依赖保留下来的 DWARF |

源码后备还会拒绝过新的文件、解析期间变化的文件、非唯一源码位置和不匹配签名。开发时不要在编译后、启动前修改 handler 源码。该机制不是“AST 优先，DWARF 次之”，也不是对任意构建器都有效的通用源码扫描。

### trimpath、strip 与 overlay

| 构建设置 | 影响 |
|---|---|
| `-trimpath` | 本身不剥除 DWARF；可继续使用 DWARF，但不再有可用的绝对源码路径后备 |
| `-ldflags=-w` | 禁用 DWARF |
| `-ldflags=-s` | 省略符号表与调试信息，通常也意味着失去 DWARF |
| `GOFLAGS` 中有效的 `-overlay` | 磁盘文件可能不是编译输入；源码后备会拒绝，而 DWARF 仍优先 |
| 命令行 overlay | 运行时不能可靠验证磁盘文件与编译 overlay 一致；应保留 DWARF |
| GBL CLI overlay | 同样应保留 DWARF，尤其同时使用 trimpath 或调试工作流时 |

不要把“本地碰巧可以 go run”当作无源码部署可用的证据。部署前用**最终构建产物**在独立环境启动并检查路由。也不要盲目复制 `-s -w` 的瘦身模板。

## 哪些绑定需要形参名

| handler 输入 | 名称依赖 |
|---|---|
| `func(id string)` 等普通业务参数 | 路径 / query 等按名绑定需要形参名 |
| 多个业务参数的 JSON | 顶层成员按形参名拆分，仍需要名字 |
| 单个 `struct` / `*struct` 业务参数 | 字段来自反射，整块 JSON 解码通常不依赖参数变量名 |
| 只有 Context / ResponseWriter / SSEWriter 注入参数 | 注入不依赖业务参数名；原始 `*http.Request` 不受支持 |

单结构体减少**绑定名称**依赖，不等于“任何 strip 和 handler 形态都无约束”。handler 合法性仍要校验；当运行时函数名与方法表达式身份存在碰撞时，可能仍需要 DWARF 的第一参数类型身份来区分。

### 完整示例：自描述请求结构体

```go
package main

import (
    "fmt"

    "github.com/gblgo/gbl"
)

type SearchQuery struct {
    Keyword string
    Limit   int
}

func search(q SearchQuery) string {
    return fmt.Sprintf("keyword=%s limit=%d", q.Keyword, q.Limit)
}

func main() {
    gbl.Get("/search", search)
    gbl.Run()
}
```

该程序可普通 go build；仍推荐保留 DWARF。若必须剥除，应对所有实际 handler 身份与绑定路径做启动验证，而不是只把变量换成结构体就视为完成迁移。细节见 [Handler](/docs/handlers)。

## TLS 与运行配置

以下是放在 `main` 内的配置片段，需导入 `time`，且不要与另一条 SetConfig 同时执行：

```go
gbl.SetConfig(&gbl.Config{
    Port:              "8443",
    CertFile:          "/etc/tls/server.crt",
    KeyFile:           "/etc/tls/server.key",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})
```

证书与私钥必须同时非空或同时为空，只给一个是错误。相对路径按工作目录解析；启动加载材料，无自动更新。挂载证书时同时规划权限、工作目录及重启策略。

`SetConfig` 是完整替换：只传 `Port` 会让所有超时变零，不是保留默认值。环境变量、ConfigMap、文件配置由应用解析，校验后调用一次。没有内核自动读取端口环境变量的行为。详见 [配置](/docs/configuration)。

## 多阶段容器示例

以下 Dockerfile 面向**main 包在模块根目录、含注解、可禁用 cgo**的应用。先在应用内手动注册 `/health` 或为它添加注解。

```dockerfile
FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s=false -w=false" -o /out/app .

FROM scratch
COPY --from=build /out/app /app
EXPOSE 9801
ENTRYPOINT ["/app"]
```

仅手动注册时，把 RUN 替换成 `CGO_ENABLED=0 go build -trimpath -ldflags="-s=false -w=false" -o /out/app .`。这两种路径都是最终二进制直接运行，源码和 overlay 无需进入运行镜像。

`scratch` 不是所有应用的通用运行环境：应用若要访问 HTTPS、时区数据、cgo 动态库、文件日志或临时文件，应提供所需 CA/数据/库/可写挂载，或选择合适的精简运行镜像。上述最小镜像也不能保证紧急 Logger 诊断文件可写。

## 运维上线清单

| 项目 | 检查点 |
|---|---|
| 端口 | 默认为 9801；`SetConfig.Port` 对齐容器、Service、代理；默认监听所有接口，横幅 localhost 只是展示 |
| 健康检查 | 使用实际注册的 HTTP endpoint，不只检查启动日志 |
| 信号 | exec 形式直接运行应用；Unix SIGINT / SIGTERM 有 5 秒窗口，编排器窗口应更长并预留清理余量 |
| Windows 服务 | 从服务控制钩子调用 Shutdown，不依赖 SIGTERM |
| 长连接 | SSE 在 drain 开始时取消；Hijack 在停机成功后关闭；显式超时需应用重试/强制策略 |
| 日志 | 默认采集 **stderr**；自定义 Logger 的启动自检 WARN / ERROR 要识别为测试 |
| 紧急诊断 | 自定义 Logger panic 时尽力写可执行文件旁或系统临时目录，再回退 stderr，并退出状态 1 |
| 大小与代理 | 对齐 GBL 总 body / 单文件上限、代理上限及上传内存阈值 |
| CORS / 压缩 | CORS 不是授权；压缩只处理符合条件的暂存响应，不负责 SSE 流 |
| 产物验证 | 用最终二进制测试启动、路由、TLS、请求绑定和停机；CLI 只负责构建期注解注册 |

相关文档：[生命周期](/docs/lifecycle)、[日志](/docs/logging)、[CORS](/docs/cors)、[压缩](/docs/compression)、[CLI](/docs/cli)。
