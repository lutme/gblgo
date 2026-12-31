# CLI & IDE Usage

The standalone GBL CLI scans active source files and supplies a generated route table to Go with a build overlay. The application module needs only `github.com/gblgo/gbl`. Deployed binaries run without the CLI.

Adding an integration to an existing service? See [Add dependencies to a project](/docs/dependencies) for install commands, Go imports and YAML switches.

## Install the CLI

Check that `go version` reports **Go 1.27 or later**. Install the CLI to run and build projects. Each application's `go.mod` manages its framework and plugin dependencies.

### First installation

Run these commands from any directory. This version supports `@Consumer` with [Contrib RocketMQ](/docs/rocketmq) and the original Cloud Alibaba adapter.

```bash
go version
go install github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

On Windows amd64, expect `gbl version v0.2.1 windows/amd64`. Other platforms report their own OS and architecture. Manual installation and `gbl init` leave PATH unchanged.

### Update an existing gbl or gbl.exe

Stop active `gbl run` sessions and IDE debug tasks. Keep `GOBIN` and `GOPATH` unchanged and repeat the installation command to replace the existing executable. No uninstall is required. To track the latest stable release, run these commands.

```bash
go install github.com/gblgo/cli/cmd/gbl@latest
gbl -v
```

If the version stays unchanged or an old binary lacks `-v`, use PowerShell to identify the executable in use.

```powershell
where.exe gbl
go env GOBIN GOPATH
go version -m (Get-Command gbl.exe).Source
```

Read the line containing `mod github.com/gblgo/cli`. If multiple copies exist, put the new installation directory ahead of the old one on PATH and reopen the terminal. Check any **GBL executable** override in GoLand as well.

### Stalled downloads or proxy 404 errors

Stop a stalled command with Ctrl+C. Run `go env GOPROXY GOSUMDB` to check the current settings. If the proxy temporarily fails to serve or verify a public module, try the following in a fresh PowerShell session. The proxy change lasts for this session, and `-x` shows request progress.

```powershell
$env:GOPROXY = 'https://proxy.golang.org|https://goproxy.cn'
go install -x github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

On Linux and macOS, apply the proxy setting to a single command.

```bash
GOPROXY='https://proxy.golang.org|https://goproxy.cn' go install -x github.com/gblgo/cli/cmd/gbl@v0.2.1
gbl -v
```

Go may receive individual 404 responses while locating the module. Check the final command result. The pipe allows Go to try the next proxy on a request error. Keep checksum verification enabled. If Go reports a `checksum mismatch`, investigate the module source and version. Follow your organization's proxy rules for private modules. See the [Go module proxy protocol](https://go.dev/ref/mod#goproxy-protocol).

### If your terminal cannot find gbl

If a plugin cannot update PATH, it reports the problem and keeps using the CLI by absolute path. Run `go env GOBIN GOPATH` to locate the installation. Use `GOBIN` if the first line has a value. Otherwise use the `bin` directory under the first `GOPATH` entry.

- **Windows** — Add the actual directory (typically `%USERPROFILE%\go\bin`) to your user Path under Environment Variables. Open a new terminal and run `where.exe gbl`.
- **Linux / macOS** — For the default directory, add `export PATH="$PATH:$HOME/go/bin"` to `~/.bashrc` or `~/.zshrc`. Substitute your actual directory if customized. Start a new shell and run `type -a gbl`.

If you had an older launcher, check that the new CLI directory comes first. To leave PATH unchanged, run this from the application's main package.

```bash
go run github.com/gblgo/cli/cmd/gbl@v0.2.1 run
```

### Install through a plugin

When you open a trusted GBL project, the GoLand and VS Code plugins reuse an existing CLI or run `go install` if it is missing. The first time a plugin verifies either an existing or a newly installed CLI, it automatically adds the directory containing `gbl` to your user PATH if needed.

- **Windows** — The plugin updates only your user Path and preserves existing entries and variable references.
- **Linux / macOS** — The plugin updates your Bash, Zsh or Fish configuration, or the login profile for a sh-compatible shell.

Restart your terminal and run `gbl -v`. For integrated terminals, restart the IDE.

GoLand keeps a manually pinned executable local to the project and leaves PATH unchanged for that override.

After upgrading an IDE plugin, check the CLI version separately with `gbl -v`. See [GoLand and VS Code setup](/docs/ide).

## Prepare the application

A basic web application only needs the core. See the [module installation table](/docs/microservices#published-versions-and-installation-commands) for database, microservice and plugin packages.

Run these commands in a new application directory. Skip the first one if you already have `go.mod`.

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl@v0.2.0
```

Next, create main.go:

```go
package main

import "github.com/gblgo/gbl"

// @Get("/hello")
func hello() string { return "hello, gbl" }

func main() {
    gbl.Run()
}
```

Run `go mod tidy` after saving. Use `gbl init` only for editor setup. It does not create application source.

## Run, test and build

Run from the **application's main package directory**, not arbitrarily from the module root. If main is in cmd/server, enter that directory first.

| Task | Command for the user to execute |
|---|---|
| Start | `gbl run` |
| Test | `gbl test ./...` |
| Test coverage | `gbl test -coverprofile=coverage.out ./...` |
| Instrumented build | `gbl build -cover -o app .` |
| Build | `gbl build -o app .` |
| Help | `gbl help` |
| Show the installed CLI version and platform | `gbl -v` |
| Show editor setup options | `gbl init` |
| Configure GoLand only | `gbl init --goland` |
| Configure VS Code without the GBL extension | `gbl init --vscode` |

The CLI checks annotation syntax, placement, handler visibility and basic path format. It rejects multiple return values and variadic handlers. Before listening, `gbl.Run()` checks complete paths, dynamic parameters, route conflicts, handler types and binding. Building or running tests that never call `Run()` can miss a route conflict.

No arguments, `help`, `-h`, and `--help` show usage. There is no gbl debug, hot-reload, Swagger-generation, or automatic-watch command.

### Generated table and standalone binaries

The CLI generates `RegisterRoutes([]Route{...})` with method, path, handler, and parameter names. Source outside the checkout participates through an overlay. This is only a generated protocol, not a manual API workflow. `Run()` needs the table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not scan annotations.

```bash
gbl build -trimpath -ldflags="-s -w" -o app .
```

Trimpath and symbol/DWARF stripping are supported. The binary needs no source, CLI, or DWARF, with no runtime source fallback or PC checks. Run `./app`, or use `app.exe` on Windows. Debuggers may need debug information for their own operation, not framework binding. See [Deployment](/docs/deployment).

## run: separate build flags from application arguments

run always builds and runs the current main package. Leading flags go to Go's build. The first positional argument begins application arguments; `.` or `--` can separate them. **Everything after `gbl run .` is an application argument, not a package target.**

```bash
gbl run -tags=demo -ldflags="-s -w" . -port 8080
gbl run . -port 8080
```

`-port` is a flag **your application must define**, not an automatic CLI/GBL port option. Without a separator it may be interpreted as a Go flag. PowerShell can consume `--`; prefer `.` across platforms.

### Complete application: parse -port yourself

Save as main.go in a module depending on GBL, then use the second command above:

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

Verify with `curl http://localhost:8080/health`, or `curl.exe` in Windows PowerShell. The application sets its port through code configuration.

run positional arguments are not arbitrary Go package targets. `gbl run ./other` does not select another application: enter its main package directory first. Do not use `gbl run main.go` for named-file builds.

## test / build: use package targets

```bash
gbl test -run "^TestHealth$" -count=1 .
gbl test -race -tags=demo ./...
gbl test -coverprofile=coverage.out ./...
gbl test -json ./...
gbl build -trimpath -ldflags="-s -w" -o app .
```

- Use `.`, `./...`, or suitable package import paths. Named .go files omit overlay-added registrations and are unsupported.
- Generated registration is injected only into the **current main package**, including an empty table when there are no routes. Other targets do not change the application's entry directory.
- test uses virtual `_test.go` registration, outside production profiles. Actual production source stays covered; test annotations do not declare application routes.
- Instrumented build/run uses covertool to exclude generated registration while retaining an existing `-toolexec` wrapper and application instrumentation.
- The Go tool owns test results and JSON output. Diagnostics go to stderr, and failures return nonzero rather than fabricated success.
- Arguments after `-args` / `--args` / `--` belong to the test program and are not parsed as CLI build flags.

Named-file diagnostics explicitly request a package target:

```text
named Go file "main.go" would omit generated routes; use a package target such as . or ./...
```

### Coverage

Run `gbl test -coverprofile=coverage.out ./...` and inspect the profile with `go tool cover -func=coverage.out`.

Binary coverage in Bash; create the directory first:

```bash
gbl build -cover -o app .
mkdir -p coverage-data
GOCOVERDIR="$PWD/coverage-data" ./app
```

Exercise endpoints, then stop gracefully with Ctrl+C or `Shutdown`, not a forced kill. After exit:

```bash
go tool covdata textfmt -i=coverage-data -o=coverage.out
go tool cover -func=coverage.out
```

`gbl run -cover` also excludes generated registration. On Windows use `app.exe` and set `GOCOVERDIR` with your shell's syntax; the directory must already exist.

### Flags and source selection

| Setting | Behavior |
|---|---|
| `-tags`, `-mod`, `-modfile`, `-compiler` | Forwarded to discovery go list and the final Go command |
| `-race`, `-msan`, `-asan` | Source-selection boolean flags also considered during discovery |
| `-o`, `-ldflags`, `-gcflags`, test filters | Final Go command flags, not scan targets |
| Unknown flags | Generally forwarded for Go to validate; arbitrary unknown value-taking syntax is not guaranteed to be understood |
| Command-line `-overlay` / `-C` | Rejected; run from the application directory without a custom overlay |
| Nonempty GOFLAGS overlay | Rejected in the generated-route workflow to avoid inconsistent inputs |
| Other inherited GOFLAGS | Applied by Go; CLI inspects overlay/coverage-related settings |

Prefer `-name=value`, or provide complete values for known value-taking flags. Do not place application flags in the build-flag region. The CLI is not a proxy for arbitrary Go subcommands.

## Optional editor setup

For plugin workflows see [application.yaml completion and multi-service debugging](/docs/ide). For interactive API documentation the [Swagger UI adapter](/docs/swagger) generates the document at application startup.

The GBL plugins for GoLand and VS Code work without `gbl init`. Restart your terminal or IDE if the plugin updates PATH.

Without a plugin, choose one command in the application directory containing `func main()`.

```bash
gbl init --vscode
gbl init --goland
```

Plain `gbl init` prints usage. Rerun the application after route changes.

| Side effect | Scope and protection |
|---|---|
| GoLand files | Application .run/GBL.run.xml and .run/GBL_Test.run.xml; new configurations also get local ignore rules if the directory has no .gitignore |
| VS Code files | Application .vscode/settings.json / launch.json, or a separate GBL.code-workspace |
| VS Code adapters | gbl-go / gbl-dlv under home .gbl/vscode/bin, with .exe on Windows; they do not impersonate system go / dlv |
| Generated inputs | External temporary directories or home .gbl/overlays cache, without application Go-file edits |

After a CLI upgrade, rerun `gbl init --vscode` to refresh the adapter copies. Custom configurations are preserved.

## GoLand run and test configurations

1. Run `gbl init --goland` from the main package directory. Open that directory as the GoLand project.
2. For a project named `goDemo`, select **gbl Run goDemo** to run or debug and **gbl Test goDemo** to test. Older CLI versions use **GBL** and **GBL Test**.
3. The Go before-launch task invokes `go run github.com/gblgo/cli/cmd/gbl@latest` with `prepare` or `prepare-test` to refresh the overlay. Resolving `@latest` needs access to a module source. The IDE then builds and debugs the application.
4. Run and Test use separate manifests and request one active launch per configuration to avoid fixed-manifest overlap.

### Why is there a .gitignore inside .run?

The CLI deliberately generates this Git ignore file; it is not an initialization failure. When both GoLand configurations are new and .run has no existing .gitignore, it writes:

```gitignore
/.gitignore
/GBL.run.xml
/GBL_Test.run.xml
```

These rules apply only inside .run, ignoring the file itself and the two generated run/test configurations. **They do not ignore the whole project or affect GoLand Run and Debug.** Ignore rules do not untrack files already tracked by Git.

Keeping the defaults is fine: each developer runs `init --goland` in their own application directory. Generated overlay cache paths depend on the local project path, so do not assume the configuration is portable across machines. If you want to commit it for the team, review portability and remove the relevant ignore rules; root or global Git ignore rules may still apply.

The CLI does not overwrite an existing .gitignore or hide configurations that predate initialization during an upgrade.

Customized .run files are preserved. Only exact supported previous generated content is upgraded. If `init --goland` reports a custom-file conflict, retain the file and migrate manually instead of expecting automatic merging.

The prepare task uses its inherited build environment. If IDE Go tool arguments add source-selection flags, ensure discovery uses the same settings; IDE-only arguments are not automatically forwarded to the no-argument prepare task.

## VS Code: F5, Run Test, and Debug Test

1. Run init --vscode once from the main package directory and install/enable the Go extension.
2. With new configuration, open the application folder. Existing settings/launch are preserved through a separate `.vscode/GBL.code-workspace`: **open that workspace** to enable its configuration.
3. For a project named `goDemo`, select **gbl Run goDemo**, **gbl Debug goDemo** or **gbl Test goDemo** in Run and Debug. The Go extension’s **Run Test** and **Debug Test** actions also use adapters, preserving selectors and JSON output.
4. Debugging needs real Delve. init does not install it: use the extension's tool installer, or execute `go install github.com/go-delve/delve/cmd/dlv@latest` yourself.

| Adapter | Behavior |
|---|---|
| gbl-go | Generates test routes only when the working directory and GBL_TEST_ROOT identify the same directory; other Go commands and non-root tests forward unchanged |
| gbl-dlv | Prepares debug overlays only for DAP starts with GBL_DEBUG_ROUTES=1; attach, version queries, and unmarked sessions forward to real Delve |

Delve is found on PATH or in Go installation bin directories. `GBL_DLV` can specify its **absolute path**, but must not point to the adapter itself. This is process environment, not a gbl CLI flag. The adapter scopes GOFLAGS to the Delve child, without changing go env or the parent IDE.

Default debugging does not promise to synchronize arbitrary custom Delve buildFlags / IDE build tags. If customization changes active source, align generation and debugger build environments. Debug information needed by the debugger is separate from framework binding; do not replace refresh with a fixed overlay.

Existing JSONC comments, trailing commas, and customized content are not rewritten. A modified fallback workspace is also protected. Upgrades apply only to recognized previous generated content.

## Overlays do not pollute source, but do create build inputs

CLI run / test / build use isolated temporary directories outside the checkout, cleaned after the Go command finishes. IDE preparation retains immutable generated sources under the user home at `~/.gbl/overlays/<checkout-hash>/`. The checkout path determines the hash; application, test, and debug manifests are separate, and new preparation does not rewrite published source.

Virtual filenames are typically `zz_gbl_routes.go` and `zz_gbl_routes_test.go`. They are **not written into your application directory**; conflicts cause errors. Do not create them yourself or treat manifests as portable source.

### Retention and safe cleanup

Persistent caches have **no automatic GC**: native Go/IDE/debug readers do not register their lifetime, so an older manifest's source may still be in use. Before manual deletion, stop **all Go builds, IDE launches, and debug sessions for this checkout**, then remove only its checkout-hash directory. Do not clear another checkout or delete while any reader is active.

The next `prepare` / `prepare-test`, debug preparation (including IDE pre-launch), or initialized IDE launch recreates needed inputs. `init --goland` or `init --vscode` can restore generated IDE integration, but **does not itself populate the route cache**. Find the manifest path in GoLand generated configurations or `gbl debug-flags` output.

## Troubleshooting

| Symptom | Check |
|---|---|
| `export handler forwardId so main can reference it` | This check covers subpackage routes, `@BeforeRequest` and `@Consumer`. Rename the hook to `ForwardId` and keep it a package function. See [annotation export rules](/docs/annotations) |
| `export client variable users so main can bind it` | Use `var Users userClient` in the subpackage and update callers. The interface name can stay private |
| `@Client requires explicit methods accessible from main` | Declare each method explicitly. Avoid interface embedding. Rename a subpackage method such as `getUser` to `GetUser` |
| `export type user so main can reference it` | Check client parameter and return types. Export the subpackage type as `User` and update references including `*User` and `[]User` |
| `has multiple target variables` or `declare one uninitialized variable` | Declare exactly one uninitialized package variable explicitly typed as the `@Client` interface in the same file. See the [subpackage example](/docs/microservices) |
| `no Go files in ...` | Create a Go file containing package main and func main(), then run init from that directory; init does not generate application source |
| `run init in the application's main package` | The current directory is a library package; enter the application entry directory |
| CLI installation fails | Check `go version`, module proxy access and permissions on the installation directory |
| .run files absent from git status | Check .run/.gitignore; generated configurations are ignored by default without affecting IDE use |
| Missing generated table or route | Run the GBL CLI from the entry package. Check the subpackage location, module boundary and build tags |
| Incorrect annotation case | Use the spelling in the diagnostic, such as `@Get` |
| Internal package skipped | Check whether Go allows the entry package to import it |
| Terminal cannot find gbl | Open a trusted GBL project and wait for the automatic check. Restart the terminal or IDE after a PATH update. If needed, check `go env GOBIN GOPATH` and PATH |
| IDE uses old configuration | Select GBL; open the generated VS Code workspace on conflict; custom files are not automatically replaced |
| Delve missing | Install through the extension or set GBL_DLV to its real absolute path |
| Parameter names unavailable | Name required business/file arguments instead of `_`; regenerate with CLI or IDE preparation |
| Tests lack annotation registration | Use gbl test or correctly configured IDE adapters; non-root Run Test forwards normally without generating application routes |

Related: [Annotations](/docs/annotations), [Configuration](/docs/configuration), [Deployment](/docs/deployment), and [Lifecycle](/docs/lifecycle).

## Seata TCC registration

Use `// @TCC("inventory.reserve")` on a non-generic struct implementing `Prepare`, `Commit` and `Rollback`. The CLI generates `seata.RegisterTCC`. Call `seata.Try` within a global transaction. See [TCC examples](/docs/seata).

## Microservice annotation completion

In the updated GoLand and VS Code plugins, type `// @` above an interface to choose `@Client` or `@Mapper`. Inside a client, `@Delete` takes an HTTP path. Inside a mapper, it takes SQL. Existing arguments are preserved.

Package functions support `@BeforeRequest`, `@Consumer`, `@Async`, `@Worker`, `@Transactional` and `@GlobalTransactional`. Insert a template with `gblClient`, `gblMapper`, `gblConsumer`, `gblTransactional` or `gblGlobalTransactional`, then adjust imports and types. The matching CLI generates proxies when building or preparing a debug session.

Use `@Async` on a custom task submitter and `@Worker` on a long-lived worker loop. See [async tasks and request context](/docs/async) for automatic propagation, task isolation and a runnable example.

Route handlers support `@Operation`, `@Description`, `@Tag`, `@Param`, `@Response` and `@Hidden`. Struct fields accept `doc` and `example` tags directly. See [Swagger UI and OpenAPI](/docs/swagger).
