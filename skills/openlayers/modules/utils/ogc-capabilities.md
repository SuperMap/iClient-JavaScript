---
name: 'ogcCapabilities'
description: '使用 OpenLayers WMS/WMTS Capabilities parser 检查服务图层和瓦片矩阵'
---

# OGC Capabilities 检查与 OpenLayers 图层配置

使用 WMS/WMTS 前先从 `GetCapabilities` 核对图层标识、格式、坐标系和瓦片矩阵；不要凭 URL 或标题猜测请求参数。

## 识别服务和地址

| 服务 | 常见 iServer 地址 | 图层类 |
|------|-------------------|--------|
| WMS | `/iserver/services/{service}/wms111/{mapName}` | `ol.source.TileWMS` + `ol.layer.Tile` |
| WMTS | `/iserver/services/{service}/wmts100` | `ol.source.WMTS` + `ol.layer.Tile` |

Capabilities 查询参数：

```text
WMS:  ?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetCapabilities
WMTS: ?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetCapabilities
```

不要把 MapboxGL `{bbox-epsg-3857}` 瓦片模板直接用于 OpenLayers；WMS/WMTS 请求应交给对应 source 构造。

## 在浏览器中请求 XML

```javascript
async function fetchCapabilities(url) {
  var response = await fetch(url);
  if (!response.ok) {
    throw new Error('GetCapabilities 请求失败：HTTP ' + response.status);
  }
  var xml = await response.text();
  if (!xml.trim()) throw new Error('GetCapabilities 返回空内容');
  return xml;
}
```

调用时传入完整的 GetCapabilities URL。跨域部署需要服务端允许页面来源访问；浏览器 CORS 限制不能通过 JavaScript 绕过，生产环境如需代理应使用受控的同源代理。

## WMS：读取图层名并渲染

WMS 图层需使用 Capabilities 中的 `Name` 作为 `LAYERS`，不是展示用的 `Title`。

```javascript
fetchCapabilities(wmsCapabilitiesUrl)
  .then(function (xml) {
    var capabilities = new ol.format.WMSCapabilities().read(xml);
    if (!capabilities || !capabilities.Capability || !capabilities.Capability.Layer) {
      throw new Error('响应不是有效的 WMS GetCapabilities');
    }
    var rootLayer = capabilities.Capability.Layer;
    var layers = [];
    function collectNamedLayers(layer) {
      if (layer.Name) layers.push(layer);
      (layer.Layer || []).forEach(collectNamedLayers);
    }
    collectNamedLayers(rootLayer);
    console.log('WMS 图层信息：', layers);

    var layerName = layers[0] && layers[0].Name;
    if (!layerName) throw new Error('WMS Capabilities 中没有可用图层 Name');
    map.addLayer(new ol.layer.Tile({
      source: new ol.source.TileWMS({
        url: wmsUrl,
        params: {
          LAYERS: layerName,
          FORMAT: 'image/png',
          TRANSPARENT: true
        }
      })
    }));
  })
  .catch(function (error) {
    console.error('读取 WMS Capabilities 失败：', error);
  });
```

若服务只有根 Layer 或嵌套子图层，应按 Capabilities 返回的 Layer 结构选择有效 `Name`；具体 WMS 参数见 [WMS.md](../mapping/WMS.md)。

## WMTS：读取图层与矩阵集信息

```javascript
fetchCapabilities(wmtsCapabilitiesUrl)
  .then(function (xml) {
    var capabilities = new ol.format.WMTSCapabilities().read(xml);
    var options = ol.source.WMTS.optionsFromCapabilities(capabilities, {
      layer: 'China',
      matrixSet: 'GoogleMapsCompatible_China'
    });
    if (!options) throw new Error('指定的 layer 或 matrixSet 不存在');
    console.log('WMTS source options：', options);
    map.addLayer(new ol.layer.Tile({
      source: new ol.source.WMTS(options)
    }));
  })
  .catch(function (error) {
    console.error('读取 WMTS Capabilities 失败：', error);
  });
```

检查图层 `Identifier`、`TileMatrixSetLink`、`Style`、`Format` 与 `SupportedCRS`。由 `optionsFromCapabilities` 生成的 TileGrid 仍须与地图 View 投影兼容；详见 [WMTS.md](../mapping/WMTS.md)。

## 最小配置原则

- **已知 WMS 图层名**：直接使用 `ol.source.TileWMS({ url, params: { LAYERS, FORMAT } })`，不必重复解析 Capabilities。
- **已知 WMTS 的 layer / matrixSet**：使用 `ol.source.WMTS.optionsFromCapabilities` 生成 options，不手工猜测矩阵标识。
- Capabilities 加载失败时报告 HTTP 状态或 CORS 错误；不要静默改用未经验证的参数。
- 配置完成后检查 GetMap/GetTile 请求中的服务版本、CRS、matrixSet 和瓦片网格。
