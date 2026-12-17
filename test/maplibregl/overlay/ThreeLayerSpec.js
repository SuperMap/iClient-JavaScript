import THREE, {MeshPhongMaterial, Mesh, PointLight, BoxBufferGeometry} from 'three';
import {ThreeLayer} from '../../../src/maplibregl/overlay/ThreeLayer';
import * as maplibregl from 'maplibre-gl';


maplibregl.accessToken = 'pk.eyJ1IjoibW9ua2VyIiwiYSI6ImNpd2Z6aTE5YTAwdHEyb2tpOWs2ZzRydmoifQ.LwQMRArUP8Q9P7QApuOIHg';
describe('maplibregl_ThreeLayer', () => {
    var originalTimeout;
    var testDiv, map, threeLayer;
    beforeAll(() => {
        testDiv = window.document.createElement("div");
        testDiv.setAttribute("id", "map");
        testDiv.style.styleFloat = "left";
        testDiv.style.marginLeft = "8px";
        testDiv.style.marginTop = "50px";
        testDiv.style.width = "500px";
        testDiv.style.height = "500px";
        window.document.body.appendChild(testDiv);
        map = new maplibregl.Map({
            container: 'map',
            style: {
                version: 8,
                sources: {
                  'raster-tiles': {
                    type: 'raster',
                    tiles: [GlobeParameter.ChinaURL + '/zxyTileImage.png?z={z}&x={x}&y={y}'],
                    tileSize: 256
                  }
                },
                layers: [
                  {
                    id: 'simple-tiles',
                    type: 'raster',
                    source: 'raster-tiles',
                    minzoom: 0,
                    maxzoom: 22
                  }
                ]
              },
            center: [13.413952, 52.531913],
            zoom: 16.000000000000004,
            pitch: 33.2
        });
    });
    beforeEach(() => {
        originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 50000;
    });
    afterEach(() => {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
    });
    afterAll(() => {
        try {
            document.body.removeChild(testDiv);
        } catch (error) {
            console.log('three afterAll error', error);
        }
        
    });

    it('initialize', (done) => {

        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.414062, 52.531902],
            [13.413939, 52.531944],
            [13.41393, 52.531936],
            [13.413952, 52.531913],
            [13.41391, 52.531869],
            [13.41383, 52.531897],
            [13.413878, 52.531952],
            [13.413977, 52.532063]
        ];
        threeLayer = new ThreeLayer('three');
        threeLayer.onAdd(map);

        setTimeout(() => {
            expect(threeLayer._map).not.toBeNull();
            expect(threeLayer.renderer).not.toBeNull();
            expect(threeLayer.renderer.scene).not.toBeNull();
            expect(threeLayer.renderer.camera).not.toBeNull();
            expect(threeLayer.getScene()).not.toBeNull();
            expect(threeLayer.getCamera()).not.toBeNull();
            expect(threeLayer.getThreeRenderer()).not.toBeNull();
            done();
        }, 0)
    });

    it('setPosition', () => {
        var geometry = new BoxBufferGeometry(200000, 200000, 16);
        var material = new MeshPhongMaterial({color: 0x22ff00, opacity: 0.7});
        var mesh = new Mesh(geometry, material);
        threeLayer.setPosition(mesh, map.getCenter());

        expect(mesh.position).not.toBeNull();
        expect(mesh.position.x).toBeCloseTo(5001083.780391823, 5);
        expect(mesh.position.y).toBeCloseTo(-23098767.683694128, 5);
        expect(mesh.position.z).toBe(0);
    });

    it('getCanvasContainer', () => {
        var container = threeLayer.getCanvasContainer();
        expect(container).not.toBeNull();
    });
    it('getCanvas', () => {
        var canvas = threeLayer.getCanvas();
        expect(canvas).not.toBeNull();
    });

    it('remove', () => {
        threeLayer.remove();
        expect(threeLayer._map).toBeNull();
        expect(threeLayer.renderer).not.toBeNull();
        expect(threeLayer.renderer.context).toBeNull();
        expect(threeLayer.renderer.canvas).toBeNull();
        expect(threeLayer.renderer.container).toBeNull();
    });

    it('toThreeShape', () => {
        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.414062, 52.531902],
            [13.413939, 52.531944],
            [13.41393, 52.531936],
            [13.413952, 52.531913],
            [13.41391, 52.531869],
            [13.41383, 52.531897],
            [13.413878, 52.531952],
            [13.413977, 52.532063]
        ];
        var shape = threeLayer.toThreeShape(coordinates);
        expect(shape).not.toBeNull();
    });

    it('addObject getScene', () => {
        const object3D = new THREE.Object3D();
        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.414062, 52.531902],
            [13.413939, 52.531944],
            [13.41393, 52.531936],
            [13.413952, 52.531913],
            [13.41391, 52.531869],
            [13.41383, 52.531897],
            [13.413878, 52.531952],
            [13.413977, 52.532063]
        ];
        threeLayer.addObject(object3D, coordinates);
        expect(threeLayer.getScene()).not.toBeNull();
    });

    it('clearMesh clearAll', () => {
        expect(threeLayer.clearMesh()).not.toBeNull();
        expect(threeLayer.clearAll()).not.toBeNull();
        expect(threeLayer.clearAll()).not.toBeNull();
    });

    it('lngLatToPosition distanceToThreeVector3', () => {
        expect(threeLayer.lngLatToPosition([0.1, 0.2])).not.toBeNull();
        expect(threeLayer.distanceToThreeVector3(1,2, [0.1, 0.2])).not.toBeNull();
    });

    it('removeDuplicatedCoordinates', () => {
        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.413977, 52.532063]
        ];
        expect(threeLayer.removeDuplicatedCoordinates(coordinates).length).toBe(2);
    });

    it('getCoordinatesCenter', () => {
        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.413977, 52.532063]
        ];
        expect(threeLayer.getCoordinatesCenter(coordinates)).not.toBeNull();
    });

    it('render _update draw', () => {
        var threeLayer1 = new ThreeLayer('three1');
        threeLayer1.onAdd(map);
        threeLayer1.render();
        expect(threeLayer1.draw()).not.toBeNull();
    });

    it('toThreeMesh', () => {
        var coordinates = [
            [13.413977, 52.532063],
            [13.414156, 52.532003],
            [13.414062, 52.531902],
            [13.413939, 52.531944],
            [13.41393, 52.531936],
            [13.413952, 52.531913],
            [13.41391, 52.531869],
            [13.41383, 52.531897],
            [13.413878, 52.531952],
            [13.413977, 52.532063]
        ];
        var shape = threeLayer.toThreeMesh(coordinates, 10, new THREE.Material(), true);
        expect(shape).not.toBeNull();
    });
});