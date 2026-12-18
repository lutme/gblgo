# 响应压缩

示例用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动（已 init 可用 `gbl run`）。完整程序保存为 `main.go`；片段省略 imports/main，路由函数声明在包级，普通语句放在相应函数内。非 main 包的路由函数须导出。

GBL 用 `SetCompress(level int)` 配置一次引擎级 gzip 策略。它内部加入全局路由中间件链，在 handler 产生返回值、`c.Next()` 回溯时检查并替换暂存 body。它不是供用户传给 `Use` 的独立压缩中间件，也没有分组压缩或叠加策略。

## 安装与级别

配置片段，放在 `main` 内并早于 `Run`：

```go
gbl.SetCompress(gbl.DefaultCompression)
```

不调用时没有自动 gzip。最多调用一次；第一次先占用名额再校验，非法级别也消耗名额。第二次调用、非法级别或 `Run` 被调用之后再设置都会记录错误并 panic，不会静默跳过非法配置。

| 常量 | 值 | 含义 |
|---|---|---|
| `HuffmanOnly` | -2 | 仅 Huffman 编码 |
| `DefaultCompression` | -1 | 标准库 gzip 的均衡默认级别，推荐 |
| `NoCompression` | 0 | **仍输出 gzip 格式**，仅存储，不做 deflate 压缩 |
| `BestSpeed` | 1 | 优先速度 |
| `BestCompression` | 9 | 优先压缩率，CPU 成本更高 |

-2 到 9 的所有整数都合法，2–8 也可直接使用。这些常量由 GBL 重新导出，不必额外导入 `compress/gzip`。`NoCompression` 不是关闭策略：符合其他条件时即使 gzip 更大，也保留 store-only gzip 行为。

## 真正替换 body 的条件

首先判断框架是否仍拥有自动响应；下列所有权条件不满足时，不接管响应，也不因编码协商把它改成 406：

| 条件 | 说明 |
|---|---|
| 压缩层被执行 | 请求进入相应路由的全局中间件链，且更外层没有阻止它 |
| 有正常暂存结果 | handler 产生了结果，链未终止；不是直接写出后再尝试替换 |
| 未提交、未 Hijack、非流式 | body 未写出、未 Flush，仍可安全替换表示 |
| 状态允许 body、不是 partial | 跳过无 body 状态与 206 Partial Content |
| 没有 Content-Encoding | 已编码响应不重复压缩，即使该头是其他编码或 identity |

**identity 可接受时**，还要求 body 至少 1024 字节、客户端接受 gzip、最终 Content-Type 可压缩、gzip 成功且输出严格更小；`NoCompression` 不要求更小。字节数不是字符数，MIME 使用 handler 执行后的头。小 body、不可压缩 MIME 或压缩不划算的结果通常保留 identity。

**identity 被拒绝时**，只要 gzip 可接受，就必须使用 gzip，即使 body 很小、MIME 不在可压缩列表或压后更大。identity 与 gzip 都不可接受（或必需的 gzip 生成失败）时，仍由框架拥有的自动响应变成**空 body 的 406**。

直接通过注入的 `http.ResponseWriter` 写 body、已提交的 Abort 响应、SSE / Flush、没有返回值的 handler、链中断、已编码、Hijack、partial 或无 body 响应不会被夺取所有权；不能声称所有响应都变成 406。单纯设置响应头并返回字符串不等于直接写 body。

### 支持的 Content-Type

所有 `text/*`，以及 `application/json`、`application/xml`、`application/javascript`、`application/x-javascript`、`application/xhtml+xml`、`application/rss+xml`、`application/atom+xml`、`application/svg+xml`、`image/svg+xml`。

MIME 比较忽略大小写并去除参数。identity 可接受时，空类型、JPEG/PNG、音视频、PDF、`application/octet-stream` 不做可选压缩；并非任意 `application/*+json` / `+xml` 都自动纳入。identity 被拒绝时，可接受的 gzip 不受此 MIME 列表限制。

### Accept-Encoding 协商

支持重复字段行，token 忽略大小写。q 值必须为 0–1、最多三位小数；负数、超过 1、NaN、重复 q 参数或非法格式均视为拒绝。显式 gzip / x-gzip 条目优先于通配符；任一显式拒绝会保守地拒绝 gzip。

identity 默认可接受；显式 `identity;q=0`（或非法 identity 权重）拒绝它。没有显式 identity 时，拒绝性的 `*` 也可拒绝 identity。协商不选择 br 等其他编码。

| 请求头 | 框架仍拥有自动响应时的结果 |
|---|---|
| `gzip` / `X-GZIP` | 接受 gzip；identity 仍可用，遵守可选压缩条件 |
| `*;q=0.5` | 无显式 gzip 时接受 gzip；identity 仍可用 |
| `gzip;q=0, *;q=1` | 拒绝 gzip，保留 identity |
| `*;q=0, gzip;q=1` | identity 被拒绝，强制 gzip |
| `identity;q=0, gzip;q=1` | 强制 gzip，不受大小/MIME/收益限制 |
| `identity;q=0, gzip;q=0` / `*;q=0` | 空 406 |
| `gzip;q=1, x-gzip;q=0` | 拒绝 gzip，默认保留 identity |
| `gzip;q=NaN` / `gzip;q=1.001` | 拒绝 gzip，默认保留 identity |
| 未发送该头或仅 `br` | 保留 identity，不压缩 |

## 响应头与缓存

每个**实际经过压缩层**的响应都会增加 `Vary: Accept-Encoding`，无论最后是否压缩，并保留其他 Vary token。绕过路由链或被更外层提前终止的请求不保证出现这个 Vary，例如 CORS 外层直接回答的预检和部分路由错误。

成功替换时：

- 设置 `Content-Encoding: gzip`；
- 删除绑定原始字节的长度、摘要和范围元数据，包括 Content-Length；416 的既有 Content-Range 特例保留；
- 将强 ETag 改成弱 ETag，已有弱 ETag 不再加强；
- 使用池化 writer 和缓冲减少重复分配，但不承诺整个压缩过程零分配。

## 完整可运行示例

保存为 `main.go`，在已有 GBL 依赖的模块内用 `go run github.com/gblgo/gbl/cmd/gbl run` 启动。

```go
package main

import (
    "strings"
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Use(func(c *gbl.Context) {
        start := time.Now()
        c.Next()
        gbl.Info("access", "path", c.Path(), "size", c.Size(),
            "cost", time.Since(start))
    })
    gbl.SetCompress(gbl.DefaultCompression)
    gbl.Run()
}

// @Get("/large")
func large() string { return strings.Repeat("hello gbl\n", 512) }

// @Get("/small")
func small() string { return "ok" }
```

验证命令（Windows PowerShell 使用 `curl.exe`）：

```bash
curl -i --compressed http://localhost:9801/large
curl -i --compressed http://localhost:9801/small
curl -i http://localhost:9801/large -H "Accept-Encoding: gzip;q=0, *;q=1"
curl -i --compressed http://localhost:9801/small -H "Accept-Encoding: identity;q=0, gzip;q=1"
curl -i http://localhost:9801/small -H "Accept-Encoding: identity;q=0, gzip;q=0"
```

第一条应含 gzip 编码头，curl 会自动解压展示 body；第二条不压缩但仍应有 Vary；第三条拒绝 gzip、保留 identity；第四条即使是小 body 也必须 gzip；第五条是空 406。

## 中间件顺序与运维

`SetCompress` 在调用位置追加全局中间件，仍遵循洋葱顺序。访问日志先用 `Use` 注册、再设置压缩，日志的响应阶段能看到压缩后的逻辑大小。`c.Size()` 不是网络字节统计，HEAD 的逻辑大小也不等于实际发送 body。

认证中间件如果在压缩层外提前终止，压缩层不执行；直接写出的拒绝响应本来也不做暂存替换。CORS 始终在引擎外层，不参与压缩层顺序，预检不会进入压缩。反向代理若也压缩，应明确哪一层负责，并检查缓存键和已有编码，避免把这套 API 当作流式压缩器。

相关文档：[CORS](/docs/cors)、[中间件](/docs/middleware)、[日志](/docs/logging)、[生命周期](/docs/lifecycle)、[部署](/docs/deployment)。
