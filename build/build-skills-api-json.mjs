import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSearchFilter, SEARCH_FILTER_HASH_COUNT } from './skills-search-index-utils.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const platforms = ['mapboxgl', 'leaflet', 'openlayers', 'maplibregl'];
const MAX_SHARD_BYTES = 400 * 1024;
const OMITTED_FIELDS = new Set([
  'comment',
  'examples',
  'meta',
  'source',
  'usage',
  'usagecodebrowser',
  'usagecodees6'
]);
const RETAINED_FIELDS = [
  'kind',
  'name',
  'alias',
  'longname',
  'memberof',
  'scope',
  'access',
  'virtual',
  'abstract',
  'static',
  'readonly',
  'nullable',
  'optional',
  'deprecated',
  'undocumented',
  'inherited',
  'inherits',
  'override',
  'overrides',
  'classdesc',
  'description',
  'type',
  'params',
  'returns',
  'augments',
  'implements',
  'properties',
  'exceptions',
  'fires',
  'mixes',
  'mixins',
  'defaultvalue',
  'version',
  'async',
  'isEnum'
];
const EXCLUDED_SEARCH_KEYS = new Set([
  'examples',
  'example',
  'usage',
  'usagecodebrowser',
  'usagecodees6',
  'globalparams',
  'comment',
  'meta',
  'modulecategory',
  'source',
  'sourcecode',
  'tags',
  'see',
  'seealso'
]);

function collectSearchText(value, key, values) {
  if (key && EXCLUDED_SEARCH_KEYS.has(key.toLowerCase())) {return;}
  if (typeof value === 'string') {
    values.push(value.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|lt|gt|amp|quot);/g, ' '));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {collectSearchText(item, '', values);}
    return;
  }
  if (value && typeof value === 'object') {
    for (const [childKey, childValue] of Object.entries(value)) {
      values.push(childKey, childKey.replace(/([a-z])([A-Z])/g, '$1 $2'));
      collectSearchText(childValue, childKey, values);
    }
  }
}

function getApiSearchText(source, api) {
  const values = [source.className, source.category, api.name, api.longname, api.memberof];
  collectSearchText(api, '', values);
  return values.join(' ').toLocaleLowerCase();
}

function pruneEmpty(value) {
  if (Array.isArray(value)) {
    const items = value.map(pruneEmpty).filter(item => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (OMITTED_FIELDS.has(key.toLocaleLowerCase())) {continue;}
      const pruned = pruneEmpty(child);
      if (pruned !== undefined) {result[key] = pruned;}
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  if (value === null || value === '' || value === undefined) {return undefined;}
  return value;
}

function projectRecord(record, sourceFile) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`Expected an API object in ${sourceFile}.`);
  }
  const result = {};
  for (const field of RETAINED_FIELDS) {
    if (record[field] === undefined) {continue;}
    if (field === 'properties' && record.kind === 'class') {continue;}
    if (field === 'longname' && record.longname === record.name) {continue;}
    result[field] = record[field];
  }
  return pruneEmpty(result) || {};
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
      !index.files || typeof index.files !== 'object' ||
      !index.searchIndex || index.searchIndex.file !== 'api-search-index.json') {
    throw new Error(`Generated API index structure is invalid for ${platform}.`);
  }

  const expectedBuildId = createHash('sha256').update(serializeJson(index.shards)).digest('hex');
  if (index.buildId !== expectedBuildId) {throw new Error(`Generated API build ID mismatch for ${platform}.`);}
  const sourceFiles = new Set();
  for (const manifest of index.shards) {
    if (!manifest || typeof manifest.file !== 'string' || path.basename(manifest.file) !== manifest.file ||
        !Number.isInteger(manifest.bytes) || manifest.bytes < 0 ||
        !Number.isInteger(manifest.fileCount) || manifest.fileCount < 1 ||
        !Number.isInteger(manifest.recordCount) || manifest.recordCount < 0 ||
        typeof manifest.sha256 !== 'string') {
      throw new Error(`Generated API shard metadata is invalid for ${platform}.`);
    }

    const bytes = readFileSync(path.join(assetsDir, manifest.file));
    if (bytes.length !== manifest.bytes ||
        createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
      throw new Error(`Generated API shard integrity check failed: ${manifest.file}`);
    }
    const shard = JSON.parse(bytes.toString('utf8'));
    if (!shard || !Array.isArray(shard.files) || shard.files.length !== manifest.fileCount) {
      throw new Error(`Generated API shard file count mismatch: ${manifest.file}`);
    }

    let recordCount = 0;
    for (let indexInShard = 0; indexInShard < shard.files.length; indexInShard += 1) {
      const file = shard.files[indexInShard];
      if (!file || typeof file.file !== 'string' || !Array.isArray(file.content) ||
          sourceFiles.has(file.file)) {
        throw new Error(`Generated API shard contains an invalid or duplicate source file: ${manifest.file}`);
      }
      const location = index.files[file.file];
      if (!location || location.shard !== manifest.file || location.index !== indexInShard) {
        throw new Error(`Generated API index mapping mismatch for ${file.file}.`);
      }
      sourceFiles.add(file.file);
      recordCount += file.content.length;
    }
    if (recordCount !== manifest.recordCount) {
      throw new Error(`Generated API record count mismatch: ${manifest.file}`);
    }
  }
  if (sourceFiles.size !== Object.keys(index.files).length) {
    throw new Error(`Generated API index contains unmapped source files for ${platform}.`);
  }
  for (const [className, sourceFile] of Object.entries(index.classes || {})) {
    if (!sourceFiles.has(sourceFile)) {throw new Error(`Generated API class mapping is invalid: ${className}`);}
  }

  const searchMetadata = index.searchIndex;
  const searchBytes = readFileSync(path.join(assetsDir, searchMetadata.file));
  if (!Number.isInteger(searchMetadata.bytes) || searchMetadata.bytes !== searchBytes.length ||
      typeof searchMetadata.sha256 !== 'string' ||
      createHash('sha256').update(searchBytes).digest('hex') !== searchMetadata.sha256) {
    throw new Error(`Generated API search index integrity check failed for ${platform}.`);
  }
  const searchIndex = JSON.parse(searchBytes.toString('utf8'));
  if (!searchIndex || searchIndex.schemaVersion !== 2 || searchIndex.platform !== platform ||
      searchIndex.buildId !== index.buildId || !Array.isArray(searchIndex.sourceFiles) ||
      !Array.isArray(searchIndex.files) || searchIndex.sourceFiles.length !== sourceFiles.size ||
      searchIndex.files.length !== sourceFiles.size || !searchIndex.identifiers ||
      typeof searchIndex.identifiers !== 'object') {
    throw new Error(`Generated API search index structure is invalid for ${platform}.`);
  }
  const indexedFiles = new Set(searchIndex.files.map(file => file?.file));
  if (indexedFiles.size !== sourceFiles.size ||
      searchIndex.sourceFiles.some(file => !sourceFiles.has(file) || !indexedFiles.has(file))) {
    throw new Error(`Generated API search index file mapping mismatch for ${platform}.`);
  }
  for (const [identifier, fileIndexes] of Object.entries(searchIndex.identifiers)) {
    if (!Array.isArray(fileIndexes) || fileIndexes.some(fileIndex =>
      !Number.isInteger(fileIndex) || fileIndex < 0 || fileIndex >= searchIndex.sourceFiles.length
    )) {
      throw new Error(`Generated API identifier mapping is invalid: ${identifier}`);
    }
  }
}

function buildPlatform(platform) {
  const sourceDir = path.join(projectRoot, 'docs-json', `iclient-${platform}`);
  const assetsDir = path.join(projectRoot, 'skills', platform, 'assets');
  const indexPath = path.join(assetsDir, 'api-index.json');
  if (!existsSync(sourceDir)) {throw new Error(`API JSON source directory not found: ${sourceDir}`);}

  const sourceFiles = readdirSync(sourceDir).filter(name => name.endsWith('.json')).sort();
  if (sourceFiles.length === 0) {throw new Error(`No API JSON files found in ${sourceDir}`);}
  const oldIndex = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : null;
  const sourceEntries = [];
  const classes = {};
  const searchFiles = [];
  const identifiers = {};

  for (const sourceFile of sourceFiles) {
    const sourcePath = path.join(sourceDir, sourceFile);
    let records;
    try {
      records = JSON.parse(readFileSync(sourcePath, 'utf8'));
    } catch (error) {
      throw new Error(`Invalid JSON in ${sourceFile}: ${error.message}`);
    }
    if (!Array.isArray(records)) {throw new Error(`Expected a JSON array in ${sourceFile}`);}

    const className = path.basename(sourceFile, '.json');
    const projectedRecords = records.map(record => projectRecord(record, sourceFile));
    const classRecord = records.find(record => record.kind === 'class');
    const category = classRecord?.modulecategory?.category || '';
    const existingClassFile = classes[className.toLocaleLowerCase()];
    if (existingClassFile) {
      throw new Error(`Duplicate API class name ${className}: ${existingClassFile} and ${sourceFile}`);
    }
    classes[className.toLocaleLowerCase()] = sourceFile;
    sourceEntries.push({ file: sourceFile, className, category, content: projectedRecords });
    const searchText = [];
    const sourceIdentifiers = new Set([className]);
    for (const record of projectedRecords) {
      searchText.push(getApiSearchText({ className, category }, record));
      for (const identifier of [record.name, record.longname]) {
        if (typeof identifier === 'string' && identifier) {sourceIdentifiers.add(identifier);}
      }
    }
    for (const identifier of sourceIdentifiers) {
      const key = identifier.toLocaleLowerCase();
      if (!identifiers[key]) {identifiers[key] = new Set();}
      identifiers[key].add(sourceFile);
    }
    searchFiles.push({ file: sourceFile, ...createSearchFilter(searchText.join(' ')) });
  }

  const shards = [];
  let currentFiles = [];
  function flushShard() {
    if (currentFiles.length === 0) {return;}
    const shardName = `api-${String(shards.length + 1).padStart(3, '0')}.json`;
    const bytes = serializeJson({ files: currentFiles });
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (parsed.files.length !== currentFiles.length) {
      throw new Error(`API shard validation failed: ${shardName}`);
    }
    shards.push({ name: shardName, bytes, files: currentFiles });
    currentFiles = [];
  }

  for (const entry of sourceEntries) {
    const candidateFiles = [...currentFiles, { file: entry.file, content: entry.content }];
    const candidateBytes = serializeJson({ files: candidateFiles });
    if (currentFiles.length > 0 && candidateBytes.length > MAX_SHARD_BYTES) {flushShard();}
    const singleFile = { file: entry.file, content: entry.content };
    const singleBytes = serializeJson({ files: [singleFile] });
    if (singleBytes.length > MAX_SHARD_BYTES) {
      throw new Error(`API source ${entry.file} exceeds the ${MAX_SHARD_BYTES}-byte shard limit.`);
    }
    currentFiles.push(singleFile);
  }
  flushShard();

  const files = {};
  const shardManifest = [];
  for (const shard of shards) {
    for (let index = 0; index < shard.files.length; index += 1) {
      const file = shard.files[index].file;
      const source = sourceEntries.find(entry => entry.file === file);
      files[file] = {
        shard: shard.name,
        index,
        className: source.className,
        category: source.category,
        recordCount: source.content.length
      };
    }
    shardManifest.push({
      file: shard.name,
      bytes: shard.bytes.length,
      fileCount: shard.files.length,
      recordCount: shard.files.reduce((total, file) => total + file.content.length, 0),
      sha256: createHash('sha256').update(shard.bytes).digest('hex')
    });
  }

  mkdirSync(assetsDir, { recursive: true });
  for (const shard of shards) {
    writeAtomically(path.join(assetsDir, shard.name), shard.bytes);
  }
  const buildId = createHash('sha256').update(serializeJson(shardManifest)).digest('hex');
  const searchSourceFiles = sourceEntries.map(entry => entry.file);
  const searchSourceFileIndexes = new Map(searchSourceFiles.map((sourceFile, index) => [sourceFile, index]));
  const searchIndex = {
    schemaVersion: 2,
    platform,
    buildId,
    hashCount: SEARCH_FILTER_HASH_COUNT,
    sourceFiles: searchSourceFiles,
    identifiers: Object.fromEntries(
      Object.entries(identifiers).map(([identifier, sourceFiles]) => [
        identifier,
        [...sourceFiles].sort().map(sourceFile => searchSourceFileIndexes.get(sourceFile))
      ])
    ),
    files: searchFiles
  };
  const searchIndexBytes = serializeJson(searchIndex);
  const index = {
    schemaVersion: 2,
    platform,
    buildId,
    files,
    classes,
    shards: shardManifest,
    searchIndex: {
      file: 'api-search-index.json',
      bytes: searchIndexBytes.length,
      sha256: createHash('sha256').update(searchIndexBytes).digest('hex')
    }
  };
  writeAtomically(indexPath, serializeJson(index));
  writeAtomically(path.join(assetsDir, index.searchIndex.file), searchIndexBytes);

  for (const oldShard of oldIndex?.shards || []) {
    if (typeof oldShard.file !== 'string' || path.basename(oldShard.file) !== oldShard.file) {continue;}
    if (!shardManifest.some(shard => shard.file === oldShard.file)) {
      rmSync(path.join(assetsDir, oldShard.file), { force: true });
    }
  }
  verifyGeneratedAssets(platform, assetsDir, indexPath);
  process.stdout.write(
    `Built ${platform} API JSON: ${sourceEntries.length} source files, ` +
    `${shards.length} shards, ${shardManifest.reduce((total, shard) => total + shard.bytes, 0)} bytes, ` +
    `${serializeJson(searchIndex).length} search-index bytes\n`
  );
}

const platform = process.argv[2] || 'mapboxgl';
if (!platforms.includes(platform)) {
  throw new Error(`Unknown platform: ${platform}. Available: ${platforms.join(', ')}`);
}
buildPlatform(platform);
