// The Source Control worker: answers the panel by running `git` in the workspace's folder.
// It resolves the folder from the workspace id itself, so a panel can only reach workspaces Orca lists.
import { execFile } from 'node:child_process'
import type { OrcaWorkerApi } from 'orca/worker'
import { assertSafeBranch, assertSafePaths, coded, parseStatus } from './git'

const MAX_DIFF_BYTES = 200_000
const GIT_TIMEOUT_MS = 60_000

type GitResult = { stdout: string; stderr: string; code: number }

function git(cwd: string, args: string[], okCodes: number[] = [0]): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        // Never block on a credential prompt; keep `status` from taking index locks.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0
        if (okCodes.includes(code)) return resolve({ stdout, stderr, code })
        reject(new Error((stderr || error?.message || 'git failed').trim()))
      }
    )
  })
}

export default function activate(orca: OrcaWorkerApi): void {
  async function folder(workspaceId: string): Promise<string> {
    const { workspaces } = await orca.host.call('workspace.list')
    const found = workspaces.find((w) => w.id === workspaceId)
    if (!found) throw coded('invalid_params', 'Unknown workspace.')
    return found.path
  }

  async function status(cwd: string) {
    const out = await git(cwd, ['status', '--porcelain=v1', '-z', '-b', '--untracked-files=all'])
    return parseStatus(out.stdout)
  }

  /** Runs a mutation, then answers with the fresh status so the panel never shows stale rows. */
  async function mutate(workspaceId: string, run: (cwd: string) => Promise<void>) {
    const cwd = await folder(workspaceId)
    await run(cwd)
    return status(cwd)
  }

  orca.panels.handle('scm.context', async () => {
    const context = await orca.host.call('workspace.readContext')
    if (!context?.workspaceId) return null
    const cwd = await folder(context.workspaceId)
    const probe = await git(cwd, ['rev-parse', '--is-inside-work-tree'], [0, 128])
    if (probe.code !== 0) return null
    return { workspaceId: context.workspaceId, name: context.displayName }
  })

  orca.panels.handle('scm.status', async ({ workspaceId }) => status(await folder(workspaceId)))

  orca.panels.handle('scm.diff', async ({ workspaceId, path, staged }) => {
    assertSafePaths([path])
    const cwd = await folder(workspaceId)
    const tracked = await git(cwd, ['ls-files', '--error-unmatch', '--', path], [0, 1])
    // An untracked file has no index entry, so diff it against nothing (exit 1 means "differs").
    const result =
      tracked.code !== 0 && !staged
        ? await git(cwd, ['diff', '--no-color', '--no-index', '--', '/dev/null', path], [0, 1])
        : await git(cwd, ['diff', '--no-color', ...(staged ? ['--cached'] : []), '--', path])
    const truncated = result.stdout.length > MAX_DIFF_BYTES
    return { text: truncated ? result.stdout.slice(0, MAX_DIFF_BYTES) : result.stdout, truncated }
  })

  orca.panels.handle('scm.stage', ({ workspaceId, paths }) => {
    assertSafePaths(paths)
    return mutate(workspaceId, async (cwd) => void (await git(cwd, ['add', '-A', '--', ...paths])))
  })

  orca.panels.handle('scm.unstage', ({ workspaceId, paths }) => {
    assertSafePaths(paths)
    return mutate(workspaceId, async (cwd) => {
      try {
        await git(cwd, ['restore', '--staged', '--', ...paths])
      } catch {
        // No commits yet: there is no HEAD to restore from, so drop the paths from the index.
        await git(cwd, ['rm', '--cached', '-r', '-q', '--', ...paths])
      }
    })
  })

  orca.panels.handle('scm.discard', ({ workspaceId, paths }) => {
    assertSafePaths(paths)
    return mutate(workspaceId, async (cwd) => {
      const current = await status(cwd)
      const untracked = new Set(
        current.changes.filter((e) => e.letter === 'U').map((e) => e.path)
      )
      const toClean = paths.filter((p) => untracked.has(p))
      const toRestore = paths.filter((p) => !untracked.has(p))
      if (toRestore.length > 0) await git(cwd, ['restore', '--', ...toRestore])
      if (toClean.length > 0) await git(cwd, ['clean', '-f', '-q', '--', ...toClean])
    })
  })

  orca.panels.handle('scm.commit', ({ workspaceId, message, amend }) => {
    const text = message.trim()
    if (!text && !amend) throw coded('invalid_params', 'Enter a commit message.')
    return mutate(workspaceId, async (cwd) => {
      const args = ['commit', ...(amend ? ['--amend'] : [])]
      args.push(...(text ? ['-m', text] : ['--no-edit']))
      await git(cwd, args)
    })
  })

  orca.panels.handle('scm.branches', async ({ workspaceId }) => {
    const cwd = await folder(workspaceId)
    const out = await git(cwd, [
      'for-each-ref',
      '--format=%(HEAD)%09%(refname:short)',
      '--sort=-committerdate',
      'refs/heads'
    ])
    const branches = out.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [head, name] = line.split('\t')
        return { name, current: head === '*' }
      })
    return { branches }
  })

  orca.panels.handle('scm.checkout', ({ workspaceId, name, create }) => {
    assertSafeBranch(name)
    return mutate(workspaceId, async (cwd) => {
      await git(cwd, ['switch', ...(create ? ['-c'] : []), name])
    })
  })

  orca.panels.handle('scm.sync', ({ workspaceId, action }) =>
    mutate(workspaceId, async (cwd) => {
      const pull = () => git(cwd, ['pull'])
      const push = async () => {
        const current = await status(cwd)
        // A new branch has no upstream yet; publish it the way VS Code's "Publish Branch" does.
        await git(cwd, current.upstream ? ['push'] : ['push', '--set-upstream', 'origin', 'HEAD'])
      }
      if (action === 'fetch') await git(cwd, ['fetch', '--prune'])
      else if (action === 'pull') await pull()
      else if (action === 'push') await push()
      else {
        await pull()
        await push()
      }
    })
  )

  orca.panels.handle('scm.open', async ({ workspaceId, path }) => {
    assertSafePaths([path])
    await folder(workspaceId)
    await orca.host.call('editor.open', { workspaceId, path })
    return { opened: true as const }
  })

  orca.events.on('workspace.changed', (payload) => {
    orca.panels.post('scm.refresh', { workspaceId: payload.context?.workspaceId ?? null })
  })
}
