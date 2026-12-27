import { ciderReader, preview } from './library.js'

const identifier = 'ir.headbangers.musicsync'
const rootId = 'musicsync-cider'
function setup() {
  if (document.getElementById(rootId)) return
  const host = document.createElement('div')
  host.id = rootId
  const ui = host.attachShadow({mode:'open'})
  ui.innerHTML = `
  <style>
  :host{font:14px/1.45 system-ui;color:#f8f8fa;color-scheme:dark}
  *{box-sizing:border-box}button,select,input{font:inherit;color:inherit;border-radius:9px;padding:9px 12px;background:#303038;border:1px solid #494951;min-width:0}
  button{cursor:pointer;font-weight:600}button:hover{filter:brightness(1.15)}button:disabled{opacity:.55;cursor:default}
  #open{position:fixed;right:20px;bottom:105px;z-index:100000;background:#22222a;box-shadow:0 3px 18px #0004;border-radius:24px;color:#fff}
  #open b,small{color:#ff7189}dialog{width:min(720px,95vw);max-height:88vh;overflow:auto;background:#19191e;color:#fff;border:1px solid #45454e;border-radius:20px;padding:22px;box-shadow:0 25px 80px #0007}
  dialog::backdrop{background:#0008}header,.tools{display:flex;align-items:center;gap:10px}
  strong{font-size:22px}small{margin-right:auto;font-size:12px}.tools>*{flex:1}
  p{color:#bcbcc8;margin:10px 0}#songs{height:32vh;overflow:auto;border-block:1px solid #393940;margin:10px 0}
  #songs button{display:block;background:none;border:0;text-align:left;width:100%;font-weight:400;overflow-wrap:anywhere}
  #songs button:hover{background:#303038}#songs button[aria-pressed=true]{background:#562338}
  span{display:block;color:#bcbcc8;font-size:12px}#preview{background:#d9254a;border:0;flex:0 0 auto}
  output{display:block;margin-top:12px;color:#ffb0be;overflow-wrap:anywhere}
  </style>
  <button id="open"><b>♫</b> MusicSync</button>
  <dialog aria-label="MusicSync"><header><strong>MusicSync</strong><small>LIBRARY BRIDGE</small>
  <button id="reload">Refresh</button><button id="close" aria-label="Close">×</button></header>
  <details><summary>Connect to MusicSync</summary>
  <input aria-label="MusicSync HTTPS origin" type="url" id="origin" placeholder="https://music.example.org">
  <input aria-label="One-time pairing code" type="password" id="pairCode" autocomplete="off" placeholder="One-time pairing code">
  <button id="pair">Connect</button><button id="stop">Disconnect</button>
  <p id="bridge" role="status">Only editable playlist metadata is shared. No Apple credentials.</p></details>
  <p id="stats" role="status"></p>
  <div class="tools"><select id="source" aria-label="Source playlist"></select>
  <input id="query" placeholder="Find a song or artist" type="search" aria-label="Search tracks"></div>
  <p id="count"></p><div id="songs"></div>
  <div class="tools"><select id="target" aria-label="Copy to"></select><button id="preview">Preview copy</button></div>
  <output id="result"></output></dialog>`
  document.body.append(host)
  const $ = id => ui.getElementById(id)
  const dialog = ui.querySelector('dialog')
  const reader = ciderReader(window)
  let session
  const note = text => { $('bridge').textContent = text }
  function serverOrigin(raw) {
    const url = new URL(raw)
    if(url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('Expected HTTPS origin')
    return url.origin
  }
  async function post(path, body, current) {
    const {token,origin}=current
    const response = await fetch(origin+'/cider-agent/'+path,{
      method:'POST',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(60000),
      headers:{'Content-Type':'application/json',...(token && {Authorization:'Bearer '+token})},
      body:JSON.stringify(body)})
    if(!response.ok) throw Error(String(response.status))
    return path.startsWith('jobs/') ? null : response.json()
  }
  const savedKey = identifier + '.pairedServer'
  function stop(forget = true){
    if(forget)try{localStorage.removeItem(savedKey)}catch{}
    clearTimeout(session?.timer)
    session = undefined
    $('origin').disabled=false
    $('pair').disabled=false
    note('Disconnected')
  }
  host.addEventListener('shutdown',()=>stop(false))
  async function poll(current){
    try {
      const task = await post('next',{},current)
      if(current!==session) return
      if(task){
        let reply={status:'failed',result:{error:'Sync only. Check Cider sign-in and refresh.'}}
        if(task.action.kind==='info'){
          const app=window.CiderApp
          const methods=o=>Object.keys(o||{}).filter(k=>/playlist|track/i.test(k)&&typeof o[k]==='function')
          reply={status:'done',result:{version:'0.3.0',store:methods(app?.musicKitStore),app:methods(app),music:typeof window.MusicKit?.getInstance?.()?.api?.music==='function'}}
        }
        if(task.action.kind==='sync'){
          note('Reading playlists…')
          try {reply={status:'done',result:await reader.snapshot()}} catch {}
        }
        if(current!==session) return
        await post('jobs/'+encodeURIComponent(task.id)+'/result',reply,current)
        note('Last request · '+reply.status)
      }
    } catch(e) {
      if(current!==session) return
      if(e.message==='401') return stop()
      note('Connection interrupted. Retrying…')
    }
    if(current===session) current.timer=setTimeout(()=>poll(current),5000)
  }
  $('stop').onclick=()=>stop()
  $('pair').onclick=async()=>{
    const current=session={}
    $('pair').disabled=true
    const code=$('pairCode').value.trim()
    $('pairCode').value=''
    try{
      current.origin=serverOrigin($('origin').value.trim())
      $('origin').disabled=true
      const paired=await post('pair',{code,label:'Cider · MusicSync'},current)
      if(current!==session)return
      current.token=paired.token
      try{localStorage.setItem(savedKey,current);note('Connected on this device. Disconnect to forget this connection.')}catch{note('Connected for this session.')}
      void poll(current)
    }catch{if(current===session){stop();note('Could not connect. Check network and pairing code.')}}
  }
  try {
    const stored=JSON.parse(localStorage.getItem(savedKey) || 'null')
    if(stored?.token){
      session={token:stored.token,origin:serverOrigin(stored.origin)}
      $('origin').value=session.origin
      $('origin').disabled=true
      $('pair').disabled=true
      note('Connected on this device. Disconnect to forget this connection.')
      void poll(session)
    }
  }catch{}
  // Device setup
  let lists = [], songs = [], selected, revision = 0
  const status = msg => { $('result').textContent = msg }
  function invalidate() {
    revision++
    status('The original playlist stays unchanged. No changes will be sent.')
    $('preview').disabled = !selected || !$('target').value
    return revision
  }
  function choices(field, items, title) {
    const select = $(field)
    select.replaceChildren(new Option(title,''))
    for (const p of items) select.add(new Option(p.name + (p.count == null ? '' : ' · '+p.count),p.id))
  }
  function render() {
    const q = $('query').value.trim().toLowerCase()
    $('songs').replaceChildren()
    songs.forEach((t,i) => {
      if (q && ![t.name,t.artist,t.album].join(' ').toLowerCase().includes(q)) return
      const row = document.createElement('button')
      row.textContent = (i+1)+'  '+t.name
      row.setAttribute('aria-pressed',String(selected === t))
      const by = document.createElement('span')
      by.textContent = [t.artist,t.album].filter(Boolean).join(' · ')
      row.append(by)
      row.onclick = () => {
        ui.querySelector('#songs [aria-pressed=true]')?.setAttribute('aria-pressed','false')
        row.setAttribute('aria-pressed','true')
        selected = t
        invalidate()
      }
      $('songs').append(row)
    })
    $('count').textContent = $('songs').childElementCount+' of '+songs.length+' tracks'
  }
  async function loadTracks() {
    const id = $('source').value
    choices('target',lists.filter(p=>p.canEdit && p.id!==id),'Copy to…')
    selected = null
    songs = []
    $('query').value = ''
    render()
    const rev = invalidate()
    $('target').disabled = true
    if (!id) return
    $('count').textContent = 'Reading tracks…'
    try {
      const items = await reader.tracks(id)
      if (rev !== revision) return
      songs = items
      render()
      $('target').disabled = false
    } catch {
      if (rev === revision) $('count').textContent = 'Could not read all tracks. Refresh to retry.'
    }
  }
  async function refresh() {
    const last = $('source').value
    lists = []
    choices('source',[],'Loading playlists…')
    loadTracks()
    const rev = revision
    $('stats').textContent = 'Reading from Cider…'
    try {
      const items = await reader.playlists()
      if (rev !== revision) return
      lists = items
      const writer = typeof window.CiderApp?.musicKitStore?.addToPlaylist === 'function'
      $('stats').textContent = lists.length+' playlists · '+lists.filter(p=>p.canEdit).length+' editable · Cider add function '+(writer?'detected':'unavailable')
      choices('source',lists,'Choose playlist…')
      $('source').value = lists.find(p=>p.id === last)?.id || lists.find(p=>p.canEdit)?.id || lists[0]?.id || ''
      await loadTracks()
    } catch (e) {
      if (rev === revision) $('stats').textContent = 'Cannot read library. Check Cider sign-in and refresh. '+(e?.status || e?.response?.status || '')
    }
  }
  $('open').onclick = () => {dialog.showModal(); if (!lists.length) refresh()}
  $('close').onclick = () => dialog.close()
  $('reload').onclick = refresh
  $('source').onchange = loadTracks
  $('target').onchange = invalidate
  $('query').oninput = () => {if (selected) {selected = null; invalidate()} render()}
  $('preview').onclick = async () => {
    const rev = invalidate()
    const src = lists.find(p=>p.id === $('source').value)
    const dst = lists.find(p=>p.id === $('target').value)
    if (!selected || !dst) return
    status('Checking destination…')
    try {
      const tracks = await reader.tracks(dst.id)
      if (rev !== revision) return
      const copy = preview(src,selected,dst,tracks)
      status('Preview · '+selected.name+' → '+dst.name+' · '+tracks.length+' → '+copy.position+' tracks. '+src.name+' stays unchanged.')
    } catch(e) {
      if (rev === revision) status(e?.message?.startsWith('This recording') || e?.message?.startsWith('Select an existing') ? e.message : 'Cannot verify destination. Refresh to retry.')
    }
  }
  dialog.addEventListener('keydown',e=>e.stopPropagation())
}
export default { identifier, name:'MusicSync', version:'0.3.0', ce_prefix:'musicsync',
  pluginKitVersion:'4.0.0', CustomElements:{}, setup,
  teardown(){const host=document.getElementById(rootId);host?.dispatchEvent(new Event('shutdown'));host?.remove()} }
