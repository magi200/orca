// Languages differ in plural forms, so a plural key counts as present when any form of it is.
const family = (key) => key.replace(/_(zero|one|two|few|many|other)$/, '')

export function pruneCatalog(translated, english, prefix = '') {
  const families = new Set(Object.keys(english ?? {}).map(family))
  const removed = []
  for (const [key, value] of Object.entries(translated)) {
    const name = `${prefix}${key}`
    if (typeof value === 'object') {
      const nested = typeof english?.[key] === 'object' ? english[key] : {}
      removed.push(...pruneCatalog(value, nested, `${name}.`))
      if (Object.keys(value).length === 0) delete translated[key]
    } else if (!families.has(family(key))) {
      delete translated[key]
      removed.push(name)
    }
  }
  return removed
}
