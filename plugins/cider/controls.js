import {transfer} from './transfer.js'

export function controls({$,host,reader,status,refresh}) {
  const prefix='ir.headbangers.musicsync.transfer.'
  const fixtureKey='ir.headbangers.musicsync.fixture'
  let pending,busy=false
  const get=key=>JSON.parse(localStorage.getItem(key)||'null')
  function receipts(){
    const select=$('receipts')
    select.replaceChildren()
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i)
      if(!key?.startsWith(prefix))continue
      try{
        const s=get(key)
        if(s?.tested && s.qa && !get(fixtureKey))
          localStorage.setItem(fixtureKey,JSON.stringify({id:s.qa,name:s.plan.name}))
        if(s?.after && !s.undoStarted)
          select.add(new Option(s.plan.artist+' · '+s.plan.title+' → '+s.plan.label,key))
      }catch{}
    }
    $('history').hidden=!select.length
  }
  const invalidate=()=>{pending=null;$('apply').hidden=true}
  function prepare(track,dst,tracks){
    if(!track.catalog || !track.album || !track.artist || busy)return
    const fixture=get(fixtureKey)
    const requestId=crypto.randomUUID()
    pending={requestId,expires:Date.now()+900000,name:fixture?.name||'MusicSync QA '+requestId.slice(0,6).toUpperCase(),
      fixture:fixture?.id||null,artist:track.artist,title:track.name,album:track.album,catalog:String(track.catalog),
      destination:dst.id,label:dst.name,preview:tracks.map(t=>[t.type,t.id,String(t.catalog||'')])}
    $('apply').textContent=(fixture?'Test in ':'Create ')+pending.name+', test Undo, then copy to '+dst.name
    $('apply').hidden=false
  }
  async function execute(plan,undo){
    if(busy)return
    busy=true
    invalidate()
    $('inputs').inert=true
    $('history').inert=true
    $('reload').disabled=true
    const run=action=>transfer({plan,action,reader,storage:localStorage,app:window.CiderApp,
      active:()=>host.isConnected,localUndo:!!undo,
      save:async data=>localStorage.setItem('ir.headbangers.musicsync.before.'+plan.requestId,JSON.stringify(data))})
    try{
      let result
      if(undo){
        status('Checking the complete playlist before Undo…')
        result=await run({kind:'remove',playlist:plan.destination,expectedIds:undo.map(t=>t[1]),ids:[undo.at(-1)[1]]})
      }else{
        status('Checking add and Undo in '+plan.name+'…')
        result=await run({kind:'create',name:plan.name})
        if(result.status==='done' && result.result.undone){
          localStorage.setItem(fixtureKey,JSON.stringify({id:result.result.qa,name:plan.name}))
          status('Undo test passed. Checking and copying to '+plan.label+'…')
          result=await run({kind:'add',playlist:plan.destination,tracks:[{type:'songs',id:plan.catalog}]})
        }
      }
      await refresh()
      status(result.status==='done'?(undo?'Undo verified · ':'Copy verified · ')+plan.title+' · '+plan.label:
        'Stopped at '+result.result.stage+'. Check Cider before trying again.')
    }catch{status('Could not verify the result. Check Cider before trying again.')}
    finally{
      busy=false
      $('inputs').inert=false
      $('history').inert=false
      $('reload').disabled=false
      receipts()
    }
  }
  $('apply').onclick=e=>{if(e.isTrusted && pending)void execute(pending)}
  $('undo').onclick=e=>{
    if(!e.isTrusted)return
    const receipt=get($('receipts').value)
    if(receipt?.after && !receipt.undoStarted)void execute(receipt.plan,receipt.after)
  }
  receipts()
  return {prepare,invalidate}
}
