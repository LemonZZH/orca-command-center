#!/usr/bin/env node
/**
 * Multi-machine fleet deployer for Orca Command Center.
 *
 * Usage:
 *   node scripts/deploy-fleet.mjs                  # Deploy to local + all targets configured in fleet-targets.json
 *   node scripts/deploy-fleet.mjs --approve        # Auto-approve fingerprint when capabilities/commands grow
 *   node scripts/deploy-fleet.mjs --only local     # Deploy to a specific target name only
 *
 * To add remote machines (Windows, macOS, or Linux hosts), create `fleet-targets.json`
 * in the repo root (gitignored) with:
 *   [
 *     { "name": "mac-local", "type": "local" },
 *     { "name": "windows-gpu", "type": "ssh-windows", "host": "my-win-host", "remoteDir": "D:\\orca-plugins\\orca-command-center", "orcaBin": "C:\\Users\\<User>\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe" },
 *     { "name": "macbook", "type": "ssh-posix", "host": "mba", "remoteDir": "~/Code/orca-command-center", "orcaBin": "orca" }
 *   ]
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const autoApprove = args.includes('--approve')
const onlyIdx = args.indexOf('--only')
const onlyName = onlyIdx >= 0 ? args[onlyIdx + 1] : null

const DEFAULT_TARGETS = [
  { name: 'local', type: 'local' }
]

function loadTargets() {
  const cfgPath = path.join(repoRoot, 'fleet-targets.json')
  if (existsSync(cfgPath)) {
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf8'))
    if (Array.isArray(parsed) && parsed.length > 0) return parsed
  }
  return DEFAULT_TARGETS
}

function parseJsonSafe(raw) {
  const text = (raw || '').trim()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function makeTarball() {
  const tarPath = path.join(os.tmpdir(), `orca-command-center-deploy-${Date.now()}.tar.gz`)
  execFileSync(
    'tar',
    [
      '--exclude=.git',
      '--exclude=node_modules',
      '--exclude=.unslop-anything',
      '--exclude=fleet-targets.json',
      '-czf',
      tarPath,
      '-C',
      repoRoot,
      '.'
    ],
    { env: { ...process.env, COPYFILE_DISABLE: '1' }, stdio: 'pipe' }
  )
  return tarPath
}

function deployLocal() {
  const runInstall = (fp) => {
    const cliArgs = ['plugin', 'install', repoRoot, '--json']
    if (fp) cliArgs.push('--approve', fp)
    const res = spawnSync('orca', cliArgs, { encoding: 'utf8' })
    return parseJsonSafe(res.stdout)
  }

  let data = runInstall(null)
  if (data && !data.ok && data.error?.code === 'approval_required' && autoApprove) {
    const fp = data.error?.data?.approvalFingerprint
    if (fp) {
      console.log(`[local] approving fingerprint ${fp}`)
      data = runInstall(fp)
    }
  }
  if (!data?.ok) {
    throw new Error(data?.error?.message || 'Local install failed')
  }
  const p = data.result?.plugin
  console.log(`[local] OK -> v${data.result?.version} (${p?.status || 'installed'}, approval=${data.result?.approval})`)
}

function runWindowsPs(host, psScript) {
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
  return spawnSync('ssh', [host, 'powershell', '-NoProfile', '-EncodedCommand', encoded], {
    encoding: 'utf8'
  })
}

function deploySshWindows(target, tarPath) {
  const remoteDir = target.remoteDir
  const remoteTar = `${path.win32.dirname(remoteDir)}\\radar-deploy.tar.gz`
  const scpDest = `${target.host}:${remoteTar.replace(/\\/g, '/')}`
  const orcaBin = target.orcaBin || 'orca.exe'

  // Ensure target parent dir exists
  const prep = runWindowsPs(
    target.host,
    `New-Item -ItemType Directory -Force -Path '${remoteDir}' | Out-Null`
  )
  if (prep.status !== 0) {
    throw new Error(`SSH prep failed: ${(prep.stderr || prep.stdout || '').trim()}`)
  }

  execFileSync('scp', ['-q', tarPath, scpDest], { stdio: 'pipe' })

  const extractAndInstall = (fp) => {
    const approveArg = fp ? ` --approve ${fp}` : ''
    const ps = [
      `Remove-Item -Recurse -Force '${remoteDir}\\*' -ErrorAction SilentlyContinue`,
      `tar -xzf '${remoteTar}' -C '${remoteDir}'`,
      `Remove-Item -Force '${remoteTar}' -ErrorAction SilentlyContinue`,
      `& '${orcaBin}' plugin install '${remoteDir}' --json${approveArg}`
    ].join('; ')
    const res = runWindowsPs(target.host, ps)
    return parseJsonSafe(res.stdout)
  }

  let data = extractAndInstall(null)
  if (data && !data.ok && data.error?.code === 'approval_required' && autoApprove) {
    const fp = data.error?.data?.approvalFingerprint
    if (fp) {
      console.log(`[${target.name}] approving fingerprint ${fp}`)
      const res = runWindowsPs(target.host, `& '${orcaBin}' plugin install '${remoteDir}' --json --approve ${fp}`)
      data = parseJsonSafe(res.stdout)
    }
  }
  if (!data?.ok) {
    throw new Error(data?.error?.message || `Remote Windows install failed on ${target.host}`)
  }
  const p = data.result?.plugin
  console.log(`[${target.name}] OK -> v${data.result?.version} (${p?.status || 'installed'}, approval=${data.result?.approval})`)
}

function deploySshPosix(target, tarPath) {
  const remoteDir = target.remoteDir
  const remoteTar = `/tmp/orca-radar-deploy-${Date.now()}.tar.gz`
  const orcaBin = target.orcaBin || 'orca'

  execFileSync('scp', ['-q', tarPath, `${target.host}:${remoteTar}`], { stdio: 'pipe' })
  execFileSync(
    'ssh',
    [target.host, `mkdir -p "${remoteDir}" && rm -rf "${remoteDir}"/* && tar -xzf "${remoteTar}" -C "${remoteDir}" && rm -f "${remoteTar}"`],
    { stdio: 'pipe' }
  )

  const runRemoteInstall = (fp) => {
    const approveFlag = fp ? ` --approve ${fp}` : ''
    const res = spawnSync('ssh', [target.host, `${orcaBin} plugin install "${remoteDir}" --json${approveFlag}`], {
      encoding: 'utf8'
    })
    return parseJsonSafe(res.stdout)
  }

  let data = runRemoteInstall(null)
  if (data && !data.ok && data.error?.code === 'approval_required' && autoApprove) {
    const fp = data.error?.data?.approvalFingerprint
    if (fp) {
      console.log(`[${target.name}] approving fingerprint ${fp}`)
      data = runRemoteInstall(fp)
    }
  }
  if (!data?.ok) {
    throw new Error(data?.error?.message || `Remote POSIX install failed on ${target.host}`)
  }
  const p = data.result?.plugin
  console.log(`[${target.name}] OK -> v${data.result?.version} (${p?.status || 'installed'}, approval=${data.result?.approval})`)
}

function main() {
  const targets = loadTargets().filter((t) => !onlyName || t.name === onlyName)
  if (targets.length === 0) {
    console.error(`No fleet targets matched${onlyName ? ` (--only ${onlyName})` : ''}.`)
    process.exit(1)
  }

  const needsTarball = targets.some((t) => t.type !== 'local')
  const tarPath = needsTarball ? makeTarball() : null
  let failures = 0

  try {
    for (const target of targets) {
      try {
        if (target.type === 'local') {
          deployLocal()
        } else if (target.type === 'ssh-windows') {
          deploySshWindows(target, tarPath)
        } else if (target.type === 'ssh-posix') {
          deploySshPosix(target, tarPath)
        } else {
          throw new Error(`Unsupported target type: ${target.type}`)
        }
      } catch (err) {
        failures++
        console.error(`[${target.name}] FAILED: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  } finally {
    if (tarPath) {
      try {
        unlinkSync(tarPath)
      } catch {
        // Ignore
      }
    }
  }

  if (failures > 0) {
    process.exit(1)
  }
}

main()
