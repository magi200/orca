import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDaemonSocketPath } from '../../daemon/launch/daemon-spawner'
import { KeptProviderRelayUnreachableError } from '../../provider-relay/provider-relay-kept-rebind'
import { recordDaemonStartupFailure } from './daemon-administrator-refusal'

const host = vi.hoisted(() => ({ runtimeDir: '' }))
vi.mock('../../daemon/launch/daemon-launch-paths', () => ({
  getDaemonRuntimeDirPath: () => host.runtimeDir
}))
vi.mock('../../windows/windows-administrator-status', () => ({
  getWindowsAdministratorStatus: async () => false
}))

// The access an administrator's pipe gives everyone else: administrators and the system only.
const ADMINISTRATOR_PIPE = `
$acl = New-Object System.IO.Pipes.PipeSecurity
$acl.SetSecurityDescriptorSddlForm('D:P(A;;FA;;;SY)(A;;FA;;;BA)')
$pipe = New-Object System.IO.Pipes.NamedPipeServerStream($env:PIPE_NAME, 'InOut', 1, 'Byte', 'Asynchronous', 0, 0, $acl)
[Console]::Out.WriteLine('ready')
[Console]::In.ReadLine() | Out-Null
`

describe.runIf(process.platform === 'win32')('a terminal service this app cannot open', () => {
  let service: ChildProcess | undefined
  let server: Server | undefined

  beforeEach(() => {
    host.runtimeDir = mkdtempSync(join(tmpdir(), 'orca-refused-'))
  })
  afterEach(() => {
    service?.kill()
    server?.close()
    rmSync(host.runtimeDir, { recursive: true, force: true })
  })

  // Starts PowerShell, which is slow on Windows runners.
  it('names the missing administrator rights only while they are the obstacle', async () => {
    const pipe = getDaemonSocketPath(host.runtimeDir)
    service = spawn('powershell.exe', ['-NoProfile', '-Command', ADMINISTRATOR_PIPE], {
      env: { ...process.env, PIPE_NAME: pipe.slice('\\\\?\\pipe\\'.length) },
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true
    })
    await new Promise((resolve) => service!.stdout!.once('data', resolve))

    await recordDaemonStartupFailure('could not be confirmed stopped')
    const refused = new KeptProviderRelayUnreachableError('chat', 'unreachable')
    expect(refused.code).toBe('administrator')
    expect(JSON.stringify(refused.providerDiagnostic)).toContain('Run as administrator')
    // Refusals with another cause keep it.
    expect(new KeptProviderRelayUnreachableError('chat', 'held-by-other').code).toBe(
      'held-by-other'
    )

    const exited = new Promise((resolve) => service!.once('exit', resolve))
    service.kill()
    await exited
    server = createServer((socket) => socket.destroy())
    await new Promise<void>((resolve) => server!.listen(pipe, resolve))
    await recordDaemonStartupFailure('did not answer')
    expect(new KeptProviderRelayUnreachableError('chat', 'unreachable').code).toBe('unreachable')
  }, 30_000)
})
