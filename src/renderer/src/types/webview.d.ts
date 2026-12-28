declare global {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.WebviewHTMLAttributes<Electron.WebviewTag>, Electron.WebviewTag>
    }
  }
}

export {}
