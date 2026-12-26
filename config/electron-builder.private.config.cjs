// Unofficial personal build: upstream's packaging with this fork's update feed and no signing identity.
// The names below only fit source that config/scripts/private-build/apply-app-identity.mjs has renamed.
const { APP_RELEASE_REPO } = require('../src/shared/updater/app-release-repo.ts')
const upstream = require('./electron-builder.config.cjs')

const [owner, repo] = APP_RELEASE_REPO.split('/')
const { publisherName: _publisherName, ...signtoolOptions } = upstream.win.signtoolOptions

if (upstream.productName !== 'OrcaVIP' || !upstream.appId.endsWith('.orcavip')) {
  throw new Error(`This source still has official Orca's identity (${upstream.appId})`)
}

const CLI = 'native/windows-cli-launcher/.build/orca.exe'
const moved = new Set(['bin/orca.exe', 'bin/orca.cmd', 'bin/orca-administrator-restart.exe'])
const kept = upstream.win.extraResources.filter(({ to }) => !moved.has(to))
if (kept.length !== upstream.win.extraResources.length - moved.size) {
  throw new Error('Upstream moved its Windows command files')
}

module.exports = {
  ...upstream,
  // Installed apps read latest.yml and stable.yml; a private revision (1.4.323-vip.1) would write vip.yml.
  detectUpdateChannel: false,
  // Decides %APPDATA%\orcavip, the install folder and the update cache.
  extraMetadata: { ...upstream.extraMetadata, name: 'orcavip' },
  // An unsigned build that names a publisher rejects every one of its own updates.
  win: {
    ...upstream.win,
    signtoolOptions,
    verifyUpdateCodeSignature: false,
    extraResources: [
      ...kept,
      // resources/bin goes on the user's PATH, so it must not hold a second `orca`.
      { from: CLI, to: 'bin/orcavip.exe' },
      { from: 'resources/win32/bin/orcavip.cmd', to: 'bin/orcavip.cmd' },
      // Only this app's own terminals see this folder.
      { from: CLI, to: 'agent-bin/orca.exe' },
      { from: CLI, to: 'agent-bin/orcavip.exe' },
      { from: 'resources/win32/bin/orca.cmd', to: 'agent-bin/orca.cmd' },
      {
        from: 'native/windows-cli-launcher/.build/orca-administrator-restart.exe',
        to: 'agent-bin/orca-administrator-restart.exe'
      }
    ]
  },
  publish: { provider: 'github', owner, repo, releaseType: 'draft' }
}
