---
name: 超图云GIS网络客户端（SuperMap iClient for MapLibreGL）二次开发助手
description: 超图云GIS网络客户端（SuperMap iClient JavaScript for MapLibreGL）二次开发助手。当用户需要创建 MapLibre 地图时使用，集成 6 类 SuperMap iClient JavaScript for MapLibreGL 提供的 GIS 开发技能：iServer、iPortal、客户端分析、可视化、控件、多坐标系。支持自然语言转换为 SQLite 检索命令执行。运行环境：Node.js 22.5.0+。
license: Apache-2.0
metadata:
  author: SuperMap
---

# SuperMap iClient for MapLibreGL Skills

## 概述

本技能辅助开发者生成 SuperMap iClient for MapLibreGL 的代码片段和完整 HTML 文件。采用 API 与 examples 两类 SQLite 知识索引，并结合高频模板：

- **SQLite FTS5 API 索引**：完整 JSDoc API 记录检索入口，优先按类、成员或关键词查询，只返回相关记录
- **SQLite FTS5 examples 索引**：检索 MapLibreGL examples、include helper 与第三方插件资源配置
- **modules/**：高频场景的预构建模板，提供 MapLibreGL 语义下的参数说明、结果示例与可运行代码

MapLibreGL 维护 v5 与 v6 两条技术栈：**用户未指定版本时按 v6 生成**；v5 仅用于用户明确要求、维护存量普通 script 页面，或需要 v5 版 enhance 的多坐标系能力。业务类名、方法与参数结构两版完全一致，差异只在加载方式与导入方式：

| 项目 | v5 | v6（默认） |
|------|----|-----------|
| 技术栈 | 普通 `<script>` + 全局 `maplibregl` | ESM + `<script type="importmap">` |
| 核心版本 | enhance `5.9.0-2` 普通脚本 | 核心 `6.14.0` mjs；需要 CRS 或 L7 时映到 enhance `6.14.0` mjs |
| iClient 产物 | `dist/maplibregl/iclient-maplibregl-es6.min.js`（UMD） | `dist/maplibregl/iclient-maplibregl.mjs`（具名导出） |
| 业务 API 写法 | `maplibregl.supermap.*` 全局 | 从 mjs 具名导入；核心 `import * as maplibregl` |
| HTML 起始模板 | `templates/v5/index.html` | `templates/v6/index.html` |
| 原生类型定义 | `metadata/maplibre-gl-enhance/` | 核心 `metadata/maplibre-gl-v6/`；enhance 与 CRS 用 `metadata/maplibre-gl-enhance-v6/` |
| few-shot 示例 | `prompts/few-shot-examples/*-v5.md` | `prompts/few-shot-examples/*-v6.md` |

版本判定信号、差异矩阵、v6→v5 代码转换表与三种已核实加载组合（含 v6 UMD 桥接）见 [版本路由规则](./rules/version-routing.md)；版本信号冲突时按 [补充问题](./prompts/fallback-questions.md) 场景 10 补问。判定后在回复开头用一句话说明所选版本；用户完全没提版本时不要追问，直接按 v6 生成。

行为规则（CDN 约束、API 选择、错误预防等）见 `prompts/system-prompt.md`。

## API 检索

API 索引包含当前 iClient MapLibreGL 业务 API 记录，**v5 / v6 通用**（业务类名与方法一致）。查询需要 Node.js 22.5.0 或更高版本（使用内置 SQLite，无需安装 npm 依赖）：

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
│   ├── maplibre-gl-enhance/         # v5：原生与 enhance 类型 index.d.ts、style-spec.json
│   ├── maplibre-gl-v6/              # v6：核心原生类型 index.d.ts
│   └── maplibre-gl-enhance-v6/      # v6：enhance 扩展与 CRS 类型 index.d.ts
├── modules/
│   ├── core/                        # init-map.md, empty-map.md
│   ├── mapping/                     # add-geojson.md, vector-tile.md, WMTS.md, WMS.md, l7-layer.md
│   ├── services/                    # feature-service.md, query-service.md, buffer-analysis.md
│   └── utils/                       # ogc-capabilities.md, rest-data-vector.md, rest-data-fgb.md
├── prompts/                         # system-prompt.md, fallback-questions.md,
│                                    # few-shot-examples/{load-base-map-v6.md, load-base-map-v5.md,
│                                    # buffer-analysis-query-v6.md, buffer-analysis-query-v5.md,
│                                    # load-vector-tile.md, load-wmts.md, load-wms.md, rest-data-fgb.md}
├── rules/                           # intent-mapping.json, url-patterns.json, param-defaults.json,
│                                    # coordinate-system.md, error-handling.md, version-routing.md
├── scripts/                         # API/examples 检索 CLI 和 SQLite 运行时辅助模块
└── templates/
    ├── v5/
    │   └── index.html               # 最小 MapLibreGL v5 HTML 模板（普通 script + 全局）
    └── v6/
        └── index.html               # 最小 MapLibreGL v6 HTML 模板（import map + ESM）
```

`metadata/` 下三套声明按版本定向检索：v5 用 `maplibre-gl-enhance/`（含原生 API、enhance 扩展与 `style-spec.json` 样式规范 v8），v6 用 `maplibre-gl-v6/`（核心原生 API）与 `maplibre-gl-enhance-v6/`（enhance 扩展与命名导出 `CRS`）。三者都不能代替 iClient 的 SQLite API 索引，不要整份读入上下文。

CDN 地址与版本号的唯一数据源是 `rules/param-defaults.json` 的 `cdns` 段（`v5` / `v6` 两个 profile），不要猜测或更改。

## 工作流

```text
用户请求
  ↓
判定 maplibre-gl 版本（rules/version-routing.md；用户未指定时默认 v6）
  ↓
识别意图（rules/intent-mapping.json）与数据/服务类型，确认 URL 格式
  ↓
检索 iClient API（scripts/query-api.mjs）
  ↓
检索对应 modules/ 与 examples/maplibregl/，检查坐标系、URL 和参数默认值
  ↓
按版本定向检索 metadata/（v5 → maplibre-gl-enhance/；v6 → maplibre-gl-v6/ 与 maplibre-gl-enhance-v6/），仍不足时只查 build/jsdocs/maplibregl/docs.json 相关定义
  ↓
参数缺失 → 按 prompts/fallback-questions.md 补问
  ↓
生成完整 HTML 或代码片段，并检查对应版本的 MapLibreGL 特有约束
  ↓
说明保存运行方式、需替换的值与跨域（CORS）要求
```

### 各目录职责

| 场景 | 来源 | 说明 |
|------|------|------|
| 类名、方法名、参数和返回值 | SQLite FTS5 查询 CLI | iClient MapLibreGL API 权威来源（v5 / v6 通用） |
| examples 原文、include 标记和插件资源 | `assets/iclient-maplibregl-examples.sqlite` | 从 examples 与 include helper 构建 |
| 版本判定、差异矩阵与加载组合 | `rules/version-routing.md` | v5 / v6 分支的唯一判定依据 |
| v5 原生与 enhance 类型、样式字段 | `metadata/maplibre-gl-enhance/` | 原生 `maplibregl.*` 与 v5 enhance 扩展；不含 iClient 业务 API |
| v6 核心原生类型 | `metadata/maplibre-gl-v6/` | `maplibre-gl` 6.14.0 声明 |
| v6 enhance 与 CRS 类型 | `metadata/maplibre-gl-enhance-v6/` | enhance 6.14.0 扩展与命名导出 `CRS` |
| 高频代码模式 | `modules/` | 地图、图层、查询、缓冲分析与 L7 场景（默认 v6 写法） |
| 坐标、URL、错误约束 | `rules/` | 代码生成前校验 |
| CDN、API 选择和响应规范 | `prompts/system-prompt.md` | 生成行为约束 |
| HTML 骨架 | `templates/v5/index.html`、`templates/v6/index.html` | v5 普通 script + 全局；v6 import map + ESM |

## 工作时必须遵守的 MapLibreGL 规则

以下规则两版通用：

- 命名空间是 `maplibregl`，不是 `mapboxgl`；不要混用 MapboxGL 资源包或 Mapbox 专属 API。
- iServer REST Map URL（`/rest/maps/{mapName}`）使用 `initMap(url, options)`；该方法返回解析为 `{ map }` 的 Promise，地图样式可能仍在加载，添加数据源或图层前应注册 `load` 监听器。页面必须提供 `<div id="map">`。
- 空白或自定义 MapLibre 样式、以及非 REST 底图使用 `new maplibregl.Map(...)` 并提供有效样式；不要对无关服务 URL 调用 `initMap`。
- 使用 `map.addSource()` 和 `map.addLayer()` 添加 GeoJSON；除非明确采用经核实支持的转换方式，坐标必须使用 WGS84 经纬度顺序 `[longitude, latitude]`。
- REST Data（`/rest/data`）使用 `FeatureService`；REST Map（`/rest/maps/`）使用 `QueryService`。编写查询前，先从匹配示例中核实服务参数和结果路径。
- 栅格或矢量瓦片叠加必须使用与地图兼容的数据源定义和投影；不要臆造瓦片模板、图层名称、服务参数或凭据。
- `WMTS` / `WMS` 使用 `modules/utils/ogc-capabilities.md` 的 Capabilities 工具，只在生成的页面代码中显式调用，不在技能加载或 URL 识别阶段自动请求；页面需按工具说明加载 `fast-xml-parser`，并以 `type: 'raster'` 的 source 和 layer 添加服务图层。WMS 目前只生成适用于 EPSG:3857 的 `{bbox-epsg-3857}` 模板；WMTS 仅支持能够安全映射到 `{z}/{x}/{y}` 的连续瓦片矩阵；工具不支持时应明确报错，不得猜测投影或缩放级别。
- 使用 `L7Layer` 时两版都**无条件**加载 `maplibregl-l7-render`（iClient 不内置 L7）：v5 用全局 `L7`，v6 用 `setL7Render(renderModule)` 注入；核心固定用 enhance（render 每帧调用 `map.getCRS()`，普通核心会报错），详见 [l7-layer.md](./modules/mapping/l7-layer.md)。
- 使用 `.catch(...)`、错误事件监听器或仓库已有的回调错误处理方式显式报告异步错误，不要静默吞掉错误。

**v5 专属规则**

- 业务 API 为全局 `maplibregl.supermap.*`；核心、enhance 与 iClient 按普通 `<script>` 顺序加载，`iclient-maplibregl-es6.min.js` 必须最后（依赖全局 `maplibregl`）。
- 核心固定 enhance `5.9.0-2` 普通脚本；仅在原生 EPSG:4326 显示（`CRS.EPSG4326`）或 3857/4326 之外的自定义投影时才需要 enhance，4326 服务接受动态投影到 3857 出图时不需要。

**v6 专属规则**

- 核心必须 `import * as maplibregl from 'maplibre-gl'`（v6 无 default 导出）；iClient 业务类从 `iclient-maplibregl.mjs` 具名导入，不存在 `window.maplibregl` 全局，业务代码里也不写 `maplibregl.supermap.*` 前缀。
- `<script type="importmap">` 必须在所有 `type="module"` 脚本之前；页面必须经 http(s) 访问（`file://` 下 module worker 被拦截）。
- v6 页面与 iClient 内部的裸名 `maplibre-gl` 必须指向同一 URL（单例），不要同时加载两份核心；`LogoControl` 在 v6 改名为具名导出 `Logo`。
- 需要原生 4326 显示、自定义投影或 L7 时，import map 把裸名 `maplibre-gl` **替换**为 enhance `6.14.0` mjs（不是新增映射），页面 `maplibregl.CRS` 随之可用。
- `iclient-maplibregl.mjs` 随 iClient 12.2.0 正式发布后在 CDN 可用；发布前用相对路径 `../../dist/maplibregl/iclient-maplibregl.mjs` 自测，不要因此降级 v5。
- 页面无法改成 module 时可用 UMD 桥接（module 内 `import * as ns` 后 `window.maplibregl = { ...ns }`，再串行加载 `iclient-maplibregl.js`），写法见版本路由规则第 5 节。
- v6 特有报错排查见 [错误处理规则](./rules/error-handling.md) 第 7 节。

## 限制与指南

### modules 的范围

- **包含**：地图初始化、空白地图、GeoJSON、矢量瓦片、WMTS/WMS、L7 可视化、REST Data 矢量瓦片、REST Data FGB 查询结果、REST Map/Data 查询、缓冲区分析、Capabilities 检查
- **不包含**：叠加分析、插值分析、量算、网络分析、全部低频专题图等；使用 API 检索 CLI 查明接口后按需生成

### 模块新增标准

- 高频且稳定的业务模式，或补齐核心工作流缺口
- 示例需基于 `src/maplibregl/**`、`src/common/**` 与 `examples/maplibregl/**` 的真实 API
- Leaflet / MapboxGL API 不能机械替换为 MapLibreGL；需按 MapLibreGL 事件、坐标、图层模型重写
- 模块代码默认按 **v6 具名导入**写法编写（v6 为默认版本），需要 v5 时按版本路由规则第 4 节还原为 `maplibregl.supermap.*` 全局写法

### 开发原则

- **API 索引优先**：模块未覆盖的接口用 `node scripts/query-api.mjs get <ClassName> --member <method>` 查证。
- **版本先判定**：先确定 v5 还是 v6，再决定依赖加载、导入方式与类型定义来源；不要在同一个页面混用两版产物。
- **类型与样式规范辅助**：原生 API、enhance 扩展和样式字段按版本查 `metadata/`；iClient 业务 API 仍以 SQLite API 记录为准。
- **只描述 MapLibreGL 支持的行为**：不要生成 `L.*`、`mapboxgl.*` 调用或 Mapbox 专属参数；不要使用仅供官方示例页的 `dist/maplibregl/include-maplibregl.js`。
- **默认输出完整 HTML**：脚本、样式表、样式对象和 DOM 元素都必须存在，不得保留「在此处添加代码」类占位注释；用户专属 URL、数据集名称和凭据必须明确标出。
- **v6 输出前自检**：不出现 `iclient-maplibregl-es6.min.js` / `iclient-maplibregl.js` 普通 script（UMD 桥接除外）；import map 在 module 脚本之前；核心为 `import * as`；业务代码无 `maplibregl.supermap.` 前缀且业务类全部在 mjs 的 `import { ... }` 列表中。
- **错误显式处理**：异步服务调用应为 Promise 增加 `.catch()` 或使用 `try/catch`，不要吞掉请求错误。
- **CDN 固定版本**：v5 核心固定 enhance `5.9.0-2` + `iclient-maplibregl-es6.min.js`；v6 核心固定 `6.14.0` mjs + `iclient-maplibregl.mjs` + 配套 CSS；版本号以 `rules/param-defaults.json` 的 `cdns` 段为准。

## 许可
Copyright© 2000 SuperMap Software Co.Ltd. All rights reserved.
许可：Apache-2.0，完整条款见 [LICENSE.txt](LICENSE.txt)。