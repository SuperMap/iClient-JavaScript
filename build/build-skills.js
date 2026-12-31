const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const platforms = ['mapboxgl', 'leaflet', 'openlayers', 'maplibregl'];
const args = process.argv.slice(2);

if (args.length > 1) {
    throw new Error(`Usage: node build/build-skills.js [platform|all]. Available: ${platforms.join(', ')}, all`);
}

const target = args[0] || 'all';
if (target !== 'all' && !platforms.includes(target)) {
    throw new Error(`Unknown platform: ${target}. Available: ${platforms.join(', ')}, all`);
}

const docsScript = path.join(__dirname, 'build-docs-json.js');
const indexScript = path.join(__dirname, 'build-skills-api-json.mjs');
const examplesIndexScript = path.join(__dirname, 'build-skills-examples-json.mjs');
const projectRoot = path.resolve(__dirname, '..');
const targets = target === 'all' ? platforms : [target];

function buildOpenLayersTypes() {
    const metadataDir = path.join(projectRoot, 'skills', 'openlayers', 'metadata');
    const sourceDeclaration = path.join(projectRoot, 'node_modules', 'ol', 'dist', 'ol.d.ts');
    const generator = path.join(projectRoot, 'node_modules', 'dts-bundle-generator', 'dist', 'bin', 'dts-bundle-generator.js');
    const tsconfig = path.join(__dirname, 'tsconfig.openlayers-types.json');
    const outputDeclaration = path.join(metadataDir, 'index.d.ts');

    if (!fs.existsSync(sourceDeclaration)) {
        throw new Error(`OpenLayers bundled declaration not found: ${sourceDeclaration}`);
    }
    if (!fs.existsSync(generator)) {
        throw new Error(`dts-bundle-generator not found: ${generator}`);
    }

    fs.mkdirSync(metadataDir, { recursive: true });
    execFileSync(process.execPath, [
        generator,
        '--no-check',
        '--project',
        tsconfig,
        '--allow-unresolved-import-types',
        '--external-inlines=ol',
        '-o',
        outputDeclaration,
        sourceDeclaration
    ], { cwd: projectRoot, stdio: 'inherit' });
    fs.copyFileSync(sourceDeclaration, path.join(metadataDir, 'ol.d.ts'));
}

for (const platform of targets) {
    if (platform === 'openlayers') {
        buildOpenLayersTypes();
    }
    execFileSync(process.execPath, [docsScript, platform], { stdio: 'inherit' });
    execFileSync(process.execPath, [indexScript, platform], { stdio: 'inherit' });
    execFileSync(process.execPath, [examplesIndexScript, platform], { stdio: 'inherit' });
}
