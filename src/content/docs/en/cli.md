# CLI & IDE Usage

The GBL CLI prepares annotated routes and runs the Go tool. You can run, test and build an application with `go run` alone. Set up the optional launcher and editor integrations separately.

Use Go **1.27+**, a working `go` on PATH, and an application GBL module version containing `cmd/gbl`. Start with the runnable application in [Annotations](/docs/annotations).

## Before init: prepare dependencies and the main package

`init` **does not create a project, go.mod, main.go, or a main function**. Before running it, create the application module, add GBL, and write a runnable `package main` with `func main()`.

Run in a new application directory; skip the first command if go.mod already exists:

```bash
go mod init example.com/hello
go get github.com/gblgo/gbl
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

After saving the file, tidy dependencies. Run the second line if you want the global `gbl` command.

```bash
go mod tidy
go run github.com/gblgo/gbl/cmd/gbl init
```

Plain `init` installs or updates only the launcher. Run `go run github.com/gblgo/gbl/cmd/gbl init --goland` separately for GoLand. If the entry point is in `cmd/server`, run setup from that directory.

## Calling the project CLI directly

Run from the **application's main package directory**, not arbitrarily from the module root. If main is in cmd/server, enter that directory first.

| Task | Command for the user to execute |
|---|---|
| Start | `go run github.com/gblgo/gbl/cmd/gbl run` |
| Test | `go run github.com/gblgo/gbl/cmd/gbl test ./...` |
| Test coverage | `go run github.com/gblgo/gbl/cmd/gbl test -coverprofile=coverage.out ./...` |
| Instrumented build | `go run github.com/gblgo/gbl/cmd/gbl build -cover -o app .` |
| Build | `go run github.com/gblgo/gbl/cmd/gbl build -o app .` |
| Help | `go run github.com/gblgo/gbl/cmd/gbl help` |
| Install or update the launcher | `go run github.com/gblgo/gbl/cmd/gbl init` |
| Configure GoLand only | `go run github.com/gblgo/gbl/cmd/gbl init --goland` |
| Configure VS Code without the GBL extension | `go run github.com/gblgo/gbl/cmd/gbl init --vscode` |

run / test / build / help need no init, install no shortcut, do not change PATH, and write no IDE configuration. The Go tool still uses its normal dependency downloads/build cache; generated CLI inputs use external temporary directories.

No arguments, `help`, `-h`, and `--help` show usage. There is no gbl debug, hot-reload, Swagger-generation, or automatic-watch command.

### Generated table and standalone binaries

The CLI generates `RegisterRoutes([]Route{...})` with method, path, handler, and parameter names. Source outside the checkout participates through an overlay. This is only a generated protocol, not a manual API workflow. `Run()` needs the table even without routes. Plain `go run .` lacks it and fails at startup; plain `go build` / `go test` do not scan annotations.

```bash
go run github.com/gblgo/gbl/cmd/gbl build -trimpath -ldflags="-s -w" -o app .
```

Trimpath and symbol/DWARF stripping are supported. The binary needs no source, CLI, or DWARF, with no runtime source fallback or PC checks. Run `./app`, or use `app.exe` on Windows. Debuggers may need debug information for their own operation, not framework binding. See [Deployment](/docs/deployment).

## run: separate build flags from application arguments

run always builds and runs the current main package. Leading flags go to Go's build. The first positional argument begins application arguments; `.` or `--` can separate them. **Everything after `gbl run .` is an application argument, not a package target.**

```bash
go run github.com/gblgo/gbl/cmd/gbl run -tags=demo -ldflags="-s -w" . -port 8080
go run github.com/gblgo/gbl/cmd/gbl run . -port 8080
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

These examples use the optional shortcut. Without setup, replace gbl with `go run github.com/gblgo/gbl/cmd/gbl`.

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

Generate a test profile with `gbl test -coverprofile=coverage.out ./...`, then use `go tool cover -func=coverage.out`. The shortcut needs optional init; the full CLI command also works directly.

Binary coverage in Bash; create the directory first:

```bash
go run github.com/gblgo/gbl/cmd/gbl build -cover -o app .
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

## Launcher and editor setup

Choose the setup you need. Only `init` and `init --vscode` may update the user PATH. `init --goland` writes only to `.run/`. GoLand calls the project CLI through `go run`, so the global launcher is optional. The GBL VS Code extension manages the launcher on demand and needs no `init --vscode` step.

```bash
# Install or update only the per-user launcher
go run github.com/gblgo/gbl/cmd/gbl init

# Generate only the GoLand project configurations
go run github.com/gblgo/gbl/cmd/gbl init --goland

# Set up VS Code with the launcher and debug/test adapters
go run github.com/gblgo/gbl/cmd/gbl init --vscode
```

| Side effect | Scope and protection |
|---|---|
| gbl shortcut | Shared per-user launcher; prefers a suitable Go bin already on PATH, otherwise home .gbl/bin |
| PATH, if needed | Windows changes only HKCU user Path, preserving variable references; no machine PATH writes. Unix appends guarded entries to supported shell configuration |
| GoLand files | Application .run/GBL.run.xml and .run/GBL_Test.run.xml; new configurations also get local ignore rules if the directory has no .gitignore |
| VS Code files | Application .vscode/settings.json / launch.json, or a separate GBL.code-workspace |
| VS Code adapters | gbl-go / gbl-dlv under home .gbl/vscode/bin, with .exe on Windows; they do not impersonate system go / dlv |
| Generated inputs | External temporary directories or home .gbl/overlays cache, without application Go-file edits |

After a PATH change, open a new terminal and restart an IDE hosting it if needed. Automatic Unix PATH setup supports bash / zsh / fish / common sh variants and errors on unknown shells rather than modifying arbitrary profiles. Keep using no-install commands if persistent setup is unwanted.

Existing launchers are checked through embedded build information. Unrelated same-name commands, non-regular files, and incompatible launcher protocols are not overwritten. Compatible launchers are reused rather than replaced per project. Every shortcut invocation resolves **the current project's GBL module version and replace directives** through go run, rather than locking all projects to one global release.

**Migrating scripts**　If your previous `gbl init` set up both the launcher and GoLand, run `gbl init` followed by `gbl init --goland`. Use only the latter for project configuration alone. Choose one editor per invocation. Route changes require only a new run.

## GoLand: GBL and GBL Test

1. Run `go run github.com/gblgo/gbl/cmd/gbl init --goland` from the main package directory, or `gbl init --goland` if the launcher is installed. Open that directory as the GoLand project.
2. Select **GBL** for Run / Debug and **GBL Test** for testing.
3. A before-launch task refreshes the overlay using the project's CLI version. The IDE then builds/launches the application directly, not the CLI generator.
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
3. F5 selects **GBL** or **GBL Test**. The Go extension's **Run Test** / **Debug Test** actions also use adapters, preserving selectors and JSON output.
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
| `no Go files in ...` | Create a Go file containing package main and func main(), then run init from that directory; init does not generate application source |
| `run init in the application's main package` | The current directory is a library package; enter the application entry directory |
| `cannot find module providing package .../cmd/gbl` with `-mod=readonly` | Check that the selected GBL version contains cmd/gbl and review dependencies and replacements; do not blindly disable readonly |
| .run files absent from git status | Check .run/.gitignore; generated configurations are ignored by default without affecting IDE use |
| Missing generated table or unselected route | Plain go run . fails without the table; use CLI and check main directory, Scan, and build tags |
| Directory/annotation case error | Exact spelling, even on Windows |
| Internal-package error | Main must be allowed to import it under Go rules; Scan cannot bypass this |
| gbl not found | Reopen terminal/IDE after PATH setup, or use no-install commands |
| IDE uses old configuration | Select GBL; open the generated VS Code workspace on conflict; custom files are not automatically replaced |
| Delve missing | Install through the extension or set GBL_DLV to its real absolute path |
| Parameter names unavailable | Name required business/file arguments instead of `_`; regenerate with CLI or IDE preparation |
| Tests lack annotation registration | Use gbl test or correctly configured IDE adapters; non-root Run Test forwards normally without generating application routes |

Related: [Annotations](/docs/annotations), [Configuration](/docs/configuration), [Deployment](/docs/deployment), and [Lifecycle](/docs/lifecycle).
