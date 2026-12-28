// A device may authorize one exact catalog recording and one destination.
// Never dispatch raw HTTP commands or arbitrary playlist removals from the server.
const base = '/v1/me/library/playlists'
const ids = tracks => tracks.map(t=>[t.type,t.id,String(t.catalog || '')])
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms))
export async function transfer({app,reader,plan:p,action:a,storage,save,wait=sleep,active=()=>true,localUndo=false}) {
  let stage='authorization', attempted=false, http, state
  const requireMatch = ok=>{if(!ok) throw Error(stage)}
  const valid=()=>active() && p && (p.expires>Date.now() ||
    (localUndo && a.kind==='remove' && a.playlist===p.destination))
  try {
    requireMatch(valid() && /^MusicSync QA [A-F0-9]{6}$/.test(p.name) &&
      /^p\.[a-zA-Z0-9]+$/.test(p.destination) && /^\d+$/.test(p.catalog))
    const key='ir.headbangers.musicsync.transfer.'+(p.requestId||p.name)
    state=JSON.parse(storage.getItem(key)||'null') || {plan:p}
    requireMatch(same(state.plan,p))
    function persist(part) {
      Object.assign(state,part)
      storage.setItem(key,JSON.stringify(state))
    }
    async function send(fn) {
      requireMatch(valid())
      attempted=true
      try {
        const r=await fn()
        http=Number(r?.status || r?.response?.status)||undefined
      } catch(e) { http=Number(e?.status||e?.response?.status)||undefined }
    }
    async function observe(read,test) {
      for(const ms of [1000,2000,4000,8000,12000,16000,23000,25000]) {
        await wait(ms)
        requireMatch(active())
        let data
        try { data=await read() } catch {continue}
        if(test(data)) return data
      }
      throw Error(stage)
    }
    const matches=t=>String(t.catalog)===p.catalog && t.artist===p.artist && t.name===p.title && t.album===p.album
    const check=async(id,name)=>{
      const list=(await reader.playlists()).find(l=>l.id===id)
      requireMatch(list?.canEdit && list.name===name)
      const tracks=await reader.tracks(id)
      requireMatch(list.count==null || tracks.length===list.count)
      return tracks
    }
    const done=result=>({status:'done',result:{...result,http}})
    const add=async(id,before)=>{
      stage='verify addition'
      await send(()=>app.musicKitStore.addToPlaylist(id,[{id:p.catalog,type:'songs'}]))
      const after=await observe(()=>reader.tracks(id),list=>{
        if(same(ids(list),ids(before)))return false
        requireMatch(list.length===before.length+1 && same(ids(list.slice(0,-1)),ids(before)) &&
          matches(list.at(-1)) && list.at(-1).type==='library-songs' &&
          !before.some(t=>t.id===list.at(-1).id))
        return true
      })
      return after
    }
    async function undo(id,label,after) {
      stage='check undo'
      const current=await check(id,label)
      const last=current.at(-1)
      requireMatch(same(ids(current),after) && last?.type==='library-songs' && matches(last) &&
        current.filter(t=>t.id===last.id || String(t.catalog)===p.catalog).length===1)
      stage='verify undo'
      await send(()=>app.v3(base+'/'+id+'/tracks',{'ids[library-songs]':last.id,mode:'all'},
        {fetchOptions:{method:'DELETE'},paramsInURL:true}))
      await observe(()=>reader.tracks(id),list=>same(ids(list),after.slice(0,-1)))
      requireMatch(same(ids(await check(id,label)),after.slice(0,-1)))
    }
    if(a.kind==='tracks' && [p.destination,state.qa].includes(a.playlist) && a.playlist) {
      const list=await check(a.playlist,a.playlist===p.destination?p.label:p.name)
      return done({count:list.length,matched:list.filter(matches),qa:state.qa,tested:!!state.tested,added:!!state.after,undone:!!state.undone})
    }
    if(a.kind==='create') {
      requireMatch(a.name===p.name && !state.started && !a.tracks?.length && !a.parentId)
      let id=p.fixture
      if(id) {
        requireMatch(/^p\.[a-zA-Z0-9]+$/.test(id) && id!==p.destination && (await check(id,p.name)).length===0)
        await save({plan:p,before:[]})
        persist({started:true})
      } else {
        stage='new test playlist'
        const lists=await reader.playlists()
        requireMatch(!lists.some(l=>l.name===p.name))
        await save({plan:p,existing:lists.map(l=>l.id)})
        persist({started:true})
        await send(()=>app.v3(base,{}, {fetchOptions:{method:'POST',body:JSON.stringify({attributes:{name:p.name}})}}))
        const fresh=await observe(()=>reader.playlists(),ls=>ls.some(l=>l.name===p.name))
        const found=fresh.filter(l=>l.name===p.name)
        id=found[0].id
        requireMatch(found.length===1 && /^p\.[a-zA-Z0-9]+$/.test(id) && id!==p.destination && !lists.some(l=>l.id===id))
      }
      persist({qa:id})
      stage='empty test playlist'
      requireMatch(!(await check(id,p.name)).length)
      const after=ids(await add(id,[]))
      persist({testAfter:after})
      await undo(id,p.name,after)
      persist({tested:true})
      return done({qa:id,added:after[0],undone:true,count:0})
    }
    // A delayed catalog import can surface only after the original job times out.
    // Reconcile the exact one-track fixture without repeating the addition.
    if(a.kind==='remove' && state.qa && a.playlist===state.qa){
      requireMatch(!state.tested && !state.testUndoStarted && !state.testAfter && !a.indices)
      const current=await check(state.qa,p.name)
      requireMatch(current.length===1 && matches(current[0]) && same(a.ids,[current[0].id]) && same(a.expectedIds,a.ids))
      const after=ids(current)
      await save({plan:p,before:after})
      persist({testAfter:after,testUndoStarted:true})
      await undo(state.qa,p.name,after)
      persist({tested:true})
      return done({qa:state.qa,added:after[0],undone:true,count:0})
    }
    requireMatch(state.tested && a.playlist===p.destination)
    if(a.kind==='add'){
      requireMatch(!state.applied && a.tracks?.length===1 && a.tracks[0].id===p.catalog && a.tracks[0].type==='songs')
      stage='verify destination'
      const before=await check(p.destination,p.label)
      requireMatch(!before.some(t=>String(t.catalog)===p.catalog || (t.artist===p.artist && t.name===p.title)))
      if(p.preview) requireMatch(same(ids(before),p.preview))
      await save({plan:p,before:ids(before)})
      requireMatch(same(ids(before),ids(await check(p.destination,p.label))))
      persist({applied:true})
      const after=ids(await add(p.destination,before))
      persist({after})
      return done({added:after.at(-1),count:after.length})
    }
    requireMatch(a.kind==='remove' && state.after && !state.undoStarted &&
      same(a.expectedIds,state.after.map(row=>row[1])) && same(a.ids,[state.after.at(-1)[1]]) && !a.indices)
    await save({plan:p,before:state.after})
    persist({undoStarted:true})
    await undo(p.destination,p.label,state.after)
    persist({undone:true})
    return done({undone:true})
  } catch {
    return {status:attempted?'unknown':'failed',result:{stage,http,qa:state?.qa,testAdded:state?.testAfter?.[0],retry:false}}
  }
}
