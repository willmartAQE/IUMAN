/**
 * Tipi per i tool dell'agente.
 */

export interface ToolResult {
  success: boolean
  data?: unknown
  error?: string
}

export interface FileInfo {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number
  modified?: number
}

export interface FileContent {
  path: string
  content: string
  encoding: string
}

export interface SearchResult {
  path: string
  line: number
  column: number
  content: string
}

// Tool definitions per function calling
export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Legge il contenuto di un file',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Percorso relativo del file nel workspace'
          }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Crea o sovrascrive un file con il contenuto specificato',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Percorso relativo del file nel workspace'
          },
          content: {
            type: 'string',
            description: 'Contenuto da scrivere nel file'
          }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: 'Elenca il contenuto di una directory',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Percorso relativo della directory (default: radice workspace)'
          }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Cerca testo nel codice usando ripgrep',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Testo o regex da cercare'
          },
          path: {
            type: 'string',
            description: 'Percorso relativo dove cercare (default: workspace intero)'
          }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Esegue un comando shell nel workspace',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: 'Comando da eseguire'
          },
          timeout: {
            type: 'number',
            description: 'Timeout in millisecondi (default: 30000)'
          }
        },
        required: ['command']
      }
    }
  }
]
