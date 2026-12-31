# Redis 缓存

连续请求两次 `GET /users/42`。第一次从业务数据源读取并缓存一分钟，第二次直接读缓存。下面的示例用固定名称模拟业务数据源，通过 `source` 字段区分两次读取。

## 在自己的项目中接入

使用 Go 1.27+ 和 [GBL CLI v0.2.1](/docs/cli)。在应用的 `go.mod` 所在目录执行以下命令。新项目先按[项目依赖指南](/docs/dependencies)初始化模块。

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/cache/redis@v0.2.0
```

先准备可连接的 Redis。普通导入 `"github.com/gblgo/contrib/cache/redis"` 后即可调用 `redis.Get` 等函数。开启 `gbl.cache.redis.enabled`。单机、哨兵和集群使用同一个包。

已有服务把导入和路由合并到现有代码，保留一个 `gbl.Run()`。配置合并到工作目录 `application.yaml` 已有的 `gbl` 下。

## 接入单个 Redis 实例

单地址默认使用 `standalone`。下面的独立服务在 JSON 中返回数据来源。[官方示例](https://github.com/gblgo/examples/tree/main/microservices/redis)使用纯文本响应，另有强制读主和删除接口。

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

保存导入和配置后，在模块目录整理并校验依赖，最后在入口目录启动。

```bash
go mod tidy
go mod verify
gbl run .
```

在另一个终端执行以下命令。选择未使用的编号，预期依次得到 `origin`、`cache`。等待一分钟后再请求，预期重新出现 `origin`。缓存中的空字符串也是命中。

```bash
curl -fsS http://127.0.0.1:9823/users/42
curl -fsS http://127.0.0.1:9823/users/42
```

## 切换部署方式

使用以下任意一份配置替换上例的 `gbl.cache.redis` 部分，保留 `gbl.server`。所有地址采用 `host:port` 格式。哨兵和集群使用 `addrs`，请移除原有的 `addr`、`replica-addrs` 及对应环境变量。

### 固定主从

在 Redis 侧先配置好复制关系。`addr` 指向主节点，`replica-addrs` 列出副本。开启读写分离后，每次读取轮询这些地址。角色发生变化时需要手动修改配置并重启。

```yaml
gbl:
  cache:
    redis:
      enabled: true
      mode: standalone
      addr: 127.0.0.1:6379
      replica-addrs:
        - 127.0.0.1:6380
        - 127.0.0.1:6381
      read-from-replicas: true
```

### Redis Sentinel 哨兵

`addrs` 填哨兵地址，`master-name` 必须与哨兵监控的组名相同。客户端从哨兵发现主从节点，切主后自动跟随。切换期间可能出现短暂的请求错误。

```yaml
gbl:
  cache:
    redis:
      enabled: true
      mode: sentinel
      master-name: mymaster
      addrs:
        - 127.0.0.1:26379
        - 127.0.0.1:26380
        - 127.0.0.1:26381
      read-from-replicas: true
```

### Redis Cluster 集群

`addrs` 至少指定一个种子节点，建议列出多个。应用需要能访问集群公布的地址。客户端按键所在的哈希槽路由，集群模式限定 `db: 0`。

```yaml
gbl:
  cache:
    redis:
      enabled: true
      mode: cluster
      addrs:
        - 127.0.0.1:7000
        - 127.0.0.1:7001
        - 127.0.0.1:7002
      read-from-replicas: true
```

### 验证 Redis Cluster 自动切主

用 `CLUSTER KEYSLOT gbl:demo:users:42` 和 `CLUSTER NODES` 找到[示例键](https://github.com/gblgo/examples/tree/main/microservices/redis)所属的主节点和副本。在隔离的 [Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/) 中写入并确认已复制后，再停止持有该槽的主节点。

本次使用 Redis 8.12.2 的 Windows MSYS2 社区构建版。三主三从实测，槽 6145 从 7001 转到其副本 7003。应用未重启，强制读主返回 `user-42`，删除返回 `1`，再次读主返回 404。重新回填成功，旧主恢复后作为副本加入。节点分配和选举时间以现场为准，故障前尚未复制的写入可能丢失。

## 读写分离与一致性

`read-from-replicas` 默认关闭，读写都走主节点。开启后普通读优先走副本，写入和删除始终走主节点。哨兵和集群由 go-redis 选择可用副本，没有可用副本时可读主节点。固定主从开启此选项时必须提供 `replica-addrs`。

**副本复制存在延迟。** 刚写入的值可能尚未出现在副本上，刚删除的值也可能短暂可见。未命中会直接返回 `redis.Nil`。需要立即确认写入结果时用 `GetPrimary`。

```go
if err := redis.Set("user:{42}:name", "Ava", time.Minute); err != nil {
    return err
}
name, err := redis.GetPrimary("user:{42}:name")
```

| API | 行为 |
| --- | --- |
| `redis.Get(key)` | 按策略读字符串。副本连接出现网络错误且请求仍有效时，回主节点再读一次。 |
| `redis.GetPrimary(key)` | 强制读主，返回值与 `Get` 相同。 |
| `redis.Set(key, value, ttl)` | 写入主节点。正数设置过期时间，零永久保存，负数报错。 |
| `redis.Del(keys...)` | 返回删除的键数。集群多键须在同一槽，例如 `user:{42}:name` 和 `user:{42}:email`。 |
| `redis.PrimaryClient()` | 获取跨模式的 go-redis `UniversalClient`，用于写入、主库读取和流水线。 |
| `redis.ReadClient()` | 选择一个原生客户端，仅用于读取。直接调用不经过 `Get` 的额外回退逻辑。 |
| `redis.Client()` | 保留单机和哨兵的原生 `*redis.Client` 返回类型。集群返回 `redis.ErrClusterMode`。 |

快捷方法继承请求上下文。仅用 `errors.Is(err, redis.Nil)` 判断未命中。遇到 `redis.ErrUnavailable` 请检查开关和调用时机。认证失败、命令错误、请求取消均不能当作缓存未命中处理。不要关闭共享客户端。

## 连接池与日志

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 启用适配器 |
| `mode` | `standalone` | 支持 `standalone`、`sentinel`、`cluster` |
| `addr` | `127.0.0.1:6379` | 单机或固定主从的主节点 |
| `username`、`password` | 空 | 数据节点凭据 |
| `sentinel-username`、`sentinel-password` | 空 | 仅用于哨兵认证 |
| `db` | `0` | 非负逻辑库编号 |
| `pool-size`、`min-idle` | `16`、`0` | 每个连接池的活动连接上限和最小空闲数，后者不能超过前者 |
| `timeout` | `3s` | 建连、读写、等待连接和 PING 的超时，必须为正 |
| `tls` | `false` | 最低 TLS 1.2，逐个验证所连接节点的证书，含哨兵 |

数据节点使用 `GBL_CACHE_REDIS_USERNAME`、`GBL_CACHE_REDIS_PASSWORD` 注入凭据。哨兵使用 `GBL_CACHE_REDIS_SENTINEL_USERNAME`、`GBL_CACHE_REDIS_SENTINEL_PASSWORD`。

读写分离会增加独立连接池，集群按节点建池。Boot 启动和就绪检查会 PING 主节点，集群检查所有已知主节点。副本不阻塞启动。Boot 停机时关闭所有池，修改配置后重启生效。适配器和 go-redis 诊断走 GBL 日志，Redis 服务端日志由服务端管理。

## 运行官方示例

进入 [microservices/redis](https://github.com/gblgo/examples/tree/main/microservices/redis)，准备对应的 Redis 环境，修改地址后任选一条启动命令。

```bash
gbl run .
gbl run . --gbl.profiles.active=replica
gbl run . --gbl.profiles.active=sentinel
gbl run . --gbl.profiles.active=cluster
```

```bash
curl -i http://127.0.0.1:9823/users/42
curl -i http://127.0.0.1:9823/users/42/primary
curl -i -X DELETE http://127.0.0.1:9823/users/42
curl -i http://127.0.0.1:9823/users/42/primary
```

普通查询会在未命中时回填一分钟。第二次请求读主节点，应得到 `user-42`。删除返回 `1`，最后读主返回 404。验证读写分离时，等待数据同步后重复普通查询，比较各节点 `INFO commandstats` 的 `cmdstat_get` 增量。
