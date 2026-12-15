import { access, constants, stat } from 'node:fs/promises'
import { posix, win32 } from 'node:path'

async function executable(file) {
  try {
    await access(file, constants.X_OK)
    return (await stat(file)).isFile()
  } catch { return false }
}

// The renderer receives names only. Re-discover trusted locations in the
// runtime, so no user-supplied command, argument or path can cross IPC.
export async function engines({ platform = process.platform, env = process.env,
  resources = process.resourcesPath, exists = executable } = {}) {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const found = new Map()
  const add = async (name, files) => {
    for (const file of files) {
      if (file && path.isAbsolute(file) && await exists(file)) {
        found.set(name, file)
        return
      }
    }
  }
  if (env.WUT_CHROMIUM) {
    if (!path.isAbsolute(env.WUT_CHROMIUM)) throw new Error('Expected absolute Chromium path')
    await add('managed', [env.WUT_CHROMIUM])
    return found // Respect the operator's executable pin even if it disappeared.
  }
  if (resources) await add('bundled', [path.join(resources, 'chromium', windows ? 'chrome.exe' : 'chrome')])
  if (windows) {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean)
    const files = file => roots.map(root => path.join(root, file))
    await add('chrome', files('Google/Chrome/Application/chrome.exe'))
    await add('edge', files('Microsoft/Edge/Application/msedge.exe'))
    await add('chromium', files('Chromium/Application/chrome.exe'))
  } else if (platform === 'darwin') {
    await add('chrome', ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'])
  } else {
    await add('chromium', ['/usr/bin/chromium', '/usr/bin/chromium-browser'])
    await add('chrome', ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'])
    await add('edge', ['/usr/bin/microsoft-edge-stable', '/usr/bin/microsoft-edge'])
  }
  return found
}

export function windowAvailable(platform = process.platform, env = process.env) {
  return platform === 'win32' ? env.SESSIONNAME?.toLowerCase() !== 'services'
    : platform === 'linux' && !!env.DISPLAY
}
