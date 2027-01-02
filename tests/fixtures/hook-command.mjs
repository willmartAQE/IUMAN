let input = ''
for await (const chunk of process.stdin) input += chunk
const event = JSON.parse(input || '{}')
const mode = process.argv[2] || 'allow'
if (mode === 'deny') {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'Denied by test hook' }))
} else if (mode === 'fail') {
  process.stderr.write('Test hook failed')
  process.exitCode = 2
} else if (mode === 'write') {
  const { writeFile } = await import('node:fs/promises')
  await writeFile(`${process.env.IUMAN_WORKSPACE}/hook-output.txt`, 'created by hook')
  process.stdout.write(JSON.stringify({ context: `Hook wrote a file for ${event.event}` }))
} else {
  process.stdout.write(JSON.stringify({ context: `Hook context for ${event.event}` }))
}
