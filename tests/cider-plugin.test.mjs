import test from 'node:test'
import assert from 'node:assert/strict'
import { ciderReader, preview, readPages } from '../plugins/cider/library.js'
import { applyCopy,undoCopy } from '../plugins/cider/edit.js'

const src = {id:'p.source', canEdit:true}
const dst = {id:'p.destination', canEdit:true}
const song = {id:'i.one', type:'library-songs', catalog:'123'}
const other = {id:'i.two',type:'library-songs',catalog:'456'}
const plan = preview(src,song,dst,[other])
const approve = JSON.stringify(plan)
test('undo removes only the verified append and refuses subsequent edits',async()=>{
  const {reader,store,db}=fixture()
  const receipt={...await applyCopy(reader,store,plan,approve),plan,approved:approve}
  const removeAt=async(to,index)=>db.get(to).splice(index,1)
  db.get(dst.id).push(other)
  await assert.rejects(undoCopy(reader,removeAt,receipt),/changed/)
  db.get(dst.id).pop()
  assert.equal((await undoCopy(reader,removeAt,receipt)).status,'undone')
  assert.deepEqual(db.get(src.id),[song])
  assert.deepEqual(db.get(dst.id),[other])
  await assert.rejects(undoCopy(reader,removeAt,receipt))
})
test('sync snapshots exclude read-only lists, retain track order and dedupe song index',async()=>{
  const reader=ciderReader({CiderApp:{v3:async path=>{
    if(path.endsWith('/playlists'))return {data:[{id:'p.a',attributes:{canEdit:true}},{id:'p.b'}]}
    assert.ok(path.endsWith('/p.a/tracks'))
    return {data:[other,song,other]}
  }}})
  const s=await reader.snapshot()
  assert.equal(s.playlists.length,1)
  assert.deepEqual(s.playlists[0].tracks.map(t=>t.id),[other.id,song.id,other.id])
  assert.equal(s.songs.length,2)
})
function fixture(){
  const calls = []
  const lists = [{...src},{...dst}]
  const db = new Map([[src.id,[{...song}]], [dst.id,[{...other}]]])
  const reader = {playlists:async()=>lists, tracks:async(id)=>db.get(id)}
  const store = {async addToPlaylist(id, tracks){
    calls.push(id)
    assert.deepEqual(tracks,[{type:'library-songs',id:song.id}])
    db.get(id).push({...song})
  }}
  return {calls,lists,db,reader,store}
}
test('Cider v3 only reads library paths and preserves order, including repeats',async()=>{
  const path = '/v1/me/library/playlists'
  const r = ciderReader({CiderApp:{v3(route,params){
    assert.equal(params.limit,100)
    if(route===path) return {data:{data:[{id:src.id,attributes:{canEdit:true}},{id:dst.id}]}}
    assert.equal(route,path+'/p.source/tracks')
    const data = [song, other, song].slice(params.offset,params.offset+2)
    return {data:{data,meta:{total:3}, next:params.offset?undefined:route+'?offset=2&limit=2'}}
  }}})
  assert.deepEqual((await r.playlists()).map(p=>p.canEdit),[true,false])
  assert.deepEqual((await r.tracks(src.id)).map(t=>t.id),[song.id,other.id,song.id])
  await assert.rejects(r.tracks('../songs'))
})
test('reject malformed, partial and cross-path responses',async()=>{
  for(const body of [{errors:[{}]},{data:[],meta:{total:8}},{data:[{}],next:'/other?offset=1'}]){
    await assert.rejects(readPages(async()=>body,'/library'))
  }
})
test('preview is non-mutating and only accepts distinct editable destinations',()=>{
  const initial = Object.freeze([other])
  assert.equal(preview(src,song,dst,initial).position,2)
  assert.throws(()=>preview(src,song,src,[]))
  assert.throws(()=>preview(src,song,{...dst,canEdit:false},[]))
  assert.throws(()=>preview(src,song,dst,[song]))
  assert.throws(()=>preview(src,song,dst,[{...song,id:'another-id'}]))
  assert.throws(()=>preview(src,{...song,type:'songs'},dst,[]))
})
test('mock edit appends once to the intended destination, preserves source and verifies order',async()=>{
  const {calls,db,reader,store}=fixture()
  assert.deepEqual(await applyCopy(reader,store,plan,approve),{status:'verified'})
  assert.deepEqual(db.get(src.id),[song])
  assert.deepEqual(db.get(dst.id),[other,song])
  await assert.rejects(applyCopy(reader,store,plan,approve))
  assert.deepEqual(calls,[dst.id])
})
test('missing consent, tampering, stale data or revoked edit permission never trigger a write',async()=>{
  const {calls,lists,reader,store,db}=fixture()
  await assert.rejects(applyCopy(reader,store,plan,''))
  await assert.rejects(applyCopy(reader,store,{...plan,to:src.id},approve))
  db.set(dst.id,[])
  await assert.rejects(applyCopy(reader,store,plan,approve))
  db.set(dst.id,[other])
  lists[1].canEdit=false
  await assert.rejects(applyCopy(reader,store,plan,approve))
  assert.deepEqual(calls,[])
})
test('lost reply or unverified result is unknown with no automatic retry',async()=>{
  for (const lost of [true,false]) {
    const {reader}=fixture()
    let attempts=0
    const store={async addToPlaylist(){attempts++;if(lost)throw Error('offline')}}
    assert.deepEqual(await applyCopy(reader,store,plan,approve),{status:'unknown',retry:false})
    assert.equal(attempts,1)
  }
})
import {testCopy,undoFixture} from './cider-roundtrip.js'
test('Disposable QA fixture requires exact name, ID, original song and unchanged track list',async()=>{
 const target={id:'qa',source:'src',track:'i.1',catalog:'12',name:'MusicSync QA ABCDEF'}
 const sample={type:'library-songs',id:'i.1',catalog:'12'}
 const lists=[{id:'src',name:'Source',canEdit:true},{id:'qa',name:target.name,canEdit:true}]
 const contents=[]
 const reader={playlists:async()=>lists,tracks:async id=>id==='src'?[sample]:contents}
 const store={addToPlaylist:async(id)=>{assert.equal(id,'qa');contents.push(sample)},deletePlaylist:async id=>{assert.equal(id,'qa');lists.pop()}}
 const save=async()=>{}
 await assert.rejects(testCopy(reader,store,{...target,id:'src'},save))
 const {plan}=await testCopy(reader,store,target,save)
 await assert.rejects(testCopy(reader,store,target,save))
 contents.push(sample)
 await assert.rejects(undoFixture(reader,store,target,plan,save))
 contents.pop()
 assert.equal((await undoFixture(reader,store,target,plan,save)).status,'undone')
 assert.equal(lists[0].id,'src')
})
