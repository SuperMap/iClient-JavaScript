---
name: 超图云GIS网络客户端（SuperMap iClient for OpenLayers）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for OpenLayers）二次开发助手。当用户需要创建 OpenLayers 地图时使用，集成 9 类 SuperMap iClient JavaScript for OpenLayers 提供的 GIS 开发技能：iServer、iPortal、Online、可视化、标绘、客户端分析、控件、OGC、互联网地图。用 JSDoc API 与 OpenLayers examples JSON 分片索引检索并生成代码，运行环境 Node.js 18.0+。
license: Apache-2.0
metadata:
  author: SuperMap
---

# SuperMap iClient for OpenLayers Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for OpenLayers 的代码片段和完整 HTML 文件。采用 API 与 examples 两类普通 JSON 分片知识库，并结合高频模板：

- **API JSON 分片索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **examples JSON 分片索引**：检索 OpenLayers examples、include helper 与第三方插件资源配置
- **modules/**：高频场景的预构建模板，提供 OpenLayers 语义下的参数说明、结果示例与可运行代码

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

需要 Node.js 18.0+（无需外部数据库依赖）：

```bash
node scripts/query-api.mjs search "缓冲区分析"
node scripts/query-api.mjs get FeatureService --member getFeaturesBySQL
node scripts/query-api.mjs get initMap --member initMap
```

examples 与 include helper 可通过以下命令检索：

```bash
node scripts/query-examples.mjs search "VectorTileSuperMapRest"
node scripts/query-examples.mjs get examples/openlayers/01_mapQueryBySQL.html
```

内容以 JSON 字符串存储在 `assets/examples-*.json`；`examples-index.json` 保存文件到分片的映射和 helper 解析出的 `pluginResources`，`examples-search-index.json` 保存轻量搜索过滤器。按路径查询读取目标分片；关键词搜索先筛候选文件，再按需读取候选分片。

`api-index.json` 只保存源文件到分片的轻量映射；`api-search-index.json` 保存标识符到源文件的精确映射和轻量搜索过滤器，不包含 API 正文。类名/成员名查询使用精确映射，关键词搜索先筛候选源文件，再按需读取对应分片。

## 目录结构

```text
skills/openlayers/
├── SKILL.md
├── assets/
│   ├── api-index.json               # API 源文件到分片的轻量索引
│   ├── api-search-index.json        # API 标识符映射与轻量搜索过滤器
│   ├── api-001.json ...             # 紧凑 API JSON 分片
│   ├── examples-index.json          # examples 文件映射与插件资源
│   ├── examples-search-index.json   # examples 轻量搜索过滤器
│   └── examples-001.json ...        # HTML 与 include helper JSON 字符串分片
├── metadata/
│   ├── index.d.ts                     # OpenLayers 10.5.0 合并类型声明
│   └── ol.d.ts                        # OpenLayers dist bundle 的原始导出映射
├── modules/
│   ├── core/                         # init-map.md, empty-map.md
│   ├── mapping/                      # add-geojson.md, vector-tile.md, WMTS.md, WMS.md
│   └── utils/                        # ogc-capabilities.md
├── prompts/                          # system-prompt.md, fallback-questions.md
├── rules/                            # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                     # coordinate-system.md, error-handling.md
├── scripts/                          # API/examples 检索 CLI 和 JSON 分片检索辅助模块
└── templates/
    └── index.html                    # 直接引入 OpenLayers 与 iClient CDN 的最小 HTML 模板
```

`metadata/index.d.ts`，来自 `ol@10.5.0`， 提供合并后的 OpenLayers 类型定义，`metadata/ol.d.ts` 保留 `ol.Map` 等公开命名映射，可用于查阅原生 OpenLayers API。合并时可能为重名内部符号添加后缀。

## 工作流

```text
用户请求
  ↓
识别意图（rules/intent-mapping.json）
  ↓
检索 iClient OpenLayers API（scripts/query-api.mjs）
  ↓
检索对应 `modules/` 的模板与实现流程
  ↓
用 examples 查询 CLI（`scripts/query-examples.mjs`）核实实际调用
  ↓
按 `rules/` 检查投影、URL、错误处理和参数默认值
  ↓
参数缺失 → 按 prompts/fallback-questions.md 补问
  ↓
生成 HTML 或代码片段，并检查 OpenLayers 特有约束
```

### 各目录职责

| 场景 | 来源 | 说明 |
|------|------|------|
| 类名、方法名、参数和返回值 | API JSON 分片查询 CLI | iClient OpenLayers API 权威来源 |
| examples 原文、include 标记和插件资源 | `assets/examples-index.json`、`assets/examples-*.json` | 索引保存文件映射和插件资源，分片保存原始文本 |
| OpenLayers 原生 API 类型 | `metadata/ol.d.ts`、`metadata/index.d.ts` | 先用 `ol.d.ts` 确认公开命名，再用 `index.d.ts` 查详细类型；不含 `ol.supermap` 扩展 |
| 高频工作流 | `modules/` | 组合多个 API 的任务模板，不作为完整 API 索引 |
| 跨 API 约束 | `rules/` | 意图路由、坐标、URL 和错误处理，不重复 JSDoc 定义 |
| CDN、API 选择和响应规范 | `prompts/system-prompt.md` | 生成行为约束 |
| HTML 骨架 | `templates/index.html` | 按固定顺序直接加载 OpenLayers 与 iClient CDN 资源 |

精确类名、成员、参数类型和返回结构以 API JSON 分片索引为准；examples JSON 分片提供范例。现有 modules 只保留 core、mapping、utils 中的高频工作流与平台适配；服务调用按需检索 API 与 examples JSON 分片。

## 工作时必须遵守的 OpenLayers 规则

- 原生地图、视图、图层和数据源分别使用 `ol.Map`、`ol.View`、`ol.layer.*`、`ol.source.*`；iClient 扩展使用 `ol.supermap.*`。
- 默认使用 OpenLayers 10.5.0，并直接引入其 CSS/JS 与配套 iClient CSS/ES6 JS；具体地址和加载顺序见 `rules/param-defaults.json`。不要使用 `include-ol.js`。
- `ol.supermap.initMap` 只接受 `mapOptions` / `viewOptions` / `layerOptions` / `sourceOptions` 等初始化选项，默认使用 `target: 'map'`；可通过 `mapOptions.target` 指定其他容器，页面必须提供对应元素。
- `initMap` 返回 Promise `{ map, source, layer }`；不要依赖 MapboxGL 的 `map.on('load')` 事件来添加图层，等待初始化 Promise 完成后即可调用 `map.addLayer(layer)`。
- OpenLayers `View` 默认通常为 EPSG:3857，中心坐标是视图投影单位；经纬度用 `ol.proj.fromLonLat([lng, lat], projection)` 转换。GeoJSON 标准坐标为 `[lng, lat]`。
- `ol.format.GeoJSON().readFeatures()` 用于读取 GeoJSON，需按实际输入坐标系和 View 坐标系设置 `dataProjection` / `featureProjection`；不要生成 Leaflet `.addTo(map)` 或 Mapbox `addSource` / `addLayer`。
- WMS 使用 `ol.source.TileWMS`，WMTS 使用 `ol.source.WMTS`；图层与数据源分开创建，样式使用 OpenLayers `ol.style.*` 类型。
- 查询地图图层使用 `ol.supermap.QueryService` + `/rest/maps/`；查询数据集使用 `ol.supermap.FeatureService` + `/rest/data`；不要混用参数类或结果路径。
- 所有叠加瓦片必须与地图 View 投影、tile grid / resolutions 匹配。

## 限制与指南

### modules 的范围

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、Capabilities 检查
- **不包含**：所有低频专题图、网络分析、复杂空间叠加/插值分析等；使用 API 检索 CLI 查明接口后按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/openlayers/**` 与 `examples/openlayers/**` 的真实 API
- Leaflet / MapboxGL / MapLibreGL API 不能机械替换为 OpenLayers；需按 OpenLayers 投影、source/layer 模型和事件重写

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **OpenLayers 类型辅助**：先用 `metadata/ol.d.ts` 确认公开 API 名，再查 `metadata/index.d.ts` 的类型定义；
- **只描述 OpenLayers 支持的行为**：不要生成 Leaflet `L.*`、`.addTo(map)`、MapboxGL `addSource` / `addLayer` 或未经确认的服务参数。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：OpenLayers 核心固定为 `10.5.0`；HTML 显式引入 OpenLayers 与配套 iClient CSS/JS，先加载 OpenLayers 核心再加载 iClient，不使用 include helper。

## 许可
Copyright© 2000 SuperMap Software Co.Ltd. All rights reserved.
许可：Apache-2.0，完整条款见 [LICENSE.txt](./LICENSE.txt)。
