// Unofficial personal build: its own identity, and the desktop version so both halves match.
const { version } = require('../package.json')

const BUNDLE_ID = 'io.github.magi200.orca'

module.exports = (config) => ({
  ...config,
  version,
  ios: {
    ...config.ios,
    bundleIdentifier: BUNDLE_ID,
    buildNumber: process.env.ORCA_IOS_BUILD_NUMBER || '1',
    infoPlist: { ...config.ios?.infoPlist, CFBundleDisplayName: 'My Orca' }
  }
})
