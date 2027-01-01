import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { isNewerVersion, selectRelease, type GitHubRelease } from '../src/main/updater/release'
import { buildInstallerScripts } from '../src/main/updater/installer'

assert.equal(isNewerVersion('0.1.2', '0.1.1'), true)
assert.equal(isNewerVersion('0.2.0', '0.1.99'), true)
assert.equal(isNewerVersion('1.0.0', '0.99.99'), true)
assert.equal(isNewerVersion('0.1.1', '0.1.1'), false)
assert.equal(isNewerVersion('0.1.0', '0.1.1'), false)
assert.equal(isNewerVersion('invalid', '0.1.1'), false)

const release: GitHubRelease = {
  tag_name: 'v0.1.2',
  html_url: 'https://github.com/willmartAQE/IUMAN/releases/tag/v0.1.2',
  draft: false,
  prerelease: false,
  assets: [
    {
      name: 'IUMAN-0.1.2-arm64-mac.zip',
      size: 175_000_000,
      browser_download_url: 'https://example.test/IUMAN.zip'
    },
    {
      name: 'SHA256SUMS-v0.1.2.txt',
      size: 180,
      browser_download_url: 'https://example.test/SHA256SUMS.txt'
    }
  ]
}

const selected = selectRelease(release, '0.1.1')
assert.equal(selected?.version, '0.1.2')
assert.equal(selected?.archive.name, 'IUMAN-0.1.2-arm64-mac.zip')
assert.equal(selectRelease(release, '0.1.2'), null)
assert.equal(selectRelease({ ...release, prerelease: true }, '0.1.1'), null)
assert.equal(selectRelease({ ...release, assets: release.assets.slice(0, 1) }, '0.1.1'), null)
assert.equal(selectRelease({
  ...release,
  assets: release.assets.map(asset => asset.name.endsWith('.zip') ? { ...asset, size: 600 * 1024 * 1024 } : asset)
}, '0.1.1'), null)

const scriptRoot = await fs.mkdtemp(join(tmpdir(), 'iuman-updater-scripts-'))
try {
  const scripts = buildInstallerScripts({
    currentApp: "/Applications/IUMAN user's.app",
    stagedApp: join(scriptRoot, "staged user's IUMAN.app"),
    installerPath: join(scriptRoot, "install user's update.sh"),
    logPath: join(scriptRoot, 'installer.log')
  })
  const installer = join(scriptRoot, 'installer.sh')
  const launcher = join(scriptRoot, 'launcher.sh')
  await Promise.all([
    fs.writeFile(installer, scripts.installer),
    fs.writeFile(launcher, scripts.launcher)
  ])
  execFileSync('/bin/sh', ['-n', installer])
  execFileSync('/bin/sh', ['-n', launcher])
  assert(scripts.installer.includes("IUMAN user'\"'\"'s.app"))
} finally {
  await fs.rm(scriptRoot, { recursive: true, force: true })
}

console.log('updater tests: PASS')
