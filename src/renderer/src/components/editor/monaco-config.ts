import * as monaco from 'monaco-editor'

// Configura Monaco con tema personalizzato
export function configureMonaco(): void {
  // Definisci il tema LocalGravity
  monaco.editor.defineTheme('localgravity-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b7280', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c084fc' },
      { token: 'string', foreground: '86efac' },
      { token: 'number', foreground: 'fbbf24' },
      { token: 'type', foreground: '38bdf8' },
      { token: 'function', foreground: 'f472b6' },
      { token: 'variable', foreground: 'e5e7eb' },
      { token: 'constant', foreground: 'fb923c' },
    ],
    colors: {
      'editor.background': '#0f0f11',
      'editor.foreground': '#e5e7eb',
      'editor.lineHighlightBackground': '#1a1a1d',
      'editor.selectionBackground': '#3b82f650',
      'editor.inactiveSelectionBackground': '#3b82f630',
      'editorLineNumber.foreground': '#4b5563',
      'editorLineNumber.activeForeground': '#9ca3af',
      'editorCursor.foreground': '#f472b6',
      'editorWhitespace.foreground': '#374151',
      'editorIndentGuide.background': '#1f2937',
      'editorIndentGuide.activeBackground': '#374151',
      'editor.findMatchBackground': '#fbbf2440',
      'editor.findMatchHighlightBackground': '#fbbf2420',
      'editorBracketMatch.background': '#3b82f640',
      'editorBracketMatch.border': '#3b82f6',
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': '#37415180',
      'scrollbarSlider.hoverBackground': '#4b556380',
      'scrollbarSlider.activeBackground': '#6b728080',
      'minimap.background': '#0f0f11',
    }
  })

  // Configura linguaggi aggiuntivi
  monaco.languages.register({ id: 'typescriptreact' })
  monaco.languages.register({ id: 'javascriptreact' })
  
  // TypeScript/TSX completions
  monaco.languages.onLanguage('typescript', () => {
    // TypeScript configuration è già built-in
  })
}
