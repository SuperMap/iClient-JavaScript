import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSearchFilter, readJsonFile, readVerifiedJsonFile, searchFilterMayContain } from './api-index-utils.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(scriptDir, '..');
const assetsDir = path.join(skillDir, 'assets');
const indexPath = path.join(assetsDir, 'examples-index.json');
const searchIndexPath = path.join(assetsDir, 'examples-search-index.json');
const MAX_LIMIT = 50;
const MAX_CHARS = 200000;

function usage() {
  return [
    'Usage:',
    '  node scripts/query-examples.mjs search <query> [--limit N] [--max-chars N]',
    '  node scripts/query-examples.mjs get <source-path> [--max-chars N]',
    '',
    'Examples:',
    '  node scripts/query-examples.mjs search "FeatureService getFeaturesBySQL"',
    '  node scripts/query-examples.mjs get examples/openlayers/01_mapQueryBySQL.html'
  ].join('\n');
}

function parseArgs(args) {
  const [command, ...tail] = args;
  const positional = [];
  const options = { limit: 8, maxChars: 12000 };
  for (let index = 0; index < tail.length; index += 1) {
    const arg = tail[index];
    if (arg === '--limit' || arg === '--max-chars') {
      const value = tail[index + 1];
      if (!value || value.startsWith('--')) {throw new Error(`${arg} requires a value.`);}
      index += 1;
      if (arg === '--limit') {
        options.limit = Number(value);
        if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIMIT) {throw new Error(`--limit must be an integer from 1 to ${MAX_LIMIT}.`);}
      } else {
        options.maxChars = Number(value);
        if (!Number.isInteger(options.maxChars) || options.maxChars < 1 || options.maxChars > MAX_CHARS) {throw new Error(`--max-chars must be an integer from 1 to ${MAX_CHARS}.`);}
      }
    } else if (arg.startsWith('--')) {throw new Error(`Unknown option: ${arg}`);} else {positional.push(arg);}
  }
  return { command, positional, options };
}

function getIndex() {
  const index = readJsonFile(indexPath, 'examples index');
  if (!index || index.schemaVersion !== 2 || index.platform !== path.basename(skillDir) ||
      typeof index.buildId !== 'string' || !index.files || typeof index.files !== 'object' ||
      Array.isArray(index.files) || !Array.isArray(index.shards) || !index.searchIndex ||
      index.searchIndex.file !== 'examples-search-index.json') {
    throw new Error(`Invalid examples index structure at ${indexPath}.`);
  }
  return index;
}

function getSearchIndex(apiIndex) {
  const index = readVerifiedJsonFile(searchIndexPath, 'examples search index', apiIndex.searchIndex);
  if (!index || index.schemaVersion !== 2 || index.platform !== path.basename(skillDir) ||
      index.buildId !== apiIndex.buildId || !Array.isArray(index.files) ||
      !Number.isInteger(index.hashCount) || index.hashCount < 1 || index.hashCount > 16) {
    throw new Error(`Invalid examples search index structure at ${searchIndexPath}.`);
  }
  const sourceFiles = new Set(Object.keys(apiIndex.files));
  const seen = new Set();
  const files = index.files.map(file => {
    if (!file || typeof file.file !== 'string' || path.posix.isAbsolute(file.file) ||
        file.file.includes('\\') || file.file.split('/').includes('..')) {
      throw new Error(`Invalid examples search file entry in ${searchIndexPath}.`);
    }
    if (!sourceFiles.has(file.file) || seen.has(file.file)) {
      throw new Error(`Examples search file mapping mismatch in ${searchIndexPath}: ${file.file}`);
    }
    seen.add(file.file);
    return { file: file.file, filter: decodeSearchFilter(file) };
  });
  if (files.length !== sourceFiles.size) {
    throw new Error(`Examples search index file count mismatch at ${searchIndexPath}.`);
  }
  return { ...index, files };
}

function getCandidatePaths(searchIndex, terms) {
  return searchIndex.files
    .filter(file => terms.some(term => searchFilterMayContain(file.filter, term, searchIndex.hashCount)))
    .map(file => file.file);
}

function loadShard(index, shardName, cache) {
  if (typeof shardName !== 'string' || path.basename(shardName) !== shardName) {throw new Error(`Invalid examples shard path in index: ${shardName}`);}
  if (cache.has(shardName)) {return cache.get(shardName);}
  const manifest = index.shards.find(item => item?.file === shardName);
  if (!manifest) {throw new Error(`Examples shard metadata is missing in index: ${shardName}`);}
  const shardPath = path.join(assetsDir, shardName);
  const shard = readVerifiedJsonFile(shardPath, 'examples shard', manifest);
  if (!shard || !Array.isArray(shard.files) || shard.files.length !== manifest.fileCount ||
      shard.files.length !== manifest.recordCount) {
    throw new Error(`Invalid examples shard structure at ${shardPath}.`);
  }
  cache.set(shardName, shard);
  return shard;
}

function getFile(index, sourcePath, cache) {
  const location = index.files[sourcePath];
  if (!location) {return null;}
  const shard = loadShard(index, location.shard, cache);
  const file = shard.files[location.index];
  if (!file || file.file !== sourcePath) {throw new Error(`Examples file mapping mismatch for ${sourcePath}.`);}
  return { ...file, ...location, file: sourcePath };
}

function getText(file) {
  return file.html === undefined ? file.content : file.html;
}

function normalizeSourcePath(sourcePath) {
  const normalized = sourcePath.replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (path.posix.isAbsolute(normalized) || normalized.split('/').includes('..')) {
    throw new Error('Source path must be a repository-relative path without parent segments.');
  }
  return normalized;
}

function getTerms(query) {
  return [...new Set((query.toLocaleLowerCase().match(/[\p{L}\p{N}._-]+/gu) || [])
    .filter(term => term.length > 1))];
}

function getRelatedPluginResources(index, query, helperPath) {
  const queryTerms = query.toLocaleLowerCase().match(/[A-Za-z0-9._-]+/g) || [];
  const resources = (index.pluginResources || []).filter(resource => resource.helper === helperPath);
  if (queryTerms.length === 0) {return resources;}
  return resources.filter(resource => {
    const token = resource.include.toLocaleLowerCase();
    return queryTerms.some(term => token.includes(term) || term.includes(token));
  });
}

function formatResult(index, file, options, query) {
  const content = getText(file);
  return {
    sourceType: file.type,
    sourcePath: file.file,
    title: file.title || path.basename(file.file),
    includes: file.includes || [],
    sourceSha256: file.sourceSha256,
    ...(file.missingResources?.length ? { missingResources: file.missingResources } : {}),
    ...(file.type === 'include-helper'
      ? { pluginResources: getRelatedPluginResources(index, query || '', file.file) }
      : {}),
    content: content.slice(0, options.maxChars),
    truncated: content.length > options.maxChars
  };
}

function runSearch(index, query, options) {
  const terms = getTerms(query);
  if (terms.length === 0) {return { results: [], total: 0 };}
  const searchIndex = getSearchIndex(index);
  const cache = new Map();
  const matches = [];
  for (const sourcePath of getCandidatePaths(searchIndex, terms)) {
    const location = index.files[sourcePath];
    const file = getFile(index, sourcePath, cache);
    if (!file) {throw new Error(`Examples file is missing from index: ${sourcePath}`);}
    const text = `${file.file} ${file.title || ''} ${(file.includes || []).join(' ')} ${getText(file)}`.toLocaleLowerCase();
    const matchingTerms = terms.filter(term => text.includes(term));
    if (matchingTerms.length === 0) {continue;}
    matches.push({
      file,
      score: matchingTerms.length * 3 +
        (file.title?.toLocaleLowerCase().includes(query.toLocaleLowerCase()) ? 8 : 0) +
        (file.file.toLocaleLowerCase().includes(query.toLocaleLowerCase()) ? 6 : 0),
      strict: matchingTerms.length === terms.length,
      shardOrder: location.shard
    });
  }
  const strictMatches = matches.filter(match => match.strict);
  const results = strictMatches.length > 0 ? strictMatches : matches;
  results.sort((left, right) => right.score - left.score || left.file.file.localeCompare(right.file.file));
  return {
    results: results.slice(0, options.limit).map(match => formatResult(index, match.file, options, query)),
    total: results.length
  };
}

function runGet(index, sourcePath, options) {
  const normalizedPath = normalizeSourcePath(sourcePath);
  const file = getFile(index, normalizedPath, new Map());
  if (!file) {return null;}
  return formatResult(index, file, options, '');
}

async function main() {
  const { command, positional, options } = parseArgs(process.argv.slice(2));
  if (!command || command === '--help' || command === '-h') { process.stdout.write(`${usage()}\n`); return; }
  if (command !== 'search' && command !== 'get') {throw new Error(`Unknown command: ${command}\n\n${usage()}`);}
  if (positional.length === 0) {throw new Error(`${command} requires a query or source path.\n\n${usage()}`);}
  const value = command === 'search' ? positional.join(' ') : positional[0];
  if (!value.trim() || value.length > 512) {throw new Error('Query or source path must contain 1 to 512 characters.');}
  if (command === 'get' && positional.length !== 1) {throw new Error('get requires exactly one source path.\n\n' + usage());}
  const index = getIndex();
  const result = command === 'search' ? runSearch(index, value, options) : runGet(index, value, options);
  if (command === 'get' && result === null) {
    process.stderr.write(`Warning: exact examples lookup returned no result for ${value}.\n`);
  }
  process.stdout.write(`${JSON.stringify({
    platform: path.basename(skillDir),
    query: value,
    ...(command === 'search'
      ? { total: result.total, returned: result.results.length, truncated: result.total > options.limit, results: result.results }
      : { result, ...(result === null ? { message: 'No indexed example found at this path. Use search to find valid example paths.' } : {}) })
  }, null, 2)}\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
