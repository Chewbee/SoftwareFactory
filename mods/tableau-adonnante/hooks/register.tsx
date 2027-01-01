import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, View } from '../types'

const PANE = 'tableau'
// The palette of the web page « Tableau de bord Adonnante ».
const BG = '#0b1426', CARD = '#14213b', INK = '#e8eefc', MUTED = '#8fa0bf', TRACK = '#4a5a76'
const GREEN = '#3ddc97', YELLOW = '#ffc857', RED = '#ff6b6b', BLUE = '#5aa9ff'
const COLORS = [BLUE, RED, YELLOW, GREEN, TRACK]
type Part = [count: number, color: string, label: string]

// One rounded bar, stretched to the card's width.
function barSvg(parts: Part[]) {
  const total = parts.reduce((sum, [n]) => sum + n, 0) || 1
  let x = 0
  const rects = parts.filter(([n]) => n > 0).map(([n, color]) => {
    const width = (n * 1000) / total
    const rect = `<rect x="${x}" width="${Math.max(width - 4, 1)}" height="14" fill="${color}"/>`
    x += width

    return rect
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="14" viewBox="0 0 1000 14" preserveAspectRatio="none"><clipPath id="r"><rect width="1000" height="14" rx="7"/></clipPath><g clip-path="url(#r)"><rect width="1000" height="14" fill="${TRACK}"/>${rects.join('')}</g></svg>`
}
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
    const { check_runs: checks } = await gh<{ check_runs: { status: string; conclusion: string | null; name: string }[] }>(
      $, `${REPO}/commits/${p.head.sha}/check-runs?per_page=100`)
    if (state === 'dirty') return 'conflict'
    const required = checks.filter(c => !c.name.includes('(informatif)'))
    if (required.some(c => ['failure', 'timed_out', 'action_required'].includes(c.conclusion ?? ''))) return 'red'
    if (required.some(c => c.status !== 'completed')) return 'pending'

    // `unstable`: only a check nobody requires has failed, GitHub still merges it.
    return ['clean', 'unstable', 'has_hooks'].includes(state) ? 'green' : 'held'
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
    const Svg = e.surface === 'terminal' ? undefined : $.ui.resolve(e).Svg
    const { board: b, at, error, isBusy } = await read($, view)
    const runners = b ? b.runners.reduce((sum, [, n]) => sum + n, 0) : 0
    const count = (rows: [string, number][], name: string) => rows.find(([k]) => k === name)?.[1] ?? 0
    const groups = (rows: [string, number][]): Part[] => rows.map(([name, n], i) => [n, COLORS[i % COLORS.length]!, name])
    // Two cards a row in a wide pane, one in a narrow one.
    const isWide = e.props.bodyColumns >= 60
    const bar = (parts: Part[]) => {
      if (Svg) return <Svg source={barSvg(parts)} alt={parts.map(([n, , label]) => `${n} ${label}`).join(', ')} height={14} />
      const total = parts.reduce((sum, [n]) => sum + n, 0) || 1

      return (
        <Box flexDirection="row" width="100%" backgroundColor={TRACK}>
          {parts.map(([n, color]) => <Box width={`${Math.floor((n * 100) / total)}%`} height={1} backgroundColor={color} />)}
        </Box>
      )
    }
    const card = (title: string, total: number, detail: string, parts: Part[]) => (
      <Box flexDirection="column" width={isWide ? '49%' : '100%'} gap={1} backgroundColor={CARD} borderStyle="round" borderColor={CARD} paddingX={2} paddingY={1}>
        <Text size="footnote" weight="bold" color={MUTED}>{title}</Text>
        <Box flexDirection="row" flexWrap="wrap" alignItems="flex-end" columnGap={1}>
          <Text size="title" weight="bold" color={INK}>{String(total)}</Text>
          <Text color={INK}>{detail}</Text>
        </Box>
        {bar(parts)}
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          {parts.map(([n, color, label]) => (
            <Box flexDirection="row" columnGap={1}>
              <Text color={color}>●</Text>
              <Text color={INK}>{`${n} ${label}`}</Text>
            </Box>
          ))}
        </Box>
      </Box>
    )
    const warn = (text: string) => (
      <Box borderStyle="round" borderColor={YELLOW} backgroundColor={CARD} paddingX={2}>
        <Text color={YELLOW}>{text}</Text>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1} backgroundColor={BG} paddingX={1} paddingY={1}>
        <Text size="title" weight="bold" color={INK}>⛵ Adonnante</Text>
        <Text color={MUTED}>{at === undefined ? 'Source : GitHub.' : `Mis à jour à ${at}. Toutes les 10 minutes. Source : GitHub.`}</Text>
        <Box>
          <Button key="refresh" onPress={() => refresh($)}>{isBusy ? 'Lecture…' : 'Actualiser'}</Button>
        </Box>
        {error !== undefined && warn(`Lecture GitHub en échec : ${error}`)}
        {!b && <Text color={MUTED}>{isBusy ? 'Lecture de GitHub…' : 'Aucun chiffre.'}</Text>}
        {b && (
          <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" rowGap={1}>
            {card('ISSUES', b.issues, `dont ${b.takeable} traitables`,
              [[b.takeable, GREEN, 'traitables'], [b.blocked, YELLOW, 'PC ou en attente'], [b.issues - b.takeable - b.blocked, TRACK, 'pas prêtes']])}
            {card('FILE CI', b.queued, `jobs en attente · ${b.running} en cours${b.unstarted ? ` · ${b.unstarted} runs sans job` : ''}`, groups(b.queue))}
            {card('RUNNERS', runners, 'vus actifs (un inactif peut manquer)', groups(b.runners))}
            {card('PR', b.prs, 'ouvertes',
              [[b.green, GREEN, 'vertes'], [b.pending, BLUE, 'CI en cours'], [b.held, YELLOW, 'à débloquer'], [b.red, RED, 'CI rouge'], [b.conflict, TRACK, 'conflit']])}
          </Box>
        )}
        {b && count(b.queue, 'tests Rust') > count(b.runners, 'tests Rust') &&
          warn(`⚠️ ${count(b.queue, 'tests Rust')} jobs Rust attendent, pour ${count(b.runners, 'tests Rust')} runners Rust vus actifs.`)}
      </Box>
    )
  })
}
