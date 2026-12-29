declare module 'node:child_process' {
  export type ExecFileOptions = {
    timeout?: number
    signal?: AbortSignal
    maxBuffer?: number
    encoding?: 'utf8'
    shell?: boolean
  }

  export type ExecFileCallback = (
    error: (Error & {
      code?: string | number
      killed?: boolean
      signal?: string
      stdout?: string
      stderr?: string
    }) | null,
    stdout: string,
    stderr: string
  ) => void

  export function execFile(
    file: string,
    args: readonly string[],
    options: ExecFileOptions,
    callback: ExecFileCallback
  ): void
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function accessSync(path: string, mode?: number): void
  export const constants: {
    X_OK: number
    R_OK: number
    F_OK: number
  }
}

declare module 'node:os' {
  export function homedir(): string
}

declare module 'node:path' {
  export function join(...paths: string[]): string
}

declare var process: {
  env: Record<string, string | undefined>
  argv: string[]
  platform: string
}
