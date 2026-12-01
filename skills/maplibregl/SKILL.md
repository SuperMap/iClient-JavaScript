---
name: 超图云GIS网络客户端（SuperMap iClient for MapLibreGL）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for MapLibreGL）二次开发助手，集成 6 类 SuperMap iClient JavaScript for MapLibreGL 提供的 GIS 开发技能：iServer、iPortal、客户端分析、可视化、控件、多坐标系。支持自然语言转换为 SQLite 检索命令执行。运行环境：Node.js 22.5.0+。
---

# SuperMap iClient for MapLibreGL Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for MapLibreGL 的代码片段和完整 HTML 文件。采用 API 与 examples 两类 SQLite 知识索引，并结合高频模板：

- **SQLite FTS5 API 索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **SQLite FTS5 examples 索引**：检索 MapLibreGL examples、include helper 与第三方插件资源配置
- **modules/**：高频场景的预构建模板，提供 MapLibreGL 语义下的参数说明、结果示例与可运行代码

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

API 索引查询需要 Node.js 22.5.0 或更高版本（使用内置 SQLite，无需安装 npm 依赖）：

```bash
node scripts/query-api.mjs search "热力图专题图"
node scripts/query-api.mjs get HeatMapLayer
node scripts/query-api.mjs get FeatureService --member getFeaturesBySQL
```

`search` 用于按中文场景、类名或成员关键词检索；`get` 用于按类名和成员名精确查询，只返回匹配的 API 记录。

examples 与插件资源可通过以下命令检索：

```bash
node scripts/query-examples.mjs search "mapv MapVLayer"
node scripts/query-examples.mjs get examples/maplibregl/mapvQianxi.html
```

完整 examples HTML 与对应 include helper 原文以 gzip 存储在 `assets/iclient-maplibregl-examples.sqlite`，查询命中后按需解压；不要把整个 examples 目录直接读入上下文。

完整 API JSON 大且不适合作为上下文直接读取；按类名/成员名查询，必要时缩小 `--limit`。不要把 MapboxGL API 索引或完整 JSDoc JSON 当作 MapLibreGL API 的替代来源。

## 目录结构

```
skills/maplibregl/
├── SKILL.md
├── assets/
│   ├── iclient-maplibregl.sqlite          # SQLite FTS5 API 索引（已构建）
│   └── iclient-maplibregl-examples.sqlite # SQLite FTS5 examples 与插件索引
├── metadata/
│   └── maplibre-gl-enhance/
│       ├── index.d.ts               # maplibre-gl 官方类型打包声明
│       └── style-spec.json          # MapLibre 样式规范 v8
├── modules/
│   ├── core/                        # init-map.md, empty-map.md
│   ├── mapping/                     # add-geojson.md, vector-tile.md, WMTS.md, WMS.md
│   ├── services/                    # feature-service.md, query-service.md, buffer-analysis.md
│   └── utils/                       # ogc-capabilities.md, rest-data-vector.md, rest-data-fgb.md
├── prompts/                         # system-prompt.md, fallback-questions.md,
│                                    # few-shot-examples/{load-base-map.md, load-vector-tile.md,
│                                    # load-wmts.md, load-wms.md, rest-data-fgb.md,
│                                    # buffer-analysis-query.md}
├── rules/                           # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                    # coordinate-system.md, error-handling.md
├── scripts/                         # API/examples 检索 CLI 和 SQLite 运行时辅助模块
└── templates/
    └── index.html                   # 最小 MapLibreGL HTML 模板
```

`metadata/maplibre-gl-enhance/index.d.ts` 是 maplibre-gl 官方类型打包后的声明文件，`style-spec.json` 是 MapLibre 样式规范 v8 定义。两者只覆盖 MapLibre GL 原生 API、enhance 扩展与样式字段，不能代替 iClient 的 SQLite API 索引；不要整份读入上下文，应按需定向检索。

## 工作流

```text
用户请求
  ↓
判断输出形态（完整页面 / 代码片段）→ 需要页面时以 templates/index.html 为文档结构
  ↓
识别意图（rules/intent-mapping.json）与数据/服务类型，确认 URL 格式
  ↓
检索 iClient API（scripts/query-api.mjs）
  ↓
检索对应 modules/ 与 examples/maplibregl/，检查坐标系、URL 和参数默认值
  ↓
按需定向检索 metadata/maplibre-gl-enhance/；仍不足时只查 build/jsdocs/maplibregl/docs.json 相关定义
  ↓
参数缺失 → 按 prompts/fallback-questions.md 补问
  ↓
生成完整 HTML 或代码片段，并检查 MapLibreGL 特有约束
  ↓
说明保存运行方式、需替换的值与跨域（CORS）要求
```

### 各目录职责

| 场景 | 来源 | 说明 |
|------|------|------|
| 类名、方法名、参数和返回值 | SQLite FTS5 查询 CLI | iClient MapLibreGL API 权威来源 |
| examples 原文、include 标记和插件资源 | `assets/iclient-maplibregl-examples.sqlite` | 从 examples 与 include helper 构建 |
| MapLibre GL 原生与 enhance 类型、样式字段 | `metadata/maplibre-gl-enhance/` | 原生 `maplibregl.*` 与本平台 enhance 扩展；不含 iClient 业务 API |
| 高频代码模式 | `modules/` | 地图、图层、查询和缓冲分析场景 |
| 坐标、URL、错误约束 | `rules/` | 代码生成前校验 |
| CDN、API 选择和响应规范 | `prompts/system-prompt.md` | 生成行为约束 |
| HTML 骨架 | `templates/index.html` | 固定 MapLibre GL JS 5.24.1 + enhance 5.9.0-2 的完整最小模板 |

## 工作时必须遵守的 MapLibreGL 规则

- iClient API 使用 `maplibregl.supermap.*`；原生地图、数据源、图层和控件 API 通过 `maplibregl.*` 与地图实例使用。全局命名空间是 `maplibregl`，不是 `mapboxgl`。
- iServer REST Map URL（`/rest/maps/{mapName}`）必须使用 `maplibregl.supermap.initMap(url, options)`；该方法返回解析为 `{ map }` 的 Promise，地图样式可能仍在加载，添加数据源或图层前应注册 `load` 监听器。页面必须提供 `<div id="map">`。
- 空白或自定义 MapLibre 样式、以及非 REST 底图使用 `new maplibregl.Map(...)` 并提供有效样式；不要对无关服务 URL 调用 `initMap`。
- 使用 `map.addSource()` 和 `map.addLayer()` 添加 GeoJSON；除非明确采用经核实支持的转换方式，坐标必须使用 WGS84 经纬度顺序 `[longitude, latitude]`。
- REST Data（`/rest/data`）使用 `FeatureService`；REST Map（`/rest/maps/`）使用 `QueryService`。编写查询前，先从匹配示例中核实服务参数和结果路径。
- 栅格或矢量瓦片叠加必须使用与地图兼容的数据源定义和投影；不要臆造瓦片模板、图层名称、服务参数或凭据。
- `WMTS` / `WMS` 使用 `modules/utils/ogc-capabilities.md` 的 Capabilities 工具，只在生成的页面代码中显式调用，不在技能加载或 URL 识别阶段自动请求；页面需按工具说明加载 `fast-xml-parser`，并以 `type: 'raster'` 的 source 和 layer 添加服务图层。
- WMS 工具目前只生成适用于 EPSG:3857 的 `{bbox-epsg-3857}` 模板；WMTS 仅支持能够安全映射到 MapLibre `{z}/{x}/{y}` 的连续瓦片矩阵。工具不能支持时应明确报错，不得猜测投影或缩放级别。
- 使用 `.catch(...)`、错误事件监听器或仓库已有的回调错误处理方式显式报告异步错误，不要静默吞掉错误。

## 限制与指南

### modules 的范围

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、REST Data 矢量瓦片、REST Data FGB 查询结果、REST Map/Data 查询、缓冲区分析、Capabilities 检查
- **不包含**：叠加分析、插值分析、量算、网络分析、全部低频专题图等；使用 API 检索 CLI 查明接口后按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/maplibregl/**`、`src/common/**` 与 `examples/maplibregl/**` 的真实 API
- Leaflet / MapboxGL API 不能机械替换为 MapLibreGL；需按 MapLibreGL 事件、坐标、图层模型重写

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **类型与样式规范辅助**：原生 API、enhance 扩展和样式字段查 `metadata/maplibre-gl-enhance/`；iClient 业务 API 仍以 SQLite API 记录为准。
- **只描述 MapLibreGL 支持的行为**：不要生成 `L.*`、`mapboxgl.*` 调用或 Mapbox 专属参数；不要混用 MapboxGL 资源包。
- **默认输出完整 HTML**：脚本、样式表、样式对象和 DOM 元素都必须存在，不得保留「在此处添加代码」类占位注释；用户专属 URL、数据集名称和凭据必须明确标出。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：MapLibre GL JS 核心固定 `5.24.1`，enhance 固定 `5.9.0-2`；iClient 使用 `dist/maplibregl/iclient-maplibregl-es6.min.js` 与配套 CSS。仅当已核实的功能确实需要时，才额外加载 enhance 资源。
