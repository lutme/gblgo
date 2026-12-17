# 简介

**GBL**（Grand Blue Lore，伟大蓝色真理）是只依赖 Go 标准库的 Web 框架。应用使用包级函数注册路由，框架根据处理函数的签名绑定请求参数，并把返回值写成文本或 JSON。

本文档对应当前框架源码，要求 **Go 1.27 或更高版本**。不要把旧版本中的 `Configure`、`Compress`、`Context.Request`、`Abort()` 或 `Aborted()` 用法照搬到当前应用；当前入口和迁移差异见 [API 总览](/docs/api-reference)。

## 第一个服务

```go
package main

import "github.com/gblgo/gbl"

func hello(name string) string {
    return "Hello, " + name + "!"
}

func main() {
    gbl.Get("/hello", hello)
    gbl.Run()
}
```

启动后访问 `http://localhost:9801/hello?name=Ada`，响应为 `Hello, Ada!`。`name` 从同名 query 参数获取，返回的 `string` 使用 `text/plain; charset=utf-8`。完整安装步骤见[快速上手](/docs/getting-started)。

注册调用先排队，路径、签名和冲突检查在 `Run()` 组装路由时执行；不是调用 `Get` 就立刻开始监听。

## 签名如何成为 API

GBL 区分框架协作者与业务参数：

| 参数 | 来源 |
| --- | --- |
| `*gbl.Context` | 请求访问器、中间件数据与响应观察 |
| `http.ResponseWriter` 或兼容接口 | 受框架管理的响应写入器 |
| `gbl.SSEWriter` | GET 路由上的事件流 |
| 四种 `multipart.FileHeader` 形态 | 同名 multipart 文件字段 |
| 业务参数 | 路径、query、表单或 JSON，按方法、类型与名字绑定 |

`*http.Request` **不支持注入**；读取请求头、body、取消信号等应使用 Context 的访问器。处理函数不是任意签名：仅支持可识别的普通函数或注册调用链内定义的函数字面量，最多一个返回值，不支持变参、方法值、方法表达式和泛型实例化。

```go
// GET /users/42?verbose=true
// id 来自路径，verbose 来自 query。
gbl.Get("/users/:id", func(id int, verbose bool) string {
    return fmt.Sprintf("id=%d verbose=%v", id, verbose)
})
```

上面是注册片段，需要在应用中导入 `fmt`。完整类型与身份规则见[Handler 与参数装配](/docs/handlers)。

### 两种注册方式

- **手动注册**：在 `main()`、`init()` 或业务初始化函数里调用 `gbl.Get` 等方法，然后使用普通 Go 命令运行。
- **注解注册**：在普通函数上方写 `// @Get("/hello")`，由 GBL CLI 扫描并通过临时构建 overlay 注册。普通 `go run` / `go build` / `go test` 不会自动识别注解。

二者可以混用，但不能对同一动词注册结构等价的路径。注解没有运行时扫描文件的要求，构建完成后可以单独部署二进制。详见[注解路由与扫描](/docs/annotations)与[CLI 与 IDE 集成](/docs/cli)。

## 功能地图

| 主题 | 当前能力 | 详细说明 |
| --- | --- | --- |
| 路由 | GET、HEAD、POST、PUT、PATCH、DELETE、OPTIONS；单段动态参数；静态优先；HEAD 与 OPTIONS 兜底 | [路由](/docs/routing) |
| 分组 | 路径前缀、按分组对象隔离的中间件、链式注册 | [路由分组](/docs/groups) |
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
5. **按形参名绑定需要元数据。** 优先读取二进制 DWARF；受限制的本地 `go run` / `go test` 可使用源码后备。生产按名绑定应保留 DWARF，`-trimpath` 本身不会剥除它。见[部署与构建](/docs/deployment)。
6. **请求对象有生命周期。** Context、响应写入器与上传资源不能在请求结束后继续使用；不要在异步任务中保存 Context。
7. **不是全套应用平台。** 当前不提供 ORM、会话存储、模板系统、Swagger 生成器、目录静态托管注册 API 或热重载器；这些是应用或其它工具的职责。

## 接下来读什么

- 从零建立可运行应用：[快速上手](/docs/getting-started)。
- 不想手动逐条注册：[注解路由与扫描](/docs/annotations)。
- 准确理解参数来源：[Handler 与参数装配](/docs/handlers)。
- 查默认值、完整签名和旧 API 替代关系：[API 总览](/docs/api-reference)。

## 开源协议

GBL 使用 MIT 协议，版权属于 lutme。源码仓库：[github.com/gblgo/gbl](https://github.com/gblgo/gbl)。
