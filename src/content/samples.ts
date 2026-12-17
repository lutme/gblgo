export const helloCode = `package main

import "github.com/gblgo/gbl"

func hello(name string) string {
    return "Hello, " + name + "!"
}

func main() {
    gbl.Get("/hello", hello)
    gbl.Run()
}`

export const annotatedHelloCode = `package main

import "github.com/gblgo/gbl"

// @Get("/hello")
func hello(name string) string {
    return "Hello, " + name + "!"
}

func main() {
    gbl.Run()
}`

export const installCode = `# Skip go mod init if the application already has go.mod.
go mod init example.com/hello
go get github.com/gblgo/gbl`

export const runCode = `go run .

# In another terminal:
curl "http://localhost:9801/hello?name=Go"
# Hello, Go!`

export const annotatedRunCode = `go run github.com/gblgo/gbl/cmd/gbl run -ldflags="-s=false -w=false"

# In another terminal:
curl "http://localhost:9801/hello?name=Go"
# Hello, Go!`

export const configureCode = `gbl.SetConfig(&gbl.Config{
    Port:              "8080",
    ReadTimeout:       10 * time.Second,
    ReadHeaderTimeout: 5 * time.Second,
    WriteTimeout:      10 * time.Second,
    IdleTimeout:       time.Minute,
})`

export const crudCode = `package main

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
    nextID = 1
)

func main() {
    api := gbl.Group("/api")
    api.Get("/items", func() []Item {
        mu.Lock()
        defer mu.Unlock()
        list := make([]Item, 0, len(items))
        for _, item := range items {
            list = append(list, item)
        }
        sort.Slice(list, func(i, j int) bool { return list[i].Id < list[j].Id })
        return list
    })
    api.Get("/items/:id", func(c *gbl.Context, id int) Item {
        mu.Lock()
        defer mu.Unlock()
        item, ok := items[id]
        if !ok {
            c.AbortWithStatusString(http.StatusNotFound, "item not found")
        }
        return item
    })
    api.Post("/items", func(w http.ResponseWriter, item Item) Item {
        mu.Lock()
        defer mu.Unlock()
        item.Id = nextID
        nextID++
        items[item.Id] = item
        w.WriteHeader(http.StatusCreated)
        return item
    })
    api.Delete("/items/:id", func(c *gbl.Context, w http.ResponseWriter, id int) {
        mu.Lock()
        defer mu.Unlock()
        if _, ok := items[id]; !ok {
            c.AbortWithStatusString(http.StatusNotFound, "item not found")
        }
        delete(items, id)
        w.WriteHeader(http.StatusNoContent)
    })
    gbl.Run()
}`

export const authCode = `package main

import (
    "net/http"

    "github.com/gblgo/gbl"
)

type Order struct {
    Id     int64
    UserId int64
}

func main() {
    api := gbl.Group("/api")
    api.GroupUse(func(c *gbl.Context) {
        // Demonstration only; real applications must validate credentials.
        if c.Header("Authorization") != "Bearer demo-token" {
            c.AbortWithStatusJSON(http.StatusUnauthorized,
                map[string]string{"error": "unauthorized"})
        }
        c.Set("uid", int64(42))
        c.Next()
    })
    api.Get("/orders", func(c *gbl.Context) []Order {
        uid := c.Value[int64]("uid")
        return []Order{{Id: 1, UserId: uid}}
    })
    gbl.Run()
}`

export const uploadCode = `package main

import (
    "fmt"
    "mime/multipart"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.SetMaxBodySize(gbl.ByteSize(16 << 20))
    gbl.SetMaxUploadFileSize(gbl.ByteSize(5 << 20))
    gbl.Post("/upload", func(c *gbl.Context, avatar *multipart.FileHeader) string {
        if avatar == nil {
            c.AbortWithStatusString(http.StatusBadRequest, "avatar required")
        }
        return fmt.Sprintf("%s (%d bytes)", avatar.Filename, avatar.Size)
    })
    gbl.Post("/gallery", func(photos []*multipart.FileHeader) string {
        return fmt.Sprintf("%d files uploaded", len(photos))
    })
    gbl.Run()
}`

export const envelopeCode = `package main

import (
    "errors"
    "net/http"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.RegisterPanicProcessor(func(err any) (any, gbl.HTTPStatus) {
        gbl.Error("request failed", "error", err)
        return map[string]any{
            "code":    500,
            "message": "internal error",
        }, gbl.HTTPStatus(http.StatusInternalServerError)
    })
    gbl.Get("/boom", func() string {
        panic(errors.New("internal failure"))
    })
    gbl.Get("/admin", func(c *gbl.Context) string {
        if c.Header("Authorization") != "Bearer demo-token" {
            // Explicit rejection commits its own response, bypassing the processor.
            c.AbortWithStatusString(http.StatusForbidden, "forbidden")
        }
        return "admin"
    })
    gbl.Run()
}`

export const sseCode = `package main

import (
    "time"

    "github.com/gblgo/gbl"
)

func main() {
    gbl.Get("/events", func(s gbl.SSEWriter) {
        ticker := time.NewTicker(time.Second)
        defer ticker.Stop()
        for index := 1; index <= 3; index++ {
            select {
            case <-s.Done():
                return
            case <-ticker.C:
                if err := s.Send(map[string]int{"index": index}); err != nil {
                    return
                }
            }
        }
    })
    gbl.Run()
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
    start := time.Now()
    defer func() {
        gbl.Info("access", "method", c.Method(), "path", c.Path(),
            "status", c.StatusCode(), "size", c.Size(),
            "elapsed", time.Since(start))
    }()
    c.Next()
})`

export interface Scenario {
  id: 'path' | 'json' | 'query' | 'form' | 'upload' | 'returns'
  code: string
  request: string
  response: string
  doc: string
}

export const scenarios: Scenario[] = [
  {
    id: 'path',
    doc: '/docs/routing',
    code: `gbl.Get("/user/:id", func(id string) string {
    return "user " + id
})`,
    request: `GET /user/42 HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

user 42`,
  },
  {
    id: 'json',
    doc: '/docs/json-binding',
    code: `type User struct {
    Id   int
    Name string
}

gbl.Post("/user", func(u User) User {
    u.Name = strings.ToUpper(u.Name)
    return u
})`,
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
    code: `gbl.Get("/search", func(keyword string, limit int) string {
    return fmt.Sprintf("%s:%d", keyword, limit)
})`,
    request: `GET /search?keyword=gbl&limit=5 HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8

gbl:5`,
  },
  {
    id: 'form',
    doc: '/docs/form-binding',
    code: `gbl.Post("/profile", func(name string, tags []string) string {
    return fmt.Sprintf("%s: %v", name, tags)
})`,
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
    code: `gbl.Post("/upload", func(c *gbl.Context, avatar *multipart.FileHeader) string {
    if avatar == nil {
        c.AbortWithStatusString(http.StatusBadRequest, "avatar required")
    }
    return fmt.Sprintf("%s (%d bytes)", avatar.Filename, avatar.Size)
})`,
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
    code: `gbl.Get("/stats", func() map[string]int {
    return map[string]int{"routes": 7}
})`,
    request: `GET /stats HTTP/1.1
Host: localhost:9801`,
    response: `HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"routes":7}`,
  },
]
