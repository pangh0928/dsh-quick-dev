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
    const isTrusted = (session, task) => task.remember && trusted.has(session + ':' + task.id)
    // The launcher, sidebar and log windows share this page's session-scoped trust.
    async function runService(session, action, task, job, workspace) {
      const id = task?.id ?? job.id
      const result = await request(session, action, {
        id, run: job?.run, ...(action === 'stop' ? {} : { workspace, confirmed: id }),
      })
      if (action !== 'stop' && task?.remember) trusted.add(session + ':' + id)
      return result
    }
    const changes = new EventTarget()
    let theme
    const subscribeTheme = listener => {
      changes.addEventListener('scheme', listener)
      return () => changes.removeEventListener('scheme', listener)
    }
    const useScheme = () => React.useSyncExternalStore(subscribeTheme, () => theme.getTheme().active.colorScheme)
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
    .dqd .log.light{background:#f4f7fa;color:#233244}
    .dqd .log .stream-line{display:inline-block;vertical-align:top;max-width:100%}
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

    // Animate only newly appended lines. Keep the actual text available for
    // selection, search and export from the moment the response arrives.
    function useReveal(box, data, enabled, level = '') {
      const previous = useRef()
      React.useLayoutEffect(() => {
        const last = previous.current
        previous.current = data
        const el = box.current
        if (!enabled || last?.log == null || !data.log || !el || data === last ||
          el.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const size = data.cursor - last.cursor
        let added
        if (size > 0) added = data.log.slice(-size)
        else if (data.log.startsWith(last.log)) added = data.log.slice(last.log.length)
        else return
        if (!added.trim()) return
        // Bound the effect to the newest lines even when a build dumps a large batch.
        const count = Math.min(8, level ? rowsOf(added, level, '').rows.filter(row => row.line).length
          : added.split('\n').filter(Boolean).length)
        if (!count) return
        const lines = Array.from(el.querySelectorAll('.stream-line')).slice(-count)
        lines.forEach((line, i) => {
          line.animate([
            { clipPath: 'inset(0 100% 0 0)', opacity: .6 },
            { clipPath: 'inset(0 0% 0 0)', opacity: 1 },
          ], { duration: Math.min(430, 160 + line.textContent.length * 3), delay: i * 32, fill: 'backwards', easing: 'ease-out' })
        })
      }, [data, enabled, level])
    }

    function previewLines(text) {
      // Only the end of a long preview needs individual animation targets.
      let split = text.length
      for (let i = 0; i < 9 && split > 0; i++) split = text.lastIndexOf('\n', split - 1)
      const prefix = Math.max(0, split + 1)
      return [text.slice(0, prefix), text.slice(prefix).split('\n').map((line, i) =>
        h(React.Fragment, { key: i }, i ? '\n' : '', line && h('span', { className: 'stream-line' }, line)))]
    }

    function Logs({ session, job }) {
      const [data, set] = useState({})
      const box = useRef(null)
      const follow = useRef(true)
      useReveal(box, data, follow.current)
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
      return h('pre', { className: 'log script ' + useScheme(), ref: box, tabIndex: 0,
        onScroll: e => {
          const n = e.currentTarget
          follow.current = n.scrollHeight - n.scrollTop - n.clientHeight < 24
        } }, data.truncated ? '…\n' : '', data.log ? previewLines(data.log) : tr('暂无输出', 'No output yet'))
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
        task.remember ? h('div', { className: 'mute' }, tr('当前页面刷新前，本会话内可直接重跑同一启动项。', 'Run this entry again in this session without a prompt until the page reloads.')) : null,
        h('div', { className: 'row', style: { justifyContent: 'flex-end', marginTop: 8 } },
          button(tr('取消', 'Cancel'), cancel, '', busy),
          button(tr('确认启动', 'Run now'), submit, 'start', busy)))
    }

    const consoleCss = `
    dialog.qdc { box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;border:1px solid #8795a655;
      width:88vw;height:85vh;max-width:none;max-height:none;border-radius:14px;box-shadow:0 18px 76px #0004;overflow:hidden }
    dialog.qdc::backdrop { background:#0b14226b }
    dialog.qdc.full { width:100vw;height:100vh;border:0;border-radius:0 }
    dialog.qdc.float { z-index:2147483600;inset:10vh 4vw auto auto;margin:0;width:min(1040px,86vw);height:76vh;
      min-width:min(440px,96vw);min-height:min(380px,94vh);max-width:100vw;max-height:100vh;resize:both }
    .qdc.float .handle { cursor:move;touch-action:none;user-select:none }
    .qdc.float .foot { padding-right:22px }
    .qdc-body { color-scheme:dark;position:relative;display:flex;flex-direction:column;height:100%;background:var(--paper);
      color:var(--dsw-alias-label-primary,#f9fafb);container-type:inline-size;
      --paper:var(--dsw-alias-bg-base,#151517);--bar:var(--dsw-alias-bg-layer-1,#232324);
      --secondary:var(--dsw-alias-bg-base,#151517);--control:var(--dsw-alias-bg-layer-2,#2c2c2e);
      --edge:var(--dsw-alias-border-l3,rgba(255,255,255,.16));--hover:var(--dsw-alias-interactive-bg-hover-solid,#353638);
      --error:#ff9296;--warn:#ffca75;--info:#84dfb1;--debug:#aebfd6;--note:#3c3021;
      font:13px/1.55 system-ui,"Microsoft YaHei",sans-serif;text-align:left;
      --line:var(--dsw-alias-border-l2,rgba(255,255,255,.12));--dim:var(--dsw-alias-label-tertiary,#adb2b8);--accent:#6fe3bf }
    .qdc-body.light {color-scheme:light;color:#1a293c;--paper:#fff;--bar:#f6f8fb;--secondary:#fcfdff;--control:#fff;
      --edge:#cdd6e1;--hover:#e7eef6;--error:#b52232;--warn:#924b04;--info:#087150;--debug:#53647b;--note:#fff3db;
      --line:#dce4ec;--dim:#56667b;--accent:#007358}
    .qdc-body.popped {height:100dvh}
    .qdc-body * { box-sizing:border-box }
    .qdc-body .bar {display:flex;flex-flow:row nowrap;flex:none;align-items:center;gap:7px;padding:10px 16px;
      white-space:nowrap;overflow-x:auto;scrollbar-width:thin;background:var(--bar);border-bottom:1px solid var(--line)}
    .qdc-body .bar > :not(.grow):not(input) {flex:none}
    .qdc-body .select {position:relative;flex:none}
    .qdc-body .select-trigger {display:inline-flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;
      padding:5px 8px 5px 10px;line-height:19px;white-space:nowrap}
    .qdc-body .select-trigger svg {flex:none;opacity:.72;transition:transform .14s ease}
    .qdc-body .select.open .select-trigger {background:var(--hover);border-color:color-mix(in srgb,var(--accent) 45%,var(--edge))}
    .qdc-body .select.open .select-trigger svg {transform:rotate(180deg)}
    .qdc-body .select-menu {position:absolute;z-index:10;box-sizing:border-box;max-width:calc(100% - 16px);padding:4px;
      display:flex;flex-direction:column;gap:2px;background:var(--bar);border:1px solid var(--edge);border-radius:9px;
      box-shadow:0 12px 30px rgba(0,0,0,.38)}
    .qdc-body.light .select-menu {box-shadow:0 10px 26px rgba(21,36,56,.16)}
    .qdc-body .select-option {display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;margin:0;
      padding:6px 8px;border:0;border-radius:5px;background:transparent;color:inherit;font:inherit;line-height:19px;text-align:left}
    .qdc-body .select-option:hover,.qdc-body .select-option[data-active="true"] {background:var(--hover)}
    .qdc-body .select-option:focus {outline:none}
    .qdc-body .select-option[aria-selected="true"] {color:var(--accent);font-weight:600}
    .qdc-body .select-option .check {width:12px;flex:none;opacity:0;font-size:11px}
    .qdc-body .select-option[aria-selected="true"] .check {opacity:1}
    .qdc-body .tabs {padding:0 16px;gap:12px;background:var(--secondary)}
    .qdc-body .grow { flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis }
    .qdc-body .dim { color:var(--dim);font-size:12px }
    .qdc-body button,.qdc-body a,.qdc-body input,.qdc-body select {
      background:var(--control);color:inherit;font:inherit;border:1px solid var(--edge);border-radius:6px;
      padding:5px 10px;text-decoration:none;cursor:pointer;white-space:nowrap;line-height:19px }
    .qdc-body input[type=search] {flex:1 1 0;width:0;min-width:66px;background:var(--paper);cursor:text}
    .qdc-body .tool svg {display:none}
    .qdc-body input[type=checkbox] { accent-color:var(--accent);margin:0 5px 0 0;vertical-align:middle }
    .qdc-body label { cursor:pointer;white-space:nowrap }
    .qdc-body button:disabled { opacity:.42;cursor:default }
    .qdc-body button:hover:not(:disabled),.qdc-body a:hover { background:var(--hover) }
    .qdc-body .tab { background:none;border:none;border-bottom:2px solid transparent;border-radius:0;
      padding:10px 8px;color:var(--dim);max-width:300px;overflow:hidden;text-overflow:ellipsis;flex-shrink:0 }
    .qdc-body .tab.selected { border-color:var(--accent);color:var(--accent) }
    .qdc-body .good,.qdc-body a { color:var(--accent) }
    .qdc-body .bad,.qdc-body .error { color:var(--error) }
    .qdc-body .warn { color:var(--warn) }
    .qdc-body .info { color:var(--info) }
    .qdc-body .debug { color:var(--debug) }
    .qdc-body .output { flex:1;min-height:0;margin:0;padding:14px 18px;overflow:auto;overflow-anchor:none;
      font:14px/1.68 "Cascadia Mono",Consolas,"Microsoft YaHei",monospace;white-space:pre;tab-size:4;
      color:inherit;user-select:text;cursor:text;background:var(--paper);overscroll-behavior:contain }
    .qdc-body .wrapped { white-space:pre-wrap;overflow-wrap:anywhere }
    .qdc-body .stream-line {display:inline-block;vertical-align:top}
    .qdc-body .wrapped .stream-line {max-width:100%}
    .qdc-body mark { background:#695118;color:#ffe8aa;border-radius:2px }
    .qdc-body.light mark {background:#fff1ad;color:#624111}
    .qdc-body mark.current { background:#ffce61;color:#191508;outline:1px solid #ffe1a1 }
    .qdc-body .foot { border:0;border-top:1px solid var(--line);padding-block:7px }
    .qdc-body .options { background:var(--secondary);padding-block:7px }
    .qdc-body .note { background:var(--note);padding:10px 16px;color:var(--warn);max-height:40%;overflow:auto;flex-shrink:0 }
    .qdc-body .note .row { display:flex;justify-content:flex-end;gap:8px }
    .qdc-body .note pre { margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere }
    @container (max-width:820px){.qdc-body .bar {padding:7px 9px;gap:5px}
      .qdc-body button,.qdc-body select {padding:4px 6px}.qdc-body .output {padding:10px}}
    @container (max-width:670px){
      .qdc-body .tool span {display:none}.qdc-body .tool svg {display:block}
      .qdc-body .tool {padding:6px}.qdc-body .tools {gap:4px}
      .qdc-body .tools .select-trigger {padding-inline:6px;gap:4px}.qdc-body .tools input {padding-inline:5px}}
    @container (max-width:500px){
      .qdc-body .tools {padding-inline:5px;gap:3px;font-size:12px}
      .qdc-body .tools button {padding-inline:4px}
      .qdc-body .tab {padding-inline:3px}}
    `

    const PAGE = 500
    const severity = /\b(ERROR|FATAL|SEVERE|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/i
    function rowsOf(log, level, query) {
      const rows = []
      const pattern = query && new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
      let kind = '', matches = 0
      for (const line of log.split('\n')) {
        const tag = severity.exec(line)?.[1].toUpperCase()
        if (tag) kind = /ERROR|FATAL|SEVERE/.test(tag) ? 'error' : tag.startsWith('WARN') ? 'warn' : tag === 'INFO' ? 'info' : 'debug'
        else if (!/^\s+|^Caused by:|^Suppressed:|^\.\.\./.test(line)) kind = ''
        if (level && level !== kind) continue
        const hits = []
        if (pattern) for (const hit of line.matchAll(pattern)) hits.push(hit.index)
        rows.push({ line, kind, hits, first: matches })
        matches += hits.length
      }
      return { rows, matches }
    }

    function renderLine({ line, kind, hits, first }, current, size, i) {
      const row = content => h(React.Fragment, { key: i }, line && h('span', { className: 'stream-line ' + kind }, content), '\n')
      if (!hits.length) return row(line)
      const parts = []
      let from = 0
      // Bound the number of marks even for a long unbroken line of repeated text.
      const focus = current - first
      const begin = focus >= 0 && focus < hits.length ? Math.max(0, focus - 128) : 0
      for (let j = begin; j < Math.min(hits.length, begin + 256); j++) {
        const pos = hits[j]
        parts.push(line.slice(from, pos), h('mark', { key: j, className: first + j === current ? 'current' : '' }, line.slice(pos, pos + size)))
        from = pos + size
      }
      parts.push(line.slice(from))
      return row(parts)
    }

    const toolPaths = {
      copy: 'M8 8h12v13H8z M16 5V3H4v13h1',
      save: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
      clear: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
      restore: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
    }
    function tool(icon, label, onClick, disabled) {
      return button(h(React.Fragment, null, h('span', null, label),
        h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
          strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: toolPaths[icon] }))),
      onClick, 'tool', disabled, label)
    }

    function Select({ value, options, label, onChange, win }) {
      const [open, setOpen] = useState(false)
      const [active, setActive] = useState(0)
      const [position, setPosition] = useState({ left: 8, top: 0, minWidth: 0 })
      const id = React.useId()
      const wrap = useRef(null)
      const trigger = useRef(null)
      const menu = useRef(null)
      const selected = Math.max(0, options.findIndex(option => option.value === value))
      const current = options[selected] || options[0]
      const close = focusTrigger => {
        setOpen(false)
        setActive(selected)
        if (focusTrigger) trigger.current?.focus()
      }
      const openAt = index => {
        const node = wrap.current
        if (!node || !win) return
        const rect = trigger.current.getBoundingClientRect()
        const frame = (node.closest('.qdc-body') || win.document.body).getBoundingClientRect()
        setPosition({
          left: Math.max(8, Math.min(rect.left - frame.left, frame.width - Math.max(rect.width, 140) - 8)),
          top: rect.bottom - frame.top + 5,
          minWidth: rect.width,
        })
        setActive(Math.max(0, Math.min(options.length - 1, index)))
        setOpen(true)
      }
      useEffect(() => {
        if (!open || !win) return
        const doc = win.document
        const outside = event => {
          if (!wrap.current?.contains(event.target) && !menu.current?.contains(event.target)) close(false)
        }
        const resized = () => close(false)
        doc.addEventListener('pointerdown', outside, true)
        win.addEventListener('resize', resized)
        return () => {
          doc.removeEventListener('pointerdown', outside, true)
          win.removeEventListener('resize', resized)
        }
      }, [open, win, selected])
      useEffect(() => {
        if (!open) return
        menu.current?.querySelector('[data-active="true"]')?.focus()
      }, [open, active])
      const move = step => setActive(index => (index + step + options.length) % options.length)
      const choose = index => {
        const option = options[index]
        if (option) onChange(option.value)
        setOpen(false)
        trigger.current?.focus()
      }
      const keys = event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); move(1) }
        else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1) }
        else if (event.key === 'Home') { event.preventDefault(); setActive(0) }
        else if (event.key === 'End') { event.preventDefault(); setActive(options.length - 1) }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
        else if (event.key === 'Tab') close(false)
      }
      const target = open && wrap.current ? wrap.current.closest('.qdc-body') : null
      const list = h('div', { ref: menu, id, className: 'select-menu', role: 'listbox', 'aria-label': label,
        style: { left: position.left + 'px', top: position.top + 'px', minWidth: position.minWidth + 'px' }, onKeyDown: keys },
        options.map((option, index) => h('button', { key: option.value, type: 'button', role: 'option', 'aria-selected': option.value === value,
          tabIndex: index === active ? 0 : -1, 'data-active': index === active, className: 'select-option',
          onClick: () => choose(index), onMouseEnter: () => setActive(index) },
          h('span', null, option.label), h('span', { className: 'check', 'aria-hidden': true }, '✓'))))
      return h('div', { ref: wrap, className: 'select' + (open ? ' open' : ''),
        onBlur: event => {
          if (open && !wrap.current?.contains(event.relatedTarget) && !menu.current?.contains(event.relatedTarget)) close(false)
        } },
        h('button', { ref: trigger, type: 'button', className: 'select-trigger', 'aria-haspopup': 'listbox', 'aria-expanded': open,
          'aria-controls': open ? id : undefined, 'aria-label': label,
          onClick: () => open ? close(false) : openAt(selected),
          onKeyDown: event => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openAt(selected) }
            else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(false) }
          } },
          h('span', null, current?.label), h('svg', { width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: 'm6 9 6 6 6-6' }))),
        target && require('react-dom').createPortal(list, target))
    }

    function LogReader({ session, job, win, cleared, pending, actions, fontSize, setFontSize }) {
      const [data, setData] = useState({})
      const [failure, setFailure] = useState('')
      const [query, setQuery] = useState('')
      const [level, setLevel] = useState('')
      const [startup, setStartup] = useState(false)
      const [wrap, setWrap] = useState(true)
      const [follow, setFollow] = useState(true)
      const [index, setIndex] = useState(0)
      const [page, setPage] = useState(0)
      const [after, setAfter] = useState(cleared.get(job.run) || 0)
      const [notice, setNotice] = useState('')
      const output = useRef(null)
      const reading = useRef(false)
      const cursor = useRef()
      const live = active(job)
      useReveal(output, data, follow && !startup && !page, level)
      React.useLayoutEffect(() => {
        const el = output.current
        const zoom = event => {
          if (!event.ctrlKey || !event.deltaY) return
          event.preventDefault()
          event.stopPropagation()
          setFontSize(size => Math.min(32, Math.max(10, size - Math.sign(event.deltaY))))
        }
        el.addEventListener('wheel', zoom, { passive: false, capture: true })
        return () => el.removeEventListener('wheel', zoom, true)
      }, [win, setFontSize])
      React.useLayoutEffect(() => {
        const el = output.current
        if (follow) el.scrollTop = el.scrollHeight
      }, [fontSize])
      // Freeze the snapshot while reading history, so rotation cannot move the selected text.
      useEffect(() => {
        let disposed = false, timer
        async function read() {
          try {
            const next = await request(session, 'logs', { id: job.id, run: job.run, detail: true, after, cursor: cursor.current })
            if (disposed) return
            if (!next.unchanged) {
              cursor.current = next.cursor
              setData(next)
            }
            setFailure('')
          } catch (e) { if (!disposed) setFailure(e.message) }
          if (!disposed && live && follow) timer = setTimeout(read, 900)
        }
        if (follow || cursor.current == null || !live) read()
        return () => { disposed = true; clearTimeout(timer) }
      }, [session, job.run, live, after, follow])
      useEffect(() => {
        if (!notice) return
        const timer = setTimeout(() => setNotice(''), 2400)
        return () => clearTimeout(timer)
      }, [notice])
      const text = startup ? data.startup : data.log
      const { rows, matches } = React.useMemo(() => text ? rowsOf(text, level, query) : { rows: [], matches: 0 }, [text, level, query])
      const maxPage = Math.max(0, Math.ceil(rows.length / PAGE) - 1)
      const end = Math.max(0, rows.length - Math.min(page, maxPage) * PAGE)
      const start = Math.max(0, end - PAGE)
      const move = position => {
        if (!matches) return
        const next = (position + matches) % matches
        const row = rows.findIndex(r => r.first + r.hits.length > next)
        setFollow(false)
        setPage(Math.floor((rows.length - 1 - row) / PAGE))
        setIndex(next)
      }
      useEffect(() => {
        if (query && matches) move(0)
        else { setIndex(0); setPage(startup ? maxPage : 0) }
      }, [query, level, startup, startup && maxPage])
      React.useLayoutEffect(() => {
        const box = output.current
        if (!box) return
        if (reading.current && !follow) { reading.current = false; return }
        if (follow) box.scrollTop = box.scrollHeight
        else {
          const mark = box.querySelector('mark.current')
          if (mark) mark.scrollIntoView({ block: 'center', inline: 'nearest' })
          else box.scrollTop = 0
        }
      }, [follow, page, index, query, level, startup, wrap, win, follow ? data : null])
      const latest = () => {
        setStartup(false)
        setPage(0)
        setFollow(true)
        if (output.current) output.current.scrollTop = output.current.scrollHeight
      }
      const reset = value => {
        cleared.set(job.run, value)
        setAfter(value)
        setData({})
        cursor.current = undefined
        setQuery('')
        setLevel('')
        latest()
      }
      const contents = () => rows.map(r => r.line).join('\n')
      const copy = async () => {
        try {
          await win.navigator.clipboard.writeText(contents())
          setNotice(tr('已复制', 'Copied'))
        } catch { setNotice(tr('复制失败，请手动选择日志', 'Copy denied. Select text instead.')) }
      }
      const save = () => {
        const url = URL.createObjectURL(new Blob([contents()], { type: 'text/plain;charset=utf-8' }))
        const a = win.document.createElement('a')
        a.download = job.name.replace(/[^a-z0-9_.-]/gi, '_') + '-' + job.started + '.log'
        a.href = url
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 15000)
      }
      const checkbox = (label, checked, change) => h('label', null,
        h('input', { type: 'checkbox', checked, onChange: e => change(e.target.checked) }), label)
      const turn = n => { setFollow(false); setPage(n) }
      return h(React.Fragment, null,
        h('div', { className: 'bar tools' },
          h(Select, { value: startup ? 'start' : 'live', label: tr('日志范围', 'Log range'), win,
            options: [{ value: 'live', label: tr('运行日志', 'Runtime') }, { value: 'start', label: tr('启动日志', 'Startup') }],
            onChange: next => { if (next === 'start') { setStartup(true); setFollow(false) } else latest() } }),
          h(Select, { value: level, label: tr('日志级别', 'Log level'), win,
            options: ['', 'error', 'warn', 'info', 'debug'].map(l => ({ value: l, label: l.toUpperCase() || tr('全部级别', 'All levels') })),
            onChange: next => setLevel(next) }),
          h('input', { type: 'search', value: query, maxLength: 256, placeholder: tr('搜索日志', 'Search logs'),
            onChange: e => setQuery(e.target.value),
            onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); move(index + (e.shiftKey ? -1 : 1)) } } }),
          query && h('span', { className: 'dim matches' }, matches ? (index + 1) + '/' + matches : '0/0'),
          button('↑', () => move(index - 1), '', !matches, tr('上一个匹配', 'Previous match')),
          button('↓', () => move(index + 1), '', !matches, tr('下一个匹配', 'Next match')),
          tool('copy', tr('复制', 'Copy'), copy, !rows.length),
          tool('save', tr('下载', 'Save'), save, !rows.length),
          tool('clear', tr('清空显示', 'Clear view'), () => reset(data.cursor), !data.cursor || data.cursor === after),
          after > 0 && tool('restore', tr('恢复', 'Restore'), () => reset(0))),
        h('div', { className: 'bar options' },
          checkbox(tr('自动换行', 'Wrap'), wrap, setWrap),
          checkbox(tr('跟随输出', 'Follow'), follow, yes => yes ? latest() : setFollow(false)),
          !follow && button(tr('回到最新', 'Latest'), latest, 'good'),
          h('span', { className: 'grow dim', role: 'status' }, notice || (startup ? tr('本次启动的前 64K 字符', 'First 64K characters')
            : data.truncated ? tr('仅显示最近 256K 字符，开头可切换到启动日志', 'Latest 256K characters. See Startup for the beginning.') : '')),
          button(fontSize + 'px', () => setFontSize(14), 'dim', false, tr('Ctrl + 滚轮缩放，点击重置', 'Ctrl + wheel to zoom, click to reset')),
          maxPage > 0 && button('‹', () => turn(page + 1), '', page >= maxPage, tr('上一页', 'Older')),
          h('span', { className: 'dim' }, rows.length ? (start + 1) + '–' + end + ' / ' + rows.length : ''),
          maxPage > 0 && button('›', () => turn(page - 1), '', !page, tr('下一页', 'Newer'))),
        failure && h('div', { role: 'alert', className: 'note' }, failure),
        pending,
        h('pre', { ref: output, tabIndex: 0, style: { fontSize }, className: 'output' + (wrap ? ' wrapped' : ''),
          onScroll: e => {
            const el = e.currentTarget
            if (follow && el.scrollHeight - el.scrollTop - el.clientHeight > 24) { reading.current = true; setFollow(false) }
          } }, rows.length ? rows.slice(start, end).map((r, i) => renderLine(r, index, query.length, i))
            : h('span', { className: 'dim' }, level ? tr('没有匹配的日志', 'No matching lines') : tr('暂无输出', 'No output yet'))),
        actions)
    }

    function Elapsed({ job }) {
      const [, update] = useState(0)
      useEffect(() => {
        if (job.ended) return
        const timer = setInterval(() => update(n => n + 1), 1000)
        return () => clearInterval(timer)
      }, [job.ended])
      const seconds = Math.floor(((job.ended || Date.now()) - job.started) / 1000)
      return h('span', { className: 'dim' }, [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(n => String(n).padStart(2, '0')).join(':'))
    }

    function keepInView(el, left, top) {
      el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, left)) + 'px'
      el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, top)) + 'px'
      el.style.right = 'auto'
    }

    function Console({ session, initial, catalog, selected, dismiss, win }) {
      const [jobs, setJobs] = useState(initial)
      const [id, select] = useState(selected)
      const [full, setFull] = useState(false)
      const [fontSize, setFontSize] = useState(14)
      const scheme = useScheme()
      const drag = useRef(null)
      const bounds = useRef(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [confirm, setConfirm] = useState(null)
      const paused = useRef(false)
      const seq = useRef(0)
      const dialog = useRef(null)
      const cleared = useRef(new Map())
      const detached = win !== window
      const movable = !detached && !full
      const job = jobs.find(j => j.id === id) || jobs[0]
      const project = catalog?.projects.find(p => p.tasks.some(task => task.id === job?.id))
      const task = project?.tasks.find(t => t.id === job?.id)
      const working = active(job)
      React.useLayoutEffect(() => {
        if (!detached) {
          const el = dialog.current
          if (!movable) {
            el.showModal()
            return () => el.close()
          }
          el.show()
          if (bounds.current) {
            const { width, height, left, top } = bounds.current
            Object.assign(el.style, { width: width + 'px', height: height + 'px' })
            keepInView(el, left, top)
          }
          const fit = () => {
            const rect = el.getBoundingClientRect()
            keepInView(el, rect.left, rect.top)
          }
          const observer = new ResizeObserver(fit)
          observer.observe(el)
          window.addEventListener('resize', fit)
          return () => {
            observer.disconnect()
            window.removeEventListener('resize', fit)
            el.removeAttribute('style')
            el.close()
          }
        }
        const fullscreen = () => setFull(!!win.document.fullscreenElement)
        win.document.addEventListener('fullscreenchange', fullscreen)
        return () => win.document.removeEventListener('fullscreenchange', fullscreen)
      }, [win, movable])
      useEffect(() => {
        let alive = true, timer
        async function poll() {
          if (!paused.current) {
            const n = ++seq.current
            try {
              const next = await request(session, 'status')
              if (alive && seq.current === n) setJobs(next.jobs)
            } catch (e) { if (alive && seq.current === n) setError(e.message) }
          }
          if (alive) timer = setTimeout(poll, 1600)
        }
        poll()
        return () => { alive = false; clearTimeout(timer) }
      }, [session])
      useEffect(() => {
        setConfirm(null)
        setError('')
      }, [job?.run])
      useEffect(() => {
        if (detached) win.document.title = (job?.name || '') + ' · ' + tr('日志控制台', 'Log console')
      }, [win, job?.name])
      const execute = async action => {
        if (paused.current || !job) return
        paused.current = true
        ++seq.current
        setBusy(true)
        setError('')
        setConfirm(null)
        try {
          const next = await runService(session, action, task, job, catalog?.workspace)
          setJobs(next.jobs)
          changes.dispatchEvent(new CustomEvent('jobs', { detail: { session } }))
        } catch (e) { setError(e.message) }
        finally { paused.current = false; setBusy(false) }
      }
      const toggleFull = async () => {
        if (detached) {
          try {
            if (win.document.fullscreenElement) await win.document.exitFullscreen()
            else await win.document.documentElement.requestFullscreen()
          } catch { setError(tr('请使用系统窗口的最大化按钮。', 'Use the system maximize button.')) }
          return
        }
        if (movable) bounds.current = dialog.current.getBoundingClientRect()
        setFull(!full)
      }
      const actions = job && h('div', { className: 'bar foot' },
        h('strong', { className: working ? 'good' : 'dim' }, tr(...labels[job.state])),
        h(Elapsed, { job }),
        h('span', { className: 'grow dim', title: job.root + ' / ' + job.dir }, job.command),
        working && job.links.map(url => h('a', { key: url, href: url, title: url, target: '_blank', rel: 'noopener noreferrer' },
          tr('打开', 'Open') + ' :' + new URL(url).port + ' ↗')),
        task && button(working ? tr('重启', 'Restart') : tr('启动', 'Start'), () => {
          if (isTrusted(session, task)) execute(working ? 'restart' : 'start')
          else setConfirm(job.run)
        }, '', busy || job.state === 'stopping'),
        working && button(tr('停止', 'Stop'), () => execute('stop'), 'bad', busy || job.state === 'stopping'))
      const pending = job && task && confirm === job.run && h(Confirm, { project, task, root: catalog.root, busy,
        cancel: () => setConfirm(null), submit: () => execute(working ? 'restart' : 'start') })
      const body = h('div', { className: 'qdc-body ' + scheme + (detached ? ' popped' : ''),
        onKeyDown: e => e.stopPropagation(), onPointerDown: e => e.stopPropagation() },
        h('style', null, consoleCss),
        h('div', { className: 'bar handle',
          onPointerDown: e => {
            if (!movable || e.button !== 0 || e.target.closest('button')) return
            const rect = dialog.current.getBoundingClientRect()
            drag.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
            e.currentTarget.setPointerCapture(e.pointerId)
          },
          onPointerMove: e => {
            if (movable && drag.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
              keepInView(dialog.current, e.clientX - drag.current.x, e.clientY - drag.current.y)
            }
          },
          onLostPointerCapture: () => { drag.current = null },
        },
          h('strong', null, tr('日志控制台', 'Log console')),
          h('span', { className: 'grow dim', title: job?.root }, job?.dir),
          button(full ? tr('还原', 'Restore size') : tr('全屏', 'Maximize'), toggleFull),
          button('✕', dismiss, '', false, tr('关闭控制台', 'Close console'))),
        h('div', { className: 'bar tabs' }, jobs.map(j => button((active(j) ? '● ' : '○ ') + j.name + ' · ' + j.label,
          () => select(j.id), 'tab' + (job === j ? ' selected' : ''), busy, j.dir + ' · ' + j.command))),
        error && h('div', { className: 'note', role: 'alert' }, error, ' ', button('✕', () => setError(''), '', false, tr('知道了', 'Dismiss'))),
        job ? h(LogReader, { key: job.run, session, job, win, cleared: cleared.current, pending, actions, fontSize, setFontSize })
          : h('div', { className: 'note' }, tr('本次运行记录已失效。', 'Run no longer available.')))
      return detached ? require('react-dom').createPortal(body, win.document.body)
        : h('dialog', { className: 'qdc' + (full ? ' full' : movable ? ' float' : ''), ref: dialog,
          'aria-label': tr('日志控制台', 'Log console'), onCancel: e => { e.preventDefault(); dismiss() } }, body)
    }

    // An independent React root keeps the viewer alive when the launcher closes.
    const consoles = new Set()
    function openConsole({ releaseLauncher, ...props }) {
      // Keep window.open on the user gesture. Desktop hosts can refuse popups,
      // in which case use the same console as a non-modal, resizable dialog.
      let popup
      try {
        popup = window.open('about:blank', '_blank', 'popup,width=1180,height=760,resizable=yes')
        if (popup && !popup.closed && popup.document.body) {
          popup.document.body.style.margin = '0'
          popup.document.documentElement.lang = document.documentElement.lang
        } else popup = null
      } catch { popup?.close(); popup = null }
      const node = document.createElement('div')
      const root = require('react-dom/client').createRoot(node)
      document.body.appendChild(node)
      const dismiss = () => {
        if (!consoles.delete(dismiss)) return
        window.removeEventListener('pagehide', dismiss)
        popup?.removeEventListener('pagehide', dismiss)
        root.unmount()
        popup?.close()
        node.remove()
      }
      consoles.add(dismiss)
      window.addEventListener('pagehide', dismiss)
      popup?.addEventListener('pagehide', dismiss)
      root.render(h(Console, { ...props, dismiss, win: popup || window }))
      releaseLauncher?.()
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
          const next = await runService(session, action, item, job, catalog?.workspace)
          if (item) {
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
        if (isTrusted(session, task)) exec(job ? 'restart' : 'start', task, job)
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
          job && button(tr('放大', 'Expand'), () => openConsole({ session, initial: jobs, selected: job.id, catalog, releaseLauncher: close }),
            'link', false, tr('放大日志', 'Expand logs')),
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
      inject: ['slots', 'theme'],
      apply(ctx) {
        theme = ctx.theme
        ctx.on('theme/change', () => changes.dispatchEvent(new Event('scheme')))
        ctx.effect(() => () => { for (const close of consoles) close() }, 'quick-dev: log consoles')
        for (const [name, mode, order] of [['conversation.composer.dock', 'dock', 3], ['conversation.session.panel.section', 'section', 30]]) {
          ctx.slots.inject(name, () => ctx.slots.register({
            name, order, id: 'quick-dev', label: () => tr('一键启动', 'Quick Dev'),
          }, props => h(Entry, { ...props, mode })))
        }
      },
    }
  },
})
