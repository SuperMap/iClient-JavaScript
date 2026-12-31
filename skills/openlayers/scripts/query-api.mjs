import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSearchFilter, getApiSearchText, getIdentifierSourceFiles, readJsonFile, readVerifiedJsonFile, searchFilterMayContain } from './api-index-utils.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(scriptDir, '..');
const assetsDir = path.join(skillDir, 'assets');
const indexPath = path.join(assetsDir, 'api-index.json');
const searchIndexPath = path.join(assetsDir, 'api-search-index.json');
const MAX_LIMIT = 50;

function usage() {
  return [
    'Usage:',
    '  node scripts/query-api.mjs search <query> [--limit N]',
    '  node scripts/query-api.mjs get <ClassName> [--member <name>] [--kind <kind>] [--limit N]',
    '',
    'Examples:',
    '  node scripts/query-api.mjs search "缓冲区分析"',
    '  node scripts/query-api.mjs get FeatureService --member getFeaturesBySQL'
  ].join('\n');
}

function parseArgs(args) {
  const [command, ...tail] = args;
  const positional = [];
  const options = { limit: command === 'get' ? 20 : 8 };
  for (let index = 0; index < tail.length; index += 1) {
    const arg = tail[index];
    if (arg === '--limit' || arg === '--member' || arg === '--kind') {
      const value = tail[index + 1];
      if (!value || value.startsWith('--')) {throw new Error(`${arg} requires a value.`);}
      index += 1;
      if (arg === '--limit') {
        options.limit = Number(value);
        if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIMIT) {
          throw new Error(`--limit must be an integer from 1 to ${MAX_LIMIT}.`);
        }
      } else {
        options[arg.slice(2)] = value;
      }
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { command, positional, options };
}

function getIndex() {
  const index = readJsonFile(indexPath, 'API index');
  if (!index || index.schemaVersion !== 2 || typeof index.buildId !== 'string' ||
      !index.files || !index.classes || !Array.isArray(index.shards) ||
      !index.searchIndex || index.searchIndex.file !== 'api-search-index.json') {
    throw new Error(`Invalid API index structure at ${indexPath}.`);
  }
  return index;
}

function getSearchIndex(apiIndex) {
  const index = readVerifiedJsonFile(searchIndexPath, 'API search index', apiIndex.searchIndex);
  if (!index || index.schemaVersion !== 2 || index.platform !== path.basename(skillDir) ||
      index.buildId !== apiIndex.buildId ||
      !index.identifiers || !Array.isArray(index.sourceFiles) || !Array.isArray(index.files) ||
      !Number.isInteger(index.hashCount) || index.hashCount < 1 || index.hashCount > 16) {
    throw new Error(`Invalid API search index structure at ${searchIndexPath}.`);
  }
  return {
    ...index,
    files: index.files.map(file => {
      if (!file || typeof file.file !== 'string' || path.basename(file.file) !== file.file) {
        throw new Error(`Invalid API search file entry in ${searchIndexPath}.`);
      }
      return { file: file.file, filter: decodeSearchFilter(file) };
    })
  };
}

function getCandidateSourceFiles(searchIndex, terms) {
  return searchIndex.files
    .filter(file => terms.some(term => searchFilterMayContain(file.filter, term, searchIndex.hashCount)))
    .map(file => file.file);
}

function getShardPath(shardName) {
  if (typeof shardName !== 'string' || path.basename(shardName) !== shardName) {
    throw new Error(`Invalid API shard path in index: ${shardName}`);
  }
  return path.join(assetsDir, shardName);
}

function loadShard(index, shardName, cache) {
  if (cache.has(shardName)) {return cache.get(shardName);}
  const shardPath = getShardPath(shardName);
  const metadata = index.shards.find(item => item && item.file === shardName);
  if (!metadata) {throw new Error(`API shard ${shardName} is missing from index metadata.`);}
  const shard = readVerifiedJsonFile(shardPath, 'API shard', metadata);
  if (!shard || !Array.isArray(shard.files)) {throw new Error(`Invalid API shard structure at ${shardPath}.`);}
  if (shard.files.length !== metadata.fileCount) {throw new Error(`API shard file count mismatch at ${shardPath}.`);}
  const recordCount = shard.files.reduce((total, file) => {
    if (!file || !Array.isArray(file.content)) {throw new Error(`Invalid API source record in ${shardPath}.`);}
    return total + file.content.length;
  }, 0);
  if (recordCount !== metadata.recordCount) {throw new Error(`API shard record count mismatch at ${shardPath}.`);}
  cache.set(shardName, shard);
  return shard;
}

function getFileRecords(index, sourceFile, cache) {
  const location = index.files[sourceFile];
  if (!location) {return null;}
  const shard = loadShard(index, location.shard, cache);
  const file = shard.files[location.index];
  if (!file || file.file !== sourceFile || !Array.isArray(file.content)) {
    throw new Error(`API file mapping mismatch for ${sourceFile}.`);
  }
  return { location, records: file.content };
}

function getAllEntries(index, cache, sourceFiles = Object.keys(index.files)) {
  const entries = [];
  for (const sourceFile of sourceFiles) {
    const source = getFileRecords(index, sourceFile, cache);
    if (!source) {throw new Error(`API file is missing from index: ${sourceFile}`);}
    for (const api of source.records) {
      entries.push(formatEntry(sourceFile, source.location, api));
    }
  }
  return entries;
}

function formatEntry(sourceFile, location, api) {
  return {
    source: sourceFile,
    class: location.className,
    kind: api.kind || '',
    name: api.name || '',
    longname: api.longname || '',
    memberof: api.memberof || '',
    category: api.category || location.category || '',
    api
  };
}

function getSearchTerms(query) {
  const terms = (query.toLocaleLowerCase().match(/[\p{L}\p{N}_$]+/gu) || [])
    .filter(term => term.length > 1);
  for (const run of query.toLocaleLowerCase().match(/\p{Script=Han}+/gu) || []) {
    const chars = Array.from(run);
    for (let size = 2; size <= 3; size += 1) {
      for (let index = 0; index <= chars.length - size; index += 1) {
        terms.push(chars.slice(index, index + size).join(''));
      }
    }
  }
  return [...new Set(terms)];
}

function rankEntry(entry, searchText, terms, fullQuery) {
  const identifiers = `${entry.name} ${entry.longname} ${entry.memberof}`.toLocaleLowerCase();
  const className = entry.class.toLocaleLowerCase();
  let score = 0;
  let matched = 0;
  for (const term of terms) {
    let termScore = 0;
    if (identifiers === term) {termScore += 12;} else if (identifiers.includes(term)) {termScore += 7;}
    if (className === term) {termScore += 10;} else if (className.includes(term)) {termScore += 5;}
    if (searchText.includes(term)) {termScore += 2;}
    if (termScore > 0) {
      score += termScore;
      matched += 1;
    }
  }
  const requiredTerms = terms.length > 1 ? 2 : 1;
  if (matched < requiredTerms) {return { score: 0, matched: 0 };}
  if (fullQuery && searchText.includes(fullQuery)) {score += 5;}
  return { score, matched };
}

function runSearch(index, query, limit) {
  const cache = new Map();
  const queryKey = query.toLocaleLowerCase();
  const classFile = index.classes[queryKey];
  const searchIndex = classFile ? null : getSearchIndex(index);
  const exactSourceFiles = classFile ? [classFile] : getIdentifierSourceFiles(searchIndex, queryKey);
  const exactEntries = exactSourceFiles.length
    ? getAllEntries(index, cache, exactSourceFiles).filter(entry => entry.api.undocumented !== true)
    : [];
  const exactRows = exactEntries.filter(entry =>
    entry.class.toLocaleLowerCase() === queryKey ||
    entry.name.toLocaleLowerCase() === queryKey ||
    entry.longname.toLocaleLowerCase() === queryKey
  );
  if (exactRows.length > 0) {
    return {
      entries: exactRows.slice(0, limit),
      total: exactRows.length,
      strategy: 'exact identifier; matching JSON shard loaded on demand'
    };
  }

  const terms = getSearchTerms(query);
  if (terms.length === 0) {return { entries: [], total: 0, strategy: 'precomputed search-index lookup' };}
  const sourceFiles = classFile ? [classFile] : getCandidateSourceFiles(searchIndex, terms);
  const entries = getAllEntries(index, cache, sourceFiles)
    .filter(entry => entry.api.undocumented !== true);
  const matches = [];
  for (const entry of entries) {
    const searchText = getApiSearchText({
      class_name: entry.class,
      category: entry.category,
      name: entry.name,
      longname: entry.longname,
      memberof: entry.memberof
    }, entry.api);
    const rank = rankEntry(entry, searchText, terms, query.toLocaleLowerCase().trim());
    if (rank.matched > 0) {matches.push({ entry, score: rank.score });}
  }
  matches.sort((left, right) =>
    right.score - left.score ||
    (left.entry.kind === 'class' ? -1 : 0) - (right.entry.kind === 'class' ? -1 : 0) ||
    left.entry.class.localeCompare(right.entry.class) ||
    left.entry.name.localeCompare(right.entry.name)
  );
  return {
    entries: matches.slice(0, limit).map(match => match.entry),
    total: matches.length,
    strategy: 'precomputed search index; candidate JSON shards loaded on demand'
  };
}

function runGet(index, className, options) {
  const sourceFile = index.classes[className.toLocaleLowerCase()];
  if (!sourceFile) {
    return { entries: [], total: 0, strategy: 'class/member JSON shard lookup' };
  }
  const cache = new Map();
  const source = getFileRecords(index, sourceFile, cache);
  if (!source) {throw new Error(`API class ${className} maps to missing source file ${sourceFile}.`);}
  const entries = source.records
    .map(api => formatEntry(sourceFile, source.location, api))
    .filter(entry => entry.api.undocumented !== true)
    .filter(entry => !options.member ||
      entry.name.toLocaleLowerCase() === options.member.toLocaleLowerCase() ||
      entry.longname.toLocaleLowerCase() === options.member.toLocaleLowerCase())
    .filter(entry => !options.kind || entry.kind.toLocaleLowerCase() === options.kind.toLocaleLowerCase())
    .sort((left, right) =>
      (left.kind === 'class' ? 0 : 1) - (right.kind === 'class' ? 0 : 1) ||
      left.kind.localeCompare(right.kind) ||
      left.name.localeCompare(right.name)
    );
  return { entries: entries.slice(0, options.limit), total: entries.length, strategy: 'class/member JSON shard lookup' };
}

async function main() {
  const { command, positional, options } = parseArgs(process.argv.slice(2));
  if (command === '--help' || command === '-h' || !command) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (command !== 'search' && command !== 'get') {throw new Error(`Unknown command: ${command}\n\n${usage()}`);}
  if (positional.length !== 1) {throw new Error(`${command} requires exactly one query or class name.\n\n${usage()}`);}
  const query = positional[0];
  if (!query.trim()) {throw new Error('Query cannot be empty.');}
  if (query.length > 512) {throw new Error('Query must be 512 characters or fewer.');}
  const index = getIndex();
  const result = command === 'search'
    ? runSearch(index, query, options.limit)
    : runGet(index, query, options);
  if (command === 'get' && result.total === 0) {
    const target = options.member ? `${query} --member ${options.member}` : query;
    process.stderr.write(`Warning: exact API query returned no results for ${target}.\n`);
  }
  const entries = result.entries;
  process.stdout.write(`${JSON.stringify({
    platform: path.basename(skillDir),
    query,
    strategy: result.strategy,
    total: result.total,
    returned: entries.length,
    truncated: result.total > options.limit,
    results: entries,
    ...(result.total === 0 ? { message: 'No matching API entries. Try a class name, method name, or shorter keyword.' } : {})
  }, null, 2)}\n`);
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
