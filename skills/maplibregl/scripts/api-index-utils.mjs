import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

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

function getSearchHashPair(value) {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return [first, (second | 1) >>> 0];
}

export function decodeSearchFilter(record) {
  if (!record || !Number.isInteger(record.bitCount) || record.bitCount < 8 ||
      record.bitCount % 8 !== 0 || typeof record.bloom !== 'string') {
    throw new Error('Invalid search filter record.');
  }
  const bytes = Buffer.from(record.bloom, 'base64');
  if (bytes.length * 8 !== record.bitCount) {throw new Error('Search filter size mismatch.');}
  return { bitCount: record.bitCount, bytes };
}

export function searchFilterMayContain(filter, term, hashCount) {
  const characters = Array.from(term.toLocaleLowerCase());
  if (characters.length < 2) {return false;}
  const width = characters.length === 2 ? 2 : 3;
  const grams = [];
  for (let index = 0; index <= characters.length - width; index += 1) {
    grams.push(characters.slice(index, index + width).join(''));
  }
  return grams.every(gram => {
    const [gramFirst, gramStep] = getSearchHashPair(gram);
    for (let index = 0; index < hashCount; index += 1) {
      const position = (gramFirst + index * gramStep) % filter.bitCount;
      if ((filter.bytes[position >> 3] & (1 << (position & 7))) === 0) {return false;}
    }
    return true;
  });
}

export function getIdentifierSourceFiles(searchIndex, identifier) {
  const fileIndexes = searchIndex.identifiers[identifier] || [];
  if (!Array.isArray(fileIndexes)) {throw new Error(`Invalid API identifier mapping for ${identifier}.`);}
  return fileIndexes.map(fileIndex => {
    if (!Number.isInteger(fileIndex) || fileIndex < 0 || fileIndex >= searchIndex.sourceFiles.length) {
      throw new Error(`Invalid API source file index for identifier ${identifier}.`);
    }
    return searchIndex.sourceFiles[fileIndex];
  });
}

export function readJsonFile(filePath, label) {
  let content;
  try {
    content = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Unable to read ${label} at ${filePath}: ${error.message}`);
  }
  return content;
}

export function readVerifiedJsonFile(filePath, label, metadata) {
  if (!metadata || !Number.isInteger(metadata.bytes) || metadata.bytes < 0 ||
      typeof metadata.sha256 !== 'string') {
    throw new Error(`Invalid integrity metadata for ${label} at ${filePath}.`);
  }
  let bytes;
  try {
    bytes = readFileSync(filePath);
  } catch (error) {
    throw new Error(`Unable to read ${label} at ${filePath}: ${error.message}`);
  }
  if (bytes.length !== metadata.bytes) {
    throw new Error(`Byte count mismatch for ${label} at ${filePath}.`);
  }
  if (createHash('sha256').update(bytes).digest('hex') !== metadata.sha256) {
    throw new Error(`SHA-256 mismatch for ${label} at ${filePath}.`);
  }
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON in ${label} at ${filePath}: ${error.message}`);
  }
}

export function getApiSearchText(row, api) {
  const values = [row.class_name, row.category, row.name, row.longname, row.memberof];
  collectSearchText(api, '', values);
  return values.join(' ').toLocaleLowerCase();
}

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

export function getApiSearchTerms(row, searchText, { includeHanTrigrams = true } = {}) {
  const terms = new Set(searchText.match(/[\p{L}\p{N}]+/gu) || []);
  for (const run of searchText.match(/\p{Script=Han}+/gu) || []) {
    const characters = Array.from(run);
    for (let size = 1; size <= (includeHanTrigrams ? 3 : 2); size += 1) {
      for (let index = 0; index <= characters.length - size; index += 1) {
        terms.add(characters.slice(index, index + size).join(''));
      }
    }
  }
  for (const identifier of [row.class_name, row.name, row.longname, row.memberof]) {
    for (const run of String(identifier || '').toLocaleLowerCase().match(/[a-z0-9]+/g) || []) {
      const characters = Array.from(run);
      for (let size = 2; size <= 3; size += 1) {
        for (let index = 0; index <= characters.length - size; index += 1) {
          terms.add(characters.slice(index, index + size).join(''));
        }
      }
    }
  }
  return [...terms].join(' ');
}
