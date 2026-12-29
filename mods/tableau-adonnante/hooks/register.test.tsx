import { expect, test } from 'claude-code/testing'

const PANE = { plugin: 'tableau-adonnante', component: 'Pane', requestId: 'tableau',
  props: { title: 'Adonnante', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const

// Stands for `gh api`: answers by the path or the search query asked.
function gh(argv: readonly string[]) {
  const all = argv.join(' ')
  if (all.includes('search/issues')) return { total_count: all.includes('-label:') ? 25 : all.includes('ready-for-agent') ? 37 : 46 }
  if (all.includes('status=pending')) return { workflow_runs: [{ id: 1 }, { id: 2 }] }
  if (all.includes('actions/runs?')) return { workflow_runs: [] }
  // A run held by concurrency has no job yet.
  if (all.includes('runs/2/jobs')) return { jobs: [] }
  if (all.includes('/jobs')) return { jobs: [{ status: 'queued', labels: ['self-hosted', 'rust-tests'], runner_name: null }] }
  if (all.includes('pulls?')) return [{ number: 7, head: { sha: 'abc' } }]
  if (all.includes('check-runs')) return { check_runs: [{ status: 'completed', conclusion: 'timed_out' }] }

  return { mergeable_state: 'blocked' }
}

const answer = (exitCode: number, stdout: string, stderr: string) =>
  ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })

function engine(on: Parameters<Parameters<typeof test>[1]>[1], run: (argv: readonly string[]) => ReturnType<typeof answer>) {
  on('command.register', () => ({ value: { command: 'tableau' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: { cancel: () => {} } }))
  on('process.run', (_, e) => run(e.argv))
}

const settle = () => new Promise(done => setTimeout(done, 100))

test('the pane draws what gh answers, on every surface', async ($, on) => {
  engine(on, argv => answer(0, JSON.stringify(gh(argv)), ''))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await settle()
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    for (const bodyColumns of [40, 100]) {
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface })
      expect((await ui.find({ type: 'Text', text: /25 traitables$/ }))?.text).toContain('46 ouvertes')
      expect((await ui.find({ type: 'Text', text: /jobs en attente/ }))?.text).toContain('1 jobs')
      expect((await ui.find({ type: 'Text', text: /jobs en attente/ }))?.text).toContain('1 runs sans job')
      expect((await ui.find({ type: 'Text', text: /CI rouge/ }))?.text).toContain('rouge 1 CI rouge')
      expect((await ui.find({ type: 'Text', text: /tests Rust/ }))).toBeDefined()
      await ui.unmount()
    }
  }
})

test('a gh failure is shown, not hidden', async ($, on) => {
  engine(on, () => answer(1, '', 'gh: not logged in'))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /échec/ }))?.text).toContain('not logged in')
  await ui.unmount()
})
