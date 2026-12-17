# CLI 与 IDE 使用

GBL CLI 为注解路由准备构建输入，再执行普通 Go 工具。无需安装也能 run / test / build；`init` 只是可选的一次性用户 shortcut 与 IDE 配置安装，不是每次新增接口都要执行的步骤。

需要 Go **1.27+**、PATH 中可用的 `go`，以及应用模块选用的 GBL 版本包含 `cmd/gbl`。先阅读 [注解路由](/docs/annotations) 的可运行应用示例。

## 初始化前：先准备依赖与 main 包

`init` **不会创建项目、`go.mod`、`main.go` 或 `main` 函数**。在执行它之前，先建立应用模块、引入 GBL，并写好可运行的 `package main` 与 `func main()`。

在新的应用目录执行；已有 `go.mod` 时跳过第一条：

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
```

然后创建 `main.go`：

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Get("/hello", func() string { return "hello, gbl" })
    gbl.Run()
}
```

文件保存后整理依赖，再选择编辑器初始化：

```bash
go mod tidy
go run github.com/gblgo/gbl/cmd/gbl init
```

上面是 GoLand 设置；VS Code 改用 `go run github.com/gblgo/gbl/cmd/gbl init --vscode`。如果应用入口在 `cmd/server`，先把源码放在该目录，再进入该目录执行 `init`，不要在没有 Go 文件的模块根目录初始化。

## 无需安装的命令

所有命令从**应用 main 包目录**执行，而不是随便从模块根目录执行；若 main 在 `cmd/server`，先进入那个目录。

| 任务 | 用户自行执行的命令 |
|---|---|
| 启动 | `go run github.com/gblgo/gbl/cmd/gbl run` |
| 测试 | `go run github.com/gblgo/gbl/cmd/gbl test ./...` |
| 测试覆盖率 | `go run github.com/gblgo/gbl/cmd/gbl test -cover ./...` |
| 构建 | `go run github.com/gblgo/gbl/cmd/gbl build -o app .` |
| 帮助 | `go run github.com/gblgo/gbl/cmd/gbl help` |
| GoLand 一次性设置 | `go run github.com/gblgo/gbl/cmd/gbl init` |
| VS Code 一次性设置 | `go run github.com/gblgo/gbl/cmd/gbl init --vscode` |

前五项不需要 init，不安装 shortcut、不改 PATH、不写 IDE 配置。普通 Go 工具仍会使用其正常依赖下载和构建缓存；CLI 会为生成输入使用项目外临时目录。

无参数、`help`、`-h`、`--help` 显示帮助。没有 `gbl debug`、热更新、Swagger 生成或自动 watch 命令。

### 推荐保留 DWARF

注解生成通过 overlay 参与构建。参数名绑定与 handler 身份判定仍由内核处理，推荐显式保留 DWARF：

```bash
go run github.com/gblgo/gbl/cmd/gbl run -ldflags="-s=false -w=false"
go run github.com/gblgo/gbl/cmd/gbl test -ldflags="-s=false -w=false" ./...
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s=false -w=false" -o app .
```

这是三个独立操作，不需要顺序都执行。检查 GOFLAGS 中没有 `-s` / `-w` 或自定义 overlay。`-trimpath` 本身不 strip，但会阻止绝对源码路径后备。详见 [部署](/docs/deployment)。

## run：构建 flags 与应用参数分开

run 固定运行当前 main 包 `.`。开头的 flags 属于 `go run`；第一个非 flag 位置参数开始转为应用参数，` . ` 或 `--` 可作为分隔。

```bash
go run github.com/gblgo/gbl/cmd/gbl run -tags=demo -ldflags="-s=false -w=false" . -port 8080
go run github.com/gblgo/gbl/cmd/gbl run . -port 8080
```

`-port` 是**应用自行定义的 flag**，不是 CLI 或 GBL 自动支持的端口选项。必须有 `.` / 分隔，否则它可能被当成 Go flag。PowerShell 可能消费 `--`，跨平台建议使用 `.`。

### 完整应用：自己解析 -port

保存为 `main.go`，已有 GBL 模块依赖后，用上面的第二条命令启动：

```go
package main

import (
    "flag"
    "time"

    "github.com/gblgo/gbl"
)

// @Get("/health")
func health() string { return "ok" }

func main() {
    port := flag.String("port", "9801", "listen port")
    flag.Parse()
    gbl.SetConfig(&gbl.Config{
        Port:              *port,
        ReadTimeout:       10 * time.Second,
        ReadHeaderTimeout: 5 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       time.Minute,
    })
    gbl.Run()
}
```

验证 `curl http://localhost:8080/health`；Windows PowerShell 用 `curl.exe`。该例使用无业务参数的 handler，不需要依赖源码后备恢复形参名。

run 的位置参数不是任意 Go 包目标：不要写 `gbl run ./other` 期待启动另一应用，应先切换到那份应用的 main 包目录。也不要用 `gbl run main.go` 命名文件构建。

## test / build：使用包目标

以下命令在可选 shortcut 安装后使用；未安装时，把 `gbl` 换成 `go run github.com/gblgo/gbl/cmd/gbl`。

```bash
gbl test -run "^TestHealth$" -count=1 .
gbl test -race -tags=demo ./...
gbl test -coverprofile=coverage.out ./...
gbl test -json ./...
gbl build -trimpath -ldflags="-s=false -w=false" -o app .
```

- 使用 `.`, `./...` 或合适的包 import path。命名 `.go` 文件会遗漏 overlay 新增的注册文件，因此不受支持。
- 生成注册只注入**当前 main 包**。传其他包目标不会把当前工作目录变成另一应用的入口。
- test 使用虚拟 `_test.go` 注册文件，应用真实生产源码参与覆盖率；测试文件里的路由注解仍不作为应用路由。
- run / build 的覆盖率构建在有生成路由时使用 per-build toolexec 适配，并保留已有 toolexec wrapper；无生成路由时直接交给 Go 工具。
- 测试结果与 `-json` 输出由 Go 工具提供，诊断使用 stderr；失败返回非零状态，不伪造通过结果。
- `-args` / `--args` / `--` 后属于测试程序参数，不参与 CLI 的构建 flag 解析。

### flags 与源码选择

| 设置 | 行为 |
|---|---|
| `-tags`、`-mod`、`-modfile`、`-compiler` | 转给发现阶段的 go list，并交给最终 Go 命令 |
| `-race`、`-msan`、`-asan` | 影响源码选择的布尔 flags，发现阶段也考虑 |
| `-o`、`-ldflags`、`-gcflags`、测试过滤等 | 交给最终 Go 命令，不当作包扫描目标 |
| 未知 flags | 一般透传，由 Go 工具校验；不承诺 CLI 理解任意未知 flag 的取值结构 |
| 命令行 `-overlay` / `-C` | 拒绝；请从应用目录执行，不叠加自定义 overlay |
| GOFLAGS 中非空 overlay | 拒绝与生成路由流程组合，避免输入不一致 |
| 已有 GOFLAGS 的其他设置 | 由 Go 工具继承，CLI 检查其中与 overlay / coverage 相关的设置 |

优先使用 `-name=value`，或为已知有值 flag 提供完整值。不要把应用 flags 放在构建 flags 区间。CLI 不是任意 Go 子命令代理。

## 可选 init：用户自己决定执行

**下面的命令会安装工具、写编辑器配置，并可能修改用户 PATH；不是只读预览。** 只在自己的应用与所选编辑器上执行一次即可。

```bash
# GoLand
go run github.com/gblgo/gbl/cmd/gbl init

# VS Code，作为独立选择
go run github.com/gblgo/gbl/cmd/gbl init --vscode
```

| 副作用 | 范围与保护 |
|---|---|
| `gbl` shortcut | 每用户共享 launcher，优先使用已在 PATH 上的合适 Go bin 目录，否则用户目录 `.gbl/bin` |
| PATH（需要时） | Windows 仅修改 HKCU 用户 Path，保留原始变量引用，不写机器 PATH；Unix 为支持的 shell 配置追加受保护条目 |
| GoLand 文件 | 应用 `.run/GBL.run.xml` 和 `.run/GBL_Test.run.xml`；首次新建配置且该目录没有 `.gitignore` 时，还会生成局部忽略规则 |
| VS Code 文件 | 应用 `.vscode/settings.json` / `launch.json`，或独立 GBL.code-workspace |
| VS Code adapters | 用户 `.gbl/vscode/bin` 下 gbl-go / gbl-dlv；Windows 带 .exe，不冒充系统 go / dlv |
| 生成输入 | 项目外临时目录或用户 `.gbl/overlays` 缓存，不改应用 Go 文件 |

PATH 更新后打开新终端，必要时重启承载终端的 IDE。Unix 自动 PATH 设置支持 bash / zsh / fish / 常见 sh 系列，未知 shell 会报错；不是静默修改任意 profile。若无需持久设置，继续使用无安装命令即可。

现有 launcher 会检查嵌入构建信息；不覆盖无关同名 gbl、非普通文件或不兼容协议的 launcher。现有兼容 launcher 可复用，不按每个项目反复替换。shortcut 每次执行都会通过 `go run github.com/gblgo/gbl/cmd/gbl` 解析**当前项目模块版本与 replace**，不是把全部项目锁定到一个全局 GBL 版本。

安装后可使用 `gbl run` / `test` / `build` / `help`；另一项目只需 `gbl init` 或 `gbl init --vscode` 创建该项目编辑器配置。新增/删除注解或改变 Scan 后重新运行，无需再次 init。旧版生成配置的受支持升级可再次 init，但不会覆盖自定义内容。

## GoLand：GBL 与 GBL Test

1. 在 main 包目录执行一次 init，并把该应用目录作为运行配置的项目目录。
2. 选择 **GBL** 做 Run / Debug，选择 **GBL Test** 做测试。
3. 启动前任务通过项目版本的 CLI 刷新 overlay，IDE 随后直接构建/启动应用，不是调试 CLI 生成器。
4. Run 与 Test 使用不同 manifest，配置要求各自单实例启动，避免固定 manifest 相互覆盖。

### 为什么 .run 里还有 .gitignore？

这是 CLI 主动生成的 Git 忽略文件，不是初始化失败。两份 GoLand 配置都是新建、且 `.run` 中还没有 `.gitignore` 时，工具写入：

```gitignore
/.gitignore
/GBL.run.xml
/GBL_Test.run.xml
```

这些规则只在 `.run` 目录生效：忽略该文件自身，以及本次生成的两份运行/测试配置；**不会忽略整个项目，也不影响 GoLand 的运行和调试**。规则不会取消 Git 对已经跟踪文件的跟踪。

默认保持原样即可，每个开发者在自己的应用目录执行 `init`。生成配置里的 overlay 缓存路径与本机项目路径相关，不应未经检查直接当作跨机器通用配置共享。若确实需要提交给团队，先检查配置的可移植性，再移除相应忽略规则；根目录或全局 Git 忽略规则仍可能生效。

CLI 不会覆盖已有 `.gitignore`，也不会为了升级配置去隐藏初始化前已经存在的配置文件。

现有自定义 `.run` 配置不会被覆盖；只有完全匹配受支持旧版生成内容的配置才升级。若已自定义而 init 报冲突，保留自定义文件并人工迁移，不要期待自动合并。

启动前 prepare 使用其继承的构建环境；如果在 IDE 的 Go tool arguments 里新增影响源码选择的 flags，应确保发现阶段使用同样设置，不能假设 IDE 独有参数会自动传给无参数 prepare。

## VS Code：F5、Run Test 与 Debug Test

1. 在 main 包目录执行一次 `init --vscode`，并安装/启用 Go 扩展。
2. 新配置可直接打开应用目录；若已有 settings/launch，工具保持原文件，生成 `.vscode/GBL.code-workspace`，**打开该 workspace** 才启用新配置。
3. F5 选择 **GBL** 或 **GBL Test**。Go 扩展的 **Run Test** / **Debug Test** 也使用 adapter，保留测试选择器和 JSON 输出。
4. 调试需要真实 Delve，init 不安装 Delve；可由 Go 扩展安装，或用户自己执行 `go install github.com/go-delve/delve/cmd/dlv@latest`。

| adapter | 工作方式 |
|---|---|
| gbl-go | 只在工作目录与 `GBL_TEST_ROOT` 指向同一目录时为 go test 生成注册；其他 Go 命令和非根目录测试原样转发 |
| gbl-dlv | 仅在 DAP 启动且 `GBL_DEBUG_ROUTES=1` 时准备 debug overlay；attach、版本查询与无标记会话转给真实 Delve |

Delve 可从 PATH、Go 安装 bin 目录找到；也可通过 `GBL_DLV` 指定**绝对路径**，不能指向 adapter 自身。这是进程环境配置，不是 gbl CLI flag。adapter 只给本次 Delve 子进程设置 GOFLAGS，不修改 go env 或父 IDE 的环境。

默认 debug 配置没有承诺自动同步任意自定义 Delve buildFlags / IDE build tags。若自定义会改变活动源码，应使生成阶段与 debugger 的 Go 构建环境一致，并保留 DWARF。不要手动给共享 testFlags 加一个固定 overlay 来替代刷新流程。

现有 JSONC 注释、尾随逗号和自定义内容不被自动重写；已有 fallback workspace 也若被修改，会拒绝覆盖。只对匹配的旧生成内容做明确升级。

## overlay 不污染项目，但会产生构建输入

run / test / build 的生成 Go 文件与 manifest 在每次独立临时目录内，命令完成后清理。GoLand 使用按项目路径区分的用户缓存、分离 Run/Test manifest；VS Code debug 使用内容相关目录，避免不同启动改写同一输入。

虚拟文件通常名为 `zz_gbl_routes.go`，测试路径使用 `zz_gbl_routes_test.go`。它们**不真实写入应用目录**；若应用已存在这些冲突文件会报错。不要自己创建它们，也不要把缓存 manifest 当作可移植源码提交。

## 常见排查

| 现象 | 检查 |
|---|---|
| `no Go files in ...` | 先创建包含 `package main` 和 `func main()` 的 Go 文件，并从入口所在目录执行 init；init 不生成应用源码 |
| `run init in the application's main package` | 当前目录是库包而不是 main 包；进入应用入口目录 |
| `cannot find module providing package .../cmd/gbl`，并提示 `-mod=readonly` | 确认项目依赖的是包含 `cmd/gbl` 的 GBL 版本，并检查依赖与 replace；不要盲目关闭 readonly |
| `.run` 文件未显示在 git status 中 | 检查 `.run/.gitignore`；默认忽略新生成的配置，不影响 IDE 使用 |
| 注解接口 404 | 是否执行普通 go run / test / build；是否从 main 包目录启动；是否被 Scan / build tags 排除 |
| 目录或注解大小写错误 | 使用精确名称，Windows 也不放宽 Scan 拼写 |
| internal 包错误 | main 必须按 Go 规则可导入该包，Scan 不绕过权限 |
| 新终端找不到 gbl | PATH 更新后重新打开终端/IDE，或继续使用无安装命令 |
| IDE 仍使用旧配置 | 使用 GBL 配置，VS Code 冲突时打开生成 workspace；自定义文件不会自动覆盖 |
| Debug 找不到 Delve | 用 Go 扩展安装，或配置 GBL_DLV 的真实绝对路径 |
| 参数名不可用 | 检查 strip / trimpath / overlay，保留 DWARF，不依赖部署源码后备 |
| 测试没有注解注册 | 使用 gbl test 或正确配置的 IDE adapter；非根目录 Run Test 会正常转发而不生成应用路由 |

相关文档：[注解](/docs/annotations)、[配置](/docs/configuration)、[部署](/docs/deployment)、[生命周期](/docs/lifecycle)。
