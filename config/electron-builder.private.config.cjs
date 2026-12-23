// Unofficial personal build: upstream's packaging with this fork's update feed and no signing identity.
const { APP_RELEASE_REPO } = require('../src/shared/updater/app-release-repo.ts')
const upstream = require('./electron-builder.config.cjs')

const [owner, repo] = APP_RELEASE_REPO.split('/')
const { publisherName: _publisherName, ...signtoolOptions } = upstream.win.signtoolOptions

module.exports = {
  ...upstream,
  // An unsigned build that names a publisher rejects every one of its own updates.
  win: { ...upstream.win, signtoolOptions, verifyUpdateCodeSignature: false },
  publish: { provider: 'github', owner, repo, releaseType: 'draft' }
}
