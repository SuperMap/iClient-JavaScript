---
name: 超图云GIS网络客户端（SuperMap iClient for Leaflet）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for Leaflet）二次开发助手。当用户需要创建 Leaflet 地图时使用，集成 12 类 GIS 开发能力：iServer、iPortal、Online、iManager、Elasticsearch、可视化、动态标绘、客户端分析、控件、组件、OGC、互联网地图；支持通过 CLI 查询普通 JSON 分片，运行环境 Node.js 18.0+。
license: Apache-2.0
metadata:
  author: SuperMap
---

# SuperMap iClient for Leaflet Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for Leaflet 的代码片段和完整 HTML 文件。采用 API 与 examples 两类普通 JSON 分片知识库，并结合高频模板：

- **API JSON 分片索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **examples JSON 分片索引**：检索 Leaflet examples、include helper 与第三方插件资源配置
- **modules/**：高频场景的预构建模板，提供 Leaflet 语义下的参数说明、结果示例与可运行代码

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

API 索引查询需要 Node.js 18.0+（无需外部数据库依赖）：

```bash
node scripts/query-api.mjs search "缓冲区分析"
node scripts/query-api.mjs get FeatureService --member getFeaturesByBuffer
node scripts/query-api.mjs get initMap --member initMap
```

examples 与插件资源可通过以下命令检索：

```bash
node scripts/query-examples.mjs search "mapv MapVLayer"
node scripts/query-examples.mjs get examples/leaflet/mapVLayerQianxi.html
```

内容以 JSON 字符串存储在 `assets/examples-*.json`；`examples-index.json` 保存文件到分片的映射和 helper 解析出的 `pluginResources`，`examples-search-index.json` 保存轻量搜索过滤器。按路径查询读取目标分片；关键词搜索先筛候选文件，再按需读取候选分片。

`api-index.json` 只保存源文件到分片的轻量映射；`api-search-index.json` 保存标识符到源文件的精确映射和轻量搜索过滤器，不包含 API 正文。类名/成员名查询使用精确映射，关键词搜索先筛候选源文件，再按需读取对应分片。

## 目录结构

```
skills/leaflet/
├── SKILL.md
├── assets/
│   ├── api-index.json               # API 源文件到分片的轻量索引
│   ├── api-search-index.json        # API 标识符映射与轻量搜索过滤器
│   ├── api-001.json ...             # 紧凑 API JSON 分片
│   ├── examples-index.json          # examples 文件映射与插件资源
│   ├── examples-search-index.json   # examples 轻量搜索过滤器
│   └── examples-001.json ...        # HTML 与 include helper JSON 字符串分片
├── metadata/
│   └── leaflet/
│       └── index.d.ts               # @types/leaflet 1.9.22
├── modules/
│   ├── core/                        # init-map.md, empty-map.md
│   ├── mapping/                     # add-geojson.md, vector-tile.md, WMTS.md, WMS.md
│   └── utils/                       # ogc-capabilities.md
├── prompts/                         # system-prompt.md, fallback-questions.md
├── rules/                           # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                    # coordinate-system.md, error-handling.md
├── scripts/                         # API/examples 检索 CLI 和 JSON 分片检索辅助模块
└── templates/
    └── index.html                   # 最小 Leaflet HTML 模板
```

`metadata/leaflet/index.d.ts` 来自 `@types/leaflet@1.9.22`，原声明引用 `geojson` 类型；若在 TypeScript 项目中编译该文件，还需安装/提供 `@types/geojson`。该声明只覆盖 Leaflet 原生 API，不能代替 iClient 的 API JSON 分片索引。

## 工作流

```text
用户请求
  ↓
识别意图（rules/intent-mapping.json）
  ↓
检索 iClient API（scripts/query-api.mjs）
  ↓
检索对应 `modules/` 的模板与实现流程
  ↓
用 examples 查询 CLI（`scripts/query-examples.mjs`）核实实际调用
  ↓
按 `rules/` 检查坐标系、URL 和参数默认值
  ↓
参数缺失 → 按 prompts/fallback-questions.md 补问
  ↓
生成 HTML 或代码片段，并检查 Leaflet 特有约束
```

### 各目录职责

| 场景 | 来源 | 说明 |
|------|------|------|
| 类名、方法名、参数和返回值 | API JSON 分片查询 CLI | iClient Leaflet API 权威来源 |
| examples 原文、include 标记和插件资源 | `assets/examples-index.json`、`assets/examples-*.json` | 索引保存文件映射和插件资源，分片保存原始文本 |
| Leaflet 原生 API 类型 | `metadata/leaflet/index.d.ts` | 原生 `L.*` 类型；不含 `L.supermap` 扩展 |
| 高频工作流 | `modules/` | 组合多个 API 的任务模板，不作为完整 API 索引 |
| 跨 API 约束 | `rules/` | 意图路由、坐标、URL 和错误处理，不重复 JSDoc 定义 |
| CDN、API 选择和响应规范 | `prompts/system-prompt.md` | 生成行为约束 |
| HTML 骨架 | `templates/index.html` | 固定 Leaflet 1.9.4 CDN 的完整最小模板 |

精确类名、成员、参数类型和返回结构以 API JSON 分片索引为准；examples JSON 分片提供范例。现有 modules 只保留 core、mapping、utils 中的高频工作流与平台适配；服务调用按需检索 API 与 examples JSON 分片。

## 工作时必须遵守的 Leaflet 规则

- iClient 命名空间为 `L.supermap.*`；原生 Leaflet API 为 `L.*`。
- `L.supermap.initMap` 只接受 `mapOptions` / `layerOptions` 等初始化选项，内部固定使用 `L.map('map', ...)`；页面必须提供 `<div id="map">`。
- `initMap` 返回 Promise `{ map, layer }`；Leaflet 不使用 MapboxGL 的 `map.on('load')` 作为添加图层前置条件。
- Leaflet 坐标顺序为 `[lat, lng]`；GeoJSON 标准坐标为 `[lng, lat]`。
- `L.geoJSON(data, options).addTo(map)` 用于 GeoJSON；不要生成 `addSource` / `addLayer`。
- WMS 使用 `L.TileLayer.WMS`，WMTS 使用 `L.supermap.WMTSLayer`。
- 查询地图图层使用 `QueryService` + `/rest/maps/`；查询数据集使用 `FeatureService` + `/rest/data`。
- 所有叠加瓦片必须与地图 CRS / resolutions 匹配。

## 限制与指南

### modules 的范围

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、Capabilities 检查
- **不包含**：所有低频专题图、网络分析、复杂空间叠加/插值分析等；使用 API 检索 CLI 查明接口后按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/leaflet/**` 与 `examples/leaflet/**` 的真实 API
- MapboxGL / MapLibreGL API 不能机械替换为 Leaflet；需按 Leaflet 事件、坐标、图层模型重写

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **Leaflet 类型辅助**：原生方法查 `metadata/leaflet/index.d.ts`；iClient 扩展仍以 API JSON 分片记录为准。
- **只描述 Leaflet 支持的行为**：不要生成 `map.on('load')`、`addSource`、`addLayer`、MapboxGL 样式 JSON 或 bbox 占位符。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：Leaflet 核心固定 `1.9.4`；CDN 地址与加载顺序以 `rules/param-defaults.json` 的 `cdns` 为唯一来源。

## 许可
Copyright© 2000 SuperMap Software Co.Ltd. All rights reserved.
许可：Apache-2.0，完整条款见 [LICENSE.txt](./LICENSE.txt)。
