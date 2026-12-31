# CLI 与 IDE 使用

GBL CLI 是独立的开发工具。它扫描活动源码中的注解，生成路由注册表，通过 overlay 交给 Go 工具构建。应用模块引入 `github.com/gblgo/gbl` 即可，部署时无需 CLI。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

## 安装独立 CLI

先确认 `go version` 显示 Go **1.27 或更高版本**。安装 CLI 后，用它运行和构建项目。应用使用的框架和插件由项目的 `go.mod` 管理。

### 首次安装

在任意目录执行以下命令。这个版本支持 [Contrib RocketMQ](/docs/rocketmq) 的 `@Consumer`，也兼容原 Cloud Alibaba 适配器。

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

Windows amd64 上应看到 `gbl version v0.2.1 windows/amd64`。其他系统的末尾会显示各自的平台和架构。手动安装和 `gbl init` 都不会修改 PATH。

### 更新已有的 gbl 或 gbl.exe

关闭正在运行的 `gbl run` 和 IDE 调试任务。保持 `GOBIN` 和 `GOPATH` 不变，重新执行上面的 `go install` 即可替换原来的可执行文件，无需先卸载。要跟随最新正式版，执行以下命令。

```bash
go install github.com/gblgo/cli/cmd/gbl@latest
gbl -v
```

如果安装成功后仍显示旧版本，或旧版不支持 `-v`，在 PowerShell 检查实际命中的文件。

```powershell
where.exe gbl
go env GOBIN GOPATH
go version -m (Get-Command gbl.exe).Source
```

查看 `mod github.com/gblgo/cli` 所在行。若有多个 `gbl.exe`，将本次安装目录移到 PATH 中旧目录之前，再重开终端。GoLand 若指定了 **GBL executable**，也要确认它指向新版文件。

### 下载停滞或代理返回 404

先用 Ctrl+C 停止卡住的命令。运行 `go env GOPROXY GOSUMDB` 查看当前设置。若当前代理暂时无法下载或校验公开模块，可在新的 PowerShell 窗口临时切换代理，并用 `-x` 查看请求进度。

```powershell
$env:GOPROXY = 'https://proxy.golang.org|https://goproxy.cn'
go install -x github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

Linux 和 macOS 可只为本次命令指定代理。

```bash
GOPROXY='https://proxy.golang.org|https://goproxy.cn' go install -x github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

单次请求出现 404 时，Go 可能还在查找模块路径。以命令的最终结果为准。竖线允许 Go 在代理请求失败后尝试下一个代理。保留校验和验证，遇到 `checksum mismatch` 时先核对模块来源与版本。使用企业模块源的项目请遵循组织的代理设置。详见 [Go 模块代理规则](https://go.dev/ref/mod#goproxy-protocol)。

### 终端找不到 gbl

如果插件无法写入用户配置，它会提示你手动设置 PATH，仍可通过绝对路径运行 CLI。执行 `go env GOBIN GOPATH` 查看安装目录。第一行有值时使用 `GOBIN`，否则使用 `GOPATH` 中第一个目录下的 `bin`。

- **Windows**　在环境变量设置中，将实际安装目录添加到用户 Path，默认通常是 `%USERPROFILE%\go\bin`。重新打开终端后执行 `where.exe gbl`。
- **Linux / macOS**　使用默认目录时，在 `~/.bashrc` 或 `~/.zshrc` 中加入 `export PATH="$PATH:$HOME/go/bin"`，重新打开终端后执行 `type -a gbl`。自定义目录时替换成实际路径。

如果以前装过旧启动器，确认新 CLI 的目录排在前面。也可以直接从应用 main 包目录运行以下命令，保持 PATH 不变。

```bash
go run github.com/gblgo/cli/cmd/gbl@v0.2.1 run
```

### 通过插件安装

打开受信任的 GBL 项目时，GoLand 和 VS Code 插件会优先复用已有 CLI，缺失时执行 `go install`。无论是已有还是新装的 CLI，插件首次验证通过后都会检查 PATH。如果缺少实际安装目录，插件会自动追加到当前用户的 PATH，无需手动执行命令。

- **Windows**　插件只更新当前用户的 Path，保留已有条目和环境变量引用。
- **Linux / macOS**　插件根据当前 Shell 更新 Bash、Zsh、Fish 的用户配置或 sh 系列的登录配置。

重启终端后运行 `gbl -v` 验证。使用 IDE 内置终端时，请重启 IDE。

在 GoLand 中为项目单独指定的可执行文件只供该项目使用，插件不会将其目录写入用户 PATH。

升级 IDE 插件后，仍建议用 `gbl -v` 检查 CLI 版本。安装入口见 [GoLand 和 VS Code](/docs/ide)。

## 准备应用模块

普通 Web 应用只需核心。要接入数据库、微服务或插件，可以查阅[各模块版本与安装命令](/docs/microservices#已发布版本与安装命令)。

在新的应用目录中执行下列命令。已有 `go.mod` 时跳过第一条。

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl@v0.2.0
```

然后创建 `main.go`：

```go
package main

import "github.com/gblgo/gbl"

// @Get("/hello")
func hello() string { return "hello, gbl" }

func main() {
    gbl.Run()
}
```

保存后运行 `go mod tidy` 整理依赖。`gbl init` 只用于 IDE 配置，不创建应用源码。

## 运行、测试与构建

所有命令从**应用 main 包目录**执行，而不是随便从模块根目录执行；若 main 在 `cmd/server`，先进入那个目录。

| 任务 | 用户自行执行的命令 |
|---|---|
| 启动 | `gbl run` |
| 测试 | `gbl test ./...` |
| 测试覆盖率 | `gbl test -coverprofile=coverage.out ./...` |
| 覆盖率构建 | `gbl build -cover -o app .` |
| 构建 | `gbl build -o app .` |
| 帮助 | `gbl help` |
| 查看已安装的 CLI 版本和运行平台 | `gbl -v` |
| 查看 IDE 初始化用法 | `gbl init` |
| 只配置 GoLand | `gbl init --goland` |
| 配置 VS Code（未使用 GBL 插件） | `gbl init --vscode` |

CLI 检查注解格式、声明位置、函数可见性和路径基本格式，并拒绝多返回值或可变参数的处理器。`gbl.Run()` 在监听端口前校验完整路径、动态参数、路由冲突、处理器类型及参数绑定。只构建程序或运行未调用 `Run()` 的测试，都可能无法发现路由冲突。

无参数、`help`、`-h`、`--help` 显示帮助。没有 `gbl debug`、热更新、Swagger 生成或自动 watch 命令。

### 生成表与独立二进制

CLI 生成 `RegisterRoutes([]Route{...})`，包含 method、path、handler 和参数名；生成源码在 checkout 外，通过 overlay 参与构建。这仅是生成协议，不是手动 API 流程。`Run()` 即使没有路由也必须有生成表；普通 `go run .` 缺少表会启动失败，普通 `go build` / `go test` 不扫描注解。

```bash
gbl build -trimpath -ldflags="-s -w" -o app .
```

支持 trimpath 与符号/DWARF 剥除，最终二进制无需源码、CLI 或 DWARF，没有运行期源码后备或 PC 校验。直接运行 `./app`；Windows 改为 `app.exe`。调试器自身可能需要调试信息，这不是框架绑定要求。详见[部署](/docs/deployment)。

## run：构建 flags 与应用参数分开

run 固定构建并运行当前 main 包。开头的 flags 传给 Go 构建；第一个非 flag 位置参数开始转为应用参数，`.` 或 `--` 可作为分隔。**`gbl run .` 后的全部参数都是应用 args，不是包目标。**

```bash
gbl run -tags=demo -ldflags="-s -w" . -port 8080
gbl run . -port 8080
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

验证 `curl http://localhost:8080/health`；Windows PowerShell 用 `curl.exe`。端口由应用的代码配置设置。

run 的位置参数不是任意 Go 包目标：不要写 `gbl run ./other` 期待启动另一应用，应先切换到那份应用的 main 包目录。也不要用 `gbl run main.go` 命名文件构建。

## test / build：使用包目标

```bash
gbl test -run "^TestHealth$" -count=1 .
gbl test -race -tags=demo ./...
gbl test -coverprofile=coverage.out ./...
gbl test -json ./...
gbl build -trimpath -ldflags="-s -w" -o app .
```

- 使用 `.`, `./...` 或合适的包 import path。命名 `.go` 文件会遗漏 overlay 新增的注册文件，因此不受支持。
- 生成注册只注入**当前 main 包**；即使没有 route 也生成表。传其他包目标不会改变应用入口。
- test 使用虚拟 `_test.go` 注册文件，不进入生产 profile；应用真实生产源码参与覆盖率，测试文件注解不声明应用路由。
- instrumented build/run 用 covertool 排除生成注册并保留已有 `-toolexec` wrapper，应用 instrumentation 保持不变。
- 测试结果与 `-json` 输出由 Go 工具提供，诊断使用 stderr；失败返回非零状态，不伪造通过结果。
- `-args` / `--args` / `--` 后属于测试程序参数，不参与 CLI 的构建 flag 解析。

命名文件诊断明确要求包目标：

```text
named Go file "main.go" would omit generated routes; use a package target such as . or ./...
```

### 覆盖率

执行 `gbl test -coverprofile=coverage.out ./...` 生成测试覆盖率文件，再执行 `go tool cover -func=coverage.out` 查看结果。

二进制覆盖率示例（Bash；先创建存在的目录）：

```bash
gbl build -cover -o app .
mkdir -p coverage-data
GOCOVERDIR="$PWD/coverage-data" ./app
```

请求接口后 Ctrl+C 或 `Shutdown` 优雅停止，不要强杀。进程退出后：

```bash
go tool covdata textfmt -i=coverage-data -o=coverage.out
go tool cover -func=coverage.out
```

`gbl run -cover` 同样排除生成注册。Windows 改用 `app.exe` 并按 shell 语法设置 `GOCOVERDIR`；该变量必须指向已存在的目录。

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

## 可选的 IDE 配置

使用插件时，参见 [application.yaml 补全与多服务调试](/docs/ide)。需要交互式接口文档时，由 [Swagger UI 适配器](/docs/swagger)在服务启动时生成文档。

使用 GoLand 或 VS Code 的 GBL 插件时，无需运行 `gbl init`。如果插件更新了 PATH，请重启终端或 IDE。

如果不使用插件，在包含 `func main()` 的应用目录选择一条命令。

```bash
gbl init --vscode
gbl init --goland
```

`gbl init` 不带参数只显示用法。修改路由后重新启动应用即可。

| 副作用 | 范围与保护 |
|---|---|
| GoLand 文件 | 应用 `.run/GBL.run.xml` 和 `.run/GBL_Test.run.xml`；首次新建配置且该目录没有 `.gitignore` 时，还会生成局部忽略规则 |
| VS Code 文件 | 应用 `.vscode/settings.json` / `launch.json`，或独立 GBL.code-workspace |
| VS Code adapters | 用户 `.gbl/vscode/bin` 下 gbl-go / gbl-dlv；Windows 带 .exe，不冒充系统 go / dlv |
| 生成输入 | 项目外临时目录或用户 `.gbl/overlays` 缓存，不改应用 Go 文件 |

CLI 更新后，再运行一次 `gbl init --vscode` 可刷新适配器副本。已有自定义配置会受到保护。

## GoLand 运行和测试配置

1. 在 main 包目录执行 `gbl init --goland`，在 GoLand 中打开该目录。
2. 以 `goDemo` 为例，选择 **gbl Run goDemo** 运行或调试，选择 **gbl Test goDemo** 运行测试。旧版 CLI 生成的配置可能显示为 **GBL** 和 **GBL Test**。
3. 启动前的 Go 任务通过 `go run github.com/gblgo/cli/cmd/gbl@latest` 执行 `prepare` 或 `prepare-test`，刷新 overlay。解析 `@latest` 需要能访问模块源。IDE 随后构建并调试业务应用。
4. Run 与 Test 使用不同 manifest，配置要求各自单实例启动，避免固定 manifest 相互覆盖。

### 为什么 .run 里还有 .gitignore？

这是 CLI 主动生成的 Git 忽略文件，不是初始化失败。两份 GoLand 配置都是新建、且 `.run` 中还没有 `.gitignore` 时，工具写入：

```gitignore
/.gitignore
/GBL.run.xml
/GBL_Test.run.xml
```

这些规则只在 `.run` 目录生效：忽略该文件自身，以及本次生成的两份运行/测试配置；**不会忽略整个项目，也不影响 GoLand 的运行和调试**。规则不会取消 Git 对已经跟踪文件的跟踪。

默认保持原样即可，每个开发者在自己的应用目录执行 `init --goland`。生成配置里的 overlay 缓存路径与本机项目路径相关，不应未经检查直接当作跨机器通用配置共享。若确实需要提交给团队，先检查配置的可移植性，再移除相应忽略规则；根目录或全局 Git 忽略规则仍可能生效。

CLI 不会覆盖已有 `.gitignore`，也不会为了升级配置去隐藏初始化前已经存在的配置文件。

现有自定义 `.run` 配置不会被覆盖；只有完全匹配受支持旧版生成内容的配置才升级。若已自定义而 `init --goland` 报冲突，保留自定义文件并人工迁移，不要期待自动合并。

启动前 prepare 使用其继承的构建环境；如果在 IDE 的 Go tool arguments 里新增影响源码选择的 flags，应确保发现阶段使用同样设置，不能假设 IDE 独有参数会自动传给无参数 prepare。

## VS Code：F5、Run Test 与 Debug Test

1. 在 main 包目录执行一次 `init --vscode`，并安装/启用 Go 扩展。
2. 新配置可直接打开应用目录；若已有 settings/launch，工具保持原文件，生成 `.vscode/GBL.code-workspace`，**打开该 workspace** 才启用新配置。
3. 以 `goDemo` 为例，在运行和调试菜单中选择 **gbl Run goDemo**、**gbl Debug goDemo** 或 **gbl Test goDemo**。Go 扩展的 **Run Test** 和 **Debug Test** 也使用 adapter，保留测试选择器和 JSON 输出。
4. 调试需要真实 Delve，init 不安装 Delve；可由 Go 扩展安装，或用户自己执行 `go install github.com/go-delve/delve/cmd/dlv@latest`。

| adapter | 工作方式 |
|---|---|
| gbl-go | 只在工作目录与 `GBL_TEST_ROOT` 指向同一目录时为 go test 生成注册；其他 Go 命令和非根目录测试原样转发 |
| gbl-dlv | 仅在 DAP 启动且 `GBL_DEBUG_ROUTES=1` 时准备 debug overlay；attach、版本查询与无标记会话转给真实 Delve |

Delve 可从 PATH、Go 安装 bin 目录找到；也可通过 `GBL_DLV` 指定**绝对路径**，不能指向 adapter 自身。这是进程环境配置，不是 gbl CLI flag。adapter 只给本次 Delve 子进程设置 GOFLAGS，不修改 go env 或父 IDE 的环境。

默认 debug 配置不承诺自动同步任意自定义 Delve buildFlags / IDE build tags。若自定义改变活动源码，应使生成阶段与 debugger 的 Go 构建环境一致。调试器自身需要的调试信息与框架绑定无关；不要用固定 overlay 替代刷新流程。

现有 JSONC 注释、尾随逗号和自定义内容不被自动重写；已有 fallback workspace 也若被修改，会拒绝覆盖。只对匹配的旧生成内容做明确升级。

## overlay 不污染项目，但会产生构建输入

CLI run / test / build 的生成文件与 manifest 使用独立的 checkout 外临时目录，Go 命令完成后清理。IDE 准备则保留不可变生成源码于用户 home 的 `~/.gbl/overlays/<checkout-hash>/`，按 checkout 路径确定 hash，分离 application、test、debug manifest；不同准备不会改写已经发布的源码。

虚拟文件通常名为 `zz_gbl_routes.go`，测试使用 `zz_gbl_routes_test.go`，**不会真实写入应用目录**；冲突文件会报错。不要自己创建或把 manifest 当作可移植源码提交。

### 缓存保留与安全清理

持久缓存**没有自动 GC**：原生 Go/IDE/debug 读者不会登记生命周期，旧 manifest 的源码仍可能被使用。手工删除前必须先停止**这个 checkout 的全部 Go 构建、IDE 启动与 debug 会话**，然后只删除本 checkout-hash 目录；不要清别的 checkout，也不要在任何读者运行中删除。

下一次 `prepare` / `prepare-test`、debug 准备（含 IDE pre-launch）或已初始化的 IDE launch 会重建需要的输入。`init --goland` 或 `init --vscode` 可恢复生成的 IDE 集成，**但本身不填充路由缓存**。manifest 路径可在 GoLand 生成配置或 `gbl debug-flags` 输出中找到。

## 常见排查

| 现象 | 检查 |
|---|---|
| `export handler forwardId so main can reference it` | 子包里的路由、`@BeforeRequest` 和 `@Consumer` 都会触发此检查。将示例钩子改为 `ForwardId`，保留包级函数形式。见[注解与导出规则](/docs/annotations) |
| `export client variable users so main can bind it` | 将子包里的接收变量改为 `var Users userClient`，同步更新使用处。接口名可以小写 |
| `@Client requires explicit methods accessible from main` | 逐个声明接口方法，避免嵌入接口。将子包里的 `getUser` 改为 `GetUser` |
| `export type user so main can reference it` | 检查客户端方法的参数与返回类型，把子包中声明的 `user` 改为 `User`，并同步修改 `*User`、`[]User` 等引用 |
| `has multiple target variables` 或 `declare one uninitialized variable` | 每个 `@Client` 接口都要在同一文件中声明且只声明一个显式指定接口类型、未初始化的包级接收变量。见[子包示例](/docs/microservices) |
| `no Go files in ...` | 先创建包含 `package main` 和 `func main()` 的 Go 文件，并从入口所在目录执行 init；init 不生成应用源码 |
| `run init in the application's main package` | 当前目录是库包而不是 main 包；进入应用入口目录 |
| 安装 CLI 失败 | 检查 `go version`、模块代理和安装目录权限。应用模块只需依赖框架 |
| `.run` 文件未显示在 git status 中 | 检查 `.run/.gitignore`；默认忽略新生成的配置，不影响 IDE 使用 |
| 缺少生成表或路由未发现 | 从启动器所在的 main 包运行 GBL CLI，检查子包位置、模块边界和构建标签 |
| 注解大小写错误 | 按提示使用准确的注解名称，例如 `@Get` |
| internal 包未参与扫描 | 检查入口包能否按 Go 规则导入该包 |
| 终端找不到 gbl | 打开受信任的 GBL 项目，等插件完成检查。更新 PATH 后重启终端或 IDE，仍有问题时检查 `go env GOBIN GOPATH` 和 PATH |
| IDE 仍使用旧配置 | 使用 GBL 配置，VS Code 冲突时打开生成 workspace；自定义文件不会自动覆盖 |
| Debug 找不到 Delve | 用 Go 扩展安装，或配置 GBL_DLV 的真实绝对路径 |
| 参数名不可用 | 给需要名字的业务/文件参数命名，不使用 `_`；用 CLI 或 IDE 准备流程重建表 |
| 测试没有注解注册 | 使用 gbl test 或正确配置的 IDE adapter；非根目录 Run Test 会正常转发而不生成应用路由 |

相关文档：[注解](/docs/annotations)、[配置](/docs/configuration)、[部署](/docs/deployment)、[生命周期](/docs/lifecycle)。

## Seata TCC 注册

在非泛型结构体上使用 `// @TCC("inventory.reserve")`，由 CLI 生成 `seata.RegisterTCC` 调用。结构体实现 `Prepare`、`Commit` 和 `Rollback`。在全局事务中调用 `seata.Try`。见 [TCC 示例](/docs/seata)。

## 微服务注解补全

新版 GoLand 与 VS Code 插件在 Go 行注释中识别 `// @`。接口声明上方可选 `@Client` 和 `@Mapper`。同样是 `@Delete`，在客户端接口内补全 HTTP 路径，在 Mapper 内补全 SQL。已有参数会保留。

普通函数支持 `@BeforeRequest`、`@Consumer`、`@Async`、`@Worker`、`@Transactional` 和 `@GlobalTransactional`。使用 `gblClient`、`gblMapper`、`gblConsumer`、`gblTransactional` 或 `gblGlobalTransactional` 插入模板，再按项目修改类型和导入。代理仍由配套 CLI 在构建或调试准备期间生成。

自定义队列使用 `@Async` 标记任务提交入口、`@Worker` 标记常驻消费函数。参见[异步任务与请求上下文](/docs/async)，包含自动识别范围、上下文隔离和可运行示例。

在路由函数上可选用 `@Operation`、`@Description`、`@Tag`、`@Param`、`@Response` 和 `@Hidden`。结构体字段可直接使用 `doc` 和 `example` 标签。详见 [Swagger UI 与 OpenAPI](/docs/swagger)。
