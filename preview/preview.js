const $ = (sel) => document.querySelector(sel)

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`))
    img.src = src
  })
}

async function init() {
  const res = await fetch('/bundle/preview-bundle.json')
  if (!res.ok) throw new Error(`Failed to load preview-bundle.json (${res.status})`)
  const bundle = await res.json()

  $('#title').textContent = `${bundle.label || bundle.id} — Sprite Recompiler Preview`
  $('#subtitle').textContent = `Source ${bundle.sourceWidth}x${bundle.sourceHeight} -> Frame ${bundle.frameWidth}x${bundle.frameHeight} (${bundle.metadata.totalFrames} frames, renderer: ${bundle.metadata.renderer})`

  const badges = $('#badges')
  badges.innerHTML = [
    `<span class="badge">Anchor: [${bundle.anchor[0]}, ${bundle.anchor[1]}]</span>`,
    `<span class="badge">Parts: ${bundle.parts.length}</span>`,
    `<span class="badge">Clips: ${bundle.metadata.clips.length}</span>`,
    `<span class="badge">FlipX: ${bundle.flipX ? 'On' : 'Off'}</span>`,
  ].join('')

  const [sourceImg, partMapImg, sheetImg, ...frameImgs] = await Promise.all([
    loadImage(`/bundle/${bundle.sourceImage}`),
    loadImage(`/bundle/${bundle.partMapImage}`),
    loadImage(`/bundle/${bundle.metadata.files.sheet}`),
    ...bundle.metadata.files.frames.map((f) => loadImage(`/bundle/${f}`)),
  ])

  const partImages = {}
  await Promise.all(
    bundle.parts.map(async (p) => {
      partImages[p.id] = await loadImage(`/bundle/${p.image}`)
    }),
  )

  const state = {
    clipIndex: 0,
    localFrame: 0,
    playing: true,
    speed: 1,
    zoom: 6,
    showBounds: true,
    showPivots: true,
    showAnchor: true,
    selectedPart: null,
    elapsed: 0,
  }

  function currentClip() {
    return bundle.metadata.clips[state.clipIndex]
  }

  function drawOverlayMarkers(ctx, scale, isSourceSpace) {
    const padL = isSourceSpace ? 0 : bundle.padding.left
    const padT = isSourceSpace ? 0 : bundle.padding.top
    const width = isSourceSpace ? bundle.sourceWidth : bundle.frameWidth
    const height = isSourceSpace ? bundle.sourceHeight : bundle.frameHeight

    const mapX = (x) => {
      const shifted = x + padL
      return !isSourceSpace && bundle.flipX ? bundle.frameWidth - 1 - shifted : shifted
    }

    if (state.showBounds) {
      for (const p of bundle.parts) {
        if (!p.bounds) continue
        if (state.selectedPart && state.selectedPart !== p.id) continue
        const x0 = mapX(p.bounds.x)
        const x1 = mapX(p.bounds.x + p.bounds.w - 1)
        const left = Math.min(x0, x1) * scale
        const top = (p.bounds.y + padT) * scale
        ctx.strokeStyle = p.color
        ctx.lineWidth = 1.5
        ctx.strokeRect(left + 0.5, top + 0.5, p.bounds.w * scale - 1, p.bounds.h * scale - 1)
      }
    }

    if (state.showPivots) {
      for (const p of bundle.parts) {
        if (!p.pivot) continue
        if (state.selectedPart && state.selectedPart !== p.id) continue
        const px = (mapX(p.pivot[0]) + 0.5) * scale
        const py = (p.pivot[1] + padT + 0.5) * scale
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(px - 5, py); ctx.lineTo(px + 5, py)
        ctx.moveTo(px, py - 5); ctx.lineTo(px, py + 5)
        ctx.stroke()
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(px, py, 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    if (state.showAnchor) {
      const ax = (isSourceSpace ? bundle.anchor[0] - bundle.padding.left : bundle.anchor[0])
      const ay = (isSourceSpace ? bundle.anchor[1] - bundle.padding.top : bundle.anchor[1])
      const px = (ax + 0.5) * scale
      const py = (ay + 0.5) * scale
      ctx.strokeStyle = '#facc15'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(0, py)
      ctx.lineTo(width * scale, py)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.moveTo(px, py - 7); ctx.lineTo(px, py + 7)
      ctx.moveTo(px - 7, py); ctx.lineTo(px + 7, py)
      ctx.stroke()
    }
  }

  function renderStage() {
    const clip = currentClip()
    const globalIdx = clip.frames[state.localFrame]
    const img = frameImgs[globalIdx]
    const scale = state.zoom

    const canvas = $('#stage-canvas')
    canvas.width = bundle.frameWidth * scale
    canvas.height = bundle.frameHeight * scale
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    drawOverlayMarkers(ctx, scale, false)

    const actual = $('#actual-canvas')
    const displayScale = Math.max(1, Math.round((bundle.metadata.displayScale || 1) * 2))
    actual.width = bundle.frameWidth * displayScale
    actual.height = bundle.frameHeight * displayScale
    const actx = actual.getContext('2d')
    actx.imageSmoothingEnabled = false
    actx.clearRect(0, 0, actual.width, actual.height)
    actx.drawImage(img, 0, 0, actual.width, actual.height)

    const durationMs = clip.durationsMs[state.localFrame]
    const frameEvents = clip.events.filter((e) => e.frameIndex === state.localFrame).map((e) => e.name)
    $('#frame-counter').textContent = `${state.localFrame + 1} / ${clip.frames.length}`
    $('#frame-meta').textContent = `${clip.name} · ${durationMs}ms · loop=${clip.loop}${frameEvents.length ? ` · events=[${frameEvents.join(',')}]` : ''}`

    for (const [i, btn] of Array.from($('#timeline').querySelectorAll('button')).entries()) {
      btn.classList.toggle('active', i === state.localFrame)
    }
  }

  function renderPartPanels() {
    const srcScale = Math.max(2, Math.min(6, Math.floor(200 / Math.max(bundle.sourceWidth, bundle.sourceHeight))))

    const sc = $('#source-canvas')
    sc.width = bundle.sourceWidth * srcScale
    sc.height = bundle.sourceHeight * srcScale
    const sctx = sc.getContext('2d')
    sctx.imageSmoothingEnabled = false
    sctx.clearRect(0, 0, sc.width, sc.height)
    if (state.selectedPart && partImages[state.selectedPart]) {
      sctx.globalAlpha = 0.25
      sctx.drawImage(sourceImg, 0, 0, sc.width, sc.height)
      sctx.globalAlpha = 1
      sctx.drawImage(partImages[state.selectedPart], 0, 0, sc.width, sc.height)
    } else {
      sctx.drawImage(sourceImg, 0, 0, sc.width, sc.height)
    }
    drawOverlayMarkers(sctx, srcScale, true)

    const pc = $('#partmap-canvas')
    pc.width = bundle.sourceWidth * srcScale
    pc.height = bundle.sourceHeight * srcScale
    const pctx = pc.getContext('2d')
    pctx.imageSmoothingEnabled = false
    pctx.clearRect(0, 0, pc.width, pc.height)
    pctx.drawImage(partMapImg, 0, 0, pc.width, pc.height)
  }

  function rebuildTimeline() {
    const clip = currentClip()
    const box = $('#timeline')
    box.replaceChildren()
    clip.frames.forEach((_, idx) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = `F${idx + 1}`
      b.onclick = () => {
        state.localFrame = idx
        state.elapsed = 0
        renderStage()
      }
      box.append(b)
    })
  }

  // Build clip tabs
  const tabs = $('#clip-tabs')
  bundle.metadata.clips.forEach((clip, idx) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = `${clip.label || clip.name} (${clip.frames.length})`
    btn.classList.toggle('active', idx === 0)
    btn.onclick = () => {
      state.clipIndex = idx
      state.localFrame = 0
      state.elapsed = 0
      for (const [i, b] of Array.from(tabs.querySelectorAll('button')).entries()) {
        b.classList.toggle('active', i === idx)
      }
      rebuildTimeline()
      renderStage()
    }
    tabs.append(btn)
  })

  // Build part selector chips
  const partList = $('#part-list')
  for (const part of bundle.parts) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'part-chip'
    btn.innerHTML = `<span class="swatch" style="background:${part.color}"></span>${part.label || part.id} <span class="muted">(${part.pixelCount}px${part.filledPixelCount ? ` +${part.filledPixelCount} fill` : ''})</span>`
    btn.onclick = () => {
      state.selectedPart = state.selectedPart === part.id ? null : part.id
      for (const b of Array.from(partList.querySelectorAll('button'))) {
        b.classList.toggle('active', b === btn && state.selectedPart === part.id)
      }
      renderPartPanels()
      renderStage()
    }
    partList.append(btn)
  }
  $('#btn-clear-part').onclick = () => {
    state.selectedPart = null
    for (const b of Array.from(partList.querySelectorAll('button'))) b.classList.remove('active')
    renderPartPanels()
    renderStage()
  }

  // Sheet & GIFs
  $('#sheet-img').src = `/bundle/${bundle.metadata.files.sheet}`
  $('#sheet-meta').textContent = `${bundle.metadata.sheetWidth}x${bundle.metadata.sheetHeight} (${bundle.metadata.totalFrames} frames)`
  const gifRow = $('#gif-row')
  for (const [clipName, relPath] of Object.entries(bundle.metadata.files.gifs || {})) {
    const card = document.createElement('div')
    card.className = 'gif-card'
    card.innerHTML = `<img src="/bundle/${relPath}" alt="${clipName} gif" /><div>${clipName}.gif</div>`
    gifRow.append(card)
  }

  // Validation panel
  const v = bundle.validation
  $('#validation-badges').innerHTML = [
    `<span class="badge ${v.automatedStatus}">Automated: ${v.automatedStatus.toUpperCase()}</span>`,
    `<span class="badge warn">Visual Review: ${v.visualReviewStatus.toUpperCase()}</span>`,
  ].join('')
  $('#visual-note').textContent = (v.visualReviewNotes || []).join(' ')
  const checkList = $('#check-list')
  for (const c of v.checks) {
    const li = document.createElement('li')
    li.className = `check-item ${c.passed ? 'ok' : c.severity}`
    li.innerHTML = `<strong>[${c.code}]</strong> ${c.message}`
    checkList.append(li)
  }

  // Controls
  $('#btn-play').onclick = () => {
    state.playing = !state.playing
    $('#btn-play').textContent = state.playing ? 'Pause' : 'Play'
  }
  $('#btn-prev').onclick = () => {
    const len = currentClip().frames.length
    state.localFrame = (state.localFrame - 1 + len) % len
    state.elapsed = 0
    renderStage()
  }
  $('#btn-next').onclick = () => {
    const len = currentClip().frames.length
    state.localFrame = (state.localFrame + 1) % len
    state.elapsed = 0
    renderStage()
  }
  $('#speed-select').onchange = (e) => { state.speed = Number(e.target.value) }
  $('#zoom-select').onchange = (e) => { state.zoom = Number(e.target.value); renderStage() }
  $('#chk-bounds').onchange = (e) => { state.showBounds = e.target.checked; renderStage(); renderPartPanels() }
  $('#chk-pivots').onchange = (e) => { state.showPivots = e.target.checked; renderStage(); renderPartPanels() }
  $('#chk-anchor').onchange = (e) => { state.showAnchor = e.target.checked; renderStage(); renderPartPanels() }

  rebuildTimeline()
  renderPartPanels()
  renderStage()

  let lastTs = performance.now()
  function tick(now) {
    const dt = (now - lastTs) * state.speed
    lastTs = now
    if (state.playing) {
      const clip = currentClip()
      const duration = clip.durationsMs[state.localFrame] || 150
      state.elapsed += dt
      if (state.elapsed >= duration) {
        state.elapsed -= duration
        if (state.localFrame + 1 < clip.frames.length) {
          state.localFrame++
        } else if (clip.loop) {
          state.localFrame = 0
        }
        renderStage()
      }
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

init().catch((err) => {
  $('#subtitle').textContent = `Error: ${err.message}`
})
