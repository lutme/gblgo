# Redis caching

Call `GET /users/42` twice. The first request loads a name and caches it for one minute. The second reads it from Redis. The example uses a generated name in place of a database lookup and reports the source of each result.

## Connect to one Redis instance

Start a Redis instance. In a copy of the [Redis example](https://github.com/gblgo/examples/tree/main/microservices/redis) in the [local workspace](/docs/examples), use the following `application.yaml` and `main.go`. The adapter manages one shared go-redis/v9 pool per process for a single endpoint. It does not handle Redis Cluster or Redis Sentinel failover.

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

Run `gbl run .` and use another terminal. For an unused number, expect `origin` followed by `cache`. After one minute expect `origin` again. A cached empty string is a hit.

```bash
curl -fsS http://127.0.0.1:9823/users/42
curl -fsS http://127.0.0.1:9823/users/42
```

## Configuration and pool limits

All keys are relative to `gbl.cache.redis`.

| Key | Default | Behavior |
| --- | --- | --- |
| `enabled` | `false` | Create and check the pool at startup |
| `addr` | `127.0.0.1:6379` | One `host:port` without scheme or credentials |
| `username`, `password` | Empty | Supply credentials through the environment if required |
| `db` | `0` | Nonnegative database index |
| `pool-size` | `16` | Positive pool size and active connection limit |
| `min-idle` | `0` | Minimum idle connections, at most `pool-size` |
| `timeout` | `3s` | Positive timeout for dialing, reads, writes, pool waits and PING |
| `tls` | `false` | Use TLS 1.2 or newer and verify the configured host |

Use `GBL_CACHE_REDIS_USERNAME` and `GBL_CACHE_REDIS_PASSWORD` for credentials. The shared client becomes available after a successful startup PING. Boot runs PING for health checks and closes the pool during shutdown.

## API and errors

- `redis.Get(key)` returns `(string, error)`. Only `errors.Is(err, redis.Nil)` indicates a miss.
- `redis.Set(key, value, ttl)` returns an `error`. A positive TTL sets an expiration, zero persists the value, and negative values are rejected. Encode structured values as JSON first.
- `n, err := redis.Del(keys...)` reports how many keys were removed. After committing a database update, delete the corresponding cache key so the next read can refill it.
- `client, err := redis.Client()` returns the native client for pipelines and other commands. Inspect the remaining lifetime with `client.TTL(c.Context(), key).Result()`. Leave `Close` to Boot.

The helpers use the current request context. For `redis.ErrUnavailable`, check the switch and when the client is accessed. For `redis: ping` at startup, check connectivity, credentials and TLS. The adapter disables automatic SDK retries. If a write times out, check its outcome before retrying.
