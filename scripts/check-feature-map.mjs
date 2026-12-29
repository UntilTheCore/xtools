#!/usr/bin/env node
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'

const configName = 'feature-map.config.json'
const contains = (parent, child) => parent === child || child.startsWith(`${parent}/`)
// Match links before code spans so that `code` in a link label is allowed,
// but a link-shaped example inside an inline code span is skipped.
const inlinePattern = /(?<!\\)(?:!?\[(?:\\.|[^[\]\\\r\n]|\[[^\]\r\n]*\])+\]\((<[^>\r\n]+>|[^\s()]+)(?:\s+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\)))?\)|(`+).*?\2(?!`))/g

function repoPath(value) {
  return typeof value === 'string' && value !== '' &&
    value.split('/').every(part => part !== '' && part !== '.' && part !== '..' &&
      !/[\\:*?"<>|\u0000-\u001f]/.test(part))
}

function validate(root) {
  const errors = []
  const issue = (where, message) => errors.push(`${where}: ${message}`)
  const directories = new Map()
  const readDir = path => {
    if (!directories.has(path)) {
      directories.set(path, new Map(readdirSync(join(root, path), { withFileTypes: true })
        .map(item => [item.name, item])))
    }
    return directories.get(path)
  }
  // Verify the spelling in the directory listing even on case insensitive
  // filesystems. Never traverse symlinks or junctions to check a path.
  const kind = path => {
    if (path === '.') return 'directory'
    let parent = ''
    const parts = path.split('/')
    for (const [index, part] of parts.entries()) {
      const item = readDir(parent).get(part)
      if (!item || item.isSymbolicLink()) return 'missing'
      if (index === parts.length - 1) {
        return item.isDirectory() ? 'directory' : item.isFile() ? 'file' : 'missing'
      }
      if (!item.isDirectory()) return 'missing'
      parent = parent ? `${parent}/${part}` : part
    }
  }

  if (kind(configName) !== 'file') throw new Error(`${configName} is missing from the project root`)
  const cfg = JSON.parse(readFileSync(join(root, configName), 'utf8').replace(/^\uFEFF/, ''))
  if (!repoPath(cfg?.index) || !repoPath(cfg?.docsDir) || !cfg.index.endsWith('.md') ||
      !Array.isArray(cfg.coverageRoots) || !cfg.coverageRoots.every(repoPath) ||
      !Array.isArray(cfg.ignore) || !cfg.ignore.every(repoPath) ||
      cfg.ignore.some(path => !cfg.coverageRoots.some(base => base !== path && contains(base, path)) ||
        cfg.coverageRoots.some(base => contains(path, base))) ||
      contains(cfg.docsDir, cfg.index)) {
    throw new Error(`${configName} needs valid index, docsDir, coverageRoots, and ignore paths`)
  }
  if (kind(cfg.index) !== 'file') {
    throw new Error(`${cfg.index}: index is missing or is not a regular file`)
  }
  const ignored = path => cfg.ignore.some(prefix => contains(prefix, path))
  const contents = new Map()
  function readDoc(path) {
    if (!contents.has(path)) {
      let fence
      const lines = readFileSync(join(root, path), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
        .flatMap((text, i) => {
          const quoted = /^(?: {0,3}>[ \t]?)+/.exec(text)?.[0]
          const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text.slice(quoted?.length ?? 0))
          if (fence) {
            if (delimiter && delimiter[1][0] === fence[0] &&
                delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = undefined
            return []
          }
          if (delimiter) {
            fence = delimiter[1]
            return []
          }
          return [{ text: text.trim(), where: `${path}:${i + 1}` }]
        })
      contents.set(path, lines)
    }
    return contents.get(path)
  }

  function block(path, name, optional = false) {
    const lines = readDoc(path)
    const start = `<!-- feature-map:${name}:start -->`
    const end = `<!-- feature-map:${name}:end -->`
    const markers = lines.flatMap((line, i) => [start, end].includes(line.text) ? [i] : [])
    if (!markers.length && optional) return []
    if (markers.length !== 2 || lines[markers[0]].text !== start || lines[markers[1]].text !== end) {
      issue(path, `expected exactly one ordered ${name} block`)
      return []
    }
    const body = lines.slice(markers[0] + 1, markers[1])
    if (name !== 'ownership') return body.filter(line => line.text)
    const first = body.findIndex(line => line.text)
    const last = body.findLastIndex(line => line.text)
    return first === -1 ? [] : body.slice(first, last + 1)
  }

  function linkTarget(doc, destination, where) {
    const href = destination.replace(/^<(.*)>$/, '$1')
    if (href.startsWith('#') || /^(?:https?:|mailto:|\/\/)/i.test(href)) return
    try {
      const part = decodeURIComponent(href.split(/[?#]/, 1)[0])
      if (!part || part.startsWith('/') || /[\\:\u0000-\u001f]/.test(part)) throw Error()
      const target = posix.normalize(posix.join(posix.dirname(doc), part)).replace(/\/$/, '')
      if (target !== '.' && !repoPath(target)) throw Error()
      return target
    } catch {
      issue(where, `invalid or out-of-repository link: ${href}`)
    }
  }

  const docs = new Set()
  const listed = new Set()
  const docsKind = kind(cfg.docsDir)
  if (docsKind === 'directory') {
    for (const [name, entry] of readDir(cfg.docsDir)) {
      if (!name.endsWith('.md')) continue
      if (entry.isFile()) docs.add(`${cfg.docsDir}/${name}`)
      else issue(cfg.docsDir, `${name} is not a regular Markdown file`)
    }
  } else if (docsKind === 'file') {
    issue(cfg.docsDir, 'expected a section directory')
  }

  for (const line of block(cfg.index, 'sections', docs.size === 0)) {
    const match = /^- \[[^\]\r\n]+\]\((<[^>\r\n]+>|[^\s()]+)\)$/.exec(line.text)
    const path = match && linkTarget(cfg.index, match[1], line.where)
    if (!path || !docs.has(path)) {
      issue(line.where, 'expected one bullet link to a section Markdown file')
    } else if (listed.has(path)) {
      issue(line.where, `section listed twice: ${path}`)
    } else {
      listed.add(path)
    }
  }
  for (const doc of docs) if (!listed.has(doc)) issue(doc, 'not listed in the index sections block')

  const owners = new Map()
  const hasDirectoryOwner = path => {
    for (let parent = posix.dirname(path); parent !== '.'; parent = posix.dirname(parent)) {
      if (owners.get(parent)?.directory) return parent
    }
  }
  const cells = text => text.startsWith('|') && text.endsWith('|')
    ? text.slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim()) : []
  for (const doc of docs) {
    const [header, divider, ...rows] = block(doc, 'ownership')
    if (!header || cells(header.text).length !== 3 || cells(header.text).some(cell => !cell) ||
        !divider || cells(divider.text).length !== 3 ||
        !cells(divider.text).every(cell => /^:?-{3,}:?$/.test(cell)) || rows.length === 0) {
      issue(doc, 'ownership block must contain one three-column table with at least one entry')
      continue
    }
    for (const line of rows) {
      const columns = cells(line.text)
      const raw = /^`([^`]+)`$/.exec(columns[0] ?? '')?.[1]
      const directory = raw?.endsWith('/') ?? false
      const path = directory ? raw.slice(0, -1) : raw
      if (columns.length !== 3 || !repoPath(path) || !columns[1] || !columns[2]) {
        issue(line.where, 'expected `repository/path`, responsibility, and a verification cell')
        continue
      }
      if (ignored(path)) issue(line.where, `registered path is excluded from coverage: ${path}`)
      if (kind(path) !== (directory ? 'directory' : 'file')) {
        issue(line.where, `missing path or wrong type: ${raw}`)
      }
      const previous = owners.get(path)
      if (previous) issue(line.where, `duplicate owner: ${path} (first at ${previous.where})`)
      else owners.set(path, { directory, where: line.where })
    }
  }
  for (const [path, { where }] of owners) {
    const parent = hasDirectoryOwner(path)
    if (parent) issue(where, `${path} overlaps directory owner ${parent}/`)
  }

  for (const doc of [cfg.index, ...docs]) {
    for (const { text, where } of readDoc(doc)) {
      for (const match of text.matchAll(inlinePattern)) {
        if (!match[1]) continue
        const target = linkTarget(doc, match[1], where)
        if (target && kind(target) === 'missing') issue(where, `broken link: ${target}`)
      }
    }
  }

  const visited = new Set()
  let fileCount = 0
  function walk(base) {
    if (visited.has(base)) return
    visited.add(base)
    for (const [name, entry] of readDir(base)) {
      const path = `${base}/${name}`
      if (ignored(path)) continue
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) {
        fileCount++
        if (!owners.has(path) && !hasDirectoryOwner(path)) issue(path, 'no map owner')
      } else {
        issue(path, 'not a regular file or directory; explicitly exclude it or replace it')
      }
    }
  }
  for (const base of cfg.coverageRoots) {
    if (kind(base) !== 'directory') issue(configName, `missing coverage directory: ${base}`)
    else walk(base)
  }
  if (errors.length) {
    console.error(errors.map(error => `[feature-map] ${error}`).join('\n'))
    return 1
  }
  console.log(`[feature-map] ${docs.size} sections, ${owners.size} ownership entries, ${fileCount} covered files`)
  if (!cfg.coverageRoots.length) console.log('[feature-map] No coverage roots configured.')
  return 0
}

try {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 2 || args[0] !== '--root' || !args[1])) {
    throw new Error('usage: node scripts/check-feature-map.mjs [--root <directory>]')
  }
  const root = realpathSync(args.length ? resolve(args[1]) : resolve(process.cwd()))
  if (!lstatSync(root).isDirectory()) throw new Error('--root must be a directory')
  process.exitCode = validate(root)
} catch (error) {
  console.error(`[feature-map] ${error.message}`)
  process.exitCode = 1
}
