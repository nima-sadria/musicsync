import {test} from 'node:test'
import assert from 'node:assert/strict'
import {transfer} from '../plugins/cider/transfer.js'
function fixture(block=false) {
  const plan={name:'MusicSync QA 123456',destination:'p.dst',label:'Metal',catalog:'123',artist:'A',title:'B',album:'C',expires:Date.now()+60000}
  const playlists=[{id:'p.dst',name:'Metal',canEdit:true}]
  const tracks={'p.dst':[{id:'i.old',type:'library-songs'}],'p.qa':[]}
  const db=new Map()
  const reader={playlists:async()=>[...playlists],tracks:async id=>[...tracks[id]]}
  const app={musicKitStore:{addToPlaylist:async id=>tracks[id].push({type:'library-songs',id:'i.new',catalog:'123',artist:'A',name:'B',album:'C'})},
    v3:async(path,args,opts)=>{
      if(opts.fetchOptions.method==='POST')playlists.push({id:'p.qa',name:plan.name,canEdit:true})
      else if(!block && args['ids[library-songs]']==='i.new')tracks[path.split('/').at(-2)].pop()
    }}
  const run=action=>transfer({plan,reader,app,action,storage:{getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v)},wait:async()=>{},save:async()=>{}})
  return {tracks,run,plan,playlists,qa:{kind:'create',name:plan.name},add:{kind:'add',playlist:'p.dst',tracks:[{id:'123',type:'songs'}]},undo:{kind:'remove',playlist:'p.dst',expectedIds:['i.old','i.new'],ids:['i.new']}}
}
test('verified test required, single copy, guarded undo',async()=>{
  const {run,qa,add,undo,tracks}=fixture()
  assert.equal((await run(add)).status,'failed')
  assert.equal((await run(qa)).result.undone,true)
  assert.equal((await run(add)).status,'done')
  assert.equal((await run(add)).status,'failed')
  assert.equal((await run(undo)).result.undone,true)
  assert.deepEqual(tracks['p.dst'].map(t=>t.id),['i.old'])
})
test('ignored DELETE prevents personal write',async()=>{
  const {run,qa,add,tracks}=fixture(true)
  assert.equal((await run(qa)).status,'unknown')
  assert.equal((await run(add)).status,'failed')
  assert.equal(tracks['p.dst'].length,1)
})
test('different recording and stale undo refused',async()=>{
  const {run,qa,add,tracks,undo}=fixture()
  await run(qa)
  assert.equal((await run({...add,tracks:[{id:'456',type:'songs'}]})).status,'failed')
  await run(add)
  tracks['p.dst'].push(tracks['p.dst'][1])
  assert.equal((await run(undo)).status,'failed')
  assert.equal(tracks['p.dst'].length,3)
})

test('reuse an empty fixture, refuse changes since preview',async()=>{
  const {run,qa,plan,tracks,add,playlists}=fixture()
  playlists.push({id:'p.qa',name:plan.name,canEdit:true})
  plan.fixture='p.qa'
  plan.preview=[['library-songs','i.old','']]
  assert.equal((await run(qa)).result.undone,true)
  assert.equal(playlists.length,2)
  tracks['p.dst'].push({type:'library-songs',id:'i.other'})
  assert.equal((await run(add)).status,'failed')
  assert.equal(tracks['p.dst'].length,2)
})
test('test playlist with unrelated content cannot be used',async()=>{
  const {run,qa,plan,tracks,playlists}=fixture()
  playlists.push({id:'p.qa',name:plan.name,canEdit:true})
  plan.fixture='p.qa'
  tracks['p.qa'].push({type:'library-songs',id:'i.unrelated'})
  assert.equal((await run(qa)).status,'failed')
  assert.equal(tracks['p.qa'].length,1)
})
