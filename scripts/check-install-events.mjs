import fs from 'node:fs'
import assert from 'node:assert/strict'
const [file, first] = process.argv.slice(2)
const product = first === 'official' ? 'Orca' : 'OrcaVIP'
const root = '%PROFILE%\\AppData\\Local\\Programs\\' + product
const expected = root + '\\' + product + '.exe'
const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/)
function row(line) {
  return line.slice(1,-1).split('","').map(s=>s.replaceAll('""','"'))
}
const keys = row(lines.shift())
const writes = lines.map(line => Object.fromEntries(row(line).map((value,i)=>[keys[i],value])))
  .filter(w=>w.product===product)
assert(writes.length>0)
const target = writes.filter(w=>/\\9a4049c2\.[^\\]+$/i.test(w.path) && (Number(w.access)&2))
assert(target.length>0)
const warm = target[0]
assert.equal(warm.image, expected)
assert.match(warm.launch, /--remote-debugging-port=933[34]/)
const probe = writes.filter(w=>w.path.endsWith('\\f0e19aa7'))
assert(probe.some(w=>w.image.toLowerCase().endsWith('\\pwsh.exe') && (Number(w.access)&2)))
const others = writes.filter(w=>Number(w.record)>Number(warm.record) && w.image!==expected)
assert(others.length>0 && others.every(w=>probe.includes(w) && w.image.toLowerCase().endsWith('\\pwsh.exe')))
console.log('PASS audit: only deliberate foreign operations after warm-up', others.length,
  'writer PID',probe[0].pid,'warm-up PID',warm.pid)
