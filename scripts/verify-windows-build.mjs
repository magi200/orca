// Fails unless the packaged app follows the fork and only the fork.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const [dist, version, repo] = process.argv.slice(2)
const [owner, name] = repo.split('/')
const fail = (message) => {
  console.error(`::error::${message}`)
  process.exit(1)
}
const resources = path.join(dist, 'win-unpacked', 'resources')
const update = readFileSync(path.join(resources, 'app-update.yml'), 'utf8')
if (!new RegExp(`^owner: ${owner}$`, 'm').test(update) || !new RegExp(`^repo: ${name}$`, 'm').test(update)) {
  fail(`app-update.yml does not point at ${repo}:\n${update}`)
}
if (/publisherName/.test(update)) fail('app-update.yml names a publisher; an unsigned update would be refused')

const asar = readFileSync(path.join(resources, 'app.asar'), 'latin1')
if (!asar.includes(repo)) fail(`app.asar never mentions ${repo}`)
for (const feed of ['stablyai/orca/releases.atom', 'stablyai/orca/releases/latest']) {
  if (asar.includes(feed)) fail(`app.asar still contains the official feed ${feed}`)
}

// Everything below keeps the app apart from an official Orca on the same PC.
const has = (...parts) => existsSync(path.join(dist, 'win-unpacked', ...parts))
if (!has('OrcaVIP.exe') || has('Orca.exe')) fail('The app is not called OrcaVIP.exe')
const onPath = readdirSync(path.join(resources, 'bin'))
if (!onPath.includes('orcavip.exe') || onPath.some((file) => /^orca\./i.test(file))) {
  fail(`resources/bin goes on PATH and would shadow official Orca's command: ${onPath.join(', ')}`)
}
if (!has('resources', 'agent-bin', 'orca.exe')) fail("The app's own terminals have no orca command")
if (!asar.includes('.orcavip') || !asar.includes('ORCAVIP_AGENT_HOOK_PORT')) fail('app.asar was not renamed')
for (const shared of ['com.stablyai.orca', 'ORCA_AGENT_HOOK_PORT=', "DEFAULT_WS_PORT = 6768"]) {
  if (asar.includes(shared)) fail(`app.asar still uses official Orca's ${shared}`)
}
if (!/^updaterCacheDirName: orcavip-updater$/m.test(update)) fail(`The update cache is shared:\n${update}`)

// Packaging has checked the hash of every file in it.
const servers = Object.keys(JSON.parse(readFileSync(path.join(resources, 'orcad-template', 'orcad-template.json'), 'utf8')).targets).sort()
const wanted = ['linux-arm64-glibc', 'linux-arm64-musl', 'linux-x64-glibc', 'linux-x64-glibc217', 'linux-x64-musl', 'win32-arm64', 'win32-x64']
const absent = wanted.filter((target) => !servers.includes(target))
if (absent.length) fail(`SSH hosts of these kinds would stop working: ${absent.join(', ')}`)
console.log(`Servers for SSH hosts: ${servers.join(', ')}`)

if (asar.includes('verify-windows-build')) fail('The automation scripts were packed into the app')

const manifest = readFileSync(path.join(dist, 'latest.yml'), 'utf8')
if (!new RegExp(`^version: ${version.replaceAll('.', '\\.')}$`, 'm').test(manifest)) fail(`latest.yml is not ${version}`)
const installer = path.join(dist, 'orcavip-windows-setup.exe')
const sha512 = createHash('sha512').update(readFileSync(installer)).digest('base64')
if (!manifest.includes(sha512)) fail('latest.yml does not carry the installer checksum')
if (statSync(installer).size < 50_000_000) fail('Installer is suspiciously small')
// Windows clients on the stable channel read stable.yml.
copyFileSync(path.join(dist, 'latest.yml'), path.join(dist, 'stable.yml'))
console.log(update, manifest)
