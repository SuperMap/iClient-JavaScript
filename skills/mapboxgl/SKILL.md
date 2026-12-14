---
name: 超图云GIS网络客户端（SuperMap iClient for MapboxGL）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for MapboxGL）二次开发助手。当用户需要加载 iServer 地图、初始化 MapboxGL 地图、添加 GeoJSON 图层或矢量瓦片、加载 WMTS/WMS、执行专题图、查询地图图层或数据集、做缓冲区等空间分析、配置多坐标系或 GTC 时使用。集成 7 类 GIS 开发能力：iServer、iPortal、客户端分析、可视化、控件、多坐标系、GTC；支持自然语言转 SQLite 检索命令执行，运行环境 Node.js 22.5.0+。
license: Apache-2.0
metadata:
  author: SuperMap
---

# SuperMap iClient for MapboxGL Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for MapboxGL 的代码片段和完整 HTML 文件。采用 API 与 examples 两类 SQLite 知识索引，并结合高频模板：

- **SQLite FTS5 API 索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **SQLite FTS5 examples 索引**：检索 MapboxGL examples、include helper 与第三方插件资源配置
- **modules/**：高频场景的预构建模板，提供 MapboxGL 语义下的参数说明、结果示例与可运行代码

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

API 索引查询需要 Node.js 22.5.0 或更高版本（使用内置 SQLite，无需安装 npm 依赖）：

```bash
node scripts/query-api.mjs search "热力图专题图"
node scripts/query-api.mjs get HeatMapLayer --member addFeatures
node scripts/query-api.mjs get FeatureService --member getFeaturesBySQL
```

examples 与插件资源可通过以下命令检索：

```bash
node scripts/query-examples.mjs search "mapv MapVLayer"
node scripts/query-examples.mjs get examples/mapboxgl/mapvQianxi.html
```

完整 examples HTML 与对应 include helper 原文以 gzip 存储在 `assets/iclient-mapboxgl-examples.sqlite`，查询命中后按需解压；不要把整个 examples 目录直接读入上下文。

完整 API JSON 大且不适合作为上下文直接读取；按类名/成员名查询，必要时缩小 `--limit`。

## 目录结构

```
skills/mapboxgl/
├── SKILL.md
├── assets/
│   ├── iclient-mapboxgl.sqlite          # SQLite FTS5 API 索引（已构建）
│   └── iclient-mapboxgl-examples.sqlite # SQLite FTS5 examples 与插件索引
├── metadata/
│   └── mapbox-gl-enhance/
│       ├── index.d.ts               # Mapbox GL JS 1.12 类型声明（@types/mapbox-gl 1.12）
│       └── style-spec.json          # Mapbox GL 样式规范 v8
├── modules/
│   ├── core/                        # init-map.md, empty-map.md
│   ├── mapping/                     # add-geojson.md, vector-tile.md, WMTS.md, WMS.md
│   └── utils/                       # ogc-capabilities.md, rest-data-vector.md
├── prompts/                         # system-prompt.md, fallback-questions.md
├── rules/                           # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                    # coordinate-system.md, error-handling.md
├── scripts/                         # API/examples 检索 CLI 和 SQLite 运行时辅助模块
└── templates/
    └── index.html                   # 最小 MapboxGL HTML 模板
```

`metadata/mapbox-gl-enhance/index.d.ts` 是 Mapbox GL JS 1.12 的类型声明，`style-spec.json` 是 Mapbox GL 样式规范 v8 定义。两者只覆盖 Mapbox GL 原生 API、enhance 扩展与样式字段，不能代替 iClient 的 SQLite API 索引；不要整份读入上下文，应按需定向检索。

## 工作流

```text
用户请求
  ↓
识别意图（rules/intent-mapping.json）
  ↓
检索 iClient API（scripts/query-api.mjs）
  ↓
检索对应 modules/ 与 examples/mapboxgl/，检查坐标系、URL 和参数默认值
  ↓
参数缺失 → 按 prompts/fallback-questions.md 补问
  ↓
生成 HTML 或代码片段，并检查 MapboxGL 特有约束
```

### 各目录职责

| 场景 | 来源 | 说明 |
|------|------|------|
| 类名、方法名、参数和返回值 | SQLite FTS5 查询 CLI | iClient MapboxGL API 权威来源 |
| examples 原文、include 标记和插件资源 | `assets/iclient-mapboxgl-examples.sqlite` | 从 examples 与 include helper 构建 |
| Mapbox GL 原生与 enhance 类型、样式字段 | `metadata/mapbox-gl-enhance/` | 原生 `mapboxgl.*` 与本平台 enhance 扩展；不含 iClient 业务 API |
| 高频工作流 | `modules/` | 组合多个 API 的任务模板，不作为完整 API 索引 |
| 跨 API 约束 | `rules/` | 意图路由、坐标、URL 和错误处理，不重复 JSDoc 定义 |
| CDN、API 选择和响应规范 | `prompts/system-prompt.md` | 生成行为约束 |
| HTML 骨架 | `templates/index.html` | 固定 Mapbox GL JS 1.13.2 + enhance 1.12.1-13 的完整最小模板 |

精确类名、成员、参数类型和返回结构以 SQLite API 索引为准；examples SQLite 提供原始实现证据。现有 modules 只保留 core、mapping、utils 中的高频工作流与平台适配；服务调用按需检索 API 与 examples SQLite。不维护独立 few-shot 副本。

## 工作时必须遵守的 MapboxGL 规则

- iClient 命名空间为 `mapboxgl.supermap.*`；原生地图、数据源、图层和控件 API 通过 `mapboxgl.*` 与地图实例使用。
- iServer REST Map URL（`/rest/maps/{mapName}`）必须使用 `mapboxgl.supermap.initMap(url, options)`，它返回解析为 `{ map }` 的 Promise；页面必须提供 `<div id="map">`。
- `initMap` 完成后可直接添加数据源和图层，不要再用 `map.on('load', ...)` 作为添加图层的前置条件。
- 空白或自定义样式、以及非 REST 底图使用 `new mapboxgl.Map(...)` 并提供有效样式；不要对无关服务 URL 调用 `initMap`。
- 禁止旧版 API：统一使用 `mapboxgl.supermap.FeatureService`、`mapboxgl.supermap.SpatialAnalystService` 等，不要生成 `SuperMap.*` 旧路径。
- 使用 `map.addSource()` 和 `map.addLayer()` 添加 GeoJSON；坐标顺序为 `[longitude, latitude]`（GeoJSON 标准顺序）。
- 查询数据集使用 `FeatureService` + `/rest/data`，数据集名形如 `DataSource:DatasetName`，结果路径为 `result.features`；查询地图图层使用 `QueryService` + `/rest/maps/`，图层名形如 `LayerName@DataSource`，结果路径为 `result.recordsets[0].features`。
- `WMTS` / `WMS` 使用 `modules/utils/ogc-capabilities.md` 的 Capabilities 工具在生成页面中按需解析服务元数据，并使用 Mapbox GL 原生栅格数据源；WMS 目前只生成适用于 EPSG:3857 的 `{bbox-epsg-3857}` 模板，WMTS 只支持可安全映射到 `{z}/{x}/{y}` 的连续瓦片矩阵。
- 涉及坐标系转换或多坐标系支持时，先定向检索 `metadata/mapbox-gl-enhance/`，不要凭经验推断 enhance 配置。
- 所有叠加瓦片必须与地图 CRS / resolutions 匹配；不要臆造瓦片模板、图层名称、服务参数或凭据。

## 限制与指南

### modules 的范围

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、REST Data 矢量瓦片、Capabilities 检查
- **不包含**：叠加分析、插值分析、量算、网络分析、全部低频专题图等；使用 API 检索 CLI 查明接口后按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/mapboxgl/**`、`src/common/**` 与 `examples/mapboxgl/**` 的真实 API
- Leaflet / MapLibreGL API 不能机械替换为 MapboxGL；需按 MapboxGL 事件、坐标、图层模型重写

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **类型与样式规范辅助**：原生 API、enhance 扩展和样式字段查 `metadata/mapbox-gl-enhance/`；iClient 业务 API 仍以 SQLite API 记录为准。
- **只描述 MapboxGL 支持的行为**：不要生成 `L.*`、`maplibregl.*` 调用或 Leaflet / MapLibreGL 专用参数。
- **默认输出完整 HTML**：脚本、样式表、样式对象和 DOM 元素都必须存在，不得保留「在此处添加代码」类占位注释；用户专属 URL、数据集名称和凭据必须明确标出。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：Mapbox GL JS 核心固定 `1.13.2`，enhance 固定 `1.12.1-13`；CDN 地址与加载顺序以 `rules/param-defaults.json` 的 `cdns` 为唯一来源，不按用户要求改版本。

## 许可
Copyright© 2000 SuperMap Software Co.Ltd. All rights reserved.
许可：Apache-2.0，完整条款见 [LICENSE.txt](LICENSE.txt)。