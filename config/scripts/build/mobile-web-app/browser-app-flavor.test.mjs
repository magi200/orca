import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PHONE_MODULES } from './browser-app-coverage.mjs'
import { phoneModuleFiles } from './browser-app-flavor.mjs'

describe('the file with the kept bot lists', () => {
  const places = PHONE_MODULES.find((entry) => [entry].flat()[0].endsWith('kept-server-bot-store'))
  const [before, after] = places
  let appDir

  beforeEach(() => {
    appDir = mkdtempSync(join(tmpdir(), 'browser-app-'))
  })
  afterEach(() => rmSync(appDir, { recursive: true, force: true }))

  const add = (...files) => {
    for (const file of files) {
      mkdirSync(dirname(join(appDir, file)), { recursive: true })
      writeFileSync(join(appDir, file), '')
    }
  }
  const used = () =>
    Object.fromEntries(
      [...phoneModuleFiles([places], appDir)].map(([stem, file]) => [
        stem.slice(appDir.length + 1).replaceAll('\\', '/'),
        file.slice(appDir.length + 1).replaceAll('\\', '/')
      ])
    )

  it.each([before, after])('is used from %s', (place) => {
    add(`${place}.ts`, `${place}.web.ts`)
    expect(used()).toEqual({ [place]: `${place}.ts` })
  })

  it('is used from both places when both exist', () => {
    add(`${before}.ts`, `${before}.web.ts`, `${after}.ts`, `${after}.web.ts`)
    expect(used()).toEqual({ [before]: `${before}.ts`, [after]: `${after}.ts` })
  })

  it.each([[[]], [[`${before}.web.ts`, `${after}.web.ts`]]])(
    'stops the build when only %j is left',
    (files) => {
      add(...files)
      expect(used).toThrow(
        `the phone app no longer has ${before} or ${after}; update config/scripts/build/mobile-web-app/browser-app-coverage.mjs`
      )
    }
  )
})
