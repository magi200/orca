// The browser app is the phone app itself, built from mobile/app: every route is collected, so a new
// upstream screen ships without hand work. This file is the one list of what stands in for native code.
import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectMobileWebAppRoutes } from '../../mobile-web-app/mobile-web-app-route-manifest.mjs'
import { MOBILE_WEB_PAGE_ROUTES } from './mobile-web-page-routes.mjs'
import {
  BROWSER_ROUTES,
  LOADED_AT_START,
  NATIVE_PACKAGES,
  PHONE_MODULES,
  PHONE_PLATFORM_MODULES,
  STAND_IN_MODULES
} from './browser-app-coverage.mjs'

const projectDir = fileURLToPath(new URL('../../../..', import.meta.url))
const mobileDir = join(projectDir, 'mobile')
const browserAppDir = join(mobileDir, 'src', 'browser-app')
const standInDir = join(browserAppDir, 'stand-ins')
const phoneAppDir = join(browserAppDir, 'phone-app')
const PLUGIN_NAME = 'orca-browser-app'
const SOURCE_EXTENSIONS = ['.tsx', '.ts']
const INLINE_PICTURE_MAX_BYTES = 12 * 1024
const COVERAGE_FILE = 'config/scripts/build/mobile-web-app/browser-app-coverage.mjs'

const posix = (path) => path.split(sep).join('/')

function sourceFile(stem) {
  return SOURCE_EXTENSIONS.map((extension) => `${stem}${extension}`).find((path) =>
    existsSync(path)
  )
}

function mustExist(path, why) {
  if (!path || !existsSync(path)) {
    throw new Error(`[browser-app] ${why}; update ${COVERAGE_FILE}`)
  }
  return path
}

/** Every screen of mobile/app: its own file, or the browser's version of it. */
export async function collectBrowserAppRoutes(appDir) {
  const hostRoutes = await collectMobileWebAppRoutes(appDir)
  const own = new Map(hostRoutes.map((route) => [route.key, route.module]))
  for (const entry of await readdir(appDir, { withFileTypes: true })) {
    const isScreen = entry.isFile() && /^[a-z][\w-]*\.tsx$/.test(entry.name)
    if (isScreen) {
      own.set(`./${entry.name}`, join(appDir, entry.name))
    } else if (entry.isDirectory() && entry.name !== 'h') {
      for (const { key, module } of await collectMobileWebAppRoutes(appDir, entry.name)) {
        own.set(key, module)
      }
    }
  }
  for (const [key, override] of Object.entries(BROWSER_ROUTES)) {
    if (!own.has(key)) {
      throw new Error(
        `[browser-app] the phone app no longer has the screen ${key}; remove it from BROWSER_ROUTES in ${COVERAGE_FILE}`
      )
    }
    own.set(
      key,
      mustExist(sourceFile(join(browserAppDir, override.module)), `${override.module} is missing`)
    )
  }
  return [...own.entries()]
    .map(([key, module]) => ({ key, module }))
    .sort((left, right) => (left.key < right.key ? -1 : 1))
}

const PACKAGE_NAME = /^(@[^/]+\/[^/]+|[^./@][^/]*)/

// A package with iOS code in it, which a browser can't run as it is.
function isNativePackage(name) {
  const root = join(mobileDir, 'node_modules', name)
  return existsSync(join(root, 'expo-module.config.json')) || existsSync(join(root, 'ios'))
}

/** The phone's own file for each module, by the path imports name. One with several known places is used in
 *  every place that exists, or the browser would silently get the page's version from the other. */
export function phoneModuleFiles(modules, appDir) {
  const phone = new Map()
  for (const places of modules) {
    const known = [places].flat()
    const found = known.filter((stem) => sourceFile(join(appDir, stem)))
    if (found.length === 0) {
      mustExist(null, `the phone app no longer has ${known.join(' or ')}`)
    }
    for (const stem of found) {
      phone.set(join(appDir, stem), sourceFile(join(appDir, stem)))
    }
  }
  return phone
}

function handledModules() {
  const phone = phoneModuleFiles(PHONE_MODULES, mobileDir)
  const standIns = new Map()
  for (const [stem, standIn] of Object.entries(STAND_IN_MODULES)) {
    mustExist(
      sourceFile(join(mobileDir, stem)) ?? sourceFile(join(mobileDir, stem, 'index')),
      `the phone app no longer has ${stem}`
    )
    standIns.set(
      join(mobileDir, stem),
      mustExist(sourceFile(join(standInDir, standIn)), `${standIn} is missing`)
    )
  }
  const phonePlatform = new Set(
    PHONE_PLATFORM_MODULES.map((stem) =>
      mustExist(sourceFile(join(mobileDir, stem)), `the phone app no longer has ${stem}`)
    )
  )
  return { phone, standIns, phonePlatform }
}

const browserAppPlugin = {
  name: PLUGIN_NAME,
  setup(build) {
    const { phone, standIns, phonePlatform } = handledModules()
    const native = new Map()
    build.onResolve({ filter: /.*/ }, async (args) => {
      if (
        args.pluginData?.[PLUGIN_NAME] ||
        args.kind === 'entry-point' ||
        args.namespace !== 'file'
      ) {
        return undefined
      }
      if (args.path.startsWith('.')) {
        const stem = resolve(args.resolveDir, args.path).replace(/\.tsx?$/, '')
        // phone-app/ names the phone's own file where the browser also keeps the page's version.
        if (args.importer.startsWith(phoneAppDir + sep)) {
          const file = sourceFile(stem)
          return file ? { path: file } : undefined
        }
        const standIn = standIns.get(stem)
        if (standIn && !args.importer.startsWith(standInDir + sep)) {
          return { path: standIn }
        }
        const phoneFile = phone.get(stem)
        if (phoneFile) {
          return { path: phoneFile }
        }
        if (stem.startsWith(join(mobileDir, 'modules') + sep)) {
          throw new Error(
            unhandled(posix(relative(mobileDir, stem)), args.importer, 'STAND_IN_MODULES')
          )
        }
        if (stem.endsWith(`global-state${sep}browserHistoryAdapter`)) {
          return { path: sourceFile(join(browserAppDir, 'app-history')) }
        }
        if (stem.endsWith(`exports${sep}RefreshControl`)) {
          return { path: sourceFile(join(standInDir, 'RefreshControl')) }
        }
        if (args.path === './ModalPortal' && args.resolveDir.endsWith(`exports${sep}Modal`)) {
          return { path: sourceFile(join(standInDir, 'ModalPortal')) }
        }
        return undefined
      }
      const name = PACKAGE_NAME.exec(args.path)?.[1]
      if (!name || args.importer.includes('node_modules')) {
        return undefined
      }
      if (args.path === 'react-native' && phonePlatform.has(args.importer)) {
        return { path: sourceFile(join(standInDir, 'react-native-as-phone')) }
      }
      const treatment = NATIVE_PACKAGES[name]
      if (treatment?.standIn) {
        return args.importer.startsWith(standInDir + sep)
          ? undefined
          : {
              path: mustExist(
                sourceFile(join(standInDir, treatment.standIn)),
                `${treatment.standIn} is missing`
              )
            }
      }
      if (treatment?.nativeOnly) {
        throw new Error(
          `[browser-app] ${posix(relative(mobileDir, args.importer))} now brings "${name}" into the web app, ` +
            `which was native only (${treatment.nativeOnly}). ` +
            `Give that file a browser version in STAND_IN_MODULES of ${COVERAGE_FILE}.`
        )
      }
      if (!native.has(name)) {
        native.set(name, isNativePackage(name))
      }
      if (native.get(name) && !treatment) {
        throw new Error(unhandled(name, args.importer, 'NATIVE_PACKAGES'))
      }
      return undefined
    })
    // A manifest lists at most 256 files; small pictures travel inside the scripts that show them.
    build.onLoad({ filter: /\.(?:png|webp)$/ }, async (args) => {
      const contents = await readFile(args.path)
      if (contents.byteLength > INLINE_PICTURE_MAX_BYTES) {
        return undefined
      }
      const type = args.path.endsWith('.webp') ? 'image/webp' : 'image/png'
      const url = `data:${type};base64,${contents.toString('base64')}`
      // Both bundlers' file loaders are CommonJS too: `require('./a.png')` is the URL itself.
      return { contents: `module.exports = ${JSON.stringify(url)}`, loader: 'js' }
    })
    // Phone screens may import zod whole, which would ship its messages in every language.
    build.onLoad({ filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, () => ({
      contents: "export { default as en } from './en.js'",
      loader: 'js'
    }))
    for (const [stem, target] of Object.entries(LOADED_AT_START)) {
      const file = mustExist(
        sourceFile(join(mobileDir, stem)),
        `the phone app no longer has ${stem}, which LOADED_AT_START names`
      )
      build.onLoad(
        { filter: new RegExp(`[\\\\/]${basename(file).replace('.', '\\.')}$`) },
        async (args) =>
          resolve(args.path) === file
            ? {
                contents: loadAtStart(await readFile(file, 'utf8'), target, stem),
                loader: file.endsWith('.tsx') ? 'tsx' : 'ts'
              }
            : undefined
      )
    }
    build.onLoad({ filter: /[\\/]browser-page-routes\.ts$/ }, () => ({
      contents: `export const BROWSER_PAGE_ROUTES = ${JSON.stringify(MOBILE_WEB_PAGE_ROUTES)}`,
      loader: 'js'
    }))
  }
}

// A preloader returning the import promise must still work with React.lazy.
export function loadAtStart(source, request, stem) {
  const promise = typeof request !== 'string'
  const target = promise ? request.promise : request
  const call = `import('${target}')`
  const lazy = promise ? call : `await ${call}`
  if (source.split(call).length !== 2 || !source.includes(lazy)) {
    throw new Error(
      `[browser-app] ${stem} no longer has exactly one ${lazy}; update LOADED_AT_START in ${COVERAGE_FILE}`
    )
  }
  const value = promise ? 'Promise.resolve(loadedAtStart)' : 'loadedAtStart'
  return `import * as loadedAtStart from '${target}'\n${source.replace(lazy, value)}`
}

function unhandled(name, importer, list) {
  return (
    `[browser-app] the phone app now uses the native module "${name}" ` +
    `(${posix(relative(mobileDir, importer))}), which the web app does not handle yet. ` +
    `Add a stand-in under mobile/src/browser-app/stand-ins and name it in ${list} of ${COVERAGE_FILE}, ` +
    'or say there why its own web version is enough.'
  )
}

/** Fails when the phone app has a native package the list doesn't mention. One it dropped breaks nothing. */
export function assertNativePackagesCovered() {
  const { dependencies } = JSON.parse(readFileSync(join(mobileDir, 'package.json'), 'utf8'))
  for (const name of Object.keys(NATIVE_PACKAGES).filter((known) => !dependencies[known])) {
    console.warn(`[browser-app] the phone app dropped "${name}"; it can leave ${COVERAGE_FILE}`)
  }
  const missing = Object.keys(dependencies).filter(
    (name) => isNativePackage(name) && !NATIVE_PACKAGES[name]
  )
  if (missing.length > 0) {
    throw new Error(
      missing
        .map(
          (name) =>
            `[browser-app] the phone app gained the native package "${name}"; say in NATIVE_PACKAGES of ${COVERAGE_FILE} what the web app does for it`
        )
        .join('\n')
    )
  }
}

// The page's first paint is the phone app's launch screen, so neither theme flashes white before the script runs.
function withLaunchCover(html) {
  const icon = readFileSync(join(mobileDir, 'assets', 'splash-icon.png')).toString('base64')
  return html
    .replace(
      '</head>',
      '<style id="orca-launch-style">html{background:#111}' +
        '*{-webkit-tap-highlight-color:transparent}' +
        '#orca-launch{position:fixed;inset:0;z-index:2147483000;background:#111 center/200px no-repeat ' +
        `url(data:image/png;base64,${icon})}</style>\n</head>`
    )
    .replace('<div id="root">', '<div id="orca-launch" aria-hidden="true"></div>\n<div id="root">')
}

const appVersion = () => JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')).version

export const browserAppFlavor =
  process.env.ORCA_BROWSER_APP_BUILD === '1'
    ? {
        entryPoint: join(mobileDir, 'web-entry', 'browser-app.tsx'),
        collectRoutes: async (appDir) => {
          assertNativePackagesCovered()
          return collectBrowserAppRoutes(appDir)
        },
        // More screens share more code; without this they would be cut into more files than a manifest may list.
        chunkMerging: { maxBytes: 128 * 1024, maxUnusedBytes: 48 * 1024 },
        decorateHtml: withLaunchCover
      }
    : null

export function applyBrowserAppOptions(options) {
  if (browserAppFlavor === null) {
    return options
  }
  return {
    ...options,
    define: { ...options.define, 'process.env.ORCA_DESKTOP_VERSION': JSON.stringify(appVersion()) },
    alias: {
      ...options.alias,
      '@react-native-async-storage/async-storage': join(standInDir, 'async-storage.ts')
    },
    plugins: [browserAppPlugin, ...options.plugins]
  }
}
