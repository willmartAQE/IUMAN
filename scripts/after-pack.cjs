const { execFileSync } = require('node:child_process')
const path = require('node:path')

/**
 * electron-builder skips signing when no valid Developer ID is installed.
 * Electron binaries still contain a linker ad-hoc signature, which becomes
 * invalid after resources are packaged and causes macOS to report the app as
 * "damaged". Seal the complete bundle with a valid ad-hoc signature.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return

  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const entitlements = path.join(context.packager.projectDir, 'build', 'entitlements.mac.plist')

  execFileSync('/usr/bin/xattr', ['-cr', appPath], { stdio: 'inherit' })
  execFileSync('/usr/bin/codesign', [
    '--force',
    '--deep',
    '--sign', '-',
    '--options', 'runtime',
    '--entitlements', entitlements,
    appPath
  ], { stdio: 'inherit' })

  execFileSync('/usr/bin/codesign', [
    '--verify',
    '--deep',
    '--strict',
    '--verbose=2',
    appPath
  ], { stdio: 'inherit' })
}
