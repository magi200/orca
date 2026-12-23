// AltStore and SideStore rename the App Group per Apple ID and list the result in ALTAppGroups; follow it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.join(process.argv[2], 'node_modules/expo-widgets/ios')
if (!existsSync(root)) {
  console.log('::notice::No expo-widgets in this build')
  process.exit(0)
}
const lookup = /Bundle\.main\.object\(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier"\) as\? String/g
const expected = { 'WidgetsStorage.swift': 1, 'Widgets/TimelineProvider.swift': 2 }
for (const [file, count] of Object.entries(expected)) {
  const target = path.join(root, file)
  const source = readFileSync(target, 'utf8')
  const found = source.match(lookup)?.length ?? 0
  if (found !== count) throw new Error(`${file}: expected ${count} App Group lookups, found ${found}`)
  writeFileSync(target, source.replace(lookup, 'signedWidgetsAppGroup()'))
}
writeFileSync(path.join(root, 'SignedWidgetsAppGroup.swift'), `import Foundation

func signedWidgetsAppGroup() -> String? {
  let declared = Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String
  let signed = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
  guard let declared else { return signed.first }
  return signed.first { $0.hasPrefix(declared) } ?? declared
}
`)
