// Writes the AltStore/SideStore source that lets the phone follow this fork's releases.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [dir, tag, repo] = process.argv.slice(2)
const info = JSON.parse(readFileSync(path.join(dir, 'ios-info.json'), 'utf8'))
const ipa = 'orca-ios-unsigned.ipa'
const privacy = Object.fromEntries(
  Object.entries(info).filter(([key, value]) => /^NS.*UsageDescription$/.test(key) && typeof value === 'string')
)
const description = 'Unofficial personal build of Orca. Not made, reviewed or supported by the Orca team.'
const source = {
  name: 'OrcaVIP (unofficial)',
  identifier: `${info.CFBundleIdentifier}.source`,
  website: `https://github.com/${repo}`,
  apps: [{
    name: info.CFBundleDisplayName,
    bundleIdentifier: info.CFBundleIdentifier,
    developerName: 'Unofficial personal build',
    localizedDescription: description,
    iconURL: `https://raw.githubusercontent.com/${repo}/${tag}/mobile/assets/icon.png`,
    versions: [{
      version: info.CFBundleShortVersionString,
      buildVersion: info.CFBundleVersion,
      date: new Date().toISOString(),
      localizedDescription: `https://github.com/${repo}/releases/tag/${tag}`,
      downloadURL: `https://github.com/${repo}/releases/download/${tag}/${ipa}`,
      size: statSync(path.join(dir, ipa)).size,
      minOSVersion: info.MinimumOSVersion
    }],
    appPermissions: { entitlements: ['com.apple.security.application-groups'], privacy }
  }],
  news: []
}
writeFileSync(path.join(dir, 'altstore-source.json'), JSON.stringify(source, null, 2))
