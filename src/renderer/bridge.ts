declare global { interface Window { zarpa: { call: (name: string, ...args: unknown[]) => Promise<unknown>; on: (name: string, fn: (...args: never[]) => void) => () => void; drag: (id: string) => void; pathOf: (f: File) => string; platform: string } } }
export const call = async <T = void>(name: string, ...args: unknown[]): Promise<T> => {
  try { return await window.zarpa.call(name, ...args) as T; }
  catch (e) { throw new Error(String((e as Error).message).replace(/^Error invoking remote method '\w+': (Error: )?/, ''), { cause: e }); }
};
export const on = window.zarpa?.on;
export const platform = window.zarpa?.platform;
export const libUrl = (id: string, name: string, v: number | string = '') => `zarpa://lib/${id}/${name}${v ? `?${v}` : ''}`;
