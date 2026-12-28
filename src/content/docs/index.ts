export type DocGroup = 'start' | 'core' | 'robust' | 'services' | 'ops' | 'ref'
export type DocLocale = 'zh-CN' | 'en-US'

export interface DocSection {
  slug: string
  group: DocGroup
  title: Record<DocLocale, string>
}

export const docSections: DocSection[] = [
  { slug: 'introduction', group: 'start', title: { 'zh-CN': '简介', 'en-US': 'Introduction' } },
  { slug: 'getting-started', group: 'start', title: { 'zh-CN': '快速上手', 'en-US': 'Getting Started' } },
  { slug: 'annotations', group: 'start', title: { 'zh-CN': '注解路由与扫描', 'en-US': 'Annotated Routes & Scanning' } },
  { slug: 'cli', group: 'start', title: { 'zh-CN': 'CLI 与 IDE 集成', 'en-US': 'CLI & IDE Integration' } },
  { slug: 'ide', group: 'start', title: { 'zh-CN': '配置补全与多服务调试', 'en-US': 'YAML Completion & Multi-service Debugging' } },
  { slug: 'examples', group: 'start', title: { 'zh-CN': '官方示例', 'en-US': 'Official Examples' } },
  { slug: 'handlers', group: 'core', title: { 'zh-CN': 'Handler 与参数装配', 'en-US': 'Handlers & Binding' } },
  { slug: 'json-binding', group: 'core', title: { 'zh-CN': 'JSON 参数绑定', 'en-US': 'JSON Binding' } },
  { slug: 'form-binding', group: 'core', title: { 'zh-CN': 'Query 与表单绑定', 'en-US': 'Query & Form Binding' } },
  { slug: 'response-writer', group: 'core', title: { 'zh-CN': 'ResponseWriter 进阶', 'en-US': 'ResponseWriter Control' } },
  { slug: 'routing', group: 'core', title: { 'zh-CN': '路由', 'en-US': 'Routing' } },
  { slug: 'groups', group: 'core', title: { 'zh-CN': '包级路由前缀', 'en-US': 'Package Route Prefixes' } },
  { slug: 'middleware', group: 'core', title: { 'zh-CN': '中间件', 'en-US': 'Middleware' } },
  { slug: 'context', group: 'core', title: { 'zh-CN': 'Context 详解', 'en-US': 'Context Reference' } },
  { slug: 'values', group: 'core', title: { 'zh-CN': '请求级取值', 'en-US': 'Request-scoped Values' } },
  { slug: 'errors', group: 'robust', title: { 'zh-CN': '错误与 panic', 'en-US': 'Errors & Panics' } },
  { slug: 'validation', group: 'robust', title: { 'zh-CN': '参数校验', 'en-US': 'Validation' } },
  { slug: 'sse', group: 'robust', title: { 'zh-CN': 'SSE 实时流', 'en-US': 'Server-Sent Events' } },
  { slug: 'uploads', group: 'robust', title: { 'zh-CN': '文件上传', 'en-US': 'File Uploads' } },
  { slug: 'microservices', group: 'services', title: { 'zh-CN': '微服务与 HTTP 客户端', 'en-US': 'Microservices & HTTP Clients' } },
  { slug: 'nacos', group: 'services', title: { 'zh-CN': 'Nacos 注册发现与配置刷新', 'en-US': 'Nacos Discovery & Config' } },
  { slug: 'sentinel', group: 'services', title: { 'zh-CN': 'Sentinel 限流与熔断', 'en-US': 'Sentinel Traffic Control' } },
  { slug: 'async', group: 'services', title: { 'zh-CN': '异步任务与请求上下文', 'en-US': 'Async Tasks & Request Context' } },
  { slug: 'redis', group: 'services', title: { 'zh-CN': 'Redis 单机缓存', 'en-US': 'Redis Caching' } },
  { slug: 'database', group: 'services', title: { 'zh-CN': '数据库、Mapper 与事务', 'en-US': 'Databases, Mappers & Transactions' } },
  { slug: 'seata', group: 'services', title: { 'zh-CN': 'Seata AT 分布式事务', 'en-US': 'Seata AT Transactions' } },
  { slug: 'rocketmq', group: 'services', title: { 'zh-CN': 'RocketMQ 消息发送与消费', 'en-US': 'RocketMQ Messaging' } },
  { slug: 'opentelemetry', group: 'services', title: { 'zh-CN': 'OpenTelemetry 分布式追踪', 'en-US': 'OpenTelemetry Tracing' } },
  { slug: 'prometheus', group: 'services', title: { 'zh-CN': 'Prometheus 指标采集', 'en-US': 'Prometheus Metrics' } },
  { slug: 'logging', group: 'ops', title: { 'zh-CN': '日志', 'en-US': 'Logging' } },
  { slug: 'zap', group: 'ops', title: { 'zh-CN': 'Zap 日志与文件轮转', 'en-US': 'Zap & Log Rotation' } },
  { slug: 'security', group: 'ops', title: { 'zh-CN': 'JWT 认证与 Casbin 授权', 'en-US': 'JWT & Casbin' } },
  { slug: 'storage', group: 'ops', title: { 'zh-CN': '对象存储 OSS 与 MinIO', 'en-US': 'Object Storage with OSS & MinIO' } },
  { slug: 'swagger', group: 'ops', title: { 'zh-CN': 'Swagger UI 与 OpenAPI', 'en-US': 'Swagger UI & OpenAPI' } },
  { slug: 'cors', group: 'ops', title: { 'zh-CN': '跨域 CORS', 'en-US': 'CORS' } },
  { slug: 'compression', group: 'ops', title: { 'zh-CN': '响应压缩', 'en-US': 'Compression' } },
  { slug: 'configuration', group: 'ops', title: { 'zh-CN': '配置', 'en-US': 'Configuration' } },
  { slug: 'lifecycle', group: 'ops', title: { 'zh-CN': '服务生命周期', 'en-US': 'Server Lifecycle' } },
  { slug: 'deployment', group: 'ops', title: { 'zh-CN': '部署与构建', 'en-US': 'Deployment & Builds' } },
  { slug: 'performance', group: 'ops', title: { 'zh-CN': '性能', 'en-US': 'Performance' } },
  { slug: 'api-reference', group: 'ref', title: { 'zh-CN': 'API 总览', 'en-US': 'API Reference' } },
]

export const docGroupOrder: DocGroup[] = ['start', 'core', 'robust', 'services', 'ops', 'ref']

const zhModules = import.meta.glob('./zh/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const enModules = import.meta.glob('./en/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export function getSection(slug: string): DocSection | undefined {
  return docSections.find((s) => s.slug === slug)
}

export function getDocContent(slug: string, locale: DocLocale): string | undefined {
  const modules = locale === 'zh-CN' ? zhModules : enModules
  return modules[`./${locale === 'zh-CN' ? 'zh' : 'en'}/${slug}.md`]
}

export function adjacentSections(slug: string): { prev?: DocSection; next?: DocSection } {
  const i = docSections.findIndex((s) => s.slug === slug)
  if (i < 0) return {}
  return {
    prev: i > 0 ? docSections[i - 1] : undefined,
    next: i < docSections.length - 1 ? docSections[i + 1] : undefined,
  }
}

export function sectionsByGroup(group: DocGroup): DocSection[] {
  return docSections.filter((s) => s.group === group)
}
