import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createSearchFilter, SEARCH_FILTER_HASH_COUNT } from './skills-search-index-utils.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const platforms = {
  mapboxgl: {
    examplesDir: 'examples/mapboxgl',
    helperPath: 'dist/mapboxgl/include-mapboxgl.js'
  },
  leaflet: {
    examplesDir: 'examples/leaflet',
    helperPath: 'dist/leaflet/include-leaflet.js'
  },
  openlayers: {
    examplesDir: 'examples/openlayers',
    helperPath: 'dist/ol/include-ol.js'
  },
  maplibregl: {
    examplesDir: 'examples/maplibregl',
    helperPath: 'dist/maplibregl/include-maplibregl.js'
  }
};
const MAX_SHARD_BYTES = 400 * 1024;
const MAX_SINGLE_SOURCE_BYTES = 10 * 1024 * 1024;
const RESOURCE_EXTENSION = /\.(?:cjs|css|js|mjs)$/i;

function getHtmlFiles(directory) {
  const configPath = path.join(directory, 'config.js');
  if (!existsSync(configPath)) {throw new Error(`Example config not found: ${configPath}`);}
  const context = { window: {} };
  runInNewContext(readFileSync(configPath, 'utf8'), context, { filename: configPath, timeout: 1000 });
  const exampleConfig = context.exampleConfig;
  if (!exampleConfig || typeof exampleConfig !== 'object' || Array.isArray(exampleConfig)) {
    throw new Error(`Expected exampleConfig in ${configPath}`);
  }

  const fileNames = new Set();
  const visited = new Set();
  function collectFileNames(value) {
    if (!value || typeof value !== 'object' || visited.has(value)) {return;}
    visited.add(value);
    if (typeof value.fileName === 'string' && value.fileName.trim()) {
      fileNames.add(value.fileName.trim());
    }
    for (const child of Object.values(value)) {collectFileNames(child);}
  }
  collectFileNames(exampleConfig);
  if (fileNames.size === 0) {throw new Error(`No exposed examples found in ${configPath}`);}

  return [...fileNames].sort().map(fileName => {
    const relativePath = fileName.toLowerCase().endsWith('.html') ? fileName : `${fileName}.html`;
    const filePath = path.resolve(directory, relativePath);
    const relative = path.relative(directory, filePath);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`Invalid exposed example path in ${configPath}: ${fileName}`);
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      throw new Error(`Exposed example HTML not found: ${filePath}`);
    }
    return filePath;
  });
}

function getIncludeTokens(html) {
  const tokens = new Set();
  for (const [scriptTag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const includeMatch = scriptTag.match(/\binclude\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!includeMatch) {continue;}
    for (const token of (includeMatch[1] || includeMatch[2] || includeMatch[3]).split(',')) {
      const normalizedToken = token.trim();
      if (normalizedToken) {tokens.add(normalizedToken);}
    }
  }
  return [...tokens].sort();
}

function getDocumentTitle(html, filePath) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (!titleMatch) {return path.basename(filePath, path.extname(filePath));}
  const title = titleMatch[1]
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return title || path.basename(filePath, path.extname(filePath));
}

function parseHelperResources(helperSource, helperPath) {
  const includeConditions = [...helperSource.matchAll(
    /inArray\s*\(\s*includes\s*,\s*(['"])([^'"]+)\1\s*\)/g
  )];
  const resources = [];
  const resourcePattern = /input(CSS|Script)\s*\(\s*(libsurl|disturl|basePath)\s*\+\s*(['"])([^'"]+)\3\s*\)/g;
  for (let index = 0; index < includeConditions.length; index += 1) {
    const condition = includeConditions[index];
    const blockEnd = includeConditions[index + 1]?.index ?? helperSource.length;
    const block = helperSource.slice(condition.index, blockEnd);
    resourcePattern.lastIndex = 0;
    for (const resourceMatch of block.matchAll(resourcePattern)) {
      resources.push({
        include: condition[2],
        type: resourceMatch[1].toLowerCase() === 'css' ? 'css' : 'javascript',
        root: resourceMatch[2],
        path: resourceMatch[4],
        helper: helperPath,
        order: resources.length
      });
    }
  }
  return resources;
}

function toRepositoryPath(absolutePath) {
  const relativePath = path.relative(projectRoot, absolutePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {return null;}
  return relativePath.replace(/\\/g, '/');
}

function readTextFile(absolutePath, displayPath) {
  const bytes = readFileSync(absolutePath);
  if (bytes.includes(0)) {throw new Error(`Refusing to package a binary resource: ${displayPath}`);}
  return { bytes, content: bytes.toString('utf8') };
}

function getLocalResourceReferences(html, ownerPath) {
  const references = [];
  const attributePattern = /\b(?:src|href)\s*=\s*(["'])(.*?)\1/gi;
  for (const match of html.matchAll(attributePattern)) {
    const reference = match[2].trim();
    if (!RESOURCE_EXTENSION.test(reference.split(/[?#]/, 1)[0])) {continue;}
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(reference)) {continue;}
    const cleanReference = reference.split(/[?#]/, 1)[0];
    const absolutePath = cleanReference.startsWith('/')
      ? path.resolve(projectRoot, cleanReference.replace(/^\/+/, ''))
      : path.resolve(path.dirname(path.join(projectRoot, ownerPath)), cleanReference);
    const repositoryPath = toRepositoryPath(absolutePath);
    if (!repositoryPath) {continue;}
    references.push({ reference, repositoryPath, absolutePath });
  }
  return references;
}

function serializeJson(value) {
  return Buffer.from(JSON.stringify(value), 'utf8');
}

function writeAtomically(filePath, bytes) {
  const tempPath = `${filePath}.tmp-${process.pid}`;
  rmSync(tempPath, { force: true });
  writeFileSync(tempPath, bytes);
  renameSync(tempPath, filePath);
}

function verifyGeneratedAssets(platform, assetsDir, indexPath) {
  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  if (!index || index.schemaVersion !== 2 || index.platform !== platform ||
      typeof index.buildId !== 'string' || !Array.isArray(index.shards) ||
      !index.files || typeof index.files !== 'object' || Array.isArray(index.files) ||
      !index.searchIndex || index.searchIndex.file !== 'examples-search-index.json') {
    throw new Error(`Generated examples index structure is invalid for ${platform}.`);
  }

  const expectedBuildId = createHash('sha256').update(serializeJson(index.shards)).digest('hex');
  if (index.buildId !== expectedBuildId) {throw new Error(`Generated examples build ID mismatch for ${platform}.`);}
  const sourceFiles = new Set();
  for (const manifest of index.shards) {
    if (!manifest || typeof manifest.file !== 'string' || path.basename(manifest.file) !== manifest.file ||
        !Number.isInteger(manifest.bytes) || manifest.bytes < 0 ||
        !Number.isInteger(manifest.fileCount) || manifest.fileCount < 1 ||
        !Number.isInteger(manifest.recordCount) || manifest.recordCount < 0 ||
        typeof manifest.sha256 !== 'string') {
      throw new Error(`Generated examples shard metadata is invalid for ${platform}.`);
    }

    const bytes = readFileSync(path.join(assetsDir, manifest.file));
    if (bytes.length !== manifest.bytes ||
        createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
      throw new Error(`Generated examples shard integrity check failed: ${manifest.file}`);
    }
    const shard = JSON.parse(bytes.toString('utf8'));
    if (!shard || !Array.isArray(shard.files) || shard.files.length !== manifest.fileCount) {
      throw new Error(`Generated examples shard file count mismatch: ${manifest.file}`);
    }
    if (shard.files.length !== manifest.recordCount) {
      throw new Error(`Generated examples record count mismatch: ${manifest.file}`);
    }

    for (let indexInShard = 0; indexInShard < shard.files.length; indexInShard += 1) {
      const file = shard.files[indexInShard];
      if (!file || typeof file.file !== 'string' || sourceFiles.has(file.file) ||
          (typeof file.html !== 'string' && typeof file.content !== 'string')) {
        throw new Error(`Generated examples shard contains an invalid or duplicate source file: ${manifest.file}`);
      }
      const location = index.files[file.file];
      if (!location || location.shard !== manifest.file || location.index !== indexInShard) {
        throw new Error(`Generated examples index mapping mismatch for ${file.file}.`);
      }
      sourceFiles.add(file.file);
    }
  }
  if (sourceFiles.size !== Object.keys(index.files).length) {
    throw new Error(`Generated examples index contains unmapped source files for ${platform}.`);
  }

  const searchMetadata = index.searchIndex;
  const searchBytes = readFileSync(path.join(assetsDir, searchMetadata.file));
  if (!Number.isInteger(searchMetadata.bytes) || searchMetadata.bytes !== searchBytes.length ||
      typeof searchMetadata.sha256 !== 'string' ||
      createHash('sha256').update(searchBytes).digest('hex') !== searchMetadata.sha256) {
    throw new Error(`Generated examples search index integrity check failed for ${platform}.`);
  }
  const searchIndex = JSON.parse(searchBytes.toString('utf8'));
  if (!searchIndex || searchIndex.schemaVersion !== 2 || searchIndex.platform !== platform ||
      searchIndex.buildId !== index.buildId || !Array.isArray(searchIndex.files) ||
      !Number.isInteger(searchIndex.hashCount) || searchIndex.hashCount < 1 || searchIndex.hashCount > 16) {
    throw new Error(`Generated examples search index structure is invalid for ${platform}.`);
  }
  if (searchIndex.files.length !== sourceFiles.size) {
    throw new Error(`Generated examples search index file count mismatch for ${platform}.`);
  }
  const indexedFiles = new Set();
  for (const file of searchIndex.files) {
    if (!file || typeof file.file !== 'string' || indexedFiles.has(file.file) ||
        !sourceFiles.has(file.file)) {
      throw new Error(`Generated examples search index mapping mismatch for ${platform}.`);
    }
    indexedFiles.add(file.file);
  }
}

function buildPlatform(platform) {
  const config = platforms[platform];
  const examplesDirectory = path.join(projectRoot, config.examplesDir);
  const helperPaths = [...new Set([config.helperPath.replace(/\\/g, '/'), 'examples/js/include-web.js'])];
  const assetsDir = path.join(projectRoot, 'skills', platform, 'assets');
  const indexPath = path.join(assetsDir, 'examples-index.json');
  if (!existsSync(examplesDirectory)) {throw new Error(`Examples directory not found: ${examplesDirectory}`);}
  for (const helperPath of helperPaths) {
    if (!existsSync(path.join(projectRoot, helperPath))) {throw new Error(`Include helper not found: ${helperPath}`);}
  }
  const oldIndex = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : null;
  const htmlFiles = getHtmlFiles(examplesDirectory);
  if (htmlFiles.length === 0) {throw new Error(`No HTML examples found in ${examplesDirectory}`);}

  const helperSources = helperPaths.map(helperPath => {
    const source = readTextFile(path.join(projectRoot, helperPath), helperPath);
    const tokens = [...new Set(
      [...source.content.matchAll(/inArray\s*\(\s*includes\s*,\s*(['"])([^'"]+)\1\s*\)/g)]
        .map(match => match[2])
    )].sort();
    return {
      file: helperPath,
      source,
      tokens,
      resources: parseHelperResources(source.content, helperPath)
    };
  });
  const pluginResources = helperSources.flatMap(helper => helper.resources.map(resource => {
    const resourceRoots = {
      libsurl: path.join(projectRoot, 'web', 'libs'),
      disturl: projectRoot,
      basePath: path.join(projectRoot, 'examples')
    };
    const candidate = path.resolve(resourceRoots[resource.root], resource.path.replace(/^\/+/, ''));
    const repositoryPath = toRepositoryPath(candidate);
    const availableInRepository = Boolean(repositoryPath && existsSync(candidate) && statSync(candidate).isFile());
    return { ...resource, availableInRepository };
  }));

  const sourceFiles = new Map();
  for (const helper of helperSources) {
    sourceFiles.set(helper.file, {
      file: helper.file,
      type: 'include-helper',
      content: helper.source.content,
      includes: helper.tokens,
      sourceSha256: createHash('sha256').update(helper.source.bytes).digest('hex'),
      sourceSize: helper.source.bytes.length
    });
  }

  const missingResources = {};
  for (const absolutePath of htmlFiles) {
    const filePath = toRepositoryPath(absolutePath);
    if (!filePath) {throw new Error(`Example is outside the project root: ${absolutePath}`);}
    const source = readTextFile(absolutePath, filePath);
    const localRefs = getLocalResourceReferences(source.content, filePath);
    const missing = [];
    for (const reference of localRefs) {
      if (!existsSync(reference.absolutePath) || !statSync(reference.absolutePath).isFile()) {
        missing.push({ reference: reference.reference, path: reference.repositoryPath, status: 'not-found' });
      }
    }
    if (missing.length > 0) {missingResources[filePath] = missing;}
    sourceFiles.set(filePath, {
      file: filePath,
      type: 'example',
      title: getDocumentTitle(source.content, absolutePath),
      html: source.content,
      includes: getIncludeTokens(source.content),
      missingResources: missing,
      sourceSha256: createHash('sha256').update(source.bytes).digest('hex'),
      sourceSize: source.bytes.length
    });
  }

  const allFiles = [...sourceFiles.values()].sort((left, right) => left.file.localeCompare(right.file));
  const shards = [];
  let currentFiles = [];
  function flushShard() {
    if (currentFiles.length === 0) {return;}
    const shardName = `examples-${String(shards.length + 1).padStart(3, '0')}.json`;
    const storedFiles = currentFiles.map(file => file.html === undefined
      ? { file: file.file, content: file.content }
      : { file: file.file, html: file.html });
    const bytes = serializeJson({ files: storedFiles });
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (parsed.files.length !== currentFiles.length) {
      throw new Error(`Examples shard validation failed: ${shardName}`);
    }
    for (let index = 0; index < parsed.files.length; index += 1) {
      const item = parsed.files[index];
      const content = item.html === undefined ? item.content : item.html;
      const digest = createHash('sha256').update(content, 'utf8').digest('hex');
      if (digest !== currentFiles[index].sourceSha256) {throw new Error(`JSON round-trip mismatch for ${item.file}`);}
    }
    shards.push({ name: shardName, bytes, files: currentFiles });
    currentFiles = [];
  }

  for (const file of allFiles) {
    const candidate = serializeJson({ files: [...currentFiles, file] });
    if (currentFiles.length > 0 && candidate.length > MAX_SHARD_BYTES) {flushShard();}
    const single = serializeJson({ files: [file] });
    if (single.length > MAX_SINGLE_SOURCE_BYTES) {
      throw new Error(`Example source ${file.file} exceeds the ${MAX_SINGLE_SOURCE_BYTES}-byte package limit.`);
    }
    currentFiles.push(file);
  }
  flushShard();

  const files = {};
  const shardManifest = [];
  for (const shard of shards) {
    for (let index = 0; index < shard.files.length; index += 1) {
      const file = shard.files[index];
      files[file.file] = {
        shard: shard.name,
        index,
        type: file.type,
        title: file.title || path.basename(file.file),
        includes: file.includes || [],
        sourceSha256: file.sourceSha256,
        sourceSize: file.sourceSize,
        ...(file.missingResources?.length ? { missingResources: file.missingResources } : {})
      };
    }
    shardManifest.push({
      file: shard.name,
      bytes: shard.bytes.length,
      fileCount: shard.files.length,
      recordCount: shard.files.length,
      sha256: createHash('sha256').update(shard.bytes).digest('hex')
    });
  }

  mkdirSync(assetsDir, { recursive: true });
  for (const shard of shards) {writeAtomically(path.join(assetsDir, shard.name), shard.bytes);}
  const buildId = createHash('sha256').update(serializeJson(shardManifest)).digest('hex');
  const searchIndex = {
    schemaVersion: 2,
    platform,
    buildId,
    hashCount: SEARCH_FILTER_HASH_COUNT,
    files: allFiles.map(file => {
      const text = `${file.file} ${file.title || ''} ${(file.includes || []).join(' ')} ${file.html ?? file.content}`;
      return { file: file.file, ...createSearchFilter(text) };
    })
  };
  const searchIndexBytes = serializeJson(searchIndex);
  const index = {
    schemaVersion: 2,
    platform,
    buildId,
    files,
    shards: shardManifest,
    searchIndex: {
      file: 'examples-search-index.json',
      bytes: searchIndexBytes.length,
      sha256: createHash('sha256').update(searchIndexBytes).digest('hex')
    },
    pluginResources,
    missingResources
  };
  writeAtomically(indexPath, serializeJson(index));
  writeAtomically(path.join(assetsDir, index.searchIndex.file), searchIndexBytes);

  for (const oldShard of oldIndex?.shards || []) {
    if (typeof oldShard.file !== 'string' || path.basename(oldShard.file) !== oldShard.file) {continue;}
    if (!shardManifest.some(shard => shard.file === oldShard.file)) {
      rmSync(path.join(assetsDir, oldShard.file), { force: true });
    }
  }
  const totalBytes = shardManifest.reduce((total, shard) => total + shard.bytes, 0);
  verifyGeneratedAssets(platform, assetsDir, indexPath);
  process.stdout.write(
    `Built ${platform} examples JSON: ${htmlFiles.length} HTML files, ` +
    `${allFiles.length - htmlFiles.length} include helper files, ${shards.length} shards, ` +
    `${totalBytes} bytes, ${searchIndexBytes.length} search-index bytes, ` +
    `${Object.keys(missingResources).length} examples with missing local resources\n`
  );
}

const platform = process.argv[2];
if (!platform || !platforms[platform]) {
  throw new Error(`Usage: node build/build-skills-examples-json.mjs <${Object.keys(platforms).join('|')}>`);
}
buildPlatform(platform);
