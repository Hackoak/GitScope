// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

declare module 'orca' {
  /** One row of the Staged Changes / Changes / Merge Conflicts lists. */
  interface ScmEntry {
    path: string
    /** Source path of a rename or copy. */
    from?: string
    /** One letter as VS Code shows it: M A D R C U (untracked) or ! (conflict). */
    letter: string
  }

  interface ScmStatus {
    branch: string | null
    upstream: string | null
    ahead: number
    behind: number
    staged: ScmEntry[]
    changes: ScmEntry[]
    conflicts: ScmEntry[]
  }

  interface ScmBranch {
    name: string
    current: boolean
  }

  interface PluginRequests {
    /** The focused workspace, or null when none is open or it is not a Git repository. */
    'scm.context': { output: { workspaceId: string; name: string } | null }
    'scm.status': { input: { workspaceId: string }; output: ScmStatus }
    /** Unified diff text of one file; `staged` picks the index-vs-HEAD side. */
    'scm.diff': {
      input: { workspaceId: string; path: string; staged: boolean }
      output: { text: string; truncated: boolean }
    }
    'scm.stage': { input: { workspaceId: string; paths: string[] }; output: ScmStatus }
    'scm.unstage': { input: { workspaceId: string; paths: string[] }; output: ScmStatus }
    /** Throws away working-tree changes; untracked files are deleted. */
    'scm.discard': { input: { workspaceId: string; paths: string[] }; output: ScmStatus }
    'scm.commit': {
      input: { workspaceId: string; message: string; amend: boolean }
      output: ScmStatus
    }
    'scm.branches': { input: { workspaceId: string }; output: { branches: ScmBranch[] } }
    'scm.checkout': {
      input: { workspaceId: string; name: string; create: boolean }
      output: ScmStatus
    }
    'scm.sync': {
      input: { workspaceId: string; action: 'fetch' | 'pull' | 'push' | 'sync' }
      output: ScmStatus
    }
    /** Opens the file in Orca's editor. */
    'scm.open': { input: { workspaceId: string; path: string }; output: { opened: true } }
  }

  interface PluginPanelEvents {
    /** Posted when the focused workspace changes, so panels reload. */
    'scm.refresh': { workspaceId: string | null }
  }
}
