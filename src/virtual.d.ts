declare module 'virtual:viewer-template' {
  const html: string;
  export default html;
}
declare module '*?worker&inline' {
  const W: { new (): Worker };
  export default W;
}
declare module '*?raw' {
  const s: string;
  export default s;
}

declare module 'pdfjs-dist/build/pdf.worker.min.mjs' {
  export const WorkerMessageHandler: unknown;
}
