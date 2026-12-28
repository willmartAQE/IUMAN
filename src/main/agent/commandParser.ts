/**
 * Parser per comandi in italiano nel testo dell'assistente.
 * Riconosce pattern come "Crea file X con contenuto: Y"
 */

export interface ParsedCommand {
  type: 'create_file' | 'read_file' | 'list_files' | 'run_command' | 'none'
  action?: string
  path?: string
  content?: string
  command?: string
}

/**
 * Pattern per riconoscere comandi in italiano.
 */
const PATTERNS = {
  // "Crea il file index.html con il seguente contenuto:" seguito da codice in blocco
  createFile: [
    /crea?\s*(?:il?\s*)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*(?:con\s*(?:il?\s*)?(?:seguente\s*)?contenuto[::]?)?\s*```[\w]*\n([\s\S]*?)```/gi,
    /crea?\s*(?:il?\s*)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*(?:con\s*(?:il?\s*)?(?:seguente\s*)?contenuto[::]?)?\s*```\n([\s\S]*?)```/gi,
    /crea?\s*(?:il?\s*)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*[:=]\s*```[\w]*\n([\s\S]*?)```/gi,
    /salva?\s*(?:il?\s*)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*(?:con\s*(?:il?\s*)?(?:seguente\s*)?contenuto[::]?)?\s*```[\w]*\n([\s\S]*?)```/gi,
    /scrivi?\s*(?:il?\s*)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*(?:con\s*(?:il?\s*)?(?:seguente\s*)?contenuto[::]?)?\s*```[\w]*\n([\s\S]*?)```/gi,
  ],
  
  // Codice in blocco senza comando esplicito (se preceduto da "ecco il codice" o simili)
  implicitCreate: [
    /ecco\s+(?:il\s+)?codice\s+(?:per\s+)?(?:il\s+)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*[:.]?\s*```[\w]*\n([\s\S]*?)```/gi,
    /(?:il\s+)?file\s+[`'""]?([^`'"":\s]+)[`'""]?\s*[:.]?\s*```[\w]*\n([\s\S]*?)```/gi,
  ],

  // "Leggi il file X"
  readFile: [
    /legg[io]?\s*(?:il?\s*)?file\s+[`'""]?([^`'""\s]+)[`'""]?/gi,
    /mostr[ao]?\s*(?:il?\s*)?contenuto\s+(?:del?\s*)?file\s+[`'""]?([^`'""\s]+)[`'""]?/gi,
    /apri\s*(?:il?\s*)?file\s+[`'""]?([^`'""\s]+)[`'""]?/gi,
  ],

  // "Elenca i file" / "Mostra i file"
  listFiles: [
    /elenca?\s*(?:i\s+)?file\s*(?:della\s+)?(?:cartella\s+)?([^\s.]+)?/gi,
    /mostra?\s*(?:i\s+)?file\s*(?:della\s+)?(?:cartella\s+)?([^\s.]+)?/gi,
    /cosa\s+(?:c['']è|ci\s+sono)\s+(?:nella\s+)?(?:cartella\s+)?([^\s.?]+)?/gi,
  ],

  // "Esegui il comando X"
  runCommand: [
    /esegu[io]?\s*(?:il\s+)?comando\s+[`'""]?([^`'""\n]+)[`'""]?/gi,
    /run\s+[`'""]?([^`'""\n]+)[`'""]?/gi,
    /npm\s+([^\n]+)/gi,
    /node\s+([^\n]+)/gi,
    /git\s+([^\n]+)/gi,
  ]
}

/**
 * Estrae i comandi dal testo generato dall'assistente.
 */
export function parseCommands(text: string): ParsedCommand[] {
  const commands: ParsedCommand[] = []

  // Cerca comandi di creazione file
  for (const pattern of PATTERNS.createFile) {
    let match
    pattern.lastIndex = 0 // Reset regex
    while ((match = pattern.exec(text)) !== null) {
      commands.push({
        type: 'create_file',
        action: 'create',
        path: match[1].trim(),
        content: match[2].trim()
      })
    }
  }

  // Se non ha trovato comandi espliciti, cerca impliciti
  if (commands.length === 0) {
    for (const pattern of PATTERNS.implicitCreate) {
      let match
      pattern.lastIndex = 0
      while ((match = pattern.exec(text)) !== null) {
        commands.push({
          type: 'create_file',
          action: 'create',
          path: match[1].trim(),
          content: match[2].trim()
        })
      }
    }
  }

  // Cerca comandi di lettura
  for (const pattern of PATTERNS.readFile) {
    let match
    pattern.lastIndex = 0
    while ((match = pattern.exec(text)) !== null) {
      commands.push({
        type: 'read_file',
        action: 'read',
        path: match[1].trim()
      })
    }
  }

  // Cerca comandi di elencazione
  for (const pattern of PATTERNS.listFiles) {
    let match
    pattern.lastIndex = 0
    while ((match = pattern.exec(text)) !== null) {
      commands.push({
        type: 'list_files',
        action: 'list',
        path: match[1]?.trim() || '.'
      })
    }
  }

  // Cerca comandi shell
  for (const pattern of PATTERNS.runCommand) {
    let match
    pattern.lastIndex = 0
    while ((match = pattern.exec(text)) !== null) {
      const fullCommand = match[0].startsWith('npm') || match[0].startsWith('node') || match[0].startsWith('git')
        ? match[0]
        : `esegui il comando ${match[1]}`
      commands.push({
        type: 'run_command',
        action: 'run',
        command: match[1] ? match[0] : match[0]
      })
    }
  }

  // Rimuovi duplicati
  const uniqueCommands = commands.filter((cmd, index, self) =>
    index === self.findIndex((c) => 
      c.type === cmd.type && c.path === cmd.path && c.content === cmd.content
    )
  )

  return uniqueCommands.length > 0 ? uniqueCommands : [{ type: 'none' }]
}

/**
 * Formatta una conferma per l'utente.
 */
export function formatConfirmation(cmd: ParsedCommand): string {
  switch (cmd.type) {
    case 'create_file':
      return `📝 Creare il file \`${cmd.path}\`?`
    case 'read_file':
      return `📖 Leggere il file \`${cmd.path}\`?`
    case 'list_files':
      return `📁 Elencare i file in \`${cmd.path || 'workspace'}\`?`
    case 'run_command':
      return `⚡ Eseguire: \`${cmd.command}\`?`
    default:
      return ''
  }
}
