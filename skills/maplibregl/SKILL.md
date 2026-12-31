---
name: 超图云GIS网络客户端（SuperMap iClient for MapLibreGL）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for MapLibreGL）二次开发助手。当用户需要创建 MapLibre 地图时使用，集成 6 类 GIS 开发能力：iServer、iPortal、客户端分析、可视化、控件、多坐标系；支持通过 CLI 查询普通 JSON 分片，运行环境 Node.js 18.0+。
license: Apache-2.0
metadata:
  author: SuperMap
---

# SuperMap iClient for MapLibreGL Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for MapLibreGL 的代码片段和完整 HTML 文件。采用 API 与 examples 两类普通 JSON 分片知识库，并结合高频模板：

- **API JSON 分片索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **examples JSON 分片索引**：检索 MapLibreGL examples、include helper 与第三方插件资源配置
- **modules/**：保留 core、mapping、utils 中的高频模板；服务 API 和 HTML 用法按需从 JSON 分片检索

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

API 索引查询需要 Node.js 18.0+（无需外部数据库依赖）：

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

内容以 JSON 字符串存储在 `assets/examples-*.json`；`examples-index.json` 保存文件到分片的映射和 helper 解析出的 `pluginResources`，`examples-search-index.json` 保存轻量搜索过滤器。按路径查询读取目标分片；关键词搜索先筛候选文件，再按需读取候选分片。

`api-index.json` 只保存源文件到分片的轻量映射；`api-search-index.json` 保存标识符到源文件的精确映射和轻量搜索过滤器，不包含 API 正文。类名/成员名查询使用精确映射，关键词搜索先筛候选源文件，再按需读取对应分片。

## 目录结构

```
skills/maplibregl/
├── SKILL.md
├── assets/
│   ├── api-index.json               # API 源文件到分片的轻量索引
│   ├── api-search-index.json        # API 标识符映射与轻量搜索过滤器
│   ├── api-001.json ...             # 紧凑 API JSON 分片
│   ├── examples-index.json          # examples 文件映射与插件资源
│   ├── examples-search-index.json   # examples 轻量搜索过滤器
│   └── examples-001.json ...        # HTML 与 include helper JSON 字符串分片
├── metadata/
│   └── maplibre-gl-enhance/
│       ├── index.d.ts               # maplibre-gl 官方类型打包声明
│       └── style-spec.json          # MapLibre 样式规范 v8
├── modules/
│   ├── core/                        # init-map.md, empty-map.md
│   ├── mapping/                     # add-geojson.md, vector-tile.md, WMTS.md, WMS.md
│   └── utils/                       # ogc-capabilities.md, rest-data-vector.md, rest-data-fgb.md
├── prompts/                         # system-prompt.md, fallback-questions.md
├── rules/                           # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                    # coordinate-system.md, error-handling.md
├── scripts/                         # API/examples 检索 CLI 和 JSON 分片检索辅助模块
└── templates/
    └── index.html                   # 最小 MapLibreGL HTML 模板
```

`metadata/maplibre-gl-enhance/index.d.ts` 是 maplibre-gl 官方类型打包后的声明文件，`style-spec.json` 是 MapLibre 样式规范 v8 定义。两者只覆盖 MapLibre GL 原生 API、enhance 扩展与样式字段，不能代替 iClient 的 API JSON 分片索引；不要整份读入上下文，应按需定向检索。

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
检索对应 `modules/` 的模板与实现流程
  ↓
用 examples 查询 CLI（`scripts/query-examples.mjs`）核实实际调用
  ↓
按 `rules/` 检查坐标系、URL 和参数默认值
  ↓
API 或示例检索无依据时，明确标注未核实，不引用技能包外的源码路径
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
| 类名、方法名、参数和返回值 | API JSON 分片查询 CLI | iClient MapLibreGL API 权威来源 |
| examples 原文、include 标记和插件资源 | `assets/examples-index.json`、`assets/examples-*.json` | 索引保存文件映射和插件资源，分片保存原始文本 |
| MapLibre GL 原生与 enhance 类型、样式字段 | `metadata/maplibre-gl-enhance/` | 原生 `maplibregl.*` 与本平台 enhance 扩展；不含 iClient 业务 API |
| 高频代码模式 | `modules/core/`、`modules/mapping/`、`modules/utils/` | 地图初始化、图层、OGC 能力与 REST Data FGB 等场景 |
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

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、REST Data 矢量瓦片、REST Data FGB 查询结果、Capabilities 检查
- **不包含**：REST Map/Data 查询、缓冲区与叠加分析、插值分析、量算、网络分析及低频专题图等；使用 API/examples JSON 分片检索并按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/maplibregl/**`、`src/common/**` 与 `examples/maplibregl/**` 的真实 API
- Leaflet / MapboxGL API 不能机械替换为 MapLibreGL；需按 MapLibreGL 事件、坐标、图层模型重写

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **类型与样式规范辅助**：原生 API、enhance 扩展和样式字段查 `metadata/maplibre-gl-enhance/`；iClient 业务 API 仍以 API JSON 分片记录为准。
- **只描述 MapLibreGL 支持的行为**：不要生成 `L.*`、`mapboxgl.*` 调用或 Mapbox 专属参数；不要混用 MapboxGL 资源包。
- **默认输出完整 HTML**：脚本、样式表、样式对象和 DOM 元素都必须存在，不得保留「在此处添加代码」类占位注释；用户专属 URL、数据集名称和凭据必须明确标出。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：MapLibre GL JS 核心固定 `5.24.1`，enhance 固定 `5.9.0-2`；CDN 地址与加载顺序以 `rules/param-defaults.json` 的 `cdns` 为唯一来源。仅当已核实的功能确实需要时，才额外加载 enhance 资源。

## 许可
Copyright© 2000 SuperMap Software Co.Ltd. All rights reserved.
许可：Apache-2.0，完整条款见 [LICENSE.txt](./LICENSE.txt)。
