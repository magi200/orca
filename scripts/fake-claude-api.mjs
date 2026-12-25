// Stands in for the Claude API so real Claude Code runs without an account: asks for one command, then stops.
// With "plain" it only answers, repeating the last thing it was told.
import { createServer } from 'node:http'

const plain = process.argv[2] === 'plain'
const COMMAND = 'orca status --json > "$PROOF_STATUS"'
const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`

createServer(async (request, response) => {
  let body = ''
  for await (const chunk of request) body += chunk
  const path = request.url.split('?')[0]
  if (request.method !== 'POST' || !path.endsWith('/messages')) {
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1,"data":[]}')
    return
  }
  const { messages, tools = [], stream, model } = JSON.parse(body)
  const ran = JSON.stringify(messages).includes('"tool_result"')
  const shell = !plain && tools.some(({ name }) => name === 'Bash')
  const block = shell && !ran
    ? { type: 'tool_use', id: 'toolu_proof', name: 'Bash', input: { command: COMMAND, description: 'Ask the app for its status' } }
    : { type: 'text', text: plain ? `Heard: ${/PROOF-\w+/g[Symbol.match](JSON.stringify(messages.filter(({ role }) => role === 'user').at(-1)))?.at(-1) ?? 'nothing'}` : 'Finished.' }
  // An app lists an agent only while it is there, so the last answer takes as long as a real one.
  if (ran && !plain) await new Promise((resolve) => setTimeout(resolve, 25_000))
  const reason = block.type === 'tool_use' ? 'tool_use' : 'end_turn'
  console.log(`${model}: ${block.type}`)
  const message = { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }
  if (!stream) {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...message, content: [block], stop_reason: reason }))
    return
  }
  const [start, delta] = block.type === 'tool_use'
    ? [{ ...block, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }]
    : [{ type: 'text', text: '' }, { type: 'text_delta', text: block.text }]
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.end([
    event('message_start', { message: { ...message, content: [], stop_reason: null } }),
    event('content_block_start', { index: 0, content_block: start }),
    event('content_block_delta', { index: 0, delta }),
    event('content_block_stop', { index: 0 }),
    event('message_delta', { delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 1 } }),
    event('message_stop', {})
  ].join(''))
}).listen(8787, '127.0.0.1', () => console.log('listening'))
