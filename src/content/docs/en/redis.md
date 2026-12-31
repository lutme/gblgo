# Redis caching

Call `GET /users/42` twice. The first request loads a name and caches it for one minute. The second reads it from Redis. The example uses a generated name in place of a database lookup and reports the source of each result.

## Add to your project

Use Go 1.27+ and [GBL CLI v0.2.1](/docs/cli). Run these commands beside your application’s `go.mod`. For a new project, [initialize the module](/docs/dependencies) first.

```bash
go get github.com/gblgo/gbl@v0.2.0
go get github.com/gblgo/contrib/cache/redis@v0.2.0
```

Start a reachable Redis instance. Import `"github.com/gblgo/contrib/cache/redis"` normally to use `redis.Get` and related functions. Enable `gbl.cache.redis.enabled`. Standalone, Sentinel and Cluster use the same package.

In an existing application merge the imports and routes into your entry package, keep one `gbl.Run()` and merge the settings under the existing `gbl` key in `application.yaml`.

## Connect to one Redis instance

Single-address setups default to `standalone`. The service below reports the source in JSON. The [official example](https://github.com/gblgo/examples/tree/main/microservices/redis) uses plain text and adds primary reads and deletion.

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

After saving the imports and configuration, tidy and verify the module, then start from the entry directory.

```bash
go mod tidy
go mod verify
gbl run .
```

Use another terminal. For an unused number, expect `origin` followed by `cache`. After one minute expect `origin` again. A cached empty string is a hit.

```bash
curl -fsS http://127.0.0.1:9823/users/42
curl -fsS http://127.0.0.1:9823/users/42
```

## Choose a deployment

Replace the `gbl.cache.redis` section above with one of these configurations and keep `gbl.server`. Use `host:port` endpoints. Sentinel and Cluster use `addrs`. Remove any `addr` and `replica-addrs` values, including environment overrides.

### Fixed primary and replicas

Configure replication on Redis first. Set `addr` to the primary and list its replicas in `replica-addrs`. Replica reads rotate through these endpoints. If roles change, update the addresses and restart.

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

### Redis Sentinel

Use Sentinel addresses in `addrs` and the monitored group in `master-name`. The client discovers the primary and replicas and follows promotions. Requests may fail briefly during failover.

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

### Redis Cluster

Supply at least one seed in `addrs`, preferably several. The application must reach the addresses advertised by the cluster. Keys route by hash slot. Cluster requires `db: 0`.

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

### Verify Redis Cluster promotion

Use `CLUSTER KEYSLOT gbl:demo:users:42` and `CLUSTER NODES` to locate the primary and replica for the [example key](https://github.com/gblgo/examples/tree/main/microservices/redis). Write the key and confirm replication before stopping the owner in a disposable [Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/).

In a six-process run with the community Windows MSYS2 build of Redis 8.12.2, slot 6145 moved from port 7001 to its replica at 7003. The application stayed up. A primary read returned `user-42`, deletion returned `1` and a subsequent primary read returned 404. Refilling succeeded and the original owner rejoined as a replica. Addresses and election time vary. Check replication before failover because recent writes can be lost.

## Replica reads and consistency

By default `read-from-replicas` is off and all commands use the primary. Enabling it sends ordinary reads to replicas when available. Writes and deletions always use the primary. Sentinel and Cluster let go-redis discover replicas and use the primary if none are available. Fixed deployments require `replica-addrs` when the option is enabled.

**Replication is asynchronous.** A replica may miss a recent write or still return a deleted value. A miss returns `redis.Nil` immediately. Use `GetPrimary` to verify a write without waiting for replication.

```go
if err := redis.Set("user:{42}:name", "Ava", time.Minute); err != nil {
    return err
}
name, err := redis.GetPrimary("user:{42}:name")
```

| API | Behavior |
| --- | --- |
| `redis.Get(key)` | Reads a string using the configured policy. On replica transport failure, tries the primary once if the request is still active. |
| `redis.GetPrimary(key)` | Reads the primary directly with the same result type as `Get`. |
| `redis.Set(key, value, ttl)` | Writes to the primary. Positive TTLs expire, zero persists, negative values are rejected. |
| `redis.Del(keys...)` | Returns the number removed. Cluster keys must share a slot, e.g. `user:{42}:name` and `user:{42}:email`. |
| `redis.PrimaryClient()` | Shared go-redis `UniversalClient` for writes, primary reads and pipelines in every mode. |
| `redis.ReadClient()` | Selects a native client for read-only calls. Native commands bypass the helper's additional transport fallback. |
| `redis.Client()` | Preserves the native `*redis.Client` return type for standalone and Sentinel. Cluster returns `redis.ErrClusterMode`. |

Helpers inherit the request context. Only `errors.Is(err, redis.Nil)` indicates a miss. For `redis.ErrUnavailable`, check the switch and when the client is accessed. Handle authentication failures, command errors and cancellation separately. Leave shared clients open for Boot.

## Connection pools and logs

| Setting | Default | Behavior |
| --- | --- | --- |
| `enabled` | `false` | Enable the adapter |
| `mode` | `standalone` | Choose `standalone`, `sentinel` or `cluster` |
| `addr` | `127.0.0.1:6379` | Standalone primary, including fixed replication |
| `username`, `password` | Empty | Data node credentials |
| `sentinel-username`, `sentinel-password` | Empty | Sentinel credentials only |
| `db` | `0` | Nonnegative logical database index |
| `pool-size`, `min-idle` | `16`, `0` | Active connection limit and minimum idle connections per pool. The latter cannot exceed the former. |
| `timeout` | `3s` | Positive timeout for dialing, reads, writes, pool waits and PING |
| `tls` | `false` | TLS 1.2 or newer with certificate verification for every contacted host, including Sentinel |

Use `GBL_CACHE_REDIS_USERNAME` and `GBL_CACHE_REDIS_PASSWORD` for data nodes. Set `GBL_CACHE_REDIS_SENTINEL_USERNAME` and `GBL_CACHE_REDIS_SENTINEL_PASSWORD` for Sentinel.

Replica reads add separate pools. Cluster maintains pools per node. Boot pings the primary or every known Cluster primary at startup and on readiness probes. Optional replicas do not block startup. Boot closes all pools on shutdown. Restart to change settings. The GBL logger handles adapter and go-redis diagnostics. Redis servers manage their own logs.

## Run the official example

In [microservices/redis](https://github.com/gblgo/examples/tree/main/microservices/redis), prepare the corresponding Redis deployment and update the addresses. Pick one startup command.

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

The first request fills a missing key for one minute. The primary read should return `user-42`. Deletion returns `1` and the last primary read returns HTTP 404. To check replica routing, wait for replication, repeat ordinary reads and compare the increase in `cmdstat_get` from `INFO commandstats` on each node.
