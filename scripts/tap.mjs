// Clicks what shows exactly this text in an app, through its debugging port.
import { tap } from './devtools.mjs'

const [port, text] = process.argv.slice(2)
await tap(port, text)
console.log(`Clicked "${text}"`)
process.exit()
