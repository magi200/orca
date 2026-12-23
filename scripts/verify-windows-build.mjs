// Fails unless the packaged app follows the fork and only the fork.
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, statSync } from 'node:fs'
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

if (asar.includes('verify-windows-build')) fail('The automation scripts were packed into the app')

const manifest = readFileSync(path.join(dist, 'latest.yml'), 'utf8')
if (!new RegExp(`^version: ${version.replaceAll('.', '\\.')}$`, 'm').test(manifest)) fail(`latest.yml is not ${version}`)
const installer = path.join(dist, 'orca-windows-setup.exe')
const sha512 = createHash('sha512').update(readFileSync(installer)).digest('base64')
if (!manifest.includes(sha512)) fail('latest.yml does not carry the installer checksum')
if (statSync(installer).size < 50_000_000) fail('Installer is suspiciously small')
// Windows clients on the stable channel read stable.yml.
copyFileSync(path.join(dist, 'latest.yml'), path.join(dist, 'stable.yml'))
console.log(update, manifest)
