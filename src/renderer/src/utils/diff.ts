export interface DiffLine {
  type: 'context' | 'added' | 'removed' | 'omitted'
  text: string
}

export interface DiffResult {
  lines: DiffLine[]
  additions: number
  removals: number
}

interface RawDiffLine {
  type: 'context' | 'added' | 'removed'
  text: string
}

const MAX_LCS_CELLS = 1_000_000
const CONTEXT_LINES = 3

function splitLines(content: string): string[] {
  const normalized = content.replace(/\r\n/g, '\n')
  if (!normalized) return []
  return (normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized).split('\n')
}

function fallbackDiff(before: string[], after: string[]): RawDiffLine[] {
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++

  let suffix = 0
  while (
    suffix < before.length - prefix
    && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) suffix++

  return [
    ...before.slice(0, prefix).map(text => ({ type: 'context' as const, text })),
    ...before.slice(prefix, before.length - suffix).map(text => ({ type: 'removed' as const, text })),
    ...after.slice(prefix, after.length - suffix).map(text => ({ type: 'added' as const, text })),
    ...before.slice(before.length - suffix).map(text => ({ type: 'context' as const, text }))
  ]
}

function lcsDiff(before: string[], after: string[]): RawDiffLine[] {
  const width = after.length + 1
  const table = new Uint32Array((before.length + 1) * width)

  for (let left = before.length - 1; left >= 0; left--) {
    for (let right = after.length - 1; right >= 0; right--) {
      const index = left * width + right
      table[index] = before[left] === after[right]
        ? table[(left + 1) * width + right + 1] + 1
        : Math.max(table[(left + 1) * width + right], table[left * width + right + 1])
    }
  }

  const lines: RawDiffLine[] = []
  let left = 0
  let right = 0
  while (left < before.length && right < after.length) {
    if (before[left] === after[right]) {
      lines.push({ type: 'context', text: before[left] })
      left++
      right++
    } else if (table[(left + 1) * width + right] >= table[left * width + right + 1]) {
      lines.push({ type: 'removed', text: before[left++] })
    } else {
      lines.push({ type: 'added', text: after[right++] })
    }
  }
  while (left < before.length) lines.push({ type: 'removed', text: before[left++] })
  while (right < after.length) lines.push({ type: 'added', text: after[right++] })
  return lines
}

function compactContext(lines: RawDiffLine[]): DiffLine[] {
  const changedIndexes = lines
    .map((line, index) => line.type === 'context' ? -1 : index)
    .filter(index => index >= 0)
  if (changedIndexes.length === 0) return []

  const visible = new Set<number>()
  for (const index of changedIndexes) {
    for (let current = Math.max(0, index - CONTEXT_LINES); current <= Math.min(lines.length - 1, index + CONTEXT_LINES); current++) {
      visible.add(current)
    }
  }

  const compacted: DiffLine[] = []
  let omitted = false
  for (let index = 0; index < lines.length; index++) {
    if (visible.has(index)) {
      if (omitted) compacted.push({ type: 'omitted', text: '… unchanged lines …' })
      compacted.push(lines[index])
      omitted = false
    } else {
      omitted = true
    }
  }
  if (omitted) compacted.push({ type: 'omitted', text: '… unchanged lines …' })
  return compacted
}

export function buildDiff(original: string, proposed: string): DiffResult {
  if (original === proposed) return { lines: [], additions: 0, removals: 0 }

  const before = splitLines(original)
  const after = splitLines(proposed)
  const raw = before.length * after.length <= MAX_LCS_CELLS
    ? lcsDiff(before, after)
    : fallbackDiff(before, after)

  return {
    lines: compactContext(raw),
    additions: raw.filter(line => line.type === 'added').length,
    removals: raw.filter(line => line.type === 'removed').length
  }
}
