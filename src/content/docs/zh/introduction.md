# 简介

**GBL 是一个注解驱动、函数导向的 Go HTTP 框架。** 核心只依赖 Go 标准库。

在普通的 Go 包级函数上方写下 `@Get("/hello")`，就能声明请求方法和路径。GBL CLI 在构建时扫描这些注解，生成路由注册表。

业务逻辑写在函数里。GBL 根据函数签名绑定请求参数，再根据返回值的类型将响应写成文本或 JSON。

本文档对应当前框架源码，要求 **Go 1.27 或更高版本**。不要把旧版本中的 `Configure`、`Compress`、`Context.Request`、`Abort()` 或 `Aborted()` 用法照搬到当前应用；当前入口和迁移差异见 [API 总览](/docs/api-reference)。

已有项目要接入组件？参阅[在项目中添加依赖](/docs/dependencies)，查找安装命令、Go 导入和对应的 YAML 开关。

## 第一个服务

```go
package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/hello")
func hello(name string) string {
    return "Hello, " + name + "!"
}
```

启动后访问 `http://localhost:9801/hello?name=Ada`，响应为 `Hello, Ada!`。`name` 从同名 query 参数获取，返回的 `string` 使用 `text/plain; charset=utf-8`。完整安装步骤见[快速上手](/docs/getting-started)。

把程序保存为 `main.go`，从 main 包目录执行：

```bash
gbl run
```

CLI 生成包含 method、path、handler 和参数名的 `RegisterRoutes([]Route{...})`，通过构建 overlay 注入，生成源码留在 checkout 外。这是生成协议，不是手动注册 API。`Run()` 即使没有路由也要求生成表；普通 `go run .` 缺少该表会启动失败，普通 `go build` / `go test` 也不发现注解。

## 签名如何成为 API

GBL 区分框架协作者与业务参数：

| 参数 | 来源 |
| --- | --- |
| `*gbl.Context` | 请求访问器、中间件数据与响应观察 |
| `http.ResponseWriter` 或兼容接口 | 受框架管理的响应写入器 |
| `gbl.SSEWriter` | GET 路由上的事件流 |
| 四种 `multipart.FileHeader` 形态 | 同名 multipart 文件字段 |
| 业务参数 | 路径、query、表单或 JSON，按方法、类型与名字绑定 |

`*http.Request` **不支持注入**；读取请求头、body、取消信号等应使用 Context 的访问器。路由注解只能附着到普通、非泛型包级函数，不接受 `main`、`init`、方法或匿名函数；非 main 包的 handler 必须导出。签名最多一个返回值，不支持变参。

```go
// @Get("/users/:id")
func user(id int, verbose bool) string {
    return fmt.Sprintf("id=%d verbose=%v", id, verbose)
}
```

上面是函数片段，需要导入 `fmt`。请求 `/users/42?verbose=true` 中，`id` 来自路径，`verbose` 来自 query。完整类型规则见[Handler 与参数装配](/docs/handlers)。

### 唯一注册流程：注解与 CLI

路由使用 `@Get`、`@Post`、`@Put`、`@Patch`、`@Delete`、`@Head`、`@Options` 声明，不存在手动动词注册流程。`main()` 保留 `gbl.Run()` 与普通代码配置；全局中间件和异常处理器仍使用 `gbl.Use` / `gbl.RegisterPanicProcessor` 注入。

CLI 在构建期发现注解，最终二进制不需要源码、CLI 或 DWARF。详见[注解路由与扫描](/docs/annotations)与[CLI 与 IDE 集成](/docs/cli)。

## 功能地图

| 主题 | 当前能力 | 详细说明 |
| --- | --- | --- |
| 路由 | GET、HEAD、POST、PUT、PATCH、DELETE、OPTIONS；单段动态参数；静态优先；HEAD 与 OPTIONS 兜底 | [路由](/docs/routing) |
| 分组 | `@Group` 包级路径前缀，不继承到子包，不含分组中间件 | [路由分组](/docs/groups) |
| JSON | 单业务参数消费整个 body；多业务参数按顶层成员拆分；精确字段匹配；路径覆盖 | [JSON 参数绑定](/docs/json-binding) |
| 表单 | query、urlencoded、multipart；标量与重复值；结构体字段绑定 | [Query 与表单绑定](/docs/form-binding) |
| 中间件 | `Next()` 请求/响应阶段；显式拒绝展开调用链 | [中间件](/docs/middleware) |
| Context | 请求访问器、`Get[T]` / `Value[T]`、结果与大小观察 | [Context 详解](/docs/context) |
| 响应 | 自动文本/JSON；显式状态码；按真实底层能力暴露 Flush、Hijack、Push | [ResponseWriter 进阶](/docs/response-writer) |
| 校验与错误 | `Validatable`；客户端安全的错误消息；自定义 panic 处理器 | [参数校验](/docs/validation)、[错误与 panic](/docs/errors) |
| SSE | 自动响应头、Flush、心跳、单帧写超时、取消与回调 | [SSE 实时流](/docs/sse) |
| 上传 | 总 body、文件内存阈值、单文件上限；请求结束清理临时文件 | [文件上传](/docs/uploads) |
| 日志 | `Logger`、`Print`、`Info` / `Warn` / `Error`、自定义后端 | [日志](/docs/logging) |
| 配置 | `SetConfig` 完整快照、TLS 与服务超时 | [配置](/docs/configuration) |
| CORS 与压缩 | `SetCorsConfig` 外层策略、`SetCompress` 全局 gzip 策略 | [跨域 CORS](/docs/cors)、[响应压缩](/docs/compression) |
| 生命周期 | 单次 `Run()`、信号停机、`Shutdown(ctx)`、取消 SSE 与清理 Hijack 连接 | [服务生命周期](/docs/lifecycle) |

## 使用前要知道的边界

1. **只有一个公开引擎。** 全部包级 API 操作同一实例；没有公开的 `New`、重置或多引擎构造器。分组不是新引擎。
2. **先组装，再启动。** 路由、中间件和设置必须在 `Run()` 首次认领引擎之前完成；运行中不能新增或替换。
3. **部分设置只能调用一次。** `SetConfig`、`SetLogger`、`SetCorsConfig`、`SetCompress` 和三个大小设置器不能反复覆盖；请集中配置。
4. **名字是精确契约。** 路径、query、form 与自动 JSON 结构体绑定都不能依赖大小写模糊匹配。普通导出字段默认即可绑定，不需要 `json` 标签；标签仅用于按需自定义名称或选项。
5. **按形参名绑定使用生成表。** CLI 把参数名编译进二进制，不读取运行期源码或 DWARF；支持 `-trimpath -ldflags="-s -w"`。见[部署与构建](/docs/deployment)。
6. **请求对象有生命周期。** Context、响应写入器与上传资源不能在请求结束后继续使用；不要在异步任务中保存 Context。
7. **按需引入组件。** [GORM](/docs/database)、[Swagger UI](/docs/swagger)、[JWT 和 Casbin](/docs/security)、[对象存储](/docs/storage)与 [Zap 日志](/docs/zap)由独立模块提供。核心不包含会话存储、模板系统、目录静态托管注册 API 或热重载器。

## 接下来读什么

需要配置应用或编写组件时，从 [GBL Boot](/docs/boot) 开始。服务发现与治理见[微服务](/docs/services)，数据库和开发工具见[插件生态](/docs/plugins)。

从[官方示例](/docs/examples)挑选可运行项目，或使用 [GoLand 与 VS Code](/docs/ide) 调试两个服务。

- 从零建立可运行应用：[快速上手](/docs/getting-started)。
- 理解唯一的路由声明流程：[注解路由与扫描](/docs/annotations)。
- 准确理解参数来源：[Handler 与参数装配](/docs/handlers)。
- 查默认值、完整签名和旧 API 替代关系：[API 总览](/docs/api-reference)。

## 开源协议

GBL 使用 MIT 协议，版权属于 lutme。源码仓库：[github.com/gblgo/gbl](https://github.com/gblgo/gbl)。
