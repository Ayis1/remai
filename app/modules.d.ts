declare module '@highlightjs/cdn-assets/es/highlight.min.js' {
  const hljs: { getLanguage(name: string): unknown; highlight(text: string, how: { language: string }): { value: string } };
  export default hljs;
}
