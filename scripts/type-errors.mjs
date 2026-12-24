// Tells the type errors the patches cause from those upstream's main has by itself.
const errorsIn = (text) => text.split('\n').map((line) => line.trimEnd()).filter((line) => /error TS\d+/.test(line))
// Patches move lines, so the position says nothing.
const place = (line) => line.replace(/\(\d+,\d+\)/, '')

export function splitTypeErrors(patched, upstream) {
  const known = new Set(errorsIn(upstream).map(place))
  const all = [...new Set(errorsIn(patched))]
  return { ours: all.filter((line) => !known.has(place(line))), upstreams: all.filter((line) => known.has(place(line))) }
}
