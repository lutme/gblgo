export const helloCode = `package main

import "github.com/gblgo/gbl"

func main() {
    gbl.Run()
}

// @Get("/hello")
func hello(name string) string {
    return "Hello, " + name + "!"
}`

export const installCode = `go install github.com/gblgo/cli/cmd/gbl@latest
gbl help

# Skip go mod init if the application already has go.mod.
# 已有 go.mod 的项目可跳过 go mod init。
go mod init example.com/hello
go get github.com/gblgo/gbl`

export const runCode = `gbl run

# Send the request from another terminal.
# 在另一个终端发起请求。
curl "http://localhost:9801/hello?name=Go"
# Expected response / 预期响应
# Hello, Go!`

export const exampleRunCode = `gbl run`

export const configureCode = `gbl.SetConfig(&gbl.Config{
    Port:              "8080",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})`

export const crudCode = `// @Group("/api")
package main

import (
    "net/http"
    "sort"
    "sync"

    "github.com/gblgo/gbl"
)

type Item struct {
    Id   int
    Name string
}

var (
    mu     sync.Mutex
    items  = map[int]Item{}
    nextId = 1
)

func main() {
    gbl.Run()
}

// @Get("/items")
func listItems() []Item {
    // Copy and sort under the lock to return a consistent snapshot.
    // 持锁复制并排序，让本次响应中的数据保持一致。
    mu.Lock()
    defer mu.Unlock()
    list := make([]Item, 0, len(items))
    for _, item := range items {
        list = append(list, item)
    }
    sort.Slice(list, func(i, j int) bool { return list[i].Id < list[j].Id })
    return list
}

// @Get("/items/:id")
func getItem(c *gbl.Context, id int) Item {
    mu.Lock()
    defer mu.Unlock()
    item, ok := items[id]
    if !ok {
        c.AbortWithStatusString(http.StatusNotFound, "item not found")
    }
    return item
}

// @Post("/items")
func createItem(w http.ResponseWriter, item Item) Item {
    mu.Lock()
    defer mu.Unlock()
    item.Id = nextId
    nextId++
    items[item.Id] = item
    w.WriteHeader(http.StatusCreated)
    return item
}

// @Delete("/items/:id")
func deleteItem(c *gbl.Context, w http.ResponseWriter, id int) {
    mu.Lock()
    defer mu.Unlock()
    if _, ok := items[id]; !ok {
        c.AbortWithStatusString(http.StatusNotFound, "item not found")
    }
    delete(items, id)
    w.WriteHeader(http.StatusNoContent)
}`

export const authCode = `// @Group("/api")
package main

import (
    "net/http"

    "github.com/gblgo/gbl"
)

type Order struct {
    Id     int64
    UserId int64
}

func main() {
    gbl.Use(authenticate)
    gbl.Run()
}

func authenticate(c *gbl.Context) {
    // The fixed token is for demonstration only. Verify credentials in a real app.
    // 固定令牌仅用于演示，实际应用必须验证凭据。
    if c.Header("Authorization") != "Bearer demo-token" {
        c.AbortWithStatusJSON(http.StatusUnauthorized,
            map[string]string{"error": "unauthorized"})
    }
    c.Set("uid", int64(42))
    c.Next()
}

// @Get("/orders")
func orders(c *gbl.Context) []Order {
    uid := c.Value[int64]("uid")
    return []Order{{Id: 1, UserId: uid}}
}`

export const uploadCode = `package main

import (
    "fmt"
    "mime/multipart"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    // Limit the entire request and each uploaded file separately.
    // 分别限制整个请求和每个上传文件的大小。
    gbl.SetMaxBodySize(gbl.ByteSize(16 << 20))
    gbl.SetMaxUploadFileSize(gbl.ByteSize(5 << 20))
    gbl.Run()
}

// @Post("/upload")
func upload(c *gbl.Context, avatar *multipart.FileHeader) string {
    if avatar == nil {
        c.AbortWithStatusString(http.StatusBadRequest, "avatar required")
    }
    return fmt.Sprintf("%s (%d bytes)", avatar.Filename, avatar.Size)
}

// @Post("/gallery")
func gallery(photos []*multipart.FileHeader) string {
    return fmt.Sprintf("%d files uploaded", len(photos))
}`

export const envelopeCode = `package main

import (
    "errors"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.RegisterPanicProcessor(func(err any) (any, gbl.HTTPStatus) {
        // Log the error internally and return a generic message to callers.
        // 在服务端记录错误，向调用者返回通用提示。
        gbl.Error("request failed", "error", err)
        return map[string]any{
            "code":    500,
            "message": "internal error",
        }, gbl.HTTPStatus(http.StatusInternalServerError)
    })
    gbl.Run()
}

// @Get("/boom")
func boom() string {
    panic(errors.New("internal failure"))
}

// @Get("/admin")
func admin(c *gbl.Context) string {
    if c.Header("Authorization") != "Bearer demo-token" {
        c.AbortWithStatusString(http.StatusForbidden, "forbidden")
    }
    return "admin"
}`

export const sseCode = `package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Run()
}

// @Get("/events")
func events(s gbl.SSEWriter) {
    ticker := time.NewTicker(time.Second)
    defer ticker.Stop()
    for index := 1; index <= 3; index++ {
        select {
        case <-s.Done():
            // Release the ticker when the client disconnects.
            // 客户端断开后退出循环，由 defer 释放定时器。
            return
        case <-ticker.C:
            if err := s.Send(map[string]int{"index": index}); err != nil {
                return
            }
        }
    }
}`

export const exampleRequests = {
  crud: `curl -i -X POST "http://localhost:9801/api/items" -H "Content-Type: application/json" -d '{"name":"notebook"}'
curl "http://localhost:9801/api/items"
curl -i -X DELETE "http://localhost:9801/api/items/1"`,
  auth: `curl -i "http://localhost:9801/api/orders"
curl -H "Authorization: Bearer demo-token" "http://localhost:9801/api/orders"`,
  upload: `curl -i -X POST "http://localhost:9801/upload"
curl -F "avatar=@photo.png" "http://localhost:9801/upload"`,
  envelope: `curl -i "http://localhost:9801/boom"
curl -i "http://localhost:9801/admin"`,
  sse: `curl -N "http://localhost:9801/events"`,
}

export const middlewareCode = `gbl.Use(func(c *gbl.Context) {
    // Measure elapsed time across the downstream handlers.
    // 统计下游处理函数的总耗时。
    start := time.Now()
    defer func() {
        gbl.Info("access", "method", c.Method(), "path", c.Path(),
            "status", c.StatusCode(), "size", c.Size(),
            "elapsed", time.Since(start))
    }()
    c.Next()
})`

export const bindingStages = ['request', 'binding', 'handler', 'response'] as const

export interface Scenario {
  id: 'path' | 'json' | 'query' | 'form' | 'upload' | 'returns'
  code: string
  request: string
  binding: string
  handler: string
  response: string
  // One-based handler.go line numbers for the successful path through each example.
  lines: Record<typeof bindingStages[number], number[]>
  doc: string
}

const simpleHandler = { request: [1], binding: [2], handler: [3], response: [3] }

export const scenarios: Scenario[] = [
  {
    id: 'path',
    doc: '/docs/routing',
    lines: simpleHandler,
    binding: 'id = "42"',
    handler: '"user 42"',
    code: `// @Get("/user/:id")
func user(id string) string {
    return "user " + id
}`,
    request: `GET /user/42 HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

user 42`,
  },
  {
    id: 'json',
    doc: '/docs/json-binding',
    lines: { request: [6], binding: [2, 3, 7], handler: [8, 9], response: [9] },
    binding: 'u = User{Id: 1, Name: "ada"}',
    handler: 'User{Id: 1, Name: "ADA"}',
    code: `type User struct {
    Id   int
    Name string
}

// @Post("/user")
func updateUser(u User) User {
    u.Name = strings.ToUpper(u.Name)
    return u
}`,
    request: `POST /user HTTP/1.1
Host: localhost:9801
Content-Type: application/json

{"id":1,"name":"ada"}`,
    response: `HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"Id":1,"Name":"ADA"}`,
  },
  {
    id: 'query',
    doc: '/docs/form-binding',
    lines: simpleHandler,
    binding: 'keyword = "gbl"\nlimit = 5',
    handler: '"gbl:5"',
    code: `// @Get("/search")
func search(keyword string, limit int) string {
    return fmt.Sprintf("%s:%d", keyword, limit)
}`,
    request: `GET /search?keyword=gbl&limit=5 HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

gbl:5`,
  },
  {
    id: 'form',
    doc: '/docs/form-binding',
    lines: simpleHandler,
    binding: 'name = "Ada"\ntags = []string{"go", "web"}',
    handler: '"Ada: [go web]"',
    code: `// @Post("/profile")
func profile(name string, tags []string) string {
    return fmt.Sprintf("%s: %v", name, tags)
}`,
    request: `POST /profile?name=Query&tags=ignored HTTP/1.1
Host: localhost:9801
Content-Type: application/x-www-form-urlencoded

name=Ada&tags=go&tags=web`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

Ada: [go web]`,
  },
  {
    id: 'upload',
    doc: '/docs/uploads',
    lines: { request: [1], binding: [2], handler: [3, 6], response: [6] },
    binding: 'avatar.Filename = "photo.png"\navatar.Size = 24576',
    handler: '"photo.png (24576 bytes)"',
    code: `// @Post("/upload")
func upload(c *gbl.Context, avatar *multipart.FileHeader) string {
    if avatar == nil {
        c.AbortWithStatusString(http.StatusBadRequest, "avatar required")
    }
    return fmt.Sprintf("%s (%d bytes)", avatar.Filename, avatar.Size)
}`,
    request: `POST /upload HTTP/1.1
Host: localhost:9801
Content-Type: multipart/form-data; boundary=X

--X
Content-Disposition: form-data; name="avatar"; filename="photo.png"
Content-Type: image/png

<24576 bytes>
--X--`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

photo.png (24576 bytes)`,
  },
  {
    id: 'returns',
    doc: '/docs/response-writer',
    lines: simpleHandler,
    binding: 'stats()',
    handler: 'map[string]int{"routes": 7}',
    code: `// @Get("/stats")
func stats() map[string]int {
    return map[string]int{"routes": 7}
}`,
    request: `GET /stats HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"routes":7}`,
  },
]
