// The architecture viewer: renders the embedded HLD and LLD pages with their Mermaid diagrams in
// the Strutvane docs theme. Everything it needs is inside index.html (pages, fonts, libraries), so
// it works offline from any folder. Built by ../build-viewer.mjs; edit this file, then rebuild.
//
// Routes (in the address bar after #):
//   (empty) or home        the home page: every package as a card
//   <folder>/<file>.md     one page, e.g. framework/HLD.md
//   <page>::<heading-id>   one page, scrolled to a heading
/* global marked, mermaid */
;(() => {
  'use strict'

  // ------------------------------------------------------------------ data
  const DATA = JSON.parse(document.getElementById('data').textContent)
  const pages = DATA.pages
  const byPath = new Map(pages.map((p) => [p.path, p.text]))
  const GROUPS = DATA.groups // [{ title, colour, folders: [...] }]
  const PACKAGES = DATA.packages // folder → { npm, version, from, role }
  const HUB = 'https://github.com/vishwajit-vm/strutvane/blob/main/'

  /** Files of one folder in reading order: HLD, LLD, then LLD parts. */
  const rank = (d) => (d === 'HLD.md' ? 0 : d === 'LLD.md' ? 1 : d === 'LLD-data.md' ? 2 : 3)
  const filesOf = (folder) =>
    pages
      .filter((p) => p.path.startsWith(folder + '/'))
      .map((p) => p.path.slice(folder.length + 1))
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const label = (file) =>
    ({ 'HLD.md': 'HLD', 'LLD.md': 'LLD', 'LLD-data.md': 'LLD · data', 'LLD-background.md': 'LLD · background' })[file] ??
    file.replace(/\.md$/, '')
  const groupOf = (folder) => GROUPS.find((g) => g.folders.includes(folder))

  /** Every page in reading order, for previous / next. */
  const ORDER = ['README.md', ...GROUPS.flatMap((g) => g.folders.flatMap((f) => filesOf(f).map((d) => f + '/' + d)))]

  // ------------------------------------------------------------------ theme
  const root = document.documentElement
  const stored = (() => {
    try {
      return localStorage.getItem('sv-arch-theme')
    } catch {
      return null
    }
  })()
  root.dataset.theme = stored ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const themeBtn = document.getElementById('theme')
  const paintThemeButton = () => {
    themeBtn.textContent = root.dataset.theme === 'dark' ? '☀ Light' : '☾ Dark'
    themeBtn.setAttribute('aria-label', 'Switch to ' + (root.dataset.theme === 'dark' ? 'light' : 'dark') + ' theme')
  }
  paintThemeButton()
  themeBtn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('sv-arch-theme', root.dataset.theme)
    } catch {}
    paintThemeButton()
    route()
  })

  // ------------------------------------------------------------------ helpers
  const $ = (sel, el = document) => el.querySelector(sel)
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const slug = (text) =>
    text
      .toLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-')
  const css = (name) => getComputedStyle(root).getPropertyValue(name).trim()
  const titleOf = (path) => {
    const m = /^#\s+(.+)$/m.exec(byPath.get(path) ?? '')
    return m ? m[1].replace(/`/g, '') : path
  }
  const parseHash = () => {
    const raw = decodeURIComponent(location.hash.slice(1))
    const [path, anchor] = raw.split('::')
    return { path: path || 'home', anchor }
  }

  // ------------------------------------------------------------------ sidebar
  const side = $('#side')
  let filterText = ''
  function renderSide(current) {
    const q = filterText.trim().toLowerCase()
    let out =
      '<a class="home-link' + (current === 'home' ? ' on' : '') + '" href="#home"><span class="dot c-orange"></span>Home: all packages</a>' +
      '<a class="home-link' + (current === 'README.md' ? ' on' : '') + '" href="#README.md"><span class="dot c-paper"></span>Index and legend</a>' +
      '<input id="filter" class="filter" placeholder="Filter packages…" aria-label="Filter packages" autocomplete="off" value="' + esc(filterText) + '">'
    for (const g of GROUPS) {
      const folders = g.folders.filter((f) => filesOf(f).length && (f.includes(q) || (PACKAGES[f]?.npm ?? '').includes(q)))
      if (!folders.length) continue
      out += '<div class="group-title"><span class="dot c-' + g.colour + '"></span>' + esc(g.title) + '</div>'
      for (const f of folders) {
        const here = current.startsWith(f + '/')
        out += '<div class="pkg-row' + (here ? ' on' : '') + '"><span class="pkg-name">' + esc(f) + '</span>'
        for (const d of filesOf(f)) {
          const p = f + '/' + d
          out += '<a class="pill' + (p === current ? ' on' : '') + '" href="#' + p + '">' + esc(label(d).replace('LLD · ', '')) + '</a>'
        }
        out += '</div>'
      }
    }
    side.innerHTML = out
    // The filter box is re-created with the menu: keep its text, focus and caret.
    $('#filter').addEventListener('input', (e) => {
      filterText = e.target.value
      renderSide(parseHash().path)
      const again = $('#filter')
      again.focus()
      again.setSelectionRange(again.value.length, again.value.length)
    })
  }

  // ------------------------------------------------------------------ mobile menu
  $('#menu').addEventListener('click', () => document.body.classList.toggle('menu-open'))
  $('#scrim').addEventListener('click', () => document.body.classList.remove('menu-open'))

  // ------------------------------------------------------------------ Mermaid, in the docs theme
  const DIAGRAM_NAMES = {
    flowchart: ['Flowchart', 'sky'],
    graph: ['Flowchart', 'sky'],
    sequenceDiagram: ['Sequence', 'butter'],
    classDiagram: ['Classes', 'lilac'],
    erDiagram: ['Tables', 'peach'],
    'stateDiagram-v2': ['States', 'mint'],
    stateDiagram: ['States', 'mint'],
  }
  const kindOf = (source) => {
    const line = source.split('\n').find((l) => l.trim() && !l.trim().startsWith('%%')) ?? ''
    return line.trim().split(/\s+/)[0]
  }

  /**
   * Theme variables for one diagram. Shapes are pastel with ink text in both themes (like the
   * site's chips); lines and loose text follow the page (ink on cream, cream on ink).
   */
  function mermaidConfig(kind) {
    const dark = root.dataset.theme === 'dark'
    const ink = '#15130f'
    const line = css('--line')
    const text = css('--text')
    const surface = css('--surface')
    const fill =
      kind === 'classDiagram' ? '#b9a6ff' : kind.startsWith('stateDiagram') ? '#9fe8c8' : kind === 'erDiagram' ? '#ffe07a' : '#fffdf8'
    return {
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
      htmlLabels: false,
      maxTextSize: 200000,
      flowchart: { htmlLabels: false, curve: 'basis', padding: 14, nodeSpacing: 30, rankSpacing: 44, useMaxWidth: true, wrappingWidth: 200 },
      sequence: { useMaxWidth: true, mirrorActors: false, boxMargin: 10, noteMargin: 12, messageMargin: 40, actorMargin: 56 },
      er: { useMaxWidth: true },
      class: { useMaxWidth: true },
      state: { useMaxWidth: true },
      themeVariables: {
        darkMode: dark,
        fontSize: '15px',
        background: surface,
        primaryColor: fill,
        primaryTextColor: ink,
        primaryBorderColor: ink,
        secondaryColor: '#9fe8c8',
        tertiaryColor: '#ffe07a',
        lineColor: line,
        textColor: text,
        titleColor: text,
        mainBkg: fill,
        nodeBorder: ink,
        nodeTextColor: ink,
        clusterBkg: dark ? '#24211c' : '#fffdf8',
        clusterBorder: line,
        edgeLabelBackground: surface,
        labelBackgroundColor: surface,
        // Sequence diagrams: sky actors, butter notes, mint activations, ink numbers.
        actorBkg: '#9fd0ff',
        actorBorder: ink,
        actorTextColor: ink,
        actorLineColor: css('--muted'),
        signalColor: text,
        signalTextColor: text,
        labelBoxBkgColor: '#ffb59a',
        labelBoxBorderColor: ink,
        labelTextColor: ink,
        loopTextColor: text,
        noteBkgColor: '#ffe07a',
        noteBorderColor: ink,
        noteTextColor: ink,
        activationBkgColor: '#9fe8c8',
        activationBorderColor: ink,
        sequenceNumberColor: dark ? ink : '#fffdf8',
        // Tables (ER): butter titles over paper rows, ink text.
        attributeBackgroundColorOdd: '#fffdf8',
        attributeBackgroundColorEven: '#f4efe6',
        // Classes and states.
        classText: ink,
        labelColor: ink,
        altBackground: dark ? '#2a261f' : '#f4efe6',
        compositeBackground: dark ? '#24211c' : '#fffdf8',
        compositeTitleBackground: '#9fe8c8',
        stateLabelColor: ink,
        transitionColor: line,
        transitionLabelColor: text,
        specialStateColor: line,
        innerEndBackground: line,
      },
    }
  }

  let drawId = 0
  let generation = 0
  async function drawDiagrams(container, gen) {
    try {
      await Promise.all([
        document.fonts.load('15px "Inter Variable"'),
        document.fonts.load('800 20px "Bricolage Grotesque Variable"'),
      ])
    } catch {}
    for (const holder of container.querySelectorAll('[data-diagram]')) {
      if (gen !== generation) return // a newer page owns the screen
      const source = holder.querySelector('script').textContent
      const body = holder.querySelector('.diagram-body')
      try {
        mermaid.initialize(mermaidConfig(kindOf(source)))
        const { svg } = await mermaid.render('svd' + ++drawId, source)
        if (gen !== generation) return
        body.innerHTML = svg
        fitDiagram(holder)
      } catch (err) {
        body.innerHTML = '<div class="diagram-error">This diagram could not be drawn: ' + esc(err?.message ?? err) + '</div>'
      }
    }
  }

  // ------------------------------------------------------------------ markdown → page
  function renderMarkdown(path, text) {
    const renderer = new marked.Renderer()
    renderer.code = (token) => {
      if (token.lang === 'mermaid') {
        const kind = kindOf(token.text)
        const [name, colour] = DIAGRAM_NAMES[kind] ?? ['Diagram', 'sky']
        const first = token.text.split('\n').find((l) => l.trim().startsWith('%%'))
        const caption = first ? first.trim().replace(/^%%\s*/, '') : ''
        return (
          '<figure class="diagram" data-diagram>' +
          '<div class="diagram-bar"><span class="pill chip c-' + colour + '">' + name + '</span>' +
          (caption ? '<span class="caption" style="font-size:.82rem;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(caption) + '</span>' : '') +
          '<span class="spacer"></span>' +
          '<button class="pill zoom" type="button" data-zoom="-1" aria-label="Zoom out">−</button>' +
          '<button class="pill zoom" type="button" data-zoom="0" aria-label="Fit to the page">Fit</button>' +
          '<button class="pill zoom" type="button" data-zoom="1" aria-label="Zoom in">+</button>' +
          '<button class="pill expand" type="button">⤢ Full size</button></div>' +
          '<div class="diagram-body"><span class="waiting">Drawing…</span></div>' +
          '<script type="text/plain">' + token.text.replace(/<\/script/gi, '<\\/script') + '</scr' + 'ipt></figure>'
        )
      }
      // Plain code: comments after # in text trees are dimmed so the file names stand out.
      let html = esc(token.text)
      if (!token.lang || token.lang === 'text') html = html.replace(/(^|\s)(#\s[^\n]*)/g, '$1<span class="tok-c">$2</span>')
      return '<div class="code-card"><button class="pill copy" type="button">Copy</button><pre><code>' + html + '</code></pre></div>'
    }
    const doc = document.createElement('div')
    doc.innerHTML = marked.parse(text, { renderer, gfm: true })

    // Heading ids (GitHub style), with a # anchor to link to them.
    const seen = new Map()
    for (const h of doc.querySelectorAll('h1, h2, h3, h4')) {
      let id = slug(h.textContent)
      const n = seen.get(id) ?? 0
      seen.set(id, n + 1)
      if (n) id += '-' + n
      h.id = id
      if (h.tagName !== 'H1') h.insertAdjacentHTML('afterbegin', '<a class="anchor" href="#' + path + '::' + id + '" aria-hidden="true">#</a>')
    }

    // Links: pages here open in the viewer, hub docs open on GitHub, #anchors stay on this page.
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')
      if (a.classList.contains('anchor') || /^[a-z][a-z0-9+.-]*:/i.test(href)) {
        if (/^https?:/i.test(href)) {
          a.target = '_blank'
          a.rel = 'noopener'
        }
        continue
      }
      if (href.startsWith('#')) {
        a.setAttribute('href', '#' + path + '::' + href.slice(1))
        continue
      }
      const parts = ['docs', 'architecture', ...path.split('/').slice(0, -1)]
      for (const seg of href.split('#')[0].split('/')) {
        if (seg === '..') parts.pop()
        else if (seg !== '.' && seg !== '') parts.push(seg)
      }
      const full = parts.join('/')
      const anchor = href.includes('#') ? href.slice(href.indexOf('#') + 1) : ''
      const inside = full.startsWith('docs/architecture/') ? full.slice('docs/architecture/'.length) : undefined
      if (inside === 'index.html') a.setAttribute('href', '#home')
      else if (inside !== undefined && byPath.has(inside)) a.setAttribute('href', '#' + inside + (anchor ? '::' + anchor : ''))
      else {
        a.setAttribute('href', HUB + full + (anchor ? '#' + anchor : ''))
        a.target = '_blank'
        a.rel = 'noopener'
      }
    }
    return doc.innerHTML
  }

  function crumbs(path) {
    if (path === 'README.md') return ''
    const [folder, file] = path.split('/')
    const g = groupOf(folder)
    let out = '<nav class="crumbs" aria-label="Where you are">'
    out += '<a class="pill" href="#home">Home</a><span class="sep">›</span>'
    if (g) out += '<span class="pill chip c-' + g.colour + '">' + esc(g.title) + '</span><span class="sep">›</span>'
    out += '<span class="pill chip c-paper">' + esc(folder) + '</span><span class="sep">›</span>'
    for (const d of filesOf(folder)) out += '<a class="pill' + (d === file ? ' on' : '') + '" href="#' + folder + '/' + d + '">' + esc(label(d)) + '</a>'
    return out + '</nav>'
  }

  function pager(path) {
    const i = ORDER.indexOf(path)
    if (i < 0) return ''
    const prev = ORDER[i - 1]
    const next = ORDER[i + 1]
    const name = (p) => (p === 'README.md' ? 'Index and legend' : p.replace('/', ' · ').replace(/\.md$/, ''))
    return (
      '<nav class="pager" aria-label="Previous and next page">' +
      (prev ? '<a class="prev" href="#' + prev + '"><small>← Previous</small><b>' + esc(name(prev)) + '</b></a>' : '') +
      (next ? '<a class="next" href="#' + next + '"><small>Next →</small><b>' + esc(name(next)) + '</b></a>' : '') +
      '</nav>'
    )
  }

  // ------------------------------------------------------------------ on this page
  let spy
  function renderToc(article, path) {
    const toc = $('#toc')
    const heads = [...article.querySelectorAll('h2, h3')]
    if (heads.length < 2) {
      toc.innerHTML = ''
      return
    }
    toc.innerHTML =
      '<h2>On this page</h2>' +
      heads
        .map((h) => '<a class="l' + h.tagName[1] + '" href="#' + path + '::' + h.id + '" data-id="' + h.id + '">' + esc(h.textContent.replace(/^#/, '')) + '</a>')
        .join('')
    spy?.disconnect()
    spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          for (const a of toc.querySelectorAll('a')) a.classList.toggle('on', a.dataset.id === e.target.id)
        }
      },
      { rootMargin: '-80px 0px -70% 0px' },
    )
    for (const h of heads) spy.observe(h)
  }

  // ------------------------------------------------------------------ home page
  function renderHome() {
    const packages = GROUPS.flatMap((g) => g.folders).filter((f) => f !== '00-ecosystem' && filesOf(f).length)
    let html =
      '<section class="hero">' +
      '<span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span>' +
      '<div class="kicker"><span class="pill chip c-butter">Architecture · ' + esc(DATA.date) + '</span></div>' +
      '<h1>How <span class="hl">Strutvane</span><br>is built</h1>' +
      '<p class="lead">A High-Level Design and a Low-Level Design for the whole ecosystem and for every package, written from the code. Every diagram is drawn from text, and every flow is numbered step by step.</p>' +
      '<div class="stats">' +
      '<span class="pill chip c-sky">' + packages.length + ' packages</span>' +
      '<span class="pill chip c-mint">' + DATA.pageCount + ' pages</span>' +
      '<span class="pill chip c-lilac">' + DATA.diagramCount + ' diagrams</span>' +
      '<span class="pill chip c-peach">' + DATA.lineCount.toLocaleString('en') + ' lines</span>' +
      '</div>' +
      '<div class="actions">' +
      '<a class="btn primary" href="#00-ecosystem/HLD.md">Start with the ecosystem →</a>' +
      '<a class="btn" href="#README.md">Index and legend</a>' +
      '</div></section>' +
      '<div class="section-title"><h2>How to read the diagrams</h2></div>' +
      '<div class="legend">' +
      '<span class="pill chip c-sky">📦 A Strutvane package</span>' +
      '<span class="pill chip c-mint">🧩 The developer\'s app</span>' +
      '<span class="pill chip c-butter">🗄️ External system</span>' +
      '<span class="pill chip c-lilac">👤 A person</span>' +
      '<span class="pill chip c-paper" style="border-style:dashed">⏳ Planned</span>' +
      '</div>' +
      '<p style="color:var(--muted);font-size:.92rem;margin:.6rem 0 0">HLD = what it is for and how it fits. LLD = how it is built, file by file. Press <kbd>/</kbd> to search every page.</p>'
    let n = 0
    for (const g of GROUPS) {
      const folders = g.folders.filter((f) => filesOf(f).length)
      if (!folders.length) continue
      html +=
        '<div class="section-title"><span class="dot c-' + g.colour + '" style="width:1.1rem;height:1.1rem"></span><h2>' + esc(g.title) + '</h2>' +
        '<span class="pill chip c-paper count">' + folders.length + '</span></div><div class="cards">'
      for (const f of folders) {
        const p = PACKAGES[f] ?? {}
        const docs = filesOf(f)
        html +=
          '<article class="card" style="animation-delay:' + Math.min(n++ * 35, 900) + 'ms">' +
          '<div class="card-head c-' + g.colour + '"><h3>' + esc(f === '00-ecosystem' ? 'The whole ecosystem' : f) + '</h3>' +
          (p.npm ? '<code>' + esc(p.npm) + '</code>' : '') + '</div>' +
          '<div class="card-body"><div class="card-meta">' +
          (p.version && p.version !== '—' ? '<span class="pill chip c-paper">v' + esc(p.version) + '</span>' : '') +
          (p.status ? '<span class="pill chip c-' + p.statusColour + '">' + esc(p.status) + '</span>' : '') +
          '</div>' + esc(p.role ?? '') + '</div>' +
          '<div class="card-foot">' +
          docs.map((d, i) => '<a class="pill' + (i === 0 ? ' primary' : '') + '" href="#' + f + '/' + d + '">' + esc(label(d)) + '</a>').join('') +
          '</div></article>'
      }
      html += '</div>'
    }
    return html
  }

  // ------------------------------------------------------------------ router
  const article = $('#page')
  const mainEl = $('main')
  async function route() {
    const { path, anchor } = parseHash()
    const gen = ++generation
    document.body.classList.remove('menu-open')
    renderSide(path)
    if (path === 'home') {
      article.innerHTML = renderHome()
      $('#toc').innerHTML = ''
      document.title = 'Strutvane architecture: HLD and LLD'
    } else if (byPath.has(path)) {
      article.innerHTML = crumbs(path) + renderMarkdown(path, byPath.get(path)) + pager(path)
      document.title = titleOf(path) + ' · Strutvane architecture'
      renderToc(article, path)
    } else {
      article.innerHTML = '<h1>Not found</h1><p>There is no page called <code>' + esc(path) + '</code>. <a href="#home">Go home</a>.</p>'
      $('#toc').innerHTML = ''
    }
    article.classList.remove('enter')
    void article.offsetWidth
    article.classList.add('enter')
    if (anchor) document.getElementById(anchor)?.scrollIntoView()
    else window.scrollTo(0, 0)
    // Scroll the current package into view in the menu.
    side.querySelector('.pkg-row.on')?.scrollIntoView({ block: 'nearest' })
    await drawDiagrams(article, gen)
    if (anchor && gen === generation) document.getElementById(anchor)?.scrollIntoView()
  }
  window.addEventListener('hashchange', route)

  // ------------------------------------------------------------------ diagram size
  // A wide diagram first takes the whole width beside the menu (wider than the text column), and
  // is never shrunk below MIN_SCALE: past that its text gets too small to read, so the diagram
  // scrolls sideways instead (drag it, or use the scroll bar). − / Fit / + change the size.
  const MIN_SCALE = 0.72
  function fitDiagram(fig, scale) {
    const svg = fig.querySelector('.diagram-body svg')
    const box = svg?.viewBox?.baseVal
    if (!box?.width) return
    const column = fig.parentElement.clientWidth
    const room = Math.max(column, mainEl.clientWidth - 2 * parseFloat(getComputedStyle(mainEl).paddingLeft || '0'))
    const pad = 44 // the diagram body's own left and right padding
    // The figure: as wide as the diagram needs, between the text column and the room there is.
    const width = Math.min(room, Math.max(column, box.width + pad))
    fig.style.width = width + 'px'
    fig.style.marginLeft = (column - width) / 2 + 'px'
    const fit = Math.min(1, (width - pad) / box.width)
    const next = scale ?? Math.max(fit, MIN_SCALE)
    fig.dataset.scale = String(next)
    fig.dataset.fit = String(fit)
    svg.removeAttribute('height')
    svg.style.maxWidth = 'none'
    svg.style.width = Math.round(box.width * next) + 'px'
    svg.style.height = 'auto'
    fig.classList.toggle('scrolls', box.width * next > width - pad + 1)
  }
  let resizeTimer
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => article.querySelectorAll('[data-diagram]').forEach((f) => fitDiagram(f)), 150)
  })
  // Drag a scrolling diagram to move around it.
  let drag
  document.addEventListener('pointerdown', (e) => {
    const body = e.target.closest('.diagram.scrolls .diagram-body')
    if (!body || e.button !== 0) return
    drag = { body, x: e.clientX, y: e.clientY, left: body.scrollLeft, top: window.scrollY }
    body.classList.add('dragging')
  })
  document.addEventListener('pointermove', (e) => {
    if (!drag) return
    drag.body.scrollLeft = drag.left - (e.clientX - drag.x)
  })
  document.addEventListener('pointerup', () => {
    drag?.body.classList.remove('dragging')
    drag = undefined
  })

  // ------------------------------------------------------------------ clicks: copy, full size
  const lightbox = $('#lightbox')
  document.addEventListener('click', async (e) => {
    const copy = e.target.closest('.copy')
    if (copy) {
      try {
        await navigator.clipboard.writeText(copy.parentElement.querySelector('pre').innerText)
        copy.textContent = 'Copied ✓'
      } catch {
        copy.textContent = 'Select and copy'
      }
      setTimeout(() => (copy.textContent = 'Copy'), 1500)
      return
    }
    const zoom = e.target.closest('.zoom')
    if (zoom) {
      const fig = zoom.closest('.diagram')
      const step = Number(zoom.dataset.zoom)
      const now = Number(fig.dataset.scale || 1)
      fitDiagram(fig, step === 0 ? Number(fig.dataset.fit || 1) : Math.min(3, Math.max(0.2, now * (step > 0 ? 1.25 : 0.8))))
      return
    }
    const expand = e.target.closest('.expand')
    if (expand) {
      const fig = expand.closest('.diagram')
      const svg = fig.querySelector('.diagram-body svg')
      if (!svg) return
      $('#lightbox-title').textContent = fig.querySelector('.caption')?.textContent ?? 'Diagram'
      const body = $('#lightbox-body')
      body.innerHTML = ''
      const clone = svg.cloneNode(true)
      clone.style.maxWidth = 'none'
      const box = svg.viewBox?.baseVal
      if (box?.width) clone.setAttribute('width', String(Math.max(box.width * 1.25, 600)))
      body.append(clone)
      lightbox.hidden = false
      $('#lightbox-close').focus()
      return
    }
    if (e.target === lightbox || e.target.closest('#lightbox-close')) lightbox.hidden = true
  })

  // ------------------------------------------------------------------ search over every page
  const searchInput = $('#search')
  const results = $('#results')
  // One entry per heading section, so a hit can jump to the right place.
  const index = []
  for (const p of pages) {
    let heading = titleOf(p.path)
    let id = ''
    let buffer = []
    const flush = () => {
      if (buffer.length) index.push({ path: p.path, heading, id, text: buffer.join(' ') })
      buffer = []
    }
    for (const line of p.text.split('\n')) {
      const m = /^(#{1,4})\s+(.+)$/.exec(line)
      if (m) {
        flush()
        heading = m[2].replace(/`/g, '')
        id = m[1].length > 1 ? slug(heading) : ''
      } else buffer.push(line)
    }
    flush()
  }
  let sel = 0
  function search() {
    const q = searchInput.value.trim().toLowerCase()
    if (q.length < 2) {
      results.hidden = true
      return
    }
    const words = q.split(/\s+/)
    const hits = []
    for (const e of index) {
      const hay = (e.path + ' ' + e.heading + ' ' + e.text).toLowerCase()
      if (!words.every((w) => hay.includes(w))) continue
      const score = (e.heading.toLowerCase().includes(q) ? 10 : 0) + (e.path.toLowerCase().includes(q) ? 5 : 0)
      hits.push({ e, score })
      if (hits.length > 400) break
    }
    hits.sort((a, b) => b.score - a.score)
    const mark = (s) => {
      let out = esc(s)
      for (const w of words) out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>')
      return out
    }
    sel = 0
    results.innerHTML = hits.length
      ? hits
          .slice(0, 14)
          .map(({ e }, i) => {
            const lower = e.text.toLowerCase()
            const at = Math.max(0, lower.indexOf(words[0]) - 50)
            const snip = e.text.slice(at, at + 160).replace(/[`*|#>]/g, ' ')
            const [folder, file] = e.path.split('/')
            const g = groupOf(folder)
            return (
              '<a href="#' + e.path + (e.id ? '::' + e.id : '') + '"' + (i === 0 ? ' class="sel"' : '') + '>' +
              '<span class="r-title"><span class="pill chip c-' + (g?.colour ?? 'paper') + '" style="font-size:.7rem;padding:0 .5rem">' +
              esc(file ? folder + ' · ' + label(file) : 'Index') + '</span>' + mark(e.heading) + '</span>' +
              '<div class="r-snip">' + mark(snip) + '</div></a>'
            )
          })
          .join('')
      : '<div class="empty">Nothing found for “' + esc(q) + '”.</div>'
    results.hidden = false
  }
  searchInput.addEventListener('input', search)
  searchInput.addEventListener('focus', search)
  searchInput.addEventListener('keydown', (e) => {
    const links = [...results.querySelectorAll('a')]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % Math.max(links.length, 1)
      links.forEach((a, i) => a.classList.toggle('sel', i === sel))
      links[sel]?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && links[sel]) {
      location.hash = links[sel].getAttribute('href').slice(1)
      results.hidden = true
      searchInput.blur()
    } else if (e.key === 'Escape') {
      results.hidden = true
      searchInput.blur()
    }
  })
  results.addEventListener('click', () => (results.hidden = true))
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search')) results.hidden = true
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== searchInput && !/input|textarea/i.test(document.activeElement?.tagName ?? '')) {
      e.preventDefault()
      searchInput.focus()
    }
    if (e.key === 'Escape') {
      lightbox.hidden = true
      document.body.classList.remove('menu-open')
    }
  })

  // ------------------------------------------------------------------ self-check
  // In the browser console: await checkAllDiagrams() parses every diagram on every page.
  window.checkAllDiagrams = async () => {
    const failures = []
    let total = 0
    for (const p of pages) {
      for (const m of p.text.matchAll(/```mermaid\r?\n([\s\S]*?)```/g)) {
        total++
        try {
          mermaid.initialize(mermaidConfig(kindOf(m[1])))
          await mermaid.parse(m[1])
        } catch (err) {
          failures.push({ page: p.path, error: String(err?.message ?? err).slice(0, 300) })
        }
      }
    }
    return { pages: pages.length, diagrams: total, failures }
  }
  // Draws every page in turn and reports any diagram that fails to render (slow: minutes).
  window.renderAllPages = async () => {
    const failed = []
    let drawn = 0
    for (const p of pages) {
      history.replaceState(null, '', '#' + p.path)
      await route()
      drawn += article.querySelectorAll('.diagram-body svg').length
      for (const e of article.querySelectorAll('.diagram-error')) failed.push({ page: p.path, error: e.textContent.slice(0, 200) })
    }
    return { drawn, failed }
  }

  route()
})()
