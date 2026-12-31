import type { Locale } from '@/i18n'

export type AreaId = 'core' | 'boot' | 'services' | 'plugins'
type Label = Record<Locale, string>
export interface DocSection {
  slug: string
  title: Label
}

export interface DocArea {
  id: AreaId
  title: Label
  description: Label
  groups: { title: Label; sections: DocSection[] }[]
}

function label(zh: string, en: string): Label {
  return { 'zh-CN': zh, 'en-US': en }
}

function section(slug: string, zh: string, en: string): DocSection {
  return { slug, title: label(zh, en) }
}

// One reading order drives the directory, search, sidebar and article pagination.
export const areas: DocArea[] = [
  {
    id: 'core',
    title: label('GBL 核心', 'GBL Core'),
    description: label('用注解声明路由，用普通 Go 函数处理请求。', 'Declare routes with annotations and handle requests with Go functions.'),
    groups: [
      {
        title: label('快速起步', 'Essentials'),
        sections: [
          section('introduction', '简介', 'Introduction'),
          section('getting-started', '快速上手', 'Getting Started'),
          section('dependencies', '在项目中添加依赖', 'Add Dependencies to a Project'),
          section('annotations', '注解路由与扫描', 'Annotated Routes & Scanning'),
        ],
      },
      {
        title: label('路由与上下文', 'Routing & context'),
        sections: [
          section('routing', '路由', 'Routing'),
          section('groups', '包级路由前缀', 'Package Route Prefixes'),
          section('middleware', '中间件', 'Middleware'),
          section('context', 'Context 详解', 'Context Reference'),
          section('values', '请求级取值', 'Request-scoped Values'),
        ],
      },
      {
        title: label('请求与响应', 'Requests & responses'),
        sections: [
          section('handlers', 'Handler 与参数装配', 'Handlers & Binding'),
          section('json-binding', 'JSON 参数绑定', 'JSON Binding'),
          section('form-binding', 'Query 与表单绑定', 'Query & Form Binding'),
          section('validation', '参数校验', 'Validation'),
          section('response-writer', 'ResponseWriter 进阶', 'ResponseWriter Control'),
          section('uploads', '文件上传', 'File Uploads'),
          section('sse', 'SSE 实时流', 'Server-Sent Events'),
        ],
      },
      {
        title: label('运行与性能', 'Runtime & performance'),
        sections: [
          section('errors', '错误与 panic', 'Errors & Panics'),
          section('logging', '日志', 'Logging'),
          section('cors', '跨域 CORS', 'CORS'),
          section('compression', '响应压缩', 'Compression'),
          section('performance', '性能', 'Performance'),
        ],
      },
    ],
  },
  {
    id: 'boot',
    title: label('GBL Boot', 'GBL Boot'),
    description: label('加载配置与装配组件，管理服务生命周期。', 'Configuration, component wiring and the service lifecycle.'),
    groups: [
      {
        title: label('启动与装配', 'Getting started'),
        sections: [
          section('boot-overview', 'Boot 快速上手', 'Getting Started with Boot'),
          section('configuration', '配置', 'Configuration'),
          section('boot-components', '自定义 Boot 组件', 'Writing a Boot Component'),
        ],
      },
      {
        title: label('运行服务', 'Running a service'),
        sections: [
          section('lifecycle', '服务生命周期', 'Server Lifecycle'),
          section('deployment', '部署与构建', 'Deployment & Builds'),
        ],
      },
    ],
  },
  {
    id: 'services',
    title: label('微服务', 'Microservices'),
    description: label('接入服务发现和流量治理，管理分布式事务。', 'Service discovery, traffic control and distributed transactions.'),
    groups: [
      {
        title: label('服务通信与治理', 'Communication & governance'),
        sections: [
          section('microservices', '微服务与 HTTP 客户端', 'Microservices & HTTP Clients'),
          section('nacos', 'Nacos 注册发现与配置刷新', 'Nacos Discovery & Config'),
          section('sentinel', 'Sentinel 限流与熔断', 'Sentinel Traffic Control'),
        ],
      },
      {
        title: label('异步与事务', 'Tasks & transactions'),
        sections: [
          section('async', '异步任务与请求上下文', 'Async Tasks & Request Context'),
          section('seata', 'Seata 分布式事务', 'Seata Transactions'),
        ],
      },
      {
        title: label('可观测性', 'Observability'),
        sections: [
          section('opentelemetry', 'OpenTelemetry 分布式追踪', 'OpenTelemetry Tracing'),
          section('prometheus', 'Prometheus 指标采集', 'Prometheus Metrics'),
        ],
      },
    ],
  },
  {
    id: 'plugins',
    title: label('插件生态', 'Plugins'),
    description: label('集成消息队列、数据存储和身份认证，配置开发工具。', 'Messaging, data stores, access control and developer tools.'),
    groups: [
      {
        title: label('数据与存储', 'Data & storage'),
        sections: [
          section('redis', 'Redis 缓存', 'Redis Caching'),
          section('database', '数据库、Mapper 与事务', 'Databases, Mappers & Transactions'),
          section('storage', '对象存储 OSS 与 MinIO', 'Object Storage with OSS & MinIO'),
        ],
      },
      {
        title: label('应用集成', 'Integrations'),
        sections: [
          section('rocketmq', 'RocketMQ 消息发送与消费', 'RocketMQ Messaging'),
          section('zap', 'Zap 日志与文件轮转', 'Zap & Log Rotation'),
          section('security', 'JWT 认证与 Casbin 授权', 'JWT & Casbin'),
          section('swagger', 'Swagger UI 与 OpenAPI', 'Swagger UI & OpenAPI'),
        ],
      },
      {
        title: label('开发工具', 'Developer tools'),
        sections: [
          section('cli', 'CLI 与 IDE 集成', 'CLI & IDE Integration'),
          section('ide', '配置补全与多服务调试', 'YAML Completion & Multi-service Debugging'),
        ],
      },
    ],
  },
]

export function sectionsIn(area: DocArea): DocSection[] {
  return area.groups.flatMap(group => group.sections)
}

// These pages have their own navigation and never participate in a guide's reading order.
export const standalone = [
  section('examples', '官方示例', 'Examples'),
  section('api-reference', 'API 参考', 'API Reference'),
]

export const articles = [
  ...areas.flatMap(area => sectionsIn(area).map(page => ({ ...page, area, path: '/docs/' + page.slug }))),
  ...standalone.map(page => ({ ...page, area: undefined, path: '/' + page.slug })),
]

export function getSection(slug: string) {
  return articles.find(page => page.slug === slug)
}

export function adjacentSections(slug: string) {
  const page = getSection(slug)
  if (!page?.area) return {}
  const sections = sectionsIn(page.area)
  const index = sections.findIndex(item => item.slug === slug)
  return { prev: sections[index - 1], next: sections[index + 1] }
}
