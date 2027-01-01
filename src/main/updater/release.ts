export const MAX_UPDATE_ARCHIVE_BYTES = 500 * 1024 * 1024

export interface GitHubAsset {
  name: string
  size: number
  browser_download_url: string
}

export interface GitHubRelease {
  tag_name: string
  html_url: string
  draft: boolean
  prerelease: boolean
  assets: GitHubAsset[]
}

export interface AvailableRelease {
  version: string
  releaseUrl: string
  archive: GitHubAsset
  checksums: GitHubAsset
}

function parseVersion(value: string): number[] | null {
  const match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate)
  const installed = parseVersion(current)
  if (!next || !installed) return false
  for (let index = 0; index < 3; index++) {
    if (next[index] !== installed[index]) return next[index] > installed[index]
  }
  return false
}

export function selectRelease(release: GitHubRelease, currentVersion: string): AvailableRelease | null {
  const version = release.tag_name.replace(/^v/, '')
  if (release.draft || release.prerelease || !isNewerVersion(version, currentVersion)) return null

  const archiveName = `IUMAN-${version}-arm64-mac.zip`
  const checksumName = `SHA256SUMS-v${version}.txt`
  const archive = release.assets.find(asset => asset.name === archiveName)
  const checksums = release.assets.find(asset => asset.name === checksumName)
  if (!archive || !checksums || archive.size <= 0 || archive.size > MAX_UPDATE_ARCHIVE_BYTES) return null
  return { version, releaseUrl: release.html_url, archive, checksums }
}
