// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  Input,
  plugin,
  read,
  Row,
  Select,
  set,
  Separator,
  Spinner,
  Stack,
  Text,
  Textarea,
  update,
  type PanelContext,
  type ScmBranch,
  type ScmEntry,
  type ScmStatus
} from 'orca'

type Section = 'conflicts' | 'staged' | 'changes'

const workspace = atom<{ workspaceId: string; name: string } | null>(null)
const loaded = atom(false)
const status = atom<ScmStatus | null>(null)
const branches = atom<ScmBranch[]>([])
const message = atom('scm.message', '', { persist: 'workspace' })
const amend = atom(false)
const busy = atom(false)
const error = atom<string | null>(null)
const collapsed = atom<Record<string, boolean>>({})
/** The file whose diff is open: `<section>:<path>`. */
const openDiff = atom<string | null>(null)
const diffText = atom<{ text: string; truncated: boolean } | null>(null)
/** The row whose discard button was pressed once; a second press confirms. */
const pendingDiscard = atom<string | null>(null)
const newBranch = atom('')
const showNewBranch = atom(false)

const LETTER_TONE: Record<string, 'success' | 'warning' | 'danger' | 'accent' | 'neutral'> = {
  M: 'warning',
  A: 'success',
  U: 'success',
  D: 'danger',
  R: 'accent',
  C: 'accent',
  '!': 'danger'
}

function id(): string | null {
  return read(workspace)?.workspaceId ?? null
}

function fail(e: unknown): void {
  set(error, e instanceof Error ? e.message : String(e))
}

/** Runs one action with the busy flag and error line handled in one place. */
async function run(action: () => Promise<void>): Promise<void> {
  set(busy, true)
  set(error, null)
  try {
    await action()
  } catch (e) {
    fail(e)
  } finally {
    set(busy, false)
  }
}

async function refresh(): Promise<void> {
  try {
    const context = await plugin.request('scm.context')
    set(workspace, context)
    if (context) {
      const next = await plugin.request('scm.status', { workspaceId: context.workspaceId })
      set(status, next)
      const list = await plugin.request('scm.branches', { workspaceId: context.workspaceId })
      set(branches, list.branches)
    } else {
      set(status, null)
    }
  } catch (e) {
    fail(e)
  } finally {
    set(loaded, true)
  }
}

/** Applies a mutation's fresh status and drops a diff that no longer matches a row. */
function apply(next: ScmStatus): void {
  set(status, next)
  const key = read(openDiff)
  if (key) {
    const [section, ...rest] = key.split(':')
    const path = rest.join(':')
    if (!next[section as Section]?.some((e) => e.path === path)) {
      set(openDiff, null)
      set(diffText, null)
    }
  }
}

function mutate(
  call: (workspaceId: string) => Promise<ScmStatus>,
  after?: () => void
): Promise<void> {
  const workspaceId = id()
  if (!workspaceId) return Promise.resolve()
  return run(async () => {
    apply(await call(workspaceId))
    after?.()
  })
}

const paths = (entries: ScmEntry[]) => entries.map((e) => e.path)

const stage = (p: string[]) => mutate((workspaceId) => plugin.request('scm.stage', { workspaceId, paths: p }))
const unstage = (p: string[]) =>
  mutate((workspaceId) => plugin.request('scm.unstage', { workspaceId, paths: p }))

function discard(key: string, p: string[]): Promise<void> {
  // Discarding cannot be undone, so the first press only arms the button.
  if (read(pendingDiscard) !== key) {
    set(pendingDiscard, key)
    return Promise.resolve()
  }
  set(pendingDiscard, null)
  return mutate((workspaceId) => plugin.request('scm.discard', { workspaceId, paths: p }))
}

function commit(): Promise<void> {
  const text = read(message)
  return mutate(
    (workspaceId) =>
      plugin.request('scm.commit', { workspaceId, message: text, amend: read(amend) }),
    () => {
      set(message, '')
      set(amend, false)
    }
  )
}

function sync(action: 'fetch' | 'pull' | 'push' | 'sync'): Promise<void> {
  return mutate((workspaceId) => plugin.request('scm.sync', { workspaceId, action }))
}

function checkout(name: string, create: boolean): Promise<void> {
  return mutate(
    (workspaceId) => plugin.request('scm.checkout', { workspaceId, name, create }),
    () => {
      set(newBranch, '')
      set(showNewBranch, false)
      void refresh()
    }
  )
}

async function toggleDiff(section: Section, path: string): Promise<void> {
  const key = `${section}:${path}`
  if (read(openDiff) === key) {
    set(openDiff, null)
    set(diffText, null)
    return
  }
  const workspaceId = id()
  if (!workspaceId) return
  set(openDiff, key)
  set(diffText, null)
  try {
    const result = await plugin.request('scm.diff', {
      workspaceId,
      path,
      staged: section === 'staged'
    })
    if (read(openDiff) === key) set(diffText, result)
  } catch (e) {
    fail(e)
  }
}

function openFile(path: string): Promise<void> {
  const workspaceId = id()
  if (!workspaceId) return Promise.resolve()
  return run(async () => void (await plugin.request('scm.open', { workspaceId, path })))
}

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('scm.refresh', () => void refresh()))
  void refresh()
  // Git changes made in a terminal never reach us as events, so poll while the panel is visible.
  const timer = setInterval(() => {
    if (read(ctx.visible) && !read(busy)) void refresh()
  }, 3000)
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) })
}

function DiffView() {
  const diff = read(diffText)
  if (!diff) return <Spinner label="Loading diff" />
  if (diff.text.trim() === '') return <Text muted size="xs">No textual changes.</Text>
  return (
    <Stack gap="none">
      {diff.text.split('\n').map((line, i) => (
        <Text
          key={i}
          size="xs"
          tone={
            line.startsWith('+') && !line.startsWith('+++')
              ? 'success'
              : line.startsWith('-') && !line.startsWith('---')
                ? 'danger'
                : line.startsWith('@@')
                  ? 'accent'
                  : 'neutral'
          }
          muted={line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('---') || line.startsWith('+++')}
        >
          {line === '' ? ' ' : line}
        </Text>
      ))}
      {diff.truncated ? <Text muted size="xs">Diff truncated.</Text> : null}
    </Stack>
  )
}

function FileRow(props: { section: Section; entry: ScmEntry }) {
  const { section, entry } = props
  const key = `${section}:${entry.path}`
  const name = entry.path.split('/').pop() ?? entry.path
  const dir = entry.path.slice(0, entry.path.length - name.length).replace(/\/$/, '')
  const confirming = read(pendingDiscard) === key
  const disabled = read(busy)
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center" justify="between">
        <Row gap="xs" align="center">
          <Button variant="ghost" size="xs" onPress={() => toggleDiff(section, entry.path)}>
            {name}
          </Button>
          {dir ? <Text muted size="xs" truncate>{dir}</Text> : null}
        </Row>
        <Row gap="xs" align="center">
          <IconButton
            icon="open-external"
            label={`Open ${entry.path}`}
            variant="ghost"
            size="xs"
            onPress={() => openFile(entry.path)}
          />
          {section === 'staged' ? (
            <IconButton
              icon="remove"
              label="Unstage changes"
              variant="ghost"
              size="xs"
              disabled={disabled}
              onPress={() => unstage([entry.path])}
            />
          ) : section === 'changes' ? (
            <>
              <IconButton
                icon="delete"
                label={confirming ? 'Press again to discard' : 'Discard changes'}
                tone={confirming ? 'danger' : 'neutral'}
                variant={confirming ? 'solid' : 'ghost'}
                size="xs"
                disabled={disabled}
                onPress={() => discard(key, [entry.path])}
              />
              <IconButton
                icon="add"
                label="Stage changes"
                variant="ghost"
                size="xs"
                disabled={disabled}
                onPress={() => stage([entry.path])}
              />
            </>
          ) : (
            <IconButton
              icon="add"
              label="Mark as resolved (stage)"
              variant="ghost"
              size="xs"
              disabled={disabled}
              onPress={() => stage([entry.path])}
            />
          )}
          <Badge tone={LETTER_TONE[entry.letter] ?? 'neutral'}>{entry.letter}</Badge>
        </Row>
      </Row>
      {entry.from ? <Text muted size="xs">renamed from {entry.from}</Text> : null}
      {read(openDiff) === key ? <DiffView /> : null}
    </Stack>
  )
}

function Group(props: { section: Section; title: string; entries: ScmEntry[] }) {
  const { section, title, entries } = props
  if (entries.length === 0) return null
  const closed = read(collapsed)[section] === true
  const disabled = read(busy)
  const confirmKey = `${section}:all`
  const confirming = read(pendingDiscard) === confirmKey
  return (
    <Stack gap="xs">
      <Row justify="between" align="center">
        <Button
          variant="ghost"
          size="xs"
          icon={closed ? 'next' : 'expand'}
          onPress={() => update(collapsed, (c) => ({ ...c, [section]: !closed }))}
        >
          {title}
        </Button>
        <Row gap="xs" align="center">
          {section === 'staged' ? (
            <IconButton
              icon="remove"
              label="Unstage all changes"
              variant="ghost"
              size="xs"
              disabled={disabled}
              onPress={() => unstage(paths(entries))}
            />
          ) : section === 'changes' ? (
            <>
              <IconButton
                icon="delete"
                label={confirming ? 'Press again to discard all' : 'Discard all changes'}
                tone={confirming ? 'danger' : 'neutral'}
                variant={confirming ? 'solid' : 'ghost'}
                size="xs"
                disabled={disabled}
                onPress={() => discard(confirmKey, paths(entries))}
              />
              <IconButton
                icon="add"
                label="Stage all changes"
                variant="ghost"
                size="xs"
                disabled={disabled}
                onPress={() => stage(paths(entries))}
              />
            </>
          ) : null}
          <Badge>{entries.length}</Badge>
        </Row>
      </Row>
      {closed ? null : (
        <Stack gap="xs">
          {entries.map((entry) => (
            <FileRow key={`${section}:${entry.path}`} section={section} entry={entry} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function BranchBar(props: { current: ScmStatus }) {
  const { current } = props
  const list = read(branches)
  const disabled = read(busy)
  const hasUpstream = current.upstream !== null
  const label =
    current.ahead || current.behind
      ? `Sync ${current.behind}↓ ${current.ahead}↑`
      : hasUpstream
        ? 'Sync'
        : 'Publish'
  return (
    <Stack gap="xs">
      <Row gap="xs" align="center" justify="between">
        <Select
          label="Branch"
          labelHidden
          value={current.branch ?? ''}
          placeholder={current.branch ?? 'detached HEAD'}
          options={list.map((b) => ({ value: b.name, label: b.name }))}
          disabled={disabled}
          onChange={(name) => {
            if (name !== current.branch) void checkout(name, false)
          }}
        />
        <Row gap="xs" align="center">
          <IconButton
            icon="branch"
            label="Create branch"
            variant="ghost"
            size="xs"
            onPress={() => update(showNewBranch, (v) => !v)}
          />
          <IconButton
            icon="download"
            label="Fetch"
            variant="ghost"
            size="xs"
            disabled={disabled}
            onPress={() => sync('fetch')}
          />
          <IconButton
            icon="refresh"
            label="Refresh"
            variant="ghost"
            size="xs"
            onPress={() => void refresh()}
          />
        </Row>
      </Row>
      {read(showNewBranch) ? (
        <Row gap="xs" align="center">
          <Input
            label="New branch name"
            labelHidden
            placeholder="new-branch-name"
            value={read(newBranch)}
            onChange={(v: string) => set(newBranch, v)}
          />
          <Button
            size="sm"
            disabled={disabled || read(newBranch).trim() === ''}
            onPress={() => checkout(read(newBranch).trim(), true)}
          >
            Create
          </Button>
        </Row>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        icon="refresh"
        disabled={disabled}
        onPress={() => sync(hasUpstream ? 'sync' : 'push')}
      >
        {label}
      </Button>
    </Stack>
  )
}

export default function Panel() {
  const current = read(status)
  if (!read(loaded)) return <Spinner label="Loading source control" />
  if (!read(workspace) || !current) {
    return (
      <EmptyState
        title="No Git repository"
        description="Focus a workspace that is a Git repository to see its changes."
        icon="branch"
      />
    )
  }
  const text = read(message)
  const disabled = read(busy)
  const canCommit = !disabled && (read(amend) || (text.trim() !== '' && current.staged.length > 0))
  const clean =
    current.staged.length + current.changes.length + current.conflicts.length === 0
  return (
    <Stack gap="md">
      <BranchBar current={current} />
      <Separator />
      <Stack gap="xs">
        <Textarea
          label="Commit message"
          labelHidden
          rows={3}
          placeholder={`Message (Cmd+Enter to commit on "${current.branch ?? 'HEAD'}")`}
          value={text}
          onChange={(v: string) => set(message, v)}
          onSubmit={() => {
            if (canCommit) void commit()
          }}
        />
        <Checkbox
          label="Amend last commit"
          checked={read(amend)}
          onChange={(v: boolean) => set(amend, v)}
        />
        <Button icon="check" disabled={!canCommit} onPress={commit}>
          Commit
        </Button>
      </Stack>
      {read(error) ? <Text tone="danger" size="xs">{read(error)}</Text> : null}
      {clean ? (
        <Text muted size="xs">No changes. Working tree clean.</Text>
      ) : (
        <Stack gap="md">
          <Group section="conflicts" title="Merge Conflicts" entries={current.conflicts} />
          <Group section="staged" title="Staged Changes" entries={current.staged} />
          <Group section="changes" title="Changes" entries={current.changes} />
        </Stack>
      )}
    </Stack>
  )
}
