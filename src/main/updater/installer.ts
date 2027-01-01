import { dirname } from 'path'

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

export interface InstallerScriptOptions {
  currentApp: string
  stagedApp: string
  installerPath: string
  logPath: string
}

export function buildInstallerScripts(options: InstallerScriptOptions): { installer: string; launcher: string } {
  const { currentApp, stagedApp, installerPath, logPath } = options
  const parent = dirname(currentApp)
  const next = `${currentApp}.new`
  const backup = `${currentApp}.previous`

  const installer = `#!/bin/sh
set -eu
CURRENT=${shellQuote(currentApp)}
STAGED=${shellQuote(stagedApp)}
NEXT=${shellQuote(next)}
BACKUP=${shellQuote(backup)}
restore_previous() {
  rm -rf "$NEXT"
  if [ -d "$BACKUP" ]; then
    rm -rf "$CURRENT"
    mv "$BACKUP" "$CURRENT"
  fi
}
trap restore_previous EXIT
rm -rf "$NEXT" "$BACKUP"
/usr/bin/ditto "$STAGED" "$NEXT"
/usr/bin/codesign --verify --deep --strict "$NEXT"
mv "$CURRENT" "$BACKUP"
mv "$NEXT" "$CURRENT"
/usr/bin/xattr -dr com.apple.quarantine "$CURRENT" 2>/dev/null || true
/usr/bin/codesign --verify --deep --strict "$CURRENT"
rm -rf "$BACKUP"
trap - EXIT
`

  const launcher = `#!/bin/sh
set -u
PID="$1"
CURRENT=${shellQuote(currentApp)}
PARENT=${shellQuote(parent)}
INSTALLER=${shellQuote(installerPath)}
LOG=${shellQuote(logPath)}
while /bin/kill -0 "$PID" 2>/dev/null; do /bin/sleep 0.25; done
if [ -w "$PARENT" ]; then
  /bin/sh "$INSTALLER" >> "$LOG" 2>&1
  RESULT=$?
else
  /usr/bin/osascript - "$INSTALLER" >> "$LOG" 2>&1 <<'APPLESCRIPT'
on run argv
  do shell script "/bin/sh " & quoted form of (item 1 of argv) with administrator privileges
end run
APPLESCRIPT
  RESULT=$?
fi
if [ -d "$CURRENT" ]; then /usr/bin/open "$CURRENT"; fi
exit "$RESULT"
`

  return { installer, launcher }
}
