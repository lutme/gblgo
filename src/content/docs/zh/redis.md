# Redis 单机缓存

连续请求两次 `GET /users/42`。第一次从业务数据源读取并缓存一分钟，第二次直接读缓存。下面的示例用固定名称模拟业务数据源，通过 `source` 字段区分两次读取。

## 接入单个 Redis 实例

准备一个可用的 Redis 实例。在[配套工作区](/docs/examples)的 [Redis 示例](https://github.com/gblgo/examples/tree/main/microservices/redis)目录中使用以下 `application.yaml` 和 `main.go`。适配器管理一个进程共享的 go-redis/v9 连接池，支持单个地址。集群和 Redis Sentinel 故障转移不在该适配器的支持范围内。

```yaml
gbl:
  server:
    port: 9823
  cache:
    redis:
      enabled: true
      addr: 127.0.0.1:6379
      db: 0
      pool-size: 16
      min-idle: 1
      timeout: 3s
      tls: false
```

```go
package main

import (
    "errors"
    "strconv"
    "time"

    "github.com/gblgo/contrib/cache/redis"
    "github.com/gblgo/gbl"
)

type Result struct {
    Name   string `json:"name"`
    Source string `json:"source"`
}

// @Get("/users/{id}")
func user(c *gbl.Context, id int64) Result {
    number := strconv.FormatInt(id, 10)
    key := "guide:users:" + number
    name, err := redis.Get(key)
    if err == nil {
        return Result{Name: name, Source: "cache"}
    }
    if !errors.Is(err, redis.Nil) {
        c.AbortWithStatusString(503, "cache unavailable")
        return Result{}
    }
    name = "user-" + number
    if err := redis.Set(key, name, time.Minute); err != nil {
        c.AbortWithStatusString(503, "cache unavailable")
        return Result{}
    }
    return Result{Name: name, Source: "origin"}
}

func main() { gbl.Run() }
```

运行 `gbl run .`，在另一个终端执行以下命令。选择未使用的编号，预期依次得到 `origin`、`cache`。等待一分钟后再请求，预期重新出现 `origin`。缓存中的空字符串也是命中。

```bash
curl -fsS http://127.0.0.1:9823/users/42
curl -fsS http://127.0.0.1:9823/users/42
```

## 配置与连接池

所有键都位于 `gbl.cache.redis` 下。

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 启动时创建并检查连接池 |
| `addr` | `127.0.0.1:6379` | 单个 `host:port`，不带协议或凭据 |
| `username`, `password` | 空 | 需要认证时通过环境变量注入 |
| `db` | `0` | 非负逻辑库编号 |
| `pool-size` | `16` | 正整数，同时限制活动连接数 |
| `min-idle` | `0` | 最小空闲数，不能超过 `pool-size` |
| `timeout` | `3s` | 建连、读、写、等待连接和 PING 的超时，必须为正 |
| `tls` | `false` | 启用后最低 TLS 1.2，使用地址中的主机名验证证书 |

凭据可通过 `GBL_CACHE_REDIS_USERNAME` 和 `GBL_CACHE_REDIS_PASSWORD` 提供。首次 PING 成功后才能获取共享客户端。Boot 用 PING 做健康检查，停机时统一关闭连接池。

## API 与错误处理

- `redis.Get(key)` 返回 `(string, error)`。只有 `errors.Is(err, redis.Nil)` 才表示未命中。
- `redis.Set(key, value, ttl)` 返回 `error`。正数指定有效期，零表示持久保存，负数会被拒绝。复杂对象可先编码成 JSON。
- `n, err := redis.Del(keys...)` 返回实际删除的键数。数据库更新成功后可删除对应缓存键，供下一次读取回填。
- `client, err := redis.Client()` 返回原生客户端，可用 `client.TTL(c.Context(), key).Result()` 查看剩余时间，也可执行流水线命令。由 Boot 负责 `Close`。

快捷方法使用当前请求上下文。遇到 `redis.ErrUnavailable`，检查组件开关和调用时机。若启动时出现 `redis: ping`，先确认地址、认证和 TLS。适配器关闭了 SDK 自动重试，写入超时时应先核实状态再决定是否重试。
