/** DSH session-scoped launcher. No process commands or paths are accepted by the host API. */
window.__ModuleLoader__.load({
  id: 'dsh-quick-dev',
  factory(require) {
    const React = require('react')
    const { useEffect, useRef, useState, createElement: h } = React
    const zh = () => (document.documentElement.lang || 'zh').toLowerCase().startsWith('zh')
    const tr = (cn, en) => zh() ? cn : en
    const errors = {
      workspace: ['请为当前会话选择本地项目目录，不能使用整个磁盘。', 'Choose a local project folder, not an entire drive.'],
      remote: ['当前会话使用远程工作区，仅支持本地服务。', 'Remote workspace. Local sessions only.'],
      session: ['请先打开一个项目会话。', 'Open a project session first.'],
      forbidden: ['仅支持本机登录的 DSH 所有者。', 'Use DSH locally as the signed-in owner.'],
      busy: ['此服务已在运行或正在切换，请检查其他会话。', 'Already active or changing. Check other sessions.'],
      changed: ['目录、脚本或进程已变化，请重新扫描。', 'Folder, script or process changed. Rescan to continue.'],
      timeout: ['仍在等待服务退出，请稍后重试停止。', 'Still waiting for exit. Try stopping again.'],
      missing: ['未找到运行工具，请检查安装和 PATH', 'Tool unavailable. Check installation and PATH'],
      unsupported: ['此路径或参数无法安全启动。', 'Unsupported executable path or arguments.'],
      limit: ['运行数量已达上限，请先停止部分服务。', 'Stop some services before starting more.'],
      failed: ['请求失败，请检查插件和本地环境。', 'Request failed. Check the plugin and local tools.'],
    }
    const labels = {
      running: ['运行中', 'Running'], stopping: ['停止中', 'Stopping'], stopped: ['已停止', 'Stopped'],
      stopFailed: ['停止未完成，请重试', 'Stop incomplete. Try again.'],
      done: ['已结束', 'Finished'], failed: ['启动或运行失败', 'Failed'],
    }
    const trusted = new Set()
    const changes = new EventTarget()
    const active = j => j && ['running', 'stopping', 'stopFailed'].includes(j.state)
    async function request(session, action, extra) {
      const response = await fetch('api/quick-dev', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-dsh-quick-dev': '1' },
        body: JSON.stringify({ session, action, ...extra }),
        signal: AbortSignal.timeout(25000),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data.error) {
        const key = response.status === 403 ? 'forbidden' : data.error
        throw new Error(tr(...(errors[key] || errors.failed)) + (data.detail ? ' · ' + data.detail : ''))
      }
      return data
    }

    const css = `
    .dqd { --muted:var(--dsw-alias-label-secondary,#838991);--border:var(--dsw-alias-border-l1,#8e929e3b);
      --green:var(--dsw-alias-state-success-primary,#15996d);--red:var(--dsw-alias-state-error-primary,#d0454b);
      display:flex;flex-direction:column;gap:10px;min-width:0;text-align:left;white-space:normal;
      font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:var(--dsw-alias-label-primary,inherit); }
    .dqd *{box-sizing:border-box}
    .dqd .row{display:flex;align-items:center;gap:7px;min-width:0}
    .dqd .grow{flex:1;min-width:0}
    .dqd .clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .dqd .mute{color:var(--muted);font-size:11px}
    .dqd .card{padding:9px 10px;border-radius:10px;border:1px solid var(--border);min-width:0;display:flex;flex-direction:column;gap:7px}
    .dqd .tag{font-size:10px;font-weight:600;letter-spacing:.25px;color:var(--muted);background:#8881;border-radius:5px;padding:1px 5px}
    .dqd input[type=search]{font:inherit;background:#8881;color:inherit;border:1px solid var(--border);border-radius:7px;min-width:0;padding:6px 9px;width:100%}
    .dqd button,.dqd a{display:inline-flex;align-items:center;justify-content:center;gap:4px;background:transparent;
      color:inherit;cursor:pointer;border:1px solid var(--border);border-radius:7px;font:inherit;line-height:18px;padding:3px 8px;text-decoration:none;white-space:nowrap}
    .dqd button:hover,.dqd a:hover{background:#8087931f}
    .dqd .start,.dqd a{color:var(--green);background:color-mix(in srgb,var(--green) 9%,transparent);border-color:transparent;font-weight:550}
    .dqd .start:hover{background:color-mix(in srgb,var(--green) 17%,transparent)}
    .dqd .link{border-color:transparent;color:var(--muted);padding:2px 4px}
    .dqd .stop,.dqd .error{color:var(--red)}
    .dqd button:disabled{opacity:.55;cursor:wait}
    .dqd .script{font:11px/1.55 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}
    .dqd .log{max-height:240px;background:#10191e;color:#dcf7ed;padding:10px;border-radius:8px;overflow:auto;user-select:text}
    .dqd .note{padding:8px 10px;background:#9c822011;border-radius:8px;overflow-wrap:anywhere}
    .dqd .dot{width:7px;height:7px;flex:none;border-radius:50%;background:var(--green)}
    .dqd .line{border-top:1px solid var(--border);padding-top:7px}
    .dqd .wrap{flex-wrap:wrap}
    dialog.dqd-window{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(520px,94vw);max-height:min(76vh,760px);padding:18px;
      background:var(--dsw-alias-bg-layer-1,Canvas);color:var(--dsw-alias-label-primary,CanvasText);
      border:1px solid var(--dsw-alias-border-l1,#8884);border-radius:16px;box-shadow:0 18px 80px #0003;overflow:auto;}
    dialog.dqd-window::backdrop{background:#10172655}
    `

    function button(label, onClick, cls = '', disabled = false, title = label) {
      return h('button', { type: 'button', className: cls, onClick, disabled, title, 'aria-label': title }, label)
    }

    function Logs({ session, job }) {
      const [data, set] = useState({})
      const box = useRef(null)
      const follow = useRef(true)
      useEffect(() => {
        let alive = true, timer
        async function load() {
          try {
            if (!document.hidden) {
              const next = await request(session, 'logs', { id: job.id, run: job.run })
              if (alive) set(next)
            }
          } catch (e) { if (alive) set({ log: e.message }) }
          if (alive && active(job)) timer = setTimeout(load, 1000)
        }
        load()
        return () => { alive = false; clearTimeout(timer) }
      }, [session, job.run, job.state])
      useEffect(() => {
        const node = box.current
        if (follow.current && node) node.scrollTop = node.scrollHeight
      }, [data.log])
      return h('pre', { className: 'log script', ref: box, tabIndex: 0,
        onScroll: e => {
          const n = e.currentTarget
          follow.current = n.scrollHeight - n.scrollTop - n.clientHeight < 24
        } }, data.truncated ? '…\n' : '', data.log || tr('暂无输出', 'No output yet'))
    }

    function Confirm({ task, project, root, submit, cancel, busy }) {
      const ref = useRef(null)
      useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }) }, [task.id])
      return h('div', { ref, className: 'note' },
        h('strong', null, tr('运行此项目代码？', 'Run project code?')),
        h('div', { className: 'mute' }, root, project.dir === '.' ? '' : '/' + project.dir),
        h('pre', { className: 'script', style: { marginBlock: 6 } }, task.command,
          task.preview && '\n' + task.preview, task.shortened ? '\n…' : ''),
        h('div', { className: 'mute' }, tr('仅运行你信任的项目。脚本、依赖和构建工具会使用本机权限。', 'Only run trusted projects. Scripts and build tools run locally with your permissions.')),
        task.remember ? h('div', { className: 'mute' }, tr('本次会话内，同一启动项可直接重跑。', 'This entry can run again in this session.')) : null,
        h('div', { className: 'row', style: { justifyContent: 'flex-end', marginTop: 8 } },
          button(tr('取消', 'Cancel'), cancel, '', busy),
          button(tr('确认启动', 'Run now'), submit, 'start', busy)))
    }

    function Services({ session, close }) {
      const [catalog, setCatalog] = useState(null)
      const [jobs, setJobs] = useState([])
      const [busy, setBusy] = useState('scan')
      const [error, setError] = useState('')
      const [confirm, setConfirm] = useState(null)
      const [expanded, setExpanded] = useState({})
      const [query, setQuery] = useState('')
      const [logs, setLogs] = useState(null)
      const [recent, setRecent] = useState('')
      const gate = useRef(false)
      const tick = useRef(0)
      const container = useRef(null)
      const reveal = useRef(null)
      useEffect(() => {
        if (reveal.current && reveal.current === logs) {
          container.current?.querySelector('.log')?.scrollIntoView({ block: 'nearest' })
          reveal.current = null
        }
      }, [logs])
      const notify = () => changes.dispatchEvent(new CustomEvent('jobs', { detail: { session, jobs: null } }))
      const refresh = async () => {
        if (gate.current || document.hidden) return
        const stamp = ++tick.current
        try {
          const result = await request(session, 'status')
          if (stamp === tick.current) setJobs(result.jobs)
        } catch (e) { if (stamp === tick.current) setError(e.message) }
      }
      const scan = async () => {
        if (gate.current) return
        gate.current = true
        ++tick.current
        setConfirm(null)
        setBusy('scan')
        setError('')
        try {
          const result = await request(session, 'scan')
          setCatalog(result)
          setJobs(result.jobs)
          try { setRecent(localStorage.getItem('dsh-quick-dev:last:' + result.workspace) || '') } catch {}
        } catch (e) {
          setCatalog(null)
          setError(e.message)
        } finally {
          gate.current = false
          setBusy('')
          if (!document.hidden) refresh()
        }
      }
      useEffect(() => {
        scan()
        const changed = e => { if (e.detail.session === session) refresh() }
        changes.addEventListener('jobs', changed)
        document.addEventListener('visibilitychange', refresh)
        return () => {
          ++tick.current
          document.removeEventListener('visibilitychange', refresh)
          changes.removeEventListener('jobs', changed)
        }
      }, [session])
      const running = jobs.some(active)
      useEffect(() => {
        if (!running) return
        const timer = setInterval(refresh, 1600)
        return () => clearInterval(timer)
      }, [running, session])

      const exec = async (action, item, job) => {
        if (gate.current) return
        const id = item?.id || job.id
        gate.current = true
        ++tick.current
        setBusy(id)
        setError('')
        try {
          const next = await request(session, action, {
            workspace: catalog?.workspace, id, run: job?.run, confirmed: item ? id : undefined,
          })
          if (item) {
            if (item.remember) trusted.add(session + ':' + id)
            setRecent(id)
            try { localStorage.setItem('dsh-quick-dev:last:' + catalog.workspace, id) } catch {}
            reveal.current = next.jobs.find(j => j.id === id)?.run
            setLogs(reveal.current)
          }
          setJobs(next.jobs)
          setConfirm(null)
          notify()
        } catch (e) {
          setError(e.message)
          setConfirm(null)
        } finally {
          gate.current = false
          setBusy('')
          refresh()
        }
      }
      const start = (task, project, job) => {
        if (trusted.has(session + ':' + task.id)) exec(job ? 'restart' : 'start', task, job)
        else setConfirm({ task, project, job })
      }
      const ask = () => h(Confirm, { ...confirm, root: catalog.root, busy: !!busy, cancel: () => setConfirm(null),
        submit: () => exec(confirm.job ? 'restart' : 'start', confirm.task, confirm.job) })
      const filter = query.trim().toLowerCase()
      const all = catalog?.projects || []
      const available = new Map()
      for (const project of all) for (const task of project.tasks) available.set(task.id, { task, project })
      const byId = new Map(jobs.map(job => [job.id, job]))
      const projects = all.map(project => ({
        ...project, tasks: project.tasks.filter(task => !filter ||
          [project.name, project.dir, task.command, task.kind, task.preview].join(' ').toLowerCase().includes(filter)),
      })).filter(p => p.tasks.length)
      const visibleJobs = jobs.filter(job => active(job) || !available.has(job.id) && job.run === logs)
      function controls(job, task, project) {
        const working = active(job)
        const waiting = busy || job?.state === 'stopping'
        const isOpen = job && logs === job.run
        return h('div', { className: 'row wrap', style: { justifyContent: 'flex-end' } },
          job && button(isOpen ? tr('收起', 'Hide') : tr('日志', 'Logs'),
            () => setLogs(isOpen ? null : job.run), 'link'),
          working && task && button('↻', () => start(task, project, job), '', !!waiting, tr('重启', 'Restart')),
          working ? button(tr('停止', 'Stop'), () => exec('stop', null, job), 'stop', !!waiting)
            : task && button(busy === task.id ? '…' : tr('▷ 启动', '▷ Run'), () => start(task, project), 'start', !!busy))
      }
      function status(job) {
        if (!job) return null
        const working = active(job)
        return h(React.Fragment, null,
          h('div', { className: 'row wrap mute' },
            working && h('span', { className: 'dot' }),
            h('span', { className: ['failed', 'stopFailed'].includes(job.state) ? 'error' : '' },
              tr(...labels[job.state]), job.code == null ? '' : ' · ' + job.code),
            working && job.links.map(url => h('a', { key: url, target: '_blank', rel: 'noopener noreferrer', href: url, title: url },
              tr('打开', 'Open') + ' :' + new URL(url).port + ' ↗'))),
          job.run === logs ? h(Logs, { key: job.run, job, session })
            : job.last && h('div', { className: 'mute clip', title: job.last }, job.last))
      }
      function renderProject(project) {
        const remaining = project.tasks.filter(task => !active(byId.get(task.id)))
        if (!remaining.length) return null
        const hasMain = remaining.some(task => task.main)
        const initial = remaining.filter(task => !hasMain || task.main || task.id === recent)
          .sort((a, b) => Number(b.id === recent) - Number(a.id === recent))
        const rows = filter || expanded[project.dir] ? remaining : initial.slice(0, 4)
        const extra = remaining.length - Math.min(initial.length, 4)
        return h('div', { key: project.dir, className: 'card' },
          h('div', { className: 'row' },
            h('strong', { className: 'clip grow', title: project.name }, project.name),
            h('span', { className: 'mute clip', title: project.dir }, project.dir === '.' ? tr('根目录', 'Root') : project.dir)),
          rows.map(task => {
            const job = byId.get(task.id)
            return h('div', { key: task.id, className: 'line' },
              h('div', { className: 'row wrap' },
                h('div', { className: 'grow', style: { minWidth: 98 }, title: task.preview || task.command },
                  h('div', { className: 'row' },
                    h('strong', { className: 'clip' }, task.label),
                    task.id === recent && h('span', { className: 'tag' }, tr('最近', 'Last'))),
                  h('div', { className: 'clip mute' }, task.kind === 'Node' ? task.command : task.kind + ' · ' + task.command)),
                controls(job, task, project)),
              status(job),
              confirm?.task.id === task.id && !confirm.job && ask())
          }),
          extra > 0 && !filter ? button(expanded[project.dir] ? tr('收起其他脚本', 'Show less')
            : tr('其他脚本', 'More scripts') + ' · ' + extra,
            () => setExpanded(old => ({ ...old, [project.dir]: !old[project.dir] })), 'link') : null)
      }
      return h('div', { ref: container, className: 'dqd', 'data-quick-dev': session },
        h('style', null, css),
        h('div', { className: 'row' },
          h('strong', { className: 'grow clip', style: { fontSize: close ? 15 : 12 }, title: catalog?.root },
            close ? tr('一键启动', 'Quick Dev') : catalog?.root?.split(/[\\/]/).at(-1) || tr('工作区', 'Workspace')),
          h('span', { className: 'mute' }, catalog && (all.length + tr(' 个项目', ' projects'))),
          button(busy === 'scan' ? tr('扫描中…', 'Scanning…') : tr('↻ 扫描', '↻ Scan'), scan, 'link', !!busy),
          close && button('✕', close, 'link', false, tr('关闭', 'Close'))),
        catalog && h('div', { className: 'clip mute', title: catalog.root }, catalog.root),
        error && h('div', { role: 'alert', className: 'note error' }, error),
        visibleJobs.map(job => {
          const match = available.get(job.id)
          return h('div', { className: 'card', key: job.run, style: { borderColor: 'var(--green)' } },
            h('div', { className: 'row wrap' },
              h('strong', { className: 'clip grow', title: job.root + ' / ' + job.dir }, job.name, ' · ', job.label),
              controls(job, match?.task, match?.project)),
            !match && h('span', { className: 'mute' }, job.root + ' / ' + job.dir),
            status(job), confirm?.job?.run === job.run && ask())
        }),
        all.length > 0 && h('input', { type: 'search', placeholder: tr('搜索项目、脚本或命令', 'Filter projects, scripts or commands'),
          value: query, onChange: e => { setQuery(e.target.value); setConfirm(null) } }),
        catalog?.truncated && h('span', { className: 'note' }, tr('已达扫描上限，选择更具体的目录可查看更多。', 'Scan limit reached. Select a narrower workspace.')),
        !!catalog?.errors.length && h('span', { className: 'note' }, tr('跳过无法读取的文件或目录', 'Unreadable files skipped'), ' · ', catalog.errors.join(', ')),
        catalog && !projects.length && h('span', { className: 'mute' }, filter ? tr('无匹配项', 'No matches')
          : tr('未发现启动项。请检查工作区目录或 package.json 中的 scripts。', 'No tasks found. Check the workspace or package.json scripts.')),
        projects.map(renderProject))
    }

    function Popup({ session, close }) {
      const ref = useRef(null)
      useEffect(() => {
        const el = ref.current
        el.showModal()
        return () => el.close()
      }, [])
      return h('dialog', { ref, className: 'dqd-window', 'aria-label': tr('一键启动', 'Quick Dev'),
        onCancel: e => { e.preventDefault(); close() },
        onClick: e => { e.stopPropagation(); if (e.target === ref.current) close() },
        onKeyDown: e => e.stopPropagation(), onPointerDown: e => e.stopPropagation() },
        h(Services, { session, close }))
    }

    function Dock({ session }) {
      const [open, setOpen] = useState(false)
      const [count, setCount] = useState(0)
      useEffect(() => {
        let alive = true, timer
        const update = async () => {
          clearTimeout(timer)
          if (document.hidden) return
          try {
            const data = await request(session, 'status')
            if (!alive) return
            const total = data.jobs.filter(active).length
            setCount(total)
            if (total) timer = setTimeout(update, 4000)
          } catch { /* Show the actionable error when opened. */ }
        }
        const changed = e => { if (e.detail.session === session) update() }
        update()
        changes.addEventListener('jobs', changed)
        document.addEventListener('visibilitychange', update)
        return () => {
          alive = false
          clearTimeout(timer)
          changes.removeEventListener('jobs', changed)
          document.removeEventListener('visibilitychange', update)
        }
      }, [session])
      return h(React.Fragment, null,
        h('button', { type: 'button', title: tr('一键启动 · 管理本地服务', 'Quick Dev · Manage local services'),
          'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => setOpen(true),
          style: { display: 'inline-flex', alignItems: 'center', gap: 4, background: 'transparent', border: 0,
            color: count ? 'var(--dsw-alias-state-success-primary,#15996d)' : 'var(--dsw-alias-label-secondary,#888)',
            whiteSpace: 'nowrap', cursor: 'pointer', font: 'inherit', fontSize: 12, padding: '1px 4px' } },
          h('svg', { viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': true },
            h('path', { d: 'M4 2.5L13 8L4 13.5Z', fill: count ? 'currentColor' : 'none', stroke: 'currentColor', strokeLinejoin: 'round', strokeWidth: 1.5 })),
          count ? tr('运行中 ', 'Running ') + count : tr('启动', 'Run')),
        open && h(Popup, { session, close: () => setOpen(false) }))
    }

    function Entry({ sessionId, useProjection, mode }) {
      const cwd = useProjection('workingDirectory')
      const host = useProjection('workingDirectoryHost')
      if (!sessionId) return null
      return h(mode === 'dock' ? Dock : Services, { key: JSON.stringify([sessionId, cwd, host?.id]), session: sessionId })
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        for (const [name, mode, order] of [['conversation.composer.dock', 'dock', 3], ['conversation.session.panel.section', 'section', 30]]) {
          ctx.slots.inject(name, () => ctx.slots.register({
            name, order, id: 'quick-dev', label: () => tr('一键启动', 'Quick Dev'),
          }, props => h(Entry, { ...props, mode })))
        }
      },
    }
  },
})
