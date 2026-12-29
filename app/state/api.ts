// The main process, as preload.js hands it over.
type Api = { [call: string]: (...args: any[]) => Promise<any> } & { onEvent: (fn: (e: any) => void) => void };
export const remai = (window as any).remai as Api;
