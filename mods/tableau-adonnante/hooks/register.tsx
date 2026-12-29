import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, View } from '../types'

const PANE = 'tableau'
const view = atom({ plugin: 'tableau-adonnante', key: 'view' } as const, { isBusy: false } as View, { shape: 'view-1' })

// Reads GitHub only (REST, through `gh`, which runs on every OS). No model call.
const REPO = 'repos/Chewbee/Adonnante'
type Run = { id: number }
type Job = { status: string; labels: string[]; runner_name: string | null }
type Pr = { number: number; head: { sha: string } }

async function gh<T>($: EngineInterface, ...args: string[]): Promise<T> {
  const ran = await $.process.run(['gh', 'api', ...args], { timeoutMs: 60000 })
  if (ran.exitCode !== 0 || ran.isStdoutTruncated) throw new Error(ran.stderr.trim().slice(-200) || 'réponse gh tronquée')

  return JSON.parse(ran.stdout) as T
}

// Eight calls at a time: GitHub refuses large bursts.
async function mapByEight<A, B>(items: A[], fn: (item: A) => Promise<B>) {
  const out: B[] = []
  for (let i = 0; i < items.length; i += 8) out.push(...(await Promise.all(items.slice(i, i + 8).map(fn))))

  return out
}

function kind(labels: string[]) {
  if (labels.includes('rust-tests')) return 'tests Rust'
  if (labels.includes('leger')) return 'légers'

  return labels.find(l => l.startsWith('hote-')) ?? (labels.includes('ubuntu-latest') ? 'GitHub' : labels.join('+'))
}

function tally(names: string[]) {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)

  return [...counts].sort((x, y) => y[1] - x[1])
}

async function load($: EngineInterface): Promise<Board> {
  const count = async (q: string) =>
    (await gh<{ total_count: number }>($, '-X', 'GET', 'search/issues', '-f', `q=repo:Chewbee/Adonnante is:open ${q}`, '-f', 'per_page=1')).total_count
  const issues = await count('is:issue')
  const takeable = await count('is:issue label:ready-for-agent -label:pc-31-12 -label:en-attente')
  const ready = await count('is:issue label:ready-for-agent')
  const runs = async (status: string, n: number) =>
    (await gh<{ workflow_runs: Run[] }>($, `${REPO}/actions/runs?status=${status}&per_page=${n}`)).workflow_runs
  const jobs = async (run: Run) => (await gh<{ jobs: Job[] }>($, `${REPO}/actions/runs/${run.id}/jobs?per_page=100`)).jobs
  const live = new Map<number, Run>()
  for (const status of ['queued', 'in_progress', 'pending', 'waiting']) {
    for (const r of await runs(status, 100)) live.set(r.id, r)
  }
  const perRun = await mapByEight([...live.values()], jobs)
  const now = perRun.flat()
  const running = now.filter(j => j.status === 'in_progress')
  const queued = now.filter(j => j.status !== 'in_progress' && j.status !== 'completed')
  const done = (await mapByEight(await runs('completed', 30), jobs)).flat()
  const seen = new Map<string, string>()
  // Newest first. A host job (`hote-*`) does not say what a runner is for.
  for (const j of [...running, ...done]) {
    if (!j.runner_name || !j.labels.includes('self-hosted')) continue
    const known = seen.get(j.runner_name)
    if (known === undefined || known.startsWith('hote-')) seen.set(j.runner_name, kind(j.labels))
  }
  const states = await mapByEight(await gh<Pr[]>($, `${REPO}/pulls?state=open&per_page=100`), async p => {
    const stateOf = async () => (await gh<{ mergeable_state: string }>($, `${REPO}/pulls/${p.number}`)).mergeable_state
    let state = await stateOf()
    // GitHub computes it on demand: `unknown` first, the answer a moment later.
    if (state === 'unknown') {
      await $.clock.sleep(3000)
      state = await stateOf()
    }
    const { check_runs: checks } = await gh<{ check_runs: { status: string; conclusion: string | null }[] }>(
      $, `${REPO}/commits/${p.head.sha}/check-runs?per_page=100`)
    if (state === 'dirty') return 'conflict'
    if (checks.some(c => ['failure', 'timed_out', 'action_required'].includes(c.conclusion ?? ''))) return 'red'
    if (checks.some(c => c.status !== 'completed')) return 'pending'

    return state === 'clean' ? 'green' : 'held'
  })
  const prs = (name: string) => states.filter(s => s === name).length

  return {
    issues, takeable, blocked: ready - takeable,
    unstarted: perRun.filter(list => list.length === 0).length,
    queued: queued.length, running: running.length, queue: tally(queued.map(j => kind(j.labels))),
    runners: tally([...seen.values()]),
    prs: states.length, green: prs('green'), pending: prs('pending'), red: prs('red'), conflict: prs('conflict'), held: prs('held'),
  }
}

async function refresh($: EngineInterface) {
  if ((await read($, view)).isBusy) return
  await update($, view, v => ({ ...v, isBusy: true }))
  try {
    const board = await load($)
    const at = new Date(await $.clock.now()).toTimeString().slice(0, 5)
    await update($, view, () => ({ board, at, isBusy: false }))
  } catch (err) {
    await update($, view, v => ({ ...v, isBusy: false, error: String(err) }))
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'tableau', description: "Tableau de bord d'Adonnante" })
    void $.ui.open({ id: PANE, title: 'Adonnante' })
    // A reload can cut a refresh short: clear its busy flag.
    await update($, view, v => ({ ...v, isBusy: false }))
    void refresh($)
    $.clock.every(600000, () => refresh($))

    return next(e)
  })

  on('command.run', { command: 'tableau' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Adonnante' })
    void refresh($)

    return { text: 'Tableau de bord ouvert.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const { board: b, at, error, isBusy } = await read($, view)
    const list = (rows: [string, number][]) => rows.map(([name, n]) => `${n} ${name}`).join(' · ') || 'aucun'
    const runners = b ? b.runners.reduce((sum, [, n]) => sum + n, 0) : 0
    // iPad and desktop panes are wide: two cards a row. A narrow one gets one.
    const isWide = e.props.bodyColumns >= 60
    const bar = (parts: [number, string][]) => {
      const total = parts.reduce((sum, [n]) => sum + n, 0) || 1

      return (
        <Box flexDirection="row" width="100%" backgroundColor="promptBorder">
          {parts.map(([n, color]) => (
            <Box width={`${Math.floor((n * 100) / total)}%`} height={e.surface === 'terminal' ? 1 : 0.6} backgroundColor={color} />
          ))}
        </Box>
      )
    }
    const card = (title: string, total: string, detail: string, parts: [number, string][]) => (
      <Box flexDirection="column" width={isWide ? '49%' : '100%'} borderStyle="round" borderColor="promptBorder" paddingX={1}>
        <Text dimColor>{title}</Text>
        <Text bold>{total}</Text>
        {bar(parts)}
        <Text dimColor>{detail}</Text>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {error !== undefined && <Text color="error">Lecture GitHub en échec : {error}</Text>}
        {!b && <Text dimColor>{isBusy ? 'Lecture de GitHub…' : 'Aucun chiffre.'}</Text>}
        {b && (
          <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" rowGap={1}>
            {card('⛵ Issues', `${b.issues} ouvertes, dont ${b.takeable} traitables`,
              `vert traitables · orange ${b.blocked} PC ou en attente · gris ${b.issues - b.takeable - b.blocked} pas prêtes`,
              [[b.takeable, 'success'], [b.blocked, 'warning']])}
            {card('⏳ File CI', `${b.queued} jobs en attente, ${b.running} en cours${b.unstarted ? `, ${b.unstarted} runs sans job` : ''}`, `en attente : ${list(b.queue)}`,
              [[b.running, 'success'], [b.queued, 'warning']])}
            {card('🖥 Runners', `${runners} vus actifs`, `${list(b.runners)} (un inactif peut manquer)`,
              b.runners.map(([, n], i) => [n, i % 2 ? 'warning' : 'success']))}
            {card('🔀 PR', `${b.prs} ouvertes`,
              `vert ${b.green} vertes · orange ${b.pending} en cours, ${b.held} à débloquer · rouge ${b.red} CI rouge · gris ${b.conflict} conflit`,
              [[b.green, 'success'], [b.pending + b.held, 'warning'], [b.red, 'error'], [b.conflict, 'inactive']])}
          </Box>
        )}
        <Box gap={1}>
          <Button key="refresh" onPress={() => refresh($)}>{isBusy ? 'Lecture…' : 'Actualiser'}</Button>
          {at !== undefined && <Text dimColor>à {at}</Text>}
        </Box>
      </Box>
    )
  })
}
