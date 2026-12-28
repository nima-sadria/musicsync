import { controls } from './controls.js'
import { transfer } from './transfer.js'
const plan = typeof __TRANSFER_PLAN__ === 'undefined' ? null : __TRANSFER_PLAN__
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
  :host{font:15px/1.45 Urbanist,"Segoe UI",sans-serif;color-scheme:light dark;
    --ink:#0b1f33;--muted:#465f74;--accent:#245a91;--pane:#f6fcff;--bg:#eaf6fa;--glow:#bfe3ee;
    --glass:#ffffffad;--edge:#ffffffb0;--line:#20547b29;--pick:#3474ad22;--focus:#245a91}
  @media(prefers-color-scheme:dark){
    :host{--ink:#f2fbff;--muted:#b4cbdf;--accent:#a6dafa;--pane:#102b43;--bg:#0b1f33;--glow:#1a4566;
      --glass:#102c46bf;--edge:#aadeff21;--line:#c2ebff33;--pick:#89caff30;--focus:#a6dafa}
  }
  *{box-sizing:border-box}
  [hidden]{display:none!important}
  button,select,input{font:inherit;color:var(--ink);border-radius:11px;padding:9px 13px;background:var(--glass);border:1px solid var(--line);min-width:0}
  option{color:var(--ink);background:var(--pane)}
  button,summary{cursor:pointer;font-weight:600}
  button:hover,summary:hover{background:var(--pick)}
  button:disabled{opacity:.55;cursor:default}
  :focus-visible{outline:2px solid var(--focus);outline-offset:2px}
  #open{position:fixed;right:20px;bottom:105px;z-index:100000;background:var(--pane);box-shadow:0 4px 18px #04112133;border-radius:24px}
  #open b,small,summary{color:var(--accent)}
  dialog{width:min(720px,95vw);max-height:88vh;overflow:auto;color:var(--ink);border:1px solid var(--edge);
    background:radial-gradient(ellipse at 95% 95%,var(--glow),transparent 65%),linear-gradient(155deg,var(--pane),var(--bg) 70%);
    border-radius:22px;padding:22px;box-shadow:0 22px 56px #04112144}
  dialog::backdrop{background:#04112166;backdrop-filter:blur(5px)}
  header,.tools,summary{display:flex;align-items:center;gap:10px}
  strong{font-size:23px;letter-spacing:-.6px;margin-right:auto}
  #close{font-size:22px;line-height:1;border-radius:50%;width:40px;padding:8px}
  .tools>*{flex:1}
  details{margin:16px 0;background:var(--glass);border:1px solid var(--edge);border-radius:16px;box-shadow:0 12px 28px -14px #22587f38}
  summary{padding:13px 16px;border-radius:15px;list-style:none}
  summary::-webkit-details-marker{display:none}
  summary:before{content:"";width:15px;height:15px;border-radius:50%;border:2px solid currentColor;background:radial-gradient(circle,currentColor 2px,transparent 3px)}
  summary:after{content:"";width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}
  details[open] summary:after{transform:rotate(225deg)}
  small{margin-left:auto;font-weight:500}
  form{padding:0 16px 14px}
  label{display:block;font-weight:600;font-size:14px;margin:6px 0 12px}
  label input{display:block;width:100%;margin-top:5px;font-weight:400;background:var(--pane)}
  input:disabled{opacity:1;background:transparent;color:var(--ink)}
  p,span{color:var(--muted)}
  p{margin:10px 0;font-size:14px}
  #songs{height:30vh;overflow:auto;border-block:1px solid var(--line);margin:10px 0}
  #songs button{display:block;background:none;border:0;text-align:left;width:100%;font-weight:400;overflow-wrap:anywhere}
  #songs button:hover,#songs button[aria-pressed=true]{background:var(--pick)}
  span{display:block;font-size:13px}
  #preview,#pair,#apply{background:#305f98;border:0;color:white;flex:none}
  #preview:hover,#pair:hover,#apply:hover{background:#214e81}
  #apply,#history{margin-top:10px}
  output{display:block;margin-top:12px;color:var(--accent);overflow-wrap:anywhere}
  @media(max-width:520px){dialog{padding:12px}.tools{align-items:stretch;flex-direction:column}summary{flex-wrap:wrap;padding:11px}strong{font-size:19px}}
  </style>
  <button id="open"><b>♫</b> MusicSync</button>
  <dialog aria-label="MusicSync"><header><strong>MusicSync</strong>
  <button id="reload">Refresh</button><button id="close" aria-label="Close">×</button></header>
  <details id="settings" open><summary>Connection settings <small id="connection">Not paired</small></summary>
  <form id="connect">
  <label>MusicSync server<input type="url" id="origin" placeholder="https://music.example.org" required></label>
  <div id="login">
  <p>Open Curator in MusicSync and generate a pairing code under Cider connection.</p>
  <label>One-time pairing code<input type="password" id="pairCode" autocomplete="off" required></label>
  <button type="submit" id="pair">Connect</button></div>
  <button type="button" id="stop" hidden>Disconnect</button>
  <p id="bridge" role="status">MusicSync reads editable playlists. Your Apple credentials stay in Cider.</p></form></details>
  <p id="stats" role="status"></p>
  <div id="inputs"><div class="tools"><select id="source" aria-label="Source playlist"></select>
  <input id="query" placeholder="Find a song or artist" type="search" aria-label="Search tracks"></div>
  <p id="count"></p><div id="songs"></div>
  <div class="tools"><select id="target" aria-label="Copy to"></select><button id="preview">Preview copy</button></div>
  <button id="apply" hidden></button></div>
  <div id="history" hidden><div class="tools"><select id="receipts" aria-label="Verified copies"></select><button id="undo">Undo copy</button></div></div>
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
  function connection(paired,collapse=false){
    $('login').hidden=paired
    $('stop').hidden=!paired
    $('pairCode').disabled=paired
    $('origin').disabled=paired
    $('pair').disabled=paired
    $('connection').textContent=paired?'Paired':'Not paired'
    if(!paired || collapse)$('settings').open=!paired
  }
  function stop(forget = true){
    if(forget)try{localStorage.removeItem(savedKey)}catch{}
    clearTimeout(session?.timer)
    session = undefined
    connection(false)
    note('Disconnected')
  }
  host.addEventListener('shutdown',()=>stop(false))
  async function poll(current){
    try {
      const task = await post('next',{},current)
      if(current!==session) return
      if($('connection').textContent==='Retrying')note('Connection restored.')
      $('connection').textContent='Connected'
      if(task){
        let reply={status:'failed',result:{error:'Sync only. Check Cider sign-in and refresh.'}}
        if(plan && current.origin===plan.origin && ['create','tracks','add','remove'].includes(task.action.kind)){
          reply=await transfer({app:window.CiderApp,reader,plan,action:task.action,storage:localStorage,
            active:()=>current===session,save:data=>post('jobs/'+encodeURIComponent(task.id)+'/preimage',data,current)})
        }
        if(task.action.kind==='info'){
          const app=window.CiderApp
          const methods=o=>Object.keys(o||{}).filter(k=>/playlist|track/i.test(k)&&typeof o[k]==='function')
          reply={status:'done',result:{version:'0.4.2',authorized:!!plan && plan.expires>Date.now(),playlists:Object.getOwnPropertyNames(app?.CiderPlaylists?.prototype||app?.CiderPlaylists||{}),store:methods(app?.musicKitStore),app:methods(app),music:typeof window.MusicKit?.getInstance?.()?.api?.music==='function'}}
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
      $('connection').textContent='Retrying'
      note('Connection interrupted. Retrying…')
    }
    if(current===session) current.timer=setTimeout(()=>poll(current),5000)
  }
  $('stop').onclick=()=>stop()
  $('connect').onsubmit=async event=>{
    event.preventDefault()
    if(session)return
    note('Connecting…')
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
      connection(true)
      try{localStorage.setItem(savedKey,JSON.stringify({token:current.token,origin:current.origin}));note('Connected on this device. Disconnect to forget this connection.')}catch{note('Connected for this session.')}
      void poll(current)
    }catch{if(current===session){stop();note('Could not connect. Check network and pairing code.')}}
  }
  try {
    if(typeof __LEGACY_HOME__ !== 'undefined' && !localStorage.getItem(savedKey)){
      const token=localStorage.getItem(identifier+'.device')
      if(token){
        localStorage.setItem(savedKey,JSON.stringify({origin:__LEGACY_HOME__,token}))
        localStorage.removeItem(identifier+'.device')
      }
    }
    const stored=JSON.parse(localStorage.getItem(savedKey) || 'null')
    if(stored?.token){
      session={token:stored.token,origin:serverOrigin(stored.origin)}
      $('origin').value=session.origin
      connection(true,true)
      note('Connected on this device. Disconnect to forget this connection.')
      void poll(session)
    }
  }catch{}
  // Device setup
  let lists = [], songs = [], selected, revision = 0
  const status = msg => { $('result').textContent = msg }
  const actions=controls({$,host,reader,status,refresh})
  function invalidate() {
    actions.invalidate()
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
      actions.prepare(selected,dst,tracks)
      status('Preview · '+selected.name+' → '+dst.name+' · '+tracks.length+' → '+copy.position+' tracks. '+src.name+' stays unchanged.')
    } catch(e) {
      if (rev === revision) status(e?.message?.startsWith('This recording') || e?.message?.startsWith('Select an existing') ? e.message : 'Cannot verify destination. Refresh to retry.')
    }
  }
  dialog.addEventListener('keydown',e=>e.stopPropagation())
}
export default { identifier, name:'MusicSync', version:'0.4.2', ce_prefix:'musicsync',
  pluginKitVersion:'4.0.0', CustomElements:{}, setup,
  teardown(){const host=document.getElementById(rootId);host?.dispatchEvent(new Event('shutdown'));host?.remove()} }
