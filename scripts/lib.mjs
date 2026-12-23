import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'

export const config = JSON.parse(readFileSync(new URL('../stack.json', import.meta.url), 'utf8'))
export const fork = process.env.GITHUB_REPOSITORY || 'magi200/orca'
export const STABLE_TAG = /^v\d+\.\d+\.\d+$/

export function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
    ...options
  }).trim()
}

export function tryRun(cmd, args, options = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options })
}

export function api(path, ...args) {
  return JSON.parse(run('gh', ['api', path, ...args]))
}

// Null only for a real 404, so an outage is never mistaken for "does not exist".
export function apiOrNull(path) {
  const result = tryRun('gh', ['api', path])
  if (result.status === 0) return JSON.parse(result.stdout)
  if (/HTTP 404/.test(result.stderr)) return null
  throw new Error(`gh api ${path}: ${result.stderr.trim()}`)
}

export function compareVersions(a, b) {
  const [x, y] = [a, b].map((tag) => tag.replace(/^v/, '').split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export function output(values) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}\n`)
  process.stdout.write(lines.join(''))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''))
}
