import {
  LAYER_SOURCE_TYPE,
  isBoundsRefreshableSource,
  getLayerBounds
} from '../../../../src/common/mapping/utils/ServiceBoundsUtil';
import { FetchRequest } from '../../../../src/common/util/FetchRequest';
import { registerProjection } from '../../../../src/common/mapping/utils/epsg-define';
import proj4 from 'proj4';

describe('ServiceBoundsUtil', () => {
  const IPORTAL = 'http://example.com/iportal/';
  const WKT_4548 = 'PROJCS["China_2000_3_DEGREE_GK_Zone_39N",GEOGCS["GCS_China_2000",DATUM["D_China_2000",SPHEROID["CGCS2000",6378137.0,298.257222101,AUTHORITY["EPSG","7044"]]],PRIMEM["Greenwich",0.0,AUTHORITY["EPSG","8901"]],UNIT["DEGREE",0.017453292519943295],AUTHORITY["EPSG","4490"]],PROJECTION["Transverse_Mercator",AUTHORITY["EPSG","9807"]],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",117.0],PARAMETER["Latitude_Of_Origin",0.0],PARAMETER["Scale_Factor",1.0],UNIT["METER",1.0],AUTHORITY["EPSG","4548"]]';

  const datas = [{
    url: 'http://example.com/iserver/rest/data/datasources/name/World',
    datasets: [
      { msDatasetId: 'structured-1', datasetId: '123' },
      { msDatasetId: 'rest-1', datasetName: 'countries' },
      { msDatasetId: 'no-id' }
    ]
  }];

  const WMS_CAPABILITIES = `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities version="1.3.0">
  <Capability>
    <Layer>
      <Title>root</Title>
      <Layer>
        <Title>roads</Title>
        <Name>roads</Name>
        <EX_GeographicBoundingBox>
          <westBoundLongitude>90</westBoundLongitude>
          <southBoundLatitude>20</southBoundLatitude>
          <eastBoundLongitude>130</eastBoundLongitude>
          <northBoundLatitude>45</northBoundLatitude>
        </EX_GeographicBoundingBox>
      </Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>`;

  const WMS_111_CAPABILITIES = `<?xml version="1.0" encoding="UTF-8"?>
<WMT_MS_Capabilities version="1.1.1">
  <Capability>
    <Layer>
      <Name>roads</Name>
      <LatLonBoundingBox minx="100" miny="10" maxx="120" maxy="30"/>
    </Layer>
  </Capability>
</WMT_MS_Capabilities>`;

  const WMTS_CAPABILITIES = `<?xml version="1.0" encoding="UTF-8"?>
<Capabilities xmlns:ows="http://www.opengis.net/ows/1.1">
  <Contents>
    <Layer>
      <ows:Identifier>base</ows:Identifier>
      <ows:WGS84BoundingBox>
        <ows:LowerCorner>70 10</ows:LowerCorner>
        <ows:UpperCorner>140 50</ows:UpperCorner>
      </ows:WGS84BoundingBox>
    </Layer>
    <Layer>
      <ows:Identifier>other</ows:Identifier>
      <ows:WGS84BoundingBox>
        <ows:LowerCorner>1 2</ows:LowerCorner>
        <ows:UpperCorner>3 4</ows:UpperCorner>
      </ows:WGS84BoundingBox>
    </Layer>
  </Contents>
</Capabilities>`;

  function jsonResponse(data) {
    return Promise.resolve(new Response(JSON.stringify(data)));
  }

  function textResponse(text) {
    return Promise.resolve(new Response(text));
  }

  function mockFetch(handler) {
    return spyOn(FetchRequest, 'get').and.callFake(handler);
  }

  let originalEpsg4548;

  beforeEach(() => {
    originalEpsg4548 = proj4.defs('EPSG:4548');
  });

  afterEach(() => {
    proj4.defs('EPSG:4548', originalEpsg4548);
  });

  function tileSource(url) {
    return { tiles: [url] };
  }

  describe('LAYER_SOURCE_TYPE', () => {
    it('should expose frozen source type constants', () => {
      expect(Object.isFrozen(LAYER_SOURCE_TYPE)).toBe(true);
      expect(LAYER_SOURCE_TYPE).toEqual({
        TILE: 'TileService',
        WMTS: 'WMTSService',
        WMS: 'WMSService',
        DATA: 'Data',
        GEOJSON: 'Geojson',
        DATA_SERVICE: 'DataService',
        VECTOR_TILE: 'VectorTileService',
        IMAGE_TILE: 'ImageTileService'
      });
    });
  });

  describe('isBoundsRefreshableSource', () => {
    it('should accept the six refreshable source types', () => {
      [
        LAYER_SOURCE_TYPE.WMS,
        LAYER_SOURCE_TYPE.WMTS,
        LAYER_SOURCE_TYPE.DATA,
        LAYER_SOURCE_TYPE.DATA_SERVICE,
        LAYER_SOURCE_TYPE.TILE,
        LAYER_SOURCE_TYPE.VECTOR_TILE
      ].forEach((type) => {
        expect(isBoundsRefreshableSource(type)).toBe(true);
      });
    });

    it('should reject other and missing source types', () => {
      [LAYER_SOURCE_TYPE.GEOJSON, LAYER_SOURCE_TYPE.IMAGE_TILE, 'unknown', '', null, undefined].forEach((type) => {
        expect(isBoundsRefreshableSource(type)).toBe(false);
      });
    });
  });

  describe('getLayerBounds', () => {
    describe('common guards', () => {
      it('should return undefined without a request for unsupported source types', async () => {
        const fetchSpy = mockFetch(() => Promise.reject(new Error('should not request')));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.GEOJSON,
          source: tileSource('http://example.com/wms')
        });

        expect(bounds).toBeUndefined();
        expect(fetchSpy).not.toHaveBeenCalled();
      });

      it('should return undefined when a service source has no usable tile url', async () => {
        const fetchSpy = mockFetch(() => Promise.reject(new Error('should not request')));
        const cases = [
          undefined,
          {},
          { tiles: [] },
          tileSource('/relative/{z}/{x}/{y}.png'),
          { tiles: [{ url: 'http://example.com/rest/maps/A/{z}/{x}/{y}.png' }] }
        ];
        for (const source of cases) {
          const bounds = await getLayerBounds({ layerSourceType: LAYER_SOURCE_TYPE.WMS, source });
          expect(bounds).toBeUndefined();
        }
        expect(fetchSpy).not.toHaveBeenCalled();
      });

      it('should swallow request failures and return undefined', async () => {
        mockFetch(() => Promise.reject(new Error('network down')));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL }
        });

        expect(bounds).toBeUndefined();
      });
    });

    describe('structured data', () => {
      it('should fetch structureddata.json and normalize an object extent', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({
          extent: { left: 10, bottom: 20, right: 30, top: 40 },
          epsgCode: 4490
        }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL }
        });

        expect(bounds).toEqual([10, 20, 30, 40]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe(`${IPORTAL}web/datas/123/structureddata.json`);
      });

      it('should not require tiles for dataset sources', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({ extent: [1, 2, 3, 4], epsgCode: 4326 }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          source: undefined,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL }
        });

        expect(bounds).toEqual([1, 2, 3, 4]);
        expect(fetchSpy.calls.count()).toBe(1);
      });

      it('should return undefined when dataset, datasetId or server is missing', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({ extent: [1, 2, 3, 4], epsgCode: 4326 }));
        const base = {
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          datas,
          options: { server: IPORTAL }
        };

        expect(await getLayerBounds({ ...base, msDatasetId: 'missing' })).toBeUndefined();
        expect(await getLayerBounds({
          ...base,
          msDatasetId: 'no-id',
          options: {}
        })).toBeUndefined();
        expect(fetchSpy).not.toHaveBeenCalled();
      });

      it('should reject an invalid extent', async () => {
        mockFetch(() => jsonResponse({ extent: [1, 2, 3, 'oops'], epsgCode: 4326 }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL }
        });

        expect(bounds).toBeUndefined();
      });
    });

    describe('REST data service', () => {
      it('should append the dataset name and credential to the datasource url', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({
          datasetInfo: {
            bounds: [10, 20, 30, 40],
            prjCoordSys: { epsgCode: 4326 }
          }
        }));
        const restDatas = [{
          ...datas[0],
          withCredential: { key: 'token', value: 'abc' }
        }];

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA_SERVICE,
          msDatasetId: 'rest-1',
          datas: restDatas,
          options: {}
        });

        expect(bounds).toEqual([10, 20, 30, 40]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe(
          'http://example.com/iserver/rest/data/datasources/name/World/datasets/name/countries?token=abc'
        );
      });

      it('should not require tiles and should skip datasets without a name', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({ datasetInfo: { bounds: [1, 2, 3, 4] } }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA_SERVICE,
          msDatasetId: 'no-id',
          datas
        });
        expect(bounds).toBeUndefined();
        expect(fetchSpy).not.toHaveBeenCalled();

        const found = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA_SERVICE,
          msDatasetId: 'rest-1',
          datas,
          options: {}
        });
        expect(found).toEqual([1, 2, 3, 4]);
      });
    });

    describe('WMS', () => {
      it('should build a case-insensitive capabilities url and parse a nested geographic bbox', async () => {
        const fetchSpy = mockFetch(() => textResponse(WMS_CAPABILITIES));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMS,
          source: tileSource('http://example.com/wms?SERVICE=WMS&Version=1.3.0&LAYERS=roads&TOKEN=t123')
        });

        expect(bounds).toEqual([90, 20, 130, 45]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe(
          'http://example.com/wms?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0&token=t123'
        );
      });

      it('should fall back to LatLonBoundingBox for WMS 1.1.1', async () => {
        mockFetch(() => textResponse(WMS_111_CAPABILITIES));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMS,
          source: tileSource('http://example.com/wms?layers=roads')
        });

        expect(bounds).toEqual([100, 10, 120, 30]);
      });

      it('should use the first root layer when no layer name matches', async () => {
        const capabilities = `<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities version="1.3.0">
  <Capability>
    <Layer>
      <Title>root</Title>
      <EX_GeographicBoundingBox>
        <westBoundLongitude>-180</westBoundLongitude>
        <southBoundLatitude>-90</southBoundLatitude>
        <eastBoundLongitude>180</eastBoundLongitude>
        <northBoundLatitude>90</northBoundLatitude>
      </EX_GeographicBoundingBox>
    </Layer>
  </Capability>
</WMS_Capabilities>`;
        mockFetch(() => textResponse(capabilities));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMS,
          source: tileSource('http://example.com/wms?layers=missing')
        });

        expect(bounds).toEqual([-180, -90, 180, 90]);
      });

      it('should return undefined when capabilities contain no bounding box', async () => {
        mockFetch(() => textResponse('<WMS_Capabilities><Capability><Layer><Name>roads</Name></Layer></Capability></WMS_Capabilities>'));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMS,
          source: tileSource('http://example.com/wms?layers=roads')
        });

        expect(bounds).toBeUndefined();
      });
    });

    describe('WMTS', () => {
      it('should match the layer parameter and read WGS84BoundingBox corners', async () => {
        const fetchSpy = mockFetch(() => textResponse(WMTS_CAPABILITIES));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMTS,
          source: tileSource('http://example.com/wmts?layer=base&token=t123')
        });

        expect(bounds).toEqual([70, 10, 140, 50]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe(
          'http://example.com/wmts?SERVICE=WMTS&REQUEST=GetCapabilities&VERSION=1.0.0&token=t123'
        );
      });

      it('should return undefined when the requested layer is absent', async () => {
        mockFetch(() => textResponse(WMTS_CAPABILITIES));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.WMTS,
          source: tileSource('http://example.com/wmts?layer=missing')
        });

        expect(bounds).toBeUndefined();
      });
    });

    describe('tile and vector tile services', () => {
      it('should skip ZXY tiles without a request', async () => {
        const fetchSpy = mockFetch(() => Promise.reject(new Error('should not request')));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/tiles/{z}/{x}/{y}.png')
        });

        expect(bounds).toBeUndefined();
        expect(fetchSpy).not.toHaveBeenCalled();
      });

      it('should read rest map info and return bounds as an object', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({
          bounds: { left: 10, bottom: 20, right: 30, top: 40 },
          // 真实地图信息 json 的坐标系在 prjCoordSys.epsgCode（可能是数值）
          prjCoordSys: { epsgCode: 4490 }
        }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/iserver/rest/maps/China/tile/{z}/{x}/{y}.png?token=t123')
        });

        expect(bounds).toEqual([10, 20, 30, 40]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe('http://example.com/iserver/rest/maps/China.json?token=t123');
      });

      it('should read restjsr vector tile map info', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({
          bounds: [10, 20, 30, 40],
          prjCoordSys: { epsgCode: 4326 }
        }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.VECTOR_TILE,
          source: tileSource('http://example.com/iserver/restjsr/v1/vectortile/maps/China/{z}/{x}/{y}.mvt')
        });

        expect(bounds).toEqual([10, 20, 30, 40]);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe('http://example.com/iserver/restjsr/v1/vectortile/maps/China.json');
      });

      it('should transform projected rest map bounds (e.g. EPSG:3857 meters) to 4326', async () => {
        mockFetch(() => jsonResponse({
          bounds: [12500000, 3000000, 13000000, 3500000],
          prjCoordSys: { epsgCode: 3857 }
        }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/iserver/rest/maps/China/tileimage.png'),
          options: { proj4 }
        });

        const leftBottom = proj4('EPSG:3857', 'EPSG:4326', [12500000, 3000000]);
        const rightTop = proj4('EPSG:3857', 'EPSG:4326', [13000000, 3500000]);
        expect(bounds[0]).toBeCloseTo(leftBottom[0], 6);
        expect(bounds[1]).toBeCloseTo(leftBottom[1], 6);
        expect(bounds[2]).toBeCloseTo(rightTop[0], 6);
        expect(bounds[3]).toBeCloseTo(rightTop[1], 6);
        // 必须落在经纬度范围内，不能把米制坐标原样返回
        expect(bounds[0]).toBeGreaterThan(-180);
        expect(bounds[2]).toBeLessThan(180);
      });

      it('should accept a string epsgCode and fall back to the top-level projection field', async () => {
        const fetchSpy = mockFetch(() => jsonResponse({
          bounds: [10, 20, 30, 40],
          prjCoordSys: { epsgCode: '4326' }
        }));

        const stringCode = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/iserver/rest/maps/StrCode/tileimage.png')
        });
        expect(stringCode).toEqual([10, 20, 30, 40]);

        fetchSpy.and.callFake(() => jsonResponse({
          bounds: [10, 20, 30, 40],
          projection: 'EPSG:4326'
        }));
        const fallback = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/iserver/rest/maps/OldField/tileimage.png')
        });
        expect(fallback).toEqual([10, 20, 30, 40]);
      });

      it('should return undefined for a rest url that is not a map service', async () => {
        const fetchSpy = mockFetch(() => Promise.reject(new Error('should not request')));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.TILE,
          source: tileSource('http://example.com/iserver/rest/services/World/tile/1/2/3.png')
        });

        expect(bounds).toBeUndefined();
        expect(fetchSpy).not.toHaveBeenCalled();
      });
    });

    describe('projection and request options', () => {
      it('should fetch WKT from the server and register it before transforming', async () => {
        const fetchSpy = mockFetch((url) => {
          if (url.indexOf('epsgcodes/4548.json') !== -1) {
            return jsonResponse({ wkt: WKT_4548 });
          }
          return jsonResponse({ extent: [478591, 3734142, 500000, 3800000], epsgCode: 4548 });
        });

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL, proj4 }
        });

        const expected = proj4('EPSG:4548', 'EPSG:4326', [478591, 3734142]);
        expect(fetchSpy.calls.count()).toBe(2);
        expect(bounds.length).toBe(4);
        expect(fetchSpy.calls.first().args[0]).toBe(`${IPORTAL}web/datas/123/structureddata.json`);
        expect(fetchSpy.calls.mostRecent().args[0]).toBe(`${IPORTAL}epsgcodes/4548.json`);
        expect(bounds[0]).toBeCloseTo(expected[0], 4);
        expect(bounds[1]).toBeCloseTo(expected[1], 4);
      });

      it('should return undefined for an unknown projection without a server or proj4', async () => {
        mockFetch(() => jsonResponse({ extent: [1, 2, 3, 4], epsgCode: 999999 }));
        const request = {
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas
        };

        expect(await getLayerBounds({ ...request, options: { server: IPORTAL } })).toBeUndefined();
        expect(await getLayerBounds({ ...request, options: { proj4 } })).toBeUndefined();
      });

      it('should transform bounds with an already registered projection', async () => {
        registerProjection('EPSG:4548', WKT_4548, proj4);
        const fetchSpy = mockFetch(() => jsonResponse({
          extent: [478591, 3734142, 500000, 3800000],
          epsgCode: 4548
        }));

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL, proj4 }
        });

        expect(bounds.length).toBe(4);
        expect(bounds[0]).toBeCloseTo(116.76898148293563, 4);
        expect(bounds[1]).toBeCloseTo(33.733651143352695, 4);
        expect(fetchSpy.calls.count()).toBe(1);
      });

      it('should return undefined when the server has no WKT for the projection', async () => {
        mockFetch((url) => {
          if (url.indexOf('epsgcodes/999996.json') !== -1) {
            return jsonResponse({});
          }
          return jsonResponse({ extent: [1, 2, 3, 4], epsgCode: 999996 });
        });
        spyOn(console, 'error');

        const bounds = await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: { server: IPORTAL, proj4 }
        });

        expect(bounds).toBeUndefined();
      });

      it('should pass credentials and request options through to FetchRequest', async () => {
        const handleUrlWithCredentials = jasmine.createSpy('handleUrlWithCredentials').and.returnValue('include');
        const fetchSpy = mockFetch(() => jsonResponse({ extent: [1, 2, 3, 4], epsgCode: 4326 }));
        const url = `${IPORTAL}web/datas/123/structureddata.json`;

        await getLayerBounds({
          layerSourceType: LAYER_SOURCE_TYPE.DATA,
          msDatasetId: 'structured-1',
          datas,
          options: {
            server: IPORTAL,
            webMapService: { handleUrlWithCredentials },
            requestOptions: { headers: { 'X-Test': '1' } }
          }
        });

        expect(handleUrlWithCredentials).toHaveBeenCalledWith(url);
        expect(fetchSpy.calls.mostRecent().args[2]).toEqual({
          withCredentials: 'include',
          withoutFormatSuffix: true,
          headers: { 'X-Test': '1' }
        });
      });
    });
  });
});
